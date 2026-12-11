# 50 — Search: three questions, three engines, one page

> *"It is in dire need of a good search engine and we happen to have folly and some other good
> engines (spraypaint). I want you to generate a tailor made solution, that best serves the
> platform."*

This note records what was built, why each scope uses the engine it does, and what was measured.
Code: `crates/olduvai-server/src/search.rs`, `web/src/pages/dashboard/search.js`,
`web/src/components/search/`, `web/src/lib/search/`.

---

## 1. Which questions a participant brings

A participant on this exchange asks four kinds of question, and they need different engines:

| Question | Scope | Engine |
|---|---|---|
| *How does the exchange decide X? Why is my cost a band?* | **This exchange** | spraypaint, compiled into `olduvai-server` |
| *How do I keep groundnuts from going mouldy in the store?* | **Literature** | folly, run by `olduvai-server` |
| *Where is the page with my receipts?* | **Pages** | the rail manifest, searched in the browser |
| *Who can mill 20 t in June?* | **Participants** | none yet: behind the cohesion gate |

Note 28 is why the fourth row is on the page at all. Matching is search, and there is no second
system, so the scope that will find participants belongs beside the others. It is shown as gated,
with the gate's own words, rather than left out as if it were a different product.

All four live on one page, `/dashboard/search`, with the scope, the words and a literature run in
the URL. Every dashboard page also has a search box (Ctrl+K, or `/` when not typing). It finds
pages as you type and offers the two slower searches below them.

## 2. This exchange: spraypaint over a *copied* corpus

Note 43 §4 refused spraypaint for a web-facing endpoint, for three reasons. All three are
answered here:

1. **It was not installed on the server.** The server now depends on spraypaint's library
   (`graffiti`, pinned to commit `e828e13d`, `default-features = false`), so it is compiled into
   `olduvai-server` and there is nothing to install.
2. **It searches the repository, not the world.** That is exactly this scope's question. The
   world's questions go to folly (§3).
3. **It would leak.** It indexes whatever sits under its root, dotfiles included, and it indexed
   `.claude/settings.local.json`. Now nothing points spraypaint at the repository. `assemble`
   copies an explicit list into a directory of its own and indexes that:
   - `notes/*.md`;
   - `README.md`;
   - the leading `//!` block of each `.rs` file in `olduvai-core` and `olduvai-server`.

   A name starting with `.` is never copied. A file that holds a key-shaped token is refused
   whole and named in `refused`. The directory is cleared on start only if it carries the
   server's marker file. A directory the server did not make is refused, not emptied.

**One scene per note.** spraypaint shares its budget across scenes at one clearing price, so each
note is its own scene. The README is one scene, and each crate's module docs are one. A long note
cannot take every slot on volume alone.

**Typing previews; Enter searches.** spraypaint's count of committed searches has no decrement
path. The page therefore previews with `dry_run` (the same passages, nothing committed) and
commits on Enter. The preview is labelled as one. The coverage verdict
(`covered`/`partial`/`declined`) sits above the passages either way, and a word the notes never
use is struck through. A declined search is never read as an answer.

Measured on this branch: 71 documents, 537 passages, 53 scenes (this note included), and
nothing refused.

- *"why is a cost a band and not a number"* was `covered`, with 8 passages from 5 notes. The top
  one was `notes/05-foundation-for-price.md:324-328` ("Never publish a single number").
- *"zeppelin airship"* was `declined`.

Module docs are copied line for line from line 1, so `crates/olduvai-core/src/cell.rs:1-40` in an
answer is that file's own line range.

⚠️ **Two build facts.**
- spraypaint's `ignore` dependency is pinned to 0.4.23 in `Cargo.lock`, because 0.4.32 needs
  rustc 1.88 and this repository pins 1.85.
- Cargo prints `error: invalid table header … crates/web/Cargo.toml` while it scans the graffiti
  checkout for the spraypaint package. That manifest belongs to another crate in that repository.
  The message does not fail the build.

## 3. Literature: folly's staged search

folly searches in stages. Each stage probes the scholarly indexes and reads what they return. It
ranks the passages by BM25 within each paper, divides the budget across papers by water-filling,
and judges coverage. Then it learns the phrases two or more papers share and probes again with
them. Learning the papers' phrases is the scope's whole point: a question in a farmer's words
reaches papers written in a scientist's.

The literature scope searches only `--literature`, which asks six indexes, all keyless: OpenAlex,
Europe PMC, PubMed, Crossref, arXiv and CORE. The page tells the participant that their words go
to those indexes and to nothing else.

