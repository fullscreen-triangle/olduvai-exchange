/**
 * The registry, a reason, its assembled extension, the run, the check and the verdict.
 *
 * ⭐ Both engines here are the **vendored** bytes the page loads (`public/gdw`, `public/dcs`),
 * started under Node with `initSync`, and the readings are those recorded for the example
 * terrain (`fixtures/skukuza.json`). So what these tests hold is the behaviour a participant
 * sees for Skukuza as of 28 December 2026, not a model of it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as gdwGlue from "../../../public/gdw/gdw_wasm.js";
import * as dcsGlue from "../../../public/dcs/dcs_wasm.js";
import { wrap as wrapGdw } from "../gdw/engine.js";
import { DecisionsError, ENGINE_BUILD, wrap as wrapDcs } from "../dcs/engine.js";
import { archiveRows, burnRows, greennessRows, modisUrls, parseSubset, unsettled } from "../api/sources.js";
import { DATASETS, catalogueRows, catalogueTurtle, dataset } from "../registry/catalogue.js";
import { EXTENSIONS, declaredBy, extension, findTool } from "../registry/extensions.js";
import { artText, assemble, windowOf } from "./assemble.js";
import { check } from "./check.js";
import { EXAMPLE_PLACE } from "./example.js";
import { REASONS, paramsOf, reason, reasonsFor } from "./reasons.js";
import { answer, fewest, readAll, record } from "./run.js";
import { addDays, dayOf, knownAt, knownFrom, lagOn, readingFor, sameTimeOfYear, totalOver, valueAt, yearsAlike, yearsBefore } from "./series.js";
import { MIN_CHECKS, verdict } from "./verdict.js";
import { checkRows, checkSpec, readingRows, readingSpec } from "./views.js";
import { createHash } from "node:crypto";

const bytes = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)));
gdwGlue.initSync({ module: bytes("../../../public/gdw/gdw_wasm_bg.wasm") });
dcsGlue.initSync({ module: bytes("../../../public/dcs/dcs_wasm_bg.wasm") });
const gdw = wrapGdw(gdwGlue);
const dcs = wrapDcs(dcsGlue);

const TODAY = "2026-12-28";
const fx = JSON.parse(bytes("./fixtures/skukuza.json").toString("utf8"));

/** The recorded series, as the page's reader would hand them over on `TODAY`. */
function recorded() {
  const rain = { ...fx.rain, rows: fx.rain.values.map((v, i) => [addDays(fx.rain.first, i), v]) };
  delete rain.values;
  const series = { greenness: { ...fx.greenness }, rain, burn: { ...fx.burn } };
  for (const s of Object.values(series)) s.lag_days = lagOn(s, TODAY);
  return series;
}

const R = reason("vegetation-ahead");
const PLACE = { latitude: EXAMPLE_PLACE.latitude, longitude: EXAMPLE_PLACE.longitude };

function run(asOf = TODAY, chosen = {}) {
  const params = paramsOf(R, chosen);
  const ext = assemble(R, { place: PLACE, asOf, params, gdw });
  const read = { series: recorded(), failed: {} };
  const a = answer(R, ext, read, asOf, params, dcs);
  return { params, ext, read, ...a };
}

// ── the registry and the catalogue ──────────────────────────────────────────────────────

test("a mounted tool is found, an unmounted entry's is not, and every reason names registered tools", () => {
  assert.equal(findTool("covering").entry.id, "geodcat-ap-plus-weather");
  assert.equal(findTool("reference-class").entry.id, "decisions");
  assert.equal(findTool("value-at").entry.id, "exchange");
  assert.equal(findTool("no-such-tool"), null);
  assert.equal(findTool("covering", "decisions"), null);

  const names = EXTENSIONS.filter((e) => e.mounted).flatMap((e) => e.tools.map((t) => t.name));
  assert.equal(new Set(names).size, names.length, "a tool name is declared by one mounted entry");
  for (const r of REASONS) {
    for (const s of r.slots.filter((x) => x.tool)) assert.ok(declaredBy(s.tool), `${r.id}.${s.slot} names \`${s.tool}\``);
    // What a reason's goal rests on is an estimate, with two kinds excepted: a wave carried
    // into the ground and a scope of reactions are computed, and are never given as an
    // estimate of what is there.
    for (const slot of r.goal.among) assert.equal(r.slots.find((s) => s.slot === slot)?.role, r.kind === "wave" || r.kind === "scope" ? "derived" : "estimated");
  }
  assert.equal(extension("plasmata").mounted, null);
});

