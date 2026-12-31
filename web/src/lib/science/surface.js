/**
 * The air at the ground, hour by hour, as a weather model gives it: temperature, humidity,
 * pressure, the wind with its DIRECTION, the sun's radiation, cloud and precipitation.
 *
 * # ⭐ What this reads, and what it is not
 *
 * Open-Meteo's forecast API, asked for hourly surface values over the last 92 days and the
 * next 7. A wind rose, the radiation series and a day-by-hour picture are drawn from it.
 *
 * ⚠️ Every value is a weather **model's**, for the model's grid cell: the days behind the
 * instant of reading are the model's analyses and short forecasts as the provider archived
 * them, and the days ahead are its forecast. It is not a weather station and not a
 * radiometer; nothing here was measured at the place. `source.basis` says "a weather model",
 * and a row's `kind` is `"past"` or `"forecast"`, never "observed".
 *
 * Unless a model is named, the provider chooses the models itself for the place ("best
 * match") and does not say in the answer which it used; `source.model` then says
 * `"best_match"`.
 *
 * # What an hour's value stands for (the provider's documentation)
 *
 * - Temperature, humidity, dew point, pressure, wind, gusts and cloud are the values AT the
 *   hour. Temperature, humidity and dew point are at 2 m above the ground; wind and gusts at
 *   10 m; pressure at the ground.
 * - The four radiation values are the MEAN over the hour before, in W/m²: `shortwave` (global,
 *   on a level surface), `direct` (the sun's beam on a level surface), `diffuse` (the sky's, on
 *   a level surface) and `dni` (the beam on a surface facing the sun).
 * - `rain` is the provider's `precipitation`: the SUM over the hour before, in mm, of rain,
 *   showers and snow together. At Skukuza that is rain; the name says what a reader expects.
 *
 * # Two clocks
 *
 * The request asks for GMT, so `time`, `date` and `hour_of_day` are **UTC**. A day-by-hour
 * picture is about the sun over the place, so each row also carries the **local mean solar
 * time**: UTC plus longitude / 15 hours (`solar_hour`, in decimal hours, and `solar_date`).
 * At 31.5° E that is UTC + 2 h 06 min. ⚠️ It is the MEAN sun: the equation of time, up to about
 * 16 minutes either way through the year, is not applied, and it is not the legal time of the
 * country (South Africa keeps UTC + 2 h).
 *
 * # The wind rose's classes
 *
 * A direction is the direction the wind blows FROM, clockwise from true north. It is placed in
 * one of 16 sectors of 22.5°, each centred on its compass point (N is 348.75° to 11.25°).
 *
 * The speed classes are this file's choice, in m/s, each holding its lower edge and not its
 * upper: under 0.5 is `calm`, then 0.5–2, 2–4, 4–6, 6–8, 8–11 and 11 or more. ⚠️ A calm hour is
 * given no sector: a model prints a direction for a wind of 0.1 m/s, and counting it would
 * draw a prevailing wind out of still air. An hour whose speed or direction was not read is
 * `missing`, kept apart from calm.
 *
 * # ⭐ The coordinates go to the provider and nowhere else
 *
 * This runs in the browser. The request carries the place's latitude and longitude (four
 * decimals), the field list and the number of days. Nothing else, no key, and no header but
 * `accept`.
 *
 * Pure but for `fetchSurface`. Tests: `node --test web/src/lib/science/surface.test.mjs`.
 */

import { askOpenMeteo, instant } from "./sounding.js";

