/**
 * Profiles, forecasts and reports, run against the **vendored engine** — the same
 * `public/gdw/gdw_wasm_bg.wasm` the page loads, initialised under Node with `initSync`.
 *
 * ⚠️ The forecasts are written by hand so every band is known; the one thing not written by hand is
 * the engine, which is the point: a verdict here is the engine's band against the profile's
 * threshold, as in the page.
 *
 * Run: `node --test web/src/lib/gdw/`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as glue from "../../../public/gdw/gdw_wasm.js";
import { wrap, parseRefusal, families, ENGINE_BUILD } from "./engine.js";
import {
  parseRequest,
  buildProfile,
  checkProfile,
  defaultSowing,
  stagesOn,
  profileTurtle,
  CROPS,
  MEASURES,
} from "./profile.js";
import { bandsFromEnsemble, ensembleUrl } from "./forecast.js";
import { buildReport, judge, spans, seasonAt, statementRows } from "./report.js";
import { toSI, fromSI, bandText } from "./units.js";
import { formFor, inputsOf } from "./form.js";
import { createHash } from "node:crypto";

const wasmPath = fileURLToPath(new URL("../../../public/gdw/gdw_wasm_bg.wasm", import.meta.url));
const bytes = readFileSync(wasmPath);
glue.initSync({ module: bytes });
const engine = wrap(glue);

const GABORONE = { name: "Gaborone", country: "Botswana", latitude: -24.6545, longitude: 25.9086, source: "geocoded" };

/** An ensemble response with three members, hours on the given local dates. */
function ensemble(times, perVar) {
  const hourly = { time: times };
  for (const [param, members] of Object.entries(perVar)) {
    members.forEach((values, k) => {
      hourly[k === 0 ? param : `${param}_member${String(k).padStart(2, "0")}`] = values;
    });
  }
  return { latitude: -24.75, longitude: 26.0, elevation: 1002, utc_offset_seconds: 7200, timezone: "Africa/Gaborone", hourly };
}

test("the vendored engine is the one ENGINE_BUILD names", () => {
  const sha = createHash("sha256").update(bytes).digest("hex");
  assert.equal(sha, ENGINE_BUILD.sha256["gdw_wasm_bg.wasm"]);
  const m = engine.describe();
  assert.equal(m.prefix, "wx");
  assert.equal(m.tools.length, 45);
  assert.ok(families(m).has("decision"));
});

test("every tool a measure names exists in the engine, with the slot it reads", () => {
  const m = engine.describe();
  for (const [key, measure] of Object.entries(MEASURES)) {
    if (!measure.tool) continue;
    const tool = m.tools.find((t) => t.name === measure.tool);
    assert.ok(tool, `${key}: no tool ${measure.tool}`);
    assert.ok(tool.outputs.some((o) => o.slot === measure.slot), `${key}: ${measure.tool} gives no ${measure.slot}`);
  }
});

test("a sentence names a crop and a place, or says it did not", () => {
  assert.deepEqual(parseRequest("weather for wheat production in Botswana"), { crop: "wheat", place: "Botswana" });
  assert.deepEqual(parseRequest("Maize near Francistown"), { crop: "maize", place: "Francistown" });
  assert.deepEqual(parseRequest("corn"), { crop: "maize", place: null });
  // ⚠️ No nearest template: an unknown crop is unknown.
  assert.equal(parseRequest("weather for teff in Ethiopia").crop, null);
});

test("the default sowing date is the season in the ground, else the next", () => {
  // Maize in Botswana in December: sown 20 November, in the ground now.
  assert.equal(defaultSowing("maize", -24.6, "2026-12-11T10:00:00Z"), "2026-11-20");
  // Wheat in December: the May season has finished, so the next one.
  assert.equal(defaultSowing("wheat", -24.6, "2026-12-11T10:00:00Z"), "2027-05-15");
  // Wheat in August: in the ground since May.
  assert.equal(defaultSowing("wheat", -24.6, "2026-08-01T10:00:00Z"), "2026-05-15");
  // Northern hemisphere maize in December: before the next sowing.
  assert.equal(defaultSowing("maize", 50, "2026-12-11T10:00:00Z"), "2027-04-20");
});

test("every template builds a profile with no problems", () => {
  for (const crop of Object.keys(CROPS)) {
    const p = buildProfile({ crop, place: GABORONE, now: "2026-12-11T10:00:00Z" });
    assert.deepEqual(checkProfile(p), [], crop);
    assert.match(p.title, /production in Gaborone, Botswana/);
  }
});

