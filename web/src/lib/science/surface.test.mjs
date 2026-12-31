/**
 * The surface hours: the rows read from the provider's answer, the wind rose and the grid of
 * day by hour.
 *
 * ⭐ `fixtures/surface.json` is Open-Meteo's real answer for Skukuza, read at 09:57 UTC on
 * 2026-12-31: 72 hours, the day before, that day and the next. They are a weather model's
 * values, not a station's; the tests hold what a reader of the page gets for that answer.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  CALM_BELOW, FIELDS, SECTORS, SPEED_CLASSES, SPEED_EDGES, dayHour, fetchSurface, sectorOfWind, speedClass, surfaceRows, surfaceSource, surfaceUrl, windRose,
} from "./surface.js";

const fixture = () => JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/surface.json", import.meta.url)), "utf8"));
const PLACE = { latitude: -25.0197, longitude: 31.4969 };
const NOW = Date.parse(fixture().recorded.read_at);
const rows = surfaceRows(fixture(), { now: NOW });
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what ?? "value"}: ${a} is not within ${tol} of ${b}`);

// ── the request ──────────────────────────────────────────────────────────────────────────

test("the request carries the place, the fields and the days, and nothing else", () => {
  const url = new URL(surfaceUrl(PLACE));
  assert.equal(url.origin + url.pathname, "https://api.open-meteo.com/v1/forecast");
  assert.deepEqual([...url.searchParams.keys()].sort(), ["forecast_days", "hourly", "latitude", "longitude", "past_days", "timezone", "wind_speed_unit"]);
  assert.equal(url.searchParams.get("latitude"), "-25.0197");
  assert.equal(url.searchParams.get("longitude"), "31.4969");
  assert.equal(url.searchParams.get("past_days"), "92");
  assert.equal(url.searchParams.get("forecast_days"), "7");
  assert.equal(url.searchParams.get("wind_speed_unit"), "ms");
  assert.equal(url.searchParams.get("timezone"), "GMT");
  assert.equal(
    url.searchParams.get("hourly"),
    "temperature_2m,relative_humidity_2m,dew_point_2m,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m,shortwave_radiation,direct_radiation,diffuse_radiation,direct_normal_irradiance,cloud_cover,precipitation",
  );
  // The provider allows 92 days back; more is not asked for.
  assert.equal(new URL(surfaceUrl(PLACE, { past_days: 400, forecast_days: 0 })).searchParams.get("past_days"), "92");
  assert.equal(new URL(surfaceUrl(PLACE, { model: "gfs_seamless" })).searchParams.get("models"), "gfs_seamless");
  // The fixture is the answer to this reader's own request.
  assert.equal(fixture().recorded.url, surfaceUrl(PLACE, { past_days: 1, forecast_days: 2 }));
  // The answer's units are the ones the rows are documented in.
  for (const f of Object.values(FIELDS)) assert.equal(fixture().hourly_units[f.param], f.unit, f.param);
});

test("a fetch never throws: it answers with the rows or with a reason", async () => {
  const ok = await fetchSurface(PLACE, { past_days: 1, forecast_days: 2, now: NOW }, async () => ({ ok: true, json: async () => fixture() }));
  assert.equal(ok.ok, true);
  assert.equal(ok.surface.rows.length, 72);
  assert.equal(ok.surface.source.url, surfaceUrl(PLACE, { past_days: 1, forecast_days: 2 }));
  assert.equal(ok.surface.source.read_at, "2026-12-31T09:57:00.000Z");

  assert.deepEqual(await fetchSurface(PLACE, {}, async () => { throw new TypeError("fetch failed"); }), { ok: false, reason: "unreachable" });
  assert.deepEqual(await fetchSurface(PLACE, {}, async () => ({ ok: false, status: 429, text: async () => "" })), { ok: false, reason: "HTTP 429" });
  assert.deepEqual(await fetchSurface(PLACE, {}, async () => ({ ok: true, json: async () => ({ error: true }) })), { ok: false, reason: "the response has no hourly block" });
  assert.equal((await fetchSurface({ latitude: 1 }, {}, async () => { throw new Error("not reached"); })).ok, false);
});

test("the source says whose values these are: a weather model's, not a station's", () => {
  const s = surfaceSource(fixture(), { now: NOW });
  assert.equal(s.basis, "a weather model");
  assert.match(s.what, /not a weather station/);
  assert.equal(s.model, "best_match");
  assert.equal(s.elevation_m, 361);
  // The grid point answered for is not the place asked for.
  assert.equal(s.latitude, -24.991213);
  assert.equal(s.longitude, 31.485468);
  assert.equal(s.hours, 72);
  assert.equal(s.past, 34);
  assert.equal(s.forecast, 38);
  assert.equal(s.first, "2026-12-30T00:00Z");
  assert.equal(s.last, "2027-01-01T23:00Z");
  assert.equal(s.units.shortwave, "W/m²");
});

// ── the rows ─────────────────────────────────────────────────────────────────────────────

test("one row per hour, each with its record", () => {
  assert.equal(rows.length, 72);
  assert.equal(new Set(rows.map((r) => r.record)).size, 72);
  assert.deepEqual(rows.find((r) => r.record === "hour|2026-12-31T10:00Z"), {
    record: "hour|2026-12-31T10:00Z", time: "2026-12-31T10:00Z", date: "2026-12-31", hour_of_day: 10, solar_date: "2026-12-31", solar_hour: 12.1,
    temperature: 37.4, humidity: 34, dew_point: 19.1, pressure: 971.5, wind_speed: 4.48, wind_direction: 354, gust: 9.2, sector: "N", speed_class: "4–6",
    shortwave: 1030, direct: 898, diffuse: 132, dni: 905.8, cloud: 31, rain: 0, kind: "forecast",
  });
  // The beam and the sky's light on a level surface are the global radiation.
  for (const r of rows) near(r.direct + r.diffuse, r.shortwave, 1, `${r.time}: direct + diffuse`);
});

test("an hour is 'past' or 'forecast' by the instant of reading", () => {
  assert.equal(rows.filter((r) => r.kind === "past").length, 34);
  assert.equal(rows.find((r) => r.time === "2026-12-31T09:00Z").kind, "past");
  assert.equal(rows.find((r) => r.time === "2026-12-31T10:00Z").kind, "forecast");
  // Read a day later, a day more is behind.
  assert.equal(surfaceRows(fixture(), { now: NOW + 24 * 3600000 }).filter((r) => r.kind === "past").length, 58);
  assert.ok(surfaceRows(fixture(), { now: 0 }).every((r) => r.kind === "forecast"));
  // No row is ever called observed or measured.
  assert.deepEqual([...new Set(rows.map((r) => r.kind))], ["past", "forecast"]);
});

test("two clocks: UTC, and the local mean solar time at the grid point's longitude", () => {
  const offset = 31.485468 / 15;
  for (const r of rows) {
    assert.equal(r.hour_of_day, Number(r.time.slice(11, 13)));
    assert.equal(r.date, r.time.slice(0, 10));
    near(r.solar_hour, (r.hour_of_day + offset) % 24, 0.006, `${r.time}: solar hour`);
  }
  // 2 h 06 min ahead of UTC, so the solar day turns over between 21:00 and 22:00 UTC.
  const late = rows.find((r) => r.time === "2026-12-30T21:00Z");
  const later = rows.find((r) => r.time === "2026-12-30T22:00Z");
  assert.deepEqual([late.solar_date, late.solar_hour], ["2026-12-30", 23.1]);
  assert.deepEqual([later.date, later.solar_date, later.solar_hour], ["2026-12-30", "2026-12-31", 0.1]);
  // The place's own longitude may be given instead: the clock moves by seconds.
  near(surfaceRows(fixture(), { now: NOW, longitude: 31.4969 })[0].solar_hour, 2.1, 0.006, "at the place");
  assert.equal(surfaceRows(fixture(), { now: NOW, longitude: 0 })[0].solar_hour, 0);
  // The sun is highest near solar noon: the model's strongest hour on each day is 11 to 13.
  for (const date of ["2026-12-30", "2026-12-31", "2027-01-01"]) {
    const day = rows.filter((r) => r.solar_date === date);
    const peak = day.reduce((best, r) => (r.shortwave > best.shortwave ? r : best));
    assert.ok(peak.solar_hour >= 11 && peak.solar_hour <= 13.2, `${date}: peak at ${peak.solar_hour}`);
  }
});

test("a value that was not read is null, not zero", () => {
  const body = fixture();
  body.hourly.shortwave_radiation[10] = null;
  body.hourly.temperature_2m[10] = null;
  delete body.hourly.wind_gusts_10m;
  const got = surfaceRows(body, { now: NOW });
  assert.equal(got[10].shortwave, null);
  assert.equal(got[10].temperature, null);
  assert.ok(got.every((r) => r.gust === null));
  // A night's radiation is the model's zero, which is a value.
  assert.equal(got[0].shortwave, 0);
  assert.equal(got[11].shortwave, 1002);
  assert.throws(() => surfaceRows({}), /no hourly block/);
});

// ── sectors and classes ──────────────────────────────────────────────────────────────────

test("sixteen sectors, each centred on its compass point", () => {
  assert.equal(SECTORS.length, 16);
  assert.equal(sectorOfWind(0), "N");
  assert.equal(sectorOfWind(360), "N");
  assert.equal(sectorOfWind(11.2), "N");
  assert.equal(sectorOfWind(11.3), "NNE");
  assert.equal(sectorOfWind(348.7), "NNW");
  assert.equal(sectorOfWind(348.8), "N");
  assert.equal(sectorOfWind(90), "E");
  assert.equal(sectorOfWind(180), "S");
  assert.equal(sectorOfWind(270), "W");
  assert.equal(sectorOfWind(247.5), "WSW");
  assert.equal(sectorOfWind(-90), "W");
  assert.equal(sectorOfWind(null), null);
  // Eight and four sectors are the same compass, coarser.
  assert.equal(sectorOfWind(30, 8), "NE");
  assert.equal(sectorOfWind(20, 8), "N");
  assert.equal(sectorOfWind(30, 4), "N");
  assert.equal(sectorOfWind(50, 4), "E");
  assert.throws(() => sectorOfWind(30, 12), /4, 8 or 16/);
});

test("the speed classes hold their lower edge and not their upper", () => {
  assert.equal(CALM_BELOW, 0.5);
  assert.deepEqual([...SPEED_EDGES], [2, 4, 6, 8, 11]);
  assert.deepEqual([...SPEED_CLASSES], ["calm", "0.5–2", "2–4", "4–6", "6–8", "8–11", "11+"]);
  assert.equal(speedClass(0), "calm");
  assert.equal(speedClass(0.49), "calm");
  assert.equal(speedClass(0.5), "0.5–2");
  assert.equal(speedClass(1.99), "0.5–2");
  assert.equal(speedClass(2), "2–4");
  assert.equal(speedClass(7.9), "6–8");
  assert.equal(speedClass(8), "8–11");
  assert.equal(speedClass(11), "11+");
  assert.equal(speedClass(30), "11+");
  assert.equal(speedClass(null), null);
});

test("a calm hour is given no sector, and an unread wind is missing, not calm", () => {
  const body = fixture();
  body.hourly.wind_speed_10m[0] = 0.3; // calm, though the model prints a direction for it
  body.hourly.wind_speed_10m[1] = 0;
  body.hourly.wind_direction_10m[2] = null; // direction not read
  body.hourly.wind_speed_10m[3] = null; // speed not read
  const got = surfaceRows(body, { now: NOW });
  assert.equal(got[0].wind_direction, 3);
  assert.deepEqual([got[0].sector, got[0].speed_class], [null, "calm"]);
  assert.deepEqual([got[1].sector, got[1].speed_class], [null, "calm"]);
  assert.deepEqual([got[2].sector, got[2].speed_class], [null, "2–4"]);
  assert.deepEqual([got[3].sector, got[3].speed_class], [null, null]);
  assert.ok(got.slice(4).every((r) => SECTORS.includes(r.sector) && SPEED_CLASSES.includes(r.speed_class) && r.speed_class !== "calm"));

  const rose = windRose(got);
  assert.equal(rose.calm, 2);
  assert.equal(rose.missing, 2);
  assert.equal(rose.directed, 68);
  assert.equal(rose.total, 72);
  // The calm hours are in no cell of the rose.
  assert.equal(rose.rows.reduce((n, r) => n + r.hours, 0), 68);
  assert.ok(rose.rows.every((r) => r.speed_class !== "calm"));
  near(rose.rows.reduce((s, r) => s + r.share, 0), 1, 1e-12, "the shares");
});

// ── the wind rose ────────────────────────────────────────────────────────────────────────

test("the wind rose's shares add to 1 over the hours that have a direction", () => {
  const rose = windRose(rows);
  assert.deepEqual({ directed: rose.directed, calm: rose.calm, missing: rose.missing, total: rose.total }, { directed: 72, calm: 0, missing: 0, total: 72 });
  // Every sector and every class above calm has its cell, empty or not.
  assert.equal(rose.rows.length, 16 * 6);
  assert.equal(new Set(rose.rows.map((r) => r.record)).size, 96);
  near(rose.rows.reduce((s, r) => s + r.share, 0), 1, 1e-12, "the shares");
  assert.equal(rose.rows.reduce((n, r) => n + r.hours, 0), 72);
  for (const r of rose.rows) {
    assert.equal(r.share, r.hours / 72);
    assert.equal(r.bearing, SECTORS.indexOf(r.sector) * 22.5);
    assert.equal(r.record, `rose|${r.sector}|${r.speed_class}`);
  }
  // Each cell is the count of the rows that carry that sector and class.
  for (const r of rose.rows) assert.equal(r.hours, rows.filter((x) => x.sector === r.sector && x.speed_class === r.speed_class).length, r.record);
  assert.deepEqual(rose.rows.find((r) => r.record === "rose|N|2–4"), { record: "rose|N|2–4", sector: "N", bearing: 0, speed_class: "2–4", hours: 8, share: 8 / 72 });
  assert.deepEqual(rose.rows.find((r) => r.record === "rose|SE|8–11"), { record: "rose|SE|8–11", sector: "SE", bearing: 135, speed_class: "8–11", hours: 4, share: 4 / 72 });
});

test("a rose of eight sectors holds the same hours; a rose of none has no shares", () => {
  const eight = windRose(rows, { sectors: 8 });
  assert.equal(eight.rows.length, 8 * 6);
  assert.deepEqual([...new Set(eight.rows.map((r) => r.sector))], ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]);
  assert.deepEqual([...new Set(eight.rows.map((r) => r.bearing))], [0, 45, 90, 135, 180, 225, 270, 315]);
  assert.equal(eight.rows.reduce((n, r) => n + r.hours, 0), 72);
  near(eight.rows.reduce((s, r) => s + r.share, 0), 1, 1e-12, "the shares");
  // A selection of hours is a rose of its own: the past only.
  const past = windRose(rows.filter((r) => r.kind === "past"));
  assert.equal(past.total, 34);
  near(past.rows.reduce((s, r) => s + r.share, 0), 1, 1e-12, "the shares of the past");

  const none = windRose([]);
  assert.deepEqual({ directed: none.directed, calm: none.calm, missing: none.missing, total: none.total }, { directed: 0, calm: 0, missing: 0, total: 0 });
  assert.ok(none.rows.every((r) => r.hours === 0 && r.share === null));
  assert.throws(() => windRose(rows, { sectors: 12 }), /4, 8 or 16/);
});

// ── day by hour ──────────────────────────────────────────────────────────────────────────

test("day by hour: one cell per row, on the solar clock unless UTC is asked for", () => {
  const solar = dayHour(rows, "shortwave");
  assert.equal(solar.length, 72);
  assert.equal(new Set(solar.map((c) => `${c.date}|${c.hour}`)).size, 72);
  assert.deepEqual(solar[10], { record: "hour|2026-12-30T10:00Z", date: "2026-12-30", hour: 12, value: 1007, kind: "past" });
  // The last two UTC hours of a day belong to the next solar day.
  assert.deepEqual(solar[22], { record: "hour|2026-12-30T22:00Z", date: "2026-12-31", hour: 0, value: 0, kind: "past" });
  assert.ok(solar.every((c) => Number.isInteger(c.hour) && c.hour >= 0 && c.hour <= 23));

  const utc = dayHour(rows, "shortwave", { clock: "utc" });
  assert.deepEqual(utc[10], { record: "hour|2026-12-30T10:00Z", date: "2026-12-30", hour: 10, value: 1007, kind: "past" });
  assert.equal(new Set(utc.map((c) => `${c.date}|${c.hour}`)).size, 72);
  assert.deepEqual([...new Set(utc.map((c) => c.date))], ["2026-12-30", "2026-12-31", "2027-01-01"]);

  assert.equal(dayHour(rows, "temperature")[34].value, 37.4);
  assert.throws(() => dayHour(rows, "shortwave", { clock: "local" }), /solar/);
});

test("day by hour: a value that was not read is an empty cell, not a zero", () => {
  const body = fixture();
  body.hourly.shortwave_radiation[10] = null;
  const cells = dayHour(surfaceRows(body, { now: NOW }), "shortwave");
  assert.equal(cells[10].value, null);
  assert.equal(cells[0].value, 0);
  // A field the rows do not have, or one that is not a number, gives empty cells.
  assert.ok(dayHour(rows, "snow").every((c) => c.value === null));
  assert.ok(dayHour(rows, "sector").every((c) => c.value === null));
});
