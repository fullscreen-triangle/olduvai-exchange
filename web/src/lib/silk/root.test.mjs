/**
 * `root.js` — the bound on judgment, and the property the tree exists for.
 *
 * ⚠️ The cases are chosen for where a decider could do more than it is entitled to, and for
 * where the donor quietly did the wrong thing:
 *
 * - **A decider cannot decide the answer.** Not by returning a cell, not by inventing a verb,
 *   and — the one the donor allowed — not by killing the leader so the field "converges" on
 *   what is left.
 * - **Metered spend never exceeds the budget**, whoever asks and however often, and a call that
 *   was never made is never charged.
 * - **A failed probe narrows nothing**, and is not retried on every tick.
 * - **A model that fails, rambles, or names a route that does not exist degrades to the
 *   heuristic** — it does not take the journey down and it does not freeze it silently.
 * - **Nothing is the answer when nothing can change the ranking** — and is *not* the answer
 *   when a contender has never been looked at, which the donor got wrong.
 * - **Evidence survives a move.** One orchestrator kept across three stations still holds what
 *   it learned at the first. This is the test the port exists for.
 * - **Same evidence, same moments, same trace.** No clock is read anywhere below `tick(now)`.
 *
 * Run: `node --test web/src/lib/silk/root.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { cell, fromFloor, stamp, width, isUnknown, UNIT, HEADWAY_MS } from "./cell.js";
import { MINUTES, DEFAULT_BETA } from "./journey.js";
import { KIND } from "./tree.js";
import { ProbeRegistry, TIER, geometryProbe, scheduleProbe } from "./probes.js";
import {
  ACTION,
  DEFAULT_REFRESH_HEADWAYS,
  heuristicDecider,
  buildDecisionPrompt,
  parseDecision,
  modelDecider,
  Orchestrator,
} from "./root.js";

const T0 = 1_700_000_000_000;
const at = (ms = T0) => stamp(ms, 0);
const mins = (lo, hi) => cell(lo, hi, MINUTES);
const STALE_MS = HEADWAY_MS * (DEFAULT_REFRESH_HEADWAYS + 1);

const legsOf = (route) => route.live().filter((a) => a.kind === KIND.LEG);
const setLegs = (route, lo, hi) => legsOf(route).forEach((l) => (l.cell.time = mins(lo, hi)));

/** Two routes whose time cells are far apart: nothing any call could change. */
function settled(opts = {}) {
  const orch = new Orchestrator("a", "z", { at: at(), beta: 2.0, ...opts });
  const fast = orch.addRoute(["a", "b", "z"]);
  const slow = orch.addRoute(["a", "c", "z"]);
  setLegs(fast, 10, 11);
  setLegs(slow, 300, 301);
  return { orch, fast, slow };
}

/** A registry whose probes count their calls. */
function counting(specs) {
  const calls = {};
  const registry = new ProbeRegistry();
  for (const [name, tier, answer] of specs) {
    calls[name] = 0;
    registry.register(name, tier, async (ctx) => {
      calls[name] += 1;
      return typeof answer === "function" ? answer(ctx) : answer;
    });
  }
  return { registry, calls };
}

const timeAnswer = (lo, hi) => (ctx) => ({
  timeCell: mins(lo, hi),
  priceCell: null,
  stamp: ctx.now,
});

// --- parsing a model's reply ------------------------------------------------------

test("a reply parses to one of four decisions", () => {
  assert.equal(parseDecision("NOTHING").action, ACTION.NOTHING);
  assert.deepEqual(
    [parseDecision("PROBE_FREE route-1").action, parseDecision("PROBE_FREE route-1").target],
    [ACTION.PROBE_FREE, "route-1"]
  );
  assert.equal(parseDecision("PROBE_METERED route-2").action, ACTION.PROBE_METERED);
  assert.equal(parseDecision("KILL route-3").action, ACTION.KILL_ROUTE);
  assert.equal(parseDecision("probe_free route-1").action, ACTION.PROBE_FREE);
  assert.equal(parseDecision("`PROBE_FREE route-1`.").target, "route-1");
});

test("garbage is marked unparsed rather than passed off as a choice to hold", () => {
  for (const reply of ["hello there", "", null, undefined, "SET_CELL route-1 10 11", "PROBE_FREE"]) {
    const d = parseDecision(reply);
    assert.equal(d.action, ACTION.NOTHING, String(reply));
    assert.equal(d.parsed, false, String(reply));
  }
  assert.equal(parseDecision("NOTHING").parsed, true);
});

