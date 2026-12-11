/**
 * `executor.js` — the contract a grammar meets and the guarantees a page relies on.
 *
 * ⚠️ The failure modes these cases are chosen for:
 *
 * - **A script that did not parse being run in part.** Any error diagnostic must stop the run
 *   before `execute` is called.
 * - **A grammar taking the page down.** A parser that throws, an interpreter that throws, and a
 *   step outside the closed status set must each come back in the ordinary result shape.
 * - **State from a failed run leaking into the next.** A grammar that threw part-way has a
 *   state nobody can vouch for; the caller must get back what it passed in.
 * - **A provider failure with no shape.** Not wired, threw, answered nonsense, refused with a
 *   gate: four cases, one shape, and the gate's name intact.
 * - **A second grammar needing a change here.** It must be registrable and runnable with
 *   nothing but `register`.
 *
 * The grammars below are stubs written for these tests; CyneScript itself is exercised in
 * `cynes/*.test.mjs`.
 *
 * Run: `node --test web/src/lib/script/executor.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  STATUS,
  DEFAULT_LIMITS,
  Executor,
  createState,
  step,
  ask,
  describeRefusal,
  normaliseStep,
} from "./executor.js";
import { sandboxExecutor } from "./registry.js";

/** A one-verb grammar: each non-empty line is echoed as an `ok` step. */
const echo = {
  id: "echo",
  label: "Echo",
  extensions: [".echo"],
  parse(source) {
    const lines = source.split("\n");
    const diagnostics = [];
    lines.forEach((text, i) => {
      if (text.includes("!")) {
        diagnostics.push({ severity: "error", message: "no shouting", line: i + 1, column: text.indexOf("!") + 1, length: 1 });
      }
      if (text.includes("?")) {
        diagnostics.push({ severity: "warning", message: "a question", line: i + 1, column: 1, length: 1 });
      }
    });
    return { program: { lines }, diagnostics };
  },
  async execute(program, { state }) {
    const steps = [];
    program.lines.forEach((text, i) => {
      if (!text.trim()) return;
      state.variables.count = (state.variables.count ?? 0) + 1;
      steps.push(step(i + 1, "echo", STATUS.OK, text));
    });
    return { steps, state };
  },
};

test("a fresh state knows nothing about the world", () => {
  const s = createState();
  assert.equal(s.position, null);
  assert.equal(s.overhead, null);
  assert.equal(s.weather, null);
  assert.equal(s.currentTrack, null);
  assert.deepEqual(s.tracks, {});
  assert.deepEqual(s.asked, { position: null, satellites: null, weather: null });
  // Two calls share nothing.
  createState().variables.x = 1;
  assert.deepEqual(createState().variables, {});
});

test("a step has the agreed fields, and data only when given", () => {
  assert.deepEqual(step(3, "log", STATUS.OK, "hi"), { line: 3, verb: "log", status: "ok", summary: "hi", detail: "" });
  assert.deepEqual(step(3, "log", STATUS.OK, "hi", "more", { a: 1 }).data, { a: 1 });
});

test("the bounds exist and are finite", () => {
  assert.ok(Number.isInteger(DEFAULT_LIMITS.maxSteps) && DEFAULT_LIMITS.maxSteps > 0);
  assert.ok(Number.isInteger(DEFAULT_LIMITS.maxIterations) && DEFAULT_LIMITS.maxIterations > 0);
});

test("register refuses a malformed grammar and a duplicate id", () => {
  const ex = new Executor();
  for (const bad of [null, {}, { id: "x" }, { id: "x", label: "X", parse() {} }, { id: "", label: "X", parse() {}, execute() {} }]) {
    assert.throws(() => ex.register(bad));
  }
  ex.register(echo);
  assert.throws(() => ex.register({ ...echo }), /already registered/);
});

