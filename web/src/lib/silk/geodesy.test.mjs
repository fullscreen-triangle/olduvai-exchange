/**
 * `geodesy.js` — checked against values that do not come from this file.
 *
 * ⚠️ The donor these functions replace had no tests at all (`notes/22` §4), so the point of
 * this file is that each case has an answer known from somewhere else: a meridian arc whose
 * length follows from the radius, a quarter-turn whose bearing is forced by symmetry, a
 * round trip that has to close.
 *
 * Run: `node --test web/src/lib/silk/geodesy.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  EARTH_RADIUS_M,
  distanceM,
  bearingDeg,
  destinationPoint,
  ring,
  reachBandM,
  segmentDistance,
  simplify,
} from "./geodesy.js";
import { greatCircleKm } from "./probes.js";

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test("one degree of meridian is the radius times one degree in radians", () => {
  const d = distanceM({ latitude: 0, longitude: 30 }, { latitude: 1, longitude: 30 });
  close(d, (EARTH_RADIUS_M * Math.PI) / 180, 1e-6);
});

test("distance agrees with the probe layer's great circle, which it must not drift from", () => {
  const a = { latitude: -17.8252, longitude: 31.0335 };
  const b = { latitude: -20.1325, longitude: 28.6265 };
  close(distanceM(a, b), greatCircleKm(a, b) * 1000, 1e-6);
});

test("distance is NaN for a missing or non-finite coordinate, never zero", () => {
  assert.ok(Number.isNaN(distanceM(null, { latitude: 0, longitude: 0 })));
  assert.ok(Number.isNaN(distanceM({ latitude: NaN, longitude: 0 }, { latitude: 0, longitude: 0 })));
});

test("bearings along the axes are forced by symmetry", () => {
  const o = { latitude: 0, longitude: 0 };
  close(bearingDeg(o, { latitude: 1, longitude: 0 }), 0, 1e-9);
  close(bearingDeg(o, { latitude: 0, longitude: 1 }), 90, 1e-9);
  close(bearingDeg(o, { latitude: -1, longitude: 0 }), 180, 1e-9);
  close(bearingDeg(o, { latitude: 0, longitude: -1 }), 270, 1e-9);
});

test("coincident points have no bearing, rather than north", () => {
  const p = { latitude: -19, longitude: 29 };
  assert.equal(bearingDeg(p, { ...p }), null);
});

test("going out along a bearing and measuring back returns the distance asked for", () => {
  const from = { latitude: -17.8252, longitude: 31.0335 };
  for (const bearing of [0, 37, 90, 181, 270, 359]) {
    const to = destinationPoint(from, bearing, 42_000);
    close(distanceM(from, to), 42_000, 1e-3);
    close(bearingDeg(from, to), bearing, 1e-6);
  }
});

test("a destination across the antimeridian is normalised, not left at 181 degrees", () => {
  const to = destinationPoint({ latitude: 0, longitude: 179.5 }, 90, 111_000);
  assert.ok(to.longitude >= -180 && to.longitude < 180);
  assert.ok(to.longitude < -179);
});

test("a ring closes, and every point on it is at the stated distance", () => {
  const centre = { latitude: -19.0154, longitude: 29.1549 };
  const r = ring(centre, 25_000, 36);
  assert.equal(r.length, 37);
  assert.deepEqual(r[0], r[36]);
  for (const p of r) close(distanceM(centre, p), 25_000, 1e-3);
});

test("a ring with no centre, no radius, or too few steps is empty", () => {
  assert.deepEqual(ring(null, 1000), []);
  assert.deepEqual(ring({ latitude: 0, longitude: 0 }, 0), []);
  assert.deepEqual(ring({ latitude: 0, longitude: 0 }, 1000, 2), []);
});

test("reach is a band between the stated speeds, and refuses when they are not stated", () => {
  assert.deepEqual(reachBandM(90, { slowKmh: 20, fastKmh: 60 }), { lo: 30_000, hi: 90_000 });
  assert.equal(reachBandM(90), null);
  assert.equal(reachBandM(90, { slowKmh: 60, fastKmh: 20 }), null);
  assert.equal(reachBandM(0, { slowKmh: 20, fastKmh: 60 }), null);
});

test("distance to a segment is to the segment, not to the line through it", () => {
  const a = { e: 0, n: 0 };
  const b = { e: 10, n: 0 };
  assert.equal(segmentDistance({ e: 5, n: 3 }, a, b), 3);
  // Beyond the end: the line is 0 m away, the segment is 5 m away.
  assert.equal(segmentDistance({ e: 15, n: 0 }, a, b), 5);
  assert.equal(segmentDistance({ e: 3, n: 4 }, a, a), 5);
});

test("simplify keeps the corner of an L and drops the points along its arms", () => {
  const pts = [];
  for (let e = 0; e <= 100; e += 10) pts.push({ e, n: 0 });
  for (let n = 10; n <= 100; n += 10) pts.push({ e: 100, n });
  assert.deepEqual(simplify(pts, 1), [0, 10, 20]);
});

test("simplify keeps a deviation larger than the tolerance and drops one smaller", () => {
  const pts = [{ e: 0, n: 0 }, { e: 50, n: 4 }, { e: 100, n: 0 }];
  assert.deepEqual(simplify(pts, 5), [0, 2]);
  assert.deepEqual(simplify(pts, 3), [0, 1, 2]);
});

test("the tolerance means the same thing east-west as north-south", () => {
  // ⚠️ The property the donor's degree-space version did not have.
  const eastWest = [{ e: 0, n: 0 }, { e: 50, n: 4 }, { e: 100, n: 0 }];
  const northSouth = eastWest.map((p) => ({ e: p.n, n: p.e }));
  for (const tol of [3, 5]) {
    assert.deepEqual(simplify(eastWest, tol), simplify(northSouth, tol));
  }
});

test("simplify returns every index when there is nothing to decide", () => {
  assert.deepEqual(simplify([], 5), []);
  assert.deepEqual(simplify([{ e: 0, n: 0 }, { e: 1, n: 1 }], 5), [0, 1]);
  assert.deepEqual(simplify([{ e: 0, n: 0 }, { e: 1, n: 9 }, { e: 2, n: 0 }], 0), [0, 1, 2]);
});

test("simplify survives a track deep enough to overflow a recursive implementation", () => {
  // ⚠️ A zigzag is the worst case twice over: every point is kept, and each split peels off one
  // point, so the depth equals the point count and the work is quadratic. 12 000 is past the
  // frame limit a recursive form would hit and still quick; a longer input here tests patience,
  // not the stack.
  const pts = Array.from({ length: 12_000 }, (_, i) => ({ e: i, n: i % 2 ? 6 : -6 }));
  const kept = simplify(pts, 5);

  // ⚠️ Not `kept.length === pts.length`. That was the first assertion written here and it was
  // wrong about the algorithm, not the other way round: across a steep chord joining a −6 to a
  // +6 the two points between them sit 1.9 m off it, so a handful are correctly dropped. What
  // the algorithm *guarantees* is checked instead — the ends survive, order survives, and no
  // dropped point is further than the tolerance from the line that replaced it.
  assert.equal(kept[0], 0);
  assert.equal(kept[kept.length - 1], pts.length - 1);
  for (let k = 1; k < kept.length; k += 1) {
    assert.ok(kept[k] > kept[k - 1]);
    for (let i = kept[k - 1] + 1; i < kept[k]; i += 1) {
      assert.ok(segmentDistance(pts[i], pts[kept[k - 1]], pts[kept[k]]) <= 5);
    }
  }
  assert.ok(kept.length > pts.length / 2);
});
