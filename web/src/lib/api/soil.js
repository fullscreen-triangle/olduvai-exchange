/**
 * Readers: soil at a place, from two public maps.
 *
 * - **iSDAsoil** (`readSoilCells`): one cloud-optimised GeoTIFF for all of Africa per
 *   property, tens of gigabytes each. Only the tiles that hold the window around the place
 *   are fetched, by byte range; the storage is told which bytes and never a coordinate. Each
 *   property's own record is fetched too, for the rule that turns a stored number into a
 *   value. The window is summed into the terrain's cells (`lib/soil/soil.js`).
 * - **SoilGrids** (`readSoilColumn`): one request for one point, answered with six depths of
 *   each property. The service is told the place.
 *
 * Both maps are finished works, not series: what is read is kept for good
 * (`OLDUVAI_SOURCE_CACHE`).
 *
 * ⚠️ Neither is a measurement of the ground at the place; see `lib/soil/soil.js`.
 */

import { fromUrl } from "geotiff";

import { readTerrain } from "./gdt.js";
import { keep, kept, where } from "./sources.js";
import { LEVEL, boundsOf, cellAt, gridOf } from "../s2/cells.js";
import { PROPERTIES, bandOf, columnOf, impossible, medianOf, packFloats, sumSoil, toMercator, transformOf, unpackFloats } from "../soil/soil.js";

export const ISDA = "https://isdasoil.s3.amazonaws.com/soil_data/";
export const SOILGRIDS = "https://rest.isric.org/soilgrids/v2.0/properties/query";
export const COLUMN_PROPERTIES = Object.freeze(["phh2o", "clay", "sand", "silt", "cfvo", "soc", "nitrogen", "bdod", "cec"]);
const DEPTHS = ["0-5cm", "5-15cm", "15-30cm", "30-60cm", "60-100cm", "100-200cm"];
const TIMEOUT_MS = 60000;