test("the weather engine has the tool the registry says a reason uses, and the decisions engine its two", () => {
  const manifest = gdw.describe();
  assert.ok(manifest.tools.some((t) => t.name === "covering"));
  assert.equal(dcs.card("reference-class").class, "estimation");
  assert.equal(dcs.card("coverage-monitor").name, "coverage-monitor");
});

test("the catalogue closes an open record at the day asked for, and writes it open in Turtle", () => {
  const rows = catalogueRows("2026-12-28");
  assert.equal(rows.length, DATASETS.length);
  assert.equal(rows.find((r) => r.dataset === "mod13q1").end, "2026-12-28T00:00:00Z");
  assert.equal(rows.find((r) => r.dataset === "snapshot-safari-kruger").end, "2019-12-29T00:00:00Z");

  const ttl = catalogueTurtle();
  for (const d of DATASETS) assert.ok(ttl.includes(`<urn:x-olduvai:dataset/${d.id}> a dcat:Dataset`));
  const block = ttl.slice(ttl.indexOf("dataset/mod13q1>"), ttl.indexOf("dataset/mcd64a1>"));
  assert.ok(block.includes('dcat:startDate "2000-02-18"^^xsd:date'));
  assert.ok(!block.includes("dcat:endDate"), "a record still being added to has no end");
  assert.ok(ttl.includes("<https://creativecommons.org/licenses/by/4.0/>"));
  // The world's occurrence records are read (`lib/api/gbif.js`); the camera traps are not.
  assert.equal(dataset("gbif-occurrences").reader, "gbif-occurrences");
  assert.equal(dataset("snapshot-safari-kruger").reader, null);
});

test("covering takes the dataset that covers place, window and variable, and no other", () => {
  const ask = (variable, place = PLACE, start = "2001-01-01T00:00:00Z") =>
    gdw.evaluate("covering", {
      claim: { ...place, radius: 250, start, end: "2026-12-28T00:00:00Z", variables: [variable] },
      catalogue: catalogueRows("2026-12-28"),
    }).values.covering;
  assert.deepEqual(ask("normalized_difference_vegetation_index"), ["mod13q1", "myd13q1"]);
  assert.deepEqual(ask("precipitation_amount"), ["open-meteo-archive"]);
  assert.deepEqual(ask("burn_date"), ["mcd64a1"]);
  // Sightings at Skukuza: both the world's records and the park's camera traps.
  assert.deepEqual(ask("occurrence"), ["gbif-occurrences", "snapshot-safari-kruger"]);
  // The camera traps cover the park and one period: not Nairobi, and not 2024.
  assert.deepEqual(ask("occurrence", { latitude: -1.2921, longitude: 36.8219 }), ["gbif-occurrences"]);
  assert.deepEqual(ask("occurrence", PLACE, "2024-01-01T00:00:00Z"), ["gbif-occurrences"]);
  assert.deepEqual(ask("sea_surface_temperature"), []);
});

// ── reasons and assembly ───────────────────────────────────────────────────────────────

test("a reason is generated for a profile with a place, with why; none for a profile without", () => {
  const got = reasonsFor({ profile: { place: PLACE } });
  assert.deepEqual(got.map((g) => g.reason.id), ["vegetation-ahead", "season-stage", "next-capture", "ground-below", "soil-life"]);
  assert.match(got[0].why, /declares a place/);
  assert.deepEqual(reasonsFor({ profile: null }), []);
  assert.equal(R.question(paramsOf(R, { horizon_days: 60 })), "How green will this ground be in 60 days?");
  assert.equal(paramsOf(R, { horizon_days: "x", nothing: 3 }).horizon_days, 30, "a choice that is not a number, or not a parameter, changes nothing");
});

