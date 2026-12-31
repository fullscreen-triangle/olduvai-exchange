/**
 * The page's reader: a catalogued dataset's readings for a place, through `/api/sources`.
 *
 * `run.js:readAll` takes any function of this shape; the tests hand it recorded series. This
 * one asks the server, a year at a time for the satellite products (the service answers ten
 * dates a request and takes several seconds a year), and reports how far it has got so the
 * page can say so. ⚠️ The first read of a place takes minutes, not seconds; the server keeps
 * finished years, so the second is immediate.
 *
 * A series read today carries `lag_days`: how late the provider is running (`series.js`).
 *
 * ⚠️ The window's `to` is not used. A question asked for an earlier day reads the same series
 * as one asked for today, so it costs no new request.
 */

import { dataset as datasetOf } from "../registry/catalogue.js";
import { placeParam } from "../profile/store.js";
import { unpack } from "../s2/cells.js";
import { dateOf, dayOf, lagOn } from "./series.js";

const promises = new Map();

async function getJson(url) {
  const r = await fetch(url);
  let body;
  try {
    body = await r.json();
  } catch {
    throw new Error(`the server answered ${r.status} with no reading`);
  }
  if (!body.ok) throw new Error(body.note ?? body.detail ?? body.reason ?? `the server answered ${r.status}`);
  return body.data;
}

/** Run `jobs` (functions returning promises) at most `width` at a time, in order. */
async function pooled(jobs, width, onDone) {
  const out = new Array(jobs.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < jobs.length) {
      const i = next;
      next += 1;
      out[i] = await jobs[i]();
      done += 1;
      onDone(done, jobs.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, worker));
  return out;
}

/**
 * A reader for `today` (`YYYY-MM-DD`). The returned function is `read(datasetId, place,
 * window, onProgress)`; a series already asked for in this tab is not asked for again.
 */
