//! Costs, levies and places, computed by `dcat-ap-plus-finance` over what a participant
//! enters.
//!
//! ⚠️ **Transport only, and the tool is the computation.** Nothing here prices, decides a
//! region, refutes a window or rounds a figure. A route writes the participant's entries into
//! the tables the tool reads, runs it, and relays its answer unchanged. The same request gives
//! the same bytes, because the tool has no clock, no network and no randomness — which is the
//! property that lets a receipt be recomputed later by someone who does not trust this server.
//!
//! # What each route answers
//!
//! | Route | Tool | Answer |
//! |---|---|---|
//! | `POST /v1/finance/assess` | `statements` | the embodied outlay of every step of a lot, the cost statement of every party, the levy, each with its interval, status and what it rests on |
//! | `POST /v1/finance/jurisdiction` | `tool jurisdiction` | the declared region an activity took place in, by a margin over independent sources, or a one-sentence refusal |
//! | `POST /v1/finance/window` | `tool window` | `window_held: false` where shadows refute a claimed window; a refusal otherwise, since a shadow never confirms one |
//! | `GET /v1/finance/receipts[/:n]` | — | every answer this participant was given, with the bytes of every input |
//! | `POST /v1/finance/receipts/:n/verify` | the same | runs the receipt again and compares the answer's digest |
//! | `GET /v1/finance/setup`, `/conventions` | — | the declared tables and the published constants |
//! | `POST /v1/foreman/check` | — | `foreman::check_cycle_with`, counting sources under a declared ancestry |
//! | `POST /v1/finance/settle` | `settle` | the invoice of a sale of a lot: the total the buyer owes, the seller's levy withheld, the remittances |
//! | `POST /v1/finance/payments` | `pay` | initiates the collection of that invoice through the payment gateway, recorded in the payment ledger |
//! | `GET /v1/finance/payments` | `payments` | this participant's payments, folded from the ledger, and whether its chain is intact |
//! | `POST /v1/finance/payments/:reference/poll` | `poll` | the gateway's current status, verified and recorded |
//! | `POST /v1/finance/payments/result` | `payment-result` | a status the gateway posted; no participant, the gateway's hash is the authentication |
//! | `GET /v1/finance/balances` | `accounts --owner` | this participant's accounts, the payments proposed that can still close, and the trades derived from the agreements |
//! | `POST /v1/finance/balances` | `account-open` | opens an account of this participant; a further label is a further unit |
//! | `POST /v1/finance/balances/pay` | `propose` | proposes that one account pays another; the two accounts change only when the other owner has proposed the same payment |
//! | `GET /v1/finance/balances/desk` | `accounts` | an operator's: what is held against what came in and went out, by currency, and nobody's balance |
//! | `POST /v1/finance/balances/deposit`, `…/withdraw` | `deposit`, `withdraw` | an operator's: money that came in for an account, and money paid out of one |
//! | `POST /v1/finance/balances/commission` | `commission` | an operator's: a commission on what each owner received; a statement, nothing moves |
//!
//! # ⚠️ Payments are acts, and the ledger is a file
//!
//! A settlement is computed and receipted like any other answer. A payment is not an answer: it
//! asks a gateway to move money, so it is not repeatable and gets no receipt. The tool records
//! it in an append-only ledger chained by SHA-256, at `OLDUVAI_STATE_DIR/finance/payments.jsonl`;
//! the accounts of participants are kept the same way, in `accounts.jsonl` beside it;
//! without that variable there is nowhere durable to record a payment, and the payment routes
//! refuse (`blockedBy: no-durable-ledger`). The gateway's credentials are read by the tool from
//! the environment this server was started with (`PAYNOW_*`); this server never reads them.
//! Payers are named in the ledger by a digest of their session, never by the token.
//!
//! # ⭐ Why a receipt carries the input bytes and not only their digests
//!
//! A digest proves that two files are the same; it does not let anyone recompute anything.
//! `orbit.rs` calls a propagated position `Instrument` because *"the TLE and the timestamp are
//! in the ledger … anyone can recompute"*. A finance answer earns the same standing only if the
//! same is true of it, so the receipt keeps every file the tool read, the request it was given,
//! and the digest of what it said. The ledger (notes/30 §7 step 5) is where receipts belong; it
//! is not built, so they are kept per participant in memory, append-only, like the position
//! log in `positions.rs`.
//!
//! # ⚠️ What the participant's word is, here
//!
//! Every outlay, quantity, place claim and evidence row is entered by the participant, so every
//! figure on the wire is a computation over assertions. The tool keeps that visible: an assumed
//! outlay or an undecided region appears in a value's `rests_on`, and the declaration on every
//! answer says so. Sensor dependencies a participant adds can only *merge* sources
//! (`foreman::Ancestry`); nothing they send can make two sensors independent.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::{
    extract::{Path as UrlPath, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Extension, Json, Router,
};
use olduvai_core::foreman::{self, Activity, Ancestry, Cycle};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::accounts::{Account, Role};
use crate::participant::Participant;

type Failure = (StatusCode, Json<Value>);

/// How long one run of the tool may take. A run of the market example takes about five
/// seconds, most of it interpreter start-up.
const TOOL_TIMEOUT: Duration = Duration::from_secs(120);

/// IRIs minted for a participant's lot. A URN rather than a web address, because nothing here
/// is published at an address yet and an `https://` IRI would claim it was.
const BASE: &str = "urn:x-olduvai:";

/// Every olduvai activity, in the order of the closed set, for the forms.
const ACTIVITIES: [Activity; 9] = [
    Activity::Planted,
    Activity::InputPurchase,
    Activity::Sprayed,
    Activity::Irrigated,
    Activity::GreenUp,
    Activity::Harvested,
    Activity::Stored,
    Activity::Dispatched,
    Activity::Delivered,
];

// ---------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------

/// The tool's command line, the directory of declared tables, and the receipts.
#[derive(Clone)]
pub struct FinanceState {
    inner: Arc<Inner>,
}

struct Inner {
    command: Vec<String>,
    data: PathBuf,
    receipts: Mutex<BTreeMap<String, Vec<Receipt>>>,
    /// The payment ledger, when there is somewhere durable to keep it.
    ledger: Option<PathBuf>,
    /// One act on the ledger at a time: each is a separate process appending to one file.
    ledger_lock: tokio::sync::Mutex<()>,
}

impl FinanceState {
    /// `OLDUVAI_FINANCE_CMD` (default `dcat-ap-plus-finance`, split on whitespace, so
    /// `uv run --project <dir> dcat-ap-plus-finance` works) and `OLDUVAI_FINANCE_DIR` (default
    /// this crate's `data/finance`).
    pub fn from_env() -> Self {
        let command = std::env::var("OLDUVAI_FINANCE_CMD")
            .unwrap_or_else(|_| "dcat-ap-plus-finance".into())
            .split_whitespace()
            .map(String::from)
            .collect();
        let data = std::env::var("OLDUVAI_FINANCE_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| {
                PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/data/finance"))
            });
        let ledger = std::env::var_os("OLDUVAI_STATE_DIR")
            .map(|d| PathBuf::from(d).join("finance").join("payments.jsonl"));
        FinanceState::with_ledger(command, data, ledger)
    }

    #[cfg(test)]
    pub fn with(command: Vec<String>, data: PathBuf) -> Self {
        FinanceState::with_ledger(command, data, None)
    }

    pub fn with_ledger(command: Vec<String>, data: PathBuf, ledger: Option<PathBuf>) -> Self {
        FinanceState {
            inner: Arc::new(Inner {
                command,
                data,
                receipts: Mutex::new(BTreeMap::new()),
                ledger,
                ledger_lock: tokio::sync::Mutex::new(()),
            }),
        }
    }
}

pub fn router(state: FinanceState) -> Router {
    Router::new()
        .route("/v1/finance/setup", get(setup))
        .route("/v1/finance/conventions", get(conventions))
        .route("/v1/finance/assess", post(assess))
        .route("/v1/finance/jurisdiction", post(jurisdiction))
        .route("/v1/finance/window", post(window))
        .route("/v1/finance/receipts", get(receipts))
        .route("/v1/finance/receipts/:index", get(receipt))
        .route("/v1/finance/receipts/:index/verify", post(verify))
        .route("/v1/foreman/check", post(foreman_check))
        .route("/v1/finance/settle", post(settle))
        .route("/v1/finance/payments", get(payments).post(pay))
        .route("/v1/finance/payments/result", post(payment_result))
        .route("/v1/finance/payments/:reference/poll", post(poll))
        .route("/v1/finance/balances", get(accounts).post(open_account))
        .route("/v1/finance/balances/pay", post(propose_payment))
        .route("/v1/finance/balances/desk", get(desk))
        .route("/v1/finance/balances/deposit", post(deposit))
        .route("/v1/finance/balances/withdraw", post(withdraw))
        .route("/v1/finance/balances/commission", post(commission))
        .with_state(state)
}

// ---------------------------------------------------------------------------------------
// Receipts
// ---------------------------------------------------------------------------------------

/// One file the tool read, with its bytes.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct InputFile {
    pub path: String,
    pub sha256: String,
    pub bytes: String,
}

impl InputFile {
    fn new(path: &str, bytes: String) -> Self {
        InputFile {
            path: path.into(),
            sha256: sha256(bytes.as_bytes()),
            bytes,
        }
    }
}

/// Everything needed to run an answer again and check it is the same.
#[derive(Debug, Clone, Serialize)]
pub struct Receipt {
    pub index: usize,
    /// `assess`, `jurisdiction` or `window`.
    pub operation: String,
    /// The tool's arguments after the command, e.g. `["tool", "window"]`.
    pub args: Vec<String>,
    /// `dcat-ap-plus-finance --version` at the time.
    pub software: String,
    pub files: Vec<InputFile>,
    /// What was written to the tool's standard input, if anything.
    pub stdin: Option<String>,
    pub stdin_sha256: Option<String>,
    /// SHA-256 of the answer's bytes, exactly as the tool wrote them.
    pub answer_sha256: String,
    /// The run's snapshot key, for `assess`.
    pub snapshot_key: Option<String>,
    /// What the answer was about, for the list: a lot name or the records asked about.
    pub subject: String,
}

impl Receipt {
    fn summary(&self) -> Value {
        json!({
            "index": self.index,
            "operation": self.operation,
            "subject": self.subject,
            "software": self.software,
            "answer_sha256": self.answer_sha256,
            "snapshot_key": self.snapshot_key,
            "files": self.files.iter().map(|f| json!({"path": f.path, "sha256": f.sha256})).collect::<Vec<_>>(),
        })
    }
}

// ---------------------------------------------------------------------------------------
// Running the tool
// ---------------------------------------------------------------------------------------

