/**
 * The scientific views, as spectacular specs over the tables of `tables.js`.
 *
 * A **figure** names a table and a few views of it. spectacular draws the views and links
 * them through its crossfilter: a brush in one filters the others, and the selection comes
 * back as the `record` of every row that passes. A template of the catalogue
 * (`catalogue.js`) that the exchange can draw points at one figure.
 *
 * ⭐ A figure is a composition, not a renderer. spectacular has twelve kinds of view
 * (scatter, histogram, bars, strip, matrix, interval, density, 3D scatter and four views of
 * edges). A skyplot is a scatter of directions turned into a flat sky; a depth–time section
 * is a scatter of time against depth coloured by the value; a map of cells is a scatter of
 * their places. What makes each one what it is sits in the table's columns.
 *
 * ⚠️ `by` splits a table before it is drawn: a figure of bands is drawn for one quantity or
 * one property at a time, because bands in different units share no axis.
 *
 * Pure, no DOM. Every spec is checked against spectacular's own validator in
 * `science.test.mjs`.
 */

import { columns } from "../spectacular/wire.js";
import { MONTH_DOMAIN } from "./tables.js";

const Q = (title) => ({ type: "quantitative", title });
const N = (title, extra = {}) => ({ type: "nominal", title, ...extra });

const RUST = "#c2703f";
const AMBER = "#d9a441";
const LIGHT = "#ececee";
const GREY = "#5a5a63";
const GREEN = "#4c9a6a";
const BLUE = "#6f9bd1";
const RED = "#d0584a";
const VIOLET = "#8a6fc7";

const when = { year: Q("year"), day: Q("day of the year"), month: N("month", { domain: [...MONTH_DOMAIN] }), in_year: N("year") };
const place = { east: Q("metres east of the window's west edge"), north: Q("metres north of the window's south edge") };
const record = { record: N("record") };

