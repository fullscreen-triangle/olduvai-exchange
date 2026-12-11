# 49 — One tree: the merge, the settings file, and reports handed to Witness

> *"i want you to git ignore the claude settings json, and to sort out the merge conflicts. I
> want you to manage all those issues and improve and extend the tool"*

On 2026-12-11 the repository held two lines of work that had forked at `b612d21` and never met.
`main` carried the finance workbench, the durable foreman record and payments (note 47).
`sighthound-carry-over` carried Tracks, Transport, Sandbox, Crop weather and Witness (notes 45
and 48). This note records how they became one tree, what was wrong around them, and the one
thing built because both halves were at last in the same place.

---

## 1. The merge

`main` was merged into `sighthound-carry-over` as `0c9588a`. Four files had changed on both
sides. Each was resolved by keeping both intents, and none by choosing a side.

| File | `main` | This branch | Kept |
|---|---|---|---|
| `olduvai-server/src/main.rs` | `/v1/foreman` served by `record::router` | added `/v1/aerodromes` | both; the route to `routes::foreman` goes |
| `olduvai-server/src/routes.rs` | removed the empty-record foreman handler | added `aerodromes` | `aerodromes`; the handler goes |
| `web/src/lib/navigation.js` | one Finance entry for five pages | added Sandbox beside the four finance entries | Sandbox, then the one Finance entry |
| `web/src/lib/ai/agents.js` | dropped the deleted pages' domains | added Tracks, Sandbox and Witness | the three new domains, without the deleted pages |

Nothing on this branch still pointed at a page `main` deleted. The only references to
`/dashboard/costs`, `places`, `receipts`, `conventions` and `payments` are `main`'s own redirects
in `web/next.config.js`.

⚠️ **Two notes were numbered 47.** `main`'s is the one the README and the deployment name, so the
weather note is now 48. The commit message of `2d75532` still says 47, and a commit message is not
rewritten.

## 2. ⚠️ The settings file

`.claude/settings.local.json` was tracked from the first commit, `b59f538`. Every committed
version holds an `env` block with a gateway address and a request-header value of 88 characters
that is shaped like a credential. `.gitignore` itself calls the remote public.

*What was done:* the file is untracked (`git rm --cached`, the working copy stays) and ignored,
with `.claude/*.local.json` and the agent worktree directory under `.claude/` beside it.

*What that does not do:* it recalls nothing. The committed value is in every commit up to this
one, on both pushed branches. Whether it is still live was not tested, because testing it means
using it. ⬜ The remedy is to **rotate that value** where it was issued. Rewriting history would
also remove it from this repository, but not from any clone or cache, and it would change every
commit hash the notes cite. Rotation is the part that works.

## 3. What was wrong around the merge

Each of these was found while checking the merged tree, and each has a test or a rule now.

- **`cargo fmt --all --check` failed in eight files**, though the README gives it as a build
  step. They are formatted. No behaviour changed: the 293 unit tests and 7 doctests pass before
  and after.
- **`Agent.spend()` counted every answered probe twice** (note 45 §7). `runProbe` records one
  frozen evidence object on the probe and on its leg, and `spend` summed cells. It now counts an
  answer by identity. Five assertions had pinned the doubled figure and were corrected. A new
  test holds the other side of the rule: two calls that return equal bands are two answers.
- **Five of the six vendored hashes were checked by nothing.** `web/src/lib/vendored.test.mjs`
  checks every file recorded in every `ENGINE_BUILD`, and fails when a directory serves a file
  that is not recorded.
- **`web/public/gdc/` was outside the byte-exact rule** in `.gitattributes` (note 48 §6). It is
  inside it now. The files on disk already matched their recorded hashes.
- **The README's test counts were 105 and 5.** They are 293 and 7, and the web suite, which the
  README did not mention, is 706.

## 4. ⭐ Reports are handed to Witness, not downloaded and dropped

Witness checks a claim against the reports several extensions wrote. Three of those extensions
run inside this application, and until now their reports reached Witness through the
participant's downloads folder: export on one page, drop on another. Two of the three were on
this branch and the third, the place decisions, was on `main`. The seam could not be built
before the merge.

