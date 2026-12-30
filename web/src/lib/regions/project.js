/**
 * History projected onto a drawn region, by taking signals apart into cycles and putting them
 * back together.
 *
 * # ⭐ The method
 *
 * A region is read at a few points inside it, by sources that each answer for one point and
 * at their own instants: a reanalysis gives a value per day, Terra and Aqua give greenness per
 * 16-day period, each dated by the day it was taken. Those are different samples of the same
 * ground, so they are fused the way the exchange fuses any two readers of one quantity
 * (`lib/cycle/cycle.js`, note 60): as samples of **one cycle**.
 *
 * 1. **Decompose.** The samples are fitted by the year's cycle at its stated period, with two
 *    harmonics so the rise may be faster than the fall (`cycleOf`). What is left over, the
 *    residual, is kept as it was measured: its 10% and 90% quantiles are the band. No
 *    distribution is assumed for it, and nothing is assumed about neighbouring days being
 *    independent.
 * 2. **Compose.** The cycle's value at any date plus the band is what the history says of
 *    that date: "the cycle gives this, and four past readings in five lay within that band of
 *    it". That is the projection a page shows ahead of today.
 * 3. **Compare.** Two regions, or one region in two periods, are compared cycle with cycle:
 *    their means, swings and the dates of their peaks, each with an interval.
 *
 * A second projection needs no fit at all: the coming weeks as each past year had them
 * (`analogue`). Each past year is one member; the spread of members is the spread history
 * gives, without a model.
 *
 * ⚠️ The intervals on a cycle's mean, swing and peak are two standard errors that treat the
 * samples as independent; daily weather is not, so they are narrower than the truth. A
 * comparison says `differ` only when they do not overlap, and the page says they are narrow.
 *
 * No network, no clock, no rendering here.
 */

import { YEAR_DAYS, around, at, cycleOf } from "../cycle/cycle.js";

export const DAY_MS = 86_400_000;

