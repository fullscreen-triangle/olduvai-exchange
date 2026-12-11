//! Search: the exchange's own words, and the published literature.
//!
//! Two engines, one per question, because the questions are different and so are their
//! hazards (notes/50-search.md):
//!
//! | Scope | Engine | Answers |
//! |---|---|---|
//! | `exchange` | spraypaint, compiled in | *what does this exchange say about X*: the notes, the README and the module docs of the two Rust crates, ranked by BM25 within each note and water-filled across notes |
//! | `literature` | folly, an external command | *what does published research say about X*: papers and preprints from OpenAlex, Europe PMC, PubMed, Crossref, arXiv and CORE, read in stages that learn the field's own words |
//! | `participants` | none yet | behind the cohesion gate (notes/30 §7 step 3); declared here so the page can say so rather than omit it |
//!
//! # ⚠️ The exchange corpus is copied, never walked
//!
//! notes/43 §4 rejected spraypaint for a web-facing endpoint for one reason that outranks the
//! others: it indexes whatever sits under its root, dotfiles included, and a dry run against this
//! repository allocated a passage of `.claude/settings.local.json`. So nothing here points
//! spraypaint at the repository. [`assemble`] copies an explicit list — `notes/*.md`,
//! `README.md`, and the leading `//!` block of each source file in `olduvai-core` and
//! `olduvai-server` — into a directory of its own, and indexes that. A file is never copied
//! because it happens to be there, a name starting with `.` is never copied, and a file holding
//! a key-shaped token is refused whole and named in `refused`.
//!
//! Module docs are copied line for line from line 1, so a line number in an answer is the line
//! number in the source file.
//!
//! # ⭐ One scene per note
//!
//! spraypaint divides its budget across *scenes* at one clearing price. Each note is its own
//! scene, the README is one, and each crate's module docs are one, so a long note cannot take
//! every slot on volume alone — the same reason folly makes each paper its own scene.
//!
//! # ⚠️ What a committed search costs
//!
//! spraypaint's count is monotone with no decrement path (its Inv 2). `dry_run: true` returns
//! the same passages and commits nothing; a page that previews while someone types must use it.
//!
//! # The literature runs belong to the participant who started them
//!
//! A run is started and then read: `POST` returns a run id at once and `GET` returns folly's
//! session as it stands, a stage at a time. Each run has a `FOLLY_HOME` of its own, so two runs
//! never share a session store. At most [`MAX_RUNNING`] run at once and one per participant,
//! because every probe is a request to a public index that asks callers to be polite.
//!
//! # ⭐ What a run reads decides how long it takes
//!
//! Left to its defaults folly asks thirteen channels and fetches three open full texts a stage,
//! waiting up to 40 s for them. Measured 2026-12-11 on *"maize weevil storage losses
//! smallholder"*, two stages: 1 min 43 s. Seven of the thirteen are chemistry and protein
//! databases (PubChem, ChEMBL, UniProt, …), which answered a question about grain storage with
//! reaction pathways. So each run's `FOLLY_HOME` gets a `folly.toml` ([`Depth::config`]):
//!
//! | Depth | Reads | Same query, two stages |
//! |---|---|---|
//! | `abstracts` (default) | the six literature indexes; titles, abstracts, keywords | 9.6 s, first stage at 1.2 s |
//! | `full` | the same, and open full texts | 22 s with one full text a stage; longer with three |
//!
//! Both gave `covered` with twelve passages. ⚠️ `abstracts` cannot quote a paper's body, so a
//! question whose answer sits in a methods section wants `full`, and the page offers it. The
//! configuration also turns folly's model roles off: a run's words go to the indexes named in
//! [`CHANNELS`] and to nothing else, which is what the page tells the participant.
//!
//! ⚠️ Nothing found here becomes evidence. A passage or a paper is context for a person
//! reading it, exactly as `web/src/lib/ai/sources.js` stamps everything it retrieves
//! `asserted`, and no participant is ranked by any of it.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::{
    extract::{Path as UrlPath, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use crate::participant::Participant;

type Failure = (StatusCode, Json<Value>);
type Answer = Result<(StatusCode, Json<Value>), Failure>;

/// Literature runs at once, across every participant.
pub const MAX_RUNNING: usize = 2;
/// Stages a participant may ask for in one run. Each stage probes and reads again.
const MAX_STAGES: u32 = 3;
/// The longest one stage may take before the run is stopped. A `full` stage waits up to 20 s
/// for slow indexes and full texts (`wait_s`), then reads and ranks.
const STAGE_TIMEOUT: Duration = Duration::from_secs(150);
/// One probe of one index, for the assistant's `literature` source.
const PROBE_TIMEOUT: Duration = Duration::from_secs(45);
/// `folly --version`, for the scopes readout.
const VERSION_TIMEOUT: Duration = Duration::from_secs(10);
/// Runs remembered before the oldest finished one is forgotten and its directory removed.
const MAX_RUNS_KEPT: usize = 200;
/// Passages one exchange search may return.
const MAX_BUDGET: usize = 24;
const DEFAULT_BUDGET: usize = 8;
const MAX_QUERY_CHARS: usize = 500;
/// The indexes a probe may name. All keyless; each answers with records, not pages.
pub const CHANNELS: [&str; 6] = [
    "openalex",
    "europepmc",
    "crossref",
    "pubmed",
    "arxiv",
    "core",
];

/// How much of each paper a literature run reads. See the module doc for what each costs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Depth {
    /// Titles, abstracts and keywords, as the indexes return them. Seconds.
    #[default]
    Abstracts,
    /// Also the open full texts folly can fetch. Tens of seconds a stage.
    Full,
}

impl Depth {
    /// The `folly.toml` written into a run's `FOLLY_HOME`.
    ///
    /// ⚠️ `[fetch]` is left at folly's defaults: its one-second interval between requests to a
    /// host is the politeness the indexes ask for, and a faster search is not a reason to
    /// stop being polite. What is changed is how much is asked for, not how fast.
    fn config(self) -> String {
        let (records, full_texts, wait_s) = match self {
            Depth::Abstracts => (12, 0, 8),
            Depth::Full => (20, 3, 20),
        };
        let channels = CHANNELS
            .iter()
            .map(|c| format!("\"{c}\""))
            .collect::<Vec<_>>()
            .join(", ");
        format!(
            "# Written by olduvai-server for this run (search.rs, Depth::config).\n\
             [literature]\nchannels = [{channels}]\n\n\
             [models]\nrewrite = \"\"\nlayout = \"\"\n\n\
             [defaults]\nprobes_per_stage = 3\nrecords_per_stage = {records}\n\
             full_texts_per_stage = {full_texts}\nwait_s = {wait_s}\n"
        )
    }
}

