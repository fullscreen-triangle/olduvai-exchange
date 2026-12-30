import { fail, methodNotAllowed, notImplemented } from "@/lib/api/upstream";
import { MAX_VERTICES, parseRing } from "@/lib/regions/ring";
import { requireAccount } from "@/lib/api/session";
import { compareCaptures } from "@/lib/api/change";
import { TOLERANCES } from "@/lib/change/compare";
import { parsePlaceParam } from "@/lib/profile/store";

/**
 * Two captures of a place compared by the change test.
 *
 *   GET /api/change/compare?at=lat,lon&a=<id>&b=<id>&from=…&to=…&mode=bands|growth&tau=calibrated&gain=window|unit
 *   …&region=lon,lat;lon,lat;…   (optional: test only the blocks inside a drawn region)
 *
 * `a` is the earlier capture and `b` the later, both as the catalogue names them; `from` and `to`
 * are the days they were listed in. `mode=bands` runs the test on the four 10 m bands;
 * `mode=growth` on greenness (`lib/change/decide.js`). `tau` is a named tolerance or a share;
 * `gain` says whether the gain between the captures is taken from the window or held at one.
 *
 * ⚠️ `source: "asserted"`: the captures are a provider's, for a declared place. What the test
 * certifies is a difference the declared allowances do not explain. It enters no observation
 * log and carries no evidential weight in the exchange's record.
 */
export default async function handler(req, res) {
  if (methodNotAllowed(req, res, "GET")) return;
  if (!(await requireAccount(req, res))) return;
  const place = parsePlaceParam(String(req.query.at ?? ""));
  if (!place) return fail(res, 422, "bad_place", '`at` must be a latitude and a longitude ("lat,lon").');
  const id = /^S2[A-D]_[0-9A-Z]{5}_\d{8}_\d+_L2A$/;
  const a = String(req.query.a ?? "");
  const b = String(req.query.b ?? "");
  if (!id.test(a) || !id.test(b)) return fail(res, 422, "bad_capture", "`a` and `b` must be capture ids as the catalogue names them (S2B_36JUT_20260815_0_L2A).");
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = String(req.query.from ?? "");
  const to = String(req.query.to ?? "");
  if (!day.test(from) || !day.test(to) || from > to) return fail(res, 422, "bad_window", "`from` and `to` must be dates (YYYY-MM-DD), in order.");
  const mode = req.query.mode === "growth" ? "growth" : "bands";
  const tau = String(req.query.tau ?? "calibrated");
  if (!(tau in TOLERANCES) && !(/^0?\.\d{1,4}$/.test(tau) || tau === "0")) return fail(res, 422, "bad_tolerance", `\`tau\` must be one of ${Object.keys(TOLERANCES).join(", ")}, or a share such as 0.05.`);
  const gain = req.query.gain === "unit" ? "unit" : req.query.gain === "window" ? "window" : mode === "growth" ? "unit" : "window";

  let region = null;
  if (req.query.region != null) {
    region = parseRing(String(req.query.region));
    if (!region) return fail(res, 422, "bad_region", `\`region\` must be a closed outline of 3 to ${MAX_VERTICES} vertices, "lon,lat;lon,lat;…".`);
  }

  const got = await compareCaptures(place, { a, b, from, to, mode, tau, gain, region });
  if (!got.ok) {
    if (got.blockedBy === "bad-request") return fail(res, 422, "bad_pair", got.reason);
    if (got.blockedBy === "region-too-large") return fail(res, 422, "region_too_large", got.reason);
    return notImplemented(res, { blockedBy: got.blockedBy, upstream: got.reason, note: got.reason });
  }
  const data = { ...got };
  delete data.ok;
  return res.status(200).json({
    ok: true,
    data: { ...data, at: place, declaration: { source: "asserted", centre: { ...place, declared: true, sigma_m: null } } },
  });
}
