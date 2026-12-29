/**
 * Readers: how the readings of a catalogued dataset are fetched here.
 *
 * `lib/registry/catalogue.js` says what a dataset is; this says how one with a `reader` is
 * read for a place. Two readers, both keyless:
 *
 * - `ornl-modis`: ORNL DAAC's subsetting service for MODIS land products. It answers for the
 *   one cell a coordinate falls in, at most ten dates a request and one band, so a year of
 *   greenness is read in nine requests and a year of temperature passes in twenty.
 * - `open-meteo-archive`: daily values of a reanalysis for the provider's grid cell.
 *
 * # ⚠️ The server asks, so the place is seen by the provider
 *
 * As with the feeds (`pages/api/feeds/[feed].js`), the request carries the coordinates and
 * nothing else: no account, no profile, no name.
 *
 * # ⭐ Past readings are kept
 *
 * A composite of 2009 does not change, and reading 27 years takes the service about a
 * minute. So a finished year is kept on disk and in memory and asked for once
 * (`OLDUVAI_SOURCE_CACHE`, default `~/.cache/olduvai-sources`). The year in
 * progress, and the one before it until its last composites are out, is kept for twelve
 * hours. ⚠️ The kept copy is a cache: deleting the directory loses nothing but time.
 *
 * The parsing is separate from the fetching and has no network in it, so the tests read
 * recorded answers.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const TIMEOUT_MS = 45000;
export const HALF_DAY_MS = 12 * 3600 * 1000;

/**
 * What a product's bands are read as.
 *
 * `kind` says how a year is put together: `greenness` (an index and its reliability),
 * `burn` (a burn date a month) or `passes` (a day and a night surface temperature, each with
 * the local solar hour the satellite saw the cell at). `ranges` are day-of-year ranges holding
 * at most ten layers each, which is the most the service answers at once.
 *
 * ⭐ `taken` names the band that says **which day of its period a composite was taken on**.
 * A 16-day composite is the best single view in its period, and the product records the
 * day. It is read beside the index and kept on its own, so a reading carries its own date
 * as well as its period's.
 */
export const MODIS = Object.freeze({
  mod13q1: {
    product: "MOD13Q1",
    kind: "greenness",
    first_year: 2000,
    start: "2000-02-18",
    variable: "normalized_difference_vegetation_index",
    unit: "1",
    bands: ["250m_16_days_NDVI", "250m_16_days_pixel_reliability"],
    taken: "250m_16_days_composite_day_of_the_year",
    // Day-of-year ranges holding at most ten composites each (they start on days 1, 17, …, 353).
    ranges: [[1, 150], [151, 310], [311, 366]],
  },
  myd13q1: {
    product: "MYD13Q1",
    kind: "greenness",
    first_year: 2002,
    start: "2002-07-04",
    variable: "normalized_difference_vegetation_index",
    unit: "1",
    bands: ["250m_16_days_NDVI", "250m_16_days_pixel_reliability"],
    taken: "250m_16_days_composite_day_of_the_year",
    // Aqua's periods start eight days after Terra's: days 9, 25, …, 361.
    ranges: [[1, 160], [161, 320], [321, 366]],
  },
  mcd64a1: {
    product: "MCD64A1",
    kind: "burn",
    first_year: 2000,
    start: "2000-11-01",
    variable: "burn_date",
    unit: "date",
    bands: ["Burn_Date"],
    ranges: [[1, 280], [281, 366]],
  },
  mod11a2: {
    product: "MOD11A2",
    kind: "passes",
    first_year: 2000,
    start: "2000-02-18",
    variable: "surface_temperature",
    unit: "K",
    bands: ["LST_Day_1km", "Day_view_time", "LST_Night_1km", "Night_view_time"],
    // 8-day periods start on days 1, 9, …, 361.
    ranges: [[1, 80], [81, 160], [161, 240], [241, 320], [321, 366]],
  },
  myd11a2: {
    product: "MYD11A2",
    kind: "passes",
    first_year: 2002,
    start: "2002-07-04",
    variable: "surface_temperature",
    unit: "K",
    bands: ["LST_Day_1km", "Day_view_time", "LST_Night_1km", "Night_view_time"],
    ranges: [[1, 80], [81, 160], [161, 240], [241, 320], [321, 366]],
  },
});

