/**
 * The two reasons about cycles, run on readings recorded for the example place.
 *
 * `fixtures/skukuza-cycles.json` holds what the readers gave on 29 December 2026 for
 * Skukuza: greenness from Terra and Aqua with the day each composite was taken, surface
 * temperature passes from both since 2012 with their hours, and every Sentinel-2 capture
 * since February 2022; the soil column of SoilGrids; and a weather model's soil at four depths
 * since 2012, every seventh day. ⚠️ The captures are recorded on the terrain's coarsest level (8 × 8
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
import * as mbiGlue from "../../../public/mbi/microbiology.js";
import { wrap as wrapGdw } from "../gdw/engine.js";
import { wrap as wrapDcs } from "../dcs/engine.js";
import { wrap as wrapMbi } from "../mbi/engine.js";
import { REACTIONS, networkFor, situationOf } from "../soil/life.js";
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
mbiGlue.initSync({ module: bytes("../../../public/mbi/microbiology_bg.wasm") });
const mbi = wrapMbi(mbiGlue);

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
  const column = dataset("soilgrids");
  const weather = dataset("open-meteo-soil");
  const soil_weather = { dataset: weather.id, variable: weather.provides[0], unit: "°C", period_days: 1, rows: fx.soil_weather.rows, dropped: {}, cell: null };
  soil_weather.lag_days = 0;
  return {
    soil_profile: { dataset: column.id, variable: column.provides[0], unit: "per property", period_days: 1, rows: [], dropped: {}, cell: fx.soil_profile.at, column: fx.soil_profile.column, lag_days: 0, summary: { properties: fx.soil_profile.column.length, depths: 6 } },
    soil_weather,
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
  const a = answer(r, ext, read, asOf, params, dcs, { mbi });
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
  for (const id of ["season-stage", "next-capture", "ground-below", "soil-life"]) {
    const { r, ext, params, slots, target, verdict: v, checked } = run(id);
    const rec = record({ reason: r, extension: ext, params, slots, target, verdict: v, check: checked, builds: {}, made: "2026-12-29T00:00:00Z" });
    const text = JSON.stringify(rec);
    assert.ok(text.length < 40000, `${id}: ${text.length} bytes`);
    assert.deepEqual(JSON.parse(text).slots.place.value, PLACE);
    assert.ok(!/"0":/.test(text), "no typed array has been spelt out index by index");
    assert.equal(rec.question, r.question(params));
  }
});

// ── the ground below ─────────────────────────────────────────────────────────────────────

test("the surface's day and year are carried down through the soil column, smaller and later with depth", () => {
  const { slots, ext } = run("ground-below");
  const by = Object.fromEntries(ext.slots.map((s) => [s.slot, s]));
  assert.equal(by.soil_profile.binding.dataset, "soilgrids");
  assert.equal(by.soil_weather.binding.dataset, "open-meteo-soil");
  assert.equal(by.year_of_surface.of, "mean", "which column a cycle is fitted to travels with the slot");
  assert.equal(by.year_of_surface.harmonics, 1);

  const year = slots.year_of_surface;
  assert.equal(year.status, "derived");
  assert.ok(year.cycle.swing.value > 8 && year.cycle.swing.value < 12, `the surface swings ${year.cycle.swing.value} K through the year`);
  assert.equal(year.peak_day, "18 Dec");
  // The short cycle inside the long one: the day swings furthest at the end of the dry season.
  assert.equal(slots.year_of_swing.peak_day, "12 Oct");

  const d = slots.diffusivity;
  assert.equal(d.status, "derived");
  assert.equal(d.moisture, "read");
  assert.equal(d.strata.length, 6);
  for (const st of d.strata) {
    assert.ok(st.kappa_mm2_s.low <= st.kappa_mm2_s.mid && st.kappa_mm2_s.mid <= st.kappa_mm2_s.high);
    assert.ok(st.kappa_mm2_s.mid > 0.2 && st.kappa_mm2_s.mid < 1.2, `a mineral soil: ${st.kappa_mm2_s.mid} mm²/s`);
    assert.ok(st.day_cm.mid > 7 && st.day_cm.mid < 20 && st.year_m.mid > 1.4 && st.year_m.mid < 3.8);
  }

  const w = slots.wave_below;
  assert.equal(w.status, "derived");
  assert.equal(w.basis, "computed");
  assert.deepEqual(w.rows.map((r) => r.depth_cm), [5, 10, 20, 30, 50, 100, 150, 200]);
  for (let i = 1; i < w.rows.length; i += 1) {
    assert.ok(w.rows[i].day_swing.mid <= w.rows[i - 1].day_swing.mid, "the day shrinks with depth");
    assert.ok(w.rows[i].year_swing.mid < w.rows[i - 1].year_swing.mid, "the year shrinks with depth");
    assert.ok(w.rows[i].year_delay_d.mid >= w.rows[i - 1].year_delay_d.mid, "and arrives later");
  }
  const at = (cm) => w.rows.find((r) => r.depth_cm === cm);
  assert.ok(at(50).day_swing.mid < 1, "the day's cycle is spent within half a metre");
  assert.ok(at(200).year_swing.mid > 3, "the year's is still felt at two");
  assert.ok(at(100).year_delay_d.mid > 15 && at(100).year_delay_d.mid < 40);
  assert.ok(at(10).day_swing.low <= at(10).day_swing.mid && at(10).day_swing.mid <= at(10).day_swing.high);
});

test("with no probe in the ground the verdict is never answered: it agrees or differs with another computation", () => {
  const { verdict: v, checked } = run("ground-below");
  const c = checked.classes.wave_below;
  assert.equal(c.total, 4);
  assert.equal(checked.rows.length, 4);
  assert.deepEqual(checked.rows.map((r) => r.layer), ["0 to 7 cm", "7 to 28 cm", "28 to 100 cm", "100 to 255 cm"]);
  assert.ok(["agree", "differ"].includes(v.status));
  assert.equal(v.status === "agree", c.swing_fits === 4 && c.peak_fits === 4);
  assert.match(v.sentence, /nothing was measured below the surface/);
  assert.match(v.sentence, /Each taken from its own top layer down to 177\.5 cm: \d+% of the swing is left here and \d+% in the weather model's soil/);
  // ⭐ Conduction's own share: from the top layer down, the two lose the same part of the swing.
  assert.ok(Math.abs(c.down.share - c.down.read_share) < 0.1, `${c.down.share} here, ${c.down.read_share} there`);
  assert.ok(c.down.read_days > c.down.days, "and the weather model's soil is later, which conduction alone does not give");
  assert.equal(v.statements.filter((s) => s.status === "estimated").length, 4);

  // Without the weather model's soil: computed, with the wetness assumed and said so.
  const r = reason("ground-below");
  const params = paramsOf(r);
  const ext = assemble(r, { place: PLACE, asOf: TODAY, params, gdw });
  const all = recorded();
  const read = { series: { passes: all.passes, soil_profile: all.soil_profile }, failed: { soil_weather: "timed out" } };
  const a = answer(r, ext, read, TODAY, params, dcs);
  assert.equal(a.slots.soil_weather.status, "open");
  assert.equal(a.slots.diffusivity.moisture, "assumed");
  assert.equal(a.slots.wave_below.status, "derived", "an optional reading that is missing does not stop the answer");
  const alone = verdictOf(r, a.slots, checkOf(r, ext, read, a.slots, params, dcs), params);
  assert.equal(alone.status, "computed");
  assert.match(alone.sentence, /How wet the soil is was not read, so each figure spans nearly dry to nearly full\.$/);

  // Without a soil column there is nothing to carry the cycles through.
  const none = { series: { passes: all.passes }, failed: { soil_profile: "the soil service is still answering" } };
  const b = answer(r, ext, none, TODAY, params, dcs);
  assert.equal(b.slots.wave_below.status, "open");
  assert.equal(verdictOf(r, b.slots, null, params).status, "open");
});

// ── what the soil's life can make ────────────────────────────────────────────────────────

test("the microbiology core completes the stated steps from what the soil holds, and says by which step first", () => {
  const { slots, ext, verdict: v, checked } = run("soil-life");
  const by = Object.fromEntries(ext.slots.map((s) => [s.slot, s]));
  assert.equal(by.producible.binding.entry, "dcat-ap-plus-microbiology");
  assert.equal(by.situation.binding.entry, "exchange-cycles");
  assert.ok(ext.entries.includes("dcat-ap-plus-microbiology"));

  const sit = slots.situation;
  assert.equal(sit.status, "derived");
  assert.equal(sit.aerated, true);
  assert.ok(sit.saturation > 0 && sit.saturation < 0.9);
  const seed = Object.fromEntries(sit.seeds.map((x) => [x.compound, x]));
  assert.match(seed.organic_carbon.rests_on, /^11\.6 g\/kg \(3\.5 to 29\.8\) at 0 to 5 cm, by the soil map$/);
  assert.match(seed.oxygen.rests_on, /^the pores are \d+% full of water, so air reaches in$/);
  // The fixture holds no 30 m maps: phosphorus is not read, said so, and phosphate is out of reach.
  assert.equal(seed.extractable_phosphorus.present, false);
  assert.equal(seed.extractable_phosphorus.rests_on, "not read");

  const now = slots.producible;
  assert.equal(now.status, "derived");
  assert.deepEqual(now.can.map((c) => [c.compound, c.generation, c.step]), [
    ["ammonium", 1, "ammonification"],
    ["nitrite", 2, "nitritation"],
    ["nitrate", 3, "nitratation"],
  ]);
  assert.deepEqual(now.left_out, ["fermentation", "nitrate-reduction", "nitrite-reduction", "nitrous-oxide-reduction", "methane-from-acetate", "methane-from-hydrogen"]);
  assert.ok(now.cannot.includes("methane") && now.cannot.includes("phosphate"));

  const wet = slots.producible_flooded;
  assert.deepEqual(wet.left_out, []);
  assert.ok(!wet.seeds.includes("oxygen"));
  assert.deepEqual(wet.can.map((c) => c.compound).sort(), ["acetate", "ammonium", "hydrogen", "methane"]);
  assert.equal(wet.can.find((c) => c.compound === "methane").generation, 2);
  assert.ok(wet.cannot.includes("nitrate"), "with no air, nitrate is out of reach");

  assert.equal(v.status, "computed");
  assert.match(v.sentence, /^This soil holds organic carbon, organic nitrogen, water, oxygen, nitrogen gas and carbon dioxide\./);
  assert.match(v.sentence, /can make ammonium, nitrite and nitrate, and cannot make/);
  assert.match(v.sentence, /Were it flooded, so that no air reached in, it could make acetate, hydrogen and methane, and no longer nitrite and nitrate\./);
  assert.match(v.sentence, /Which organisms live in this soil is not known: no sample was taken/);
  assert.deepEqual(checked.rows, [], "a closure has no past to be held to");
});

test("the stated steps are a network the core takes whole, and what oxygen stops is left out only while oxygen is present", () => {
  const all = networkFor([]);
  assert.equal(all.network.reactions.length, REACTIONS.length);
  assert.deepEqual(all.left_out, []);
  const everything = mbi.scope(all.network, ["organic_carbon", "organic_nitrogen", "water", "oxygen", "dinitrogen", "extractable_phosphorus"]);
  // With every step in and every seed present, every compound the steps name is reached.
  const named = new Set(REACTIONS.flatMap((r) => [...r.from, ...r.makes]));
  for (const c of named) assert.ok(everything.scope.includes(c), `${c} is reached`);
  assert.equal(everything.witness.nitrate[0], "nitratation");
  assert.equal(everything.generation.nitrate, 3);

  const aired = networkFor(["oxygen", "organic_carbon"]);
  assert.equal(aired.left_out.length, 6);
  assert.ok(aired.network.reactions.every((r) => r.direction === "forward" && typeof r.owner === "string"));
  for (const r of REACTIONS) assert.ok(r.from.length && r.makes.length && r.by, r.id);

  // Without the core the slot is open and names what it needs.
  const r = reason("soil-life");
  const params = paramsOf(r);
  const ext = assemble(r, { place: PLACE, asOf: TODAY, params, gdw });
  const got = recorded();
  const read = { series: { soil_profile: got.soil_profile, soil_weather: got.soil_weather }, failed: {} };
  const a = answer(r, ext, read, TODAY, params, dcs);
  assert.equal(a.slots.producible.status, "open");
  assert.match(a.slots.producible.needs, /microbiology extension's core, which is not loaded/);
  assert.equal(verdictOf(r, a.slots, null, params).status, "open");
});

test("the situation says what each seed rests on, and wetness not read is said, not guessed", () => {
  const column = fx.soil_profile.column;
  const dry = situationOf({ column });
  assert.equal(dry.aerated, null);
  assert.equal(dry.seeds.find((x) => x.compound === "oxygen").present, true);
  assert.match(dry.seeds.find((x) => x.compound === "oxygen").rests_on, /was not read; air is taken to reach it/);
  const full = situationOf({ column, moisture: { now: 0.45 } });
  assert.equal(full.aerated, false);
  assert.equal(full.seeds.find((x) => x.compound === "dinitrogen").present, false);
  const flooded = situationOf({ column, flooded: true });
  assert.equal(flooded.seeds.find((x) => x.compound === "oxygen").present, false);
  const none = situationOf({ column: [] });
  assert.equal(none.seeds.find((x) => x.compound === "organic_carbon").present, false);
  assert.equal(none.seeds.find((x) => x.compound === "organic_carbon").rests_on, "not given by the soil map");
});
