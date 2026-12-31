/**
 * The two rails, declared once.
 *
 * # Why a manifest rather than JSX in each sidebar
 *
 * The rails, the pages they point at, and the API routes those pages call have to agree.
 * Written out three times they agree until someone edits one of them. Written once, a page
 * can look up its own entry and render its own title, its own gate, and its own blocked
 * reason from the same record the sidebar linked to.
 *
 * # ⭐ The split is not cosmetic
 *
 * **Left is context: what is true around a participant.** Their own entry, and the external
 * world — weather, roads, reference prices. Read, not acted on. Per `notes/27` §4 none of
 * it is observed by the exchange, so none of it carries evidential weight.
 *
 * **Right is process: what is happening to a consignment.** Transport, payment, monitoring,
 * and the graph the whole thing is addressed in. These are views onto coalitions and the
 * ledger — the exchange's own record.
 *
 * Someone reading the left rail is orienting. Someone reading the right rail is tracking
 * something already in motion. A single merged menu would have flattened that, and the two
 * carry different evidential weight, which is not a distinction to bury in a list.
 *
 * # ⭐ What note 31 items 2 and 3 changed, and what they did not
 *
 * The note lists a left rail of Terrain, Satellites, Shipping, Flights, GPS, Atmosphere,
 * Economics and Traffic, and a right rail of Knowledge Graph and Predictions. It supplies
 * globe.gl and d3 examples for four of them.
 *
 * ⭐ **Four of those eight left entries are the same thing: position observation sources.**
 * Satellites, Flights, GPS and Terrain are not four integrations. They are four shapes of
 * input to `olduvai_core::fusion` — a `Corridor` from an overflying aircraft, a `Fix` from a
 * handset, a `Reading` with a footprint from a terrain tile, an `Overpass` computed from a
 * TLE. Note 33 reached that conclusion from the data side; the rail reaches it from the
 * navigation side, and they have to agree or the rail is lying about what the pages are.
 *
 * So `kind: "observation"` is carried on those entries. It is not decoration: it is what
 * lets a page say *what its data would constrain* while it has none, and it is what stops
 * the four drifting into four unrelated map widgets.
 *
 * ⚠️ **Shipping did not survive.** The example is a submarine-cable map. This exchange moves
 * maize by road between inland holdings; a cable landing point constrains nothing about a
 * consignment. Freight *corridors* matter and are already Transport on the right rail, where
 * they belong, because a leg is process rather than context. Keeping "Shipping" would have
 * meant keeping a rail entry for the sake of the example that produced it.
 *
 * ⚠️ **Atmosphere folded into Weather rather than sitting beside it.** The note's own weather
 * example fetches eight parameters from one Open-Meteo call — temperature, humidity,
 * pressure, dew point, cloud, wind, precipitation. Those *are* the atmosphere. Two rail
 * entries over one provider call would have been two pages arguing about which owns pressure.
 */

/**
 * Where each rail's data comes from — see `lib/api/upstream.js`.
 *
 * `kind` is read by the assistant and by the page, and has three values:
 *
 *   - `"observation"` — would contribute to `fusion::Estimate` for this participant. The
 *     entry names the `Observation` variant it produces in `constrains`.
 *   - `"context"` — informs a person, never becomes a field. Always `Source::Asserted`.
 *   - `"process"` — a view onto the exchange's own record.
 */