/** The fields of each table: its type and the words on its axis, unit included. */
export const FIELDS = Object.freeze({
  greenness: {
    ...record,
    ...when,
    sensor: N("satellite", { palette: { Terra: RUST, Aqua: BLUE } }),
    greenness: Q("greenness (NDVI)"),
    usual: Q("usual greenness for the period"),
    anomaly: Q("greenness less the usual for the period"),
  },
  pairs: { ...record, ...when, terra: Q("Terra greenness (NDVI)"), aqua: Q("Aqua greenness (NDVI)"), mean: Q("mean of the two"), difference: Q("Terra less Aqua") },
  surface: {
    ...record,
    ...when,
    sensor: N("satellite", { palette: { Terra: RUST, Aqua: BLUE } }),
    pass: N("pass", { palette: { day: AMBER, night: BLUE } }),
    overpass: N("satellite and pass", { palette: { "Terra, day": AMBER, "Aqua, day": RUST, "Terra, night": BLUE, "Aqua, night": VIOLET } }),
    temperature: Q("surface temperature (K)"),
    hour: Q("local solar hour of the pass"),
    usual: Q("usual temperature for the period (K)"),
    anomaly: Q("temperature less the usual (K)"),
  },
  soil: {
    ...record,
    ...when,
    layer: N("layer", { palette: [LIGHT, AMBER, RUST, VIOLET] }),
    depth: Q("middle of the layer (cm below the surface)"),
    temperature: Q("soil temperature (°C)"),
    moisture: Q("water content (m³ per m³)"),
    moisture_change: Q("change in water content since the day before (m³ per m³)"),
  },
  weather: {
    ...record,
    ...when,
    rain_year: N("rain year (July to June)"),
    temperature: Q("mean air temperature at 2 m (°C)"),
    tmax: Q("highest air temperature (°C)"),
    tmin: Q("lowest air temperature (°C)"),
    range: Q("highest less lowest (°C)"),
    rain: Q("rain of the day (mm)"),
    rain_since_july: Q("rain since 1 July (mm)"),
    et0: Q("reference evapotranspiration (mm)"),
    deficit: Q("rain less reference evapotranspiration (mm)"),
    wet: N("rain", { domain: ["none", "under 1 mm", "1 mm or more"], palette: { none: GREY, "under 1 mm": AMBER, "1 mm or more": BLUE } }),
    usual: Q("usual temperature for the calendar day (°C)"),
    anomaly: Q("temperature less the usual (°C)"),
  },
  response: {
    ...record,
    ...when,
    greenness: Q("greenness (NDVI)"),
    anomaly: Q("greenness less the usual for the period"),
    rain_16: Q("rain in the 16 days before (mm)"),
    rain_32: Q("rain in the 32 days before (mm)"),
    rain_64: Q("rain in the 64 days before (mm)"),
    rain_96: Q("rain in the 96 days before (mm)"),
  },
  lags: { ...record, pair: N("what is set against what", { palette: [LIGHT, RUST, BLUE] }), lag: Q("lag (16-day periods)"), lag_days: Q("lag (days)"), r: Q("correlation"), pairs: Q("pairs it rests on") },
  recovery: { ...record, burn: N("burn mapped on"), since: Q("days since the burn"), greenness: Q("greenness (NDVI)"), anomaly: Q("greenness less the usual"), side: N("side", { palette: { "before the burn": GREY, "after the burn": RUST } }) },
  terrain: {
    ...record,
    ...place,
    low: Q("lowest height the band allows (m)"),
    high: Q("highest height the band allows (m)"),
    height: Q("middle of the height band (m)"),
    above_lowest: Q("height above the window's lowest (m)"),
    slope_low: Q("least slope the bands allow (°)"),
    slope_high: Q("greatest slope the bands allow (°)"),
    slope: Q("slope of the middle heights (°)"),
    aspect: Q("bearing the cell faces (°)"),
    faces: N("faces"),
    rugged: Q("ruggedness of the middle heights (m)"),
    shade: Q("lit from the north-west (0 dark, 1 bright)"),
    drain: N("drains to (the terrain extension's decision)"),
    status: N("status (the terrain extension's)"),
  },
  levels: { ...record, ...place, level: N("cells summed"), low: Q("lowest mean height (m)"), high: Q("highest mean height (m)"), height: Q("middle of the band (m)"), width: Q("width of the band (m)") },
  horizon: { ...record, bearing: Q("bearing (° clockwise from north)"), low: Q("lower end of the horizon's height (°)"), high: Q("upper end of the horizon's height (°)"), width: Q("width of the band (°)"), reach: Q("how far the grid reaches (m)") },
  variogram: { ...record, direction: N("direction", { palette: [RUST, BLUE] }), distance: Q("distance apart (m)"), half_squared: Q("half the mean squared difference of heights (m²)"), pairs: Q("pairs of cells") },
  soilBands: {
    ...record,
    product: N("soil product", { palette: { SoilGrids: RUST, iSDAsoil: BLUE } }),
    property: N("property"),
    depth: N("layer"),
    band: N("layer and product"),
    top: Q("top of the layer (cm)"),
    low: Q("lower end"),
    high: Q("upper end"),
    mid: Q("middle value the product gives"),
    width: Q("width of the band"),
  },
  soilOverlap: {
    ...record,
    property: N("property"),
    layers: N("layers set side by side"),
    relation: N("the two bands", { palette: { "share values": GREEN, "share none": RED } }),
    low: Q("lower end of what both allow"),
    high: Q("upper end of what both allow"),
    width_first: Q("width of the SoilGrids band"),
    width_second: Q("width of the iSDAsoil band"),
    width_shared: Q("width of what both allow"),
    narrower_by: Q("share by which that is narrower than the narrower band"),
  },
  soilCells: {
    ...record,
    ...place,
    property: N("property"),
    depth: N("layer", { palette: [AMBER, RUST] }),
    down: Q("middle of the layer (cm, below the surface is negative)"),
    value: Q("the product's value"),
    low: Q("lower end"),
    high: Q("upper end"),
    width: Q("width of the band"),
    here: N("cell", { palette: { "the place's cell": RUST, "another cell": GREY } }),
  },
  captures: {
    ...record,
    ...when,
    platform: N("satellite", { palette: { "sentinel-2a": RUST, "sentinel-2b": BLUE, "sentinel-2c": AMBER } }),
    cloud: Q("cloud over the whole tile (%)"),
    sun_elevation: Q("height of the sun (°)"),
    sun_azimuth: Q("bearing of the sun (°)"),
    clear: Q("share of the ground's cells read clear"),
    greenness: Q("mean greenness of the cells read (NDVI)"),
    gap: Q("days since the capture before"),
    repeat_off: Q("seconds off the orbit's ten-day repeat"),
    read: N("outcome", { palette: { read: GREEN, "no clear cell": GREY, "not fetched": RED } }),
  },
  events: { ...record, ...when, source: N("what was read") },
  indexMap: { ...record, ...place, capture: N("capture"), greenness: Q("greenness (NDVI)") },
  cellQuality: { ...record, ...place, clear_share: Q("share of captures in which the cell was clear"), times_clear: Q("captures in which the cell was clear"), mean: Q("mean greenness (NDVI)"), spread: Q("spread of greenness (standard deviation)") },
  supports: { ...record, dataset: N("dataset"), carries: N("what it carries"), cell: Q("size of a cell (m)"), period: Q("days a reading stands for"), since: Q("first year"), repeats: N("repeats?") },
  air: {
    ...record,
    hour: Q("hours from the first hour of the forecast"),
    quantity: N("quantity"),
    named: N("quantity and unit"),
    family: N("family of tools"),
    basis: N("basis", { palette: { reading: LIGHT, derived: RUST, stated: GREY } }),
    tool: N("tool"),
    low: Q("lower end"),
    high: Q("upper end"),
    width: Q("width of the band"),
    steps: N("tools between it and the forecast"),
    status: N("outcome", { palette: { band: GREEN, refused: VIOLET, "not asked": GREY } }),
  },
  tools: {
    ...record,
    tool: N("tool"),
    family: N("family"),
    source: N("takes"),
    target: N("gives"),
    state: N("can it be asked?", { palette: { "can be asked": GREEN, "waits for an input": AMBER } }),
    held: N("the input", { palette: { held: GREEN, "not held": GREY } }),
  },
  tracks: {
    ...record,
    satellite: N("satellite"),
    hours: Q("hours from the first sample"),
    latitude: Q("latitude under the satellite (°)"),
    longitude: Q("longitude under the satellite (°)"),
    altitude: Q("height of the satellite (km)"),
    x: Q("Earth-fixed x (km)"),
    y: Q("Earth-fixed y (km)"),
    z: Q("Earth-fixed z (km)"),
    elevation: Q("height above the level horizon (°)"),
    elevation_here: Q("the same, worked out in the page (°)"),
    elevation_difference: Q("page's height less the engine's (°)"),
    azimuth: Q("bearing from the place (°)"),
    range: Q("distance from the place (km)"),
    range_rate: Q("rate of change of the distance (km/s)"),
    sky: N("against the horizon", { palette: { "below the level horizon": GREY, "above the level horizon": LIGHT, "clear of the ground": GREEN, "behind the ground": RED, "undecided against the ground": AMBER } }),
    sky_east: Q("degrees from overhead, eastward"),
    sky_north: Q("degrees from overhead, northward"),
  },
  passes: {
    ...record,
    satellite: N("satellite"),
    rise: Q("rises (hours from the first sample)"),
    set: Q("sets (hours from the first sample)"),
    minutes: Q("minutes above the level horizon"),
    highest: Q("greatest height (°)"),
    rise_azimuth: Q("bearing at rising (°)"),
    nearest: Q("least distance (km)"),
  },
  rests: { ...record, reason: N("reason"), source: N("from"), target: N("to"), kind: N("how"), role: N("role of the receiving slot") },
  slots: {
    ...record,
    reason: N("reason"),
    slot: N("slot"),
    role: N("role", { domain: ["stated", "reading", "derived", "estimated"], palette: { stated: GREY, reading: LIGHT, derived: AMBER, estimated: RUST } }),
    state: N("state", { palette: { bound: GREEN, open: VIOLET } }),
    tool: N("filled by"),
    steps: N("steps from a source"),
    sensors: Q("instruments it rests on"),
    goal: N("part in the answer"),
  },
  ancestry: { ...record, reason: N("reason"), slot: N("slot"), sensor: N("instrument"), role: N("role"), goal: N("part in the answer") },
  shared: { ...record, reason: N("reason"), slot: N("slot"), other: N("another slot"), sensor: N("instrument both rest on"), both: N("pair", { palette: { "two estimates of the goal": RED, "other pairs": GREY } }) },
  distribution: { ...record, series: N("series"), value: Q("value"), share: Q("share of values at or below it") },
  qq: { ...record, series: N("series"), expected: Q("value a normal of the same mean and spread would give"), observed: Q("value read") },
  correlations: { ...record, first: N("one column"), second: N("the other"), pair: N("pair"), r: Q("correlation"), pairs: Q("days both were read") },
  spectrum: { ...record, series: N("series"), period: Q("period (days)"), per_year: Q("cycles a year"), power: Q("variance at that period"), share: Q("share of the variance") },
  check: {
    ...record,
    class: N("past years given"),
    asked: Q("year asked"),
    day: Q("target day of the year"),
    actual: Q("greenness that was read"),
    low: Q("lower end of the forecast"),
    high: Q("upper end of the forecast"),
    middle: Q("middle of the forecast band"),
    width: Q("width of the forecast band"),
    miss: Q("how far outside (0 inside)"),
    off: Q("reading less the middle of the band"),
    records: Q("past years the forecast was given"),
    hit: N("held?", { domain: ["within", "below", "above"], palette: { within: GREEN, below: BLUE, above: RED } }),
  },
});