test("a broken profile is reported, not repaired", () => {
  const p = buildProfile({ crop: "wheat", place: GABORONE, now: "2026-12-11T10:00:00Z" });
  p.requirements[0].threshold.unit = "km/h";
  p.requirements[4].threshold = { lo: 5, hi: 1, unit: "m/s" };
  p.requirements[1].stages = ["flowring"];
  const problems = checkProfile(p);
  assert.equal(problems.length, 3);
  assert.match(problems.join("\n"), /compared in °C or K, not km\/h/);
  assert.match(problems.join("\n"), /lower threshold is above the upper/);
  assert.match(problems.join("\n"), /no stage `flowring`/);
});

test("stages are half-open", () => {
  const p = buildProfile({ crop: "wheat", place: GABORONE, sowing: "2026-05-15" });
  assert.deepEqual(stagesOn(p, "2026-05-15T12:00:00+02:00"), ["establishment"]);
  assert.deepEqual(stagesOn(p, "2026-06-09T12:00:00+02:00"), ["tillering"]); // day 25
  assert.deepEqual(stagesOn(p, "2026-05-14T12:00:00+02:00"), []);
});

test("judge: a band on the threshold's side, across it, or beyond it", () => {
  assert.equal(judge({ lo: 1, hi: 2 }, "at-most", { hi: 2 }), "met");
  assert.equal(judge({ lo: 1, hi: 3 }, "at-most", { hi: 2 }), "undecided");
  assert.equal(judge({ lo: 2.5, hi: 3 }, "at-most", { hi: 2 }), "violated");
  assert.equal(judge({ lo: 0, hi: 1 }, "at-least", { lo: 0 }), "met");
  assert.equal(judge({ lo: -1, hi: 1 }, "at-least", { lo: 0 }), "undecided");
  assert.equal(judge({ lo: 1.5, hi: 3.5 }, "between", { lo: 1, hi: 4 }), "met");
  assert.equal(judge({ lo: 3.5, hi: 4.5 }, "between", { lo: 1, hi: 4 }), "undecided");
  assert.equal(judge({ lo: 0, hi: 0.5 }, "between", { lo: 1, hi: 4 }), "violated");
});

test("an ensemble becomes bands: the members' envelope, widened by half the quantum", () => {
  const f = bandsFromEnsemble(
    ensemble(["2026-12-11T14:00"], {
      temperature_2m: [[30.0], [31.2], [29.5]],
      relative_humidity_2m: [[99], [100], [98]],
      wind_speed_10m: [[0.0], [0.4], [0.2]],
      surface_pressure: [[890.1], [890.3], [890.2]],
      precipitation: [[0], [0], [0]],
    }),
    { model: "gfs_seamless" }
  );
  const h = f.hours[0];
  assert.equal(h.time, "2026-12-11T14:00+02:00");
  assert.equal(f.source.members, 3);
  assert.deepEqual(f.source.sensors.length, 1, "a model run is one sensor");
  assert.ok(Math.abs(h.inputs.temperature.display.lo - 29.45) < 1e-9);
  assert.ok(Math.abs(h.inputs.temperature.display.hi - 31.25) < 1e-9);
  assert.ok(Math.abs(h.inputs.temperature.lo - 302.6) < 1e-9);
  // ⭐ Humidity is capped at the provider's own 100 %, and wind and rain at 0.
  assert.equal(h.inputs.relative_humidity.display.hi, 100);
  assert.equal(h.inputs.relative_humidity.hi, 1);
  assert.equal(h.inputs.wind_speed.display.lo, 0);
  assert.equal(h.inputs.precipitation.lo, 0);
  assert.ok(Math.abs(h.inputs.pressure.lo - 89005) < 1e-6);
});

test("an hour no member reported is absent, not filled", () => {
  const f = bandsFromEnsemble(
    ensemble(["2026-12-11T14:00", "2026-12-11T15:00"], {
      temperature_2m: [[30, null], [31, null]],
      relative_humidity_2m: [[40, 41], [42, 43]],
    }),
    { model: "gfs_seamless" }
  );
  assert.ok(f.hours[0].inputs.temperature);
  assert.equal(f.hours[1].inputs.temperature, undefined);
  assert.equal(f.hours[1].members.temperature, 0);
});

test("the request URL asks for what the page says it asks for", () => {
  const u = ensembleUrl({ latitude: -24.65452, longitude: 25.90861, model: "icon_seamless", days: 30 });
  assert.match(u, /latitude=-24\.6545&longitude=25\.9086/);
  assert.match(u, /forecast_days=7/, "capped at the model's horizon");
  assert.match(u, /wind_speed_unit=ms/);
});

