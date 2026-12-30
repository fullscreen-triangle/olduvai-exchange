/**
 * Two captures of the profile's ground, compared: the window they are read in, what is read
 * from each pixel, and what goes back to the page.
 *
 * # ⭐ The window is the capture's own pixels, not the terrain's cells
 *
 * The next-capture reason sums a capture into the terrain's cells (`lib/s2/cells.js`), since
 * it says something about each cell of the ground. The change test cannot: it needs blocks of
 * 1, 2, 4 … 64 pixels laid on one pixel grid, and two captures of one tile share that grid
 * exactly, while the terrain's cells are in degrees and cut a pixel anywhere. So the window is
 * `SIDE` pixels of 10 m on a side, centred on the profile's place in the tile's own grid:
 * 3.86 km, about the terrain window, and one pixel of margin around six blocks of 64.
 *
 * # What a pixel is read as
 *
 * Reflectance, from the stored number by the scene's scale and offset. A pixel is read when
 * the scene's classification calls it vegetation, bare ground or water (`READ`) and its number
 * is not the no-data value; otherwise it is `NaN` and every block holding it goes untested.
 *
 * ⚠️ `READ` is stricter than the next-capture reason's clear set: *unclassified* (7) is left
 * out. kage's desert test found that the largest false changes were clouds the classification
 * had missed (`kage/docs/derivation/12-ledger.md`, O12.1), and *unclassified* is where it did
 * not decide. Water is kept, since a river that rose is a change worth finding.
 *
 * ⚠️ The offset: the catalogue says per capture whether the stored numbers already had their
 * zero point taken out (`earthsearch:boa_offset_applied`). kage found that flag wrong on a
 * desert tile of 2022; the next-capture reason found it right here in 2026. So it is followed
 * and checked: with the zero point taken out, dark ground (shade, water, dense leaves) has
 * blue numbers well under 1,000; with it left in, no clear pixel does. A capture whose numbers
 * say the opposite of its flag is not compared (`offsetConflict`).
 *
 * No network here.
 */

import { blockMeans, image, immerkaer, median } from "./blocks.js";
import { CALIBRATION } from "./calibration.js";
import { SIZES, countTests, decide, deltaMin, growth, threshold } from "./decide.js";
import { blocksInside } from "../regions/helicopter/inside.js";

/** The window's side in 10 m pixels: a margin of one around 384 = 6 × 64. Even, for the 20 m classification. */
export const SIDE = 386;

/** Scene classes read: vegetation, not vegetated, water. */
export const READ = Object.freeze({ 4: "vegetation", 5: "not vegetated", 6: "water" });

const READ_CLASS = Uint8Array.from({ length: 256 }, (_, c) => (c in READ ? 1 : 0));

/** The four 10 m bands, by the catalogue's names. */
export const BANDS = Object.freeze(["blue", "green", "red", "nir"]);

/** Expected blocks certified by noise alone, per comparison, while the declared differences hold. */
export const EPS = 1;

/** The gain is a median over tiles of this many pixels; the window's 384 fit in one. */
export const TILE_PX = 512;

/**
 * The tolerance kage calibrated on Libya-4 (2022, six pairs five days apart): per band and block
 * side, the largest relative gain tolerance any calibration pair needed
 * (`kage/validation/change/results/e1_tolerance.json`, kage commit 8488628, the fixed rule C6.2).
 *
 * ⚠️ It was calibrated on a desert, and this ground is a savanna. It is the declared tolerance
 * the page starts from, and the page says where it comes from; it is not a measurement of
 * how far this ground's captures differ when nothing changed.
 */
export const LIBYA4_TAU = Object.freeze({
  blue: { 1: 0.2626, 2: 0.2934, 4: 0.2973, 8: 0.2776, 16: 0.1904, 32: 0.1414, 64: 0.0885 },
  green: { 1: 0.1677, 2: 0.1828, 4: 0.1844, 8: 0.163, 16: 0.1222, 32: 0.0952, 64: 0.0492 },
  red: { 1: 0.1389, 2: 0.1517, 4: 0.1518, 8: 0.1303, 16: 0.0929, 32: 0.068, 64: 0.034 },
  nir: { 1: 0.1146, 2: 0.1258, 4: 0.1272, 8: 0.1079, 16: 0.0817, 32: 0.0523, 64: 0.0275 },
});

/** The tolerances a page may choose, by name. A number is a tolerance for every band and side. */
export const TOLERANCES = Object.freeze({
  calibrated: "calibrated on this ground",
  "libya-4": "kage's desert calibration",
  none: "none (τ = 0)",
});

/**
 * The tolerance of one band: `choice` is a name of `TOLERANCES`, a number, or a table by band
 * (as the calibration script passes it); `gain` is `"window"` or `"unit"`, since a tolerance
 * calibrated for one gain does not hold for the other.
 */