// ── the kinds of view, written short ─────────────────────────────────────────────────────

const sc = (x, y, color, o = {}) => ({ type: "scatter", x, y, ...(color ? { color } : {}), brush: "xy", pointSize: 3, ...o });
const map = (color, o = {}) => sc("east", "north", color, { pointSize: 4, height: 360, ...o });
const hist = (field, o = {}) => ({ type: "histogram", field, bins: 30, brush: "x", ...o });
const bars = (field, color, o = {}) => ({ type: "bars", field, ...(color ? { color } : {}), brush: "select", ...o });
const strip = (x, y, color, o = {}) => ({ type: "strip", x, y, ...(color ? { color } : {}), brush: "x", pointSize: 3, ...o });
const matrix = (x, y, o = {}) => ({ type: "matrix", x, y, brush: "select", ...o });
const band = (low, high, label, color, o = {}) => ({ type: "interval", low, high, ...(label ? { label } : {}), ...(color ? { color } : {}), ...o });
const dens = (x, y, o = {}) => ({ type: "density", x, y, ...o });
const s3 = (x, y, z, color, o = {}) => ({ type: "scatter3d", x, y, z, ...(color ? { color } : {}), pointSize: 3, height: 380, ...o });
const edges = (type, o = {}) => ({ type, source: "source", target: "target", brush: "select", ...o });

const T = (title, view) => ({ ...view, title });
const wide = (view) => ({ ...view, span: 4 });

/**
 * The figures. `table` names a table of `load.js`; `by` a nominal field the table is split
 * by before drawing (the reader picks a value); `first` the value a template opens on;
 * `run` says the table comes from running a reason, which takes its readings and engines.
 */
