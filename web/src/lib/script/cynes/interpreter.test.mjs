/**
 * `interpreter.js` — the behaviours that matter, and they are mostly the refusals.
 *
 * ⚠️ The failure modes these cases are chosen for:
 *
 * - **A position that appears from nowhere.** The donor interpreter started in Munich. Here a
 *   line that reads the position before one is loaded must decline and name the missing line —
 *   and must also decline *after* loading, when the ledger answered only with its prior.
 * - **The 200 km prior loaded as a position.** `rests_on_observation: false` is a valid 200
 *   response with a coordinate in it; treating it as a position is the easiest way to pass every
 *   test and be wrong.
 * - **A declined verb that fabricates anyway, or vanishes.** Each of the six must produce a
 *   step with status `declined`, a reason, a replacement and a reference — never an error,
 *   never nothing — and must leave no position behind.
 * - **A gate that loses its name.** A provider that answers `blockedBy` must surface exactly
 *   that key, with status `unknown`.
 * - **A unit mismatch that returns a number.** `12 m < 50` must be an error with a hint.
 * - **A loop that half-runs.** Past its bound it must not start.
 * - **"Not defined" read as zero.** A stationary track's variability and turning.
 *
 * Providers are stubs: this file makes no network call and reads no clock.
 *
 * Run: `node --test web/src/lib/script/cynes/interpreter.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { Executor, STATUS, createState } from "../executor.js";
import { cynes } from "./index.js";
import { DECLINES, UNIT_TABLE, formatNumber, formatValue } from "./interpreter.js";
import { UNITS } from "./lexer.js";

const executor = new Executor().register(cynes);

/** An observed estimate, as `GET /api/position` returns it. */
const OBSERVED = {
  estimate: {
    at: { latitude: -17.8252, longitude: 31.0335 },
    sigma_m: 12,
    rests_on_observation: true,
    observation_count: 3,
    strongest_source: "instrument",
  },
};

/** The uninformed prior: a 200 response that is not a position. */
const PRIOR = {
  estimate: {
    at: { latitude: -19.0154, longitude: 29.1549 },
    sigma_m: 200_000,
    rests_on_observation: false,
    observation_count: 0,
    strongest_source: null,
  },
};

const SKY = {
  source: "satellites",
  detail: {
    kind: "overhead",
    min_elevation_deg: 10,
    passes: [
      { catalog_number: 100, elevation_deg: 22.5, azimuth_deg: 310, range_km: 1900, element_age_days: 1.5 },
      { catalog_number: 200, elevation_deg: 71.25, azimuth_deg: 45, range_km: 560, element_age_days: 0.5 },
    ],
  },
};

const WEATHER = {
  cells: [
    { latitude: -17.75, longitude: 31.0, temperature_c: 30, humidity_pct: 10, precipitation_mm: 0, wind_ms: 9 },
    { latitude: -17.82, longitude: 31.03, temperature_c: 21.5, humidity_pct: 44, precipitation_mm: 0.2, wind_ms: 3.1 },
  ],
  declaration: { centre: { latitude: -17.8252, longitude: 31.0335, sigma_m: 12 } },
};

const answering = (data) => async () => ({ ok: true, data });

const ALL = {
  position: answering(OBSERVED),
  satellites: answering(SKY),
  weather: answering(WEATHER),
};

async function run(source, providers = {}, options = {}) {
  const result = await executor.run(source, { grammar: "cynes", providers, ...options });
  assert.deepEqual(result.diagnostics.filter((d) => d.severity === "error"), [], source);
  return result;
}

const statuses = (r) => r.steps.map((s) => s.status);
const only = (r) => {
  assert.equal(r.steps.length, 1, JSON.stringify(r.steps.map((s) => s.summary)));
  return r.steps[0];
};

const LANE = "track lane { 0: 0, 0  10: 30, 0  20: 30, 40 }\n";

// ---------------------------------------------------------------------------
// Position: null until loaded, and null after a prior
// ---------------------------------------------------------------------------

