/**
 * The two reasons about cycles, run on readings recorded for the example place.
 *
 * `fixtures/skukuza-cycles.json` holds what the readers gave on 29 December 2026 for
 * Skukuza: greenness from Terra and Aqua with the day each composite was taken, surface
 * temperature passes from both since 2012 with their hours, and every Sentinel-2 capture
 * since February 2022. ⚠️ The captures are recorded on the terrain's coarsest level (8 × 8
 * cells, each the mean of sixteen of the cells the reader sums into), to keep the file
 * small; the reason does not care how many cells the ground has. Rain is the other
 * fixture's, recorded a day earlier.
 *
 * Both engines are the real ones, started under Node as in `reason.test.mjs`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as gdwGlue from "../../../public/gdw/gdw_wasm.js";
import * as dcsGlue from "../../../public/dcs/dcs_wasm.js";
import { wrap as wrapGdw } from "../gdw/engine.js";
import { wrap as wrapDcs } from "../dcs/engine.js";
import { catalogueRows, dataset } from "../registry/catalogue.js";
import { findTool } from "../registry/extensions.js";
import { artText, assemble } from "./assemble.js";
import { checkOf, verdictOf } from "./kinds.js";
import { capturesSeries } from "./read.js";
import { paramsOf, reason } from "./reasons.js";
import { answer, joined, record } from "./run.js";
import { addDays, knownAt, lagOn } from "./series.js";

const bytes = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)));
gdwGlue.initSync({ module: bytes("../../../public/gdw/gdw_wasm_bg.wasm") });
dcsGlue.initSync({ module: bytes("../../../public/dcs/dcs_wasm_bg.wasm") });
const gdw = wrapGdw(gdwGlue);
const dcs = wrapDcs(dcsGlue);

const TODAY = "2026-12-29";
const fx = JSON.parse(bytes("./fixtures/skukuza-cycles.json").toString("utf8"));
const other = JSON.parse(bytes("./fixtures/skukuza.json").toString("utf8"));
const PLACE = fx.place;

function part(id, got) {
  const d = dataset(id);
  const variable = d.provides[0];
  const s = { dataset: id, variable, unit: d.carries[variable].unit, period_days: d.period_days, rows: got.rows, dropped: got.dropped, cell: null };
  s.lag_days = lagOn(s, TODAY);
  return s;
}

/** The recorded series, as the page's reader would hand them over on `TODAY`. */
function recorded() {
  const rain = { ...other.rain, rows: other.rain.values.map((v, i) => [addDays(other.rain.first, i), v]) };
  delete rain.values;
  rain.lag_days = lagOn(rain, TODAY);
  const d = dataset("sentinel-2-l2a");
  const captures = capturesSeries(
    { dataset: d.id, variable: d.provides[0], unit: "1", period_days: d.period_days },
    [{ captures: fx.captures.captures.map((c) => ({ ...c })), grid: fx.captures.grid, tile: fx.captures.tile }],
    TODAY
  );
  return {
    greenness: joined(Object.entries(fx.greenness).map(([id, got]) => part(id, got))),
    passes: joined(Object.entries(fx.passes).map(([id, got]) => part(id, got))),
    captures,
    rain,
  };
}

function run(id, asOf = TODAY) {
  const r = reason(id);
  const params = paramsOf(r);
  const ext = assemble(r, { place: PLACE, asOf, params, gdw });
  const all = recorded();
  const series = Object.fromEntries(ext.slots.filter((s) => s.role === "reading").map((s) => [s.slot, all[s.slot]]));
  const read = { series, failed: {} };
  const a = answer(r, ext, read, asOf, params, dcs);
  const checked = checkOf(r, ext, read, a.slots, params, dcs);
  return { r, params, ext, read, ...a, checked, verdict: verdictOf(r, a.slots, checked, params) };
}

// ── assembly ─────────────────────────────────────────────────────────────────────────────

test("a slot that says all takes every satellite that reads the quantity, and a tool that asks an engine brings its tool in", () => {
  const { ext } = run("season-stage");
  const by = Object.fromEntries(ext.slots.map((s) => [s.slot, s]));
  assert.deepEqual(by.greenness.binding.datasets, ["mod13q1", "myd13q1"]);
  assert.deepEqual(by.passes.binding.datasets, ["mod11a2", "myd11a2"]);
  assert.equal(by.stage_by_day.binding.entry, "exchange-cycles");
  assert.ok(ext.datasets.includes("myd11a2"));
  assert.ok(ext.tools.some((t) => t.entry === "decisions" && t.name === "reference-class"), "the engine whose bands the stage rests on is named");
  assert.ok(ext.entries.includes("exchange-cycles") && ext.entries.includes("decisions"));
  const art = artText(ext);
  assert.match(art, /stated by dataset mod13q1 and myd13q1 chosen by covering/);
  assert.match(art, /derived by stage_from_reading\(day_cycles, season_start, as_of, alpha, half_band=swing_band\)/);
  assert.ok(findTool("predict-capture").tool.asks.includes("coverage-monitor"));
});