export const FIGURES = Object.freeze({
  // The ground.
  dem: { table: "terrain", views: [T("Height of each cell", map("height")), T("Heights", hist("height")), T("Height against east", sc("east", "height")), T("Height against north", sc("north", "height"))] },
  terrain3d: { table: "terrain", views: [wide(T("The ground as points in space", s3("east", "north", "height", "height"))), T("Height of each cell", map("height")), T("Heights", hist("height"))] },
  hillshade: { table: "terrain", views: [T("Shaded relief, lit from the north-west", map("shade")), T("Height of each cell", map("height")), T("Brightness", hist("shade")), T("Brightness against slope", sc("slope", "shade"))] },
  slope: { table: "terrain", views: [T("Slope of the middle heights", map("slope")), T("Least against greatest slope the bands allow", sc("slope_low", "slope_high")), T("Greatest slope the bands allow", hist("slope_high")), T("Least slope the bands allow", hist("slope_low"))] },
  aspect: { table: "terrain", views: [T("Which way each cell faces", map("faces")), T("Cells by the way they face", bars("faces")), T("Least slope the bands allow, by facing", strip("slope_low", "faces")), T("Bearing", hist("aspect", { bins: 36 }))] },
  rugged: { table: "terrain", views: [T("Ruggedness of the middle heights", map("rugged")), T("Ruggedness", hist("rugged")), T("Ruggedness against slope", sc("slope", "rugged")), T("Height of each cell", map("height"))] },
  transect: { table: "terrain", views: [T("Brush a strip of cells here", map("height")), wide(T("Height along east: the profile of the strip", sc("east", "height", null, { height: 260 }))), wide(T("Height along north", sc("north", "height", null, { height: 260 })))] },
  drain: { table: "terrain", views: [T("Where each cell drains to", map("drain")), T("Cells by where they drain", bars("drain")), T("Cells by status", bars("status")), T("Height of each cell", map("height"))] },
  levels: { table: "levels", views: [T("The same ground at three cell sizes", map("height", { pointSize: 5 })), T("Cells by size (pick one)", bars("level")), T("Mean height by cell size", strip("height", "level")), T("Heights", hist("height"))] },
  terrainBand: { table: "levels", views: [T("Width of each cell's band", map("width", { pointSize: 5 })), T("Width by cell size", strip("width", "level")), T("Cells by size (pick one)", bars("level")), T("The band's two ends", sc("low", "high"))] },
  horizon: { table: "horizon", views: [wide(T("Upper end of the horizon, by bearing", sc("bearing", "high", null, { height: 240 }))), wide(T("Lower end of the horizon, by bearing", sc("bearing", "low", null, { height: 240 }))), T("Width of the band", hist("width", { bins: 20 })), T("How far the grid reaches", sc("bearing", "reach"))] },
  variogram: { table: "variogram", views: [wide(T("Difference of heights against distance apart", sc("distance", "half_squared", "direction", { height: 320, pointSize: 5 }))), T("Direction", bars("direction")), T("Pairs of cells behind each point", sc("distance", "pairs", "direction"))] },

  // Soil.
  soilColumn: { table: "soilBands", by: "property", views: [wide(T("The band of each layer, top to bottom", band("low", "high", "band", "product", { height: 340 }))), T("Width of the band against depth", sc("top", "width", "product", { pointSize: 6 })), T("Product", bars("product"))] },
  soilProducts: { table: "soilBands", by: "property", views: [wide(T("Two products' bands for one property", band("low", "high", "band", "product", { height: 340 }))), T("Layer × product", matrix("product", "depth")), T("Middle value against depth", sc("top", "mid", "product", { pointSize: 6 }))] },
  intersection: { table: "soilOverlap", views: [wide(T("What both products allow, per pair of layers", band("low", "high", "property", "relation", { scale: "label", height: 360 }))), T("Property × whether the bands share a value", matrix("relation", "property")), T("Do the bands share a value?", bars("relation"))] },
  contraction: { table: "soilOverlap", views: [T("Width of what both allow against the SoilGrids band", sc("width_first", "width_shared", "relation", { pointSize: 6 })), T("Share by which it is narrower", hist("narrower_by", { bins: 20 })), T("Narrower by, per property", strip("narrower_by", "property", "relation")), T("Width against the iSDAsoil band", sc("width_second", "width_shared", "relation", { pointSize: 6 }))] },
  soilSection: { table: "soilCells", by: "property", views: [wide(T("Value along east, at each depth (brush a strip of north below)", sc("east", "down", "value", { height: 220, pointSize: 6 }))), T("Value of each cell", map("value", { pointSize: 7 })), T("Layer (pick one for the map)", bars("depth")), T("Values", hist("value"))] },
  soilVolume: { table: "soilCells", by: "property", views: [wide(T("Cells at their depths", s3("east", "north", "down", "value", { pointSize: 5 }))), T("Layer", bars("depth")), T("Width of each cell's band", map("width", { pointSize: 7 })), T("Values", hist("value"))] },

  // Satellites and time.
  orbit3d: { table: "tracks", views: [wide(T("Positions in the Earth-fixed frame (km)", s3("x", "y", "z", "satellite"))), T("Satellite", bars("satellite")), T("Height of the satellite", hist("altitude"))] },
  groundTrack: { table: "tracks", views: [wide(T("The point under each satellite", sc("longitude", "latitude", "satellite", { height: 360, pointSize: 2 }))), T("Satellite", bars("satellite")), T("Through time", sc("hours", "latitude", "satellite", { pointSize: 2 }))] },
  skyplot: { table: "tracks", views: [T("The sky from the place: overhead at the centre, north up", sc("sky_east", "sky_north", "satellite", { height: 380, pointSize: 4 })), T("Height above the horizon through time", sc("hours", "elevation", "satellite", { pointSize: 2 })), T("Satellite", bars("satellite")), T("Against the horizon", bars("sky"))] },
  passes: { table: "passes", views: [wide(T("When each satellite is above the level horizon", band("rise", "set", "satellite", "satellite", { height: 300 }))), T("Minutes above the horizon", hist("minutes", { bins: 16 })), T("Greatest height against bearing at rising", sc("rise_azimuth", "highest", "satellite", { pointSize: 6 }))] },
  obstructed: { table: "tracks", views: [wide(T("Height against bearing, by whether the ground is in the way", sc("azimuth", "elevation", "sky", { height: 320, pointSize: 3 }))), T("Against the horizon", bars("sky")), T("Satellite", bars("satellite"))] },
  range: { table: "tracks", views: [wide(T("Distance from the place through time", sc("hours", "range", "satellite", { height: 260, pointSize: 2 }))), wide(T("Rate of change of the distance", sc("hours", "range_rate", "satellite", { height: 260, pointSize: 2 }))), T("Against the horizon (pick the passes)", bars("sky")), T("Satellite", bars("satellite"))] },
  trajectory: { table: "tracks", views: [wide(T("Longitude, latitude and time", s3("longitude", "latitude", "hours", "satellite"))), T("Satellite", bars("satellite")), T("Height of the satellite through time", sc("hours", "altitude", "satellite", { pointSize: 2 }))] },
  equivalence: { table: "tracks", views: [T("The page's height against the engine's", sc("elevation", "elevation_here", "satellite", { pointSize: 2 })), T("The page's height less the engine's", hist("elevation_difference", { bins: 40 })), T("The difference against the height", sc("elevation", "elevation_difference", "satellite", { pointSize: 2 })), T("Satellite", bars("satellite"))] },
  revisit: { table: "captures", views: [T("Days between one capture and the next", hist("gap", { bins: 24 })), T("The gap through the record", sc("year", "gap", "platform")), T("Satellite", bars("platform")), T("Captures by year and satellite", bars("in_year", "platform"))] },
  repeat: { table: "captures", views: [wide(T("Seconds by which each capture missed the orbit's ten-day repeat", sc("year", "repeat_off", "platform", { height: 280 }))), T("Seconds off", hist("repeat_off", { bins: 40 })), T("Satellite", bars("platform"))] },
  sun: { table: "captures", views: [T("Where the sun stood at each capture", sc("sun_azimuth", "sun_elevation", "platform", { height: 340 })), T("Height of the sun through the year", sc("day", "sun_elevation", "platform")), T("Month", bars("month")), T("Bearing of the sun through the year", sc("day", "sun_azimuth", "platform"))] },
  cloud: { table: "captures", views: [T("Cloud over the tile through the record", sc("year", "cloud", "read")), T("Share of the ground's cells read clear, against cloud over the tile", sc("cloud", "clear", "read")), T("Outcome", bars("read")), T("Month × outcome", matrix("read", "month"))] },
  coverage: { table: "events", views: [wide(T("Every reading, by what was read", strip("year", "source", "source", { height: 360 }))), T("Readings by year", bars("in_year", "source")), T("Year × month", matrix("month", "in_year", { height: 420 }))] },
  calendar: { table: "events", views: [wide(T("Readings in each month of each year", matrix("month", "in_year", { height: 460 }))), T("What was read (pick one)", bars("source")), T("Day of the year", hist("day", { bins: 46 }))] },
  raster: { table: "events", views: [wide(T("One mark per reading: time across, source down", strip("year", "source", "source", { height: 380 }))), T("What was read", bars("source")), T("Day of the year", hist("day", { bins: 46 }))] },
  growth: { table: "events", views: [wide(T("Readings added in each year, by what was read", bars("in_year", "source", { height: 320 }))), T("What was read", bars("source")), T("Through the record", strip("year", "source", "source"))] },
  supports: { table: "supports", views: [T("Size of a cell, per dataset", strip("cell", "dataset", "repeats", { pointSize: 7, height: 320 })), T("Days a reading stands for", strip("period", "dataset", "repeats", { pointSize: 7, height: 320 })), T("Cell size against first year", sc("since", "cell", "repeats", { pointSize: 7 })), T("What each carries", bars("carries"))] },

  // The air.
  weatherSeries: { table: "weather", views: [wide(T("Mean air temperature of each day", sc("year", "temperature", null, { height: 240, pointSize: 2 }))), wide(T("Rain of each day", sc("year", "rain", "wet", { height: 240, pointSize: 2 }))), T("Through the year", sc("day", "temperature", null, { pointSize: 2 })), T("Month", bars("month", "wet"))] },
  rain: { table: "weather", views: [wide(T("Rain added up from each 1 July", sc("day", "rain_since_july", null, { height: 300, pointSize: 2 }))), T("Rain of the day", hist("rain", { bins: 40 })), T("Days by rain", bars("wet")), T("Rain of each day through the record", sc("year", "rain", "wet", { pointSize: 2 })), T("Month × rain", matrix("wet", "month"))] },
  weatherAnomaly: { table: "weather", views: [wide(T("Each day's temperature less the usual for its calendar day", sc("year", "anomaly", null, { height: 280, pointSize: 2 }))), T("Departures", hist("anomaly", { bins: 40 })), T("Departure through the year", sc("day", "anomaly", null, { pointSize: 2 })), T("Month", bars("month"))] },
  climatology: { table: "weather", views: [T("Mean temperature through the year, every year", dens("day", "temperature", { height: 300 })), T("Highest and lowest of the day", dens("tmin", "tmax", { height: 300 })), T("Usual temperature for each calendar day", sc("day", "usual", null, { pointSize: 2 })), T("Daily range through the year", sc("day", "range", null, { pointSize: 2 })), T("Days read in each month", bars("month"))] },
  et0: { table: "weather", views: [T("Reference evapotranspiration through the year", sc("day", "et0", null, { pointSize: 2 })), T("Rain against reference evapotranspiration", sc("et0", "rain", "wet", { pointSize: 2 })), wide(T("Rain less reference evapotranspiration", sc("year", "deficit", "wet", { height: 240, pointSize: 2 }))), T("Month", bars("month"))] },
  airSeries: { table: "air", by: "quantity", views: [wide(T("Lower end of the band, hour by hour", sc("hour", "low", "basis", { height: 220 }))), wide(T("Upper end of the band, hour by hour", sc("hour", "high", "basis", { height: 220 }))), T("Width of the band", hist("width", { bins: 24 })), T("Width through the forecast", sc("hour", "width", "basis"))] },
  airBands: { table: "airNow", views: [wide(T("Every quantity of the first hour, each on its own scale", band("low", "high", "named", "basis", { scale: "label", height: 480 }))), T("Basis", bars("basis")), T("Tools between a band and the forecast", bars("steps", "basis"))] },
  airStatus: { table: "air", views: [wide(T("Quantity × outcome: a band, or the engine's refusal", matrix("status", "named", { height: 480 }))), T("Outcome", bars("status")), T("Tool", bars("tool", "status")), T("Hours of the forecast", hist("hour", { bins: 28 }))] },
  toolMatrix: { table: "tools", views: [wide(T("What each quantity is derived from: takes across, gives down", matrix("source", "target", { height: 520 }))), T("Family", bars("family", "state")), T("Can it be asked with the bands held?", bars("state"))] },
  toolGraph: { table: "tools", views: [wide(T("The weather engine's tools: what leads to what", edges("layers", { height: 520 }))), T("Family", bars("family", "state")), T("Can it be asked?", bars("state"))] },
  blockers: { table: "tools", views: [wide(T("Tools by what they take, coloured by whether that input is held", edges("sankey", { height: 520 }))), T("Can it be asked?", bars("state")), T("The input", bars("held", "state")), T("Tool", bars("tool", "state", { height: 420 }))] },
  toolArc: { table: "tools", views: [wide(T("Quantities on a line, tools as arcs", edges("arc", { height: 420 }))), T("Family", bars("family")), T("Can it be asked?", bars("state"))] },
  toolNet: { table: "tools", views: [wide(T("The same edges, placed in space", edges("network3d", { height: 480 }))), T("Family", bars("family")), T("Can it be asked?", bars("state"))] },
  toolSankey: { table: "tools", views: [wide(T("Takes on the left, gives on the right", edges("sankey", { height: 520 }))), T("Family", bars("family")), T("Can it be asked?", bars("state"))] },

  // Greenness and surface temperature.
  indexMap: { table: "indexMap", views: [T("Greenness of each cell", map("greenness", { pointSize: 7 })), T("Capture (pick one)", bars("capture")), T("Greenness", hist("greenness")), T("Greenness by capture", strip("greenness", "capture"))] },
  indexSeries: { table: "greenness", views: [wide(T("Greenness across the record", sc("year", "greenness", "sensor", { height: 280 }))), T("Through the year", sc("day", "greenness", "sensor")), T("Satellite", bars("sensor")), T("Greenness", hist("greenness"))] },
  phenology: { table: "greenness", views: [wide(T("Greenness through the year, every year", sc("day", "greenness", "sensor", { height: 300 }))), T("Greenness by month", strip("greenness", "month", "sensor", { height: 320 })), T("The usual year", sc("day", "usual", "sensor")), T("Year", bars("in_year", "sensor"))] },
  quality: { table: "cellQuality", views: [T("How often each cell was read clear", map("clear_share", { pointSize: 7 })), T("Spread of each cell's greenness", map("spread", { pointSize: 7 })), T("Share of captures clear", hist("clear_share", { bins: 24 })), T("Spread against mean", sc("mean", "spread"))] },
  surfaceSeries: { table: "surface", views: [wide(T("Surface temperature at each pass", sc("year", "temperature", "overpass", { height: 280 }))), T("Through the year", sc("day", "temperature", "overpass")), T("Satellite and pass", bars("overpass")), T("Local solar hour of the pass", hist("hour", { bins: 48 }))] },
  surfaceAnomaly: { table: "surface", views: [wide(T("Temperature less the usual for the period and pass", sc("year", "anomaly", "overpass", { height: 280 }))), T("Departures", hist("anomaly", { bins: 40 })), T("Departures through the year", sc("day", "anomaly", "overpass")), T("Satellite and pass", bars("overpass"))] },
  fire: { table: "recovery", views: [T("Burns mapped in the cell", bars("burn", "side")), wide(T("Greenness around each burn", sc("since", "greenness", "side", { height: 280 }))), T("Before and after", bars("side"))] },
  recovery: { table: "recovery", views: [wide(T("Greenness less the usual, by days since the burn", sc("since", "anomaly", "burn", { height: 300, pointSize: 4 }))), T("Burn (pick one)", bars("burn")), T("Departure before and after", strip("anomaly", "side", "side")), T("Greenness by days since the burn", sc("since", "greenness", "burn", { pointSize: 4 }))] },
  response: { table: "response", views: [T("Greenness against rain in the 32 days before", sc("rain_32", "greenness")), T("Against rain in the 96 days before", sc("rain_96", "greenness")), T("Departure of greenness against rain in the 64 days before", sc("rain_64", "anomaly")), T("Month (pick a season)", bars("month")), T("Against rain in the 16 days before", sc("rain_16", "greenness"))] },
  lags: { table: "lags", views: [wide(T("Correlation at each lag", sc("lag_days", "r", "pair", { height: 320, pointSize: 5 }))), T("What is set against what", bars("pair")), T("Pairs behind each point", sc("lag_days", "pairs", "pair"))] },

  // Soil of the reanalysis.
  soilMoisture: { table: "soil", views: [wide(T("Water content of each layer across the record", sc("year", "moisture", "layer", { height: 280, pointSize: 2 }))), T("Through the year", sc("day", "moisture", "layer", { pointSize: 2 })), T("Layer", bars("layer")), T("Water content", hist("moisture", { bins: 40 }))] },
  soilSectionTime: { table: "soil", views: [wide(T("Time across, depth down, coloured by water content", sc("year", "depth", "moisture", { height: 240, pointSize: 4 }))), wide(T("The same, coloured by temperature", sc("year", "depth", "temperature", { height: 240, pointSize: 4 }))), T("Layer", bars("layer")), T("Water content by layer", strip("moisture", "layer", "layer"))] },
  soilThermal: { table: "soil", views: [T("Temperature by layer", strip("temperature", "layer", "layer", { height: 300 })), T("Temperature against depth", sc("temperature", "depth", "layer", { height: 300 })), T("Month (pick one for a profile)", bars("month")), T("Temperature", hist("temperature", { bins: 40 }))] },
  soilWave: { table: "soil", views: [wide(T("Temperature through the year, by layer: the deeper, the later and the smaller", sc("day", "temperature", "layer", { height: 320, pointSize: 2 }))), T("Layer", bars("layer")), T("Year", bars("in_year")), T("Temperature by layer", strip("temperature", "layer", "layer"))] },
  soilPhase: { table: "soil", views: [wide(T("Water content against its change since the day before", sc("moisture", "moisture_change", "layer", { height: 340, pointSize: 2 }))), T("Layer (pick one)", bars("layer")), T("Change in a day", hist("moisture_change", { bins: 60 })), T("Month", bars("month"))] },
  soilState: { table: "soil", views: [T("Temperature against water content", sc("temperature", "moisture", "layer", { height: 340, pointSize: 2 })), T("Temperature, water content and the day of the year", s3("temperature", "moisture", "day", "layer", { pointSize: 2 })), T("Layer (pick one)", bars("layer")), T("Year", bars("in_year"))] },

  // What an answer rests on.
  derivation: { table: "rests", by: "reason", views: [wide(T("From instruments to the answer, left to right", edges("layers", { height: 480 }))), T("How one thing leads to the next", bars("kind")), T("Role of the receiving slot", bars("role"))] },
  provenance: { table: "rests", by: "reason", views: [wide(T("The same edges, placed in space", edges("network3d", { height: 480 }))), wide(T("From on the left, to on the right", edges("sankey", { height: 460 }))), T("How", bars("kind"))] },
  ancestry: { table: "ancestry", by: "reason", views: [wide(T("Slot × instrument it rests on", matrix("sensor", "slot", { height: 460 }))), T("Instrument", bars("sensor", "role")), T("Role", bars("role"))] },
  shared: { table: "shared", by: "reason", views: [wide(T("Slot × slot: instruments both rest on", matrix("other", "slot", { height: 480 }))), T("Instrument both rest on", bars("sensor", "both")), T("Pair", bars("both"))] },
  paths: { table: "ancestry", by: "reason", views: [T("Part in the answer (pick the estimates of the goal)", bars("goal")), wide(T("Slot × instrument", matrix("sensor", "slot", { height: 420 }))), T("Instrument", bars("sensor", "goal"))] },
  circular: { table: "shared", by: "reason", views: [T("Pairs of slots resting on one instrument", bars("both")), wide(T("Slot × slot", matrix("other", "slot", { height: 460 }))), T("Instrument both rest on", bars("sensor", "both"))] },
  depth: { table: "slots", views: [T("Slots by steps from a source", bars("steps", "role")), T("Reason × steps", matrix("steps", "reason")), T("Role", bars("role")), T("Instruments a slot rests on, by role", strip("sensors", "role", "role"))] },
  status: { table: "slots", views: [T("Slots by state", bars("state", "role")), T("Reason × state", matrix("state", "reason")), T("Role", bars("role", "state")), T("Filled by", bars("tool", "state", { height: 420 }))] },

  // Statistics.
  scatter: { table: "weather", views: [T("Highest against lowest temperature of the day", sc("tmin", "tmax", "wet", { height: 340, pointSize: 2 })), T("Daily range against rain", sc("rain", "range", "wet", { height: 340, pointSize: 2 })), T("Rain", bars("wet")), T("Month", bars("month"))] },
  scatter3d: { table: "weather", views: [wide(T("Lowest, highest and reference evapotranspiration", s3("tmin", "tmax", "et0", "wet", { pointSize: 2 }))), T("Rain", bars("wet")), T("Month", bars("month"))] },
  splom: { table: "weather", views: [T("Highest against lowest", sc("tmin", "tmax", null, { pointSize: 2 })), T("Evapotranspiration against lowest", sc("tmin", "et0", null, { pointSize: 2 })), T("Rain against lowest", sc("tmin", "rain", null, { pointSize: 2 })), T("Evapotranspiration against highest", sc("tmax", "et0", null, { pointSize: 2 })), T("Rain against highest", sc("tmax", "rain", null, { pointSize: 2 })), T("Rain against evapotranspiration", sc("et0", "rain", null, { pointSize: 2 }))] },
  hist: { table: "weather", views: [T("Mean temperature", hist("temperature", { bins: 40 })), T("Daily range", hist("range", { bins: 40 })), T("Rain of the day", hist("rain", { bins: 40 })), T("Reference evapotranspiration", hist("et0", { bins: 40 })), T("Month", bars("month"))] },
  density: { table: "weather", views: [T("Lowest against highest temperature", dens("tmin", "tmax", { height: 340 })), T("Temperature through the year", dens("day", "temperature", { height: 340 })), T("Month", bars("month")), T("Rain", bars("wet"))] },
  ecdf: { table: "distribution", by: "series", views: [wide(T("Share of values at or below each value", sc("value", "share", null, { height: 340, pointSize: 2 }))), T("Values", hist("value", { bins: 40 }))] },
  strip: { table: "greenness", views: [wide(T("Every reading, by month", strip("greenness", "month", "sensor", { height: 380 }))), T("Satellite", bars("sensor")), T("Year", bars("in_year", "sensor"))] },
  qq: { table: "qq", by: "series", views: [wide(T("Values read against a normal's: on a normal they lie on the diagonal", sc("expected", "observed", null, { height: 360, pointSize: 2 }))), T("Values read", hist("observed", { bins: 40 }))] },
  correlation: { table: "correlations", views: [wide(T("Correlation of each pair of the day's numbers", strip("r", "pair", "first", { height: 340, pointSize: 8 }))), T("One column × the other", matrix("second", "first")), T("Days behind each", sc("pairs", "r", "first", { pointSize: 8 }))] },
  spectrum: { table: "spectrum", by: "series", views: [wide(T("Share of the variance at each number of cycles a year", sc("per_year", "share", null, { height: 320 }))), T("The same against the period in days", sc("period", "share")), T("Share", hist("share", { bins: 30 }))] },
  agreement: { table: "pairs", views: [T("Terra less Aqua against their mean", sc("mean", "difference", null, { height: 340 })), T("Terra against Aqua", sc("aqua", "terra", null, { height: 340 })), T("Differences", hist("difference", { bins: 40 })), T("Difference through the record", sc("year", "difference")), T("Month", bars("month"))] },

  // Past forecasts held to what was read (a reason is run).
  checkScatter: { table: "check", run: "vegetation-ahead", views: [T("What was read against the middle of the forecast band", sc("middle", "actual", "hit", { height: 340 })), T("What was read against the band's lower end", sc("low", "actual", "hit")), T("Against its upper end", sc("high", "actual", "hit")), T("Held?", bars("hit")), T("Past years given", bars("class", "hit"))] },
  residualSeries: { table: "check", run: "vegetation-ahead", views: [wide(T("Reading less the middle of the band, by when it was asked", sc("asked", "off", "hit", { height: 280 }))), T("How far outside the band", sc("asked", "miss", "hit")), T("Held?", bars("hit")), T("Past years given", bars("class", "hit"))] },
  residualHist: { table: "check", run: "vegetation-ahead", views: [T("Reading less the middle of the band", hist("off", { bins: 40 })), T("How far outside the band", hist("miss", { bins: 40 })), T("Held?", bars("hit")), T("Past years given", bars("class", "hit"))] },
  residualFitted: { table: "check", run: "vegetation-ahead", views: [wide(T("Reading less the middle, against the middle", sc("middle", "off", "hit", { height: 320 }))), T("Through the year", sc("day", "off", "hit")), T("Held?", bars("hit")), T("Past years given", bars("class", "hit"))] },
  coverageCheck: { table: "check", run: "vegetation-ahead", views: [T("Past forecasts by whether the band held", bars("hit")), T("Past years given × held", matrix("hit", "class")), T("By when it was asked", sc("asked", "actual", "hit")), T("Target day of the year", hist("day", { bins: 23 }))] },
  heldTimeline: { table: "check", run: "vegetation-ahead", views: [wide(T("Each past forecast, by when it was asked and whether it held", strip("asked", "hit", "hit", { height: 240 }))), T("Past years given × held", matrix("hit", "class")), T("Width through the record", sc("asked", "width", "hit"))] },
  widthError: { table: "check", run: "vegetation-ahead", views: [T("How far the reading lay from the middle, against the band's width", sc("width", "off", "hit", { height: 340 })), T("How far outside, against the width", sc("width", "miss", "hit", { height: 340 })), T("Width", hist("width", { bins: 30 })), T("Held?", bars("hit"))] },
  learning: { table: "check", run: "vegetation-ahead", views: [T("Width of the band against the past years it was given", sc("records", "width", "hit", { height: 340 })), T("How far outside, against the past years given", sc("records", "miss", "hit", { height: 340 })), T("Past years given", hist("records", { bins: 24 })), T("Held?", bars("hit"))] },
  classes: { table: "check", run: "vegetation-ahead", views: [wide(T("Way of choosing past years × whether the band held", matrix("hit", "class"))), T("Width by way of choosing", strip("width", "class", "hit")), T("Held?", bars("hit"))] },
  baseline: { table: "check", run: "vegetation-ahead", views: [T("Width of the band, by way of choosing past years", strip("width", "class", "hit", { height: 300 })), T("How far outside, by way of choosing", strip("miss", "class", "hit", { height: 300 })), T("Way of choosing × held", matrix("hit", "class")), T("Held?", bars("hit"))] },

  // Categories and records.
  bars: { table: "captures", views: [T("Captures by satellite", bars("platform")), T("Captures by outcome", bars("read")), T("Captures by month", bars("month")), T("Captures by year", bars("in_year"))] },
  stacked: { table: "captures", views: [wide(T("Captures by year, split by satellite", bars("in_year", "platform", { height: 320 }))), T("By month, split by outcome", bars("month", "read")), T("Satellite", bars("platform", "read"))] },
  categories: { table: "captures", views: [T("Satellite × outcome", matrix("read", "platform")), T("Year × month", matrix("month", "in_year", { height: 320 })), T("Month × outcome", matrix("read", "month", { height: 320 })), T("Satellite", bars("platform"))] },
  heatmap: { table: "wet", views: [wide(T("Days with 1 mm of rain or more, in each month of each year", matrix("month", "in_year", { height: 620 }))), T("Rain of those days", hist("rain", { bins: 40 })), T("Month", bars("month"))] },
});

