/**
 * The change test: against kage's own Python on a recorded case, and against what its
 * statements promise on cases made up here. No network.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { blockMeans, image, immerkaer, interior, lowerMedian, shiftEnvelope, shiftedBlockMeans, tileGain } from "./blocks.js";
import { BANDS, SIDE, compareBands, compareGrowth, offsetConflict, picture, reflectanceOf, tauFor, windowAt } from "./compare.js";
import { SIZES, countTests, decide, deltaMin, growth, mul, ndviRange, neededTau, probitTail, threshold } from "./decide.js";

const near = (a, b, tol, what = "") => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);
const fixture = JSON.parse(readFileSync(new URL("./fixtures/kage.json", import.meta.url), "utf8"));
const fromJson = (vs) => Float64Array.from(vs, (v) => (v === null ? NaN : v));

test("the same images give kage's intervals and kage's certified blocks", () => {
  const x = image(fixture.w, fixture.h, fromJson(fixture.x));
  const y = image(fixture.w, fixture.h, fromJson(fixture.y));
  assert.equal(countTests(fixture.w, fixture.h, fixture.sizes), fixture.n_tests);
  for (const [name, c] of Object.entries(fixture.cases)) {
    const o = c.options;
    const levels = decide({ x, y, sigmaX: c.sigma, sigmaY: c.sigma }, fixture.sizes, fixture.eps, fixture.n_tests, {
      tau: o.tau,
      tilePx: o.tile_px,
      r: o.r,
      offset: o.offset ?? [0, 0],
    });
    let certified = 0;
    levels.forEach((L, s) => {
      const want = c.levels[s];
      assert.equal(L.size, want.size);
      near(L.k, want.k, 1e-7, `${name} k`);
      for (let i = 0; i < want.lo.length; i += 1) {
        if (want.lo[i] === null) {
          assert.ok(!Number.isFinite(L.lo[i]), `${name} L${L.size} block ${i} should be unread`);
          continue;
        }
        near(L.lo[i], want.lo[i], 1e-9 * Math.max(1, Math.abs(want.lo[i])), `${name} L${L.size} lo[${i}]`);
        near(L.hi[i], want.hi[i], 1e-9 * Math.max(1, Math.abs(want.hi[i])), `${name} L${L.size} hi[${i}]`);
      }
      assert.deepEqual(Array.from(L.tested), want.tested, `${name} L${L.size}: tested blocks`);
      assert.deepEqual(Array.from(L.certified), want.certified, `${name} L${L.size}: certified blocks`);
      certified += L.nCertified;
    });
    assert.ok(certified > 0, `${name}: the planted change is found`);
  }
});

test("the pieces agree with kage one by one", () => {
  const x = image(fixture.w, fixture.h, fromJson(fixture.x));
  near(immerkaer(x), fixture.immerkaer_x, 1e-12);
  assert.equal(lowerMedian([3, 1, NaN, 2, 5]), fixture.lower_median);
  const yb = image(4, 4, Float64Array.from({ length: 16 }, (_, i) => i + 1));
  const xb = image(4, 4, new Float64Array(16).fill(2));
  assert.deepEqual(Array.from(tileGain(yb, xb, 2).v), fixture.tile_gain_4);
  const env = shiftEnvelope(x, 4, 0.5);
  fixture.envelope_4_r05.lo.forEach((v, i) => (v === null ? assert.ok(Number.isNaN(env.lo.v[i])) : near(env.lo.v[i], v, 1e-12)));
  for (const [n, k] of Object.entries(fixture.thresholds)) near(threshold(Number(n), 1), k, 2e-8, `k for n = ${n}`);
});

test("Φ⁻¹ is taken of the tail, and holds where 1 − tail would have lost its digits", () => {
  near(probitTail(0.025), -1.959963984540054, 1e-8);
  near(probitTail(0.5), 0, 1e-15);
  near(probitTail(0.975), 1.959963984540054, 1e-8);
  near(threshold(22368256, 1), 5.47117478150909, 2e-8);
  assert.ok(threshold(1e12, 1) > threshold(1e9, 1), "more tests, a higher threshold");
  assert.throws(() => threshold(10, 25), /needs n/);
});

test("a block mean drops a partial row, and one unread pixel leaves its block untested", () => {
  const x = image(5, 4, Float64Array.from({ length: 20 }, (_, i) => i));
  assert.deepEqual(Array.from(blockMeans(x, 2).v), [3, 5, 13, 15]);
  x.v[0] = NaN;
  assert.ok(Number.isNaN(blockMeans(x, 2).v[0]));
  assert.equal(interior(image(10, 10), 4).w, 8);
  assert.equal(shiftedBlockMeans(image(10, 10), 4).length, 3);
});

test("the envelope at r holds the block mean of every shift up to r (kage T4.1)", () => {
  const w = 20;
  const x = image(w, w, Float64Array.from({ length: w * w }, (_, i) => Math.sin(i * 0.37) + (i % w) * 0.05));
  const r = 0.6;
  const { lo, hi } = shiftEnvelope(x, 3, r);
  const nine = shiftedBlockMeans(x, 3);
  const wt = (t) => (t < 0 ? [-t, 1 + t, 0] : [0, 1 - t, t]);
  for (const a of [-0.6, -0.3, 0, 0.25, 0.6]) {
    for (const b of [-0.6, 0.1, 0.6]) {
      const [wa, wb] = [wt(a), wt(b)];
      for (let k = 0; k < lo.v.length; k += 1) {
        let v = 0;
        for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) v += wa[i] * wb[j] * nine[i][j].v[k];
        assert.ok(v >= lo.v[k] - 1e-12 && v <= hi.v[k] + 1e-12, `shift (${a}, ${b}) block ${k}`);
      }
    }
  }
  assert.throws(() => shiftEnvelope(x, 3, 1.5), /r must lie/);
});

test("intervals: products by corners, and the index's range is the corners' range", () => {
  assert.deepEqual(mul(-1, 2, -3, 4), [-6, 8]);
  const [lo, hi] = ndviRange(0.2, 0.3, 0.05, 0.08);
  for (let n = 0.2; n <= 0.3; n += 0.01) {
    for (let r = 0.05; r <= 0.08; r += 0.005) {
      const v = (n - r) / (n + r);
      assert.ok(v >= lo - 1e-12 && v <= hi + 1e-12);
    }
  }
  assert.equal(ndviRange(-0.1, 0.2, 0, 0.1), null, "a denominator that can reach zero gives no range");
});

/** A savanna-like pair: textured ground, a gain between dates, noise, and nothing changed. */
function quietPair(seed = 7, w = 66) {
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const ground = Float64Array.from({ length: w * w }, (_, i) => 0.1 + 0.03 * Math.sin((i % w) / 5) * Math.cos(Math.floor(i / w) / 6));
  const x = image(w, w, Float64Array.from(ground, (g) => g + 0.002 * gauss()));
  const y = image(w, w, Float64Array.from(ground, (g) => 1.04 * g + 0.002 * gauss()));
  return { x, y, sigmaX: 0.002, sigmaY: 0.002 };
}

