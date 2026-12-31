/**
 * What a row is: the record behind a mark.
 *
 * A selection in any view comes back as `record` identifiers. [`describe`] turns one row of
 * a table into the answers a reader needs before trusting it:
 *
 * - **quantity**: what is represented, of what, and the value or band;
 * - **support**: the piece of ground and the stretch of time it stands for, and in which
 *   reference system;
 * - **resolution and uncertainty**: how finely it is given, and what is said of its error;
 * - **derivation**: the tool or method, and the inputs (each can be opened in turn);
 * - **evidence**: other paths to the same quantity, and whether they are independent;
 * - **decision**: what the exchange decided about it, if anything;
 * - **provenance**: instrument, dataset, publisher, rights, reader;
 * - **limits**: what is not known.
 *
 * # ⚠️ Two words kept apart
 *
 * `basis` says how a value arose: `reading` (read from a source as published), `derived`
 * (worked out from readings by a named method), `estimated` (an engine's band for something
 * not yet read), `stated` (declared by a person or a reason). These are the roles a reason's
 * slots already carry (`lib/reason/reasons.js`).
 *
 * `decision` says what was decided about it. The exchange has no rule that admits or
 * excludes a reading, so for almost every record this is "none: the exchange applies no
 * admission rule to readings". Where it does decide (a past forecast held or missed; an
 * engine refused), the record says that. Two bands sharing a value is a relation between
 * sets, not an admission.
 *
 * Pure. Tests: `node --test web/src/lib/science/science.test.mjs`.
 */

import { bandText, num, symbol } from "../gdw/units.js";
import { DATASETS } from "../registry/catalogue.js";
import { REASONS } from "../reason/reasons.js";

/** The instruments behind each dataset's readings. */
export const SENSORS = Object.freeze({
  mod13q1: ["MODIS on Terra"],
  myd13q1: ["MODIS on Aqua"],
  mcd64a1: ["MODIS on Terra", "MODIS on Aqua"],
  mod11a2: ["MODIS on Terra"],
  myd11a2: ["MODIS on Aqua"],
  "sentinel-2-l2a": ["MSI on the Sentinel-2 satellites"],
  "open-meteo-archive": ["a weather reanalysis (a model fed by many instruments)"],
  "open-meteo-soil": ["a weather reanalysis (a model fed by many instruments)"],
  "copernicus-glo30": ["the TanDEM-X radar pair"],
  isdasoil: ["soil samples and a model over maps (iSDAsoil)"],
  soilgrids: ["soil profiles and a model over maps (SoilGrids)"],
  // Not an instrument: people who saw or collected an organism, and the collections and
  // laboratories that hold a specimen or a sample of it.
  "gbif-occurrences": ["observers, collectors and laboratories reporting to GBIF"],
});

export const sensorsOf = (dataset) => SENSORS[dataset] ?? [`the source of ${dataset}`];
const ALL_SENSORS = new Set(Object.values(SENSORS).flat());
export const isSensor = (name) => ALL_SENSORS.has(name) || String(name).startsWith("the source of ");

const NO_RULE = "None. The exchange applies no rule that admits or excludes a reading; reasons give verdicts on their own answers.";
const UTC = "dates and instants in UTC";

const dataset = (id) => DATASETS.find((d) => d.id === id) ?? null;

/** The provenance every reading of a dataset shares. */
function from(id, extra = {}) {
  const d = dataset(id);
  if (!d) return { dataset: id, ...extra };
  return { dataset: id, title: d.title, instruments: sensorsOf(id), publisher: d.publisher, rights: d.rights, landing: d.landing, reader: d.reader, ...extra };
}

/** The reasons that read a variable, as sentences. */
function readBy(variable) {
  const out = [];
  for (const r of REASONS) for (const s of r.slots) if (s.role === "reading" && s.variable === variable) out.push(`the reason “${r.label}” reads it as its slot ${s.slot}`);
  return out;
}

const point = (value, unit, digits = 5) => ({ kind: "value", text: `${num(value, digits)}${unit ? ` ${unit}` : ""}`, value, unit });
const span = (low, high, unit, digits = 5) =>
  low == null || high == null ? { kind: "none", text: "no band" } : { kind: "band", text: bandText(low, high, unit, digits), low, high, unit, width: high - low };
const words = (text) => ({ kind: "words", text });

const CELL_250 = "one cell of 231.7 m on the MODIS sinusoidal grid: the cell the place falls in";
const REANALYSIS = "one cell of the provider's grid (about 10 km or coarser); a weather model pulled toward observations, with no instrument at the place";

