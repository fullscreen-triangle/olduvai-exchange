# 40 — Implementing the three frameworks

Note 39 names three trees and says *implement the items inside*. This note says what is in
them, what each one becomes here, and in what order. It is the documentation half of the
two-phase rule; the code follows it, not the other way round.

⚠️ **The failure this note exists to stop.** The standing complaint is that I take a request,
find reasons parts of it are hard, and ship the easy fraction. So every section below ends
with a **Verdict** that is either *port*, *adapt*, or *replace-with* — and there is no fourth
option. Nothing is dropped without a named replacement in the same paragraph.

---

## 1. What is actually in the three trees

Surveyed 2026-08-25. Sizes are real line counts, not estimates.

### 1.1 `sighthound/moriarty/src` — geopositioning

| Piece | Files | Lines | What it is |
|---|---|---|---|
| `silk/agents/` | 9 js + 5 test | 3042 | Bounded delegation tree + cell algebra |
| `silk/network.js` | 1 | ~400 | Station graph, hop gradient, live DB feed |
| `silk/SilkMap.jsx`, `SilkGlobe.jsx` | 2 | — | Mapbox + globe renderers |
| `tutorials/*.cynes` | 5 | — | Five progressive levels |
| `utils/scriptExecutor.js` | 1 | ~400 | Cumulative-state script interpreter |
| `layers/` | 4 | — | Isochrone, heatmap, weather, routing |
| `api/` | 4 | — | mapbox, openweather, osm, tomtom |

### 1.2 `buhera-west/web/src` — dendra

⚠️ **There is no `tutorials/` directory.** Note 39 says "all the functionality in the
tutorials". The thing that exists is `pages/sandbox.js` + `components/Sandbox.jsx` +
`dendra/` (lexer 96, terrain 139, buildings 51, token 44, index 39 = 369 lines TS). The
tutorial-equivalent is the sandbox's example scripts. **I am reading "the tutorials" as "the
sandbox and the dendra language it compiles"** — that is the only functional surface there.
If that reading is wrong, say so and I will re-scope.

### 1.3 `fourth-stomach/shadrach/src` — market and financial

| Piece | Lines | Relevance |
|---|---|---|
| `tools/MarketTrajectoryViz.js` | 326 | WebGL price-trajectory with fading trail |
| `tools/ETFConstructionViz.js` | 325 | Basket construction from components |
| `tools/SpectralMatchingTool.js` | 374 | Match a signal against a library |
| `charts/StockDashboard.js` | 372 | Multi-series price dashboard |
| `tools/GasOscillatorViz.js` | 269 | Not market — thermodynamic demo |

Note 39 says *"the market and financial modules relevant to our system"* — so `GasOscillator`
is out by the note's own wording, and the other four are in.

---

## 2. The one discovery that reorganises everything

⭐ **Silk's core commitment is already olduvai's core commitment, one level up.**

`silk/agents/root.js` states it in its own header:

> THE MODEL'S AUTHORITY IS BOUNDED BY CONSTRUCTION. The root chooses WHERE TO LOOK, never
> WHAT THE ANSWER IS. It cannot narrow a cell by asserting — only a probe returning evidence
> does that.

That is `rests_on_observation`. Olduvai already refuses to draw a page from the uninformed
prior; Silk refuses to *rank* from one. Same rule, different quantity — position there,
time-and-price here.

And `cell.js` is the missing half of olduvai's own fusion:

| olduvai has | Silk has | Same thing? |
|---|---|---|
| `Observation::Fix{at, sigma_m}` | `fromFloor(mid, beta)` | ⭐ Yes — a band from a floor |
| sigma cannot go below 1 m | `beta > 0` or throw (Floor Theorem) | ⭐ Yes |
| no representation for "unpriced" | `unknown()` = infinite cell | ⚠️ **Olduvai lacks this** |
| folds by narrowing sigma | `intersect` narrows, `widen` ages | ⚠️ **Olduvai never widens** |

⭐ **Two real gaps in olduvai fall out of that table**, and neither was on any prior list:

1. **Olduvai has no unknown-value type.** A missing commodity price is currently absent, so
   the assistant either omits it or the model invents one. Silk's `unknown()` composes and
   ranks and *never wins a separation test* — which is exactly the behaviour note 29 (the
   empty dictionary) argues for and olduvai has never had a type for.