const pad3 = (n) => String(n).padStart(3, "0");

const dayOfYear = (year, n) => new Date(Date.UTC(year, 0, n)).toISOString().slice(0, 10);

/**
 * The requests that read one year of one product for one place.
 *
 * ⚠️ The service answers HTTP 400 for a range that holds no layer, which is also what it
 * answers for a malformed request. So each request says whether an empty answer is expected
 * (`may_be_empty`): the range ends before the product began, or starts within the last
 * ninety days, where the newest layers may not be out. Only there is a 400 read as "nothing
 * yet"; anywhere else it is a failure.
 */
export function modisUrls(dataset, { latitude, longitude, year }, now = new Date(), bands = null) {
  const spec = MODIS[dataset];
  const recent = new Date(now.getTime() - 90 * 86400000).toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  const urls = [];
  for (const band of bands ?? spec.bands) {
    for (const [a, b] of spec.ranges) {
      const from = dayOfYear(year, a);
      const to = dayOfYear(year, b);
      if (to < spec.start || from > today) continue;
      urls.push({
        band,
        may_be_empty: from >= recent,
        url:
          `https://modis.ornl.gov/rst/api/v1/${spec.product}/subset?latitude=${latitude}&longitude=${longitude}` +
          `&band=${band}&startDate=A${year}${pad3(a)}&endDate=A${year}${pad3(b)}&kmAboveBelow=0&kmLeftRight=0`,
      });
    }
  }
  return urls;
}

/** One answer of the subsetting service as `{cell, scale, rows: [[date, raw]]}`. */
export function parseSubset(body) {
  if (!body || typeof body !== "object" || !Array.isArray(body.subset)) {
    throw new Error(typeof body === "string" ? body.slice(0, 200) : "the subsetting service answered in a shape this reader does not know");
  }
  const scale = Number(body.scale);
  return {
    scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    cell: {
      size_m: Number(body.cellsize),
      x: Number(body.xllcorner),
      y: Number(body.yllcorner),
      grid: "MODIS sinusoidal",
    },
    rows: body.subset.map((s) => [s.calendar_date, Array.isArray(s.data) ? s.data[0] : null]),
  };
}

/**
 * A year of greenness from its two bands.
 *
 * The index is the raw value times the band's scale. ⚠️ A composite is **dropped**, not
 * repaired, when the product says it is not a clear view: reliability 0 (good) and 1
 * (marginal) are kept; 2 (snow or ice), 3 (cloud) and -1 (no data) are not, and a value at
 * or below the fill is not. `dropped` counts them by reason so a reader sees what the series
 * is missing and why.
 */
export function greennessRows(ndvi, reliability) {
  const flags = new Map(reliability.rows);
  const rows = [];
  const dropped = { cloud: 0, snow: 0, fill: 0 };
  for (const [date, raw] of ndvi.rows) {
    const flag = flags.get(date);
    if (raw == null || raw <= -3000 || flag === -1 || flag == null) dropped.fill += 1;
    else if (flag === 3) dropped.cloud += 1;
    else if (flag === 2) dropped.snow += 1;
    else rows.push([date, Math.round(raw * ndvi.scale * 10000) / 10000]);
  }
  return { rows, dropped };
}

/**
 * A year of burn dates: per monthly layer, the day the cell burnt, or `null`.
 *
 * The band holds the day of the year (1 to 366) the cell was mapped as burnt in that month,
 * 0 for no burn, and negative values where it could not be mapped. A month that could not be
 * mapped is dropped and counted: it is not a month without fire.
 */
export function burnRows(burn) {
  const rows = [];
  const dropped = { unmapped: 0 };
  for (const [date, raw] of burn.rows) {
    if (raw == null || raw < 0) {
      dropped.unmapped += 1;
      continue;
    }
    if (raw === 0) {
      rows.push([date, null]);
      continue;
    }
    const year = Number(date.slice(0, 4));
    const day = new Date(Date.UTC(year, 0, raw)).toISOString().slice(0, 10);
    rows.push([date, day]);
  }
  return { rows, dropped };
}