test("a run starts with no position, and nothing in the state resembles one", () => {
  const s = createState();
  assert.equal(s.position, null);
  assert.doesNotMatch(JSON.stringify(s), /48\.1351|11\.5656/);
});

test("reading the position before loading it declines and names the missing line", async () => {
  for (const line of ["position show", "output position.sigma", "x = position.latitude", "if position.sigma < 5 m do end"]) {
    const s = only(await run(line, ALL));
    assert.equal(s.status, STATUS.DECLINED, line);
    assert.match(s.detail, /load position from ledger/);
    assert.match(s.detail, /no default location/);
  }
});

test("loading an observed position makes it readable", async () => {
  const r = await run("load position from ledger\nposition show\noutput position.sigma\noutput position.observations", ALL);
  assert.deepEqual(statuses(r), ["ok", "ok", "ok", "ok"]);
  assert.match(r.steps[0].summary, /-17\.82520, 31\.03350 ± 12 m/);
  assert.equal(r.steps[2].summary, "12 m");
  assert.equal(r.steps[3].summary, "3");
  assert.deepEqual(r.state.position, {
    latitude: -17.8252,
    longitude: 31.0335,
    sigma_m: 12,
    observation_count: 3,
    strongest_source: "instrument",
  });
});

test("the uninformed prior is not loaded as a position", async () => {
  const r = await run("load position from ledger\nposition show\noutput position.latitude", { position: answering(PRIOR) });
  assert.deepEqual(statuses(r), ["unknown", "declined", "declined"]);
  assert.match(r.steps[0].summary, /Position not known \(200 km prior\)/);
  // ⚠️ The check that matters: a 200 with a coordinate in it left nothing behind.
  assert.equal(r.state.position, null);
  // And the later declines say the ledger *was* asked, which is a different remedy.
  assert.match(r.steps[1].detail, /was asked and holds no observed position/);
  assert.doesNotMatch(JSON.stringify(r.steps), /-19\.0154|29\.1549/);
});

test("an estimate with a missing or non-finite field is treated as unobserved", async () => {
  for (const estimate of [
    null,
    {},
    { ...OBSERVED.estimate, at: { latitude: null, longitude: 31 } },
    { ...OBSERVED.estimate, sigma_m: undefined },
    { ...OBSERVED.estimate, rests_on_observation: "true" },
  ]) {
    const r = await run("load position from ledger", { position: answering({ estimate }) });
    assert.equal(only(r).status, STATUS.UNKNOWN);
    assert.equal(r.state.position, null);
  }
});

test("a gate named by the position route reaches the step by name", async () => {
  const gated = async () => ({ ok: false, blockedBy: "no-session", reason: "unauthenticated", note: "Sign in first." });
  const r = await run("load position from ledger\nposition show", { position: gated });
  assert.deepEqual(statuses(r), ["unknown", "declined"]);
  assert.match(r.steps[0].detail, /Gate: no-session\./);
  assert.match(r.steps[0].detail, /Sign in first\./);
  assert.equal(r.state.position, null);
  assert.match(r.steps[1].detail, /did not answer/);
});

test("with no provider wired, loading is unknown — not an error and not a default", async () => {
  const r = await run("load position from ledger", {});
  assert.equal(only(r).status, STATUS.UNKNOWN);
  assert.match(r.steps[0].detail, /no_provider/);
});

test("a provider that throws is contained as unknown", async () => {
  const r = await run("load position from ledger", {
    position: async () => {
      throw new Error("socket hang up");
    },
  });
  assert.equal(only(r).status, STATUS.UNKNOWN);
  assert.match(r.steps[0].detail, /socket hang up/);
});

// ---------------------------------------------------------------------------
// accuracy check
// ---------------------------------------------------------------------------