const FIELD_KEYS = ["x", "y", "z", "color", "field", "low", "high", "label", "source", "target"];

/** Tables that are a part of another table and share its fields. */
const SAME_FIELDS = { airNow: "air", wet: "weather" };

/** The declared fields of a table. */
export const fieldsDeclared = (table) => FIELDS[SAME_FIELDS[table] ?? table];

/** The names of the fields a figure's views read, the key first. */
export function fieldsOf(figure) {
  const names = new Set(["record"]);
  for (const view of figure.views) for (const k of FIELD_KEYS) if (typeof view[k] === "string") names.add(view[k]);
  return [...names];
}

/** The rows a figure draws: the table's, or the part of it that holds `choice` in `by`. */
export function rowsFor(figure, rows, choice) {
  if (!figure.by) return rows;
  return rows.filter((r) => r[figure.by] === choice);
}

/** The values a figure's table can be split by, in order of first appearance. */
export function choicesOf(figure, rows) {
  if (!figure.by) return [];
  return [...new Set(rows.map((r) => r[figure.by]).filter((v) => v != null))];
}

/** Wire columns for a figure over its rows. */
export function columnsOf(figure, rows) {
  const defs = fieldsDeclared(figure.table);
  return columns(rows, Object.fromEntries(fieldsOf(figure).map((name) => [name, { type: defs[name].type }])));
}