export function makeReader(today) {
  return function read(datasetId, place, window, onProgress = () => {}) {
    const d = datasetOf(datasetId);
    // ⭐ Always up to today, whatever day the question is asked for. What was known on an
    // earlier day is decided by the arithmetic (`series.js:knownAt`), not by reading less: the
    // readings after that day are what show what then happened, and the provider's delay is
    // measured against the newest reading there is.
    const to = today;
    const from = window.from && window.from > d.temporal.start ? window.from : d.temporal.start;
    const key = `${datasetId}|${placeParam(place)}|${from}|${to}`;
    if (promises.has(key)) {
      onProgress(1, 1);
      return promises.get(key);
    }
    const at = placeParam(place);
    const variable = d.provides[0];
    const base = { dataset: datasetId, variable, unit: d.carries[variable].unit, period_days: d.period_days };

    const job = (async () => {
      let rows = [];
      const dropped = {};
      let cell = null;
      const take = (part) => {
        rows.push(...part.rows);
        cell ??= part.cell;
        for (const [k, v] of Object.entries(part.dropped ?? {})) dropped[k] = (dropped[k] ?? 0) + v;
      };

      if (d.reader === "ornl-modis") {
        const years = [];
        for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y += 1) years.push(y);
        const parts = await pooled(
          years.map((year) => () => getJson(`/api/sources/${datasetId}?at=${at}&year=${year}`)),
          2,
          onProgress
        );
        parts.forEach(take);
        rows = rows.filter(([date]) => date >= from && date <= to);
      } else if (d.reader === "soil-cells") {
        const got = await getJson(`/api/sources/${datasetId}?at=${at}`);
        onProgress(1, 1);
        const read = got.properties.filter((p) => !p.why);
        return { ...base, period_days: 1, rows: [], dropped: { not_read: got.properties.length - read.length }, cell: null, properties: got.properties, place_cell: got.place_cell, grid: got.grid, lag_days: 0, summary: { properties: read.length, cells: got.grid.cells } };
      } else if (d.reader === "soil-column") {
        const got = await getJson(`/api/sources/${datasetId}?at=${at}`);
        onProgress(got.parts - got.pending, got.parts);
        // ⚠️ The soil service is slow and the server reads the column in parts in the background.
        if (got.pending > 0) throw new Error(`the soil service is still answering: ${got.parts - got.pending} of ${got.parts} parts of the column are in; ask again in a minute`);
        if (!got.column.length) throw new Error(`the soil column could not be read${got.failed?.length ? ` (${got.failed[0]})` : ""}`);
        return { ...base, period_days: 1, rows: [], dropped: {}, cell: got.at, column: got.column, lag_days: 0, summary: { properties: got.column.length, depths: got.column[0]?.depths.length ?? 0 } };
      } else if (d.reader === "gbif-occurrences") {
        // Not a series: counts of every record in a box around the place, and a sample of the
        // records. ⚠️ `bias` goes wherever a count from it is shown: a count of records counts
        // observers as much as organisms.
        const got = await getJson(`/api/sources/${datasetId}?at=${at}`);
        onProgress(1, 1);
        return {
          ...base,
          period_days: 1,
          rows: [],
          dropped: {},
          cell: null,
          box: got.box,
          total: got.total,
          facets: got.facets,
          records: got.records,
          sampled: got.sampled,
          bias: got.bias,
          read_at: got.read_at,
          // GBIF did not answer and this is an older reading the server had kept.
          stale: !!got.stale,
          lag_days: 0,
          summary: { total: got.total, records: got.records.length },
        };
      } else if (d.reader === "s2-cells") {
        // Stretches of ninety days: a first read of one takes the server half a minute.
        const stretches = [];
        for (let a = dayOf(from); a <= dayOf(to); a += 90) stretches.push([dateOf(a), dateOf(Math.min(dayOf(to), a + 89))]);
        const parts = await pooled(
          stretches.map(([a, b]) => () => getJson(`/api/sources/${datasetId}?at=${at}&from=${a}&to=${b}`)),
          2,
          onProgress
        );
        return capturesSeries(base, parts, today);
      } else {
        take(await getJson(`/api/sources/${datasetId}?at=${at}&from=${from}&to=${to}`));
        onProgress(1, 1);
      }
      rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      const series = { ...base, rows, dropped, cell };
      series.lag_days = lagOn(series, today);
      return series;
    })();

    promises.set(key, job);
    job.catch(() => promises.delete(key));
    return job;
  };
}

/**
 * The captures of a place as a series.
 *
 * `rows` are `[date, mean over the clear cells, instant]`, one for each capture with a clear
 * cell, so the series has a digest and a delay like any other. `captures` is every capture
 * listed, clear or not, each with its instant as a day number (`t`) and its packed cells:
 * the clouded ones still say when the satellite passed, which is what its timing is read
 * from. `summary` is what the slot shows of it.
 */
export function capturesSeries(base, parts, today) {
  const captures = parts.flatMap((p) => p.captures).sort((a, b) => (a.time < b.time ? -1 : 1));
  const rows = [];
  for (const c of captures) {
    c.t = Date.parse(c.time) / 86400000;
    if (!c.cells) continue;
    const cells = unpack(c.cells);
    let sum = 0;
    let n = 0;
    for (const v of cells) {
      if (!Number.isNaN(v)) {
        sum += v;
        n += 1;
      }
    }
    if (n) rows.push([c.time.slice(0, 10), Math.round((sum / n) * 10000) / 10000, c.time]);
  }
  const grid = parts.find((p) => p.grid)?.grid ?? null;
  const series = {
    ...base,
    rows,
    dropped: { no_clear_cell: captures.filter((c) => !c.cells && !c.why).length, not_fetched: captures.filter((c) => c.why).length },
    cell: null,
    captures,
    grid,
    tile: parts.find((p) => p.tile)?.tile ?? null,
    summary: { captures: captures.length, cells: grid?.cells ?? null },
  };
  series.lag_days = lagOn(series, today);
  return series;
}
