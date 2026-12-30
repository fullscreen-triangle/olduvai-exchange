/**
 * The cycle arithmetic, on made-up samples whose answers are known.
 *
 * No engine here: where a band is needed, `between` stands in for the decisions engine with
 * the plainest rule that has its shape (the lowest and highest of the values it is given, or
 * nothing when there are fewer than three). The tests of the reasons (`reason.test.mjs`) use
 * the engine itself.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { YEAR_DAYS, around, at, cycleOf, dayCycle, fitHarmonics, sdAt } from "./cycle.js";
import { MIN_SHARE, missBand, predictCaptures, rainBefore, walk } from "./capture.js";
import { ASSUMED, carried, dampingDepth, heatOf, strataHeat, waveBelow } from "./ground.js";
import { REPEAT_DAYS, passesOf } from "./passes.js";
import { against, bandOver, calendarDay, dayCycles, daysFitting, lineUp, pastAt, seasonsOf, startOf, timed, widthOf, yearCycle } from "./season.js";

const TAU = 2 * Math.PI;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what ?? ""} ${a} is not within ${tol} of ${b}`);

/** A small seeded generator, so a failing test fails the same way twice. */
function seeded(seed) {
  let s = seed >>> 0;
  const uniform = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return { uniform, normal: () => Math.sqrt(-2 * Math.log(uniform() || 1e-12)) * Math.cos(TAU * uniform()) };
}

const between = (values) => (values.length < 3 ? null : { low: Math.min(...values), high: Math.max(...values) });

// ── a cycle from samples ─────────────────────────────────────────────────────────────────

test("three passes fix a day exactly; a fourth leaves a misfit; two fix nothing", () => {
  const wave = (h) => 300 + 8 * Math.cos((TAU * (h - 13)) / 24);
  const three = dayCycle([[1.5, wave(1.5)], [9, wave(9)], [13.5, wave(13.5)]]);
  near(three.swing.value, 16, 1e-6, "swing");
  near(three.mean.value, 300, 1e-6, "mean");
  near(three.peak.value, 13, 1e-3, "peak hour");
  assert.equal(three.sigma, null, "a fit through as many samples as coefficients has no misfit to report");
  assert.equal(three.swing.low, null);
  assert.equal(three.inside, "year");

  const four = dayCycle([[1.5, wave(1.5) + 0.4], [9, wave(9) - 0.4], [13.5, wave(13.5) + 0.4], [22.5, wave(22.5) - 0.4]]);
  assert.ok(four.sigma > 0);
  assert.equal(four.dof, 1);
  assert.ok(four.swing.low < four.swing.value && four.swing.value < four.swing.high);

  assert.match(dayCycle([[9, 301], [13.5, 310]]).needs, /3 samples/);
});

test("the hour a satellite passes may drift: the fitted day does not move with it", () => {
  const wave = (h) => 295 + 10 * Math.cos((TAU * (h - 13.5)) / 24);
  const early = dayCycle([[10.5, wave(10.5)], [22.5, wave(22.5)], [13.4, wave(13.4)], [1.4, wave(1.4)]]);
  const drifted = dayCycle([[8.9, wave(8.9)], [20.9, wave(20.9)], [13.6, wave(13.6)], [1.6, wave(1.6)]]);
  near(early.swing.value, drifted.swing.value, 1e-6, "swing");
  near(early.peak.value, drifted.peak.value, 1e-3, "peak");
});

test("samples at too few distinct times fix no cycle", () => {
  const stuck = fitHarmonics([[3, 1], [3, 2], [3, 3], [3, 4]], 24, 1);
  assert.match(stuck.needs, /spread over the period/);
});

