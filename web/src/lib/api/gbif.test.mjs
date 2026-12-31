/**
 * The GBIF reader: the box, the requests, the rows and the counts, against a recorded answer.
 *
 * `fixtures/gbif.json` holds what api.gbif.org answered for the box around Skukuza on
 * 31 Dec 2026, cut down (its `note` says how). The last tests put the whole reading together
 * with `fetch` replaced by one that hands back the recorded answers, so no test asks GBIF.
 *
 * ⚠️ The kept copy is pointed at a temporary directory before the reader is loaded, so a test
 * run neither reads nor writes the copy the server keeps.
 */

import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const scratch = mkdtempSync(path.join(os.tmpdir(), "gbif-test-"));
process.env.OLDUVAI_SOURCE_CACHE = scratch;
after(() => rmSync(scratch, { recursive: true, force: true }));

const G = await import("./gbif.js");
const fx = JSON.parse(readFileSync(new URL("./fixtures/gbif.json", import.meta.url), "utf8"));
const PLACE = fx.place;
const ROW_KEYS = ["key", "kingdom", "phylum", "class", "order", "family", "genus", "species", "rank", "date", "year", "month", "basis", "latitude", "longitude", "uncertainty_m", "dataset", "licence"];

// ── the box and the requests ─────────────────────────────────────────────────────────────

test("the box reaches 0.1° either way from the place, and says its size", () => {
  assert.deepEqual(G.boxOf(PLACE), { west: 31.3969, south: -25.1197, east: 31.5969, north: -24.9197, height_km: 22.2, width_km: 20.2 });
  // At the pole and at the date line the box stops at the edge of the map.
  const edge = G.boxOf({ latitude: 89.95, longitude: 179.95 });
  assert.equal(edge.north, 90);
  assert.equal(edge.east, 180);
});

test("a request holds the box, the paging numbers and nothing that identifies anyone", () => {
  const url = G.occurrenceUrl(PLACE, { offset: 300, limit: 300 });
  assert.equal(url, "https://api.gbif.org/v1/occurrence/search?decimalLatitude=-25.1197,-24.9197&decimalLongitude=31.3969,31.5969&hasCoordinate=true&limit=300&offset=300");

  const allowed = new Set(["decimalLatitude", "decimalLongitude", "hasCoordinate", "classKey", "limit", "offset", "facet", "facetLimit"]);
  const full = new URL(G.occurrenceUrl(PLACE, { classKey: 212, facets: ["month", "year"] }));
  for (const name of full.searchParams.keys()) assert.ok(allowed.has(name), `${name} is sent`);
  assert.equal(full.searchParams.get("classKey"), "212");
  assert.deepEqual(full.searchParams.getAll("facet"), ["month", "year"]);
  // Every value is a number, a pair of numbers, `true` or one of the fields: no free text.
  for (const [name, value] of full.searchParams) assert.match(value, name === "facet" ? /^[A-Za-z]+$/ : /^(true|-?[\d.]+(,-?[\d.]+)?)$/, `${name}=${value}`);
  assert.equal(full.username + full.password + full.hash, "");

  // The place given to more decimals than the box keeps does not reach the address.
  assert.ok(!G.occurrenceUrl({ latitude: -25.019712345, longitude: 31.496987654 }).includes("12345"));
});

test("a request asks for no more than GBIF gives, and counts by known fields only", () => {
  assert.match(G.occurrenceUrl(PLACE, { limit: 5000 }), /&limit=300&offset=0$/);
  assert.match(G.occurrenceUrl(PLACE, { limit: -3, offset: -9 }), /&limit=0&offset=0$/);
  const counts = G.facetUrl(PLACE, G.FACET_FIELDS);
  assert.match(counts, /&limit=0&offset=0&facet=basisOfRecord&facet=year&facet=month&facet=kingdomKey&facet=classKey&facet=datasetKey&facetLimit=300$/);
  assert.throws(() => G.facetUrl(PLACE, ["recordedBy"]), /not a field this reader asks GBIF to count by/);
  assert.throws(() => G.occurrenceUrl(PLACE, { classKey: "212&q=someone" }), /whole number/);
  assert.equal(G.datasetUrl(fx.dataset.key), `https://api.gbif.org/v1/dataset/${fx.dataset.key}`);
  assert.equal(G.datasetUrl("../occurrence/search?q=x"), null);
});

