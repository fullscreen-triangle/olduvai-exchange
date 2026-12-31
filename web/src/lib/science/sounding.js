/**
 * The air above the place at several heights, as a weather model gives it: a sounding.
 *
 * # ⭐ What this reads, and what it is not
 *
 * Open-Meteo's forecast API returns a model's temperature, humidity, dew point, wind and height
 * on surfaces of constant pressure, hour by hour. One hour's column of those is what a vertical
 * profile, a skew-T log-P diagram, a tephigram, a hodograph and a time–height section are drawn
 * from, and what the weather engine's four sounding tools take.
 *
 * ⚠️ It is a weather **model's** column (its analysis and its forecast), for the model's grid
 * cell. It is not a balloon and not a station: nothing was measured at these heights over this
 * place. `source.basis` says "a weather model" and every row's record starts with `sounding|`,
 * which `source` explains.
 *
 * # What the model really returns for Skukuza (read 2026-12-31)
 *
 * Asked for 32 levels (1000 to 30 hPa) at −25.0197, 31.4969, three models answered for the grid
 * points below, each with the ground at 361 m:
 *
 * | model | grid point | levels with values |
 * |---|---|---|
 * | `gfs_seamless` | −25.0114, 31.5234 | all 32 |
 * | `icon_seamless` | −25.0690, 31.4835 | 19: 1000 975 950 925 900 850 800 700 600 500 400 300 250 200 150 100 70 50 30 |
 * | `ecmwf_ifs025` | −25.0000, 31.5000 | 13: 1000 925 850 700 600 500 400 300 250 200 150 100 50 |
 *
 * A level a model does not carry comes back as a column of nulls. Such a level is left out of
 * every hour and named in `source.levels_missing`; it is never filled from its neighbours.
 *
 * ⚠️ **The lowest levels lie under the ground.** Over the 72 hours read from GFS the surface
 * pressure was 962.4 to 976.3 hPa. The 1000 hPa surface (at 16 to 153 m) was under the 361 m
 * ground in every hour. The 975 hPa surface (at 237 to 372 m) was under it in 60 of the 72
 * hours and just above it in the other 12, so the mark is made hour by hour and is not a
 * property of the level. 950 hPa (at 474 to 597 m) was in the air throughout. The model still
 * prints values for a level under the ground, extrapolated downward (41.5 °C at 1000 hPa where
 * the air at 2 m had 41.4 °C). Those levels are kept and marked `below_ground: true`; they are
 * not air and must not be drawn as air.
 *
 * A level is marked below the ground when its height is less than the ground's height, or its
 * pressure is not less than the surface pressure of that hour; either mark is enough. (The two
 * marks disagreed in 2 of 2304 level-hours, both at 975 hPa within a metre of the ground.)
 * ⚠️ The level heights are geopotential heights and the ground's is a geometric height from the
 * provider's terrain model. They are compared as given: at 361 m and this latitude the two
 * differ by under a metre, against 240 m between the levels.
 *
 * # The surface, and the model's own figures
 *
 * The same request asks for the model's surface pressure with the air at 2 m and the wind at
 * 10 m (`hours[].surface`), because a parcel "from the surface" starts there and not at
 * 950 hPa, and for the model's own diagnosed instability figures (`hours[].diagnosed`), so a
 * chart can set the engine's band beside what the model says about itself. ⚠️ The model's
 * parcel and method are its own and are not stated in the answer, so the two are not expected
 * to be equal, and neither is a check of the other. ⚠️ The model prints its inhibition as a
 * positive number (0 to 344 J/kg over the hours read); the engine's is zero or negative.
 *
 * # ⭐ The engine's `profile`, as found
 *
 * `describe()` gives the four sounding tools (`precipitable-water`, `freezing-level`,
 * `convective-energy`, `lifted-index`) one input, `profile`, of kind `object`, with this shape
 * in the manifest's own words:
 *
 * > a list of levels from the surface up, pressures strictly falling: {pressure,
 * > temperature_low, temperature_high, dew_point_low, dew_point_high}; pressure in Pa,
 * > temperatures in K
 *
 * So `evaluate(tool, {profile: [{pressure: 96710, temperature_low: 314.5, temperature_high:
 * 314.6, dew_point_low: 285.4, dew_point_high: 285.5}, …]})`. Tried under Node with the vendored
 * engine and a real column, all four answer with values. What the engine says when the shape
 * is wrong, verbatim:
 *
 * - no `profile`: `absent: stage; needs a value for \`profile\``
 * - fewer than two levels: `unsupported: model; needs a profile of at least two levels`
 * - pressures not falling: `unsupported: model; needs a profile whose pressures are positive
 *   and fall strictly from the first level`
 * - `lifted-index` on a column that stops below 500 hPa: `unsupported: model; needs a profile
 *   from below to at or above 500 hPa`
 *
 * The pressure of a level is one number, not a band. The engine's parcel rises from the
 * **first** level given (its convention `sounding.parcel`), and its freezing-level height is
 * counted from that first level, not from the sea. A dew point printed a tenth above its
 * temperature (GFS does this near 175 hPa) is taken by the engine without a refusal.
 *
 * ⚠️ Where the parcel is nowhere buoyant the engine answers CAPE 0 and a CIN that is the whole
 * negative area up the column: −4,600 to −4,800 J/kg for the night hour of the fixture with
 * the column ending at 100 hPa, about −23,000 J/kg with it ending at 30 hPa. That is the
 * engine's answer by its stated method and it is kept as given. It is not an energy that a
 * little heating would overcome, and a chart's scale has to expect it.
 *
 * `engineProfile` therefore starts at the surface when the hour has one, then takes each level
 * in the air above it. A level whose temperature or dew point was not read is left out. The
 * band of a value is half the provider's last printed digit either side (0.1 °C, so ±0.05 K),
 * as `lib/gdw/forecast.js` widens a value. ⚠️ That band is the rounding of the print only: it
 * says nothing about how far the model is from the weather.
 *
 * # Whose formulas
 *
 * - Dew point: the **provider's** own column (`dew_point_<level>hPa`); the answer does not say
 *   how it was made. Not the engine's `dew-point` tool and not a formula here. In the fixture
 *   it lies inside the engine's band for the same temperature and humidity at all 90 levels,
 *   and the tests hold that.
 * - Potential temperature: θ = T (1000 hPa / p)^(2/7), the method the engine states for its
 *   `potential-temperature` tool, written out here because the rows are built without the
 *   engine. The tests hold the two equal.
 * - Wind components: u = −s sin d, v = −s cos d, the method the engine states for
 *   `wind-components`. `d` is the direction the wind blows **from**, clockwise from true north;
 *   `u` is positive towards the east and `v` towards the north. A wind from due west has
 *   u = +s, v = 0.
 * - Lapse: −(T above − T) / (z above − z), in K per km, from the provider's temperatures and
 *   heights. Positive where the air cools upward.
 * - Indices (precipitable water, freezing level, convective energy and inhibition, lifted
 *   index): the engine's, and only the engine's. A refusal keeps the engine's sentence.
 * - The background lines of the two diagrams: saturation vapour pressure after Bolton (1980,
 *   eq. 10), and the saturated adiabat from the lapse-rate equation written out at
 *   `saturatedSlope` below, with its source, what it leaves out and how far it lies from the
 *   engine's parcel. They are drawn for the eye. No index is computed from them, and the
 *   engine uses its own (saturation after Murphy and Koop 2005, its own pseudo-adiabat).
 *
 * # Left out
 *
 * - Equivalent potential temperature per level: the engine has the tool
 *   (`equivalent-potential-temperature`); the rows here are built without the engine.
 * - Wind shear and helicity from the hodograph: no formula of this file's own is offered.
 * - A band on the level values in the rows: the rows carry the provider's value as printed;
 *   only `engineProfile` widens.
 *
 * # ⭐ The coordinates go to the provider and nowhere else
 *
 * This runs in the browser. The request carries the place's latitude and longitude (four
 * decimals), the field list, the model and the number of days. Nothing else, no key, and no
 * header but `accept`.
 *
 * Pure but for `fetchSounding` and `askOpenMeteo`. Tests: `node --test web/src/lib/science/sounding.test.mjs`.
 */