test("accuracy check passes, fails, and converts the target's unit", async () => {
  const check = async (line) => (await run(`load position from ledger\n${line}`, ALL)).steps[1];
  const pass = await check("accuracy check target = 50 m");
  assert.equal(pass.status, STATUS.OK);
  assert.equal(pass.data.passed, true);
  const fail = await check("accuracy check target = 10 m");
  assert.equal(fail.status, STATUS.OK);
  assert.equal(fail.data.passed, false);
  assert.match(fail.summary, /Outside target/);
  // 12 m against 1200 cm is exactly on the boundary, and the boundary passes.
  assert.equal((await check("accuracy check target = 1200 cm")).data.passed, true);
  assert.equal((await check("accuracy check target = 0.011 km")).data.passed, false);
});

test("accuracy check with no position is unknown — neither a pass nor a fail", async () => {
  const s = only(await run("accuracy check target = 10 m", ALL));
  assert.equal(s.status, STATUS.UNKNOWN);
  assert.equal(s.data, undefined);
  assert.match(s.detail, /load position from ledger/);
});

test("accuracy check refuses a bare target, a non-length unit and a non-positive target", async () => {
  for (const line of ["accuracy check target = 10", "accuracy check target = 10 Hz", "accuracy check target = 0 m"]) {
    assert.equal(only(await run(line, ALL)).status, STATUS.ERROR, line);
  }
});

// ---------------------------------------------------------------------------
// The declined verbs
// ---------------------------------------------------------------------------

test("every decline entry states a reason, a replacement and a reference", () => {
  for (const [key, d] of Object.entries(DECLINES)) {
    for (const field of ["summary", "reason", "instead", "reference"]) {
      assert.ok(typeof d[field] === "string" && d[field].length > 10, `${key}.${field}`);
    }
  }
});

test("each donor claim runs and comes back declined, with its replacement", async () => {
  const cases = [
    ["resolve position from S(0.4, 0.5, 0.6)", "resolve", /lookup|table/i],
    ["validate circular closure rmse < 0.5 m", "circular_closure", /cannot fail/],
    ["validate position against known", "position_against_known", /ground truth/i],
    ["satellite constellation GPS count=32 altitude=20200 km", "constellation", /orbit/],
    ["triangulate with 8 satellites", "triangulate", /pseudoranges/],
    ["measure vibrational at here", "measure", /no instrument/],
  ];
  for (const [line, key, reason] of cases) {
    const r = await run(line, ALL);
    const s = only(r);
    assert.equal(s.status, STATUS.DECLINED, line);
    assert.equal(s.summary, DECLINES[key].summary);
    assert.match(s.detail, reason, line);
    assert.match(s.detail, /Instead: /, line);
    assert.equal(s.data.reference, DECLINES[key].reference);
    // ⚠️ None of them may leave a position behind.
    assert.equal(r.state.position, null, line);
  }
});

test("the circular-closure decline cites the lookup table that returns its own input", async () => {
  const s = only(await run("resolve position from S(0.1, 0.2, 0.3)", ALL));
  assert.match(s.detail, /0\.22 m/);
  assert.match(s.detail, /every point found itself/);
  assert.match(s.data.reference, /notes\/22-sighthound-audit\.md §3/);
});

test("triangulate reports what is really overhead and still declines", async () => {
  const s = only(await run("triangulate with 8 satellites", ALL));
  assert.equal(s.status, STATUS.DECLINED);
  assert.match(s.detail, /2 satellites are really above 10° now, and you asked for 8/);
  assert.equal(s.data.passes.length, 2);
});

test("triangulate declines identically when the sky cannot be asked for", async () => {
  const s = only(await run("triangulate with 4 satellites", {}));
  assert.equal(s.status, STATUS.DECLINED);
  assert.match(s.detail, /could not be asked for either/);
  assert.equal(s.data.passes, undefined);
});

test("a value a declined line would have stored is reported as never produced", async () => {
  const r = await run("measure vibrational at here store reading\nemit reading\noutput reading", ALL);
  assert.deepEqual(statuses(r), ["declined", "declined", "declined"]);
  assert.match(r.steps[1].detail, /line 1 that would have stored it was declined/);
});

test("a plainly undefined name is an error, not a decline", async () => {
  const s = only(await run("emit nothing_here", ALL));
  assert.equal(s.status, STATUS.ERROR);
  assert.match(s.detail, /is not defined/);
});