export function tauFor(choice, band, gain = "window") {
  if (choice && typeof choice === "object") return choice[band];
  if (choice === "libya-4") return LIBYA4_TAU[band];
  if (choice === "none") return 0;
  if (choice === "calibrated") {
    const t = CALIBRATION.tau?.[gain]?.[band];
    if (!t) throw new Error("this ground has no calibrated tolerance yet: run web/scripts/change-calibrate.mjs");
    return t;
  }
  const t = Number(choice);
  if (!(t >= 0 && t < 1) || choice === "" || choice == null) throw new Error("a tolerance is a share between 0 and 1");
  return t;
}

/**
 * The pixel window centred on a point given in the tile's metres: `{x0, y0, width, height}`,
 * with even corners so the 20 m classification covers the same ground. `origin` is the tile's
 * outer corner, `size` its pixel side.
 */
export function windowAt({ easting, northing }, { origin_e, origin_n, size = 10 }, side = SIDE) {
  const col = Math.floor((easting - origin_e) / size);
  const row = Math.floor((origin_n - northing) / size);
  const x0 = (col - side / 2) & ~1;
  const y0 = (row - side / 2) & ~1;
  return { x0, y0, width: side, height: side };
}

/** The `p` quantile (0 to 1) of the finite values, by the nearest lower rank. */
export function quantile(values, p) {
  const s = Array.from(values).filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))] : NaN;
}

/**
 * Whether a capture's numbers contradict its offset: `null` when they agree, or a sentence.
 * `blue` are its stored blue numbers, `ok` which pixels are read.
 */
export function offsetConflict(blue, ok, offset) {
  const read = [];
  for (let i = 0; i < blue.length; i += 1) if (ok[i]) read.push(blue[i]);
  if (read.length < 100) return null;
  const low = quantile(read, 0.01);
  const removed = offset === 0;
  if (removed && low >= 1000) return `the catalogue says the zero point was taken out, and the darkest 1% of clear blue numbers is ${low}, which only a zero point left in explains`;
  if (!removed && low < 1000) return `the catalogue says the zero point was left in, and the darkest 1% of clear blue numbers is ${low}, below the 1,000 it would add`;
  return null;
}

/**
 * One capture's window as reflectance: `{bands: {blue, green, red, nir}, ok, read}`, each band
 * an image of `SIDE`×`SIDE` with `NaN` where the pixel is not read. `raw` holds the stored
 * 10 m bands and `scl` the 20 m classification over the same ground.
 */
export function reflectanceOf(raw, scl, { width, height, scale, offset }) {
  const ok = new Uint8Array(width * height);
  for (let j = 0; j < height; j += 1) {
    for (let i = 0; i < width; i += 1) {
      const at = j * width + i;
      const cls = scl[(j >> 1) * (width >> 1) + (i >> 1)];
      ok[at] = READ_CLASS[cls] && raw.blue[at] !== 0 && raw.green[at] !== 0 && raw.red[at] !== 0 && raw.nir[at] !== 0 ? 1 : 0;
    }
  }
  const bands = {};
  for (const b of BANDS) {
    const v = new Float64Array(width * height);
    for (let at = 0; at < v.length; at += 1) v[at] = ok[at] ? raw[b][at] * scale + offset : NaN;
    bands[b] = image(width, height, v);
  }
  let read = 0;
  for (const o of ok) read += o;
  return { bands, ok, read };
}

// ── what goes back to the page ───────────────────────────────────────────────────────────

const toBase64 = (bytes) => (typeof Buffer !== "undefined" ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64") : btoa(String.fromCharCode(...bytes)));

/** Packed bytes as text. */
export const packBytes = (bytes) => toBase64(bytes);

/** Reflectance at which a true-colour picture saturates. One stretch for both captures, so the eye compares like with like. */
export const WHITE = 0.25;

/**
 * A true-colour picture at 20 m: RGBA bytes, `SIDE/2` on a side, each pixel the mean of 2×2;
 * transparent where any of the four is not read. Gamma 1/1.4 over a linear stretch to `WHITE`.
 */
export function picture(capture) {
  const half = SIDE >> 1;
  const out = new Uint8Array(half * half * 4);
  const [r, g, b] = [capture.bands.red, capture.bands.green, capture.bands.blue].map((x) => blockMeans(x, 2).v);
  for (let k = 0; k < half * half; k += 1) {
    if (!(Number.isFinite(r[k]) && Number.isFinite(g[k]) && Number.isFinite(b[k]))) continue;
    const tone = (v) => Math.round(255 * Math.min(1, Math.max(0, v / WHITE)) ** (1 / 1.4));
    out.set([tone(r[k]), tone(g[k]), tone(b[k]), 255], k * 4);
  }
  return { side: half, rgba: packBytes(out) };
}

/** The greenness index at 20 m, ×10,000 as 16-bit numbers, -32768 where not read. */
export function greenness(capture) {
  const half = SIDE >> 1;
  const r = blockMeans(capture.bands.red, 2).v;
  const n = blockMeans(capture.bands.nir, 2).v;
  const out = new Int16Array(half * half).fill(-32768);
  for (let k = 0; k < out.length; k += 1) if (r[k] + n[k] > 0) out[k] = Math.round(((n[k] - r[k]) / (n[k] + r[k])) * 10000);
  return { side: half, values: packBytes(new Uint8Array(out.buffer)) };
}

const finiteMedian = (xs) => {
  const m = median(xs);
  return Number.isFinite(m) ? m : null;
};

const round = (v, digits = 4) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);

