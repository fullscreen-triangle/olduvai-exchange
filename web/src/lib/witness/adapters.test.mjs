/**
 * The adapters, on the reports each extension actually writes (`fixtures/README.md` says which
 * files are copies and which two are constructed).
 *
 * ⚠️ What is tested is mostly what an adapter must *not* do: invent a place for a report that
 * gives none, read an answer without its question, or count a stated tag as a finding.
 *
 * Run: `node --test web/src/lib/witness/`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { readGraphs, requestFor } from "./adapters/index.js";
import { readKage } from "./adapters/kage.js";
import { readTsuchi } from "./adapters/tsuchi.js";
import { readGdc } from "./adapters/gdc.js";
import { readGdwReport } from "./adapters/gdw.js";
import { ShapeError } from "./statements.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const json = (name) => JSON.parse(fixture(name));
const file = (name) => ({ name, text: fixture(name) });

test("kage: the example report bears on no claim facet, and says what it read", () => {
  const got = readKage(json("kage-report.json"), "kage-report.json");
  assert.equal(got.kind, "kage inspect");
  assert.equal(got.holder.extension, "kage");
  // Sensor noise, flicker below resolution, no sky: nothing about where or when, and the encoder
  // tag is not a place or time statement.
  assert.equal(got.statements.length, 0);
  assert.ok(got.notes.some((n) => n.includes("sensor_noise present")));
  assert.ok(got.notes.some((n) => n.includes("commitment one_camera open")));
});

test("kage: latitude, playback and flicker become place, playback and grid, keyed by chain part", () => {
  const r = json("kage-report.json")[0];
  r.findings.push(
    {
      signature: "disc_setting",
      lineage: [],
      system: "sky:disc-setting",
      outcome: "reading",
      reading: "present",
      measures: [{ name: "absolute latitude", band: { lower: 20.1, upper: 28.4 }, unit: "deg", basis: "derived" }],
      chain: ["lens", "scene"],
      depth: 3,
      detail: "the disc sets at …",
      also_from: [],
      floors: [],
    },
    {
      signature: "enf_flicker",
      lineage: [],
      system: "flicker:frame-means",
      outcome: "reading",
      reading: "present",
      measures: [{ name: "grid nominal frequency", band: { lower: 50, upper: 50 }, unit: "Hz", basis: "derived" }],
      chain: ["shutter", "scene", "mains_supply"],
      depth: 2,
      detail: "flicker at …",
      also_from: [],
      floors: [],
    }
  );
  r.ground.statements.push({ key: "creation_time", value: "2026-11-03T14:05:00Z", kind: "time" });
  const got = readKage([r], "x.json");
  const by = Object.fromEntries(got.statements.map((s) => [s.facet, s]));
  assert.deepEqual(by.place.band, { kind: "abs-latitude", lo: 20.1, hi: 28.4 });
  assert.deepEqual(by.grid.band, { lo: 50, hi: 50 });
  assert.ok(by.grid.sensors.includes(`${r.recording.sha256}#mains_supply`));
  assert.equal(by.time.basis, "stated");
  assert.equal(by.time.band.start, Date.parse("2026-11-03T14:05:00Z") / 1000);
});

test("kage: an align report yields no instant, and says why", () => {
  const got = readKage(json("kage-align.json"), "kage-align.json");
  assert.equal(got.statements.length, 0);
  assert.match(got.notes[0], /not instants/);
});

test("tsuchi: the hum is a grid statement and the area check keeps tsuchi's own word", () => {
  const got = readTsuchi(json("tsuchi-report.json"), "t.json");
  const grid = got.statements.find((s) => s.facet === "grid");
  const area = got.statements.find((s) => s.facet === "area");
  assert.deepEqual(grid.band, { lo: 50, hi: 50 });
  assert.deepEqual([...grid.sensors], [
    "5f0c3a1e9b7d2c4a6e8f0b1d3c5e7a9b2d4f6a8c0e2b4d6f8a1c3e5b7d9f0a2c#mains_supply",
    "5f0c3a1e9b7d2c4a6e8f0b1d3c5e7a9b2d4f6a8c0e2b4d6f8a1c3e5b7d9f0a2c#microphone",
  ]);
  assert.match(grid.text, /South Africa/);
  assert.deepEqual(area.band, { area: "Germany", status: "consistent" });
  assert.ok(got.notes.some((n) => n.startsWith("farm-gate.wav: noise_floor")));
});

test("gdc: a container gives a session window and its geopoints; held ones are carried", () => {
  const got = readGdc(json("gdc-container.json"), "c.json");
  const time = got.statements.filter((s) => s.facet === "time");
  const place = got.statements.filter((s) => s.facet === "place");
  assert.equal(time.length, 1);
  assert.deepEqual(time[0].band, { start: 1699999998.0, end: 1700000600.0 });
  assert.equal(place.length, 6);
  assert.deepEqual(place.map((p) => p.role), ["admitted", "carried", "carried", "carried", "carried", "carried"]);
  // √(16² + 8²) for the second geopoint.
  assert.ok(Math.abs(place[1].band.radius_m - Math.hypot(16, 8)) < 1e-9);
  assert.ok(place[0].sensors.length >= 1 && place[0].sensors.every((s) => s.endsWith(":gnss")));
});

test("gdw: an answer is read only beside its request", () => {
  const alone = readGraphs([file("gdw-occurred.answer.json")]);
  assert.equal(alone.length, 1);
  assert.equal(alone[0].statements.length, 0);
  assert.match(alone[0].error, /drop the request it answers beside it/);

  const ask = readGraphs([file("gdw-occurred.request.json")]);
  assert.match(ask[0].error, /drop the answer beside it/);
});

test("gdw: occurred and temperature-at-point, paired, with refusals carried", () => {
  const graphs = readGraphs([
    file("gdw-occurred.answer.json"),
    file("gdw-temperature-at-point.request.json"),
    file("gdw-occurred.request.json"),
    file("gdw-temperature-at-point.answer.json"),
  ]);
  assert.equal(graphs.length, 2);
  const occ = graphs.find((g) => g.kind === "K1 occurred");
  assert.equal(occ.statements.length, 4);
  assert.deepEqual(
    occ.statements.map((s) => s.status),
    ["occurred", "did not occur", "refused", "refused"]
  );
  assert.equal(occ.statements[0].band.disc.radius_m, 5000);

  const t = graphs.find((g) => g.kind === "K1 temperature-at-point");
  const [refused, answered] = t.statements;
  assert.equal(refused.band, null);
  assert.match(refused.text, /underdetermined/);
  assert.deepEqual(answered.band, { lo: 286.326845, hi: 287.792935, unit: "K" });
  assert.equal(answered.sensors.length, 3);
  // Ids are unique across graphs.
  const ids = graphs.flatMap((g) => g.statements.map((s) => s.id));
  assert.equal(new Set(ids).size, ids.length);
});

test("finance: jurisdiction decisions are area statements at the claimed disc", () => {
  const [g] = readGraphs([file("finance-jurisdiction.request.json"), file("finance-jurisdiction.answer.json")]);
  assert.equal(g.holder.extension, "dcat-ap-plus-finance");
  const decided = g.statements.filter((s) => s.band);
  assert.equal(decided.length, 2);
  assert.ok(decided.every((s) => s.band.area === "https://example.org/market/region/south"));
  assert.equal(g.statements.filter((s) => s.status === "refused").length, 3);
});

test("finance: a window answer is read by the window request, whichever was dropped first", () => {
  // ⚠️ `jurisdiction` and `window` are asked about the same records, so both requests name
  // every record of either answer. Paired on records alone, the window answer went to the
  // jurisdiction request when that was dropped first, and a refuted window was read as a
  // region decision with no region.
  const jReq = json("finance-jurisdiction.request.json");
  const wReq = { ...jReq, tool: "window", gives: ["window_held"] };
  const workshop = "https://example.org/market/activity/workshop";
  const wAns = { answers: [{ record: workshop, values: { window_held: false } }] };
  const graphs = readGraphs([
    { name: "j.request.json", json: jReq },
    { name: "w.request.json", json: wReq },
    { name: "w.answer.json", json: wAns },
    file("finance-jurisdiction.answer.json"),
  ]);
  assert.deepEqual(
    graphs.map((g) => g.name),
    ["w.request.json + w.answer.json", "j.request.json + finance-jurisdiction.answer.json"]
  );
  const [w, j] = graphs;
  assert.equal(w.error, null);
  assert.deepEqual(w.statements.map((s) => [s.facet, s.status, s.band?.excludes]), [["time", "refuted", true]]);
  assert.equal(j.statements.filter((s) => s.facet === "area" && s.band).length, 2);
});

test("an answer of refusals only fills no slot, so it takes the first request that names its record", () => {
  // Nothing tells the two requests apart here, and either way a refusal carries no band.
  const jReq = json("finance-jurisdiction.request.json");
  const wReq = { ...jReq, tool: "window", gives: ["window_held"] };
  const refused = { answers: [{ record: jReq.records[0].record, refused: "absent: evidence; needs a shadow bearing" }] };
  const reqs = [{ name: "j", json: jReq }, { name: "w", json: wReq }];
  assert.equal(requestFor(refused, reqs).name, "j");
  assert.equal(requestFor(refused, reqs, new Set([reqs[0]])).name, "w");
  assert.equal(requestFor({ answers: [{ record: "urn:nobody", values: { jurisdiction: "x" } }] }, reqs), null);
  const [g] = readGraphs([{ name: "w.request.json", json: wReq }, { name: "r.answer.json", json: refused }]);
  assert.ok(g.statements.every((s) => s.band === null));
});

test("a crop-weather report: one model run, one sensor for every hour", () => {
  const got = readGdwReport(
    {
      profile: { id: "wheat-botswana" },
      source: { provider: "open-meteo", model: "gfs025_ens", members: 31, latitude: -24.65, longitude: 25.91 },
      statements: [
        { id: "a", requirement: "frost", stage: "flowering", time: "2026-07-01T03:00:00+02:00", tool: "dew-point", slot: "temperature", band: { lo: 275, hi: 278 }, verdict: "met" },
        { id: "b", requirement: "frost", stage: "flowering", time: "2026-07-01T04:00:00+02:00", tool: "dew-point", slot: "temperature", band: { lo: 274, hi: 277 }, verdict: "met" },
      ],
      verdicts: [{ requirement: "frost", stage: "flowering", verdict: "met" }],
    },
    "r.json"
  );
  assert.equal(got.statements.length, 2);
  assert.deepEqual([...got.statements[0].sensors], ["open-meteo:gfs025_ens"]);
  assert.deepEqual(got.statements[0].band, { lo: 275, hi: 278, unit: "K" });
  assert.match(got.notes[0], /one model run/);
});

test("an unknown shape is refused by name, never offered to the nearest adapter", () => {
  const [g] = readGraphs([{ name: "mystery.json", json: { findings: [], recording: {} } }]);
  assert.match(g.error, /^mystery\.json: not a shape any adapter reads; expected kage/);
  const [bad] = readGraphs([{ name: "broken.json", text: "{" }]);
  assert.match(bad.error, /not JSON/);
  assert.throws(() => readKage({ engine: "tsuchi 0.1.0" }, "x"), ShapeError);
});
