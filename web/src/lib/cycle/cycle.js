/**
 * A cycle as a record: a quantity that returns, with how large, when, and how sure.
 *
 * # ⭐ Why a cycle is kept as its own thing
 *
 * A place with no instrument still has clocks over it. A satellite passes at an instant that
 * is known to the second, years ahead, and what it reads then is one sample of whatever was
 * happening on the ground. If what is happening is a cycle (the day's warming and cooling,
 * the year's greening and drying), samples taken at known instants fix the cycle: its mean,
 * how far it swings, and when it peaks. The cycle then gives a value, with a band, for any
 * instant nobody sampled, and the next pass tests it.
 *
 * So a cycle is a record here and not a line drawn through points:
 *
 * - `period`: how long one turn takes, in the unit its times are given in. It is **stated**,
 *   never fitted: a day is a day and a year a year.
 * - `mean`, `swing`, `peak`: each a value with a `low` and a `high`. `swing` is peak to
 *   trough; `peak` is where in the period the maximum falls.
 * - `sigma`: how far the samples lie from the fitted cycle. That is the band a prediction
 *   carries; it is the misfit, measured, and nothing is assumed about its cause.
 * - `basis`: `measured` when the samples are a sensor's readings, `computed` when they came
 *   out of another computation. A cycle fitted to computed values is computed.
 * - `inside`: the name of the longer cycle this one turns within, or `null`. ⭐ Cycles nest:
 *   the day turns inside the year, and how the day's cycle looks (its swing, its mean)
 *   changes with where the year is. A short cycle that is measured therefore says something
 *   about the long one it sits in. `lib/cycle/season.js` uses that.
 *
 * # What the fit is
 *
 * Least squares of a mean and `harmonics` pairs of cosine and sine at the stated period and
 * its whole fractions. One harmonic is a pure wave; two let the rise be faster than the
 * fall. The low and high of each quantity are two standard errors either side, carried from
 * the fit by the delta method.
 *
 * ⚠️ Those standard errors treat the samples as independent. Neighbouring readings of a
 * place are not: a dry spell lowers a run of them together. So the intervals on `mean`,
 * `swing` and `peak` are **narrower than the truth by a factor this does not know**. They
 * are for telling two cycles apart; the band a prediction carries is not built from them
 * but from past misses (`lib/cycle/capture.js`), which need no such assumption.
 *
 * No network, no clock, no engine. Times are plain numbers in the period's unit.
 */

const TAU = 2 * Math.PI;

/** Days in a year, as the seasons keep it. */
export const YEAR_DAYS = 365.2422;

/** The row of the design matrix at time `t`: 1, then a cosine and a sine per harmonic. */
export function design(t, period, harmonics) {
  const row = new Array(1 + 2 * harmonics);
  row[0] = 1;
  for (let k = 1; k <= harmonics; k += 1) {
    const a = (TAU * k * t) / period;
    row[2 * k - 1] = Math.cos(a);
    row[2 * k] = Math.sin(a);
  }
  return row;
}

/**
 * The inverse of a small symmetric positive-definite matrix, or `null` when it is not one
 * (too few distinct times for the harmonics asked for). Gauss-Jordan with pivoting.
 */
export function invert(A) {
  const n = A.length;
  const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c += 1) {
    let p = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-10) return null;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    for (let j = 0; j < 2 * n; j += 1) M[c][j] /= d;
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = M[r][c];
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j += 1) M[r][j] -= f * M[c][j];
    }
  }
  return M.map((row) => row.slice(n));
}

/**
 * Least squares of harmonics at a stated period through `samples` (`[[t, value]]`).
 *
 * Returns `{coef, cov, sigma, n, dof}`. `cov` is the covariance of `coef` and `sigma` the
 * standard deviation of the samples about the fit; both are `null` when there are exactly as
 * many samples as coefficients, since then the fit passes through every sample and says
 * nothing of its own error. With fewer samples than coefficients there is no fit: `{needs}`.
 */