test("only the first line of a reply is read", () => {
  // ⚠️ Reading on would let a model answer NOTHING and then talk itself into spending.
  assert.equal(parseDecision("NOTHING\nPROBE_METERED route-1").action, ACTION.NOTHING);
  assert.equal(parseDecision("\n\n  KILL route-2\nNOTHING").action, ACTION.KILL_ROUTE);
});

// --- the heuristic ----------------------------------------------------------------

const contender = (id, w, over = {}) => ({
  id,
  label: id,
  width: w,
  unknown: false,
  ageMs: 0,
  spend: { tier0: 0, tier1: 0, total: 0 },
  ...over,
});

test("the heuristic holds when the leader is separated", () => {
  const d = heuristicDecider(
    { state: "convergent", callWouldHelp: false, contenders: [contender("A", 5)], overlappingPairs: [] },
    { meteredBudget: 10 }
  );
  assert.equal(d.action, ACTION.NOTHING);
});

test("the heuristic holds on an empty field", () => {
  assert.equal(heuristicDecider({ contenders: [] }, {}).action, ACTION.NOTHING);
  assert.equal(heuristicDecider(null, {}).action, ACTION.NOTHING);
});

test("the heuristic probes free first, on the widest of an overlapping pair", () => {
  const d = heuristicDecider(
    {
      state: "declined",
      callWouldHelp: true,
      contenders: [contender("A", 30), contender("B", 20)],
      overlappingPairs: [{ a: "A", b: "B", widerIs: "A" }],
    },
    { meteredBudget: 10, freeProbesAvailable: 3 }
  );
  assert.deepEqual([d.action, d.target], [ACTION.PROBE_FREE, "A"]);
});

test("the heuristic escalates to metered only once free probes are exhausted", () => {
  const field = {
    state: "declined",
    callWouldHelp: true,
    contenders: [contender("A", 30, { freeRemaining: 0 }), contender("B", 20, { freeRemaining: 0 })],
    overlappingPairs: [{ a: "A", b: "B", widerIs: "A" }],
  };
  assert.deepEqual(
    [heuristicDecider(field, { meteredBudget: 5 }).action, heuristicDecider(field, { meteredBudget: 5 }).target],
    [ACTION.PROBE_METERED, "A"]
  );
  // The donor's field shape, with exhaustion read off spend instead.
  const donorShape = {
    state: "declined",
    callWouldHelp: true,
    contenders: [contender("A", 30, { spend: { tier0: 3, tier1: 0 } })],
    overlappingPairs: [{ a: "A", b: "B", widerIs: "A" }],
  };
  assert.equal(
    heuristicDecider(donorShape, { meteredBudget: 5, freeProbesAvailable: 3 }).action,
    ACTION.PROBE_METERED
  );
});

test("the heuristic holds when the budget is gone", () => {
  const field = {
    state: "declined",
    callWouldHelp: true,
    contenders: [contender("A", 30, { freeRemaining: 0 })],
    overlappingPairs: [{ a: "A", b: "B", widerIs: "A" }],
  };
  assert.equal(heuristicDecider(field, { meteredBudget: 0 }).action, ACTION.NOTHING);
});

test("the heuristic pays for the other member of a pair when the wider one has nothing left", () => {
  const field = {
    state: "declined",
    callWouldHelp: true,
    contenders: [
      contender("A", 30, { freeRemaining: 0, meteredRemaining: 0 }),
      contender("B", 20, { freeRemaining: 0, meteredRemaining: 2 }),
    ],
    overlappingPairs: [{ a: "A", b: "B", widerIs: "A" }],
  };
  assert.deepEqual(
    [heuristicDecider(field, { meteredBudget: 5 }).action, heuristicDecider(field, { meteredBudget: 5 }).target],
    [ACTION.PROBE_METERED, "B"]
  );
});

test("an unmeasured contender is looked at even though the field is convergent", () => {
  // ⚠️ The donor held still here: one measured route leads, the other is unknown, `rank`
  // excludes the unknown from choosing a leader, so there is a leader and no overlap. Holding
  // leaves the second route unexamined for good on the strength of knowing nothing about it.
  const field = {
    state: "convergent",
    callWouldHelp: false,
    leader: "A",
    contenders: [contender("A", 5, { freeRemaining: 2 }), contender("B", Infinity, { unknown: true, freeRemaining: 2 })],
    overlappingPairs: [],
  };
  const d = heuristicDecider(field, { meteredBudget: 10 });
  assert.deepEqual([d.action, d.target], [ACTION.PROBE_FREE, "B"]);
});