/** Days since 1 January 1970 for a date (`YYYY-MM-DD…`). */
export const dayOf = (date) => Math.floor(Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`) / DAY_MS);

/** The date of a day number. */
export const dateOf = (day) => new Date(Math.floor(day) * DAY_MS).toISOString().slice(0, 10);

/** Where a day falls in the year's cycle, 0 to `YEAR_DAYS`, counted from 1 January 1970. */
export const positionOf = (day) => ((day % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthName = (m) => MONTHS[m - 1];

/** A position in the year as a day and a month, such as `14 Feb`. */
export function calendarOf(position) {
  const d = new Date(Date.UTC(2001, 0, 1) + Math.round(position) * DAY_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/**
 * What can be projected. `column` is the field of a weather row after its date; `step` is how
 * samples are made before the cycle is fitted: one per day, one per month (a total, for
 * quantities that are summed), or one per reading.
 */
export const VARIABLES = Object.freeze({
  temperature: { label: "Air temperature, daily mean", short: "Temperature", unit: "°C", source: "weather", column: 1, step: "day", agg: "mean", basis: "computed" },
  tmax: { label: "Air temperature, daily highest", short: "Daily highest", unit: "°C", source: "weather", column: 2, step: "day", agg: "mean", basis: "computed" },
  tmin: { label: "Air temperature, daily lowest", short: "Daily lowest", unit: "°C", source: "weather", column: 3, step: "day", agg: "mean", basis: "computed" },
  rain: { label: "Rain, monthly total", short: "Rain", unit: "mm", source: "weather", column: 4, step: "month", agg: "sum", basis: "computed" },
  et0: { label: "Reference evapotranspiration (FAO-56), monthly total", short: "Evapotranspiration", unit: "mm", source: "weather", column: 5, step: "month", agg: "sum", basis: "computed" },
  greenness: { label: "Greenness (NDVI), Terra and Aqua", short: "Greenness", unit: "", source: "greenness", step: "sample", agg: "mean", basis: "measured" },
});

/** The `p` quantile of finite numbers, by linear interpolation; `NaN` for none. */
export function quantile(values, p) {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return NaN;
  const h = (s.length - 1) * p;
  const lo = Math.floor(h);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (h - lo);
}

/**
 * One series of days from several points: per day the mean across the points that have a
 * value, and the lowest and highest of them (how much the region varies inside), with `n`.
 * `parts` are `[{rows}]` with weather rows; `column` picks the field.
 */
export function fuseDays(parts, column) {
  const byDay = new Map();
  for (const { rows } of parts) {
    for (const r of rows) {
      const v = r[column];
      if (!Number.isFinite(v)) continue;
      const d = dayOf(r[0]);
      const e = byDay.get(d);
      if (e) {
        e.sum += v;
        e.n += 1;
        if (v < e.low) e.low = v;
        if (v > e.high) e.high = v;
      } else byDay.set(d, { sum: v, n: 1, low: v, high: v });
    }
  }
  return [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([day, e]) => ({ day, value: e.sum / e.n, low: e.low, high: e.high, n: e.n }));
}

const daysIn = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Totals or means per calendar month: `[{year, month, value, days, complete}]`. */
export function months(days, agg) {
  const byMonth = new Map();
  for (const { day, value } of days) {
    const d = new Date(day * DAY_MS);
    const key = d.getUTCFullYear() * 12 + d.getUTCMonth();
    const e = byMonth.get(key) ?? { sum: 0, days: 0 };
    e.sum += value;
    e.days += 1;
    byMonth.set(key, e);
  }
  return [...byMonth.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([key, e]) => {
      const year = Math.floor(key / 12);
      const month = (key % 12) + 1;
      return { year, month, value: agg === "sum" ? e.sum : e.sum / e.days, days: e.days, complete: e.days === daysIn(year, month) };
    });
}

/** Greenness rows of several points and satellites as samples `[{day, value}]`, each dated by the day it was taken. */
export function greennessSamples(parts) {
  const out = [];
  for (const { rows } of parts) {
    for (const [date, v, taken] of rows) {
      if (!Number.isFinite(v)) continue;
      out.push({ day: dayOf(taken ?? date), value: v });
    }
  }
  return out.sort((a, b) => a.day - b.day);
}

/**
 * Samples for a cycle, as `[[day, value]]`: days as they are, months as totals (or means) dated
 * at the month's middle and only when complete, readings as they are.
 */
export function samplesOf(variable, series) {
  const v = VARIABLES[variable];
  if (v.step === "month") {
    return months(series, v.agg)
      .filter((m) => m.complete)
      .map((m) => [dayOf(`${m.year}-${String(m.month).padStart(2, "0")}-01`) + (daysIn(m.year, m.month) - 1) / 2, m.value]);
  }
  return series.map((s) => [s.day, s.value]);
}

/** Keep only the samples of years `from` to `to`, both included. */
export function between(samples, fromYear, toYear) {
  const a = dayOf(`${fromYear}-01-01`);
  const b = dayOf(`${toYear + 1}-01-01`);
  return samples.filter(([t]) => t >= a && t < b);
}

/**
 * The year's cycle of samples and the band the residuals give: `{cycle, band, n, residuals}`,
 * or `{needs}` when the samples do not fix a cycle. `band` is the 10% and 90% quantiles of the
 * residuals: four past samples in five lay that close to the cycle.
 */
export function decompose(samples, { variable, harmonics = 2 }) {
  const v = VARIABLES[variable];
  const cycle = cycleOf({ name: "year", quantity: variable, unit: v.unit, period: YEAR_DAYS, period_unit: "d", harmonics, samples, basis: v.basis, epoch: "1970-01-01" });
  if (cycle.needs) return { needs: cycle.needs };
  const residuals = samples.map(([t, y]) => y - at(cycle, t));
  return { cycle, band: { low: quantile(residuals, 0.1), high: quantile(residuals, 0.9) }, n: samples.length, residuals };
}

/** The composed year: the cycle and its band at `steps` positions through one year. */
export function composedYear(dec, steps = 73) {
  const out = [];
  for (let i = 0; i <= steps; i += 1) {
    const pos = (i * YEAR_DAYS) / steps;
    const value = at(dec.cycle, pos);
    out.push({ pos, value, low: value + dec.band.low, high: value + dec.band.high });
  }
  return out;
}

/** The composed cycle carried ahead from `fromDay` for `days` days, every `step` days. */
export function ahead(dec, fromDay, days, step = 5) {
  const out = [];
  for (let d = 0; d <= days; d += step) {
    const day = fromDay + d;
    const value = at(dec.cycle, day);
    out.push({ day, value, low: value + dec.band.low, high: value + dec.band.high });
  }
  return out;
}

/** Where the newest sample stands against the composed cycle: inside or outside its band. */
export function newestAgainst(dec, samples) {
  if (!samples.length) return null;
  const [t, y] = samples[samples.length - 1];
  const expected = at(dec.cycle, t);
  const low = expected + dec.band.low;
  const high = expected + dec.band.high;
  return { day: t, value: y, expected, low, high, verdict: y < low ? "below" : y > high ? "above" : "inside" };
}

/** Per calendar month across years: `[{month, median, p10, p90, n}]` of each year's value for that month. */
export function byMonth(variable, series, fromYear = -Infinity, toYear = Infinity) {
  const v = VARIABLES[variable];
  const rows =
    v.step === "sample"
      ? months(series, "mean").map((m) => ({ ...m, complete: true }))
      : months(series, v.agg).filter((m) => m.complete);
  const out = [];
  for (let m = 1; m <= 12; m += 1) {
    const vals = rows.filter((r) => r.month === m && r.year >= fromYear && r.year <= toYear).map((r) => r.value);
    out.push({ month: m, median: quantile(vals, 0.5), p10: quantile(vals, 0.1), p90: quantile(vals, 0.9), n: vals.length });
  }
  return out;
}

/**
 * The `days` days from `fromDay`, as each past year had them: one member per year whose window
 * is at least 90% present, its total (for summed quantities) or mean. `{members, median, p10, p90}`.
 */
export function analogue(variable, series, fromDay, days) {
  const v = VARIABLES[variable];
  const start = new Date(fromDay * DAY_MS);
  const byDay = new Map(series.map((s) => [s.day, s.value]));
  const members = [];
  const first = series.length ? new Date(series[0].day * DAY_MS).getUTCFullYear() : 0;
  for (let year = first; year < start.getUTCFullYear(); year += 1) {
    const a = Math.floor(Date.UTC(year, start.getUTCMonth(), Math.min(start.getUTCDate(), daysIn(year, start.getUTCMonth() + 1))) / DAY_MS);
    let sum = 0;
    let n = 0;
    for (let d = a; d < a + days; d += 1) {
      const x = byDay.get(d);
      if (Number.isFinite(x)) {
        sum += x;
        n += 1;
      }
    }
    if (n >= 0.9 * days) members.push({ year, value: v.agg === "sum" ? (sum * days) / n : sum / n });
  }
  const vals = members.map((m) => m.value);
  return { members, median: quantile(vals, 0.5), p10: quantile(vals, 0.1), p90: quantile(vals, 0.9) };
}

const overlaps = (a, b) => a.low != null && b.low != null && a.low <= b.high && b.low <= a.high;

/**
 * Two decompositions compared, quantity by quantity: the mean, the swing (peak to trough), and
 * the dates of the peak and the trough. Each row gives both values with their intervals, the
 * difference (b − a; for dates, the shortest way round the year), and `differ` when the
 * intervals do not overlap, `overlap` when they do.
 */
export function compareCycles(a, b) {
  const rows = [];
  for (const q of ["mean", "swing"]) {
    const x = a.cycle[q];
    const y = b.cycle[q];
    rows.push({ quantity: q, a: x, b: y, diff: y.value - x.value, verdict: overlaps(x, y) ? "overlap" : "differ" });
  }
  for (const q of ["peak", "trough"]) {
    const x = a.cycle[q];
    const y = b.cycle[q];
    const diff = around(x.value, y.value, YEAR_DAYS);
    const hx = x.low == null ? null : (x.high - x.low) / 2;
    const hy = y.low == null ? null : (y.high - y.low) / 2;
    const verdict = hx == null || hy == null ? "overlap" : Math.abs(diff) > hx + hy ? "differ" : "overlap";
    rows.push({ quantity: q, a: x, b: y, diff, verdict });
  }
  return rows;
}
