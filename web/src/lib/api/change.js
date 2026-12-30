/**
 * Reader: two Sentinel-2 captures of the profile's ground, read pixel by pixel and compared.
 *
 * # What is asked of whom
 *
 * The same two services as the greenness reader (`sentinel2.js`), told the same things:
 * the catalogue is told the place and the days; the file storage is told which bytes. For
 * each capture five windows are read by byte range: the four 10 m bands (blue, green, red,
 * near-infrared) and the 20 m classification, `SIDE` pixels on a side around the place.
 *
 * # ⭐ A comparison is kept, a window is not
 *
 * A window is some 1.5 MB of numbers a capture, and the comparison drawn from two of them is
 * a few hundred kilobytes. Captures of the past do not change, so the comparison of two named
 * captures under named settings is kept for good (`OLDUVAI_SOURCE_CACHE`); the windows are
 * read, used and dropped.
 *
 * ⚠️ Two captures are compared only on one tile of the grid: a capture of the next tile is
 * the same ground on other pixels, and the test assumes one pixel grid up to the declared
 * shift.
 */

import { fromUrl } from "geotiff";

import { CALIBRATION } from "../change/calibration.js";
import { BANDS, SIDE, compareBands, compareGrowth, greenness, offsetConflict, picture, reflectanceOf, windowAt } from "../change/compare.js";
import { fromUtm, toUtm, zoneOf } from "../geo/utm.js";
import { centroid, maskGrid, problems } from "../regions/helicopter/index.js";
import { FILES, FIRST_DAY, listCaptures } from "./sentinel2.js";
import { keep, kept, where } from "./sources.js";

const WINDOW_TIMEOUT_MS = 90000;

/** A short hash of a text (FNV-1a, 32 bits), for a cache key. */
const fnv = (text) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
};

/** The captures listed for the place between two days, newest last, with what a page needs to choose two. */
export async function captureList(place, from, to) {
  if (from < FIRST_DAY) from = FIRST_DAY;
  const listed = await listCaptures(place, from, to);
  if (!listed.ok) return listed;
  return {
    ok: true,
    tile: listed.tile,
    captures: listed.captures.map((c) => ({
      id: c.id,
      time: c.time,
      platform: c.platform,
      cloud_cover: c.cloud_cover,
      sun_elevation: c.sun_elevation,
      sun_azimuth: c.sun_azimuth,
    })),
  };
}