test("a measured route in no overlapping pair is never probed, however wide it is", () => {
  // A and B overlap; C is wide but separated from both. Spend on C buys nothing.
  const field = {
    state: "declined",
    callWouldHelp: true,
    contenders: [
      contender("C", 400, { freeRemaining: 5 }),
      contender("A", 30, { freeRemaining: 0, meteredRemaining: 0 }),
      contender("B", 20, { freeRemaining: 0, meteredRemaining: 0 }),
    ],
    overlappingPairs: [{ a: "A", b: "B", widerIs: "A" }],
  };
  assert.equal(heuristicDecider(field, { meteredBudget: 5 }).action, ACTION.NOTHING);
});

// --- the model decider ------------------------------------------------------------

const murky = () => ({
  state: "declined",
  dimension: "time",
  leader: null,
  callWouldHelp: true,
  contenders: [contender("route-1", 30, { freeRemaining: 2 }), contender("route-2", 20, { freeRemaining: 2 })],
  overlappingPairs: [{ a: "route-1", b: "route-2", widerIs: "route-1" }],
});

test("a model failure degrades to the heuristic and says so", async () => {
  const decider = modelDecider(async () => {
    throw new Error("model offline");
  });
  const d = await decider(murky(), { meteredBudget: 5 });
  // ⚠️ The heuristic's action, not NOTHING: a dead model must not freeze the journey.
  assert.deepEqual([d.action, d.target], [ACTION.PROBE_FREE, "route-1"]);
  assert.match(d.why, /model failed \(model offline\)/);
});

test("an unreadable model answer falls back to the heuristic, not to holding still", async () => {
  const decider = modelDecider(async () => "I think the first route looks promising because");
  const d = await decider(murky(), { meteredBudget: 5 });
  assert.deepEqual([d.action, d.target], [ACTION.PROBE_FREE, "route-1"]);
  assert.match(d.why, /unreadable/);
});

test("a model naming a route that is not in the field falls back to the heuristic", async () => {
  const decider = modelDecider(async () => "PROBE_METERED route-99");
  const d = await decider(murky(), { meteredBudget: 5 });
  assert.deepEqual([d.action, d.target], [ACTION.PROBE_FREE, "route-1"]);
  assert.match(d.why, /not in the field/);
});

test("a readable model answer passes through as a verb and an id, and nothing else", async () => {
  const decider = modelDecider(async () => "PROBE_FREE route-2\nand set its time to 5 minutes");
  const d = await decider(murky(), { meteredBudget: 5 });
  assert.deepEqual(Object.keys(d).sort(), ["action", "target", "why"]);
  assert.deepEqual([d.action, d.target], [ACTION.PROBE_FREE, "route-2"]);
  assert.equal((await modelDecider(async () => "NOTHING")(murky(), {})).action, ACTION.NOTHING);
});

test("the prompt is a structured field, not raw provider output", () => {
  const field = murky();
  field.contenders[1] = contender("route-2", Infinity, { unknown: true, ageMs: 9000, label: "via Gweru" });
  const p = buildDecisionPrompt(field, { meteredBudget: 4 });
  assert.match(p, /WHERE TO SPEND THE NEXT CALL/);
  assert.match(p, /width=30\.0 time/);
  assert.match(p, /route-2 \(via Gweru\): width=UNKNOWN/);
  assert.match(p, /route-1 <-> route-2/);
  assert.match(p, /Doing nothing is a valid/);
  assert.match(p, /Metered budget remaining: 4/);
});

// --- construction and the clock rule ----------------------------------------------

test("an orchestrator, a survey and a tick all require a moment", async () => {
  assert.throws(() => new Orchestrator("a", "z"), /`at` is required/);
  const { orch } = settled();
  assert.throws(() => orch.survey("time"), /`now` is required/);
  await assert.rejects(orch.tick(), /`now` is required/);
  await assert.rejects(orch.tick(null), /`now` is required/);
  await assert.rejects(orch.act({ action: ACTION.NOTHING }, {}), /`now` is required/);
  // ⚠️ And a rejected tick does not poison the ones after it.
  assert.equal((await orch.tick(at())).action, ACTION.NOTHING);
});

test("a route needs at least two places", () => {
  const { orch } = settled();
  assert.throws(() => orch.addRoute(["a"]), /at least two/);
});

test("beta is one number for every dimension, or one per dimension", () => {
  const { orch } = settled({ beta: 2.0 });
  assert.equal(orch.betaFor("weather"), 2.0);
  const perDimension = new Orchestrator("a", "z", { at: at() });
  assert.equal(perDimension.betaFor("time"), DEFAULT_BETA.time);
  assert.equal(perDimension.betaFor("weather"), DEFAULT_BETA.weather);
  const partial = new Orchestrator("a", "z", { at: at(), beta: { time: 3 } });
  assert.equal(partial.betaFor("time"), 3);
  assert.equal(partial.betaFor("price"), DEFAULT_BETA.price);
});