/// Written into the corpus directory, so the server only ever clears a directory it made.
const MARKER: &str = ".olduvai-corpus";

/// Where the module docs come from, and the scene each crate's docs form.
const MODULE_DOCS: [(&str, &str); 2] = [
    ("crates/olduvai-core/src", "olduvai-core"),
    ("crates/olduvai-server/src", "olduvai-server"),
];

/// Token prefixes of credentials this project has met (notes/41, notes/43). A copied file
/// holding one of these followed by twenty or more key characters is refused whole.
const KEY_PREFIXES: [&str; 8] = [
    "sk-",
    "gw_",
    "AIza",
    "AQ.",
    "ghp_",
    "github_pat_",
    "glpat-",
    "hf_",
];

// ---------------------------------------------------------------------------------------
// The exchange corpus
// ---------------------------------------------------------------------------------------

/// An indexed copy of the exchange's own words.
#[derive(Debug)]
pub struct Corpus {
    root: PathBuf,
    /// Corpus path (`41-spraypaint/41-spraypaint.md`) → repository path (`notes/41-spraypaint.md`).
    sources: BTreeMap<String, String>,
    documents: usize,
    passages: usize,
    scenes: usize,
    fingerprint: String,
    /// Repository paths that were not copied because they hold a key-shaped token.
    refused: Vec<String>,
    /// Previews already answered, by query and budget. See [`Corpus::ask`].
    previews: Mutex<BTreeMap<(String, usize), Value>>,
}

/// Previews remembered before the memory is emptied and starts again. ⚠️ Authored: a page of
/// typing is a few dozen distinct queries, and an answer is a few kilobytes.
const MAX_PREVIEWS: usize = 256;

/// Does `text` hold something shaped like a credential?
pub fn key_shaped(text: &str) -> bool {
    let is_key_char = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.');
    text.split(|c: char| !is_key_char(c)).any(|token| {
        KEY_PREFIXES.iter().any(|p| {
            token
                .strip_prefix(p)
                .is_some_and(|rest| rest.len() >= 20 && rest.chars().all(is_key_char))
        })
    })
}

/// The leading `//!` block of a Rust file, line for line, or `None` if it has none.
fn module_doc(text: &str) -> Option<String> {
    let lines: Vec<&str> = text
        .lines()
        .take_while(|l| l.trim_start().starts_with("//!"))
        .collect();
    if lines.is_empty() {
        None
    } else {
        Some(lines.join("\n") + "\n")
    }
}

fn sorted_files(dir: &Path, extension: &str) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .filter(|p| p.extension().and_then(|e| e.to_str()) == Some(extension))
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| !n.starts_with('.'))
        })
        .collect();
    files.sort();
    files
}

/// Copy the exchange's own words from `repo` into `dest` and index them there.
///
/// `dest` is cleared first, but only if it is empty or carries [`MARKER`]: a directory this
/// server did not make is refused rather than emptied.
pub fn assemble(repo: &Path, dest: &Path) -> Result<Corpus, String> {
    if dest.exists() {
        let has_marker = dest.join(MARKER).exists();
        let empty = std::fs::read_dir(dest)
            .map(|mut d| d.next().is_none())
            .unwrap_or(false);
        if !has_marker && !empty {
            return Err(format!(
                "{} is not empty and was not made by this server; refusing to clear it",
                dest.display()
            ));
        }
        if has_marker {
            std::fs::remove_dir_all(dest)
                .map_err(|e| format!("clearing {}: {e}", dest.display()))?;
        }
    }
    std::fs::create_dir_all(dest).map_err(|e| format!("creating {}: {e}", dest.display()))?;
    std::fs::write(
        dest.join(MARKER),
        "made by olduvai-server; cleared on every start\n",
    )
    .map_err(|e| format!("marking {}: {e}", dest.display()))?;

    // (repository path, scene, file name in the corpus, text)
    let mut entries: Vec<(String, String, String, String)> = Vec::new();
    let read = |p: &Path| std::fs::read_to_string(p).ok();
    let name_of = |p: &Path| {
        p.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string()
    };

    for path in sorted_files(&repo.join("notes"), "md") {
        if let Some(text) = read(&path) {
            let name = name_of(&path);
            let scene = name.trim_end_matches(".md").to_string();
            entries.push((format!("notes/{name}"), scene, name, text));
        }
    }
    if let Some(text) = read(&repo.join("README.md")) {
        entries.push((
            "README.md".into(),
            "readme".into(),
            "README.md".into(),
            text,
        ));
    }
    for (dir, scene) in MODULE_DOCS {
        for path in sorted_files(&repo.join(dir), "rs") {
            if let Some(doc) = read(&path).as_deref().and_then(module_doc) {
                let name = name_of(&path);
                entries.push((
                    format!("{dir}/{name}"),
                    scene.into(),
                    format!("{name}.md"),
                    doc,
                ));
            }
        }
    }
    if entries.is_empty() {
        return Err(format!(
            "nothing to index under {}: no notes, README or module docs",
            repo.display()
        ));
    }

    let mut sources = BTreeMap::new();
    let mut refused = Vec::new();
    for (repo_path, scene, name, text) in entries {
        if key_shaped(&text) {
            refused.push(repo_path);
            continue;
        }
        let dir = dest.join(&scene);
        std::fs::create_dir_all(&dir).map_err(|e| format!("creating {}: {e}", dir.display()))?;
        std::fs::write(dir.join(&name), text).map_err(|e| format!("writing {name}: {e}"))?;
        sources.insert(format!("{scene}/{name}"), repo_path);
    }

    let summary =
        spraypaint::actions::build_index(dest, &spraypaint::config::SprayConfig::default())
            .map_err(|e| format!("indexing {}: {e:#}", dest.display()))?;
    Ok(Corpus {
        root: dest.to_path_buf(),
        sources,
        documents: summary.documents,
        passages: summary.passages,
        scenes: summary.scenes,
        fingerprint: summary.identity_fingerprint,
        refused,
        previews: Mutex::new(BTreeMap::new()),
    })
}