export const LEFT_RAIL = [
  {
    href: "/dashboard/profile",
    label: "Profile",
    // ⚠️ It read "Your entry, address, and per-field provenance" and waited on a participant
    // service. That entry is the Account page (note 51); this page is the exchange's one
    // profile (note 58), which asks nothing of the server and waits on nothing.
    blurb: "The one piece of ground every item, reason and extension is for",
    api: null,
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/position",
    label: "Position",
    blurb: "Every observation of where you are, and how well they agree",
    api: "/api/position",
    kind: "observation",
    constrains: "estimate",
    blockedBy: "no-observations",
  },
  /**
   * ⚠️ **`kind: "context"`, not `"observation"` — and the endpoint moved with it.**
   *
   * This entry read `/api/observe/terrain`, `kind: "observation"`, `constrains: "within"`. That
   * described a DEM tile *entering the observation log* as `Observation::Within`, saying **the
   * holding is somewhere in this region** — a real design, still unbuilt, and gated on an
   * `OLDUVAI_TERRAIN_API_KEY` that nothing sets.
   *
   * ⭐ What is now built answers the **inverse** question: *given a position already folded from
   * the log, what is the ground doing there.* It reads the DEM **at** a place; it cannot tell you
   * the place. So it is context, like weather, and it lives in `feeds/`.
   *
   * ⚠️ Leaving `constrains: "within"` while serving this feed would have been the worse half of
   * the change: the rail would have told a participant that a reading which cannot constrain
   * position does constrain it. `constrains` is dropped rather than softened — a context feed
   * constrains nothing, and a field claiming otherwise is what note 33 exists to prevent.
   *
   * ⭐ Since note 59 the page asks the catalogue's elevation model, read by the terrain
   * extension (`/api/sources/copernicus-glo30`), in place of nine by nine samples of a
   * provider's 90 m model. `/api/feeds/terrain` still answers; no page asks it.
   */
  {
    href: "/dashboard/terrain",
    label: "Terrain",
    blurb: "The ground at the profile's place, cell by cell, as the terrain extension reads it",
    api: "/api/sources/copernicus-glo30",
    kind: "context",
    blockedBy: "terrain-engine",
  },
  {
    href: "/dashboard/relief",
    label: "Relief",
    blurb: "Heights with contour lines, shading, slope as a band, facing, profiles, the horizon",
    // A section of charts (note 64): it reads through the routes the other items ask.
    api: null,
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/soil",
    label: "Soil",
    blurb: "Properties down the profile, texture, cells across the ground, depth–time sections, wetting and drying",
    // A section of charts (note 64): it reads through the routes the other items ask.
    api: null,
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/satellites",
    label: "Satellites",
    blurb: "What passes overhead, propagated from published elements",
    api: "/api/observe/satellites",
    kind: "observation",
    // ⚠️ `within`, not `overpass`. An overpass is the window in which a sensor could have
    // seen the holding; the observation is the reading taken during it, and a reading covers
    // ground. `constrains` names an `Observation` variant that exists in `olduvai-core`, and
    // `overpass` is not one — the server would refuse it with `wrong_shape`.
    constrains: "within",
    // ⚠️ `no-elements` retired. `seed.rs` compiles a Celestrak element set into the binary with
    // `include_str!`, so a server that answers at all has elements — the gate could only ever
    // fire now as a wrong diagnosis. What this page genuinely waits on is a *position to
    // propagate against*: `seed_source` refuses to centre a swath on the `SEED` constant for a
    // participant whose estimate is still the uninformed prior, because that would report
    // satellites over Zimbabwe to a reader in Lisbon.
    blockedBy: "no-observations",
  },
  {
    href: "/dashboard/passes",
    label: "Passes",
    blurb: "The sky from the place, passes, ground tracks, distance, orbit repeats, the sun at each capture",
    // A section of charts (note 64): it reads through the routes the other items ask.
    api: null,
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/orbits",
    label: "Orbits and ground",
    blurb: "A globe with the satellites and a moving ground object on one clock, and the lines of sight between them",
    // A section of charts (note 64): it reads through the routes the other items ask.
    api: null,
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/flights",
    label: "Flights",
    // ⚠️ It read *"Tracks crossing your area"*, and there are no tracks. Nothing in this system
    // has ever observed an aircraft: the `OLDUVAI_ADSB_API_KEY` that wording assumed is unset in
    // every environment. What is folded is the two nearest **aerodromes** — note 38 §3.2's probe
    // — as the ends of a lane. ⭐ The second clause survives verbatim because it is the part
    // that was always true and is the whole reason an aerodrome pair may be folded at all.
    blurb: "The lane between your two nearest aerodromes — a direction, not a place",
    api: "/api/observe/flights",
    kind: "observation",
    constrains: "corridor",
    // ⚠️ `no-provider` retired for the same reason as `no-elements` above: the aerodrome list is
    // compiled in, so there is no credential to configure and telling someone to choose a
    // provider would send them after a feed this page does not read.
    blockedBy: "no-observations",
  },
  {
    href: "/dashboard/gps",
    label: "GPS",
    blurb: "Fixes you have recorded, with their stated accuracy",
    api: "/api/observe/gps",
    kind: "observation",
    constrains: "fix",
    blockedBy: "no-observations",
  },
  {
    href: "/dashboard/weather",
    label: "Weather",
    blurb: "Atmosphere over your holding, at the provider's grid resolution",
    api: "/api/feeds/weather",
    kind: "context",
    // ⭐ `no-observations`, not `no-provider`. Open-Meteo is wired and keyless, so a provider is
    // no longer the thing this page is waiting for — a *position to centre the grid on* is.
    // ⚠️ This value is only the fallback for when the BFF itself cannot be reached, but leaving
    // it as `no-provider` would have put "choosing a provider is a research decision" on a page
    // whose provider was chosen, which is the same self-contradiction note 37 §4.1 recorded
    // between this route and `lib/ai/sources.js`.
    blockedBy: "no-observations",
  },
  {
    href: "/dashboard/climate",
    label: "Climate",
    blurb: "Temperature and rain since 1991: series, the year's shape, spreads by month, calendars, cycles",
    // A section of charts (note 64): it reads through the routes the other items ask.
    api: null,
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/atmosphere",
    label: "Atmosphere",
    blurb: "The column of air on a skew-T and a tephigram, winds aloft, the wind rose, radiation, the shape of the day",
    // A section of charts (note 64): it reads through the routes the other items ask.
    api: null,
    kind: "context",
    blockedBy: null,
  },
  /**
   * ⭐ A grower's weather needs as a profile, and the forecast projected onto it.
   *
   * `kind: "context"`, beside Weather, for the reason Weather is context: the forecast is what
   * Open-Meteo asserts, and nothing here enters a coalition. ⚠️ `api: null` and `blockedBy: null`
   * for the reason Tracks gives: the engine runs in this tab (`lib/gdw/engine.js`), so there is
   * no route to be blocked, and a gate named here would tell the assistant the page has no data
   * when it may be showing a full report.
   */
  {
    href: "/dashboard/crop-weather",
    label: "Crop weather",
    blurb: "What your crop needs from the weather, as a profile — and the forecast checked against it",
    api: null,
    kind: "context",
    blockedBy: null,
  },
  /**
   * ⭐ The one entry that is not about a source. A reason is what the exchange sets out to find
   * for a profile; an extension is assembled for it from the registered ones and dropped after
   * the run (`lib/reason`, note 57).
   *
   * `kind: "context"`: every reading it uses is a provider's, for a declared place, and nothing
   * it concludes enters a coalition. ⚠️ `api: null` and `blockedBy: null` for the reason Crop
   * weather gives: both engines run in the tab, and the readings come from `/api/sources`, one
   * route per dataset. A slot that cannot be filled says so on the page, per slot; there is no
   * single gate that describes that.
   */
  {
    href: "/dashboard/reasons",
    label: "Reasons",
    blurb: "What the exchange sets out to find for this profile, the extension it assembles to find it, and how the answer has held",
    api: null,
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/vegetation",
    label: "Vegetation",
    blurb: "The record, the year's shape, years compared, the rain before, burns, the newest pictures",
    // A section of charts (note 64): it reads through the routes the other items ask.
    api: null,
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/wildlife",
    label: "Plants and animals",
    blurb: "Records of organisms around the place: by class, as a tree of life, by season, by how they were made",
    // A section of charts (note 64): it reads through the routes the other items ask.
    api: null,
    kind: "context",
    blockedBy: null,
  },
  /**
   * Regions drawn on the map (note 62). The drawing, measuring and overlaying are the helicopter
   * regions package's; what is projected onto a region is the exchange's readers and cycles.
   */
  {
    href: "/dashboard/regions",
    label: "Regions",
    blurb: "Draw and name your ground, project its weather and greenness history onto it, and compare it with other ground",
    api: "/api/regions/weather",
    kind: "context",
    blockedBy: null,
  },
  /**
   * ⭐ Two pages of one test (note 61). Each asks `/api/change/compare` for two Sentinel-2
   * captures of the profile's ground: Changes in four bands, Growth in greenness.
   *
   * `kind: "context"`: the captures are a provider's, for a declared place, and a certified
   * block is a difference the declared allowances do not explain. It locates nothing and enters
   * no coalition. ⚠️ `blockedBy: null`: the page asks for the list of captures first and says
   * per request what is missing (a sign-in, the catalogue, a capture's files); no single gate
   * describes that.
   */
  {
    href: "/dashboard/change",
    label: "Changes",
    blurb: "What changed on the profile's ground between two satellite captures, beyond what the satellite, the air and the sun explain",
    api: "/api/change/compare",
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/growth",
    label: "Growth",
    blurb: "Where the vegetation grew or died back between two satellite captures, by the same test",
    api: "/api/change/compare",
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/changed",
    label: "Change in charts",
    blurb: "What the change test certified between two captures: by block size, by band, and block by block",
    // A section of charts (note 64): it reads through the routes the other items ask.
    api: null,
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/checks",
    label: "Checks",
    blurb: "Past forecasts held to what was read, the misses, and what each answer rests on",
    // A section of charts (note 64): it reads through the routes the other items ask.
    api: null,
    kind: "context",
    blockedBy: null,
  },
  /**
   * ⭐ No route of its own. The page reads through the routes the other items already ask
   * (`/api/sources/…`, `/api/regions/weather`, `/api/orbit/tracks`) and through the engines
   * loaded in the tab; a table is read when a view that needs it is opened (note 63).
   */
  {
    href: "/dashboard/science",
    label: "Scientific views",
    blurb: "A catalogue of 250 kinds of scientific view over this ground's readings: drawn, drawn elsewhere, or not drawn with the reason",
    api: null,
    kind: "context",
    blockedBy: null,
  },
  {
    href: "/dashboard/traffic",
    label: "Traffic",
    blurb: "Conditions on haulage corridors",
    api: "/api/feeds/traffic",
    kind: "context",
    blockedBy: "no-provider",
  },
  {
    href: "/dashboard/prices",
    label: "Economics",
    blurb: "External reference quotes — not exchange prices",
    api: "/api/feeds/prices",
    kind: "context",
    blockedBy: "no-provider",
  },
  {
    href: "/dashboard/advisories",
    label: "Advisories",
    blurb: "Agronomic and phytosanitary notices",
    api: "/api/feeds/advisories",
    kind: "context",
    blockedBy: "no-provider",
  },
];

