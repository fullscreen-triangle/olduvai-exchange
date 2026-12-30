/**
 * Reader: Sentinel-2 captures of a place, summed into the terrain's cells.
 *
 * # What is asked of whom
 *
 * - **The catalogue of captures** (Element 84's Earth Search, a public index of the
 *   Sentinel-2 archive on Amazon's open-data storage) is asked which captures hold the
 *   place between two days. It is told the place and the days, and nothing else. It answers
 *   with each capture's instant, satellite, sun angle and the addresses of its files.
 * - **The files** are cloud-optimised GeoTIFFs of 110 km tiles, some 200 MB a band. Only the
 *   few hundred kilobytes that hold the window around the place are fetched, by byte range.
 *   The storage is told which bytes, never a coordinate.
 *
 * # ⭐ What a capture becomes
 *
 * Three windows are read: red, near-infrared, and the scene's classification. They are
 * summed into the cells of the terrain record of the same place (`lib/s2/cells.js`), so a
 * capture is one number a cell on the ground the exchange already holds, and no number for
 * a cell with cloud over any part of it.
 *
 * # ⭐ A capture is kept for good
 *
 * A capture of 2023 does not change, so each is read once and kept
 * (`OLDUVAI_SOURCE_CACHE`). The list of captures for a finished stretch of days is kept for
 * good too; for a stretch that reaches the last thirty days it is kept three hours, since
 * new captures are still being added to it.
 *
 * ⚠️ Since `FIRST_DAY` only. The archive was reprocessed on 25 January 2022 with a changed
 * zero point for reflectance, and captures either side of that day are not one series
 * without a correction this reader does not make.
 *
 * ⚠️ File addresses come from the catalogue's answer, which is data from outside. A file is
 * fetched only from the one storage host named in `FILES`; any other address is refused.
 */

import { fromUrl } from "geotiff";

import { readTerrain } from "./gdt.js";
import { keep, kept, where } from "./sources.js";
import { toUtm, zoneOf } from "../geo/utm.js";
import { LEVEL, boundsOf, gridOf, pack, pixelCells, sumCapture } from "../s2/cells.js";

export const SEARCH = "https://earth-search.aws.element84.com/v1/search";
export const FILES = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/";
export const FIRST_DAY = "2022-02-01";
export const MAX_DAYS = 100;

const THREE_HOURS_MS = 3 * 3600 * 1000;
const SCENE_TIMEOUT_MS = 60000;
const SCENES_AT_ONCE = 4;

const day = (date) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000);

/**
 * The captures in a catalogue answer, as this reader keeps them. Pure: no network.
 *
 * One tile is kept (`tile`, or the one most captures are on): a place near a tile's edge is
 * on two, and the same capture would otherwise be counted twice. A capture reprocessed
 * under a second id is kept once, the later id.
 */