impl Corpus {
    fn describe(&self) -> Value {
        json!({
            "ready": true,
            "documents": self.documents,
            "passages": self.passages,
            "scenes": self.scenes,
            "fingerprint": self.fingerprint,
            "count": spraypaint::actions::count(&self.root).unwrap_or(0),
            "refused": self.refused,
        })
    }

    /// One search. `dry_run` returns the same passages and commits nothing.
    ///
    /// ⭐ A preview is remembered. The corpus is copied once and never changes while the
    /// process lives, and a dry run commits nothing, so the same words and budget have the
    /// same answer every time: a page that previews while someone types, deletes a letter
    /// and types it again asks spraypaint once. ⚠️ A committed search is **never** served
    /// from here. It advances spraypaint's count, and an answer taken from memory would
    /// report a search that was not made.
    fn ask(&self, query: &str, budget: usize, dry_run: bool) -> Result<Value, String> {
        let key = (query.to_string(), budget);
        if dry_run {
            let previews = self.previews.lock().unwrap_or_else(|p| p.into_inner());
            if let Some(answer) = previews.get(&key) {
                return Ok(answer.clone());
            }
        }
        let answer = self.search(query, budget, dry_run)?;
        if dry_run {
            let mut previews = self.previews.lock().unwrap_or_else(|p| p.into_inner());
            if previews.len() >= MAX_PREVIEWS {
                previews.clear();
            }
            previews.insert(key, answer.clone());
        }
        Ok(answer)
    }

    fn search(&self, query: &str, budget: usize, dry_run: bool) -> Result<Value, String> {
        use spraypaint::{actions, output};
        let req = actions::AskRequest::new(query, budget, Vec::new());
        let text = if dry_run {
            let r = actions::dry_run(&self.root, &req).map_err(|e| format!("{e:#}"))?;
            output::ask_dry_run_json(&r.outcome, budget, &r.fingerprint)
        } else {
            let r = actions::ask(&self.root, &req).map_err(|e| format!("{e:#}"))?;
            output::ask_json(&r.outcome, budget, r.count, &r.fingerprint)
        };
        let mut answer: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        // The verdict's reason names the passage that holds every term by its corpus path.
        if let Some(reason) = answer.pointer_mut("/coverage/reason") {
            if let Some(text) = reason.as_str().map(str::to_string) {
                let named = self
                    .sources
                    .iter()
                    .fold(text, |t, (corpus, repo)| t.replace(corpus.as_str(), repo));
                *reason = json!(named);
            }
        }
        if let Some(results) = answer.get_mut("results").and_then(Value::as_array_mut) {
            for r in results {
                self.locate(r);
            }
        }
        Ok(answer)
    }

    /// Name the repository file a result came from, and carry its whole passage.
    fn locate(&self, result: &mut Value) {
        let Some(path) = result
            .get("path")
            .and_then(Value::as_str)
            .map(str::to_string)
        else {
            return;
        };
        let source = self
            .sources
            .get(&path)
            .cloned()
            .unwrap_or_else(|| path.clone());
        let line = |k: &str| result.get(k).and_then(Value::as_u64).unwrap_or(0) as usize;
        let (start, end) = (line("start_line"), line("end_line"));
        // Re-read at answer time, as spraypaint reads its evidence (its Inv 3: search, not fetch).
        let passage = std::fs::read_to_string(self.root.join(&path))
            .ok()
            .map(|text| {
                text.lines()
                    .skip(start.saturating_sub(1))
                    .take(end.saturating_sub(start) + 1)
                    .collect::<Vec<_>>()
                    .join("\n")
            });
        if let Some(obj) = result.as_object_mut() {
            obj.insert("source".into(), json!(source));
            obj.insert("passage".into(), json!(passage));
        }
    }
}

// ---------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------

#[derive(Clone)]
pub struct SearchState {
    inner: Arc<Inner>,
}

struct Inner {
    repo: PathBuf,
    corpus_dir: PathBuf,
    /// Built on first use and kept for the life of the process: the notes change on deploy.
    corpus: tokio::sync::OnceCell<Result<Arc<Corpus>, String>>,
    folly: Vec<String>,
    runs_dir: PathBuf,
    runs: Mutex<BTreeMap<String, Run>>,
    slots: Arc<Semaphore>,
    probes: Arc<Semaphore>,
    counter: AtomicU64,
}

#[derive(Debug, Clone, PartialEq)]
enum RunState {
    Running,
    Finished,
    Failed(String),
    TimedOut,
}

#[derive(Debug, Clone)]
struct Run {
    owner: String,
    query: String,
    stages: u32,
    depth: Depth,
    started_ms: u128,
    home: PathBuf,
    state: RunState,
    /// Probes a participant added after the first run, in order.
    branches: Vec<String>,
}

impl SearchState {
    /// `OLDUVAI_REPO_DIR` (default: the repository this crate sits in), `OLDUVAI_SEARCH_DIR`
    /// (default: `olduvai-search-corpus` under the temp directory), `OLDUVAI_FOLLY_CMD`
    /// (default `folly`, split on whitespace) and `OLDUVAI_LITERATURE_DIR` (default
    /// `olduvai-literature` under the temp directory).
    pub fn from_env() -> Self {
        let var = |k: &str| std::env::var(k).ok().filter(|v| !v.trim().is_empty());
        let repo = var("OLDUVAI_REPO_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../..")));
        let corpus_dir = var("OLDUVAI_SEARCH_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| std::env::temp_dir().join("olduvai-search-corpus"));
        let folly = var("OLDUVAI_FOLLY_CMD")
            .unwrap_or_else(|| "folly".into())
            .split_whitespace()
            .map(String::from)
            .collect();
        let runs_dir = var("OLDUVAI_LITERATURE_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| std::env::temp_dir().join("olduvai-literature"));
        SearchState::with(repo, corpus_dir, folly, runs_dir)
    }

    pub fn with(repo: PathBuf, corpus_dir: PathBuf, folly: Vec<String>, runs_dir: PathBuf) -> Self {
        SearchState {
            inner: Arc::new(Inner {
                repo,
                corpus_dir,
                corpus: tokio::sync::OnceCell::new(),
                folly,
                runs_dir,
                runs: Mutex::new(BTreeMap::new()),
                slots: Arc::new(Semaphore::new(MAX_RUNNING)),
                probes: Arc::new(Semaphore::new(MAX_RUNNING)),
                counter: AtomicU64::new(0),
            }),
        }
    }

    async fn corpus(&self) -> Result<Arc<Corpus>, String> {
        let inner = self.inner.clone();
        self.inner
            .corpus
            .get_or_init(|| async move {
                let (repo, dest) = (inner.repo.clone(), inner.corpus_dir.clone());
                tokio::task::spawn_blocking(move || assemble(&repo, &dest).map(Arc::new))
                    .await
                    .unwrap_or_else(|e| Err(format!("indexing panicked: {e}")))
            })
            .await
            .clone()
    }

    /// Build the corpus now, in the background, instead of inside the first search.
    ///
    /// Measured: the first search after a start took 5 s, nearly all of it copying and
    /// indexing, and every later one under a second. The notes change only on deploy, so the
    /// cost belongs to the start. ⚠️ Called by `main` and not by the router: the tests build
    /// many routers and should not each index the repository.
    pub fn warm(&self) {
        let state = self.clone();
        tokio::spawn(async move {
            if let Err(detail) = state.corpus().await {
                eprintln!("olduvai-server: the search corpus could not be built: {detail}");
            }
        });
    }

    fn runs(&self) -> std::sync::MutexGuard<'_, BTreeMap<String, Run>> {
        self.inner.runs.lock().unwrap_or_else(|p| p.into_inner())
    }
}

