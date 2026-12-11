/**
 * `probes.js` — the tier boundary, the refusals, and the triangle.
 *
 * ⚠️ The cases below target where a plausible implementation goes wrong rather than line
 * coverage. Four in particular:
 *
 * - **A failed tier-1 probe must not look benign.** A forecast that could not be reached has to
 *   land on unknown exposure, or an unreachable route outranks one that was forecast and found
 *   bad.
 * - **A cache miss is not a `null`.** It is a decision the root has to take, so it must be
 *   distinguishable from a probe that never ran.
 * - **A scattered triangle yields unknown.** Any arithmetic that rescues a number from three
 *   mutually disagreeing sources is arithmetic that hides the disagreement.
 * - **Every probe refuses without `ctx.now`.** The purity rule, asserted rather than documented.
 *
 * Run: `node --test web/src/lib/silk/probes.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  UNIT,
  cell,
  unknown,
  isUnknown,
  width,
  mid,
  stamp,
  HEADWAY_MS,
  DEFAULT_CLOCK_FLOOR_MS,
} from "./cell.js";
import { MINUTES, EXPOSURE_UNIT } from "./journey.js";
import { createRoot, spawnRoute, spawnLeg, runProbe } from "./tree.js";

import {
  TIER,
  TRIANGLE,
  receiverFloorFromAccuracy,
  greatCircleKm,
  scheduleProbe,
  geometryProbe,
  motionProbe,
  gnssProbe,
  skyProbe,
  cachedWeatherProbe,
  weatherProbe,
  liveDepartureProbe,
  matrixProbe,
  triangulate,
  ProbeRegistry,
} from "./probes.js";

const T0 = 1_700_000_000_000;
const at = (ms = T0) => stamp(ms, 0);
const ctx = { now: at() };
const mins = (lo, hi) => cell(lo, hi, MINUTES);

// Two points about 111 km apart along a meridian.
const BERLIN = { latitude: 52.52, longitude: 13.405 };
const SOUTH = { latitude: 51.52, longitude: 13.405 };

// --- the clock is an argument -------------------------------------------------

test("every probe refuses to run without a moment", async () => {
  // ⭐ The purity rule. There is no default that reads a clock, so a provider called with no
  // `ctx.now` cannot invent a stamp and must say so.
  const providers = [
    scheduleProbe({ minutes: 30 }),
    geometryProbe(BERLIN, SOUTH, { fastKmh: 200, slowKmh: 60 }),
    motionProbe(() => ({ moving: true })),
    gnssProbe(async () => ({ accuracy: 5 })),
    skyProbe(async () => ({ solvable: true, floorMs: 12 })),
    cachedWeatherProbe(async () => null, BERLIN, T0),
    weatherProbe(async () => ({ ok: true, cell: cell(0, 1, EXPOSURE_UNIT) }), BERLIN, T0),
    liveDepartureProbe(async () => ({ departures: [{ delayMin: 3 }] }), "s1"),
    matrixProbe(async () => ({ durationSec: 600 }), BERLIN, SOUTH),
  ];
  for (const p of providers) {
    await assert.rejects(() => p({}), /ctx.now is required/);
    await assert.rejects(() => p({ now: { floorMs: 1 } }), /ctx.now is required/);
  }
});

test("a probe stamps at the moment it was given, not at the moment it ran", () => {
  // ⚠️ The property the clock-free port buys: the same inputs produce the same stamp however
  // long the provider took.
  return scheduleProbe({ minutes: 30 })({ now: at(T0 + 12345) }).then((r) => {
    assert.equal(r.stamp.tMs, T0 + 12345);
  });
});

// --- receiverFloorFromAccuracy -------------------------------------------------

test("a better fix buys a tighter floor, monotonically", () => {
  const floors = [5, 20, 100, 400].map(receiverFloorFromAccuracy);
  for (let i = 1; i < floors.length; i += 1) {
    assert.ok(floors[i] > floors[i - 1], `${floors[i]} should exceed ${floors[i - 1]}`);
  }
  assert.equal(receiverFloorFromAccuracy(5), 100);
  assert.equal(receiverFloorFromAccuracy(500), 10_000);
});

test("the floor never claims more than the pessimistic default", () => {
  // ⚠️ Accuracy is a proxy for the constellation spread and not a measurement of it, so it is
  // not allowed to buy confidence beyond what an unmeasured receiver would be given.
  assert.equal(receiverFloorFromAccuracy(10_000), DEFAULT_CLOCK_FLOOR_MS);
  assert.equal(receiverFloorFromAccuracy(0), DEFAULT_CLOCK_FLOOR_MS);
  assert.equal(receiverFloorFromAccuracy(-5), DEFAULT_CLOCK_FLOOR_MS);
  assert.equal(receiverFloorFromAccuracy(NaN), DEFAULT_CLOCK_FLOOR_MS);
  assert.equal(receiverFloorFromAccuracy(undefined), DEFAULT_CLOCK_FLOOR_MS);
});

// --- geometry ------------------------------------------------------------------

test("a great circle is symmetric and zero at a point", () => {
  assert.equal(greatCircleKm(BERLIN, BERLIN), 0);
  assert.ok(Math.abs(greatCircleKm(BERLIN, SOUTH) - greatCircleKm(SOUTH, BERLIN)) < 1e-9);
  assert.ok(Math.abs(greatCircleKm(BERLIN, SOUTH) - 111.2) < 1.0);
});

test("the geometry prior can only widen a claim into honesty", async () => {
  // ⭐ Nothing beats the great circle at the top speed, so the low edge is a physical bound and
  // the band cannot be narrow enough to be dishonest.
  const r = await geometryProbe(BERLIN, SOUTH, { fastKmh: 200, slowKmh: 70 })(ctx);
  assert.equal(r.timeCell.unit, MINUTES);
  assert.ok(r.timeCell.lo > 30 && r.timeCell.lo < 36);
  assert.ok(r.timeCell.hi > 90 && r.timeCell.hi < 100);
  assert.ok(isUnknown(r.priceCell), "geometry has no opinion on fares");
  assert.equal(r.stamp.floorMs, HEADWAY_MS);
});

test("geometry refuses rather than reaching for a default speed", async () => {
  // ⚠️ The donor read `CLASSES[cls].kmh` from a hardcoded table. Refusing to ship that table is
  // the point, so the bracket is the caller's to state and its absence is a refusal.
  assert.equal(await geometryProbe(BERLIN, SOUTH)(ctx), null);
  assert.equal(await geometryProbe(BERLIN, SOUTH, { fastKmh: 200 })(ctx), null);
  assert.equal(await geometryProbe(BERLIN, SOUTH, { fastKmh: 0, slowKmh: 0 })(ctx), null);
  // An inverted bracket is a caller error, not a wide band.
  assert.equal(await geometryProbe(BERLIN, SOUTH, { fastKmh: 60, slowKmh: 200 })(ctx), null);
  assert.equal(await geometryProbe(null, SOUTH, { fastKmh: 200, slowKmh: 60 })(ctx), null);
});

// --- schedule ------------------------------------------------------------------

test("a scheduled time is known only to within a block headway", () => {
  // ⭐ A physical constant rather than a chosen tolerance: a departure is quantised by the
  // signalling, however precise the timetable prints it.
  return scheduleProbe({ minutes: 30 })(ctx).then((r) => {
    assert.equal(width(r.timeCell), (HEADWAY_MS / 60000) * 2);
    assert.equal(mid(r.timeCell), 30);
    assert.equal(r.stamp.floorMs, HEADWAY_MS);
  });
});

test("an unpriced hop is unknown and never free", async () => {
  // ⚠️ A missing fare is not a zero fare. Zero would win every price ranking outright.
  const r = await scheduleProbe({ minutes: 30 })(ctx);
  assert.ok(isUnknown(r.priceCell));
  assert.equal(r.priceCell.unit, UNIT.MONEY);
  const priced = await scheduleProbe({ minutes: 30, price: 40 })(ctx);
  assert.equal(mid(priced.priceCell), 40);
  assert.equal(width(priced.priceCell), 12, "15% of 40, doubled");
});

test("a small fare still gets a floor of one unit", async () => {
  // ⚠️ 15% of a 2-unit fare is 0.30, which would claim a precision no published fare has.
  const r = await scheduleProbe({ minutes: 10, price: 2 })(ctx);
  assert.equal(width(r.priceCell), 2);
});

test("a hop with no duration is no evidence", async () => {
  assert.equal(await scheduleProbe(null)(ctx), null);
  assert.equal(await scheduleProbe({ price: 40 })(ctx), null);
});

// --- motion, gnss, sky ---------------------------------------------------------

test("standing still costs a claim five minutes of width", async () => {
  const still = await motionProbe(() => ({ moving: false }))(ctx);
  const moving = await motionProbe(() => ({ moving: true }))(ctx);
  assert.equal(width(still.timeCell), 10);
  assert.equal(width(moving.timeCell), 0);
  assert.equal(await motionProbe(() => null)(ctx), null);
});

test("an absent fix is a stated wide band and not silence", async () => {
  // ⚠️ Silence lets a rival claim look good against nothing. A stated wide band competes and
  // loses honestly, which is the difference that matters here.
  const r = await gnssProbe(async () => null)(ctx);
  assert.ok(!isUnknown(r.timeCell));
  assert.equal(width(r.timeCell), 20);
  assert.equal(r.position, null);
  assert.equal(r.stamp.floorMs, DEFAULT_CLOCK_FLOOR_MS);
});

test("a good fix narrows the timing floor and carries the position through", async () => {
  const r = await gnssProbe(async () => ({ accuracy: 5, latitude: 52.5, longitude: 13.4 }))(ctx);
  assert.equal(r.stamp.floorMs, 100);
  assert.equal(width(r.timeCell), (100 / 60000) * 2);
  assert.equal(r.position.latitude, 52.5);
});

test("a fix with no accuracy is treated as no fix", async () => {
  const r = await gnssProbe(async () => ({ latitude: 52.5 }))(ctx);
  assert.equal(width(r.timeCell), 20);
  assert.equal(r.position, null);
});

test("too few satellites widen the cell rather than silently narrowing it", async () => {
  // ⭐ Underground the system becomes less certain rather than wrong. CZML's availability
  // discipline expressed as behaviour.
  const good = await skyProbe(async () => ({ solvable: true, floorMs: 60, source: "gnss" }))(ctx);
  const bad = await skyProbe(async () => ({ solvable: false, floorMs: 60, source: "gnss" }))(ctx);
  assert.equal(good.stamp.floorMs, 60);
  assert.equal(bad.stamp.floorMs, DEFAULT_CLOCK_FLOOR_MS);
  assert.ok(width(bad.timeCell) > width(good.timeCell));
  assert.equal(await skyProbe(async () => null)(ctx), null);
});

// --- the tier boundary ----------------------------------------------------------

test("a cache miss is a visible decision, not a probe that never ran", async () => {
  // ⚠️ `null` would be indistinguishable from an unrun probe. A miss means the root must decide
  // whether to escalate, and that judgment is exactly what the root exists to exercise.
  const miss = await cachedWeatherProbe(async () => null, BERLIN, T0)(ctx);
  assert.notEqual(miss, null);
  assert.equal(miss.cached, false);
  assert.ok(isUnknown(miss.weatherCell));
  assert.equal(miss.weatherCell.unit, EXPOSURE_UNIT);
});

test("a cache hit costs nothing and carries its drivers", async () => {
  // ⭐ One forecast call covers a whole grid cell, so the second point inside it is genuinely
  // free — no marginal call, no marginal cent.
  let calls = 0;
  const cached = async () => {
    calls += 1;
    return {
      cell: cell(0.2, 0.4, EXPOSURE_UNIT),
      drivers: ["snow"],
      stamp: at(T0 - 1000),
    };
  };
  const a = await cachedWeatherProbe(cached, BERLIN, T0)(ctx);
  const b = await cachedWeatherProbe(cached, { latitude: 52.55, longitude: 13.44 }, T0)(ctx);
  assert.equal(a.cached, true);
  assert.deepEqual(b.weatherDrivers, ["snow"]);
  assert.equal(b.stamp.tMs, T0 - 1000, "the forecast's own moment, not the probe's");
  assert.equal(calls, 2, "the probe asks; the cache is what makes the answer free");
});

test("the cached probe refuses a point it cannot locate", async () => {
  assert.equal(await cachedWeatherProbe(async () => ({}), null, T0)(ctx), null);
  assert.equal(await cachedWeatherProbe(async () => ({}), { latitude: 52 }, T0)(ctx), null);
});

test("an unreachable forecast never ranks as good weather", async () => {
  // ⚠️ The sharpest failure this file can have. Every failure path lands on unknown exposure,
  // because a benign default would let an unforecast route outrank a forecast one.
  const thrown = await weatherProbe(async () => {
    throw new Error("ETIMEDOUT");
  }, BERLIN, T0)(ctx);
  const refused = await weatherProbe(async () => ({ ok: false, reason: "no key" }), BERLIN, T0)(ctx);
  const empty = await weatherProbe(async () => null, BERLIN, T0)(ctx);
  for (const r of [thrown, refused, empty]) {
    assert.ok(isUnknown(r.weatherCell));
    assert.equal(r.weatherCell.unit, EXPOSURE_UNIT);
  }
});

test("a missing key is unavailability and not a degraded reading", async () => {
  // ⭐ `{ok: false, reason}` is the shape `tomtom.js` already returns. This is where that
  // convention is honoured rather than reinvented.
  const r = await weatherProbe(
    async () => ({ ok: false, reason: "no OPENWEATHERMAP_API_KEY configured" }),
    BERLIN,
    T0
  )(ctx);
  assert.ok(isUnknown(r.weatherCell));
  assert.equal(r.stamp.tMs, T0);
});

test("a reachable forecast passes its cell and drivers through", async () => {
  const r = await weatherProbe(
    async () => ({
      ok: true,
      cell: cell(0.6, 0.8, EXPOSURE_UNIT),
      drivers: ["ice"],
      stamp: at(T0 - 500),
    }),
    BERLIN,
    T0
  )(ctx);
  assert.deepEqual({ lo: r.weatherCell.lo, hi: r.weatherCell.hi }, { lo: 0.6, hi: 0.8 });
  assert.deepEqual(r.weatherDrivers, ["ice"]);
  assert.ok(isUnknown(r.timeCell), "a forecast has no opinion on duration");
});

test("a departure board reports whole minutes and is banded accordingly", async () => {
  // ⚠️ Taking a displayed 4 as a point would claim a precision the display does not have.
  const r = await liveDepartureProbe(async () => ({ departures: [{ delayMin: 4 }] }), "s1")(ctx);
  assert.equal(mid(r.timeCell), 4);
  assert.equal(width(r.timeCell), 2);
  assert.equal(r.stamp.floorMs, 60_000);
  assert.equal(r.availability, null);
});

test("a departure carries the window after which it stops being evidence", async () => {
  const r = await liveDepartureProbe(
    async () => ({ departures: [{ delayMin: 0, departsMs: T0 + 600_000, windowMs: 900_000 }] }),
    "s1"
  )(ctx);
  assert.deepEqual(r.availability, { start: T0 - 300_000, end: T0 + 600_000 });
});

test("an empty or refused board is no evidence at all", async () => {
  const p = (res) => liveDepartureProbe(async () => res, "s1")(ctx);
  assert.equal(await p(null), null);
  assert.equal(await p({ departures: [] }), null);
  assert.equal(await p({ ok: false, reason: "no key" }), null);
});

test("a matrix duration is banded and accepts either response shape", async () => {
  const flat = await matrixProbe(async () => ({ durationSec: 600 }), BERLIN, SOUTH)(ctx);
  const grid = await matrixProbe(
    async () => ({ durations: [[0, 900]] }),
    BERLIN,
    SOUTH
  )(ctx);
  assert.equal(mid(flat.timeCell), 10);
  assert.equal(width(flat.timeCell), 4);
  assert.equal(mid(grid.timeCell), 15);
  assert.equal(await matrixProbe(async () => ({ ok: false }), BERLIN, SOUTH)(ctx), null);
  assert.equal(await matrixProbe(async () => ({ durations: [[0]] }), BERLIN, SOUTH)(ctx), null);
});

// --- probes in threes ------------------------------------------------------------

const answering = (lo, hi) => async () => ({ timeCell: mins(lo, hi), stamp: at() });

test("three agreeing probes buy more than any one of them", async () => {
  // ⭐ Unanimity is the only outcome where three probes are worth more than one: the
  // intersection is narrower than every input and supported by all of them.
  const t = await triangulate([answering(30, 50), answering(35, 55), answering(28, 45)], ctx);
  assert.equal(t.verdict, TRIANGLE.AGREED);
  assert.deepEqual({ lo: t.cell.lo, hi: t.cell.hi }, { lo: 35, hi: 45 });
  assert.deepEqual(t.agreeing, [0, 1, 2]);
  assert.equal(t.outlier, null);
});

test("three probes can name an outlier where two never could", async () => {
  // ⭐ The reason this exists. Two disagreeing probes tell you only that one is wrong; three
  // tell you which — and that is derived, not a tie-break rule someone picked.
  const t = await triangulate([answering(30, 40), answering(200, 220), answering(35, 45)], ctx);
  assert.equal(t.verdict, TRIANGLE.OUTLIER);
  assert.equal(t.outlier, 1);
  assert.deepEqual(t.agreeing, [0, 2]);
  assert.deepEqual({ lo: t.cell.lo, hi: t.cell.hi }, { lo: 35, hi: 40 });
});

test("a scatter yields unknown rather than a rescued number", async () => {
  // ⚠️ A mean, a median, or the narrowest band would all produce a number here, and every one
  // of them would hide the fact that three independent looks could not agree.
  const t = await triangulate([answering(10, 20), answering(100, 110), answering(500, 510)], ctx);
  assert.equal(t.verdict, TRIANGLE.SCATTERED);
  assert.ok(isUnknown(t.cell));
  assert.deepEqual(t.agreeing, []);
  assert.equal(t.outlier, null);
});

test("two candidate majorities is a scatter, because naming one would be arbitrary", async () => {
  // ⚠️ A chain where the middle answer overlaps both ends but the ends do not overlap each
  // other. Dropping either end rescues the rest, so there is no single culprit.
  const t = await triangulate([answering(10, 30), answering(25, 45), answering(40, 60)], ctx);
  assert.equal(t.verdict, TRIANGLE.SCATTERED);
  assert.equal(t.outlier, null);
});

test("a probe that failed has not voted", async () => {
  // ⚠️ Three providers of which one threw is two answers, not three. Counting a failure toward
  // the quorum would let an unreachable API confer agreement on the two that did answer.
  const failing = async () => {
    throw new Error("ETIMEDOUT");
  };
  const t = await triangulate([answering(30, 50), answering(35, 55), failing], ctx);
  assert.equal(t.verdict, TRIANGLE.INSUFFICIENT);
  assert.ok(isUnknown(t.cell));
  assert.deepEqual(t.agreeing, [0, 1]);
  assert.equal(t.answers.length, 2);
});

test("an unknown answer does not count toward the three", async () => {
  const silent = async () => ({ timeCell: unknown(MINUTES), stamp: at() });
  const nothing = async () => null;
  const t = await triangulate([answering(30, 50), silent, nothing, answering(35, 55)], ctx);
  assert.equal(t.verdict, TRIANGLE.INSUFFICIENT);
});

test("four agreeing probes are still an agreement", async () => {
  const t = await triangulate(
    [answering(30, 50), answering(35, 55), answering(28, 60), answering(33, 52)],
    ctx
  );
  assert.equal(t.verdict, TRIANGLE.AGREED);
  assert.deepEqual({ lo: t.cell.lo, hi: t.cell.hi }, { lo: 35, hi: 50 });
});

test("a triangle can be run over price or weather instead of time", async () => {
  const priced = (lo, hi) => async () => ({
    timeCell: unknown(MINUTES),
    priceCell: cell(lo, hi, UNIT.MONEY),
    stamp: at(),
  });
  const t = await triangulate([priced(10, 20), priced(12, 22), priced(14, 19)], ctx, "price");
  assert.equal(t.verdict, TRIANGLE.AGREED);
  assert.deepEqual({ lo: t.cell.lo, hi: t.cell.hi }, { lo: 14, hi: 19 });
  // ⚠️ And the blank it returns on failure carries the right unit, so a scatter composes.
  const bad = await triangulate([priced(1, 2)], ctx, "price");
  assert.equal(bad.cell.unit, UNIT.MONEY);
  const wx = await triangulate([], ctx, "weather");
  assert.equal(wx.cell.unit, EXPOSURE_UNIT);
});

test("triangulating nothing declines", async () => {
  const t = await triangulate([], ctx);
  assert.equal(t.verdict, TRIANGLE.INSUFFICIENT);
  assert.deepEqual(t.answers, []);
  assert.equal((await triangulate(null, ctx)).verdict, TRIANGLE.INSUFFICIENT);
});

test("the providers run concurrently and each sees the same context", async () => {
  const seen = [];
  const spy = () => async (c) => {
    seen.push(c);
    return { timeCell: mins(30, 50), stamp: at() };
  };
  await triangulate([spy(), spy(), spy()], ctx);
  assert.equal(seen.length, 3);
  for (const c of seen) assert.equal(c, ctx);
});

// --- registry ---------------------------------------------------------------------

test("the registry splits probes by what they cost", () => {
  // ⭐ Availability is decided once, at wiring time. A tier-1 provider with no key should simply
  // not be registered, so the root escalates to what exists instead of paying to be refused.
  const r = new ProbeRegistry()
    .register("geometry", TIER.FREE, geometryProbe(BERLIN, SOUTH, { fastKmh: 200, slowKmh: 60 }))
    .register("gnss", TIER.FREE, gnssProbe(async () => null))
    .register("matrix", TIER.METERED, matrixProbe(async () => null, BERLIN, SOUTH));
  assert.deepEqual(r.names(), ["geometry", "gnss", "matrix"]);
  assert.equal(r.freeCount(), 2);
  assert.deepEqual(r.byTier(TIER.METERED).map((p) => p.name), ["matrix"]);
  assert.equal(r.has("gnss"), true);
  assert.equal(r.has("tomtom"), false);
  assert.equal(r.get("gnss").tier, TIER.FREE);
});

test("a duplicate name throws, because the trace must say which probe answered", () => {
  const r = new ProbeRegistry().register("x", TIER.FREE, async () => null);
  assert.throws(() => r.register("x", TIER.METERED, async () => null), /already registered/);
  assert.throws(() => r.get("nope"), /unknown probe "nope"/);
});

test("the registry rejects a nonsense tier or a non-provider", () => {
  const r = new ProbeRegistry();
  assert.throws(() => r.register("x", 2, async () => null), /tier must be 0 or 1/);
  assert.throws(() => r.register("y", TIER.FREE, "not a function"), /must be a function/);
});

// --- the seam into the tree -------------------------------------------------------

test("a probe plugs into runProbe without an adapter", async () => {
  // ⭐ `tree.js` defines `provider: (ctx) => result|null` and every probe here is exactly that.
  // The two files were written against one seam and this asserts they meet at it.
  const root = createRoot("A", "C", at());
  const leg = spawnLeg(spawnRoute(root, ["A", "B", "C"]), "A", "B");
  const r = await runProbe(leg, "schedule", TIER.FREE, scheduleProbe({ minutes: 30, price: 40 }), ctx);
  assert.equal(r.ok, true);
  assert.equal(mid(leg.cell.time), 30);
  assert.equal(mid(leg.cell.price), 40);
  assert.deepEqual(leg.spend(), { tier0: 1, tier1: 0, total: 1 });
});

test("a failed metered probe leaves the leg exactly as wide as it was", async () => {
  // ⚠️ The two files' failure conventions have to line up: `weatherProbe` returns an all-unknown
  // result and `runProbe` folds it, which must not narrow anything.
  const root = createRoot("A", "C", at());
  const leg = spawnLeg(spawnRoute(root, ["A", "B", "C"]), "A", "B");
  await runProbe(leg, "schedule", TIER.FREE, scheduleProbe({ minutes: 30 }), ctx);
  const before = width(leg.cell.time);
  const r = await runProbe(
    leg,
    "weather",
    TIER.METERED,
    weatherProbe(async () => ({ ok: false, reason: "no key" }), BERLIN, T0),
    ctx
  );
  assert.equal(r.ok, true, "an unavailable provider still reports honestly");
  assert.equal(width(leg.cell.time), before);
  assert.ok(isUnknown(leg.cell.weather));
  assert.deepEqual(leg.spend(), { tier0: 1, tier1: 1, total: 2 }, "two probes answered, so two are spent: the probe and its leg hold one answer between them");
});

test("an unrun tier-1 probe costs nothing and says nothing", async () => {
  // ⭐ "Spend nothing" is a real decision. A leg that never escalated has a tier-1 count of zero
  // and an unknown cell, and those two facts together are the honest report.
  const root = createRoot("A", "C", at());
  const leg = spawnLeg(spawnRoute(root, ["A", "B", "C"]), "A", "B");
  await runProbe(leg, "gnss", TIER.FREE, gnssProbe(async () => null), ctx);
  assert.deepEqual(leg.spend(), { tier0: 1, tier1: 0, total: 1 });
  assert.ok(isUnknown(leg.cell.price));
});