export function fitHarmonics(samples, period, harmonics = 1) {
  const p = 1 + 2 * harmonics;
  const n = samples.length;
  if (n < p) return { needs: `${p} samples at different times in the period; there are ${n}` };
  const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty = new Array(p).fill(0);
  for (const [t, v] of samples) {
    const x = design(t, period, harmonics);
    for (let i = 0; i < p; i += 1) {
      Xty[i] += x[i] * v;
      for (let j = 0; j < p; j += 1) XtX[i][j] += x[i] * x[j];
    }
  }
  const inv = invert(XtX);
  if (!inv) return { needs: "samples spread over the period; these fall at too few distinct times in it" };
  const coef = inv.map((row) => row.reduce((s, a, j) => s + a * Xty[j], 0));
  const dof = n - p;
  if (dof === 0) return { coef, cov: null, sigma: null, n, dof };
  let ss = 0;
  for (const [t, v] of samples) {
    const x = design(t, period, harmonics);
    const e = v - x.reduce((s, a, i) => s + a * coef[i], 0);
    ss += e * e;
  }
  const s2 = ss / dof;
  return { coef, cov: inv.map((row) => row.map((a) => a * s2)), sigma: Math.sqrt(s2), n, dof };
}

/** The fitted value at `t` for coefficients `coef`. */
export function valueOf(coef, t, period) {
  const harmonics = (coef.length - 1) / 2;
  const x = design(t, period, harmonics);
  let v = 0;
  for (let i = 0; i < coef.length; i += 1) v += x[i] * coef[i];
  return v;
}

/** Where in one period the fitted curve is highest and lowest, and by how much: `{peak, trough, high, low}`. */
export function extremes(coef, period) {
  const steps = 1440;
  let hi = -Infinity;
  let lo = Infinity;
  let peak = 0;
  let trough = 0;
  for (let i = 0; i < steps; i += 1) {
    const t = (i * period) / steps;
    const v = valueOf(coef, t, period);
    if (v > hi) {
      hi = v;
      peak = t;
    }
    if (v < lo) {
      lo = v;
      trough = t;
    }
  }
  // One step of refinement by a parabola through the neighbours, so the answer is not tied
  // to the grid.
  const refine = (t0, sign) => {
    const h = period / steps;
    const a = sign * valueOf(coef, t0 - h, period);
    const b = sign * valueOf(coef, t0, period);
    const c = sign * valueOf(coef, t0 + h, period);
    const d = a - 2 * b + c;
    return d === 0 ? t0 : t0 + (h * (a - c)) / (2 * d);
  };
  peak = refine(peak, 1);
  trough = refine(trough, 1 * -1);
  const wrap = (t) => ((t % period) + period) % period;
  return { peak: wrap(peak), trough: wrap(trough), high: valueOf(coef, peak, period), low: valueOf(coef, trough, period) };
}

/** The shortest signed distance from `a` to `b` round a circle of length `period`. */
export function around(a, b, period) {
  let d = (b - a) % period;
  if (d > period / 2) d -= period;
  if (d < -period / 2) d += period;
  return d;
}

/** Two standard errors of `f(coef)`, by the delta method with a numeric gradient; `null` without a covariance. */
function spread(f, coef, cov) {
  if (!cov) return null;
  const base = f(coef);
  const g = coef.map((c, i) => {
    const h = 1e-6 * Math.max(1, Math.abs(c));
    const moved = [...coef];
    moved[i] = c + h;
    return (f(moved) - base) / h;
  });
  let v = 0;
  for (let i = 0; i < g.length; i += 1) for (let j = 0; j < g.length; j += 1) v += g[i] * cov[i][j] * g[j];
  return 2 * Math.sqrt(Math.max(0, v));
}

const withBand = (value, half) => ({ value, low: half == null ? null : value - half, high: half == null ? null : value + half });

/**
 * A cycle record from samples.
 *
 * `samples` are `[[t, value]]` with `t` in the unit of `period`. `basis` is `"measured"` or
 * `"computed"`; `inside` names the longer cycle this one turns within. Returns the record,
 * or `{needs}` when the samples do not fix a cycle.
 */