export const RIGHT_RAIL = [
  {
    href: "/dashboard/foreman",
    label: "Foreman",
    blurb: "Your own record of your own activity, checked against itself",
    api: "/api/process/foreman",
    kind: "process",
    blockedBy: "no-participant-record",
  },
  /**
   * ⚠️ **The endpoint, the blurb and the gate all changed together, and the gate is the one that
   * mattered.**
   *
   * This read `/api/process/transport` behind `cohesion-gate`: haulage legs are coalition legs,
   * and assembly waits on the cohesion test. That remains exactly true of coalition legs, and
   * `/api/process/transport` still says so to anything that asks it.
   *
   * ⭐ What the rail shows now is what `notes/40` §3.1 assigned to it — *"the hop gradient …
   * ranked by the cell algebra … This becomes the `transport` rail, which is currently a stub"* —
   * routes a consignment *could* take, held as bands by `lib/silk` and ranked only where they
   * separate. That needs no coalition and no address. It needs a position to route from.
   *
   * ⚠️ So the fallback gate is `no-observations`. Left as `cohesion-gate`, an unreachable BFF
   * would have told a participant this page was waiting on an unrun experiment when it was
   * waiting on a GPS fix — a diagnosis that is actionable and whose action cannot work, which
   * is the mistake this file already records under `no-session`, `model-too-slow` and
   * `upstream-unreachable`.
   *
   * ⚠️ `kind` stays `"process"` because the rail it sits on is about a consignment in motion,
   * but nothing the page shows is the exchange's own record: every figure is `asserted`, and the
   * declaration says so above the first row.
   */
  {
    href: "/dashboard/transport",
    label: "Transport",
    blurb: "Where a consignment could go, as bands — ranked only where the routes separate",
    api: "/api/journey/board",
    kind: "process",
    blockedBy: "no-observations",
  },
  /**
   * ⭐ The first rail entry whose content does not come from a route.
   *
   * `api: null` and `blockedBy: null`, and both are statements rather than omissions. The track
   * engine (`lib/gdc/engine.js`) runs in the browser on files the participant drops, so there is
   * no endpoint to fetch and therefore no gate an endpoint could name. ⚠️ `blockedBy: null`
   * matters to the assistant as much as to the page: `lib/ai/agents.js` writes *"this page has no
   * data"* into the system prompt for any entry that names a gate, and here that would be false.
   *
   * ⚠️ **On the process rail, and not an observation source.** A haulage trace is where a
   * vehicle was, which is process — *what is happening to a consignment* — and it is kept out of
   * the four observation entries on the left deliberately. Those fold into `fusion::Estimate`,
   * which is where a *holding* is; a 40 km track folded in as fixes would drag the estimate down
   * the road. So there is no `constrains` here, for the reason Terrain lost its own.
   *
   * ⚠️ `kind: "process"` describes whose record it is, not what it proves. `notes/22` §7: an
   * unsigned trace supplied by the transporter is *"an assertion, not a measurement"*. The page
   * says the same thing in its first sentence, and nothing on it is offered to the exchange as
   * evidence that a journey took place.
   */
  {
    href: "/dashboard/tracks",
    label: "Tracks",
    blurb: "Recorded journeys, read in your browser — a value is admitted only where two independent sensors agree",
    api: null,
    kind: "process",
    blockedBy: null,
  },
  /**
   * ⭐ The machine that does the work, which no other rail holds (`notes/53`).
   *
   * Philharmonic's core is vendored (`lib/phm/engine.js`) and stands each wearing part of a
   * tractor, a lorry or a pump from the life it has had: what its dials showed, the work
   * recorded since, the service carried out. A recording analysed on Tracks can be handed over
   * and is counted as that machine's work, so service follows what the machine did and not the
   * calendar. `api: null` and `blockedBy: null` for the reason Tracks gives: the engine runs in
   * this tab on a record that no route sees.
   *
   * ⚠️ Directly under Tracks on purpose. Tracks reads a journey; this page asks what the journey
   * cost the machine that made it.
   *
   * ⚠️ `kind: "process"` describes whose record it is, not what it proves. A dial read by the
   * keeper is the keeper's word, and the page marks it so.
   */
  {
    href: "/dashboard/machines",
    label: "Machines",
    blurb: "What each of your machines needs now, counted from the work it has done — a part is due only when every figure says so",
    api: null,
    kind: "process",
    blockedBy: null,
  },
  /**
   * ⭐ Validation across graphs: a claim checked against the reports several extensions already
   * wrote — weather, tracks, video (kage), audio (tsuchi) — by comparing their bands, not by
   * running any engine again. Process, not context: it is a view onto evidence a participant
   * brings about something that happened. ⚠️ `api: null`: every file is read in the tab.
   */
  {
    href: "/dashboard/witness",
    label: "Witness",
    blurb: "Check a claim against the graphs other extensions wrote — agreement between independent sources, nothing recomputed",
    api: null,
    kind: "process",
    blockedBy: null,
  },
  {
    href: "/dashboard/monitoring",
    label: "Monitoring",
    blurb: "Growing and handling, as recorded at source",
    api: "/api/process/monitoring",
    kind: "process",
    blockedBy: "sealed-sensors",
  },
  {
    href: "/dashboard/graph",
    label: "Knowledge graph",
    blurb: "The occupied trie this is all addressed in",
    api: "/api/process/graph",
    kind: "process",
    blockedBy: "cohesion-gate",
  },
  {
    href: "/dashboard/predictions",
    label: "Predictions",
    blurb: "What the next satellite capture of the ground will read, cell by cell, and how the last prediction did",
    // ⭐ No route and no gate since note 60. The page runs one reason in the tab
    // (`next-capture`), as the Reasons page does. `no-forecast-method` stays in `GATES`: the
    // route `/api/process/predictions` still answers with it, since no forecast is computed
    // on the server.
    api: null,
    kind: "process",
    blockedBy: null,
  },
  /**
   * ⭐ The second entry with no route behind it, for the reason Tracks gives.
   *
   * The sandbox (`lib/script`, `notes/40` §3.2) runs scripts in the page over what the other
   * rails already serve — the folded position, the sky, the weather, a track handed over from
   * Tracks. It has no endpoint of its own and nothing that could gate it: with nothing loaded,
   * a script reports line by line what it could not ask. So `api: null`, `blockedBy: null`.
   *
   * ⚠️ Last-but-one on the rail on purpose. It is a way of *asking* the other pages questions,
   * not a source of anything they lack, and placing it above them would suggest otherwise.
   */
  {
    href: "/dashboard/sandbox",
    label: "Sandbox",
    blurb: "Scripts over your own position, sky, weather and tracks — every line answered, or declined with its reason",
    api: null,
    kind: "process",
    blockedBy: null,
  },
  /**
   * ⭐ Every financial aspect of the exchange, in one workbench: what a lot embodies and the
   * levy, where its steps took place, the invoice of a sale and its payment, the foreman record
   * a lot is built from, the receipts and the published constants. Computed by
   * `dcat-ap-plus-finance` through `olduvai-server/src/finance.rs`. ⚠️ `kind: "process"`
   * because every figure on it is a computation over what the participant entered.
   */
  {
    href: "/dashboard/finance",
    label: "Finance",
    blurb: "Costs, levies, places, invoices and payments: every figure a band with what it rests on, every answer with its receipt",
    api: "/api/finance/setup",
    kind: "process",
    blockedBy: "no-finance-tool",
  },
  {
    href: "/dashboard/ledger",
    label: "Ledger",
    blurb: "Hash-chained assembly record",
    api: "/api/ledger",
    kind: "process",
    blockedBy: "gate-and-ledger",
  },
];

