/**
 * The next capture, predicted cell by cell before the satellite takes it.
 *
 * # ⭐ The loop
 *
 * A satellite on a repeating orbit comes back over a place at an instant that is known
 * ahead (`lib/cycle/passes.js`). So before each capture there is time to say what it will
 * read, and after it there is something to hold that against:
 *
 * 1. **Predict.** Each cell of the ground has a year's cycle, fitted to every earlier capture
 *    of that cell, and a latest miss: how far the cell stood from its cycle when it was last
 *    seen. The prediction is the cycle at the coming instant plus what is left of that miss.
 * 2. **Take in what arrives between.** Anything read between the last capture and the next
 *    (here, rain) may move the prediction. Whether it does is not assumed. It is measured on
 *    the past, and a fact that has not moved past predictions is reported as not moving
 *    this one.
 * 3. **Capture and compare.** Every cell is then inside its band or outside it. A band that
 *    promises four in five leaves one cell in five outside by chance; **cells beyond that
 *    number, and where they lie, are the finding**: something happened there that a cycle
 *    and a carried miss do not explain.
 *
 * # What is arithmetic here and what is an engine's
 *
 * The cycle, the carried miss and the rain term are arithmetic: least squares, in this file.
 * **The band is not.** It comes from the decisions engine's `reference-class`, given the
 * misses this same procedure made on earlier captures, each made from what was known before
 * that capture. `estimate(values)` is that engine and may decline.
 *
 * # ⭐ Every past prediction was made blind
 *
 * `predictCaptures` walks the captures in order. At each one, a cell's cycle is the fit to
 * the captures **before** it; the capture is predicted, then added. So the misses are those
 * of predictions made without the answer, which is the only kind worth counting.
 *
 * Two numbers are chosen from the first half of those blind predictions and left alone for
 * the second: how long a miss lasts (`tau_days`), and how much rain moves greenness. The
 * check of the band is made on the second half only.
 *
 * ⚠️ The misses of one capture's cells are not independent: a wet week lifts all of them.
 * So "more cells outside than chance" is read against the past captures, where the same
 * count is known, and not against a formula.
 *
 * Times are days since 1970-01-01 (UTC), fractions included. No network and no clock.
 */

import { YEAR_DAYS, cycleOf, design, fitHarmonics, invert } from "./cycle.js";

/** Cosine and sine pairs in a cell's year: two, so greening can be faster than drying. */
export const HARMONICS = 2;
const P = 1 + 2 * HARMONICS;

/** A capture is used when at least this share of the cells was a clear view. */
export const MIN_SHARE = 0.5;

/** Captures a cell must have been seen in before its cycle is fitted. */
export const MIN_SEEN = 3 * P;

/** History, in days, before the first blind prediction is made. */
export const MIN_HISTORY_DAYS = 2 * 365;

/** The lifetimes of a miss that are tried, in days; 0 carries nothing forward. */
export const TAU_GRID = Object.freeze([0, 5, 10, 20, 40, 80, 160]);

/** The rain a prediction may use: the total of `RAIN_DAYS` days ending `RAIN_BEFORE` days before the capture. */
export const RAIN_DAYS = 16;
export const RAIN_BEFORE = 5;

/** The engine takes no negative record, so misses are handed to it moved up by this much. */
const SHIFT = 2;

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * An interval for the next miss from past misses, through the engine.
 *
 * ⭐ `reference-class` orders its values and reads the interval off them, so an interval for
 * values moved up by a constant is the interval moved up by that constant. The misses are
 * moved up by `SHIFT`, since the engine refuses a negative record, and the interval is
 * moved back. Returns `{low, high}` or `null` when the engine declines.
 */
export function missBand(estimate, misses) {
  if (!misses.length) return null;
  const got = estimate(misses.map((e) => e + SHIFT));
  return got ? { low: got.low - SHIFT, high: got.high - SHIFT } : null;
}

/**
 * The rain total a prediction for day `t` may use, or `null` when a day of it is not read.
 * `rain` is `{byDay: Map(dayNumber → mm), lag_days}`; the window ends `RAIN_BEFORE` days and
 * the series' own delay before `t`, so it is known when the prediction is made.
 */
