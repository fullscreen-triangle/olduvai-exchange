/**
 * `features.js` — where a plausible implementation reports a number for something undefined.
 *
 * ⚠️ The failure modes these cases are chosen for:
 *
 * - **A stationary track must not be "perfectly steady and perfectly straight".** Its speed
 *   variation and its turning are undefined, and a `0` for either places it at a corner of the
 *   feature cube that describes a journey it did not make.
 * - **A receiver standing still must not read as a string of violent turns.** A zero-length
 *   segment has no heading; a turn is only between two segments that both moved.
 * - **Time running backwards is skipped and counted, not clamped.** A speed across a pair whose
 *   timestamps do not increase would be negative or infinite, and averaging it in hides a fault
 *   in the record.
 * - **Mean speed is distance over time, not the average of the samples.** Uneven sampling must
 *   not change it.
 * - **A triple with an undefined component is in no region.** "Not defined" is not "inside".
 *
 * Every expected value below is forced by geometry or by arithmetic done by hand, not read off
 * the implementation.
 *
 * Run: `node --test web/src/lib/script/features.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  PACE_REFERENCE_MPS,
  frameOf,
  toLocal,
  segments,
  pathLength,
  meanSpeed,
  speedVariation,
  turnAngles,
  meanTurn,
  trackFeatures,
  normalisedFeatures,
  regionsContaining,
} from "./features.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

/** A 3-4-5 dog-leg: 30 m east in 10 s, then 40 m north in 10 s. */
const DOGLEG = [
  { t: 0, e: 0, n: 0 },
  { t: 10, e: 30, n: 0 },
  { t: 20, e: 30, n: 40 },
];

test("the frame is read from the first point", () => {
  assert.equal(frameOf(DOGLEG), "metres");
  assert.equal(frameOf([{ t: 0, lat: -17.8, lon: 31 }]), "degrees");
  assert.equal(frameOf([{ t: 0, x: 1, y: 2 }]), null);
  assert.equal(frameOf([]), null);
  assert.equal(frameOf(null), null);
});

test("fewer than two points is refused, not measured as zero", () => {
  assert.equal(toLocal([]).ok, false);
  assert.equal(toLocal([{ t: 0, e: 0, n: 0 }]).ok, false);
  assert.equal(trackFeatures([{ t: 0, e: 0, n: 0 }]).ok, false);
  assert.equal(trackFeatures(null).ok, false);
});

test("a point with a missing or non-finite field refuses the whole track", () => {
  assert.equal(toLocal([{ t: 0, e: 0, n: 0 }, { t: 10, e: NaN, n: 0 }]).ok, false);
  assert.equal(toLocal([{ t: 0, e: 0, n: 0 }, { e: 1, n: 0 }]).ok, false);
  // ⚠️ A track that changes frame part-way is not a track.
  assert.equal(toLocal([{ t: 0, e: 0, n: 0 }, { t: 10, lat: -17.8, lon: 31 }]).ok, false);
  assert.equal(toLocal([{ t: 0, lat: 91, lon: 0 }, { t: 10, lat: 0, lon: 0 }]).ok, false);
});

test("a geographic track is laid out in metres from its own first point", () => {
  // One hundredth of a degree of latitude due north is 1111.95 m on the sphere geodesy.js uses.
  const r = toLocal([
    { t: 0, lat: 0, lon: 30 },
    { t: 60, lat: 0.01, lon: 30 },
  ]);
  assert.equal(r.ok, true);
  assert.equal(r.frame, "degrees");
  assert.deepEqual(r.points[0], { t: 0, e: 0, n: 0 });
  close(r.points[1].e, 0, 1e-6);
  close(r.points[1].n, (6_371_008.8 * Math.PI * 0.01) / 180, 1e-6);
});

test("a geographic track that returns to its start does not break on the coincident point", () => {
  const r = toLocal([
    { t: 0, lat: -17.8, lon: 31 },
    { t: 10, lat: -17.79, lon: 31 },
    { t: 20, lat: -17.8, lon: 31 },
  ]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.points[2], { t: 20, e: 0, n: 0 });
});

test("segments carry length, speed and a heading clockwise from north", () => {
  const { segments: segs, skipped } = segments(DOGLEG);
  assert.equal(skipped, 0);
  assert.deepEqual(
    segs.map((s) => [s.index, s.dt, s.length, s.speed, s.heading]),
    [
      [0, 10, 30, 3, 90],
      [1, 10, 40, 4, 0],
    ]
  );
  assert.equal(pathLength(segs), 70);
});

