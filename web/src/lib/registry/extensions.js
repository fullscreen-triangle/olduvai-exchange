/**
 * The exchange's registry: what each extension and engine can state or derive here.
 *
 * # ⭐ Why the exchange keeps one
 *
 * A profile is slots to be filled. Writing a new extension for every profile does not hold:
 * profiles are generated for a reason (`lib/reason/reasons.js`), and reasons are many. So the
 * extensions that exist are **combined for one reason into an extension that lasts as long as
 * the run** (`lib/reason/assemble.js`). To combine them the exchange has to know, in one place,
 * what each can fill. That is this file: one entry per extension or engine, in the terms of
 * contract K6: the slots it derives and the tool that derives each.
 *
 * hinde keeps such a registry for the science extensions. This is the exchange's, for what is
 * used here, and it says of each entry **how it is mounted here**, because a tool that is not
 * mounted fills nothing however well it is declared.
 *
 * # What an entry holds
 *
 * - `mounted`: `"page"` (a compiled package the page runs), `"server"` (a program the server
 *   runs), `"exchange"` (arithmetic in this repository), or `null` (declared, not mounted).
 * - `tools`: what it derives. `takes` and `gives` are slot names; a tool whose `takes` are all
 *   filled can fill its `gives`. ⚠️ For an engine that describes itself (`manifest: true`) the
 *   list here is only the tools a reason has used so far; the engine's own manifest is the
 *   full list and is read at run time, never transcribed.
 *
 * ⚠️ An entry is a statement about a tool **as used here**. The tools were not written for the
 * exchange; `note` says what the exchange takes from each.
 */