test("a dataset that had not begun is left out of the catalogue on an earlier day, so covering still answers", () => {
  assert.ok(catalogueRows(TODAY).some((r) => r.dataset === "sentinel-2-l2a"));
  assert.ok(!catalogueRows("2016-01-15").some((r) => r.dataset === "sentinel-2-l2a"));
  assert.ok(!catalogueRows("2001-06-01").some((r) => r.dataset === "myd13q1"), "Aqua had not flown");
  assert.ok(catalogueRows("2001-06-01").some((r) => r.dataset === "copernicus-glo30"), "a finished survey is listed whatever the day");
  // The estimate reason, whose readings all go back that far, still binds on that day.
  const v = reason("vegetation-ahead");
  const bound = assemble(v, { place: PLACE, asOf: "2016-01-15", params: paramsOf(v), gdw });
  assert.equal(bound.slots.find((s) => s.slot === "greenness").binding.dataset, "mod13q1");
  // A reason whose window begins after the day asked for is refused by the engine, in its words.
  const r = reason("next-capture");
  const early = assemble(r, { place: PLACE, asOf: "2016-01-15", params: paramsOf(r), gdw });
  const captures = early.slots.find((s) => s.slot === "captures");
  assert.equal(captures.status, "open");
  assert.equal(captures.needs, "an answer from `covering`");
  assert.equal(typeof captures.sentence, "string");
});

// ── where the season stands ──────────────────────────────────────────────────────────────

