/**
 * Block means, the registration envelope, the noise of an image, and the gain between two.
 *
 * # Where this comes from
 *
 * The test is kage's (`kage/docs/derivation`, chapters 3 to 6), written here a second time
 * because the exchange's pages run JavaScript. ⭐ It is checked against kage's own Python on a
 * recorded case (`fixtures/kage.json`, made by `fixtures/make_kage_fixture.py`): the same
 * images give the same intervals to 1e-9 and the same certified blocks. A change to either
 * side that breaks that agreement fails `change.test.mjs`.
 *
 * # The shape of an image
 *
 * `{w, h, v}`: `w` columns by `h` rows, `v` a `Float64Array` row by row. `NaN` is a pixel
 * that is not read (masked, or no data). A block holding one such pixel has a `NaN` mean and
 * is not tested: half a block is not a block.
 *
 * No network and no file here.
 */

export const image = (w, h, v = new Float64Array(w * h)) => ({ w, h, v });

/** Exact means over non-overlapping `size`×`size` blocks; a partial last row or column is dropped. */
export function blockMeans(x, size) {
  const bw = Math.floor(x.w / size);
  const bh = Math.floor(x.h / size);
  const out = new Float64Array(bw * bh);
  for (let j = 0; j < bh * size; j += 1) {
    const row = j * x.w;
    const orow = Math.floor(j / size) * bw;
    for (let i = 0; i < bw * size; i += 1) out[orow + Math.floor(i / size)] += x.v[row + i];
  }
  const n = size * size;
  for (let k = 0; k < out.length; k += 1) out[k] /= n;
  return image(bw, bh, out);
}

/** A window of `x`: `w`×`h` pixels from column `i0`, row `j0`. */
export function crop(x, i0, j0, w, h) {
  const out = new Float64Array(w * h);
  for (let j = 0; j < h; j += 1) out.set(x.v.subarray((j0 + j) * x.w + i0, (j0 + j) * x.w + i0 + w), j * w);
  return image(w, h, out);
}

/** The grid every level works on: a one-pixel margin removed, cut to a multiple of `size`. */
export function interior(x, size) {
  const h = Math.floor((x.h - 2) / size) * size;
  const w = Math.floor((x.w - 2) / size) * size;
  return crop(x, 1, 1, w, h);
}

/**
 * Block means of `x` moved by each integer shift (di, dj) ∈ {-1, 0, 1}²: `nine[a][b]` for
 * di = a − 1, dj = b − 1. Blocks are laid on `interior(x, size)`; shift (di, dj) reads
 * x[i + di, j + dj].
 */
export function shiftedBlockMeans(x, size) {
  const h = Math.floor((x.h - 2) / size) * size;
  const w = Math.floor((x.w - 2) / size) * size;
  const nine = [];
  for (const di of [-1, 0, 1]) {
    const row = [];
    for (const dj of [-1, 0, 1]) row.push(blockMeans(crop(x, 1 + dj, 1 + di, w, h), size));
    nine.push(row);
  }
  return nine;
}

/** Bilinear weights over {-1, 0, 1} for the shift values −r, 0, r. */
const weights = (r) => [
  [r, 1 - r, 0],
  [0, 1, 0],
  [0, 1 - r, r],
];

/**
 * [least, greatest] block mean of `x` over every shift with |δ|∞ ≤ r (kage T4.1).
 *
 * With r = 1 the extremes are among the nine integer shifts themselves; with r < 1 among the
 * nine corner shifts, each a bilinear mix of the integer ones (a block mean is linear, so it
 * commutes with the interpolation). Returns `{lo, hi}` as images of blocks.
 */