// ---------------------------------------------------------------------------
// Probes: satellites and weather
// ---------------------------------------------------------------------------

test("satellites show lists what is overhead, highest first, as where they are", async () => {
  const r = await run("satellites show", ALL);
  const s = only(r);
  assert.equal(s.status, STATUS.OK);
  assert.equal(s.summary, "2 satellites above 10° now");
  assert.deepEqual(s.data.passes.map((p) => p.catalog_number), [200, 100]);
  assert.match(s.detail, /not an observation of where you are/);
  assert.equal(r.state.position, null);
});

test("no sky is drawn around an unobserved position", async () => {
  const s = only(await run("satellites show", { satellites: answering({ source: "satellites", detail: null }) }));
  assert.equal(s.status, STATUS.UNKNOWN);
  assert.equal(s.summary, "Nothing to propagate against");
});

test("a gate named by the satellites route reaches the step by name", async () => {
  const s = only(
    await run("satellites show", { satellites: async () => ({ ok: false, blockedBy: "upstream-unreachable", note: "The server did not answer." }) })
  );
  assert.equal(s.status, STATUS.UNKNOWN);
  assert.match(s.detail, /Gate: upstream-unreachable\./);
});

test("atmosphere reads the provider's own cell nearest the centre, as asserted context", async () => {
  const r = await run("atmosphere at here store wx\noutput wx.temperature_c\noutput wx.cells", ALL);
  assert.deepEqual(statuses(r), ["ok", "ok", "ok"]);
  assert.match(r.steps[0].summary, /21\.5 °C, 44 % humidity, 0\.2 mm, wind 3\.1 m\/s/);
  assert.match(r.steps[0].detail, /context, not evidence/);
  assert.match(r.steps[0].detail, /nothing is interpolated/);
  assert.equal(r.steps[0].data.source, "asserted");
  assert.equal(r.steps[1].summary, "21.5");
  assert.equal(r.steps[2].summary, "2");
});

test("atmosphere says which donor words it did not use", async () => {
  const s = only(await run("atmosphere vibrational (5)", ALL));
  assert.match(s.detail, /Not used: .*"vibrational".*\(5\)/);
});

test("atmosphere anywhere but here is declined", async () => {
  for (const line of ["atmosphere at S(0.1, 0.2, 0.3)", "atmosphere at depot store wx"]) {
    const s = only(await run(line, ALL));
    assert.equal(s.status, STATUS.DECLINED, line);
    assert.match(s.detail, /Instead: `atmosphere at here`/);
  }
});

test("a blocked or empty weather feed is unknown, and stores nothing", async () => {
  const blocked = async () => ({ ok: false, blockedBy: "no-observations", note: "No position has been observed yet." });
  const r = await run("atmosphere at here store wx\noutput wx.temperature_c", { weather: blocked });
  assert.deepEqual(statuses(r), ["unknown", "declined"]);
  assert.match(r.steps[0].detail, /Gate: no-observations\./);
  const empty = only(await run("atmosphere", { weather: answering({ cells: [] }) }));
  assert.equal(empty.status, STATUS.UNKNOWN);
});

test("a field the provider did not report is declined when read, not zero", async () => {
  const sparse = answering({ cells: [{ latitude: 0, longitude: 0, temperature_c: 20 }] });
  const r = await run("atmosphere store wx\noutput wx.temperature_c\noutput wx.wind_ms", { weather: sparse });
  assert.deepEqual(statuses(r), ["ok", "ok", "declined"]);
  assert.match(r.steps[2].detail, /was not reported/);
});

// ---------------------------------------------------------------------------
// Tracks and features
// ---------------------------------------------------------------------------

