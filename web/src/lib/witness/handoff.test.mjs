/**
 * The shelf the Witness page reads, and the seam between it and the pages that fill it.
 *
 * ⚠️ The last tests are the ones that matter most: they take what a page hands over and put it
 * through `readGraphs`, the same call the Witness page makes. A hand-off that stored a file the
 * adapters refuse would look, on the page, like a fault of the report.
 *
 * Run: `node --test web/src/lib/witness/*.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { MAX_SHELF_CHARS, WITNESS_SHELF_KEY, clearShelf, dropFromShelf, handGraphs, readShelf } from "./handoff.js";
import { readGraphs } from "./adapters/index.js";
import { placeGraphs, placeK1, placeRequest } from "../finance/shape.js";

/** A `sessionStorage` stand-in: the four methods the module uses and nothing else. */
function storage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    raw: m,
  };
}

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

test("what is handed over is read back, with the page that handed it", () => {
  const s = storage();
  const r = handGraphs(s, { from: "Tracks", files: [{ name: "container.json", json: { a: 1 } }] });
  assert.deepEqual(r, { ok: true, held: 1 });
  assert.deepEqual(readShelf(s), { files: [{ from: "Tracks", name: "container.json", text: '{"a":1}' }], dropped: 0 });
});

test("a second hand-off adds to the shelf, and the same name replaces", () => {
  const s = storage();
  handGraphs(s, { from: "Tracks", files: [{ name: "container.json", json: { v: 1 } }] });
  handGraphs(s, { from: "Crop weather", files: [{ name: "maize.report.json", text: '{"v":2}' }] });
  const again = handGraphs(s, { from: "Tracks", files: [{ name: "container.json", json: { v: 3 } }] });
  assert.equal(again.held, 2);
  const { files } = readShelf(s);
  assert.deepEqual(files.map((f) => [f.name, f.from, f.text]), [
    ["maize.report.json", "Crop weather", '{"v":2}'],
    ["container.json", "Tracks", '{"v":3}'],
  ]);
});

test("a shelf that would not fit is refused whole, and what was there stays", () => {
  // ⚠️ Not trimmed and not half-written: a K1 answer without its request is refused by the
  // adapters, so writing the files that fitted would leave a pair the page cannot read.
  const s = storage();
  handGraphs(s, { from: "Tracks", files: [{ name: "kept.json", json: { kept: true } }] });
  const big = JSON.stringify({ pad: "x".repeat(MAX_SHELF_CHARS) });
  const r = handGraphs(s, { from: "Tracks", files: [{ name: "small.json", json: {} }, { name: "big.json", text: big }] });
  assert.equal(r.ok, false);
  assert.match(r.reason, /not trimmed/);
  assert.deepEqual(readShelf(s).files.map((f) => f.name), ["kept.json"]);
});

test("the bound is on what is written, where every quote of a report is escaped", () => {
  // A report of nothing but quotes is twice as long stored as it is as a file.
  const quotes = JSON.stringify("\"".repeat(MAX_SHELF_CHARS / 4 - 10));
  assert.ok(quotes.length < MAX_SHELF_CHARS / 2 + 10, "as a file it is about half the bound");
  const s = storage();
  const r = handGraphs(s, { from: "x", files: [{ name: "q.json", text: quotes }] });
  assert.equal(r.ok, false);
  assert.equal(s.raw.size, 0);
  const fits = JSON.stringify("x".repeat(MAX_SHELF_CHARS / 2));
  assert.equal(handGraphs(s, { from: "x", files: [{ name: "x.json", text: fits }] }).ok, true);
  assert.ok(s.raw.get(WITNESS_SHELF_KEY).length <= MAX_SHELF_CHARS);
});

test("a file that is not a name and JSON is refused, and nothing is written", () => {
  const s = storage();
  assert.equal(handGraphs(s, { from: "x", files: [{ name: "a.json", text: "{not json" }] }).ok, false);
  assert.equal(handGraphs(s, { from: "x", files: [{ name: "", json: {} }] }).ok, false);
  assert.equal(handGraphs(s, { from: "x", files: [] }).ok, false);
  assert.equal(handGraphs(s, { from: "x", files: [{ name: "a.json", json: 1 }, { name: "a.json", json: 2 }] }).ok, false);
  assert.equal(s.raw.size, 0);
});