test("with nothing changed and the gain from the window, no block is certified; a planted change is", () => {
  const pair = quietPair();
  const sizes = [1, 2, 4, 8, 16];
  const n = countTests(66, 66, sizes);
  const quiet = decide(pair, sizes, 1, n, { tau: 0.01, tilePx: 64 });
  assert.equal(quiet.reduce((a, L) => a + L.nCertified, 0), 0);
  for (let j = 20; j < 36; j += 1) for (let i = 20; i < 36; i += 1) pair.y.v[j * 66 + i] += 0.02;
  const changed = decide(pair, sizes, 1, n, { tau: 0.01, tilePx: 64 });
  const at16 = changed.find((L) => L.size === 16);
  assert.ok(at16.nCertified >= 1, "the 16-pixel change is certified at its own block side");
  const dm = deltaMin(at16);
  assert.ok(dm.every((v, i) => !at16.tested[i] || v > 0));
  // The tolerance each block needed, at τ = 0, is zero wherever nothing changed.
  const need = neededTau(decide(quietPair(), sizes, 1, n, { tau: 0, tilePx: 64 })[2]);
  assert.ok(Array.from(need).filter(Number.isFinite).every((t) => t < 0.01));
});

test("greenness: growth and loss are told apart, and a quiet pair certifies neither", () => {
  const sizes = [1, 2, 4, 8, 16];
  const n = 2 * countTests(66, 66, sizes);
  const red = quietPair(3);
  const nir = quietPair(5);
  for (let k = 0; k < nir.x.v.length; k += 1) {
    nir.x.v[k] *= 3;
    nir.y.v[k] *= 3;
  }
  const quiet = growth(red, nir, sizes, 1, n, { tau: 0.01, tilePx: 64 });
  assert.equal(quiet.reduce((a, L) => a + L.nGrowth + L.nLoss, 0), 0);
  for (let j = 4; j < 20; j += 1) {
    for (let i = 4; i < 20; i += 1) {
      nir.y.v[j * 66 + i] *= 1.25; // leaves came
      red.y.v[j * 66 + i] *= 0.8;
    }
  }
  for (let j = 40; j < 56; j += 1) for (let i = 40; i < 56; i += 1) red.y.v[j * 66 + i] *= 1.6; // burnt
  const out = growth(red, nir, sizes, 1, n, { tau: 0.01, tilePx: null });
  const L = out.find((l) => l.size === 16);
  assert.ok(L.growth[0] === 1 || out.find((l) => l.size === 8).nGrowth > 0, "the greener block is growth");
  assert.ok(out.reduce((a, l) => a + l.nLoss, 0) > 0, "the burnt block is loss");
  assert.ok(out.every((l) => Array.from(l.growth).every((g, i) => !(g && l.loss[i]))), "never both");
});

