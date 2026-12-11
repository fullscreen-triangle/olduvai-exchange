/**
 * `tree.js` — the ownership bound, and what a completed agent leaves behind.
 *
 * ⚠️ The cases below target where a plausible implementation goes wrong, not line coverage.
 * Four in particular:
 *
 * - **A probe may not spawn.** If that rule is soft, the tree stops bounding anything and the
 *   whole delegation argument is decoration.
 * - **`recompose` keeps the agent's own evidence.** The composed cell is a fresh `JourneyCell`
 *   with an empty evidence list; dropping the old one loses everything the agent observed
 *   directly, and the spend trace silently shrinks with it.
 * - **`spend` counts dissolved children.** Counting only live ones would report a tree as
 *   cheaper the more of it had finished, which is exactly backwards.
 * - **A failed probe observes nothing.** The leg's cell must be as wide after the failure as
 *   before it.
 *
 * ⭐ And ids are minted per-tree, so two identical trees built in one process are identical.
 *
 * Run: `node --test web/src/lib/silk/tree.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { UNIT, cell, unknown, isUnknown, width, stamp, HEADWAY_MS } from "./cell.js";
import { MINUTES, EXPOSURE_UNIT, evidence } from "./journey.js";
import {
  KIND,
  Agent,
  createRoot,
  spawnRoute,
  spawnLeg,
  spawnProbe,
  runProbe,
} from "./tree.js";

const T0 = 1_700_000_000_000;
const at = (ms = T0) => stamp(ms, 0);
const mins = (lo, hi) => cell(lo, hi, MINUTES);
const money = (lo, hi) => cell(lo, hi, UNIT.MONEY);
const wx = (lo, hi) => cell(lo, hi, EXPOSURE_UNIT);

/** A root with one route and one leg under it — the shape most tests need. */
const scaffold = (ms = T0) => {
  const root = createRoot("A", "C", at(ms));
  const route = spawnRoute(root, ["A", "B", "C"]);
  const leg = spawnLeg(route, "A", "B");
  return { root, route, leg };
};

// --- the clock is an argument -----------------------------------------------

test("nothing here reads a clock", () => {
  // ⭐ The purity rule, asserted. A root with no `at` cannot be built, and neither the tree nor
  // the cells beneath it may invent one.
  assert.throws(() => new Agent(KIND.ROOT, {}), /`at` is required/);
  assert.throws(() => createRoot("A", "B", null), /`at` is required/);
  const { root } = scaffold();
  assert.throws(() => root.decay(null), /`now` is required/);
});

test("a child inherits its parent's moment", () => {
  // ⚠️ Not `now`. An agent spawned to answer a question about a tree born ten minutes ago is
  // part of that tree, and stamping it fresh would make the subtree look newer than its parent.
  const { root, route, leg } = scaffold();
  assert.equal(route.born.tMs, root.born.tMs);
  assert.equal(leg.born.tMs, root.born.tMs);
  assert.equal(leg.cell.lastUpdate.tMs, root.born.tMs);
});

test("two identical trees built in one process are identical", () => {
  // ⚠️ The donor's module-level `let nextId = 0` fails this: the second tree's ids continue the
  // first tree's numbering, so a tree cannot be reproduced from a log.
  const ids = () => {
    const { root } = scaffold();
    return [...root.walk()].map((a) => a.id);
  };
  assert.deepEqual(ids(), ids());
  assert.deepEqual(ids(), ["root-1", "route-2", "leg-3"]);
});

// --- the ownership bound ------------------------------------------------------

test("a probe is irreducible and may not spawn", () => {
  // ⭐ The termination argument, written as a rule rather than as a depth counter. A probe's
  // task is one API call and there is nothing below it to delegate to.
  const { leg } = scaffold();
  const probe = spawnProbe(leg, "departures", 1);
  assert.throws(() => probe.spawn(KIND.PROBE), /probe may not spawn probe \(allowed: none\)/);
  assert.throws(() => probe.spawn(KIND.LEG), /allowed: none/);
});

test("each kind may spawn only the kind below it", () => {
  const { root, route, leg } = scaffold();
  assert.throws(() => root.spawn(KIND.LEG), /root may not spawn leg \(allowed: route\)/);
  assert.throws(() => root.spawn(KIND.PROBE), /allowed: route/);
  assert.throws(() => route.spawn(KIND.ROUTE), /allowed: leg/);
  assert.throws(() => leg.spawn(KIND.LEG), /allowed: probe/);
});

test("a dissolved agent cannot spawn", () => {
  // ⚠️ An agent that has answered has no caller waiting on it, so work spawned from it would be
  // unowned — the one thing the bound exists to prevent.
  const { leg } = scaffold();
  leg.dissolve();
  assert.throws(() => spawnProbe(leg, "x", 0), /dissolved agents cannot spawn/);
});

