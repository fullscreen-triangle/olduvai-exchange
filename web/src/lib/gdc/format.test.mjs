/**
 * `format.js` — mostly the cases where a formatter prints something that reads as a value when
 * there was none.
 *
 * ⚠️ A container's optionals are `null`, and its timestamps are Unix *seconds*. The two ways
 * this file can be wrong are printing `NaN`/`undefined` into a table, and multiplying a
 * timestamp by the wrong power of ten — which gives a date in 1970 that still looks like a date.
 *
 * Run: `node --test web/src/lib/gdc/format.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  iso,
  clock,
  fixed,
  band,
  cellText,
  duration,
  bytes,
  short,
  sensorKind,
  family,
  systemLabel,
  colour,
  STATUS_COLOUR,
  ROLE_COLOUR,
} from "./format.js";

test("timestamps are Unix seconds, not milliseconds", () => {
  assert.equal(iso(1_700_000_000), "2023-11-14T22:13:20Z");
  assert.equal(clock(1_700_000_000), "22:13:20");
});

test("a fractional second keeps its fraction; a whole one drops the zeros", () => {
  assert.equal(iso(1_700_000_000.5), "2023-11-14T22:13:20.500Z");
});

test("a missing timestamp is a dash, not 1970", () => {
  for (const t of [null, undefined, NaN, Infinity]) {
    assert.equal(iso(t), "–");
    assert.equal(clock(t), "–");
  }
});

test("a missing number is a dash, never NaN or a thrown TypeError", () => {
  assert.equal(fixed(1.23456), "1.23");
  assert.equal(fixed(1.23456, 0), "1");
  for (const x of [null, undefined, NaN, Infinity]) assert.equal(fixed(x), "–");
});

test("a band prints both ends; an absent one is a dash", () => {
  assert.equal(band([40.131, 41.769]), "[40.1, 41.8]");
  assert.equal(band([1.75, 2.95], 2), "[1.75, 2.95]");
  assert.equal(band(null), "–");
  assert.equal(band([1]), "–");
});

test("an unknown cell is said in words, and is not the same text as an absent field", () => {
  assert.equal(cellText({ lo: 375.2, hi: 391.4 }, "m"), "375 – 391 m");
  assert.equal(cellText({ lo: 4.17, hi: 4.34 }, "m/s", 2), "4.17 – 4.34 m/s");
  const unknown = cellText({ lo: -Infinity, hi: Infinity }, "m");
  assert.equal(unknown, "not known");
  assert.notEqual(unknown, band(null));
  assert.equal(cellText(null, "m"), "not known");
});

test("durations read in the largest unit that fits", () => {
  assert.equal(duration(38), "38 s");
  assert.equal(duration(250), "4 min 10 s");
  assert.equal(duration(3720), "1 h 02 min");
  assert.equal(duration(-1), "–");
  assert.equal(duration(NaN), "–");
});

test("bytes are binary units", () => {
  assert.equal(bytes(2048), "2.0 KiB");
  assert.equal(bytes(3 * 1024 * 1024), "3.0 MiB");
  assert.equal(bytes(undefined), "–");
});

test("identifiers split where the engine joins them", () => {
  assert.equal(sensorKind("garmin-20231114T221318Z:gnss"), "gnss");
  assert.equal(family("odometer/coros-20231114T221320Z"), "odometer");
  assert.equal(family("keller"), "keller");
  assert.equal(systemLabel("gnss/garmin-20231114T221318Z"), "gnss · garmin");
  assert.equal(systemLabel("keller"), "keller");
  assert.equal(short("55a7bff704cb4f4bc2f3a8eb3ecf1a6b"), "55a7bff704cb");
});

test("identifier helpers tolerate a missing id", () => {
  assert.equal(sensorKind(undefined), "");
  assert.equal(family(null), "");
  assert.equal(systemLabel(undefined), "");
  assert.equal(short(null), "–");
});

test("two receivers of one family share a colour; an unknown family still gets one", () => {
  assert.equal(colour("gnss/garmin-1"), colour("gnss/coros-2"));
  assert.notEqual(colour("gnss/garmin-1"), colour("odometer/garmin-1"));
  assert.match(colour("never-heard-of-it/x"), /^#[0-9a-f]{6}$/);
});

test("every status and role the engine can emit has a colour", () => {
  for (const s of ["solved", "undecided", "assumed", "held"]) assert.ok(STATUS_COLOUR[s], s);
  for (const r of ["corroborating", "declined", "open"]) assert.ok(ROLE_COLOUR[r], r);
});
