import { fail, methodNotAllowed, notImplemented } from "@/lib/api/upstream";
import { SATELLITES, readTrack } from "@/lib/api/orbit";
import { authHeaders, requireAccount } from "@/lib/api/session";
import { parsePlaceParam } from "@/lib/profile/store";

/**
 * The tracks of named satellites over a stretch of time, for a scene.
 *
 *   GET /api/orbit/tracks?ids=sentinel-2b,sentinel-2c&from=2026-12-28T00:00:00Z&to=2026-12-29T00:00:00Z&step=60&at=lat,lon
 *
 * Each track is the engine's propagation of that satellite's current public elements
 * (`lib/api/orbit.js`). With `at`, every sample also carries the satellite's elevation above
 * that place. A satellite whose elements or track could not be had is in `failed` with the
 * reason; the others are still answered.
 *
 * ⚠️ At most two days and four satellites a request, and a step of at least thirty seconds:
 * the engine holds a track to three thousand samples and refuses more.
 */
const MAX_SPAN_S = 2 * 86400;

export default async function handler(req, res) {
  if (methodNotAllowed(req, res, "GET")) return;
  if (!(await requireAccount(req, res))) return;
  const ids = String(req.query.ids ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!ids.length || ids.length > 4 || ids.some((id) => !SATELLITES[id])) {
    return fail(res, 422, "bad_satellites", `\`ids\` must name one to four of: ${Object.keys(SATELLITES).join(", ")}.`);
  }
  const from = Date.parse(String(req.query.from ?? "")) / 1000;
  const to = Date.parse(String(req.query.to ?? "")) / 1000;
  const step = Number(req.query.step ?? 60);
  if (!Number.isFinite(from) || !Number.isFinite(to) || !(to > from) || to - from > MAX_SPAN_S || !(step >= 30)) {
    return fail(res, 422, "bad_window", "`from` and `to` must be instants in order, at most two days apart, and `step` at least 30 seconds.");
  }
  const place = req.query.at ? parsePlaceParam(String(req.query.at)) : null;
  if (req.query.at && !place) return fail(res, 422, "bad_place", '`at` must be a latitude and a longitude ("lat,lon").');

  const headers = authHeaders(req);
  const got = await Promise.all(ids.map((id) => readTrack(id, { from_unix: from, to_unix: to, step_s: step, place }, headers)));
  const tracks = got.filter((t) => t.ok).map(({ ok, ...t }) => t);
  const failed = got.filter((t) => !t.ok).map((t) => ({ id: t.id, reason: t.reason }));
  if (!tracks.length) {
    return notImplemented(res, {
      blockedBy: "upstream-unreachable",
      upstream: failed[0]?.reason,
      note: `No track could be computed: ${failed.map((f) => `${f.id}: ${f.reason}`).join("; ")}.`,
    });
  }
  return res.status(200).json({ ok: true, data: { from: new Date(from * 1000).toISOString(), to: new Date(to * 1000).toISOString(), step_s: step, at: place, tracks, failed } });
}
