/**
 * Arithmetic on a series of dated readings. It draws no conclusion.
 *
 * These are the exchange's own tools in the registry (`lib/registry/extensions.js`, entry
 * `exchange`): the value at a date, a total over the days before, the latest event, and the
 * readings at the same time of earlier years. Every one answers with a value or with `null`
 * and the reason there is none. None of them estimates, ranks or judges; that is an engine's.
 *
 * # ⭐ What is known on a day
 *
 * A series has a `period_days`: how long one reading stands for. A 16-day composite dated
 * 1 November is the best view between 1 and 16 November, and nobody has it before the 17th.
 * So a reading is **known on a day** only when its period is over by then (`knownAt`).
 * Every function here that is asked "as of" a day reads only what was known on it. The
 * check of a forecast (`lib/reason/check.js`) depends on that: a forecast made for a past
 * day must be made from what was known that day and nothing later.
 *
 * ⚠️ And a provider publishes late. On 28 December 2026 the newest composite the satellite
 * service had was dated 17 November: its period ended on 2 December and it was still the
 * newest 26 days later. A series therefore carries a `lag_days`, the delay measured when it
 * was read, and a reading counts as known only once its period **and that delay** have
 * passed. Without it, a check would hand every past forecast fresher readings than today's
 * forecast has, and report a sharper record than the procedure can keep.
 *
 * Dates are `YYYY-MM-DD` strings in UTC. Rows are `[date, value]`, ascending by date.
 */

const DAY = 86400000;

/** The day number of a date (days since 1970-01-01, UTC). */
export const dayOf = (date) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);

/** The date of a day number. */
export const dateOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);

/** A date moved by whole days. */
export const addDays = (date, days) => dateOf(dayOf(date) + days);

/**
 * The same month and day `years` earlier. 29 February becomes 28 February in a year that has
 * none, so the day stays inside the same part of the year.
 */
