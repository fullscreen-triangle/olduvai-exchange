import { fail, methodNotAllowed, notImplemented } from "@/lib/api/upstream";
import { requireAccount } from "@/lib/api/session";
import { WEATHER_FIELDS, WEATHER_FIRST_DAY, readWeatherDays } from "@/lib/api/regionWeather";
import { parsePlaceParam } from "@/lib/profile/store";

/**
 * Daily weather at one point inside a drawn region.
 *
 *   GET /api/regions/weather?at=lat,lon&from=1996-01-01&to=2026-12-25
 *
 * Rows `[date, temperature, tmax, tmin, rain, et0]`. The point is one the page chose inside a
 * region; the region itself, its label and its note stay in the browser.
 *
 * ⚠️ `source: "asserted"`: a provider's reanalysis for a point, not an observation.
 */
export default async function handler(req, res) {
  if (methodNotAllowed(req, res, "GET")) return;
  if (!(await requireAccount(req, res))) return;
  const place = parsePlaceParam(String(req.query.at ?? ""));
  if (!place) return fail(res, 422, "bad_place", '`at` must be a latitude and a longitude ("lat,lon").');
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = String(req.query.from ?? "");
  const to = String(req.query.to ?? "");
  if (!day.test(from) || !day.test(to) || from > to || from < WEATHER_FIRST_DAY) {
    return fail(res, 422, "bad_window", `\`from\` and \`to\` must be dates (YYYY-MM-DD), in order, from ${WEATHER_FIRST_DAY} on.`);
  }
  const years = (Date.parse(to) - Date.parse(from)) / (365.2422 * 86_400_000);
  if (years > 60) return fail(res, 422, "bad_window", "At most 60 years are read at once.");
  const got = await readWeatherDays({ ...place, from, to });
  if (!got.ok) {
    return notImplemented(res, { blockedBy: "upstream-unreachable", upstream: got.reason, note: `Open-Meteo did not answer (${got.reason}).` });
  }
  return res.status(200).json({
    ok: true,
    data: {
      at: place,
      from,
      to,
      fields: WEATHER_FIELDS.map(([field, name, unit]) => ({ field, name, unit })),
      rows: got.rows,
      cell: got.cell,
      kept: got.kept,
      declaration: { feed: "open-meteo-archive", source: "asserted", centre: { ...place, declared: true, sigma_m: null } },
    },
  });
}
