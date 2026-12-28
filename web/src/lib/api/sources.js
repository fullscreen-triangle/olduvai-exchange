/**
 * Readers: how the readings of a catalogued dataset are fetched here.
 *
 * `lib/registry/catalogue.js` says what a dataset is; this says how one with a `reader` is
 * read for a place. Two readers, both keyless:
 *
 * - `ornl-modis`: ORNL DAAC's subsetting service for MODIS land products. It answers for the
 *   one cell a coordinate falls in, at most ten dates a request, so a year is read in two or
 *   three requests and a place's whole record in a few dozen.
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
const HALF_DAY_MS = 12 * 3600 * 1000;

/** What a product's bands are read as. */
export const MODIS = Object.freeze({
  mod13q1: {
    product: "MOD13Q1",
    first_year: 2000,
    start: "2000-02-18",
    variable: "normalized_difference_vegetation_index",
    unit: "1",
    bands: ["250m_16_days_NDVI", "250m_16_days_pixel_reliability"],
    // Day-of-year ranges holding at most ten composites each (they start on days 1, 17, …, 353).
    ranges: [[1, 150], [151, 310], [311, 366]],
  },
  mcd64a1: {
    product: "MCD64A1",
    first_year: 2000,
    start: "2000-11-01",
    variable: "burn_date",
    unit: "date",
    bands: ["Burn_Date"],
    ranges: [[1, 280], [281, 366]],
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
export function modisUrls(dataset, { latitude, longitude, year }, now = new Date()) {
  const spec = MODIS[dataset];
  const recent = new Date(now.getTime() - 90 * 86400000).toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  const urls = [];
  for (const band of spec.bands) {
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

/** One request, asked a second time if the first timed out or could not connect. */
async function getJson(url) {
  const first = await getOnce(url);
  if (first.ok || first.reason.startsWith("HTTP")) return first;
  return getOnce(url);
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
const DIR =
  process.env.OLDUVAI_SOURCE_CACHE ?? path.join(process.env.XDG_CACHE_HOME ?? path.join(os.homedir(), ".cache"), "olduvai-sources");
const memory = new Map();

/** Whether a year's readings can still change: the current year, and last year until March. */
export function unsettled(year, now = new Date()) {
  const y = now.getUTCFullYear();
  return year >= y || (year === y - 1 && now.getUTCMonth() < 2);
}

async function kept(key, maxAgeMs) {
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

async function keep(key, value) {
  const e = { at: Date.now(), value };
  memory.set(key, e);
  try {
    await mkdir(DIR, { recursive: true });
    await writeFile(path.join(DIR, `${key}.json`), JSON.stringify(e));
  } catch {
    // A disk that cannot be written costs the next request its time, and nothing else.
  }
}

const where = (latitude, longitude) => `${latitude.toFixed(4)}_${longitude.toFixed(4)}`;

/**
 * One year of a MODIS dataset for a place: `{ok, rows, dropped, cell, kept}` or `{ok: false, reason}`.
 * A year before the product's first has no rows and is not asked for.
 */
export async function readModisYear(dataset, { latitude, longitude, year }) {
  const spec = MODIS[dataset];
  if (year < spec.first_year) return { ok: true, rows: [], dropped: {}, cell: null, kept: true };
  const key = `${dataset}-${where(latitude, longitude)}-${year}`;
  const had = await kept(key, unsettled(year) ? HALF_DAY_MS : null);
  if (had) return { ok: true, ...had, kept: true };

  const asked = await Promise.all(
    modisUrls(dataset, { latitude, longitude, year }).map(async (u) => ({ ...u, got: await getJson(u.url) }))
  );
  const answers = asked.filter((a) => !(a.may_be_empty && a.got.reason === "HTTP 400"));
  const bad = answers.find((a) => !a.got.ok);
  if (bad) return { ok: false, reason: bad.got.reason };
  for (const band of spec.bands) {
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

  const value =
    dataset === "mod13q1"
      ? { ...greennessRows(byBand.get(spec.bands[0]), byBand.get(spec.bands[1])), cell }
      : { ...burnRows(byBand.get(spec.bands[0])), cell };
  await keep(key, value);
  return { ok: true, ...value, kept: false };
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
