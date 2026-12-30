/**
 * The change test on a pyramid of block means, and the same test read as greenness.
 *
 * # ⭐ What a change is here
 *
 * Two captures of one ground always differ. The satellite was not over exactly the same
 * pixel (registration), the air and the sun were not the same (gain), and the sensor adds
 * noise. A **change** is a difference that none of those *declared* differences explains.
 *
 * So for each block of the ground, at block sides L = 1, 2, 4 … 64 pixels, the before-capture
 * says what the after-capture's block mean may be if nothing changed:
 *
 *     [lo, hi] = [g⁻, g⁺] · [m⁻, m⁺] + [c⁻, c⁺]
 *
 * [m⁻, m⁺] is the least and greatest block mean of the before-capture over every shift of at
 * most `r` pixels (`blocks.js:shiftEnvelope`); [g⁻, g⁺] is the gain, the lower median of block
 * ratios over a tile, widened by a declared tolerance τ; [c⁻, c⁺] a declared offset. A block
 * is **certified** as changed when the after-capture lies farther than k·σ outside that
 * interval, σ the noise of the difference at that block side.
 *
 * k is set by a union bound over every test made: k = Φ⁻¹(1 − ε / 2n), n the number of tests.
 * While the declared differences hold, the expected number of blocks certified by noise alone
 * is at most ε, whatever the noise does between blocks. That is the whole promise, and it is
 * conditional: a cloud the scene's mask missed is a difference nobody declared, and it is
 * certified, correctly, as a change.
 *
 * This is kage's test (`kage/docs/derivation`, statements D3.4, T4.1, D6.1, T8.2, D9.1). It
 * is checked against kage's Python in `change.test.mjs`.
 *
 * # ⭐ Greenness: the same intervals, carried through a ratio
 *
 * `growth` asks the same question of the normalised difference vegetation index,
 * (nir − red) / (nir + red). It runs `decide` on the red and the near-infrared bands, so each
 * has its interval and its noise, and carries the box of the two through the index.
 *
 * The index is linear-fractional, so over a box on which its denominator stays positive it is
 * quasi-linear, and its least and greatest values are at corners of the box. So
 *
 *     [v⁻, v⁺] = least and greatest of f(n, r) over n ∈ [n⁻ − kσₙ, n⁺ + kσₙ], r ∈ [r⁻ − kσᵣ, r⁺ + kσᵣ]
 *
 * holds the after-capture's index whenever both bands' noise stays within k·σ. Two bands are
 * two tests a block, so n counts band-blocks and the union bound is unchanged. An index above
 * v⁺ is certified **growth**, below v⁻ certified **loss**.
 *
 * No network and no file here.
 */

import { blockMeans, image, immerkaer, interior, shiftEnvelope, tileGain } from "./blocks.js";

/** Block sides tested, in pixels: 10 m to 640 m on Sentinel-2's 10 m bands. */
export const SIZES = Object.freeze([1, 2, 4, 8, 16, 32, 64]);

/**
 * Φ⁻¹ of a lower tail `p` (Acklam's rational approximation; relative error below 1.2e-9).
 *
 * ⚠️ It takes the tail, not 1 − tail: for ε = 1 over twenty million tests the tail is 2.5e-8,
 * and 1 − 2.5e-8 has already lost a third of its digits before any approximation starts.
 */
export function probitTail(p) {
  if (!(p > 0 && p < 1)) throw new Error("a tail probability lies strictly between 0 and 1");
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lowTail = (q) => {
    const s = Math.sqrt(-2 * Math.log(q));
    return (((((c[0] * s + c[1]) * s + c[2]) * s + c[3]) * s + c[4]) * s + c[5]) / ((((d[0] * s + d[1]) * s + d[2]) * s + d[3]) * s + 1);
  };
  if (p < 0.02425) return lowTail(p);
  if (p > 1 - 0.02425) return -lowTail(1 - p);
  const q = p - 0.5;
  const t = q * q;
  return ((((((a[0] * t + a[1]) * t + a[2]) * t + a[3]) * t + a[4]) * t + a[5]) * q) / (((((b[0] * t + b[1]) * t + b[2]) * t + b[3]) * t + b[4]) * t + 1);
}

/** k with n · P(|Z| > k) = ε, Z standard normal (kage T8.2). */
export function threshold(nTests, eps) {
  if (!(nTests >= 1) || !(eps > 0 && eps < 2 * nTests)) throw new Error("needs n ≥ 1 and 0 < ε < 2n");
  return -probitTail(eps / (2 * nTests));
}

/** Blocks over all levels for an image of `w`×`h` pixels (the interior grid of each level). */
export function countTests(w, h, sizes = SIZES) {
  return sizes.reduce((n, s) => n + Math.floor((h - 2) / s) * Math.floor((w - 2) / s), 0);
}

