/**
 * Readings for the points inside a region, fetched by the page from the exchange's own routes.
 *
 * Each answer is kept for the life of the page, so moving between the Project and Compare tabs,
 * or comparing a region with itself in two periods, asks the server once. The server keeps its
 * own copy as well (`lib/api/sources.js`).
 */

const memo = new Map();

/** A refusal the page can print: the server's own sentence, or why there was none. */
export class Refused extends Error {
  constructor(message, body = null) {
    super(message);
    this.body = body;
  }
}

async function getData(url) {
  if (memo.has(url)) return memo.get(url);
  const promise = (async () => {
    let r;
    try {
      r = await fetch(url);
    } catch {
      throw new Refused("The application server could not be reached.");
    }
    const body = await r.json().catch(() => null);
    if (!body) throw new Refused(`The application server answered ${r.status} without a body.`);
    if (!body.ok) {
      const said = body.reason === "unauthenticated" ? "Sign in to read the records: each reading spends the server's standing with a public service." : body.note ?? body.detail ?? body.reason ?? "refused";
      throw new Refused(said, body);
    }
    return body.data;
  })();
  memo.set(url, promise);
  promise.catch(() => memo.delete(url));
  return promise;
}

const at = ([lon, lat]) => `${lat.toFixed(4)},${lon.toFixed(4)}`;

/** Daily weather rows `[date, temperature, tmax, tmin, rain, et0]` at a point. */
export async function weatherAt(point, from, to) {
  const data = await getData(`/api/regions/weather?${new URLSearchParams({ at: at(point), from, to })}`);
  return { rows: data.rows, cell: data.cell };
}

/** The two MODIS greenness products, one satellite each. */
export const GREENNESS = Object.freeze(["mod13q1", "myd13q1"]);

/**
 * Greenness rows `[period's first day, index, day taken]` at a point for some years, from both
 * satellites. `onStep(done, total)` reports progress; at most two requests run at once, since
 * the subsetting service is one public machine.
 */
export async function greennessAt(point, years, onStep = () => {}) {
  const jobs = [];
  for (const dataset of GREENNESS) for (const year of years) jobs.push({ dataset, year });
  const rows = [];
  let done = 0;
  let next = 0;
  const failures = [];
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next];
      next += 1;
      try {
        const data = await getData(`/api/sources/${job.dataset}?${new URLSearchParams({ at: at(point), year: String(job.year) })}`);
        rows.push(...data.rows);
      } catch (e) {
        failures.push(`${job.dataset} ${job.year}: ${e.message}`);
      }
      done += 1;
      onStep(done, jobs.length);
    }
  }
  await Promise.all([worker(), worker()]);
  if (!rows.length && failures.length) throw new Refused(failures[0]);
  return { rows, failures };
}