/**
 * A year of surface temperature as the satellite passed: per 8-day period, the mean of the
 * clear day views and of the clear night views, each with the local solar hour of the views.
 *
 * Rows are `[date, day_K, day_hour, night_K, night_hour]`. ⭐ The hours are the product's own
 * (`Day_view_time`, `Night_view_time`, in tenths of an hour of local solar time), which is
 * what lets a day's cycle be fitted through passes taken at different hours, and keeps the
 * fit right while a satellite's orbit drifts. A half with no clear view in the period is
 * `null` in both columns; a period with neither half is dropped and counted.
 */
export function passRows(day, dayHour, night, nightHour) {
  const of = (part) => new Map(part.rows);
  const dh = of(dayHour);
  const n = of(night);
  const nh = of(nightHour);
  const rows = [];
  const dropped = { no_view: 0, no_day: 0, no_night: 0 };
  const kelvin = (raw, scale) => (raw == null || raw <= 0 ? null : Math.round(raw * scale * 100) / 100);
  const hour = (raw, scale) => (raw == null || raw >= 255 || raw < 0 ? null : Math.round(raw * scale * 10) / 10);
  for (const [date, raw] of day.rows) {
    let d = kelvin(raw, day.scale);
    let dHour = hour(dh.get(date), dayHour.scale);
    let nK = kelvin(n.get(date), night.scale);
    let nHour = hour(nh.get(date), nightHour.scale);
    if (d == null || dHour == null) d = dHour = null;
    if (nK == null || nHour == null) nK = nHour = null;
    if (d == null && nK == null) {
      dropped.no_view += 1;
      continue;
    }
    if (d == null) dropped.no_day += 1;
    if (nK == null) dropped.no_night += 1;
    rows.push([date, d, dHour, nK, nHour]);
  }
  return { rows, dropped };
}

/**
 * The day each composite of a year was taken on, as `{period's first day: day taken}`.
 *
 * The band holds a day of the year. ⚠️ A period that starts in late December can be taken
 * in January: a day of the year smaller than the period's own first day belongs to the next
 * year.
 */
export function takenDays(part) {
  const out = {};
  for (const [date, raw] of part.rows) {
    if (raw == null || raw < 1 || raw > 366) continue;
    const year = Number(date.slice(0, 4));
    const first = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.UTC(year, 0, 1)) / 86400000) + 1;
    out[date] = dayOfYear(raw < first ? year + 1 : year, raw);
  }
  return out;
}

/** Daily values of one variable from an archive answer; a day with no value is dropped. */
export function archiveRows(body, field) {
  const time = body?.daily?.time;
  const values = body?.daily?.[field];
  if (!Array.isArray(time) || !Array.isArray(values)) throw new Error("the archive answered without daily values");
  const rows = [];
  let missing = 0;
  for (let i = 0; i < time.length; i += 1) {
    if (typeof values[i] === "number" && Number.isFinite(values[i])) rows.push([time[i], values[i]]);
    else missing += 1;
  }
  return { rows, dropped: { missing } };
}

// ⚠️ The subsetting service is one public machine. A year of passes is twenty requests and a
// first read is many years, so no more than this many are in flight at once, whoever asked.
const IN_FLIGHT = 6;
let flying = 0;
const waiting = [];

async function slot() {
  if (flying >= IN_FLIGHT) await new Promise((go) => waiting.push(go));
  else flying += 1;
}

function free() {
  const next = waiting.shift();
  if (next) next();
  else flying -= 1;
}

/** One request, asked a second time if the first timed out or could not connect. */
export async function getJson(url) {
  await slot();
  try {
    const first = await getOnce(url);
    if (first.ok || first.reason.startsWith("HTTP")) return first;
    return await getOnce(url);
  } finally {
    free();
  }
}