test("nothing runs unowned", () => {
  // ⭐ Every agent but the root has a parent, and its parent lists it. There is no way to
  // construct a child through the public helpers without a caller.
  const { root } = scaffold();
  const all = [...root.walk()];
  assert.equal(root.parent, null);
  for (const a of all.slice(1)) {
    assert.ok(a.parent, `${a.id} has no parent`);
    assert.ok(a.parent.children.includes(a));
  }
});

// --- dissolve ------------------------------------------------------------------

test("dissolving cascades to the whole subtree", () => {
  const { root, route, leg } = scaffold();
  const probe = spawnProbe(leg, "x", 0);
  route.dissolve();
  assert.equal(route.dissolved, true);
  assert.equal(leg.dissolved, true);
  assert.equal(probe.dissolved, true);
  assert.equal(root.dissolved, false, "dissolution runs downward, never up");
});

test("a walk visits live agents only", () => {
  const { root, route, leg } = scaffold();
  spawnProbe(leg, "x", 0);
  assert.equal([...root.walk()].length, 4);
  leg.dissolve();
  assert.deepEqual([...root.walk()].map((a) => a.kind), [KIND.ROOT, KIND.ROUTE]);
  assert.deepEqual(route.live(), []);
});

// --- recompose -----------------------------------------------------------------

test("a parent composed from its legs is wider than any of them", () => {
  const { root, route } = scaffold();
  const l1 = route.children[0];
  const l2 = spawnLeg(route, "B", "C");
  l1.observe(evidence("a", mins(10, 14), money(3, 4), { stamp: at() }));
  l2.observe(evidence("b", mins(20, 30), money(5, 9), { stamp: at() }));
  root.recompose();
  assert.deepEqual({ lo: route.cell.time.lo, hi: route.cell.time.hi }, { lo: 30, hi: 44 });
  assert.deepEqual({ lo: route.cell.price.lo, hi: route.cell.price.hi }, { lo: 8, hi: 13 });
  // ⭐ And it reaches the root, which is what makes the root's board a view of the whole tree.
  assert.deepEqual({ lo: root.cell.time.lo, hi: root.cell.time.hi }, { lo: 30, hi: 44 });
});

test("recomposing keeps the agent's own observations", () => {
  // ⚠️ The composed cell is a fresh JourneyCell with an empty evidence list. Dropping the old
  // one would lose everything this agent saw directly and shrink the spend trace with it.
  const { route } = scaffold();
  route.observe(evidence("route-level", mins(40, 60), null, { stamp: at(), tier: 1 }));
  route.children[0].observe(evidence("leg", mins(10, 14), null, { stamp: at(), tier: 0 }));
  route.recompose();
  assert.equal(route.cell.evidence.length, 1);
  assert.equal(route.cell.evidence[0].kind, "route-level");
  assert.equal(route.spend().tier1, 1);
});

test("a childless agent keeps its own cell", () => {
  // ⚠️ A leg probed directly is measured, not empty. Recomposing it from no children would
  // erase the observation — and `composeJourney` would throw on the empty list anyway.
  const { leg } = scaffold();
  leg.observe(evidence("probe", mins(10, 14), null, { stamp: at() }));
  const same = leg.recompose();
  assert.equal(same, leg.cell);
  assert.deepEqual({ lo: leg.cell.time.lo, hi: leg.cell.time.hi }, { lo: 10, hi: 14 });
});

test("recomposing ignores dissolved children", () => {
  const { route } = scaffold();
  const l1 = route.children[0];
  const l2 = spawnLeg(route, "B", "C");
  l1.observe(evidence("a", mins(10, 14), null, { stamp: at() }));
  l2.observe(evidence("b", mins(500, 600), null, { stamp: at() }));
  l2.dissolve();
  route.recompose();
  assert.deepEqual({ lo: route.cell.time.lo, hi: route.cell.time.hi }, { lo: 10, hi: 14 });
});

test("an unprobed leg makes its route unknown rather than short", () => {
  // ⭐ Composition through `compose`: an infinite band plus a finite one is infinite. A route
  // with an unmeasured leg cannot be quoted, and must not look fast because a leg is missing.
  const { route } = scaffold();
  route.children[0].observe(evidence("a", mins(10, 14), null, { stamp: at() }));
  spawnLeg(route, "B", "C");
  route.recompose();
  assert.ok(isUnknown(route.cell.time));
});