pub fn router(state: SearchState) -> Router {
    Router::new()
        .route("/v1/search/scopes", get(scopes))
        .route("/v1/search/exchange", post(exchange))
        .route("/v1/search/literature", post(start).get(list))
        .route("/v1/search/literature/probe", post(probe))
        .route("/v1/search/literature/:run", get(read))
        .route("/v1/search/literature/:run/branch", post(branch))
        .with_state(state)
}

// ---------------------------------------------------------------------------------------
// Routes: scopes and the exchange
// ---------------------------------------------------------------------------------------

async fn scopes(State(s): State<SearchState>) -> Json<Value> {
    let exchange = match s.corpus().await {
        Ok(c) => c.describe(),
        Err(detail) => json!({"ready": false, "blockedBy": "no-exchange-corpus", "detail": detail}),
    };
    let literature =
        match run_tool(&s.inner.folly, &["--version".into()], None, VERSION_TIMEOUT).await {
            Ok(out) => json!({
                "ready": true,
                "version": String::from_utf8_lossy(&out).trim(),
                "channels": CHANNELS,
                "depths": ["abstracts", "full"],
                "maxStages": MAX_STAGES,
                "maxRunning": MAX_RUNNING,
            }),
            Err(e) => {
                let (_, Json(body)) = e.into_failure(&s.inner.folly);
                json!({"ready": false, "blockedBy": body["blockedBy"], "detail": body["detail"]})
            }
        };
    Json(json!({
        "exchange": exchange,
        "literature": literature,
        "participants": {
            "ready": false,
            "blockedBy": "cohesion-gate",
            "detail": "Finding participants, listings and coalitions is the same search over \
                       addresses, and no coordinate function exists until the cohesion test \
                       passes (notes/30 §7 step 3).",
        },
    }))
}

#[derive(Deserialize)]
struct ExchangeQuery {
    query: String,
    #[serde(default)]
    budget: Option<usize>,
    #[serde(default)]
    dry_run: bool,
}

async fn exchange(State(s): State<SearchState>, Json(q): Json<ExchangeQuery>) -> Answer {
    let query = checked_query(&q.query)?;
    let budget = q.budget.unwrap_or(DEFAULT_BUDGET).clamp(1, MAX_BUDGET);
    let corpus = s.corpus().await.map_err(|detail| {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(
                json!({"error": "no_corpus", "blockedBy": "no-exchange-corpus", "detail": detail}),
            ),
        )
    })?;
    let answer = tokio::task::spawn_blocking(move || corpus.ask(&query, budget, q.dry_run))
        .await
        .map_err(|e| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "search_failed",
                &e.to_string(),
            )
        })?
        .map_err(|e| error(StatusCode::INTERNAL_SERVER_ERROR, "search_failed", &e))?;
    Ok((StatusCode::OK, Json(answer)))
}

fn checked_query(raw: &str) -> Result<String, Failure> {
    let query = raw.trim();
    if query.is_empty() {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "empty_query",
            "There is nothing to search for.",
        ));
    }
    if query.chars().count() > MAX_QUERY_CHARS {
        return Err(error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "query_too_long",
            &format!("A search is at most {MAX_QUERY_CHARS} characters."),
        ));
    }
    Ok(query.to_string())
}

// ---------------------------------------------------------------------------------------
// Routes: the literature
// ---------------------------------------------------------------------------------------

#[derive(Deserialize)]
struct StartRequest {
    query: String,
    #[serde(default)]
    stages: Option<u32>,
    #[serde(default)]
    depth: Depth,
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

async fn start(
    State(s): State<SearchState>,
    headers: HeaderMap,
    Json(req): Json<StartRequest>,
) -> Answer {
    let who = require_participant(&headers)?;
    let query = checked_query(&req.query)?;
    let stages = req.stages.unwrap_or(2).clamp(1, MAX_STAGES);

    // Is the tool there at all? A run that fails a minute later for want of a binary would
    // read as a search that found nothing.
    run_tool(&s.inner.folly, &["--version".into()], None, VERSION_TIMEOUT)
        .await
        .map_err(|e| e.into_failure(&s.inner.folly))?;

    let permit = s.claim(who.key())?;
    let n = s.inner.counter.fetch_add(1, Ordering::Relaxed);
    let id = format!("{:x}-{n}", now_ms());
    let home = s.inner.runs_dir.join(&id);
    std::fs::create_dir_all(&home)
        .and_then(|()| std::fs::write(home.join("folly.toml"), req.depth.config()))
        .map_err(|e| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "literature_io",
                &e.to_string(),
            )
        })?;
    {
        let mut runs = s.runs();
        prune(&mut runs);
        runs.insert(
            id.clone(),
            Run {
                owner: who.key().to_string(),
                query: query.clone(),
                stages,
                depth: req.depth,
                started_ms: now_ms(),
                home: home.clone(),
                state: RunState::Running,
                branches: Vec::new(),
            },
        );
    }
    let args = vec![
        "search".into(),
        query,
        "--literature".into(),
        "--stages".into(),
        stages.to_string(),
    ];
    s.launch(id.clone(), args, home, stages, permit);
    Ok((
        StatusCode::ACCEPTED,
        Json(json!({"run": id, "state": "running", "stages": stages, "depth": req.depth})),
    ))
}