test("a year's cycle: swing, peak and trough come back, and the truth lies inside their intervals", () => {
  const rng = seeded(7);
  const truth = (d) => 0.45 + 0.18 * Math.cos((TAU * (d - 40)) / YEAR_DAYS) + 0.04 * Math.cos((2 * TAU * (d - 70)) / YEAR_DAYS);
  const samples = [];
  for (let d = 0; d < 12 * 365; d += 8) samples.push([d + rng.uniform() * 6, truth(d) + 0.03 * rng.normal()]);
  const c = cycleOf({ name: "year", unit: "1", period: YEAR_DAYS, period_unit: "d", harmonics: 2, samples });
  let hi = -1;
  let lo = 9;
  let peak = 0;
  let trough = 0;
  for (let d = 0; d < YEAR_DAYS; d += 0.25) {
    const v = truth(d);
    if (v > hi) [hi, peak] = [v, d];
    if (v < lo) [lo, trough] = [v, d];
  }
  near(c.swing.value, hi - lo, 0.02, "swing");
  assert.ok(Math.abs(around(c.peak.value, peak, YEAR_DAYS)) < 8, `peak ${c.peak.value} against ${peak}`);
  assert.ok(Math.abs(around(c.trough.value, trough, YEAR_DAYS)) < 8, `trough ${c.trough.value} against ${trough}`);
  assert.ok(c.swing.low < hi - lo && hi - lo < c.swing.high);
  near(c.sigma, 0.03, 0.006, "misfit");
  near(at(c, 500), truth(500), 0.02, "value");
  assert.ok(sdAt(c, 500) >= c.sigma, "a new sample is at least as far out as the misfit");
  assert.equal(c.basis, "measured");
  assert.equal(c.kind, "olduvai-cycle/0");
});

test("the distance round a circle is the short way, signed", () => {
  assert.equal(around(350, 10, 360), 20);
  assert.equal(around(10, 350, 360), -20);
  assert.equal(around(0, 180, 360), 180);
  assert.equal(calendarDay(0), "1 Jan");
  assert.equal(calendarDay(45), "15 Feb");
});

// ── the season ───────────────────────────────────────────────────────────────────────────

/** Greenness readings every 8 days over `years`, each season starting `shift[y]` days late. */
function greenRows(years, shift = () => 0, noise = 0.01, seed = 3) {
  const rng = seeded(seed);
  const rows = [];
  for (let d = 0; d < years * 365; d += 8) {
    const y = Math.floor((d - 230) / 365);
    const s = shift(y);
    // lowest near day 230 of the calendar year, rising fast after day 290 + s, peaking near day 30 of the next
    const into = (((d - 290 - s) % 365) + 365) % 365;
    const v = 0.25 + (into < 240 ? 0.4 * Math.sin((Math.PI * into) / 240) ** 1.2 : 0) + noise * rng.normal();
    rows.push([new Date(d * 86400000).toISOString().slice(0, 10), Math.round(v * 10000) / 10000, null]);
  }
  return rows;
}

test("a season runs from the year's low point, and its start lies between two readings", () => {
  const rows = greenRows(10);
  const cycle = yearCycle(rows, { quantity: "ndvi", unit: "1" });
  const samples = timed(rows);
  const seasons = seasonsOf(samples, cycle);
  assert.ok(seasons.length >= 10);
  const mid = seasons[5];
  assert.ok(mid.to - mid.from >= 364 && mid.to - mid.from <= 366);
  const st = startOf(mid, cycle);
  assert.ok(st, "a full season has a start");
  assert.equal(st.high - st.low, 8, "the start is known to the gap between two readings");
  assert.equal(st.provisional, false);
  // The made-up season starts rising on day 290 of its calendar year.
  const year = new Date(st.mid * 86400000).getUTCFullYear();
  const rise = Date.UTC(year, 0, 1) / 86400000 + 290;
  assert.ok(st.low >= rise - 8 && st.high <= rise + 40, `start ${st.low}..${st.high} against a rise from ${rise}`);
});

test("one bright reading is not a start; a start with no second reading yet is provisional; a flat season has none", () => {
  const rows = greenRows(8, () => 0, 0);
  const cycle = yearCycle(rows, { quantity: "ndvi", unit: "1" });
  const seasons = seasonsOf(timed(rows), cycle);
  const full = seasons[4];
  const st = startOf(full, cycle);

  const blip = { ...full, samples: full.samples.map((s, i) => (i === 2 ? [s[0], s[1] + 0.3] : s)) };
  assert.equal(startOf(blip, cycle).high, st.high, "a single high reading early in the season is passed over");

  const cut = startOf(full, cycle, st.high);
  assert.equal(cut.provisional, true);
  assert.equal(cut.high, st.high);
  assert.equal(startOf(full, cycle, st.low), null, "the day before, nothing had started");

  const flat = { ...full, samples: full.samples.map((s) => [s[0], 0.25]) };
  assert.equal(startOf(flat, cycle), null);
});