/** [a] · [b] for intervals of any sign: the extremes are among the four corner products. */
export function mul(alo, ahi, blo, bhi) {
  const p = [alo * blo, alo * bhi, ahi * blo, ahi * bhi];
  return [Math.min(...p), Math.max(...p)];
}

/** Distance from y to [lo, hi]; zero inside. */
export const gap = (y, lo, hi) => Math.max(0, Math.max(lo - y, y - hi));

const bySize = (v, size, fallback = 0) => (v != null && typeof v === "object" ? v[size] ?? fallback : v ?? fallback);

/** The noise σ of one image's block means at a block side, by the pair's convention for it. */
function levelSigma(v, size, x) {
  if (v != null && typeof v === "object") return Number(v[size]);
  if (v == null) {
    const b = blockMeans(interior(x, size), size);
    return Math.min(b.w, b.h) >= 3 ? immerkaer(b) : NaN;
  }
  return Number(v) / size;
}

/**
 * Run the test at each block side in `sizes`.
 *
 * `pair`: `{x, y, sigmaX, sigmaY}`, the before and after images on one pixel grid. A σ that is
 * a number is the white noise of one pixel, so a block's is σ/L; `null` measures it on each
 * level's block means (Immerkær), which counts noise that neighbouring pixels share; an object
 * gives it by block side.
 *
 * `nTests` is the total over everything the caller tests (levels, bands, windows): that total
 * is what keeps the expected false certifications at most `eps`.
 *
 * Options: `tau` the relative gain tolerance (a number, or by block side); `tilePx` the tile
 * side in pixels for the gain median, or `null` for unit gain; `r` the registration shift in
 * pixels; `offset` [c⁻, c⁺]; `slack` an absolute tolerance on both ends.
 *
 * Per level: `{size, k, w, h, y, lo, hi, sigma, z, certified, tested, widthReg, widthGain,
 * nTested, nCertified}`, block arrays row by row.
 */
export function decide(pair, sizes, eps, nTests, { tau = 0, tilePx = 512, r = 1, offset = [0, 0], slack = 0 } = {}) {
  const k = threshold(nTests, eps);
  return sizes.map((size) => {
    const t = bySize(tau, size);
    const sl = bySize(slack, size);
    const { lo: mlo, hi: mhi } = shiftEnvelope(pair.x, size, r);
    const m0 = blockMeans(interior(pair.x, size), size);
    const yb = blockMeans(interior(pair.y, size), size);
    const g = tilePx == null ? image(yb.w, yb.h, new Float64Array(yb.v.length).fill(1)) : tileGain(yb, m0, Math.max(1, Math.floor(tilePx / size)));
    const sx = levelSigma(pair.sigmaX, size, pair.x);
    const sy = levelSigma(pair.sigmaY, size, pair.y);
    const n = yb.v.length;
    const out = {
      size,
      k,
      w: yb.w,
      h: yb.h,
      y: yb.v,
      gain: g.v,
      lo: new Float64Array(n),
      hi: new Float64Array(n),
      sigma: new Float64Array(n),
      z: new Float64Array(n),
      certified: new Uint8Array(n),
      tested: new Uint8Array(n),
      widthReg: new Float64Array(n),
      widthGain: new Float64Array(n),
      nTested: 0,
      nCertified: 0,
    };
    for (let i = 0; i < n; i += 1) {
      const gi = g.v[i];
      const glo = gi * (1 - t);
      const ghi = gi * (1 + t);
      // The corners rule of `mul`, written out: this loop runs some 150,000 times a level.
      const a1 = glo * mlo.v[i];
      const a2 = glo * mhi.v[i];
      const a3 = ghi * mlo.v[i];
      const a4 = ghi * mhi.v[i];
      const plo = Math.min(a1, a2, a3, a4);
      const phi = Math.max(a1, a2, a3, a4);
      const b1 = gi * mlo.v[i];
      const b2 = gi * mhi.v[i];
      const rlo = Math.min(b1, b2);
      const rhi = Math.max(b1, b2);
      const lo = plo + offset[0] - sl;
      const hi = phi + offset[1] + sl;
      const gmax = Math.max(Math.abs(glo), Math.abs(ghi));
      const sigma = Math.sqrt(sy * sy + gmax * gmax * sx * sx);
      const tested = Number.isFinite(lo) && Number.isFinite(hi) && Number.isFinite(yb.v[i]) && Number.isFinite(sigma) && sigma > 0;
      out.lo[i] = lo;
      out.hi[i] = hi;
      out.sigma[i] = sigma;
      out.widthReg[i] = rhi - rlo;
      out.widthGain[i] = hi - lo - (rhi - rlo);
      if (tested) {
        out.tested[i] = 1;
        out.nTested += 1;
        out.z[i] = gap(yb.v[i], lo, hi) / sigma;
        if (out.z[i] > k) {
          out.certified[i] = 1;
          out.nCertified += 1;
        }
      }
    }
    return out;
  });
}

