

<p align="center">
  <img src="assets/images/iStock_TZ_LandscapeOlduvaiGorge2.jpg" alt="Computational Cathedral" width="300"/>
  <br>
  <em>An agricultural produce exchange built on intrinsic addressing.</em>
</p>



Participants declare what they can do — capabilities, units, time windows. The system
derives their position from those attributes and constructs an address. Matching is a walk
down a trie rather than a scan over a roster, and the entry describing a participant is
*synthesized when asked for* rather than stored in advance.

This is run as a research project. Design decisions and their justifications live in
[`notes/`](notes/); the architecture note is
[`notes/30-programming-structure.md`](notes/30-programming-structure.md), and the idea the
whole thing rests on is in
[`notes/29-the-empty-dictionary.md`](notes/29-the-empty-dictionary.md).

## Layout

| Path | Language | What it is |
|---|---|---|
| [`crates/olduvai-core/`](crates/olduvai-core/) | Rust | Encoder, trie, units, provenance, agents, foreman. Pure, deterministic, no I/O. |
| [`crates/olduvai-server/`](crates/olduvai-server/) | Rust | HTTP surface. Transport only. |
| [`crates/olduvai-py/`](crates/olduvai-py/) | Rust | PyO3 bindings for the analysis harness. |
| [`crates/olduvai-wasm/`](crates/olduvai-wasm/) | Rust | WASM bindings for the web client. |
| [`analysis/`](analysis/) | Python | Coordinate design, calibration, the cohesion test. |
| [`web/`](web/) | JS | Next.js client. |
| [`web/public/gdc/`](web/public/gdc/), [`gdw/`](web/public/gdw/), [`dcs/`](web/public/dcs/), [`phm/`](web/public/phm/), [`spectacular/`](web/public/spectacular/) | built | Vendored builds from other repositories: the track engine, the weather engine, the decisions engine, the machine engine and the chart runtime. Each loader records the commit and SHA-256 it was built from, and a test checks them. |

## Why the core is in Rust

**Determinism, not speed.** The encoder must produce byte-identical addresses for every
caller — server, calibration script, browser — forever. If it does not, intrinsic
addressing, auditability and ledger integrity all fail *silently*: two components disagree
about where a participant sits and nothing raises an error.

That is why there is one crate with three consumers rather than three implementations that
agree today. **Never reimplement the encoder in Python or JavaScript**, however convenient
it looks.

The toolchain is pinned in [`rust-toolchain.toml`](rust-toolchain.toml) for the same
reason.

## Build

```bash
cargo test --workspace          # 322 unit tests + 7 doctests
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all --check
```

The doctests are not incidental. Four of them are `compile_fail` blocks asserting that
`Tonnes + TonneKm` and friends **do not compile** — a property no runtime test can observe,
since the point is that the code path does not exist.

Python harness:

```bash
pip install maturin
maturin develop            # builds olduvai-py, installs `olduvai` into the current venv
```

Web client:

```bash
cd web && npm install && npm run dev
node --test $(find src -name '*.test.mjs')    # from web/: 989 tests, no browser and no server
```

The web tests need nothing running. The ones under `lib/gdw`, `lib/machines` and `lib/reason`
start the vendored weather, machine and decisions engines under Node, so the engine they test is
the file the page loads. The reason tests run on the readings recorded for the example terrain.

## ⚠️ Current state: before the gate

[`notes/30-programming-structure.md`](notes/30-programming-structure.md) §7 sets a build
order in which **step 3, the cohesion test, is a real gate**:

1. ✅ Rust core — units, provenance, encoder, trie, agents, foreman, proposals.
2. ◻ PyO3 bindings + calibration harness. *(Bindings done; harness not.)*
3. ◻ **Cohesion test. Gate.**
4. ◻ Query engine + deterministic synthesis.
5. ◻ Gate + append-only ledger.
6. ◻ DSL grammar → WASM → web client.

**The coordinate functions are deliberately not written.** `crates/olduvai-core/src/coords.rs`
fixes the *shape* any such function must have — the `CoordinateFn` trait, its determinism
and intrinsicness obligations, and a required declaration of normalisers — but contains no
`S_k`. Writing a plausible-looking one now would prejudge the empirical question the gate
exists to answer, and a plausible-looking wrong answer is very hard to dislodge once code
is built on it.