test("past seasons lined up on their starts give a band, and a reading fits the days whose band holds it", () => {
  // Seasons that start at different times of year but look alike once lined up.
  const shifts = [0, 16, -16, 24, 8, -8, 16, 0, 24, -16, 8, 0];
  const rows = greenRows(12, (y) => shifts[((y % 12) + 12) % 12], 0.005);
  const cycle = yearCycle(rows, { quantity: "ndvi", unit: "1" });
  const samples = timed(rows);
  const seasons = seasonsOf(samples, cycle);
  const starts = seasons.slice(1, -1).flatMap((s) => {
    const st = startOf(s, cycle);
    return st ? [{ index: s.index, from: s.from, ...st }] : [];
  });
  assert.ok(starts.length >= 9);
  const lined = lineUp(samples, starts.slice(0, -1));
  assert.ok(pastAt(lined, 60).length >= 8, "one value a season near day 60");

  const band = bandOver(lined, between);
  assert.ok(band.steps.length > 60);
  const at60 = band.steps.find((p) => p.s === 60);
  assert.ok(at60.high - at60.low < 0.12, `lined up on their starts, seasons agree: ${at60.low}..${at60.high}`);

  // A reading taken about day 24 of the last season, on the way up, fits that day and also a
  // day on the way down.
  const last = starts[starts.length - 1];
  const reading = samples.find(([d]) => d - last.mid >= 20 && d - last.mid <= 28);
  const ranges = daysFitting(band, reading[1] - 0.025, reading[1] + 0.025);
  assert.ok(ranges.some((r) => r.from <= 24 && r.to >= 24), `the rise: ${JSON.stringify(ranges)}`);
  assert.ok(ranges.length >= 2, "colour alone places a season twice: on the way up and on the way down");
  assert.ok(widthOf(ranges) > 0);

  const count = { low: reading[0] - last.high, high: reading[0] - last.low };
  assert.equal(against(count, ranges).fits, true);
  // The same colour on day 150 of the count belongs to an earlier day: the ground is behind.
  const late = against({ low: 146, high: 154 }, [ranges[0]]);
  assert.equal(late.fits, false);
  assert.ok(late.by < 0, "behind is negative");
  assert.ok(against({ low: -40, high: -32 }, [ranges[0]]).by > 0, "ahead is positive");
  assert.deepEqual(against(count, []), { fits: false, nearest: null, by: null });
});

test("the day's cycle of each period comes from every satellite's passes at their own hours", () => {
  const wave = (h, swing) => 300 + (swing / 2) * Math.cos((TAU * (h - 13)) / 24);
  const terra = [
    ["2024-01-01", wave(9.1, 20), 9.1, wave(21.2, 20), 21.2],
    ["2024-01-09", wave(9.0, 12), 9.0, null, null],
    ["2024-01-17", null, null, wave(21.0, 12), 21.0],
  ];
  const aqua = [
    ["2024-01-01", wave(13.4, 20), 13.4, wave(1.6, 20), 1.6],
    ["2024-01-09", wave(13.5, 12), 13.5, wave(1.5, 12), 1.5],
  ];
  const out = dayCycles({ mod11a2: terra, myd11a2: aqua });
  assert.equal(out.rows.length, 2);
  assert.deepEqual(out.dropped, { too_few_passes: 1 });
  const [first, second] = out.rows;
  assert.equal(first[0], "2024-01-01");
  near(first[1], 20, 0.01, "swing through four passes");
  assert.equal(first[4], 4);
  assert.equal(typeof first[5], "number");
  near(second[1], 12, 0.01, "swing through three passes");
  assert.equal(second[4], 3);
  assert.equal(second[5], null, "three passes leave no misfit");
});

// ── when the satellite returns ───────────────────────────────────────────────────────────