/**
 * Human-readable gates.
 *
 * ⭐ A blocked page says *which* gate blocks it and *why that gate exists*. "Coming soon"
 * would be a smaller lie than fake data but a lie all the same — it implies the only thing
 * missing is time. What is actually missing is a measurement that might come back negative
 * and change the design.
 */
export const GATES = {
  "cohesion-gate": {
    title: "Behind the cohesion gate",
    detail:
      "The engine is gated on the cohesion test: if the intrinsic triple does not cluster, everything built on it is built on sand. That test has not been run, and it is allowed to fail.",
    reference: "notes/30-programming-structure.md §7 step 3",
  },
  "gate-and-ledger": {
    title: "No assemblies recorded",
    detail:
      "The ledger is written per-leg at coalition assembly, because the assembly path is unrecoverable afterwards. Nothing has been assembled, so there is nothing to show.",
    reference: "notes/30-programming-structure.md §7 step 5",
  },
  "participant-identity": {
    title: "No participant service",
    detail:
      "Your account says who is asking; it is under Account, in the corner of every page. A participant's entry — an address in the trie, with every confirmed field attributed and appended — is not built, and it waits on the cohesion test.",
    reference: "notes/30-programming-structure.md §5.1",
  },
  "sealed-sensors": {
    title: "No sealed readings",
    detail:
      "A process reading is only evidence if it is sealed at the source. An unsealed reading is an assertion by whoever entered it, and would carry no evidential weight.",
    reference: "notes/19-sealed-sensors.md",
  },
  /**
   * ⭐ The only gate here a participant can clear themselves.
   *
   * Every other gate in this table waits on a research result or an unbuilt service. This
   * one waits on a process on their own machine, so its `detail` names the remedy rather
   * than the reason — there is no point explaining the epistemics of a stopped daemon.
   */
  "no-model": {
    title: "No local model running",
    detail:
      "The assistant's base model runs locally through Ollama, so that what you describe about your consignment stays on your machine. Ollama is not running, or has no model installed.",
    reference: "notes/31-dashboard-design.md item 1",
  },
  /**
   * ⚠️ Separated from `no-model` after a live run reached it. The model was installed and
   * answering; one stage simply ran past 180 seconds.
   *
   * ⭐ Sharing `no-model` looked harmless and was not: it told someone whose machine is slow
   * to install a model they already have, which is a remedy that cannot work and gives no
   * clue why. A gate is read as a diagnosis, so a gate that names the wrong cause costs more
   * than a vague one.
   *
   * Measured cause on the machine that produced it: Ollama running on CPU with no GPU share,
   * at roughly six tokens per second. That is a fact about the deployment rather than about
   * this codebase, which is why the detail describes it instead of promising a fix here.
   */
  "model-too-slow": {
    title: "The model is too slow to finish",
    detail:
      "The assistant's base model is installed and answering, but one stage ran past the time a single request allows. This is a property of where the model is running rather than of what was asked — on a machine without GPU acceleration each stage takes minutes.",
    reference: "notes/31-dashboard-design.md item 1",
  },
  "no-provider": {
    title: "No provider configured",
    detail:
      "This feed needs an external provider, and choosing one is a research decision about what can be verified at what resolution — not a matter of picking an SDK.",
    reference: "notes/30-programming-structure.md §5.3",
  },
  /**
   * ⭐ Not a gate on unbuilt machinery. The machinery exists.
   *
   * `olduvai_core::fusion` is implemented and tested; `Positions` in the server folds a log
   * into an estimate and proves the fold. What is absent is *observations* — nobody has
   * recorded any. Saying "no provider" here would be wrong in a way that matters: it would
   * send someone to configure an API when what is needed is a first reading.
   *
   * ⚠️ **This no longer fires for an empty log on the position route, and that is the point.**
   * `/v1/observe/:source` and `/v1/position` now exist upstream, and an unobserved participant
   * gets `200` with the uninformed prior rather than a 503 — because "we do not know where you
   * are, to within 200 km" is an *answer*. The gate remains for the rails that have no
   * ingestion path at all, where there is genuinely nothing to ask for.
   */
  /**
   * ⚠️ Split out of `no-observations`, and the split is the point.
   *
   * `feeds/[feed].js` deliberately does not 401 a signed-out visitor — a page should say what
   * it needs rather than reject the reader. But it answered `no-observations`, which is the
   * gate for *"you are signed in and have submitted no fix"*, so a signed-out reader was told
   * to submit a GPS fix. ⚠️ Submitting one would then have failed at `requireSession` for a
   * reason no page named.
   *
   * ⚠️ **It is reached two ways, and the wording has to serve both.** `feeds/[feed].js` answers
   * it explicitly for a signed-out visitor; `RailPage` maps a bare 401 `reason:
   * "unauthenticated"` onto it for every other route, because `requireSession` sends no
   * `blockedBy` at all and the manifest fallback then rendered *"Nothing observed yet"* — a
   * sentence that reads as an *answer* rather than an error, which is worse than an outage
   * message. So the detail below names both rails and both nouns (position, record) rather
   * than only the left rail's.
   *
   * ⭐ This is the third instance in this file of the same lesson — see `model-too-slow`,
   * separated from `no-model` for exactly this, and `upstream-unreachable`, separated from
   * `no-observations` below. **A gate is read as a diagnosis, so a gate naming the wrong
   * precondition is worse than a vague one: it is actionable, and the action cannot work.**
   * This one cost two debugging sessions, because it sent every diagnosis after position
   * acquisition while the real state was *not signed in*.
   */
  "no-session": {
    title: "Not signed in",
    detail:
      "Every page in both rails is drawn around one participant — a position is folded per participant, and a record is kept per participant. There is no session here, so there is nobody to draw them for. This says nothing about what you have observed or recorded: signing in is what these pages are waiting on.",
    reference: "notes/33-position-fusion.md §5",
  },
  "no-observations": {
    title: "Nothing observed yet",
    detail:
      "Position is folded from an observation log, and this source has contributed nothing to it. The filter is built and answers regardless: with no observations the estimate is the uninformed prior — a 200 km sigma, which is a statement that we do not know where you are rather than a rough guess.",
    reference: "notes/33-position-fusion.md §5",
  },
  /**
   * ⚠️ Not a research gate, and the only entry here that is nobody's decision.
   *
   * Every other gate in this table describes something unbuilt or undecided. This one means
   * the machinery exists and did not answer — a stopped `olduvai-server`, a timeout, a 500.
   * It is kept distinct from `no-observations` because conflating them would report an
   * outage as an epistemic limit, which is the most flattering possible lie about a
   * deployment.
   */
  "upstream-unreachable": {
    title: "The exchange server did not answer",
    detail:
      "This view is computed by olduvai-server, which is unreachable, timed out, or returned an error. Nothing is wrong with the method — the numbers below are the uninformed prior's own values and not a cached estimate, so nothing shown here rests on a reading that was not taken.",
    reference: "web/src/lib/api/upstream.js",
  },
  /**
   * ⭐ **Retired: nothing selects this gate any more, and it is kept as a record rather than as
   * a reachable state.**
   *
   * Distinct from `no-provider` on purpose — element sets are public and free, so this gate was
   * about ingestion rather than a commercial decision. That was the literal truth for as long as
   * it stood: `olduvai_core::orbit` was complete and tested and had **no caller anywhere in the
   * server**, so nothing propagated anything.
   *
   * `crates/olduvai-server/src/seed.rs` gave it one, and compiles a Celestrak element set into
   * the binary with `include_str!` — deliberately, so *"a deployment cannot half-exist: either
   * the binary has elements or it does not build"*. ⚠️ A server that answers a request therefore
   * has elements, and this gate could only fire as a false diagnosis: it would tell a reader to
   * ingest a file that is already inside the binary answering them.
   *
   * ⚠️ Left in the table rather than deleted because a page can still name it — `RailPage` looks
   * gates up by key, and an entry vanishing from here while a stale build still sends the key
   * would render an empty gate with no title. It costs one object and preserves the account of
   * why the satellites rail was empty for as long as it was.
   */
  "no-elements": {
    title: "No orbital elements loaded",
    detail:
      "An overpass here is a computation, not a lookup: the two-line element set and the timestamp go in the ledger so anyone can recompute the answer and get our bytes. No element set has been ingested, so there is nothing to propagate.",
    reference: "notes/30-programming-structure.md §5.3, olduvai-core::orbit",
  },
  "no-participant-record": {
    title: "No activity recorded",
    detail:
      "The foreman is your own append-only record of your own activity, checked for coherence against itself. It is advisory to you and carries no weight on the exchange — platform guarantees attach at sale. Nothing has been recorded yet.",
    reference: "notes/33-position-fusion.md §3, olduvai-core::foreman",
  },
  /**
   * ⭐ A gate the operator clears, not the participant. The computation exists and is tested;
   * what is missing is the program on the server's machine.
   */
  /**
   * ⚠️ Payments need two things the tool does not supply itself: somewhere durable to record
   * them, and a payment gateway. Each has its own gate, because the remedy differs.
   */
  "no-payment-gateway": {
    title: "No payment gateway is configured",
    detail:
      "Invoices can be settled, but not collected: the server was started without the PAYNOW_* settings of a Paynow integration. Whoever runs the server adds them; nothing about the invoice is wrong.",
    reference: "dcat-ap-plus-finance README, Settlement and payments",
  },
  "no-durable-ledger": {
    title: "No durable payment ledger",
    detail:
      "A payment is recorded in an append-only ledger on the server's disk, and this server was started without OLDUVAI_STATE_DIR, so there is nowhere to record one. No payment is taken until there is.",
    reference: "crates/olduvai-server/src/finance.rs",
  },
  "no-finance-tool": {
    title: "The finance tool is not installed",
    detail:
      "Costs, levies and place decisions are computed by dcat-ap-plus-finance, which olduvai-server runs for each request. The server could not start it. Installing it, or pointing OLDUVAI_FINANCE_CMD at it, is all this page waits on; nothing about your entries is being judged.",
    reference: "crates/olduvai-server/src/finance.rs",
  },
  /**
   * The literature search's gate: like the finance tool, a program on the server's machine,
   * cleared by the operator. The exchange's own notes are searched without it.
   */
  "no-search-tool": {
    title: "The literature search is not installed",
    detail:
      "Papers are found by folly, which olduvai-server runs for each search. The server could not start it. Installing folly on the server, or pointing OLDUVAI_FOLLY_CMD at it, is all this waits on; the exchange's own notes can still be searched.",
    reference: "crates/olduvai-server/src/search.rs, notes/50-search.md",
  },
  "no-exchange-corpus": {
    title: "The exchange's notes are not indexed",
    detail:
      "olduvai-server copies the notes, the README and the crates' module docs into a directory of its own and indexes them there. That failed, and the reason is below. Nothing is searched until it succeeds, rather than searching whatever directory happened to be at hand.",
    reference: "crates/olduvai-server/src/search.rs",
  },
  /**
   * ⚠️ The one gate in this table that may never lift, and the wording says so.
   *
   * Every other entry here waits on work. This one waits on a *decision that a forecast can
   * be made honestly at all*. A yield prediction that cannot state what it rests on is a
   * number that will be treated as evidence, and the exclusion of AI from synthesis exists
   * precisely because a plausible unrecomputable number is worse than no number.
   */
  "no-forecast-method": {
    title: "No forecast method chosen",
    detail:
      "A prediction shown here would have to be recomputable from the ledger years later by someone without the model that produced it. No method meeting that has been chosen, and it is an open question whether one exists at the resolution a single holding needs. Until then this page shows nothing rather than a number that would be read as evidence.",
    reference: "notes/30-programming-structure.md §7 step 4",
  },
  /**
   * The three ways the terrain extension gives no record (`lib/api/gdt.js:readTerrain`). Each
   * comes with the sentence of what happened, which the page prints under the gate.
   */
  "terrain-engine": {
    title: "The terrain engine is not installed",
    detail:
      "The ground is read by the terrain extension's own program, started on the server. It is not on this machine, so no height was read and none is shown in its place.",
    reference: "scripts/build-terrain-engine.sh; notes/59-terrain-from-the-extension.md",
  },
  "terrain-no-tile": {
    title: "No file of heights holds this place",
    detail:
      "The elevation model is published as files of one degree by one degree, and only where there is land. The file for this place does not exist.",
    reference: "web/src/lib/gdt/record.js (tileOf)",
  },
  "terrain-refused": {
    title: "The terrain engine refused",
    detail:
      "The terrain extension read the script and gave a refusal in place of a record. Its own sentence is below; nothing was drawn from a record it did not give.",
    reference: "web/src/lib/api/gdt.js",
  },
};

/** Look up a rail entry by pathname, for a page to describe itself. */
export function findEntry(href) {
  return [...LEFT_RAIL, ...RIGHT_RAIL].find((e) => e.href === href) ?? null;
}