The cohesion test asks whether participants people already recognise as similar land in
nearby cells. If a proposed triple fails it, no engineering above it can compensate.

The agent, foreman and proposal modules do **not** jump that gate. None of them reads a
coordinate or an address: χ is computed over a declared self, coherence over a cycle's legs,
and a proposal over a single field. They are step-1 work that happened to be reached late.

Costs, levies and places do not jump it either. `crates/olduvai-server/src/finance.rs` runs
`dcat-ap-plus-finance` over what a participant enters: embodied outlay along a lot's steps,
cost statements, a levy, and the declared region of a step by a margin of independent
sources. Each answer comes with a receipt that can be recomputed. None of it reads a
coordinate function; see [`notes/46-finance-bundle.md`](notes/46-finance-bundle.md).

The same tool settles a sale and collects it through Paynow: it computes the invoice, withholds
the seller's levy, checks the gateway's signed callback and keeps a chained payment ledger. All
of it is on one page, `/dashboard/finance`, beside a foreman record that survives a restart; see
[`notes/47-finance-workbench-and-payments.md`](notes/47-finance-workbench-and-payments.md).

Collecting needs the merchant's two Paynow credentials on the server; without them an invoice
is settled and not collected. `sh scripts/paynow.sh status` says which gateway settings the
running engine has, and `sh scripts/paynow.sh set` asks for the two and puts them there.

Six rails run in the browser and do not jump the gate either, because none of them places a
participant in the trie. Tracks reads a recording with the vendored track engine. Transport
ranks routes only where their bands separate. Sandbox runs scripts over what the other rails
serve. Crop weather checks a forecast against a grower's profile. Witness holds a claim against
the reports the other extensions wrote. Machines says what each wearing part of a tractor, a
lorry or a pump needs now. It counts from the dials and from journeys recorded on Tracks, with
Philharmonic's core vendored as built. See
[`notes/45-sighthound-carry-over.md`](notes/45-sighthound-carry-over.md),
[`notes/48-weather-profiles.md`](notes/48-weather-profiles.md),
[`notes/49-one-tree.md`](notes/49-one-tree.md) and
[`notes/53-machines.md`](notes/53-machines.md).

Reasons is the one page that does not start from a source. The exchange generates a reason for
the profile, writes it as slots, and assembles an extension for it from a registry of
the extensions and engines it has: a reading is bound to the catalogued dataset that covers the
place, an estimate to the decisions engine. The answer is an interval from past years; the same
answer is asked of every past day and the verdict is the narrowest interval that kept its error
budget. The first reason asks how green the profile's ground will be some days ahead. See
[`notes/57-reasons-and-run-time-extensions.md`](notes/57-reasons-and-run-time-extensions.md).

Search does not jump it either. `/dashboard/search` (and Ctrl+K on every dashboard page)
searches three things:
- the exchange's own notes and module docs, with spraypaint compiled into `olduvai-server`;
- the published literature, with folly;
- the dashboard's pages.

Each search says whether it covered the question. The fourth scope, participants, is shown as
gated. See [`notes/50-search.md`](notes/50-search.md).

## The profile, and the interface

A **profile** is a place and what matters there. The exchange has one: Skukuza, in Kruger
National Park, South Africa, the piece of ground in Africa with the most kinds of open record.
Every page that describes a place reports for it: its conditions, its ground, its sky, its
roads, and what the exchange sets out to find there. `/dashboard/profile` sets it out, with a
**scene**, on react-three-fiber, where those are layers over the profile's ground. Nothing
about it is written by a participant or kept in a browser. See
[`notes/58-one-profile.md`](notes/58-one-profile.md).

The profile's ground is read by the terrain extension, `geodcat-ap-plus-terrain`, started on
the server as its own program. It reads 16,384 cells of the Copernicus elevation model around
the place, each a height with its band, and the exchange draws one box a cell. See
[`notes/59-terrain-from-the-extension.md`](notes/59-terrain-from-the-extension.md).

A place with no instrument is still sampled from orbit at instants known to the second, and
what happens on it turns in cycles, short ones inside long ones. Four reasons rest on that:
where the season stands, by a count of days set against the ground's colour and the shape of
its day; what the next satellite capture will read in each of 1,024 cells, said before it is
taken; how far the day and the year reach into the soil; and what the soil's life can make
from what the soil holds, by the microbiology extension. The Terrain page carries the soil
under its cells, and the Predictions page a globe with the satellites and the ground on one
clock. See [`notes/60-cycles-soil-and-time.md`](notes/60-cycles-soil-and-time.md).

