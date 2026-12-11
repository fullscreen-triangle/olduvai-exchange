/**
 * Open-Meteo's hourly forecast at one point, in the shape `lib/silk/weather.js` reads.
 *
 * # ⭐ Why this exists beside `openmeteo.js`
 *
 * `openmeteo.js` fetches the provider's grid *around a holding, now*: `current` only, 25 points,
 * for a page that draws one value per cell. The transport rail asks a different question — what
 * will the weather be **at the far end of a leg, when the consignment gets there** — and
 * `weather.js` already answers it, given a forecast list to pick the arrival hour out of
 * (`forecastAt`). Until now nothing in this repository produced such a list: the donor's came
 * from OpenWeatherMap behind a key, and the ported `weatherReading` had no caller.
 *
 * ⭐ Open-Meteo is keyless and already the chosen provider (`feeds/[feed].js` records why), so
 * the forecast comes from it and is *adapted* here to the record `projectExposure` expects,
 * rather than `weather.js` learning a second provider's field names. `asProbeResult`'s note says
 * that is where a second provider belongs: in an adapter.
 *
 * # ⚠️ The adaptation is unit conversion, and every line of it is a place to be wrong
 *
 * | `weather.js` reads | Open-Meteo gives | Conversion |
 * |---|---|---|
 * | `main.temp`, °C | `temperature_2m`, °C | none |
 * | `wind.speed`, m/s | `wind_speed_10m` | requested as m/s — ⚠️ the default is **km/h** |
 * | `wind.gust`, m/s | `wind_gusts_10m` | requested as m/s |
 * | `rain["1h"]`, mm | `rain` + `showers`, mm | summed: both are liquid in the hour |
 * | `snow["1h"]`, mm water | `snowfall`, **cm of snow** | × 10 / 7 (the provider's own ratio) |
 * | `visibility`, m | `visibility`, m | none |
 * | `weather[].main` | `weather_code` (WMO) | table below |
 * | `dt`, Unix **seconds** | `time` | requested as unixtime |
 *
 * ⚠️ The wind row is the dangerous one. Left at the default, a 40 km/h breeze arrives as `40`
 * and `projectExposure` reads forty metres per second — a hurricane on every leg, and a board
 * that declines to rank anything on weather for a reason nobody would guess from the page.
 *
 * # ⚠️ Asserted
 *
 * A forecast is a model's statement about the future. It enters a journey as an exposure cell
 * that `weather.js` has already widened for its horizon, and it is never an `Observation`.
 */

const TIMEOUT_MS = 8000;

/** How far ahead to ask. Three days covers any single haul and keeps the response small. */
const FORECAST_DAYS = 3;

/**
 * WMO weather codes, reduced to the condition words `projectExposure` branches on.
 *
 * ⚠️ `id` is set to 200 for thunderstorms only, because that function has one rule keyed on the
 * OpenWeather id range 200–299 (lightning risk beyond what the rainfall says) and no other use
 * for an id. Inventing ids for the rest would populate a field nothing reads.
 */
function conditionFor(code) {
  if (!Number.isFinite(code)) return null;
  if (code === 45 || code === 48) return { main: "Fog", id: 0 };
  if (code >= 51 && code <= 57) return { main: "Drizzle", id: 0 };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { main: "Rain", id: 0 };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { main: "Snow", id: 0 };
  if (code >= 95 && code <= 99) return { main: "Thunderstorm", id: 200 };
  // 0–3: clear to overcast. A condition is still reported, so `projectExposure` does not count
  // "no conditions array" as a missing field and widen a clear sky for being clear.
  return { main: "Clouds", id: 0 };
}

/**
 * One hour of the provider's arrays as one OpenWeather-shaped record.
 *
 * ⚠️ A field the provider returned as `null` is **left off the record**, not set to zero.
 * `projectExposure` widens the band for each field it cannot find; a zero would be read as
 * "measured, and calm".
 */
export function hourRecord(hourly, i) {
  const at = (name) => {
    const v = hourly?.[name]?.[i];
    return Number.isFinite(v) ? v : null;
  };

  const dt = at("time");
  if (dt === null) return null;

  const record = { dt };

  const temp = at("temperature_2m");
  if (temp !== null) record.main = { temp };

  const speed = at("wind_speed_10m");
  if (speed !== null) {
    record.wind = { speed };
    const gust = at("wind_gusts_10m");
    if (gust !== null) record.wind.gust = gust;
  }

  const rain = at("rain");
  const showers = at("showers");
  if (rain !== null || showers !== null) record.rain = { "1h": (rain ?? 0) + (showers ?? 0) };

  const snowfallCm = at("snowfall");
  if (snowfallCm !== null) record.snow = { "1h": (snowfallCm * 10) / 7 };

  const visibility = at("visibility");
  if (visibility !== null) record.visibility = visibility;

  const condition = conditionFor(at("weather_code"));
  if (condition) record.weather = [condition];

  return record;
}

/**
 * Fetch the hourly forecast at a point.
 *
 * Returns `{ok: true, list, at, step_s}` or `{ok: false, reason}`. Never throws.
 *
 * ⚠️ `at` is the coordinate **the provider answered for**, which is its grid cell's and not the
 * one requested — the same rule `openmeteo.js` keeps. Two legs ending 500 m apart get one
 * forecast, and the response says so by returning the same `at` for both.
 */
export async function fetchForecast({ latitude, longitude }) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, reason: "a forecast needs a coordinate" };
  }

  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${latitude.toFixed(5)}&longitude=${longitude.toFixed(5)}` +
    `&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m,rain,showers,snowfall,visibility,weather_code` +
    `&wind_speed_unit=ms&timeformat=unixtime&timezone=UTC&forecast_days=${FORECAST_DAYS}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let body;
  try {
    const r = await fetch(url, { headers: { accept: "application/json" }, signal: controller.signal });
    if (!r.ok) return { ok: false, reason: `HTTP ${r.status}` };
    body = await r.json();
  } catch (e) {
    return { ok: false, reason: e?.name === "AbortError" ? "timed out" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }

  const hourly = body?.hourly;
  const times = Array.isArray(hourly?.time) ? hourly.time : [];
  const list = [];
  for (let i = 0; i < times.length; i += 1) {
    const record = hourRecord(hourly, i);
    if (record) list.push(record);
  }
  if (!list.length) return { ok: false, reason: "no forecast hours returned" };

  // ⚠️ Checked rather than assumed, because every conversion above depends on it. If the
  // provider ever ignored `wind_speed_unit`, the unit string here is how that is caught — and a
  // forecast in the wrong unit is refused whole rather than passed on as a storm.
  const windUnit = body?.hourly_units?.wind_speed_10m;
  if (windUnit && windUnit !== "m/s") {
    return { ok: false, reason: `wind arrived in ${windUnit}, not the m/s that was requested` };
  }

  return {
    ok: true,
    list,
    at: {
      latitude: typeof body.latitude === "number" ? body.latitude : latitude,
      longitude: typeof body.longitude === "number" ? body.longitude : longitude,
    },
    step_s: list.length > 1 ? list[1].dt - list[0].dt : null,
  };
}