const DESCRIBE = {
  greenness: (r) => ({
    name: "Greenness (NDVI)",
    definition: "The normalised difference vegetation index: (near-infrared − red) / (near-infrared + red) of the surface's reflectance. It is an index of green leaf, not a mass or an area of it.",
    subject: "the ground in the cell",
    value: point(r.greenness, ""),
    basis: "reading",
    decision: NO_RULE,
    spatial: CELL_250,
    temporal: `the best view within the 16 days from ${r.date}${r.taken ? `; taken on ${r.taken}` : ""}`,
    reference: `MODIS sinusoidal grid; ${UTC}`,
    resolution: "values to 0.0001; one reading every 16 days",
    uncertainty: "None is given with the reading. Composites flagged as cloud, snow or fill are left out before this table is made.",
    derivation:
      r.usual == null
        ? null
        : { by: "the exchange", method: `The usual value for this period of the year is the mean of the ${r.usual_n} readings ${r.sensor} made of it (${num(r.usual, 4)}); the departure is the reading less that (${num(r.anomaly, 4)}).`, inputs: [] },
    evidence: [`${r.sensor === "Terra" ? "Aqua" : "Terra"} carries the same design of instrument and reads the same cell with periods eight days apart (template 219). It is one retrieval on two satellites, so the two are not independent.`],
    provenance: from(r.dataset),
    limits: ["What stands in the cell (trees, grass, bare ground, a road) is mixed into one number."],
    leads_to: readBy("normalized_difference_vegetation_index"),
  }),

  pairs: (r) => ({
    name: "Terra's greenness less Aqua's",
    definition: "The difference between two satellites' readings of the same cell, for periods that share eight days.",
    subject: "the ground in the cell",
    value: point(r.difference, ""),
    basis: "derived",
    decision: NO_RULE,
    spatial: CELL_250,
    temporal: `Terra's 16 days from ${r.terra_date} and Aqua's from ${r.aqua_date}`,
    reference: `MODIS sinusoidal grid; ${UTC}`,
    resolution: "values to 0.0001",
    uncertainty: "None is given. The ground itself changes in eight days, so part of a difference is change and part is the instruments.",
    derivation: { by: "the exchange", method: "Terra's reading less Aqua's; their mean is drawn across (Bland and Altman's way of setting two methods side by side).", inputs: [{ name: "Terra", text: num(r.terra, 4), open: { table: "greenness", record: `mod13q1|${r.terra_date}` } }, { name: "Aqua", text: num(r.aqua, 4), open: { table: "greenness", record: `myd13q1|${r.aqua_date}` } }] },
    evidence: ["Two satellites, one design of instrument, one retrieval. Agreement here shows the two read alike; it does not show either is right."],
    provenance: { dataset: "mod13q1 and myd13q1", instruments: ["MODIS on Terra", "MODIS on Aqua"] },
    limits: [],
  }),

  surface: (r) => ({
    name: "Surface temperature",
    definition: "The temperature of the land's surface as retrieved from the heat it radiates. It is not the temperature of the air above it, nor a brightness temperature, nor the soil's temperature at a depth.",
    subject: "the surface in the cell (canopy, grass and bare ground as seen from above)",
    value: point(r.temperature, "K"),
    basis: "reading",
    decision: NO_RULE,
    spatial: "one cell of about 1 km on the MODIS sinusoidal grid",
    temporal: `the clear ${r.pass} passes within the 8 days from ${r.date}${r.hour != null ? `, at about ${num(r.hour, 3)} h local solar time` : ""}`,
    reference: `MODIS sinusoidal grid; ${UTC}; hours in local solar time`,
    resolution: "values to 0.02 K; one reading per pass every 8 days",
    uncertainty: "None is given with the reading. A period with no clear pass has no reading.",
    derivation: r.usual == null ? null : { by: "the exchange", method: `The usual value is the mean of the ${r.usual_n} readings this satellite made of this period and pass (${num(r.usual, 5)} K); the departure is ${num(r.anomaly, 3)} K.`, inputs: [] },
    evidence: ["The four passes (Terra and Aqua, day and night) read the surface at four hours of the day. They are four readings of a changing thing, not four readings of one value."],
    provenance: from(r.dataset),
    limits: ["Only clear views are read, so the cloudy days of a period are not in its value."],
    leads_to: readBy("surface_temperature"),
  }),

  soil: (r) => ({
    name: `Soil temperature and water content, ${r.layer}`,
    definition: "The day's mean temperature of a layer of soil, and the share of its volume that is water, as a weather model carries them.",
    subject: "the soil of the model's cell",
    value: words(`${num(r.temperature, 4)} °C; ${num(r.moisture, 3)} m³ of water per m³ of soil`),
    basis: "reading",
    decision: NO_RULE,
    spatial: REANALYSIS,
    temporal: `the day ${r.date}, as a mean`,
    reference: `the provider's grid; ${UTC}; depths below the surface`,
    resolution: "temperature to 0.1 °C, water content to 0.001; one value a day; four layers",
    uncertainty: "None is given. The soil in the model is the model's own: its texture and depth are not this ground's.",
    derivation: r.moisture_change == null ? null : { by: "the exchange", method: `The change in water content is the day's value less the day before's (${num(r.moisture_change, 3)}).`, inputs: [] },
    evidence: ["Nothing measures the soil at the place. The reason “ground below” carries the surface's temperature wave down by the soil's own properties and sets the result beside these layers."],
    provenance: from("open-meteo-soil"),
    limits: ["No probe is in the ground."],
    leads_to: readBy("soil_temperature_by_layer"),
  }),

  weather: (r) => ({
    name: "The weather of a day",
    definition: "The day's mean, highest and lowest air temperature two metres above the ground, its rain, and the reference evapotranspiration (what well-watered short grass would lose under that weather, FAO-56).",
    subject: "the air and the rain over the model's cell",
    value: words(`${num(r.temperature, 3)} °C (from ${num(r.tmin, 3)} to ${num(r.tmax, 3)}); rain ${num(r.rain, 3)} mm; reference evapotranspiration ${num(r.et0, 3)} mm`),
    basis: "reading",
    decision: NO_RULE,
    spatial: REANALYSIS,
    temporal: `the day ${r.date}`,
    reference: `the provider's grid; ${UTC}`,
    resolution: "temperature and rain to 0.1; one value a day",
    uncertainty: "None is given. Rain in a reanalysis is the model's rain: a storm that missed the model's cell, or hit only the place, is not in it.",
    derivation: { by: "the exchange", method: `Range is highest less lowest. Rain less reference evapotranspiration (${num(r.deficit, 3)} mm) is a difference of two numbers, not a water balance. The usual temperature of this calendar day is the mean over ${r.usual_n} years (${num(r.usual, 4)} °C).`, inputs: [] },
    evidence: [],
    provenance: from("open-meteo-archive"),
    limits: ["No station at the place is read."],
    leads_to: readBy("precipitation_amount"),
  }),

  response: (r) => ({
    name: "Greenness and the rain before it",
    definition: "One greenness reading, with the rain that fell in the 16, 32, 64 and 96 days before its period began.",
    subject: "the ground in the cell, and the rain over the model's cell around it",
    value: words(`greenness ${num(r.greenness, 4)}; rain before: ${num(r.rain_16, 4)}, ${num(r.rain_32, 4)}, ${num(r.rain_64, 4)}, ${num(r.rain_96, 4)} mm`),
    basis: "derived",
    decision: NO_RULE,
    spatial: `${CELL_250}; rain from a cell of about 10 km or coarser`,
    temporal: `the 16 days from ${r.date}, and up to 96 days before`,
    reference: UTC,
    resolution: "rain sums to 0.1 mm",
    uncertainty: "None is given. The two supports differ: 250 m of ground against 10 km or more of rain.",
    derivation: { by: "the exchange", method: "Each sum is the archive's daily rain added over the days before the period's first day. A window with a day missing has no sum.", inputs: [{ name: "greenness", text: num(r.greenness, 4), open: { table: "greenness", record: r.record } }] },
    evidence: [],
    provenance: { dataset: "mod13q1 and open-meteo-archive", instruments: [...SENSORS.mod13q1, ...SENSORS["open-meteo-archive"]] },
    limits: ["A relation in this table is a relation between two columns. It does not show that the rain caused the greenness."],
  }),

  lags: (r) => ({
    name: `Correlation at a lag: ${r.pair}`,
    definition: "Pearson's correlation between one series and another moved earlier by a whole number of 16-day periods.",
    subject: "two series of readings at the place",
    value: point(r.r, ""),
    basis: "derived",
    decision: NO_RULE,
    spatial: "the supports of the two series",
    temporal: `a lag of ${r.lag} periods (${r.lag_days} days), over the whole record`,
    reference: "Terra's axis of 23 periods a year",
    resolution: `${r.pairs} pairs of periods`,
    uncertainty: "No interval is given for the correlation. Neighbouring periods are alike, so the pairs are fewer independent ones than their count.",
    derivation: { by: "the exchange", method: "The departures are each reading less the usual for its period of the year, so the year's own cycle does not stand in for a relation.", inputs: [] },
    evidence: [],
    provenance: { dataset: "mod13q1 and open-meteo-archive", instruments: [...SENSORS.mod13q1, ...SENSORS["open-meteo-archive"]] },
    limits: ["A correlation is not a cause."],
  }),

  recovery: (r) => ({
    name: "Greenness around a burn",
    definition: "A greenness reading, with the days since a burn mapped in the cell.",
    subject: "the ground in the cell",
    value: words(`greenness ${num(r.greenness, 4)}, ${r.since} days ${r.since < 0 ? "before" : "after"} the burn of ${r.burn}`),
    basis: "derived",
    decision: NO_RULE,
    spatial: `${CELL_250}; the burn is mapped in a cell of about 463 m`,
    temporal: `${r.since} days from ${r.burn}`,
    reference: UTC,
    resolution: "burn dated to the day; greenness every 16 days",
    uncertainty: "None is given for the burn's date.",
    derivation: { by: "the exchange", method: "Days since the burn are the reading's first day less the burn's day.", inputs: [{ name: "greenness", text: num(r.greenness, 4), open: { table: "greenness", record: r.reading } }] },
    evidence: [],
    provenance: from("mcd64a1"),
    limits: ["The burn's cell is four times the greenness cell's area: the greenness cell may lie in a part that did not burn."],
    leads_to: readBy("burn_date"),
  }),

  terrain: (r, ctx) => ({
    name: "Height of the ground's top surface",
    definition: "The height of the top surface in a cell: the ground, or what stands on it (canopy, roofs). Slope, facing, ruggedness and shading follow from the heights of the cell and its eight neighbours.",
    subject: `the cell ${r.record}`,
    value: span(r.low, r.high, "m", 5),
    basis: "reading",
    decision: `The terrain extension's status for the cell is “${r.status}”, and its decision on drainage is “${r.drain}”. ${NO_RULE}`,
    spatial: `one cell of one arc second (about ${ctx?.cell ? `${Math.round(ctx.cell.east_m)} m by ${Math.round(ctx.cell.north_m)} m` : "30 m"}), ${num(r.east, 5)} m east and ${num(r.north, 5)} m north of the window's south-west corner`,
    temporal: "one survey by radar, flown from 2011 to 2015; not repeated",
    reference: "EPSG:4326 (WGS 84); heights above the EGM2008 geoid, as the product states",
    resolution: "heights in whole decimetres",
    uncertainty: "A band of 4 m either side of the stated height. The product quotes that at a coverage of 90 %; the terrain extension enters it as a hard bound.",
    derivation: {
      by: "the exchange, from the terrain extension's bands",
      method: `Slope: Horn's weighted differences of the nine heights, carried through as bands, give ${r.slope_low == null ? "nothing on the window's edge" : `${bandText(r.slope_low, r.slope_high, "°", 3)} (${num(r.slope, 3)}° from the middle heights)`}. Facing: ${r.faces}. Ruggedness (Riley): ${num(r.rugged, 3)} m. Shading under a light from the north-west: ${num(r.shade, 3)}.`,
      inputs: [],
    },
    evidence: ["One survey. Nothing else read measures the ground's height here."],
    provenance: from("copernicus-glo30", { build: ctx?.engine ?? null }),
    limits: ["It is the top surface: under trees the ground is lower than this.", r.faces === "undecided" ? "The height bands of this cell's neighbours allow a level cell, so which way it faces is not decided." : null].filter(Boolean),
    leads_to: readBy("surface_height"),
  }),

  levels: (r) => ({
    name: "Mean height over summed cells",
    definition: "The mean height of the top surface over a block of cells, as the terrain extension sums them.",
    subject: `the block ${r.record}`,
    value: span(r.low, r.high, "m", 6),
    basis: "derived",
    decision: NO_RULE,
    spatial: `${r.level}; ${r.cells} cells`,
    temporal: "one survey, 2011 to 2015",
    reference: "EPSG:4326 (WGS 84)",
    resolution: "sums of whole decimetres",
    uncertainty: "The band of a sum is the sum of the bands, so the mean's band is as wide as one cell's. Treating the cells' errors as cancelling would narrow it, and nothing here says they cancel.",
    derivation: { by: "the terrain extension", method: "The sum of the cells' bands, divided here by the number of cells.", inputs: [] },
    evidence: [],
    provenance: from("copernicus-glo30"),
    limits: [],
  }),

  horizon: (r) => ({
    name: "Height of the horizon",
    definition: "The greatest angle above level that the ground rises to along a bearing, seen from two metres above the cell the place falls in.",
    subject: "the ground around the place",
    value: span(r.low, r.high, "°", 4),
    basis: "derived",
    decision: NO_RULE,
    spatial: `along the bearing ${r.bearing}°, as far as the window reaches (${r.reach} m)`,
    temporal: "the survey of 2011 to 2015",
    reference: "bearings clockwise from true north; angles above the level through the eye",
    resolution: "72 bearings, 5° apart",
    uncertainty: "A band: the upper end takes each far cell at its highest and the observer at its lowest, the lower end the other way round. Near cells dominate it, because 4 m at 30 m is a large angle.",
    derivation: { by: "the exchange, from the terrain extension's bands", method: "For each cell along the bearing, the angle of its height above the eye over its distance; the horizon is the greatest of them.", inputs: [] },
    evidence: [],
    provenance: from("copernicus-glo30"),
    limits: ["A ridge beyond the window is not in the answer.", "The air's bending of light and the Earth's curve are not applied; over 2 km they move the horizon by well under a tenth of a degree."],
  }),

  variogram: (r) => ({
    name: "Half the mean squared difference of heights",
    definition: "How unlike the heights of two cells are, by how far apart they lie in one direction.",
    subject: "the ground of the window",
    value: point(r.half_squared, "m²"),
    basis: "derived",
    decision: NO_RULE,
    spatial: `cells ${r.distance} m apart, ${r.direction}`,
    temporal: "the survey of 2011 to 2015",
    reference: "the window's rows and columns",
    resolution: `${r.pairs} pairs of cells`,
    uncertainty: "From the middle heights. The bands of 4 m are not carried through.",
    derivation: { by: "the exchange", method: "The mean of (height − height)² over every pair of cells that far apart, halved.", inputs: [] },
    evidence: [],
    provenance: from("copernicus-glo30"),
    limits: [],
  }),

  soilBands: (r) => ({
    name: `${r.property}, ${r.depth}`,
    definition: `A soil product's prediction of ${r.property} for a layer of soil.`,
    subject: "the soil at the place",
    value: span(r.low, r.high, r.unit, 4),
    basis: "reading",
    decision: NO_RULE,
    spatial: r.product === "SoilGrids" ? "the 250 m cell the place falls in" : "the 30 m cell the place falls in",
    temporal: "not dated: a map made from soil samples of many years",
    reference: `depths below the surface: ${r.depth}`,
    resolution: r.product === "SoilGrids" ? "250 m; six layers to 2 m" : "30 m; two layers to 50 cm",
    uncertainty: r.product === "SoilGrids" ? `The 5th to the 95th percentile of the model's prediction; its median is ${num(r.mid, 4)}.` : `The model's mean (${num(r.mid, 4)}), two of its standard deviations either side.`,
    derivation: null,
    evidence: [`The other soil product gives a band for ${r.property} too (template 160). Both are models trained on soil profiles that overlap, so they are two paths from much the same samples, not two independent observations.`],
    provenance: from(r.product === "SoilGrids" ? "soilgrids" : "isdasoil"),
    limits: ["A model's prediction. No sample was taken at the place."],
    leads_to: readBy(r.product === "SoilGrids" ? "soil_profile" : "soil_properties_by_cell"),
  }),

  soilOverlap: (r) => ({
    name: `${r.property}: what both soil products allow`,
    definition: "The values that lie in both products' bands, for a pair of layers that share depth.",
    subject: "the soil at the place",
    value: r.low == null ? words("the two bands share no value") : span(r.low, r.high, r.unit, 4),
    basis: "derived",
    decision: `The two bands ${r.relation}. That is a relation between two sets. ${NO_RULE}`,
    spatial: "a 250 m cell and a 30 m cell, both holding the place",
    temporal: "not dated",
    reference: `layers ${r.layers}`,
    resolution: "as the two products",
    uncertainty: "The shared band is narrower than either only if both products are right. The layers differ, so the pair compares two different pieces of soil.",
    derivation: { by: "the exchange", method: `The greater of the lower ends to the lesser of the upper ends. Widths: ${num(r.width_first, 4)} and ${num(r.width_second, 4)}; shared ${num(r.width_shared, 4)}.`, inputs: [] },
    evidence: ["Both are models trained on overlapping soil profiles: not independent."],
    provenance: { dataset: "soilgrids and isdasoil", instruments: [...SENSORS.soilgrids, ...SENSORS.isdasoil] },
    limits: [],
  }),

  soilCells: (r) => ({
    name: `${r.property}, ${r.depth}`,
    definition: "A soil product's prediction for one cell and one layer.",
    subject: `a cell of soil ${num(r.east, 5)} m east and ${num(r.north, 5)} m north of the window's corner`,
    value: span(r.low, r.high, "", 4),
    basis: "reading",
    decision: NO_RULE,
    spatial: "four 30 m pixels on a side, summed to one cell of about 112 m",
    temporal: "not dated",
    reference: `the layer ${r.depth}`,
    resolution: "30 m pixels",
    uncertainty: `The model's mean over the cell (${num(r.value, 4)}), two of its standard deviations either side.`,
    derivation: null,
    evidence: [],
    provenance: from("isdasoil"),
    limits: ["A model's prediction."],
  }),

  captures: (r) => ({
    name: "A capture of the place",
    definition: "One acquisition by a Sentinel-2 satellite of the tile the place lies in.",
    subject: "the ground of the window around the place",
    value: words(`${r.read}${r.greenness != null ? `; mean greenness ${num(r.greenness, 4)} over the ${Math.round((r.clear ?? 0) * 100)}% of cells read clear` : ""}`),
    basis: "reading",
    decision: NO_RULE,
    spatial: "10 m pixels, summed into 1,024 cells of about 112 m over a window of about 3.6 km",
    temporal: `the instant ${r.time}`,
    reference: "the tile's UTM zone; instants in UTC",
    resolution: "10 m; one capture every few days",
    uncertainty: `Cloud over the whole tile: ${num(r.cloud, 3)}%. A cell is read only where the scene classification calls its pixels clear; cloud it misses is read as ground.`,
    derivation: r.repeat_off == null ? null : { by: "the exchange", method: `The same satellite's capture before, plus a whole number of the orbit's ten-day repeats, gives an instant; this capture was ${num(r.repeat_off, 3)} s from it.`, inputs: [] },
    evidence: [],
    provenance: from("sentinel-2-l2a"),
    limits: [],
    leads_to: [...readBy("normalized_difference_vegetation_index_by_cell"), "the Changes and Growth pages compare two captures"],
  }),

  events: (r) => ({
    name: "A reading that was made",
    definition: "That a source has a reading for a date. The reading itself is in its own table.",
    subject: r.source,
    value: words(`${r.source}, ${r.date}`),
    basis: "reading",
    decision: NO_RULE,
    spatial: "the source's own cell",
    temporal: r.date,
    reference: UTC,
    resolution: "the day",
    uncertainty: "None applies: this is a record that a reading exists.",
    derivation: null,
    evidence: [],
    provenance: {},
    limits: [],
  }),

  indexMap: (r) => ({
    name: "Greenness of a cell (NDVI)",
    definition: "(near-infrared − red) / (near-infrared + red) of the surface's reflectance, from Sentinel-2's bands 8 and 4, over the clear pixels of a cell.",
    subject: `a cell ${num(r.east, 5)} m east and ${num(r.north, 5)} m north of the window's corner`,
    value: point(r.greenness, ""),
    basis: "derived",
    decision: NO_RULE,
    spatial: "the 10 m pixels of a cell of about 112 m",
    temporal: `the capture ${r.capture}`,
    reference: "the tile's UTM zone",
    resolution: "values to 0.0001",
    uncertainty: "None is given. Cloud or shadow the scene classification misses is read as ground.",
    derivation: { by: "the exchange", method: "The sums of red and of near-infrared reflectance over the cell's clear pixels, then the index of the two sums.", inputs: [] },
    evidence: [],
    provenance: from("sentinel-2-l2a"),
    limits: [],
  }),

  cellQuality: (r) => ({
    name: "How often a cell was read clear",
    definition: "Over every capture read: the share in which the cell had clear pixels, and the mean and spread of its greenness.",
    subject: `a cell ${num(r.east, 5)} m east and ${num(r.north, 5)} m north of the window's corner`,
    value: words(`clear in ${r.times_clear} captures (${num((r.clear_share ?? 0) * 100, 3)}%); greenness ${num(r.mean, 4)}, spread ${num(r.spread, 3)}`),
    basis: "derived",
    decision: NO_RULE,
    spatial: "one cell of about 112 m",
    temporal: "every capture read since 2022",
    reference: "the tile's UTM zone",
    resolution: "counts of captures",
    uncertainty: "The spread holds the season's swing as well as any error: it is how much the cell varies, not how wrong a reading is.",
    derivation: { by: "the exchange", method: "Counts and moments over the captures' cells.", inputs: [] },
    evidence: [],
    provenance: from("sentinel-2-l2a"),
    limits: [],
  }),

  supports: (r) => ({
    name: "What a dataset's reading stands for",
    definition: "The size of the piece of ground one reading covers, and the days it stands for.",
    subject: dataset(r.dataset)?.title ?? r.dataset,
    value: words(`${r.cell != null ? `${num(r.cell, 4)} m` : "no cell size stated"}; ${r.period != null ? `${r.period} days` : "not repeated"}; since ${r.since ?? "—"}`),
    basis: "stated",
    decision: NO_RULE,
    spatial: "the dataset's cell",
    temporal: dataset(r.dataset)?.cadence ?? "",
    reference: "the dataset's own",
    resolution: "as its publisher states",
    uncertainty: "None applies.",
    derivation: null,
    evidence: [],
    provenance: from(r.dataset),
    limits: [dataset(r.dataset)?.note ?? null].filter(Boolean),
  }),

  air: (r, ctx) => {
    const tool = ctx?.manifest?.tools.find((t) => t.name === r.tool) ?? null;
    const out = tool?.outputs.find((o) => o.slot === r.quantity) ?? null;
    const input = ctx?.manifest?.tools.flatMap((t) => t.inputs).find((i) => i.slot === r.quantity) ?? null;
    const unit = symbol(out?.unit ?? input?.unit ?? "");
    const asks = ctx?.manifest ? ctx.manifest.tools.filter((t) => t.inputs.some((i) => i.slot === r.quantity)).map((t) => `the weather engine's tool ${t.name} takes it`) : [];
    return {
      name: (out?.doc ?? input?.doc ?? r.quantity).replace(/\.$/, ""),
      definition: tool ? tool.question : r.basis === "stated" ? `A value this page states so that a tool can be asked: ${r.sentence}.` : "A band the forecast gives: the least and the greatest value over the members of an ensemble of forecasts, each widened by half of the last digit the provider prints.",
      subject: "the air at the place",
      value: r.status === "refused" ? words("no band: the engine refused") : r.status === "not asked" ? words("no band: the tool was not asked") : span(r.low, r.high, unit, 6),
      basis: r.basis,
      decision: r.status === "refused" ? `The weather engine refused: ${r.sentence}` : r.status === "not asked" ? `The tool ${r.tool} was ${r.sentence}.` : NO_RULE,
      spatial: "the forecast's cell holding the place",
      temporal: `the hour ${r.time}`,
      reference: `${out?.cf_standard_name ?? input?.cf_standard_name ? `CF name ${out?.cf_standard_name ?? input?.cf_standard_name}; ` : ""}SI units; instants with their offset from UTC`,
      resolution: "hourly",
      uncertainty: r.basis === "stated" ? "None: it is declared, not measured." : r.basis === "reading" ? "The band spans the ensemble's members. It is the spread of one forecasting system, not a bound on the weather." : `A band out for bands in (${tool?.band === "exact" ? "the exact image of the inputs' bands" : "evaluated at the corners of the inputs' bands"}). It is as right as its inputs and its method.`,
      derivation: tool
        ? {
            by: `the weather engine, tool ${tool.name}`,
            method: tool.method,
            inputs: tool.inputs.map((i) => ({ name: i.doc.replace(/\.$/, ""), text: symbol(i.unit), open: { table: "air", record: `air|${r.time}|${i.slot}` } })),
            conventions: tool.conventions,
          }
        : null,
      evidence: [],
      provenance: r.basis === "stated" ? { dataset: "stated by this page (lib/science/tables.js:AIR_STATED)" } : r.basis === "reading" ? { dataset: "Open-Meteo ensemble forecast", instruments: ["an ensemble of weather forecasts"], publisher: "Open-Meteo.com", rights: "CC BY 4.0" } : { dataset: "derived from the forecast's bands", instruments: ["an ensemble of weather forecasts"], reader: "weather engine", build: ctx?.build ?? null },
      limits: r.steps && r.steps !== "0" ? [r.steps === "1" ? "One tool stands between this band and the forecast." : `${r.steps} tools stand between this band and the forecast.`] : [],
      leads_to: asks,
    };
  },

  tools: (r, ctx) => {
    const tool = ctx?.manifest?.tools.find((t) => t.name === r.tool) ?? null;
    return {
      name: `The tool ${r.tool}: ${r.source} → ${r.target}`,
      definition: tool?.question ?? "A tool of the weather engine.",
      subject: "a derivation the weather engine offers",
      value: words(r.state === "can be asked" ? "can be asked with the bands held" : `waits for: ${r.waits_for}`),
      basis: "stated",
      decision: r.state === "can be asked" ? "It can be asked. That a tool can be asked does not mean its answer is narrow enough to decide anything." : `It is not asked: nothing here holds ${r.waits_for}.`,
      spatial: "none",
      temporal: "none",
      reference: tool?.conventions?.length ? `conventions: ${tool.conventions.join(", ")}` : "",
      resolution: "none",
      uncertainty: "None applies to a tool.",
      derivation: tool ? { by: `the weather engine, family ${tool.family}`, method: tool.method, inputs: tool.inputs.map((i) => ({ name: i.slot, text: `${i.doc} ${symbol(i.unit)}` })) } : null,
      evidence: [],
      provenance: { dataset: "the weather engine's manifest", reader: "weather engine", build: ctx?.build ?? null },
      limits: [],
    };
  },

  tracks: (r) => ({
    name: `Where ${r.satellite} is`,
    definition: "A satellite's position at an instant, from its published orbital elements carried forward, and how it stands as seen from the place.",
    subject: r.satellite,
    value: words(`${num(r.elevation, 4)}° above the level horizon, bearing ${num(r.azimuth, 4)}°, ${num(r.range, 5)} km away; over ${num(r.latitude, 5)}°, ${num(r.longitude, 5)}° at ${num(r.altitude, 5)} km`),
    basis: "derived",
    decision: `${r.sky}. ${NO_RULE}`,
    spatial: "a point in space, and the point on the ellipsoid under it",
    temporal: `the instant ${new Date(r.unix * 1000).toISOString()}`,
    reference: "WGS 84; Earth-fixed x, y, z in km; bearings from true north; instants in UTC",
    resolution: "one sample every 30 seconds",
    uncertainty: "None is given. Positions carried forward from published elements are good to about a kilometre when the elements are days old, and worse as they age.",
    derivation: {
      by: "the exchange's engine (position, height above the horizon) and the page (bearing, distance)",
      method: `The engine carries the elements forward (the near-earth SGP4 model) and gives the height above the horizon. The page works out bearing and distance from the point under the satellite; its own height above the horizon differs from the engine's by ${num(r.elevation_difference, 3)}°.`,
      inputs: [],
    },
    evidence: ["The engine's and the page's heights are two computations from one set of elements: they agreeing is not a second observation of the satellite."],
    provenance: { dataset: "published orbital elements", publisher: "CelesTrak or SatNOGS, from Space-Track", reader: "olduvai engine" },
    limits: ["Whether the satellite's sensor was looking at the place is not in the elements.", "Light is taken as straight: the air's bending is not applied."],
  }),

  passes: (r) => ({
    name: `A pass of ${r.satellite}`,
    definition: "A stretch during which a satellite stays above the level horizon of the place.",
    subject: r.satellite,
    value: words(`${num(r.minutes, 3)} minutes, rising to ${num(r.highest, 3)}°`),
    basis: "derived",
    decision: NO_RULE,
    spatial: "seen from the place",
    temporal: `from ${num(r.rise, 4)} to ${num(r.set, 4)} hours after the first sample`,
    reference: "above the level horizon; hours from the first sample",
    resolution: "the track's samples are 30 seconds apart, so a pass's ends are known to that",
    uncertainty: "None is given.",
    derivation: { by: "the exchange", method: "Samples of the track that follow one another above the level horizon.", inputs: [] },
    evidence: [],
    provenance: { dataset: "published orbital elements", reader: "olduvai engine" },
    limits: [],
  }),

  rests: (r) => ({
    name: `${r.target} ${r.kind} ${r.source}`,
    definition: "One step of how a reason's answer is put together: what a slot takes, or where a reading comes from.",
    subject: `the reason “${r.reason}”`,
    value: words(`${r.source} → ${r.target}`),
    basis: "stated",
    decision: NO_RULE,
    spatial: "none",
    temporal: "as assembled for the place today",
    reference: "",
    resolution: "",
    uncertainty: "None applies.",
    derivation: null,
    evidence: [],
    provenance: { dataset: "the reason's assembled extension (lib/reason/assemble.js)" },
    limits: [],
  }),

  slots: (r) => ({
    name: `Slot ${r.slot} of “${r.reason}”`,
    definition: "A place in a reason's answer for one quantity, and how it is to be filled.",
    subject: `the reason “${r.reason}”`,
    value: words(r.state === "open" ? `open: needs ${r.needs ?? "a source"}` : `bound: ${r.tool}`),
    basis: r.role,
    decision: r.state === "open" ? `Open: ${r.needs ?? "nothing in the registry fills it"}.` : "Bound for this place: a source or a tool was found for it. Its value comes when the reason is run.",
    spatial: "the place",
    temporal: "as assembled today",
    reference: "",
    resolution: "",
    uncertainty: "None applies until the reason is run.",
    derivation: { by: r.tool, method: `${r.steps === "none" ? "It has no path back to a source" : `${r.steps} step${r.steps === "1" ? "" : "s"} from a source, along the longest way`}; it rests on ${r.sensors} instrument${r.sensors === 1 ? "" : "s"}${r.rests_on ? `: ${r.rests_on}` : ""}.`, inputs: [] },
    evidence: [],
    provenance: { dataset: "the reason's assembled extension" },
    limits: [],
  }),

  ancestry: (r) => ({
    name: `${r.slot} rests on ${r.sensor}`,
    definition: "That a slot's value, followed back through what it takes, comes from an instrument.",
    subject: `the reason “${r.reason}”`,
    value: words(`${r.slot} ← ${r.sensor}`),
    basis: "derived",
    decision: NO_RULE,
    spatial: "none",
    temporal: "as assembled today",
    reference: "",
    resolution: "",
    uncertainty: "None applies.",
    derivation: { by: "the exchange", method: "Every edge of the extension followed back from the slot to the sources nothing leads to.", inputs: [] },
    evidence: [],
    provenance: { dataset: "the reason's assembled extension" },
    limits: [],
  }),

  shared: (r) => ({
    name: `${r.slot} and ${r.other} both rest on ${r.sensor}`,
    definition: "Two slots whose values come, in the end, from the same instrument.",
    subject: `the reason “${r.reason}”`,
    value: words(r.sensor),
    basis: "derived",
    decision: r.both === "two estimates of the goal" ? "These are two estimates of the reason's goal that rest on one instrument. They are not independent confirmations of each other." : NO_RULE,
    spatial: "none",
    temporal: "as assembled today",
    reference: "",
    resolution: "",
    uncertainty: "None applies.",
    derivation: { by: "the exchange", method: "The instruments under one slot, met with the instruments under the other.", inputs: [] },
    evidence: [],
    provenance: { dataset: "the reason's assembled extension" },
    limits: [],
  }),

  change: (r, ctx) => ({
    name: `A block of ${r.size} certified as changed`,
    definition: "A square of ground whose reading in the later capture lies outside the interval the earlier capture allows for it, by more than the two captures' noise explains.",
    subject: `the block ${num(r.east, 5)} m east and ${num(r.north, 5)} m north of the window's south-west corner`,
    value: words(`${r.band}: read ${num(r.after, 4)}, where the earlier capture allows ${num(r.lo, 4)} to ${num(r.hi, 4)}`),
    basis: "derived",
    decision: `Certified: ${num(r.z, 4)} standard deviations beyond the interval, against a threshold of ${num(ctx?.k, 4)}. The test certifies a difference between two captures; it does not say what on the ground changed.`,
    spatial: `${r.size} on a side: ${Math.round((r.side / (ctx?.pixel_m ?? 10)) ** 2).toLocaleString("en-GB")} pixels of 10 m`,
    temporal: ctx?.before ? `${ctx.before.time.slice(0, 10)} against ${ctx.after.time.slice(0, 10)}` : "two captures",
    reference: "the tile's UTM zone; reflectance as a share of 1",
    resolution: "10 m pixels, summed into blocks",
    uncertainty: "The interval is the earlier reading times a tolerance and the window's gain; the noise is the two captures' own, from differences of neighbouring pixels.",
    derivation: { by: "kage's change test, as the exchange runs it", method: `Changed in: ${r.bands}. The band named is the one it lay furthest out in.`, inputs: [] },
    evidence: ["Cloud or shadow the scene classification misses is certified too: a capture with haze shows blocks that are not a change of the ground."],
    provenance: from("sentinel-2-l2a"),
    limits: [ctx?.total > 500 ? "Only the strongest blocks are listed one by one; the maps hold every block." : null].filter(Boolean),
  }),

  sounding: (r, ctx) => ({
    name: `The air at ${r.kind === "surface" ? "the surface" : `${r.pressure} hPa`}`,
    definition: "A weather model's temperature, dew point, humidity and wind at one pressure level over the place, for one hour. It is not a balloon's sounding.",
    subject: "the air over the model's cell",
    value: words(`${num(r.temperature, 4)} °C, dew point ${num(r.dew_point, 4)} °C, humidity ${num(r.humidity, 3)}%, wind ${num(r.wind_speed, 3)} m/s from ${num(r.wind_direction, 3)}°`),
    basis: "reading",
    decision: r.below_ground ? "The model prints this level below its own ground. It is kept and marked, and left out of the diagrams." : NO_RULE,
    spatial: `one cell of the model's grid, at ${num(r.height, 5)} m above the sea (the model's ground is at ${ctx?.source?.elevation_m ?? "—"} m)`,
    temporal: `the hour ${r.time}`,
    reference: "pressure levels in hPa; heights are geopotential heights; wind direction is where the wind blows from, clockwise from true north; instants in UTC",
    resolution: "temperature to 0.1 °C; hourly; the pressure levels the model publishes",
    uncertainty: "None is given. A forecast hour is the model's forecast; an analysis hour is the model pulled toward observations.",
    derivation: { by: "the exchange", method: `Potential temperature θ = T (1000/p)^(2/7) gives ${num(r.potential_temperature, 5)} K; eastward and northward wind are u = −s sin d, v = −s cos d; the cooling upward (${r.lapse == null ? "none at this level" : `${num(r.lapse, 3)} K per km`}) is the difference to the next level up over the difference of heights.`, inputs: [] },
    evidence: ["The weather engine works out the whole column's water, freezing level, convective energy and lifted index from these levels (the figures of the column)."],
    provenance: { dataset: ctx?.source?.model_label ?? "a weather model's pressure levels", instruments: ["a weather model fed by many instruments"], publisher: "Open-Meteo.com", rights: "CC BY 4.0" },
    limits: ["A model's column, on the model's grid. No balloon was flown here."],
  }),

  indices: (r, ctx) => ({
    name: `A figure of the column: ${r.index.replace(/_/g, " ")}`,
    definition: "One number for the whole column of air, worked out by the weather engine from the model's levels: the water in it, where it freezes, the energy a rising parcel gains or must be given, or the lifted index.",
    subject: "the column of air over the model's cell",
    value: r.status === "band" ? span(r.low, r.high, r.unit, 6) : words(r.status === "refused" ? "no band: the engine refused" : "no band: the tool failed"),
    basis: "derived",
    decision: r.status === "refused" ? `The weather engine refused: ${r.sentence}` : r.status === "failed" ? `The tool failed: ${r.error ?? "no message"}` : NO_RULE,
    spatial: `the column from ${r.from ?? "the surface"} up, ${r.levels ?? "—"} levels`,
    temporal: `the hour ${r.time}`,
    reference: "the parcel rises from the first level of the column; a freezing level's height is counted from that level",
    resolution: "every sixth hour",
    uncertainty: "A band out for the column's values, each widened by half the provider's last printed digit. It is as right as the model's column and the engine's method.",
    derivation: { by: `the weather engine, tool ${r.tool}`, method: `The model's own figure for the same hour is ${r.diagnosed == null ? "not published" : num(r.diagnosed, 5)}. The model does not say how it lifts its parcel, so the two need not agree.`, inputs: [] },
    evidence: ["The model's own figure is a second computation from the same column, not a second observation."],
    provenance: { dataset: "derived from a weather model's column", instruments: ["a weather model fed by many instruments"], reader: "weather engine", build: ctx?.build ?? null },
    limits: [],
  }),

  hours: (r) => ({
    name: "An hour at the surface",
    definition: "A weather model's values for one hour: the air two metres up, the wind ten metres up, the sun's radiation on level ground, cloud and rain.",
    subject: "the air and the light over the model's cell",
    value: words(`${num(r.temperature, 3)} °C, wind ${num(r.wind_speed, 3)} m/s from ${r.sector ?? "no direction (calm)"}, radiation ${num(r.shortwave, 4)} W/m², cloud ${num(r.cloud, 3)}%`),
    basis: "reading",
    decision: NO_RULE,
    spatial: "one cell of the model's grid",
    temporal: `the hour ${r.time} (${r.kind === "forecast" ? "a forecast when it was read" : "past when it was read"}); local solar time ${num(r.solar_hour, 3)} h`,
    reference: "instants in UTC; local solar time is UTC plus the longitude over 15 hours, with no equation of time; wind direction is where the wind blows from",
    resolution: "hourly; radiation and rain are over the hour before",
    uncertainty: "None is given.",
    derivation: null,
    evidence: [],
    provenance: { dataset: "a weather model's hourly values", instruments: ["a weather model fed by many instruments"], publisher: "Open-Meteo.com", rights: "CC BY 4.0" },
    limits: ["Not a station: no instrument at the place is read."],
  }),

  occurrences: (r, ctx) => ({
    name: r.species ?? [r.genus, r.family, r.order, r.class].find(Boolean) ?? "An organism",
    definition: "A record that an organism was at a place at a time, as reported to GBIF.",
    subject: [r.kingdom, r.phylum, r.class, r.order, r.family, r.genus, r.species].filter(Boolean).join(" › "),
    value: words(`${r.species ?? "not named to species"}, ${r.date ?? (r.year ? `in ${r.year}` : "undated")}`),
    basis: "reading",
    decision: NO_RULE,
    spatial: `${num(r.latitude, 7)}°, ${num(r.longitude, 7)}°${r.uncertainty_m != null ? `, given to within ${num(r.uncertainty_m, 5)} m` : ", with no uncertainty stated"}`,
    temporal: r.date ?? (r.year ? `${r.year}${r.month ? `, month ${r.month}` : ""}` : "no date"),
    reference: "WGS 84; GBIF's backbone taxonomy",
    resolution: "one record",
    uncertainty: "None of the identification is stated here. A bird-atlas record sits at the centre of its atlas cell, not where the bird was.",
    derivation: null,
    evidence: [ctx?.bias ?? "A count of records counts observers as much as organisms."],
    provenance: { dataset: `GBIF dataset ${r.dataset}`, instruments: ["observers, collectors and laboratories reporting to GBIF"], publisher: "Global Biodiversity Information Facility", rights: r.licence ?? "per record", reader: "gbif-occurrences", landing: `https://www.gbif.org/occurrence/${r.key}` },
    limits: ["Being recorded here once does not say the organism lives here, and not being recorded does not say it is absent."],
  }),

  distribution: (r) => stat(r, "Share of values at or below a value", `${num(r.share * 100, 4)}% of the values of ${r.series} are at or below ${num(r.value, 5)}`, "Each value's rank over the count of values."),
  qq: (r) => stat(r, "A value against a normal's", `${num(r.observed, 5)} read where a normal of the same mean and spread gives ${num(r.expected, 5)}`, "The values in order, each against the normal quantile of its rank (i − ½) / n."),
  correlations: (r) => stat(r, `Correlation of ${r.pair}`, `r = ${num(r.r, 3)} over ${r.pairs} days`, "Pearson's correlation over the days both were read. It is not a cause."),
  spectrum: (r) => stat(r, "Variance at a period", `${num((r.share ?? 0) * 100, 3)}% of the variance of ${r.series} at ${num(r.period, 5)} days`, "The squared size of the Fourier term with that many whole waves over the record, the mean taken off first."),

  check: (r) => ({
    name: "A past forecast of greenness, held to what was read",
    definition: "The band the reason “vegetation ahead” gives for greenness some days ahead, made with only what was known on the day asked, beside the greenness that was then read.",
    subject: "the ground in the 250 m cell",
    value: span(r.low, r.high, "", 4),
    basis: "estimated",
    decision: r.hit === "within" ? `Held: the reading (${num(r.actual, 4)}) lay in the band.` : `Missed: the reading (${num(r.actual, 4)}) lay ${r.hit} the band, by ${num(Math.abs(r.miss), 3)}.`,
    spatial: CELL_250,
    temporal: `asked in ${num(r.asked, 7)}, for day ${r.day} of the year`,
    reference: UTC,
    resolution: "values to 0.0001",
    uncertainty: "The band is the decisions engine's interval for a new value given past values of the same kind, at the error budget the reason states.",
    derivation: { by: "the decisions engine, tool reference-class", method: `Given the greenness of ${r.records ?? "the"} earlier years at the target's time of year (${r.class}).`, inputs: [] },
    evidence: ["Three ways of choosing the earlier years give three bands for the same day. All three read one instrument, so they are not independent estimates."],
    provenance: from("mod13q1"),
    limits: [],
  }),
};