test("weather composes as the worst leg and not as the sum", () => {
  const { route } = scaffold();
  const l1 = route.children[0];
  const l2 = spawnLeg(route, "B", "C");
  l1.observe(evidence("a", null, null, { stamp: at(), weatherCell: wx(0.1, 0.2) }));
  l2.observe(
    evidence("b", null, null, { stamp: at(), weatherCell: wx(0.7, 0.9), weatherDrivers: ["ice"] })
  );
  route.recompose();
  assert.deepEqual({ lo: route.cell.weather.lo, hi: route.cell.weather.hi }, { lo: 0.7, hi: 0.9 });
  assert.deepEqual(route.cell.weatherDrivers, ["ice"]);
});

// --- spend ---------------------------------------------------------------------

test("spend counts dissolved children, because they still cost money", () => {
  // ⚠️ Counting only live agents would make a tree look cheaper the more of it had finished.
  // Probes dissolve on success, so that error would hide nearly all of the spend.
  const { root, leg } = scaffold();
  const p1 = spawnProbe(leg, "free", 0);
  const p2 = spawnProbe(leg, "metered", 1);
  p1.observe(evidence("free", null, null, { stamp: at(), tier: 0 }));
  p2.observe(evidence("metered", null, null, { stamp: at(), tier: 1 }));
  p1.dissolve();
  p2.dissolve();
  assert.deepEqual(root.spend(), { tier0: 1, tier1: 1, total: 2 });
});

test("two calls that return equal bands are two answers", async () => {
  // ⚠️ Counting by identity must not turn into counting by value. A router asked twice that
  // says the same thing twice was paid twice.
  const { root, leg } = scaffold();
  const same = async () => ({ timeCell: mins(30, 40), priceCell: money(9, 12), stamp: at() });
  await runProbe(leg, "router", 1, same, {});
  await runProbe(leg, "router", 1, same, {});
  assert.deepEqual(leg.spend(), { tier0: 0, tier1: 2, total: 2 });
  assert.deepEqual(root.spend(), { tier0: 0, tier1: 2, total: 2 });
});

test("spend aggregates up the whole tree", () => {
  const { root, route, leg } = scaffold();
  root.observe(evidence("r", null, null, { stamp: at(), tier: 0 }));
  route.observe(evidence("rt", null, null, { stamp: at(), tier: 1 }));
  leg.observe(evidence("l", null, null, { stamp: at(), tier: 1 }));
  assert.deepEqual(root.spend(), { tier0: 1, tier1: 2, total: 3 });
  assert.deepEqual(route.spend(), { tier0: 0, tier1: 2, total: 2 });
  assert.deepEqual(leg.spend(), { tier0: 0, tier1: 1, total: 1 });
});

// --- decay ---------------------------------------------------------------------

test("ageing reaches every live agent and totals what it applied", () => {
  const { root, route, leg } = scaffold();
  leg.observe(evidence("a", mins(30, 50), null, { stamp: at() }));
  const before = width(leg.cell.time);
  const total = root.decay(at(T0 + HEADWAY_MS));
  assert.equal(total, 3, "one widening per live agent");
  assert.equal(width(leg.cell.time), before + 2);
  assert.ok(isUnknown(route.cell.time), "an unmeasured claim stays unknown however it ages");
});

test("a dissolved subtree stops ageing", () => {
  // ⭐ Dissolution means answered, and a finished probe has nothing left to go stale.
  const { root, leg } = scaffold();
  const probe = spawnProbe(leg, "x", 0);
  probe.observe(evidence("x", mins(30, 50), null, { stamp: at() }));
  probe.dissolve();
  const before = width(probe.cell.time);
  root.decay(at(T0 + HEADWAY_MS * 4));
  assert.equal(width(probe.cell.time), before);
});

// --- runProbe -------------------------------------------------------------------

test("a probe folds its answer into both itself and its leg, then dissolves", () => {
  const { leg } = scaffold();
  return runProbe(
    leg,
    "departures",
    1,
    async () => ({ timeCell: mins(30, 40), priceCell: money(9, 12), stamp: at() }),
    {}
  ).then((r) => {
    assert.equal(r.ok, true);
    assert.equal(r.narrowed, true);
    assert.equal(r.contradiction, false);
    assert.deepEqual({ lo: leg.cell.time.lo, hi: leg.cell.time.hi }, { lo: 30, hi: 40 });
    const probe = leg.children[0];
    assert.equal(probe.dissolved, true);
    // ⚠️ The probe keeps its own copy, so the spend trace survives its dissolution.
    assert.equal(probe.cell.evidence.length, 1);
    // ⭐ One call answered, so one is spent. The probe and the leg hold the same evidence
    // object, and this read `{ tier1: 2 }` while `spend` summed cells rather than answers.
    assert.equal(probe.cell.evidence[0], leg.cell.evidence[0]);
    assert.deepEqual(leg.spend(), { tier0: 0, tier1: 1, total: 1 });
  });
});