test("a second grammar is a registration: listed, and runnable, with no other change", async () => {
  const ex = sandboxExecutor();
  assert.deepEqual(ex.list().map((g) => g.id), ["cynes", "dendra"]);
  ex.register(echo);
  assert.deepEqual(ex.list(), [
    { id: "cynes", label: "CyneScript", extensions: [".cynes"] },
    { id: "dendra", label: "Dendra", extensions: [".dra"] },
    { id: "echo", label: "Echo", extensions: [".echo"] },
  ]);
  const r = await ex.run("one\ntwo", { grammar: "echo" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.steps.map((s) => s.summary), ["one", "two"]);
  // The first grammar is untouched by the second's arrival.
  assert.equal((await ex.run('log "still cynes"', { grammar: "cynes" })).steps[0].summary, "still cynes");
});

test("the registry hands out a fresh executor each time", () => {
  const a = sandboxExecutor();
  a.register(echo);
  assert.equal(sandboxExecutor().has("echo"), false);
});

test("an unknown grammar is reported in the ordinary shape", async () => {
  const r = await new Executor().register(echo).run("x", { grammar: "dendra" });
  assert.equal(r.ok, false);
  assert.equal(r.steps.length, 0);
  assert.match(r.diagnostics[0].message, /No grammar named "dendra".*Known: echo/);
});

test("an error diagnostic stops the run before anything executes", async () => {
  let executed = false;
  const guarded = { ...echo, id: "guarded", async execute(p, ctx) { executed = true; return echo.execute(p, ctx); } };
  const r = await new Executor().register(guarded).run("fine\nnot fine!", { grammar: "guarded" });
  assert.equal(r.ok, false);
  assert.equal(executed, false);
  assert.deepEqual(r.steps, []);
  assert.deepEqual(r.diagnostics.map((d) => [d.severity, d.line, d.column]), [["error", 2, 9]]);
});

test("a warning does not stop the run, and is still reported", async () => {
  const r = await new Executor().register(echo).run("really?", { grammar: "echo" });
  assert.equal(r.ok, true);
  assert.equal(r.steps.length, 1);
  assert.deepEqual(r.diagnostics.map((d) => d.severity), ["warning"]);
});

test("a parser that throws is contained", async () => {
  const broken = { ...echo, id: "broken", parse() { throw new Error("stack overflow"); } };
  const r = await new Executor().register(broken).run("x", { grammar: "broken" });
  assert.equal(r.ok, false);
  assert.match(r.diagnostics[0].message, /The parser failed: stack overflow/);
});

test("an interpreter that throws is contained, and the state is rolled back", async () => {
  const broken = {
    ...echo,
    id: "broken",
    async execute(p, { state }) {
      state.variables.half = "done";
      throw new Error("boom");
    },
  };
  const before = createState();
  before.variables.kept = 1;
  const r = await new Executor().register(broken).run("x", { grammar: "broken", state: before });
  assert.equal(r.ok, false);
  assert.deepEqual(r.steps.map((s) => [s.status, s.detail]), [["error", "boom"]]);
  // ⚠️ Not the half-executed state.
  assert.deepEqual(r.state.variables, { kept: 1 });
});

test("the caller's state is copied in, never mutated", async () => {
  const mine = createState();
  const r = await new Executor().register(echo).run("a\nb", { grammar: "echo", state: mine });
  assert.equal(mine.variables.count, undefined);
  assert.equal(r.state.variables.count, 2);
  const again = await new Executor().register(echo).run("c", { grammar: "echo", state: r.state });
  assert.equal(again.state.variables.count, 3);
  assert.equal(r.state.variables.count, 2);
});

test("a step outside the closed status set becomes an error naming the grammar", async () => {
  const rogue = {
    ...echo,
    id: "rogue",
    async execute(p, { state }) {
      return { steps: [{ line: 1, verb: "x", status: "probably", summary: "sure" }, { line: 2, status: "ok" }, null], state };
    },
  };
  const r = await new Executor().register(rogue).run("x", { grammar: "rogue" });
  assert.deepEqual(r.steps.map((s) => s.status), ["error", "error", "error"]);
  assert.match(r.steps[0].summary, /rogue grammar returned a step/);
});

test("normaliseStep keeps a good step and its data", () => {
  const good = step(4, "emit", STATUS.DECLINED, "no", "because", { reference: "notes/22" });
  assert.deepEqual(normaliseStep(good, "g"), good);
  for (const status of Object.values(STATUS)) {
    assert.equal(normaliseStep(step(1, "v", status, "s"), "g").status, status);
  }
});

test("limits are merged over the defaults", async () => {
  let seen = null;
  const probe = { ...echo, id: "probe", async execute(p, ctx) { seen = ctx.limits; return { steps: [], state: ctx.state }; } };
  await new Executor().register(probe).run("x", { grammar: "probe", limits: { maxSteps: 7 } });
  assert.deepEqual(seen, { maxSteps: 7, maxIterations: DEFAULT_LIMITS.maxIterations });
});

test("ask folds every way a provider can fail into one shape", async () => {
  assert.deepEqual(await ask({ a: async () => ({ ok: true, data: 5 }) }, "a"), { ok: true, data: 5 });
  assert.deepEqual(await ask({ a: async () => ({ ok: true }) }, "a"), { ok: true, data: null });

  const missing = await ask({}, "a");
  assert.deepEqual([missing.ok, missing.reason], [false, "no_provider"]);
  assert.deepEqual([(await ask(null, "a")).reason, (await ask({ a: 3 }, "a")).reason], ["no_provider", "no_provider"]);

  const threw = await ask({ a: async () => { throw new Error("ECONNRESET"); } }, "a");
  assert.deepEqual([threw.ok, threw.reason, threw.note], [false, "provider_failed", "ECONNRESET"]);

  for (const nonsense of [null, undefined, 3, "ok", {}, { ok: "yes" }]) {
    assert.equal((await ask({ a: async () => nonsense }, "a")).reason, "malformed_reply");
  }

  const gated = await ask({ a: async () => ({ ok: false, blockedBy: "no-session", reason: "unauthenticated", note: "Sign in." }) }, "a");
  assert.deepEqual(gated, { ok: false, blockedBy: "no-session", reason: "unauthenticated", note: "Sign in." });
});

test("ask hands the provider its arguments and context", async () => {
  let got = null;
  await ask({ a: async (args, ctx) => { got = [args, ctx]; return { ok: true }; } }, "a", { name: "haul" }, { now: 5 });
  assert.deepEqual(got, [{ name: "haul" }, { now: 5 }]);
});

test("a refusal is described by its gate when it has one, and never paraphrased", () => {
  assert.equal(describeRefusal({ blockedBy: "no-observations", reason: "not_implemented", note: "Submit a fix." }), "Gate: no-observations. Submit a fix.");
  assert.equal(describeRefusal({ blockedBy: null, reason: "no_provider", note: "" }), "Reason: no_provider.");
  assert.equal(describeRefusal({}), "");
});
