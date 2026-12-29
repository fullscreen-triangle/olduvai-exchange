/**
 * Where a satellite is over a stretch of time: current elements in, the engine's track out.
 *
 * # ⭐ Public elements in, our computation out
 *
 * A satellite's orbit is published as two lines of numbers (an element set). Anyone can
 * fetch them, and anyone with the same lines and the same instant gets the same position.
 * So nothing here takes a position from somebody's globe: the lines are fetched from a
 * public republisher of the tracking network's catalogue (the SatNOGS database, or
 * Celestrak), and handed with the
 * instants to `olduvai-server`, whose `olduvai_core::orbit` does the propagation
 * (`POST /v1/orbit/track`). The lines travel with the answer, so a reader can redo it.
 *
 * # ⚠️ Why the elements are fetched and not the ones built into the engine
 *
 * The element set compiled into the engine is static, and elements are good for about a
 * fortnight. A scene of this week's passes needs this week's elements.
 *
 * Elements are kept for twelve hours (`OLDUVAI_SOURCE_CACHE`): the catalogue is refreshed a
 * few times a day and asks not to be polled more often. Only the satellites named in
 * `SATELLITES` can be asked for: the number sent is from this table, never from a caller.
 */

import { HALF_DAY_MS, keep, kept } from "./sources.js";
import { forward } from "./upstream.js";

export const ELEMENTS = "https://celestrak.org/NORAD/elements/gp.php";
export const SATNOGS = "https://db.satnogs.org/api/tle/";

/** The satellites a scene may show: catalogue number, and the name its elements must carry. */
export const SATELLITES = Object.freeze({
  "sentinel-2a": { norad: 40697, name: "SENTINEL-2A", label: "Sentinel-2A" },
  "sentinel-2b": { norad: 42063, name: "SENTINEL-2B", label: "Sentinel-2B" },
  "sentinel-2c": { norad: 60989, name: "SENTINEL-2C", label: "Sentinel-2C" },
  terra: { norad: 25994, name: "TERRA", label: "Terra" },
  aqua: { norad: 27424, name: "AQUA", label: "Aqua" },
});

/**
 * The element set in a three-line answer, checked against what was asked for: `{name, line1,
 * line2}`. Throws with a sentence when the answer is not the satellite's elements.
 */
export function elementsIn(text, { norad, name }) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  if (lines.length < 3) throw new Error(`the catalogue answered without an element set: ${String(text).slice(0, 60)}`);
  const [title, line1, line2] = lines;
  if (!line1.startsWith("1 ") || !line2.startsWith("2 ")) throw new Error("the catalogue's answer is not two element lines");
  const number = Number(line1.slice(2, 7));
  if (number !== norad || Number(line2.slice(2, 7)) !== norad) throw new Error(`the catalogue answered for object ${number}, not ${norad}`);
  if (title.trim().toUpperCase() !== name) throw new Error(`the catalogue names object ${norad} "${title.trim()}", not ${name}`);
  return { name: title.trim(), line1, line2 };
}

/** The element set in a SatNOGS answer (`[{tle0, tle1, tle2, tle_source}]`), checked the same way. */
export function elementsInSatnogs(body, sat) {
  const first = Array.isArray(body) ? body[0] : null;
  if (!first || typeof first.tle1 !== "string" || typeof first.tle2 !== "string") throw new Error("the database answered without an element set");
  const el = elementsIn(`${String(first.tle0 ?? "").replace(/^0\s+/, "")}\n${first.tle1}\n${first.tle2}`, sat);
  return { ...el, origin: typeof first.tle_source === "string" ? first.tle_source : null };
}

/**
 * Where elements are asked for, in order. ⚠️ Two, because the first place tried on
 * 2026-12-29, Celestrak, does not answer the server this exchange runs on at all (it
 * answers a desk machine at once; it is known to turn some hosting networks away). The
 * SatNOGS database republishes the same tracking-network elements and answers it.
 */
const SOURCES = Object.freeze([
  { name: "SatNOGS DB", url: (n) => `${SATNOGS}?norad_cat_id=${n}&format=json`, accept: "application/json", read: async (r, sat) => elementsInSatnogs(await r.json(), sat) },
  { name: "Celestrak", url: (n) => `${ELEMENTS}?CATNR=${n}&FORMAT=3LE`, accept: "text/plain", read: async (r, sat) => elementsIn(await r.text(), sat) },
]);

async function ask(source, sat) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const r = await fetch(source.url(sat.norad), { headers: { accept: source.accept }, signal: controller.signal });
    if (!r.ok) return { ok: false, reason: `${source.name}: HTTP ${r.status}` };
    return { ok: true, value: { ...(await source.read(r, sat)), source: source.name } };
  } catch (e) {
    return { ok: false, reason: `${source.name}: ${e?.name === "AbortError" ? "timed out" : String(e?.message ?? e).slice(0, 120)}` };
  } finally {
    clearTimeout(timer);
  }
}

/** The current elements of one satellite: `{ok, name, line1, line2, source, fetched_at, kept}`. */
export async function readElements(id) {
  const sat = SATELLITES[id];
  if (!sat) return { ok: false, reason: `no satellite "${id}" is in the table` };
  const key = `elements-${sat.norad}`;
  const had = await kept(key, HALF_DAY_MS);
  if (had) return { ok: true, ...had, kept: true };
  const reasons = [];
  for (const source of SOURCES) {
    const got = await ask(source, sat);
    if (got.ok) {
      const value = { ...got.value, fetched_at: new Date().toISOString() };
      await keep(key, value);
      return { ok: true, ...value, kept: false };
    }
    reasons.push(got.reason);
  }
  return { ok: false, reason: reasons.join("; ") };
}

/**
 * One satellite's track from the engine: `{ok, id, label, elements, ...track}` or
 * `{ok: false, id, reason}`. `headers` carry the caller's session to the engine.
 */
export async function readTrack(id, { from_unix, to_unix, step_s, place = null }, headers) {
  const el = await readElements(id);
  if (!el.ok) return { ok: false, id, reason: `its elements could not be fetched (${el.reason})` };
  const got = await forward("/v1/orbit/track", {
    method: "POST",
    headers,
    body: { line1: el.line1, line2: el.line2, from_unix, to_unix, step_s, ...(place ? { lat: place.latitude, lon: place.longitude } : {}) },
    timeoutMs: 20000,
  });
  if (!got.ok) return { ok: false, id, reason: got.data?.detail ?? got.reason ?? `the engine answered ${got.status}` };
  return { ok: true, id, label: SATELLITES[id].label, elements: { name: el.name, line1: el.line1, line2: el.line2, source: el.source, origin: el.origin ?? null, fetched_at: el.fetched_at }, ...got.data };
}