test("a satellite that keeps its repeat is a clock; one that does not, or has stopped, is not used", () => {
  const start = Date.UTC(2025, 0, 3, 8, 7, 3);
  const day = 86400000;
  const captures = [];
  for (let i = 0; i < 40; i += 1) {
    if (i === 17) continue; // one return missing from the archive
    captures.push({ platform: "b", time: new Date(start + i * REPEAT_DAYS * day + ((i * 7) % 5) * 1000).toISOString() });
  }
  for (let i = 0; i < 20; i += 1) captures.push({ platform: "c", time: new Date(start + 5 * day + i * REPEAT_DAYS * day - 1000).toISOString() });
  // A satellite on no fixed plan: gaps of 3, 7, 12 days.
  let t = start + 2 * day;
  for (const gap of [3, 7, 12, 7, 3, 12, 7, 7, 3]) {
    captures.push({ platform: "a", time: new Date(t).toISOString() });
    t += gap * day;
  }
  const lastB = start + 39 * REPEAT_DAYS * day + ((39 * 7) % 5) * 1000;
  const out = passesOf(captures, lastB + 2 * day);
  const b = out.groups.find((g) => g.platform === "b");
  assert.equal(b.live, true);
  assert.ok(b.kept_within_s <= 4, `kept within ${b.kept_within_s} s`);
  assert.equal(b.skipped, 1, "the missing return is counted, not taken for a broken repeat");
  assert.equal(out.groups.find((g) => g.platform === "c").live, false, "its last capture is long past");
  assert.ok(out.groups.find((g) => g.platform === "a").kept_within_s > 3600);
  assert.equal(out.next.platform, "b");
  assert.equal(out.next.time, new Date(lastB + REPEAT_DAYS * day).toISOString());
  near(out.next.t, (lastB + REPEAT_DAYS * day) / day, 1e-9);

  const none = passesOf(captures.filter((c) => c.platform === "a"), t);
  assert.equal(none.next, null);
});

// ── the next capture ─────────────────────────────────────────────────────────────────────

/** Captures every five days over `years`: each cell its own year, a shared slow wander, and noise. */
function madeCaptures(years, cells, seed = 11) {
  const rng = seeded(seed);
  const mean = Array.from({ length: cells }, () => 0.35 + 0.2 * rng.uniform());
  const swing = Array.from({ length: cells }, () => 0.1 + 0.1 * rng.uniform());
  const captures = [];
  let wander = 0;
  for (let d = 19000; d < 19000 + years * 365; d += 5) {
    wander = 0.8 * wander + 0.02 * rng.normal();
    const values = new Float32Array(cells);
    for (let c = 0; c < cells; c += 1) values[c] = mean[c] + swing[c] * Math.cos((TAU * (d - 30)) / YEAR_DAYS) + wander + 0.01 * rng.normal();
    const t = d + 0.338;
    captures.push({ id: `cap-${d}`, time: new Date(t * 86400000).toISOString(), t, platform: "b", cells: values, read: cells });
  }
  return captures;
}

test("each capture is predicted from the captures before it and nothing later", () => {
  const captures = madeCaptures(4, 6);
  const whole = walk(captures, 6);
  const changed = captures.map((c, i) => (i > 200 ? { ...c, cells: c.cells.map((v) => v + 0.3) } : c));
  const other = walk(changed, 6);
  const upTo = whole.steps.findIndex((s) => s.k === 201);
  assert.ok(upTo > 10);
  for (let s = 0; s <= upTo; s += 1) {
    assert.deepEqual(Array.from(whole.steps[s].model), Array.from(other.steps[s].model), `capture ${whole.steps[s].k} was predicted without what came after`);
  }
  assert.notDeepEqual(Array.from(whole.steps[upTo + 1].model), Array.from(other.steps[upTo + 1].model));
  assert.ok(captures[whole.steps[0].k].t - captures[0].t >= 2 * 365, "the first two years are history only");
});

test("the band holds about as often as it promises, a miss is carried forward, and cells that jump are found", () => {
  const cells = 40;
  // ⚠️ The seed matters for one line below: every cell shares a slow wander, and with some
  // seeds its last step is large enough to put most cells outside on its own, which is the
  // case `outside_before` exists to show and not the one tested here.
  const captures = madeCaptures(5, cells, 12);
  // The newest capture: ten cells burnt, far below anything their cycle says.
  const newest = captures[captures.length - 1];
  newest.cells = newest.cells.map((v, c) => (c < 10 ? v - 0.3 : v));
  const alpha = 0.2;
  const estimate = (values) => {
    if (values.length < 9) return null;
    const s = [...values].sort((a, b) => a - b);
    return { low: s[Math.floor((alpha / 2) * (s.length - 1))], high: s[Math.ceil((1 - alpha / 2) * (s.length - 1))] };
  };
  const next = { t: newest.t + 5, time: new Date((newest.t + 5) * 86400000).toISOString(), platform: "b" };
  const out = predictCaptures({ captures, cells, next, estimate, alpha });

  assert.ok(!out.needs, out.needs);
  assert.ok(out.tau_days > 0, "the shared wander lasts, so carrying a miss forward beats not carrying it");
  const rms = Object.fromEntries(out.tau_tried.map((t) => [t.tau_days, t.rms]));
  assert.ok(rms[out.tau_days] < rms[0]);

  const hits = out.rows.filter((r) => r.hit);
  const rate = hits.filter((r) => r.hit === "within").length / hits.length;
  assert.ok(hits.length > 50);
  assert.ok(rate > 0.65 && rate <= 1, `the window's band held ${rate}`);
  assert.equal(out.outcomes.length, hits.length);

  assert.equal(out.newest.id, newest.id);
  assert.equal(out.newest.before.id, captures[captures.length - 2].id, "the capture before it is named, for the change test");
  for (let c = 0; c < 10; c += 1) assert.equal(out.newest.status[c], 2, `cell ${c} fell below its band`);
  assert.ok(out.newest.counts.below >= 10);
  assert.ok(out.newest.counts.within >= 20, "the cells that did not jump are mostly inside");
  assert.ok(out.outside_before.share_median < 0.4);

  assert.equal(out.next.time, next.time);
  assert.equal(out.next.banded, cells);
  assert.ok(out.next.window.low < out.next.window.predicted && out.next.window.predicted < out.next.window.high);
  // What is left of the burn is carried into the next prediction for those cells.
  assert.ok(out.next.predicted[0] < out.next.predicted[20] - 0.05 || out.next.predicted[0] < newest.cells[20]);
  assert.equal(out.rain.used, false);
  assert.equal(out.year.kind, "olduvai-cycle/0");
});