export function yearsBefore(date, years) {
  const [y, m, d] = date.split("-").map(Number);
  const yy = y - years;
  const leap = (yy % 4 === 0 && yy % 100 !== 0) || yy % 400 === 0;
  const dd = m === 2 && d === 29 && !leap ? 28 : d;
  return `${String(yy).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

/** Whether the reading of `series` dated `date` was complete, and out, by the end of `asOf`. */
export const knownAt = (series, date, asOf) => dayOf(date) + series.period_days + (series.lag_days ?? 0) <= dayOf(asOf) + 1;

/** The first day on which the reading dated `date` was known. */
export const knownFrom = (series, date) => addDays(date, series.period_days - 1 + (series.lag_days ?? 0));

/**
 * The delay a series shows on `today`: how many days past the end of its newest reading's
 * period today is. Never negative.
 */
export function lagOn(series, today) {
  const last = series.rows[series.rows.length - 1];
  if (!last) return 0;
  return Math.max(0, dayOf(today) - dayOf(last[0]) - (series.period_days - 1));
}

/** The index of the last row dated at or before `date`, or -1. Rows are ascending. */
function lastAtOrBefore(rows, date) {
  let lo = 0;
  let hi = rows.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid][0] <= date) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * The reading whose period holds `date`: the last row dated at or before it, if its period
 * reaches that far. `null` when no reading stands for that day.
 */
export function readingFor(series, date) {
  const i = lastAtOrBefore(series.rows, date);
  if (i < 0) return null;
  const [at, value] = series.rows[i];
  if (dayOf(at) + series.period_days <= dayOf(date)) return null;
  return { date: at, value };
}

/** `value-at`: the latest reading known on `asOf`. */
export function valueAt(series, asOf) {
  let i = lastAtOrBefore(series.rows, asOf);
  while (i >= 0 && !knownAt(series, series.rows[i][0], asOf)) i -= 1;
  if (i < 0) return { value: null, needs: `a reading of ${series.variable} complete by ${asOf}; the series has none` };
  const [date, value] = series.rows[i];
  return { value, date, age_days: dayOf(asOf) - dayOf(date) };
}

/**
 * `total-over`: the sum of the readings of the `days` days ending on the last day known on
 * `asOf` (which is `asOf` itself for a series with no delay).
 *
 * ⚠️ A total over a window with days missing is a total of something else. With more than a
 * tenth of the days absent there is no answer, and the count is given.
 */
export function totalOver(series, asOf, days) {
  const end = dayOf(asOf) - (series.lag_days ?? 0);
  const start = end - days + 1;
  let i = lastAtOrBefore(series.rows, dateOf(end));
  let total = 0;
  let have = 0;
  for (; i >= 0; i -= 1) {
    const day = dayOf(series.rows[i][0]);
    if (day < start) break;
    total += series.rows[i][1];
    have += 1;
  }
  if (have < days * 0.9) {
    return { value: null, have, days, needs: `${days} days of ${series.variable} up to ${dateOf(end)}; ${have} were read` };
  }
  return { value: total, have, days, from: dateOf(start), to: dateOf(end) };
}

/** `latest-event`: the latest dated event at or before `asOf`, among those read. */
export function latestEvent(series, asOf) {
  let best = null;
  for (const [, event] of series.rows) {
    if (event && event <= asOf && (!best || event > best)) best = event;
  }
  const first = series.rows.length ? series.rows[0][0] : null;
  if (!best) return { value: null, none_since: first, read: series.rows.length };
  return { value: best, age_days: dayOf(asOf) - dayOf(best), none_since: first, read: series.rows.length };
}

/**
 * `same-time-of-year`: for the target day (`asOf` plus the horizon), the reading that stood
 * for that day of the year in each earlier year, as far back as the series goes.
 *
 * Returns `{target, past: [{years_back, date, value}]}`, nearest year first. A year whose
 * reading is absent (or was dropped as unusable) is left out and counted in `missing`.
 * ⭐ Only readings known on `asOf` are taken, so this can be asked of any past day.
 */
export function sameTimeOfYear(series, asOf, horizonDays) {
  const target = addDays(asOf, horizonDays);
  const past = [];
  let missing = 0;
  if (!series.rows.length) return { target, past, missing };
  const first = series.rows[0][0];
  for (let k = 1; ; k += 1) {
    const day = yearsBefore(target, k);
    if (day < first) break;
    const r = readingFor(series, day);
    if (!r || !knownAt(series, r.date, asOf)) {
      missing += 1;
      continue;
    }
    past.push({ years_back: k, date: r.date, value: r.value });
  }
  return { target, past, missing };
}

/**
 * `years-alike`: of the earlier years in `past`, the `keep` whose measure was nearest this
 * year's.
 *
 * `measure(yearsBack)` gives a number for this year (`0`) or an earlier one, or `null`.
 * ⭐ The years are chosen by what was known **before** the value being forecast, never by
 * that value, so choosing them does not spend the forecast's error budget.
 *
 * Returns `{now, past, measured}`; `past` keeps the shape `sameTimeOfYear` gives, with each
 * year's `measure` and its `distance` from now. `now: null` when this year has no measure.
 */
export function yearsAlike(past, measure, keep) {
  const now = measure(0);
  if (now == null) return { now: null, past: [], measured: 0 };
  const scored = [];
  for (const p of past) {
    const m = measure(p.years_back);
    if (m == null) continue;
    scored.push({ ...p, measure: m, distance: Math.abs(m - now) });
  }
  scored.sort((a, b) => a.distance - b.distance || a.years_back - b.years_back);
  return { now, past: scored.slice(0, Math.max(0, keep)), measured: scored.length };
}

/**
 * The measure "the reading now, and the reading at the same time of each earlier year".
 * ⭐ The earlier years are read at the **date of this year's reading**, not at the day asked
 * for: if the newest reading is a month old, each earlier year is compared a month back too.
 */
export function readingMeasure(series, asOf) {
  const now = valueAt(series, asOf);
  return (yearsBack) => {
    if (now.value == null) return null;
    if (yearsBack === 0) return now.value;
    return readingFor(series, yearsBefore(now.date, yearsBack))?.value ?? null;
  };
}

/** The measure "the total over the `days` before, this year and each earlier year". */
export function totalMeasure(series, asOf, days) {
  return (yearsBack) => totalOver(series, yearsBack === 0 ? asOf : yearsBefore(asOf, yearsBack), days).value;
}

/** A short digest of a series for a record: how many readings, their span, and a checksum. */
export function digest(series) {
  const had = digests.get(series);
  if (had) return had;
  let h = 2166136261;
  for (const [date, value] of series.rows) {
    const text = `${date}=${value};`;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
  }
  const out = {
    readings: series.rows.length,
    first: series.rows[0]?.[0] ?? null,
    last: series.rows[series.rows.length - 1]?.[0] ?? null,
    lag_days: series.lag_days ?? 0,
    fnv1a: (h >>> 0).toString(16).padStart(8, "0"),
  };
  digests.set(series, out);
  return out;
}

const digests = new WeakMap();