test("a probe that returns nothing observes nothing", async () => {
  // ⚠️ Silence is not evidence. The leg must be exactly as wide after the call as before it.
  const { leg } = scaffold();
  leg.observe(evidence("prior", mins(30, 50), null, { stamp: at(), tier: 0 }));
  const before = width(leg.cell.time);
  const r = await runProbe(leg, "board", 1, async () => null, {});
  assert.equal(r.ok, false);
  assert.equal(r.reason, "no result");
  assert.equal(width(leg.cell.time), before);
  assert.equal(leg.children[0].dissolved, true);
  assert.deepEqual(leg.spend(), { tier0: 1, tier1: 0, total: 1 });
});

test("a probe whose provider throws reports the reason and does not throw", async () => {
  // ⭐ A network failure is an ordinary outcome. The honest result is no evidence, not an
  // exception that unwinds the whole tree, and not a default that narrows a claim on the
  // strength of a call that failed.
  const { leg } = scaffold();
  const r = await runProbe(leg, "board", 1, async () => {
    throw new Error("ETIMEDOUT");
  }, {});
  assert.equal(r.ok, false);
  assert.match(r.reason, /ETIMEDOUT/);
  assert.ok(isUnknown(leg.cell.time));
  assert.equal(leg.children[0].dissolved, true);
});

test("a probe passes its context through to the provider", async () => {
  const { leg } = scaffold();
  let seen = null;
  await runProbe(leg, "board", 0, async (ctx) => {
    seen = ctx;
    return { timeCell: mins(1, 2), priceCell: null, stamp: at() };
  }, { from: "A", to: "B" });
  assert.deepEqual(seen, { from: "A", to: "B" });
});

test("a probe that says nothing about weather leaves it unknown", () => {
  // ⚠️ Not zero. A departure board has no opinion on the weather, and defaulting to benign
  // would let an unforecast route outrank a forecast one.
  const { leg } = scaffold();
  return runProbe(leg, "board", 1, async () => ({ timeCell: mins(30, 40), stamp: at() }), {}).then(
    () => {
      assert.ok(isUnknown(leg.cell.weather));
      assert.equal(leg.cell.weatherDrivers, null);
    }
  );
});

test("a probe carries an availability window through to the claim", async () => {
  // ⭐ The CZML step reaching the tree: a departure stops being evidence when its window closes.
  const { leg } = scaffold();
  await runProbe(leg, "departure", 1, async () => ({
    timeCell: mins(30, 40),
    stamp: at(),
    availability: { start: T0 - 1000, end: T0 + 1000 },
  }), {});
  assert.equal(width(leg.cell.time), 10);
  leg.decay(at(T0 + 5000));
  assert.ok(isUnknown(leg.cell.time));
  assert.equal(leg.cell.expired, 1);
});

test("a second probe contradicting the first is reported rather than averaged", async () => {
  const { leg } = scaffold();
  await runProbe(leg, "cached", 0, async () => ({ timeCell: mins(30, 40), stamp: at() }), {});
  const r = await runProbe(leg, "live", 1, async () => ({
    timeCell: mins(90, 110),
    stamp: at(T0 + 1),
  }), {});
  assert.equal(r.contradiction, true);
  assert.deepEqual({ lo: leg.cell.time.lo, hi: leg.cell.time.hi }, { lo: 90, hi: 110 });
});

// --- render ----------------------------------------------------------------------

test("the rendered tree is the trace of what was decided", () => {
  // ⭐ Worth rendering not for debugging but because "did judgment beat a fixed schedule?" is
  // only answerable if the decisions were recorded.
  const { root, route, leg } = scaffold();
  leg.observe(evidence("board", mins(30, 40), money(9, 12), { stamp: at(), tier: 1 }));
  route.recompose();
  const lines = root.render().split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^root A to C/);
  assert.match(lines[1], /^ {2}route A - B - C/);
  assert.match(lines[2], /^ {4}leg A to B .*30-40min/);
  assert.match(lines[0], /\[t0:0 t1:1\]/);
});

test("an unmeasured agent renders as unknown and never as a number", () => {
  const { root } = scaffold();
  assert.match(root.render(), /time \?, price \?, wx \?/);
});

test("a dissolved child is not rendered", () => {
  const { root, route } = scaffold();
  route.children[0].dissolve();
  assert.equal(root.render().split("\n").length, 2);
});

// --- payload ----------------------------------------------------------------------

test("the helpers record what each agent was spawned to answer", () => {
  const { root, route, leg } = scaffold();
  const probe = spawnProbe(leg, "departures", 1);
  assert.deepEqual(root.payload, { fromId: "A", targetId: "C" });
  assert.deepEqual(route.payload, { path: ["A", "B", "C"] });
  assert.deepEqual(leg.payload, { fromId: "A", toId: "B" });
  assert.deepEqual(probe.payload, { name: "departures", tier: 1 });
});