| Page | What it hands over | Read on Witness as |
|---|---|---|
| Tracks | the container, as the engine produced it | place and time statements, keyed by the sensors that corroborated each |
| Crop weather | the report | one statement per requirement × hour, all one source: one model run |
| Finance → Places | the K1 request and answer of each tool that was asked | an `area` statement per decided region; an excluded window per refuted one |

`lib/witness/handoff.js` holds the mechanism and its reasons. Three of them decide the design.

**The carrier is `sessionStorage`**, as for the track handed to the sandbox. Each of these
reports says where something was. A query string would put that in the address bar and the
access log, and `localStorage` would keep it after the session.

**What is handed over is the report, never a reading of it.** Witness reads a handed-over file
with the adapter that reads a dropped one, and it counts for no more. A hand-off that carried
statements would be a second place where a report is interpreted.

**A shelf that does not fit is refused whole.** Nothing is trimmed and nothing is half-written.
A report with statements missing reads as an extension that said less, and a K1 answer that
arrived without its request is refused by the adapters.

⚠️ The bound is two million characters of what is **written**. A report is JSON held as a string
inside JSON, so every quote in it is escaped and the stored form is longer than the file. The
first version summed the files' own lengths and would have let through a shelf the browser then
refused. Measured: a live sixteen-day maize report for Gaborone is 1,072,875 characters and
2,304 statements. One such report and a track fit. Two such reports do not, and the second is
refused with that reason.

Witness lists each handed-over file with the page it came from and has one control that forgets
them all.

### 4.1 ⚠️ A pairing bug this exposed

The finance lane asks `jurisdiction` and `window` about the **same** records. Witness paired a
K1 answer with the first request that named one of its records. With both requests present, a
`window` answer went to the `jurisdiction` request whenever that request came first, and a
refuted window was read as a region decision with no region.

A request declares the slots its tool `gives`, and an answer's `values` are those slots. The
answer now goes to the request whose `gives` holds every slot it filled (`requestFor`). ⚠️ An
answer made only of refusals fills no slot, so nothing tells two requests apart. It takes the
first, and a refusal carries no band whichever request it takes.

### 4.2 What the tab rebuilds, and what it cannot

The server writes the K1 request before it runs the tool and never sends it back. The tab
rebuilds it from what the Places view sent (`placeK1`), and a test holds the rebuilt records
equal to the fixture the tool was given. ⚠️ The rebuilt request has no `files`. The tool's tables
and their SHA-256 never reach the tab, and the receipt holds them.

## 5. Checked, and not checked

Checked on the merged tree, after every change above: `cargo test --workspace`, clippy with
`-D warnings`, `cargo fmt --all --check`, the 706 web tests, ESLint on the four component
directories that changed, and `next build`.

Checked in a headless browser against the built application, with no `olduvai-server` running:

- Witness reads a shelf of three files from two pages, names each file's page, counts an
  unreadable entry without showing it, and `Forget them` clears the page and the storage key.
- Tracks analyses a four-minute recording in GPS Exchange Format (GPX), hands the container
  over and lands on Witness, where the track adapter reads 25 statements from it.
- Crop weather builds a live report for maize at Gaborone, hands it over and lands on Witness,
  where the weather adapter reads 2,304 statements from it.

⚠️ **Not checked in a browser: the Finance → Places button.** It needs `olduvai-server` and
`dcat-ap-plus-finance`, and the tool is not installed on this machine. Its path is tested under
Node from the Places form to Witness's statements, and the button itself has not been clicked.
Note 42's standing rule is that work is finished on the server, and none of this is there.

## 6. Open

- ⬜ **Rotate the committed header value** (§2). Rotation is the only urgent item in this list.
- ⬜ **Nothing is pushed or deployed.** The merge and everything after it are local to this
  branch. `main` is what the deployment runs.
- ⬜ **A branch `search` is checked out in another session's worktree**, forked at `2d75532`,
  the commit before the merge. It will meet these changes when it is merged.
- ⬜ **Pasting over a handed-over file** replaces it on the page and not on the shelf, so a
  reload brings the handed-over one back. `Forget them` clears it.
- ⬜ The open items of notes 44, 45, 47 and 48 stand, apart from the `spend` count and the
  `gdc` rule closed above.