// --- nothing, when nothing helps --------------------------------------------------

test("a settled field is held still on, and costs nothing", async () => {
  const { registry, calls } = counting([
    ["free", TIER.FREE, timeAnswer(10, 11)],
    ["paid", TIER.METERED, timeAnswer(10, 11)],
  ]);
  const { orch } = settled({ registry, meteredBudget: 5 });

  const field = orch.survey("time", at());
  assert.equal(field.state, "convergent");
  assert.equal(field.callWouldHelp, false);

  for (let k = 0; k < 3; k += 1) {
    const e = await orch.tick(at(T0 + k * 1000));
    assert.equal(e.action, ACTION.NOTHING);
    assert.deepEqual(e.result, { ok: true, did: "nothing" });
  }
  assert.equal(orch.meteredBudget, 5);
  assert.deepEqual(calls, { free: 0, paid: 0 });
  assert.equal(orch.txClock.lambda, 0);
  assert.equal(orch.responsiveness().restraint, 1);
});

// --- the bound on a decider -------------------------------------------------------

test("a decider cannot narrow a cell by saying so", async () => {
  const { orch, fast, slow } = settled();
  orch.survey("time", at());
  const before = orch.routes().map((r) => r.cell.describe());
  assert.deepEqual(before, [
    "a - b - z: 20-22min, price ?, wx ?",
    "a - c - z: 600-602min, price ?, wx ?",
  ]);

  // Everything a decider might try to smuggle through a decision object.
  const attempts = [
    { action: "set_cell", target: slow.id, time: [1, 2], why: "trust me" },
    { action: ACTION.NOTHING, cell: mins(1, 2), time: mins(1, 2), leader: slow.id },
    { action: ACTION.PROBE_FREE, target: slow.id, timeCell: mins(1, 2), result: { timeCell: mins(1, 2) } },
    "PROBE_FREE route-2",
    null,
    { action: ACTION.KILL_ROUTE },
  ];
  for (const attempt of attempts) {
    orch.decider = () => attempt;
    await orch.tick(at());
  }

  assert.deepEqual(orch.routes().map((r) => r.cell.describe()), before);
  assert.equal(orch.survey("time", at()).leader, fast.id);
  assert.equal(orch.trace[0].action, ACTION.NOTHING);
  assert.match(orch.trace[0].why, /no recognisable decision \(set_cell\)/);
  assert.match(orch.trace[5].why, /named no route/);
});

test("a decider that throws costs a tick and not the journey", async () => {
  const { orch } = settled();
  orch.decider = () => {
    throw new Error("boom");
  };
  const e = await orch.tick(at());
  assert.equal(e.action, ACTION.NOTHING);
  assert.match(e.why, /decider threw \(boom\)/);
  assert.equal(orch.routes().length, 2);
});

test("a route that has lost can be dropped", async () => {
  const { orch, fast, slow } = settled();
  assert.equal(orch.canKill(slow), true);
  const res = await orch.act({ action: ACTION.KILL_ROUTE, target: slow.id, why: "out" }, { dimension: "time" }, at());
  assert.deepEqual(res, { ok: true, did: "killed", route: slow.label });
  assert.deepEqual(orch.routes(), [fast]);
  assert.deepEqual(orch.killed, [{ id: slow.id, label: slow.label, at: T0, why: "out" }]);
});

test("the leader cannot be killed, so a kill cannot choose the answer", async () => {
  // ⚠️ The donor honoured this. Killing the leader makes the field "converge" on the loser.
  const { orch, fast } = settled();
  orch.decider = modelDecider(async () => `KILL ${fast.id}`);
  const e = await orch.tick(at());
  assert.equal(e.action, ACTION.KILL_ROUTE);
  assert.equal(e.result.ok, false);
  assert.match(e.result.did, /refused/);
  assert.equal(orch.routes().length, 2);
  assert.equal(orch.survey("time", at()).leader, fast.id);
  assert.deepEqual(orch.killed, []);
});

test("a route overlapping the best cannot be killed, and neither can an unmeasured one", () => {
  const { orch, fast, slow } = settled();
  const close = orch.addRoute(["a", "d", "z"]);
  setLegs(close, 10.5, 12);
  const unseen = orch.addRoute(["a", "e", "z"]);

  assert.equal(orch.canKill(fast), false, "the best candidate");
  assert.equal(orch.canKill(close), false, "not separated from the best");
  // ⚠️ Dropping a route nobody has looked at is deciding on the strength of knowing nothing.
  assert.ok(isUnknown(unseen.cell.time));
  assert.equal(orch.canKill(unseen), false, "unmeasured");
  assert.equal(orch.canKill(slow), true);
});