test("an inline track is loaded, measured and handed back for drawing", async () => {
  const r = await run(`${LANE}track show\noutput track.count\noutput track.length\noutput track.duration\noutput track.mean_speed`);
  assert.deepEqual(statuses(r), ["ok", "ok", "ok", "ok", "ok", "ok"]);
  assert.match(r.steps[0].summary, /Track lane: 3 points over 20 s, 70 m/);
  assert.match(r.steps[0].detail, /an example, not a recording/);
  // ⚠️ Declaring draws nothing; `track show` is the verb that is about looking.
  assert.equal(r.steps[0].data, undefined);
  assert.deepEqual(r.steps[1].data.track.points, [
    { t: 0, e: 0, n: 0 },
    { t: 10, e: 30, n: 0 },
    { t: 20, e: 30, n: 40 },
  ]);
  assert.deepEqual(r.steps[1].data.series.points, [{ x: 5, y: 3 }, { x: 15, y: 4 }]);
  assert.deepEqual(r.steps.slice(2).map((s) => s.summary), ["3", "70 m", "20", "3.5"]);
});

test("a track of fewer than two points is an error at its own line", async () => {
  const s = only(await run("track dot { 0: 0, 0 }"));
  assert.equal(s.status, STATUS.ERROR);
  assert.match(s.detail, /at least two/);
});