export function shiftEnvelope(x, size, r = 1) {
  if (!(r >= 0 && r <= 1)) throw new Error("r must lie in [0, 1]");
  const nine = shiftedBlockMeans(x, size);
  const { w, h } = nine[1][1];
  if (r === 0) return { lo: image(w, h, nine[1][1].v.slice()), hi: image(w, h, nine[1][1].v.slice()) };
  const values = [];
  if (r === 1) {
    for (const row of nine) for (const b of row) values.push(b.v);
  } else {
    const ws = weights(r);
    for (const wa of ws) {
      for (const wb of ws) {
        const v = new Float64Array(w * h);
        for (let i = 0; i < 3; i += 1) {
          for (let j = 0; j < 3; j += 1) {
            const c = wa[i] * wb[j];
            const src = nine[i][j].v;
            // ⚠️ A zero weight still multiplies: 0 · NaN is NaN, as in kage's einsum, so a
            // block whose shifted neighbour is unread stays untested at every r.
            for (let k = 0; k < v.length; k += 1) v[k] += c * src[k];
          }
        }
        values.push(v);
      }
    }
  }
  const lo = new Float64Array(w * h);
  const hi = new Float64Array(w * h);
  for (let k = 0; k < lo.length; k += 1) {
    let a = values[0][k];
    let b = values[0][k];
    for (let s = 1; s < values.length; s += 1) {
      a = Math.min(a, values[s][k]);
      b = Math.max(b, values[s][k]);
    }
    lo[k] = a;
    hi[k] = b;
  }
  return { lo: image(w, h, lo), hi: image(w, h, hi) };
}

const HALF_NORMAL_MEDIAN = 0.6744897501960817;

/** The finite values, sorted, as a typed array (its sort is numeric and native). */
function sortedFinite(values) {
  const out = new Float64Array(values.length);
  let n = 0;
  for (const v of values) if (Number.isFinite(v)) out[n++] = v;
  return out.subarray(0, n).sort();
}

/** The median of the finite values, the mean of the two middle ones for an even count; `NaN` for none. */
export function median(values) {
  const s = sortedFinite(values);
  if (!s.length) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * σ of white noise in `x` (Immerkær 1996), with a median in place of the mean so that edges,
 * which hold few pixels, do not raise it (kage ch. 5): median |N∗x| / (6 · 0.6745), N the
 * 3×3 kernel [1 −2 1; −2 4 −2; 1 −2 1], over every pixel whose 3×3 neighbourhood is read.
 */
export function immerkaer(x) {
  const out = new Float64Array(Math.max(0, (x.h - 2) * (x.w - 2)));
  let n = 0;
  const at = (j, i) => x.v[j * x.w + i];
  for (let j = 1; j < x.h - 1; j += 1) {
    for (let i = 1; i < x.w - 1; i += 1) {
      const c =
        at(j - 1, i - 1) - 2 * at(j - 1, i) + at(j - 1, i + 1) -
        2 * at(j, i - 1) + 4 * at(j, i) - 2 * at(j, i + 1) +
        at(j + 1, i - 1) - 2 * at(j + 1, i) + at(j + 1, i + 1);
      if (Number.isFinite(c)) out[n++] = Math.abs(c);
    }
  }
  return n ? median(out.subarray(0, n)) / (6 * HALF_NORMAL_MEDIAN) : NaN;
}

/** The value of rank ⌈m/2⌉ (counting from 1) among the m finite entries; `NaN` for none. */
export function lowerMedian(values) {
  const s = sortedFinite(values);
  return s.length ? s[((s.length + 1) >> 1) - 1] : NaN;
}

/**
 * Per block, the lower median of yb/xb over its tile of `tile`×`tile` blocks (kage D6.1).
 *
 * ⭐ While fewer than half the blocks of a tile changed, the estimate lies between two order
 * statistics of the unchanged ratios (kage T6.1): a change has to cover half the ground to move
 * the gain, and then it is the change, not the gain, that the test cannot see.
 */
export function tileGain(yb, xb, tile) {
  const ratio = new Float64Array(yb.v.length);
  for (let k = 0; k < ratio.length; k += 1) ratio[k] = xb.v[k] > 0 ? yb.v[k] / xb.v[k] : NaN;
  const g = new Float64Array(ratio.length);
  for (let j0 = 0; j0 < yb.h; j0 += tile) {
    for (let i0 = 0; i0 < yb.w; i0 += tile) {
      const part = [];
      for (let j = j0; j < Math.min(j0 + tile, yb.h); j += 1) for (let i = i0; i < Math.min(i0 + tile, yb.w); i += 1) part.push(ratio[j * yb.w + i]);
      const m = lowerMedian(part);
      for (let j = j0; j < Math.min(j0 + tile, yb.h); j += 1) for (let i = i0; i < Math.min(i0 + tile, yb.w); i += 1) g[j * yb.w + i] = m;
    }
  }
  return image(yb.w, yb.h, g);
}
