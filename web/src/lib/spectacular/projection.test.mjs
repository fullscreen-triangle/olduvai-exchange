/**
 * `projection.js` — the specs must stay linked (same key, same statements) and the rows must
 * not invent values: a refused statement has no band, so no `beyond`, `low` or `high`.
 *
 * Run: `node --test web/src/lib/spectacular/projection.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ANY_STAGE,
  VERDICTS,
  VERDICT_PALETTE,
  beyond,
  crossfilterColumns,
  crossfilterSpec,
  domains,
  flowColumns,
  flowRows,
  flowSpec,
  requirementLabel,
  statementRows,
  unitSymbol,
  viewNames,
} from "./projection.js";
import { valueAt } from "./wire.js";

/** A two-requirement, three-hour report in the contract of `lib/gdw/report.js`. */
export const FIXTURE = {
  profile: {
    id: "wheat-botswana",
    title: "Wheat, Pandamatenga",
    crop: { key: "wheat", label: "Wheat" },
    place: { name: "Pandamatenga", latitude: -18.53, longitude: 25.63 },
    stages: [
      { key: "tillering", label: "Tillering", start_day: 15, end_day: 45 },
      { key: "flowering", label: "Flowering", start_day: 70, end_day: 85 },
    ],
    requirements: [
      {
        id: "frost-flowering", label: "Frost at flowering", stage: ["flowering"],
        tool: "dew-point", slot: "temperature", op: "at-least",
        threshold: { lo: 273.15, hi: 273.15, unit: "unit:K" },
        display: { unit: "°C", threshold: { lo: 0, hi: 0 } },
      },
      {
        id: "spray-wind", label: "Spray drift", stage: "any",
        tool: "wind-at-height", slot: "target_wind_speed", op: "at-most",
        threshold: { lo: 4, hi: 4, unit: "unit:M-PER-SEC" },
        display: { unit: "m/s" },
      },
    ],
  },
  source: { provider: "open-meteo", model: "gfs_seamless", members: 31, latitude: -18.5, longitude: 25.6, generated: "2026-12-11T00:00Z" },
  statements: [
    { id: "frost-flowering@2026-12-11T00:00", requirement: "frost-flowering", stage: "flowering", time: "2026-12-11T00:00", hour: 0, tool: "dew-point", slot: "temperature", band: { lo: 274, hi: 276 }, display: { lo: 0.85, hi: 2.85, unit: "°C" }, threshold: { lo: 273.15, hi: 273.15 }, op: "at-least", verdict: "met" },
    { id: "frost-flowering@2026-12-11T01:00", requirement: "frost-flowering", stage: "flowering", time: "2026-12-11T01:00", hour: 1, tool: "dew-point", slot: "temperature", band: { lo: 272.15, hi: 274.15 }, display: { lo: -1, hi: 1, unit: "°C" }, threshold: { lo: 273.15, hi: 273.15 }, op: "at-least", verdict: "undecided" },
    { id: "spray-wind@2026-12-11T00:00", requirement: "spray-wind", stage: "any", time: "2026-12-11T00:00", hour: 0, tool: "wind-at-height", slot: "target_wind_speed", band: { lo: 5, hi: 6 }, display: { lo: 5, hi: 6, unit: "m/s" }, threshold: { lo: 4, hi: 4 }, op: "at-most", verdict: "violated" },
    { id: "spray-wind@2026-12-11T01:00", requirement: "spray-wind", stage: "any", time: "2026-12-11T01:00", hour: 1, tool: "wind-at-height", slot: "target_wind_speed", op: "at-most", threshold: { lo: 4, hi: 4 }, verdict: "refused", refusal: "outside: model; needs roughness length" },
  ],
  verdicts: [
    { requirement: "frost-flowering", verdict: "undecided", counts: { met: 1, violated: 0, undecided: 1, refused: 0, "out-of-window": 0 } },
    { requirement: "spray-wind", verdict: "violated", counts: { met: 0, violated: 1, undecided: 0, refused: 1, "out-of-window": 0 }, first_violation: "2026-12-11T00:00" },
  ],
};

test("beyond: share of the band past the limit, per op", () => {
  assert.equal(beyond({ lo: 0, hi: 2 }, { lo: 1, hi: 1 }, "at-most"), 0.5);
  assert.equal(beyond({ lo: 0, hi: 2 }, { lo: 1, hi: 1 }, "at-least"), 0.5);
  assert.equal(beyond({ lo: 0, hi: 4 }, { lo: 1, hi: 2 }, "between"), 0.75);
  assert.equal(beyond({ lo: 5, hi: 6 }, { lo: 4, hi: 4 }, "at-most"), 1);
  assert.equal(beyond({ lo: 1, hi: 3 }, { lo: 4, hi: 4 }, "at-most"), 0);
  assert.equal(beyond({ lo: 3, hi: 3 }, { lo: 4, hi: 4 }, "at-least"), 1);
  assert.ok(Number.isNaN(beyond(undefined, { lo: 4, hi: 4 }, "at-most")));
  assert.ok(Number.isNaN(beyond({ lo: 2, hi: 1 }, { lo: 4, hi: 4 }, "at-most")));
});

test("requirementLabel: display threshold in the display unit, else the SI one, never mixed", () => {
  const [frost, wind] = FIXTURE.profile.requirements;
  assert.equal(requirementLabel(frost), "Frost at flowering (≥ 0 °C)");
  assert.equal(requirementLabel(wind), "Spray drift (≤ 4 m/s)");
});