impl SearchState {
    /// A slot for one run: refused when [`MAX_RUNNING`] are running, or when this participant
    /// already has one.
    fn claim(&self, owner: &str) -> Result<OwnedSemaphorePermit, Failure> {
        let own = self
            .runs()
            .values()
            .any(|r| r.owner == owner && r.state == RunState::Running);
        if own {
            return Err(error(
                StatusCode::TOO_MANY_REQUESTS,
                "literature_busy",
                "You already have a literature search running. It can be read while it runs; a \
                 second starts when it finishes.",
            ));
        }
        self.inner.slots.clone().try_acquire_owned().map_err(|_| {
            error(
                StatusCode::TOO_MANY_REQUESTS,
                "literature_busy",
                &format!(
                    "{MAX_RUNNING} literature searches are running, which is as many as the \
                     public indexes are asked to bear at once. Try again when one finishes."
                ),
            )
        })
    }

    fn launch(
        &self,
        id: String,
        args: Vec<String>,
        home: PathBuf,
        stages: u32,
        permit: OwnedSemaphorePermit,
    ) {
        let state = self.clone();
        tokio::spawn(async move {
            let _permit = permit;
            let outcome = run_tool(
                &state.inner.folly,
                &args,
                Some(&home),
                STAGE_TIMEOUT * stages,
            )
            .await;
            let next = match outcome {
                Ok(_) => RunState::Finished,
                Err(ToolError::Timeout) => RunState::TimedOut,
                Err(ToolError::Missing(e)) | Err(ToolError::Refused(e)) | Err(ToolError::Io(e)) => {
                    RunState::Failed(e)
                }
            };
            if let Some(run) = state.runs().get_mut(&id) {
                run.state = next;
            }
        });
    }
}

/// Forget the oldest finished runs past [`MAX_RUNS_KEPT`], and their directories.
fn prune(runs: &mut BTreeMap<String, Run>) {
    while runs.len() >= MAX_RUNS_KEPT {
        let oldest = runs
            .iter()
            .filter(|(_, r)| r.state != RunState::Running)
            .min_by_key(|(_, r)| r.started_ms)
            .map(|(id, _)| id.clone());
        let Some(id) = oldest else { break };
        if let Some(run) = runs.remove(&id) {
            let _ = std::fs::remove_dir_all(run.home);
        }
    }
}

fn state_json(state: &RunState) -> Value {
    match state {
        RunState::Running => json!({"state": "running"}),
        RunState::Finished => json!({"state": "finished"}),
        RunState::Failed(detail) => json!({"state": "failed", "detail": detail}),
        RunState::TimedOut => json!({
            "state": "timeout",
            "detail": "folly did not finish in time. The stages it finished are shown.",
        }),
    }
}

async fn list(State(s): State<SearchState>, headers: HeaderMap) -> Answer {
    let who = require_participant(&headers)?;
    let mut mine: Vec<Value> = s
        .runs()
        .iter()
        .filter(|(_, r)| r.owner == who.key())
        .map(|(id, r)| {
            let mut v = state_json(&r.state);
            v["run"] = json!(id);
            v["query"] = json!(r.query);
            v["stages"] = json!(r.stages);
            v["depth"] = json!(r.depth);
            v["started_ms"] = json!(r.started_ms as u64);
            v
        })
        .collect();
    mine.sort_by_key(|v| std::cmp::Reverse(v["started_ms"].as_u64().unwrap_or(0)));
    Ok((StatusCode::OK, Json(json!({"runs": mine}))))
}

fn owned_run(s: &SearchState, id: &str, who: &Participant) -> Result<Run, Failure> {
    s.runs()
        .get(id)
        .filter(|r| r.owner == who.key())
        .cloned()
        .ok_or_else(|| {
            error(
                StatusCode::NOT_FOUND,
                "no_such_run",
                "No such literature search.",
            )
        })
}

/// The newest session file under a run's `FOLLY_HOME`, or `None` while folly is still writing
/// the first one (or is half-way through rewriting it).
pub fn read_session(home: &Path) -> Option<Value> {
    let newest = sorted_files(&home.join("sessions"), "json").pop()?;
    let bytes = std::fs::read(newest).ok()?;
    serde_json::from_slice(&bytes).ok()
}

async fn read(
    State(s): State<SearchState>,
    headers: HeaderMap,
    UrlPath(id): UrlPath<String>,
) -> Answer {
    let who = require_participant(&headers)?;
    let run = owned_run(&s, &id, &who)?;
    let home = run.home.clone();
    let session = tokio::task::spawn_blocking(move || read_session(&home))
        .await
        .ok()
        .flatten();
    let mut body = state_json(&run.state);
    body["run"] = json!(id);
    body["query"] = json!(run.query);
    body["stages"] = json!(run.stages);
    body["depth"] = json!(run.depth);
    body["branches"] = json!(run.branches);
    body["started_ms"] = json!(run.started_ms as u64);
    body["session"] = session.unwrap_or(Value::Null);
    Ok((StatusCode::OK, Json(body)))
}

#[derive(Deserialize)]
struct BranchRequest {
    probe: String,
}

/// One more stage, probing with a phrase the participant chose — typically one folly learned.
async fn branch(
    State(s): State<SearchState>,
    headers: HeaderMap,
    UrlPath(id): UrlPath<String>,
    Json(req): Json<BranchRequest>,
) -> Answer {
    let who = require_participant(&headers)?;
    let probe = checked_query(&req.probe)?;
    let run = owned_run(&s, &id, &who)?;
    if run.state == RunState::Running {
        return Err(error(
            StatusCode::CONFLICT,
            "literature_running",
            "This search is still running; a stage can be added when it finishes.",
        ));
    }
    let home = run.home.clone();
    let session_id = tokio::task::spawn_blocking(move || read_session(&home))
        .await
        .ok()
        .flatten()
        .and_then(|v| v.get("id").and_then(Value::as_str).map(str::to_string))
        .ok_or_else(|| {
            error(
                StatusCode::CONFLICT,
                "no_session",
                "folly wrote no session for this search, so there is nothing to continue.",
            )
        })?;
    let permit = s.claim(who.key())?;
    if let Some(r) = s.runs().get_mut(&id) {
        r.state = RunState::Running;
        r.branches.push(probe.clone());
    }
    let args = vec![
        "resume".into(),
        session_id,
        "--probe".into(),
        probe,
        "--stages".into(),
        "1".into(),
    ];
    s.launch(id.clone(), args, run.home, 1, permit);
    Ok((
        StatusCode::ACCEPTED,
        Json(json!({"run": id, "state": "running"})),
    ))
}