/**
 * Which blocks a drawn region holds, per side: `null` without a region, else `{inside, count}`
 * per side, a block counting only when every pixel of it is inside (`mask` is the window's
 * pixels, 1 inside). Blocks are laid as the test lays them, from pixel (1, 1).
 *
 * ⭐ Only the blocks inside are tested, so only they count in the union bound: a field of 40
 * blocks is held to the threshold for its own tests, not for the window's 262,128.
 */
export function regionBlocks(mask, sizes = SIZES, side = SIDE) {
  if (!mask) return null;
  return sizes.map((s) => {
    const b = blocksInside(mask, side, side, s, 1);
    return { inside: b.inside, count: b.count };
  });
}

/** Leave untested every block outside the region, and count again. Works on `decide`'s and `growth`'s levels. */
function restrict(level, inside, flags) {
  let tested = 0;
  const counts = Object.fromEntries(flags.map((f) => [f, 0]));
  for (let i = 0; i < level.tested.length; i += 1) {
    if (!inside[i]) {
      level.tested[i] = 0;
      for (const f of flags) level[f][i] = 0;
    }
    if (level.tested[i]) tested += 1;
    for (const f of flags) if (level[f][i]) counts[f] += 1;
  }
  return { tested, counts };
}

/** Block codes, row by row: 0 not tested, 1 tested and not certified, 2 certified (bands) or growth, 3 loss. */
const packCodes = (codes) => packBytes(codes);

/**
 * The four bands of two captures compared. Returns `{k, n_tests, eps, levels, blocks}`:
 * per level the blocks tested and certified (any band), per band the certified count and the
 * median Δ_min split into what registration, the gain and noise contribute; and the certified
 * blocks, the largest first.
 */
export function compareBands(before, after, { tau = "calibrated", gain = "window", eps = EPS, sizes = SIZES, mask = null } = {}) {
  const held = regionBlocks(mask, sizes);
  const nTests = BANDS.length * (held ? held.reduce((n, h) => n + h.count, 0) : countTests(SIDE, SIDE, sizes));
  if (nTests === 0) throw new Error("the region holds no whole block of 10 m, so nothing in it can be tested");
  const byBand = {};
  for (const b of BANDS) {
    const x = before.bands[b];
    const y = after.bands[b];
    byBand[b] = decide({ x, y, sigmaX: immerkaer(x), sigmaY: immerkaer(y) }, sizes, eps, nTests, {
      tau: tauFor(tau, b, gain),
      tilePx: gain === "unit" ? null : TILE_PX,
    });
    if (held) {
      byBand[b].forEach((L, s) => {
        const { tested, counts } = restrict(L, held[s].inside, ["certified"]);
        L.nTested = tested;
        L.nCertified = counts.certified;
      });
    }
  }
  const levels = [];
  const blocks = [];
  sizes.forEach((size, s) => {
    const first = byBand[BANDS[0]][s];
    const n = first.y.length;
    const codes = new Uint8Array(n);
    let tested = 0;
    let certified = 0;
    for (let i = 0; i < n; i += 1) {
      const any = BANDS.some((b) => byBand[b][s].tested[i]);
      const hit = BANDS.filter((b) => byBand[b][s].certified[i]);
      codes[i] = !any ? 0 : hit.length ? 2 : 1;
      if (any) tested += 1;
      if (hit.length) {
        certified += 1;
        const top = hit.reduce((a, b) => (byBand[b][s].z[i] > byBand[a][s].z[i] ? b : a));
        const L = byBand[top][s];
        blocks.push({
          size,
          row: Math.floor(i / first.w),
          col: i % first.w,
          bands: hit,
          band: top,
          z: round(L.z[i], 2),
          after: round(L.y[i]),
          lo: round(L.lo[i]),
          hi: round(L.hi[i]),
        });
      }
    }
    const bands = {};
    for (const b of BANDS) {
      const L = byBand[b][s];
      const dm = deltaMin(L);
      const pick = (arr) => finiteMedian(Array.from(arr).filter((_, i) => L.tested[i]));
      const noise = finiteMedian(Array.from(L.sigma).filter((_, i) => L.tested[i]).map((v) => v * L.k));
      bands[b] = {
        certified: L.nCertified,
        tested: L.nTested,
        gain: round(finiteMedian(Array.from(L.gain)), 4),
        delta_min: round(pick(dm), 4),
        registration: round(pick(L.widthReg), 4),
        tolerance: round(pick(L.widthGain), 4),
        noise: round(noise, 4),
      };
    }
    levels.push({ size, metres: size * 10, w: first.w, h: first.h, tested, certified, codes: packCodes(codes), bands });
  });
  blocks.sort((p, q) => q.size - p.size || q.z - p.z);
  return { k: round(threshold(nTests, eps), 3), n_tests: nTests, eps, levels, blocks: blocks.slice(0, 500), blocks_total: blocks.length, ...(held ? { region: regionSummary(held, sizes, mask) } : {}) };
}