test("killing a route that is not there is refused, not thrown", async () => {
  const { orch } = settled();
  const res = await orch.act({ action: ACTION.KILL_ROUTE, target: "route-99" }, {}, at());
  assert.deepEqual(res, { ok: false, did: "no such route" });
});

// --- the budget -------------------------------------------------------------------

test("metered spend never exceeds the budget, however often a decider asks", async () => {
  const { registry, calls } = counting([["paid", TIER.METERED, timeAnswer(40, 60)]]);
  const orch = new Orchestrator("a", "z", { at: at(), registry, meteredBudget: 2 });
  const route = orch.addRoute(["a", "b", "z"]);
  orch.decider = () => ({ action: ACTION.PROBE_METERED, target: route.id, why: "greedy" });

  const entries = [];
  // Spaced past the refresh window, so there is always something left to ask.
  for (let k = 0; k < 6; k += 1) entries.push(await orch.tick(at(T0 + k * STALE_MS)));

  assert.equal(calls.paid, 2);
  assert.equal(orch.meteredBudget, 0);
  assert.equal(orch.txClock.lambda, 2);
  assert.equal(orch.spend().tier1, 2);
  assert.deepEqual(entries.slice(2).map((e) => e.result), Array(4).fill({ ok: false, did: "budget exhausted" }));
  assert.deepEqual(entries.map((e) => e.meteredBudget), [1, 0, 0, 0, 0, 0]);
});

test("the heuristic never overspends on a field that will not separate", async () => {
  // Two routes whose probes keep answering with overlapping bands: nothing ever settles.
  const { registry, calls } = counting([
    ["free", TIER.FREE, timeAnswer(30, 70)],
    ["paid", TIER.METERED, timeAnswer(40, 60)],
  ]);
  const orch = new Orchestrator("a", "z", { at: at(), registry, meteredBudget: 3 });
  orch.addRoute(["a", "b", "z"]);
  orch.addRoute(["a", "c", "z"]);

  for (let k = 0; k < 40; k += 1) {
    await orch.tick(at(T0 + k * 30_000));
    assert.ok(orch.meteredBudget >= 0);
  }
  assert.ok(calls.paid <= 3, `${calls.paid} metered calls on a budget of 3`);
  assert.equal(orch.meteredBudget, 3 - calls.paid);
  assert.equal(orch.txClock.lambda, calls.paid);
});

test("a metered call that was never made is never charged", async () => {
  const { registry, calls } = counting([["paid", TIER.METERED, timeAnswer(40, 60)]]);
  const orch = new Orchestrator("a", "z", { at: at(), registry, meteredBudget: 5 });
  const route = orch.addRoute(["a", "z"]);
  orch.decider = () => ({ action: ACTION.PROBE_METERED, target: route.id, why: "again" });

  await orch.tick(at(T0));
  assert.equal(orch.meteredBudget, 4);

  // Same leg, same probe, a second later: nothing new to ask, so nothing is called or charged.
  const again = await orch.tick(at(T0 + 1000));
  assert.deepEqual(again.result, { ok: false, did: "tier-1 exhausted", tier: 1 });
  assert.equal(orch.meteredBudget, 4);
  assert.equal(calls.paid, 1);

  // Nor for a route that does not exist, or a tree with no registry.
  orch.decider = () => ({ action: ACTION.PROBE_METERED, target: "route-99", why: "?" });
  assert.equal((await orch.tick(at(T0 + 2000))).result.did, "no such route");
  orch.registry = null;
  orch.decider = () => ({ action: ACTION.PROBE_METERED, target: route.id, why: "?" });
  assert.equal((await orch.tick(at(T0 + 3000))).result.did, "no registry");
  assert.equal(orch.meteredBudget, 4);
  assert.equal(orch.txClock.lambda, 1);
});

// --- probes -----------------------------------------------------------------------

test("a failed probe narrows nothing and is not retried every tick", async () => {
  const { registry, calls } = counting([
    ["silent", TIER.FREE, null],
    [
      "broken",
      TIER.FREE,
      () => {
        throw new Error("timeout");
      },
    ],
  ]);
  const orch = new Orchestrator("a", "z", { at: at(), registry, meteredBudget: 0 });
  const route = orch.addRoute(["a", "z"]);

  const first = await orch.tick(at(T0));
  const second = await orch.tick(at(T0 + 1000));
  assert.deepEqual([first.action, first.result.ok, first.result.did], [ACTION.PROBE_FREE, false, "probe:silent"]);
  assert.equal(first.result.reason, "no result");
  assert.deepEqual([second.result.ok, second.result.did], [false, "probe:broken"]);
  assert.match(second.result.reason, /timeout/);

  // ⚠️ Nothing was learned, so nothing narrowed: the claim is exactly as wide as it was.
  assert.ok(isUnknown(route.cell.time));
  assert.ok(isUnknown(legsOf(route)[0].cell.time));
  assert.equal(orch.spend().total, 0);

  // ⚠️ And both are remembered as asked. The donor read "used" off the evidence list, which a
  // failed probe never reaches, so it retried a dead provider for ever.
  for (let k = 2; k < 8; k += 1) {
    const e = await orch.tick(at(T0 + k * 1000));
    assert.equal(e.action, ACTION.NOTHING);
  }
  assert.deepEqual(calls, { silent: 1, broken: 1 });
});

