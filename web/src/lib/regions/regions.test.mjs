import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { BUILD } from "./build.js";
import { region, measure } from "./helicopter/index.js";
import { parseRing, ringParam, MAX_VERTICES } from "./ring.js";
import { changed, load, nextLabel, readStored, save, serialise, undone, STORAGE_KEY } from "./store.js";
import { VARIABLES, analogue, between, byMonth, compareCycles, composedYear, dayOf, decompose, fuseDays, greennessSamples, months, newestAgainst, positionOf, samplesOf, calendarOf } from "./project.js";
import { YEAR_DAYS } from "../cycle/cycle.js";

const dir = fileURLToPath(new URL("./helicopter/", import.meta.url));

test("every vendored helicopter file is the one recorded, and nothing else is there", () => {
  for (const [file, want] of Object.entries(BUILD.sha256)) {
    assert.equal(createHash("sha256").update(readFileSync(`${dir}${file}`)).digest("hex"), want, file);
  }
  assert.deepEqual(readdirSync(dir).sort(), Object.keys(BUILD.sha256).sort());
  assert.ok(BUILD.commit === null || /^[0-9a-f]{40}$/.test(BUILD.commit));
});

test("an outline goes into a URL and back, and what is not one is refused", () => {
  const f = region({ shape: "circle", coords: { centre: [31.4969, -25.0197], radius_m: 300 }, label: "pivot" });
  const ring = f.geometry.coordinates[0];
  const back = parseRing(ringParam(ring));
  assert.equal(back.length, ring.length);
  assert.ok(Math.abs(back[5][0] - ring[5][0]) < 1e-6);
  assert.equal(parseRing("1,2;3,4"), null);
  assert.equal(parseRing("1,2;3,4;5,x;1,2"), null);
  assert.equal(parseRing("1,95;3,4;5,6;1,95"), null);
  assert.equal(parseRing(Array.from({ length: MAX_VERTICES + 2 }, (_, i) => `${i % 90},1`).join(";")), null);
  assert.equal(parseRing("1,2;3,4;5,6").length, 4, "an open ring is closed");
});

test("the store keeps regions, undoes changes, and says when it cannot read what it kept", () => {
  const f = region({ shape: "rectangle", coords: [[31.49, -25.03], [31.5, -25.02]], label: "north field" });
  const memory = new Map();
  const storage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  assert.equal(save([f], storage), true);
  assert.ok(memory.has(STORAGE_KEY));
  assert.equal(load(storage).features[0].properties.label, "north field");
  let state = { features: [], history: [] };
  state = changed(state, [f]);
  state = changed(state, []);
  assert.equal(state.features.length, 0);
  state = undone(state);
  assert.equal(state.features.length, 1);
  state = undone(undone(state));
  assert.equal(state.features.length, 0);
  assert.match(readStored("{not json").skipped[0], /could not be read/);
  assert.equal(nextLabel([f, { properties: { label: "Region 2" } }]), "Region 3");
  assert.equal(JSON.parse(serialise([f])).type, "FeatureCollection");
});

/** Thirty years of made-up days at a point: a warm season peaking on 15 January, rain in summer. */
function weather(offset = 0, years = [1996, 2025]) {
  const rows = [];
  const peak = positionOf(dayOf("2001-01-15"));
  for (let d = dayOf(`${years[0]}-01-01`); d < dayOf(`${years[1] + 1}-01-01`); d += 1) {
    const phase = (2 * Math.PI * (d - peak)) / YEAR_DAYS;
    const wobble = ((d * 7919) % 11) / 10 - 0.5;
    const t = 22 + offset + 5 * Math.cos(phase) + wobble;
    const rain = Math.cos(phase) > 0.3 && d % 4 === 0 ? 12 : 0;
    rows.push([new Date(d * 86_400_000).toISOString().slice(0, 10), t, t + 7, t - 7, rain, 4]);
  }
  return rows;
}

