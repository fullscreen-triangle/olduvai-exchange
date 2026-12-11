/**
 * `tutorials.js` — every level runs end to end, and tells the truth in each of the three
 * situations a reader can be in.
 *
 * ⚠️ The failure modes these cases are chosen for:
 *
 * - **A tutorial that does not run.** None of the donor's five could be executed. Each level
 *   here must parse with no diagnostics at all and run with no step in status `error` — with
 *   every source answering, with a participant nobody has observed, and with nothing wired.
 * - **A tutorial that only works for a located reader.** Signed out, or with no fix recorded,
 *   the levels must degrade into `unknown` and `declined` steps, never into errors.
 * - **A level that hides the verb it cannot honour.** Level 3 must still say `triangulate` and
 *   level 5 must still say `resolve position` and `validate circular closure`, and each must
 *   come back declined.
 * - **A coordinate shipped in the bundle.** No tutorial source may contain a latitude or
 *   longitude; the only real place in any of them is the reader's own, from the ledger.
 *
 * Run: `node --test web/src/lib/script/tutorials.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { TUTORIALS, tutorialById } from "./tutorials.js";
import { sandboxExecutor } from "./registry.js";
import { STATUS } from "./executor.js";

const executor = sandboxExecutor();

const answering = (data) => async () => ({ ok: true, data });

/** Every source answers, for a participant with an observed position. */
const LOCATED = {
  position: answering({
    estimate: {
      at: { latitude: -17.8252, longitude: 31.0335 },
      sigma_m: 35,
      rests_on_observation: true,
      observation_count: 2,
      strongest_source: "instrument",
    },
  }),
  satellites: answering({
    detail: {
      kind: "overhead",
      min_elevation_deg: 10,
      passes: [
        { catalog_number: 100, elevation_deg: 22.5, azimuth_deg: 310, range_km: 1900, element_age_days: 1.5 },
        { catalog_number: 200, elevation_deg: 71.2, azimuth_deg: 45, range_km: 560, element_age_days: 0.5 },
      ],
    },
  }),
  weather: answering({
    cells: [{ latitude: -17.82, longitude: 31.03, temperature_c: 21.5, humidity_pct: 44, precipitation_mm: 0, wind_ms: 3.1 }],
    declaration: { centre: { latitude: -17.8252, longitude: 31.0335, sigma_m: 35 } },
  }),
};

/** Signed in, nothing observed: the engine answers with its prior, the feeds with their gate. */
const UNOBSERVED = {
  position: answering({
    estimate: { at: { latitude: -19.0154, longitude: 29.1549 }, sigma_m: 200_000, rests_on_observation: false, observation_count: 0 },
  }),
  satellites: answering({ detail: null }),
  weather: async () => ({ ok: false, blockedBy: "no-observations", note: "No position has been observed yet." }),
};

/** Signed out: every route names the session gate. */
const SIGNED_OUT = Object.fromEntries(
  ["position", "satellites", "weather"].map((name) => [
    name,
    async () => ({ ok: false, blockedBy: "no-session", reason: "unauthenticated" }),
  ])
);

const SITUATIONS = { LOCATED, UNOBSERVED, SIGNED_OUT, NOTHING_WIRED: {} };

async function runLevel(tutorial, providers) {
  const result = await executor.run(tutorial.source, { grammar: tutorial.grammar, providers });
  return result;
}

test("there are five levels, in order, each with a title and a two-sentence description", () => {
  assert.deepEqual(TUTORIALS.map((t) => t.level), [1, 2, 3, 4, 5]);
  assert.equal(new Set(TUTORIALS.map((t) => t.id)).size, 5);
  for (const t of TUTORIALS) {
    assert.ok(t.title.length > 0, t.id);
    assert.equal(t.grammar, "cynes");
    const sentences = t.description.split(/(?<=[.!?])\s+(?=[A-Z])/);
    assert.equal(sentences.length, 2, `${t.id}: ${JSON.stringify(sentences)}`);
    assert.equal(tutorialById(t.id), t);
  }
  assert.equal(tutorialById("level-9"), null);
});

test("every level's grammar is one the sandbox actually registers", () => {
  for (const t of TUTORIALS) assert.equal(executor.has(t.grammar), true, t.id);
});

