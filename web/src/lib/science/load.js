/**
 * Filling the tables: what each one is read from, and the reading of it.
 *
 * `makeTables({place, today})` returns `table(id)`, a promise of `{rows, ctx, facts}`:
 *
 * - `rows`: the table (`tables.js`);
 * - `ctx`: what the inspector needs beyond the row (an engine's manifest, a cell's size);
 * - `facts`: sentences to print with the figure, each a number computed from the rows.
 *
 * ⭐ Everything is read through what the exchange already has: the reasons' reader
 * (`lib/reason/read.js`, which asks `/api/sources/…` and keeps what it read for the tab), the
 * weather engine, the decisions engine and the orbit route. Nothing here talks to a source
 * of its own, so this page reads nothing the other pages do not.
 *
 * A table is read once per tab and tables share their readings: the response of greenness to
 * rain reads no more than greenness and the weather already did.
 *
 * Browser only (it fetches, and it loads the engines).
 */

import { fetchEnsemble } from "../gdw/forecast.js";
import { ENGINE_BUILD as GDW_BUILD, load as loadGdw } from "../gdw/engine.js";
import { load as loadDcs } from "../dcs/engine.js";
import { floorMetres } from "../gdt/record.js";
import { placeParam } from "../profile/store.js";
import { assemble } from "../reason/assemble.js";
import { checkOf } from "../reason/kinds.js";
import { makeReader } from "../reason/read.js";
import { paramsOf, reasonsFor } from "../reason/reasons.js";
import { answer, readAll } from "../reason/run.js";
import { checkRows } from "../reason/views.js";
import { DATASETS } from "../registry/catalogue.js";
import { cellAt } from "../s2/cells.js";
import { ancestry, coverage, depths, errors, independent } from "./metrics.js";
import { isSensor, sensorsOf } from "./records.js";
import { fetchSounding, indicesRows, soundingRows } from "./sounding.js";
import { ecdf, pearson, qqNormal } from "./stats.js";
import { fetchSurface } from "./surface.js";
import * as T from "./tables.js";

/** The layers of the reanalysis's soil, in centimetres (`lib/api/sources.js:SOIL_LAYERS`). */
const SOIL_LAYERS = [[0, 7], [7, 28], [28, 100], [100, 255]];

/** The first day surface temperature and the reanalysis's soil are read from here. */
const SINCE = "2012-01-01";
const WEATHER_SINCE = "1991-01-01";