**A run is started, then read.** Each stage took up to about a minute when this was written.
Note 51 §2 measures why and brings a two-stage run to about ten seconds.
- `POST /v1/search/literature` returns a run id at once.
- `GET` returns folly's session as it stands. folly rewrites the session file after every stage,
  so the page shows stage 1 while stage 2 runs. A half-written file reads as "not yet", never as
  an empty run.
- Each run has its own `FOLLY_HOME`, so concurrent runs never share a session store.
- At most two run at once, and one per participant, because the indexes ask callers to be polite.
- A run belongs to the participant who started it. Anyone else gets 404.

**A learned phrase is a button.** Choosing one adds a stage that probes with it
(`folly resume <id> --probe "…"`), so a participant follows the field's own vocabulary instead of
guessing it.

The web route cuts folly's session, about 160–400 KB, down to what the page draws. It keeps each
stage's verdict, its ranked passages with their papers, the phrases it learned and the probes it
would run next. It does not reorder or re-judge anything (`lib/search/folly.js`, tested). Passages
of one paper are drawn together, at the position of its best passage.

Measured, with folly 0.1.0 on Windows:

| Query | Stages | Time | Verdict | Notes |
|---|---|---|---|---|
| maize weevil storage losses smallholder | 2 | 1 m 43 s | covered | 40 documents read |
| aflatoxin groundnut drying smallholder | 1 | 36 s | covered | 12 passages. The top two: a 2019 Malawi post-harvest study, and a 2019 Mozambique drying-methods trial |
| the same, adding the learned phrase "post harvest" | +1 | about 60 s | covered | |

⚠️ In one probe Europe PMC did not answer within 60 s ("Network Error"). folly reports a slow
index and carries on with the others.

## 4. The assistant gets two more sources

Both are on the planner's open path, beside Wikipedia. Both are stamped `asserted` like every
other source.

- **`documents`**: note 43 §7's deferred source, built. It is the same spraypaint search, with a
  budget of 4. It is planned on every open question, not behind a list of "exchange words",
  because the coverage verdict answers that question itself. A `declined` verdict is returned as
  a declined reading ("the exchange's notes do not cover this"). The alternative, three passages
  that share one word with the question, would be a confident answer about something else. A
  `partial` verdict adds a line telling the composer not to join the passages into a claim none
  of them makes.
- **`literature`**: one `folly probe openalex` of the subject, three records, cited by DOI. It
  took 1.7 s measured. The full staged search takes minutes, which the assistant cannot wait.

## 5. Deploying it

Nothing here needs a key.

- **Server:** `cargo build --release` fetches spraypaint from GitHub on the first build.
- **Literature:** folly must be on the server's PATH, or named by `OLDUVAI_FOLLY_CMD`. Until it
  is, the literature scope shows the `no-search-tool` gate and the other scopes work.
- **Environment, all optional:**
  - `OLDUVAI_REPO_DIR` is the checkout to read notes from. The default is the repository the
    server was built in.
  - `OLDUVAI_SEARCH_DIR` is where the corpus is copied. The default is the temp directory;
    prefer a persistent path. spraypaint re-reads passages from it at answer time.
  - `OLDUVAI_LITERATURE_DIR` holds the runs' `FOLLY_HOME`s.
  - folly reads its own optional keys for OpenAlex and NCBI if they are set. They only raise
    rate limits.
- **Restarts:** the corpus is rebuilt at the first search after a start, because the notes change
  only on deploy. Literature runs are remembered in memory, like receipts. After a restart their
  directories remain, but the list is empty.

## 6. What this does not change

- **Nothing found becomes evidence.** A passage or a paper is context for a person reading it.
- **No participant is ranked.** The participants scope says why, and waits on the gate.
- **The address path is untouched.** No route here maps a position to anything.

## 7. Left open

- **`cargo fmt --all --check` fails on files this work did not touch** (`participant.rs`,
  `footprint.rs` and others at `2d75532`). `search.rs` is formatted. The other files were left
  alone rather than reformatted in a commit about search.
- **CI does not run the `node --test` files**, these included
  (`web/src/lib/search/search.test.mjs`).
- **A literature run's list does not survive a restart.** If it should, the ledger (notes/30 §7
  step 5) is where it would go, with the receipts.

Links: [[28-matching-is-search]] · [[41-spraypaint]] · [[43-open-search]] · [[30-programming-structure]]
