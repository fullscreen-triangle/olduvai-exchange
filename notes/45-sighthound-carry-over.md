# 45 — Sighthound, carried over: what runs here now, and what was left behind

> *"I want you to add all the sighthound related functionality into the olduvai-exchange
> project. In the case that some project is dormant here, but is necessary in
> olduvai-exchange, then implement it anew there."*

Note 40 planned the sighthound port in seven steps and stopped after the third. This note
records the rest: what was built, what each piece replaced, and what the donor turned out
not to contain. The rule from note 39 holds throughout — **a rejection names its replacement
in the same paragraph.**

Donor: `physics/sighthound`, at four places — `geodcat-ap-plus-consumer/`, `silk/` +
`moriarty/src/silk/`, `cynegeticus/`, and the root Rust and Python trees.

---

## 1. What the donor actually holds

Surveyed 2026-12-10, by reading code rather than READMEs.

| Tree | State | What is in it |
|---|---|---|
| `geodcat-ap-plus-consumer/` | **Live.** Builds, 180-odd tests | A track engine: FIT/GPX/TCX/KML in, banded and cross-checked values out, with GeoDCAT-AP, PROV-O and CZML serialisers |
| `moriarty/src/silk/agents/` | Live as a library | The delegation tree, cell algebra, probes, root orchestrator |
| `moriarty/src/silk/network.js`, pages, API routes | Live, German rail only | Eleven hardcoded stations, a DB departures proxy, an OpenWeather proxy |
| `cynegeticus/compiler/` | **Half.** Lexer and parser real; no executor | The `.cynes` grammar. `runtime.ts` is demonstration arithmetic |
| Root Rust crates (`sighthound-*`) | **Dormant.** Workspace does not build | Haversine, Douglas-Peucker, a Kalman filter with a type error, multilateration |
| Root Python, `validation/`, `demo/` | Dormant or self-confirming | As notes 22 and 24 found |

⚠️ **The name `geodcat-ap-plus-consumer` misleads.** It does not consume catalogues — it
harvests nothing from any catalogue service. It *writes* GeoDCAT-AP, as one of four
serialisations of a track analysis. What it is good at is exactly what note 22 §6(a) wanted
from sighthound and could not get from the root crates: *"a working ingest-and-clean path for
carrier GPS traces."*

---

## 2. What was carried, and where it lives