#[derive(Deserialize)]
struct ProbeRequest {
    query: String,
    #[serde(default)]
    channel: Option<String>,
    #[serde(default)]
    limit: Option<u32>,
}

/// One index, one query, no session: what the assistant's `literature` source reads.
async fn probe(State(s): State<SearchState>, Json(req): Json<ProbeRequest>) -> Answer {
    let query = checked_query(&req.query)?;
    let channel = req.channel.unwrap_or_else(|| "openalex".into());
    if !CHANNELS.contains(&channel.as_str()) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "unknown_channel",
            &format!(
                "No literature index called {channel}; these are: {}.",
                CHANNELS.join(", ")
            ),
        ));
    }
    let limit = req.limit.unwrap_or(5).clamp(1, 8);
    let _permit = s.inner.probes.clone().try_acquire_owned().map_err(|_| {
        error(
            StatusCode::TOO_MANY_REQUESTS,
            "literature_busy",
            "Other literature lookups are running; try again in a moment.",
        )
    })?;
    let home = s.inner.runs_dir.join("probe");
    std::fs::create_dir_all(&home).map_err(|e| {
        error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "literature_io",
            &e.to_string(),
        )
    })?;
    let args = vec![
        "probe".into(),
        channel.clone(),
        query,
        "--limit".into(),
        limit.to_string(),
        "--json".into(),
    ];
    let out = run_tool(&s.inner.folly, &args, Some(&home), PROBE_TIMEOUT)
        .await
        .map_err(|e| e.into_failure(&s.inner.folly))?;
    let hits: Value = serde_json::from_slice(&out).map_err(|e| {
        error(
            StatusCode::BAD_GATEWAY,
            "literature_unreadable",
            &e.to_string(),
        )
    })?;
    Ok((
        StatusCode::OK,
        Json(json!({"channel": channel, "hits": hits})),
    ))
}

// ---------------------------------------------------------------------------------------
// Running folly
// ---------------------------------------------------------------------------------------

#[derive(Debug)]
enum ToolError {
    /// The command could not be started at all.
    Missing(String),
    /// It ran and failed: exit status and its last line on standard error.
    Refused(String),
    Timeout,
    Io(String),
}

impl ToolError {
    fn into_failure(self, command: &[String]) -> Failure {
        match self {
            ToolError::Missing(cause) => (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({
                    "error": "no_search_tool",
                    "blockedBy": "no-search-tool",
                    "detail": format!(
                        "`{}` could not be started ({cause}). Install folly on the server or set OLDUVAI_FOLLY_CMD.",
                        command.join(" ")
                    ),
                })),
            ),
            ToolError::Refused(e) => error(StatusCode::BAD_GATEWAY, "literature_failed", &e),
            ToolError::Timeout => error(
                StatusCode::GATEWAY_TIMEOUT,
                "literature_timeout",
                "The literature index did not answer in time.",
            ),
            ToolError::Io(e) => error(StatusCode::INTERNAL_SERVER_ERROR, "literature_io", &e),
        }
    }
}

/// Run the folly command with `args`, `FOLLY_HOME` set to `home` when given, bounded by `limit`.
async fn run_tool(
    command: &[String],
    args: &[String],
    home: Option<&Path>,
    limit: Duration,
) -> Result<Vec<u8>, ToolError> {
    let (program, rest) = command
        .split_first()
        .ok_or_else(|| ToolError::Missing("OLDUVAI_FOLLY_CMD is empty".into()))?;
    let cwd = home
        .map(Path::to_path_buf)
        .unwrap_or_else(std::env::temp_dir);
    let mut cmd = tokio::process::Command::new(program);
    cmd.args(rest)
        .args(args)
        .current_dir(&cwd)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    if let Some(home) = home {
        cmd.env("FOLLY_HOME", home);
    }
    let child = cmd.spawn().map_err(|e| ToolError::Missing(e.to_string()))?;
    let output = tokio::time::timeout(limit, child.wait_with_output())
        .await
        .map_err(|_| ToolError::Timeout)?
        .map_err(|e| ToolError::Io(e.to_string()))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let message = stderr
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("");
        return Err(ToolError::Refused(format!(
            "folly exited with {}: {}",
            output
                .status
                .code()
                .map_or("a signal".into(), |c| c.to_string()),
            message.trim()
        )));
    }
    Ok(output.stdout)
}

fn require_participant(headers: &HeaderMap) -> Result<Participant, Failure> {
    Participant::from_headers(headers).ok_or_else(|| {
        error(
            StatusCode::UNAUTHORIZED,
            "unauthenticated",
            "Sign in to search the literature: a run is kept for the participant who started it.",
        )
    })
}