async function getOnce(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { headers: { accept: "application/json" }, signal: controller.signal });
    if (!r.ok) return { ok: false, reason: `HTTP ${r.status}` };
    return { ok: true, body: await r.json() };
  } catch (e) {
    return { ok: false, reason: e?.name === "AbortError" ? "timed out" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

// ── the kept copy ────────────────────────────────────────────────────────────────────────

// ⚠️ Not the temporary directory: a system clears that of files nobody has touched for some
// days, and a year of 2009 would be asked for again every time it did.
export const DIR =
  process.env.OLDUVAI_SOURCE_CACHE ?? path.join(process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), ".cache"), "olduvai-sources");
const memory = new Map();

/** Whether a year's readings can still change: the current year, and last year until March. */
export function unsettled(year, now = new Date()) {
  const y = now.getUTCFullYear();
  return year >= y || (year === y - 1 && now.getUTCMonth() < 2);
}

export async function kept(key, maxAgeMs) {
  const fresh = (e) => e && (maxAgeMs == null || Date.now() - e.at < maxAgeMs);
  if (fresh(memory.get(key))) return memory.get(key).value;
  try {
    const e = JSON.parse(await readFile(path.join(DIR, `${key}.json`), "utf8"));
    if (fresh(e)) {
      memory.set(key, e);
      return e.value;
    }
  } catch {
    // Not kept, or not readable: ask again.
  }
  return null;
}

export async function keep(key, value) {
  const e = { at: Date.now(), value };
  memory.set(key, e);
  try {
    await mkdir(DIR, { recursive: true });
    await writeFile(path.join(DIR, `${key}.json`), JSON.stringify(e));
  } catch {
    // A disk that cannot be written costs the next request its time, and nothing else.
  }
}

export const where = (latitude, longitude) => `${latitude.toFixed(4)}_${longitude.toFixed(4)}`;

/** Every band of one year, asked for and joined: `{byBand, cell}` or `{ok: false, reason}`. */
async function bandsOfYear(dataset, { latitude, longitude, year }, bands) {
  const asked = await Promise.all(
    modisUrls(dataset, { latitude, longitude, year }, new Date(), bands).map(async (u) => ({ ...u, got: await getJson(u.url) }))
  );
  const answers = asked.filter((a) => !(a.may_be_empty && a.got.reason === "HTTP 400"));
  const bad = answers.find((a) => !a.got.ok);
  if (bad) return { ok: false, reason: bad.got.reason };
  for (const band of bands) {
    if (!answers.some((a) => a.band === band)) answers.push({ band, got: { ok: true, body: { subset: [], scale: 1 } } });
  }
  const byBand = new Map();
  let cell = null;
  try {
    for (const { band, got } of answers) {
      const part = parseSubset(got.body);
      cell ??= part.cell;
      const whole = byBand.get(band) ?? { scale: part.scale, rows: [] };
      whole.rows.push(...part.rows);
      byBand.set(band, whole);
    }
  } catch (e) {
    return { ok: false, reason: String(e.message ?? e) };
  }
  for (const b of byBand.values()) b.rows.sort((p, q) => (p[0] < q[0] ? -1 : 1));
  return { ok: true, byBand, cell };
}

/**
 * One year of a MODIS dataset for a place: `{ok, rows, dropped, cell, kept}` or `{ok: false, reason}`.
 * A year before the product's first has no rows and is not asked for.
 *
 * A greenness row is `[period's first day, index, day taken]`; the day taken is `null` when
 * the band that holds it could not be read, which loses the day and not the reading.
 */