test("the window is centred on the place, with even corners for the 20 m classification", () => {
  const w = windowAt({ easting: 302005, northing: 7290005 }, { origin_e: 299960, origin_n: 7300040, size: 10 });
  assert.equal(w.width, SIDE);
  assert.equal(w.x0 % 2, 0);
  assert.equal(w.y0 % 2, 0);
  assert.ok(Math.abs(w.x0 + SIDE / 2 - 204) <= 2 && Math.abs(w.y0 + SIDE / 2 - 1003) <= 2, JSON.stringify(w));
});

test("a capture whose numbers contradict its offset is refused, in both directions", () => {
  const dark = Uint16Array.from({ length: 400 }, (_, i) => 200 + i * 10);
  const ok = new Uint8Array(400).fill(1);
  assert.equal(offsetConflict(dark, ok, 0), null);
  assert.match(offsetConflict(dark, ok, -0.1), /left in/);
  const carried = Uint16Array.from({ length: 400 }, (_, i) => 1200 + i);
  assert.match(offsetConflict(carried, ok, 0), /taken out/);
  assert.equal(offsetConflict(carried, ok, -0.1), null);
});

/** A made-up capture over the whole window: four bands and a classification. */
function capture(scl = 4, change = null) {
  const n = SIDE * SIDE;
  const raw = {};
  BANDS.forEach((b, j) => {
    raw[b] = Uint16Array.from({ length: n }, (_, i) => 400 + 300 * j + 80 * Math.sin(i * 0.013) + ((i * 7919) % 13));
  });
  if (change) change(raw);
  const sclArr = new Uint8Array((SIDE / 2) * (SIDE / 2)).fill(scl);
  sclArr[0] = 9; // a cloud in a corner
  return reflectanceOf(raw, sclArr, { width: SIDE, height: SIDE, scale: 1e-4, offset: 0 });
}

