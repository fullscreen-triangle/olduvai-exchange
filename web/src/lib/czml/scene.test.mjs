/**
 * The CZML of the time scene and the elements it is drawn from. No network, no globe.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { SATELLITES, elementsIn, elementsInSatnogs } from "../api/orbit.js";
import { capturePacket, documentPacket, groundPacket, historyPart, predictionPart, satellitePacket, stepsOf } from "./scene.js";

const TERRA = ["TERRA                   ", "1 25994U 99068A   26362.96643583  .00000180  00000+0  44159-4 0  9999", "2 25994  97.9204  44.5723 0005729 127.2829 352.8263 14.62737889438055"].join("\r\n");

test("elements are taken only when they are the satellite that was asked for", () => {
  const el = elementsIn(TERRA, SATELLITES.terra);
  assert.equal(el.name, "TERRA");
  assert.equal(el.line1.length, 69);
  assert.equal(el.line2.slice(2, 7), "25994");
  assert.throws(() => elementsIn(TERRA, SATELLITES.aqua), /answered for object 25994, not 27424/);
  assert.throws(() => elementsIn(TERRA.replace("TERRA", "DEBRIS"), SATELLITES.terra), /names object 25994 "DEBRIS", not TERRA/);
  assert.throws(() => elementsIn("No GP data found", SATELLITES.terra), /without an element set/);
  assert.throws(() => elementsIn("TERRA\nx\ny", SATELLITES.terra), /not two element lines/);
  // The database's own shape: a list, the name behind a leading zero, and where it had them from.
  const db = [{ tle0: "0 TERRA", tle1: el.line1, tle2: el.line2, tle_source: "Space-Track.org", norad_cat_id: 25994 }];
  assert.deepEqual(elementsInSatnogs(db, SATELLITES.terra), { name: "TERRA", line1: el.line1, line2: el.line2, origin: "Space-Track.org" });
  assert.throws(() => elementsInSatnogs([], SATELLITES.terra), /without an element set/);
  assert.throws(() => elementsInSatnogs(db, SATELLITES.aqua), /not 27424/);
  for (const [id, s] of Object.entries(SATELLITES)) assert.ok(Number.isInteger(s.norad) && s.name === s.name.toUpperCase() && s.label, id);
});

const from = Date.parse("2026-12-28T00:00:00Z");
const to = Date.parse("2026-12-29T12:00:00Z");
const track = {
  id: "sentinel-2c",
  label: "Sentinel-2C",
  fresh: true,
  elements: { fetched_at: "2026-12-29T06:00:00.000Z" },
  samples: [
    [from / 1000, -20, 30, 786.1, 5],
    [from / 1000 + 60, -23.5, 30.5, 786.3, 40],
    [from / 1000 + 120, -27, 31, 786.6, 12],
  ],
};
const rows = [
  { time: "2026-12-23T08:07:03.229Z", actual: 0.344, predicted: 0.35, low: 0.28, high: 0.42 },
  { time: "2026-12-28T08:07:02.759Z", actual: 0.363, predicted: 0.36 },
];

test("the document's clock runs over the scene and starts at now, held inside it", () => {
  const d = documentPacket({ name: "x", from, to, now: Date.parse("2026-12-29T07:00:00Z") });
  assert.equal(d.id, "document");
  assert.equal(d.version, "1.0");
  assert.equal(d.clock.interval, "2026-12-28T00:00:00.000Z/2026-12-29T12:00:00.000Z");
  assert.equal(d.clock.currentTime, "2026-12-29T07:00:00.000Z");
  assert.equal(documentPacket({ name: "x", from, to, now: to + 9e6 }).clock.currentTime, "2026-12-29T12:00:00.000Z");
});

test("a satellite is its samples: seconds from the first, then longitude, latitude and metres", () => {
  const p = satellitePacket(track);
  assert.equal(p.id, "sentinel-2c");
  assert.equal(p.position.epoch, "2026-12-28T00:00:00.000Z");
  assert.deepEqual(p.position.cartographicDegrees, [0, 30, -20, 786100, 60, 30.5, -23.5, 786300, 120, 31, -27, 786600]);
  assert.equal(p.availability, "2026-12-28T00:00:00.000Z/2026-12-28T00:02:00.000Z");
  assert.match(p.description, /propagated by the exchange's engine from elements fetched 2026-12-29T06:00Z$/);
  assert.match(satellitePacket({ ...track, fresh: false }).description, /older than their useful age$/);
});

test("a reading holds from its capture to the next as a step, and a missing value leaves the last standing", () => {
  const read = stepsOf(rows, (r) => r.actual, to);
  assert.deepEqual(read, [
    { interval: "2026-12-23T08:07:03.229Z/2026-12-28T08:07:02.759Z", number: 0.344 },
    { interval: "2026-12-28T08:07:02.759Z/2026-12-29T12:00:00.000Z", number: 0.363 },
  ]);
  const low = stepsOf(rows, (r) => r.low, to);
  assert.equal(low.length, 1, "the second capture had no band; the first one's is not stretched to cover it as a new value");
  assert.equal(low[0].interval, "2026-12-23T08:07:03.229Z/2026-12-29T12:00:00.000Z");
  const g = groundPacket({ bounds: { west: 31.479, south: -25.037, east: 31.515, north: -25.002 }, rows, end: to });
  assert.deepEqual(g.rectangle.coordinates.wsenDegrees, [31.479, -25.037, 31.515, -25.002]);
  assert.equal(g.properties.read.length, 2);
  assert.equal(g.properties.predicted[1].number, 0.36);
});

test("a capture's line is shown for a minute either side of its instant and at no other time", () => {
  const c = capturePacket("captures-sentinel-2c", "sentinel-2c", ["2026-12-28T08:07:02.759Z"]);
  assert.deepEqual(c.polyline.positions.references, ["sentinel-2c#position", "place#position"]);
  assert.equal(c.polyline.show[0].boolean, false);
  assert.deepEqual(c.polyline.show[1], { interval: "2026-12-28T08:06:02.759Z/2026-12-28T08:08:02.759Z", boolean: true });
});

test("the history part holds the place, the ground and the tracks; the prediction part adds to the same ground", () => {
  const place = { latitude: -25.0197, longitude: 31.4969 };
  const history = historyPart({
    name: "Skukuza",
    place,
    placeName: "Skukuza",
    bounds: { west: 31.479, south: -25.037, east: 31.515, north: -25.002 },
    from,
    to,
    now: to - 3600000,
    tracks: [track],
    rows,
    captures: [{ time: rows[1].time, platform: "sentinel-2c" }, { time: rows[0].time, platform: "sentinel-2b" }],
  });
  assert.deepEqual(history.map((p) => p.id), ["document", "place", "ground", "sentinel-2c", "captures-sentinel-2c"], "a capture by a satellite with no track draws no line");
  assert.deepEqual(history[1].position.cartographicDegrees, [31.4969, -25.0197, 0]);
  assert.equal(new Set(history.map((p) => p.id)).size, history.length, "ids are unique within a part");

  const next = { time: "2027-01-02T08:07:03.229Z", platform: "sentinel-2b", window: { predicted: 0.398, low: 0.318, high: 0.439 } };
  const ahead = predictionPart({ issued: to - 3600000, next, to, hasTrack: true });
  assert.equal(ahead.length, 1, "the capture is due after the scene's clock ends: its line is not drawn");
  assert.equal(ahead[0].id, "ground", "it adds to the ground the history part made");
  assert.deepEqual(ahead[0].properties.next_predicted, [{ interval: "2026-12-29T11:00:00.000Z/2027-01-02T08:07:03.229Z", number: 0.398 }]);
  assert.equal(ahead[0].properties.next_due[0].string, next.time);
  assert.equal(ahead[0].properties.next_low[0].number, 0.318);

  const soon = { ...next, time: "2026-12-29T11:30:00.000Z" };
  assert.deepEqual(predictionPart({ issued: to - 3600000, next: soon, to, hasTrack: true }).map((p) => p.id), ["ground", "next-sentinel-2b"]);
  assert.deepEqual(predictionPart({ issued: to, next: soon, to, hasTrack: true }), [], "a prediction issued after its capture was due is not one");
  assert.deepEqual(predictionPart({ issued: from, next: null, to }), []);
  assert.deepEqual(predictionPart({ issued: from, next: { ...next, window: null }, to }), []);
  // Every packet is plain data a globe can be handed.
  assert.doesNotThrow(() => JSON.parse(JSON.stringify([...history, ...ahead])));
});
