/**
 * The scientific views: selection of bands, the statistics, the ground's derivatives, the
 * tables, the catalogue, the figures and the records behind a mark.
 *
 * ⭐ The weather engine here is the vendored bytes the page loads (`public/gdw`), started
 * under Node, so the air's table is held to what the engine really answers.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as gdwGlue from "../../../public/gdw/gdw_wasm.js";
import { wrap as wrapGdw } from "../gdw/engine.js";
import { LEFT_RAIL, RIGHT_RAIL } from "../navigation.js";
import { assemble } from "../reason/assemble.js";
import { EXAMPLE_PLACE } from "../reason/example.js";
import { REASONS, paramsOf } from "../reason/reasons.js";
import { DATASETS } from "../registry/catalogue.js";
import { extension } from "../registry/extensions.js";
import { FAMILIES, REFUSALS, TEMPLATES, tally, template } from "./catalogue.js";
import { withContext } from "./figure.js";
import { drainedInto, horizon, ruggedness, sectorOf, shade, slopes } from "./ground.js";
import { TABLES } from "./load.js";
import { ancestry, contraction, coverage, depths, errors, independent } from "./metrics.js";
import { SENSORS, describe, describes, isSensor, sensorsOf, summarise } from "./records.js";
import { MODES, arcMembership, membership, selectBands, selectedUnder } from "./select.js";
import { agreement, ecdf, lagged, normalQuantile, pearson, qqNormal, quantile, usualBy, variance } from "./stats.js";
import * as T from "./tables.js";
import { FIELDS, FIGURES, choicesOf, columnsOf, fieldsDeclared, fieldsOf, problemsOf, rowsFor, specOf } from "./views.js";

const bytes = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)));
gdwGlue.initSync({ module: bytes("../../../public/gdw/gdw_wasm_bg.wasm") });
const gdw = wrapGdw(gdwGlue);
const PLACE = { latitude: EXAMPLE_PLACE.latitude, longitude: EXAMPLE_PLACE.longitude };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ── selecting bands ──────────────────────────────────────────────────────────────────────

test("a band is certain, possible or excluded against a range, and unknown when an end is missing", () => {
  assert.equal(membership(2, 3, 1, 4), "certain");
  assert.equal(membership(1, 4, 1, 4), "certain", "ends that touch the range's ends are inside it");
  assert.equal(membership(0, 2, 1, 4), "possible");
  assert.equal(membership(0, 9, 1, 4), "possible", "a band that holds the whole range shares values with it");
  assert.equal(membership(4, 5, 1, 4), "possible", "touching at one value is sharing it");
  assert.equal(membership(5, 6, 1, 4), "excluded");
  assert.equal(membership(-3, 0.5, 1, 4), "excluded");
  assert.equal(membership(NaN, 3, 1, 4), "unknown");
  assert.equal(membership(null, 3, 1, 4), "unknown");
  assert.equal(membership(3, 2, 1, 4), "unknown", "ends the wrong way round are not a band");

  assert.ok(selectedUnder("certain", "possible"), "every certain band is also possible");
  assert.ok(!selectedUnder("possible", "certain"));
  assert.ok(!selectedUnder("unknown", "excluded"), "an unknown band is not counted as excluded");
  assert.throws(() => selectedUnder("certain", "likely"));
  assert.deepEqual([...MODES], ["possible", "certain", "excluded"]);
});

test("selecting by a range gives the keys under a mode and counts every relation once", () => {
  const rows = [
    { record: "a", low: 2, high: 3 },
    { record: "b", low: 0, high: 2 },
    { record: "c", low: 5, high: 6 },
    { record: "d", low: null, high: 6 },
  ];
  const get = { low: "low", high: "high", key: "record" };
  assert.deepEqual(selectBands(rows, get, [1, 4], "possible").keys, ["a", "b"]);
  assert.deepEqual(selectBands(rows, get, [1, 4], "certain").keys, ["a"]);
  assert.deepEqual(selectBands(rows, get, [1, 4], "excluded").keys, ["c"]);
  const { counts } = selectBands(rows, get, [1, 4], "possible");
  assert.deepEqual(counts, { certain: 1, possible: 1, excluded: 1, unknown: 1 });
  assert.equal(counts.certain + counts.possible + counts.excluded + counts.unknown, rows.length);
});

test("arcs of a circle wrap through north", () => {
  assert.equal(arcMembership(355, 5, 350, 10), "certain", "ten degrees through north inside twenty");
  assert.equal(arcMembership(340, 355, 350, 10), "possible");
  assert.equal(arcMembership(20, 40, 350, 10), "excluded");
  assert.equal(arcMembership(90, 100, 0, 360), "certain", "everything is inside the whole circle");
  assert.equal(arcMembership(340, 20, 355, 5), "possible", "an arc that holds the whole range shares values with it");
  assert.equal(arcMembership(10, 350, 355, 5), "excluded", "a long arc that leaves out north shares nothing with a range through north");
  assert.equal(arcMembership(NaN, 5, 350, 10), "unknown");
});

// ── statistics ───────────────────────────────────────────────────────────────────────────

test("quantiles, the empirical distribution and the normal's quantiles", () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.ok(Number.isNaN(quantile([], 0.5)));
  assert.equal(variance([2, 4, 4, 4, 5, 5, 7, 9]), 32 / 7);

  const d = ecdf([3, 1, NaN, 2, null]);
  assert.deepEqual(d.rows.map((r) => r.value), [1, 2, 3]);
  assert.equal(d.rows[2].share, 1);
  assert.equal(d.left_out, 2);

  assert.ok(near(normalQuantile(0.5), 0, 1e-12));
  assert.ok(near(normalQuantile(0.975), 1.959964, 1e-6));
  assert.ok(near(normalQuantile(0.001), -3.090232, 1e-6));
  assert.ok(Number.isNaN(normalQuantile(0)));

  // An evenly spread sample is symmetric about its mean, so its middle rows lie on the diagonal.
  const q = qqNormal([1, 2, 3, 4, 5, 6, 7]);
  assert.equal(q.n, 7);
  assert.ok(near(q.rows[3].expected, 4, 1e-9));
  assert.ok(near(q.rows[0].expected + q.rows[6].expected, 8, 1e-9));
  assert.ok(qqNormal([1, 2]).needs);
});

test("correlation, correlation at a lag, and departures from the usual", () => {
  assert.ok(near(pearson([1, 2, 3, 4], [2, 4, 6, 8]).r, 1));
  assert.ok(near(pearson([1, 2, 3, 4], [8, 6, 4, 2]).r, -1));
  assert.equal(pearson([1, 2, NaN, 4, 5], [2, 4, 6, null, 10]).n, 3, "a pair with one value missing is left out");
  assert.ok(Number.isNaN(pearson([1, 1, 1], [1, 2, 3]).r), "a column that does not vary has no correlation");

  // y repeats x three steps later.
  const x = Array.from({ length: 200 }, (_, i) => Math.sin(i / 5) + Math.sin(i / 1.7));
  const y = x.map((_, i) => (i >= 3 ? x[i - 3] : NaN));
  const rows = lagged(x, y, 6);
  assert.equal(rows.length, 7);
  assert.ok(near(rows[3].r, 1, 1e-9), "the correlation is whole at the lag the copy was made with");
  assert.ok(rows[0].r < 0.9);

  const readings = [
    { g: "jan", v: 10 },
    { g: "jan", v: 14 },
    { g: "feb", v: 3 },
  ];
  const usual = usualBy(readings, (r) => r.g, (r) => r.v);
  assert.deepEqual(usual(readings[0]), { usual: 12, anomaly: -2, n: 2 });
  assert.deepEqual(usual(readings[2]), { usual: null, anomaly: null, n: 1 }, "one reading has no usual to depart from");

  const a = agreement([[1, 0.9], [2, 2.1], [3, 2.9], [4, 4.1]]);
  assert.equal(a.n, 4);
  assert.ok(near(a.bias, 0, 1e-9));
  assert.ok(a.low < 0 && a.high > 0);
  assert.ok(agreement([[1, 2]]).needs);
});

// ── measures ─────────────────────────────────────────────────────────────────────────────

test("contraction, coverage and errors say what they rest on", () => {
  assert.equal(contraction(10, 4), 0.6);
  assert.equal(contraction(0, 4), null, "a band of no width cannot be narrowed by a share");
  assert.equal(contraction(Infinity, 4), null);

  const c = coverage([
    { low: 0, high: 1, actual: 0.5 },
    { low: 0, high: 1, actual: 1 },
    { low: 0, high: 1, actual: -0.2 },
    { low: 0, high: 1, actual: 1.4 },
    { low: null, high: 1, actual: 0.5 },
  ]);
  assert.deepEqual(c, { n: 4, within: 2, below: 1, above: 1, unknown: 1, share: 0.5 });
  assert.equal(coverage([]).share, null);

  const e = errors([[2, 1], [0, 1], [3, 1], [NaN, 1]]);
  assert.equal(e.n, 3);
  assert.ok(near(e.bias, 2 / 3));
  assert.ok(near(e.mae, 4 / 3));
  assert.ok(near(e.rmse, Math.sqrt(2)));
});

test("steps from a source, the sources under a node, and how many paths share none", () => {
  const edges = [["s1", "d"], ["s2", "e"], ["d", "r"], ["e", "r"], ["r", "x"], ["s1", "x"]];
  const { depth, cyclic } = depths(edges);
  assert.equal(depth.get("s1"), 0);
  assert.equal(depth.get("r"), 2);
  assert.equal(depth.get("x"), 3, "the longest way counts");
  assert.deepEqual(cyclic, []);
  assert.deepEqual(depths([["a", "b"], ["b", "c"], ["c", "b"]]).cyclic.sort(), ["b", "c"], "a ring has no depth");

  const under = ancestry(edges);
  assert.deepEqual(under.get("x"), ["s1", "s2"]);
  assert.deepEqual(under.get("d"), ["s1"]);
  assert.deepEqual(under.get("s1"), ["s1"], "a source rests on itself");

  assert.equal(independent([["terra"], ["terra"], ["terra"]]), 1, "three estimates of one instrument are one observation");
  assert.equal(independent([["terra"], ["aqua"], ["terra", "rain"]]), 2);
  assert.equal(independent([["a"], ["b"], ["c"]]), 3);
  assert.equal(independent([]), 0);
});

// ── the ground ───────────────────────────────────────────────────────────────────────────

test("on exact heights a tilted plane has its slope and faces downhill; on banded flat ground the facing is undecided", () => {
  const R = 5;
  const C = 5;
  // Rising to the east by 1 m per 10 m cell: it faces west, at atan(0.1).
  const plane = Array.from({ length: R * C }, (_, i) => i % C);
  const s = slopes(plane, plane, R, C, 10, 10);
  const mid = 2 * C + 2;
  assert.ok(near(s.slope_mid[mid], (Math.atan(0.1) * 180) / Math.PI, 1e-9));
  assert.ok(near(s.slope_low[mid], s.slope_high[mid], 1e-9), "exact heights give an exact slope");
  assert.equal(s.faces[mid], "west");
  assert.ok(near(s.aspect[mid], 270, 1e-9));
  assert.equal(s.faces[0], "edge");
  assert.ok(Number.isNaN(s.slope_mid[0]));

  // Rising to the north (rows run south): it faces south.
  const north = Array.from({ length: R * C }, (_, i) => R - 1 - Math.floor(i / C));
  assert.equal(slopes(north, north, R, C, 10, 10).faces[mid], "south");

  // Flat, each height known to 4 m either side, cells of 28 m by 31 m.
  const lo = new Array(R * C).fill(96);
  const hi = new Array(R * C).fill(104);
  const flat = slopes(lo, hi, R, C, 28, 31);
  assert.equal(flat.faces[mid], "undecided");
  assert.equal(flat.aspect[mid], null);
  assert.equal(flat.slope_low[mid], 0);
  assert.ok(flat.slope_high[mid] > 7 && flat.slope_high[mid] < 12, `a flat cell's slope may be up to ${flat.slope_high[mid]} degrees`);
  assert.equal(flat.slope_mid[mid], 0);

  assert.equal(sectorOf(0), "north");
  assert.equal(sectorOf(350), "north");
  assert.equal(sectorOf(100), "east");
});

test("shading, ruggedness, drainage counts and the horizon", () => {
  const R = 5;
  const C = 5;
  const level = new Array(R * C).fill(100);
  const lit = shade(level, R, C, 10, 10, { azimuth: 315, altitude: 45 });
  assert.ok(near(lit[12], Math.SQRT1_2, 1e-9), "level ground under a light half way up is lit by sin 45°");
  // A slope rising to the south-east faces the north-west light and is brighter.
  const facing = Array.from({ length: R * C }, (_, i) => (i % C) + Math.floor(i / C));
  assert.ok(shade(facing, R, C, 10, 10, { azimuth: 315, altitude: 45 })[12] > lit[12]);

  assert.equal(ruggedness(level, R, C)[12], 0);
  const bump = [...level];
  bump[12] = 103;
  assert.ok(near(ruggedness(bump, R, C)[12], Math.sqrt(8 * 9), 1e-9));

  // A row of three cells draining east into a pit, and one cell with nothing decided.
  const drain = ["east", "east", "pit", "undecided"];
  const { count, in_a_ring } = drainedInto(drain, 1, 4);
  assert.deepEqual([...count], [0, 1, 2, 0]);
  assert.equal(in_a_ring, 0);
  assert.equal(drainedInto(["east", "west"], 1, 2).in_a_ring, 2, "two cells shedding to each other have no count");

  // A wall 10 m high, 20 m east of the observer; exact heights.
  const wallLo = new Array(R * C).fill(0);
  for (let r = 0; r < R; r += 1) wallLo[r * C + 4] = 10;
  const h = horizon(wallLo, wallLo, R, C, 10, 10, 12, { bearings: 4, eye: 0 });
  assert.equal(h.length, 4);
  assert.ok(near(h[1].bearing, 90));
  assert.ok(near(h[1].high, (Math.atan(10 / 20) * 180) / Math.PI, 1e-9));
  assert.ok(near(h[1].low, h[1].high, 1e-9), "exact heights give an exact horizon");
  assert.ok(near(h[3].high, 0, 1e-9), "level ground to the west");
  assert.equal(h[1].reach_m, 20);
});

// ── tables ───────────────────────────────────────────────────────────────────────────────

test("greenness rows carry the usual for their period, and Terra and Aqua are paired eight days apart", () => {
  const terra = { rows: [["2020-01-01", 0.6], ["2021-01-01", 0.8], ["2021-01-17", 0.5]] };
  const aqua = { rows: [["2021-01-09", 0.7], ["2021-01-25", 0.45], ["2021-02-10", 0.4]] };
  const rows = T.greennessRows([{ dataset: "mod13q1", sensor: "Terra", series: terra }, { dataset: "myd13q1", sensor: "Aqua", series: aqua }]);
  assert.equal(rows.length, 6);
  const first = rows.find((r) => r.record === "mod13q1|2021-01-01");
  assert.equal(first.usual, 0.7);
  assert.equal(first.anomaly, 0.1);
  assert.equal(first.day, 1);
  assert.equal(first.month, "01 Jan");
  assert.equal(rows.find((r) => r.record === "mod13q1|2021-01-17").anomaly, null, "one reading of a period has no usual");

  const { rows: pairs, summary } = T.sensorPairs(terra, aqua);
  assert.deepEqual(pairs.map((p) => [p.terra_date, p.aqua_date]), [["2021-01-01", "2021-01-09"], ["2021-01-17", "2021-01-25"]]);
  assert.equal(pairs[0].difference, 0.1);
  assert.ok(summary.needs, "two pairs are too few for limits of agreement");
});

test("surface, soil and weather rows keep what was not read as null, never zero", () => {
  const surface = T.surfaceRows([{ dataset: "mod11a2", sensor: "Terra", series: { rows: [["2025-01-01", null, null, 299.7, 21.9], ["2025-01-09", 303.5, 9.4, null, null]] } }]);
  assert.deepEqual(surface.map((r) => r.record), ["mod11a2|2025-01-01|night", "mod11a2|2025-01-09|day"]);
  assert.equal(surface[0].overpass, "Terra, night");

  const soil = T.soilLayerRows({ rows: [["2025-01-01", 28, 27, 26, 25, 0.2, 0.2, 0.15, 0.15], ["2025-01-02", 29, 28, 26, 25, 0.25, 0.2, 0.15, 0.15], ["2025-01-05", 29, 28, 26, 25, 0.2, 0.2, 0.15, 0.15]] }, [[0, 7], [7, 28], [28, 100], [100, 255]]);
  assert.equal(soil.rows.length, 12);
  assert.equal(soil.rows[0].layer, "0–7 cm");
  assert.equal(soil.rows[0].moisture_change, null, "the first day has no day before");
  assert.equal(soil.rows[4].moisture_change, 0.05);
  assert.equal(soil.rows[8].moisture_change, null, "a gap of days is not a day's change");

  const weather = T.weatherRows([["2024-06-30", 15, 24, 8, 2, 2.5], ["2024-07-01", 14, 23, 7, 0, 2.4], ["2024-07-02", 14, 22, 9, 3.5, 2.2], ["2024-07-03", 14, 22, 9, null, 2.2], ["2024-07-04", 14, 22, 9, 1, 2.2]]);
  assert.equal(weather[0].rain_year, "2023/24");
  assert.equal(weather[1].rain_year, "2024/25");
  assert.equal(weather[1].rain_since_july, 0);
  assert.equal(weather[2].rain_since_july, 3.5);
  assert.equal(weather[3].rain_since_july, null, "a day of rain missing ends the sum");
  assert.equal(weather[4].rain_since_july, null);
  assert.equal(weather[0].range, 16);
  assert.equal(weather[0].deficit, -0.5);
  assert.deepEqual(weather.map((r) => r.wet), ["1 mm or more", "none", "1 mm or more", null, "1 mm or more"]);

  const green = T.greennessRows([{ dataset: "mod13q1", sensor: "Terra", series: { rows: [["2024-07-04", 0.3]] } }]);
  const response = T.responseRows(green, weather);
  assert.equal(response[0].rain_16, null, "a window that reaches before the record has no sum");
});

test("captures carry the gap to the one before and how well the orbit's repeat was kept", () => {
  const captures = [
    { id: "a", time: "2026-01-01T08:07:03Z", platform: "sentinel-2a", cloud_cover: 10, sun_elevation: 60, sun_azimuth: 80, cells: null },
    { id: "b", time: "2026-01-06T08:07:02Z", platform: "sentinel-2b", cloud_cover: 0, sun_elevation: 60, sun_azimuth: 80, cells: null, why: "timed out" },
    { id: "c", time: "2026-01-11T08:07:05Z", platform: "sentinel-2a", cloud_cover: 0, sun_elevation: 60, sun_azimuth: 80, cells: null },
  ];
  const rows = T.captureRows(captures, 1024);
  assert.equal(rows[0].gap, null);
  assert.equal(rows[1].gap, 5);
  assert.equal(rows[0].repeat_off, null, "the first capture of a satellite has none before it");
  assert.equal(rows[2].repeat_off, 2, "ten days and two seconds after the same satellite's last");
  assert.deepEqual(rows.map((r) => r.read), ["no clear cell", "not fetched", "no clear cell"]);

  const events = T.eventRows([{ source: "capture", dates: ["2026-01-01", "2026-01-06"] }]);
  assert.deepEqual(events.map((e) => e.record), ["capture|2026-01-01", "capture|2026-01-06"]);
  assert.equal(events[0].in_year, "2026");
});

test("a satellite straight overhead is 90° up and as far as it is high; passes are the stretches above the horizon", () => {
  const seen = T.look({ latitude: -25, longitude: 31.5 }, { latitude: -25, longitude: 31.5, altitude_km: 700 });
  assert.ok(near(seen.elevation, 90, 1e-6));
  assert.ok(near(seen.range_km, 700, 1e-6));
  // Due north of the place and low: bearing 0, well below overhead.
  const northward = T.look({ latitude: -25, longitude: 31.5 }, { latitude: -15, longitude: 31.5, altitude_km: 700 });
  assert.ok(northward.azimuth < 0.01 || northward.azimuth > 359.99);
  assert.ok(northward.elevation > 20 && northward.elevation < 40);

  const samples = [
    [0, -15, 31.5, 700, 28],
    [30, -20, 31.5, 700, 50],
    [60, -25, 31.5, 700, 90],
    [90, -60, 31.5, 700, -20],
    [120, -25, 31.5, 700, 90],
  ];
  const rows = T.trackRows([{ id: "x", label: "X", samples }], { latitude: -25, longitude: 31.5 }, (bearing) => (bearing < 90 || bearing > 270 ? { low: 30, high: 60 } : { low: -1, high: 1 }));
  assert.equal(rows.length, 5);
  assert.equal(rows[0].sky, "behind the ground", "28° is under a horizon whose band starts at 30°");
  assert.equal(rows[1].sky, "undecided against the ground");
  assert.equal(rows[3].sky, "below the level horizon");
  assert.equal(rows[3].sky_east, null);
  assert.ok(Math.abs(rows[2].elevation_difference) < 1e-3, "the page's elevation agrees with the one given");
  assert.ok(rows[1].range_rate < 0, "the satellite is coming closer");
  assert.equal(rows[0].range_rate, null);

  const passes = T.passRows(rows);
  assert.equal(passes.length, 2);
  assert.equal(passes[0].highest, 90);
  assert.ok(near(passes[0].minutes, 1, 1e-9));
});

test("two soil products are set side by side only where layer and unit agree", () => {
  const bands = [
    { record: "s1", product: "SoilGrids", property: "clay", unit: "%", depth: "0–5 cm", top: 0, bottom: 5, low: 3, high: 60, width: 57 },
    { record: "s2", product: "SoilGrids", property: "clay", unit: "%", depth: "60–100 cm", top: 60, bottom: 100, low: 4, high: 80, width: 76 },
    { record: "i1", product: "iSDAsoil", property: "clay", unit: "%", depth: "0–20 cm", top: 0, bottom: 20, low: 20, high: 30, width: 10 },
    { record: "i2", product: "iSDAsoil", property: "sand", unit: "%", depth: "0–20 cm", top: 0, bottom: 20, low: 70, high: 90, width: 20 },
    { record: "s3", product: "SoilGrids", property: "sand", unit: "%", depth: "0–5 cm", top: 0, bottom: 5, low: 10, high: 50, width: 40 },
  ];
  const rows = T.soilOverlapRows(bands);
  assert.equal(rows.length, 2, "layers that share no depth are not set side by side");
  const clay = rows.find((r) => r.property === "clay");
  assert.equal(clay.relation, "share values");
  assert.deepEqual([clay.low, clay.high], [20, 30]);
  assert.equal(clay.narrower_by, 0, "the shared band is as wide as the narrower one");
  const sand = rows.find((r) => r.property === "sand");
  assert.equal(sand.relation, "share none");
  assert.equal(sand.low, null);
});

test("the air's table holds the forecast's bands, what the engine derives, and its refusals with their sentences", () => {
  const hour = (time, t) => ({
    time,
    inputs: {
      temperature: { lo: t, hi: t + 1 },
      relative_humidity: { lo: 0.5, hi: 0.6 },
      wind_speed: { lo: 2, hi: 3 },
      pressure: { lo: 97000, hi: 97200 },
      precipitation: { lo: 0, hi: 0.05 },
    },
  });
  const rows = T.airRows({ hours: [hour("2026-12-31T00:00+02:00", 298), hour("2026-12-31T01:00+02:00", 297)] }, gdw, { hours: 2 });
  const at = (quantity, i = 0) => rows.filter((r) => r.quantity === quantity)[i];

  assert.equal(at("temperature").basis, "reading");
  assert.equal(at("temperature").steps, "0");
  assert.equal(at("precipitation"), undefined, "rain is not a state of the air the tools take");
  const dew = at("dew_point");
  assert.equal(dew.basis, "derived");
  assert.equal(dew.tool, "dew-point");
  assert.ok(dew.low < dew.high && dew.high < 298 + 1, "the dew point lies below the air's temperature");
  assert.equal(dew.steps, "1");
  assert.equal(at("radio_refractivity").steps, "2", "it takes the vapour pressure another tool gave");
  assert.equal(at("temperature", 1).hour, 1);

  const refused = rows.filter((r) => r.status === "refused");
  assert.ok(refused.length > 0, "wind chill is not defined for warm air, and the engine says so");
  for (const r of refused) {
    assert.equal(r.low, null);
    assert.ok(r.sentence && r.sentence.length > 5, `${r.quantity} carries the engine's sentence`);
  }
  assert.ok(refused.every((r) => /needs/.test(r.sentence)), "a refusal's sentence is the engine's own");
  assert.equal(at("wavelength").basis, "stated", "the wavelength the optical tool wants is stated, and shown as stated");
  assert.equal(at("optical_refractivity").status, "band");
  // With nothing stated, the optical tool is not asked, and the row says so in the page's words.
  const bare = T.airRows({ hours: [hour("2026-12-31T00:00+02:00", 298)] }, gdw, { hours: 1, stated: {} });
  const optical = bare.find((r) => r.quantity === "optical_refractivity");
  assert.equal(optical.status, "not asked");
  assert.equal(optical.sentence, "not asked: no band is held for wavelength");
  assert.equal(describe("air", optical, { manifest: gdw.describe() }).value.kind, "words");
  const names = new Set(rows.map((r) => r.quantity));
  for (const q of ["pressure", "air_density", "vapour_pressure", "optical_refractivity", "radio_refractivity", "sound_speed"]) assert.ok(names.has(q), `the catalogue opens a figure on ${q}`);

  const held = [...new Set(rows.filter((r) => r.status === "band").map((r) => r.quantity))];
  const edges = T.toolEdges(gdw.describe(), held);
  const state = new Map(edges.map((e) => [e.tool, e.state]));
  assert.equal(state.size, gdw.describe().tools.length, "every tool of the manifest is in the table");
  assert.equal(state.get("dew-point"), "can be asked");
  assert.equal(state.get("convective-energy"), "waits for an input");
  assert.equal(edges.find((e) => e.tool === "convective-energy").waits_for, "profile");
});

test("small tables: supports, the variogram, the spectrum and correlations", () => {
  const supports = T.supportRows(DATASETS);
  assert.ok(supports.length >= 10);
  assert.ok(supports.every((s) => DATASETS.find((d) => d.id === s.dataset).reader), "a dataset nothing reads has no support to show");
  assert.equal(supports.find((s) => s.dataset === "mod13q1").period, 16);

  // Heights rising 1 m per cell to the east: half the squared difference at h cells is h²/2.
  const terrain = [];
  for (let r = 0; r < 6; r += 1) for (let c = 0; c < 6; c += 1) terrain.push({ row: r, col: c, height: c });
  const v = T.variogramRows(terrain, { east_m: 10, north_m: 10 }, 3);
  assert.equal(v.find((x) => x.direction === "east–west" && x.distance === 20).half_squared, 2);
  assert.equal(v.find((x) => x.direction === "north–south" && x.distance === 20).half_squared, 0);

  // A pure wave of four cycles over the record holds all its variance at four waves.
  const n = 240;
  const wave = Array.from({ length: n }, (_, i) => 5 + 2 * Math.sin((2 * Math.PI * 4 * i) / n));
  const s = T.spectrumRows(wave, "wave", { waves: 20 });
  const peak = s.reduce((a, b) => (b.power > a.power ? b : a));
  assert.equal(peak.waves, 4);
  assert.equal(peak.period, 60);
  assert.ok(near(peak.power, 2, 1e-6), "a wave of amplitude 2 has variance 2");
  assert.ok(peak.share > 0.999);

  const c = T.correlationRows({ a: [1, 2, 3, 4], b: [2, 4, 6, 8], c: [4, 3, 2, 1] }, pearson);
  assert.equal(c.length, 3);
  assert.equal(c.find((x) => x.pair === "a and c").r, -1);
});

// ── the catalogue ────────────────────────────────────────────────────────────────────────

test("the catalogue holds 250 templates, numbered without a gap, each in its family and each resolved one way", () => {
  assert.equal(TEMPLATES.length, 250);
  TEMPLATES.forEach((t, i) => assert.equal(t.n, i + 1, `template ${i + 1} is in its place`));
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, 250);
  assert.equal(FAMILIES.reduce((n, f) => n + (f.to - f.from + 1), 0), 250);
  for (let i = 1; i < FAMILIES.length; i += 1) assert.equal(FAMILIES[i].from, FAMILIES[i - 1].to + 1);

  const hrefs = new Set([...LEFT_RAIL, ...RIGHT_RAIL].map((e) => e.href));
  for (const t of TEMPLATES) {
    const ways = [t.figure, t.page, t.refused].filter(Boolean).length;
    assert.equal(ways, 1, `template ${t.n} is drawn, on a page, or refused, and only one of them`);
    assert.ok(t.what.length > 8);
    if (t.figure) assert.ok(FIGURES[t.figure], `template ${t.n} names the figure ${t.figure}`);
    if (t.page) {
      assert.ok(hrefs.has(t.page), `template ${t.n} points at ${t.page}, which the rails hold`);
      assert.ok(t.says.length > 10);
    }
    if (t.refused) {
      assert.ok(REFUSALS[t.refused], `template ${t.n} is refused for a named reason`);
      assert.ok(t.needs.length > 5, `template ${t.n} says what it needs`);
    }
  }
  assert.equal(template(73).name, "Spectral index time series");
  assert.equal(template(0), null);

  const all = tally();
  assert.equal(all.drawn + all.page + all.refused, 250);
  assert.equal(Object.values(all.why).reduce((a, b) => a + b, 0), all.refused);
  assert.equal(Object.values(all.families).reduce((n, f) => n + f.total, 0), 250);
  assert.ok(all.drawn >= 100, `${all.drawn} templates are drawn`);
});

test("a template that opens on a choice names one its table can hold", () => {
  const reasons = new Set(REASONS.map((r) => r.label));
  const soil = new Set(Object.values(T.SOIL_SAME).map((s) => s.label));
  for (const t of TEMPLATES.filter((x) => x.figure)) {
    const figure = FIGURES[t.figure];
    if (!t.first) continue;
    assert.ok(figure.by, `template ${t.n} opens on a choice, so its figure splits its table`);
    if (figure.by === "reason") assert.ok(reasons.has(t.first), `template ${t.n} opens on a reason that exists: ${t.first}`);
    if (figure.table === "soilBands" || figure.table === "soilCells") assert.ok(soil.has(t.first), `template ${t.n} opens on a soil property both products carry`);
  }
});

// ── the figures ──────────────────────────────────────────────────────────────────────────

test("every figure reads fields its table declares, and holds to spectacular's rules at every width", () => {
  const used = new Set(TEMPLATES.filter((t) => t.figure).map((t) => t.figure));
  for (const [id, figure] of Object.entries(FIGURES)) {
    assert.ok(used.has(id), `the figure ${id} is drawn by a template`);
    assert.ok(TABLES[figure.table], `the figure ${id} reads a table the loader fills: ${figure.table}`);
    assert.ok(describes(figure.table), `rows of ${figure.table} can be opened as records`);
    const defs = fieldsDeclared(figure.table);
    assert.ok(defs, `the table ${figure.table} declares its fields`);
    for (const name of fieldsOf(figure)) assert.ok(defs[name], `${id} reads ${name}, which ${figure.table} declares`);
    if (figure.by) assert.equal(defs[figure.by].type, "nominal", `${id} is split by a category`);
    for (const grid of [4, 2, 1]) {
      const spec = specOf(id, { grid });
      assert.deepEqual(problemsOf(spec), [], `${id} at ${grid} columns`);
      assert.ok(spec.views.every((v) => v.span <= spec.layout.columns), "no view is wider than the panel");
      assert.equal(spec.key, "record");
    }
  }
  assert.throws(() => specOf("no-such-figure"));
  assert.ok(problemsOf({ key: "record", fields: { record: { type: "nominal" }, a: { type: "nominal" } }, views: [{ id: "v", type: "histogram", field: "a" }] }).length, "a histogram of a category is a problem");
});

test("a figure split by a category is drawn for one value at a time, and its columns are typed", () => {
  const rows = [
    { record: "a", product: "SoilGrids", property: "clay", depth: "0–5 cm", band: "000–5 cm, SoilGrids", top: 0, low: 3, high: 60, mid: 20, width: 57 },
    { record: "b", product: "iSDAsoil", property: "clay", depth: "0–20 cm", band: "000–20 cm, iSDAsoil", top: 0, low: 20, high: 30, mid: 25, width: 10 },
    { record: "c", product: "SoilGrids", property: "sand", depth: "0–5 cm", band: "000–5 cm, SoilGrids", top: 0, low: 10, high: 50, mid: null, width: 40 },
  ];
  const figure = FIGURES.soilProducts;
  assert.deepEqual(choicesOf(figure, rows), ["clay", "sand"]);
  assert.equal(rowsFor(figure, rows, "clay").length, 2);
  const cols = columnsOf(figure, rowsFor(figure, rows, "sand"));
  assert.equal(cols.low.type, "quantitative");
  assert.ok(Number.isNaN(cols.mid.values[0]), "a value that was not given is drawn as no mark, not at zero");
  assert.equal(cols.record.type, "nominal");
  assert.equal(rowsFor(FIGURES.dem, rows, null).length, 3, "a figure with no split draws the whole table");
});

// ── the record behind a mark ─────────────────────────────────────────────────────────────

test("a row opens as a record that says what it is, on what basis, and what was decided", () => {
  const bases = new Set(["reading", "derived", "estimated", "stated"]);
  const samples = {
    greenness: { record: "mod13q1|2025-08-29", dataset: "mod13q1", sensor: "Terra", date: "2025-08-29", taken: null, greenness: 0.2646, usual: 0.2859, anomaly: -0.0213, usual_n: 20 },
    surface: { record: "myd11a2|2012-01-17|day", dataset: "myd11a2", sensor: "Aqua", pass: "day", date: "2012-01-17", temperature: 301.48, hour: 13.6, usual: 311.88, anomaly: -10.4, usual_n: 13 },
    terrain: { record: "G[64,5]", east: 140, north: 1938.5, low: 353.7, high: 361.7, height: 357.7, slope_low: 0, slope_high: 9.1, slope: 1.2, faces: "undecided", rugged: 2, shade: 0.7, drain: "undecided", status: "read" },
    soilBands: { record: "soilgrids|clay|0-5", product: "SoilGrids", property: "clay", unit: "%", depth: "0–5 cm", low: 3.1, high: 69.1, mid: 20.2 },
    soilOverlap: { record: "x", property: "sand", unit: "%", layers: "0–5 cm and 0–20 cm", relation: "share none", low: null, high: null, width_first: 40, width_second: 20, width_shared: null },
    check: { record: "ahead_all|2020-01-01", class: "every earlier year", asked: 2020, day: 31, actual: 0.7, low: 0.4, high: 0.6, miss: 0.1, hit: "above", records: 19 },
  };
  for (const [table, row] of Object.entries(samples)) {
    const r = describe(table, row, {});
    assert.equal(r.id, String(row.record));
    assert.ok(r.name && r.definition && r.subject, `${table} says what it is`);
    assert.ok(bases.has(r.basis), `${table} has a basis: ${r.basis}`);
    assert.ok(r.decision.length > 10, `${table} says what was decided`);
    assert.ok(r.value.text.length > 0);
    assert.ok(r.spatial && r.temporal && r.uncertainty, `${table} says what it stands for and how sure it is`);
  }
  const height = describe("terrain", samples.terrain, {});
  assert.equal(height.value.kind, "band");
  assert.equal(height.value.width, 8);
  assert.ok(height.limits.some((l) => l.includes("not decided")), "an undecided facing is a stated limit");
  assert.equal(describe("soilOverlap", samples.soilOverlap).value.kind, "words", "two bands that share no value have no shared band to print");
  assert.match(describe("check", samples.check).decision, /^Missed/);
  assert.match(describe("greenness", samples.greenness).decision, /^None/, "the exchange admits and excludes no reading");
  assert.ok(describe("greenness", samples.greenness).leads_to.some((l) => l.includes("Vegetation ahead")));
  assert.throws(() => describe("no-such-table", {}));

  // A row of the air opens with the engine's own method and its inputs, each of which can be opened.
  const air = T.airRows({ hours: [{ time: "2026-12-31T00:00+02:00", inputs: { temperature: { lo: 298, hi: 299 }, relative_humidity: { lo: 0.5, hi: 0.6 }, wind_speed: { lo: 2, hi: 3 }, pressure: { lo: 97000, hi: 97200 } } }] }, gdw, { hours: 1 });
  const dew = describe("air", air.find((r) => r.quantity === "dew_point"), { manifest: gdw.describe() });
  assert.equal(dew.basis, "derived");
  assert.match(dew.derivation.method, /saturation/i);
  assert.deepEqual(dew.derivation.inputs.map((i) => i.open.record), ["air|2026-12-31T00:00+02:00|temperature", "air|2026-12-31T00:00+02:00|relative_humidity"]);
  assert.ok(dew.value.text.includes("K"));
  const refused = describe("airNow", air.find((r) => r.status === "refused"), { manifest: gdw.describe() });
  assert.match(refused.decision, /refused/);
  assert.equal(refused.value.kind, "words");

  const summary = summarise([{ record: "a", low: 1, high: 4, product: "x" }, { record: "b", low: 2, high: null, product: "y" }], { record: { type: "nominal" }, low: { type: "quantitative", title: "low" }, high: { type: "quantitative", title: "high" }, product: { type: "nominal", title: "product" } });
  assert.deepEqual(summary.find((s) => s.field === "low"), { field: "low", title: "low", kind: "range", low: 1, high: 2, n: 2, missing: 0 });
  assert.equal(summary.find((s) => s.field === "high").missing, 1);
  assert.deepEqual(summary.find((s) => s.field === "product").counts, [["x", 1], ["y", 1]]);
});

test("every reason's extension is followed back to instruments, and estimates on one instrument are counted once", () => {
  for (const id of Object.keys(SENSORS)) assert.ok(DATASETS.find((d) => d.id === id), `${id} is a dataset of the catalogue`);
  for (const d of DATASETS.filter((x) => x.reader)) assert.ok(SENSORS[d.id], `the dataset ${d.id} names its instruments`);
  assert.ok(isSensor(sensorsOf("mod13q1")[0]));
  assert.ok(!isSensor("greenness"));

  for (const reason of REASONS) {
    const extension = assemble(reason, { place: PLACE, asOf: "2026-12-28", params: paramsOf(reason), gdw });
    const edges = T.restsOnEdges(reason, extension, sensorsOf);
    assert.ok(edges.length > 0, `${reason.id} has edges`);
    const pairs = edges.map((e) => [e.source, e.target]);
    const { depth, cyclic } = depths(pairs);
    assert.deepEqual(cyclic, [], `${reason.id} has no ring`);
    const sources = ancestry(pairs);
    const slots = T.slotRows(reason, extension, depth, sources, isSensor);
    assert.equal(slots.length, reason.slots.length);
    for (const s of slots.filter((x) => x.role === "reading" && x.state === "bound")) assert.ok(s.sensors >= 1, `${reason.id}.${s.slot} is read from an instrument`);
    for (const s of slots.filter((x) => x.role === "estimated" && x.state === "bound")) assert.ok(Number(s.steps) >= 3, `${reason.id}.${s.slot} stands steps from an instrument`);
    const rows = T.ancestryRows(reason, extension, sources, isSensor);
    assert.ok(rows.every((r) => isSensor(r.sensor)));
  }

  const veg = REASONS.find((r) => r.id === "vegetation-ahead");
  const extension = assemble(veg, { place: PLACE, asOf: "2026-12-28", params: paramsOf(veg), gdw });
  const sources = ancestry(T.restsOnEdges(veg, extension, sensorsOf).map((e) => [e.source, e.target]));
  const paths = veg.goal.among.map((slot) => sources.get(slot).filter(isSensor));
  assert.equal(paths.length, 3);
  assert.ok(paths.every((p) => p.includes("MODIS on Terra")), "all three estimates read Terra's greenness");
  assert.equal(independent(paths), 1, "three estimates on one instrument are one observation");
  const shared = T.sharedRows(veg, extension, sources, isSensor);
  assert.ok(shared.some((r) => r.both === "two estimates of the goal"), "the table names estimates of the goal that share an instrument");
});

test("spectacular is entered in the registry as mounted, with the tool the page asks", () => {
  const e = extension("spectacular");
  assert.equal(e.mounted, "page");
  assert.deepEqual(e.tools.map((t) => t.name), ["linked-views"]);
  assert.ok(Object.keys(FIELDS).every((table) => TABLES[table]), "every table with declared fields is one the loader fills");
});

test("a saved figure carries what it is, where its rows come from and its limit", () => {
  const t = template(6);
  const svg = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="10"><g/></svg>';
  const out = withContext(svg, { t, title: "Slope <magnitude> map", about: TABLES.terrain, facts: ["16,384 cells."], rows: 16384, selected: 12 });
  assert.match(out, /^<\?xml version="1.0"\?><svg [^>]*><title>Slope &lt;magnitude&gt; map<\/title><desc>Template 6: /);
  assert.ok(out.includes("12 of 16384 rows were selected when it was saved."));
  assert.ok(out.includes(t.limit.replace(/&/g, "&amp;")), "the template's limit is in the file");
  assert.ok(out.includes("One row is one cell of the ground."));
  assert.ok(out.endsWith("<g/></svg>"));
  assert.ok(withContext(svg, { t, title: "x", about: TABLES.terrain, rows: 3 }).includes("3 rows; nothing was brushed."));
  assert.equal(withContext("not a figure", { t, title: "x", about: TABLES.terrain, rows: 3 }), "not a figure");
});