2. **Olduvai's observations never age.** A GPS fix from six hours ago folds with the same
   sigma as one from a minute ago. `clock.js:stalenessWidening` is the fix, and it is 8 lines.

⚠️ That makes Silk's cell algebra **not a port target but a core dependency**. It goes into
`olduvai-core` as Rust, not into `web/` as JavaScript.

---

## 3. What each becomes here

### 3.1 Sighthound → `olduvai-core::cell` + the journey rail

**Verdict: port `cell.js` + `clock.js` staleness to Rust; port the agent tree to the BFF;
adapt Silk's transit network into the existing transport rail.**

Why the split: cell arithmetic is used by the engine when folding, so it must be Rust beside
`fusion.rs`. The agent tree makes *API calls* and needs the model, both of which live in the
BFF — Rust would have to call back out to JS to reach the assistant, which is backwards.

| Silk module | Destination | Note |
|---|---|---|
| `cell.js` | `crates/olduvai-core/src/cell.rs` | Full port incl. `unknown`, `intersect`, `widen`, `separated` |
| `clock.js` staleness | `crates/olduvai-core/src/cell.rs` | `stalenessWidening` + `TransactionClock` |
| `journey.js` | `web/src/lib/silk/journey.js` | JourneyCell, evidence accumulation |
| `tree.js` | `web/src/lib/silk/tree.js` | Bounded delegation, `MAY_SPAWN` |
| `root.js` | `web/src/lib/silk/root.js` | ⚠️ `modelDecider` wired to the **existing** `/api/assistant`, not a new LLM path |
| `probes.js` | `web/src/lib/silk/probes.js` | ⭐ tier-0/tier-1 maps exactly onto olduvai's `keyPresent` gating |
| `ephemeris.js` | ⚠️ **merge, do not port** | Olduvai already propagates TLEs in `seed.rs`. Take `computeDOP` + `receiverFloorFromGeometry` only — they compute a sigma olduvai currently hardcodes at 25 m |
| `weather.js` | `web/src/lib/silk/weather.js` | Exposure cell; feeds the existing weather rail |
| `network.js` | adapt | ⚠️ Its station list is 11 German rail stations. **Replaced by** the aerodrome list already vendored in `data/airports.csv` plus OSM stops, so the graph is global rather than German |
| `SilkMap.jsx` | adapt → `web/src/components/JourneyMap.js` | Mapbox token already present |

⚠️ **`ephemeris.js` is where I would previously have said "olduvai already has orbits, skip".
That is the half-assed move.** It has `computeDOP` — dilution of precision from look angles —
which is the principled way to get the sigma that `seed.rs` currently states as a constant.
Merging it makes the satellites rail report a *measured* sigma instead of a chosen one.

**Silk's shortest path** (note 39 names it explicitly): it is not Dijkstra on a static graph.
It is the hop gradient in `network.js` — descend residual distance to target — ranked by the
cell algebra, so a route wins only when its cell is *separated* from the runner-up. Ported as
such. This becomes the `transport` rail, which is currently a stub.

**The five `.cynes` tutorials + `scriptExecutor.js`**: ported as the **sandbox rail**, see §3.2
— they and dendra are the same problem and get one implementation.

### 3.2 Buhera-west → the sandbox, sharing one executor with CyneScript

**Verdict: port dendra's lexer/token to `web/src/lib/dendra/`; build one sandbox page that
runs both languages.**

⭐ These two trees independently invented the same thing: a small declarative language, a
lexer, a cumulative execution state, and a visual output. Building two sandboxes would be
duplicating the work. **One `Sandbox` component, one executor interface, two grammars**:

```
web/src/lib/script/
  executor.js      <- cumulative state, from scriptExecutor.js
  cynes.js         <- CyneScript verbs (load/entropy/satellite/triangulate)
  dendra/lexer.ts  <- ported verbatim; it is already clean TS
  dendra/terrain.ts, buildings.ts
```

