/**
 * Daily weather at one point, for projecting history onto a drawn region.
 *
 * The same archive the catalogue lists as `open-meteo-archive` (a reanalysis on the provider's
 * grid of about 7.8 km), read for five fields of a day instead of rain alone. A region is read
 * at a few points inside it (`samplePoints` in `lib/regions/helicopter/inside.js`), each a
 * request here; the page fuses them.
 *
 * ⚠️ A reanalysis is modelled from observations, not a gauge at the place. Points closer
 * together than the provider's grid fall in one cell and give one answer.
 */

import { HALF_DAY_MS, getJson, keep, kept, where } from "./sources.js";

/** The fields read, in the order of a row after its date. */
export const WEATHER_FIELDS = Object.freeze([
  ["temperature_2m_mean", "temperature", "°C"],
  ["temperature_2m_max", "tmax", "°C"],
  ["temperature_2m_min", "tmin", "°C"],
  ["precipitation_sum", "rain", "mm"],
  ["et0_fao_evapotranspiration", "et0", "mm"],
]);

/** The first day the archive answers for. */
export const WEATHER_FIRST_DAY = "1940-01-01";

/**
 * Rows `[date, temperature, tmax, tmin, rain, et0]` for a point between two dates, a value
 * `null` where the archive has none. `{ok: true, rows, cell, kept}` or `{ok: false, reason}`.
 */
export async function readWeatherDays({ latitude, longitude, from, to }) {
  const key = `region-weather-v1-${where(latitude, longitude)}-${from}-${to}`;
  const had = await kept(key, HALF_DAY_MS);
  if (had) return { ok: true, ...had, kept: true };
  const got = await getJson(
    `https://archive-api.open-meteo.com/v1/archive?latitude=${latitude}&longitude=${longitude}` +
      `&start_date=${from}&end_date=${to}&daily=${WEATHER_FIELDS.map((f) => f[0]).join(",")}&timezone=GMT`
  );
  if (!got.ok) return { ok: false, reason: got.reason };
  const daily = got.body?.daily;
  if (!daily || !Array.isArray(daily.time)) return { ok: false, reason: "the archive answered without daily values" };
  const rows = daily.time.map((d, i) => [d, ...WEATHER_FIELDS.map(([f]) => (Number.isFinite(daily[f]?.[i]) ? daily[f][i] : null))]);
  // The newest days of a reanalysis are not yet made; trailing rows with nothing are dropped.
  while (rows.length && rows[rows.length - 1].slice(1).every((v) => v === null)) rows.pop();
  const value = { rows, cell: { latitude: got.body.latitude, longitude: got.body.longitude, elevation_m: got.body.elevation, grid: "the provider's" } };
  await keep(key, value);
  return { ok: true, ...value, kept: false };
}