test("a pair whose time does not increase is skipped and counted", () => {
  const { segments: segs, skipped } = segments([
    { t: 0, e: 0, n: 0 },
    { t: 10, e: 30, n: 0 },
    { t: 10, e: 60, n: 0 },
    { t: 5, e: 90, n: 0 },
    { t: 20, e: 120, n: 0 },
  ]);
  assert.equal(skipped, 2);
  assert.deepEqual(segs.map((s) => s.index), [0, 3]);
  for (const s of segs) assert.ok(Number.isFinite(s.speed) && s.speed >= 0);
});

test("mean speed is distance over time, whatever the sampling", () => {
  // 100 m in 10 s then 100 m in 90 s: 200 m in 100 s is 2 m/s. The plain average of the two
  // segment speeds (10 and 1.11) would say 5.56.
  const { segments: segs } = segments([
    { t: 0, e: 0, n: 0 },
    { t: 10, e: 100, n: 0 },
    { t: 100, e: 200, n: 0 },
  ]);
  assert.equal(meanSpeed(segs), 2);
});

test("a constant-speed track has zero speed variation", () => {
  const { segments: segs } = segments([
    { t: 0, e: 0, n: 0 },
    { t: 10, e: 50, n: 0 },
    { t: 30, e: 150, n: 0 },
  ]);
  close(speedVariation(segs), 0);
});

test("speed variation is the time-weighted deviation over the mean", () => {
  // 3 m/s for 10 s and 4 m/s for 10 s: mean 3.5, deviation 0.5, cv 1/7.
  const { segments: segs } = segments(DOGLEG);
  close(speedVariation(segs), 0.5 / 3.5);
});

test("a track that never moved has no mean-relative variation and no turning", () => {
  const f = trackFeatures([
    { t: 0, e: 5, n: 5 },
    { t: 10, e: 5, n: 5 },
    { t: 20, e: 5, n: 5 },
  ]);
  assert.equal(f.ok, true);
  assert.equal(f.length_m, 0);
  assert.equal(f.mean_speed_mps, 0);
  // ⚠️ `null`, not 0. Zero would say "perfectly steady".
  assert.equal(f.speed_cv, null);
  assert.equal(f.mean_turn_deg, null);
});

test("a right-angle corner is a turn of ninety degrees", () => {
  const { segments: segs } = segments(DOGLEG);
  const turns = turnAngles(segs);
  assert.deepEqual(turns.map((t) => [t.index, t.turn]), [[1, 90]]);
  assert.equal(meanTurn(turns), 90);
});

test("a turn is the smaller angle, so a reversal is 180 and never 181", () => {
  const { segments: segs } = segments([
    { t: 0, e: 0, n: 0 },
    { t: 10, e: 0, n: 50 },
    { t: 20, e: 0, n: 0 },
    // Heading 350 then heading 10: a 20 degree turn across north, not 340.
    { t: 30, e: -10, n: 56.7128 },
    { t: 40, e: 0, n: 113.4256 },
  ]);
  const turns = turnAngles(segs).map((t) => t.turn);
  close(turns[0], 180, 1e-9);
  close(turns[2], 20, 1e-3);
});

test("a stationary pause contributes no turn, in either direction", () => {
  // East, then a pause, then east again: no turn anywhere. A zero-length segment has no heading
  // and the vertices on both sides of it are not turns.
  const { segments: segs } = segments([
    { t: 0, e: 0, n: 0 },
    { t: 10, e: 50, n: 0 },
    { t: 20, e: 50, n: 0 },
    { t: 30, e: 100, n: 0 },
  ]);
  assert.equal(segs[1].heading, null);
  assert.deepEqual(turnAngles(segs), []);
  assert.equal(meanTurn([]), null);
});

test("two segments either side of a skipped pair do not share a vertex", () => {
  const { segments: segs } = segments([
    { t: 0, e: 0, n: 0 },
    { t: 10, e: 50, n: 0 },
    { t: 10, e: 50, n: 50 },
    { t: 20, e: 50, n: 100 },
  ]);
  assert.deepEqual(segs.map((s) => s.index), [0, 2]);
  assert.deepEqual(turnAngles(segs), []);
});