| Donor | Here | Rail |
|---|---|---|
| `gdc-wasm` (the consumer's engine) | `web/public/gdc/` (vendored build) + `web/src/lib/gdc/` | **Tracks** — new |
| consumer `ui/src/views/*` | `web/src/components/tracks/` | Tracks |
| — (asked for by note 22 §6(a), absent from the donor) | `web/src/lib/silk/track.js` | Tracks |
| `sighthound-core` geometry | `web/src/lib/silk/geodesy.js`, written anew | Tracks, Transport |
| `silk/agents/root.js` | `web/src/lib/silk/root.js` | **Transport** |
| `silk/agents/clock.js` + `cell.js` trading helpers | `olduvai-core::cell`, then `lib/silk/cell.js` | — |
| `silk/network.js` hop gradient | `web/src/lib/silk/haul.js` | Transport |
| `silk/agents/useJourneyAgents.js` | `web/src/components/transport/useHaulage.js` | Transport |
| `moriarty/src/api/{tomtom,osm,openweather}.js` | `web/src/lib/api/{routing,poi,places,forecast,geocode}.js` | Transport |
| `silk/agents/ephemeris.js`, its dilution of precision (DOP) | `olduvai-core::orbit::dilution_of_precision` | **Satellites** |
| `cynegeticus/compiler` + `tutorials/*.cynes` | `web/src/lib/script/` | **Sandbox** — new |

Three rails changed and two are new. Each is described where it is built; what follows is
only what a reader could not get from those headers.

### 2.1 Tracks: the engine is used as compiled

The consumer is ten crates and a decision procedure. Transcribing it to JavaScript would be
the second implementation `cell.js` apologises for being, at twenty times the size. Building
it in this workspace would mean moving the toolchain pin from 1.85 to admit a crate that
declares 1.86 — and `rust-toolchain.toml` says why that pin is not a preference.

⭐ So the built WebAssembly package is vendored under `web/public/gdc/` and loaded at run
time. `web/` needs no Rust, CI is unchanged, and `lib/gdc/engine.js` records the commit and
the SHA-256 of both files so a stale artifact can be detected by a reader, since nothing
detects it mechanically.

⚠️ The package that shipped in the donor's `ui/pkg` predated a change to
`gdc-engine/src/decision.rs`. It was rebuilt from `53d9d48` rather than copied.

⭐ **Nothing leaves the browser.** No route sees a recording and the trajectory is drawn on a
bare metre grid, not a basemap — a tile request centred on a track is a disclosure of where
the consignment was.

### 2.2 `track.js`: two things the donor did not have

**Admitted and carried distance are separate cells.** The engine's own model distinguishes a
window two disjoint sensor sets corroborated from one it merely carried. Summing them
launders the second into the first.

**A stop has no speed threshold.** Note 22 §6(a) asked for mode-change detection. A speed
threshold would do it: anything slower than some figure is a stop. `track.js` does not use
one, because the figure would be authored and would be the same for a 3 m receiver and a
30 m one. The band already answers: a window whose distance band
*includes zero* cannot be told from standing still. `dwells` uses `lo <= 0` and nothing else.

⚠️ A dwell is where a mode change *could* have happened. Note 22 §7 stands unanswered: an
unsigned trace is an assertion, and nothing on the Tracks rail is offered to the exchange as
evidence that a journey occurred.

### 2.3 Transport: the library had no caller

Step 3 of note 40 ported `journey.js`, `tree.js` and `probes.js` with their tests, and
nothing imported any of them. The rail was still `<RailPage />` behind `cohesion-gate`.

Now `root.js` drives the tree and `useHaulage` holds one orchestrator across renders. The
page shows a verdict above its rows: *convergent*, naming the leader, or *declined*, naming
every route that could not be separated (note 38 §5.1). ⚠️ The manifest entry's fallback gate
moved from `cohesion-gate` to `no-observations`. Coalition legs still wait on the cohesion
test, but this board waits on a GPS fix. A gate naming the wrong precondition is the mistake
`navigation.js` records three times.

**No timer.** The donor ticked every 30 seconds. A tick can spend a metered call, so here the
free probes run once and a metered call is made only when the participant grants a budget.

### 2.4 Sandbox: every verb is real, a probe, or a decline

Note 40 §3.2 set the rule: *the executor must not fabricate.* The donor's interpreter began
in Munich, drew its accuracy from `Math.random`, and returned a three-point route as the output of
its shortest-path algorithm. None of that is carried. `position` starts `null`. The verbs
`resolve position from S(…)` and `validate circular closure`, and the constellation verbs,
**decline**. Each decline cites the audit finding that rules the verb out — note 22 §3, the
0.22 m closure is a lookup table returning its own input — and names what the sandbox offers
instead.

The executor takes grammars by registration. Dendra — the other half of note 40's "one
executor, two grammars" — is one line in `lib/script/registry.js` when it is ported.

---

## 3. ⚠️ Corrections to earlier notes

Each of these was written down as true and was not.

**Note 40 §3.1, "a sigma olduvai currently hardcodes at 25 m".** There is no such constant.
The only 25 in `seed.rs` is `25_000.0` — the **25 km** across-track tolerance of the
aerodrome corridor — and no sky geometry bears on it. The satellite reading's width is the
120 km swath, a footprint, which dilution of precision (DOP) does not derive either. *What was done instead:* DOP is
implemented in core, tested against skies whose answer can be derived by hand, and reported
on the satellites rail as **geometry of the satellites listed**. No sigma in metres is
derived from it, and the response carries `ranging: false`.

**Note 40 §5, "the existing `api/osm.js`".** It existed in the donor and never here.
`lib/api/places.js` is it, written for what an exchange hauls to rather than for what a
transit app queried.

**`weather.js`, the 0–1 rescale.** Exposure was moved from [0, 10] to [0, 1] and two
constants were missed: `DEFAULT_BETA.weather` stayed at 0.8 and `HORIZON_SATURATION` at
√3/2. Measured: a calm day `[0, 0.035]` against a blizzard `[0.770, 0.840]` has a gap of
0.735 — under the floor. **The weather dimension could not separate the two cases it exists
to tell apart.** Now 0.08 and √3/20, with tests that fail before and pass after.

**`JourneyCell.decay`.** It re-applied the whole age-based widening on every call, so a
cell's width depended on how often it was ticked. It is now idempotent in `now`.

**`clockFloorFromSources`.** JavaScript returned the full spread and Rust half of it, and the
JavaScript test pinned the wrong value. That disagreement is the drift `cell.js`'s header
warns about, found in the file that carries the warning.

---

## 4. What was not carried, and what replaces it

- **The root Rust crates.** The workspace does not build and has no tests (note 22 §4).
  *Replaced by:* the four geometry functions written anew in `geodesy.js` against cases with
  known answers. One donor behaviour was deliberately not reproduced: its Douglas-Peucker
  measures in degrees × 111 320, which overstates an east-west deviation by half at 48°N — so
  its tolerance depends on which way the track runs.
- **The Kalman smoother.** *Replaced by:* the track engine's admitted geopoints, which carry
  along- and cross-track half-widths and say which windows were corroborated.
- **Cell-tower multilateration** — the best code in the donor (note 22 §2). Not carried,
  because a web client cannot see neighbouring cells: there is no input to give it.
  *Replaced by:* the single-tower `fix` already on the rail. ⚠️ This is the one piece a
  native client would un-defer.
- **The donor's shortest-path algorithm, fuzzy-weighted deterministic closure (FWDC), and
  "negation shortest path".** Note 24 §4.3: unusable. *Replaced by:* a router,
  asked for **four** travel times rather than one, so the band is the provider's own spread
  (note 24 §4.1 is the idea that survives).
- **The eleven German stations and their speed classes.** *Replaced by:* two map catalogues
  and the vendored aerodrome list for places, and a speed bracket the participant states.
- **`information_spread` as the donor wrote it.** Its quadrature formula says two identical
  bands narrow each other, which contradicts `intersect`. *Replaced by:* the width of the
  intersection, which is what the cells actually support.
- **`backward_path.py`, the circular validation, the theory dashboards.** Note 22 §6 warned
  a track generator off any route-verification system. *Replaced by:* the sandbox's declines,
  which say why in the place a reader would have run them.

---

## 5. Measured while building, and designed around

**The public Overpass endpoint did not answer.** A 30 km query took 44 s; the status page
reported the development machine's address as banned; both public mirrors answered `200 OK`
with an HTML page saying their database was offline. *So:* places come from two sources,
OpenStreetMap and TomTom, each reported on its own line whether it answered or not. Failures
are remembered for five minutes, and a `200` that is not JSON is named as an error page
rather than reported as unreachable.

**A router can return a point.** Harare to Bulawayo, 432 km, by truck at midnight: all four
of TomTom's travel times were `22871` s. A hull of four equal numbers has zero width and
wins every separation test — the road the provider knew least about would have ranked as the
most certain. *So:* `routeTimeCell` widens to a stated margin, and the page says which legs'
bands are the provider's spread and which are the margin.

**Six router calls in a second draws one 429.** *So:* one retry after 1.1 s, and only one.

**"Wholesale club" means sells in bulk, not buys produce.** The category returned an
electrical wholesaler in the first six rows. Dropped; `Agricultural Business` is kept.
Supermarket branches were excluded for the same reason before any of this shipped.

**Two catalogue rows for one market force a permanent decline.** Two routes that can never
be separated always overlap. *So:* `mergeStops` folds rows of one kind and one name within a
stated distance, and the merged stop records every source that listed it.

---

## 6. Authored numbers this added

None is a measurement. Each is ⚠️-marked where it is defined, and the four on the Transport
page have a control and a sentence beside them.

| Number | Value | Where | What should replace it |
|---|---|---|---|
| Haulage speed bracket | 25–70 km/h | Transport page | The participant's own vehicle |
| Margin round a router estimate | 15% | Transport page | Observed variance on recorded hauls — the Tracks rail |
| Routes held | 6 | Transport page | — (a budget) |
| Same-place distance | 1 km | `HaulBoard.js` | — |
| `ROAD_DRIVERS` weights | see `weather.js` | Transport exposure | Outcomes on the participant's lanes |
| Board radius | 100 km | `journey/[probe].js` | — (providers cap it lower) |
| `AERODROME_COUNT` | 8 | `routes.rs` | — (a page length) |
| Sandbox pace normaliser | 120 km/h | `lib/script/features.js` | — (labelled in every step) |

---

## 7. Open

- ⬜ **The vendored element set is stale.** `sky.tle` has an August 2026 epoch — about 108
  days against a 14-day useful age. Every pass on the satellites rail, and any DOP on it, is
  flagged stale on the page. Re-vendoring is a one-file change nobody has made.
- ⬜ **No navigation satellite is ever overhead.** GPS and Galileo elements are vendored, but
  99 of 358 sets are beyond the near-earth boundary and `propagate` refuses them. A DOP that
  means anything about a receiver needs the deep-space propagation model in core; `ranging`
  flips by itself when it lands.
- ✅ **`Agent.spend()` double-counted** each answered probe, and `tree.test.mjs` pinned the
  doubled figure. Fixed 2026-12-11: an answer is one frozen evidence object held by the probe
  and its leg, and `spend` counts it by identity. `root.js` and `render()` now give the same
  number; see note 49 §3.
- ⬜ **The routing margin should come from Tracks.** A recorded haul over a lane is observed
  variance on that lane. Nothing yet carries one into the other.
- ⬜ **The assistant on Tracks and Sandbox is not told what is on the page.** `ask.js` takes a
  message and a pathname; an analysed session is in the tab and stays there.
- ⬜ **Dendra**, the second grammar, and **the prices rail** (note 40 steps 6–7) are not
  sighthound and were not touched.
- ⬜ **Location attestation** — note 22 §7. Signed telemetry is still not on the build list
  anywhere it could be built.
- ⬜ **Not deployed.** Built and exercised locally against a running `olduvai-server`; note
  42's standing rule is that work is finished on the server.