test("a capture with too few clear cells is left out, and too short a record gives no prediction", () => {
  const cells = 10;
  const captures = madeCaptures(5, cells);
  captures[50] = { ...captures[50], read: Math.floor(MIN_SHARE * cells) - 1 };
  captures[51] = { ...captures[51], cells: null, read: 0 };
  const estimate = (values) => (values.length < 9 ? null : { low: Math.min(...values), high: Math.max(...values) });
  const out = predictCaptures({ captures, cells, next: null, estimate, alpha: 0.2 });
  assert.equal(out.left_out, 2);
  assert.equal(out.next, null);

  const short = predictCaptures({ captures: madeCaptures(1, cells), cells, next: null, estimate, alpha: 0.2 });
  assert.match(short.needs, /more than 2 years/);
});

test("misses go to the engine moved up and come back moved down; rain is used only when every day of it is read", () => {
  const seen = [];
  const band = missBand((values) => {
    seen.push(...values);
    return { low: Math.min(...values), high: Math.max(...values) };
  }, [-0.2, 0.1, 0.05]);
  assert.ok(seen.every((v) => v > 0), "the engine is never handed a negative record");
  near(band.low, -0.2, 1e-12);
  near(band.high, 0.1, 1e-12);
  assert.equal(missBand(() => null, [0.1]), null);
  assert.equal(missBand(() => ({ low: 0, high: 1 }), []), null);

  const byDay = new Map();
  for (let d = 100; d < 140; d += 1) byDay.set(d, 2);
  assert.equal(rainBefore({ byDay, lag_days: 0 }, 130.3), 32, "sixteen days ending five days before the capture");
  assert.equal(rainBefore({ byDay, lag_days: 4 }, 130.3), 32, "a late series moves the window back, so it is still known");
  assert.equal(rainBefore({ byDay, lag_days: 0 }, 110), null, "a day of it not read: no total");
  assert.equal(rainBefore(null, 130), null);
});

// ── a cycle carried into the ground ──────────────────────────────────────────────────────

test("wet soil conducts better than dry, and a cycle a year long reaches about nineteen times deeper than a day's", () => {
  const dry = heatOf({ sand: 55, bulk_density: 1.42, moisture: 0.08 });
  const wet = heatOf({ sand: 55, bulk_density: 1.42, moisture: 0.3 });
  assert.ok(wet.conductivity > dry.conductivity && wet.capacity > dry.capacity);
  assert.ok(dry.conductivity > 0.2 && wet.conductivity < 2.5, `${dry.conductivity} to ${wet.conductivity} W/m/K`);
  near(dry.porosity, 1 - 1420 / 2650, 1e-9);
  assert.ok(heatOf({ sand: 90, bulk_density: 1.5, moisture: 0.2 }).conductivity > heatOf({ sand: 10, bulk_density: 1.5, moisture: 0.2 }).conductivity, "quartz conducts");
  const k = 6.5e-7;
  near(dampingDepth(k, 86400), 0.1337, 0.001, "a day");
  near(dampingDepth(k, YEAR_DAYS * 86400) / dampingDepth(k, 86400), Math.sqrt(YEAR_DAYS), 1e-9);
});