Two pages compare two Sentinel-2 captures of the profile's ground. **Changes** certifies the
blocks, from 10 m to 640 m on a side, that differ by more than a shift of a pixel, the gain
between the captures and the sensor's noise explain. **Growth** asks the same of greenness and
says whether a block greened or browned. Both run kage's change test, written in JavaScript in
`web/src/lib/change/` and checked against kage's own code on a recorded case. The gain's
tolerance is calibrated on this ground's dry-season pairs; a tolerance from one season did not
hold the next, and the pages say so. See
[`notes/61-change-and-growth.md`](notes/61-change-and-growth.md).

The **Regions** page is a satellite map to draw on. A participant draws a farm's boundary, a
field, a dam or a road, names it, notes what is there and tags it. Shapes can be reshaped by
dragging their vertices, and written to and read from GeoJSON files. The drawing, measuring on
the ellipsoid, masking and laying one region over another come from helicopter's regions
package, vendored in `web/src/lib/regions/helicopter/` with each file's hash. Onto a drawn
region the page projects the weather and greenness records. They are read at points inside the
region, fused as samples of the year's cycle, composed for the days ahead, and set beside each
past year. Two regions, or one region in two periods, are compared cycle with cycle. The
Changes and Growth pages can be limited to a drawn region. See
[`notes/62-regions.md`](notes/62-regions.md).

The **Scientific views** page is a catalogue of 250 kinds of scientific view, in ten families.
Each is drawn by spectacular as linked views over a table of what the exchange reads for the
place, or is drawn on another page, or is not drawn with what it would need. A selected mark
opens as a record: the quantity, the ground and time it stands for, how it was made, what it
rests on and what was decided about it. Bands can be selected by a range as possible, certain
or excluded. See [`notes/63-scientific-views.md`](notes/63-scientific-views.md); the notes the
catalogue came from are in [`notes/scientific/`](notes/scientific/).

Ten **section pages** sit under the rail's families and draw the readings as charts of their
own kinds, many to a page: Climate and Atmosphere (Weather), Relief and Soil (Ground),
Vegetation and Plants and animals (Flora and fauna), Change in charts and Checks (Change),
Passes and Orbits and ground (Sky). The charts are the exchange's own, in plain SVG: box
plots, violins, heat maps, rasters with contour lines, polar plots, a skew-T, a tephigram,
trees, treemaps, UpSet and alluvial diagrams and more. Charts of one table share a selection.
Orbits and ground plays the satellites and a moving ground object on one Cesium globe. See
[`notes/64-sections-of-charts.md`](notes/64-sections-of-charts.md).

The interface is the one the DCAT-AP-PLUS extensions use (the weather explorer and GeoDCAT
Studio): a bar, a list of families, and a page that is a question with its inputs on the left
and its answer on the right. The colours are the exchange's own near-black. See
[`notes/54-items-by-profile-and-the-extensions-interface.md`](notes/54-items-by-profile-and-the-extensions-interface.md).

## Accounts

A person has an account, made by opening an invitation link an operator sends; there is no
public registration. `olduvai-server` holds the accounts and checks the session on every
request, so a participant's records follow them from one sign-in to the next.

```bash
OLDUVAI_STATE_DIR=/var/lib/olduvai                       # where accounts are kept; without it, in memory
OLDUVAI_PUBLIC_ORIGIN=https://exchange.example.org       # the start of the links the server prints
```

While no operator account exists, the server prints one operator invitation link when it
starts. Open it once to make the first operator, then invite people from `/dashboard/people`.
An email is a sign-in name: nothing sends mail, and a forgotten password is recovered with a
link an operator makes. See
[`notes/51-accounts-search-speed-and-the-public-face.md`](notes/51-accounts-search-speed-and-the-public-face.md).

## Terms, privacy, and who runs a deployment

`/terms` and `/privacy` are pages of the web app. They describe what the code does, and the
privacy notice prints its list of outside services from `web/src/lib/legal.js`; a test fails
when the source names a host that list does not have. Who operates a deployment is
configuration, read when the web app is built:

```bash
NEXT_PUBLIC_OPERATOR_NAME=        # the person or company that runs this exchange
NEXT_PUBLIC_OPERATOR_CONTACT=     # an address for questions and requests
NEXT_PUBLIC_OPERATOR_PLACE=       # the country whose law governs the terms
NEXT_PUBLIC_OPERATOR_URL=         # the operator's own site; its name links there
NEXT_PUBLIC_OPERATOR_NOTICE=      # the address of its legal notice (Impressum), linked from every public page
```

Left empty, the pages name no company and print no governing-law clause. Every page is laid out
for a phone as well as a desk. See
[`notes/52-a-phone-terms-privacy-and-the-deployment.md`](notes/52-a-phone-terms-privacy-and-the-deployment.md).

## Where AI is, and is not

Nothing in `olduvai-core` calls a model, and nothing in it should. A model's output enters
through [`proposal.rs`](crates/olduvai-core/src/proposal.rs), becomes a `Field` only when a
named participant confirms it, and arrives at `Source::Asserted` — evidential weight `0.0`.
There is no `From<Proposal> for Field` and no constructor that skips the confirmation. That
is the whole integration surface.

The three exclusions are load-bearing rather than cautious:

| Excluded from | Because |
|---|---|
| The address path | A learned coordinate function silently re-addresses every participant when it is retrained. |
| Ranking | Ranking is longest-common-prefix and has no parameters. A learned reranker sets every exchange rate invisibly — `Φ_R`, with the weights *as* the policy. |
| Deterministic synthesis | A synthesized entry must be recomputable from the ledger years later by someone who does not have the model. |

What a model *may* do is read a document and suggest a value, read prose and suggest a
partial declared self, explain a result, or draft the foreman's advisory output. All of it
is inspected before use. **Read-broad, write-narrow**: the assistant may read anything the
participant is entitled to see and write nothing but proposals the participant confirms.

Confirming a proposal does not make it evidence. A farmer agreeing that a model read their
delivery note correctly has said the *reading* is right, not that the note is true — so an
accepted proposal is worth exactly as much as the farmer having typed it.

`Outcome::Corrected` carries what the participant changed the value to. That difference is
the training signal, and it accumulates entirely outside the deterministic core.

### The agent layer is deterministic

[`agent.rs`](crates/olduvai-core/src/agent.rs) and
[`foreman.rs`](crates/olduvai-core/src/foreman.rs) are the "agent" layer and contain no
model. χ is a graph invariant computed by exact enumeration over restricted growth strings;
attention allocation is bisection on a Lagrange multiplier to a fixed `1e-10`. That is what
lets an agent live inside a core that must be byte-reproducible.

`MAX_PARTS = 12` is a refusal, not a limit to be raised: a χ compared against a floor is
only meaningful if χ is exact, so a self too large to enumerate is rejected rather than
approximated.

⚠️ **Two authored placeholders.** `foreman::UNKNOWN_PRECISION_BETA = 0.20` (the no-alert
band) and `min_separation = 1.0` in `analysis/cohesion.py` are not justified by anything
yet. They are part of `Φ_R` — whoever authored them set policy — and they are the same open
empirical question. `unknown_precision_beta()` is exposed to the Python harness precisely so
that question can be measured rather than inherited.

## Two invariants worth knowing before contributing

**Normalisers come from physical or contractual bounds, never from observed data.** The
source paper set its reference values from the extremes of its own database, which means
extending the database shifts every existing address. For a chemistry paper that is a
footnote; here it would silently re-address every participant whenever the market grows.
`Normalisers::provenance` is a required field, and it must cite a real limit.

**`S_e` must be intrinsic.** Complementarity is computed from a participant's own declared
interfaces, never by counting matches against the current roster. Defining it over the
roster would make an address depend on who else has joined — losing exactly the fairness
property the design is for.

## Secrets

`.env*.local` files are gitignored and must never be committed. If you need to report on
one, name the service and redact the value.

`.claude/settings.local.json` is ignored for the same reason. A Claude Code session writes its
gateway address and request headers into that file. ⚠️ The file was tracked until 2026-12-11, so
the values committed before then are in this repository's history. Ignoring the file does not
remove them; see [`notes/49-one-tree.md`](notes/49-one-tree.md) §2.
