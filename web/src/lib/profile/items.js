/**
 * What is reported for a profile, grouped the way the extensions group their tools.
 *
 * # ⭐ Items are reported by profile
 *
 * The exchange listed its pages by where the data came from: a weather page, a terrain page,
 * a satellites page, each drawn around the participant's folded position. A profile (note 48)
 * turns that round. It names a place and what matters there, and the question a participant
 * brings is *what is true for this profile*: its weather, its ground, its sky, its roads.
 *
 * So the pages that describe a place are **items of the profile**. There is one profile
 * (`store.js`, note 58), so every item is about the same ground. Each is asked for
 * the profile's place and reads as the extensions' tools do: a question, the profile's values
 * it reads on the left, the answer on the right, a refusal as a sentence.
 *
 * # The families
 *
 * The weather explorer lists families and, under each, tools. Here a family is what a profile
 * is asked about, and `of` names what answers it, so a reader can tell an engine's derivation
 * from a provider's assertion before opening the page.
 *
 * ⚠️ Three families are not about the profile, and are listed apart so they are not read as
 * if they were: **You** (observations of where the participant is, which a declared place
 * cannot stand in for) and **Exchange** (the exchange's own record), and the profile pages
 * themselves. `profile.test.mjs` checks that the list covers every page of the two rails and
 * names none twice (`listedFamilies`).
 */

import { LEFT_RAIL, RIGHT_RAIL } from "../navigation.js";

/**
 * A profile's items.
 *
 * - `band`: what kind of answer it is, as the weather extension badges its tools: a `decision`
 *   (verdicts against thresholds), `asserted` (a provider says so), `computed` (derived here
 *   from published inputs), or `none` (nothing answers it yet).
 * - `reads`: which of the profile's values the item reads. They are the page's inputs.
 * - `layer`: the layer of the profile's scene the item is drawn in, if any.
 */