/**
 * Per block, the change in the after-capture's mean beyond which the block is certified with
 * probability at least one half: the interval's width plus k·σ (kage D9.1). It is the smallest
 * change worth looking for at that block side, and it is a lower bound: it holds for a change
 * that keeps to one block.
 */
export function deltaMin(level) {
  const out = new Float64Array(level.lo.length);
  for (let i = 0; i < out.length; i += 1) out[i] = level.hi[i] - level.lo[i] + level.k * level.sigma[i];
  return out;
}

/**
 * Per block, the least τ that leaves it uncertified, from a level run at τ = 0; `NaN` where
 * untested (kage, `validation/change/e1_null.py:needed`). σ is the one at τ = 0, which the gain
 * tolerance only raises, so this is an upper bound on the least τ.
 *
 * ⭐ It is what a tolerance is calibrated from: run pairs over which nothing on the ground is
 * taken to have changed, and the fixed rule (kage C6.2) declares, per band and block side, the
 * largest τ any block of any of them needed.
 */
export function neededTau(level) {
  const out = new Float64Array(level.y.length).fill(NaN);
  for (let i = 0; i < out.length; i += 1) {
    if (!level.tested[i]) continue;
    const ks = level.k * level.sigma[i];
    out[i] = Math.max(0, (level.y[i] - ks) / level.hi[i] - 1, 1 - (level.y[i] + ks) / level.lo[i]);
  }
  return out;
}

/** The normalised difference (n − r)/(n + r). */
export const ndvi = (n, r) => (n - r) / (n + r);

/**
 * The index's least and greatest values over the box n ∈ [nlo, nhi], r ∈ [rlo, rhi], or
 * `null` where the denominator can reach zero inside the box (the index is then unbounded).
 */
export function ndviRange(nlo, nhi, rlo, rhi) {
  if (!(nlo + rlo > 0)) return null;
  const v = [ndvi(nlo, rlo), ndvi(nlo, rhi), ndvi(nhi, rlo), ndvi(nhi, rhi)];
  return [Math.min(...v), Math.max(...v)];
}

/**
 * The greenness test: `red` and `nir` are pairs as for `decide`, on one pixel grid. `nTests`
 * counts band-blocks (two a block). Per level: `{size, k, w, h, before, after, lo, hi, growth,
 * loss, tested, nTested, nGrowth, nLoss}`; `before` and `after` are the index of each capture's
 * block means, `lo` and `hi` the interval the declared differences allow the after-capture.
 */
export function growth(red, nir, sizes, eps, nTests, options = {}) {
  const tauOf = (band) => (options.tau && typeof options.tau === "object" && options.tau[band] != null ? options.tau[band] : options.tau ?? 0);
  const R = decide(red, sizes, eps, nTests, { ...options, tau: tauOf("red") });
  const N = decide(nir, sizes, eps, nTests, { ...options, tau: tauOf("nir") });
  return R.map((lr, s) => {
    const ln = N[s];
    const size = lr.size;
    const xr = blockMeans(interior(red.x, size), size).v;
    const xn = blockMeans(interior(nir.x, size), size).v;
    const n = lr.y.length;
    const out = {
      size,
      k: lr.k,
      w: lr.w,
      h: lr.h,
      before: new Float64Array(n).fill(NaN),
      after: new Float64Array(n).fill(NaN),
      lo: new Float64Array(n).fill(NaN),
      hi: new Float64Array(n).fill(NaN),
      growth: new Uint8Array(n),
      loss: new Uint8Array(n),
      tested: new Uint8Array(n),
      nTested: 0,
      nGrowth: 0,
      nLoss: 0,
    };
    for (let i = 0; i < n; i += 1) {
      if (xr[i] + xn[i] > 0) out.before[i] = ndvi(xn[i], xr[i]);
      if (lr.y[i] + ln.y[i] > 0) out.after[i] = ndvi(ln.y[i], lr.y[i]);
      if (!lr.tested[i] || !ln.tested[i] || !Number.isFinite(out.after[i])) continue;
      const box = ndviRange(ln.lo[i] - lr.k * ln.sigma[i], ln.hi[i] + lr.k * ln.sigma[i], lr.lo[i] - lr.k * lr.sigma[i], lr.hi[i] + lr.k * lr.sigma[i]);
      if (!box) continue;
      [out.lo[i], out.hi[i]] = box;
      out.tested[i] = 1;
      out.nTested += 1;
      if (out.after[i] > box[1]) {
        out.growth[i] = 1;
        out.nGrowth += 1;
      } else if (out.after[i] < box[0]) {
        out.loss[i] = 1;
        out.nLoss += 1;
      }
    }
    return out;
  });
}