test("trackFeatures gathers the lot and says what the numbers are", () => {
  const f = trackFeatures(DOGLEG);
  assert.equal(f.ok, true);
  assert.equal(f.count, 3);
  assert.equal(f.duration_s, 20);
  assert.equal(f.length_m, 70);
  assert.equal(f.mean_speed_mps, 3.5);
  assert.equal(f.mean_turn_deg, 90);
  assert.match(f.meaning, /no atmospheric meaning/);
});

test("a track with no increasing pair of timestamps is refused", () => {
  const f = trackFeatures([
    { t: 10, e: 0, n: 0 },
    { t: 10, e: 5, n: 0 },
  ]);
  assert.equal(f.ok, false);
});

test("two of the three normalisers are bounded and the third is marked authored", () => {
  const n = normalisedFeatures(trackFeatures(DOGLEG));
  close(n.variability, (0.5 / 3.5) / (1 + 0.5 / 3.5));
  close(n.pace, 3.5 / PACE_REFERENCE_MPS);
  assert.equal(n.turning, 0.5);
  assert.equal(n.clipped, false);
  assert.equal(n.label, "normalised trajectory features");
  assert.equal(n.normalisers.variability.kind, "bounded");
  assert.equal(n.normalisers.turning.kind, "bounded");
  assert.equal(n.normalisers.pace.kind, "authored");
  close(n.normalisers.pace.reference_mps, 120 / 3.6);
});

test("every component stays within zero and one, including for extreme tracks", () => {
  // Wildly uneven and reversing at every vertex.
  const pts = [];
  let e = 0;
  for (let i = 0; i <= 20; i += 1) {
    e += i % 2 ? -(1 + i * 40) : 1;
    pts.push({ t: i * 10, e, n: 0 });
  }
  const n = normalisedFeatures(trackFeatures(pts));
  for (const v of [n.variability, n.pace, n.turning]) assert.ok(v >= 0 && v <= 1, `${v}`);
  assert.ok(n.variability < 1);
  assert.equal(n.turning, 1);
});

test("a pace above the reference is clipped and reported as clipped", () => {
  const n = normalisedFeatures({ speed_cv: 0, mean_speed_mps: 50, mean_turn_deg: 0 });
  assert.equal(n.pace, 1);
  assert.equal(n.clipped, true);
  // A caller with a better bound passes its own, and nothing is clipped.
  const own = normalisedFeatures({ speed_cv: 0, mean_speed_mps: 50, mean_turn_deg: 0 }, { paceReferenceMps: 100 });
  assert.equal(own.pace, 0.5);
  assert.equal(own.clipped, false);
});

test("an undefined feature stays null after normalising", () => {
  const n = normalisedFeatures({ speed_cv: null, mean_speed_mps: 0, mean_turn_deg: null });
  assert.equal(n.variability, null);
  assert.equal(n.turning, null);
  assert.equal(n.pace, 0);
  assert.equal(normalisedFeatures({ mean_speed_mps: 3 }, { paceReferenceMps: 0 }).pace, null);
});

const PARTITION = {
  regions: [
    { name: "steady", bounds: [[0, 0.2], [0, 1], [0, 0.1]] },
    { name: "stopstart", bounds: [[0.2, 1], [0, 1], [0.1, 1]] },
    { name: "anything", bounds: [[0, 1], [0, 1], [0, 1]] },
  ],
};

test("regions are returned as a list, because they may overlap or leave gaps", () => {
  assert.deepEqual(regionsContaining(PARTITION, [0.05, 0.5, 0.02]), ["steady", "anything"]);
  assert.deepEqual(regionsContaining(PARTITION, [0.6, 0.1, 0.5]), ["stopstart", "anything"]);
  // Bounds are inclusive, so a point on a shared boundary is in both.
  assert.deepEqual(regionsContaining(PARTITION, [0.2, 0.5, 0.1]), ["steady", "stopstart", "anything"]);
  // Uneven but straight: neither of the two named regions.
  assert.deepEqual(regionsContaining(PARTITION, [0.6, 0.5, 0.02]), ["anything"]);
});

test("a triple with an undefined component is in no region at all", () => {
  assert.deepEqual(regionsContaining(PARTITION, [null, 0.5, 0.5]), []);
  assert.deepEqual(regionsContaining(PARTITION, [0.5, 0.5, undefined]), []);
  assert.deepEqual(regionsContaining(PARTITION, null), []);
  assert.deepEqual(regionsContaining(null, [0.1, 0.1, 0.1]), []);
});