test("a region's history is taken apart into the year's cycle and put back together", () => {
  const parts = [{ rows: weather(0) }, { rows: weather(1) }];
  const days = fuseDays(parts, VARIABLES.temperature.column);
  assert.equal(days[0].n, 2);
  assert.ok(Math.abs(days[0].high - days[0].low - 1) < 1e-9, "the two points differ by one degree");
  const dec = decompose(samplesOf("temperature", days), { variable: "temperature" });
  assert.ok(Math.abs(dec.cycle.mean.value - 22.5) < 0.05, String(dec.cycle.mean.value));
  assert.ok(Math.abs(dec.cycle.swing.value - 10) < 0.1, String(dec.cycle.swing.value));
  assert.equal(calendarOf(dec.cycle.peak.value).endsWith("Jan"), true, calendarOf(dec.cycle.peak.value));
  assert.ok(dec.band.low < 0 && dec.band.high > 0 && dec.band.high - dec.band.low < 1.2);
  const year = composedYear(dec);
  assert.ok(year.every((p) => p.low <= p.value && p.value <= p.high));

  const rain = samplesOf("rain", fuseDays(parts, VARIABLES.rain.column));
  assert.equal(rain.length, 30 * 12, "one total per complete month");
  const m = byMonth("rain", fuseDays(parts, VARIABLES.rain.column));
  assert.ok(m[0].median > m[6].median, "January is wetter than July here");
  assert.equal(m[0].n, 30);
  assert.equal(months([{ day: dayOf("2020-02-03"), value: 1 }], "sum")[0].complete, false);

  const later = between(samplesOf("temperature", days), 2011, 2025);
  assert.equal(later.length, 15 * 365 + 4);
});

test("the coming weeks as each past year had them, and the newest reading against the cycle", () => {
  const days = fuseDays([{ rows: weather(0) }], VARIABLES.rain.column);
  const a = analogue("rain", days, dayOf("2026-01-01"), 30);
  assert.equal(a.members.length, 30);
  assert.ok(a.p10 <= a.median && a.median <= a.p90);
  const g = greennessSamples([
    { rows: [["2025-01-01", 0.6, "2025-01-09"], ["2025-07-01", 0.3, null], ["2025-03-01", null, null]] },
    { rows: [["2025-01-09", 0.62, "2025-01-12"]] },
  ]);
  assert.deepEqual(g.map((s) => s.day), [dayOf("2025-01-09"), dayOf("2025-01-12"), dayOf("2025-07-01")]);
  const t = samplesOf("temperature", fuseDays([{ rows: weather(0) }], 1));
  const dec = decompose(t, { variable: "temperature" });
  const n = newestAgainst(dec, [...t.slice(0, -1), [t[t.length - 1][0], 60]]);
  assert.equal(n.verdict, "above");
});

test("two regions, or one region in two periods, are compared cycle with cycle", () => {
  const cool = decompose(samplesOf("temperature", fuseDays([{ rows: weather(0) }], 1)), { variable: "temperature" });
  const warm = decompose(samplesOf("temperature", fuseDays([{ rows: weather(3) }], 1)), { variable: "temperature" });
  const same = decompose(samplesOf("temperature", fuseDays([{ rows: weather(0, [1996, 2010]) }], 1)), { variable: "temperature" });
  const rows = compareCycles(cool, warm);
  const mean = rows.find((r) => r.quantity === "mean");
  assert.equal(mean.verdict, "differ");
  assert.ok(Math.abs(mean.diff - 3) < 0.05);
  assert.equal(rows.find((r) => r.quantity === "peak").verdict, "overlap");
  assert.ok(compareCycles(cool, same).every((r) => r.verdict === "overlap"));
  assert.ok(decompose([[1, 2]], { variable: "temperature" }).needs);
});

test("a drawn field is measured on the ellipsoid", () => {
  const f = region({ shape: "rectangle", coords: [[31.49, -25.03], [31.5, -25.02]], label: "f" });
  const m = measure(f);
  // 0.01° of longitude by 0.01° of latitude at 25° S: about 1.009 km by 1.107 km.
  assert.ok(Math.abs(m.area_m2 / 1e6 - 1.117) < 0.01, String(m.area_m2));
});