test("through uniform soil the swing falls by 1/e and the cycle is a radian late at one damping depth", () => {
  const strata = [{ top: 0, bottom: 300, sand: 55, clay: 20, bulk_density: { low: 1.42, mid: 1.42, high: 1.42 } }];
  const heat = strataHeat(strata, () => ({ low: 0.2, high: 0.2 }), YEAR_DAYS);
  assert.equal(heat[0].moisture_read, true);
  near(heat[0].kappa.low, heat[0].kappa.high, 1e-15, "one density and one wetness leave no interval");
  const d = heat[0].day_m.mid * 100;
  const one = carried(heat, d, "day_m");
  near(one.share, Math.exp(-1), 1e-9);
  near(one.turns, 1 / (2 * Math.PI), 1e-9);
  const [w] = waveBelow(heat, [d], { swing: 20, peak: 13 }, 24, "day_m");
  near(w.swing.mid, 20 / Math.E, 1e-9);
  near(w.delay.mid, 24 / (2 * Math.PI), 1e-9, "3.8 hours");
  near(w.peak, 13 + 24 / (2 * Math.PI), 1e-9);
  assert.equal(carried(heat, 400, "day_m"), null, "below the deepest stratum nothing is said");
  assert.deepEqual(waveBelow(heat, [400], { swing: 20, peak: 13 }, 24, "day_m"), []);
});

test("through strata the exponent adds up, and with no wetness read the band runs from nearly dry to nearly full", () => {
  const strata = [
    { top: 0, bottom: 30, sand: 80, clay: 10, bulk_density: { low: 1.3, mid: 1.4, high: 1.5 } },
    { top: 30, bottom: 100, sand: 20, clay: 50, bulk_density: { low: 1.3, mid: 1.4, high: 1.5 } },
  ];
  const heat = strataHeat(strata, null, YEAR_DAYS);
  assert.equal(heat[0].moisture_read, false);
  assert.deepEqual(heat[0].moisture, ASSUMED);
  assert.ok(heat[0].kappa.low < heat[0].kappa.mid && heat[0].kappa.mid <= heat[0].kappa.high);
  // Diffusivity peaks at a middling wetness, so the ends alone would not bound it.
  const k = (m) => heatOf({ sand: 80, bulk_density: 1.4, moisture: m }).kappa;
  assert.ok(k(0.2) > k(ASSUMED.low) && heat[0].kappa.high >= k(0.2));
  const top = carried(heat, 30, "year_m");
  const through = carried(heat, 100, "year_m");
  near(Math.log(through.share), Math.log(top.share) - 0.7 / heat[1].year_m.mid, 1e-9);
  const [w] = waveBelow(heat, [100], { swing: 10, peak: 350 }, YEAR_DAYS, "year_m");
  assert.ok(w.swing.low < w.swing.mid && w.swing.mid <= w.swing.high, "a soil that passes heat on faster leaves more of the swing");
  assert.ok(w.delay.low <= w.delay.mid && w.delay.mid < w.delay.high, "and delays it less");
  assert.ok(w.peak < 60, "a year that peaks in mid-December at the surface peaks in the new year below");
});

test("a pure wave's swing and peak are written down directly and agree with the search a richer cycle needs", () => {
  const rng = seeded(21);
  const samples = [];
  for (let d = 0; d < 6 * 365; d += 5) samples.push([d, 300 + 6 * Math.cos((TAU * (d - 350)) / YEAR_DAYS) + rng.normal()]);
  const one = cycleOf({ name: "year", period: YEAR_DAYS, harmonics: 1, samples });
  near(one.swing.value, 12, 0.3);
  assert.ok(Math.abs(around(one.peak.value, 350, YEAR_DAYS)) < 4);
  near(Math.abs(around(one.peak.value, one.trough.value, YEAR_DAYS)), YEAR_DAYS / 2, 1e-6);
  near(one.high - one.low, one.swing.value, 1e-9);
  assert.ok(one.swing.low < 12 && 12 < one.swing.high);
  assert.ok(one.peak.high - one.peak.low < 12, "the peak is known to days");
  const two = cycleOf({ name: "year", period: YEAR_DAYS, harmonics: 2, samples });
  near(two.swing.value, one.swing.value, 0.4);
  assert.ok(Math.abs(around(two.peak.value, one.peak.value, YEAR_DAYS)) < 6);
});