function stat(r, name, text, method) {
  return {
    name,
    definition: "A statistic of a column of readings.",
    subject: r.series ?? r.pair ?? "a column",
    value: words(text),
    basis: "derived",
    decision: NO_RULE,
    spatial: "the support of the readings behind it",
    temporal: "the whole record read",
    reference: "",
    resolution: "",
    uncertainty: "No interval is given for a statistic here.",
    derivation: { by: "the exchange", method, inputs: [] },
    evidence: [],
    provenance: {},
    limits: [],
  };
}

const ALIAS = { wet: "weather", airNow: "air" };

/** Whether a table's rows can be described. */
export const describes = (table) => Boolean(DESCRIBE[ALIAS[table] ?? table]);

/**
 * The record behind one row of a table. `ctx` carries what the table's loader knew (the
 * weather engine's manifest, the terrain cell's size, an engine's build).
 */
export function describe(table, row, ctx = {}) {
  const make = DESCRIBE[ALIAS[table] ?? table];
  if (!make) throw new Error(`no description for rows of ${table}`);
  return { id: String(row.record), table, ...make(row, ctx) };
}

/**
 * What a selection of many rows holds, without pretending it is one reading: the count, and
 * for each of the table's bands or values the least and the greatest. `fields` is
 * `views.js:FIELDS[table]`.
 */
export function summarise(rows, fields) {
  const out = [];
  for (const [name, def] of Object.entries(fields)) {
    if (name === "record") continue;
    if (def.type === "quantitative") {
      let low = Infinity;
      let high = -Infinity;
      let n = 0;
      for (const r of rows) {
        const v = r[name];
        if (typeof v !== "number" || !Number.isFinite(v)) continue;
        n += 1;
        if (v < low) low = v;
        if (v > high) high = v;
      }
      if (n) out.push({ field: name, title: def.title, kind: "range", low, high, n, missing: rows.length - n });
    } else {
      const counts = new Map();
      for (const r of rows) counts.set(r[name] ?? "—", (counts.get(r[name] ?? "—") ?? 0) + 1);
      if (counts.size <= 12) out.push({ field: name, title: def.title, kind: "counts", counts: [...counts.entries()].sort((a, b) => b[1] - a[1]) });
    }
  }
  return out;
}