test("today the season has not started, and the answer says against what", () => {
  const { slots, verdict: v, read } = run("season-stage");
  const start = slots.season_start;
  assert.equal(start.status, "derived");
  assert.equal(start.started, false);
  assert.equal(start.season_from, "2026-09-07");
  assert.equal(start.newest, "2026-11-20");
  assert.equal(start.earlier, 26);
  assert.equal(start.started_by_now, 19);
  assert.deepEqual(start.usual, { low: 35, high: 101 });
  assert.equal(slots.count.status, "open");
  assert.equal(slots.count.not_started, true);
  assert.equal(slots.stage_by_colour.status, "open");
  assert.equal(v.status, "not-started");
  assert.match(v.sentence, /^As of the newest reading \(20 Nov 2026, day 74 after the year's low point\) this season has not started/);
  assert.match(v.sentence, /By this day, 19 of 26 earlier seasons had started\./);

  // The year itself, from 26 years of readings each at the day it was taken.
  const year = slots.year_of_greenness;
  assert.equal(year.peak_day, "8 Feb");
  assert.equal(year.trough_day, "7 Sept");
  assert.ok(year.cycle.swing.value > 0.33 && year.cycle.swing.value < 0.37);
  assert.equal(year.cycle.cov, undefined, "the covariance stays out of the slot");
  assert.ok(read.made.year_of_greenness.cov, "and is kept for the page");
});

test("each satellite's readings count as known by its own delay, not by the slower one's", () => {
  const all = recorded();
  const g = all.greenness;
  assert.ok(g.parts.mod13q1.lag_days !== g.parts.myd13q1.lag_days, "the two are not equally late");
  assert.equal(g.lag_days, Math.max(g.parts.mod13q1.lag_days, g.parts.myd13q1.lag_days));
  const newestByPart = Object.values(g.parts).map((p) => p.rows[p.rows.length - 1][0]).sort().pop();
  const byJoined = g.rows.filter((r) => knownAt(g, r[0], TODAY)).pop()[0];
  assert.ok(byJoined < newestByPart, "judged by the slower one, the newest reading would be hidden");
  // The reason reads the newest there is: taken on 20 November, in a period that began earlier.
  const { slots } = run("season-stage");
  assert.equal(slots.season_start.newest, "2026-11-20");
  assert.ok(slots.season_start.newest > byJoined);
});

test("the day's cycle is fitted through the passes of both satellites, period by period", () => {
  const { slots, read } = run("season-stage");
  const d = slots.day_cycles;
  assert.equal(d.status, "derived");
  assert.ok(d.readings > 600);
  assert.ok(d.four_pass > 0.85 * d.readings, "most periods have all four passes");
  assert.ok(d.median_misfit > 0.5 && d.median_misfit < 3, `four passes lie ${d.median_misfit} K from one wave`);
  const rows = read.series.day_cycles.rows;
  const peaks = rows.map((r) => r[3]);
  const inAfternoon = peaks.filter((h) => h >= 11 && h <= 15.5).length / peaks.length;
  assert.ok(inAfternoon > 0.9, `the surface peaks after noon in ${Math.round(inAfternoon * 100)}% of periods`);
  // Dry-season days swing further than wet-season days: the short cycle carries the long one.
  const month = (r) => Number(r[0].slice(5, 7));
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const dry = mean(rows.filter((r) => month(r) >= 8 && month(r) <= 10).map((r) => r[1]));
  const wet = mean(rows.filter((r) => month(r) <= 2).map((r) => r[1]));
  assert.ok(dry > wet + 5, `the day swings ${dry.toFixed(1)} K in the dry months and ${wet.toFixed(1)} K in the wet`);
});

test("asked of last March, the count places the season within a week; colour and the day's shape fit it, loosely", () => {
  const asOf = "2026-03-01";
  const { slots, verdict: v, checked, read } = run("season-stage", asOf);
  const count = slots.count;
  assert.equal(count.status, "derived");
  assert.deepEqual([count.start_low, count.start_high], ["2025-11-20", "2025-11-27"]);
  assert.deepEqual([count.low, count.high], [65, 72]);
  assert.equal(count.on, "2026-01-31");
  assert.ok(count.on < asOf);
  assert.deepEqual([count.today_low, count.today_high], [94, 101]);

  const colour = slots.stage_by_colour;
  const day = slots.stage_by_day;
  assert.equal(colour.status, "estimated");
  assert.equal(colour.fits, true);
  assert.equal(day.fits, true);
  assert.equal(colour.seasons, 25);
  assert.ok(colour.reading_on <= asOf && day.reading_on <= asOf, "nothing later than the day asked for is read");
  // ⭐ The point of the count: it is far tighter than what the ground looks like.
  assert.ok(colour.width_days > 10 * (count.high - count.low), `colour fits ${colour.width_days} days, the count spans ${count.high - count.low}`);
  assert.ok(day.width_days > 10 * (count.high - count.low));
  assert.ok(colour.ranges.length >= 2, "and colour places the season more than once");

  assert.equal(v.status, "agree");
  assert.equal(v.low, 65);
  assert.equal(v.high, 72);
  assert.match(v.sentence, /^Day 65 to 72 of the season on 31 Jan 2026, counted from a start between 20 Nov 2025 and 27 Nov 2025\. The colour fits it\. The shape of the day fits it\.$/);
  assert.equal(v.statements.length, 2);
  assert.match(v.statements[0].text, /in \d+ earlier seasons it fitted the count in \d+% of \d+ readings and placed the season to within \d+ days$/);

  const c = checked.classes;
  assert.ok(c.stage_by_colour.total > 300 && c.stage_by_colour.rate > 0.8);
  assert.ok(c.stage_by_day.total > 100);
  assert.ok(c.count.median_width < 20);
  assert.ok(c.stage_by_colour.median_width > 5 * c.count.median_width, "in earlier seasons too");
  assert.ok(checked.rows.every((r) => r.as_of <= asOf || read.series.greenness.rows.some((g) => g[0] <= asOf)));
});

test("too few earlier seasons leave a reading open with what it needs, and the count stands alone", () => {
  // In early 2016 the passes go back four seasons: the engine declines every day of the season.
  const { slots, verdict: v } = run("season-stage", "2016-02-01");
  assert.equal(slots.count.status, "derived");
  assert.deepEqual([slots.count.start_low, slots.count.start_high], ["2015-12-06", "2015-12-16"], "the drought season started in December");
  assert.equal(slots.stage_by_colour.status, "estimated");
  assert.equal(slots.stage_by_day.status, "open");
  assert.match(slots.stage_by_day.needs, /more earlier seasons with a start and readings of day_swing_of_surface_temperature: there are 4/);
  assert.equal(v.status, "agree");
  assert.match(v.sentence, /The colour fits it\.$/);
  assert.equal(v.statements[1].status, "open");
});

// ── the next capture ─────────────────────────────────────────────────────────────────────

test("the next capture is named to the second, from a satellite that has kept its repeat", () => {
  const { slots, target } = run("next-capture");
  const p = slots.passes_ahead;
  assert.equal(p.status, "derived");
  assert.equal(p.next.time, "2027-01-02T08:07:03.229Z");
  assert.equal(p.next.platform, "sentinel-2b");
  assert.ok(p.next.kept_within_s < 10 && p.next.gaps_checked > 150);
  const a = p.groups.find((g) => g.platform === "sentinel-2a");
  assert.equal(a.live, false);
  assert.ok(a.kept_within_s > 3600, "the satellite on no fixed plan is listed and not used");
  assert.equal(p.listed, 382);
  assert.equal(target, "2027-01-02");
});

test("every cell of the ground gets a prediction and a band, and the newest capture is held to its own", () => {
  const { slots, verdict: v, checked, read } = run("next-capture");
  const e = slots.prediction;
  assert.equal(e.status, "estimated");
  assert.equal(e.cells, 64);
  assert.equal(e.banded_cells, 64);
  assert.ok(e.low < e.median && e.median < e.high);
  assert.ok(e.low > 0.2 && e.high < 0.6, `${e.low} to ${e.high}`);
  assert.equal(e.due, "2027-01-02T08:07:03.229Z");
  assert.equal(e.coverage, 0.8);
  assert.equal(e.newest.id, "S2C_36JUT_20261228_0_L2A");
  assert.equal(e.newest.within + e.newest.below + e.newest.above + e.newest.unread + e.newest.unbanded, 64);
  assert.equal(e.happened, null, "the capture asked about has not been taken");
  assert.ok(e.tau_days > 0, "a miss lasts: carrying it forward beat not carrying it");

  const made = read.made.prediction;
  assert.equal(made.newest.status.length, 64);
  assert.equal(made.next.predicted.length, 64);
  assert.ok(made.rows.every((r) => r.time <= `${TODAY}T23:59:59Z`));
  assert.ok(Date.parse(made.predicted_from) - Date.parse(made.first) >= 2 * 365 * 86400000, "the first two years are history only");

  const c = checked.classes.prediction;
  assert.ok(c.total >= 30, `${c.total} blind predictions were held to a band`);
  assert.equal(c.within + c.below + c.above, c.total);
  assert.equal(checked.rows.length, c.total);
  assert.ok(["answered", "not-held"].includes(v.status));
  assert.equal(v.status === "answered", c.rate >= 0.8, "answered exactly when the band kept its budget");
  assert.match(v.sentence, /^The next capture is due on 2 Jan 2027 at 08:07:03 UTC, by Sentinel-2B, which has returned to this ground every 10 days to within [\d.]+ s\. Over the 64 cells of the ground, greenness is predicted between/);
  assert.match(v.sentence, /The newest capture \(28 Dec 2026\) was predicted before it was read: \d+ of its 64 cells fell outside their bands/);
});

test("asked of an earlier day, the capture that was next has since come, and is held to the prediction", () => {
  const asOf = "2026-12-20";
  const { slots, read, target } = run("next-capture", asOf);
  const e = slots.prediction;
  assert.equal(e.due.slice(0, 19), "2026-12-23T08:07:03");
  assert.equal(target, "2026-12-23");
  assert.equal(e.newest.id, "S2C_36JUT_20261218_0_L2A", "the newest capture known that day");
  assert.equal(e.happened.id, "S2B_36JUT_20261223_0_L2A");
  // ⭐ The instant was named three days ahead; the satellite came within a second of it.
  assert.ok(Math.abs(Date.parse(e.due) - Date.parse(e.happened.time)) < 1000, `${e.due} against ${e.happened.time}`);
  assert.equal(e.happened.within + e.happened.below + e.happened.above + e.happened.unread + e.happened.unbanded, 64);
  assert.equal(typeof e.happened.window_actual, "number");
  const made = read.made.prediction;
  assert.ok(made.rows.every((r) => r.time <= `${asOf}T23:59:59Z`), "no later capture was used");
  assert.ok(e.captures_used < run("next-capture").slots.prediction.captures_used);
});

test("the record of a run holds no cell arrays and can be written down", () => {
  for (const id of ["season-stage", "next-capture"]) {
    const { r, ext, params, slots, target, verdict: v, checked } = run(id);
    const rec = record({ reason: r, extension: ext, params, slots, target, verdict: v, check: checked, builds: {}, made: "2026-12-29T00:00:00Z" });
    const text = JSON.stringify(rec);
    assert.ok(text.length < 40000, `${id}: ${text.length} bytes`);
    assert.deepEqual(JSON.parse(text).slots.place.value, PLACE);
    assert.ok(!/"0":/.test(text), "no typed array has been spelt out index by index");
    assert.equal(rec.question, r.question(params));
  }
});