test("assembly binds every slot through the registry: readings by covering, the rest by tool", () => {
  const { ext } = run();
  assert.ok(ext.slots.every((s) => s.status === "bound"));
  const by = Object.fromEntries(ext.slots.map((s) => [s.slot, s.binding]));
  assert.deepEqual(by.place, { kind: "stated", by: "profile" });
  assert.equal(by.greenness.dataset, "mod13q1");
  assert.equal(by.greenness.chosen_by, "geodcat-ap-plus-weather.covering");
  assert.equal(by.rain.dataset, "open-meteo-archive");
  assert.equal(by.burn.dataset, "mcd64a1");
  assert.deepEqual(by.greenness_now, { kind: "tool", entry: "exchange", tool: "value-at" });
  assert.deepEqual(by.ahead_all, { kind: "tool", entry: "decisions", tool: "reference-class" });
  assert.deepEqual(ext.datasets, ["mod13q1", "open-meteo-archive", "mcd64a1"]);
  assert.deepEqual(ext.entries, ["geodcat-ap-plus-consumer", "geodcat-ap-plus-weather", "decisions", "exchange"]);
  assert.equal(ext.kept, false);

  const burn = R.slots.find((s) => s.slot === "burn");
  assert.deepEqual(windowOf(burn, "2026-12-28"), { from: null, to: "2026-12-28" });
  assert.deepEqual(windowOf({ ...burn, years: 3 }, "2026-12-28"), { from: "2023-12-28", to: "2026-12-28" });
  assert.deepEqual(windowOf(R.slots.find((s) => s.slot === "rain"), "2026-12-28"), { from: "1999-01-01", to: "2026-12-28" });
});