enum ToolError {
    /// The command could not be started at all.
    Missing(String),
    /// It ran and refused: exit status and what it said on standard error.
    Refused(Option<i32>, String),
    Timeout,
    Io(String),
}

impl ToolError {
    fn into_failure(self, command: &[String]) -> Failure {
        match self {
            ToolError::Missing(e) => tool_missing(command, &e),
            // The tool's exit statuses: 3, no payment gateway is configured; 4, the gateway
            // refused or answered something that did not verify.
            ToolError::Refused(Some(3), stderr) => (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({
                    "error": "no_payment_gateway",
                    "blockedBy": "no-payment-gateway",
                    "detail": stderr,
                })),
            ),
            ToolError::Refused(Some(4), stderr) => {
                error(StatusCode::BAD_GATEWAY, "gateway_refused", &stderr)
            }
            ToolError::Refused(_, stderr) => {
                error(StatusCode::UNPROCESSABLE_ENTITY, "finance_refused", &stderr)
            }
            ToolError::Timeout => error(
                StatusCode::GATEWAY_TIMEOUT,
                "finance_timeout",
                "dcat-ap-plus-finance did not answer within two minutes.",
            ),
            ToolError::Io(e) => error(StatusCode::INTERNAL_SERVER_ERROR, "finance_io", &e),
        }
    }
}

/// A scratch directory holding exactly the files of one run, removed when dropped.
struct Workspace {
    dir: PathBuf,
}

static WORKSPACES: AtomicU64 = AtomicU64::new(0);

impl Workspace {
    fn with(files: &[InputFile]) -> Result<Self, ToolError> {
        let n = WORKSPACES.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("olduvai-finance-{}-{n}", std::process::id()));
        let io = |e: std::io::Error| ToolError::Io(format!("workspace {}: {e}", dir.display()));
        std::fs::create_dir_all(&dir).map_err(io)?;
        let ws = Workspace { dir: dir.clone() };
        for f in files {
            std::fs::write(dir.join(&f.path), f.bytes.as_bytes()).map_err(io)?;
        }
        Ok(ws)
    }
}

impl Drop for Workspace {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

impl FinanceState {
    async fn spawn(
        &self,
        args: &[String],
        stdin: Option<&str>,
        cwd: &Path,
    ) -> Result<Vec<u8>, ToolError> {
        use tokio::io::AsyncWriteExt;
        let command = &self.inner.command;
        let (program, rest) = command
            .split_first()
            .ok_or_else(|| ToolError::Missing("OLDUVAI_FINANCE_CMD is empty".into()))?;
        let mut child = tokio::process::Command::new(program)
            .args(rest)
            .args(args)
            .current_dir(cwd)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| ToolError::Missing(e.to_string()))?;
        if let Some(mut pipe) = child.stdin.take() {
            if let Some(text) = stdin {
                pipe.write_all(text.as_bytes())
                    .await
                    .map_err(|e| ToolError::Io(e.to_string()))?;
            }
            drop(pipe);
        }
        let output = tokio::time::timeout(TOOL_TIMEOUT, child.wait_with_output())
            .await
            .map_err(|_| ToolError::Timeout)?
            .map_err(|e| ToolError::Io(e.to_string()))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            // The last line is the tool's own message (`error: …`); a traceback above it is
            // for whoever runs the server, not for the participant.
            let message = stderr
                .lines()
                .rev()
                .find(|l| !l.trim().is_empty())
                .unwrap_or("");
            return Err(ToolError::Refused(
                output.status.code(),
                format!(
                    "dcat-ap-plus-finance exited with {}: {}",
                    output
                        .status
                        .code()
                        .map_or("a signal".into(), |c| c.to_string()),
                    message.trim()
                ),
            ));
        }
        Ok(output.stdout)
    }

    async fn version(&self) -> Result<String, ToolError> {
        let here = std::env::temp_dir();
        let out = self.spawn(&["--version".into()], None, &here).await?;
        Ok(String::from_utf8_lossy(&out).trim().to_string())
    }

    /// Run the tool on `files` (and `stdin`), keep a receipt, and return the parsed answer.
    async fn execute(
        &self,
        participant: &Participant,
        operation: &str,
        args: Vec<String>,
        files: Vec<InputFile>,
        stdin: Option<String>,
        subject: String,
    ) -> Result<(Value, Receipt), Failure> {
        let command = &self.inner.command;
        let software = self.version().await.map_err(|e| e.into_failure(command))?;
        let ws = Workspace::with(&files).map_err(|e| e.into_failure(command))?;
        let out = self
            .spawn(&args, stdin.as_deref(), &ws.dir)
            .await
            .map_err(|e| e.into_failure(command))?;
        drop(ws);
        let answer: Value = serde_json::from_slice(&out).map_err(|e| {
            error(
                StatusCode::BAD_GATEWAY,
                "finance_unreadable",
                &format!("dcat-ap-plus-finance wrote something that is not JSON: {e}"),
            )
        })?;
        let snapshot_key = answer
            .get("snapshot_key")
            .and_then(Value::as_str)
            .map(String::from);
        let mut book = self.inner.receipts.lock().expect("receipts lock");
        let list = book.entry(participant.key().to_string()).or_default();
        let receipt = Receipt {
            index: list.len(),
            operation: operation.into(),
            args,
            software,
            files,
            stdin_sha256: stdin.as_deref().map(|s| sha256(s.as_bytes())),
            stdin,
            answer_sha256: sha256(&out),
            snapshot_key,
            subject,
        };
        list.push(receipt.clone());
        Ok((answer, receipt))
    }

    fn read_data(&self, name: &str) -> Result<String, Failure> {
        let path = self.inner.data.join(name);
        std::fs::read_to_string(&path).map_err(|e| {
            error(
                StatusCode::SERVICE_UNAVAILABLE,
                "finance_data_missing",
                &format!("{}: {e}", path.display()),
            )
        })
    }

    /// The declared tables every request lists, with the participant's sensor additions
    /// appended to `sensors.csv`.
    fn declared(&self, extra: &[Dependency]) -> Result<Vec<InputFile>, Failure> {
        let mut sensors = self.read_data("sensors.csv")?;
        if !sensors.ends_with('\n') {
            sensors.push('\n');
        }
        for d in extra {
            check_name(&d.sensor, "sensor")?;
            check_name(&d.depends_on, "depends_on")?;
            sensors.push_str(&csv_row(&[&d.sensor, &d.depends_on]));
        }
        Ok(vec![
            InputFile::new("conventions.json", self.read_data("conventions.json")?),
            InputFile::new("regions.csv", self.read_data("regions.csv")?),
            InputFile::new("sensors.csv", sensors),
        ])
    }

    fn exchange(&self) -> Result<Exchange, Failure> {
        serde_json::from_str(&self.read_data("exchange.json")?).map_err(|e| {
            error(
                StatusCode::SERVICE_UNAVAILABLE,
                "finance_data_missing",
                &format!("exchange.json: {e}"),
            )
        })
    }
}

/// `exchange.json`: the currency of outlays and levies, and which declared tables are
/// illustrative.
#[derive(Debug, Clone, Deserialize)]
pub struct Exchange {
    pub currency: String,
    pub currency_code: String,
    pub levy_label: String,
    #[serde(default)]
    pub illustrative: Vec<String>,
}

// ---------------------------------------------------------------------------------------
// GET /v1/finance/setup, /v1/finance/conventions
// ---------------------------------------------------------------------------------------

/// What an assessment or a place check will use: the regions, the levy rates, the sensor
/// dependencies, the currency, and the tool's version.
///
/// ⭐ Answers 503 with `blockedBy: no-finance-tool` when the tool cannot be started, so a
/// page names the missing piece instead of offering a form whose every submission fails.
pub async fn setup(
    State(state): State<FinanceState>,
    headers: HeaderMap,
) -> Result<Json<Value>, Failure> {
    require_participant(&headers)?;
    let software = state
        .version()
        .await
        .map_err(|e| e.into_failure(&state.inner.command))?;
    let exchange = state.exchange()?;
    let regions = parse_csv(&state.read_data("regions.csv")?);
    let rates = parse_csv(&state.read_data("tax_rates.csv")?);
    let sensors = parse_csv(&state.read_data("sensors.csv")?);
    let illustrative = exchange.illustrative.clone();
    Ok(Json(json!({
        "software": software,
        "currency": { "iri": exchange.currency, "code": exchange.currency_code },
        "levy_label": exchange.levy_label,
        "illustrative": illustrative,
        "regions": regions,
        "rates": rates.iter().map(|r| json!({
            "activity": r.get("class").map(|c| c.trim_start_matches(&format!("{BASE}activity/")).to_string()),
            "region": r.get("region"),
            "lower": r.get("lower"),
            "upper": r.get("upper"),
            "per_unit": r.get("per_unit"),
            "basis": r.get("basis"),
            "source": r.get("source"),
        })).collect::<Vec<_>>(),
        "sensors": sensors,
        "activities": ACTIVITIES.iter().map(activity_name).collect::<Vec<_>>(),
        "outside": "https://w3id.org/nfdi-de/dcat-ap-plus/finance/OutsideDeclaredRegions",
        "payments": payments_available(&state),
        "declaration": declaration(&illustrative),
    })))
}

/// The constants the exchange publishes: olduvai-core's authored constants and the methods
/// of the place check, each with its value, unit and reason, and the digest of each file.
pub async fn conventions(State(state): State<FinanceState>) -> Result<Json<Value>, Failure> {
    let finance = state.read_data("conventions.json")?;
    let parse = |name: &str, text: &str| -> Result<Value, Failure> {
        serde_json::from_str(text).map_err(|e| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "conventions_unreadable",
                &format!("{name}: {e}"),
            )
        })
    };
    Ok(Json(json!({
        "sets": [
            {
                "name": "olduvai-core",
                "file": "crates/olduvai-core/conventions.json",
                "sha256": sha256(olduvai_core::CONVENTIONS_JSON.as_bytes()),
                "version": env!("CARGO_PKG_VERSION"),
                "about": "The numbers a person chose so the engine would run: evidential weights, floors, extents. A build fails if one drifts from the code.",
                "entries": parse("olduvai-core", olduvai_core::CONVENTIONS_JSON)?,
            },
            {
                "name": "dcat-ap-plus-finance",
                "file": "crates/olduvai-server/data/finance/conventions.json",
                "sha256": sha256(finance.as_bytes()),
                "about": "The methods of the place check, read by the tool from the file the request lists and never chosen by it.",
                "entries": parse("dcat-ap-plus-finance", &finance)?,
            },
        ],
        "declaration": {
            "source": "placeholder",
            "label": "Published conventions",
            "note": "Every value here was chosen by a person and is published with its reason. None is a measurement.",
            "readings": [],
        },
    })))
}

