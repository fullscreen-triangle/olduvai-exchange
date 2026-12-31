/**
 * The sounding: the columns read from the provider's answer, the rows for charts, the engine's
 * indices and the geometry of the two diagrams.
 *
 * ⭐ `fixtures/sounding.json` is Open-Meteo's real answer for Skukuza (GFS, read 2026-12-31),
 * trimmed to the hours 00:00, 06:00 and 12:00 UTC with every level kept. The weather engine is
 * the vendored bytes the page loads (`public/gdw`), started under Node. So what these tests
 * hold is what a reader of the page gets for that answer, not a model of it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as gdwGlue from "../../../public/gdw/gdw_wasm.js";
import { findTool, parseRefusal, wrap as wrapGdw } from "../gdw/engine.js";
import {
  INDICES, LEVELS, QUANTUM_K, engineProfile, fetchSounding, hodograph, indicesRows, potentialTemperature, profileBase,
  profilesFrom, skewT, soundingRows, soundingUrl, tephigram, windComponents,
} from "./sounding.js";

const bytes = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)));
gdwGlue.initSync({ module: bytes("../../../public/gdw/gdw_wasm_bg.wasm") });
const gdw = wrapGdw(gdwGlue);

const fixture = () => JSON.parse(bytes("./fixtures/sounding.json").toString("utf8"));
const PLACE = { latitude: -25.0197, longitude: 31.4969 };
const NOON = "2026-12-31T12:00Z";
const profiles = profilesFrom(fixture(), { model: "gfs_seamless" });
const noon = profiles.hours.find((h) => h.time === NOON);
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what ?? "value"}: ${a} is not within ${tol} of ${b}`);

// ── the request ──────────────────────────────────────────────────────────────────────────

test("the request carries the place, the fields, the model and the days, and nothing else", () => {
  const url = new URL(soundingUrl(PLACE, { days: 2 }));
  assert.equal(url.origin + url.pathname, "https://api.open-meteo.com/v1/forecast");
  assert.deepEqual([...url.searchParams.keys()].sort(), ["forecast_days", "hourly", "latitude", "longitude", "models", "timezone", "wind_speed_unit"]);
  assert.equal(url.searchParams.get("latitude"), "-25.0197");
  assert.equal(url.searchParams.get("longitude"), "31.4969");
  assert.equal(url.searchParams.get("models"), "gfs_seamless");
  assert.equal(url.searchParams.get("forecast_days"), "2");
  assert.equal(url.searchParams.get("wind_speed_unit"), "ms");
  assert.equal(url.searchParams.get("timezone"), "GMT");
  const fields = url.searchParams.get("hourly").split(",");
  for (const l of LEVELS) for (const stem of ["temperature", "relative_humidity", "dew_point", "wind_speed", "wind_direction", "geopotential_height"]) assert.ok(fields.includes(`${stem}_${l}hPa`), `${stem} at ${l} hPa`);
  assert.equal(fields.length, 12 + LEVELS.length * 6);
  // The fixture is the answer to this reader's own request.
  assert.equal(fixture().recorded.url, soundingUrl(PLACE, { days: 1 }));
});

test("a fetch never throws: it answers with the sounding or with a reason", async () => {
  const ok = await fetchSounding(PLACE, { days: 1 }, async () => ({ ok: true, json: async () => fixture() }));
  assert.equal(ok.ok, true);
  assert.equal(ok.sounding.hours.length, 3);
  assert.equal(ok.sounding.source.url, soundingUrl(PLACE, { days: 1 }));

  const down = await fetchSounding(PLACE, {}, async () => { throw new TypeError("fetch failed"); });
  assert.deepEqual(down, { ok: false, reason: "unreachable" });
  const refused = await fetchSounding(PLACE, {}, async () => ({ ok: false, status: 400, text: async () => '{"error":true,"reason":"Cannot initialize WeatherVariable from invalid String value x"}' }));
  assert.deepEqual(refused, { ok: false, reason: "HTTP 400: Cannot initialize WeatherVariable from invalid String value x" });
  const empty = await fetchSounding(PLACE, {}, async () => ({ ok: true, json: async () => ({}) }));
  assert.deepEqual(empty, { ok: false, reason: "the response has no hourly block" });
  const nowhere = await fetchSounding({ latitude: null, longitude: 31 }, {}, async () => { throw new Error("not reached"); });
  assert.equal(nowhere.ok, false);
});

// ── the columns ──────────────────────────────────────────────────────────────────────────

test("the source says whose values these are: a weather model's, not a balloon's", () => {
  const s = profiles.source;
  assert.equal(s.basis, "a weather model");
  assert.match(s.what, /not a balloon and not a station/);
  assert.equal(s.model, "gfs_seamless");
  assert.equal(s.elevation_m, 361);
  // The grid point answered for is not the place asked for.
  assert.equal(s.latitude, -25.011383);
  assert.equal(s.longitude, 31.523438);
  assert.deepEqual(s.levels, [...LEVELS]);
  assert.deepEqual(s.levels_missing, []);
  assert.deepEqual(profiles.hours.map((h) => h.time), ["2026-12-31T00:00Z", "2026-12-31T06:00Z", NOON]);
});

test("a column is in SI, from the ground up", () => {
  assert.deepEqual(noon.levels.map((l) => l.pressure_hpa), [...LEVELS]);
  assert.deepEqual(noon.levels.find((l) => l.pressure_hpa === 950), {
    pressure_hpa: 950, height_m: 521, temperature_k: 310.25, relative_humidity: 0.22, dew_point_k: 285.05, wind_speed: 6.16, wind_direction: 12, below_ground: false,
  });
  assert.deepEqual(noon.surface, { pressure_hpa: 967.1, height_m: 361, temperature_k: 314.55, relative_humidity: 0.18, dew_point_k: 285.45, wind_speed: 4.46, wind_direction: 16 });
  assert.deepEqual(noon.diagnosed, { cape: 0, cin: 0, lifted_index: 1.9, freezing_level_height_m: 5610, precipitable_water: 32.6, boundary_layer_height_m: 3300 });
});

test("levels below the ground are marked, hour by hour", () => {
  for (const h of profiles.hours) {
    const below = h.levels.filter((l) => l.below_ground).map((l) => l.pressure_hpa);
    assert.deepEqual(below, [1000, 975], h.time);
    for (const l of h.levels) {
      if (l.below_ground) assert.ok(l.height_m < 361 || l.pressure_hpa >= h.surface.pressure_hpa);
      else assert.ok(l.height_m >= 361 && l.pressure_hpa < h.surface.pressure_hpa);
    }
  }
  // The model prints a temperature under the ground; it is kept, and marked.
  const rows = soundingRows(profiles);
  const buried = rows.find((r) => r.record === `sounding|${NOON}|1000`);
  assert.equal(buried.temperature, 41.5);
  assert.equal(buried.below_ground, true);
  assert.equal(buried.lapse, null);
  assert.equal(rows.filter((r) => r.below_ground).length, 6);
});

test("the surface pressure alone marks a level under the ground, and with neither mark it is not judged", () => {
  const body = fixture();
  // 975 hPa at exactly the ground's height, under a surface pressure of 974.8 hPa: seen for GFS.
  body.hourly.geopotential_height_975hPa = [361, 361, 361];
  body.hourly.surface_pressure = [974.8, 976, 974.8];
  const got = profilesFrom(body).hours.map((h) => h.levels.find((l) => l.pressure_hpa === 975).below_ground);
  assert.deepEqual(got, [true, false, true]);

  const blind = fixture();
  delete blind.elevation;
  delete blind.hourly.surface_pressure;
  const p = profilesFrom(blind);
  assert.ok(p.hours.every((h) => h.surface === null && h.levels.every((l) => l.below_ground === null)));
  // A level that could not be judged is not handed to the engine as air.
  assert.deepEqual(engineProfile(p.hours[0]), []);
  assert.equal(profileBase(p.hours[0]), null);
});

test("a level the model does not carry is left out and named; a value not read is null, not zero", () => {
  const body = fixture();
  for (const key of Object.keys(body.hourly)) if (key.endsWith("_875hPa")) body.hourly[key] = [null, null, null];
  body.hourly.temperature_850hPa[2] = null;
  body.hourly.wind_direction_700hPa[2] = null;
  body.hourly.cape = [null, null, null];
  const p = profilesFrom(body);
  assert.deepEqual(p.source.levels_missing, [875]);
  assert.ok(!p.source.levels.includes(875));
  const rows = soundingRows(p, { hours: [NOON] });
  assert.equal(rows.length, LEVELS.length - 1);
  const r850 = rows.find((r) => r.pressure === 850);
  assert.equal(r850.temperature, null);
  assert.equal(r850.potential_temperature, null);
  assert.equal(r850.lapse, null);
  // The level below it has no lapse either: the next level's temperature was not read.
  assert.equal(rows.find((r) => r.pressure === 900).lapse, null);
  const r700 = rows.find((r) => r.pressure === 700);
  assert.equal(r700.wind_direction, null);
  assert.equal(r700.u, null);
  assert.equal(r700.v, null);
  assert.equal(r700.wind_speed, 3.55);
  assert.equal(p.hours[2].diagnosed.cape, null);
  // The engine is not given the level whose temperature was not read.
  assert.ok(!engineProfile(p.hours[2]).some((l) => l.pressure === 85000));
  assert.throws(() => profilesFrom({ hourly: { time: ["2026-12-31T00:00"] } }), /no pressure level/);
});

// ── the rows ─────────────────────────────────────────────────────────────────────────────

test("one row per hour and level, each with its record", () => {
  const rows = soundingRows(profiles);
  assert.equal(rows.length, 3 * LEVELS.length);
  assert.equal(new Set(rows.map((r) => r.record)).size, rows.length);
  assert.deepEqual(rows.find((r) => r.record === `sounding|${NOON}|850`), {
    record: `sounding|${NOON}|850`, time: NOON, hour: 12, kind: "level", pressure: 850, height: 1520, temperature: 27, dew_point: 9.8, humidity: 34,
    wind_speed: 5.21, wind_direction: 354, u: 0.545, v: -5.181, potential_temperature: 314.42, lapse: 9.51, below_ground: false,
  });
  // `hour` counts from the first hour of the answer, whichever hours are kept.
  assert.deepEqual([...new Set(rows.map((r) => r.hour))], [0, 6, 12]);
  assert.deepEqual([...new Set(soundingRows(profiles, { hours: [NOON] }).map((r) => r.hour))], [12]);
  assert.equal(soundingRows(profiles, { hours: 2 }).length, 2 * LEVELS.length);
  assert.equal(soundingRows(profiles, { hours: [0, NOON] }).length, 2 * LEVELS.length);
  assert.equal(soundingRows(profiles, { hours: [] }).length, 0);
});

test("the surface is a row only when asked for", () => {
  const rows = soundingRows(profiles, { hours: [NOON], surface: true });
  assert.equal(rows.length, LEVELS.length + 1);
  assert.deepEqual(rows[0], {
    record: `sounding|${NOON}|surface`, time: NOON, hour: 12, kind: "surface", pressure: 967.1, height: 361, temperature: 41.4, dew_point: 12.3, humidity: 18,
    wind_speed: 4.46, wind_direction: 16, u: -1.229, v: -4.287, potential_temperature: 317.57, lapse: 26.88, below_ground: false,
  });
  assert.ok(soundingRows(profiles).every((r) => r.kind === "level"));
});

test("the potential temperature of the 1000 hPa level is its temperature", () => {
  for (const r of soundingRows(profiles).filter((x) => x.pressure === 1000)) {
    assert.equal(r.potential_temperature, Math.round((r.temperature + 273.15) * 100) / 100);
  }
  assert.equal(potentialTemperature(300, 1000), 300);
  assert.equal(potentialTemperature(null, 1000), null);
  assert.equal(potentialTemperature(300, null), null);
});

test("the potential temperature is the engine's, level for level", () => {
  for (const l of noon.levels) {
    const a = gdw.evaluate("potential-temperature", { temperature_low: l.temperature_k, temperature_high: l.temperature_k, pressure_low: l.pressure_hpa * 100, pressure_high: l.pressure_hpa * 100 });
    assert.ok(a.values, `${l.pressure_hpa} hPa: ${a.refused}`);
    near(potentialTemperature(l.temperature_k, l.pressure_hpa), a.values.potential_temperature_low, 1e-6, `θ at ${l.pressure_hpa} hPa`);
  }
});

test("a wind from due west blows towards the east: u = +speed, v = 0", () => {
  assert.deepEqual(windComponents(7, 270), { u: 7, v: 0 });
  assert.deepEqual(windComponents(7, 90), { u: -7, v: 0 });
  assert.deepEqual(windComponents(7, 0), { u: 0, v: -7 });
  assert.deepEqual(windComponents(7, 360), { u: 0, v: -7 });
  assert.deepEqual(windComponents(7, 180), { u: 0, v: 7 });
  assert.deepEqual(windComponents(0, 123), { u: 0, v: 0 });
  assert.deepEqual(windComponents(null, 270), { u: null, v: null });
  assert.deepEqual(windComponents(7, null), { u: null, v: null });
  // No negative zero reaches a table.
  assert.ok(Object.is(windComponents(7, 270).v, 0) && Object.is(windComponents(7, 180).u, 0));

  const body = fixture();
  body.hourly.wind_speed_500hPa[2] = 9.5;
  body.hourly.wind_direction_500hPa[2] = 270;
  const row = soundingRows(profilesFrom(body), { hours: [NOON] }).find((r) => r.pressure === 500);
  assert.equal(row.u, 9.5);
  assert.equal(row.v, 0);
});

test("the wind components are the engine's, level for level", () => {
  for (const l of noon.levels) {
    const a = gdw.evaluate("wind-components", { wind_speed_low: l.wind_speed, wind_speed_high: l.wind_speed, wind_direction_low: l.wind_direction % 360, wind_direction_high: l.wind_direction % 360 });
    assert.ok(a.values, `${l.pressure_hpa} hPa: ${a.refused}`);
    const { u, v } = windComponents(l.wind_speed, l.wind_direction);
    near(u, a.values.eastward_wind_low, 1e-6, `u at ${l.pressure_hpa} hPa`);
    near(v, a.values.northward_wind_low, 1e-6, `v at ${l.pressure_hpa} hPa`);
  }
});

test("the lapse is the cooling to the next level above, and there is none at the top", () => {
  const rows = soundingRows(profiles, { hours: [NOON] });
  const at = (p) => rows.find((r) => r.pressure === p);
  near(at(850).lapse, (-(at(825).temperature - at(850).temperature) / (at(825).height - at(850).height)) * 1000, 0.005, "lapse at 850");
  assert.equal(at(100).lapse, null);
  // A well-mixed afternoon layer: close to the dry adiabat's 9.8 K per km from 950 to 725 hPa.
  for (const r of rows.filter((x) => x.pressure <= 950 && x.pressure >= 750)) assert.ok(r.lapse > 9 && r.lapse < 10.5, `${r.pressure}: ${r.lapse}`);
});

test("the provider's dew point lies in the engine's band for the same temperature and humidity", () => {
  // Humidity is printed to a whole percent and temperature and dew point to 0.1 °C.
  let checked = 0;
  for (const h of profiles.hours) {
    for (const l of [h.surface, ...h.levels]) {
      const a = gdw.evaluate("dew-point", {
        temperature_low: l.temperature_k - 0.05,
        temperature_high: l.temperature_k + 0.05,
        relative_humidity_low: Math.max(l.relative_humidity - 0.005, 0.0001),
        relative_humidity_high: Math.min(l.relative_humidity + 0.005, 1),
      });
      assert.ok(a.values, `${h.time} ${l.pressure_hpa} hPa: ${a.refused}`);
      assert.ok(l.dew_point_k >= a.values.dew_point_low - 0.05 && l.dew_point_k <= a.values.dew_point_high + 0.05, `${h.time} ${l.pressure_hpa} hPa: ${l.dew_point_k} against ${a.values.dew_point_low}–${a.values.dew_point_high}`);
      checked += 1;
    }
  }
  assert.equal(checked, 90);
});

// ── the engine's sounding tools ──────────────────────────────────────────────────────────

test("the manifest gives the profile's shape, and the units the rows assume", () => {
  const manifest = gdw.describe();
  const units = { precipitable_water: "unit:KiloGM-PER-M2", freezing_level_pressure: "unit:PA", freezing_level_height: "unit:M", cape: "unit:J-PER-KiloGM", cin: "unit:J-PER-KiloGM", lifted_index: "unit:K" };
  for (const spec of INDICES) {
    const tool = findTool(manifest, spec.tool);
    assert.equal(tool.family, "sounding");
    assert.deepEqual(tool.takes, ["profile"]);
    assert.equal(tool.inputs.length, 1);
    assert.equal(tool.inputs[0].kind, "object");
    assert.equal(tool.inputs[0].shape, "a list of levels from the surface up, pressures strictly falling: {pressure, temperature_low, temperature_high, dew_point_low, dew_point_high}; pressure in Pa, temperatures in K");
    const out = tool.outputs.find((o) => o.slot === spec.slot);
    assert.equal(out.unit, units[spec.index]);
    assert.equal(spec.per, spec.index === "freezing_level_pressure" ? 100 : 1);
  }
});

test("the engine's profile starts at the surface and takes only the air above it", () => {
  const profile = engineProfile(noon);
  assert.equal(profile.length, 28);
  assert.deepEqual(profile[0], { pressure: 96710, temperature_low: 314.5, temperature_high: 314.6, dew_point_low: 285.4, dew_point_high: 285.5 });
  assert.deepEqual(profile[1], { pressure: 95000, temperature_low: 310.2, temperature_high: 310.3, dew_point_low: 285, dew_point_high: 285.1 });
  assert.equal(profile[profile.length - 1].pressure, 10000);
  for (let i = 1; i < profile.length; i += 1) assert.ok(profile[i].pressure < profile[i - 1].pressure);
  for (const l of profile) {
    near(l.temperature_high - l.temperature_low, QUANTUM_K, 1e-9, "the temperature band");
    near(l.dew_point_high - l.dew_point_low, QUANTUM_K, 1e-9, "the dew point band");
  }
  assert.deepEqual(profileBase(noon), { from: "surface", pressure_hpa: 967.1, height_m: 361 });
  // Without the model's surface the column starts at the first level in the air.
  const aloft = { ...noon, surface: null };
  assert.equal(engineProfile(aloft)[0].pressure, 95000);
  assert.deepEqual(profileBase(aloft), { from: "950 hPa", pressure_hpa: 950, height_m: 521 });
});

test("the engine's sounding tools answer with bands for a real column", () => {
  const rows = indicesRows(profiles, gdw);
  assert.equal(rows.length, 3 * INDICES.length);
  assert.equal(new Set(rows.map((r) => r.record)).size, rows.length);
  for (const r of rows) {
    assert.equal(r.status, "band", `${r.record}: ${r.sentence}`);
    assert.equal(r.sentence, null);
    assert.ok(r.low <= r.high, r.record);
    assert.equal(r.from, "surface");
    assert.equal(r.base_height, 361);
    assert.equal(r.levels, 28);
  }
  const at = (index, time = NOON) => rows.find((r) => r.record === `index|${time}|${index}`);
  // What the engine answered for the noon column when the fixture was recorded.
  const noonBands = {
    precipitable_water: [31.3187123, 31.5409132, "kg/m²"],
    freezing_level_pressure: [520.443689, 521.572266, "hPa"],
    freezing_level_height: [5243.24242, 5262.52983, "m"],
    cape: [272.340417, 296.993408, "J/kg"],
    cin: [0, 0, "J/kg"],
    lifted_index: [2.01146472, 2.22453765, "K"],
  };
  for (const [index, [low, high, unit]] of Object.entries(noonBands)) {
    near(at(index).low, low, 1e-6, `${index} low`);
    near(at(index).high, high, 1e-6, `${index} high`);
    assert.equal(at(index).unit, unit);
    assert.equal(at(index).hour, 12);
  }
  // Pa to hPa leaves the engine's digits and no binary tail.
  assert.equal(at("freezing_level_pressure").low, 520.443689);
  // The night column: nowhere buoyant, so no CAPE and the whole negative area as CIN.
  assert.deepEqual([at("cape", "2026-12-31T00:00Z").low, at("cape", "2026-12-31T00:00Z").high], [0, 0]);
  assert.ok(at("cin", "2026-12-31T00:00Z").high < -4000);

  // The model's own figures stand beside the bands: as printed, but for the freezing level
  // (counted from the sea by the model, from the surface by the engine).
  assert.equal(at("precipitable_water").diagnosed, 32.6);
  assert.equal(at("lifted_index").diagnosed, 1.9);
  assert.equal(at("cape").diagnosed, 0);
  assert.equal(at("freezing_level_height").diagnosed, 5610 - 361);
  assert.equal(at("freezing_level_pressure").diagnosed, null);
  // The two agree on where the air freezes to within the model's 10 m print and the band.
  assert.ok(at("freezing_level_height").low - 10 <= 5249 && 5249 <= at("freezing_level_height").high + 10);
});

test("the model's inhibition is printed positive and stands beside the engine's with its sign turned", () => {
  const body = fixture();
  body.hourly.convective_inhibition = [0, 28, null];
  const rows = indicesRows(profilesFrom(body), gdw, { hours: [0] }).concat(indicesRows(profilesFrom(body), { evaluate: () => ({ refused: "x" }) }, { hours: [1, 2] }));
  const cin = rows.filter((r) => r.index === "cin").map((r) => r.diagnosed);
  assert.deepEqual(cin, [0, -28, null]);
  assert.ok(Object.is(cin[0], 0));
});

test("a refusal keeps the engine's sentence, word for word", () => {
  const body = fixture();
  // A column that stops at 600 hPa: the lifted index needs 500 hPa.
  for (const key of Object.keys(body.hourly)) {
    const level = Number(/_(\d+)hPa$/.exec(key)?.[1]);
    if (level && level < 600) body.hourly[key] = [null, null, null];
  }
  const short = indicesRows(profilesFrom(body), gdw, { hours: [NOON] });
  const li = short.find((r) => r.index === "lifted_index");
  assert.equal(li.status, "refused");
  assert.equal(li.sentence, "unsupported: model; needs a profile from below to at or above 500 hPa");
  assert.equal(li.low, null);
  assert.equal(li.high, null);
  assert.deepEqual(parseRefusal(li.sentence), { label: "unsupported", blocker: "model", needs: "a profile from below to at or above 500 hPa", sentence: li.sentence });
  // The water in the column below 600 hPa is still answered.
  assert.equal(short.find((r) => r.index === "precipitable_water").status, "band");

  // A column with one level in the air and no surface.
  const one = { ...noon, surface: null, levels: noon.levels.filter((l) => l.pressure_hpa >= 950) };
  const rows = indicesRows({ ...profiles, hours: [one] }, gdw);
  assert.equal(rows[0].levels, 1);
  for (const r of rows) {
    assert.equal(r.status, "refused");
    assert.equal(r.sentence, "unsupported: model; needs a profile of at least two levels");
    assert.equal(r.low, null);
  }
  // What the engine says to no profile and to pressures that do not fall.
  assert.deepEqual(gdw.evaluate("lifted-index", {}), { refused: "absent: stage; needs a value for `profile`" });
  assert.deepEqual(gdw.evaluate("lifted-index", { profile: engineProfile(noon).reverse() }), { refused: "unsupported: model; needs a profile whose pressures are positive and fall strictly from the first level" });
});

test("a call that throws is 'failed', with no sentence put in the engine's mouth", () => {
  const broken = { evaluate() { throw new Error("out of memory"); } };
  const rows = indicesRows(profiles, broken, { hours: [NOON] });
  assert.equal(rows.length, INDICES.length);
  for (const r of rows) {
    assert.equal(r.status, "failed");
    assert.equal(r.sentence, null);
    assert.equal(r.error, "out of memory");
    assert.equal(r.low, null);
  }
});

// ── the skew-T log-P diagram ─────────────────────────────────────────────────────────────

test("skew-T: where 0 °C at 1000 hPa falls, and how it moves", () => {
  const p = skewT.point(0, 1000);
  near(p.x, 40 / 90 + Math.log(1.05) / Math.log(10.5), 1e-12, "x");
  near(p.y, Math.log(1.05) / Math.log(10.5), 1e-12, "y");
  // The corners of the paper.
  assert.deepEqual(skewT.point(-40, 1050), { x: 0, y: 0 });
  near(skewT.point(-40, 100).y, 1, 1e-12, "the top");
  near(skewT.point(50, 1050).x, 1, 1e-12, "the right");
  // Warmer at the same pressure: to the right, at the same height, 1/90 of the width per kelvin.
  const warmer = skewT.point(10, 1000);
  near(warmer.x - p.x, 10 / 90, 1e-12, "10 K to the right");
  assert.equal(warmer.y, p.y);
  // Lower pressure at the same temperature: up, and to the right by as much (the skew).
  const higher = skewT.point(0, 500);
  assert.ok(higher.y > p.y);
  near(higher.x - p.x, higher.y - p.y, 1e-12, "45°");
  // The logarithm of pressure: each halving is the same step up.
  near(skewT.point(0, 500).y - skewT.point(0, 1000).y, skewT.point(0, 250).y - skewT.point(0, 500).y, 1e-12, "log p");
  // Without skew it is a plain log-pressure chart; the window can be changed.
  assert.equal(skewT.point(0, 500, { skew: 0 }).x, 40 / 90);
  assert.deepEqual(skewT.point(-30, 1000, { pBottom: 1000, pTop: 200, tMin: -30, tMax: 40 }), { x: 0, y: 0 });
  // What was not read has no place on the paper.
  assert.equal(skewT.point(null, 1000), null);
  assert.equal(skewT.point(0, null), null);
});

test("skew-T: isotherms are straight and parallel, isobars are level", () => {
  const slope = ([a, b]) => (b.y - a.y) / (b.x - a.x);
  for (const t of [-80, -40, 0, 20, 40]) {
    const line = skewT.isotherm(t);
    assert.equal(line.length, 2);
    near(slope(line), 1, 1e-12, `the isotherm of ${t} °C`);
    // Straight: every point of that temperature lies on the line through its two ends.
    for (const p of [900, 700, 500, 300, 150]) {
      const q = skewT.point(t, p);
      near(q.x - line[0].x, q.y - line[0].y, 1e-12, `${t} °C at ${p} hPa`);
    }
  }
  // Parallel: the same distance apart all the way up.
  const a = skewT.isotherm(0);
  const b = skewT.isotherm(10);
  near(b[0].x - a[0].x, b[1].x - a[1].x, 1e-12, "the spacing");
  const isobar = skewT.isobar(500);
  assert.deepEqual(isobar.map((p) => p.x), [0, 1]);
  assert.equal(isobar[0].y, isobar[1].y);
  assert.equal(isobar[0].y, skewT.point(0, 500).y);
});

test("skew-T: a dry adiabat passes through its own θ at 1000 hPa", () => {
  for (const theta of [273.15, 300, 320]) {
    const line = skewT.dryAdiabat(theta, { pBottom: 1000 });
    near(line[0].pressure, 1000, 1e-9, "the first point");
    near(line[0].temperature, theta - 273.15, 1e-9, `θ ${theta}`);
    // 1000 hPa is the bottom edge of this window, and the point sits on that temperature's isotherm.
    near(line[0].y, 0, 1e-12, "the bottom edge");
    near(line[0].x, skewT.isotherm(theta - 273.15, { pBottom: 1000 })[0].x, 1e-12, "on its isotherm");
    // Every point of the line has that potential temperature, by the engine's formula.
    for (const q of skewT.dryAdiabat(theta)) near(potentialTemperature(q.temperature + 273.15, q.pressure), theta, 1e-9, `θ at ${q.pressure}`);
  }
  const line = skewT.dryAdiabat(300);
  assert.equal(line.length, 61);
  near(line[0].pressure, 1050, 1e-9, "from the bottom");
  near(line[60].pressure, 100, 1e-9, "to the top");
  // It leans to the left of the isotherm it starts on: the air cools as it rises.
  assert.ok(line[60].x < skewT.isotherm(line[0].temperature)[1].x);
});

test("skew-T: a saturated adiabat starts at its temperature at 1000 hPa and cools less than the dry one", () => {
  for (const tw of [0, 10, 20, 28]) {
    const line = skewT.moistAdiabat(tw);
    const start = line.find((q) => q.pressure === 1000);
    assert.equal(start.temperature, tw);
    for (let i = 1; i < line.length; i += 1) {
      assert.ok(line[i].pressure < line[i - 1].pressure);
      assert.ok(line[i].temperature < line[i - 1].temperature);
    }
    // Above 1000 hPa it is warmer than the dry adiabat from the same start: condensation heats it.
    for (const q of line.filter((x) => x.pressure < 1000)) {
      assert.ok(q.temperature > (tw + 273.15) * (q.pressure / 1000) ** (2 / 7) - 273.15, `θw ${tw} at ${q.pressure}`);
    }
    // High up the air is nearly dry and the line runs alongside a dry adiabat.
    const top = line[line.length - 1];
    const below = line[line.length - 2];
    near(potentialTemperature(top.temperature + 273.15, top.pressure), potentialTemperature(below.temperature + 273.15, below.pressure), 0.2, `θ at the top of θw ${tw}`);
  }
});

test("skew-T: the saturated adiabat is within 1 K of the engine's own parcel at 500 hPa", () => {
  // A saturated parcel at 1000 hPa lifted to 500 hPa: the engine's lifted index is the
  // environment there (set to 260 K) less its parcel.
  const measured = {};
  for (const tw of [0, 10, 20, 28]) {
    const t = tw + 273.15;
    const profile = [
      { pressure: 100000, temperature_low: t, temperature_high: t, dew_point_low: t, dew_point_high: t },
      { pressure: 50000, temperature_low: 260, temperature_high: 260, dew_point_low: 250, dew_point_high: 250 },
    ];
    const a = gdw.evaluate("lifted-index", { profile });
    assert.ok(a.values, a.refused);
    const engineParcel = 260 - a.values.lifted_index_low - 273.15;
    const line = skewT.moistAdiabat(tw, { pTop: 500 });
    const mine = line[line.length - 1];
    near(mine.pressure, 500, 1e-6, "the top of the line");
    near(mine.temperature, engineParcel, 1, `θw ${tw} °C at 500 hPa`);
    measured[tw] = Math.round((mine.temperature - engineParcel) * 100) / 100;
  }
  // The differences the comment in `sounding.js` states.
  assert.deepEqual(measured, { 0: -0.21, 10: -0.09, 20: 0.27, 28: 0.54 });
});

test("skew-T: a mixing-ratio line holds its mixing ratio at saturation", () => {
  // Bolton (1980) eq. 10 and r = ε e / (p − e), written again here.
  const saturation = (tC) => 6.112 * Math.exp((17.67 * tC) / (tC + 243.5));
  for (const w of [1, 4, 10, 20]) {
    const line = skewT.mixingRatio(w);
    assert.equal(line.length, 61);
    for (const q of line) {
      const e = saturation(q.temperature);
      near((1000 * 0.622 * e) / (q.pressure - e), w, 1e-9, `${w} g/kg at ${q.pressure}`);
    }
    // It leans to the right of the dry adiabats: colder upward, but slowly.
    assert.ok(line[0].temperature > line[60].temperature);
  }
  // 10 g/kg saturates at about 14 °C at 1000 hPa.
  near(skewT.mixingRatio(10, { pBottom: 1000 })[0].temperature, 14, 0.2, "10 g/kg at 1000 hPa");
});

// ── the tephigram ────────────────────────────────────────────────────────────────────────

test("tephigram: one axis is temperature, the other the logarithm of potential temperature", () => {
  // `a` moves with temperature alone.
  assert.equal(tephigram.axes(10, 1000).a, tephigram.axes(10, 400).a);
  near(tephigram.axes(20, 700).a - tephigram.axes(10, 700).a, 10 / 125, 1e-12, "10 K along the temperature axis");
  // `b` moves with potential temperature alone: two states of one θ share it.
  const theta = 300;
  const tAt = (p) => theta * (p / 1000) ** (2 / 7) - 273.15;
  near(tephigram.axes(tAt(1000), 1000).b, tephigram.axes(tAt(500), 500).b, 1e-12, "one θ, one b");
  near(tephigram.axes(tAt(700), 700).b, (273.15 * Math.log(300 / 273.15)) / 125, 1e-12, "b is 273.15 ln(θ / 273.15) / span");
  // The origin of both is 0 °C at 1000 hPa.
  assert.deepEqual(tephigram.axes(0, 1000), { a: 0, b: 0 });
  assert.deepEqual(tephigram.point(0, 1000), { x: 0.5, y: 0.05 });
  assert.equal(tephigram.point(null, 1000), null);
  assert.equal(tephigram.axes(0, null), null);
});

test("tephigram: isotherms rise to the right at 45°, dry adiabats to the left, at right angles", () => {
  const dir = ([a, b]) => {
    const n = Math.hypot(b.x - a.x, b.y - a.y);
    return [(b.x - a.x) / n, (b.y - a.y) / n];
  };
  for (const t of [-60, -20, 0, 30]) {
    const [dx, dy] = dir(tephigram.isotherm(t));
    near(dx, Math.SQRT1_2, 1e-12, `isotherm ${t}: x`);
    near(dy, Math.SQRT1_2, 1e-12, `isotherm ${t}: y`);
    // Straight: a point of that temperature in between lies on the line.
    const [a] = tephigram.isotherm(t);
    const q = tephigram.point(t, 500);
    near(q.x - a.x, q.y - a.y, 1e-12, `${t} °C at 500 hPa`);
  }
  for (const theta of [280, 300, 340]) {
    const [dx, dy] = dir(tephigram.dryAdiabat(theta));
    near(dx, -Math.SQRT1_2, 1e-12, `adiabat ${theta}: x`);
    near(dy, Math.SQRT1_2, 1e-12, `adiabat ${theta}: y`);
    const [a] = tephigram.dryAdiabat(theta);
    const q = tephigram.point(theta * 0.5 ** (2 / 7) - 273.15, 500);
    near(q.x - a.x, -(q.y - a.y), 1e-12, `θ ${theta} at 500 hPa`);
  }
  const [ix, iy] = dir(tephigram.isotherm(0));
  const [ax, ay] = dir(tephigram.dryAdiabat(300));
  near(ix * ax + iy * ay, 0, 1e-12, "the two families");
});

test("tephigram: isobars lie nearly level, pressure falling upward", () => {
  for (const p of [1000, 700, 500, 300]) {
    const line = tephigram.isobar(p, { tMin: -20, tMax: 20 });
    assert.equal(line.length, 61);
    assert.equal(line[0].temperature, -20);
    assert.equal(line[60].pressure, p);
    const rise = Math.abs(line[60].y - line[0].y);
    const run = line[60].x - line[0].x;
    assert.ok(run > 0.4, `${p}: runs to the right`);
    assert.ok(rise < 0.03 * run, `${p}: rises ${rise} over ${run}`);
  }
  assert.ok(tephigram.point(0, 500).y > tephigram.point(0, 1000).y);
  assert.ok(tephigram.point(-30, 300).y > tephigram.point(-30, 500).y);
  // The usual paper is inside the unit square.
  for (const [t, p] of [[-40, 1050], [45, 1050], [-80, 100], [-60, 200], [0, 1000]]) {
    const q = tephigram.point(t, p);
    assert.ok(q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1, `${t} °C at ${p} hPa: ${q.x}, ${q.y}`);
  }
  // The saturated adiabat and the mixing-ratio line are the skew-T's own, on this paper.
  const wet = tephigram.moistAdiabat(20);
  const same = skewT.moistAdiabat(20, { tMin: -90 });
  assert.deepEqual(wet.map((q) => [q.temperature, q.pressure]), same.map((q) => [q.temperature, q.pressure]));
  assert.deepEqual(wet[5].x, tephigram.point(wet[5].temperature, wet[5].pressure).x);
  assert.equal(tephigram.mixingRatio(10).length, 61);
});

// ── the hodograph ────────────────────────────────────────────────────────────────────────

test("the hodograph is the wind's tip at each level in the air, from the ground up", () => {
  const points = hodograph(noon);
  assert.equal(points.length, 28);
  assert.deepEqual(points[0], { u: -1.229, v: -4.287, pressure: 967.1, height: 361, speed: 4.46, direction: 16, surface: true });
  assert.deepEqual(points[1], { u: -1.281, v: -6.025, pressure: 950, height: 521, speed: 6.16, direction: 12 });
  for (let i = 1; i < points.length; i += 1) assert.ok(points[i].pressure < points[i - 1].pressure);
  for (const p of points) near(Math.hypot(p.u, p.v), p.speed, 0.002, `speed at ${p.pressure}`);
  // The levels alone: no surface point, and still nothing from under the ground.
  const aloft = hodograph(noon.levels);
  assert.equal(aloft.length, 27);
  assert.equal(aloft[0].pressure, 950);
  assert.equal(hodograph(noon.levels, { top: 500 }).at(-1).pressure, 500);
  // A level whose wind was not read is left out, not drawn at the centre.
  const gap = noon.levels.map((l) => (l.pressure_hpa === 700 ? { ...l, wind_direction: null } : l));
  assert.ok(!hodograph(gap).some((p) => p.pressure === 700));
});