export function rainBefore(rain, t) {
  if (!rain) return null;
  const end = Math.floor(t) - RAIN_BEFORE - (rain.lag_days ?? 0);
  let total = 0;
  for (let d = end - RAIN_DAYS; d < end; d += 1) {
    const v = rain.byDay.get(d);
    if (v == null) return null;
    total += v;
  }
  return total;
}

/**
 * Walk the captures and predict each from those before it.
 *
 * `captures`: `[{t, cells: Float32Array (NaN where not read), read}]`, oldest first, already
 * limited to those usable. Returns per capture from the first predicted one:
 * `{k, model: Float32Array, carried: Float32Array, gap: Float32Array}`, the cycle's value, the
 * cell's latest miss against the cycle as fitted then, and the days since that miss; all
 * `NaN` for a cell not yet seen often enough. Also the final per-cell state, for the capture
 * that has not come yet.
 */
export function walk(captures, cells) {
  const xtx = new Float64Array(cells * P * P);
  const xty = new Float64Array(cells * P);
  const seen = new Int32Array(cells);
  const lastValue = new Float32Array(cells).fill(NaN);
  const lastT = new Float64Array(cells);
  const lastX = new Float64Array(cells * P);
  const coef = new Float64Array(cells * P);
  const fitted = new Uint8Array(cells);
  const t0 = captures[0].t;
  const steps = [];

  const refit = () => {
    for (let c = 0; c < cells; c += 1) {
      fitted[c] = 0;
      if (seen[c] < MIN_SEEN) continue;
      const A = [];
      for (let i = 0; i < P; i += 1) A.push(Array.from(xtx.subarray(c * P * P + i * P, c * P * P + (i + 1) * P)));
      const inv = invert(A);
      if (!inv) continue;
      for (let i = 0; i < P; i += 1) {
        let v = 0;
        for (let j = 0; j < P; j += 1) v += inv[i][j] * xty[c * P + j];
        coef[c * P + i] = v;
      }
      fitted[c] = 1;
    }
  };

  const predictAt = (x, t) => {
    const model = new Float32Array(cells).fill(NaN);
    const carried = new Float32Array(cells).fill(NaN);
    const gap = new Float32Array(cells).fill(NaN);
    for (let c = 0; c < cells; c += 1) {
      if (!fitted[c]) continue;
      let m = 0;
      let was = 0;
      for (let i = 0; i < P; i += 1) {
        m += x[i] * coef[c * P + i];
        was += lastX[c * P + i] * coef[c * P + i];
      }
      model[c] = m;
      carried[c] = lastValue[c] - was;
      gap[c] = t - lastT[c];
    }
    return { model, carried, gap };
  };

  for (let k = 0; k < captures.length; k += 1) {
    const cap = captures[k];
    const x = design(cap.t, YEAR_DAYS, HARMONICS);
    if (cap.t - t0 >= MIN_HISTORY_DAYS) {
      refit();
      steps.push({ k, ...predictAt(x, cap.t) });
    }
    for (let c = 0; c < cells; c += 1) {
      const v = cap.cells[c];
      if (Number.isNaN(v)) continue;
      for (let i = 0; i < P; i += 1) {
        xty[c * P + i] += x[i] * v;
        lastX[c * P + i] = x[i];
        for (let j = 0; j < P; j += 1) xtx[c * P * P + i * P + j] += x[i] * x[j];
      }
      seen[c] += 1;
      lastValue[c] = v;
      lastT[c] = cap.t;
    }
  }
  refit();
  return { steps, ahead: (t) => predictAt(design(t, YEAR_DAYS, HARMONICS), t), fitted };
}

const carry = (tau, gap) => (tau > 0 ? Math.exp(-gap / tau) : 0);

