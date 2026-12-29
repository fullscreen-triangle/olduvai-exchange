/**
 * Where a satellite is over a stretch of time: current elements in, the engine's track out.
 *
 * # ⭐ Public elements in, our computation out
 *
 * A satellite's orbit is published as two lines of numbers (an element set). Anyone can
 * fetch them, and anyone with the same lines and the same instant gets the same position.
 * So nothing here takes a position from somebody's globe: the lines are fetched from
 * Celestrak, which republishes the tracking network's catalogue, and handed with the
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

/** The current elements of one satellite: `{ok, name, line1, line2, fetched_at, kept}`. */
export async function readElements(id) {
  const sat = SATELLITES[id];
  if (!sat) return { ok: false, reason: `no satellite "${id}" is in the table` };
  const key = `elements-${sat.norad}`;
  const had = await kept(key, HALF_DAY_MS);
  if (had) return { ok: true, ...had, kept: true };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const r = await fetch(`${ELEMENTS}?CATNR=${sat.norad}&FORMAT=3LE`, { headers: { accept: "text/plain" }, signal: controller.signal });
    if (!r.ok) return { ok: false, reason: `HTTP ${r.status}` };
    const value = { ...elementsIn(await r.text(), sat), fetched_at: new Date().toISOString() };
    await keep(key, value);
    return { ok: true, ...value, kept: false };
  } catch (e) {
    return { ok: false, reason: e?.name === "AbortError" ? "timed out" : String(e?.message ?? e).slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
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
  return { ok: true, id, label: SATELLITES[id].label, elements: { name: el.name, line1: el.line1, line2: el.line2, fetched_at: el.fetched_at }, ...got.data };
}