/** What a region held: its pixels, and its whole blocks per side. */
function regionSummary(held, sizes, mask) {
  let pixels = 0;
  for (const m of mask) pixels += m;
  return { pixels, blocks: sizes.map((size, s) => ({ size, inside: held[s].count })) };
}

/**
 * Greenness of two captures compared, from the red and near-infrared bands. Returns `{k,
 * n_tests, eps, levels, blocks, window}`: per level the blocks tested, of certified growth and of
 * certified loss, and the median width of the interval the declared differences allow; the
 * certified blocks, the largest first; and the window's median index in each capture, which is
 * reported and certifies nothing.
 */
export function compareGrowth(before, after, { tau = "calibrated", gain = "unit", eps = EPS, sizes = SIZES, mask = null } = {}) {
  const held = regionBlocks(mask, sizes);
  const nTests = 2 * (held ? held.reduce((n, h) => n + h.count, 0) : countTests(SIDE, SIDE, sizes));
  if (nTests === 0) throw new Error("the region holds no whole block of 10 m, so nothing in it can be tested");
  const pair = (b) => ({ x: before.bands[b], y: after.bands[b], sigmaX: immerkaer(before.bands[b]), sigmaY: immerkaer(after.bands[b]) });
  const out = growth(pair("red"), pair("nir"), sizes, eps, nTests, {
    tau: { red: tauFor(tau, "red", gain), nir: tauFor(tau, "nir", gain) },
    tilePx: gain === "unit" ? null : TILE_PX,
  });
  if (held) {
    out.forEach((L, s) => {
      const { tested, counts } = restrict(L, held[s].inside, ["growth", "loss"]);
      L.nTested = tested;
      L.nGrowth = counts.growth;
      L.nLoss = counts.loss;
    });
  }
  const levels = [];
  const blocks = [];
  for (const L of out) {
    const codes = new Uint8Array(L.before.length);
    const widths = [];
    for (let i = 0; i < codes.length; i += 1) {
      codes[i] = !L.tested[i] ? 0 : L.growth[i] ? 2 : L.loss[i] ? 3 : 1;
      if (L.tested[i]) widths.push(L.hi[i] - L.lo[i]);
      if (L.growth[i] || L.loss[i]) {
        blocks.push({
          size: L.size,
          row: Math.floor(i / L.w),
          col: i % L.w,
          kind: L.growth[i] ? "growth" : "loss",
          before: round(L.before[i]),
          after: round(L.after[i]),
          lo: round(L.lo[i]),
          hi: round(L.hi[i]),
          beyond: round(L.growth[i] ? L.after[i] - L.hi[i] : L.lo[i] - L.after[i]),
        });
      }
    }
    levels.push({
      size: L.size,
      metres: L.size * 10,
      w: L.w,
      h: L.h,
      tested: L.nTested,
      growth: L.nGrowth,
      loss: L.nLoss,
      width: round(finiteMedian(widths)),
      codes: packCodes(codes),
    });
  }
  blocks.sort((p, q) => q.size - p.size || q.beyond - p.beyond);
  // The median greenness of the window, or of the region's pixels when there is one.
  const whole = (c) => {
    const r = Array.from(c.bands.red.v);
    const n = Array.from(c.bands.nir.v);
    return round(finiteMedian(r.map((v, i) => (mask && !mask[i] ? NaN : v + n[i] > 0 ? (n[i] - v) / (n[i] + v) : NaN))));
  };
  return {
    k: round(threshold(nTests, eps), 3),
    n_tests: nTests,
    eps,
    levels,
    blocks: blocks.slice(0, 500),
    blocks_total: blocks.length,
    window: { before: whole(before), after: whole(after) },
    ...(held ? { region: regionSummary(held, sizes, mask) } : {}),
  };
}