/**
 * Predict the captures of a place, hold the predictions to what was captured, and predict
 * the one that has not come.
 *
 * - `captures`: `[{id, time, t, platform, cells, read}]`, oldest first, every capture read.
 * - `cells`: how many cells the ground has.
 * - `next`: `{t, time, platform, …}` from `passes.js`, or `null`.
 * - `rain`: `{byDay, lag_days}` or `null`.
 * - `estimate(values)`: the engine's interval for a new value, `{low, high}` or `null`.
 * - `alpha`: the error budget the engine was asked at, for the count expected outside.
 *
 * Returns the record described in the note at the top, or `{needs}`.
 */
export function predictCaptures({ captures: all, cells, next, rain = null, estimate, alpha }) {
  const captures = all.filter((c) => c.cells && c.read >= MIN_SHARE * cells);
  const left_out = all.length - captures.length;
  if (captures.length < 2 || captures[captures.length - 1].t - captures[0].t < MIN_HISTORY_DAYS + 60) {
    return { needs: `captures over more than ${Math.round((MIN_HISTORY_DAYS + 60) / 365)} years with at least half the cells clear; there are ${captures.length}`, used: captures.length, left_out };
  }
  const { steps, ahead, fitted } = walk(captures, cells);
  if (steps.length < 20) return { needs: `at least 20 captures after the first two years; there are ${steps.length}`, used: captures.length, left_out };

  const half = steps.length >> 1;

  // How long a miss lasts: the lifetime that left the smallest squared miss on the first half.
  const sse = TAU_GRID.map(() => 0);
  let counted = 0;
  for (let s = 0; s < half; s += 1) {
    const { k, model, carried, gap } = steps[s];
    const got = captures[k].cells;
    for (let c = 0; c < cells; c += 1) {
      if (Number.isNaN(got[c]) || Number.isNaN(model[c])) continue;
      counted += 1;
      TAU_GRID.forEach((tau, i) => {
        const e = got[c] - model[c] - carry(tau, gap[c]) * carried[c];
        sse[i] += e * e;
      });
    }
  }
  const best = sse.indexOf(Math.min(...sse));
  const tau = TAU_GRID[best];

  const predicted = (step) => {
    const out = new Float32Array(cells);
    for (let c = 0; c < cells; c += 1) out[c] = step.model[c] + carry(tau, step.gap[c]) * step.carried[c];
    return out;
  };

  // The window as one piece of ground: the mean over the cells both predicted and read.
  const rows = steps.map((step) => {
    const p = predicted(step);
    const got = captures[step.k].cells;
    let sp = 0;
    let sg = 0;
    let n = 0;
    for (let c = 0; c < cells; c += 1) {
      if (Number.isNaN(got[c]) || Number.isNaN(p[c])) continue;
      sp += p[c];
      sg += got[c];
      n += 1;
    }
    return { k: step.k, time: captures[step.k].time, t: captures[step.k].t, cells: n, predicted: n ? sp / n : null, actual: n ? sg / n : null, p };
  });

  // Whether rain moves the miss, from the first half.
  const rainRaw = rows.map((r) => {
    const mm = rainBefore(rain, r.t);
    return mm == null ? null : Math.log1p(mm);
  });
  let rainTerm = { used: false, why: rain ? null : "no rain series was read" };
  let rainSeason = null;
  if (rain) {
    const usual = fitHarmonics(rows.slice(0, half).flatMap((r, i) => (rainRaw[i] == null ? [] : [[r.t, rainRaw[i]]])), YEAR_DAYS, 1);
    if (usual.needs) rainTerm = { used: false, why: `rain before too few of the early captures (${usual.needs})` };
    else {
      rainSeason = usual.coef;
      const pairs = [];
      for (let i = 0; i < half; i += 1) {
        if (rainRaw[i] == null || rows[i].predicted == null) continue;
        const x = rainRaw[i] - design(rows[i].t, YEAR_DAYS, 1).reduce((s, a, j) => s + a * usual.coef[j], 0);
        pairs.push([x, rows[i].actual - rows[i].predicted]);
      }
      const n = pairs.length;
      const sxx = pairs.reduce((s, [x]) => s + x * x, 0);
      if (n < 10 || sxx === 0) rainTerm = { used: false, why: `rain was read before only ${n} of the early captures` };
      else {
        const b = pairs.reduce((s, [x, e]) => s + x * e, 0) / sxx;
        const res = pairs.reduce((s, [x, e]) => s + (e - b * x) ** 2, 0);
        const se = Math.sqrt(res / (n - 1) / sxx);
        const used = Math.abs(b) > 2 * se;
        rainTerm = { used, b, se, pairs: n, days: RAIN_DAYS, before_days: RAIN_BEFORE + (rain.lag_days ?? 0), why: used ? null : "over the early captures its effect could not be told from none" };
      }
    }
  }
  const rainShift = (t, i) => {
    if (!rainTerm.used) return 0;
    const raw = i == null ? (() => { const mm = rainBefore(rain, t); return mm == null ? null : Math.log1p(mm); })() : rainRaw[i];
    if (raw == null) return 0;
    return rainTerm.b * (raw - design(t, YEAR_DAYS, 1).reduce((s, a, j) => s + a * rainSeason[j], 0));
  };
  rows.forEach((r, i) => {
    r.rain_shift = rainShift(r.t, i);
    if (r.predicted != null) {
      r.predicted += r.rain_shift;
      r.miss = r.actual - r.predicted;
    } else r.miss = null;
  });

  // The band of the window, held to the second half: each from the misses before it.
  const outcomes = [];
  for (let i = half; i < rows.length; i += 1) {
    const r = rows[i];
    if (r.miss == null) continue;
    const band = missBand(estimate, rows.slice(0, i).flatMap((q) => (q.miss == null ? [] : [q.miss])));
    if (!band) continue;
    r.low = r.predicted + band.low;
    r.high = r.predicted + band.high;
    r.hit = r.actual < r.low ? "below" : r.actual > r.high ? "above" : "within";
    outcomes.push(r);
  }

  // Per cell: the misses so far, the newest capture against its band, and the one to come.
  const missesOf = Array.from({ length: cells }, () => []);
  const outsideBefore = [];
  const last = rows[rows.length - 1];
  // The capture used before the newest: the pair the change test is asked about (note 61).
  const prior = rows.length > 1 ? captures[rows[rows.length - 2].k] : null;
  const newest = {
    id: captures[last.k].id,
    before: prior ? { id: prior.id, time: prior.time, platform: prior.platform } : null,
    time: captures[last.k].time,
    platform: captures[last.k].platform,
    sun_elevation: captures[last.k].sun_elevation ?? null,
    predicted: new Float32Array(cells).fill(NaN),
    low: new Float32Array(cells).fill(NaN),
    high: new Float32Array(cells).fill(NaN),
    actual: captures[last.k].cells,
    status: new Uint8Array(cells),
    counts: { within: 0, below: 0, above: 0, unread: 0, unbanded: 0 },
  };
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const got = captures[r.k].cells;
    const isLast = i === rows.length - 1;
    for (let c = 0; c < cells; c += 1) {
      const p = r.p[c] + r.rain_shift;
      if (isLast) {
        newest.predicted[c] = p;
        if (Number.isNaN(got[c])) {
          newest.counts.unread += 1;
        } else if (Number.isNaN(p)) {
          newest.status[c] = 4;
          newest.counts.unbanded += 1;
        } else {
          const band = missBand(estimate, missesOf[c]);
          if (!band) {
            newest.status[c] = 4;
            newest.counts.unbanded += 1;
          } else {
            newest.low[c] = p + band.low;
            newest.high[c] = p + band.high;
            const s = got[c] < newest.low[c] ? 2 : got[c] > newest.high[c] ? 3 : 1;
            newest.status[c] = s;
            newest.counts[s === 1 ? "within" : s === 2 ? "below" : "above"] += 1;
          }
        }
      }
      if (!Number.isNaN(got[c]) && !Number.isNaN(p)) missesOf[c].push(got[c] - p);
    }
  }

  // A yardstick for "how many cells outside is many". For each earlier checked capture, the
  // share of its cells that lay outside that cell's own central range of misses (the same
  // error budget, read off the cell's misses directly). ⚠️ It is not the engine's band and
  // uses every miss of the cell, later ones too; it says how unevenly misses fall across
  // captures, because the cells of one capture move together.
  const ranges = missesOf.map((m) => quantilePair(m, alpha));
  for (let i = half; i < rows.length - 1; i += 1) {
    const r = rows[i];
    const got = captures[r.k].cells;
    let below = 0;
    let above = 0;
    let n = 0;
    for (let c = 0; c < cells; c += 1) {
      const p = r.p[c] + r.rain_shift;
      if (Number.isNaN(got[c]) || Number.isNaN(p)) continue;
      const lowHigh = ranges[c];
      if (!lowHigh) continue;
      n += 1;
      const e = got[c] - p;
      if (e < lowHigh[0]) below += 1;
      else if (e > lowHigh[1]) above += 1;
    }
    if (n) {
      outsideBefore.push((below + above) / n);
      r.cells_below = below / n;
      r.cells_above = above / n;
    }
  }

  let nextOut = null;
  if (next) {
    const a = ahead(next.t);
    const shift = rainShift(next.t, null);
    const out = {
      ...next,
      rain_shift: shift,
      rain_known: rainTerm.used ? rainBefore(rain, next.t) != null : null,
      predicted: new Float32Array(cells).fill(NaN),
      low: new Float32Array(cells).fill(NaN),
      high: new Float32Array(cells).fill(NaN),
      banded: 0,
    };
    let sp = 0;
    let n = 0;
    for (let c = 0; c < cells; c += 1) {
      if (Number.isNaN(a.model[c])) continue;
      const p = a.model[c] + carry(tau, a.gap[c]) * a.carried[c] + shift;
      out.predicted[c] = p;
      sp += p;
      n += 1;
      const band = missBand(estimate, missesOf[c]);
      if (band) {
        out.low[c] = p + band.low;
        out.high[c] = p + band.high;
        out.banded += 1;
      }
    }
    const band = missBand(estimate, rows.flatMap((q) => (q.miss == null ? [] : [q.miss])));
    out.window = n ? { predicted: sp / n, low: band ? sp / n + band.low : null, high: band ? sp / n + band.high : null, cells: n } : null;
    nextOut = out;
  }

  // The window's own year, as a cycle record, for the reader to see what is being carried.
  const year = cycleOf({
    name: "year",
    quantity: "normalized_difference_vegetation_index",
    unit: "1",
    period: YEAR_DAYS,
    period_unit: "d",
    harmonics: HARMONICS,
    epoch: "1970-01-01",
    samples: captures.map((c) => {
      let s = 0;
      let n = 0;
      for (let i = 0; i < cells; i += 1) {
        if (!Number.isNaN(c.cells[i])) {
          s += c.cells[i];
          n += 1;
        }
      }
      return [c.t, s / n];
    }),
  });

  return {
    used: captures.length,
    left_out,
    first: captures[0].time,
    last: captures[captures.length - 1].time,
    predicted_from: captures[steps[0].k].time,
    blind: steps.length,
    tuned_on: half,
    fitted_cells: fitted.reduce((n, f) => n + f, 0),
    tau_days: tau,
    tau_tried: TAU_GRID.map((t, i) => ({ tau_days: t, rms: counted ? Math.sqrt(sse[i] / counted) : null })),
    rain: rainTerm,
    year,
    rows: rows.map(({ p, ...r }) => r),
    outcomes: outcomes.map((r) => ({ low: r.low, high: r.high, actual: r.actual })),
    median_width: median(outcomes.map((r) => r.high - r.low)),
    newest,
    outside_before: { share_median: median(outsideBefore), share_max: outsideBefore.length ? Math.max(...outsideBefore) : null, captures: outsideBefore.length },
    next: nextOut,
  };
}

/** The `alpha/2` and `1 - alpha/2` order statistics of a list, or `null` with fewer than ten. */
function quantilePair(xs, alpha) {
  if (xs.length < 10) return null;
  const s = [...xs].sort((a, b) => a - b);
  const lo = Math.max(0, Math.floor((alpha / 2) * (s.length - 1)));
  const hi = Math.min(s.length - 1, Math.ceil((1 - alpha / 2) * (s.length - 1)));
  return [s[lo], s[hi]];
}