export async function readModisYear(dataset, { latitude, longitude, year }) {
  const spec = MODIS[dataset];
  if (year < spec.first_year) return { ok: true, rows: [], dropped: {}, cell: null, kept: true };
  const key = `${dataset}-${where(latitude, longitude)}-${year}`;
  const age = unsettled(year) ? HALF_DAY_MS : null;
  let value = await kept(key, age);
  const had = !!value;

  if (!value) {
    const got = await bandsOfYear(dataset, { latitude, longitude, year }, spec.bands);
    if (!got.ok) return got;
    const band = (i) => got.byBand.get(spec.bands[i]);
    const made = spec.kind === "greenness" ? greennessRows(band(0), band(1)) : spec.kind === "passes" ? passRows(band(0), band(1), band(2), band(3)) : burnRows(band(0));
    value = { ...made, cell: got.cell };
    await keep(key, value);
  }

  if (!spec.taken) return { ok: true, ...value, kept: had };
  const takenKey = `${dataset}-taken-${where(latitude, longitude)}-${year}`;
  let taken = await kept(takenKey, age);
  if (!taken) {
    const got = await bandsOfYear(dataset, { latitude, longitude, year }, [spec.taken]);
    if (got.ok) {
      try {
        taken = takenDays(got.byBand.get(spec.taken));
        await keep(takenKey, taken);
      } catch {
        taken = null;
      }
    }
  }
  const rows = value.rows.map(([date, v]) => [date, v, taken?.[date] ?? null]);
  return { ok: true, ...value, rows, kept: had };
}

/** Daily rain for a place between two dates, from the archive. */
export async function readArchive({ latitude, longitude, from, to }) {
  const key = `open-meteo-archive-${where(latitude, longitude)}-${from}-${to}`;
  const had = await kept(key, HALF_DAY_MS);
  if (had) return { ok: true, ...had, kept: true };
  const got = await getJson(
    `https://archive-api.open-meteo.com/v1/archive?latitude=${latitude}&longitude=${longitude}` +
      `&start_date=${from}&end_date=${to}&daily=precipitation_sum&timezone=GMT`
  );
  if (!got.ok) return { ok: false, reason: got.reason };
  let value;
  try {
    value = {
      ...archiveRows(got.body, "precipitation_sum"),
      cell: { latitude: got.body.latitude, longitude: got.body.longitude, elevation_m: got.body.elevation, grid: "the provider's" },
    };
  } catch (e) {
    return { ok: false, reason: String(e.message ?? e) };
  }
  await keep(key, value);
  return { ok: true, ...value, kept: false };
}

/** The layers of the reanalysis's soil, in centimetres, as its fields name them. */
export const SOIL_LAYERS = Object.freeze([
  [0, 7],
  [7, 28],
  [28, 100],
  [100, 255],
]);

/**
 * Daily soil temperature and water content at four depths for a place, from the archive.
 *
 * Rows are `[date, t0, t1, t2, t3, m0, m1, m2, m3]`: the day's mean temperature of each of
 * `SOIL_LAYERS` in °C, then its water content in m³ per m³. ⚠️ A reanalysis: a weather
 * model's soil, pulled toward observations of the air above it. No probe is in the ground.
 * A day with any of the eight missing is dropped and counted.
 */
export async function readSoilArchive({ latitude, longitude, from, to }) {
  const key = `open-meteo-soil-${where(latitude, longitude)}-${from}-${to}`;
  const had = await kept(key, HALF_DAY_MS);
  if (had) return { ok: true, ...had, kept: true };
  const fields = [
    ...SOIL_LAYERS.map(([a, b]) => `soil_temperature_${a}_to_${b}cm_mean`),
    ...SOIL_LAYERS.map(([a, b]) => `soil_moisture_${a}_to_${b}cm_mean`),
  ];
  const got = await getJson(
    `https://archive-api.open-meteo.com/v1/archive?latitude=${latitude}&longitude=${longitude}` +
      `&start_date=${from}&end_date=${to}&daily=${fields.join(",")}&timezone=GMT`
  );
  if (!got.ok) return { ok: false, reason: got.reason };
  const time = got.body?.daily?.time;
  if (!Array.isArray(time)) return { ok: false, reason: "the archive answered without daily values" };
  const rows = [];
  let missing = 0;
  for (let i = 0; i < time.length; i += 1) {
    const values = fields.map((f) => got.body.daily[f]?.[i]);
    if (values.every((v) => typeof v === "number" && Number.isFinite(v))) rows.push([time[i], ...values]);
    else missing += 1;
  }
  const value = {
    rows,
    dropped: { missing },
    cell: { latitude: got.body.latitude, longitude: got.body.longitude, elevation_m: got.body.elevation, grid: "the provider's" },
  };
  await keep(key, value);
  return { ok: true, ...value, kept: false };
}
