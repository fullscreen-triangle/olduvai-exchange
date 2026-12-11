/**
 * `pages.js` and `folly.js`. The ways they can be wrong: finding a page from a word it does not
 * contain, reordering folly's ranking, and inventing a result or a verdict where folly wrote none.
 *
 * Run: `node --test web/src/lib/search/search.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { searchPages, words } from "./pages.js";
import { byDocument, latestStage, pollDelay, shapeSession, PASSAGE_CHARS } from "./folly.js";

test("a running search is read quickly at first, then less often, and never faster than its floor", () => {
  // The first stage of an abstracts run lands within a second or two, so the first reads are
  // close together; a run still going after half a minute is a full-text run, read less often.
  assert.equal(pollDelay(0), 600);
  assert.equal(pollDelay(5999), 600);
  assert.equal(pollDelay(6000), 1500);
  assert.equal(pollDelay(29999), 1500);
  assert.equal(pollDelay(30000), 3000);
  assert.equal(pollDelay(10 * 60 * 1000), 3000);
  // A clock that went backwards, or no reading at all, still waits.
  assert.equal(pollDelay(-5), 600);
  assert.equal(pollDelay(NaN), 3000);
});

const ENTRIES = [
  { href: "/dashboard/weather", label: "Weather", blurb: "Forecast bands around your position." },
  { href: "/dashboard/crop-weather", label: "Crop weather", blurb: "A crop's weather profile, checked against a forecast." },
  { href: "/dashboard/receipts", label: "Receipts", blurb: "Every answer you were given, with its inputs." },
  { href: "/dashboard/costs", label: "Costs", blurb: "Embodied outlay of a lot, with a receipt." },
];

test("words are lower-cased letters and digits", () => {
  assert.deepEqual(words("Crop-weather, 2026!"), ["crop", "weather", "2026"]);
});

test("an empty query finds nothing", () => {
  assert.deepEqual(searchPages("  ", ENTRIES), []);
});

test("a word prefix finds a page, and a label outranks a blurb", () => {
  const hits = searchPages("rec", ENTRIES).map((e) => e.href);
  // "Receipts" by label; "Costs" only by its blurb's "receipt".
  assert.deepEqual(hits, ["/dashboard/receipts", "/dashboard/costs"]);
});

test("every word must match, and ties keep the manifest order", () => {
  assert.deepEqual(
    searchPages("weather", ENTRIES).map((e) => e.href),
    ["/dashboard/weather", "/dashboard/crop-weather"]
  );
  assert.deepEqual(searchPages("crop weather", ENTRIES).map((e) => e.href), ["/dashboard/crop-weather"]);
});

test("a misspelt word finds nothing rather than something", () => {
  assert.deepEqual(searchPages("reciepts", ENTRIES), []);
});

const SESSION = {
  id: "20261211-000000-aaaa",
  query: "aflatoxin groundnut drying",
  status: "idle",
  stages: [
    {
      id: 0,
      parent: null,
      query: "aflatoxin groundnut drying",
      intent: { kind: "seed" },
      started_ms: 1000,
      finished_ms: 61000,
      probes: [
        { text: "aflatoxin groundnut drying", channel: "openalex", origin: { kind: "seed" }, hits: [{}, {}] },
        { text: "aflatoxin groundnut drying", channel: "europepmc", origin: { kind: "seed" }, hits: [] },
      ],
      fetched: [0, 1],
      results: [
        { document: 1, passage: 0, score: 9.5, scene: "doi:b", matched: ["aflatoxin", "drying"] },
        { document: 0, passage: 1, score: 7.25, scene: "doi:a", matched: ["groundnut"] },
      ],
      coverage: {
        verdict: "partial",
        reason: "no single passage holds every term",
        share: 0.8,
        terms: [
          { term: "aflatoxin", df: 2, weight: 1, in_results: true },
          { term: "kernels", df: 0, weight: 3, in_results: false },
        ],
      },
      vocabulary: Array.from({ length: 20 }, (_, i) => ({
        text: `phrase ${i}`,
        kind: "phrase",
        documents: [0, 1],
        new: i % 2 === 0,
      })),
      frontier: [{ text: '"post harvest"', reason: "2 documents share the phrase" }],
      events: [{ kind: "info", message: "openalex: 2 hits" }],
      corpus: { documents: 2, passages: 3 },
    },
    { id: 1, parent: 0, query: "aflatoxin groundnut drying", intent: { kind: "frontier" }, started_ms: 62000 },
  ],
  documents: [
    {
      id: 0,
      title: "Groundnut storage",
      url: "https://doi.org/10.1/a",
      passages: [{ label: "abstract", text: "first" }, { label: "¶ 2", page: 1, text: "x".repeat(2000) }],
      record: { kind: "article", authors: ["A", "B", "C", "D", "E", "F"], year: 2019, ids: { doi: "10.1/a" } },
    },
    {
      id: 1,
      title: "Drying and aflatoxin",
      url: "https://doi.org/10.1/b",
      passages: [{ label: "abstract", text: "Drying on tarpaulins lowered aflatoxin." }],
      record: { year: 2021, open_access: "https://example.org/b.pdf", sources: ["openalex", "core"] },
    },
    { id: 2, title: "Read but never ranked", passages: [] },
  ],
};

test("folly's order and verdict pass through unchanged", () => {
  const s = shapeSession(SESSION);
  const first = s.stages[0];
  assert.deepEqual(first.results.map((r) => r.document), [1, 0]);
  assert.equal(first.coverage.verdict, "partial");
  assert.deepEqual(first.coverage.terms, [
    { term: "aflatoxin", inResults: true, df: 2 },
    { term: "kernels", inResults: false, df: 0 },
  ]);
  assert.equal(first.results[0].text, "Drying on tarpaulins lowered aflatoxin.");
  assert.equal(first.ms, 60000);
  assert.equal(first.hits, 2);
});

test("only documents a stage ranked are carried, with their record", () => {
  const s = shapeSession(SESSION);
  assert.deepEqual(Object.keys(s.documents).sort(), ["0", "1"]);
  assert.equal(s.read, 3);
  assert.deepEqual(s.documents[0].authors, ["A", "B", "C", "D"]);
  assert.equal(s.documents[0].moreAuthors, 2);
  assert.equal(s.documents[1].openAccess, "https://example.org/b.pdf");
  assert.equal(s.stages[0].results[1].text.length, PASSAGE_CHARS);
});

test("a stage still running has no results and no verdict, and none is invented", () => {
  const s = shapeSession(SESSION);
  const running = s.stages[1];
  assert.equal(running.finished, false);
  assert.deepEqual(running.results, []);
  assert.equal(running.coverage, null);
  assert.equal(latestStage(s).id, 0);
});

test("phrases are the first twelve folly learned, in its order", () => {
  const phrases = shapeSession(SESSION).stages[0].phrases;
  assert.equal(phrases.length, 12);
  assert.equal(phrases[0].text, "phrase 0");
  assert.equal(phrases[0].new, true);
});

test("no session yet is null, not an empty run", () => {
  assert.equal(shapeSession(null), null);
  assert.equal(latestStage(null), null);
});

test("grouping by paper keeps the order of each paper's best passage", () => {
  const groups = byDocument([
    { document: 4, score: 9 },
    { document: 2, score: 8 },
    { document: 4, score: 7 },
    { document: 9, score: 6 },
  ]);
  assert.deepEqual(groups.map((g) => g.document), [4, 2, 9]);
  assert.deepEqual(groups[0].passages.map((p) => p.score), [9, 7]);
  assert.deepEqual(byDocument(undefined), []);
});