/** Pressure levels asked for by default, in hPa, from the ground up: the diagrams' usual range. */
export const LEVELS = Object.freeze([
  1000, 975, 950, 925, 900, 875, 850, 825, 800, 775, 750, 725, 700, 650, 600, 550, 500, 450, 400,
  350, 300, 275, 250, 225, 200, 175, 150, 125, 100,
]);

/** Three more levels the provider has, above the usual diagrams. Pass `levels` to ask for them. */
export const STRATOSPHERE = Object.freeze([70, 50, 30]);

/**
 * Models the reader was tried with. `levels` is how many of the 32 levels each returned for
 * Skukuza on 2026-12-31; it is a record of that reading, not a promise.
 */
export const MODELS = Object.freeze({
  gfs_seamless: { label: "NCEP GFS", levels: 32 },
  icon_seamless: { label: "DWD ICON", levels: 19 },
  ecmwf_ifs025: { label: "ECMWF IFS 0.25°", levels: 13 },
});

/** What is asked at every level: the name used here, and the provider's parameter stem. */
const LEVEL_FIELDS = Object.freeze({
  temperature: "temperature",
  relative_humidity: "relative_humidity",
  dew_point: "dew_point",
  wind_speed: "wind_speed",
  wind_direction: "wind_direction",
  height: "geopotential_height",
});

/** The model's surface: pressure at the ground, air at 2 m, wind at 10 m. */
const SURFACE_FIELDS = Object.freeze({
  pressure: "surface_pressure",
  temperature: "temperature_2m",
  relative_humidity: "relative_humidity_2m",
  dew_point: "dew_point_2m",
  wind_speed: "wind_speed_10m",
  wind_direction: "wind_direction_10m",
});

/**
 * The model's own diagnosed figures. A model that does not publish one returns nulls (ICON
 * and IFS return fewer of these than GFS), and the figure is then `null`.
 */
const DIAGNOSED_FIELDS = Object.freeze({
  cape: "cape",
  cin: "convective_inhibition",
  lifted_index: "lifted_index",
  freezing_level_height_m: "freezing_level_height",
  precipitable_water: "total_column_integrated_water_vapour",
  boundary_layer_height_m: "boundary_layer_height",
});

const TIMEOUT_MS = 20000;
const MAX_DAYS = 16;
const ZERO_C = 273.15;

const finite = (x) => typeof x === "number" && Number.isFinite(x);
// `+ 0` turns a negative zero into zero, so a table never prints "-0".
const round = (x, n = 2) => (finite(x) ? Math.round(x * 10 ** n) / 10 ** n + 0 : null);