async function getJson(url, timeoutMs = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { accept: "application/json" }, signal: controller.signal });
    if (!r.ok) return { ok: false, reason: `HTTP ${r.status}` };
    return { ok: true, body: await r.json() };
  } catch (e) {
    return { ok: false, reason: e?.name === "AbortError" ? "timed out" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/** One property of iSDAsoil over the grid: `{id, label, unit, rule, depths}` or `{id, label, why}`. */
async function readProperty(def, grid) {
  const record = await getJson(`${ISDA}${def.id}/${def.id}.json`);
  if (!record.ok) return { id: def.id, label: def.label, why: `its record could not be fetched (${record.reason})` };
  const rule = record.body["back-transformation"];
  const back = transformOf(rule);
  if (!back) return { id: def.id, label: def.label, why: `its record gives a rule this reader does not know: ${String(rule).slice(0, 60)}` };
  const href = record.body.assets?.image?.href;
  const bands = (record.body.assets?.image?.["eo:bands"] ?? []).map((b) => bandOf(b.name));
  if (typeof href !== "string" || !href.startsWith(ISDA)) return { id: def.id, label: def.label, why: "its file is not on the storage this reader fetches from" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const image = await (await fromUrl(href, {}, controller.signal)).getImage();
    const [ox, oy] = image.getOrigin();
    const size = image.getResolution()[0];
    const b = boundsOf(grid);
    const nw = toMercator(b.north, b.west);
    const se = toMercator(b.south, b.east);
    const window = {
      x0: Math.floor((nw.x - ox) / size),
      y0: Math.floor((oy - nw.y) / size),
    };
    const x1 = Math.ceil((se.x - ox) / size);
    const y1 = Math.ceil((oy - se.y) / size);
    if (window.x0 < 0 || window.y0 < 0 || x1 > image.getWidth() || y1 > image.getHeight()) {
      return { id: def.id, label: def.label, why: "the window around the place does not lie inside the map" };
    }
    window.width = x1 - window.x0;
    window.height = y1 - window.y0;
    const rasters = await image.readRasters({ window: [window.x0, window.y0, x1, y1], signal: controller.signal });
    const nodata = image.getGDALNoData();
    const depths = [];
    bands.forEach((band, at) => {
      if (!band || band.kind !== "mean") return;
      const sd = bands.findIndex((x) => x && x.kind === "stdev" && x.top === band.top && x.bottom === band.bottom);
      const sum = sumSoil(grid, { origin_x: ox, origin_y: oy, size }, window, { mean: rasters[at], stdev: sd >= 0 ? rasters[sd] : null, back, nodata });
      depths.push({ top: band.top, bottom: band.bottom, read: sum.read, value: packFloats(sum.value), low: packFloats(sum.low), high: packFloats(sum.high) });
    });
    return { id: def.id, label: def.label, digits: def.digits, unit: String(record.body.unit ?? ""), rule: rule == null ? null : String(rule), pixel_m: size, depths };
  } catch (e) {
    return { id: def.id, label: def.label, why: controller.signal.aborted ? "its file timed out" : `its file could not be read (${String(e?.message ?? e).slice(0, 80)})` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * iSDAsoil over the terrain's cells of a place: `{ok, grid, place_cell, properties, kept}`.
 * A property that could not be read is in the list with `why`, and the record is then not
 * kept, so the next request tries again.
 */
export async function readSoilCells(place) {
  const key = `isdasoil-l${LEVEL}-${where(place.latitude, place.longitude)}`;
  const had = await kept(key, null);
  if (had) return { ok: true, ...had, kept: true };
  const ground = await readTerrain(place);
  if (!ground.ok) return { ok: false, blockedBy: ground.blockedBy, reason: `the terrain record of the place, whose cells the soil maps are summed into: ${ground.reason}` };
  const grid = gridOf(ground.terrain.scene, LEVEL);
  const properties = [];
  // Three at a time: each is a few range requests against one large file.
  for (let i = 0; i < PROPERTIES.length; i += 3) {
    properties.push(...(await Promise.all(PROPERTIES.slice(i, i + 3).map((def) => readProperty(def, grid)))));
  }
  if (properties.every((p) => p.why)) return { ok: false, blockedBy: "upstream-unreachable", reason: properties[0].why };
  // Hold what the records' rules gave to what a soil can be (`lib/soil/soil.js:impossible`).
  const top = (id) => {
    const p = properties.find((x) => x.id === id && !x.why);
    const d = p?.depths.find((x) => x.top === 0);
    return p && d ? { p, median: medianOf(unpackFloats(d.value)) } : null;
  };
  const n = top("nitrogen_total");
  const c = top("carbon_organic");
  let refused = false;
  if (n && c && n.p.unit === c.p.unit) {
    const why = impossible({ nitrogen: n.median, carbon: c.median, unit: n.p.unit, rule: n.p.rule });
    if (why) {
      properties[properties.indexOf(n.p)] = { id: n.p.id, label: n.p.label, why, refused: true };
      refused = true;
    }
  }
  const value = { grid, place_cell: cellAt(grid, place.latitude, place.longitude), properties, read_at: new Date().toISOString() };
  // A property refused for what it says is a finished answer; one that could not be fetched is not.
  if (properties.every((p) => !p.why || p.refused)) await keep(key, value);
  return { ok: true, ...value, refused, kept: false };
}

const GROUPS = Object.freeze([
  ["phh2o", "clay", "sand"],
  ["silt", "cfvo", "soc"],
  ["nitrogen", "bdod", "cec"],
]);
const asking = new Map();
const failed = new Map();
const RETRY_AFTER_MS = 5 * 60 * 1000;

function askGroup(place, index) {
  const key = `soilgrids-${where(place.latitude, place.longitude)}-${index}`;
  if (asking.has(key)) return asking.get(key);
  const q = [
    `lon=${place.longitude}`,
    `lat=${place.latitude}`,
    ...GROUPS[index].map((p) => `property=${p}`),
    ...DEPTHS.map((d) => `depth=${d}`),
    ...["Q0.05", "Q0.5", "Q0.95", "mean"].map((v) => `value=${v}`),
  ].join("&");
  const job = (async () => {
    const got = await getJson(`${SOILGRIDS}?${q}`, 110000);
    if (!got.ok) {
      failed.set(key, { at: Date.now(), reason: got.reason });
      return null;
    }
    try {
      const at = got.body.geometry?.coordinates;
      const value = { column: columnOf(got.body), at: Array.isArray(at) ? { longitude: at[0], latitude: at[1] } : null };
      await keep(key, value);
      failed.delete(key);
      return value;
    } catch (e) {
      failed.set(key, { at: Date.now(), reason: String(e.message ?? e) });
      return null;
    }
  })().finally(() => asking.delete(key));
  asking.set(key, job);
  return job;
}

/**
 * The SoilGrids column at a place: `{ok, column, parts, pending, failed, at, kept}`.
 *
 * ⚠️ The service takes half a minute and more to answer for three properties, and gives up
 * on nine. So the column is asked for in three parts, one after another, **in the
 * background**: this returns at once with the parts already kept, how many are still being
 * read (`pending`) and the reason of any that failed (`failed`, tried again after five
 * minutes). `wait: true` waits for all of them, for warming the kept copy.
 */
export async function readSoilColumn(place, { wait = false } = {}) {
  const column = [];
  let at = null;
  let pending = 0;
  let allKept = true;
  const reasons = [];
  const start = [];
  for (let i = 0; i < GROUPS.length; i += 1) {
    const key = `soilgrids-${where(place.latitude, place.longitude)}-${i}`;
    const had = await kept(key, null);
    if (had) {
      column.push(...had.column);
      at ??= had.at;
      continue;
    }
    allKept = false;
    const f = failed.get(key);
    if (f && Date.now() - f.at < RETRY_AFTER_MS && !wait) {
      reasons.push(f.reason);
      continue;
    }
    pending += 1;
    start.push(i);
  }
  // One part at a time: the service asks for no more than five calls a minute.
  const run = (async () => {
    const got = [];
    for (const i of start) got.push(await askGroup(place, i));
    return got;
  })();
  if (wait) {
    for (const value of await run) {
      if (value) {
        column.push(...value.column);
        at ??= value.at;
        pending -= 1;
      }
    }
    for (const i of start) {
      const f = failed.get(`soilgrids-${where(place.latitude, place.longitude)}-${i}`);
      if (f) reasons.push(f.reason);
    }
    pending = 0;
  } else run.catch(() => {});
  return { ok: true, column, parts: GROUPS.length, pending, failed: reasons, at, kept: allKept };
}