⚠️ **The executor must not fabricate.** `scriptExecutor.js` defaults position to Munich
(`48.1351, 11.5656`). Ported as-is that would put a hardcoded German coordinate into a system
whose entire discipline is that unmeasured means unmeasured. **Replaced by**: the executor
starts with `position: null` and a `load position from ledger` verb that pulls the folded
estimate; scripts referencing position before that get a decline naming the missing step.

### 3.3 Shadrach → the prices rail

**Verdict: port all four market tools; wire them to the existing commodity feed.**

The `prices` rail is currently a stub returning the declaration and no data. These four give
it a face, and they are self-contained WebGL/canvas components with no server dependency.

| Tool | Becomes |
|---|---|
| `MarketTrajectoryViz` | Price trajectory for a commodity over time |
| `StockDashboard` | Multi-commodity comparison |
| `ETFConstructionViz` | ⭐ Basket construction — maps onto a consignment as a basket of grades |
| `SpectralMatchingTool` | ⭐ Match a farmer's offer against buyer requirement profiles |

⭐ The last two are the ones that matter, and they are not cosmetic. `SpectralMatchingTool`
is *literally* note 28's "matching is search": a signal matched against a library. That is the
buyer-matching problem the assistant currently answers in prose.

⚠️ **What these must not do.** They render whatever array they are handed. Handed a fabricated
price series they draw a confident line. So every one is wired to a source that carries
`Source`, and a series with no observation renders as the `unknown` band from §2 — visibly
wide — rather than as a line. **A chart that cannot say "I don't know" is a liability in this
system**, and that is the single change I am making to all four.

---

## 4. Order of work

Dependency-ordered, so nothing waits on something unbuilt.

1. **`olduvai-core::cell`** — Rust port of `cell.js` + staleness. Tests. Nothing depends on
   the frameworks yet, and everything below depends on this.
2. **Wire `cell` into `fusion.rs`** — observations gain ageing; `unknown` becomes expressible.
3. **`web/src/lib/silk/`** — tree, journey, probes, root. Ported with their tests (`.test.mjs`
   files exist and run under node).
4. **Transport rail** — the hop gradient over airports/OSM stops, ranked by cell separation.
5. **DOP into the satellites rail** — replaces the hardcoded sigma.
6. **`web/src/lib/script/` + sandbox page** — one executor, two grammars.
7. **Prices rail** — the four shadrach tools, each with an unknown-band state.

⚠️ Steps 1–2 touch the engine and are the risky ones; 3–7 are additive and cannot break what
currently works. So 1–2 ship and deploy on their own before 3 starts.

---

## 5. What I am explicitly not doing, and what replaces it

Per the rule that a rejection names its replacement in the same paragraph:

- **Not** porting `GasOscillatorViz` — note 39 scopes shadrach to "market and financial
  modules relevant to our system" and a gas-oscillator demo is neither. *Replacement: none
  needed; the note excludes it.*
- **Not** porting Silk's 11 German stations as data. *Replacement: the vendored global
  aerodrome list already in `data/airports.csv`, plus OSM transit stops via the existing
  `api/osm.js`, so the graph is global.*
- **Not** porting `scriptExecutor.js`'s Munich default. *Replacement: `position: null` plus a
  `load position from ledger` verb, per §3.2.*
- **Not** porting `ephemeris.js` wholesale. *Replacement: `computeDOP` and
  `receiverFloorFromGeometry` merged into the existing `seed.rs` propagation, which upgrades a
  hardcoded sigma into a measured one.*
- **Not** building a second LLM path for `modelDecider`. *Replacement: it calls the existing
  `/api/assistant/ask`, so there is one model surface in the system.*

---

## 6. What this gives the six-ask request

⭐ Worth stating, because it is not a coincidence — `silk-structure.md` describes, in the
user's own words, the thing asked for in the six-ask turn:

> A search bar can be invoked from the top … on top of the home page, a question answer
> sequence starts. **The text has no background panel**, and it asks … the latest time to be
> at the destination, the highest number of stops …

That is ask 5 — *"on every side tab page, I expected the prompt to still be there, in the
centre of the page, with a transparent background"* — already designed and partly built in
sighthound. Porting Silk therefore closes ask 3 (nearest airport, done), ask 5 (the
transparent centred prompt), and gives ask 4 (interactive maps) its data model, since an
annotation drawn on a map is evidence in exactly the sense `journey.js` means it.
