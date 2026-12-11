/**
 * `wire.js` — the two ways it can be wrong are inventing a value for a missing one, and
 * scrambling which code means which label.
 *
 * Run: `node --test web/src/lib/spectacular/wire.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { MISSING, columns, nominal, quantitative, valueAt } from "./wire.js";

const rows = [
  { verdict: "met", hour: 0, width: 0.4 },
  { verdict: "violated", hour: 1, width: null },
  { verdict: "met", hour: 2, width: Infinity },
  { verdict: null, hour: "3", width: 1.2 },
];

test("quantitative: finite numbers kept, anything else is NaN, never 0", () => {
  const c = quantitative(rows, (r) => r.width);
  assert.equal(c.type, "quantitative");
  assert.ok(c.values instanceof Float64Array);
  assert.equal(c.values[0], 0.4);
  assert.ok(Number.isNaN(c.values[1]));
  assert.ok(Number.isNaN(c.values[2]));
  assert.equal(c.values[3], 1.2);
});

test("quantitative: a numeric string is not a number", () => {
  const c = quantitative(rows, (r) => r.hour);
  assert.deepEqual([...c.values.slice(0, 3)], [0, 1, 2]);
  assert.ok(Number.isNaN(c.values[3]));
});

test("nominal: codes by first appearance, missing is its own category", () => {
  const c = nominal(rows, (r) => r.verdict);
  assert.equal(c.type, "nominal");
  assert.ok(c.codes instanceof Uint32Array);
  assert.deepEqual(c.labels, ["met", "violated", MISSING]);
  assert.deepEqual([...c.codes], [0, 1, 0, 2]);
  rows.forEach((r, i) => assert.equal(valueAt(c, i), r.verdict ?? MISSING));
});

test("columns: default getter reads the field of the same name, every column one row per row", () => {
  const out = columns(rows, {
    verdict: { type: "nominal" },
    hour: { type: "quantitative" },
    twice: { type: "quantitative", get: (r) => (typeof r.hour === "number" ? r.hour * 2 : null) },
  });
  assert.deepEqual(Object.keys(out), ["verdict", "hour", "twice"]);
  for (const c of Object.values(out)) {
    assert.equal(c.type === "quantitative" ? c.values.length : c.codes.length, rows.length);
  }
  assert.equal(valueAt(out.twice, 2), 4);
});

test("columns: an unknown type is refused by name", () => {
  assert.throws(() => columns(rows, { verdict: { type: "ordinal" } }), /field "verdict".*"ordinal"/);
});

test("empty rows give empty columns, not a throw", () => {
  const out = columns([], { a: { type: "nominal" }, b: { type: "quantitative" } });
  assert.equal(out.a.codes.length, 0);
  assert.deepEqual(out.a.labels, []);
  assert.equal(out.b.values.length, 0);
});