export function capturesOf(body, tile = null) {
  if (!body || !Array.isArray(body.features)) throw new Error("the catalogue answered in a shape this reader does not know");
  const all = [];
  for (const f of body.features) {
    const p = f.properties ?? {};
    const a = f.assets ?? {};
    const epsg = p["proj:epsg"] ?? Number(String(p["proj:code"] ?? "").replace("EPSG:", ""));
    const band = a.red?.["raster:bands"]?.[0] ?? {};
    if (!p.datetime || !a.red?.href || !a.nir?.href || !a.scl?.href || !zoneOf(epsg)) continue;
    all.push({
      id: String(f.id),
      time: p.datetime,
      platform: p.platform ?? null,
      tile: p["grid:code"] ?? null,
      epsg,
      cloud_cover: typeof p["eo:cloud_cover"] === "number" ? Math.round(p["eo:cloud_cover"] * 10) / 10 : null,
      sun_elevation: typeof p["view:sun_elevation"] === "number" ? Math.round(p["view:sun_elevation"] * 100) / 100 : null,
      sun_azimuth: typeof p["view:sun_azimuth"] === "number" ? Math.round(p["view:sun_azimuth"] * 100) / 100 : null,
      scale: typeof band.scale === "number" ? band.scale : 0.0001,
      // ⚠️ The catalogue lists an offset of -0.1 on every band of these captures and, beside
      // it, says the offset is already taken out of the stored numbers
      // (`earthsearch:boa_offset_applied`). Both were found true of the files on 2026-12-29:
      // a dry-season capture's blue band has a median stored number of 597, which the listed
      // offset would turn into a reflectance of -0.04. So the flag is followed, and the
      // listed offset is used only where the flag does not say it was applied.
      offset: p["earthsearch:boa_offset_applied"] === true ? 0 : typeof band.offset === "number" ? band.offset : 0,
      red: a.red.href,
      nir: a.nir.href,
      scl: a.scl.href,
      // The other two 10 m bands, for the change test's true colour and its four-band test
      // (`lib/api/change.js`). The greenness reader does not read them.
      blue: a.blue?.href ?? null,
      green: a.green?.href ?? null,
    });
  }
  const count = new Map();
  for (const c of all) count.set(c.tile, (count.get(c.tile) ?? 0) + 1);
  const chosen = tile ?? [...count.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
  const bySecond = new Map();
  for (const c of all.filter((x) => x.tile === chosen).sort((x, y) => (x.id < y.id ? -1 : 1))) bySecond.set(c.time.slice(0, 19), c);
  return { tile: chosen, captures: [...bySecond.values()].sort((x, y) => (x.time < y.time ? -1 : 1)) };
}

async function postJson(url, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/geo+json" }, body: JSON.stringify(body), signal: controller.signal });
    if (!r.ok) return { ok: false, reason: `HTTP ${r.status}` };
    return { ok: true, body: await r.json() };
  } catch (e) {
    return { ok: false, reason: e?.name === "AbortError" ? "timed out" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/** The captures of a place between two days: `{ok, tile, captures, kept}`. */
export async function listCaptures({ latitude, longitude }, from, to, now = new Date()) {
  // ⚠️ "v2" since the blue and green bands were kept: a list kept before then lacks them.
  const key = `s2-items-v2-${where(latitude, longitude)}-${from}-${to}`;
  const finished = day(to) < Math.floor(now.getTime() / 86400000) - 30;
  const had = await kept(key, finished ? null : THREE_HOURS_MS);
  if (had) return { ok: true, ...had, kept: true };
  const features = [];
  let body = {
    collections: ["sentinel-2-l2a"],
    intersects: { type: "Point", coordinates: [longitude, latitude] },
    datetime: `${from}T00:00:00Z/${to}T23:59:59Z`,
    limit: 100,
  };
  for (let page = 0; page < 5 && body; page += 1) {
    const got = await postJson(SEARCH, body);
    if (!got.ok) return got;
    if (!Array.isArray(got.body?.features)) return { ok: false, reason: "the catalogue answered in a shape this reader does not know" };
    features.push(...got.body.features);
    const next = (got.body.links ?? []).find((l) => l.rel === "next");
    body = next?.body && got.body.features.length ? { ...body, ...next.body } : null;
  }
  let value;
  try {
    value = capturesOf({ features });
  } catch (e) {
    return { ok: false, reason: String(e.message ?? e) };
  }
  await keep(key, value);
  return { ok: true, ...value, kept: false };
}

const mapping = new Map();

/** Read one capture's windows and sum them into the grid. Throws with a sentence on failure. */
async function readOne(capture, grid, placeKey) {
  for (const href of [capture.red, capture.nir, capture.scl]) {
    if (!href.startsWith(FILES)) throw new Error("its files are not on the storage this reader fetches from");
  }
  const zone = zoneOf(capture.epsg);
  const b = boundsOf(grid);
  const corners = [
    toUtm(b.north, b.west, zone),
    toUtm(b.north, b.east, zone),
    toUtm(b.south, b.west, zone),
    toUtm(b.south, b.east, zone),
  ];
  const minE = Math.min(...corners.map((c) => c.easting));
  const maxE = Math.max(...corners.map((c) => c.easting));
  const minN = Math.min(...corners.map((c) => c.northing));
  const maxN = Math.max(...corners.map((c) => c.northing));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCENE_TIMEOUT_MS);
  try {
    const open = async (href) => (await fromUrl(href, {}, controller.signal)).getImage();
    const sclImage = await open(capture.scl);
    const [ox, oy] = sclImage.getOrigin();
    const size = 10;
    // Even pixel bounds, so the 20 m classification window covers the same ground exactly.
    const x0 = Math.floor((minE - ox) / size) & ~1;
    const y0 = Math.floor((oy - maxN) / size) & ~1;
    const x1 = (Math.ceil((maxE - ox) / size) + 1) & ~1;
    const y1 = (Math.ceil((oy - minN) / size) + 1) & ~1;
    if (x0 < 0 || y0 < 0 || x1 / 2 > sclImage.getWidth() || y1 / 2 > sclImage.getHeight()) {
      throw new Error("the window around the place does not lie inside this capture's tile");
    }
    const width = x1 - x0;
    const height = y1 - y0;
    const scl = (await sclImage.readRasters({ window: [x0 / 2, y0 / 2, x1 / 2, y1 / 2], signal: controller.signal }))[0];
    let anyClear = false;
    for (let i = 0; i < scl.length && !anyClear; i += 1) anyClear = scl[i] >= 4 && scl[i] <= 7;
    if (!anyClear) return { cells: null, read: 0, unclear: grid.cells, empty: 0 };

    const [redImage, nirImage] = await Promise.all([open(capture.red), open(capture.nir)]);
    const [redOx, redOy] = redImage.getOrigin();
    if (redOx !== ox || redOy !== oy) throw new Error("its bands do not share one corner");
    const [red, nir] = await Promise.all([
      redImage.readRasters({ window: [x0, y0, x1, y1], signal: controller.signal }),
      nirImage.readRasters({ window: [x0, y0, x1, y1], signal: controller.signal }),
    ]);
    const mapKey = `${placeKey}|${capture.epsg}|${ox}|${oy}|${x0}|${y0}|${width}|${height}`;
    if (!mapping.has(mapKey)) mapping.set(mapKey, pixelCells(grid, zone, { origin_e: ox, origin_n: oy, size }, { x0, y0, width, height }));
    const sum = sumCapture(grid, mapping.get(mapKey), {
      red: red[0],
      nir: nir[0],
      scl,
      width,
      height,
      sclWidth: width / 2,
      scale: capture.scale,
      offset: capture.offset,
    });
    return { cells: sum.read ? pack(sum.ndvi) : null, read: sum.read, unclear: sum.unclear, empty: sum.empty };
  } catch (e) {
    if (e?.name === "AbortError" || controller.signal.aborted) throw new Error("timed out");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function pooled(jobs, width) {
  const out = new Array(jobs.length);
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const i = next;
      next += 1;
      out[i] = await jobs[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, worker));
  return out;
}

/**
 * The captures of a place between two days, each summed into the terrain's cells.
 *
 * `{ok: true, grid, tile, captures, kept, failed}` where a capture is `{id, time, platform,
 * sun_elevation, sun_azimuth, cloud_cover, read, unclear, cells}`; `cells` is the packed
 * index (`lib/s2/cells.js:pack`) or `null` when no cell was clear. A capture that could not
 * be fetched has `why` and is not kept, so the next request tries it again; `failed` counts
 * them. `{ok: false, blockedBy?, reason}` when the terrain record or the catalogue is not to
 * be had.
 */
export async function readCaptures(place, from, to) {
  const ground = await readTerrain(place);
  if (!ground.ok) return { ok: false, blockedBy: ground.blockedBy, reason: `the terrain record of the place, whose cells a capture is summed into: ${ground.reason}` };
  const grid = gridOf(ground.terrain.scene, LEVEL);
  const listed = await listCaptures(place, from, to);
  if (!listed.ok) return { ok: false, blockedBy: "upstream-unreachable", reason: listed.reason };

  const placeKey = where(place.latitude, place.longitude);
  let allKept = listed.kept;
  let failed = 0;
  const captures = await pooled(
    listed.captures.map((c) => async () => {
      const head = { id: c.id, time: c.time, platform: c.platform, sun_elevation: c.sun_elevation, sun_azimuth: c.sun_azimuth, cloud_cover: c.cloud_cover };
      const key = `s2-l${LEVEL}-${placeKey}-${c.id}`;
      const had = await kept(key, null);
      if (had) return { ...head, ...had };
      allKept = false;
      try {
        const value = await readOne(c, grid, placeKey);
        await keep(key, value);
        return { ...head, ...value };
      } catch (e) {
        failed += 1;
        return { ...head, cells: null, read: 0, unclear: 0, why: String(e?.message ?? e).slice(0, 160) };
      }
    }),
    SCENES_AT_ONCE
  );
  return { ok: true, grid, tile: listed.tile, captures, kept: allKept, failed };
}
