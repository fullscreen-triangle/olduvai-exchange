/**
 * Where a season stands, read three ways that do not depend on one another.
 *
 * # ⭐ The idea
 *
 * A long cycle holds shorter ones. The year's greening holds some hundreds of days, and each
 * day is a cycle of its own that satellites sample at known hours. That nesting gives three
 * separate readings of one thing, *how far into its season this ground is*:
 *
 * 1. **The count.** The season has a start: the first reading at which greenness has risen
 *    clear of the season's lowest. Days are counted from it. A day is the best-kept cycle
 *    there is, so the count is exact; all its doubt is in the start, which is known only to
 *    between two readings.
 * 2. **The colour.** In earlier years, greenness at each day of the season lay in some
 *    band. Today's greenness fits the band of certain days and not of others. Colour alone
 *    places the season loosely, and usually twice: once on the way up and once on the way
 *    down.
 * 3. **The shape of the day.** How far the surface swings between afternoon and night
 *    depends on how much leaf and water cover it. In earlier years the swing at each day of
 *    the season lay in a band too. Today's swing, measured from the passes, fits the band of
 *    certain days. ⭐ This is the short cycle giving the long one: no colour is read.
 *
 * The count is a clock. The other two are what the ground looks like. **Where they agree,
 * the stage is the count's, and narrow. Where they do not, that is the finding**: ground
 * whose colour belongs to day 30 on day 70 of its count is behind, and something is holding
 * it.
 *
 * # What is arithmetic here and what is an engine's
 *
 * Splitting readings into seasons, finding a start, counting, lining years up on their
 * starts: arithmetic, in this file. The band past years give at a day of the season is an
 * estimate, and it is the decisions engine's (`reference-class`), asked once for each step of
 * the season. This file hands it the past values and takes back an interval or its refusal.
 *
 * Times are day numbers (days since 1970-01-01, UTC). No network and no clock.
 */

import { YEAR_DAYS, around, cycleOf, dayCycle } from "./cycle.js";
import { dateOf, dayOf } from "../reason/series.js";

/** The share of the year's swing greenness must rise above a season's lowest to have started. */
export const START_SHARE = 0.3;

/** How far either side of a day of the season a past reading may lie and still stand for it. */
export const NEAR_DAYS = 8;

/** The steps of the season the bands are asked at: from before the start to most of a year on. */
export const STEP_DAYS = 4;
export const SEASON_FROM = -48;
export const SEASON_TO = 300;

/** When a row was taken: its own day when the product gives one, else its period's first day. */
export const takenOn = (row) => dayOf(row[2] ?? row[0]);

/** Rows as samples `[[day, value]]`, in order of time. */
export function timed(rows) {
  return rows.map((r) => [takenOn(r), r[1]]).sort((a, b) => a[0] - b[0]);
}

/** The year's cycle of a series of readings. */
export function yearCycle(rows, { name = "year", quantity, unit, harmonics = 2, basis = "measured" }) {
  return cycleOf({ name, quantity, unit, period: YEAR_DAYS, period_unit: "d", harmonics, samples: timed(rows), basis, inside: null, epoch: "1970-01-01" });
}

