import { fail, methodNotAllowed, notImplemented } from "@/lib/api/upstream";
import { requireAccount } from "@/lib/api/session";
import { captureList } from "@/lib/api/change";
import { FIRST_DAY } from "@/lib/api/sentinel2";
import { parsePlaceParam } from "@/lib/profile/store";

/**
 * The Sentinel-2 captures of a place between two days, for a page to choose two of.
 *
 *   GET /api/change/captures?at=lat,lon&from=2025-11-01&to=2026-12-30
 *
 * Only the catalogue is asked; no file is read. `cloud_cover` is the catalogue's figure for the
 * whole 110 km tile, not for the window a comparison reads, which is said only once read.
 *
 * ⚠️ A signed-in account is required, as for `/api/sources`: the request spends the server's
 * standing with a public service.
 */
export default async function handler(req, res) {
  if (methodNotAllowed(req, res, "GET")) return;
  if (!(await requireAccount(req, res))) return;
  const place = parsePlaceParam(String(req.query.at ?? ""));
  if (!place) return fail(res, 422, "bad_place", '`at` must be a latitude and a longitude ("lat,lon").');
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = String(req.query.from ?? "");
  const to = String(req.query.to ?? "");
  if (!day.test(from) || !day.test(to) || from > to || to < FIRST_DAY) {
    return fail(res, 422, "bad_window", `\`from\` and \`to\` must be dates (YYYY-MM-DD), in order, ending on or after ${FIRST_DAY}.`);
  }
  const span = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (span > 800) return fail(res, 422, "bad_window", "A list covers at most 800 days.");
  const got = await captureList(place, from, to);
  if (!got.ok) {
    return notImplemented(res, { blockedBy: "upstream-unreachable", upstream: got.reason, note: `The catalogue of captures did not answer (${got.reason}).` });
  }
  return res.status(200).json({ ok: true, data: { at: place, from: from < FIRST_DAY ? FIRST_DAY : from, to, tile: got.tile, captures: got.captures } });
}