/** What each table is, in words, and what it is read from. */
export const TABLES = Object.freeze({
  greenness: { row: "one greenness reading", from: "MODIS on Terra (since 2000) and on Aqua (since 2002), every 16 days" },
  pairs: { row: "one pair of Terra's and Aqua's readings", from: "the two MODIS greenness datasets" },
  surface: { row: "one pass that read the surface's temperature", from: `MODIS on Terra and on Aqua, every 8 days, since ${SINCE.slice(0, 4)}` },
  soil: { row: "one day and layer of the reanalysis's soil", from: `the weather archive's soil, daily, since ${SINCE.slice(0, 4)}` },
  weather: { row: "one day of weather", from: `the weather archive, daily, since ${WEATHER_SINCE.slice(0, 4)}` },
  wet: { row: "one day with 1 mm of rain or more", from: "the weather archive" },
  response: { row: "one Terra greenness reading with the rain before it", from: "MODIS on Terra and the weather archive" },
  lags: { row: "one correlation at one lag", from: "MODIS on Terra and the weather archive" },
  recovery: { row: "one greenness reading near a burn", from: "the burnt-area dataset and MODIS on Terra" },
  terrain: { row: "one cell of the ground", from: "the elevation model, read by the terrain extension" },
  levels: { row: "one cell at one of three cell sizes", from: "the elevation model, read by the terrain extension" },
  horizon: { row: "one bearing from the place", from: "the elevation model, read by the terrain extension" },
  variogram: { row: "one distance in one direction", from: "the elevation model" },
  soilBands: { row: "one property, layer and soil product", from: "SoilGrids and iSDAsoil" },
  soilOverlap: { row: "one pair of layers of the two soil products", from: "SoilGrids and iSDAsoil" },
  soilCells: { row: "one cell and layer of one soil property", from: "iSDAsoil" },
  captures: { row: "one Sentinel-2 capture", from: "the catalogue of Sentinel-2 captures, since 2022" },
  events: { row: "one reading that a source made", from: "every dataset read at intervals (the daily archives are left out)" },
  indexMap: { row: "one cell of one capture", from: "the newest Sentinel-2 captures read" },
  cellQuality: { row: "one cell of the ground the captures are summed into", from: "every Sentinel-2 capture read" },
  supports: { row: "one dataset", from: "the exchange's catalogue of sources" },
  air: { row: "one hour and quantity of the air", from: "an ensemble forecast, and the weather engine's tools" },
  airNow: { row: "one quantity of the air in the forecast's first hour", from: "an ensemble forecast, and the weather engine's tools" },
  tools: { row: "one input a tool takes for an output it gives", from: "the weather engine's manifest" },
  tracks: { row: "one sample of one satellite's track", from: "published orbital elements, carried forward by the exchange's engine" },
  passes: { row: "one pass of one satellite", from: "the tracks" },
  rests: { row: "one thing a slot takes", from: "each reason's extension, assembled for the place" },
  slots: { row: "one slot of one reason", from: "each reason's extension, assembled for the place" },
  ancestry: { row: "one slot and an instrument it rests on", from: "each reason's extension" },
  shared: { row: "one instrument two slots both rest on", from: "each reason's extension" },
  distribution: { row: "one value of a series, with its rank", from: "the tables above" },
  qq: { row: "one value of a series against a normal's", from: "the tables above" },
  correlations: { row: "one pair of the day's numbers", from: "the weather archive" },
  spectrum: { row: "one period of a daily series", from: "the weather archive" },
  check: { row: "one past forecast of one way of choosing past years", from: "the reason “vegetation ahead”, run for every past reading" },
  sounding: { row: "one hour and pressure level of the air", from: "a weather model's values at pressure levels (not a balloon), three days from today" },
  indices: { row: "one hour and one figure of the whole column", from: "the weather engine's sounding tools, asked of the model's column" },
  hours: { row: "one hour at the surface", from: "a weather model's hourly values (not a station): the last 92 days and the next 7" },
  change: { row: "one block certified as changed", from: "the change test, on the newest clear Sentinel-2 capture and the clear one nearest a year before it" },
  occurrences: { row: "one record of an organism", from: "GBIF: a sample of the records in a box of about 20 km around the place" },
});

async function ask(url) {
  const r = await fetch(url);
  let body;
  try {
    body = await r.json();
  } catch {
    throw new Error(`the server answered ${r.status} with no reading`);
  }
  if (!body.ok) throw new Error(body.note ?? body.detail ?? body.reason ?? `the server answered ${r.status}`);
  return body.data;
}

const pct = (x) => `${Math.round(x * 1000) / 10}%`;
const n3 = (x) => (typeof x === "number" && Number.isFinite(x) ? String(Math.round(x * 1000) / 1000) : "—");
const count = (n) => n.toLocaleString("en-GB");

