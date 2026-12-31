/**
 * The statistics the scientific views are drawn from.
 *
 * Each function returns rows a view can draw (an empirical distribution, quantiles against
 * a normal, a correlation at each lag) and says how many values it rests on. None of them
 * decides anything: a correlation is a number about two columns, not a cause.
 *
 * Pure. Tests: `node --test web/src/lib/science/science.test.mjs`.
 */

const finite = (x) => typeof x === "number" && Number.isFinite(x);

export const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);

/** The sample variance (divided by `n - 1`); `NaN` with fewer than two values. */
export function variance(xs) {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
}

/** The value at share `p` of a sorted list, by linear interpolation between order statistics. */
export function quantile(sorted, p) {
  if (!sorted.length) return NaN;
  const at = Math.min(Math.max(p, 0), 1) * (sorted.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/**
 * The empirical distribution: for each value, the share of values at or below it.
 * Values that are not finite numbers are left out and counted.
 */
export function ecdf(values) {
  const xs = values.filter(finite).sort((a, b) => a - b);
  const rows = xs.map((value, i) => ({ value, share: (i + 1) / xs.length }));
  return { rows, n: xs.length, left_out: values.length - xs.length };
}

/**
 * The standard normal's quantile function (Acklam's rational approximation, relative error
 * below 1.2e-9 over the open unit interval).
 */
export function normalQuantile(p) {
  if (!(p > 0 && p < 1)) return NaN;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const low = 0.02425;
  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - low) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * Each value against the normal quantile of its rank (plotting position `(i - 0.5) / n`),
 * the normal having the values' own mean and standard deviation. On a normal sample the
 * rows lie on the line `observed = expected`.
 */
export function qqNormal(values) {
  const xs = values.filter(finite).sort((a, b) => a - b);
  if (xs.length < 3) return { rows: [], n: xs.length, needs: "at least three values" };
  const m = mean(xs);
  const sd = Math.sqrt(variance(xs));
  const rows = xs.map((observed, i) => ({ observed, expected: m + sd * normalQuantile((i + 0.5) / xs.length) }));
  return { rows, n: xs.length, mean: m, sd };
}

/** Pearson's correlation of the pairs whose two values are both finite: `{r, n}`. */
export function pearson(xs, ys) {
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < Math.min(xs.length, ys.length); i += 1) {
    const x = xs[i];
    const y = ys[i];
    if (!finite(x) || !finite(y)) continue;
    n += 1;
    sx += x;
    sy += y;
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
  }
  const vx = sxx - (sx * sx) / n;
  const vy = syy - (sy * sy) / n;
  if (n < 3 || !(vx > 0) || !(vy > 0)) return { r: NaN, n };
  return { r: (sxy - (sx * sy) / n) / Math.sqrt(vx * vy), n };
}

/**
 * The correlation of `y` with `x` moved `lag` steps earlier, for each lag from 0 to
 * `maxLag`: at lag 3, `y[i]` is set against `x[i - 3]`. With `y = x` this is the
 * autocorrelation. The two lists are on one evenly spaced axis; a gap is a `NaN`.
 */
export function lagged(x, y, maxLag) {
  const rows = [];
  for (let lag = 0; lag <= maxLag; lag += 1) {
    const { r, n } = pearson(x.slice(0, x.length - lag), y.slice(lag));
    rows.push({ lag, r, n });
  }
  return rows;
}

/**
 * The usual value of each group and each row's departure from it.
 *
 * `groupOf(row)` names the group (a day of the year, a sixteen-day period); `valueOf(row)`
 * gives the value. Returns a function from a row to `{usual, anomaly, n}`; a group with one
 * reading has no usual value to depart from, so its anomaly is `null`.
 */
export function usualBy(rows, groupOf, valueOf) {
  const groups = new Map();
  for (const row of rows) {
    const v = valueOf(row);
    if (!finite(v)) continue;
    const g = groups.get(groupOf(row)) ?? { sum: 0, n: 0 };
    g.sum += v;
    g.n += 1;
    groups.set(groupOf(row), g);
  }
  return (row) => {
    const g = groups.get(groupOf(row));
    const v = valueOf(row);
    if (!g || g.n < 2 || !finite(v)) return { usual: null, anomaly: null, n: g?.n ?? 0 };
    const usual = g.sum / g.n;
    return { usual, anomaly: v - usual, n: g.n };
  };
}

/**
 * Two methods' readings of the same thing, as Bland and Altman set them out: each pair's
 * mean and difference, the mean difference, and the limits `bias ± 1.96 sd` that hold about
 * 95 of 100 differences when they are normal.
 */
export function agreement(pairs) {
  const rows = pairs.filter(([a, b]) => finite(a) && finite(b)).map(([a, b]) => ({ mean: (a + b) / 2, difference: a - b }));
  const d = rows.map((r) => r.difference);
  if (d.length < 3) return { rows, n: d.length, needs: "at least three pairs" };
  const bias = mean(d);
  const sd = Math.sqrt(variance(d));
  return { rows, n: d.length, bias, sd, low: bias - 1.96 * sd, high: bias + 1.96 * sd };
}