test("an attempt becomes worth repeating once it is stale", async () => {
  const { registry, calls } = counting([["free", TIER.FREE, null]]);
  const orch = new Orchestrator("a", "z", { at: at(), registry, meteredBudget: 0 });
  orch.addRoute(["a", "z"]);

  await orch.tick(at(T0));
  assert.equal(orch.survey("time", at(T0 + 1000)).contenders[0].freeRemaining, 0);
  assert.equal(orch.survey("time", at(T0 + STALE_MS)).contenders[0].freeRemaining, 1);
  await orch.tick(at(T0 + STALE_MS));
  assert.equal(calls.free, 2);
});

test("the field reports what the whole route has spent, not what its own cell has", async () => {
  // ⚠️ Departure 2. Probes observe on legs, so a route cell's own evidence is always empty and
  // the donor's decider could never see that anything had been asked.
  const { registry } = counting([
    ["free", TIER.FREE, timeAnswer(30, 50)],
    ["paid", TIER.METERED, timeAnswer(35, 45)],
  ]);
  const orch = new Orchestrator("a", "z", { at: at(), registry, meteredBudget: 5 });
  const route = orch.addRoute(["a", "b", "z"]);

  const before = orch.survey("time", at()).contenders[0];
  assert.deepEqual([before.spend.total, before.freeRemaining, before.meteredRemaining], [0, 2, 2]);

  await orch.probe(route.id, TIER.FREE, at(), "time");
  await orch.probe(route.id, TIER.METERED, at(), "time");

  const after = orch.survey("time", at()).contenders[0];
  assert.deepEqual(after.spend, { tier0: 1, tier1: 1, total: 2 });
  assert.deepEqual([after.freeRemaining, after.meteredRemaining], [1, 1]);
  assert.equal(route.cell.spend().total, 0, "the route cell's own evidence stays empty");
  // ⚠️ And each answer is counted once, by the tree as well. `Agent.spend` reported four here
  // while it summed the probe's copy and the leg's; it counts an answer by identity now, so
  // the tree, the survey and the orchestrator give one figure.
  assert.deepEqual(route.spend(), { tier0: 1, tier1: 1, total: 2 });
  assert.deepEqual(orch.spend(), { tier0: 1, tier1: 1, total: 2 });
});

test("a killed route still cost what it cost", async () => {
  const { registry } = counting([["free", TIER.FREE, timeAnswer(300, 301)]]);
  const { orch, slow } = settled({ registry });
  await orch.probe(slow.id, TIER.FREE, at(), "time");
  assert.equal(orch.spend().total, 1);
  await orch.act({ action: ACTION.KILL_ROUTE, target: slow.id }, { dimension: "time" }, at());
  assert.equal(orch.routes().length, 1);
  assert.equal(orch.spend().total, 1);
});

test("a probe goes to the widest leg that still has something to ask", async () => {
  const asked = [];
  const registry = new ProbeRegistry().register("free", TIER.FREE, async (ctx) => {
    asked.push(`${ctx.leg.fromId}-${ctx.leg.toId}`);
    return { timeCell: mins(20, 30), priceCell: null, stamp: ctx.now };
  });
  const orch = new Orchestrator("a", "z", { at: at(), registry });
  const route = orch.addRoute(["a", "b", "c", "z"], [{ km: 1 }, { km: 2 }, { km: 3 }]);
  const [ab, bc] = legsOf(route);
  ab.cell.time = mins(10, 12);
  bc.cell.time = mins(10, 40);
  // c-z is unknown, so it is the widest; then b-c; then a-b.
  for (let k = 0; k < 3; k += 1) await orch.probe(route.id, TIER.FREE, at(), "time");
  assert.deepEqual(asked, ["c-z", "b-c", "a-b"]);
  assert.deepEqual(await orch.probe(route.id, TIER.FREE, at(), "time"), {
    ok: false,
    did: "tier-0 exhausted",
    tier: 0,
  });
});