test("no storage, or a storage that throws, is a reason and never an exception", () => {
  assert.deepEqual(handGraphs(null, { from: "x", files: [{ name: "a.json", json: {} }] }), { ok: false, reason: "no storage available in this tab" });
  const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => {} };
  const r = handGraphs(full, { from: "x", files: [{ name: "a.json", json: {} }] });
  assert.deepEqual(r, { ok: false, reason: "QuotaExceededError" });
  const blocked = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => {}, removeItem: () => {} };
  assert.deepEqual(readShelf(blocked), { files: [], dropped: 0 });
  assert.deepEqual(readShelf(undefined), { files: [], dropped: 0 });
});

test("what is on the shelf is checked again when it is read", () => {
  // Anything on the origin can write to the key.
  const s = storage({
    [WITNESS_SHELF_KEY]: JSON.stringify([
      { from: "Tracks", name: "ok.json", text: "{}" },
      { from: "Tracks", name: "bad.json", text: "{oops" },
      { name: "nameless-from.json", text: "[]" },
      "a string",
      { name: 7, text: "{}" },
    ]),
  });
  const got = readShelf(s);
  assert.deepEqual(got.files.map((f) => [f.name, f.from]), [["ok.json", "Tracks"], ["nameless-from.json", "another page"]]);
  assert.equal(got.dropped, 3);
  assert.deepEqual(readShelf(storage({ [WITNESS_SHELF_KEY]: "not json" })), { files: [], dropped: 1 });
  assert.deepEqual(readShelf(storage({ [WITNESS_SHELF_KEY]: '{"an":"object"}' })), { files: [], dropped: 1 });
});

test("files are taken off by name, and an empty shelf leaves no key behind", () => {
  const s = storage();
  handGraphs(s, { from: "a", files: [{ name: "1.json", json: {} }, { name: "2.json", json: {} }, { name: "3.json", json: {} }] });
  assert.equal(dropFromShelf(s, ["1.json", "3.json"]), 1);
  assert.deepEqual(readShelf(s).files.map((f) => f.name), ["2.json"]);
  assert.equal(dropFromShelf(s, "2.json"), 0);
  assert.equal(s.raw.has(WITNESS_SHELF_KEY), false);
  handGraphs(s, { from: "a", files: [{ name: "1.json", json: {} }] });
  clearShelf(s);
  assert.equal(s.raw.has(WITNESS_SHELF_KEY), false);
  clearShelf(null);
});

// --- the seam: what a page hands over is what the Witness page can read -----------------------

test("finance: a place decision handed over is read as the pair the tool was given and gave", () => {
  // The request the Places view builds from its form, and the answer in the server's shape.
  const form = {
    claims: [{ step: "delivery", lon: "29.8", lat: "-19.45", radius: "100", start: "2026-12-01T06:00", end: "2026-12-01T10:00" }],
    evidence: [{ step: "delivery", id: "fix-1", kind: "position", sensors: "gps", time: "2026-12-01T07:00", lon: "29.8001", lat: "-19.4501", accuracy: "8" }],
    sensors: [],
  };
  const built = placeRequest(form);
  assert.equal(built.errors, undefined);
  const record = "urn:x-olduvai:lot/lot-1/step/delivery";
  const sent = { ...built.request, records: built.request.records.map((r) => ({ ...r, record })) };
  const answers = [{ record, values: { jurisdiction: "urn:x-olduvai:region/midlands" } }];

  const pair = placeK1("jurisdiction", sent, answers);
  const s = storage();
  const handed = handGraphs(s, {
    from: "Finance · Places",
    files: [
      { name: "places.jurisdiction.request.json", json: pair.request },
      { name: "places.jurisdiction.answer.json", json: pair.answer },
    ],
  });
  assert.equal(handed.ok, true);

  const [g] = readGraphs(readShelf(s).files);
  assert.equal(g.error, null);
  assert.equal(g.holder.extension, "dcat-ap-plus-finance");
  const [st] = g.statements;
  assert.equal(st.facet, "area");
  assert.equal(st.band.area, "urn:x-olduvai:region/midlands");
  // The claim's disc and window, and the evidence's sensor as the independence key.
  assert.deepEqual([st.place.latitude, st.place.longitude, st.place.radius_m], [-19.45, 29.8, 100]);
  assert.deepEqual([...st.sensors], ["gps"]);
});