/** One capture's window: stored numbers of the four bands and the classification. Throws with a sentence. */
async function readWindow(capture, place) {
  const hrefs = { ...Object.fromEntries(BANDS.map((b) => [b, capture[b]])), scl: capture.scl };
  for (const [name, href] of Object.entries(hrefs)) {
    if (!href) throw new Error(`the catalogue lists no ${name} file for it`);
    if (!href.startsWith(FILES)) throw new Error("its files are not on the storage this reader fetches from");
  }
  const zone = zoneOf(capture.epsg);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WINDOW_TIMEOUT_MS);
  try {
    const open = async (href) => (await fromUrl(href, {}, controller.signal)).getImage();
    const sclImage = await open(hrefs.scl);
    const [ox, oy] = sclImage.getOrigin();
    const win = windowAt(toUtm(place.latitude, place.longitude, zone), { origin_e: ox, origin_n: oy, size: 10 });
    const { x0, y0, width, height } = win;
    if (x0 < 0 || y0 < 0 || (x0 + width) / 2 > sclImage.getWidth() || (y0 + height) / 2 > sclImage.getHeight()) {
      throw new Error("the window around the place does not lie inside this capture's tile");
    }
    const scl = (await sclImage.readRasters({ window: [x0 / 2, y0 / 2, (x0 + width) / 2, (y0 + height) / 2], signal: controller.signal }))[0];
    const raw = {};
    await Promise.all(
      BANDS.map(async (b) => {
        const img = await open(hrefs[b]);
        const [bx, by] = img.getOrigin();
        if (bx !== ox || by !== oy) throw new Error("its bands do not share one corner");
        raw[b] = (await img.readRasters({ window: [x0, y0, x0 + width, y0 + height], signal: controller.signal }))[0];
      })
    );
    return { raw, scl, origin: [ox, oy], window: win };
  } catch (e) {
    if (e?.name === "AbortError" || controller.signal.aborted) throw new Error("timed out");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** The least share of the window that has to be a clear view of the ground for a capture to be compared. */
export const MIN_READ = 0.2;

const refused = (blockedBy, message) => Object.assign(new Error(message), { blockedBy });

/**
 * One listed capture read as reflectance over the window: `{bands, ok, read, origin, window}`.
 * Throws with a sentence, and a `blockedBy`, when its files cannot be read, when its numbers
 * contradict its offset, or when too little of the window is clear.
 */
export async function readCapture(capture, place) {
  let w;
  // ⚠️ Once more on a failure: the store drops the odd byte-range request, and a comparison
  // reads ten windows.
  for (let attempt = 0; !w; attempt += 1) {
    try {
      w = await readWindow(capture, place);
    } catch (e) {
      if (attempt >= 1) throw refused("upstream-unreachable", `${capture.id}: its files could not be read: ${String(e?.message ?? e).slice(0, 160)}`);
    }
  }
  const got = reflectanceOf(w.raw, w.scl, { width: SIDE, height: SIDE, scale: capture.scale, offset: capture.offset });
  const conflict = offsetConflict(w.raw.blue, got.ok, capture.offset);
  if (conflict) throw refused("offset-conflict", `${capture.id}: ${conflict}. It is not compared rather than read with a zero point guessed.`);
  if (got.read < MIN_READ * SIDE * SIDE) {
    throw refused("too-little-clear", `${capture.id}: only ${Math.round((got.read / (SIDE * SIDE)) * 100)}% of the window is a clear view of the ground, under the ${MIN_READ * 100}% a comparison is made from`);
  }
  return { ...got, origin: w.origin, window: w.window };
}

/** What the page is told about one capture. */
const headOf = (c, got) => ({
  id: c.id,
  time: c.time,
  platform: c.platform,
  cloud_cover: c.cloud_cover,
  sun_elevation: c.sun_elevation,
  sun_azimuth: c.sun_azimuth,
  offset: c.offset,
  read_share: got ? Math.round((got.read / (SIDE * SIDE)) * 1000) / 1000 : null,
});

/**
 * Compare two named captures of the place: `mode` is `"bands"` (the four bands, the change
 * test) or `"growth"` (greenness). `{ok: true, ...}` or `{ok: false, blockedBy, reason}`.
 *
 * `from` and `to` are the days the two ids are looked up in; the page lists captures by the
 * same two days, so an id it offers is in the list.
 *
 * `region`, when given, is the closed ring of a drawn region (`[[lon, lat], …]`). The window
 * is then centred on the region's centroid instead of the place, and only the blocks wholly
 * inside the region are tested and counted. A region that does not fit inside the window is
 * refused (`region-too-large`).
 */
export async function compareCaptures(place, { a, b, from, to, mode, tau, gain, region = null }) {
  const settings = { mode, tau, gain };
  const area = region ? { type: "Feature", geometry: { type: "Polygon", coordinates: [region] }, properties: {} } : null;
  if (area) {
    const wrong = problems(area);
    if (wrong.length) return { ok: false, blockedBy: "bad-request", reason: `the region cannot be read: ${wrong.join("; ")}` };
    const [lon, lat] = centroid(area.geometry);
    place = { latitude: lat, longitude: lon };
  }
  const regionKey = area ? `-r${fnv(JSON.stringify(region))}` : "";
  // ⚠️ The calibration is part of the key: a comparison "under the calibrated tolerance" kept
  // before the tolerance was calibrated again would otherwise be served under the new one.
  const cal = tau === "calibrated" ? `-${fnv(JSON.stringify(CALIBRATION.tau))}` : "";
  const key = `change-v1-${where(place.latitude, place.longitude)}-${a}-${b}-${mode}-${tau}${cal}-${gain}${regionKey}`;
  const had = await kept(key, null);
  if (had) return { ok: true, ...had, kept: true };

  const listed = await listCaptures(place, from < FIRST_DAY ? FIRST_DAY : from, to);
  if (!listed.ok) return { ok: false, blockedBy: "upstream-unreachable", reason: listed.reason };
  const ca = listed.captures.find((c) => c.id === a);
  const cb = listed.captures.find((c) => c.id === b);
  if (!ca || !cb) return { ok: false, blockedBy: "bad-request", reason: `the catalogue lists no capture ${!ca ? a : b} on tile ${listed.tile} between ${from} and ${to}` };
  if (ca.time >= cb.time) return { ok: false, blockedBy: "bad-request", reason: "the first capture has to be the earlier one" };
  if (ca.epsg !== cb.epsg) return { ok: false, blockedBy: "bad-request", reason: "the two captures are not on one grid" };

  let before;
  let after;
  try {
    [before, after] = await Promise.all([readCapture(ca, place), readCapture(cb, place)]);
  } catch (e) {
    return { ok: false, blockedBy: e.blockedBy ?? "upstream-unreachable", reason: String(e?.message ?? e).slice(0, 300) };
  }
  if (before.origin[0] !== after.origin[0] || before.origin[1] !== after.origin[1]) return { ok: false, blockedBy: "bad-request", reason: "the two captures' tiles do not share one corner" };

  let mask = null;
  if (area) {
    const zone = zoneOf(ca.epsg);
    const [ox, oy] = before.origin;
    const { x0, y0 } = before.window;
    // The region has to lie inside the window's interior, or blocks of it would go unread.
    for (const [lon, lat] of region) {
      const u = toUtm(lat, lon, zone);
      const j = (u.easting - ox) / 10 - x0;
      const i = (oy - u.northing) / 10 - y0;
      if (j < 1 || i < 1 || j > SIDE - 1 || i > SIDE - 1) {
        return { ok: false, blockedBy: "region-too-large", reason: `the region does not fit inside the ${((SIDE - 2) * 10) / 1000} km window the test reads; draw a smaller one or split it` };
      }
    }
    const at = (i, j) => {
      const p = fromUtm(ox + (x0 + j + 0.5) * 10, oy - (y0 + i + 0.5) * 10, zone);
      return [p.longitude, p.latitude];
    };
    mask = maskGrid({ width: SIDE, height: SIDE, at }, area).mask;
  }

  let result;
  try {
    result = mode === "growth" ? compareGrowth(before, after, { tau, gain, mask }) : compareBands(before, after, { tau, gain, mask });
  } catch (e) {
    return { ok: false, blockedBy: "bad-request", reason: String(e?.message ?? e) };
  }
  const value = {
    settings,
    tile: listed.tile,
    side: SIDE,
    pixel_m: 10,
    window: { epsg: ca.epsg, ...before.window, origin: before.origin },
    before: { ...headOf(ca, before), picture: picture(before), ...(mode === "growth" ? { greenness: greenness(before) } : {}) },
    after: { ...headOf(cb, after), picture: picture(after), ...(mode === "growth" ? { greenness: greenness(after) } : {}) },
    result,
    ...(area ? { region: { ring: region, centre: place } } : {}),
  };
  await keep(key, value);
  return { ok: true, ...value, kept: false };
}
