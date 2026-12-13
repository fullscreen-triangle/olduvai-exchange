/**
 * The papers table and its spectacular spec.
 *
 * ⚠️ The spec is checked against the **vendored** schema (`public/spectacular/spectacular.schema.json`),
 * the file the runtime on the page was built with: a view property the runtime does not know is
 * an error there, and would be a blank chart here.
 *
 * Run: `node --test web/src/lib/search/papers.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { OPEN, missing, paperColumns, paperRows, papersSpec } from "./papers.js";
import { valueAt } from "../spectacular/wire.js";

const schema = JSON.parse(readFileSync(new URL("../../../public/spectacular/spectacular.schema.json", import.meta.url), "utf8"));

const documents = {
  0: { title: "Drying groundnuts", year: 2019, citedBy: 74, openAccess: true, indexes: ["openalex", "crossref"] },
  1: { title: "Aflatoxin in Malawi", year: 2021, citedBy: 12, openAccess: false, indexes: ["europepmc"] },
  2: { title: "A report with no year", year: null, citedBy: null, openAccess: null, indexes: [] },
};
const stage = {
  results: [
    { document: 1, passage: 0, score: 3 },
    { document: 0, passage: 0, score: 2 },
    { document: 1, passage: 1, score: 1 },
    { document: 2, passage: 0, score: 0.5 },
    { document: 9, passage: 0, score: 0.1 }, // ranked, but its document was not carried
  ],
};

test("one row per paper, in the stage's order, with what the index reported and nothing else", () => {
  const rows = paperRows(stage, documents);
  assert.deepEqual(rows.map((r) => [r.paper, r.year, r.citations, r.open, r.index, r.passages]), [
    ["1", 2021, 12, "not open", "europepmc", 2],
    ["0", 2019, 74, "open to read", "openalex", 1],
    ["2", NaN, NaN, "not stated", null, 1],
  ]);
  assert.deepEqual(paperRows(null, documents), []);
  assert.deepEqual(paperRows(stage, undefined), []);
});

test("a paper with no year is not given one, and is counted", () => {
  const rows = paperRows(stage, documents);
  assert.equal(missing(rows, "year"), 1);
  assert.equal(missing(rows, "citations"), 1);
  const cols = paperColumns(rows);
  assert.ok(Number.isNaN(valueAt(cols.year, 2)));
  // ⚠️ "not stated" is its own answer, never folded into open or closed.
  assert.equal(valueAt(cols.open, 2), "not stated");
  assert.equal(valueAt(cols.index, 2), "—");
  assert.equal(valueAt(cols.paper, 0), "1");
});

test("the spec names only fields that have a column, and only view properties the runtime knows", () => {
  const rows = paperRows(stage, documents);
  const spec = papersSpec(rows, { columns: 4 });
  const cols = paperColumns(rows);
  assert.equal(spec.key, "paper");
  assert.deepEqual(Object.keys(spec.fields).sort(), Object.keys(cols).sort());

  const kinds = new Map(schema.properties.views.items.oneOf.map((v) => [v.properties.type.const, v]));
  for (const view of spec.views) {
    const known = kinds.get(view.type);
    assert.ok(known, `view type ${view.type}`);
    for (const [k, v] of Object.entries(view)) {
      assert.ok(k in known.properties, `${view.id}: ${k} is not a property of a ${view.type} view`);
      if (known.properties[k].enum) assert.ok(known.properties[k].enum.includes(v), `${view.id}.${k} = ${v}`);
    }
    for (const req of known.required) assert.ok(req in view, `${view.id} needs ${req}`);
    for (const f of ["x", "y", "field", "color"]) if (view[f]) assert.ok(view[f] in spec.fields, `${view.id}.${f} = ${view[f]}`);
  }
  assert.equal(new Set(spec.views.map((v) => v.id)).size, spec.views.length);
});

test("when no index states open access it is not charted, and the points are coloured by index", () => {
  // ⚠️ Measured on a live abstracts run: every paper was "not stated", one bar the full width.
  const silent = Object.fromEntries(Object.entries(documents).map(([k, d]) => [k, { ...d, openAccess: null }]));
  const spec = papersSpec(paperRows(stage, silent));
  assert.deepEqual(spec.views.map((v) => v.id), ["when", "year", "index"]);
  assert.ok(spec.views.every((v) => v.color === undefined || v.color === "index"));
  // With one paper stating it, open access is a view and the colour again.
  const stated = papersSpec(paperRows(stage, documents));
  assert.deepEqual(stated.views.map((v) => v.id), ["when", "year", "open", "index"]);
  assert.equal(stated.views[0].color, "open");
});

test("a category no paper has is not drawn as an empty bar, and a narrow panel gets a narrow layout", () => {
  const onlyOpen = paperRows({ results: [{ document: 0, passage: 0 }] }, documents);
  assert.deepEqual(papersSpec(onlyOpen).fields.open.domain, ["open to read"]);
  const all = papersSpec(paperRows(stage, documents));
  assert.deepEqual(all.fields.open.domain, [...OPEN]);
  const narrow = papersSpec(paperRows(stage, documents), { columns: 2 });
  assert.equal(narrow.layout.columns, 2);
  assert.ok(narrow.views.every((v) => (v.span ?? 1) <= 2));
  // On a phone the panel has one column, and no view may ask for more than there is.
  const phone = papersSpec(paperRows(stage, documents), { columns: 1 });
  assert.equal(phone.layout.columns, 1);
  assert.ok(phone.views.every((v) => (v.span ?? 1) === 1));
});