// ── rows ─────────────────────────────────────────────────────────────────────────────────

test("a record becomes a row of eighteen fields, with what it does not state as null", () => {
  const rows = G.occurrenceRows(fx.page);
  assert.equal(rows.length, fx.page.results.length);
  for (const r of rows) assert.deepEqual(Object.keys(r), ROW_KEYS);
  assert.deepEqual(rows[0], {
    key: 5938032765,
    kingdom: "Animalia",
    phylum: "Chordata",
    class: "Aves",
    order: "Coraciiformes",
    family: "Meropidae",
    genus: "Merops",
    species: "Merops nubicoides",
    rank: "SPECIES",
    date: "2026-01-04",
    year: 2026,
    month: 1,
    basis: "HUMAN_OBSERVATION",
    latitude: -24.990049,
    longitude: 31.505024,
    uncertainty_m: 77,
    dataset: "50c9509d-22c7-4a22-a47d-8c48425ef4a7",
    licence: "CC BY-NC 4.0",
  });
});

test("a record named only to its genus is kept, with no species", () => {
  const row = G.occurrenceRows(fx.page).find((r) => r.key === 6123394404);
  assert.equal(row.species, null);
  assert.equal(row.genus, "Zosterops");
  assert.equal(row.rank, "GENUS");
  // The bird atlas gives the centre of its cell and states no uncertainty: not stated, not zero.
  assert.equal(row.uncertainty_m, null);
  assert.equal(row.date, "2026-01-01");
});

test("a record dated to a year has no day and no month, and keeps its year", () => {
  const row = G.occurrenceRows(fx.page).find((r) => r.key === 5844843527);
  assert.equal(fx.page.results.find((r) => r.key === 5844843527).eventDate, "2014");
  assert.equal(row.date, null);
  assert.equal(row.month, null);
  assert.equal(row.year, 2014);
  assert.equal(row.basis, "MATERIAL_SAMPLE");
  // A year and a month with no day is still no day.
  const [monthOnly] = G.occurrenceRows({ results: [{ key: 1, year: 2014, month: 3 }] });
  assert.equal(monthOnly.date, null);
  assert.equal(monthOnly.month, 3);
});

test("nothing about a person is carried into a row, and an entry with no key is not a record", () => {
  const record = { ...fx.page.results[0], recordedBy: "A. Person", identifiedBy: "B. Person", rightsHolder: "A. Person", media: [{ creator: "A. Person" }] };
  const rows = G.occurrenceRows({ results: [record, { species: "Nobody" }, null] });
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes("Person"));
  assert.throws(() => G.occurrenceRows({ count: 3 }), /shape this reader does not know/);
  assert.throws(() => G.occurrenceRows("<html>Service unavailable</html>"), /Service unavailable/);
});

test("a licence is named shortly when it is one of GBIF's three, and left as given otherwise", () => {
  assert.deepEqual(G.occurrenceRows(fx.page).map((r) => r.licence), ["CC BY-NC 4.0", "CC BY 4.0", "CC BY 4.0", "CC BY-NC 4.0", "CC0 1.0", "CC BY-NC 4.0"]);
  assert.equal(G.licenceOf("all rights reserved"), "all rights reserved");
  assert.equal(G.licenceOf(undefined), null);
});

// ── counts ───────────────────────────────────────────────────────────────────────────────