test("a provider is handed the leg it is being asked about", async () => {
  const seen = [];
  const registry = new ProbeRegistry().register("free", TIER.FREE, async (ctx) => {
    seen.push(ctx);
    return null;
  });
  const orch = new Orchestrator("a", "z", { at: at(), registry });
  const route = orch.addRoute(["a", "z"], [{ minutes: 42 }]);
  const now = at(T0 + 5);
  await orch.probe(route.id, TIER.FREE, now, "price");
  assert.equal(seen[0].now, now);
  assert.equal(seen[0].dimension, "price");
  assert.deepEqual(seen[0].leg, { fromId: "a", toId: "z", hop: { minutes: 42 } });
  assert.deepEqual(seen[0].route, { path: ["a", "z"] });
});

// --- a whole run ------------------------------------------------------------------

const COORD = Object.freeze({
  harare: { latitude: -17.8252, longitude: 31.0335 },
  kadoma: { latitude: -18.3333, longitude: 29.9153 },
  gweru: { latitude: -19.4500, longitude: 29.8167 },
  masvingo: { latitude: -20.0637, longitude: 30.8277 },
  bulawayo: { latitude: -20.1325, longitude: 28.6265 },
});

/** Free probes that read the leg they are asked about, plus one metered board. */
function haulRegistry() {
  return new ProbeRegistry()
    .register("geometry", TIER.FREE, (ctx) =>
      geometryProbe(COORD[ctx.leg.fromId], COORD[ctx.leg.toId], { fastKmh: 90, slowKmh: 35 })(ctx)
    )
    .register("schedule", TIER.FREE, (ctx) => scheduleProbe(ctx.leg.hop)(ctx))
    .register("live", TIER.METERED, async (ctx) => {
      const minutes = ctx.leg.hop?.minutes;
      if (!Number.isFinite(minutes)) return null;
      return {
        timeCell: fromFloor(minutes + 4, 2, MINUTES),
        priceCell: fromFloor(39, 3, UNIT.MONEY),
        stamp: stamp(ctx.now.tMs, 60_000),
      };
    });
}

function haul() {
  const orch = new Orchestrator("harare", "bulawayo", {
    at: at(),
    registry: haulRegistry(),
    meteredBudget: 3,
  });
  orch.addRoute(["harare", "kadoma", "gweru", "bulawayo"], [{ minutes: 110 }, { minutes: 95 }, { minutes: 130 }]);
  orch.addRoute(["harare", "masvingo", "bulawayo"], [{ minutes: 220 }, { minutes: 210 }]);
  return orch;
}

test("a full run acts, respects its budget, and can account for itself", async () => {
  const orch = haul();
  assert.equal(orch.routes().length, 2);

  const entries = [];
  for (let k = 0; k < 16; k += 1) entries.push(await orch.tick(at(T0 + k * 30_000)));

  assert.equal(orch.trace.length, 16);
  assert.ok(entries.some((e) => e.action !== ACTION.NOTHING));
  assert.ok(orch.meteredBudget >= 0);
  assert.ok(orch.spend().total > 0);
  assert.ok(entries.every((e) => typeof e.why === "string" && e.why.length > 0));

  const resp = orch.responsiveness();
  assert.equal(resp.ticks, 16);
  for (const k of ["precision", "restraint", "spendRate"]) {
    assert.ok(resp[k] >= 0 && resp[k] <= 1, `${k} = ${resp[k]}`);
  }
  // ⭐ The heuristic only ever acts where a call could change something.
  assert.equal(resp.precision, 1);
  assert.match(orch.render(), /route harare - kadoma - gweru - bulawayo/);

  // Both routes ended up measured, from evidence and not from anybody's say-so.
  for (const r of orch.routes()) assert.ok(!isUnknown(r.cell.time), r.label);
});

test("the same evidence and the same moments give the same trace and the same tree", async () => {
  // ⭐ The property the clock-free port buys. Nothing below `tick(now)` reads a clock.
  const run = async () => {
    const orch = haul();
    for (let k = 0; k < 16; k += 1) await orch.tick(at(T0 + k * 30_000));
    await orch.tick(at(T0 + STALE_MS), "price");
    return orch;
  };
  const a = await run();
  const b = await run();
  assert.deepEqual(a.trace, b.trace);
  assert.equal(a.render(), b.render());
  assert.deepEqual(a.responsiveness(), b.responsiveness());
  // And the trace is plain data: it survives a round trip through JSON unchanged.
  assert.deepEqual(JSON.parse(JSON.stringify(a.trace)), a.trace);
});