test("viewNames: bare labels, ids appended only where two labels collide", () => {
  const names = viewNames([{ id: "a", label: "Frost" }, { id: "b", label: "Frost" }, { id: "c", label: "Heat" }]);
  assert.deepEqual([...names.values()], ["Frost [a]", "Frost [b]", "Heat"]);
  assert.equal(unitSymbol("unit:M-PER-SEC"), "m/s");
  assert.equal(unitSymbol("unit:FOO"), "FOO");
  assert.equal(unitSymbol(undefined), "");
});

test("statementRows: one row per statement, a refused one carries no band", () => {
  const rows = statementRows(FIXTURE);
  assert.equal(rows.length, FIXTURE.statements.length);
  assert.equal(rows[0].stage, "Flowering");
  assert.equal(rows[0].requirement, "Frost at flowering");
  assert.equal(rows[2].stage, ANY_STAGE);
  assert.equal(rows[2].beyond, 1);
  assert.equal(rows[1].beyond, 0.5);
  const refused = rows[3];
  assert.equal(refused.verdict, "refused");
  assert.ok(Number.isNaN(refused.beyond));
  assert.equal(refused.low, undefined);
  const cols = crossfilterColumns(FIXTURE);
  assert.ok(Number.isNaN(valueAt(cols.low, 3)), "a refused statement's band is NaN, not 0");
  assert.equal(valueAt(cols.statement, 2), "spray-wind@2026-12-11T00:00");
});

test("domains: profile order, 'any stage' only when used, every verdict listed", () => {
  const d = domains(FIXTURE);
  assert.deepEqual(d.stage, ["Tillering", "Flowering", ANY_STAGE]);
  assert.deepEqual(d.tool, ["dew-point", "wind-at-height"]);
  assert.deepEqual(d.verdict, [...VERDICTS]);
  const noAny = { ...FIXTURE, statements: FIXTURE.statements.slice(0, 2) };
  assert.deepEqual(domains(noAny).stage, ["Tillering", "Flowering"]);
});

test("crossfilterSpec: keyed, every view's fields are columns, verdict palette covers every verdict", () => {
  const spec = crossfilterSpec(FIXTURE);
  const cols = crossfilterColumns(FIXTURE);
  assert.equal(spec.key, "statement");
  assert.deepEqual(spec.data, { columns: "external" });
  for (const v of spec.views) {
    for (const k of ["field", "x", "y", "color", "low", "high", "label"]) {
      if (v[k] !== undefined) assert.ok(v[k] in cols, `view ${v.id}.${k} = ${v[k]} has a column`);
    }
  }
  assert.deepEqual(Object.keys(spec.fields.verdict.palette).sort(), [...VERDICTS].sort());
  assert.deepEqual(spec.fields.verdict.palette, { ...VERDICT_PALETTE });
  const narrow = crossfilterSpec(FIXTURE, { columns: 2 });
  assert.equal(narrow.layout.columns, 2);
  assert.ok(narrow.views.every((v) => (v.span ?? 1) <= 2));
});

test("flow: two edges per statement, both keyed by the statement, verdicts prefixed", () => {
  const rows = flowRows(FIXTURE);
  assert.equal(rows.length, 2 * FIXTURE.statements.length);
  assert.equal(rows[0].statement, rows[1].statement);
  assert.equal(rows[0].target, rows[1].source, "requirement → tool → verdict chain through the tool");
  assert.equal(rows[1].target, "→ met");
  const spec = flowSpec(FIXTURE);
  assert.equal(spec.key, "statement");
  assert.equal(spec.views[0].type, "layers");
  const cols = flowColumns(FIXTURE);
  assert.equal(cols.source.codes.length, rows.length);
});

test("domains come from the statements when requirements name a measure, not a tool", async () => {
  // The report `lib/gdw/report.js` builds: requirements carry `measure`; the tool is on each
  // statement, and an out-of-window hour in no stage carries `stage: "none"`. Every category a row
  // holds must be in its domain, once, or spectacular refuses the spec (seen in the browser:
  // `/fields/tool/domain a list of category names, each once`).
  const { domains, statementRows } = await import("./projection.js");
  const report = {
    profile: {
      requirements: [
        { id: "a", label: "No frost", measure: "temperature", op: "at-least", threshold: { lo: 0, unit: "°C" } },
        { id: "b", label: "Spray", measure: "wind_at_crop", op: "between", threshold: { lo: 1, hi: 4, unit: "m/s" } },
      ],
      stages: [{ key: "emergence", label: "Emergence", start_day: 0, end_day: 14 }],
    },
    statements: [
      { id: "a@1", requirement: "a", stage: "emergence", tool: "forecast", hour: 0, verdict: "met", band: { lo: 280, hi: 281 }, threshold: { lo: 273.15, hi: null }, op: "at-least", display: { lo: 7, hi: 8, unit: "°C" } },
      { id: "a@2", requirement: "a", stage: "none", tool: "forecast", hour: 1, verdict: "out-of-window", band: null, threshold: { lo: 273.15, hi: null }, op: "at-least", display: null },
      { id: "b@1", requirement: "b", stage: "any", tool: "wind-at-height", hour: 0, verdict: "undecided", band: { lo: 3, hi: 5 }, threshold: { lo: 1, hi: 4 }, op: "between", display: { lo: 3, hi: 5, unit: "m/s" } },
    ],
  };
  const d = domains(report);
  assert.deepEqual(d.tool, ["forecast", "wind-at-height"]);
  for (const field of ["tool", "stage", "requirement", "verdict"]) {
    assert.equal(new Set(d[field]).size, d[field].length, `${field} has a duplicate`);
    assert.ok(d[field].every((v) => typeof v === "string"), `${field} has a non-string`);
    for (const row of statementRows(report)) assert.ok(d[field].includes(row[field]), `${field}: ${row[field]} not in domain`);
  }
});
