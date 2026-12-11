/**
 * `track.js` — the cases where a plausible implementation says more than the record does.
 *
 * ⚠️ Three in particular:
 *
 * - **An undecided window must not enter `admitted`.** Summing every band gives a bigger,
 *   rounder number and silently promotes an uncorroborated hull to a corroborated distance.
 * - **A missing band makes `carried` unknown, not smaller.** The sum of the windows that do
 *   have a band is a lower bound, and a lower bound shown as a total is a wrong total.
 * - **A gap ends a dwell.** A window with no band is not a window in which the vehicle stood
 *   still.
 *
 * The sessions below are written by hand, in the container's own shape, rather than produced by
 * the engine: these tests are about the translation, and must not pass or fail on what the
 * engine happens to emit this week.
 *
 * Run: `node --test web/src/lib/silk/track.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { UNIT, isUnknown, width } from "./cell.js";
import {
  METRES_PER_SECOND,
  bandCell,
  statusCounts,
  distanceCells,
  speedCell,
  movement,
  dwells,
  systemAgreement,
  summarise,
} from "./track.js";

/** A ten-second window starting at `k * 10`. */
const inc = (k, status, value, candidates = []) => ({
  id: `s/dx/${k}`,
  t0: k * 10,
  t1: k * 10 + 10,
  status,
  value,
  depth: 2,
  candidates,
});

const session = (increments, extra = {}) => ({
  id: "s",
  start: 0,
  end: increments.length * 10,
  recordings: ["r1"],
  geometry: { kind: "route", basis: "derived", length_m: 0, closed: false },
  systems: [],
  geopoints: [],
  increments,
  ...extra,
});

test("a band becomes a cell in metres, and a malformed one becomes unknown", () => {
  const c = bandCell([40, 42]);
  assert.deepEqual([c.lo, c.hi, c.unit], [40, 42, UNIT.METRES]);
  for (const bad of [null, undefined, [1], [3, 1], [NaN, 2], "40-42", [1, Infinity]]) {
    assert.ok(isUnknown(bandCell(bad)), `${JSON.stringify(bad)} should be unknown`);
  }
});

test("admitted sums solved windows only; carried sums every window", () => {
  const s = session([
    inc(0, "solved", [40, 42]),
    inc(1, "undecided", [30, 60]),
    inc(2, "solved", [39, 41]),
  ]);
  const d = distanceCells(s);
  assert.deepEqual([d.admitted.lo, d.admitted.hi], [79, 83]);
  assert.deepEqual([d.carried.lo, d.carried.hi], [109, 143]);
  assert.equal(d.admittedSeconds, 20);
  assert.equal(d.carriedSeconds, 30);
  assert.deepEqual(d.counts, { solved: 2, undecided: 1, assumed: 0, held: 0, total: 3 });
});

test("when every window is solved, admitted and carried are the same cell", () => {
  const d = distanceCells(session([inc(0, "solved", [40, 42]), inc(1, "solved", [39, 41])]));
  assert.deepEqual(d.admitted, d.carried);
});

test("a window with no band makes carried unknown rather than a smaller total", () => {
  const d = distanceCells(session([inc(0, "solved", [40, 42]), inc(1, "held", null)]));
  assert.ok(isUnknown(d.carried));
  // ⚠️ `admitted` is unaffected: it never claimed to be the whole journey.
  assert.deepEqual([d.admitted.lo, d.admitted.hi], [40, 42]);
});

test("a session with nothing solved has an unknown admitted distance, not zero", () => {
  const d = distanceCells(session([inc(0, "undecided", [30, 60])]));
  assert.ok(isUnknown(d.admitted));
  assert.equal(d.admittedSeconds, 0);
});

test("an empty or absent session is unknown throughout and does not throw", () => {
  for (const s of [session([]), {}, null, undefined]) {
    const d = distanceCells(s);
    assert.ok(isUnknown(d.admitted));
    assert.ok(isUnknown(d.carried));
    assert.equal(statusCounts(s).total, 0);
    assert.deepEqual(dwells(s), []);
  }
});

test("the admitted band is wider than any window's — uncertainty accumulates", () => {
  const s = session([inc(0, "solved", [40, 42]), inc(1, "solved", [39, 41]), inc(2, "solved", [41, 44])]);
  const d = distanceCells(s);
  assert.equal(width(d.admitted), 2 + 2 + 3);
});

test("speed is admitted distance over admitted time, not over elapsed time", () => {
  const s = session([
    inc(0, "solved", [40, 42]),
    inc(1, "undecided", [0, 90]),
    inc(2, "solved", [40, 42]),
  ]);
  const v = speedCell(s);
  assert.equal(v.unit, METRES_PER_SECOND);
  // 80..84 m over the 20 s that were solved — not over the 30 s that elapsed.
  assert.deepEqual([v.lo, v.hi], [4, 4.2]);
});

test("speed is unknown when nothing was admitted", () => {
  assert.ok(isUnknown(speedCell(session([inc(0, "undecided", [30, 60])]))));
  assert.ok(isUnknown(speedCell(session([]))));
});

