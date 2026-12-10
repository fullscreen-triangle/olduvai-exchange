/**
 * Run: `node --test web/src/lib/finance/shape.test.mjs`
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  describeInput,
  exampleLot,
  fixToEvidence,
  formatBand,
  local,
  lotRequest,
  parseBand,
  parseRefusal,
  placeRequest,
  regionLabel,
  utc,
} from "./shape.js";

test("an empty upper bound is a point, and an inverted band is refused", () => {
  assert.deepEqual(parseBand("180", ""), { band: { lower: 180 } });
  assert.deepEqual(parseBand("10", "12"), { band: { lower: 10, upper: 12 } });
  assert.deepEqual(parseBand("", ""), { band: null });
  assert.match(parseBand("12", "10").error, /below/);
  assert.match(parseBand("-1", "").error, /negative/);
  assert.match(parseBand("x", "").error, /not a number/);
});

test("a band is printed as a band and never as its midpoint", () => {
  assert.equal(formatBand({ lower: 846.6666, upper: 1428 }), "846.67 – 1,428");
  assert.equal(formatBand({ lower: 180, upper: 180 }), "180");
  assert.equal(formatBand(null), "—");
  assert.equal(formatBand({ lower: null, upper: null }), "—");
});

test("IRIs read back as the names that were typed", () => {
  const base = "urn:x-olduvai:lot/lot-1/";
  assert.equal(local(`${base}party/haulier`, base), "haulier");
  assert.equal(local(`${base}step/harvest`, base), "harvest");
  assert.equal(describeInput(`place:${base}step/delivery`, base), "the place claimed for delivery");
  assert.equal(
    describeInput(`direct-cost:${base}step/harvest|urn:x-olduvai:dimension/outlay`, base),
    "the estimated outlay of harvest"
  );
});

test("a refusal splits into label, blocker and remedy, and an odd sentence is kept whole", () => {
  assert.deepEqual(parseRefusal("subfloor: corpus; needs a finer fix"), {
    label: "subfloor",
    blocker: "corpus",
    remedy: "a finer fix",
  });
  assert.equal(parseRefusal("something else").remedy, "something else");
});

test("regions are named, and the outside is said in words", () => {
  const regions = [{ iri: "urn:r/w", label: "West" }];
  assert.equal(regionLabel("urn:r/w", regions, "urn:out"), "West");
  assert.equal(regionLabel("urn:out", regions, "urn:out"), "outside every declared region");
});

test("a datetime-local value is read as UTC", () => {
  assert.equal(utc("2026-12-09T08:00"), "2026-12-09T08:00:00Z");
  assert.equal(utc("2026-12-09T08:00:00Z"), "2026-12-09T08:00:00Z");
  assert.equal(utc(""), null);
});

test("the example lot asks for the numbers it does not know, and says so on submit", () => {
  const { errors } = lotRequest(exampleLot());
  assert.ok(errors.some((e) => e.includes("delivery uses harvest")));
  assert.ok(errors.some((e) => e.includes("claim start is missing")));
});

test("a completed lot becomes the request the server reads", () => {
  const form = exampleLot({ longitude: 29.8, latitude: -19.45 });
  form.steps[1].quantityLower = "10";
  form.steps[1].quantityUpper = "12";
  form.steps[1].outlayLower = "500";
  form.steps[1].outlayUpper = "700";
  form.uses[1].quantityLower = "10";
  form.uses[1].quantityUpper = "12";
  form.places[0].start = "2026-12-09T06:00";
  form.places[0].end = "2026-12-09T12:00";
  form.evidence = [
    { step: "delivery", id: "fix-1", kind: "position", sensors: "gps", time: "2026-12-09T08:00", lon: "29.8001", lat: "-19.4501", accuracy: "10" },
  ];
  const { lot, errors } = lotRequest(form);
  assert.equal(errors, undefined);
  assert.deepEqual(lot.steps[1].quantity, { lower: 10, upper: 12 });
  assert.equal(lot.steps[1].basis, "assumed");
  assert.equal(lot.steps[0].outlay, undefined, "an empty outlay is not stated, not zero");
  assert.deepEqual(lot.places[0], {
    step: "delivery", lon: 29.8, lat: -19.45, radius: 100,
    start: "2026-12-09T06:00:00Z", end: "2026-12-09T12:00:00Z", source: "delivery note",
  });
  assert.deepEqual(lot.evidence[0].sensors, ["gps"]);
});

test("a place request files each evidence row under its claim", () => {
  const { request, errors } = placeRequest({
    claims: [{ step: "delivery", lon: "29.8", lat: "-19.45", radius: "100", start: "2026-12-09T06:00", end: "2026-12-09T12:00" }],
    evidence: [
      { step: "delivery", id: "photo-1", kind: "shadow", sensors: "camera", time: "", bearingLower: "280", bearingUpper: "290" },
      { step: "other", id: "x", kind: "position", sensors: "gps", lon: "1", lat: "1", accuracy: "5" },
    ],
    sensors: [{ sensor: "camera", depends_on: "" }],
  });
  assert.equal(errors, undefined);
  assert.equal(request.records.length, 1);
  assert.deepEqual(request.records[0].evidence, [
    { id: "photo-1", kind: "shadow", sensors: ["camera"], bearing_lower: 280, bearing_upper: 290 },
  ]);
  assert.deepEqual(request.sensors, [], "a dependency with no parent is not sent");
});

test("a fix from the log becomes an evidence row named by its channel", () => {

  const row = fixToEvidence(
    { kind: "fix", at: { latitude: -19.45, longitude: 29.8 }, sigma_m: 12, source: "third_party", taken_at: 2461383.5 },
    "delivery",
    0
  );
  assert.equal(row.sensors, "cell");
  assert.equal(row.time, "2026-12-09T00:00:00");
  assert.equal(fixToEvidence({ kind: "corridor" }, "x", 0), null);
});
