/**
 * `validate.js` — containment decides the stance, sensors decide what counts as one source.
 *
 * ⚠️ The cases that matter most are the ones that must *not* raise a claim: a carried band inside
 * the claim, a stated tag, a frost-free fortnight from one model, and two findings of one file
 * that rest on the same mains supply.
 *
 * Run: `node --test web/src/lib/witness/`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { readGraphs, allStatements } from "./adapters/index.js";
import { readTsuchi } from "./adapters/tsuchi.js";
import { readGdc } from "./adapters/gdc.js";
import { readGdwReport } from "./adapters/gdw.js";
import { statement } from "./statements.js";
import { discDisjoint, discInside, sources, validate } from "./validate.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const json = (name) => JSON.parse(fixture(name));
const file = (name) => ({ name, text: fixture(name) });

const MUNICH = { latitude: 48.137, longitude: 11.575 };
const holder = { extension: "test", engine: "test" };
const facetOf = (res, f) => res.facets.find((x) => x.facet === f);

test("discs: containment and disjointness are both widened against the claim", () => {
  const a = { kind: "disc", ...MUNICH, radius_m: 100 };
  assert.ok(discInside(a, { ...a, radius_m: 100 }));
  // 74.2 m east, radius 100, inside 175? 74.2 × 1.006 + 100 = 174.7 ≤ 175 — and not inside 174.
  const east = { ...a, longitude: 11.576 };
  assert.ok(discInside(east, { ...a, radius_m: 175 }));
  assert.ok(!discInside(east, { ...a, radius_m: 174 }));
  // 1 km apart, radii 400 + 400: the 0.6 % margin keeps them disjoint (994 m > 800 m).
  const b = { kind: "disc", latitude: 48.137 + 1000 / 111_195, longitude: 11.575, radius_m: 400 };
  assert.ok(discDisjoint({ ...a, radius_m: 400 }, b));
  // …but not at 499 + 499.
  assert.ok(!discDisjoint({ ...a, radius_m: 499 }, { ...b, radius_m: 499 }));
});

test("sources: statements sharing a sensor are one source, transitively", () => {
  const s = (sensors) => statement({ graph: "g", holder, facet: "grid", subject: "x", band: { lo: 50, hi: 50 }, sensors });
  const got = sources([s(["a", "b"]), s(["b", "c"]), s(["d"]), s([])]);
  assert.deepEqual(got.map((g) => g.members.length).sort(), [1, 1, 2]);
});

test("rain at Munich: the gauges support, the radars contradict, so the claim is contested", () => {
  const st = allStatements(readGraphs([file("gdw-occurred.request.json"), file("gdw-occurred.answer.json")]));
  const res = validate(
    {
      place: { ...MUNICH, radius_m: 5000 },
      window: { start: "2025-10-13T12:00:00+01:00", end: "2025-10-13T18:00:00+01:00" },
      phenomenon: { name: "rain", occurred: true },
    },
    st
  );
  const f = facetOf(res, "phenomenon");
  assert.deepEqual(
    f.rows.map((r) => r.stance),
    ["supports", "contradicts", "silent", "silent"]
  );
  assert.equal(f.status, "contested");
  // Place and window qualify the rain here; they are not a claim about a recording.
  assert.equal(facetOf(res, "place"), undefined);
  assert.equal(res.status, "contested");
  // Said of a recording, they are facets too, and nothing in these files speaks to them.
  const rec = validate({ place: { ...MUNICH, radius_m: 5000 }, window: { start: 0, end: 2e9 }, phenomenon: { name: "rain", occurred: true }, recording: true }, st);
  assert.equal(facetOf(rec, "place").status, "unsupported");
});

test("hail is not rain: a rain decision is about something else", () => {
  const st = allStatements(readGraphs([file("gdw-occurred.request.json"), file("gdw-occurred.answer.json")]));
  const res = validate(
    {
      place: { ...MUNICH, radius_m: 5000 },
      window: { start: "2025-10-13T12:00:00+01:00", end: "2025-10-13T18:00:00+01:00" },
      phenomenon: { name: "hail", occurred: true },
    },
    st
  );
  const f = facetOf(res, "phenomenon");
  assert.equal(f.status, "unsupported");
  // Both decisions answer a question about *rain*: "no rain" says nothing about hail, and
  // "rain" does not imply it. Only a "no precipitation" decision would contradict hail.
  assert.equal(f.elsewhere, 2);
  assert.ok(f.rows.every((r) => r.stance === "silent"));

  // Asked about precipitation instead, the radars' "no" does reach hail.
  const req = json("gdw-occurred.request.json");
  for (const r of req.records) r.inputs.question.phenomenon = "precipitation";
  const st2 = allStatements(readGraphs([{ name: "q", json: req }, file("gdw-occurred.answer.json")]));
  const f2 = facetOf(validate({ place: { ...MUNICH, radius_m: 5000 }, window: { start: "2025-10-13T12:00:00+01:00", end: "2025-10-13T18:00:00+01:00" }, phenomenon: { name: "hail", occurred: true } }, st2), "phenomenon");
  assert.equal(f2.rows.find((r) => r.statement.status === "did not occur").stance, "contradicts");
});

test("temperature at a point: one decision is one source", () => {
  const st = allStatements(readGraphs([file("gdw-temperature-at-point.request.json"), file("gdw-temperature-at-point.answer.json")]));
  const claim = (lo, hi) => ({
    place: { ...MUNICH, radius_m: 1000 },
    window: { start: "2025-10-13T11:30:00+01:00", end: "2025-10-13T12:30:00+01:00" },
    quantity: { subject: "temperature", lo, hi, unit: "K" },
  });
  assert.equal(facetOf(validate(claim(285, 289), st), "quantity").status, "single-sourced");
  assert.equal(facetOf(validate(claim(290, 300), st), "quantity").status, "contradicted");
  assert.equal(facetOf(validate(claim(287, 300), st), "quantity").status, "unsupported");
});

test("a track: held geopoints inside the claim support nothing; far away they contradict", () => {
  const st = readGdc(json("gdc-container.json"), "c.json").statements;
  const window = { start: 1699999990, end: 1700000700 };
  const near = validate({ place: { latitude: 50.99957513, longitude: 3.00029184, radius_m: 300 }, window }, st);
  const place = facetOf(near, "place");
  assert.equal(place.rows.filter((r) => r.stance === "supports").length, 1);
  assert.ok(place.rows.filter((r) => r.stance === "silent").every((r) => /carried/.test(r.reason)));
  assert.equal(place.status, "unsupported");
  assert.equal(facetOf(near, "time").status, "single-sourced");

  const far = validate({ place: { latitude: -24.65, longitude: 25.91, radius_m: 5000 }, window }, st);
  assert.equal(facetOf(far, "place").status, "contradicted");
  assert.equal(far.status, "contradicted");
});

test("grid: one file's hum and flicker are one source; three recordings witness", () => {
  const t = readTsuchi(json("tsuchi-report.json"), "t.json").statements;
  const sha = json("tsuchi-report.json").recording.sha256;
  const flicker = statement({
    graph: "k.json",
    holder: { extension: "kage", engine: "kage 0.0.0" },
    facet: "grid",
    subject: "grid nominal frequency",
    band: { lo: 50, hi: 50 },
    sensors: [`${sha}#shutter`, `${sha}#scene`, `${sha}#mains_supply`],
  });
  const same = validate({ grid_hz: 50 }, [...t, flicker]);
  assert.equal(facetOf(same, "grid").sources.length, 1);
  assert.equal(same.status, "single-sourced");

  const other = (n) => {
    const r = json("tsuchi-report.json");
    r.recording.sha256 = String(n).repeat(64);
    return readTsuchi(r, `t${n}.json`).statements;
  };
  assert.equal(validate({ grid_hz: 50 }, [...t, ...other(1)]).status, "corroborated");
  assert.equal(validate({ grid_hz: 50 }, [...t, ...other(1), ...other(2)]).status, "witnessed");
  assert.equal(validate({ grid_hz: 60 }, t).status, "contradicted");
});

test("tsuchi's 'consistent' is silence, not support", () => {
  const t = readTsuchi(json("tsuchi-report.json"), "t.json").statements;
  const f = facetOf(validate({ area: "Germany" }, t), "area");
  assert.equal(f.rows[0].stance, "silent");
  assert.equal(f.status, "unsupported");
  // A check of another area is about something else.
  assert.equal(facetOf(validate({ area: "Botswana" }, t), "area").elsewhere, 1);
});

test("a latitude belt can contradict a farm and never support it", () => {
  const belt = (lo, hi) =>
    statement({ graph: "k", holder, facet: "place", subject: "absolute latitude", band: { kind: "abs-latitude", lo, hi }, sensors: ["v#lens"] });
  const farm = { place: { latitude: -24.65, longitude: 25.91, radius_m: 2000 } };
  assert.equal(validate(farm, [belt(30, 35)]).status, "contradicted");
  assert.equal(validate(farm, [belt(20, 30)]).facets[0].rows[0].stance, "silent");
});

test("a stated tag is shown with its stance and never counted", () => {
  const tag = statement({
    graph: "k",
    holder,
    facet: "time",
    subject: "creation_time",
    band: { start: 100, end: 100 },
    sensors: ["v#ground:creation_time"],
    basis: "stated",
  });
  const f = validate({ window: { start: 0, end: 200 } }, [tag]).facets[0];
  assert.equal(f.rows[0].stance, "stated");
  assert.match(f.rows[0].reason, /would support/);
  assert.equal(f.status, "unsupported");
});

test("frost-free at flowering: one model's fortnight is single-sourced, one frosty hour contradicts", () => {
  const report = (bands) =>
    readGdwReport(
      {
        profile: {},
        source: { provider: "open-meteo", model: "gfs025_ens", members: 31, latitude: -24.65, longitude: 25.91 },
        statements: bands.map(([lo, hi], i) => ({
          id: `h${i}`,
          requirement: "frost",
          stage: "flowering",
          time: new Date(Date.UTC(2026, 6, 1, i)).toISOString(),
          tool: "temperature",
          slot: "temperature",
          band: { lo, hi },
        })),
      },
      "r.json"
    ).statements;
  const claim = {
    place: { latitude: -24.65, longitude: 25.91, radius_m: 100 },
    window: { start: "2026-07-01T00:00:00Z", end: "2026-07-02T00:00:00Z" },
    quantity: { subject: "temperature", lo: 273.15, unit: "K" },
  };
  assert.equal(validate(claim, report([[275, 278], [274, 277], [276, 280]])).status, "single-sourced");
  // An hour straddling freezing leaves the model's fortnight undecided.
  assert.equal(validate(claim, report([[275, 278], [272.9, 274]])).status, "unsupported");
  assert.equal(validate(claim, report([[275, 278], [270, 272]])).status, "contradicted");
});

test("finance: a decided region supports its own name and contradicts another", () => {
  const st = allStatements(readGraphs([file("finance-jurisdiction.request.json"), file("finance-jurisdiction.answer.json")]));
  const south = validate({ area: "https://example.org/market/region/south" }, st);
  assert.ok(["single-sourced", "corroborated", "witnessed"].includes(south.status));
  assert.equal(validate({ area: "https://example.org/market/region/north" }, st).status, "contradicted");
});

test("nothing claimed is said as such", () => {
  assert.equal(validate({}, []).status, "nothing claimed");
});