/**
 * The spec of a figure for a panel `grid` columns wide.
 *
 * A nominal field's `domain` is kept only where the rows hold its values; a field a `by`
 * choice has reduced to one value keeps no fixed palette entry for values that are gone.
 */
export function specOf(id, { title, grid = 4 } = {}) {
  const figure = FIGURES[id];
  if (!figure) throw new Error(`no figure named ${id}`);
  const defs = fieldsDeclared(figure.table);
  const cols = Math.min(grid, 4);
  const fields = {};
  for (const name of fieldsOf(figure)) {
    const def = defs[name];
    if (!def) throw new Error(`figure ${id} reads ${name}, which table ${figure.table} does not declare`);
    fields[name] = { ...def, ...(def.palette && !Array.isArray(def.palette) ? { palette: { ...def.palette } } : def.palette ? { palette: [...def.palette] } : {}), ...(def.domain ? { domain: [...def.domain] } : {}) };
  }
  return {
    version: "spectacular/v0",
    title: title ?? id,
    data: { columns: "external" },
    key: "record",
    fields,
    views: figure.views.map((view, i) => {
      const { span, ...rest } = view;
      return { id: `v${i + 1}`, ...rest, span: Math.min(span ?? 2, cols) };
    }),
    layout: { columns: cols },
  };
}