// ---------------------------------------------------------------------------------------
// POST /v1/finance/assess
// ---------------------------------------------------------------------------------------

/// A lot as a participant describes it: who took part, what each step did and cost, which
/// step drew on which, and where and when the steps are claimed to have happened.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lot {
    pub lot: String,
    pub period: String,
    pub parties: Vec<Party>,
    pub steps: Vec<LotStep>,
    #[serde(default)]
    pub uses: Vec<Use>,
    #[serde(default)]
    pub places: Vec<PlaceClaim>,
    #[serde(default)]
    pub evidence: Vec<EvidenceRow>,
    #[serde(default)]
    pub sensors: Vec<Dependency>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Party {
    pub id: String,
    pub label: String,
    /// `firm`, `person` or `public`. A person is never liable for the levy.
    pub kind: PartyKind,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PartyKind {
    Firm,
    Person,
    Public,
}

impl PartyKind {
    fn as_str(self) -> &'static str {
        match self {
            PartyKind::Firm => "firm",
            PartyKind::Person => "person",
            PartyKind::Public => "public",
        }
    }
}

/// A closed interval; `upper` absent means the point `[lower, lower]`.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Band {
    pub lower: f64,
    #[serde(default)]
    pub upper: Option<f64>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuantityUnit {
    Tonnes,
    Bags,
}