test("counts are read per field as GBIF names it, and a year or a month becomes a number in order", () => {
  const counts = G.facetCounts(fx.counts);
  assert.deepEqual(Object.keys(counts).sort(), ["BASIS_OF_RECORD", "CLASS_KEY", "DATASET_KEY", "KINGDOM_KEY", "MONTH", "YEAR"]);
  assert.deepEqual(counts.BASIS_OF_RECORD[0], { name: "HUMAN_OBSERVATION", count: 304682 });
  assert.deepEqual(counts.CLASS_KEY[0], { name: "212", count: 288521 });

  const months = G.numbered(counts.MONTH, "month");
  assert.deepEqual(months.map((m) => m.month), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(months[10], { month: 11, count: 49296 });
  const years = G.numbered(counts.YEAR, "year");
  assert.equal(years[0].year, 1912);
  assert.equal(years.at(-1).year, 2026);
  assert.deepEqual(G.numbered(undefined, "year"), []);
  assert.throws(() => G.facetCounts({ results: [] }), /without counts/);
});

test("the names behind GBIF's keys come from the records that hold them", () => {
  const names = G.taxonNames(fx.page);
  assert.deepEqual(names.kingdoms, { 1: "Animalia", 3: "Bacteria", 6: "Plantae" });
  assert.deepEqual(names.classes[359], { class: "Mammalia", kingdom: "Animalia", phylum: "Chordata" });
  assert.equal(names.classes[216], undefined, "no insect is among the recorded six");
  assert.equal(G.KINGDOMS[5], "Fungi");
});

test("the sentence about bias is made from the counts, and names the datasets when their titles were read", () => {
  const datasets = [{ key: "a", title: "First", count: 600 }, { key: "b", title: "Second", count: 150 }, { key: "c", title: null, count: 50 }];
  const classes = [{ key: 212, class: "Aves", count: 810 }];
  assert.equal(
    G.biasSentence(1000, { datasets, classes }),
    'A count of records counts observers as much as organisms. Of the 1,000 records in the box, 750 (75%) come from the two largest datasets ("First" and "Second") and 810 (81%) are of the class Aves.'
  );
  // A title that was not read is not made up.
  assert.match(G.biasSentence(1000, { datasets: [{ ...datasets[0], title: null }, datasets[1]], classes: [] }), /750 \(75%\) come from the two largest datasets\.$/);
  assert.equal(G.biasSentence(0, { datasets: [], classes: [] }), null);
});

// ── the whole reading, with the recorded answers in place of GBIF ────────────────────────

const answer = (body) => ({ ok: true, status: 200, json: async () => body });
const asked = [];
let serve = (url) => {
  const u = new URL(url);
  if (u.pathname.startsWith("/v1/dataset/")) return answer(fx.dataset);
  return answer(u.searchParams.get("limit") === "0" ? fx.counts : fx.page);
};
globalThis.fetch = async (url) => {
  asked.push(String(url));
  return serve(String(url));
};

test("a reading is the counts of the box, a sample of ten classes, and the sentence about bias; then it is kept", async () => {
  const got = await G.readOccurrences(PLACE);
  assert.equal(got.ok, true);
  assert.equal(got.kept, false);
  assert.deepEqual(Object.keys(got), ["ok", "box", "total", "facets", "records", "sampled", "bias", "read_at", "kept"]);
  assert.deepEqual(got.box, G.boxOf(PLACE));
  assert.equal(got.total, 356061);

  // One request for the counts, one for each of ten classes, one for each dataset holding a
  // twentieth of the box: fifteen, all to GBIF.
  assert.equal(asked.length, 15);
  assert.ok(asked.every((u) => u.startsWith("https://api.gbif.org/v1/")));
  assert.deepEqual(asked.slice(1, 11).map((u) => new URL(u).searchParams.get("classKey")), ["212", "216", "359", "220", "11592253", "367", "304", "10713444", "196", "131"]);

  // The recorded page of six stands in for every class's answer, so sixty rows.
  assert.equal(got.records.length, 60);
  assert.equal(got.sampled.records, 60);
  assert.equal(got.sampled.how, "the first 300 records GBIF returns, in an order of its own, for each of the 10 classes with the most records in the box");
  assert.deepEqual(got.sampled.failed, []);
  assert.deepEqual([got.sampled.first_year, got.sampled.last_year], [2014, 2026]);

  assert.deepEqual(Object.keys(got.facets), ["year", "month", "basis", "kingdom", "class", "dataset", "undated"]);
  assert.deepEqual(got.facets.kingdom.slice(0, 4), [
    { key: 1, kingdom: "Animalia", count: 349653 },
    { key: 6, kingdom: "Plantae", count: 4400 },
    { key: 3, kingdom: "Bacteria", count: 1951 },
    // No sampled record is a fungus: the name is the backbone's own for key 5.
    { key: 5, kingdom: "Fungi", count: 18 },
  ]);
  const birds = got.facets.class[0];
  assert.deepEqual({ ...birds, month: null, year: null }, { key: 212, class: "Aves", kingdom: "Animalia", phylum: "Chordata", count: 288521, read: 6, month: null, year: null });
  assert.equal(birds.month.length, 12);
  // A class that was sampled and whose name no record gave is not named; one not sampled has nothing read.
  assert.equal(got.facets.class[1].class, null);
  assert.equal(got.facets.class[1].read, 6);
  const unsampled = got.facets.class[10];
  assert.deepEqual([unsampled.read, unsampled.month, unsampled.year, unsampled.class], [null, null, null, null]);
  assert.equal(got.facets.class.length, 55);

  assert.equal(got.facets.dataset[0].title, fx.dataset.title);
  assert.equal(got.facets.dataset[4].title, null, "a dataset under a twentieth of the box is not asked its title");
  // 356,061 records, of which the years hold all but 100 and the months all but 2,067.
  assert.deepEqual(got.facets.undated, { year: 100, month: 2067 });
  assert.match(got.bias, /^A count of records counts observers as much as organisms\. Of the 356,061 records in the box, 262,036 \(74%\) come from the two largest datasets .* and 288,521 \(81%\) are of the class Aves\.$/);

  const again = await G.readOccurrences(PLACE);
  assert.equal(again.kept, true);
  assert.equal(again.total, 356061);
  assert.equal(asked.length, 15, "the kept copy is not asked for again");
});

test("when GBIF does not answer, the reading says so and does not throw; an older kept copy is returned as stale", async () => {
  const working = serve;
  serve = () => {
    throw new TypeError("fetch failed");
  };
  try {
    const got = await G.readOccurrences({ latitude: -1.2921, longitude: 36.8219 });
    assert.deepEqual(got, { ok: false, blockedBy: "upstream-unreachable", reason: "unreachable" });

    // Three days on, the copy kept for Skukuza is too old to be given as today's.
    const now = Date.now;
    Date.now = () => now() + 3 * 86400000;
    try {
      const old = await G.readOccurrences(PLACE);
      assert.equal(old.ok, true);
      assert.equal(old.stale, true);
      assert.equal(old.kept, true);
      assert.equal(old.total, 356061);
    } finally {
      Date.now = now;
    }
  } finally {
    serve = working;
  }
});

test("a class that could not be read is named with its reason, and the reading is not kept", async () => {
  const working = serve;
  serve = (url) => (new URL(url).searchParams.get("classKey") === "359" ? { ok: false, status: 503 } : working(url));
  const place = { latitude: -24.5, longitude: 31.5 };
  try {
    const got = await G.readOccurrences(place);
    assert.equal(got.ok, true);
    assert.deepEqual(got.sampled.failed, [{ class_key: 359, reason: "HTTP 503" }]);
    assert.equal(got.sampled.classes, 9);
    assert.equal(got.records.length, 54);
    assert.equal(got.facets.class.find((c) => c.key === 359).read, null);
    const before = asked.length;
    const again = await G.readOccurrences(place);
    assert.equal(again.kept, false);
    assert.ok(asked.length > before, "a reading with a part missing is asked for again");
  } finally {
    serve = working;
  }
});