fn error(status: StatusCode, code: &str, detail: &str) -> Failure {
    (status, Json(json!({ "error": code, "detail": detail })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    static DIRS: AtomicU64 = AtomicU64::new(0);

    /// A fresh scratch directory, removed when dropped.
    struct Scratch(PathBuf);
    impl Scratch {
        fn new(label: &str) -> Self {
            let n = DIRS.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!(
                "olduvai-search-test-{label}-{}-{n}",
                std::process::id()
            ));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Scratch(dir)
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn write(root: &Path, rel: &str, text: &str) {
        let p = root.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, text).unwrap();
    }

    /// A key-shaped token built at run time, so no credential-shaped literal sits in the source.
    fn fake_key() -> String {
        format!("{}{}", "sk-", "x".repeat(32))
    }

    fn repo() -> Scratch {
        let repo = Scratch::new("repo");
        write(
            &repo.0,
            "notes/27-miracles.md",
            "# Miracles\n\nA band that cannot be separated is declined rather than ranked.\n\
             The foreman reads every leg of a cycle.\n",
        );
        write(
            &repo.0,
            "notes/46-finance.md",
            "# Finance\n\nA levy is an interval with what it rests on.\nEvery answer has a receipt.\n",
        );
        write(&repo.0, "notes/.draft.md", "a hidden draft about levies\n");
        write(
            &repo.0,
            "notes/99-leak.md",
            &format!("the key is {}\n", fake_key()),
        );
        write(
            &repo.0,
            "README.md",
            "# Olduvai\n\nAn agricultural produce exchange.\n",
        );
        write(
            &repo.0,
            "crates/olduvai-core/src/cell.rs",
            "//! Interval arithmetic for quantities that are never points.\n//!\n//! A band.\n\nfn x() {}\n",
        );
        write(
            &repo.0,
            "crates/olduvai-core/src/plain.rs",
            "fn no_docs() {}\n",
        );
        write(
            &repo.0,
            ".claude/settings.local.json",
            "{\"levy\": \"secret\"}\n",
        );
        repo
    }

    fn state(repo: &Scratch, corpus: &Scratch, runs: &Scratch) -> SearchState {
        SearchState::with(
            repo.0.clone(),
            corpus.0.join("corpus"),
            vec!["olduvai-no-such-folly-binary".into()],
            runs.0.clone(),
        )
    }

    async fn call(app: Router, req: Request<Body>) -> (StatusCode, Value) {
        let res = app.oneshot(req).await.unwrap();
        let status = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    fn post(path: &str, body: Value, who: Option<&str>) -> Request<Body> {
        let mut req = Request::post(path).header("content-type", "application/json");
        if let Some(w) = who {
            req = req.header("authorization", format!("Bearer {w}"));
        }
        req.body(Body::from(body.to_string())).unwrap()
    }

    #[test]
    fn a_key_shaped_token_is_recognised_and_prose_is_not() {
        assert!(key_shaped(&format!("value = \"{}\"", fake_key())));
        assert!(key_shaped(&format!("AIza{}", "B".repeat(35))));
        assert!(!key_shaped(
            "an OpenAI key starts with `sk-proj-` and is 164 characters"
        ));
        assert!(!key_shaped("hf_token is the variable name"));
        assert!(!key_shaped("the AQ.A prefix was wrongly read as a rule"));
    }

    #[test]
    fn a_module_doc_is_its_leading_block_only() {
        assert_eq!(
            module_doc("//! one\n//! two\nfn x() {}\n//! not this\n").unwrap(),
            "//! one\n//! two\n"
        );
        assert_eq!(module_doc("fn x() {}\n"), None);
    }

    #[test]
    fn the_corpus_is_the_declared_list_and_nothing_else() {
        let (repo, out) = (repo(), Scratch::new("corpus"));
        let corpus = assemble(&repo.0, &out.0.join("c")).unwrap();
        let mut sources: Vec<&String> = corpus.sources.values().collect();
        sources.sort();
        assert_eq!(
            sources,
            vec![
                "README.md",
                "crates/olduvai-core/src/cell.rs",
                "notes/27-miracles.md",
                "notes/46-finance.md"
            ]
        );
        assert_eq!(corpus.refused, vec!["notes/99-leak.md".to_string()]);
        // One scene per note, one for the README, one per crate's docs.
        assert_eq!(corpus.scenes, 4);
        assert!(!out.0.join("c/.claude").exists());
    }

    #[test]
    fn a_directory_the_server_did_not_make_is_not_cleared() {
        let (repo, out) = (repo(), Scratch::new("foreign"));
        write(&out.0, "someone-elses.txt", "keep me\n");
        let err = assemble(&repo.0, &out.0).unwrap_err();
        assert!(err.contains("refusing to clear"), "{err}");
        assert!(out.0.join("someone-elses.txt").exists());
        // Its own directory is cleared and rebuilt.
        let own = out.0.join("own");
        assemble(&repo.0, &own).unwrap();
        assemble(&repo.0, &own).unwrap();
    }

    #[tokio::test]
    async fn an_exchange_search_names_the_repository_file_and_its_lines() {
        let (repo, corpus, runs) = (repo(), Scratch::new("c"), Scratch::new("r"));
        let app = router(state(&repo, &corpus, &runs));
        let (status, body) = call(
            app,
            post(
                "/v1/search/exchange",
                json!({"query": "levy receipt"}),
                None,
            ),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["dry_run"], false);
        assert_eq!(body["coverage"]["verdict"], "covered");
        let top = &body["results"][0];
        assert_eq!(top["source"], "notes/46-finance.md");
        let reason = body["coverage"]["reason"].as_str().unwrap();
        assert!(reason.starts_with("notes/46-finance.md:"), "{reason}");
        assert!(top["passage"]
            .as_str()
            .unwrap()
            .contains("Every answer has a receipt."));
    }

    #[tokio::test]
    async fn a_dry_run_commits_nothing_and_a_search_commits_one() {
        let (repo, corpus, runs) = (repo(), Scratch::new("c"), Scratch::new("r"));
        let s = state(&repo, &corpus, &runs);
        let scopes = || {
            Request::get("/v1/search/scopes")
                .body(Body::empty())
                .unwrap()
        };
        let (_, before) = call(router(s.clone()), scopes()).await;
        let q = json!({"query": "foreman cycle", "dry_run": true});
        let (_, dry) = call(router(s.clone()), post("/v1/search/exchange", q, None)).await;
        assert_eq!(dry["dry_run"], true);
        assert!(dry.get("committed_count").is_none());
        let (_, real) = call(
            router(s.clone()),
            post(
                "/v1/search/exchange",
                json!({"query": "foreman cycle"}),
                None,
            ),
        )
        .await;
        let n0 = before["exchange"]["count"].as_u64().unwrap();
        assert_eq!(real["committed_count"].as_u64().unwrap(), n0 + 1);
    }

    #[tokio::test]
    async fn a_word_the_exchange_never_uses_is_declined() {
        let (repo, corpus, runs) = (repo(), Scratch::new("c"), Scratch::new("r"));
        let app = router(state(&repo, &corpus, &runs));
        let (_, body) = call(
            app,
            post("/v1/search/exchange", json!({"query": "zeppelin"}), None),
        )
        .await;
        assert_eq!(body["coverage"]["verdict"], "declined");
    }

    #[tokio::test]
    async fn an_empty_or_huge_query_is_refused() {
        let (repo, corpus, runs) = (repo(), Scratch::new("c"), Scratch::new("r"));
        let s = state(&repo, &corpus, &runs);
        let (status, _) = call(
            router(s.clone()),
            post("/v1/search/exchange", json!({"query": "  "}), None),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let long = "maize ".repeat(200);
        let (status, _) = call(
            router(s),
            post("/v1/search/exchange", json!({"query": long}), None),
        )
        .await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    }

    #[test]
    fn a_preview_is_answered_once_and_a_committed_search_is_never_remembered() {
        let (repo, dir) = (repo(), Scratch::new("previews"));
        let corpus = assemble(&repo.0, &dir.0.join("corpus")).unwrap();
        let count = || corpus.describe()["count"].as_u64().unwrap();
        let first = corpus.ask("band", 4, true).unwrap();
        assert_eq!(count(), 0, "a preview commits nothing");
        assert_eq!(corpus.previews.lock().unwrap().len(), 1);
        // The same words and budget: the remembered answer, equal to the first.
        assert_eq!(corpus.ask("band", 4, true).unwrap(), first);
        assert_eq!(corpus.previews.lock().unwrap().len(), 1);
        // Another budget is another answer.
        corpus.ask("band", 2, true).unwrap();
        assert_eq!(corpus.previews.lock().unwrap().len(), 2);
        // ⚠️ A committed search goes to spraypaint every time and leaves nothing behind: it
        // advances the count, and a remembered answer would report a search not made.
        let a = corpus.ask("band", 4, false).unwrap();
        assert_eq!(count(), 1);
        corpus.ask("band", 4, false).unwrap();
        assert_eq!(count(), 2, "each committed search advanced the count");
        assert_eq!(corpus.previews.lock().unwrap().len(), 2);
        assert_eq!(a["dry_run"], json!(false));
        assert_eq!(first["dry_run"], json!(true));
        // And a preview after them is still the remembered one, with nothing more committed.
        assert_eq!(corpus.ask("band", 4, true).unwrap(), first);
        assert_eq!(count(), 2);
    }

    #[test]
    fn a_run_is_configured_to_ask_the_six_indexes_and_no_model() {
        // ⚠️ The measured defect: left to its defaults folly asked thirteen channels, seven of
        // them chemistry and protein databases, and waited 40 s a stage for full texts.
        for depth in [Depth::Abstracts, Depth::Full] {
            let toml = depth.config();
            for channel in CHANNELS {
                assert!(
                    toml.contains(&format!("\"{channel}\"")),
                    "{channel} in {toml}"
                );
            }
            for absent in [
                "pubchem",
                "chembl",
                "uniprot",
                "pdb",
                "reactome",
                "rhea",
                "ncbi-gene",
            ] {
                assert!(!toml.contains(absent), "{absent} must not be asked");
            }
            assert!(toml.contains("rewrite = \"\"") && toml.contains("layout = \"\""));
            // The politeness interval is folly's own and is not overridden.
            assert!(!toml.contains("[fetch]") && !toml.contains("interval_ms"));
        }
        assert!(Depth::Abstracts
            .config()
            .contains("full_texts_per_stage = 0"));
        assert!(Depth::Abstracts.config().contains("wait_s = 8"));
        assert!(Depth::Full.config().contains("full_texts_per_stage = 3"));
        assert_eq!(Depth::default(), Depth::Abstracts);
        assert_eq!(
            serde_json::from_str::<Depth>("\"full\"").unwrap(),
            Depth::Full
        );
        assert!(serde_json::from_str::<Depth>("\"everything\"").is_err());
    }

    #[tokio::test]
    async fn the_literature_needs_a_participant_and_says_when_folly_is_absent() {
        let (repo, corpus, runs) = (repo(), Scratch::new("c"), Scratch::new("r"));
        let s = state(&repo, &corpus, &runs);
        let q = json!({"query": "hermetic maize storage"});
        let (status, _) = call(
            router(s.clone()),
            post("/v1/search/literature", q.clone(), None),
        )
        .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let (status, body) = call(
            router(s.clone()),
            post("/v1/search/literature", q, Some("farm-1")),
        )
        .await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(body["blockedBy"], "no-search-tool");
        let (_, scopes) = call(
            router(s),
            Request::get("/v1/search/scopes")
                .body(Body::empty())
                .unwrap(),
        )
        .await;
        assert_eq!(scopes["literature"]["ready"], false);
        assert_eq!(scopes["literature"]["blockedBy"], "no-search-tool");
        assert_eq!(scopes["participants"]["blockedBy"], "cohesion-gate");
        assert_eq!(scopes["exchange"]["ready"], true);
    }

    #[tokio::test]
    async fn a_probe_names_only_a_known_index() {
        let (repo, corpus, runs) = (repo(), Scratch::new("c"), Scratch::new("r"));
        let app = router(state(&repo, &corpus, &runs));
        let q = json!({"query": "maize", "channel": "google"});
        let (status, body) = call(app, post("/v1/search/literature/probe", q, None)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["error"], "unknown_channel");
    }

    #[tokio::test]
    async fn a_run_is_read_only_by_its_owner() {
        let (repo, corpus, runs) = (repo(), Scratch::new("c"), Scratch::new("r"));
        let s = state(&repo, &corpus, &runs);
        let home = runs.0.join("abc-0");
        write(
            &home,
            "sessions/20261211-000000-aaaa.json",
            r#"{"id":"20261211-000000-aaaa","stages":[]}"#,
        );
        s.runs().insert(
            "abc-0".into(),
            Run {
                owner: "farm-1".into(),
                query: "q".into(),
                stages: 1,
                depth: Depth::Abstracts,
                started_ms: 1,
                home,
                state: RunState::Finished,
                branches: vec![],
            },
        );
        let get = |who: &str| {
            Request::get("/v1/search/literature/abc-0")
                .header("authorization", format!("Bearer {who}"))
                .body(Body::empty())
                .unwrap()
        };
        let (status, body) = call(router(s.clone()), get("farm-1")).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["state"], "finished");
        assert_eq!(body["session"]["id"], "20261211-000000-aaaa");
        let (status, _) = call(router(s), get("farm-2")).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }

    #[test]
    fn a_half_written_session_reads_as_none_and_the_newest_wins() {
        let dir = Scratch::new("sessions");
        assert_eq!(read_session(&dir.0), None);
        write(
            &dir.0,
            "sessions/20261211-000000-aaaa.json",
            r#"{"id":"old"}"#,
        );
        write(
            &dir.0,
            "sessions/20261211-000001-bbbb.json",
            r#"{"id":"new"}"#,
        );
        assert_eq!(read_session(&dir.0).unwrap()["id"], "new");
        write(
            &dir.0,
            "sessions/20261211-000002-cccc.json",
            r#"{"id":"half"#,
        );
        assert_eq!(read_session(&dir.0), None);
    }
}