export function makeTables({ place, today }) {
  const memo = new Map();
  const read = makeReader(today);
  const at = placeParam(place);
  const once = (key, make) => {
    if (!memo.has(key)) {
      const p = make();
      memo.set(key, p);
      p.catch(() => memo.delete(key));
    }
    return memo.get(key);
  };
  const series = (id, window = {}) => once(`series:${id}`, () => read(id, place, window));
  const gdw = () => once("gdw", loadGdw);
  const dcs = () => once("dcs", loadDcs);
  const table = (id) =>
    once(`table:${id}`, async () => {
      const make = LOAD[id];
      if (!make) throw new Error(`no table named ${id}`);
      const out = await make();
      return { ctx: {}, facts: [], ...out };
    });

  const terrainData = () => once("terrain-data", () => ask(`/api/sources/copernicus-glo30?at=${at}`));
  const forecast = () =>
    once("forecast", async () => {
      const got = await fetchEnsemble({ latitude: place.latitude, longitude: place.longitude, model: "gfs_seamless", days: 7 });
      if (!got.ok) throw new Error(`the ensemble forecast did not answer (${got.reason})`);
      return got.forecast;
    });
  const extensions = () =>
    once("extensions", async () => {
      const engine = await gdw();
      return reasonsFor({ profile: { place } }).map(({ reason }) => {
        const params = paramsOf(reason);
        const extension = assemble(reason, { place, asOf: today, params, gdw: engine });
        const edges = T.restsOnEdges(reason, extension, sensorsOf);
        const pairs = edges.map((e) => [e.source, e.target]);
        return { reason, params, extension, edges, depth: depths(pairs).depth, sources: ancestry(pairs) };
      });
    });

  const LOAD = {
    greenness: async () => {
      const [terra, aqua] = await Promise.all([series("mod13q1"), series("myd13q1")]);
      const rows = T.greennessRows([{ dataset: "mod13q1", sensor: "Terra", series: terra }, { dataset: "myd13q1", sensor: "Aqua", series: aqua }]);
      return { rows, facts: [`${count(terra.rows.length)} readings by Terra and ${count(aqua.rows.length)} by Aqua.`] };
    },
    pairs: async () => {
      const [terra, aqua] = await Promise.all([series("mod13q1"), series("myd13q1")]);
      const { rows, summary } = T.sensorPairs(terra, aqua);
      const facts = summary.needs
        ? [`Too few pairs: ${summary.needs}.`]
        : [`Over ${count(summary.n)} pairs, Terra reads ${n3(summary.bias)} above Aqua on average; 95 of 100 differences lie between ${n3(summary.low)} and ${n3(summary.high)} if they are normal.`];
      return { rows, facts };
    },
    surface: async () => {
      const [terra, aqua] = await Promise.all([series("mod11a2", { from: SINCE }), series("myd11a2", { from: SINCE })]);
      return { rows: T.surfaceRows([{ dataset: "mod11a2", sensor: "Terra", series: terra }, { dataset: "myd11a2", sensor: "Aqua", series: aqua }]) };
    },
    soil: async () => {
      const s = await series("open-meteo-soil", { from: SINCE });
      const { rows } = T.soilLayerRows(s, SOIL_LAYERS);
      return { rows, facts: [`${count(s.rows.length)} days in four layers.`] };
    },
    weather: async () => {
      const data = await ask(`/api/regions/weather?at=${at}&from=${WEATHER_SINCE}&to=${today}`);
      const rows = T.weatherRows(data.rows);
      return { rows, facts: [`${count(rows.length)} days, from ${rows[0]?.date} to ${rows[rows.length - 1]?.date}.`] };
    },
    wet: async () => {
      const { rows } = await table("weather");
      const wet = rows.filter((r) => r.wet === "1 mm or more");
      return { rows: wet, facts: [`${count(wet.length)} of ${count(rows.length)} days had 1 mm of rain or more.`] };
    },
    response: async () => {
      const [green, weather] = await Promise.all([table("greenness"), table("weather")]);
      return { rows: T.responseRows(green.rows.filter((r) => r.sensor === "Terra"), weather.rows) };
    },
    lags: async () => {
      const [green, weather] = await Promise.all([table("greenness"), table("weather")]);
      const rows = T.lagRows(green.rows.filter((r) => r.sensor === "Terra"), weather.rows);
      const rain = rows.filter((r) => r.pair === "greenness anomaly after rain anomaly" && Number.isFinite(r.r));
      const best = rain.reduce((a, b) => (a == null || b.r > a.r ? b : a), null);
      return { rows, facts: best ? [`The departure of greenness follows the departure of rain most closely ${best.lag_days} days later (r = ${n3(best.r)}, over ${count(best.pairs)} pairs of periods).`] : [] };
    },
    recovery: async () => {
      const [green, burn] = await Promise.all([table("greenness"), series("mcd64a1")]);
      const burns = burn.rows.map((r) => r[1]).filter(Boolean);
      const rows = T.recoveryRows(green.rows.filter((r) => r.sensor === "Terra"), burns);
      return { rows, facts: [burns.length ? `${burns.length} burns are mapped in the cell: ${burns.join(", ")}.` : "No burn is mapped in the cell in the months read."] };
    },
    terrain: async () => {
      const data = await terrainData();
      const scene = data.terrain.scene;
      const { rows, cell } = T.terrainRows(scene, floorMetres(scene.floor));
      const inner = rows.filter((r) => r.faces !== "edge");
      const decided = inner.filter((r) => r.faces !== "undecided").length;
      const drains = rows.filter((r) => ["north", "east", "south", "west"].includes(r.drain)).length;
      return {
        rows,
        ctx: { cell, engine: data.engine },
        facts: [
          `${count(rows.length)} cells of about ${Math.round(cell.east_m)} m by ${Math.round(cell.north_m)} m.`,
          `Which way a cell faces is decided for ${count(decided)} of ${count(inner.length)} inner cells; for the rest the height bands allow a level cell.`,
          `The terrain extension decides where ${count(drains)} of ${count(rows.length)} cells drain to.`,
        ],
      };
    },
    levels: async () => {
      const data = await terrainData();
      const scene = data.terrain.scene;
      return { rows: T.terrainLevelRows(scene, floorMetres(scene.floor)).rows };
    },
    horizon: async () => {
      const data = await terrainData();
      const scene = data.terrain.scene;
      const level = scene.surface.levels[0];
      const geo = scene.georeference;
      const grid = { rows: level.rows, cols: level.cols, span: 1, west: Number(geo.west) - Number(geo.step_across) / 2, north: Number(geo.north) + Number(geo.step_down) / 2, step_across: Number(geo.step_across), step_down: Number(geo.step_down) };
      const here = cellAt(grid, place.latitude, place.longitude);
      if (here < 0) throw new Error("the place lies outside the window of ground that was read");
      const rows = T.horizonRows(scene, floorMetres(scene.floor), here);
      const highs = rows.map((r) => r.high).filter((v) => v != null);
      const lows = rows.map((r) => r.low).filter((v) => v != null);
      return { rows, facts: [`Over all bearings the horizon lies between ${n3(Math.min(...lows))}° and ${n3(Math.max(...highs))}° above level.`] };
    },
    variogram: async () => {
      const t = await table("terrain");
      return { rows: T.variogramRows(t.rows, t.ctx.cell) };
    },
    soilBands: async () => {
      const [column, cells] = await Promise.allSettled([series("soilgrids"), series("isdasoil")]);
      if (column.status !== "fulfilled" && cells.status !== "fulfilled") throw new Error(`neither soil product could be read (${column.reason?.message}; ${cells.reason?.message})`);
      const rows = T.soilBandRows(column.status === "fulfilled" ? column.value.column : null, cells.status === "fulfilled" ? cells.value : null);
      const facts = [];
      if (column.status !== "fulfilled") facts.push(`SoilGrids could not be read: ${column.reason?.message}.`);
      if (cells.status !== "fulfilled") facts.push(`iSDAsoil could not be read: ${cells.reason?.message}.`);
      return { rows, facts };
    },
    soilOverlap: async () => {
      const { rows: bands } = await table("soilBands");
      const rows = T.soilOverlapRows(bands);
      const share = rows.filter((r) => r.relation === "share values").length;
      return { rows, facts: [`${share} of ${rows.length} pairs of layers share a value. A shared band is narrower than either only if both products are right.`] };
    },
    soilCells: async () => {
      const cells = await series("isdasoil");
      const rows = [];
      for (const p of cells.properties) {
        if (p.why) continue;
        const one = T.soilCellRows(cells, p.id);
        for (const r of one.rows) rows.push({ ...r, property: `${one.label}${one.unit ? ` (${one.unit})` : ""}` });
      }
      const refused = cells.properties.filter((p) => p.why);
      return { rows, facts: refused.map((p) => `${p.label} is not drawn: ${p.why}`) };
    },
    captures: async () => {
      const s = await series("sentinel-2-l2a");
      const rows = T.captureRows(s.captures, s.grid?.cells ?? 1024);
      const off = rows.map((r) => r.repeat_off).filter((v) => v != null);
      const worst = off.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      return { rows, facts: [`${count(rows.length)} captures; ${count(rows.filter((r) => r.read === "read").length)} read.`, off.length ? `Over ${count(off.length)} repeats, a capture came within ${n3(worst)} s of the instant the orbit's ten-day repeat gives.` : null].filter(Boolean) };
    },
    indexMap: async () => {
      const s = await series("sentinel-2-l2a");
      return { rows: T.indexMapRows(s.captures, s.grid).rows };
    },
    cellQuality: async () => {
      const s = await series("sentinel-2-l2a");
      const { rows, captures } = T.cellQualityRows(s.captures, s.grid);
      return { rows, facts: [`Over ${count(captures)} captures read.`] };
    },
    events: async () => {
      const [g1, g2, t1, t2, burn, s2] = await Promise.all([series("mod13q1"), series("myd13q1"), series("mod11a2", { from: SINCE }), series("myd11a2", { from: SINCE }), series("mcd64a1"), series("sentinel-2-l2a")]);
      const dates = (s) => s.rows.map((r) => r[0]);
      const sources = [
        { source: "greenness, Terra", dates: dates(g1) },
        { source: "greenness, Aqua", dates: dates(g2) },
        { source: "surface temperature, Terra", dates: dates(t1) },
        { source: "surface temperature, Aqua", dates: dates(t2) },
        { source: "a burn mapped", dates: burn.rows.map((r) => r[1]).filter(Boolean) },
      ];
      for (const platform of [...new Set(s2.captures.map((c) => c.platform))].sort()) {
        sources.push({ source: `capture, ${platform}`, dates: s2.captures.filter((c) => c.platform === platform).map((c) => c.time.slice(0, 10)) });
      }
      return { rows: T.eventRows(sources) };
    },
    supports: async () => ({ rows: T.supportRows(DATASETS) }),
    air: async () => {
      const [engine, f] = await Promise.all([gdw(), forecast()]);
      const rows = T.airRows(f, engine, { hours: 168 });
      const refused = rows.filter((r) => r.status === "refused");
      const which = [...new Set(refused.map((r) => r.quantity))];
      const unasked = [...new Set(rows.filter((r) => r.status === "not asked").map((r) => r.quantity))];
      return {
        rows,
        ctx: { manifest: engine.describe(), build: GDW_BUILD },
        facts: [
          `${f.source.model_label}, ${f.source.members} members; 168 hours from ${f.hours[0]?.time}.`,
          refused.length ? `The weather engine refused ${count(refused.length)} of ${count(rows.length)}: ${which.join(", ")}. Its sentence is in each record.` : "The weather engine refused none.",
          unasked.length ? `Not asked, for want of an input: ${unasked.join(", ")}.` : null,
          `Stated by the page so that a tool can be asked: ${Object.entries(T.AIR_STATED).map(([k, s]) => `${k} (${s.why})`).join("; ")}.`,
        ].filter(Boolean),
      };
    },
    airNow: async () => {
      const a = await table("air");
      const first = a.rows[0]?.time;
      return { rows: a.rows.filter((r) => r.time === first), ctx: a.ctx, facts: [`The hour ${first}.`] };
    },
    tools: async () => {
      const a = await table("air");
      const manifest = a.ctx.manifest;
      const held = [...new Set(a.rows.filter((r) => r.status === "band").map((r) => r.quantity))];
      const rows = T.toolEdges(manifest, held);
      const tools = new Map(rows.map((r) => [r.tool, r.state]));
      const can = [...tools.values()].filter((s) => s === "can be asked").length;
      return { rows, ctx: a.ctx, facts: [`${can} of ${tools.size} tools can be asked with the bands held; the rest wait for an input.`] };
    },
    tracks: async () => {
      const from = new Date(`${today}T00:00:00Z`).toISOString();
      const to = new Date(Date.parse(from) + 86400000).toISOString();
      const one = (ids) => ask(`/api/orbit/tracks?ids=${ids}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&step=30&at=${at}`);
      const got = await Promise.allSettled([one("sentinel-2a,sentinel-2b,sentinel-2c"), one("terra,aqua")]);
      const tracks = got.flatMap((g) => (g.status === "fulfilled" ? g.value.tracks : []));
      const failed = got.flatMap((g) => (g.status === "fulfilled" ? g.value.failed.map((f) => `${f.id}: ${f.reason}`) : [g.reason?.message]));
      if (!tracks.length) throw new Error(`no track could be computed (${failed.join("; ")})`);
      let horizonAt = null;
      try {
        const h = (await table("horizon")).rows;
        horizonAt = (bearing) => h[Math.round((((bearing % 360) + 360) % 360) / (360 / h.length)) % h.length];
      } catch {
        // No ground was read: the level horizon is all there is to hold a satellite to.
      }
      const rows = T.trackRows(tracks, place, horizonAt);
      const diff = rows.map((r) => r.elevation_difference).filter((v) => v != null);
      const worst = diff.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      return {
        rows,
        facts: [
          `${tracks.map((t) => t.label).join(", ")}; one sample every 30 seconds through ${today} (UTC).`,
          diff.length ? `The page's height above the horizon is within ${n3(worst)}° of the engine's over ${count(diff.length)} samples.` : null,
          failed.length ? `Not computed: ${failed.join("; ")}.` : null,
        ].filter(Boolean),
      };
    },
    passes: async () => {
      const t = await table("tracks");
      return { rows: T.passRows(t.rows), facts: t.facts.slice(0, 1) };
    },
    rests: async () => {
      const all = await extensions();
      return { rows: all.flatMap((x) => x.edges) };
    },
    slots: async () => {
      const all = await extensions();
      const rows = all.flatMap((x) => T.slotRows(x.reason, x.extension, x.depth, x.sources, isSensor));
      const open = rows.filter((r) => r.state === "open").length;
      return { rows, facts: [`${rows.length} slots in ${all.length} reasons; ${open} open.`] };
    },
    ancestry: async () => {
      const all = await extensions();
      const facts = all.map((x) => {
        const among = x.reason.goal?.among ?? [];
        const paths = among.map((slot) => (x.sources.get(slot) ?? []).filter(isSensor));
        return `“${x.reason.label}”: ${among.length} estimate${among.length === 1 ? "" : "s"} of the goal, ${independent(paths)} independent by instrument.`;
      });
      return { rows: all.flatMap((x) => T.ancestryRows(x.reason, x.extension, x.sources, isSensor)), facts };
    },
    shared: async () => {
      const all = await extensions();
      return { rows: all.flatMap((x) => T.sharedRows(x.reason, x.extension, x.sources, isSensor)) };
    },
    distribution: async () => {
      const [green, weather, pairs] = await Promise.all([table("greenness"), table("weather"), table("pairs")]);
      const sets = {
        "greenness (Terra)": green.rows.filter((r) => r.sensor === "Terra").map((r) => r.greenness),
        "mean air temperature of the day (°C)": weather.rows.map((r) => r.temperature),
        "rain of days with rain (mm)": weather.rows.filter((r) => r.rain > 0).map((r) => r.rain),
        "Terra less Aqua": pairs.rows.map((r) => r.difference),
      };
      const rows = [];
      for (const [name, values] of Object.entries(sets)) ecdf(values).rows.forEach((r, i) => rows.push({ record: `${name}|${i}`, series: name, value: r.value, share: T.round(r.share, 5) }));
      return { rows };
    },
    qq: async () => {
      const [green, weather, pairs] = await Promise.all([table("greenness"), table("weather"), table("pairs")]);
      const sets = {
        "greenness anomaly (Terra)": green.rows.filter((r) => r.sensor === "Terra").map((r) => r.anomaly),
        "temperature less the usual (°C)": weather.rows.map((r) => r.anomaly),
        "Terra less Aqua": pairs.rows.map((r) => r.difference),
      };
      const rows = [];
      for (const [name, values] of Object.entries(sets)) qqNormal(values).rows.forEach((r, i) => rows.push({ record: `${name}|${i}`, series: name, expected: T.round(r.expected, 5), observed: r.observed }));
      return { rows };
    },
    correlations: async () => {
      const { rows: w } = await table("weather");
      const col = (f) => w.map((r) => r[f]);
      return { rows: T.correlationRows({ "mean temperature": col("temperature"), "highest temperature": col("tmax"), "lowest temperature": col("tmin"), "daily range": col("range"), rain: col("rain"), "reference evapotranspiration": col("et0") }, pearson) };
    },
    spectrum: async () => {
      const [soil, weather] = await Promise.all([table("soil"), table("weather")]);
      const whole = (values) => (values.length && values.every((v) => typeof v === "number" && Number.isFinite(v)) ? values : null);
      const top = soil.rows.filter((r) => r.top === 0);
      const sets = {
        "soil temperature, 0–7 cm": whole(top.map((r) => r.temperature)),
        "soil water content, 0–7 cm": whole(top.map((r) => r.moisture)),
        "mean air temperature of the day": whole(weather.rows.map((r) => r.temperature)),
        "rain of the day": whole(weather.rows.map((r) => r.rain)),
      };
      const rows = [];
      const facts = [];
      for (const [name, values] of Object.entries(sets)) {
        if (!values) {
          facts.push(`${name} has a day missing and is not transformed.`);
          continue;
        }
        const mine = T.spectrumRows(values, name);
        const peak = mine.reduce((a, b) => (b.power > a.power ? b : a));
        facts.push(`${name}: most variance at ${n3(peak.period)} days (${pct(peak.share)} of what the first ${mine.length} terms hold).`);
        rows.push(...mine);
      }
      return { rows, facts };
    },
    sounding: async () => {
      const got = await fetchSounding(place, { model: "gfs_seamless", days: 3 });
      if (!got.ok) throw new Error(`the weather model's pressure levels did not answer (${got.reason})`);
      const profiles = got.sounding;
      const rows = soundingRows(profiles, {});
      const below = [...new Set(rows.filter((r) => r.below_ground).map((r) => r.pressure))].sort((a, b) => b - a);
      return {
        rows,
        ctx: { profiles, source: profiles.source },
        facts: [
          `${profiles.source.model_label ?? profiles.source.model}: ${profiles.hours.length} hours from ${profiles.source.first}, ${profiles.source.levels.length} pressure levels. It is a weather model, not a balloon.`,
          `The model puts the ground at ${profiles.source.elevation_m} m. ${below.length ? `Levels that lie below it in some hour: ${below.join(", ")} hPa; they are left out of the diagrams.` : "No level lies below it."}`,
        ],
      };
    },
    indices: async () => {
      const [t, engine] = await Promise.all([table("sounding"), gdw()]);
      const profiles = t.ctx.profiles;
      // Every sixth hour: the engine lifts a parcel through the whole column for each.
      const hours = profiles.hours.map((_, i) => i).filter((i) => i % 6 === 0);
      const rows = indicesRows(profiles, engine, { hours });
      const refused = rows.filter((r) => r.status !== "band");
      return { rows, ctx: { source: profiles.source, build: GDW_BUILD }, facts: [`${hours.length} hours, six apart. ${refused.length ? `The weather engine gave no band for ${refused.length} of ${rows.length}; its sentence is in each record.` : "The weather engine answered every one with a band."}`] };
    },
    hours: async () => {
      const got = await fetchSurface(place, {});
      if (!got.ok) throw new Error(`the weather model's hourly values did not answer (${got.reason})`);
      const { rows, source } = got.surface;
      const calm = rows.filter((r) => r.speed_class === "calm").length;
      return { rows, ctx: { source }, facts: [`${count(rows.length)} hours (${count(source.past)} past, ${count(source.forecast)} forecast), from ${source.first} to ${source.last}. A weather model, not a station.`, `${count(calm)} hours were calm (under 0.5 m/s) and have no direction.`] };
    },
    occurrences: async () => {
      const got = await series("gbif-occurrences");
      const rows = got.records.map((r) => ({ ...r, record: `gbif|${r.key}`, month_name: r.month ? T.MONTH_DOMAIN[r.month - 1] : null, in_year: r.year ? String(r.year) : null }));
      return { rows, ctx: { facets: got.facets, box: got.box, total: got.total, sampled: got.sampled, bias: got.bias }, facts: [`${count(got.total)} records in a box of ${got.box.height_km} km by ${got.box.width_km} km around the place.`, got.bias, `Drawn record by record: ${got.sampled.how}. Counts by year, month, kind and class are of the whole box.`] };
    },
    change: async () => {
      const from = new Date(Date.parse(`${today}T00:00:00Z`) - 420 * 86400000).toISOString().slice(0, 10);
      const list = await ask(`/api/change/captures?at=${at}&from=${from}&to=${today}`);
      // The pair the Changes page opens on: the newest clear capture, and the clear one nearest a year before.
      const clear = list.captures.filter((c) => c.cloud_cover != null && c.cloud_cover < 5);
      if (clear.length < 2) throw new Error(`two captures with under 5% cloud on the tile in the last 420 days; there are ${clear.length}`);
      const b = clear[clear.length - 1];
      const want = Date.parse(b.time) - 365 * 86400000;
      const a = clear.slice(0, -1).reduce((best, c) => (Math.abs(Date.parse(c.time) - want) < Math.abs(Date.parse(best.time) - want) ? c : best));
      const data = await ask(`/api/change/compare?at=${at}&a=${a.id}&b=${b.id}&from=${from}&to=${today}&mode=bands&tau=calibrated&gain=window`);
      const rows = T.changeRows(data);
      const r = data.result;
      return {
        rows,
        ctx: { levels: r.levels, before: data.before, after: data.after, k: r.k, tests: r.n_tests, total: r.blocks_total, pixel_m: data.pixel_m, side: data.side },
        facts: [
          `${data.before.time.slice(0, 10)} (${data.before.platform}) against ${data.after.time.slice(0, 10)} (${data.after.platform}), over a window of ${T.round((data.side * data.pixel_m) / 1000, 2)} km.`,
          `${count(r.blocks_total)} blocks are certified as changed over ${count(r.n_tests)} tests; a block is certified beyond ${n3(r.k)} standard deviations, so that about ${n3(r.eps)} false one is expected in all.`,
          rows.length < r.blocks_total ? `The ${count(rows.length)} strongest are drawn one by one.` : null,
        ].filter(Boolean),
      };
    },
    check: async () => {
      const [engine, decisions] = await Promise.all([gdw(), dcs()]);
      const found = reasonsFor({ profile: { place } }).find(({ reason }) => reason.id === "vegetation-ahead");
      if (!found) throw new Error("the reason “vegetation ahead” does not apply to this profile");
      const { reason } = found;
      const params = paramsOf(reason);
      const extension = assemble(reason, { place, asOf: today, params, gdw: engine });
      const got = await readAll(extension, read);
      const a = answer(reason, extension, got, today, params, decisions);
      const checked = checkOf(reason, extension, got, a.slots, params, decisions);
      if (!checked?.rows?.length) throw new Error("no past forecast could be made: the reason's readings or the decisions engine are missing");
      const labels = Object.fromEntries(reason.slots.filter((s) => s.role === "estimated").map((s) => [s.slot, s.class]));
      const records = new Map(checked.rows.map((r) => [`${r.slot}|${r.as_of}`, r.records]));
      const rows = checkRows(checked, labels).map((r) => ({ ...r, record: r.forecast, middle: T.round((r.low + r.high) / 2), off: T.round(r.actual - (r.low + r.high) / 2), records: records.get(r.forecast) ?? null }));
      const facts = [];
      for (const label of [...new Set(rows.map((r) => r.class))]) {
        const mine = rows.filter((r) => r.class === label);
        const c = coverage(mine);
        const e = errors(mine.map((r) => [r.middle, r.actual]));
        facts.push(`From ${label}: ${count(c.within)} of ${count(c.n)} bands held (${pct(c.share)}); the reason allows ${pct(params.alpha)} to miss. Middle of the band less the reading: mean ${n3(e.bias)}, root mean square ${n3(e.rmse)}.`);
      }
      return { rows, facts };
    },
  };

  return { table, has: (id) => Boolean(LOAD[id]) };
}