test("no tutorial ships a coordinate", () => {
  for (const t of TUTORIALS) {
    assert.doesNotMatch(t.source, /degrees\s*\{/, `${t.id} uses a geographic track`);
    assert.doesNotMatch(t.source, /\b(lat|lon|latitude|longitude)\s*[:=]/i, t.id);
    assert.doesNotMatch(t.source, /48\.1351|11\.5656/, t.id);
  }
});

for (const tutorial of TUTORIALS) {
  for (const [situation, providers] of Object.entries(SITUATIONS)) {
    test(`level ${tutorial.level} runs with no error — ${situation.toLowerCase().replace("_", " ")}`, async () => {
      const r = await runLevel(tutorial, providers);
      // ⚠️ No diagnostics at all, warnings included: a tutorial is what a reader copies from.
      assert.deepEqual(r.diagnostics, []);
      assert.equal(r.ok, true);
      assert.ok(r.steps.length > 0);
      const errors = r.steps.filter((s) => s.status === STATUS.ERROR);
      assert.deepEqual(errors, [], JSON.stringify(errors.map((s) => [s.line, s.detail])));
      // And the run was not cut short by its bound.
      assert.ok(!r.steps.some((s) => s.verb === "run"));
    });
  }
}

const count = (r, status) => r.steps.filter((s) => s.status === status).length;
const verbs = (r, status) => r.steps.filter((s) => s.status === status).map((s) => s.verb);

test("level 1, located: everything is real", async () => {
  const r = await runLevel(TUTORIALS[0], LOCATED);
  assert.equal(count(r, STATUS.OK), r.steps.length);
  assert.ok(r.steps.some((s) => s.verb === "accuracy check" && s.data.passed === true));
  assert.ok(r.steps.some((s) => s.verb === "track show" && s.data.track.points.length === 5));
});

test("level 1, unobserved: the position lines decline and the track still draws", async () => {
  const r = await runLevel(TUTORIALS[0], UNOBSERVED);
  assert.equal(r.state.position, null);
  assert.deepEqual(verbs(r, STATUS.UNKNOWN), ["load position", "accuracy check"]);
  assert.deepEqual(verbs(r, STATUS.DECLINED), ["position show", "output", "if"]);
  assert.ok(r.steps.some((s) => s.verb === "track show" && s.status === STATUS.OK));
});

test("level 1, signed out: the gate is named", async () => {
  const r = await runLevel(TUTORIALS[0], SIGNED_OUT);
  assert.match(r.steps[0].detail, /Gate: no-session\./);
});

test("level 2 needs no provider at all, and separates the two tracks", async () => {
  const r = await runLevel(TUTORIALS[1], {});
  assert.equal(count(r, STATUS.OK), r.steps.length);
  const [haul, errand] = r.steps.filter((s) => s.verb === "entropy");
  assert.deepEqual(haul.data.regions, { driving: ["steady"] });
  assert.deepEqual(errand.data.regions, { driving: ["stopstart"] });
  assert.ok(errand.data.normalised.variability > haul.data.normalised.variability);
  assert.ok(r.steps.some((s) => s.summary === "the town run turned more, as you would expect"));
  for (const s of [haul, errand]) assert.match(s.detail, /carry no atmospheric meaning/);
});

test("level 3 shows what is overhead and keeps the triangulate line, declined", async () => {
  assert.match(TUTORIALS[2].source, /^triangulate with 4 satellites$/m);
  const r = await runLevel(TUTORIALS[2], LOCATED);
  assert.deepEqual(verbs(r, STATUS.DECLINED), ["triangulate"]);
  assert.equal(count(r, STATUS.UNKNOWN), 0);
  assert.ok(r.steps.some((s) => s.verb === "satellites show" && s.summary === "2 satellites above 10° now"));
  assert.ok(r.steps.some((s) => s.verb === "atmosphere" && s.data.source === "asserted"));
});

test("level 3, unobserved: nothing is drawn around the prior", async () => {
  const r = await runLevel(TUTORIALS[2], UNOBSERVED);
  assert.deepEqual(verbs(r, STATUS.UNKNOWN), ["load position", "satellites show", "atmosphere"]);
  assert.deepEqual(verbs(r, STATUS.DECLINED), ["output", "output", "triangulate", "position show"]);
  assert.doesNotMatch(JSON.stringify(r.steps), /-19\.0154|29\.1549/);
});

test("level 4 finds the three slow segments by walking the track", async () => {
  const r = await runLevel(TUTORIALS[3], {});
  assert.equal(count(r, STATUS.OK), r.steps.length);
  const crawled = r.steps.filter((s) => /crawled at/.test(s.summary)).map((s) => s.summary.match(/^segment (\d)/)[1]);
  assert.deepEqual(crawled, ["2", "3", "4"]);
  const loop = r.steps.find((s) => s.verb === "for");
  assert.match(loop.summary, /8 iterations/);
  assert.ok(r.steps.some((s) => s.verb === "output" && s.summary === "3"));
});

test("level 5 keeps every donor claim in the script and declines each one", async () => {
  const src = TUTORIALS[4].source;
  for (const line of [
    /^satellite constellation GPS count=32 altitude=20200 km$/m,
    /^measure vibrational at here store reading$/m,
    /^resolve position from state$/m,
    /^resolve position from S\(0\.4, 0\.5, 0\.6\)$/m,
    /^triangulate with 8 satellites$/m,
    /^validate circular closure rmse < 0\.5 m$/m,
    /^validate position against known$/m,
  ]) {
    assert.match(src, line);
  }
  const r = await runLevel(TUTORIALS[4], LOCATED);
  assert.deepEqual(verbs(r, STATUS.DECLINED), [
    "satellite constellation",
    "measure",
    "emit",
    "resolve position",
    "resolve position",
    "triangulate",
    "validate circular closure",
    "validate position",
  ]);
  for (const s of r.steps.filter((x) => x.status === STATUS.DECLINED && x.verb !== "emit")) {
    assert.match(s.detail, /Instead: /, s.verb);
    assert.match(s.data.reference, /notes\//, s.verb);
  }
  // It ends on what works: the estimate, and a check that can fail — and here does.
  const last = r.steps[r.steps.length - 1];
  assert.deepEqual([last.verb, last.status, last.data.passed], ["accuracy check", STATUS.OK, false]);
});