impl QuantityUnit {
    fn iri(self) -> &'static str {
        match self {
            QuantityUnit::Tonnes => "http://qudt.org/vocab/unit/TONNE",
            // ⚠️ Not a QUDT unit, and deliberately not converted to tonnes — `units.rs` refuses
            // that conversion too. A step measured in bags carries no levy per tonne, and the
            // tool says so (`unit-mismatch`) rather than guessing a bag's weight.
            QuantityUnit::Bags => "urn:x-olduvai:unit/bag",
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LotStep {
    pub id: String,
    pub party: String,
    pub activity: Activity,
    #[serde(default)]
    pub label: String,
    /// What the step produced or handled; also the base of the levy.
    #[serde(default)]
    pub quantity: Option<Band>,
    pub unit: QuantityUnit,
    /// What the step cost its party, in the exchange's currency.
    #[serde(default)]
    pub outlay: Option<Band>,
    /// `supplied` (a record of the period: an invoice, a ticket) or `assumed` (an estimate).
    /// An assumed outlay is listed in `rests_on` of every value it reaches.
    #[serde(default = "supplied")]
    pub basis: Basis,
    #[serde(default)]
    pub source: String,
}

fn supplied() -> Basis {
    Basis::Supplied
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Basis {
    Supplied,
    Assumed,
}

impl Basis {
    fn as_str(self) -> &'static str {
        match self {
            Basis::Supplied => "supplied",
            Basis::Assumed => "assumed",
        }
    }
}

/// `step` drew `quantity` (in the unit of `uses`) on the output of `uses`.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Use {
    pub step: String,
    pub uses: String,
    pub quantity: Band,
    #[serde(default = "supplied")]
    pub basis: Basis,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PlaceClaim {
    pub step: String,
    pub lon: f64,
    pub lat: f64,
    pub radius: f64,
    pub start: String,
    pub end: String,
    #[serde(default)]
    pub source: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct EvidenceRow {
    pub step: String,
    pub id: String,
    /// `position` or `shadow`.
    pub kind: String,
    pub sensors: Vec<String>,
    #[serde(default)]
    pub time: Option<String>,
    #[serde(default)]
    pub lon: Option<f64>,
    #[serde(default)]
    pub lat: Option<f64>,
    #[serde(default)]
    pub accuracy: Option<f64>,
    #[serde(default)]
    pub bearing_lower: Option<f64>,
    #[serde(default)]
    pub bearing_upper: Option<f64>,
    #[serde(default)]
    pub source: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Dependency {
    pub sensor: String,
    pub depends_on: String,
}

/// The tables of one lot, ready for the tool. Pure: the same lot gives the same bytes.
pub fn lot_tables(
    lot: &Lot,
    ex: &Exchange,
    declared: &[InputFile],
    rates: &str,
) -> Result<Vec<InputFile>, Failure> {
    check_name(&lot.lot, "lot")?;
    let base = format!("{BASE}lot/{}/", lot.lot);
    let party = |id: &str| format!("{base}party/{id}");
    let step = |id: &str| format!("{base}step/{id}");
    let parties: BTreeMap<&str, &Party> = lot.parties.iter().map(|p| (p.id.as_str(), p)).collect();
    let steps: BTreeMap<&str, &LotStep> = lot.steps.iter().map(|s| (s.id.as_str(), s)).collect();
    if parties.len() != lot.parties.len() {
        return Err(bad_lot("two parties share an id"));
    }
    if steps.len() != lot.steps.len() {
        return Err(bad_lot("two steps share an id"));
    }
    if lot.steps.is_empty() {
        return Err(bad_lot("a lot needs at least one step"));
    }
    let unknown = |what: &str, id: &str| bad_lot(&format!("no {what} with the id {id:?}"));

    let mut agents = csv_row(&["iri", "kind", "label"]);
    for p in &lot.parties {
        check_name(&p.id, "party id")?;
        agents.push_str(&csv_row(&[&party(&p.id), p.kind.as_str(), &p.label]));
    }

    let mut activities = csv_row(&[
        "iri",
        "agent",
        "class",
        "output_lower",
        "output_upper",
        "output_unit",
        "measure_lower",
        "measure_upper",
        "measure_unit",
        "label",
    ]);
    let mut direct = csv_row(&[
        "activity",
        "dimension",
        "lower",
        "upper",
        "unit",
        "basis",
        "source",
    ]);
    for s in &lot.steps {
        check_name(&s.id, "step id")?;
        if !parties.contains_key(s.party.as_str()) {
            return Err(unknown("party", &s.party));
        }
        let (lo, hi, unit) = match s.quantity {
            Some(q) => (num(q.lower), opt(q.upper), s.unit.iri().to_string()),
            None => (String::new(), String::new(), String::new()),
        };
        let class = format!("{BASE}activity/{}", activity_name(&s.activity));
        activities.push_str(&csv_row(&[
            &step(&s.id),
            &party(&s.party),
            &class,
            &lo,
            &hi,
            &unit,
            &lo,
            &hi,
            &unit,
            &s.label,
        ]));
        if let Some(o) = s.outlay {
            direct.push_str(&csv_row(&[
                &step(&s.id),
                &format!("{BASE}dimension/outlay"),
                &num(o.lower),
                &opt(o.upper),
                &ex.currency,
                s.basis.as_str(),
                &s.source,
            ]));
        }
    }

    let mut flows = csv_row(&["consumer", "producer", "lower", "upper", "unit", "basis"]);
    for u in &lot.uses {
        let producer = steps
            .get(u.uses.as_str())
            .ok_or_else(|| unknown("step", &u.uses))?;
        if !steps.contains_key(u.step.as_str()) {
            return Err(unknown("step", &u.step));
        }
        flows.push_str(&csv_row(&[
            &step(&u.step),
            &step(&u.uses),
            &num(u.quantity.lower),
            &opt(u.quantity.upper),
            producer.unit.iri(),
            u.basis.as_str(),
        ]));
    }

    let mut places = csv_row(&["activity", "lon", "lat", "radius", "start", "end", "source"]);
    for p in &lot.places {
        if !steps.contains_key(p.step.as_str()) {
            return Err(unknown("step", &p.step));
        }
        places.push_str(&csv_row(&[
            &step(&p.step),
            &num(p.lon),
            &num(p.lat),
            &num(p.radius),
            &p.start,
            &p.end,
            &p.source,
        ]));
    }

    let mut evidence = csv_row(&[
        "activity",
        "id",
        "kind",
        "sensors",
        "time",
        "lon",
        "lat",
        "accuracy",
        "bearing_lower",
        "bearing_upper",
        "source",
    ]);
    for e in &lot.evidence {
        if !steps.contains_key(e.step.as_str()) {
            return Err(unknown("step", &e.step));
        }
        for s in &e.sensors {
            check_name(s, "sensor")?;
        }
        evidence.push_str(&csv_row(&[
            &step(&e.step),
            &e.id,
            &e.kind,
            &e.sensors.join(" "),
            e.time.as_deref().unwrap_or(""),
            &opt(e.lon),
            &opt(e.lat),
            &opt(e.accuracy),
            &opt(e.bearing_lower),
            &opt(e.bearing_upper),
            &e.source,
        ]));
    }

    let dimensions = csv_row(&["iri", "unit", "quantity_kind", "label"])
        + &csv_row(&[
            &format!("{BASE}dimension/outlay"),
            &ex.currency,
            "http://qudt.org/vocab/quantitykind/Currency",
            "Monetary outlay",
        ]);

    let mut inputs = String::from(
        "agents = \"agents.csv\"\nactivities = \"activities.csv\"\nflows = \"flows.csv\"\n\
         dimensions = \"dimensions.csv\"\ndirect_costs = \"direct_costs.csv\"\n\
         regions = \"regions.csv\"\n",
    );
    if !lot.places.is_empty() {
        inputs.push_str("places = \"places.csv\"\n");
        if !lot.evidence.is_empty() {
            inputs.push_str("evidence = \"evidence.csv\"\nsensors = \"sensors.csv\"\n");
        }
    }
    let config = format!(
        "[catalogue]\nbase = {base:?}\ntitle = {title:?}\n\
         description = \"Embodied outlay, cost statements and levy of one lot along its record.\"\n\
         publisher = \"{BASE}exchange\"\npublisher_name = \"Olduvai Exchange\"\nperiod = {period:?}\n\n\
         [inputs]\n{inputs}\n\
         [tax]\ndimension = \"{BASE}dimension/levy\"\ncurrency = {currency:?}\nrates = \"tax_rates.csv\"\n\
         label = {label:?}\n",
        title = format!("Lot {}", lot.lot),
        period = lot.period,
        currency = ex.currency,
        label = ex.levy_label,
    );

    let mut files = declared.to_vec();
    files.extend([
        InputFile::new("config.toml", config),
        InputFile::new("agents.csv", agents),
        InputFile::new("activities.csv", activities),
        InputFile::new("flows.csv", flows),
        InputFile::new("dimensions.csv", dimensions),
        InputFile::new("direct_costs.csv", direct),
        InputFile::new("tax_rates.csv", rates.to_string()),
    ]);
    if !lot.places.is_empty() {
        files.push(InputFile::new("places.csv", places));
        if !lot.evidence.is_empty() {
            files.push(InputFile::new("evidence.csv", evidence));
        }
    }
    Ok(files)
}

pub async fn assess(
    State(state): State<FinanceState>,
    headers: HeaderMap,
    Json(lot): Json<Lot>,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let ex = state.exchange()?;
    let declared = state.declared(&lot.sensors)?;
    let rates = state.read_data("tax_rates.csv")?;
    let files = lot_tables(&lot, &ex, &declared, &rates)?;
    let (answer, receipt) = state
        .execute(
            &participant,
            "assess",
            vec!["statements".into(), "config.toml".into()],
            files,
            None,
            format!("lot {}", lot.lot),
        )
        .await?;
    Ok(Json(json!({
        "result": answer,
        "base": format!("{BASE}lot/{}/", lot.lot),
        "currency": ex.currency_code,
        "receipt": receipt.summary(),
        "declaration": declaration(&ex.illustrative),
    })))
}

// ---------------------------------------------------------------------------------------
// POST /v1/finance/jurisdiction, /v1/finance/window
// ---------------------------------------------------------------------------------------

/// Records to ask a tool about, each a claim and its evidence, in the tool's own shape.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PlaceRequest {
    pub records: Vec<PlaceRecord>,
    #[serde(default)]
    pub sensors: Vec<Dependency>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PlaceRecord {
    pub record: String,
    pub claim: Value,
    #[serde(default)]
    pub evidence: Vec<Value>,
}

/// The K1 request for `tool`: the files with their digests, and the records. Pure.
pub fn tool_request(tool: &str, files: &[InputFile], records: &[PlaceRecord]) -> String {
    let gives = if tool == "window" {
        "window_held"
    } else {
        "jurisdiction"
    };
    let request = json!({
        "tool": tool,
        "takes": ["claim", "evidence"],
        "gives": [gives],
        "files": files.iter().map(|f| json!({"path": f.path, "sha256": f.sha256})).collect::<Vec<_>>(),
        "records": records.iter().map(|r| json!({
            "record": r.record,
            "inputs": {"claim": r.claim, "evidence": r.evidence},
        })).collect::<Vec<_>>(),
    });
    serde_json::to_string(&request).expect("a request serialises")
}

async fn place_tool(
    state: FinanceState,
    headers: HeaderMap,
    tool: &str,
    body: PlaceRequest,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    if body.records.is_empty() {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "no_records",
            "Ask about at least one record.",
        ));
    }
    let ex = state.exchange()?;
    let files = state.declared(&body.sensors)?;
    let stdin = tool_request(tool, &files, &body.records);
    let subject = body
        .records
        .iter()
        .map(|r| r.record.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    let (answer, receipt) = state
        .execute(
            &participant,
            tool,
            vec!["tool".into(), tool.into()],
            files,
            Some(stdin),
            subject,
        )
        .await?;
    Ok(Json(json!({
        "answers": answer.get("answers").cloned().unwrap_or(Value::Array(vec![])),
        "receipt": receipt.summary(),
        "declaration": declaration(&ex.illustrative),
    })))
}

pub async fn jurisdiction(
    State(state): State<FinanceState>,
    headers: HeaderMap,
    Json(body): Json<PlaceRequest>,
) -> Result<Json<Value>, Failure> {
    place_tool(state, headers, "jurisdiction", body).await
}

pub async fn window(
    State(state): State<FinanceState>,
    headers: HeaderMap,
    Json(body): Json<PlaceRequest>,
) -> Result<Json<Value>, Failure> {
    place_tool(state, headers, "window", body).await
}

// ---------------------------------------------------------------------------------------
// Receipts
// ---------------------------------------------------------------------------------------

pub async fn receipts(
    State(state): State<FinanceState>,
    headers: HeaderMap,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let book = state.inner.receipts.lock().expect("receipts lock");
    let list = book
        .get(participant.key())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    Ok(Json(json!({
        "receipts": list.iter().map(Receipt::summary).collect::<Vec<_>>(),
        "declaration": {
            "source": "instrument",
            "label": "Finance receipts",
            "note": "Each receipt keeps every file the tool read, the request, and the digest of the answer, so anyone can run it again and compare. They are held in memory until the ledger exists, and are lost when the server restarts.",
            "readings": [],
        },
    })))
}

fn find_receipt(
    state: &FinanceState,
    participant: &Participant,
    index: usize,
) -> Result<Receipt, Failure> {
    let book = state.inner.receipts.lock().expect("receipts lock");
    book.get(participant.key())
        .and_then(|l| l.get(index))
        .cloned()
        .ok_or_else(|| {
            error(
                StatusCode::NOT_FOUND,
                "no_receipt",
                &format!("No receipt {index}."),
            )
        })
}

pub async fn receipt(
    State(state): State<FinanceState>,
    headers: HeaderMap,
    UrlPath(index): UrlPath<usize>,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let r = find_receipt(&state, &participant, index)?;
    Ok(Json(serde_json::to_value(r).expect("a receipt serialises")))
}

/// Run a receipt again, from its own bytes, and compare the answer's digest.
///
/// ⭐ A mismatch is reported, never repaired: it means the tool or its version changed, and
/// that is exactly what a reader of an old answer needs to know.
pub async fn verify(
    State(state): State<FinanceState>,
    headers: HeaderMap,
    UrlPath(index): UrlPath<usize>,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let r = find_receipt(&state, &participant, index)?;
    let command = &state.inner.command;
    let software = state.version().await.map_err(|e| e.into_failure(command))?;
    for f in &r.files {
        if sha256(f.bytes.as_bytes()) != f.sha256 {
            return Err(error(
                StatusCode::CONFLICT,
                "receipt_altered",
                &format!("{} no longer matches its digest", f.path),
            ));
        }
    }
    let ws = Workspace::with(&r.files).map_err(|e| e.into_failure(command))?;
    let out = state
        .spawn(&r.args, r.stdin.as_deref(), &ws.dir)
        .await
        .map_err(|e| e.into_failure(command))?;
    let recomputed = sha256(&out);
    Ok(Json(json!({
        "index": r.index,
        "matches": recomputed == r.answer_sha256,
        "answer_sha256": r.answer_sha256,
        "recomputed_sha256": recomputed,
        "software_then": r.software,
        "software_now": software,
    })))
}

// ---------------------------------------------------------------------------------------
// POST /v1/foreman/check
// ---------------------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CheckRequest {
    pub cycle: Cycle,
    #[serde(default)]
    pub ancestry: Ancestry,
}

/// `foreman::check_cycle_with` over a cycle the participant holds. Pure; nothing is stored.
pub async fn foreman_check(
    headers: HeaderMap,
    Json(body): Json<CheckRequest>,
) -> Result<Json<Value>, Failure> {
    require_participant(&headers)?;
    let with = foreman::check_cycle_with(&body.cycle, &body.ancestry);
    let without = foreman::check_cycle(&body.cycle);
    Ok(Json(json!({
        "coherence": with,
        // ⭐ Both, so a page can show what the declared dependencies changed — and that the
        // change only ever runs one way.
        "without_ancestry": { "closure": without.closure, "disjoint_sources": without.disjoint_sources },
    })))
}

// ---------------------------------------------------------------------------------------
// POST /v1/finance/settle, the payments
// ---------------------------------------------------------------------------------------

/// A sale of a lot: who sells (a party of the lot), who buys, and the lines at agreed prices.
///
/// Quantities and prices are passed to the tool as they were sent, so the tool's own decimal
/// arithmetic decides every amount and its message names any field it cannot read.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Sale {
    pub sale: String,
    /// The id of the selling party in the lot.
    pub seller: String,
    pub buyer: String,
    pub lines: Vec<SaleLine>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SaleLine {
    pub item: String,
    pub quantity: Value,
    pub unit: String,
    pub unit_price: Value,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SettleRequest {
    pub lot: Lot,
    pub sale: Sale,
}

/// The sale in the tool's shape: the seller named by the IRI the lot's tables give it.
pub fn sale_json(lot: &Lot, sale: &Sale) -> Result<Value, Failure> {
    check_name(&sale.sale, "sale")?;
    if !lot.parties.iter().any(|p| p.id == sale.seller) {
        return Err(bad_lot(&format!(
            "no party with the id {:?} sells",
            sale.seller
        )));
    }
    Ok(json!({
        "sale": format!("{}-{}", lot.lot, sale.sale),
        "seller": format!("{BASE}lot/{}/party/{}", lot.lot, sale.seller),
        "buyer": sale.buyer,
        "lines": sale.lines,
    }))
}

impl FinanceState {
    fn lot_files(&self, lot: &Lot) -> Result<Vec<InputFile>, Failure> {
        let ex = self.exchange()?;
        let declared = self.declared(&lot.sensors)?;
        let rates = self.read_data("tax_rates.csv")?;
        lot_tables(lot, &ex, &declared, &rates)
    }

    fn ledger(&self) -> Result<String, Failure> {
        self.inner
            .ledger
            .as_ref()
            .map(|p| p.to_string_lossy().into_owned())
            .ok_or_else(|| {
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({
                        "error": "no_durable_ledger",
                        "blockedBy": "no-durable-ledger",
                        "detail": "OLDUVAI_STATE_DIR is not set, so there is nowhere durable to record a payment, and none is taken.",
                    })),
                )
            })
    }

    /// Run an act on the ledger: one at a time, no receipt, the answer parsed.
    async fn act(
        &self,
        args: Vec<String>,
        files: Vec<InputFile>,
        stdin: Option<String>,
    ) -> Result<Value, Failure> {
        let command = &self.inner.command;
        let _one = self.inner.ledger_lock.lock().await;
        let ws = Workspace::with(&files).map_err(|e| e.into_failure(command))?;
        let out = self
            .spawn(&args, stdin.as_deref(), &ws.dir)
            .await
            .map_err(|e| e.into_failure(command))?;
        serde_json::from_slice(&out).map_err(|e| {
            error(
                StatusCode::BAD_GATEWAY,
                "finance_unreadable",
                &format!("dcat-ap-plus-finance wrote something that is not JSON: {e}"),
            )
        })
    }
}

/// Who is paying, as the ledger names them: a digest of the session, never the token.
fn payer(who: &Participant) -> String {
    sha256(who.key().as_bytes())[..16].to_string()
}

/// Whether payments can be taken, and what is missing if not. Reads which variables are set,
/// never their values.
fn payments_available(state: &FinanceState) -> Value {
    let gateway = [
        "PAYNOW_INTEGRATION_ID",
        "PAYNOW_INTEGRATION_KEY",
        "PAYNOW_RESULT_URL",
        "PAYNOW_RETURN_URL",
        "PAYNOW_CURRENCY",
    ]
    .iter()
    .filter(|n| std::env::var_os(n).map_or(true, |v| v.is_empty()))
    .map(|n| n.to_string())
    .collect::<Vec<_>>();
    json!({
        "ledger": state.inner.ledger.is_some(),
        "gateway": gateway.is_empty(),
        "missing": gateway,
        "currency": std::env::var("PAYNOW_CURRENCY").ok(),
        "methods": ["web", "ecocash", "onemoney", "innbucks", "omari"],
    })
}

/// The invoice of a sale of a lot. Deterministic, so it is receipted.
pub async fn settle(
    State(state): State<FinanceState>,
    headers: HeaderMap,
    Json(req): Json<SettleRequest>,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let sale = sale_json(&req.lot, &req.sale)?;
    let files = state.lot_files(&req.lot)?;
    let (answer, receipt) = state
        .execute(
            &participant,
            "settle",
            vec!["settle".into(), "config.toml".into()],
            files,
            Some(sale.to_string()),
            format!("sale {}", sale["sale"].as_str().unwrap_or_default()),
        )
        .await?;
    let ex = state.exchange()?;
    Ok(Json(json!({
        "invoice": answer,
        "receipt": receipt.summary(),
        "payments": payments_available(&state),
        "declaration": declaration(&ex.illustrative),
    })))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PayRequest {
    pub lot: Lot,
    pub sale: Sale,
    /// `web`, or a wallet: `ecocash`, `onemoney`, `innbucks`, `omari`.
    pub method: String,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
}

/// Initiate the collection of a sale's invoice. The tool settles the sale again itself, so the
/// amount asked of the gateway is never one a client sent.
pub async fn pay(
    State(state): State<FinanceState>,
    headers: HeaderMap,
    Json(req): Json<PayRequest>,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let ledger = state.ledger()?;
    let sale = sale_json(&req.lot, &req.sale)?;
    let files = state.lot_files(&req.lot)?;
    let stdin = json!({
        "sale": sale,
        "method": req.method,
        "payer": payer(&participant),
        "phone": req.phone,
        "email": req.email,
    });
    let answer = state
        .act(
            vec![
                "pay".into(),
                "config.toml".into(),
                "--ledger".into(),
                ledger,
            ],
            files,
            Some(stdin.to_string()),
        )
        .await?;
    Ok(Json(answer))
}

/// This participant's payments.
pub async fn payments(
    State(state): State<FinanceState>,
    headers: HeaderMap,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let ledger = state.ledger()?;
    let answer = state
        .act(
            vec![
                "payments".into(),
                "--ledger".into(),
                ledger,
                "--payer".into(),
                payer(&participant),
            ],
            vec![],
            None,
        )
        .await?;
    Ok(Json(json!({
        "chain": answer["chain"],
        "payments": answer["payments"],
        "available": payments_available(&state),
    })))
}

/// Ask the gateway for the status of one of this participant's payments.
pub async fn poll(
    State(state): State<FinanceState>,
    headers: HeaderMap,
    UrlPath(reference): UrlPath<String>,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let ledger = state.ledger()?;
    let mine = state
        .act(
            vec![
                "payments".into(),
                "--ledger".into(),
                ledger.clone(),
                "--payer".into(),
                payer(&participant),
            ],
            vec![],
            None,
        )
        .await?;
    let owned = mine["payments"]
        .as_array()
        .is_some_and(|ps| ps.iter().any(|p| p["reference"] == reference.as_str()));
    if !owned {
        return Err(error(
            StatusCode::NOT_FOUND,
            "no_such_payment",
            "You initiated no payment with that reference.",
        ));
    }
    let answer = state
        .act(
            vec!["poll".into(), reference, "--ledger".into(), ledger],
            vec![],
            None,
        )
        .await?;
    Ok(Json(answer))
}

// ---------------------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------------------

impl FinanceState {
    /// The ledger of the accounts: a file of its own beside the payment ledger.
    fn accounts_ledger(&self) -> Result<String, Failure> {
        let payments = PathBuf::from(self.ledger()?);
        Ok(payments
            .with_file_name("accounts.jsonl")
            .to_string_lossy()
            .into_owned())
    }
}

/// This participant's accounts: balances, the payments proposed to or by them that can still
/// close, and the trades derived from the agreements. ⭐ The tool is asked as this owner, so
/// the answer holds no balance of anyone else.
pub async fn accounts(
    State(state): State<FinanceState>,
    headers: HeaderMap,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let ledger = state.accounts_ledger()?;
    let owner = payer(&participant);
    let answer = state
        .act(
            vec![
                "accounts".into(),
                "--ledger".into(),
                ledger,
                "--owner".into(),
                owner.clone(),
            ],
            vec![],
            None,
        )
        .await?;
    Ok(Json(json!({
        "owner": owner,
        "chain": answer["chain"],
        "accounts": answer["accounts"],
        "proposals": answer["proposals"],
        "trades": answer["trades"],
    })))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OpenAccount {
    /// A three-letter currency code.
    pub currency: String,
    /// A further label is a further unit of the participant's cash. `main` when absent.
    #[serde(default)]
    pub label: Option<String>,
}

/// Open an account of this participant. The owner is never one a client sent.
pub async fn open_account(
    State(state): State<FinanceState>,
    headers: HeaderMap,
    Json(req): Json<OpenAccount>,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let ledger = state.accounts_ledger()?;
    let answer = state
        .act(
            vec![
                "account-open".into(),
                payer(&participant),
                req.currency,
                "--label".into(),
                req.label.unwrap_or_else(|| "main".into()),
                "--ledger".into(),
                ledger,
            ],
            vec![],
            None,
        )
        .await?;
    Ok(Json(json!({
        "account": answer["account"],
        "currency": answer["currency"],
    })))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PaymentProposal {
    /// The account that pays.
    pub from: String,
    /// The account that receives.
    pub to: String,
    /// The amount, as text, such as `50.00`.
    pub amount: String,
}

/// Propose that one account pays another. Nothing moves until the other owner proposes the
/// same payment. ⭐ The tool computes the split from both balances; the answer says only
/// whether the two proposals agreed, so neither owner is shown what the other holds.
pub async fn propose_payment(
    State(state): State<FinanceState>,
    headers: HeaderMap,
    Json(req): Json<PaymentProposal>,
) -> Result<Json<Value>, Failure> {
    let participant = require_participant(&headers)?;
    let ledger = state.accounts_ledger()?;
    let stdin = json!({
        "by": payer(&participant),
        "pay": {"from": req.from, "to": req.to, "amount": req.amount},
    });
    let answer = state
        .act(
            vec!["propose".into(), "--ledger".into(), ledger],
            vec![],
            Some(stdin.to_string()),
        )
        .await?;
    Ok(Json(json!({
        "proposal": answer["proposal"]["seq"],
        "agreed": !answer["agreement"].is_null(),
        "differs": !answer["differs"].is_null(),
    })))
}

/// The operator a request comes from. ⚠️ The account is the one the gate resolved from the
/// session (`accounts::gate`), never a field of the request. Without the gate there is none,
/// and the money desk refuses.
fn require_operator(account: Option<&Extension<Account>>) -> Result<&Account, Failure> {
    match account {
        Some(Extension(account)) if account.role == Role::Operator => Ok(account),
        _ => Err(error(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Money comes in and goes out through an operator of the exchange.",
        )),
    }
}

/// What the exchange holds against what came in and went out, by currency. ⭐ No account and
/// no balance of any participant is in the answer: an operator sees nobody's records.
pub async fn desk(
    State(state): State<FinanceState>,
    account: Option<Extension<Account>>,
) -> Result<Json<Value>, Failure> {
    require_operator(account.as_ref())?;
    let ledger = state.accounts_ledger()?;
    let answer = state
        .act(
            vec!["accounts".into(), "--ledger".into(), ledger],
            vec![],
            None,
        )
        .await?;
    Ok(Json(json!({
        "chain": answer["chain"],
        "totals": answer["totals"],
        "accounts": answer["accounts"].as_array().map_or(0, Vec::len),
    })))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Deposit {
    /// The account the money came in for, as its owner gave it.
    pub account: String,
    pub amount: String,
    /// The reference of the payment that brought it in, when the gateway collected it.
    #[serde(default)]
    pub payment: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

/// Record money that came in for an account. With a payment's reference the tool checks that
/// the gateway signed it as paid and that it backs no more than it brought in; without one
/// the deposit is stated by this operator, and the totals show it apart.
pub async fn deposit(
    State(state): State<FinanceState>,
    account: Option<Extension<Account>>,
    Json(req): Json<Deposit>,
) -> Result<Json<Value>, Failure> {
    let operator = require_operator(account.as_ref())?;
    let ledger = state.accounts_ledger()?;
    let mut args = vec![
        "deposit".to_string(),
        req.account,
        req.amount,
        "--ledger".into(),
        ledger,
        "--note".into(),
        req.note.unwrap_or_default(),
    ];
    match req.payment.filter(|p| !p.trim().is_empty()) {
        Some(reference) => args.extend([
            "--payment".into(),
            reference,
            "--payments".into(),
            state.ledger()?,
        ]),
        None => args.extend(["--stated-by".into(), format!("operator {}", operator.id)]),
    }
    let answer = state.act(args, vec![], None).await?;
    Ok(Json(json!({
        "account": answer["account"],
        "amount": answer["amount"],
        "basis": answer["basis"],
    })))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Withdrawal {
    pub account: String,
    pub amount: String,
    /// The reference of the transfer that paid it out.
    pub transfer: String,
}

/// Record that an amount was paid out of an account. The tool refuses more than the account
/// holds, and says no more about the balance than that.
pub async fn withdraw(
    State(state): State<FinanceState>,
    account: Option<Extension<Account>>,
    Json(req): Json<Withdrawal>,
) -> Result<Json<Value>, Failure> {
    require_operator(account.as_ref())?;
    let ledger = state.accounts_ledger()?;
    let answer = state
        .act(
            vec![
                "withdraw".into(),
                req.account,
                req.amount,
                req.transfer,
                "--ledger".into(),
                ledger,
            ],
            vec![],
            None,
        )
        .await?;
    Ok(Json(json!({
        "account": answer["account"],
        "amount": answer["amount"],
        "transfer": answer["transfer"],
    })))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CommissionRequest {
    /// The share of what was received, as text, such as `0.001`.
    pub rate: String,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub to: Option<String>,
}

/// A commission on what each owner received through agreements, computed after the fact.
/// ⚠️ A statement of what is owed. Nothing is charged, moved or written.
pub async fn commission(
    State(state): State<FinanceState>,
    account: Option<Extension<Account>>,
    Json(req): Json<CommissionRequest>,
) -> Result<Json<Value>, Failure> {
    require_operator(account.as_ref())?;
    let ledger = state.accounts_ledger()?;
    let mut args = vec![
        "commission".to_string(),
        req.rate,
        "--ledger".into(),
        ledger,
    ];
    for (flag, day) in [("--from", req.from), ("--to", req.to)] {
        if let Some(day) = day.filter(|d| !d.trim().is_empty()) {
            args.extend([flag.to_string(), day]);
        }
    }
    Ok(Json(state.act(args, vec![], None).await?))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ResultPost {
    /// The gateway's form body, exactly as it was posted.
    pub body: String,
}

/// A status the gateway posted to the result URL. ⚠️ No participant: the gateway signs its
/// messages, and the tool reads none whose hash does not verify, then confirms by polling.
pub async fn payment_result(
    State(state): State<FinanceState>,
    Json(post): Json<ResultPost>,
) -> Result<Json<Value>, Failure> {
    let ledger = state.ledger()?;
    if post.body.len() > 16 * 1024 {
        return Err(error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "too_large",
            "not a gateway status",
        ));
    }
    let answer = state
        .act(
            vec!["payment-result".into(), "--ledger".into(), ledger],
            vec![],
            Some(post.body),
        )
        .await?;
    Ok(Json(
        json!({ "reference": answer["reference"], "state": answer["state"] }),
    ))
}

// ---------------------------------------------------------------------------------------
// Shaping
// ---------------------------------------------------------------------------------------

fn declaration(illustrative: &[String]) -> Value {
    let caveat = if illustrative.is_empty() {
        String::new()
    } else {
        format!(
            " ⚠️ {} {} illustrative: no declared table has been adopted, so no levy shown here is owed.",
            illustrative.join(" and "),
            if illustrative.len() == 1 { "is" } else { "are" }
        )
    };
    json!({
        "source": "asserted",
        "label": "dcat-ap-plus-finance",
        "note": format!(
            "Computed by dcat-ap-plus-finance from what you enter: the arithmetic can be repeated by anyone from the receipt, but the outlays, quantities, claims and evidence are your word, and every value lists what it rests on.{caveat}"
        ),
        "readings": [],
    })
}

fn activity_name(a: &Activity) -> String {
    serde_json::to_value(a)
        .ok()
        .and_then(|v| v.as_str().map(String::from))
        .expect("an activity serialises to its name")
}

pub(crate) fn sha256(bytes: &[u8]) -> String {
    use std::fmt::Write;
    Sha256::digest(bytes)
        .iter()
        .fold(String::with_capacity(64), |mut out, b| {
            let _ = write!(out, "{b:02x}");
            out
        })
}

/// Names that become part of an IRI or a sensor list: lowercase letters, digits, `-`, `_`.
fn check_name(name: &str, what: &str) -> Result<(), Failure> {
    let ok = !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_');
    if ok {
        Ok(())
    } else {
        Err(bad_lot(&format!(
            "{what} {name:?} must be 1 to 64 lowercase letters, digits, '-' or '_'"
        )))
    }
}

fn bad_lot(detail: &str) -> Failure {
    error(StatusCode::BAD_REQUEST, "bad_lot", detail)
}

fn num(v: f64) -> String {
    // Shortest round-trip form: the tool reads back exactly the number that was sent.
    format!("{v}")
}

fn opt(v: Option<f64>) -> String {
    v.map(num).unwrap_or_default()
}

/// One CSV row, quoting a field only when it must be quoted.
fn csv_row(fields: &[&str]) -> String {
    let mut line = fields
        .iter()
        .map(|f| {
            if f.contains([',', '"', '\n', '\r']) {
                format!("\"{}\"", f.replace('"', "\"\""))
            } else {
                (*f).to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(",");
    line.push('\n');
    line
}

/// A small CSV reader for the declared tables (quoted fields, doubled quotes).
fn parse_csv(text: &str) -> Vec<BTreeMap<String, String>> {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let (mut row, mut field, mut quoted) = (Vec::new(), String::new(), false);
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match (c, quoted) {
            ('"', true) if chars.peek() == Some(&'"') => {
                field.push('"');
                chars.next();
            }
            ('"', _) => quoted = !quoted,
            (',', false) => row.push(std::mem::take(&mut field)),
            ('\n', false) => {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
            }
            ('\r', false) => {}
            (c, _) => field.push(c),
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    let mut it = rows.into_iter();
    let header = it.next().unwrap_or_default();
    it.filter(|r| r.iter().any(|f| !f.is_empty()))
        .map(|r| header.iter().cloned().zip(r).collect())
        .collect()
}

fn require_participant(headers: &HeaderMap) -> Result<Participant, Failure> {
    Participant::from_headers(headers).ok_or_else(|| {
        error(
            StatusCode::UNAUTHORIZED,
            "unauthenticated",
            "No participant. Identity on the exchange is a ledger participant, and that service \
             is not built.",
        )
    })
}

fn tool_missing(command: &[String], cause: &str) -> Failure {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({
            "error": "no_finance_tool",
            "blockedBy": "no-finance-tool",
            "detail": format!(
                "`{}` could not be started ({cause}). Install dcat-ap-plus-finance or set OLDUVAI_FINANCE_CMD.",
                command.join(" ")
            ),
        })),
    )
}

fn error(status: StatusCode, code: &str, detail: &str) -> Failure {
    (status, Json(json!({ "error": code, "detail": detail })))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exchange() -> Exchange {
        Exchange {
            currency: "http://qudt.org/vocab/currency/USD".into(),
            currency_code: "USD".into(),
            levy_label: "levy".into(),
            illustrative: vec![],
        }
    }

    fn lot() -> Lot {
        serde_json::from_value(json!({
            "lot": "maize-a",
            "period": "2026-12",
            "parties": [
                {"id": "farm", "label": "Own holding, \"north\" plot", "kind": "person"},
                {"id": "haulier", "label": "Haulier", "kind": "firm"}
            ],
            "steps": [
                {"id": "harvest", "party": "farm", "activity": "harvested", "label": "Harvest",
                 "quantity": {"lower": 10, "upper": 12}, "unit": "tonnes",
                 "outlay": {"lower": 500, "upper": 700}, "basis": "assumed", "source": "own estimate"},
                {"id": "deliver", "party": "haulier", "activity": "delivered",
                 "quantity": {"lower": 10, "upper": 12}, "unit": "tonnes",
                 "outlay": {"lower": 180}, "source": "haulage note"}
            ],
            "uses": [{"step": "deliver", "uses": "harvest", "quantity": {"lower": 10, "upper": 12}}],
            "places": [{"step": "deliver", "lon": 29.8, "lat": -19.45, "radius": 100,
                        "start": "2026-12-09T06:00:00Z", "end": "2026-12-09T12:00:00Z"}],
            "evidence": [{"step": "deliver", "id": "fix-1", "kind": "position", "sensors": ["gps"],
                          "time": "2026-12-09T08:00:00Z", "lon": 29.8001, "lat": -19.4501, "accuracy": 10}]
        }))
        .unwrap()
    }

    fn file<'a>(files: &'a [InputFile], name: &str) -> &'a str {
        &files.iter().find(|f| f.path == name).unwrap().bytes
    }

    // --- through the router ---

    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    fn req(method: &str, path: &str, body: Option<Value>) -> Request<Body> {
        Request::builder()
            .method(method)
            .uri(path)
            .header("authorization", "Bearer farm-1")
            .header("content-type", "application/json")
            .body(body.map_or(Body::empty(), |b| Body::from(b.to_string())))
            .unwrap()
    }

    async fn send(app: &Router, r: Request<Body>) -> (StatusCode, Value) {
        let res = app.clone().oneshot(r).await.expect("router");
        let status = res.status();
        let bytes = res.into_body().collect().await.expect("body").to_bytes();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    fn data() -> PathBuf {
        PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/data/finance"))
    }

    #[tokio::test]
    async fn a_missing_tool_is_a_named_gate_not_a_failure() {
        let app = router(FinanceState::with(
            vec!["no-such-finance-tool-xyz".into()],
            data(),
        ));
        let (status, body) = send(&app, req("GET", "/v1/finance/setup", None)).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(body["blockedBy"], "no-finance-tool");
    }

    #[tokio::test]
    async fn conventions_need_no_tool_and_publish_both_sets() {
        let app = router(FinanceState::with(
            vec!["no-such-finance-tool-xyz".into()],
            data(),
        ));
        let (status, body) = send(&app, req("GET", "/v1/finance/conventions", None)).await;
        assert_eq!(status, StatusCode::OK);
        let sets = body["sets"].as_array().unwrap();
        assert_eq!(sets.len(), 2);
        assert!(sets[1]["entries"]
            .as_array()
            .unwrap()
            .iter()
            .any(|e| e["name"] == "places.alpha"));
    }

    #[tokio::test]
    async fn the_foreman_check_merges_sources_that_share_a_handset() {
        let app = router(FinanceState::with(vec![], data()));
        let leg = |name: &str, v: f64, source: &str, sensor: &str| {
            json!({
                "name": name,
                "implied": {"value": v, "unit": "tonnes", "source": source, "precision": 0.02},
                "sensors": [sensor],
            })
        };
        let body = json!({
            "cycle": {"name": "holding", "legs": [
                leg("gps", 40.0, "instrument", "gps"), leg("tower", 18.0, "third_party", "cell")
            ]},
            "ancestry": {"depends_on": {"gps": ["handset"], "cell": ["handset"]}},
        });
        let (status, out) = send(&app, req("POST", "/v1/foreman/check", Some(body))).await;
        assert_eq!(status, StatusCode::OK, "{out}");
        assert_eq!(out["coherence"]["closure"], "contested");
        assert_eq!(out["without_ancestry"]["closure"], "incoherent");
    }

    fn sale(seller: &str) -> Sale {
        serde_json::from_value(json!({
            "sale": "s-1", "seller": seller, "buyer": "Gweru Mills",
            "lines": [{"item": "maize", "quantity": "10", "unit": "t", "unit_price": "250"}]
        }))
        .unwrap()
    }

    #[test]
    fn a_sale_names_its_seller_by_the_lot_s_iri() {
        let s = sale_json(&lot(), &sale("haulier")).unwrap();
        assert_eq!(s["sale"], "maize-a-s-1");
        assert_eq!(s["seller"], "urn:x-olduvai:lot/maize-a/party/haulier");
        assert_eq!(s["lines"][0]["unit_price"], "250");
        assert_eq!(
            sale_json(&lot(), &sale("nobody")).unwrap_err().0,
            StatusCode::BAD_REQUEST
        );
        let mut bad = sale("farm");
        bad.sale = "S 1".into();
        assert_eq!(
            sale_json(&lot(), &bad).unwrap_err().0,
            StatusCode::BAD_REQUEST
        );
    }

    #[test]
    fn a_payer_is_a_digest_and_never_the_token() {
        let who = Participant::from_headers(&{
            let mut h = HeaderMap::new();
            h.insert("authorization", "Bearer farm-1".parse().unwrap());
            h
        })
        .unwrap();
        let p = payer(&who);
        assert_eq!(p.len(), 16);
        assert!(!p.contains("farm"));
        assert_eq!(p, payer(&who));
    }

    #[tokio::test]
    async fn without_a_durable_ledger_no_payment_is_taken_or_listed() {
        let app = router(FinanceState::with(
            vec!["no-such-finance-tool-xyz".into()],
            data(),
        ));
        let (status, body) = send(&app, req("GET", "/v1/finance/payments", None)).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(body["blockedBy"], "no-durable-ledger");
        let body = json!({"lot": serde_json::to_value(lot_value()).unwrap(),
                          "sale": {"sale": "s-1", "seller": "farm", "buyer": "b", "lines": []},
                          "method": "web"});
        let (status, out) = send(&app, req("POST", "/v1/finance/payments", Some(body))).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{out}");
        assert_eq!(out["blockedBy"], "no-durable-ledger");
        // The gateway's post needs no participant, and is refused for the same reason.
        let r = Request::builder()
            .method("POST")
            .uri("/v1/finance/payments/result")
            .header("content-type", "application/json")
            .body(Body::from(
                json!({"body": "reference=x&status=Paid&hash=AA"}).to_string(),
            ))
            .unwrap();
        let (status, out) = send(&app, r).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(out["blockedBy"], "no-durable-ledger");
    }

    /// An operator's account, made the way the first operator is made.
    fn operator() -> Account {
        let state = crate::accounts::AccountsState::ephemeral();
        let link = state.first_run(1_800_000_000).expect("no operator yet");
        let (account, _) = state
            .accept(
                &link,
                "op@example.org",
                "The Operator",
                "four words make one",
                1_800_000_000,
            )
            .expect("the first-run link makes an operator");
        account
    }

    fn req_as(who: &str, method: &str, path: &str, body: Option<Value>) -> Request<Body> {
        Request::builder()
            .method(method)
            .uri(path)
            .header("authorization", format!("Bearer {who}"))
            .header("content-type", "application/json")
            .body(body.map_or(Body::empty(), |b| Body::from(b.to_string())))
            .unwrap()
    }

    #[tokio::test]
    async fn without_a_durable_ledger_no_account_is_kept() {
        let app = router(FinanceState::with(
            vec!["no-such-finance-tool-xyz".into()],
            data(),
        ));
        let (status, body) = send(&app, req("GET", "/v1/finance/balances", None)).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(body["blockedBy"], "no-durable-ledger");
        let open = json!({"currency": "USD"});
        let (status, body) = send(&app, req("POST", "/v1/finance/balances", Some(open))).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(body["blockedBy"], "no-durable-ledger");
        let pay = json!({"from": "a/main", "to": "b/main", "amount": "1.00"});
        let (status, _) = send(&app, req("POST", "/v1/finance/balances/pay", Some(pay))).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        // Nobody: no account is read or opened.
        let nobody = Request::builder()
            .method("GET")
            .uri("/v1/finance/balances")
            .body(Body::empty())
            .unwrap();
        assert_eq!(send(&app, nobody).await.0, StatusCode::UNAUTHORIZED);
        // The money desk is an operator's, with or without a ledger.
        let (status, _) = send(&app, req("GET", "/v1/finance/balances/desk", None)).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        // A field the request does not have is refused before anything runs.
        let extra = json!({"currency": "USD", "owner": "someone-else"});
        let (status, _) = send(&app, req("POST", "/v1/finance/balances", Some(extra))).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    }

    /// ⚠️ Runs the real tool, so only when `OLDUVAI_FINANCE_TEST_CMD` names it.
    #[tokio::test]
    async fn two_participants_agree_a_payment_and_neither_sees_the_others_balance() {
        let Ok(cmd) = std::env::var("OLDUVAI_FINANCE_TEST_CMD") else {
            eprintln!("skipped: OLDUVAI_FINANCE_TEST_CMD is not set");
            return;
        };
        let command: Vec<String> = cmd.split_whitespace().map(String::from).collect();
        let dir = std::env::temp_dir().join(format!("olduvai-accounts-{}", std::process::id()));
        let app = router(FinanceState::with_ledger(
            command.clone(),
            data(),
            Some(dir.join("payments.jsonl")),
        ));
        let open = |who: &'static str| {
            let app = app.clone();
            async move {
                let body = json!({"currency": "usd"});
                let (status, out) = send(
                    &app,
                    req_as(who, "POST", "/v1/finance/balances", Some(body)),
                )
                .await;
                assert_eq!(status, StatusCode::OK, "{out}");
                out["account"].as_str().unwrap().to_string()
            }
        };
        let (buyer, seller) = (open("buyer-1").await, open("seller-1").await);
        assert_ne!(buyer, seller);
        // Money enters by a deposit, which only an operator records.
        let as_operator = |path: &'static str, body: Value| {
            let app = app.clone();
            async move {
                let mut r = req_as("op-1", "POST", path, Some(body));
                r.extensions_mut().insert(operator());
                send(&app, r).await
            }
        };
        for (account, amount) in [(&buyer, "100.00"), (&seller, "5.00")] {
            let body = json!({"account": account, "amount": amount});
            let refused = req_as(
                "buyer-1",
                "POST",
                "/v1/finance/balances/deposit",
                Some(body.clone()),
            );
            assert_eq!(send(&app, refused).await.0, StatusCode::FORBIDDEN);
            let (status, out) = as_operator("/v1/finance/balances/deposit", body).await;
            assert_eq!(status, StatusCode::OK, "{out}");
            assert_eq!(out["basis"], "stated");
        }
        let pay = |who: &'static str, amount: &'static str| {
            let (app, buyer, seller) = (app.clone(), buyer.clone(), seller.clone());
            async move {
                let body = json!({"from": buyer, "to": seller, "amount": amount});
                send(
                    &app,
                    req_as(who, "POST", "/v1/finance/balances/pay", Some(body)),
                )
                .await
            }
        };
        let (status, out) = pay("buyer-1", "50.00").await;
        assert_eq!(status, StatusCode::OK, "{out}");
        assert_eq!(out["agreed"], false);
        // The seller is shown the payment offered, and not what the buyer holds.
        let (_, mine) = send(
            &app,
            req_as("seller-1", "GET", "/v1/finance/balances", None),
        )
        .await;
        assert_eq!(mine["accounts"][0]["balance"], "5.00");
        assert_eq!(mine["proposals"][0]["amount"], "50.00");
        assert!(!mine.to_string().contains("100.00"), "{mine}");
        // Another amount changes nothing; the same amount is the agreement.
        let (_, out) = pay("seller-1", "45.00").await;
        assert_eq!(
            (out["agreed"].clone(), out["differs"].clone()),
            (json!(false), json!(true))
        );
        let (_, out) = pay("seller-1", "50.00").await;
        assert_eq!(out["agreed"], true);
        let (_, mine) = send(
            &app,
            req_as("seller-1", "GET", "/v1/finance/balances", None),
        )
        .await;
        assert_eq!(mine["accounts"][0]["balance"], "55.00");
        assert_eq!(mine["trades"][0]["amount"], "50.00");
        assert_eq!(mine["chain"]["intact"], true);
        // Someone who owns neither account can propose nothing between them.
        let (status, out) = pay("stranger-1", "1.00").await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{out}");
        assert!(out["detail"].as_str().unwrap().contains("owns neither"));
        // Nothing is lent.
        let (status, out) = pay("buyer-1", "50.01").await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{out}");
        assert!(out["detail"].as_str().unwrap().contains("nothing is lent"));
        // The operator's desk: totals by currency, and nobody's balance.
        let mut r = req_as("op-1", "GET", "/v1/finance/balances/desk", None);
        r.extensions_mut().insert(operator());
        let (status, out) = send(&app, r).await;
        assert_eq!(status, StatusCode::OK, "{out}");
        assert_eq!(out["accounts"], 2);
        assert_eq!(out["totals"][0]["held"], "105.00");
        assert_eq!(out["totals"][0]["stated"], "105.00");
        assert_eq!(out["totals"][0]["kept"], true);
        assert!(!out.to_string().contains("55.00"), "{out}");
        // A withdrawal names its transfer, and no more leaves than the account holds.
        let body = json!({"account": seller, "amount": "55.01", "transfer": "T-1"});
        let (status, _) = as_operator("/v1/finance/balances/withdraw", body).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        let body = json!({"account": seller, "amount": "55.00", "transfer": "T-1"});
        let (status, out) = as_operator("/v1/finance/balances/withdraw", body).await;
        assert_eq!(status, StatusCode::OK, "{out}");
        assert_eq!(out["transfer"], "T-1");
        // The commission is a statement, computed from what was received.
        let rate = json!({"rate": "0.001"});
        let (status, out) = as_operator("/v1/finance/balances/commission", rate.clone()).await;
        assert_eq!(status, StatusCode::OK, "{out}");
        assert_eq!(out["lines"][0]["received"], "50.00");
        assert_eq!(out["lines"][0]["commission"], "0.05");
        let refused = req_as(
            "buyer-1",
            "POST",
            "/v1/finance/balances/commission",
            Some(rate),
        );
        assert_eq!(send(&app, refused).await.0, StatusCode::FORBIDDEN);
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn lot_value() -> Value {
        json!({
            "lot": "maize-a", "period": "2026-12",
            "parties": [{"id": "farm", "label": "Own holding", "kind": "person"},
                        {"id": "haulier", "label": "Haulier", "kind": "firm"}],
            "steps": [
                {"id": "harvest", "party": "farm", "activity": "harvested",
                 "quantity": {"lower": 10, "upper": 12}, "unit": "tonnes",
                 "outlay": {"lower": 500, "upper": 700}, "basis": "assumed"},
                {"id": "deliver", "party": "haulier", "activity": "delivered",
                 "quantity": {"lower": 10, "upper": 12}, "unit": "tonnes", "outlay": {"lower": 180}}
            ],
            "uses": [{"step": "deliver", "uses": "harvest", "quantity": {"lower": 10, "upper": 12}}]
        })
    }

    /// ⚠️ Runs the real tool: settles a sale, and finds no gateway configured. Only when
    /// `OLDUVAI_FINANCE_TEST_CMD` names the tool, and with no `PAYNOW_*` in the environment.
    #[tokio::test]
    async fn the_real_tool_settles_a_sale_and_names_the_missing_gateway() {
        let Ok(cmd) = std::env::var("OLDUVAI_FINANCE_TEST_CMD") else {
            eprintln!("skipped: OLDUVAI_FINANCE_TEST_CMD is not set");
            return;
        };
        if std::env::var_os("PAYNOW_INTEGRATION_ID").is_some() {
            eprintln!("skipped: a payment gateway is configured in this environment");
            return;
        }
        let ledger = std::env::temp_dir()
            .join(format!("olduvai-ledger-{}", std::process::id()))
            .join("payments.jsonl");
        let app = router(FinanceState::with_ledger(
            cmd.split_whitespace().map(String::from).collect(),
            data(),
            Some(ledger.clone()),
        ));
        let sale = json!({"sale": "s-1", "seller": "farm", "buyer": "Gweru Mills",
                          "lines": [{"item": "maize", "quantity": "10", "unit": "t", "unit_price": "250"}]});
        let body = json!({"lot": lot_value(), "sale": sale});
        let (status, out) = send(&app, req("POST", "/v1/finance/settle", Some(body))).await;
        assert_eq!(status, StatusCode::OK, "{out}");
        assert_eq!(out["invoice"]["total"], "2500.00");
        assert_eq!(out["invoice"]["currency_code"], "USD");
        assert_eq!(out["invoice"]["withholding"], json!([]));
        assert!(out["invoice"]["notes"][0]
            .as_str()
            .unwrap()
            .contains("never liable"));
        assert_eq!(out["receipt"]["operation"], "settle");

        let body = json!({"lot": lot_value(), "sale": sale, "method": "web"});
        let (status, out) = send(&app, req("POST", "/v1/finance/payments", Some(body))).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{out}");
        assert_eq!(out["blockedBy"], "no-payment-gateway");
        let (status, out) = send(&app, req("GET", "/v1/finance/payments", None)).await;
        assert_eq!(status, StatusCode::OK, "{out}");
        assert_eq!(out["chain"]["intact"], true);
        let _ = std::fs::remove_dir_all(ledger.parent().unwrap());
    }

    /// ⚠️ Runs the real tool, so only when `OLDUVAI_FINANCE_TEST_CMD` names it, e.g.
    /// `uv run --project ../dcat-ap-plus-finance dcat-ap-plus-finance`.
    #[tokio::test]
    async fn the_real_tool_answers_and_its_receipt_recomputes() {
        let Ok(cmd) = std::env::var("OLDUVAI_FINANCE_TEST_CMD") else {
            eprintln!("skipped: OLDUVAI_FINANCE_TEST_CMD is not set");
            return;
        };
        let state = FinanceState::with(cmd.split_whitespace().map(String::from).collect(), data());
        let app = router(state);

        let (status, setup) = send(&app, req("GET", "/v1/finance/setup", None)).await;
        assert_eq!(status, StatusCode::OK, "{setup}");
        assert_eq!(setup["regions"].as_array().unwrap().len(), 2);

        let body = serde_json::to_value(json!({
            "lot": "maize-a", "period": "2026-12",
            "parties": [{"id": "farm", "label": "Own holding", "kind": "person"},
                        {"id": "haulier", "label": "Haulier", "kind": "firm"}],
            "steps": [
                {"id": "harvest", "party": "farm", "activity": "harvested",
                 "quantity": {"lower": 10, "upper": 12}, "unit": "tonnes",
                 "outlay": {"lower": 500, "upper": 700}, "basis": "assumed"},
                {"id": "deliver", "party": "haulier", "activity": "delivered",
                 "quantity": {"lower": 10, "upper": 12}, "unit": "tonnes", "outlay": {"lower": 180}}
            ],
            "uses": [{"step": "deliver", "uses": "harvest", "quantity": {"lower": 10, "upper": 12}}],
            "places": [{"step": "deliver", "lon": 29.8, "lat": -19.45, "radius": 100,
                        "start": "2026-12-09T06:00:00Z", "end": "2026-12-09T12:00:00Z"}],
            "evidence": [
                {"step": "deliver", "id": "fix-1", "kind": "position", "sensors": ["gps"],
                 "time": "2026-12-09T08:00:00Z", "lon": 29.8001, "lat": -19.4501, "accuracy": 10},
                {"step": "deliver", "id": "tower-1", "kind": "position", "sensors": ["cell"],
                 "time": "2026-12-09T08:05:00Z", "lon": 29.801, "lat": -19.451, "accuracy": 800}
            ]
        })).unwrap();
        let (status, out) = send(&app, req("POST", "/v1/finance/assess", Some(body))).await;
        assert_eq!(status, StatusCode::OK, "{out}");
        let place = &out["result"]["places"][0];
        // the handset's fix and the tower looked up from the same handset are one source
        assert_eq!(place["reason"], "margin-below-threshold");
        assert_eq!(place["sources"].as_array().unwrap().len(), 1);
        let haulier = out["result"]["tax"]["liabilities"]
            .as_array()
            .unwrap()
            .iter()
            .find(|l| l["firm"].as_str().unwrap().ends_with("party/haulier"))
            .unwrap();
        assert_eq!(
            haulier["rests_on"],
            json!(["place:urn:x-olduvai:lot/maize-a/step/deliver"])
        );

        let records = json!({"records": [{
            "record": "urn:x-olduvai:lot/maize-a/step/deliver",
            "claim": {"lon": 29.8, "lat": -19.45, "radius": 100.0,
                      "start": "2026-12-09T06:00:00Z", "end": "2026-12-09T12:00:00Z"},
            "evidence": [
                {"id": "fix-1", "kind": "position", "sensors": ["gps"], "time": "2026-12-09T08:00:00Z",
                 "lon": 29.8001, "lat": -19.4501, "accuracy": 10.0},
                {"id": "scale-1", "kind": "position", "sensors": ["buyer-terminal"],
                 "time": "2026-12-09T09:00:00Z", "lon": 29.8002, "lat": -19.4502, "accuracy": 25.0}
            ]
        }]});
        let (status, out) =
            send(&app, req("POST", "/v1/finance/jurisdiction", Some(records))).await;
        assert_eq!(status, StatusCode::OK, "{out}");
        assert_eq!(
            out["answers"][0]["values"]["jurisdiction"],
            "urn:x-olduvai:region/illustrative-east"
        );

        let (_, list) = send(&app, req("GET", "/v1/finance/receipts", None)).await;
        assert_eq!(list["receipts"].as_array().unwrap().len(), 2);
        for i in 0..2 {
            let (status, v) = send(
                &app,
                req("POST", &format!("/v1/finance/receipts/{i}/verify"), None),
            )
            .await;
            assert_eq!(status, StatusCode::OK, "{v}");
            assert_eq!(v["matches"], true, "receipt {i} did not recompute: {v}");
        }
    }

    #[test]
    fn a_lot_becomes_the_tables_the_tool_reads() {
        let files = lot_tables(&lot(), &exchange(), &[], "class\n").unwrap();
        let agents = file(&files, "agents.csv");
        assert!(agents.contains(
            "urn:x-olduvai:lot/maize-a/party/farm,person,\"Own holding, \"\"north\"\" plot\""
        ));
        let acts = file(&files, "activities.csv");
        assert!(acts
            .contains("urn:x-olduvai:activity/harvested,10,12,http://qudt.org/vocab/unit/TONNE"));
        let direct = file(&files, "direct_costs.csv");
        assert!(direct.contains(",500,700,http://qudt.org/vocab/currency/USD,assumed,own estimate"));
        assert!(direct.contains(",180,,http://qudt.org/vocab/currency/USD,supplied,haulage note"));
        assert!(file(&files, "flows.csv")
            .contains("step/deliver,urn:x-olduvai:lot/maize-a/step/harvest,10,12,"));
        assert!(file(&files, "evidence.csv")
            .contains(",fix-1,position,gps,2026-12-09T08:00:00Z,29.8001,-19.4501,10,,,"));
        let config = file(&files, "config.toml");
        assert!(config.contains("places = \"places.csv\""));
        assert!(config.contains("sensors = \"sensors.csv\""));
        assert!(config.contains("base = \"urn:x-olduvai:lot/maize-a/\""));
    }

    #[test]
    fn the_same_lot_gives_the_same_bytes() {
        let a = lot_tables(&lot(), &exchange(), &[], "r").unwrap();
        let b = lot_tables(&lot(), &exchange(), &[], "r").unwrap();
        assert_eq!(a, b);
    }

    #[test]
    fn names_that_would_break_an_iri_are_refused() {
        let mut l = lot();
        l.steps[0].id = "Harvest Day".into();
        let (status, Json(body)) = lot_tables(&l, &exchange(), &[], "").unwrap_err();
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["error"], "bad_lot");
    }

    #[test]
    fn a_use_of_an_unknown_step_is_refused() {
        let mut l = lot();
        l.uses[0].uses = "nowhere".into();
        assert!(lot_tables(&l, &exchange(), &[], "").is_err());
    }

    #[test]
    fn a_tool_request_lists_its_files_with_their_digests() {
        let files = vec![InputFile::new("regions.csv", "iri,label,wkt\n".into())];
        let records = vec![PlaceRecord {
            record: "urn:x".into(),
            claim: json!({"lon": 1.0}),
            evidence: vec![],
        }];
        let r: Value = serde_json::from_str(&tool_request("window", &files, &records)).unwrap();
        assert_eq!(r["gives"], json!(["window_held"]));
        assert_eq!(r["files"][0]["sha256"], sha256(b"iri,label,wkt\n"));
        assert_eq!(r["records"][0]["inputs"]["evidence"], json!([]));
    }

    #[test]
    fn the_csv_reader_keeps_quoted_commas() {
        let rows = parse_csv("iri,label,wkt\nr,West,\"POLYGON ((1 2, 3 4))\"\n");
        assert_eq!(rows[0]["wkt"], "POLYGON ((1 2, 3 4))");
    }

    #[test]
    fn the_declared_tables_parse() {
        let dir = Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/data/finance"));
        let regions = parse_csv(&std::fs::read_to_string(dir.join("regions.csv")).unwrap());
        assert_eq!(regions.len(), 2);
        let rates = parse_csv(&std::fs::read_to_string(dir.join("tax_rates.csv")).unwrap());
        for r in &rates {
            let class = r["class"].trim_start_matches("urn:x-olduvai:activity/");
            assert!(
                ACTIVITIES.iter().any(|a| activity_name(a) == class),
                "{class} is not an olduvai activity"
            );
            assert!(regions.iter().any(|g| g["iri"] == r["region"]));
        }
        let ex: Exchange =
            serde_json::from_str(&std::fs::read_to_string(dir.join("exchange.json")).unwrap())
                .unwrap();
        for f in &ex.illustrative {
            assert!(
                dir.join(f).exists(),
                "{f} is listed as illustrative and does not exist"
            );
        }
    }
}