export function cycleOf({ name, quantity, unit, period, period_unit, harmonics = 1, samples, basis = "measured", inside = null, epoch = null }) {
  const fit = fitHarmonics(samples, period, harmonics);
  if (fit.needs) return { kind: "olduvai-cycle/0", name, quantity, unit, period, period_unit, inside, basis, needs: fit.needs };
  const { coef, cov } = fit;
  let from = Infinity;
  let to = -Infinity;
  for (const [t] of samples) {
    if (t < from) from = t;
    if (t > to) to = t;
  }
  const head = { kind: "olduvai-cycle/0", name, quantity, unit, period, period_unit, harmonics, inside, basis, epoch, samples: fit.n, dof: fit.dof, from, to, coef, cov, sigma: fit.sigma };

  // ⭐ One harmonic is a pure wave, and its swing and peak are written down directly: twice
  // the amplitude, and the angle of the cosine and sine. The delta method is then two lines
  // of algebra. (A day's cycle is fitted for every period of a record, hundreds of times;
  // searching each curve for its top would take seconds.)
  if (harmonics === 1) {
    const [m, a, b] = coef;
    const amp = Math.hypot(a, b);
    const wrap = (t) => ((t % period) + period) % period;
    const peak = wrap((Math.atan2(b, a) * period) / TAU);
    const two = (ga, gb) => (cov && amp > 0 ? 2 * Math.sqrt(Math.max(0, ga * ga * cov[1][1] + 2 * ga * gb * cov[1][2] + gb * gb * cov[2][2])) : null);
    const turn = amp > 0 ? two((-b / (amp * amp)) * (period / TAU), (a / (amp * amp)) * (period / TAU)) : null;
    return {
      ...head,
      mean: withBand(m, cov ? 2 * Math.sqrt(Math.max(0, cov[0][0])) : null),
      swing: withBand(2 * amp, amp > 0 ? two((2 * a) / amp, (2 * b) / amp) : null),
      peak: withBand(peak, turn),
      trough: withBand(wrap(peak + period / 2), turn),
      high: m + amp,
      low: m - amp,
    };
  }

  const ex = extremes(coef, period);
  const peakOf = (c) => ex.peak + around(ex.peak, extremes(c, period).peak, period);
  const troughOf = (c) => ex.trough + around(ex.trough, extremes(c, period).trough, period);
  const swingOf = (c) => {
    const e = extremes(c, period);
    return e.high - e.low;
  };
  return {
    ...head,
    mean: withBand(coef[0], cov ? 2 * Math.sqrt(Math.max(0, cov[0][0])) : null),
    swing: withBand(ex.high - ex.low, spread(swingOf, coef, cov)),
    peak: withBand(ex.peak, spread(peakOf, coef, cov)),
    trough: withBand(ex.trough, spread(troughOf, coef, cov)),
    high: ex.high,
    low: ex.low,
  };
}

/** The cycle's value at `t`. */
export const at = (cycle, t) => valueOf(cycle.coef, t, cycle.period);

/**
 * How far a new sample at `t` is expected to lie from the cycle's value there: one standard
 * deviation, the misfit and the fit's own uncertainty together. `null` when the fit has no
 * misfit to report.
 */
export function sdAt(cycle, t) {
  if (cycle.sigma == null) return null;
  const x = design(t, cycle.period, cycle.harmonics);
  let v = 0;
  for (let i = 0; i < x.length; i += 1) for (let j = 0; j < x.length; j += 1) v += x[i] * cycle.cov[i][j] * x[j];
  return Math.sqrt(cycle.sigma * cycle.sigma + Math.max(0, v));
}

/**
 * The day's cycle of a surface from the passes over it.
 *
 * `passes` are `[[local solar hour, value]]`: as many as there were clear views, at whatever
 * hours the satellites came. Three fix a mean, a swing and a peak hour exactly; a fourth
 * leaves one degree of freedom, and with it a misfit. Fewer than three fix nothing.
 *
 * ⚠️ One harmonic. The ground's day is not a pure wave: it warms faster than it cools. With
 * four samples nothing finer can be asked of them, and the swing here is the swing of the
 * wave through them, somewhat less than the true hottest minus coldest.
 */
export function dayCycle(passes, { name = "day", quantity = "surface_temperature", unit = "K", inside = "year" } = {}) {
  return cycleOf({ name, quantity, unit, period: 24, period_unit: "h", harmonics: 1, samples: passes, basis: "measured", inside });
}
