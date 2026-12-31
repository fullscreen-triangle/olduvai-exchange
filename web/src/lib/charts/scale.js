/**
 * Scales, ticks and colours for the charts the exchange draws itself.
 *
 * spectacular draws twelve kinds of view. The charts beside them (lines and bands, heat
 * maps, rasters with contours, polar plots, box and violin plots, trees and the rest) are
 * drawn here as plain SVG, and this file is the arithmetic under all of them.
 *
 * Pure. Tests: `node --test web/src/lib/charts/charts.test.mjs`.
 */

export const finite = (x) => typeof x === "number" && Number.isFinite(x);

/** The least and greatest finite value, widened by `pad` of the span either side. */
export function extent(values, pad = 0) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (!finite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (lo === Infinity) return [0, 1];
  const span = hi - lo || Math.abs(hi) || 1;
  return [lo - span * pad, hi + span * pad];
}

/** Round tick values between two ends, about `n` of them, on steps of 1, 2, 2.5 or 5. */
export function ticks(lo, hi, n = 5) {
  if (!finite(lo) || !finite(hi)) return [];
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / Math.max(1, n);
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw - 1e-12) ?? raw;
  const out = [];
  for (let t = Math.ceil(lo / step - 1e-9) * step; t <= hi + step * 1e-9; t += step) out.push(Number(t.toPrecision(12)));
  return out;
}

/** A straight-line scale from a domain to a range; `invert` goes back. */
export function linear([d0, d1], [r0, r1]) {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  const f = (v) => r0 + (v - d0) * k;
  f.invert = (r) => (k === 0 ? d0 : d0 + (r - r0) / k);
  f.domain = [d0, d1];
  f.range = [r0, r1];
  return f;
}

/** A logarithmic scale (both ends of the domain positive). */
export function log([d0, d1], [r0, r1]) {
  const a = Math.log(d0);
  const k = (r1 - r0) / (Math.log(d1) - a);
  const f = (v) => r0 + (Math.log(v) - a) * k;
  f.invert = (r) => Math.exp(a + (r - r0) / k);
  f.domain = [d0, d1];
  f.range = [r0, r1];
  return f;
}

/** Equal bands for categories along a range, with a share of each band left as a gap. */
export function bands(categories, [r0, r1], gap = 0.15) {
  const step = categories.length ? (r1 - r0) / categories.length : 0;
  const index = new Map(categories.map((c, i) => [c, i]));
  const f = (c) => (index.has(c) ? r0 + index.get(c) * step + (step * gap) / 2 : NaN);
  f.width = step * (1 - gap);
  f.step = step;
  f.centre = (c) => f(c) + f.width / 2;
  f.categories = categories;
  return f;
}

/** A number for an axis or a label: up to four significant digits, no trailing zeros. */
export function fmt(v, digits = 4) {
  if (!finite(v)) return "–";
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e6 || a < 1e-3) return v.toExponential(2).replace("e+", "e");
  return String(Number(v.toPrecision(digits)));
}

const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));

/** A colour ramp through stops `[[r, g, b], …]`: a function from a share in [0, 1] to `rgb(…)`. */
export function ramp(stops) {
  return (t) => {
    if (!finite(t)) return "rgb(60,60,66)";
    const u = Math.min(1, Math.max(0, t)) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(u));
    const [r, g, b] = mix(stops[i], stops[i + 1], u - i);
    return `rgb(${r},${g},${b})`;
  };
}

/** Dark blue through green to yellow: for a quantity that only grows. */
export const SEQUENTIAL = ramp([[40, 20, 80], [50, 80, 140], [40, 130, 140], [70, 170, 110], [160, 205, 80], [250, 230, 60]]);
/** Blue through near-black to red: for a departure either side of zero. */
export const DIVERGING = ramp([[70, 130, 210], [50, 80, 130], [38, 38, 43], [150, 70, 60], [220, 90, 70]]);
/** Brown through yellow to green: for greenness. */
export const GREENING = ramp([[120, 90, 55], [190, 170, 100], [150, 185, 95], [70, 150, 80], [20, 100, 60]]);
/** Low ground dark, high ground light: for heights. */
export const RELIEF = ramp([[35, 60, 85], [55, 110, 95], [130, 150, 90], [190, 170, 120], [235, 225, 205]]);
/** Dry to wet. */
export const WETNESS = ramp([[110, 80, 50], [170, 150, 100], [110, 160, 170], [60, 120, 200], [40, 70, 160]]);
/** Cold to hot. */
export const HEAT = ramp([[40, 60, 150], [70, 140, 190], [200, 190, 120], [225, 130, 60], [190, 50, 40]]);

/** Colours for series that are told apart, readable on the site's near-black. */
export const SERIES = Object.freeze(["#c2703f", "#6f9bd1", "#d9a441", "#4c9a6a", "#8a6fc7", "#d0584a", "#59b3a6", "#c98bb0", "#9aa35a", "#ececee"]);

/** The share of the way from `lo` to `hi` at which `v` lies, held to [0, 1]. */
export const share = (v, lo, hi) => (!finite(v) || hi === lo ? NaN : Math.min(1, Math.max(0, (v - lo) / (hi - lo))));