// ── what spectacular accepts ─────────────────────────────────────────────────────────────

/**
 * The rules of spectacular's own validator that a figure can break, copied from
 * `packages/viz/src/spec.ts` at the commit `lib/spectacular/runtime.js:ENGINE_BUILD` names:
 * the fields each view needs and their types, the brushes it takes, and its other keys.
 *
 * ⚠️ A copy can fall behind its source. The runtime validates every spec again when it draws
 * and prints its own problems, so a rule missing here shows on the page, not as a blank.
 */
const NEEDS = {
  scatter: { x: "quantitative", y: "quantitative", color: null },
  histogram: { field: "quantitative" },
  bars: { field: "nominal", color: "nominal" },
  density: { x: "quantitative", y: "quantitative" },
  scatter3d: { x: "quantitative", y: "quantitative", z: "quantitative", color: null },
  strip: { x: "quantitative", y: "nominal", color: null },
  matrix: { x: "nominal", y: "nominal" },
  interval: { low: "quantitative", high: "quantitative", label: "nominal", color: null },
  arc: { source: "nominal", target: "nominal" },
  sankey: { source: "nominal", target: "nominal" },
  network3d: { source: "nominal", target: "nominal" },
  layers: { source: "nominal", target: "nominal" },
};
const REQUIRED = { scatter: ["x", "y"], histogram: ["field"], bars: ["field"], density: ["x", "y"], scatter3d: ["x", "y", "z"], strip: ["x", "y"], matrix: ["x", "y"], interval: ["low", "high"], arc: ["source", "target"], sankey: ["source", "target"], network3d: ["source", "target"], layers: ["source", "target"] };
const BRUSHES = { scatter: ["xy", "none"], histogram: ["x", "none"], bars: ["select", "none"], density: [], scatter3d: [], strip: ["x", "none"], matrix: ["select", "none"], interval: ["x", "none"], arc: ["select", "none"], sankey: ["select", "none"], network3d: ["select", "none"], layers: ["select", "none"] };
const EXTRA = { scatter: ["brush", "pointSize", "fill", "palette"], histogram: ["brush", "bins", "fill"], bars: ["brush", "palette"], density: ["bins"], scatter3d: ["pointSize", "fill", "palette"], strip: ["brush", "pointSize", "fill", "palette"], matrix: ["brush"], interval: ["brush", "scale", "fill", "palette"], arc: ["brush", "order"], sankey: ["brush"], network3d: ["brush"], layers: ["brush"] };
const COMMON = ["id", "type", "title", "height", "span"];
const MAX_DIMENSIONS = 32;