test("movement is decided by whether the band includes zero, with no threshold", () => {
  assert.equal(movement(inc(0, "solved", [0.1, 3])), "moving");
  assert.equal(movement(inc(0, "solved", [0, 16])), "indistinct");
  assert.equal(movement(inc(0, "solved", [-8, 8])), "indistinct");
  assert.equal(movement(inc(0, "held", null)), "unmeasured");
});

test("a wide band on a noisy receiver is indistinct where a narrow one is moving", () => {
  // ⭐ The same true displacement, two receivers. No authored speed could separate these
  // correctly for both; the band does it without one.
  assert.equal(movement(inc(0, "solved", [2, 6])), "moving");
  assert.equal(movement(inc(0, "solved", [-12, 20])), "indistinct");
});

test("consecutive indistinct windows form one dwell, bounded by the sum of upper bounds", () => {
  const s = session([
    inc(0, "solved", [40, 42]),
    inc(1, "solved", [-4, 6]),
    inc(2, "solved", [-5, 5]),
    inc(3, "undecided", [0, 9]),
    inc(4, "solved", [38, 41]),
  ]);
  const found = dwells(s);
  assert.equal(found.length, 1);
  assert.deepEqual(
    { t0: found[0].t0, t1: found[0].t1, seconds: found[0].seconds, windows: found[0].windows },
    { t0: 10, t1: 40, seconds: 30, windows: 3 }
  );
  assert.equal(found[0].movedAtMostM, 6 + 5 + 9);
  assert.equal(found[0].at, null);
});

test("an unmeasured window ends a dwell instead of extending it", () => {
  const s = session([
    inc(0, "solved", [-4, 6]),
    inc(1, "held", null),
    inc(2, "solved", [-5, 5]),
  ]);
  const found = dwells(s);
  assert.equal(found.length, 2);
  assert.deepEqual(found.map((d) => [d.t0, d.t1]), [[0, 10], [20, 30]]);
});

test("a dwell that runs to the end of the session is still reported", () => {
  const found = dwells(session([inc(0, "solved", [40, 42]), inc(1, "solved", [0, 5])]));
  assert.deepEqual(found.map((d) => [d.t0, d.t1]), [[10, 20]]);
});

test("minSeconds hides short runs without changing which windows count", () => {
  const s = session([
    inc(0, "solved", [0, 5]),
    inc(1, "solved", [40, 42]),
    inc(2, "solved", [0, 5]),
    inc(3, "solved", [0, 5]),
    inc(4, "solved", [0, 5]),
  ]);
  assert.equal(dwells(s).length, 2);
  const long = dwells(s, { minSeconds: 30 });
  assert.equal(long.length, 1);
  assert.deepEqual([long[0].t0, long[0].t1, long[0].windows], [20, 50, 3]);
});

test("a dwell is located at the admitted geopoint nearest its middle", () => {
  const geopoints = [
    { t: 0, lat: -17.8, lon: 31.0, along_m: 2, cross_m: 8, status: "solved" },
    { t: 20, lat: -17.81, lon: 31.01, along_m: 3, cross_m: 8, status: "solved" },
    { t: 40, lat: -17.82, lon: 31.02, along_m: 4, cross_m: 8, status: "undecided" },
  ];
  const s = session([inc(0, "solved", [40, 42]), inc(1, "solved", [0, 5]), inc(2, "solved", [0, 5])], {
    geopoints,
  });
  const [d] = dwells(s);
  assert.deepEqual(d.at, {
    latitude: -17.81,
    longitude: 31.01,
    alongM: 3,
    crossM: 8,
    status: "solved",
  });
});

test("system agreement counts roles per system, in declared order", () => {
  const cand = (system, role) => ({ system, band: [1, 2], role, margin: null });
  const s = session(
    [
      inc(0, "solved", [40, 42], [cand("gnss/a", "corroborating"), cand("odometer/a", "corroborating"), cand("keller", "declined")]),
      inc(1, "undecided", [30, 60], [cand("gnss/a", "open"), cand("keller", "open")]),
    ],
    { systems: [{ id: "odometer/a" }, { id: "gnss/a" }, { id: "keller" }, { id: "power/a" }] }
  );
  assert.deepEqual(systemAgreement(s), [
    { system: "odometer/a", corroborating: 1, declined: 0, open: 0, offered: 1 },
    { system: "gnss/a", corroborating: 1, declined: 0, open: 1, offered: 2 },
    { system: "keller", corroborating: 0, declined: 1, open: 1, offered: 2 },
    // ⚠️ Declared and never offered a solution: reported, at zero. Absence here is a finding.
    { system: "power/a", corroborating: 0, declined: 0, open: 0, offered: 0 },
  ]);
});

test("a candidate from an undeclared system is still counted, not dropped", () => {
  const s = session([inc(0, "solved", [1, 2], [{ system: "stray", band: [1, 2], role: "open", margin: null }])]);
  assert.deepEqual(systemAgreement(s), [
    { system: "stray", corroborating: 0, declined: 0, open: 1, offered: 1 },
  ]);
});

test("a summary states what kind of evidence it is", () => {
  const sum = summarise(session([inc(0, "solved", [40, 42]), inc(1, "solved", [0, 5])]));
  assert.equal(sum.seconds, 20);
  assert.equal(sum.dwells.length, 1);
  assert.match(sum.rests_on, /supplied/);
  assert.match(sum.rests_on, /not attested/);
});