/** The row's field, the provider's parameter and its unit as the answer gives it. */
export const FIELDS = Object.freeze({
  temperature: { param: "temperature_2m", unit: "°C" },
  humidity: { param: "relative_humidity_2m", unit: "%" },
  dew_point: { param: "dew_point_2m", unit: "°C" },
  pressure: { param: "surface_pressure", unit: "hPa" },
  wind_speed: { param: "wind_speed_10m", unit: "m/s" },
  wind_direction: { param: "wind_direction_10m", unit: "°" },
  gust: { param: "wind_gusts_10m", unit: "m/s" },
  shortwave: { param: "shortwave_radiation", unit: "W/m²" },
  direct: { param: "direct_radiation", unit: "W/m²" },
  diffuse: { param: "diffuse_radiation", unit: "W/m²" },
  dni: { param: "direct_normal_irradiance", unit: "W/m²" },
  cloud: { param: "cloud_cover", unit: "%" },
  rain: { param: "precipitation", unit: "mm" },
});

/** The 16 compass sectors, clockwise from north; sector `i` is centred on `i × 22.5°`. */
export const SECTORS = Object.freeze(["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]);

/** Below this speed, in m/s, an hour is calm and has no sector. */
export const CALM_BELOW = 0.5;

/** The upper edges of the speed classes above calm, in m/s; the last class has none. */
export const SPEED_EDGES = Object.freeze([2, 4, 6, 8, 11]);

/** The speed classes in order, `calm` first: a chart's domain. */
export const SPEED_CLASSES = Object.freeze(["calm", "0.5–2", "2–4", "4–6", "6–8", "8–11", "11+"]);

const MAX_PAST = 92;
const MAX_AHEAD = 16;

const finite = (x) => typeof x === "number" && Number.isFinite(x);
const round = (x, n = 2) => (finite(x) ? Math.round(x * 10 ** n) / 10 ** n + 0 : null);

/** The request URL, built in one place so a page can show exactly what was asked. */
export function surfaceUrl({ latitude, longitude }, { past_days = MAX_PAST, forecast_days = 7, model = null } = {}) {
  if (!finite(latitude) || !finite(longitude)) throw new Error("the surface hours need a latitude and a longitude");
  const past = Math.max(0, Math.min(MAX_PAST, Math.round(past_days)));
  const ahead = Math.max(1, Math.min(MAX_AHEAD, Math.round(forecast_days)));
  const fields = Object.values(FIELDS).map((f) => f.param).join(",");
  return (
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude.toFixed(4)}` +
    `&longitude=${longitude.toFixed(4)}&hourly=${fields}${model ? `&models=${model}` : ""}` +
    `&past_days=${past}&forecast_days=${ahead}&wind_speed_unit=ms&timezone=GMT`
  );
}

/**
 * Fetch the surface hours for a place. Returns `{ok: true, surface: {source, rows}}` or
 * `{ok: false, reason}`; never throws. `opts.now` (milliseconds) is the instant of reading,
 * the present when left out; it decides which rows are `"past"`.
 */
export async function fetchSurface(place, opts = {}, fetchImpl = globalThis.fetch) {
  let url;
  try {
    url = surfaceUrl(place, opts);
  } catch (e) {
    return { ok: false, reason: e.message };
  }
  const got = await askOpenMeteo(url, fetchImpl);
  if (!got.ok) return got;
  try {
    const now = opts.now ?? Date.now();
    const rows = surfaceRows(got.body, { now });
    return { ok: true, surface: { source: surfaceSource(got.body, { url, now, model: opts.model ?? null, rows }), rows } };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

/** Where the rows came from and what they are: the grid point answered for, the span, the basis. */
export function surfaceSource(body, { url = null, now = Date.now(), model = null, rows = null } = {}) {
  const all = rows ?? surfaceRows(body, { now });
  return {
    provider: "Open-Meteo forecast API",
    model: model ?? "best_match",
    // ⭐ What the values are: a model's, for its grid cell. Not a station, not a radiometer.
    basis: "a weather model",
    what: "a weather model's hourly surface values for its grid cell (archived runs behind the instant of reading, a forecast ahead of it); not a weather station",
    latitude: finite(body?.latitude) ? body.latitude : null,
    longitude: finite(body?.longitude) ? body.longitude : null,
    elevation_m: finite(body?.elevation) ? body.elevation : null,
    timezone: body?.timezone ?? null,
    read_at: new Date(now).toISOString(),
    hours: all.length,
    past: all.filter((r) => r.kind === "past").length,
    forecast: all.filter((r) => r.kind === "forecast").length,
    first: all[0]?.time ?? null,
    last: all[all.length - 1]?.time ?? null,
    units: Object.fromEntries(Object.entries(FIELDS).map(([name, f]) => [name, f.unit])),
    url,
    licence: "CC BY 4.0, Open-Meteo.com",
  };
}

/** The sector a direction falls in, of `n` sectors (4, 8 or 16) centred on north. */
export function sectorOfWind(direction, n = 16) {
  if (!finite(direction)) return null;
  if (![4, 8, 16].includes(n)) throw new Error("a wind rose has 4, 8 or 16 sectors");
  const width = 360 / n;
  const i = Math.round((((direction % 360) + 360) % 360) / width) % n;
  return SECTORS[i * (16 / n)];
}

/** The speed class of a speed in m/s (see `SPEED_CLASSES`), or `null` when it was not read. */
export function speedClass(speed) {
  if (!finite(speed)) return null;
  if (speed < CALM_BELOW) return "calm";
  const i = SPEED_EDGES.findIndex((edge) => speed < edge);
  return SPEED_CLASSES[(i === -1 ? SPEED_EDGES.length : i) + 1];
}

/**
 * The answer as one row per hour.
 *
 * `now` (milliseconds) is the instant of reading, the present when left out. `longitude` is
 * the one the solar clock is taken at: the grid point the provider answered for, unless given.
 *
 * A row: `record` (`hour|<time>`), `time` (UTC, `2026-12-31T12:00Z`), `date` and `hour_of_day`
 * (UTC), `solar_date` and `solar_hour` (local mean solar time, decimal hours: UTC plus
 * longitude / 15 h), `temperature` (°C), `humidity` (%), `dew_point` (°C), `pressure` (hPa, at
 * the ground), `wind_speed` (m/s), `wind_direction` (degrees the wind blows from), `gust`
 * (m/s), `sector` (one of `SECTORS`; `null` when the hour is calm or the wind was not read),
 * `speed_class` (one of `SPEED_CLASSES`; `null` when the speed was not read), `shortwave`,
 * `direct`, `diffuse`, `dni` (W/m², means over the hour before), `cloud` (%), `rain` (mm over
 * the hour before) and `kind`: `"past"` when the hour is not after `now`, else `"forecast"`.
 *
 * A value that was not read is `null`, never zero.
 */
export function surfaceRows(body, { now = Date.now(), longitude } = {}) {
  const hourly = body?.hourly;
  if (!hourly || !Array.isArray(hourly.time)) throw new Error("the response has no hourly block");
  const offset = finite(body.utc_offset_seconds) ? body.utc_offset_seconds : 0;
  const lon = finite(longitude) ? longitude : finite(body.longitude) ? body.longitude : null;
  const solarShift = lon === null ? null : (lon / 15) * 3600000;

  return hourly.time.map((t, i) => {
    const time = instant(t, offset);
    const ms = Date.parse(time);
    const utc = new Date(ms).toISOString();
    const sun = solarShift === null ? null : new Date(ms + solarShift);
    const read = (name) => {
      const x = hourly[FIELDS[name].param]?.[i];
      return finite(x) ? x : null;
    };
    const wind_speed = read("wind_speed");
    const wind_direction = read("wind_direction");
    const speed_class = speedClass(wind_speed);
    return {
      record: `hour|${time}`,
      time,
      date: utc.slice(0, 10),
      hour_of_day: Number(utc.slice(11, 13)),
      solar_date: sun ? sun.toISOString().slice(0, 10) : null,
      solar_hour: sun ? round(sun.getUTCHours() + sun.getUTCMinutes() / 60 + sun.getUTCSeconds() / 3600, 2) : null,
      temperature: read("temperature"),
      humidity: read("humidity"),
      dew_point: read("dew_point"),
      pressure: read("pressure"),
      wind_speed,
      wind_direction,
      gust: read("gust"),
      sector: speed_class === null || speed_class === "calm" ? null : sectorOfWind(wind_direction),
      speed_class,
      shortwave: read("shortwave"),
      direct: read("direct"),
      diffuse: read("diffuse"),
      dni: read("dni"),
      cloud: read("cloud"),
      rain: read("rain"),
      kind: ms <= now ? "past" : "forecast",
    };
  });
}

/**
 * The wind rose of some hours: how many fell in each sector and speed class.
 *
 * `rows` are `surfaceRows` (filter them first for a season, the daytime, the past only).
 * `sectors` is 16, 8 or 4. Returns `{rows, directed, calm, missing, total}`:
 *
 * - `rows`: one per sector and speed class above calm, empty ones included so that every rose
 *   has the same cells: `{record (rose|<sector>|<class>), sector, bearing (the sector's centre,
 *   degrees), speed_class, hours, share}`. `share` is `hours / directed`, so the shares add to
 *   1 over the hours that have a direction; it is `null` when no hour has one.
 * - `directed`: hours with a speed of at least `CALM_BELOW` and a direction.
 * - `calm`: hours with a speed under `CALM_BELOW`. They are in no sector.
 * - `missing`: hours whose speed or direction was not read.
 * - `total`: all three together.
 */
export function windRose(rows, { sectors = 16 } = {}) {
  if (![4, 8, 16].includes(sectors)) throw new Error("a wind rose has 4, 8 or 16 sectors");
  const names = SECTORS.filter((_, i) => i % (16 / sectors) === 0);
  const classes = SPEED_CLASSES.slice(1);
  const counts = new Map();
  let directed = 0;
  let calm = 0;
  let missing = 0;
  for (const r of rows) {
    const cls = speedClass(r.wind_speed);
    if (cls === "calm") {
      calm += 1;
    } else if (cls === null || !finite(r.wind_direction)) {
      missing += 1;
    } else {
      const key = `${sectorOfWind(r.wind_direction, sectors)}|${cls}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      directed += 1;
    }
  }
  const out = [];
  names.forEach((sector, i) => {
    for (const speed_class of classes) {
      const hours = counts.get(`${sector}|${speed_class}`) ?? 0;
      out.push({ record: `rose|${sector}|${speed_class}`, sector, bearing: (i * 360) / sectors, speed_class, hours, share: directed ? hours / directed : null });
    }
  });
  return { rows: out, directed, calm, missing, total: directed + calm + missing };
}

/**
 * The grid day × hour of the day for one field, for a heat map: `[{record, date, hour, value,
 * kind}]`, one cell per row, in the rows' order.
 *
 * `clock: "solar"` (the default) places a row by the local mean solar time, so noon is the
 * middle of the day at the place: `date` is the row's `solar_date` and `hour` the whole hour
 * its `solar_hour` falls in. `clock: "utc"` uses `date` and `hour_of_day`. One hour apart in
 * UTC is one hour apart on either clock, so no two rows share a cell.
 *
 * `value` is the field as read, `null` where it was not. ⚠️ A radiation or rain value is the
 * mean or sum over the hour BEFORE the row's instant, so a cell labelled 12 holds 11 to 12.
 */
export function dayHour(rows, field, { clock = "solar" } = {}) {
  if (clock !== "solar" && clock !== "utc") throw new Error("the clock is \"solar\" or \"utc\"");
  return rows.map((r) => {
    const solar = clock === "solar";
    const value = r[field];
    return {
      record: r.record,
      date: solar ? r.solar_date : r.date,
      hour: solar ? (finite(r.solar_hour) ? Math.floor(r.solar_hour) : null) : r.hour_of_day,
      value: finite(value) ? value : null,
      kind: r.kind,
    };
  });
}