/** Three hours of a hot, humid, calm afternoon in Gaborone during maize silking. */
function silkingForecast() {
  return bandsFromEnsemble(
    ensemble(["2027-01-25T13:00", "2027-01-25T14:00", "2027-01-25T15:00"], {
      // 13:00 all members below 35, 14:00 straddling, 15:00 all above.
      temperature_2m: [[33.0, 34.6, 36.0], [33.5, 35.4, 37.2], [34.0, 35.2, 36.5]],
      relative_humidity_2m: [[40, 30, 20], [42, 31, 22], [41, 29, 21]],
      wind_speed_10m: [[3.0, 6.0, 9.0], [3.2, 6.1, 9.5], [2.9, 5.8, 8.8]],
      surface_pressure: [[890, 889.5, 889], [890.2, 889.6, 889.1], [890.1, 889.4, 889.2]],
      precipitation: [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
    }),
    { model: "gfs_seamless" }
  );
}

test("a report: the engine's bands against the profile's thresholds", () => {
  // Sown 2026-11-20: 2027-01-25 is day 66, inside tasselling and silking (55–75).
  const profile = buildProfile({ crop: "maize", place: GABORONE, sowing: "2026-11-20" });
  const report = buildReport(profile, silkingForecast(), engine, { now: "2027-01-25T12:00:00Z" });

  assert.equal(report.season.stage, "tasselling-silking");
  assert.equal(report.window.hours, 3);

  const heat = report.statements.filter((s) => s.requirement === "no-heat-at-silking");
  // Members across the hours (each inner list is one member): 13:00 envelope 32.95–34.05 °C is under
  // 35; 14:00 34.55–35.45 crosses it; 15:00 35.95–37.25 is over it.
  assert.deepEqual(heat.map((s) => s.verdict), ["met", "undecided", "violated"]);
  const v = report.verdicts.find((x) => x.requirement === "no-heat-at-silking");
  assert.equal(v.verdict, "violated");
  assert.equal(v.first_violation, "2027-01-25T15:00+02:00");

  // Young-plant frost is out of window at silking.
  const frost = report.verdicts.find((v) => v.requirement === "no-frost-young");
  assert.equal(frost.verdict, "out-of-window");
  assert.equal(frost.counts["out-of-window"], 3);

  // Field heat goes through the engine's wet-bulb tool, every hour ("any" stage).
  const wb = report.statements.filter((s) => s.requirement === "field-work-heat");
  assert.equal(wb.length, 3);
  for (const s of wb) {
    assert.equal(s.tool, "wet-bulb-temperature");
    assert.ok(s.band.lo < s.band.hi);
    assert.ok(s.display.hi < 30, "a wet bulb well below the air temperature in dry air");
  }

  // The spray window goes through wind-at-height: wind at 2 m is less than at 10 m.
  const spray = report.statements.filter((s) => s.requirement === "spray-window");
  for (const [i, s] of spray.entries()) {
    assert.equal(s.tool, "wind-at-height");
    assert.ok(s.band.hi < silkingForecast().hours[i].inputs.wind_speed.hi);
  }

  // One K1 run per tool, each answer one record per hour asked.
  assert.deepEqual(report.runs.map((r) => r.tool).sort(), ["wet-bulb-temperature", "wind-at-height"]);
  for (const r of report.runs) assert.equal(r.answer.answers.length, 3);
});

test("a run exports as TriG through the extension's own exporter", () => {
  const profile = buildProfile({ crop: "maize", place: GABORONE, sowing: "2026-11-20" });
  const report = buildReport(profile, silkingForecast(), engine, { now: "2027-01-25T12:00:00Z" });
  const trig = engine.exportRun(report.runs[0].request, report.runs[0].answer, "https://example.org/olduvai");
  assert.match(trig, /prov:/);
  assert.match(trig, /https:\/\/example\.org\/olduvai\/run\//);
});

test("an hour the forecast is missing is refused in words, not skipped", () => {
  const profile = buildProfile({ crop: "maize", place: GABORONE, sowing: "2026-11-20" });
  const f = bandsFromEnsemble(
    ensemble(["2027-01-25T13:00"], {
      temperature_2m: [[33.0], [34.0]],
      relative_humidity_2m: [[null], [null]],
      wind_speed_10m: [[3], [4]],
      surface_pressure: [[890], [890]],
      precipitation: [[0], [0]],
    }),
    { model: "gfs_seamless" }
  );
  const report = buildReport(profile, f, engine, { now: "2027-01-25T12:00:00Z" });
  const s = report.statements.find((x) => x.requirement === "silks-not-dried");
  assert.equal(s.verdict, "refused");
  assert.ok(parseRefusal(s.refusal), s.refusal);
  const wb = report.statements.find((x) => x.requirement === "field-work-heat");
  assert.equal(wb.verdict, "refused");
  assert.ok(parseRefusal(wb.refusal), `the engine's own sentence: ${wb.refusal}`);
});

test("dew-point depression is computed conservatively", () => {
  const profile = buildProfile({ crop: "wheat", place: GABORONE, sowing: "2026-05-15" });
  // Day 40: tillering, so `leaves-dry` applies.
  const f = bandsFromEnsemble(
    ensemble(["2026-06-24T06:00"], {
      temperature_2m: [[8.0], [8.0]],
      relative_humidity_2m: [[96], [97]],
      wind_speed_10m: [[1], [1.5]],
      surface_pressure: [[890], [890.5]],
      precipitation: [[0], [0]],
    }),
    { model: "gfs_seamless" }
  );
  const r = buildReport(profile, f, engine, { now: "2026-06-24T00:00:00Z" });
  const s = r.statements.find((x) => x.requirement === "leaves-dry");
  assert.equal(s.tool, "dew-point");
  assert.equal(s.display.unit, "K");
  // Humid air near saturation: the depression is small and the leaves are wet.
  assert.ok(s.band.hi < 2, `depression ${s.band.lo}–${s.band.hi} K`);
  assert.equal(s.verdict, "violated");
});

test("spans group consecutive verdicts; the season says where it stands", () => {
  const runs = spans([
    { verdict: "met", time: "a" },
    { verdict: "met", time: "b" },
    { verdict: "violated", time: "c" },
  ]);
  assert.deepEqual(runs, [
    { verdict: "met", start: "a", end: "b", hours: 2 },
    { verdict: "violated", start: "c", end: "c", hours: 1 },
  ]);
  const p = buildProfile({ crop: "wheat", place: GABORONE, sowing: "2027-05-15" });
  const s = seasonAt(p, "2026-12-11T10:00:00Z");
  assert.equal(s.state, "before-sowing");
  assert.equal(s.starts_in_days, 155);
});

test("rows for a table carry display units and nulls where there is no band", () => {
  const profile = buildProfile({ crop: "maize", place: GABORONE, sowing: "2026-11-20" });
  const report = buildReport(profile, silkingForecast(), engine, { now: "2027-01-25T12:00:00Z" });
  const rows = statementRows(report);
  assert.equal(rows.length, profile.requirements.length * 3);
  const out = rows.find((r) => r.verdict === "out-of-window");
  assert.equal(out.lo, null);
  const heat = rows.find((r) => r.requirement === "no-heat-at-silking");
  assert.equal(heat.unit, "°C");
  assert.ok(heat.lo > 30 && heat.hi < 40);
});

test("the profile as Turtle: a prof:Profile and SHACL bounds in SI", () => {
  const p = buildProfile({ crop: "wheat", place: GABORONE, sowing: "2026-05-15" });
  const ttl = profileTurtle(p);
  assert.match(ttl, /a prof:Profile/);
  assert.match(ttl, /prof:isProfileOf <https:\/\/w3id\.org\/nfdi-de\/dcat-ap-plus\/weather\/>/);
  // No frost at flowering: lower bound at least 273.15 K.
  assert.match(ttl, /#no-frost-at-flowering> a sh:NodeShape[\s\S]*?sh:minInclusive "273\.15"\^\^xsd:decimal/);
  // No heat at flowering: upper bound at most 305.15 K.
  assert.match(ttl, /#no-heat-at-flowering> a sh:NodeShape[\s\S]*?sh:maxInclusive "305\.15"\^\^xsd:decimal/);
  // The difference measure is written and deactivated.
  assert.match(ttl, /#leaves-dry> a sh:NodeShape[\s\S]*?sh:deactivated true/);
});

test("units convert both ways, and bands read as bands", () => {
  assert.equal(toSI(0, "°C"), 273.15);
  assert.equal(fromSI(273.15, "°C"), 0);
  assert.equal(toSI(36, "km/h"), 10);
  assert.throws(() => toSI(1, "furlongs"), /no conversion/);
  assert.equal(bandText(12.3, 14.1, "°C"), "12.3–14.1 °C");
  assert.equal(bandText(5, 5, "m/s"), "5 m/s");
});

test("the tool form fills every slot a tool takes, and the engine answers it", () => {
  for (const tool of engine.describe().tools) {
    if (tool.family === "decision" || tool.family === "sounding") continue;
    const { inputs, errors } = inputsOf(formFor(tool));
    assert.deepEqual(errors, []);
    for (const k of tool.takes) assert.ok(k in inputs, `${tool.name}: ${k}`);
    const out = engine.evaluate(tool.name, inputs);
    assert.ok(out.values || parseRefusal(out.refused), `${tool.name}: ${JSON.stringify(out)}`);
  }
});