test("the assembled extension reads as a declaration: tools, then one shape of slots", () => {
  const text = artText(run().ext);
  assert.match(text, /^# Run-time extension\. Generated for the reason `vegetation-ahead` at -25\.01970, 31\.49690 as of 2026-12-28\./);
  assert.ok(text.includes('tool reference_class {\n  of "decisions"'));
  assert.ok(text.includes("slot greenness         : stated by dataset mod13q1 chosen by covering"));
  assert.ok(text.includes("slot rain_before       : derived by total_over(rain, as_of, days=before_days)"));
  assert.ok(text.includes("slot ahead_alike_rain  : derived by reference_class(past_alike_rain, alpha)"));
});

test("what cannot be bound is open, and says which of three things it needs", () => {
  const params = paramsOf(R);
  // No weather engine: nothing can choose a dataset.
  const blind = assemble(R, { place: PLACE, asOf: TODAY, params, gdw: null });
  const greenness = blind.slots.find((s) => s.slot === "greenness");
  assert.equal(greenness.status, "open");
  assert.match(greenness.needs, /covering/);

  const animals = {
    ...R,
    slots: [
      R.slots[0],
      R.slots[1],
      { slot: "sightings", role: "reading", variable: "occurrence", unit: "record" },
      { slot: "sea", role: "reading", variable: "sea_surface_temperature", unit: "K" },
      { slot: "balance", role: "derived", tool: "energy-balance", takes: { series: "sightings" } },
    ],
  };
  // With the whole catalogue, sightings are bound to the one covering dataset that is read.
  const whole = assemble(animals, { place: PLACE, asOf: TODAY, params, gdw }).slots.find((s) => s.slot === "sightings");
  assert.deepEqual(whole.covering, ["gbif-occurrences", "snapshot-safari-kruger"]);
  assert.equal(whole.status, "bound");
  assert.equal(whole.binding.dataset, "gbif-occurrences");

  // With only the camera traps to cover them: covered, and nothing here reads it.
  const ext = assemble(animals, { place: PLACE, asOf: TODAY, params, gdw, datasets: DATASETS.filter((d) => d.id !== "gbif-occurrences") });
  const get = (slot) => ext.slots.find((s) => s.slot === slot);
  assert.deepEqual(get("sightings").covering, ["snapshot-safari-kruger"]);
  assert.match(get("sightings").needs, /a reader for snapshot-safari-kruger: it covers this, and nothing here fetches its readings/);
  // Not covered by anything in the catalogue.
  assert.match(get("sea").needs, /a dataset in the catalogue that covers/);
  // A tool nobody declares.
  assert.match(get("balance").needs, /a registered tool named `energy-balance`/);

  // Filling: an open slot stays open, and what takes it says so.
  const filled = answer(animals, ext, { series: {}, failed: {} }, TODAY, params, dcs).slots;
  assert.equal(filled.sightings.status, "open");
  assert.equal(filled.balance.status, "open");
});

test("a slot that takes an open slot is open and names it, down the chain", () => {
  const params = paramsOf(R);
  const ext = assemble(R, { place: PLACE, asOf: TODAY, params, gdw });
  const series = recorded();
  delete series.rain;
  const { slots } = answer(R, ext, { series, failed: { rain: "Open-Meteo did not answer (timed out)." } }, TODAY, params, dcs);
  assert.match(slots.rain.needs, /timed out/);
  assert.equal(slots.rain_before.blocked_by, "rain");
  assert.equal(slots.past_alike_rain.blocked_by, "rain");
  assert.equal(slots.ahead_alike_rain.blocked_by, "past_alike_rain");
  // The estimates that do not need rain are untouched.
  assert.equal(slots.ahead_all.status, "estimated");
  assert.equal(slots.ahead_alike_green.status, "estimated");
});

test("readAll asks for each bound reading once, with its window, and keeps a failure as a sentence", async () => {
  const { ext } = run();
  const series = recorded();
  const asked = [];
  const read = await readAll(ext, async (id, place, window) => {
    asked.push([id, window.from, window.to, place.latitude]);
    if (id === "mcd64a1") throw new Error("the service timed out");
    return id === "mod13q1" ? series.greenness : series.rain;
  });
  assert.deepEqual(asked.sort(), [
    ["mcd64a1", null, TODAY, PLACE.latitude],
    ["mod13q1", null, TODAY, PLACE.latitude],
    ["open-meteo-archive", "1999-01-01", TODAY, PLACE.latitude],
  ]);
  assert.deepEqual(Object.keys(read.series).sort(), ["greenness", "rain"]);
  assert.equal(read.failed.burn, "the service timed out");
});

// ── arithmetic on a series ─────────────────────────────────────────────────────────────

test("a reading is known only once its period, and the provider's delay, have passed", () => {
  const s = { period_days: 16, lag_days: 0, variable: "v", rows: [["2026-11-01", 0.3], ["2026-11-17", 0.4]] };
  assert.equal(knownAt(s, "2026-11-17", "2026-12-01"), false, "its sixteen days end on 2 December");
  assert.equal(knownAt(s, "2026-11-17", "2026-12-02"), true);
  assert.equal(knownFrom(s, "2026-11-17"), "2026-12-02");
  assert.equal(valueAt(s, "2026-12-01").date, "2026-11-01");
  assert.equal(valueAt(s, "2026-12-02").date, "2026-11-17");

  assert.equal(lagOn(s, "2026-12-28"), 26);
  const late = { ...s, lag_days: 26 };
  assert.equal(valueAt(late, "2026-12-27").date, "2026-11-01");
  assert.equal(valueAt(late, "2026-12-28").date, "2026-11-17");
  assert.equal(valueAt(late, "2026-11-01").value, null);
  assert.match(valueAt(late, "2026-11-01").needs, /complete by 2026-11-01/);

  assert.deepEqual(readingFor(s, "2026-11-16"), { date: "2026-11-01", value: 0.3 });
  assert.deepEqual(readingFor(s, "2026-12-02"), { date: "2026-11-17", value: 0.4 });
  assert.equal(readingFor(s, "2026-12-03"), null, "no reading stands for a day after the last period");
  assert.equal(readingFor(s, "2026-10-31"), null);
});

test("a total over a window with days missing is not given", () => {
  const rows = [];
  for (let i = 0; i < 30; i += 1) rows.push([addDays("2026-01-01", i), 1]);
  const full = { period_days: 1, variable: "rain", rows };
  assert.deepEqual(totalOver(full, "2026-01-30", 10), { value: 10, have: 10, days: 10, from: "2026-01-21", to: "2026-01-30" });
  // Eight days behind: the window ends on the last day known.
  assert.equal(totalOver({ ...full, lag_days: 8 }, "2026-02-07", 10).to, "2026-01-30");
  const holed = { ...full, rows: rows.filter((_, i) => i % 3 !== 0) };
  const r = totalOver(holed, "2026-01-30", 10);
  assert.equal(r.value, null);
  assert.match(r.needs, /10 days of rain up to 2026-01-30; [67] were read/);
});

test("the same time of earlier years, from what was known on the day asked", () => {
  assert.equal(yearsBefore("2024-02-29", 1), "2023-02-28");
  assert.equal(yearsBefore("2024-02-29", 4), "2020-02-29");
  const g = recorded().greenness;
  const asOf = "2015-06-30";
  const r = sameTimeOfYear(g, asOf, 30);
  assert.equal(r.target, "2015-07-30");
  assert.equal(r.past[0].years_back, 1);
  assert.equal(r.past.length + r.missing, 15, "2000 to 2014");
  for (const p of r.past) {
    assert.ok(knownAt(g, p.date, asOf), `${p.date} was known on ${asOf}`);
    const d = dayOf(yearsBefore(r.target, p.years_back)) - dayOf(p.date);
    assert.ok(d >= 0 && d < 16, "the reading's period holds the target's day of that year");
  }
});

test("years alike are chosen by a measure, nearest first, and never without this year's", () => {
  const past = [1, 2, 3, 4].map((k) => ({ years_back: k, date: `${2026 - k}-01-01`, value: k / 10 }));
  const measure = (k) => [50, 80, 10, 55, 49][k];
  const r = yearsAlike(past, measure, 2);
  assert.equal(r.now, 50);
  assert.deepEqual(r.past.map((p) => p.years_back), [4, 3]);
  assert.equal(r.measured, 4);
  assert.deepEqual(yearsAlike(past, (k) => (k === 0 ? null : 1), 2), { now: null, past: [], measured: 0 });
  // A year with no measure is left out, not scored as zero.
  assert.deepEqual(yearsAlike(past, (k) => (k === 3 ? null : measure(k)), 4).past.map((p) => p.years_back), [4, 1, 2]);
});

// ── the decisions engine ───────────────────────────────────────────────────────────────

test("the vendored decisions engine is the build its record names, and answers as the tool does", () => {
  const sha = (rel) => createHash("sha256").update(bytes(rel)).digest("hex");
  assert.equal(sha("../../../public/dcs/dcs_wasm_bg.wasm"), ENGINE_BUILD.sha256["dcs_wasm_bg.wasm"]);
  assert.equal(sha("../../../public/dcs/dcs_wasm.js"), ENGINE_BUILD.sha256["dcs_wasm.js"]);

  // The tool's own example (`decisions call describe`), and what the command line prints for it.
  const out = dcs.referenceClass({ past: [34, 51, 28, 45, 39, 62, 30, 41, 37], alpha: 0.2, unit: "s" });
  assert.deepEqual(out.estimate, { basis: "forecast", coverage: 0.8, high: 62, high_basis: "forecast", low: 28, low_basis: "forecast" });
  const few = dcs.referenceClass({ past: [34, 51, 28], alpha: 0.2 });
  assert.equal(few.estimate, null);
  assert.equal(few.sentence, "unsupported: plan; needs 6 more past totals of this kind of task: this error budget needs 9 in all, and the request gave 3");
  assert.equal(fewest(dcs, 0.2), 9);
  assert.throws(() => dcs.referenceClass({ past: [0.3, -0.1, 0.2], alpha: 0.2 }), (e) => e instanceof DecisionsError && e.code === "invalid");
  assert.throws(() => dcs.call("nope"), (e) => e.code === "unknown_op");
  assert.deepEqual(dcs.coverage([{ low: 10, high: 20, actual: 15 }, { low: 10, high: 20, actual: 24 }, { low: 5, high: 8, actual: 4 }]).hits, ["within", "above", "below"]);
});

// ── the run, on the record of Skukuza ──────────────────────────────────────────────────

test("Skukuza as of 28 December 2026: every slot is filled, from readings as late as they were", () => {
  const { slots, target, read } = run();
  assert.equal(target, "2027-01-27");
  assert.equal(read.series.greenness.lag_days, 26);
  assert.equal(read.series.rain.lag_days, 8);
  assert.ok(Object.values(slots).every((s) => s.status !== "open"));

  assert.equal(slots.greenness.readings, 607);
  assert.deepEqual(slots.greenness.dropped, { cloud: 9, snow: 0, fill: 0 });
  assert.deepEqual([slots.greenness_now.value, slots.greenness_now.date, slots.greenness_now.age_days], [0.3855, "2026-11-17", 41]);
  assert.equal(Math.round(slots.rain_before.value * 10) / 10, 86.4);
  assert.deepEqual([slots.rain_before.from, slots.rain_before.to], ["2026-09-22", "2026-12-20"]);
  assert.equal(slots.last_burn.value, "2024-07-24");
  assert.equal(slots.past_same_time.count, 25);
  assert.equal(slots.past_same_time.missing, 1);
  assert.equal(slots.past_alike_rain.count, 13);
  assert.equal(slots.past_alike_green.of, 25);

  assert.deepEqual([slots.ahead_all.low, slots.ahead_all.high, slots.ahead_all.records], [0.3972, 0.7285, 25]);
  assert.deepEqual([slots.ahead_alike_rain.low, slots.ahead_alike_rain.high, slots.ahead_alike_rain.records], [0.393, 0.7285, 13]);
  assert.equal(slots.ahead_all.basis, "forecast");
});

test("an estimate is recomputable from the record by sorting, without the engine", () => {
  const { slots, params } = run();
  for (const [estimate, past] of [["ahead_all", "past_same_time"], ["ahead_alike_rain", "past_alike_rain"], ["ahead_alike_green", "past_alike_green"]]) {
    const sorted = slots[past].past.map((p) => p.value).sort((a, b) => a - b);
    const m = sorted.length + 1;
    const j = Math.floor((params.alpha / 2) * m + 1e-9);
    const k = Math.ceil((1 - params.alpha / 2) * m - 1e-9);
    assert.equal(slots[estimate].low, sorted[j - 1], `${estimate}: the low end is the ${j}th smallest of ${sorted.length}`);
    assert.equal(slots[estimate].high, sorted[k - 1], `${estimate}: the high end is the ${k}th smallest`);
    assert.ok(Math.abs(slots[estimate].coverage - (k - j) / m) < 1e-12);
  }
});

test("asked of an earlier day, the answer uses nothing later, and what then happened can be read", () => {
  const asOf = "2016-01-15";
  const { slots, target, read } = run(asOf);
  const g = read.series.greenness;
  assert.equal(target, "2016-02-14");
  assert.ok(slots.greenness_now.date < asOf);
  assert.ok(knownAt(g, slots.greenness_now.date, asOf));
  for (const name of ["past_same_time", "past_alike_rain", "past_alike_green"]) {
    for (const p of slots[name].past) assert.ok(knownAt(g, p.date, asOf), `${name}: ${p.date}`);
  }
  assert.ok(slots.rain_before.to <= asOf);
  assert.equal(slots.last_burn.value, "2013-10-01");
  // The drought season: what was read on the target day lay below every class's interval.
  const happened = readingFor(g, target);
  assert.equal(happened.date, "2016-02-02");
  assert.ok(happened.value < slots.ahead_all.low, `${happened.value} is below ${slots.ahead_all.low}`);
});

test("with too few earlier years the engine declines, and the slot is open with its sentence", () => {
  const { slots } = run("2005-06-30");
  assert.equal(slots.ahead_all.status, "open");
  assert.match(slots.ahead_all.needs, /more earlier years: this error budget needs 9 and there are [45]/);
  assert.match(slots.ahead_all.sentence, /^unsupported: plan; needs/);
  const v = verdict(R, slots, null, paramsOf(R));
  assert.equal(v.status, "open");
  assert.equal(v.needs.length, 3);
});

// ── the check and the verdict ──────────────────────────────────────────────────────────

test("the check asks the same question of every past day, and no forecast saw its own answer", () => {
  const { ext, read, params, slots } = run();
  const c = check(R, ext, read, params, dcs);
  assert.equal(c.classes.ahead_all.total, 393);
  assert.equal(c.classes.ahead_all.within, 334);
  assert.equal(c.classes.ahead_alike_rain.total, 393);
  assert.equal(c.classes.ahead_alike_green.total, 389);
  assert.ok(c.classes.ahead_all.declined > 190, "the early years have too few earlier years");
  for (const k of R.goal.among) {
    const x = c.classes[k];
    assert.equal(x.within + x.below + x.above, x.total);
    assert.ok(x.rate >= 0.8, `${k} held ${x.rate}`);
  }
  // Narrower than every earlier year, and still within budget: that is what choosing years buys.
  assert.ok(c.classes.ahead_alike_rain.median_width < c.classes.ahead_all.median_width);

  const g = read.series.greenness;
  for (const r of c.rows) {
    assert.ok(r.target > r.as_of);
    assert.ok(!knownAt(g, readingFor(g, r.target).date, r.as_of), "the target's reading was not known when the forecast was made");
    assert.ok(["within", "below", "above"].includes(r.hit));
    assert.equal(r.hit, r.actual < r.low ? "below" : r.actual > r.high ? "above" : "within");
  }

  const v = verdict(R, slots, c, params);
  assert.equal(v.status, "answered");
  assert.equal(v.slot, "ahead_alike_rain");
  assert.deepEqual([v.low, v.high], [0.393, 0.7285]);
  assert.match(v.sentence, /^Between 0\.393 and 0\.729, from the earlier years nearest in rain over the days before \(13 of them\)\. Asked of 393 past days on this ground, such an interval held 82% of the time; it promises 80%\.$/);
  assert.equal(v.statements.length, 3);
  assert.ok(v.statements.every((s) => s.kept === true));
});

test("the verdict is a rule: the narrowest that kept its budget, else not held, else open", () => {
  const params = paramsOf(R);
  const est = (low, high) => ({ status: "estimated", low, high, coverage: 0.85, records: 13, class: "some years" });
  const slots = { ahead_alike_green: est(0.3, 0.5), ahead_alike_rain: est(0.25, 0.6), ahead_all: est(0.2, 0.7) };
  const cls = (rate, width, total = 100) => ({ total, within: Math.round(rate * total), below: 0, above: total - Math.round(rate * total), rate, median_width: width });

  // The narrowest missed its budget: the next narrowest that kept it is taken.
  let v = verdict(R, slots, { classes: { ahead_alike_green: cls(0.7, 0.2), ahead_alike_rain: cls(0.82, 0.35), ahead_all: cls(0.9, 0.5) } }, params);
  assert.deepEqual([v.status, v.slot], ["answered", "ahead_alike_rain"]);
  assert.equal(v.statements.find((s) => s.slot === "ahead_alike_green").kept, false);

  // None kept it: shown, and said to have missed more often than it promises.
  v = verdict(R, slots, { classes: { ahead_alike_green: cls(0.7, 0.2), ahead_alike_rain: cls(0.75, 0.35), ahead_all: cls(0.79, 0.5) } }, params);
  assert.deepEqual([v.status, v.slot], ["not-held", "ahead_all"]);
  assert.match(v.sentence, /held 79% of the time and promises 80%: it has missed more often than it says/);

  // Too few past forecasts is not "kept".
  v = verdict(R, slots, { classes: { ahead_all: cls(1, 0.5, MIN_CHECKS - 1) } }, params);
  assert.equal(v.status, "not-held");
  assert.match(v.sentence, /Only 29 past days could be checked/);

  // Not checked at all.
  v = verdict(R, slots, null, params);
  assert.equal(v.status, "unchecked");
  assert.match(v.sentence, /has not been held to the past/);

  // Nothing estimated.
  v = verdict(R, { ahead_all: { status: "open", needs: "5 more earlier years" } }, null, params);
  assert.equal(v.status, "open");
  assert.deepEqual(v.needs, ["ahead_alike_green: not assembled", "ahead_alike_rain: not assembled", "ahead_all: 5 more earlier years"]);
});

test("the record holds what the estimate was given, and survives being written out", () => {
  const { ext, read, params, slots, target } = run();
  const c = check(R, ext, read, params, dcs);
  const v = verdict(R, slots, c, params);
  const rec = JSON.parse(JSON.stringify(record({ reason: R, extension: ext, params, slots, target, verdict: v, check: c, builds: { decisions: ENGINE_BUILD.commit }, made: "2026-12-28T12:00:00Z" })));
  assert.equal(rec.kind, "olduvai-reason-run");
  assert.equal(rec.question, "How green will this ground be in 30 days?");
  assert.equal(rec.extension.kept, false);
  assert.deepEqual(rec.extension.tools.sort(), ["decisions.reference-class", "exchange.latest-event", "exchange.same-time-of-year", "exchange.total-over", "exchange.value-at", "exchange.years-alike", "geodcat-ap-plus-weather.covering"]);
  assert.equal(rec.slots.past_alike_rain.past.length, 13);
  assert.equal(rec.slots.greenness.fnv1a.length, 8);
  assert.equal(rec.verdict.slot, "ahead_alike_rain");
  assert.equal(rec.check.classes.ahead_all.total, 393);
  assert.equal(rec.check.rows, undefined, "the record keeps the count of the check, not its four hundred rows");
  assert.equal(rec.builds.decisions, ENGINE_BUILD.commit);
});

// ── the readers' parsing ───────────────────────────────────────────────────────────────

test("a year of a product is asked in ranges of at most ten layers, and only where layers can be", () => {
  const now = new Date("2026-12-28T00:00:00Z");
  const at = { latitude: -25.0197, longitude: 31.4969 };
  const g = modisUrls("mod13q1", { ...at, year: 2016 }, now);
  assert.equal(g.length, 6, "two bands, three ranges");
  assert.ok(g[0].url.includes("/MOD13Q1/subset?latitude=-25.0197&longitude=31.4969&band=250m_16_days_NDVI&startDate=A2016001&endDate=A2016150"));
  assert.ok(g.every((u) => !u.may_be_empty));
  // The burn product began in November 2000: its first range of that year holds nothing.
  assert.deepEqual(modisUrls("mcd64a1", { ...at, year: 2000 }, now).map((u) => u.url.match(/startDate=(A\d+)/)[1]), ["A2000281"]);
  // The range in progress may have nothing out yet; one wholly ahead is not asked for.
  const thisYear = modisUrls("mod13q1", { ...at, year: 2026 }, now).filter((u) => u.band.endsWith("NDVI"));
  assert.deepEqual(thisYear.map((u) => u.may_be_empty), [false, false, true]);
  assert.equal(modisUrls("mod13q1", { ...at, year: 2026 }, new Date("2026-03-01T00:00:00Z")).length, 2);

  assert.equal(unsettled(2026, now), true);
  assert.equal(unsettled(2025, now), false);
  assert.equal(unsettled(2025, new Date("2026-02-10T00:00:00Z")), true, "last year's final composites are still coming out in February");
});

test("greenness is scaled, and a composite that is not a clear view is dropped and counted", () => {
  const body = (data) => ({ scale: "0.0001", cellsize: 231.656358264, xllcorner: "3173460.43", yllcorner: "-2782192.83", subset: data.map(([d, v]) => ({ calendar_date: d, data: [v] })) });
  const ndvi = parseSubset(body([["2016-01-01", 2941], ["2016-01-17", 3712], ["2016-02-02", 2701], ["2016-02-18", -3000], ["2016-03-05", 2900]]));
  const flags = parseSubset({ ...body([["2016-01-01", 0], ["2016-01-17", 1], ["2016-02-02", 3], ["2016-02-18", -1]]), scale: "1" });
  assert.equal(ndvi.cell.size_m, 231.656358264);
  const got = greennessRows(ndvi, flags);
  assert.deepEqual(got.rows, [["2016-01-01", 0.2941], ["2016-01-17", 0.3712]]);
  assert.deepEqual(got.dropped, { cloud: 1, snow: 0, fill: 2 }, "a composite with no flag at all is not taken on trust");
  assert.throws(() => parseSubset("Number of dates exceeds limit"), /Number of dates/);
});

test("a burn layer gives the day the cell burnt, none, or nothing where it could not be mapped", () => {
  const burn = { scale: 1, rows: [["2024-06-01", 0], ["2024-07-01", 206], ["2024-08-01", -1], ["2024-09-01", null]] };
  assert.deepEqual(burnRows(burn), { rows: [["2024-06-01", null], ["2024-07-01", "2024-07-24"]], dropped: { unmapped: 2 } });
  assert.deepEqual(archiveRows({ daily: { time: ["2026-12-18", "2026-12-19", "2026-12-20"], precipitation_sum: [0, null, 4.2] } }, "precipitation_sum"), {
    rows: [["2026-12-18", 0], ["2026-12-20", 4.2]],
    dropped: { missing: 1 },
  });
  assert.throws(() => archiveRows({ error: true }, "precipitation_sum"), /without daily values/);
});

// ── the views ──────────────────────────────────────────────────────────────────────────

test("the views draw fields their tables have, and colour each reading by its part", () => {
  const { slots, read, ext, params } = run();
  const rows = readingRows(read.series.greenness, { given: slots.past_alike_rain.past, sameTime: slots.past_same_time.past, asOf: TODAY });
  assert.equal(rows.length, 607);
  const count = (part) => rows.filter((r) => r.part === part).length;
  assert.equal(count("given to the estimate"), 13);
  assert.equal(count("target's time of year"), 12);
  assert.ok(count("last twelve months") > 15);
  const spec = readingSpec(rows);
  for (const v of spec.views) for (const f of [v.x, v.y, v.field, v.color].filter(Boolean)) assert.ok(spec.fields[f], `${v.id} draws ${f}`);

  const c = check(R, ext, read, params, dcs);
  const labels = Object.fromEntries(R.slots.filter((s) => s.role === "estimated").map((s) => [s.slot, s.class]));
  const crows = checkRows(c, labels);
  assert.equal(crows.length, 393 + 393 + 389);
  assert.equal(new Set(crows.map((r) => r.forecast)).size, crows.length, "the key is unique");
  assert.ok(crows.every((r) => (r.hit === "within") === (r.miss === 0)));
  const cspec = checkSpec(crows);
  for (const v of cspec.views) for (const f of [v.x, v.y, v.field, v.color].filter(Boolean)) assert.ok(cspec.fields[f], `${v.id} draws ${f}`);
  assert.deepEqual([...cspec.fields.class.domain].sort(), ["every earlier year", "the earlier years nearest in greenness now", "the earlier years nearest in rain over the days before"]);
});