test("finance: both place tools handed over together are each read by their own request", () => {
  const jReq = fixture("finance-jurisdiction.request.json");
  const jAns = fixture("finance-jurisdiction.answer.json");
  const sent = { records: jReq.records.map((r) => ({ record: r.record, claim: r.inputs.claim, evidence: r.inputs.evidence })) };
  const j = placeK1("jurisdiction", sent, jAns.answers);
  const w = placeK1("window", sent, [{ record: jReq.records[1].record, values: { window_held: false } }]);
  assert.deepEqual(j.request.records, jReq.records, "the pair rebuilt in the tab has the records the tool was given");
  const s = storage();
  // Window first, to show the order on the shelf does not decide the pairing.
  handGraphs(s, { from: "Finance · Places", files: [
    { name: "places.window.answer.json", json: w.answer },
    { name: "places.jurisdiction.answer.json", json: j.answer },
    { name: "places.window.request.json", json: w.request },
    { name: "places.jurisdiction.request.json", json: j.request },
  ] });
  const graphs = readGraphs(readShelf(s).files);
  assert.deepEqual(graphs.map((g) => [g.kind, g.error]), [["K1 window", null], ["K1 jurisdiction", null]]);
  assert.equal(graphs[0].statements[0].band.excludes, true);
  assert.equal(graphs[1].statements.filter((x) => x.band).length, 2);
});

test("finance: the Places view hands over only the tools it asked, each with its request", () => {
  const sent = { records: [{ record: "r", claim: { lat: 1, lon: 2, radius: 3 }, evidence: [] }] };
  const answered = { answers: [{ record: "r", values: { jurisdiction: "north" } }], receipt: { index: 4 } };
  assert.deepEqual(placeGraphs({}, {}), []);
  assert.deepEqual(placeGraphs({ jurisdiction: answered }, {}), [], "an answer whose request was not kept");
  const files = placeGraphs({ jurisdiction: answered }, { jurisdiction: sent, window: sent });
  assert.deepEqual(files.map((f) => f.name), ["places.jurisdiction.request.json", "places.jurisdiction.answer.json"]);
  // The receipt and the declaration stay behind: the pair is what the tool was given and gave.
  assert.deepEqual(files[1].json, { answers: answered.answers });
  assert.equal(readGraphs(files)[0].error, null);
});

test("finance: no pair is made from an answer alone, or for a tool that decides no place", () => {
  assert.equal(placeK1("jurisdiction", undefined, []), null);
  assert.equal(placeK1("jurisdiction", { records: [] }, []), null);
  assert.equal(placeK1("statements", { records: [{ record: "r" }] }, []), null);
  assert.equal(placeK1("window", { records: [{ record: "r" }] }, null), null);
});

test("tracks and crop weather: a container and a report handed over are read as themselves", () => {
  const s = storage();
  handGraphs(s, { from: "Tracks", files: [{ name: "container.json", json: fixture("gdc-container.json") }] });
  const report = {
    profile: { id: "maize-gaborone" },
    source: { provider: "open-meteo", model: "gfs025_ens", latitude: -24.65, longitude: 25.91 },
    statements: [{ id: "a", requirement: "frost", stage: "vegetative", time: "2026-12-12T03:00:00+02:00", tool: "dew-point", slot: "temperature", band: { lo: 290, hi: 293 }, verdict: "met" }],
    verdicts: [],
  };
  handGraphs(s, { from: "Crop weather", files: [{ name: "maize-gaborone.report.json", json: report }] });
  const graphs = readGraphs(readShelf(s).files);
  assert.deepEqual(graphs.map((g) => g.error), [null, null]);
  assert.deepEqual(graphs.map((g) => g.holder.extension), ["geodcat-ap-plus-consumer", "geodcat-ap-plus-weather"]);
  assert.ok(graphs.every((g) => g.statements.length > 0));
});