/** The crossfilter dimensions a view takes (spectacular's `dimensionsNeeded`). */
function dimensionsOf(view) {
  if (view.type === "scatter") return (view.brush ?? "xy") === "xy" ? 2 : 0;
  if (view.type === "density") return 2;
  if (view.type === "scatter3d") return 0;
  if (view.type === "strip") return (view.brush ?? "x") === "x" ? 1 : 0;
  if (view.type === "interval") return (view.brush ?? "x") === "x" && view.scale !== "label" ? 2 : 0;
  return 1;
}

/** The problems spectacular would find in a spec built here: `[{path, message}]`, empty when none. */
export function problemsOf(spec) {
  const out = [];
  const bad = (path, message) => out.push({ path, message });
  const ids = new Set();
  spec.views.forEach((view, i) => {
    const at = `/views/${i}`;
    const needs = NEEDS[view.type];
    if (!needs) return bad(`${at}/type`, `unknown view type ${view.type}`);
    if (ids.has(view.id)) bad(`${at}/id`, `duplicate id ${view.id}`);
    ids.add(view.id);
    for (const key of Object.keys(view)) {
      if (!COMMON.includes(key) && !(key in needs) && !EXTRA[view.type].includes(key)) bad(`${at}/${key}`, `unknown property ${key} on a ${view.type} view`);
    }
    for (const key of REQUIRED[view.type]) if (typeof view[key] !== "string") bad(`${at}/${key}`, `a ${view.type} view needs ${key}`);
    for (const [key, type] of Object.entries(needs)) {
      const name = view[key];
      if (name === undefined) continue;
      const field = spec.fields[name];
      if (!field) bad(`${at}/${key}`, `no field named ${name}`);
      else if (type && field.type !== type) bad(`${at}/${key}`, `${name} is ${field.type}; a ${view.type} view's ${key} must be ${type}`);
    }
    if (view.brush !== undefined && !BRUSHES[view.type].includes(view.brush)) bad(`${at}/brush`, `a ${view.type} view takes no brush ${view.brush}`);
  });
  if (spec.key && !spec.fields[spec.key]) bad("/key", `no field named ${spec.key}`);
  const dims = spec.views.reduce((n, v) => n + dimensionsOf(v), spec.key ? 1 : 0);
  if (dims > MAX_DIMENSIONS) bad("/views", `these views need ${dims} crossfilter dimensions; the limit is ${MAX_DIMENSIONS}`);
  return out;
}
