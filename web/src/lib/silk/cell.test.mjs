/**
 * Conformance: this module against `crates/olduvai-core/src/cell.rs`.
 *
 * ⭐ Every case below is a transcription of a `#[test]` in `cell.rs`, with the same name, so a
 * disagreement between the two implementations shows up as a named failure rather than as a
 * page quietly ranking differently in the browser than in the engine.
 *
 * ⚠️ These are the cases that matter most, and they are not the arithmetic ones. `rank`'s
 * treatment of unknowns is where a naive transcription silently diverges: an unknown sorts
 * first on `lo`, and nothing is separated from an infinite band, so getting either wrong turns
 * a working ranking into a permanent decline (or worse, hands the lead to the candidate nobody
 * measured).
 *
 * Run: `node --test web/src/lib/silk/cell.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MIN_HALF_WIDTH,
  UNIT,
  CellError,
  cell,
  fromFloor,
  unknown,
  isUnknown,
  width,
  mid,
  widen,
  scale,
  overlaps,
  gap,
  separated,
  intersect,
  compose,
  composeWorst,
  RANKING,
  rank,
  describe,
  HEADWAY_MS,
  DEFAULT_CLOCK_FLOOR_MS,
  stalenessWidening,
  isStale,
  stamp,
  ageAsOf,
  stampCell,
  clockFloorFromSources,
  rankByCell,
  transactable,
} from "./cell.js";

// --- construction ----------------------------------------------------------

test("a cell is an interval or it is an error", () => {
  assert.ok(cell(1, 2, UNIT.MONEY));
  assert.throws(() => cell(2, 1, UNIT.MONEY), (e) => e.code === "not_an_interval");
  // ⚠️ NaN must fail construction rather than pass as an interval nobody can compare.
  assert.throws(() => cell(NaN, 1), (e) => e.code === "not_an_interval");
  assert.throws(() => cell(0, NaN), (e) => e.code === "not_an_interval");
});

test("a zero floor is refused", () => {
  // ⭐ The Floor Theorem, enforced at the constructor: no measurement has no error.
  assert.throws(() => fromFloor(10, 0, UNIT.METRES), (e) => e.code === "zero_floor");
  assert.throws(() => fromFloor(10, MIN_HALF_WIDTH, UNIT.METRES), (e) => e.code === "zero_floor");
  assert.ok(fromFloor(10, 1, UNIT.METRES));
});

test("a cell from a floor is centred on its midpoint", () => {
  const c = fromFloor(100, 5, UNIT.MONEY);
  assert.equal(c.lo, 95);
  assert.equal(c.hi, 105);
  assert.equal(mid(c), 100);
  assert.equal(width(c), 10);
});

test("a cell is frozen", () => {
  // ⭐ Narrowing by assignment is the failure this prevents.
  const c = cell(1, 2, UNIT.MONEY);
  assert.throws(() => {
    "use strict";
    c.lo = 1.5;
  });
});

// --- unknown ---------------------------------------------------------------

test("an unknown has no midpoint and infinite width", () => {
  const u = unknown(UNIT.MONEY);
  assert.ok(isUnknown(u));
  assert.equal(mid(u), null); // ⚠️ null, not NaN
  assert.equal(width(u), Infinity);
});

test("widening an unknown changes nothing", () => {
  const u = unknown(UNIT.MONEY);
  assert.deepEqual(widen(u, 1000), u);
  assert.deepEqual(scale(u, 3), u);
});

test("nothing is separated from an unknown", () => {
  // ⭐ Including another unknown. Knowing nothing about two quantities does not order them.
  const u = unknown(UNIT.MONEY);
  const c = fromFloor(100, 1, UNIT.MONEY);
  assert.equal(separated(u, c, 0.001), false);
  assert.equal(separated(c, u, 0.001), false);
  assert.equal(separated(u, unknown(UNIT.MONEY), 0.001), false);
});

// --- overlap, gap, separation ---------------------------------------------

test("touching counts as overlapping", () => {
  const a = cell(0, 10, UNIT.OTHER);
  const b = cell(10, 20, UNIT.OTHER);
  assert.ok(overlaps(a, b));
  assert.equal(gap(a, b), 0);
  assert.equal(separated(a, b, 0), false);
});

test("the gap is symmetric and non-negative", () => {
  const a = cell(0, 10, UNIT.OTHER);
  const b = cell(15, 20, UNIT.OTHER);
  assert.equal(gap(a, b), 5);
  assert.equal(gap(b, a), 5);
});

test("separation is on the gap and not on the midpoints", () => {
  // ⭐ Midpoints 5 apart, bands overlapping: a midpoint comparison would rank them, and would
  // be asserting a distinction the measurement does not support.
  const a = fromFloor(10, 4, UNIT.MONEY);
  const b = fromFloor(15, 4, UNIT.MONEY);
  assert.notEqual(mid(a), mid(b));
  assert.equal(separated(a, b, 0.5), false);
});

// --- intersect -------------------------------------------------------------

test("two observations of one quantity narrow to their overlap", () => {
  const a = cell(0, 10, UNIT.METRES);
  const b = cell(6, 20, UNIT.METRES);
  const c = intersect(a, b);
  assert.deepEqual({ lo: c.lo, hi: c.hi }, { lo: 6, hi: 10 });
});

test("disjoint observations are a null and not an average", () => {
  // ⚠️ Two sources that cannot both be right have told you something. Averaging destroys it.
  const a = cell(0, 10, UNIT.METRES);
  const b = cell(20, 30, UNIT.METRES);
  assert.equal(intersect(a, b), null);
});

test("intersecting across units is an error", () => {
  assert.throws(
    () => intersect(cell(0, 1, UNIT.MONEY), cell(0, 1, UNIT.MILLIS)),
    (e) => e.code === "unit_mismatch"
  );
});

// --- compose ---------------------------------------------------------------

test("composing sums the bounds so uncertainty accumulates", () => {
  const c = compose([fromFloor(10, 1, UNIT.MILLIS), fromFloor(20, 2, UNIT.MILLIS)]);
  assert.deepEqual({ lo: c.lo, hi: c.hi }, { lo: 27, hi: 33 });
  // ⭐ The parent is wider than either child, with nobody writing propagation code.
  assert.ok(width(c) > width(fromFloor(20, 2, UNIT.MILLIS)));
});

test("composing across units is an error not a wide result", () => {
  assert.throws(
    () => compose([cell(0, 1, UNIT.MONEY), cell(0, 1, UNIT.TONNES)]),
    (e) => e.code === "unit_mismatch"
  );
});

test("composing nothing is an error", () => {
  assert.throws(() => compose([]), (e) => e.code === "empty");
  assert.throws(() => composeWorst([]), (e) => e.code === "empty");
});

test("the worst part keeps its whole band", () => {
  // ⚠️ Not collapsed to its upper bound: that would assert a precision no child has.
  const worst = fromFloor(0.8, 0.1, UNIT.RATIO);
  const c = composeWorst([fromFloor(0.2, 0.05, UNIT.RATIO), worst, fromFloor(0.3, 0.05, UNIT.RATIO)]);
  assert.deepEqual({ lo: c.lo, hi: c.hi }, { lo: worst.lo, hi: worst.hi });
});

test("one unknown part makes the worst-case whole unknown", () => {
  // ⭐ The unforecast leg might be the bad one. Treating it as benign would rank an unobserved
  // route above an observed one.
  const c = composeWorst([fromFloor(0.2, 0.05, UNIT.RATIO), unknown(UNIT.RATIO)]);
  assert.ok(isUnknown(c));
});

// --- rank ------------------------------------------------------------------

const money = (m, b) => fromFloor(m, b, UNIT.MONEY);

test("a clearly best candidate is convergent", () => {
  const v = rank([money(10, 0.5), money(50, 0.5), money(80, 0.5)], 1.0, true);
  assert.equal(v.state, RANKING.CONVERGENT);
  assert.equal(v.leader, 0);
  assert.deepEqual(v.ranked, [0, 1, 2]);
});

test("overlapping candidates decline and name their contenders", () => {
  // ⭐ The whole point: the verdict says which ones it could not separate, so a caller can
  // probe exactly those rather than being handed a first element it will treat as an answer.
  const v = rank([money(10, 2), money(11, 2), money(80, 0.5)], 1.0, true);
  assert.equal(v.state, RANKING.DECLINED);
  assert.equal(v.leader, null);
  assert.equal(v.contenders.length, 2);
  assert.ok(v.contenders.includes(0));
  assert.ok(v.contenders.includes(1));
});

test("an unknown cannot lead a ranking", () => {
  // ⚠️ An unknown has lo === -Infinity and sorts first on a naive comparison, taking the lead
  // on the strength of knowing nothing. This is the case a careless transcription gets wrong.
  const v = rank([unknown(UNIT.MONEY), money(50, 0.5), money(80, 0.5)], 1.0, true);
  assert.equal(v.state, RANKING.CONVERGENT);
  assert.equal(v.leader, 1);
  // ⭐ Still visible in `ranked`, at the end: unmeasured is a live hypothesis, not absence.
  assert.deepEqual(v.ranked, [1, 2, 0]);
});

test("an unknown does not suppress a decided ranking", () => {
  // ⚠️ Nothing is separated from an infinite band, so an unknown left in the contender test
  // would drag every candidate in and force a permanent decline.
  const v = rank([money(10, 0.5), unknown(UNIT.MONEY), money(80, 0.5)], 1.0, true);
  assert.equal(v.state, RANKING.CONVERGENT);
  assert.equal(v.leader, 0);
});

test("an all-unknown field declines honestly", () => {
  // ⭐ Declines, and names both as contenders — "we have not looked yet", not "no such option".
  const v = rank([unknown(UNIT.MONEY), unknown(UNIT.MONEY)], 1.0, true);
  assert.equal(v.state, RANKING.DECLINED);
  assert.equal(v.leader, null);
  assert.equal(v.contenders.length, 2);
  assert.equal(v.ranked.length, 2);
});

test("an empty field declines", () => {
  const v = rank([], 1.0, true);
  assert.equal(v.state, RANKING.DECLINED);
  assert.deepEqual(v.ranked, []);
});

test("higher-is-better ranks on the upper bound", () => {
  const v = rank([money(10, 0.5), money(80, 0.5)], 1.0, false);
  assert.equal(v.state, RANKING.CONVERGENT);
  assert.equal(v.leader, 1);
});

// --- ageing ----------------------------------------------------------------

test("staleness widening is monotone in age", () => {
  const a = stalenessWidening(HEADWAY_MS, 1.0);
  const b = stalenessWidening(HEADWAY_MS * 3, 1.0);
  assert.equal(a, 1.0);
  assert.ok(b > a);
});

test("evidence from the future does not widen", () => {
  // ⚠️ A negative age is a clock problem, and widening on it would let a bad clock erase good
  // evidence. Same for a non-finite age.
  assert.equal(stalenessWidening(-1000, 1.0), 0);
  assert.equal(stalenessWidening(0, 1.0), 0);
  assert.equal(stalenessWidening(NaN, 1.0), 0);
  assert.equal(stalenessWidening(Infinity, 1.0), 0);
});

test("stale is a widening past a headway budget", () => {
  assert.equal(isStale(HEADWAY_MS * 2, 3), false);
  assert.equal(isStale(HEADWAY_MS * 4, 3), true);
});

test("an aged cell is wider and never narrower", () => {
  // ⭐ How evidence dies here: by widening, never by an eviction rule that deletes it.
  const fresh = money(100, 1);
  const aged = widen(fresh, stalenessWidening(HEADWAY_MS * 5, 0.5));
  assert.ok(width(aged) > width(fresh));
  assert.equal(mid(aged), mid(fresh)); // ⚠️ ageing must not move the estimate
});

test("a stamp carries the uncertainty of the moment itself", () => {
  const s = stamp(1_000_000, 250);
  const c = stampCell(s);
  assert.deepEqual({ lo: c.lo, hi: c.hi }, { lo: 999_750, hi: 1_000_250 });
  const { age, floor } = ageAsOf(s, stamp(1_000_500, 100));
  assert.equal(age, 500);
  assert.equal(floor, 350); // ⚠️ floors add: neither clock is better than their sum
});

test("a negative floor is clamped rather than accepted", () => {
  assert.equal(stamp(0, -5).floorMs, 0);
});

test("the clock floor is measured from disagreement or defaults pessimistically", () => {
  assert.equal(clockFloorFromSources([100, 900, 500]), 800);
  // ⭐ Fewer than two usable offsets leaves nothing to measure.
  assert.equal(clockFloorFromSources([100]), DEFAULT_CLOCK_FLOOR_MS);
  assert.equal(clockFloorFromSources([]), DEFAULT_CLOCK_FLOOR_MS);
  assert.equal(clockFloorFromSources(null), DEFAULT_CLOCK_FLOOR_MS);
  assert.equal(clockFloorFromSources([100, NaN]), DEFAULT_CLOCK_FLOOR_MS);
});

// --- describe --------------------------------------------------------------

test("an unknown describes itself as unknown", () => {
  // ⚠️ Never as a number. A reader must be able to see that nobody measured this.
  assert.equal(describe(unknown(UNIT.MONEY)), "[unknown money]");
  assert.equal(describe(money(10, 1)), "[9.00, 11.00] money");
});

// --- rankByCell / transactable --------------------------------------------

test("ranking by projection agrees with ranking bare cells", () => {
  // ⭐ The anti-drift assertion: rankByCell must be `rank` plus a map, not a second sort.
  const items = [
    { id: "a", price: money(80, 0.5) },
    { id: "b", price: unknown(UNIT.MONEY) },
    { id: "c", price: money(10, 0.5) },
  ];
  const byItem = rankByCell(items, (i) => i.price, 1.0, true);
  const byCell = rank(items.map((i) => i.price), 1.0, true);
  assert.equal(byItem.state, byCell.state);
  assert.equal(byItem.leader.id, items[byCell.leader].id);
  assert.deepEqual(byItem.ranked.map((i) => i.id), byCell.ranked.map((j) => items[j].id));
  // ⚠️ And the unknown is still last and still visible, not dropped.
  assert.deepEqual(byItem.ranked.map((i) => i.id), ["c", "a", "b"]);
});

test("an empty field ranked by projection declines", () => {
  const v = rankByCell([], (i) => i.price, 1.0);
  assert.equal(v.state, RANKING.DECLINED);
  assert.equal(v.leader, null);
  assert.deepEqual(v.ranked, []);
});

test("an unknown price is unrankable but not unbuyable", () => {
  // ⚠️ The asymmetry that stops the system inventing a fare to admit a hop.
  assert.equal(transactable(2, 2, unknown(UNIT.MONEY)), true);
});

test("a band too narrow for both floors is not transactable", () => {
  // ⭐ Structural, answered without a quote from anybody: floors sum to 4, the band's tau is 1.
  assert.equal(transactable(2, 2, money(100, 1)), false);
  assert.equal(transactable(2, 2, money(100, 2)), true);
});