test("overlapping ticks are run in the order they were asked for", async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  let first = true;
  const registry = new ProbeRegistry().register("free", TIER.FREE, async (ctx) => {
    // The first call is slow; without a queue the second tick would finish before it.
    if (first) {
      first = false;
      await gate;
    }
    return { timeCell: mins(30, 50), priceCell: null, stamp: ctx.now };
  });
  const orch = new Orchestrator("a", "z", { at: at(), registry });
  orch.addRoute(["a", "b", "z"]);

  const one = orch.tick(at(T0));
  const two = orch.tick(at(T0 + 1000));
  release();
  await Promise.all([one, two]);
  assert.deepEqual(orch.trace.map((e) => e.at), [T0, T0 + 1000]);
});

test("responsiveness is read off one trace", () => {
  const { orch } = settled();
  const tick = (action, overlapping, unmeasured = 0) => ({ action, overlapping, unmeasured });
  orch.trace = [
    tick(ACTION.PROBE_FREE, 1), // acted with something to learn
    tick(ACTION.PROBE_METERED, 0), // acted on a settled field: wasted
    tick(ACTION.PROBE_FREE, 0, 1), // acted on an unmeasured contender: not wasted
    tick(ACTION.NOTHING, 0), // held on a settled field
    tick(ACTION.NOTHING, 2), // held while cells overlapped
  ];
  const r = orch.responsiveness();
  assert.deepEqual(
    [r.ticks, r.acted, r.heldStill, r.precision, r.restraint, r.spendRate],
    [5, 3, 2, 2 / 3, 1 / 2, 3 / 5]
  );
  orch.trace = [];
  assert.deepEqual(
    [orch.responsiveness().precision, orch.responsiveness().restraint, orch.responsiveness().spendRate],
    [1, 1, 0]
  );
});

// --- persistence: the property the tree exists for --------------------------------

/**
 * What a caller does on arriving somewhere new: swap in the probes for this place, and add the
 * hypotheses it offers that are not already held.
 */
function arrive(orch, currentId, targetId, hops) {
  orch.registry = haulRegistry();
  let spawned = 0;
  for (const h of hops) {
    const path = h.arriveId === targetId ? [currentId, targetId] : [currentId, h.arriveId, targetId];
    if (!orch.findPath(path)) {
      orch.addRoute(path, [h, null]);
      spawned += 1;
    }
  }
  return spawned;
}

const hop = (arriveId, minutes) => ({ arriveId, minutes });

const evidenceHeld = (orch) =>
  orch
    .routes()
    .flatMap(legsOf)
    .reduce((n, l) => n + l.cell.evidence.length, 0);

test("evidence survives a move from one place to the next", async () => {
  const orch = new Orchestrator("harare", "bulawayo", { at: at(), meteredBudget: 6 });

  // At Harare: two onward options.
  assert.equal(arrive(orch, "harare", "bulawayo", [hop("kadoma", 110), hop("masvingo", 220)]), 2);
  await orch.tick(at(T0));
  await orch.tick(at(T0 + 30_000));

  const spendAtHarare = orch.spend().total;
  const evidenceAtHarare = evidenceHeld(orch);
  assert.ok(evidenceAtHarare > 0, "evidence was gathered at Harare");

  // ⭐ The traveller moves. A stateless recompute throws everything above away here.
  assert.equal(arrive(orch, "kadoma", "bulawayo", [hop("gweru", 95)]), 1);
  assert.equal(orch.routes().length, 3, "the population grew rather than reset");
  assert.ok(evidenceHeld(orch) >= evidenceAtHarare, "evidence survives the move");
  assert.ok(orch.spend().total >= spendAtHarare, "spend is not reset by moving");

  // Arriving again at a place already held respawns nothing.
  assert.equal(arrive(orch, "kadoma", "bulawayo", [hop("gweru", 95)]), 0);

  await orch.tick(at(T0 + 60_000));
  assert.equal(arrive(orch, "gweru", "bulawayo", [hop("bulawayo", 130)]), 1);
  assert.equal(orch.routes().length, 4, "still cumulative");

  assert.ok(orch.trace.length >= 3, "the trace spans the journey, not one station");
  assert.ok(orch.trace.every((t) => typeof t.why === "string" && t.why.length));
});

test("a cell narrowed at one place is still narrow at the next", () => {
  const orch = new Orchestrator("a", "z", { at: at(), beta: 5.0 });
  const r = orch.addRoute(["a", "b", "z"]);
  const [first, second] = legsOf(r);
  first.cell.time = mins(40, 50);
  second.cell.time = mins(60, 70);
  r.recompose();
  assert.equal(width(r.cell.time), 20);

  // Move: a new hypothesis is added alongside, and the survey recomposes everything.
  orch.addRoute(["b", "c", "z"]);
  orch.survey("time", at());
  assert.equal(width(r.cell.time), 20);
  assert.ok(!isUnknown(r.cell.time));
});