test("reading a track before loading one declines and says how to get one", async () => {
  for (const line of ["track show", "entropy into F", "output track.count", "output speed(0)"]) {
    const s = only(await run(line));
    assert.equal(s.status, STATUS.DECLINED, line);
    assert.match(s.detail, /track NAME \{/);
  }
  const named = (await run(`${LANE}track show yard`)).steps[1];
  assert.equal(named.status, STATUS.DECLINED);
  assert.match(named.detail, /No track named "yard".*Loaded: lane\./);
});

test("entropy returns trajectory features, named as such, and never calls them atmospheric", async () => {
  const r = await run(`${LANE}entropy of vibrational at here into F\nemit F\noutput F.turning\noutput F.se`);
  const s = r.steps[1];
  assert.equal(s.status, STATUS.OK);
  assert.match(s.summary, /^Trajectory features of lane: speed variation 0\.143, mean speed 3\.5 m\/s, mean turn 90°$/);
  assert.match(s.detail, /carry no atmospheric meaning/);
  assert.match(s.detail, /authored reference of 120 km\/h/);
  assert.match(s.detail, /"vibrational" names a molecular mode and selects nothing/);
  assert.match(s.detail, /`at` was ignored/);
  assert.equal(s.data.normalised.label, "normalised trajectory features");
  assert.equal(s.data.normalised.normalisers.pace.kind, "authored");
  assert.match(r.steps[2].summary, /normalised trajectory features/);
  // The donor's field names and the plain ones read the same component.
  assert.equal(r.steps[3].summary, "0.5");
  assert.equal(r.steps[4].summary, "0.5");
  assert.doesNotMatch(JSON.stringify(r.steps), /S-entropy|partition state|air density/i);
});

test("entropy reports every declared region a track falls in, including none and several", async () => {
  const base = `${LANE}partition p { straight in 0:1, 0:1, 0:0.1, winding in 0:1, 0:1, 0.1:1, anything in 0:1, 0:1, 0:1 }\nentropy`;
  const s = (await run(base)).steps[2];
  assert.deepEqual(s.data.regions, { p: ["winding", "anything"] });
  assert.match(s.detail, /does not resolve it/);
  const none = (await run(`${LANE}partition q { straight in 0:1, 0:1, 0:0.1 }\nentropy`)).steps[2];
  assert.deepEqual(none.data.regions, { q: [] });
  assert.match(none.detail, /falls in no declared region/);
});

test("a stationary track's undefined features stay undefined all the way to the script", async () => {
  const r = await run("track parked { 0: 5, 5  10: 5, 5  20: 5, 5 }\nentropy into F\nemit F\noutput F.variability\noutput track.speed_cv\noutput track.mean_turn");
  assert.deepEqual(statuses(r), ["ok", "ok", "ok", "declined", "declined", "declined"]);
  assert.match(r.steps[1].summary, /speed variation not defined, mean speed 0 m\/s, mean turn not defined/);
  assert.deepEqual(r.steps[1].data.normalised.variability, null);
  assert.match(r.steps[2].summary, /S\(undefined, 0, undefined\)/);
});

test("speed, time and turn index the loaded track, and say so when out of range", async () => {
  const r = await run(`${LANE}output speed(0)\noutput speed(1)\noutput time(2)\noutput turn(1)\noutput speed(2)\noutput turn(0)\noutput time(3)`);
  assert.deepEqual(r.steps.slice(1).map((s) => [s.status, s.summary]).slice(0, 4), [
    ["ok", "3"],
    ["ok", "4"],
    ["ok", "20"],
    ["ok", "90"],
  ]);
  assert.deepEqual(statuses(r).slice(5), ["error", "error", "error"]);
  assert.match(r.steps[5].detail, /numbered 0 to 1/);
});

test("the last track loaded is the current one, and a named one can still be read", async () => {
  const r = await run(`${LANE}track second { 0: 0, 0  10: 100, 0 }\noutput track.length\nentropy of lane into A\noutput A.turning`);
  assert.equal(r.steps[2].summary, "100 m");
  assert.equal(r.steps[4].summary, "0.5");
});

test("load track takes a track from the page's provider, and distrusts a malformed one", async () => {
  const handed = answering({ label: "the Tracks page", points: [{ t: 0, e: 0, n: 0 }, { t: 10, e: 50, n: 0 }] });
  const r = await run("load track haul\noutput track.length", { track: handed });
  assert.deepEqual(statuses(r), ["ok", "ok"]);
  assert.match(r.steps[0].detail, /Handed in by the Tracks page/);
  assert.match(r.steps[0].detail, /does not vouch that the journey took place/);
  assert.equal(r.steps[1].summary, "50 m");

  const none = only(await run("load track"));
  assert.equal(none.status, STATUS.UNKNOWN);
  assert.match(none.detail, /track NAME \{/);

  const bad = await run("load track\ntrack show", { track: answering({ points: [{ t: 0, e: 0, n: 0 }] }) });
  assert.deepEqual(statuses(bad), ["unknown", "declined"]);
});

test("a geographic track is measured in metres", async () => {
  const r = await run("track north degrees { 0: 0, 30  60: 0.01, 30 }\noutput track.length");
  assert.equal(r.steps[1].summary, "1111.95 m");
});

// ---------------------------------------------------------------------------
// The plain language
// ---------------------------------------------------------------------------

test("declarations, constants and assignment", async () => {
  const r = await run('declare coord c = S(0.1, 0.2, 0.3)\nconst n: number = 4\nconst s: string = "hi"\nx = n * 2\nemit c\nemit x\noutput c.st');
  assert.deepEqual(statuses(r), Array(7).fill("ok"));
  assert.equal(r.steps[0].summary, "c = S(0.1, 0.2, 0.3)");
  assert.match(r.steps[0].detail, /nothing here reads it as the state of anything/);
  assert.equal(r.steps[5].summary, "x = 8");
  assert.equal(r.steps[6].summary, "0.2");
});

test("a constant cannot be reassigned, redeclared, or given the wrong type", async () => {
  const r = await run('const n: number = 4\nn = 5\nconst n: number = 6\nconst t: string = 3\noutput n');
  assert.deepEqual(statuses(r), ["ok", "error", "error", "error", "ok"]);
  assert.equal(r.steps[4].summary, "4");
});

test("a script with a constant can be run twice over cumulative state", async () => {
  const src = 'const limit: number = 50 m\noutput limit';
  const first = await run(src);
  const second = await run(src, {}, { state: first.state });
  assert.deepEqual(statuses(second), ["ok", "ok"]);
  // ⚠️ But a different value on the second run is still refused.
  const third = await run("const limit: number = 60 m", {}, { state: first.state });
  assert.equal(only(third).status, STATUS.ERROR);
  assert.match(third.steps[0].detail, /already a constant, 50 m/);
});

test("S(…) components are fractions", async () => {
  assert.equal(only(await run("declare coord c = S(0.1, 1.2, 0.3)")).status, STATUS.ERROR);
  assert.equal(only(await run("declare coord c = S(0.1, 5 m, 0.3)")).status, STATUS.ERROR);
});

test("arithmetic keeps units and converts within a dimension", async () => {
  const out = async (expr) => only(await run(`output ${expr}`)).summary;
  assert.equal(await out("2 km + 500 m"), "2500 m");
  assert.equal(await out("1 hPa - 50 Pa"), "50 Pa");
  assert.equal(await out("3 * 4 m"), "12 m");
  assert.equal(await out("10 m / 4"), "2.5 m");
  assert.equal(await out("10 km / 4 m"), "2500");
  assert.equal(await out("2 THz"), "2.000e+12 Hz");
  assert.equal(await out("-(3 cm)"), "-0.03 m");
  assert.equal(await out("7 % 4"), "3");
  assert.equal(await out("abs(-3 m)"), "3 m");
  assert.equal(await out("max(2 m, 3 km, 5 cm)"), "3000 m");
  assert.equal(await out("sqrt(16)"), "4");
  assert.equal(await out("modulo(7, 4)"), "3");
  assert.equal(await out('"sigma " + 12 m'), "sigma 12 m");
  assert.equal(await out("1 + 2 * 3 == 7"), "true");
  assert.equal(await out("3 m < 2 km && !(1 > 2)"), "true");
});

test("every unit the lexer knows has a dimension", () => {
  for (const u of UNITS) assert.ok(UNIT_TABLE[u], u);
});

test("a unit mismatch is an error with a hint, never a number", async () => {
  const bad = async (expr) => only(await run(`output ${expr}`));
  const bare = await bad("12 m < 50");
  assert.equal(bare.status, STATUS.ERROR);
  assert.match(bare.detail, /such as 50 m/);
  for (const expr of ["1 m + 1 Hz", "2 m * 3 m", "1 / 2 m", "1 K == 1 Pa", "min(1 m, 2)", "sqrt(4 m)", "1 / 0", "5 % 0", '"a" < 3', "!3", "1 && 2", "nosuch(1)", "abs(1, 2)"]) {
    assert.equal((await bad(expr)).status, STATUS.ERROR, expr);
  }
});

test("if runs one branch, and a condition that is not a comparison is an error", async () => {
  const r = await run('if 2 > 1 do\n log "then"\nelse\n log "else"\nend\nif 1 > 2 do\n log "no"\nelse\n log "yes"\nend\nif 1 > 2 do\n log "never"\nend');
  assert.deepEqual(r.steps.map((s) => s.summary), [
    "Condition holds",
    "then",
    "Condition does not hold: running the else branch",
    "yes",
    "Condition does not hold: nothing to run",
  ]);
  assert.equal(only(await run('if 3 do\n log "x"\nend')).status, STATUS.ERROR);
});

test("an if whose condition reads an unloaded position runs neither branch, and says so", async () => {
  const r = await run('if position.sigma < 5 m do\n log "a"\nelse\n log "b"\nend');
  const s = only(r);
  assert.equal(s.status, STATUS.DECLINED);
  assert.match(s.detail, /Neither branch was run\./);
});

test("for counts up, down and by a step, inclusive of its end", async () => {
  const outs = async (src) => (await run(src)).steps.filter((s) => s.verb === "output").map((s) => s.summary);
  assert.deepEqual(await outs("for i = 0 to 3 do\n output i\nend"), ["0", "1", "2", "3"]);
  assert.deepEqual(await outs("for i = 0 to 6 step 3 do\n output i\nend"), ["0", "3", "6"]);
  assert.deepEqual(await outs("for i = 3 to 1 step -1 do\n output i\nend"), ["3", "2", "1"]);
  assert.deepEqual(await outs("for i = 0 to 1 step 0.5 do\n output i\nend"), ["0", "0.5", "1"]);
  const empty = await run("for i = 3 to 1 do\n output i\nend");
  assert.deepEqual(empty.steps.map((s) => s.summary), ["i from 3 to 1: 0 iterations"]);
  assert.match(empty.steps[0].detail, /did not run/);
});

test("for refuses a zero step, a unit in its bounds, and a constant as its variable", async () => {
  for (const src of ["for i = 0 to 3 step 0 do end", "for i = 0 to 3 m do end", "const k: number = 1\nfor k = 0 to 3 do end"]) {
    const r = await run(src);
    assert.equal(r.steps[r.steps.length - 1].status, STATUS.ERROR, src);
    assert.match(r.steps[r.steps.length - 1].detail, /The loop was not run\.|cannot/);
  }
});

test("a loop past its bound is declined before its first iteration, not cut off", async () => {
  const r = await run("for i = 0 to 1000000000 do\n output i\nend\nlog \"after\"");
  assert.deepEqual(r.steps.map((s) => [s.verb, s.status]), [["for", "declined"], ["log", "ok"]]);
  assert.match(r.steps[0].detail, /not started/);
  // ⚠️ Nothing leaked: the loop variable was never bound.
  assert.equal(r.state.variables.i, undefined);
});

test("a run that reaches its step bound stops and says so", async () => {
  const r = await run("for i = 1 to 50 do\n output i\nend\nlog \"never\"", {}, { limits: { maxSteps: 10, maxIterations: 1000 } });
  assert.equal(r.steps.length, 11);
  const last = r.steps[10];
  assert.deepEqual([last.verb, last.status], ["run", "declined"]);
  assert.match(last.summary, /bound of 10 steps/);
  assert.ok(!r.steps.some((s) => s.summary === "never"));
});

test("an error on one line does not stop the lines after it", async () => {
  const r = await run('output 1 / 0\nlog "still here"');
  assert.deepEqual(statuses(r), ["error", "ok"]);
});

test("every step carries the line of the statement that produced it", async () => {
  const r = await run('log "a"\n\n\nfor i = 0 to 1 do\n  output i\nend');
  assert.deepEqual(r.steps.map((s) => s.line), [1, 4, 5, 5]);
});

// ---------------------------------------------------------------------------
// State across runs, and purity
// ---------------------------------------------------------------------------

test("state is cumulative when handed back in, and fresh when it is not", async () => {
  const first = await run(`load position from ledger\n${LANE}x = 7`, ALL);
  const second = await run("position show\noutput track.count\noutput x", {}, { state: first.state });
  assert.deepEqual(statuses(second), ["ok", "ok", "ok"]);
  const fresh = await run("position show\noutput x");
  assert.deepEqual(statuses(fresh), ["declined", "error"]);
});

test("the caller's state object is never mutated", async () => {
  const state = createState();
  const frozen = JSON.stringify(state);
  await run(`load position from ledger\n${LANE}x = 7`, ALL, { state });
  assert.equal(JSON.stringify(state), frozen);
});

test("the same script over the same answers gives the same steps", async () => {
  const src = `load position from ledger\n${LANE}entropy into F\nsatellites show\natmosphere at here\ntriangulate with 3 satellites`;
  const a = await run(src, ALL);
  const b = await run(src, ALL);
  assert.deepEqual(a.steps, b.steps);
  assert.deepEqual(a.state, b.state);
});

test("providers are handed `now` untouched, and nothing else reads a clock", async () => {
  const seen = [];
  const spy = async (args, ctx) => {
    seen.push(ctx.now);
    return { ok: true, data: OBSERVED };
  };
  await run("load position from ledger", { position: spy }, { now: 1_700_000_000_000 });
  await run("load position from ledger", { position: spy });
  assert.deepEqual(seen, [1_700_000_000_000, null]);
});

test("numbers and values format for reading", () => {
  assert.equal(formatNumber(1111.9492664455873), "1111.95");
  assert.equal(formatNumber(0.1 + 0.2), "0.3");
  assert.equal(formatNumber(0), "0");
  assert.equal(formatNumber(2e12), "2.000e+12");
  assert.equal(formatNumber(null), "undefined");
  assert.equal(formatValue({ k: "num", v: 12, unit: "m" }), "12 m");
  assert.equal(formatValue({ k: "bool", v: false }), "false");
  assert.equal(formatValue(undefined), "undefined");
});