/** The request URL, built in one place so a page can show exactly what was asked. */
export function soundingUrl({ latitude, longitude }, { model = "gfs_seamless", days = 3, levels = LEVELS } = {}) {
  if (!finite(latitude) || !finite(longitude)) throw new Error("a sounding needs a latitude and a longitude");
  const fields = [
    ...Object.values(SURFACE_FIELDS),
    ...Object.values(DIAGNOSED_FIELDS),
    ...levels.flatMap((l) => Object.values(LEVEL_FIELDS).map((stem) => `${stem}_${l}hPa`)),
  ];
  const n = Math.max(1, Math.min(MAX_DAYS, Math.round(days)));
  return (
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude.toFixed(4)}` +
    `&longitude=${longitude.toFixed(4)}&hourly=${fields.join(",")}&models=${model}` +
    `&forecast_days=${n}&wind_speed_unit=ms&timezone=GMT`
  );
}

/**
 * Ask Open-Meteo for a URL's JSON. Returns `{ok: true, body}` or `{ok: false, reason}`; never
 * throws. `surface.js` asks through this too.
 */
export async function askOpenMeteo(url, fetchImpl = globalThis.fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const r = await fetchImpl(url, { headers: { accept: "application/json" }, signal: controller.signal });
    if (!r.ok) {
      const text = await r.text().catch(() => "");
      const reason = /"reason"\s*:\s*"([^"]+)"/.exec(text)?.[1];
      return { ok: false, reason: reason ? `HTTP ${r.status}: ${reason}` : `HTTP ${r.status}` };
    }
    return { ok: true, body: await r.json() };
  } catch (e) {
    return { ok: false, reason: e?.name === "AbortError" ? "timed out" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch a model's sounding for a place. Returns `{ok: true, sounding}` (the shape of
 * `profilesFrom`) or `{ok: false, reason}`; never throws, the contract `fetchEnsemble` keeps.
 */
export async function fetchSounding(place, opts = {}, fetchImpl = globalThis.fetch) {
  let url;
  try {
    url = soundingUrl(place, opts);
  } catch (e) {
    return { ok: false, reason: e.message };
  }
  const got = await askOpenMeteo(url, fetchImpl);
  if (!got.ok) return got;
  try {
    return { ok: true, sounding: profilesFrom(got.body, { model: opts.model ?? "gfs_seamless", url }) };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

/** An hour of the answer as an instant: `2026-12-31T12:00Z`, or with the answer's offset. */
export function instant(time, offsetSeconds = 0) {
  if (!offsetSeconds) return `${time}Z`;
  const sign = offsetSeconds < 0 ? "-" : "+";
  const a = Math.abs(offsetSeconds);
  const hh = String(Math.floor(a / 3600)).padStart(2, "0");
  const mm = String(Math.floor((a % 3600) / 60)).padStart(2, "0");
  return `${time}${sign}${hh}:${mm}`;
}

/**
 * The answer as columns of air, one per hour, in SI.
 *
 * Returns `{source, hours}`. An hour is `{time, index, levels, surface, diagnosed}`:
 *
 * - `levels`, from the highest pressure to the lowest (the ground up), each `{pressure_hpa,
 *   height_m, temperature_k, relative_humidity (a fraction), dew_point_k, wind_speed (m/s),
 *   wind_direction (degrees the wind blows from, clockwise from true north), below_ground}`.
 *   `below_ground` is `true`, `false`, or `null` when neither the height nor the surface
 *   pressure was read to judge by.
 * - `surface`: `{pressure_hpa, height_m, temperature_k, relative_humidity, dew_point_k,
 *   wind_speed, wind_direction}` (air at 2 m, wind at 10 m, height the ground's), or `null`
 *   when the surface pressure was not read.
 * - `diagnosed`: the model's own `{cape, cin, lifted_index, freezing_level_height_m (above the
 *   sea), precipitable_water, boundary_layer_height_m}`, each `null` when not published.
 *
 * A value that was not read is `null`. A level with no temperature in any hour is left out and
 * named in `source.levels_missing`.
 */
export function profilesFrom(body, { model = "gfs_seamless", url = null } = {}) {
  const hourly = body?.hourly;
  if (!hourly || !Array.isArray(hourly.time)) throw new Error("the response has no hourly block");
  const offset = finite(body.utc_offset_seconds) ? body.utc_offset_seconds : 0;
  const elevation = finite(body.elevation) ? body.elevation : null;

  const asked = Object.keys(hourly)
    .map((k) => /^temperature_(\d+)hPa$/.exec(k)?.[1])
    .filter(Boolean)
    .map(Number)
    .sort((a, b) => b - a);
  const carried = (l) => (hourly[`temperature_${l}hPa`] ?? []).some(finite);
  const levels = asked.filter(carried);
  if (!levels.length) throw new Error("the response has no pressure level with a temperature");

  const at = (key, i) => {
    const x = hourly[key]?.[i];
    return finite(x) ? x : null;
  };
  const kelvin = (c) => (c === null ? null : round(c + ZERO_C, 2));
  const fraction = (pc) => (pc === null ? null : round(pc / 100, 4));

  const hours = hourly.time.map((t, i) => {
    const ps = at(SURFACE_FIELDS.pressure, i);
    const surface =
      ps === null
        ? null
        : {
            pressure_hpa: ps,
            height_m: elevation,
            temperature_k: kelvin(at(SURFACE_FIELDS.temperature, i)),
            relative_humidity: fraction(at(SURFACE_FIELDS.relative_humidity, i)),
            dew_point_k: kelvin(at(SURFACE_FIELDS.dew_point, i)),
            wind_speed: at(SURFACE_FIELDS.wind_speed, i),
            wind_direction: at(SURFACE_FIELDS.wind_direction, i),
          };
    const diagnosed = {};
    for (const [name, key] of Object.entries(DIAGNOSED_FIELDS)) diagnosed[name] = at(key, i);
    return {
      time: instant(t, offset),
      index: i,
      levels: levels.map((l) => {
        const height = at(`${LEVEL_FIELDS.height}_${l}hPa`, i);
        const under = height !== null && elevation !== null ? height < elevation : null;
        const heavier = ps !== null ? l >= ps : null;
        return {
          pressure_hpa: l,
          height_m: height,
          temperature_k: kelvin(at(`${LEVEL_FIELDS.temperature}_${l}hPa`, i)),
          relative_humidity: fraction(at(`${LEVEL_FIELDS.relative_humidity}_${l}hPa`, i)),
          dew_point_k: kelvin(at(`${LEVEL_FIELDS.dew_point}_${l}hPa`, i)),
          wind_speed: at(`${LEVEL_FIELDS.wind_speed}_${l}hPa`, i),
          wind_direction: at(`${LEVEL_FIELDS.wind_direction}_${l}hPa`, i),
          below_ground: under === null && heavier === null ? null : under === true || heavier === true,
        };
      }),
      surface,
      diagnosed,
    };
  });

  return {
    source: {
      provider: "Open-Meteo forecast API",
      model,
      model_label: MODELS[model]?.label ?? model,
      // ⭐ What the values are: a model's, for its grid cell. Not a balloon, not a station.
      basis: "a weather model",
      what: "a weather model's analysis and forecast on pressure levels for its grid cell; not a balloon and not a station",
      // The grid point the provider answered for, which is not the place asked for.
      latitude: finite(body.latitude) ? body.latitude : null,
      longitude: finite(body.longitude) ? body.longitude : null,
      elevation_m: elevation,
      timezone: body.timezone ?? null,
      utc_offset_seconds: offset,
      levels,
      levels_missing: asked.filter((l) => !carried(l)),
      hours: hours.length,
      first: hours[0]?.time ?? null,
      last: hours[hours.length - 1]?.time ?? null,
      url,
      licence: "CC BY 4.0, Open-Meteo.com",
    },
    hours,
  };
}

/**
 * Eastward and northward wind from a speed and the direction the wind blows from.
 *
 * u = −s sin d, v = −s cos d: the method the engine states for `wind-components`. `u` is
 * positive towards the east, `v` towards the north, so a wind from due west (270°) is
 * `{u: +s, v: 0}` and a wind from due north is `{u: 0, v: −s}`. Rounded to a millionth of a
 * metre per second, far under the provider's 0.01. `null` for both when either was not read.
 */
export function windComponents(speed, direction) {
  if (!finite(speed) || !finite(direction)) return { u: null, v: null };
  const d = (direction * Math.PI) / 180;
  return { u: round(-speed * Math.sin(d), 6), v: round(-speed * Math.cos(d), 6) };
}

// R_d / c_pd, the ratio the engine's `potential-temperature` states, and its reference pressure
// (its convention `theta.reference-pressure`, 1000 hPa).
const KAPPA = 2 / 7;
const P_REF = 1000;

/** θ = T (1000 hPa / p)^(2/7), in K. The engine's stated method; `null` when either is missing. */
export function potentialTemperature(temperatureK, pressureHpa) {
  if (!finite(temperatureK) || !finite(pressureHpa) || pressureHpa <= 0) return null;
  return temperatureK * (P_REF / pressureHpa) ** KAPPA;
}

/**
 * Which hours of `all` to keep. `hours` may be left out (all), a number `n` (the first `n`),
 * or a list of positions (numbers) and times (strings, as `hours[].time`).
 */
function pick(all, hours) {
  if (hours === undefined || hours === null) return all;
  if (typeof hours === "number") return all.slice(0, Math.max(0, hours));
  const want = new Set(hours);
  return all.filter((h) => want.has(h.index) || want.has(h.time));
}

const hoursBetween = (from, to) => round((Date.parse(to) - Date.parse(from)) / 3600000, 2);

/**
 * The columns as flat rows for charts: one row per hour and level.
 *
 * `hours` chooses the hours (see `pick`: all, the first `n`, or a list). `surface: true` adds
 * one row per hour for the model's surface (`kind: "surface"`, record `sounding|<time>|surface`).
 *
 * A row: `record` (`sounding|<time>|<hPa>`), `time`, `hour` (hours from the first hour of the
 * answer, whichever hours are kept), `kind` (`"level"` or `"surface"`), `pressure` (hPa),
 * `height` (m above the sea), `temperature` (°C), `dew_point` (°C), `humidity` (%),
 * `wind_speed` (m/s), `wind_direction` (degrees the wind blows from), `u`, `v` (m/s, positive
 * towards east and north), `potential_temperature` (K), `lapse` (K per km to the next level
 * above, positive where the air cools upward) and `below_ground`.
 *
 * ⚠️ A level below the ground keeps the values the model printed and is marked; its `lapse` is
 * `null`, because a difference taken from an extrapolated value is not the air's. `lapse` is
 * also `null` at the top level and where a temperature or a height was not read.
 */
export function soundingRows(profiles, { hours, surface = false } = {}) {
  const first = profiles.hours[0]?.time;
  const rows = [];
  for (const h of pick(profiles.hours, hours)) {
    const hour = hoursBetween(first, h.time);
    const column = surface && h.surface ? [{ ...h.surface, surface: true, below_ground: false }, ...h.levels] : h.levels;
    column.forEach((l, i) => {
      // The next level above that is in the air and has what a lapse needs.
      const above = l.below_ground === false ? column.slice(i + 1).find((a) => a.below_ground === false && a.pressure_hpa < l.pressure_hpa) : null;
      const lapse =
        above && finite(l.temperature_k) && finite(above.temperature_k) && finite(l.height_m) && finite(above.height_m) && above.height_m > l.height_m
          ? (-(above.temperature_k - l.temperature_k) / (above.height_m - l.height_m)) * 1000
          : null;
      const { u, v } = windComponents(l.wind_speed, l.wind_direction);
      rows.push({
        record: `sounding|${h.time}|${l.surface ? "surface" : l.pressure_hpa}`,
        time: h.time,
        hour,
        kind: l.surface ? "surface" : "level",
        pressure: l.pressure_hpa,
        height: l.height_m,
        temperature: finite(l.temperature_k) ? round(l.temperature_k - ZERO_C, 2) : null,
        dew_point: finite(l.dew_point_k) ? round(l.dew_point_k - ZERO_C, 2) : null,
        humidity: finite(l.relative_humidity) ? round(l.relative_humidity * 100, 1) : null,
        wind_speed: l.wind_speed,
        wind_direction: l.wind_direction,
        u: round(u, 3),
        v: round(v, 3),
        potential_temperature: round(potentialTemperature(l.temperature_k, l.pressure_hpa), 2),
        lapse: round(lapse, 2),
        below_ground: l.below_ground,
      });
    });
  }
  return rows;
}

// ── the engine's sounding tools ──────────────────────────────────────────────────────────

/** The provider prints temperatures and dew points to 0.1 °C; half of it widens each end. */
export const QUANTUM_K = 0.1;

/**
 * Where an hour's engine profile starts: `{from, pressure_hpa, height_m}`, with `from` either
 * `"surface"` or the first level in the air (`"950 hPa"`), or `null` when the hour has neither.
 * The engine's parcel rises from here and its freezing-level height is counted from here.
 */
export function profileBase(hourProfile) {
  const usable = (l) => finite(l?.temperature_k) && finite(l?.dew_point_k) && finite(l?.pressure_hpa);
  if (usable(hourProfile.surface)) return { from: "surface", pressure_hpa: hourProfile.surface.pressure_hpa, height_m: hourProfile.surface.height_m };
  const l = hourProfile.levels.find((x) => x.below_ground === false && usable(x));
  return l ? { from: `${l.pressure_hpa} hPa`, pressure_hpa: l.pressure_hpa, height_m: l.height_m } : null;
}

/**
 * The `profile` input of the engine's sounding tools for one hour (see the header for the
 * shape and how it was found): the surface first when the hour has one, then every level in
 * the air above it, pressures strictly falling, in Pa and K.
 *
 * Each temperature and dew point is the band `value ± quantum / 2`. A level whose temperature
 * or dew point was not read is left out, not filled. Levels below the ground are left out.
 * ⚠️ The pressure is a point, as the engine takes it: the rounding of the surface pressure
 * (printed to 0.1 hPa) is not carried.
 *
 * May return fewer than two levels; the engine then refuses in its own words.
 */
export function engineProfile(hourProfile, { quantum = QUANTUM_K } = {}) {
  const half = quantum / 2;
  // Rounded to a millionth of a kelvin, only to shed the binary tail of the subtraction.
  const band = (l) => ({
    pressure: Math.round(l.pressure_hpa * 1000) / 10,
    temperature_low: round(l.temperature_k - half, 6),
    temperature_high: round(l.temperature_k + half, 6),
    dew_point_low: round(l.dew_point_k - half, 6),
    dew_point_high: round(l.dew_point_k + half, 6),
  });
  const usable = (l) => finite(l?.temperature_k) && finite(l?.dew_point_k) && finite(l?.pressure_hpa);
  const out = [];
  if (usable(hourProfile.surface)) out.push(band(hourProfile.surface));
  for (const l of hourProfile.levels) {
    if (l.below_ground !== false || !usable(l)) continue;
    if (out.length && l.pressure_hpa * 100 >= out[out.length - 1].pressure) continue;
    out.push(band(l));
  }
  return out;
}

/**
 * The indices the engine gives for a column: which tool, which of its output slots, the unit
 * the row is written in and the divisor from the engine's unit to it, and the model's own
 * figure for the same thing where it publishes one (`sign` turns the model's figure to the
 * engine's sign).
 *
 * ⚠️ `freezing_level_height` is counted by the engine from the first level of the profile, not
 * from the sea; a row's `base_height` is that first level's height.
 */
export const INDICES = Object.freeze([
  { index: "precipitable_water", tool: "precipitable-water", slot: "precipitable_water", unit: "kg/m²", per: 1, diagnosed: "precipitable_water" },
  { index: "freezing_level_pressure", tool: "freezing-level", slot: "freezing_level_pressure", unit: "hPa", per: 100, diagnosed: null },
  { index: "freezing_level_height", tool: "freezing-level", slot: "freezing_level_height", unit: "m", per: 1, diagnosed: "freezing_level_height_m" },
  { index: "cape", tool: "convective-energy", slot: "cape", unit: "J/kg", per: 1, diagnosed: "cape" },
  { index: "cin", tool: "convective-energy", slot: "cin", unit: "J/kg", per: 1, diagnosed: "cin", sign: -1 },
  { index: "lifted_index", tool: "lifted-index", slot: "lifted_index", unit: "K", per: 1, diagnosed: "lifted_index" },
]);

/**
 * What the engine says about each hour's column: one row per hour and index.
 *
 * `engine` is the wrapped weather engine (`lib/gdw/engine.js:wrap`). `hours` chooses the hours
 * as in `soundingRows`. ⚠️ Each hour costs four engine calls, about 0.2 s together under Node
 * for a 28-level column (the convective energy integrates a pseudo-adiabat at every corner of
 * the bands), and the calls do not yield. Ask for the hours a chart draws, a few at a time,
 * not for every hour of sixteen days at once.
 *
 * A row: `record` (`index|<time>|<index>`), `time`, `hour`, `index`, `low`, `high`, `unit`,
 * `status`, `sentence`, `tool`, `from` (where the profile starts: `"surface"` or a level),
 * `base_height` (that start's height above the sea, m), `levels` (how many levels the engine
 * was given) and `diagnosed` (the weather model's own figure for the same index, `null` when
 * it publishes none).
 *
 * - `status: "band"`: `low` and `high` are the engine's band, in `unit`. The only arithmetic
 *   done here is Pa to hPa for the freezing level's pressure.
 * - `status: "refused"`: `low` and `high` are `null` and `sentence` is the engine's refusal,
 *   word for word. No sentence is written here in the engine's name.
 * - `status: "failed"`: the call itself threw; `sentence` is `null` and `error` says what.
 *
 * ⚠️ `diagnosed` is the model's figure by the model's own parcel and method, which the answer
 * does not state. Two things are done to it so that it reads beside the engine's: for the
 * freezing level's height the model counts from the sea, so `base_height` is taken off; and
 * the model prints inhibition as a positive number, so its sign is turned. It is shown beside
 * the band, not as a check of it.
 */
export function indicesRows(profiles, engine, { hours } = {}) {
  const first = profiles.hours[0]?.time;
  const rows = [];
  for (const h of pick(profiles.hours, hours)) {
    const profile = engineProfile(h);
    const base = profileBase(h);
    const hour = hoursBetween(first, h.time);
    const answers = new Map();
    for (const spec of INDICES) {
      if (!answers.has(spec.tool)) {
        try {
          answers.set(spec.tool, engine.evaluate(spec.tool, { profile }));
        } catch (e) {
          answers.set(spec.tool, { failed: e?.message ?? String(e) });
        }
      }
      const a = answers.get(spec.tool);
      const low = a?.values?.[`${spec.slot}_low`];
      const high = a?.values?.[`${spec.slot}_high`];
      let diagnosed = spec.diagnosed ? (h.diagnosed?.[spec.diagnosed] ?? null) : null;
      if (spec.index === "freezing_level_height" && diagnosed !== null) diagnosed = finite(base?.height_m) ? diagnosed - base.height_m : null;
      if (spec.sign && diagnosed !== null) diagnosed = spec.sign * diagnosed + 0;
      const row = {
        record: `index|${h.time}|${spec.index}`,
        time: h.time,
        hour,
        index: spec.index,
        low: null,
        high: null,
        unit: spec.unit,
        status: "failed",
        sentence: null,
        tool: spec.tool,
        from: base?.from ?? null,
        base_height: base?.height_m ?? null,
        levels: profile.length,
        diagnosed,
      };
      if (finite(low) && finite(high)) {
        // Twelve significant digits keep every digit the engine printed (it prints nine) and
        // shed the binary tail a division by 100 leaves.
        row.low = Number((low / spec.per).toPrecision(12));
        row.high = Number((high / spec.per).toPrecision(12));
        row.status = "band";
      } else if (typeof a?.refused === "string") {
        row.status = "refused";
        row.sentence = a.refused;
      } else {
        row.error = a?.failed ?? "the engine answered with neither values nor a refusal";
      }
      rows.push(row);
    }
  }
  return rows;
}

// ── the thermodynamic diagrams ───────────────────────────────────────────────────────────
//
// Geometry only: where a temperature at a pressure falls on the paper, and the paper's ruled
// lines. Everything is in a unit square with `y` growing UPWARD (0 at the bottom pressure, 1
// at the top); a chart that draws downward, as SVG does, uses `1 − y`.
//
// ⚠️ The ruled lines are background. Their formulas are this file's, stated below with their
// sources, and they are not the engine's: the engine takes saturation after Murphy and Koop
// (2005) and integrates its own pseudo-adiabat. No index is computed from these lines.

// Bolton (1980), "The computation of equivalent potential temperature", Mon. Wea. Rev. 108,
// eq. 10: e_s = 6.112 exp(17.67 t / (t + 243.5)) hPa, t in °C (he gives it for −35 to 35 °C).
const saturationHpa = (tC) => 6.112 * Math.exp((17.67 * tC) / (tC + 243.5));
// The same equation solved for t (Bolton's eq. 11 is this, rearranged): the dew point of a
// vapour pressure.
const dewPointOf = (eHpa) => {
  const x = Math.log(eHpa / 6.112);
  return (243.5 * x) / (17.67 - x);
};

// Constants of the saturated adiabat. R_d as Bolton gives it; c_pd = R_d / (2/7) so that the
// dry adiabats here are the engine's; L_v at 0 °C, held constant (which is the approximation);
// ε the ratio of the molar masses of water and dry air.
const RD = 287.04; // J/(kg K)
const CPD = RD / KAPPA; // 1004.64 J/(kg K)
const LV = 2.501e6; // J/kg
const EPSILON = 0.622;

/** Saturation mixing ratio, kg/kg: r_s = ε e_s / (p − e_s). */
const saturationMixingRatio = (tK, pHpa) => {
  const e = saturationHpa(tK - ZERO_C);
  return (EPSILON * e) / (pHpa - e);
};

/**
 * dT/d(ln p) along a saturated (pseudo-) adiabat:
 *
 *   dT/dp = (1/p) (R_d T + L_v r_s) / (c_pd + L_v² r_s ε / (R_d T²))
 *
 * The form MetPy integrates in `moist_lapse`, which it takes from Bakhshaii and Stull (2013),
 * "Saturated pseudoadiabats: a noniterative approximation", J. Appl. Meteor. Climatol. 52.
 * It leaves out the heat carried by the vapour and the condensate and holds L_v constant, so
 * it is an approximation of the pseudo-adiabat, for a ruled line and nothing else. Measured
 * against the engine's own parcel (a saturated parcel lifted from 1000 to 500 hPa through
 * `lifted-index`), this line at 500 hPa is 0.21 K colder for 0 °C at 1000 hPa, 0.09 K colder
 * for 10 °C, 0.27 K warmer for 20 °C and 0.54 K warmer for 28 °C. Above 500 hPa it was not
 * compared.
 */
const saturatedSlope = (lnP, tK) => {
  const rs = saturationMixingRatio(tK, Math.exp(lnP));
  return (RD * tK + LV * rs) / (CPD + (LV * LV * rs * EPSILON) / (RD * tK * tK));
};

/** `n + 1` pressures from `from` to `to`, evenly spaced in the logarithm. */
function pressures(from, to, n) {
  const a = Math.log(from);
  const b = Math.log(to);
  return Array.from({ length: n + 1 }, (_, i) => Math.exp(a + ((b - a) * i) / n));
}

/** A dry adiabat as `[{temperature (°C), pressure (hPa)}]`: T = θ (p / 1000)^(2/7). */
function dryAdiabatLine(thetaK, { pBottom, pTop, steps }) {
  return pressures(pBottom, pTop, steps).map((p) => ({ temperature: thetaK * (p / P_REF) ** KAPPA - ZERO_C, pressure: p }));
}

/**
 * A saturated adiabat as `[{temperature, pressure}]`, named by the temperature it has at
 * 1000 hPa (its wet-bulb potential temperature, °C). Fourth-order Runge–Kutta in ln p, eight
 * substeps to each point, from 1000 hPa up to the top and down to the bottom.
 */
function moistAdiabatLine(thetaWC, { pBottom, pTop, steps }) {
  const SUB = 8;
  const walk = (toP, n) => {
    const out = [];
    let lnP = Math.log(P_REF);
    let t = thetaWC + ZERO_C;
    const h = (Math.log(toP) - lnP) / (n * SUB);
    for (let i = 1; i <= n * SUB; i += 1) {
      const k1 = saturatedSlope(lnP, t);
      const k2 = saturatedSlope(lnP + h / 2, t + (h / 2) * k1);
      const k3 = saturatedSlope(lnP + h / 2, t + (h / 2) * k2);
      const k4 = saturatedSlope(lnP + h, t + h * k3);
      t += (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
      lnP += h;
      if (i % SUB === 0) out.push({ temperature: t - ZERO_C, pressure: Math.exp(lnP) });
    }
    return out;
  };
  const below = pBottom > P_REF ? walk(pBottom, Math.max(1, Math.round(steps / 20))).reverse() : [];
  return [...below, { temperature: thetaWC, pressure: P_REF }, ...walk(pTop, steps)];
}

/**
 * A line of constant saturation mixing ratio as `[{temperature, pressure}]`: at each pressure
 * the temperature at which air holding `gPerKg` grams of vapour per kilogram of dry air is
 * saturated. e = r p / (ε + r), then Bolton's equation solved for the temperature.
 */
function mixingRatioLine(gPerKg, { pBottom, pTop, steps }) {
  const r = gPerKg / 1000;
  return pressures(pBottom, pTop, steps).map((p) => ({ temperature: dewPointOf((r * p) / (EPSILON + r)), pressure: p }));
}

const SKEW_DEFAULTS = Object.freeze({ pBottom: 1050, pTop: 100, tMin: -40, tMax: 50, skew: 1, steps: 60 });

/**
 * The skew-T log-P diagram.
 *
 * `y = ln(pBottom / p) / ln(pBottom / pTop)`: the logarithm of pressure, upward. `x = (T −
 * tMin) / (tMax − tMin) + skew · y`: temperature across the bottom edge, pushed to the right
 * with height. With `skew: 1` an isotherm rises one unit of `x` per unit of `y`: 45° when the
 * unit square is drawn square. Options (all optional): `pBottom` 1050 and `pTop` 100 hPa,
 * `tMin` −40 and `tMax` 50 °C along the bottom edge, `skew` 1, `steps` 60 per curve.
 *
 * ⚠️ A point may fall outside the unit square (cold air low down falls to the left of it, any
 * pressure outside the range above or below it); a chart clips. `point` is `null` when the
 * temperature or the pressure was not read.
 *
 * - `point(temperatureC, pressureHpa, opts)` → `{x, y}`.
 * - `isotherm(temperatureC, opts)` → two points: straight, and every isotherm parallel.
 * - `isobar(pressureHpa, opts)` → two points: level, from `x = 0` to `x = 1`.
 * - `dryAdiabat(thetaK, opts)` → the line of potential temperature `thetaK`, as points
 *   `{x, y, temperature, pressure}`.
 * - `moistAdiabat(thetaW_C, opts)` → the saturated adiabat that has `thetaW_C` at 1000 hPa
 *   (see `saturatedSlope` for the equation, its source and what it leaves out).
 * - `mixingRatio(gPerKg, opts)` → the line of saturation mixing ratio `gPerKg` g/kg.
 */
export const skewT = Object.freeze({
  defaults: SKEW_DEFAULTS,
  point(temperatureC, pressureHpa, opts) {
    if (!finite(temperatureC) || !finite(pressureHpa) || pressureHpa <= 0) return null;
    const o = { ...SKEW_DEFAULTS, ...opts };
    const y = Math.log(o.pBottom / pressureHpa) / Math.log(o.pBottom / o.pTop);
    return { x: (temperatureC - o.tMin) / (o.tMax - o.tMin) + o.skew * y, y };
  },
  isotherm(temperatureC, opts) {
    const o = { ...SKEW_DEFAULTS, ...opts };
    return [skewT.point(temperatureC, o.pBottom, o), skewT.point(temperatureC, o.pTop, o)];
  },
  isobar(pressureHpa, opts) {
    const o = { ...SKEW_DEFAULTS, ...opts };
    const y = Math.log(o.pBottom / pressureHpa) / Math.log(o.pBottom / o.pTop);
    return [{ x: 0, y }, { x: 1, y }];
  },
  dryAdiabat(thetaK, opts) {
    const o = { ...SKEW_DEFAULTS, ...opts };
    return dryAdiabatLine(thetaK, o).map((q) => ({ ...skewT.point(q.temperature, q.pressure, o), ...q }));
  },
  moistAdiabat(thetaWC, opts) {
    const o = { ...SKEW_DEFAULTS, ...opts };
    return moistAdiabatLine(thetaWC, o).map((q) => ({ ...skewT.point(q.temperature, q.pressure, o), ...q }));
  },
  mixingRatio(gPerKg, opts) {
    const o = { ...SKEW_DEFAULTS, ...opts };
    return mixingRatioLine(gPerKg, o).map((q) => ({ ...skewT.point(q.temperature, q.pressure, o), ...q }));
  },
});

const TEPHI_DEFAULTS = Object.freeze({ span: 125, x0: 0.5, y0: 0.05, pBottom: 1050, pTop: 100, tMin: -90, tMax: 50, steps: 60 });

/**
 * The tephigram: temperature against the logarithm of potential temperature (entropy, which
 * is c_p ln θ, hence "T–φ"), turned 45° so that the isobars lie nearly level.
 *
 * Before turning, the two axes are at right angles and in the same unit, `span` kelvin:
 * `a = T(°C) / span` along the temperature axis and `b = 273.15 ln(θ / 273.15) / span` along
 * the entropy axis (the factor 273.15 K makes one kelvin of temperature and one kelvin of θ
 * the same length at 0 °C, which is what levels the isobars). Turned:
 *
 *   x = x0 + (a + b) / √2,   y = y0 + (b − a) / √2
 *
 * so the point 0 °C at 1000 hPa is `(x0, y0)`; an isotherm is a straight line rising to the
 * right at 45°; a dry adiabat is a straight line rising to the left at 45°, at right angles to
 * every isotherm; and an isobar is a slightly curved line, nearly level, pressure falling
 * upward. θ is T (1000 hPa / p)^(2/7), as everywhere here.
 *
 * Options: `span` 125 K and the origin `x0` 0.5, `y0` 0.05, chosen so that −40 to 45 °C at
 * 1050 hPa and −80 °C at 100 hPa fall inside the unit square (a point outside it is off the
 * paper; a chart clips); `pBottom`, `pTop`, `tMin`,
 * `tMax` bound the ruled lines; `steps` per curve. `y` grows upward, as for `skewT`.
 *
 * - `axes(temperatureC, pressureHpa, opts)` → `{a, b}`, the unturned coordinates.
 * - `point(temperatureC, pressureHpa, opts)` → `{x, y}`, or `null` when either was not read.
 * - `isobar(pressureHpa, opts)` → points `{x, y, temperature, pressure}` from `tMin` to `tMax`.
 * - `isotherm(temperatureC, opts)`, `dryAdiabat(thetaK, opts)` → two points each (straight).
 * - `moistAdiabat(thetaW_C, opts)`, `mixingRatio(gPerKg, opts)` → the same lines as `skewT`'s,
 *   on this paper.
 */
export const tephigram = Object.freeze({
  defaults: TEPHI_DEFAULTS,
  axes(temperatureC, pressureHpa, opts) {
    if (!finite(temperatureC) || !finite(pressureHpa) || pressureHpa <= 0) return null;
    const o = { ...TEPHI_DEFAULTS, ...opts };
    const theta = potentialTemperature(temperatureC + ZERO_C, pressureHpa);
    return { a: temperatureC / o.span, b: (ZERO_C * Math.log(theta / ZERO_C)) / o.span };
  },
  point(temperatureC, pressureHpa, opts) {
    const o = { ...TEPHI_DEFAULTS, ...opts };
    const q = tephigram.axes(temperatureC, pressureHpa, o);
    if (!q) return null;
    return { x: o.x0 + (q.a + q.b) / Math.SQRT2, y: o.y0 + (q.b - q.a) / Math.SQRT2 };
  },
  isobar(pressureHpa, opts) {
    const o = { ...TEPHI_DEFAULTS, ...opts };
    return Array.from({ length: o.steps + 1 }, (_, i) => {
      const temperature = o.tMin + ((o.tMax - o.tMin) * i) / o.steps;
      return { ...tephigram.point(temperature, pressureHpa, o), temperature, pressure: pressureHpa };
    });
  },
  isotherm(temperatureC, opts) {
    const o = { ...TEPHI_DEFAULTS, ...opts };
    return [tephigram.point(temperatureC, o.pBottom, o), tephigram.point(temperatureC, o.pTop, o)];
  },
  dryAdiabat(thetaK, opts) {
    const o = { ...TEPHI_DEFAULTS, ...opts };
    return [o.pBottom, o.pTop].map((p) => tephigram.point(thetaK * (p / P_REF) ** KAPPA - ZERO_C, p, o));
  },
  moistAdiabat(thetaWC, opts) {
    const o = { ...TEPHI_DEFAULTS, ...opts };
    return moistAdiabatLine(thetaWC, o).map((q) => ({ ...tephigram.point(q.temperature, q.pressure, o), ...q }));
  },
  mixingRatio(gPerKg, opts) {
    const o = { ...TEPHI_DEFAULTS, ...opts };
    return mixingRatioLine(gPerKg, o).map((q) => ({ ...tephigram.point(q.temperature, q.pressure, o), ...q }));
  },
});

/**
 * The hodograph of a column: the tip of the wind vector at each level, from the ground up.
 *
 * `levels` is an hour of `profilesFrom` (its surface wind, at 10 m, then comes first with
 * `surface: true`) or that hour's `levels` alone. Returns `[{u, v, pressure, height, speed,
 * direction}]` with `u` eastward and `v` northward in m/s (`windComponents`), so a point lies
 * in the direction the wind blows TOWARDS. Levels below the ground and levels whose wind was
 * not read are left out; `top` (hPa) leaves out the levels above it.
 */
export function hodograph(levels, { top = 0 } = {}) {
  const hour = Array.isArray(levels) ? { levels, surface: null } : levels;
  const column = hour.surface ? [{ ...hour.surface, surface: true, below_ground: false }, ...hour.levels] : hour.levels;
  const out = [];
  for (const l of column) {
    if (l.below_ground !== false || l.pressure_hpa < top) continue;
    const { u, v } = windComponents(l.wind_speed, l.wind_direction);
    if (u === null) continue;
    const point = { u: round(u, 3), v: round(v, 3), pressure: l.pressure_hpa, height: l.height_m, speed: l.wind_speed, direction: l.wind_direction };
    if (l.surface) point.surface = true;
    out.push(point);
  }
  return out;
}