/** A position in the year (days from 1 January) as a day and a month, such as `14 Feb`. */
export function calendarDay(position) {
  const p = ((position % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS;
  return new Date(Date.UTC(2001, 0, 1) + Math.round(p) * 86400000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * The seasons of a series, each starting at the year cycle's trough.
 *
 * ⭐ The season is not the calendar year. South of the equator the ground is greenest around
 * the turn of the year, and a calendar year would cut every season in two. The year's cycle
 * says when the ground is at its lowest, and a season runs from one such day to the next.
 *
 * Returns `[{index, from, to, samples: [[day, value]]}]`, oldest first; `index` counts
 * seasons from 1970.
 */
export function seasonsOf(samples, cycle) {
  const by = new Map();
  for (const s of samples) {
    const index = Math.floor((s[0] - cycle.trough.value) / YEAR_DAYS);
    if (!by.has(index)) by.set(index, []);
    by.get(index).push(s);
  }
  return [...by.keys()]
    .sort((a, b) => a - b)
    .map((index) => ({
      index,
      from: Math.round(cycle.trough.value + index * YEAR_DAYS),
      to: Math.round(cycle.trough.value + (index + 1) * YEAR_DAYS) - 1,
      samples: by.get(index),
    }));
}

/**
 * The start of one season: `{low, high, mid, threshold, lowest, provisional}` or `null`.
 *
 * The season's lowest reading so far is followed forward; the start is the first reading
 * that stands `START_SHARE` of the year's swing above it **and is followed by another that
 * does**, so one bright reading after a shower is not a start. `low` is the day of the
 * reading before it and `high` its own day: the start fell between them, and that is all
 * the readings say. A start whose confirming reading has not come yet is `provisional`.
 *
 * `until` cuts the season off at a day, for asking what was known then.
 */
export function startOf(season, cycle, until = Infinity) {
  const rise = START_SHARE * cycle.swing.value;
  const samples = season.samples.filter((s) => s[0] <= until);
  let lowest = Infinity;
  for (let i = 0; i < samples.length; i += 1) {
    const [day, value] = samples[i];
    if (value < lowest) lowest = value;
    if (value < lowest + rise || i === 0) continue;
    const next = samples[i + 1];
    if (next && next[1] < lowest + rise) continue;
    const before = samples[i - 1][0];
    return { low: before, high: day, mid: (before + day) / 2, threshold: lowest + rise, lowest, provisional: !next };
  }
  return null;
}

/**
 * Past seasons lined up on their starts: `[{index, start, points: [[s, value]]}]`, where `s`
 * is days since that season's start. Seasons with no start are left out.
 *
 * `series` are the samples to line up (greenness itself, or the day's swing); `starts` come
 * from greenness whichever series is lined up, because the season is greenness's.
 */
export function lineUp(samples, starts) {
  return starts.map((st) => ({
    index: st.index,
    start: st.mid,
    points: samples.filter(([day]) => day >= st.mid + SEASON_FROM - NEAR_DAYS && day <= st.mid + SEASON_TO + NEAR_DAYS).map(([day, value]) => [day - st.mid, value]),
  }));
}

/** What each lined-up season read nearest to day `s` of its season, one value a season. */
export function pastAt(lined, s) {
  const out = [];
  for (const season of lined) {
    let best = null;
    for (const [at, value] of season.points) {
      const d = Math.abs(at - s);
      if (d <= NEAR_DAYS && (!best || d < best.d)) best = { d, value };
    }
    if (best) out.push({ season: season.index, value: best.value });
  }
  return out;
}

/**
 * The band past seasons give at each step of the season.
 *
 * `estimate(values)` is the decisions engine's `reference-class` over one step's past
 * values, returning `{low, high}` or `null` when it declines. Returns
 * `{steps: [{s, low, high, n}], declined}`; a step the engine declined is absent and counted.
 */
export function bandOver(lined, estimate) {
  const steps = [];
  let declined = 0;
  for (let s = SEASON_FROM; s <= SEASON_TO; s += STEP_DAYS) {
    const past = pastAt(lined, s);
    const got = past.length ? estimate(past.map((p) => p.value)) : null;
    if (got) steps.push({ s, low: got.low, high: got.high, n: past.length });
    else declined += 1;
  }
  return { steps, declined };
}

/**
 * The days of the season a reading fits: every step whose band the reading's own interval
 * touches, joined into ranges `[{from, to}]`. An empty list means the reading fits no day of
 * any earlier season.
 */
export function daysFitting(band, low, high) {
  const ranges = [];
  let open = null;
  for (const step of band.steps) {
    const fits = high >= step.low && low <= step.high;
    if (fits) {
      if (open && step.s - open.to <= STEP_DAYS) open.to = step.s;
      else {
        open = { from: step.s, to: step.s };
        ranges.push(open);
      }
    }
  }
  return ranges;
}

/**
 * How a count stands against the days a reading fits.
 *
 * `{fits: true}` when the count's interval touches a range. Otherwise the nearest range and
 * `by`: how many days of season lie between them, negative when the reading belongs to an
 * earlier day than the count (the ground is **behind** its count) and positive when to a
 * later one (**ahead**).
 */
export function against(count, ranges) {
  if (!ranges.length) return { fits: false, nearest: null, by: null };
  let best = null;
  for (const r of ranges) {
    if (r.to >= count.low && r.from <= count.high) return { fits: true, range: r, by: 0 };
    const by = r.to < count.low ? r.to - count.low : r.from - count.high;
    if (!best || Math.abs(by) < Math.abs(best.by)) best = { by, range: r };
  }
  return { fits: false, nearest: best.range, by: best.by };
}

/** The total width of a list of ranges, in days; a single step counts as one step wide. */
export const widthOf = (ranges) => ranges.reduce((n, r) => n + (r.to - r.from) + STEP_DAYS, 0);

/**
 * The day's cycle in each period of the passes, from as many satellites as passed.
 *
 * `parts` is `{dataset: rows}`, rows as `[date, day_K, day_hour, night_K, night_hour]`
 * (`lib/api/sources.js:passRows`). Periods are matched by their first day. Returns rows
 * `[date, swing_K, mean_K, peak_hour, passes, misfit_K]`, one for every period with at least
 * three passes; `misfit_K` is `null` with exactly three. `dropped` counts periods with fewer.
 *
 * ⭐ The hours are each pass's own. Terra's morning pass has drifted earlier by more than an
 * hour over its life; because every sample carries its hour, the fitted day does not drift
 * with it.
 */
export function dayCycles(parts) {
  const by = new Map();
  for (const rows of Object.values(parts)) {
    for (const [date, d, dh, n, nh] of rows) {
      if (!by.has(date)) by.set(date, []);
      if (d != null) by.get(date).push([dh, d]);
      if (n != null) by.get(date).push([nh, n]);
    }
  }
  const rows = [];
  let dropped = 0;
  for (const date of [...by.keys()].sort()) {
    const passes = by.get(date);
    if (passes.length < 3) {
      dropped += 1;
      continue;
    }
    const c = dayCycle(passes);
    if (c.needs) {
      dropped += 1;
      continue;
    }
    const r2 = (x) => Math.round(x * 100) / 100;
    rows.push([date, r2(c.swing.value), r2(c.mean.value), r2(c.peak.value), passes.length, c.sigma == null ? null : r2(c.sigma)]);
  }
  return { rows, dropped: { too_few_passes: dropped } };
}

/** A day number as a date; a half day rounds down, so a midpoint between two readings is a day. */
export const dayToDate = (day) => dateOf(Math.floor(day));

export { around };