export const ITEMS = Object.freeze({
  "/dashboard/crop-weather": {
    key: "requirements",
    label: "Requirements",
    band: "decision",
    question: "Does the forecast keep to what this profile requires, hour by hour?",
    method:
      "Each requirement is crossed with every hour of an ensemble forecast for the profile's place. An hour's band is the spread of the ensemble's members; a requirement is met in an hour only when the whole band keeps to the threshold. Derived measures (dew point, wet-bulb, wind at crop height) are answered by the weather engine.",
    reads: ["place", "season", "stages", "requirements", "settings"],
    layer: null,
  },
  "/dashboard/weather": {
    key: "conditions",
    label: "Conditions",
    band: "asserted",
    question: "What does the forecast provider report around the profile's place now?",
    method:
      "The provider's own grid cells around the place: temperature, humidity, rain and wind, each at the coordinate the provider snapped to. A cell is about 7.8 km tall. Nothing is drawn or computed between cells.",
    reads: ["place"],
    layer: "weather",
  },
  "/dashboard/terrain": {
    key: "terrain",
    label: "Terrain",
    band: "asserted",
    question: "What is the ground doing at the profile's place?",
    method:
      "The terrain extension reads the Copernicus elevation model around the place: one height for every cell of one arc second, about 30 m. Each height is an interval, the stated value give or take the product's band, and a cell is marked by whether the radar measured it or it was filled in. Nothing is drawn or computed between cells.",
    reads: ["place"],
    layer: "terrain",
  },
  "/dashboard/satellites": {
    key: "satellites",
    label: "Satellites",
    band: "computed",
    question: "What is above the profile's place now, and how is it spread across the sky?",
    method:
      "Published orbital elements are propagated to this instant for an observer standing at the place. The list is every propagated satellite above ten degrees; the dilution of precision describes how those listed are arranged, and is not a receiver's.",
    reads: ["place"],
    layer: "satellites",
  },
  "/dashboard/traffic": {
    key: "traffic",
    label: "Traffic",
    band: "asserted",
    question: "What do the roads around the profile's place report now?",
    method:
      "Road incidents the traffic provider reports inside a box around the place: what, where along the road, how long and how much delay. No incident is a stated result, with the box it was looked for in.",
    reads: ["place"],
    layer: "traffic",
  },
  "/dashboard/reasons": {
    key: "reasons",
    label: "Reasons",
    band: "decision",
    question: "What will the vegetation on this ground be doing, where does its season stand, and how far can either be trusted?",
    method:
      "The exchange generates reasons for the profile and writes each as slots. Each slot is bound through the registry: a reading to a catalogued dataset the weather extension's covering tool says covers the place, an estimate to the decisions engine, a cycle to the exchange's own arithmetic. An answer is held to the past before it is given: an interval is asked again of every past day, and a reading of the season is set against the count in every earlier season.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/regions": {
    key: "regions",
    label: "Regions",
    band: "computed",
    question: "What do the records say about a piece of ground you draw: its weather and greenness through the year, what the coming weeks have been like in past years, and how it compares with other ground or with itself in another period?",
    method:
      "Draw a boundary on the map and name it. The region is measured on the WGS 84 ellipsoid and read at up to four points inside it, at the spacing of each source: a weather reanalysis of about 7.8 km and the Terra and Aqua greenness cells of 250 m. The readings are fused as samples of one cycle: the year's cycle is fitted at its stated period, and what is left over gives a band of four samples in five. The cycle and its band are then composed for any date, the coming weeks are set beside each past year's, and two regions, or one region in two periods, are compared cycle with cycle. Satellite captures can be tested inside a drawn region on the Changes and Growth pages.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/change": {
    key: "change",
    label: "Changes",
    band: "decision",
    question: "What changed on this ground between two satellite captures, beyond what the satellite, the air and the sun alone would change?",
    method:
      "Two Sentinel-2 captures of a 3.86 km window around the place are compared block by block, at sides of 10 m to 640 m, in four bands. For each block the earlier capture gives an interval for the later one: every shift of up to one pixel, times the gain between the captures give or take a declared tolerance. A block is certified as changed when the later capture lies farther outside that interval than its noise allows, with a threshold set so that at most one block is expected to be certified by noise alone over every test made. The tolerance is calibrated on pairs five days apart over which nothing changed.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/growth": {
    key: "growth",
    label: "Growth",
    band: "decision",
    question: "Where did the vegetation on this ground grow or die back between two satellite captures, beyond what the satellite, the air and the sun alone would change?",
    method:
      "The same test as Changes, asked of greenness: the red and near-infrared bands each get their interval and their noise, and the box of the two is carried through the vegetation index, whose least and greatest values over a box are at its corners. A block greener than the box allows is certified growth, browner certified loss. With the gain held at one, a window that greened as a whole is growth; with the gain taken from the window, only growth beyond the window's own is.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/science": {
    key: "views",
    label: "Scientific views",
    band: "asserted",
    question: "What do the readings of this ground show, drawn every way a scientist would draw them, and what is each mark made of?",
    method:
      "A catalogue of 250 kinds of scientific view. Each is drawn by spectacular over a table of what the exchange reads for the place, with its views linked through one crossfilter, or is drawn on another page, or is not drawn with what it would need. A selected mark opens as a record: the quantity, the ground and time it stands for, how it was made, what it rests on, and what was decided about it. Bands can be selected by a range as possible, certain or excluded.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/climate": {
    key: "climate",
    label: "Climate",
    band: "asserted",
    question: "What has the weather of this ground been, year on year, and what shape does its year have?",
    method:
      "Daily temperature, rain and reference evapotranspiration since 1991, from a weather archive (a model pulled toward observations) for the cell that holds the place. Drawn as series, as years laid over one another, as box plots, violins and ridges by month, as heat maps and calendars, and as the relations and cycles in the day's numbers.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/atmosphere": {
    key: "atmosphere",
    label: "Atmosphere",
    band: "asserted",
    question: "What is the air doing above this ground, level by level, and at its surface hour by hour?",
    method:
      "A weather model's column of air at pressure levels, on a skew-T log-P diagram and a tephigram, with its winds on a hodograph and its three days as time–height sections. The weather engine works out the column's water, freezing level, convective energy and lifted index as bands. At the surface: where the wind blows from, the sun's radiation, and the shape of the day.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/relief": {
    key: "relief",
    label: "Relief",
    band: "asserted",
    question: "What is the shape of this ground: how high, how steep, facing which way, and what can be seen from it?",
    method:
      "16,384 cells of an elevation model, each height a band as the terrain extension reads it. Drawn as a raster with lines of equal height, as shaded relief, as slope bands, as a rose of the ways cells face, as arrows down the fall of the ground, as profiles through the place, as the horizon round the compass, and as how alike heights are by distance.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/soil": {
    key: "soil",
    label: "Soil",
    band: "asserted",
    question: "What is the soil here made of, layer by layer, and how does it warm, wet and dry?",
    method:
      "Two soil products' bands for each property and layer, side by side; iSDAsoil's cells across the ground as rasters and as a triangle of texture; and a weather archive's soil in four layers as depth–time sections, the year's wave in each layer, and the wetting and drying of the top layer. None of it was measured at the place.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/vegetation": {
    key: "vegetation",
    label: "Vegetation",
    band: "asserted",
    question: "How green has this ground been, how does its year run, and which years ran alike?",
    method:
      "Greenness (NDVI) every 16 days since 2000 from two satellites, and Sentinel-2 captures cell by cell. Drawn as the record, the year's shape over a band of the usual, each reading's departure, years clustered by their curves, years passing between thirds from season to season, sets of rain years, the rain before, the two satellites against each other, burns and what followed, and the newest pictures.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/wildlife": {
    key: "wildlife",
    label: "Plants and animals",
    band: "asserted",
    question: "What has been recorded living on and around this ground, and when?",
    method:
      "Records of organisms reported to GBIF in a box of about 20 km around the place: counts for the whole box by class, year, month and kind of record, and a sample of records drawn as a tree and a treemap of their taxonomy. A count of records counts observers as much as organisms, and the page says so wherever it matters.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/changed": {
    key: "changed",
    label: "Change in charts",
    band: "decision",
    question: "Between two satellite captures of this ground, what changed: at which sizes, in which bands, and by how much?",
    method:
      "The change test's answer for the newest clear capture and the clear one nearest a year before it, drawn as its numbers: blocks certified at each size from 10 m to 640 m, maps of them, the bands each changed in, and for the strongest blocks the interval the earlier capture allows beside what the later one read. The pictures of the two captures are on the Changes page.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/checks": {
    key: "checks",
    label: "Checks",
    band: "asserted",
    question: "Did the bands the exchange gave hold when the reading came, and what do its answers rest on?",
    method:
      "Every past forecast of greenness, made with only what was known that day, is held to the reading that then came: the bands and the readings, how often the bands held, and the misses set out by size, season and normality. Then each reason's answer is followed back, slot by slot, to the instruments under it.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/passes": {
    key: "passes",
    label: "Passes",
    band: "asserted",
    question: "Where are the satellites that read this ground, when are they above it, and how well do they keep their orbits?",
    method:
      "Five satellites' positions through today, computed from published orbital elements by the exchange's engine: the sky from the place with the ground's horizon, the passes as a timeline, the tracks over the Earth, distance and its rate of change, and for every Sentinel-2 capture how well it kept the orbit's repeat and where the sun stood.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/orbits": {
    key: "orbits",
    label: "Orbits and ground",
    band: "asserted",
    question: "Where are the satellites that read this ground, and what on the ground can they see, on one clock?",
    method:
      "A globe playing one scene in time: the satellites on their orbits and objects on the ground, with a line between a satellite and a ground object while the satellite is above that object's horizon. The ground object follows a stated path, a line drawn on the Regions page, or a recording of yours.",
    reads: ["place"],
    layer: null,
  },
  "/dashboard/prices": {
    key: "prices",
    label: "Economics",
    band: "none",
    question: "What do outside markets quote for what this profile grows?",
    method: "Reference prices from markets outside the exchange. They are context: the exchange's own price comes from assembled coalitions.",
    reads: ["crop"],
    layer: null,
  },
  "/dashboard/advisories": {
    key: "advisories",
    label: "Advisories",
    band: "none",
    question: "Which agronomic or phytosanitary notices cover the profile's place?",
    method: "Notices as their issuing body states them. The exchange does not verify them.",
    reads: ["place", "crop"],
    layer: null,
  },
});

export const FAMILIES = Object.freeze([
  { key: "weather", label: "Weather", of: "geodcat-ap-plus-weather", profile: true, items: ["/dashboard/crop-weather", "/dashboard/weather", "/dashboard/climate", "/dashboard/atmosphere"] },
  { key: "ground", label: "Ground", of: "geodcat-ap-plus-terrain", profile: true, items: ["/dashboard/terrain", "/dashboard/relief", "/dashboard/soil"] },
  { key: "life", label: "Flora and fauna", of: "extensions assembled per reason", profile: true, items: ["/dashboard/reasons", "/dashboard/vegetation", "/dashboard/wildlife"] },
  { key: "regions", label: "Your ground", of: "helicopter regions, drawn on the map", profile: true, items: ["/dashboard/regions"] },
  { key: "change", label: "Change", of: "the change test, on Sentinel-2 captures", profile: true, items: ["/dashboard/change", "/dashboard/growth", "/dashboard/changed", "/dashboard/checks"] },
  { key: "views", label: "Views", of: "spectacular, over every table of readings", profile: true, items: ["/dashboard/science"] },
  { key: "sky", label: "Sky", of: "olduvai-core orbit", profile: true, items: ["/dashboard/satellites", "/dashboard/passes", "/dashboard/orbits"] },
  { key: "roads", label: "Roads", of: "traffic provider", profile: true, items: ["/dashboard/traffic"] },
  { key: "markets", label: "Markets", of: "not connected", profile: true, items: ["/dashboard/prices", "/dashboard/advisories"] },
  { key: "you", label: "You", of: "observed, not declared", profile: false, items: ["/dashboard/position", "/dashboard/gps", "/dashboard/flights"] },
  {
    key: "exchange",
    label: "Exchange",
    of: "the exchange's own record",
    profile: false,
    items: [
      "/dashboard/foreman",
      "/dashboard/transport",
      "/dashboard/tracks",
      "/dashboard/machines",
      "/dashboard/witness",
      "/dashboard/finance",
      "/dashboard/ledger",
      "/dashboard/monitoring",
      "/dashboard/graph",
      "/dashboard/predictions",
      "/dashboard/sandbox",
    ],
  },
]);

/** The page that sets the profile out. It is a rail entry too, and belongs to no family. */
export const PROFILES_HREF = "/dashboard/profile";

const ENTRIES = new Map([...LEFT_RAIL, ...RIGHT_RAIL].map((e) => [e.href, e]));

/**
 * The families as the list prints them: every page of the two rails is in one.
 *
 * ⚠️ A page added to the manifest and to no family above is listed at the end of Exchange,
 * not left out. A page nobody can reach from the list is a worse failure than one filed under
 * a heading someone would have chosen differently; `profile.test.mjs` holds this to covering
 * every rail page, so the choice of family stays a decision and never becomes a requirement
 * for a page to exist.
 */
export function listedFamilies() {
  const filed = new Set(FAMILIES.flatMap((f) => f.items));
  const loose = [...ENTRIES.keys()].filter((href) => href !== PROFILES_HREF && !filed.has(href));
  if (!loose.length) return FAMILIES;
  return FAMILIES.map((f) => (f.key === "exchange" ? { ...f, items: [...f.items, ...loose] } : f));
}

/** The label a page is listed under: the item's own, or the manifest's. */
export const labelOf = (href) => ITEMS[href]?.label ?? ENTRIES.get(href)?.label ?? href;

/** The family a page is listed in, or `null`. */
export const familyOf = (href) => FAMILIES.find((f) => f.items.includes(href)) ?? null;

/** The scene's layers, in the order they are drawn from the ground up. */
export const LAYERS = Object.freeze([
  { key: "terrain", label: "Terrain" },
  { key: "weather", label: "Weather" },
  { key: "traffic", label: "Traffic" },
  { key: "satellites", label: "Satellites" },
]);
