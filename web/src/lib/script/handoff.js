/**
 * Handing a track to the sandbox from another page, without it leaving the tab.
 *
 * # What this is for
 *
 * `load track` asks its provider for a track, and the natural source is the Tracks page: a
 * recording analysed there is the thing a reader will want to write a script over. The two
 * pages are separate routes, so something has to carry the points across a navigation.
 *
 * ⭐ That something is `sessionStorage`, and the choice is a privacy one. A track is a list of
 * where a consignment was and when — `lib/gdc/engine.js` keeps recordings out of every route
 * under `pages/api` for that reason. `sessionStorage` is scoped to one tab and one origin, is
 * never sent with a request, and is gone when the tab closes. A query string would put the
 * coordinates in the address bar, the history and the server's access log; `localStorage`
 * would keep them on the machine after the session ended.
 *
 * # The contract
 *
 * One key, [`SANDBOX_TRACK_KEY`], holding JSON `{ label, points }`, where `points` is an array
 * of `{ t, e, n }` (metres east and north) or `{ t, lat, lon }` (degrees) with `t` in seconds —
 * exactly what `features.js` measures. The page that owns the track calls [`handTrack`]; the
 * sandbox's provider calls [`readHandedTrack`].
 *
 * # ⚠️ Pure, in the sense that matters here
 *
 * Both functions take the storage object as an **argument**. Nothing in `lib/script` touches
 * `window`, so this is testable with a plain object and the rule that this folder does no I/O
 * of its own still holds: the component is the one that reaches for the browser.
 */

/** The single `sessionStorage` key the hand-off uses. */
export const SANDBOX_TRACK_KEY = "olduvai:sandbox-track";

/**
 * ⚠️ A bound, so a day of 1 Hz logging cannot be written into a storage area with a quota of
 * a few megabytes and fail half-way. The owning page should simplify first
 * (`lib/silk/geodesy.js`); past this the hand-off is refused rather than truncated, because a
 * silently shortened track would be measured as a shorter journey.
 */
export const MAX_HANDED_POINTS = 20_000;

const finite = (x) => typeof x === "number" && Number.isFinite(x);

function usable(points) {
  if (!Array.isArray(points) || points.length < 2 || points.length > MAX_HANDED_POINTS) return false;
  const metres = finite(points[0]?.e) && finite(points[0]?.n);
  return points.every((p) =>
    p && finite(p.t) && (metres ? finite(p.e) && finite(p.n) : finite(p.lat) && finite(p.lon))
  );
}

/**
 * Leave a track for the sandbox. Returns `{ ok: true }` or `{ ok: false, reason }`.
 *
 * ⚠️ Never throws: a full or disabled storage area is an ordinary state for a browser to be in.
 */
export function handTrack(storage, { label, points } = {}) {
  if (!storage || typeof storage.setItem !== "function") return { ok: false, reason: "no storage available" };
  if (!usable(points)) {
    return { ok: false, reason: `a track is 2 to ${MAX_HANDED_POINTS} points of {t, e, n} or {t, lat, lon}` };
  }
  const clean = points.map((p) =>
    finite(p.e) ? { t: p.t, e: p.e, n: p.n } : { t: p.t, lat: p.lat, lon: p.lon }
  );
  try {
    storage.setItem(SANDBOX_TRACK_KEY, JSON.stringify({ label: String(label ?? "another page"), points: clean }));
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: String(e?.message ?? e) };
  }
}

/**
 * Read what was left, in the shape a provider returns.
 *
 * `{ ok: true, data: { label, points } }`, or `{ ok: false, reason, note }` when nothing was
 * handed over or what is there cannot be used.
 *
 * ⚠️ What is read is **checked again**, not trusted because this module wrote it. Anything on
 * the origin can write to the key, and the value has been through a serialiser and a
 * navigation; `load track` should say "nothing usable was handed over" rather than measure
 * garbage.
 */
export function readHandedTrack(storage) {
  const none = {
    ok: false,
    reason: "no_track",
    note: "No track has been handed over in this tab. Analyse a recording on the Tracks page and send it here.",
  };
  if (!storage || typeof storage.getItem !== "function") return none;
  let raw;
  try {
    raw = storage.getItem(SANDBOX_TRACK_KEY);
  } catch {
    return none;
  }
  if (!raw) return none;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "malformed_track", note: "What was handed over is not readable as a track." };
  }
  if (!usable(parsed?.points)) {
    return { ok: false, reason: "malformed_track", note: "What was handed over is not a usable track." };
  }
  return { ok: true, data: { label: String(parsed.label ?? "another page"), points: parsed.points } };
}

/** Forget the handed-over track. Never throws. */
export function clearHandedTrack(storage) {
  try {
    storage?.removeItem?.(SANDBOX_TRACK_KEY);
  } catch {
    // A storage area that refuses a removal has nothing more to say about it.
  }
}