export const EXTENSIONS = Object.freeze([
  {
    id: "geodcat-ap-plus-consumer",
    label: "Dataset records",
    repository: "fullscreen-triangle/sighthound (geodcat-ap-plus-consumer)",
    mounted: "page",
    module: "lib/gdc/engine.js",
    note:
      "Describes a dataset as a GeoDCAT-AP record: where it covers, when, what it carries, where it is read from and under what licence. The exchange writes every source of readings in that record (lib/registry/catalogue.js). Its recording engine (FIT, GPX, TCX, KML) is the Tracks page.",
    tools: [],
  },
  {
    id: "geodcat-ap-plus-weather",
    label: "Weather",
    repository: "gitlab.com/k.sachikonye/geodcat-ap-plus-weather",
    mounted: "page",
    module: "lib/gdw/engine.js",
    manifest: true,
    note:
      "45 tools over quantities of the air, each a band in and a band out or one refusal sentence. A reason uses `covering` to choose, among the catalogue's datasets, those that cover its place, its window and the variable a slot needs.",
    tools: [
      {
        name: "covering",
        takes: ["claim", "catalogue"],
        gives: ["covering"],
        question: "Which datasets of this catalogue cover this place and window for these variables?",
      },
    ],
  },
  {
    id: "decisions",
    label: "Decisions",
    repository: "git.uni-greifswald.de/sachikonyk/decisions",
    mounted: "page",
    module: "lib/dcs/engine.js",
    manifest: true,
    note:
      "Estimates as intervals whose ends say what they rest on, and a check of whether past estimates held. A reason uses `reference-class` for what lies ahead and `coverage-monitor` to hold that estimate to the past.",
    tools: [
      {
        name: "reference-class",
        takes: ["past", "alpha"],
        gives: ["estimate"],
        question: "What interval do past values of the same kind give for the next one, at this error budget?",
      },
      {
        name: "coverage-monitor",
        takes: ["outcomes"],
        gives: ["hits", "rate"],
        question: "Did past estimates hold?",
      },
    ],
  },
  {
    id: "exchange",
    label: "Exchange",
    repository: "this repository (lib/reason/series.js)",
    mounted: "exchange",
    module: "lib/reason/series.js",
    note:
      "Arithmetic on a series that draws no conclusion: the value at a date, a total over a window, the values at the same time of other years. Kept here because none of it is a decision; every decision is an engine's.",
    tools: [
      { name: "value-at", takes: ["series", "as_of"], gives: ["value"], question: "What is the latest reading at or before this date?" },
      { name: "total-over", takes: ["series", "as_of", "days"], gives: ["total"], question: "What do the readings of the days before this date add up to?" },
      { name: "latest-event", takes: ["series", "as_of"], gives: ["event"], question: "When was the latest event at or before this date?" },
      { name: "same-time-of-year", takes: ["series", "as_of", "horizon_days"], gives: ["past"], question: "What did this quantity read at the target's time of year, in each earlier year?" },
      { name: "years-alike", takes: ["past", "series", "as_of", "days"], gives: ["past"], question: "Which earlier years were most like this one in the days before?" },
    ],
  },
  {
    id: "exchange-cycles",
    label: "Exchange: cycles",
    repository: "this repository (lib/cycle/)",
    mounted: "exchange",
    module: "lib/cycle/cycle.js",
    note:
      "A quantity that returns, kept as a record: its period, mean, swing and peak, fitted to samples taken at known instants. Short cycles sit inside long ones, so a measured day says something of the year it falls in. The arithmetic is here; every band is asked of the decisions engine, and a tool that asks says so (`asks`).",
    tools: [
      { name: "year-cycle", takes: ["series", "as_of"], gives: ["cycle"], question: "What is the year's cycle of this quantity: how far does it swing, and when does it peak?" },
      { name: "day-cycles", takes: ["series", "as_of"], gives: ["series"], question: "What was the day's cycle in each period, through the passes of every satellite at their own hours?" },
      { name: "season-start", takes: ["series", "cycle", "as_of", "alpha"], gives: ["start"], asks: ["reference-class"], question: "Between which two readings did this season start?" },
      { name: "count-since", takes: ["start", "as_of"], gives: ["count"], question: "How many days have been counted since the start?" },
      {
        name: "stage-from-reading",
        takes: ["series", "start", "as_of", "alpha"],
        gives: ["days"],
        asks: ["reference-class"],
        question: "To which days of earlier seasons does this reading belong, and does the count fall among them?",
      },
      { name: "next-pass", takes: ["series", "as_of"], gives: ["instant"], question: "When is the next capture due, and how well have earlier ones kept the orbit's repeat?" },
      { name: "soil-situation", takes: ["soil"], gives: ["seeds"], question: "Which compounds does this soil hold on this day, and does air reach into it?" },
      { name: "thermal-diffusivity", takes: ["soil"], gives: ["strata"], question: "How fast does each stratum of this soil pass heat on, and how deep does a day or a year reach in it?" },
      { name: "wave-at-depth", takes: ["soil", "year", "swing", "days", "as_of"], gives: ["wave"], question: "How large and how late are the surface's day and year at each depth below it?" },
      {
        name: "predict-capture",
        takes: ["series", "next", "as_of", "alpha"],
        gives: ["estimate", "cells"],
        asks: ["reference-class", "coverage-monitor"],
        question: "What will each cell of the ground read at the next capture, and how did the newest capture compare with what was predicted for it?",
      },
    ],
  },
  {
    id: "geodcat-ap-plus-terrain",
    label: "Terrain",
    repository: "gitlab.bitspark.com/chombo/geodcat-ap-plus-terrain",
    mounted: "server",
    module: "lib/api/gdt.js",
    manifest: true,
    note:
      "Elevation as whole counts of a declared floor over cells, read from a file of heights: an interval for every cell, whether it was measured or filled in, coarser cells as exact sums, and where a cell drains as far as the intervals decide. The exchange starts its command with a terrain script for the profile's place (lib/gdt/record.js) and draws the record by its rules (lib/gdt/scene.js). Its nine tools, its columns and its comparison of two models are not used yet.",
    tools: [
      {
        name: "terrain-script",
        takes: ["place", "surface_height"],
        gives: ["ground", "drainage"],
        question: "What does this file of heights settle about the ground around this place, cell by cell?",
      },
    ],
  },
  {
    id: "dcat-ap-plus-microbiology",
    label: "Microbiology",
    repository: "git.uni-greifswald.de/sachikonyk/dcat-ap-plus-microbiology",
    mounted: "page",
    module: "lib/mbi/engine.js",
    note:
      "Completes a graph of reactions by computing where a reasoner would chain assertions. Its core, compiled to WebAssembly, gives the scope of a set of compounds in a network: what can be made, in how many steps, by which reaction first. The extension reads models of single organisms; for a soil the exchange states the network (lib/soil/life.js) and supplies the situation from the soil record. Its thermodynamics, its colonies and its circuit run in Python and are not mounted.",
    tools: [
      {
        name: "scope",
        takes: ["network", "seeds"],
        gives: ["scope"],
        question: "From these compounds, which can this network of reactions make, in how many steps, and by which reaction first?",
      },
    ],
  },
  /**
   * kage's change test and helicopter's regions (notes 61, 62). Both are helicopter's; both
   * run here from source kept in this repository, each held to its origin by a test: the change
   * test to what kage's own code said of a recorded case, the regions files to their hashes.
   *
   * ⚠️ No reason names these tools yet. The Changes, Growth and Regions pages ask them directly,
   * and the Predictions page hands its two newest captures to `change`. They are entered so the
   * registry says what the exchange can do, and so a reason can be given them.
   */
  {
    id: "kage",
    label: "Change between captures (kage)",
    repository: "fullscreen-triangle/helicopter (kage)",
    mounted: "exchange",
    module: "lib/change/decide.js",
    note:
      "Whether two captures of one ground differ by more than the declared differences explain: a shift of up to a pixel, the gain between them give or take a tolerance, and the sensor's noise. kage's test (kage.change.decide, commit 5ef59de) is written again in JavaScript in lib/change and held to kage's own answers on a recorded case; kage itself is not run. It compares and makes nothing: the prediction of a capture is `exchange-cycles.predict-capture`, and the predicted capture is held to the real one cell by cell there. Here the real capture is held to the one before it, block by block. Its reports on recordings are still read on the Witness page. The tolerance is calibrated on this ground and did not hold from one season to the next (note 61 §4).",
    tools: [
      {
        name: "change",
        takes: ["capture_before", "capture_after"],
        gives: ["changed_blocks"],
        question: "Which blocks of this ground, from 10 m to 640 m on a side, differ between these two captures by more than a shift of a pixel, the gain and the noise explain?",
      },
      {
        name: "growth",
        takes: ["capture_before", "capture_after"],
        gives: ["greener_blocks", "browner_blocks"],
        question: "Which blocks are greener or browner in the later capture than the same declared differences allow?",
      },
    ],
  },
  {
    id: "helicopter-regions",
    label: "Regions drawn on a map (helicopter)",
    repository: "fullscreen-triangle/helicopter (typescript/regions)",
    mounted: "page",
    module: "lib/regions/helicopter/index.js",
    note:
      "Ground a participant draws: shapes with a name, a note and tags, measured on the WGS 84 ellipsoid, masked onto a raster, laid over one another, and written to and read from GeoJSON. Vendored as source with each file's hash (lib/regions/build.js); the package is not yet committed in helicopter, so no commit is recorded. What is projected onto a region is the exchange's own readers and cycles. A drawing stays in the participant's browser; the server is told points inside it, or its outline for a change test, never its name or note.",
    tools: [
      {
        name: "measure-region",
        takes: ["region"],
        gives: ["region_area", "region_points"],
        question: "How large is this drawn ground, and at which points inside it should a record be read?",
      },
      {
        name: "overlay-regions",
        takes: ["region", "other_region"],
        gives: ["shared_area"],
        question: "How much ground do these two regions share, as an interval?",
      },
      {
        name: "mask-region",
        takes: ["region", "raster_grid"],
        gives: ["blocks_inside"],
        question: "Which blocks of this raster lie wholly inside the region?",
      },
    ],
  },
  {
    id: "spectacular",
    label: "Linked views (spectacular)",
    repository: "fullscreen-triangle/spectacular (packages/viz)",
    mounted: "page",
    module: "lib/spectacular/runtime.js",
    note:
      "Linked views of one flat table over a crossfilter that runs in WebAssembly: a brush in one view filters the others, and a selection comes back as the records that pass. The Scientific views page draws its catalogue with it (lib/science/views.js), and the Reasons and Requirements pages their checks. It draws and selects; it decides nothing about what a record means.",
    tools: [
      {
        name: "linked-views",
        takes: ["table", "view_spec"],
        gives: ["selected_records"],
        question: "Which records of this table pass every brush drawn on its views?",
      },
    ],
  },
  // Declared, not mounted. A reason that needs one of these has its slot left open, with
  // "mounting" as what it needs. They are listed so the registry says what exists.
  {
    id: "plasmata",
    label: "Physics (plasmata)",
    repository: "plasmata",
    mounted: null,
    note: "Whether a sensor's measurement keeps to physics: terms with units, joins, and a verdict of consistent, contested or unfinished. Not mounted.",
    tools: [],
  },
  {
    id: "svar",
    label: "Plans over sources (svar)",
    repository: "semantics/four-sided-triangle (svar)",
    mounted: null,
    note: "Runs a written plan across declared sources and says of each leaf whether it was answered, empty or never reached. Not mounted.",
    tools: [],
  },
  {
    id: "shigenaga",
    label: "Cuts (shigenaga)",
    repository: "physics/maxwell (shigenaga)",
    mounted: null,
    note: "Which items come away together, and at what cost. Not mounted.",
    tools: [],
  },
  {
    id: "ndombolo",
    label: "Semantics (ndombolo)",
    repository: "semantics/kwasa-kwasa (ndombolo)",
    mounted: null,
    note: "A person's words laid over a profile's slots: stated, missing, to be asked. Not mounted.",
    tools: [],
  },
  {
    id: "dcat-ap-plus-compound",
    label: "Compound",
    repository: "bioinformatics/borgia (dcat-ap-plus-compound)",
    mounted: null,
    note: "Formula, element counts and masses of a compound from its structure. Not mounted.",
    tools: [],
  },
  {
    id: "dcat-ap-plus-catalysis",
    label: "Catalysis",
    repository: "physics/maxwell (dcat-ap-plus-catalysis)",
    mounted: null,
    note: "Balances, thermodynamics and kinetics of a reaction. Not mounted.",
    tools: [],
  },
  {
    id: "mobility-dcat-ap-plus-route",
    label: "Custody (route)",
    repository: "distributed/verum (mobility-dcat-ap-plus-route)",
    mounted: null,
    note: "Custody of an item by hand-overs. Being mounted as its own page on another branch; not available to a reason yet.",
    tools: [],
  },
  {
    id: "mobility-dcat-ap-plus-vehicle",
    label: "Conduct (vehicle)",
    repository: "distributed/verum (mobility-dcat-ap-plus-vehicle)",
    mounted: null,
    note: "Conduct of an automated driving system from its audit trail, against an asker's profile. Not mounted.",
    tools: [],
  },
]);

/** The entry with this id, or `null`. */
export const extension = (id) => EXTENSIONS.find((e) => e.id === id) ?? null;

/**
 * The mounted tool with this name: `{entry, tool}`, or `null`.
 *
 * `entryId` narrows it to one entry. ⚠️ A tool of an entry that is not mounted is not found:
 * the caller is told nothing can run it, which is the truth here.
 */
export function findTool(name, entryId = null) {
  for (const entry of EXTENSIONS) {
    if (!entry.mounted) continue;
    if (entryId && entry.id !== entryId) continue;
    const tool = entry.tools.find((t) => t.name === name);
    if (tool) return { entry, tool };
  }
  return null;
}

/** The entry that declares this tool, mounted or not. Says *who would* answer, when nothing can. */
export function declaredBy(name) {
  return EXTENSIONS.find((e) => e.tools.some((t) => t.name === name)) ?? null;
}