test("two captures compared end to end: classes read, a cloud left out, a burn found as loss", () => {
  const a = capture();
  assert.equal(a.read, SIDE * SIDE - 4, "the cloud's 20 m pixel is four 10 m pixels not read");
  assert.ok(Number.isNaN(a.bands.red.v[0]));
  const b = capture(4, (raw) => {
    for (let j = 100; j < 228; j += 1) for (let i = 100; i < 228; i += 1) raw.red[j * SIDE + i] += 600;
  });
  const bands = compareBands(a, b, { tau: 0.02, gain: "window" });
  assert.equal(bands.levels.length, SIZES.length);
  assert.ok(bands.blocks_total > 0 && bands.blocks.every((x) => x.bands.length >= 1));
  assert.ok(bands.levels.find((L) => L.size === 64).certified >= 1);
  const g = compareGrowth(a, b, { tau: 0.02, gain: "unit" });
  assert.ok(g.levels.some((L) => L.loss > 0) && g.levels.every((L) => L.growth === 0));
  assert.equal(picture(a).side, SIDE / 2);
  assert.throws(() => tauFor("x", "red"), /share between 0 and 1/);
  assert.equal(tauFor("libya-4", "red")[64], 0.034);
});

test("inside a drawn region only its whole blocks are tested, and only they count in the bound", () => {
  const a = capture();
  const burn = (raw) => {
    for (let j = 100; j < 228; j += 1) for (let i = 100; i < 228; i += 1) raw.red[j * SIDE + i] += 600;
  };
  const b = capture(4, burn);
  const square = (r0, r1) => {
    const mask = new Uint8Array(SIDE * SIDE);
    for (let r = r0; r < r1; r += 1) for (let c = r0; c < r1; c += 1) mask[r * SIDE + c] = 1;
    return mask;
  };
  const whole = compareBands(a, b, { tau: 0.02, gain: "window" });
  const over = compareBands(a, b, { tau: 0.02, gain: "window", mask: square(90, 240) });
  const held = over.region.blocks.reduce((n, x) => n + x.inside, 0);
  assert.equal(over.n_tests, BANDS.length * held);
  assert.ok(over.k < whole.k, "fewer tests, a lower threshold");
  assert.ok(over.levels.every((L) => L.tested <= over.region.blocks.find((x) => x.size === L.size).inside));
  assert.ok(over.blocks_total > 0);
  // A block reported certified lies inside the square.
  for (const x of over.blocks) {
    assert.ok(1 + x.row * x.size >= 90 && 1 + (x.row + 1) * x.size <= 240, JSON.stringify(x));
  }
  const quiet = compareBands(a, b, { tau: 0.02, gain: "window", mask: square(260, 380) });
  assert.equal(quiet.blocks_total, 0, "nothing changed in that corner");
  const g = compareGrowth(a, b, { tau: 0.02, gain: "unit", mask: square(90, 240) });
  assert.ok(g.levels.some((L) => L.loss > 0));
  assert.ok(Number.isFinite(g.window.before));
  assert.throws(() => compareBands(a, b, { mask: new Uint8Array(SIDE * SIDE) }), /no whole block/);
});

test("the calibration covers every gain, band and side, is the largest need of its pairs, and says why a pair was left out", async () => {
  const { CALIBRATION: c } = await import("./calibration.js");
  for (const g of ["window", "unit"]) {
    for (const b of BANDS) {
      for (const s of SIZES) {
        const t = c.tau[g][b][s];
        assert.ok(t >= 0 && t < 1, `${g} ${b} ${s}`);
        near(t, Math.max(...c.calibration.map((p) => p.needed[g][b][s])), 1e-9, `the fixed rule, ${g} ${b} ${s}`);
      }
    }
  }
  assert.ok(c.excluded.every((e) => e.why.length > 40 && e.pair.length === 2), "every pair left out says what was seen");
  const left = new Set(c.excluded.map((e) => e.pair.join()));
  assert.ok(c.calibration.every((p) => !left.has(p.pair.join())), "no pair is both left out and used");
  assert.equal(tauFor("calibrated", "red", "unit"), c.tau.unit.red);
  assert.ok(c.transfer.length === 4, "each season tested on the other, for both gains");
});
