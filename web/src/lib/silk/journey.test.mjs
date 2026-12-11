/**
 * `journey.js` — the behaviours that matter, and they are mostly the refusals.
 *
 * ⚠️ The cases below are chosen for where a plausible-looking implementation goes wrong, not
 * for line coverage. Three in particular:
 *
 * - **Contradiction keeps the newer observation and reports the conflict.** An implementation
 *   that averages two disjoint bands produces a number, and destroys the fact that two sources
 *   disagreed — which was the most informative thing either of them said.
 * - **Composition uses `composeWorst` for weather.** Summing exposure ranks a long fair-weather
 *   route below a short blizzard, which inverts the advice.
 * - **`surveyField` reports unknowns in its board.** Dropping them reads as "no such hop" when
 *   it means "we have not looked yet".
 *
 * ⭐ And the whole file passes an explicit `now` everywhere, which is the point of the port:
 * the same evidence log gives the same board every time it is run.
 *
 * Run: `node --test web/src/lib/silk/journey.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  UNIT,
  cell,
  fromFloor,
  unknown,
  isUnknown,
  width,
  stamp,
  HEADWAY_MS,
  RANKING,
} from "./cell.js";

import {
  MINUTES,
  EXPOSURE_UNIT,
  evidence,
  isAvailable,
  JourneyCell,
  composeJourney,
  DEFAULT_BETA,
  surveyField,
} from "./journey.js";

const T0 = 1_700_000_000_000;
const at = (ms = T0) => stamp(ms, 0);
const mins = (lo, hi) => cell(lo, hi, MINUTES);
const money = (lo, hi) => cell(lo, hi, UNIT.MONEY);
const wx = (lo, hi) => cell(lo, hi, EXPOSURE_UNIT);

const leg = (id, opts = {}) => new JourneyCell(id, { at: at(), ...opts });

// --- the clock is an argument -----------------------------------------------

test("nothing here reads a clock", () => {
  // ⭐ The purity rule, asserted rather than documented. Each of these has a `now` or a `stamp`
  // that the caller must supply; a default that read the wall clock would make a board a
  // function of when it was drawn.
  assert.throws(() => new JourneyCell("x", {}), /`at` is required/);
  assert.throws(() => evidence("probe", null, null, {}), /stamp is required/);
  assert.throws(() => leg("x").decay(null), /`now` is required/);
  assert.throws(() => surveyField([], DEFAULT_BETA.time, "time", null), /`now` is required/);
});

test("a claim from a log is the same claim however many times it is folded", () => {
  // ⚠️ The property the clock-free port buys. Two independent runs over one evidence list,
  // aged to the same moment, must agree exactly.
  const log = [
    evidence("gnss", mins(30, 50), null, { stamp: at(T0), tier: 0 }),
    evidence("board", mins(35, 45), money(9, 12), { stamp: at(T0 + 1000), tier: 1 }),
  ];
  const now = at(T0 + HEADWAY_MS * 2);
  const build = () => {
    const c = leg("a");
    for (const e of log) c.observe(e);
    c.decay(now);
    return c;
  };
  const x = build();
  const y = build();
  assert.deepEqual({ lo: x.time.lo, hi: x.time.hi }, { lo: y.time.lo, hi: y.time.hi });
  assert.deepEqual({ lo: x.price.lo, hi: x.price.hi }, { lo: y.price.lo, hi: y.price.hi });
});

// --- construction defaults ---------------------------------------------------

test("an unobserved leg is unknown in every dimension and not zero", () => {
  // ⚠️ Unknown weather must never read as "fine". Zero exposure is a claim; nobody made it.
  const c = leg("a");
  assert.ok(isUnknown(c.time));
  assert.ok(isUnknown(c.price));
  assert.ok(isUnknown(c.weather));
  assert.equal(c.describe(), "a: time ?, price ?, wx ?");
});

test("evidence defaults to unknown rather than to a guess", () => {
  const e = evidence("probe", null, null, { stamp: at() });
  assert.ok(isUnknown(e.timeCell));
  assert.ok(isUnknown(e.priceCell));
  assert.ok(isUnknown(e.weatherCell));
  assert.equal(e.tier, 0);
  assert.equal(e.availability, null);
});

// --- absorb ------------------------------------------------------------------

test("two observations of one leg narrow to their overlap", () => {
  const c = leg("a");
  const first = c.observe(evidence("gnss", mins(30, 50), null, { stamp: at() }));
  assert.equal(first.narrowed, true); // unknown -> finite is a narrowing
  const second = c.observe(evidence("board", mins(35, 45), null, { stamp: at(T0 + 1) }));
  assert.equal(second.narrowed, true);
  assert.equal(second.contradiction, false);
  assert.deepEqual({ lo: c.time.lo, hi: c.time.hi }, { lo: 35, hi: 45 });
});

test("a contradiction keeps the newer observation and says so", () => {
  // ⭐ Not an error and not an average. Two sources that cannot both be right have told you
  // something, and averaging them is the one operation that destroys it.
  const c = leg("a");
  c.observe(evidence("cached", mins(30, 40), null, { stamp: at() }));
  const r = c.observe(evidence("live", mins(90, 110), null, { stamp: at(T0 + 1) }));
  assert.equal(r.contradiction, true);
  assert.deepEqual({ lo: c.time.lo, hi: c.time.hi }, { lo: 90, hi: 110 });
});

test("an unknown observation does not widen a known claim", () => {
  // ⚠️ Silence is not evidence. A probe that returned nothing must leave the claim alone.
  const c = leg("a");
  c.observe(evidence("board", mins(35, 45), null, { stamp: at() }));
  c.observe(evidence("nothing", null, null, { stamp: at(T0 + 1) }));
  assert.deepEqual({ lo: c.time.lo, hi: c.time.hi }, { lo: 35, hi: 45 });
});

test("weather drivers ride on the evidence and reach the claim", () => {
  const c = leg("a");
  c.observe(
    evidence("forecast", null, null, {
      stamp: at(),
      weatherCell: wx(0.2, 0.4),
      weatherDrivers: ["snow"],
    })
  );
  assert.deepEqual(c.weatherDrivers, ["snow"]);
  assert.deepEqual({ lo: c.weather.lo, hi: c.weather.hi }, { lo: 0.2, hi: 0.4 });
});

// --- decay -------------------------------------------------------------------

test("a claim widens with age and its dimensions widen at different rates", () => {
  // ⭐ Death by widening. And the ratios: fares are stickier than schedules, weather stickier
  // still, so one staleness figure cannot be applied flat across all three.
  const c = leg("a", { time: mins(30, 50), price: money(10, 20), weather: wx(0.2, 0.4) });
  const before = { t: width(c.time), p: width(c.price), w: width(c.weather) };
  const delta = c.decay(at(T0 + HEADWAY_MS * 2));
  assert.equal(delta, 2);
  assert.equal(width(c.time), before.t + 2 * delta);
  assert.equal(width(c.price), before.p + 2 * delta * 0.25);
  assert.equal(width(c.weather), before.w + 2 * delta * 0.05);
});

test("ageing widens without moving the estimate", () => {
  const c = leg("a", { time: mins(30, 50) });
  c.decay(at(T0 + HEADWAY_MS));
  assert.equal((c.time.lo + c.time.hi) / 2, 40);
});

test("ageing is a function of now, not of how often somebody looked", () => {
  // ⚠️ The regression: `decay` re-applied the whole age-based widening on every call, so a claim
  // aged at +1, +2, +3 headways widened by 1 + 2 + 3 = 6 where 3 was owed, and a board that
  // ticked often widened faster than one that ticked rarely over the same interval.
  const once = leg("once", { time: mins(40, 50) });
  once.decay(at(T0 + HEADWAY_MS * 3));

  const often = leg("often", { time: mins(40, 50) });
  const steps = [1, 2, 3].map((k) => often.decay(at(T0 + HEADWAY_MS * k)));

  assert.deepEqual(steps, [1, 1, 1]);
  assert.deepEqual([often.time.lo, often.time.hi], [once.time.lo, once.time.hi]);
  assert.deepEqual([once.time.lo, once.time.hi], [37, 53]);
});

test("ageing twice against one moment changes nothing the second time", () => {
  const c = leg("c", { time: mins(40, 50) });
  assert.equal(c.decay(at(T0 + HEADWAY_MS * 2)), 2);
  assert.equal(c.decay(at(T0 + HEADWAY_MS * 2)), 0);
  // ⚠️ And an earlier moment does not un-widen what a later one already applied.
  assert.equal(c.decay(at(T0 + HEADWAY_MS)), 0);
  assert.deepEqual([c.time.lo, c.time.hi], [38, 52]);
});

test("fresh evidence restarts the ageing", () => {
  const c = leg("c", { time: mins(40, 50) });
  c.decay(at(T0 + HEADWAY_MS * 2));
  c.observe(evidence("probe", mins(44, 46), null, { stamp: at(T0 + HEADWAY_MS * 2) }));
  assert.deepEqual([c.time.lo, c.time.hi], [44, 46]);
  // One headway after the new evidence, one headway of widening - not three.
  assert.equal(c.decay(at(T0 + HEADWAY_MS * 3)), 1);
  assert.deepEqual([c.time.lo, c.time.hi], [43, 47]);
});

test("a fresh claim does not decay and a claim from the future does not either", () => {
  // ⚠️ A negative age is a clock problem. Widening on it would let a bad clock erase good
  // evidence.
  const c = leg("a", { time: mins(30, 50) });
  assert.equal(c.decay(at(T0)), 0);
  assert.equal(c.decay(at(T0 - 60_000)), 0);
  assert.equal(width(c.time), 20);
});

test("expired evidence is absent rather than merely old", () => {
  // ⭐ The CZML step. A 14:32 departure stops being evidence at 14:32; it does not gradually
  // become less true.
  const c = leg("a");
  c.observe(
    evidence("departure", mins(30, 40), null, {
      stamp: at(),
      availability: { start: T0 - 1000, end: T0 + 1000 },
    })
  );
  assert.equal(width(c.time), 10);
  c.decay(at(T0 + 5000));
  assert.ok(isUnknown(c.time), "with its window closed the claim is unknown, not narrow");
  assert.equal(c.expired, 1);
  // ⚠️ And the record stays complete: the evidence list is the journey's history.
  assert.equal(c.evidence.length, 1);
});

test("expiry rebuilds the claim from what is still valid", () => {
  const c = leg("a");
  c.observe(
    evidence("departure", mins(30, 40), null, {
      stamp: at(),
      availability: { start: T0 - 1000, end: T0 + 1000 },
    })
  );
  c.observe(evidence("timetable", mins(25, 60), null, { stamp: at(T0 + 1) }));
  c.decay(at(T0 + 5000));
  // Only the windowless observation survives, so the claim is its band widened by staleness,
  // not the narrow intersection the expired departure had produced.
  assert.ok(c.time.lo < 25 && c.time.hi > 60);
  assert.equal(c.expired, 1);
});

test("an all-expired claim is current as of now and infinitely wide", () => {
  // ⚠️ Both halves matter. Leaving lastUpdate at the expired evidence would make the claim
  // *also* look stale, double-counting a death it has already died.
  const c = leg("a");
  c.observe(
    evidence("departure", mins(30, 40), null, {
      stamp: at(),
      availability: { start: T0 - 1000, end: T0 + 1000 },
    })
  );
  const now = at(T0 + 5000);
  c.decay(now);
  assert.ok(isUnknown(c.time));
  assert.equal(c.lastUpdate.tMs, now.tMs);
});

test("a null window is always open", () => {
  assert.equal(isAvailable(null, T0), true);
  assert.equal(isAvailable({ start: T0, end: T0 + 10 }, T0 + 5), true);
  assert.equal(isAvailable({ start: T0, end: T0 + 10 }, T0 + 11), false);
});

// --- spend and transactability ----------------------------------------------

test("spend is split by tier so escalation is visible", () => {
  const c = leg("a");
  c.observe(evidence("gnss", null, null, { stamp: at(), tier: 0 }));
  c.observe(evidence("gnss", null, null, { stamp: at(), tier: 0 }));
  c.observe(evidence("directions", null, null, { stamp: at(), tier: 1 }));
  assert.deepEqual(c.spend(), { tier0: 2, tier1: 1, total: 3 });
});

test("an unpriced hop is unrankable but not unbuyable", () => {
  // ⚠️ Conflating the two is what forces a fabricated fare: the system would have to invent a
  // number simply to admit the hop exists.
  assert.equal(leg("a").isTransactable(2, 2), true);
  assert.equal(leg("a", { price: money(99, 101) }).isTransactable(2, 2), false);
  assert.equal(leg("a", { price: money(98, 102) }).isTransactable(2, 2), true);
});

// --- composition -------------------------------------------------------------

test("a parent is wider than any of its children", () => {
  const parent = composeJourney("route", [
    leg("l1", { time: mins(10, 14), price: money(3, 4) }),
    leg("l2", { time: mins(20, 30), price: money(5, 9) }),
  ]);
  assert.deepEqual({ lo: parent.time.lo, hi: parent.time.hi }, { lo: 30, hi: 44 });
  assert.deepEqual({ lo: parent.price.lo, hi: parent.price.hi }, { lo: 8, hi: 13 });
  assert.ok(width(parent.time) > 10);
});

test("weather composes as the worst leg and not as the sum", () => {
  // ⭐ The inversion this prevents: summing would rank a long fair-weather route below a short
  // blizzard.
  const bad = leg("l2", { weather: wx(0.7, 0.9) });
  bad.weatherDrivers = ["ice"];
  const parent = composeJourney("route", [leg("l1", { weather: wx(0.1, 0.2) }), bad]);
  assert.deepEqual({ lo: parent.weather.lo, hi: parent.weather.hi }, { lo: 0.7, hi: 0.9 });
  // ⚠️ And it carries the dominating leg's drivers, so the parent can say why.
  assert.deepEqual(parent.weatherDrivers, ["ice"]);
});

test("one unforecast leg makes the route unforecast", () => {
  const parent = composeJourney("route", [leg("l1", { weather: wx(0.1, 0.2) }), leg("l2")]);
  assert.ok(isUnknown(parent.weather));
});

test("a chain is only as fresh as its stalest link", () => {
  // ⚠️ Taking the newest would let one recently-probed leg make a stale route look current.
  const parent = composeJourney("route", [
    leg("l1", { time: mins(10, 12) }),
    new JourneyCell("l2", { time: mins(10, 12), at: at(T0 - 600_000) }),
  ]);
  assert.equal(parent.lastUpdate.tMs, T0 - 600_000);
});

test("composing nothing is an error", () => {
  assert.throws(() => composeJourney("route", []), /no children/);
});

// --- surveyField -------------------------------------------------------------

const field = () => [
  leg("fast", { time: mins(20, 24), label: "Fast" }),
  leg("slow", { time: mins(60, 70), label: "Slow" }),
  leg("unseen", { label: "Unseen" }),
];

test("a separated field converges and asks for no calls", () => {
  // ⭐ "Spend nothing" is a real decision and should be a common one.
  const s = surveyField(field(), DEFAULT_BETA.time, "time", at());
  assert.equal(s.state, RANKING.CONVERGENT);
  assert.equal(s.leader, "fast");
  assert.equal(s.callWouldHelp, false);
  assert.deepEqual(s.overlappingPairs, []);
});

test("an unmeasured hop stays on the board it cannot lead", () => {
  // ⚠️ The report is built from `ranked`, not from `contenders`. Dropping the unknown would
  // read as "no such hop" when it means "we have not looked yet".
  const s = surveyField(field(), DEFAULT_BETA.time, "time", at());
  const ids = s.contenders.map((c) => c.id);
  assert.deepEqual(ids, ["fast", "slow", "unseen"]);
  const unseen = s.contenders.find((c) => c.id === "unseen");
  assert.equal(unseen.unknown, true);
  assert.equal(unseen.width, Infinity);
  assert.equal(unseen.label, "Unseen");
});

test("an overlapping field declines and names where a call would help", () => {
  // ⭐ The overlapping pairs are the only places a call can change the ranking.
  const cells = [
    leg("a", { time: mins(30, 44) }),
    leg("b", { time: mins(32, 46) }),
    leg("c", { time: mins(200, 210) }),
  ];
  const s = surveyField(cells, DEFAULT_BETA.time, "time", at());
  assert.equal(s.state, RANKING.DECLINED);
  assert.equal(s.leader, null);
  assert.equal(s.callWouldHelp, true);
  assert.equal(s.overlappingPairs.length, 1);
  assert.deepEqual(
    [s.overlappingPairs[0].a, s.overlappingPairs[0].b].sort(),
    ["a", "b"]
  );
  // c never enters a pair: it is separated, so probing it buys nothing.
  assert.ok(!s.overlappingPairs.some((p) => p.a === "c" || p.b === "c"));
});

test("the wider of an overlapping pair is the one to probe", () => {
  const s = surveyField(
    [leg("narrow", { time: mins(38, 42) }), leg("wide", { time: mins(30, 50) })],
    DEFAULT_BETA.time,
    "time",
    at()
  );
  assert.equal(s.overlappingPairs[0].widerIs, "wide");
});

test("a dead claim is off the board entirely", () => {
  const cells = field();
  cells[0].dead = true;
  const s = surveyField(cells, DEFAULT_BETA.time, "time", at());
  assert.ok(!s.contenders.some((c) => c.id === "fast"));
  assert.equal(s.leader, "slow");
});

test("ranking by price is a different question with a different beta", () => {
  // ⚠️ beta is in the units of the dimension. Ranking price with the time beta compares three
  // euros to eight minutes.
  const cells = [
    leg("cheap", { time: mins(60, 70), price: money(5, 7) }),
    leg("quick", { time: mins(20, 24), price: money(40, 50) }),
  ];
  const byTime = surveyField(cells, DEFAULT_BETA.time, "time", at());
  const byPrice = surveyField(cells, DEFAULT_BETA.price, "price", at());
  assert.equal(byTime.leader, "quick");
  assert.equal(byPrice.leader, "cheap");
});

test("an all-unknown field declines honestly rather than picking one", () => {
  const s = surveyField([leg("a"), leg("b")], DEFAULT_BETA.time, "time", at());
  assert.equal(s.state, RANKING.DECLINED);
  assert.equal(s.leader, null);
  // ⚠️ And no call is suggested: nothing is separated from an unknown, so no probe on this
  // field could break the tie between two things nobody has measured at all.
  assert.equal(s.contenders.length, 2);
});

test("an empty field declines", () => {
  const s = surveyField([], DEFAULT_BETA.time, "time", at());
  assert.equal(s.state, RANKING.DECLINED);
  assert.deepEqual(s.contenders, []);
  assert.equal(s.callWouldHelp, false);
});

test("the board reports age, so the root can see what is going stale", () => {
  const cells = [new JourneyCell("a", { time: mins(30, 40), at: at(T0 - 120_000) })];
  const s = surveyField(cells, DEFAULT_BETA.time, "time", at(T0));
  assert.equal(s.contenders[0].ageMs, 120_000);
});

// --- unit discipline ---------------------------------------------------------

test("minutes are not milliseconds", () => {
  // ⚠️ If journey time cells were tagged MILLIS they would compose silently with a stamp cell.
  const c = leg("a", { time: mins(30, 40) });
  assert.equal(c.time.unit, MINUTES);
  assert.notEqual(c.time.unit, UNIT.MILLIS);
  assert.throws(
    () => composeJourney("r", [c, leg("b", { time: fromFloor(30, 1, UNIT.MILLIS) })]),
    (e) => e.code === "unit_mismatch"
  );
});
