/**
 * The object on the ground and the satellites over it, as CZML in parts. No network, no globe.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { distance, pathLength } from "../regions/helicopter/geodesy.js";
import {
  GROUND_ID,
  MAX_POSITIONS,
  alongLine,
  boxAround,
  inViewProperty,
  linkId,
  linkPacket,
  packetsForPart,
  parseGpx,
  partAt,
  partsNeeded,
  partsOf,
  pathPacket,
  positionAt,
  regionPacket,
  ringOf,
  sceneOf,
  seenFrom,
  visibility,
  windowOf,
} from "./ground.js";

const PLACE = { latitude: -25.0197, longitude: 31.4969 };

const GPX = `<?xml version="1.0"?>
<gpx version="1.1" creator="a test">
  <wpt lat="-25.1" lon="31.4"><name>a gate, marked and not travelled</name></wpt>
  <trk><name>morning</name><trkseg>
    <trkpt lat="-25.0200" lon="31.4900"><ele>281.5</ele><time>2026-12-30T06:00:00Z</time></trkpt>
    <trkpt lon="31.5000" lat="-25.0100"><time>2026-12-30T06:10:00+02:00</time></trkpt>
    <trkpt lat="-25.0150" lon="31.4950"><ele>290</ele></trkpt>
    <trkpt lat="-25.0160" lon="31.4960"/>
    <trkpt lat="-25.0170" lon="31.4970"><time>not a time</time></trkpt>
    <trkpt lat="95" lon="31.4970"><time>2026-12-30T06:01:00Z</time></trkpt>
    <trkpt lat='-25.0210' lon='31.4910'><ele>283</ele><time>2026-12-30T06:05:00</time></trkpt>
    <trkpt lat="-25.0211" lon="31.4911"><time>2026-12-30T06:05:00Z</time></trkpt>
  </trkseg></trk>
</gpx>`;

test("a GPX file gives its timed track points in order; points with no instant are left out and counted", () => {
  const got = parseGpx(GPX);
  assert.deepEqual(got.points, [
    { time: "2026-12-30T04:10:00.000Z", latitude: -25.01, longitude: 31.5, elevation_m: null },
    { time: "2026-12-30T06:00:00.000Z", latitude: -25.02, longitude: 31.49, elevation_m: 281.5 },
    { time: "2026-12-30T06:05:00.000Z", latitude: -25.021, longitude: 31.491, elevation_m: 283 },
  ]);
  assert.equal(got.dropped, 3, "no time, a point closed without one, and a time that cannot be read");
  assert.equal(got.unplaced, 1, "a latitude of 95 is nowhere on the Earth");
  assert.equal(got.repeated, 1, "a second point at an instant already taken");
  assert.equal(got.points[0].elevation_m, null, "a height that was not written is not zero");
  assert.deepEqual(parseGpx(""), { points: [], dropped: 0, unplaced: 0, repeated: 0 });
  assert.deepEqual(parseGpx(null).points, []);
  assert.deepEqual(parseGpx("<gpx><wpt lat='1' lon='2'><time>2026-01-01T00:00:00Z</time></wpt></gpx>").points, [], "a waypoint is not where something was");
});

test("an object moved along a line covers its length at the stated speed and passes each vertex at its own instant", () => {
  const line = [
    [31.48, -25.03],
    [31.51, -25.03],
    [31.51, -25.0],
  ];
  const length = pathLength(line);
  const start = "2026-12-31T06:00:00Z";
  const points = alongLine(line, { start, speed_kmh: 40, step_s: 60 });
  const seconds = (Date.parse(points[points.length - 1].time) - Date.parse(start)) / 1000;
  assert.ok(Math.abs(seconds - length / (40 / 3.6)) < 0.002, "the whole line takes its length over the speed");
  assert.equal(points[0].time, "2026-12-31T06:00:00.000Z");
  assert.deepEqual([points[0].longitude, points[0].latitude], line[0]);
  assert.deepEqual([points[points.length - 1].longitude, points[points.length - 1].latitude], line[2]);
  assert.ok(points.some((p) => p.longitude === line[1][0] && p.latitude === line[1][1]), "the corner is a position of its own");
  assert.ok(points.every((p) => p.elevation_m === null), "no height is stated");
  // Between any two positions the object went at the speed: every stretch lies on one side of a corner.
  for (let i = 1; i < points.length; i += 1) {
    const dt = (Date.parse(points[i].time) - Date.parse(points[i - 1].time)) / 1000;
    const d = distance([points[i - 1].longitude, points[i - 1].latitude], [points[i].longitude, points[i].latitude]);
    assert.ok(dt > 0, "instants are in order and distinct");
    assert.ok(Math.abs(d / dt - 40 / 3.6) < 0.02 || dt < 0.01, `${(d / dt).toFixed(3)} m/s between positions ${i - 1} and ${i}`);
  }
  const travelled = points.slice(1).reduce((s, p, i) => s + distance([points[i].longitude, points[i].latitude], [p.longitude, p.latitude]), 0);
  assert.ok(Math.abs(travelled - length) < 0.01, "the positions add up to the line's length");

  assert.deepEqual(alongLine([[31.48, -25.03]], { start }), [], "one vertex is not a line");
  assert.deepEqual(alongLine(line, { start, speed_kmh: 0 }), []);
});

test("with an end given the object keeps going: round a closed line, there and back along an open one", () => {
  const start = "2026-12-31T00:00:00Z";
  const until = "2026-12-31T02:00:00Z";
  const ring = ringOf(boxAround(PLACE, 3600));
  assert.ok(Math.abs(pathLength(ring) - 14400) < 30, "the edge of a 3.6 km box is about 14.4 km");
  const round = alongLine(ring, { start, speed_kmh: 40, step_s: 15, until });
  assert.equal(round[0].time, "2026-12-31T00:00:00.000Z");
  assert.equal(round[round.length - 1].time, "2026-12-31T02:00:00.000Z");
  const b = boxAround(PLACE, 3600);
  assert.ok(round.every((p) => p.longitude >= b.west - 1e-5 && p.longitude <= b.east + 1e-5 && p.latitude >= b.south - 1e-5 && p.latitude <= b.north + 1e-5), "it stays on the edge: within a metre of the box, the bow of a shortest path along a parallel");
  // One lap later it is where it started.
  const lap = pathLength(ring) / (40 / 3.6);
  const again = positionAt(round, Date.parse(start) / 1000 + lap);
  assert.ok(distance([again.longitude, again.latitude], ring[0]) < 1);

  const open = [
    [31.48, -25.03],
    [31.5, -25.03],
  ];
  const once = pathLength(open) / (40 / 3.6);
  const back = alongLine(open, { start, speed_kmh: 40, step_s: 15, until });
  const far = positionAt(back, Date.parse(start) / 1000 + once);
  const home = positionAt(back, Date.parse(start) / 1000 + 2 * once);
  assert.ok(distance([far.longitude, far.latitude], open[1]) < 1, "after one length it is at the far end");
  assert.ok(distance([home.longitude, home.latitude], open[0]) < 1, "after two it is back where it began");

  const tiny = [
    [31.48, -25.03],
    [31.4801, -25.03],
  ];
  assert.throws(() => alongLine(tiny, { start, speed_kmh: 40, step_s: 15, until: "2027-01-01T00:00:00Z" }), new RegExp(`no more than ${MAX_POSITIONS} are made`));
});

test("the object is where its two nearest positions put it, and nowhere outside its own time", () => {
  const points = [
    { time: "2026-12-31T06:00:00.000Z", latitude: -25, longitude: 31, elevation_m: 100 },
    { time: "2026-12-31T06:10:00.000Z", latitude: -25.1, longitude: 31.2, elevation_m: 300 },
    { time: "2026-12-31T06:20:00.000Z", latitude: -25.1, longitude: 31.4, elevation_m: null },
  ];
  const t = Date.parse(points[0].time) / 1000;
  const at = positionAt(points, t + 150);
  assert.ok(Math.abs(at.latitude - -25.025) < 1e-9 && Math.abs(at.longitude - 31.05) < 1e-9);
  assert.equal(at.elevation_m, 150);
  assert.equal(positionAt(points, t + 900).elevation_m, null, "a height between one that was read and one that was not is not known");
  assert.equal(positionAt(points, t - 1), null);
  assert.equal(positionAt(points, t + 1201), null);
  assert.deepEqual(positionAt(points, t + 1200), { latitude: -25.1, longitude: 31.4, elevation_m: null });
});

test("a satellite is looked at from where the object is at that instant", () => {
  const t = Date.parse("2026-12-31T06:00:00Z") / 1000;
  const points = [
    { time: "2026-12-31T06:00:00.000Z", latitude: -25, longitude: 31, elevation_m: null },
    { time: "2026-12-31T06:02:00.000Z", latitude: -25, longitude: 33, elevation_m: null },
  ];
  const track = { id: "terra", samples: [[t, -25, 31, 705, 90], [t + 120, -25, 33, 705, 4], [t + 180, -25, 34, 705, 1]] };
  const seen = seenFrom(points, track);
  assert.deepEqual(seen[0], [t, 90, 705], "straight overhead of where the object is, at its height");
  assert.deepEqual(seen[1], [t + 120, 90, 705], "still overhead two degrees on: the object moved with it. From the first position it would be low in the sky");
  assert.deepEqual(seen[2], [t + 180, null, null], "after the object's last position nothing is seen from it");
});

test("a satellite is up between the instants its elevation crosses the horizon, found between two samples", () => {
  const t = Date.parse("2026-12-31T06:00:00Z") / 1000;
  const samples = [[t, -10], [t + 60, 10], [t + 120, 10], [t + 180, -30], [t + 240, -40]];
  assert.deepEqual(visibility(samples), [{ start: "2026-12-31T06:00:30.000Z", stop: "2026-12-31T06:02:15.000Z" }]);
  assert.deepEqual(visibility(samples, 5), [{ start: "2026-12-31T06:00:45.000Z", stop: "2026-12-31T06:02:07.500Z" }], "a higher bar is crossed later and left sooner");
  assert.deepEqual(visibility([[t, 20], [t + 60, 30]]), [{ start: "2026-12-31T06:00:00.000Z", stop: "2026-12-31T06:01:00.000Z" }], "up at both ends: nothing is said beyond the samples");
  assert.deepEqual(visibility([[t, -20], [t + 60, -30]]), []);
  assert.deepEqual(visibility([[t, 20], [t + 60, 30], [t + 120, null], [t + 180, 40], [t + 240, 50]]), [
    { start: "2026-12-31T06:00:00.000Z", stop: "2026-12-31T06:01:00.000Z" },
    { start: "2026-12-31T06:03:00.000Z", stop: "2026-12-31T06:04:00.000Z" },
  ], "a sample with no elevation is not joined across");
  assert.deepEqual(visibility([]), []);
});

test("a line between two things is shown only in its intervals", () => {
  const intervals = [{ start: "2026-12-31T06:00:30.000Z", stop: "2026-12-31T06:02:15.000Z" }];
  const link = linkPacket({ id: linkId("terra"), from: "terra", to: GROUND_ID, intervals, color: [76, 154, 106] });
  assert.equal(link.id, "link-terra");
  assert.deepEqual(link.polyline.positions.references, ["terra#position", "ground-object#position"]);
  assert.equal(link.polyline.arcType, "NONE", "a straight line through space, not along the ground");
  assert.deepEqual(link.polyline.show, [
    { interval: "0000-01-01T00:00:00Z/9999-12-31T00:00:00Z", boolean: false },
    { interval: "2026-12-31T06:00:30.000Z/2026-12-31T06:02:15.000Z", boolean: true },
  ]);
  // Whether it is shown at an instant: the last interval that holds the instant decides, as a globe reads them.
  const shownAt = (iso) => link.polyline.show.filter((s) => {
    const [a, b] = s.interval.split("/").map((x) => Date.parse(x.replace(/^0000/, "0001")));
    return Date.parse(iso) >= a && Date.parse(iso) < b;
  }).pop().boolean;
  assert.equal(shownAt("2026-12-31T06:00:29Z"), false);
  assert.equal(shownAt("2026-12-31T06:01:00Z"), true);
  assert.equal(shownAt("2026-12-31T06:02:16Z"), false);
  const over = { from: "2026-12-31T00:00:00Z", to: "2027-01-01T00:00:00Z" };
  assert.deepEqual(linkPacket({ id: "l", from: "a", to: "b", intervals: [], over }).polyline.show, [{ interval: "2026-12-31T00:00:00.000Z/2027-01-01T00:00:00.000Z", boolean: false }]);
  assert.deepEqual(linkPacket({ id: "l", from: "a", to: "b", intervals, over: null }).polyline.show, [{ interval: "2026-12-31T06:00:30.000Z/2026-12-31T06:02:15.000Z", boolean: true }], "a later part adds its intervals and hides nothing");
});

test("the object's properties: a count that steps where satellites rise and set, and a distance with one value a sample", () => {
  const t = Date.parse("2026-12-31T06:00:00Z") / 1000;
  const tracks = [
    { id: "terra", label: "Terra", samples: [[t, -10, 3000], [t + 60, 10, 2000], [t + 120, 10, 2100], [t + 180, -30, 3500]] },
    { id: "aqua", label: "Aqua", samples: [[t, -50, 9000], [t + 60, -20, 2500], [t + 120, 20, 1500], [t + 180, 40, 900]] },
  ];
  const p = inViewProperty(tracks);
  assert.deepEqual(p.satellites_in_view, [
    { interval: "2026-12-31T06:00:00.000Z/2026-12-31T06:00:30.000Z", number: 0 },
    { interval: "2026-12-31T06:00:30.000Z/2026-12-31T06:01:30.000Z", number: 1 },
    { interval: "2026-12-31T06:01:30.000Z/2026-12-31T06:02:15.000Z", number: 2 },
    { interval: "2026-12-31T06:02:15.000Z/2026-12-31T06:03:00.000Z", number: 1 },
  ]);
  assert.deepEqual(p.in_view.map((s) => s.string), ["", "Terra", "Terra, Aqua", "Aqua"]);
  assert.deepEqual(p.in_view.map((s) => s.interval), p.satellites_in_view.map((s) => s.interval));
  // The count changes exactly where each satellite's own intervals begin and end.
  const edges = new Set(p.satellites_in_view.flatMap((s) => s.interval.split("/")));
  for (const tr of tracks) for (const i of visibility(tr.samples)) assert.ok(edges.has(i.start) && edges.has(i.stop));

  assert.equal(p.nearest_km.epoch, "2026-12-31T06:00:00.000Z");
  assert.deepEqual(p.nearest_km.number, [0, 3000, 60, 2000, 120, 1500, 180, 900], "seconds then kilometres, one pair for each sampled instant");
  assert.equal(p.nearest_km.number.length / 2, tracks[0].samples.length);
  assert.deepEqual(p.nearest, [
    { interval: "2026-12-31T06:00:00.000Z/2026-12-31T06:02:00.000Z", string: "Terra" },
    { interval: "2026-12-31T06:02:00.000Z/2026-12-31T06:03:00.000Z", string: "Aqua" },
  ]);

  // Where the object has no position there is no count, which is not a count of zero.
  const part = inViewProperty([{ id: "terra", label: "Terra", samples: [[t, null, null], [t + 60, 10, 2000], [t + 120, 12, 2100], [t + 180, null, null]] }]);
  assert.deepEqual(part.satellites_in_view, [{ interval: "2026-12-31T06:01:00.000Z/2026-12-31T06:02:00.000Z", number: 1 }]);
  assert.deepEqual(part.nearest_km.number, [0, 2000, 60, 2100]);
  const none = inViewProperty([{ id: "terra", label: "Terra", samples: [[t, 10], [t + 60, 12]] }]);
  assert.equal(none.nearest_km, null, "no distance was given, so none is made");
  assert.deepEqual(none.nearest, []);
  assert.deepEqual(inViewProperty([]), { satellites_in_view: [], in_view: [], nearest_km: null, nearest: [] });
});

test("the object's packet: sampled positions as seconds, longitude, latitude and height, with a point, a label and a path", () => {
  const points = [
    { time: "2026-12-31T06:00:00.000Z", latitude: -25.02, longitude: 31.49, elevation_m: 281.5 },
    { time: "2026-12-31T06:00:15.000Z", latitude: -25.021, longitude: 31.491, elevation_m: null },
    { time: "2026-12-31T06:01:00.500Z", latitude: -25.022, longitude: 31.492, elevation_m: null },
  ];
  const p = pathPacket({ name: "A vehicle", points, lead_s: 60, trail_s: 600 });
  assert.equal(p.id, GROUND_ID);
  assert.equal(p.availability, "2026-12-31T06:00:00.000Z/2026-12-31T06:01:00.500Z");
  assert.equal(p.position.epoch, "2026-12-31T06:00:00.000Z");
  assert.deepEqual(p.position.cartographicDegrees, [0, 31.49, -25.02, 0, 15, 31.491, -25.021, 0, 60.5, 31.492, -25.022, 0]);
  assert.equal(p.position.interpolationAlgorithm, "LINEAR");
  assert.equal(p.label.text, "A vehicle");
  assert.ok(p.point.pixelSize > 0);
  assert.deepEqual([p.path.leadTime, p.path.trailTime], [60, 600]);
  assert.deepEqual(pathPacket({ id: "van", name: "v", points, color: [1, 2, 3] }).point.color, { rgba: [1, 2, 3, 255] });
});

test("a drawn region is a point, a line or an outline, with its label and its colour", () => {
  const props = { label: "north field", colour: "#4fd1c5" };
  const point = regionPacket({ type: "Feature", id: "r-1", geometry: { type: "Point", coordinates: [31.5, -25] }, properties: props });
  assert.equal(point.id, "region-r-1");
  assert.deepEqual(point.position.cartographicDegrees, [31.5, -25, 0]);
  assert.equal(point.label.text, "north field");
  assert.deepEqual(point.point.color, { rgba: [79, 209, 197, 255] });

  const line = regionPacket({ type: "Feature", id: "r-2", geometry: { type: "LineString", coordinates: [[31.5, -25], [31.6, -25.1]] }, properties: { label: "the road", colour: "#fff" } });
  assert.deepEqual(line.polyline.positions.cartographicDegrees, [31.5, -25, 0, 31.6, -25.1, 0]);
  assert.deepEqual(line.polyline.material.solidColor.color.rgba.slice(0, 3), [255, 255, 255]);
  assert.equal(line.label.text, "the road");

  const ring = [[31, -25], [32, -25], [32, -24], [31, -24], [31, -25]];
  const hole = [[31.4, -24.6], [31.6, -24.6], [31.6, -24.4], [31.4, -24.6]];
  const polygon = regionPacket({ type: "Feature", id: "r-3", geometry: { type: "Polygon", coordinates: [ring, hole] }, properties: { label: "the farm", colour: "teal" } });
  assert.deepEqual(polygon.polygon.positions.cartographicDegrees, [31, -25, 0, 32, -25, 0, 32, -24, 0, 31, -24, 0], "the closing vertex is not repeated");
  assert.deepEqual(polygon.polygon.holes.cartographicDegrees, [[31.4, -24.6, 0, 31.6, -24.6, 0, 31.6, -24.4, 0]]);
  assert.deepEqual(polygon.position.cartographicDegrees, [31.5, -24.5, 0]);
  assert.deepEqual(polygon.polygon.outlineColor.rgba.slice(0, 3), [242, 193, 78], "a colour that is not written as hex is not guessed at");
  assert.equal(regionPacket({ type: "Feature", id: "r-4", geometry: { type: "Polygon", coordinates: [ring] }, properties: props }).polygon.holes, undefined);
  assert.equal(regionPacket({ type: "Feature", id: "r-5", geometry: { type: "MultiPolygon", coordinates: [[ring]] }, properties: props }).polygon.positions.cartographicDegrees.length, 12);

  assert.equal(regionPacket({ type: "Feature", id: "r-6", geometry: { type: "MultiPoint", coordinates: [[31, -25]] }, properties: props }), null);
  assert.equal(regionPacket({ type: "Feature", id: "r-7", geometry: null, properties: props }), null);
});

test("the clock is today's unless a recording falls outside it; then it is the recording's own, two days at most", () => {
  const now = Date.parse("2026-12-31T12:00:30Z");
  assert.deepEqual(windowOf({ now }), { from: "2026-12-31T06:00:00.000Z", to: "2027-01-01T06:01:00.000Z", own: false, cut: false });
  const at = (a, b) => [{ time: a }, { time: b }];
  assert.equal(windowOf({ now, points: at("2026-12-31T08:00:00.000Z", "2026-12-31T09:00:00.000Z") }).own, false, "a recording from this morning is shown on today's clock");
  assert.deepEqual(windowOf({ now, points: at("2026-11-02T08:00:20.000Z", "2026-11-02T09:30:00.000Z") }), { from: "2026-11-02T07:55:00.000Z", to: "2026-11-02T09:35:00.000Z", own: true, cut: false });
  const long = windowOf({ now, points: at("2026-11-02T08:00:00.000Z", "2026-11-09T08:00:00.000Z") });
  assert.deepEqual(long, { from: "2026-11-02T07:55:00.000Z", to: "2026-11-04T07:55:00.000Z", own: true, cut: true });
  assert.equal(Date.parse(long.to) - Date.parse(long.from), 2 * 86400000);
});

test("the parts cover the clock with no gap and no overlap, and an instant is in exactly one", () => {
  const from = "2026-12-31T06:00:00Z";
  const to = "2027-01-01T06:00:00Z";
  const parts = partsOf({ from, to, hours: 6 });
  assert.equal(parts.length, 4);
  assert.equal(parts[0].from, "2026-12-31T06:00:00.000Z");
  assert.equal(parts[3].to, "2027-01-01T06:00:00.000Z");
  for (let i = 1; i < parts.length; i += 1) assert.equal(parts[i].from, parts[i - 1].to, "each begins where the one before ends");
  assert.deepEqual(parts.map((p) => p.index), [0, 1, 2, 3]);
  const uneven = partsOf({ from, to: "2026-12-31T20:30:00Z", hours: 6 });
  assert.deepEqual(uneven.map((p) => (Date.parse(p.to) - Date.parse(p.from)) / 3600000), [6, 6, 2.5], "the last is as long as what is left");
  assert.deepEqual(partsOf({ from: to, to: from }), []);

  assert.equal(partAt(parts, "2026-12-31T06:00:00Z"), 0);
  assert.equal(partAt(parts, "2026-12-31T11:59:59.999Z"), 0);
  assert.equal(partAt(parts, "2026-12-31T12:00:00Z"), 1, "an instant on a boundary is in the part that begins there");
  assert.equal(partAt(parts, to), 3, "the clock's last instant is in the last part");
  assert.equal(partAt(parts, "2026-12-31T05:59:59Z"), -1);
  assert.equal(partAt(parts, "2027-01-01T06:00:01Z"), -1);
});

test("parts are handed over without leaving a hole between them", () => {
  assert.deepEqual(partsNeeded([], 1), [1], "the first part needed is handed over alone");
  assert.deepEqual(partsNeeded([1], 2), [2]);
  assert.deepEqual(partsNeeded([1], 3), [2, 3], "moving the clock two parts on also brings the part between");
  assert.deepEqual(partsNeeded([2, 3], 0), [0, 1]);
  assert.deepEqual(partsNeeded([1, 2], 2), [], "a part already handed over is not handed over again");
  assert.deepEqual(partsNeeded([1], -1), [], "an instant outside the clock needs nothing");
});

// A scene small enough to check by hand: two hours, a sample a minute, two satellites.
const FROM = Date.parse("2026-12-31T06:00:00Z");
const TO = Date.parse("2026-12-31T08:00:00Z");
const trackOf = (id, label, phase) => ({
  id,
  label,
  fresh: true,
  elements: { fetched_at: "2026-12-31T05:00:00.000Z" },
  samples: Array.from({ length: 121 }, (_, i) => {
    // Crossing the place's latitude from south to north twice in the two hours; made up, not an orbit.
    const along = ((i + phase) % 60) / 60;
    return [FROM / 1000 + i * 60, -25.0197 - 60 + 120 * along, 31.4969 + (i % 60 < 30 ? 2 : -2), 705, 0];
  }),
});
const TRACKS = [trackOf("terra", "Terra", 0), trackOf("aqua", "Aqua", 20)];
const RING = ringOf(boxAround(PLACE, 3600));
const POINTS = alongLine(RING, { start: FROM, speed_kmh: 40, step_s: 15, until: TO });
const REGIONS = [
  { type: "Feature", id: "r-1", geometry: { type: "LineString", coordinates: [[31.48, -25.03], [31.51, -25.0]] }, properties: { label: "the road", colour: "#4fd1c5" } },
  { type: "Feature", id: "r-2", geometry: { type: "GeometryCollection", geometries: [] }, properties: { label: "not drawn" } },
];
const SCENE = sceneOf({ name: "Skukuza: orbits and ground", place: PLACE, placeName: "Skukuza", bounds: boxAround(PLACE, 3600), from: FROM, to: TO, now: FROM + 45 * 60000, tracks: TRACKS, regions: REGIONS, object: { name: "A stated object", points: POINTS }, hours: 0.5 });

test("the head names everything in the scene and carries no samples", () => {
  assert.deepEqual(SCENE.head.map((p) => p.id), ["document", "place", "ground", "region-r-1", "terra", "aqua", GROUND_ID, "link-terra", "link-aqua"]);
  assert.equal(new Set(SCENE.head.map((p) => p.id)).size, SCENE.head.length);
  assert.equal(SCENE.regions_left_out, 1);
  assert.equal(SCENE.head[0].clock.interval, "2026-12-31T06:00:00.000Z/2026-12-31T08:00:00.000Z");
  assert.equal(SCENE.opens, "2026-12-31T06:45:00.000Z");
  assert.equal(SCENE.head[2].properties, undefined, "the ground window carries no readings here");
  assert.ok(SCENE.head[2].rectangle.coordinates.wsenDegrees.every(Number.isFinite));
  for (const id of ["terra", "aqua", GROUND_ID]) {
    const p = SCENE.head.find((x) => x.id === id);
    assert.equal(p.position, undefined, `${id}: the parts bring the samples`);
    assert.equal(p.availability, "2026-12-31T06:00:00.000Z/2026-12-31T08:00:00.000Z", `${id}: its whole time is said once, here`);
    assert.ok(p.label.text && p.point && p.path && p.viewFrom.cartesian.length === 3);
  }
  for (const id of ["link-terra", "link-aqua"]) {
    assert.deepEqual(SCENE.head.find((x) => x.id === id).polyline.show, [{ interval: "2026-12-31T06:00:00.000Z/2026-12-31T08:00:00.000Z", boolean: false }], "hidden over the whole clock, once");
  }
  assert.ok(SCENE.visible.terra.length > 0 && SCENE.visible.aqua.length > 0, "the made-up tracks do pass over");
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(SCENE.head)));
  assert.throws(() => sceneOf({ ...SCENE, place: PLACE, placeName: "x", bounds: boxAround(PLACE, 3600), now: FROM, regions: [], object: { name: "x", points: POINTS.slice(0, 1) } }), /at least two positions/);
});

test("each part carries only its own range, for ids the head named, and together the parts carry everything once", () => {
  assert.equal(SCENE.parts.length, 4);
  const headIds = new Set(SCENE.head.map((p) => p.id));
  const all = SCENE.parts.map((part) => packetsForPart(part, SCENE));
  const timesOf = (position) => {
    const epoch = Date.parse(position.epoch);
    const out = [];
    for (let i = 0; i < position.cartographicDegrees.length; i += 4) out.push(epoch + Math.round(position.cartographicDegrees[i] * 1000));
    return out;
  };
  all.forEach((packets, k) => {
    const a = Date.parse(SCENE.parts[k].from);
    const b = Date.parse(SCENE.parts[k].to);
    assert.deepEqual(packets[0], { id: "document", version: "1.0" }, "a part can be handed to a globe as a document");
    assert.equal(new Set(packets.map((p) => p.id)).size, packets.length);
    for (const p of packets) {
      assert.ok(headIds.has(p.id), `${p.id} was named by the head`);
      assert.equal(p.availability, undefined, "a part does not say an object's time again: that would replace it");
      assert.equal(p.name, undefined);
      if (p.position) {
        const times = timesOf(p.position);
        const inside = times.filter((t) => t >= a && t <= b);
        assert.ok(inside.length > 0);
        assert.ok(times.length - inside.length <= 2, "at most the one sample beyond each end");
        assert.ok(times.every((t, i) => i === 0 || t > times[i - 1]));
      }
      for (const steps of [p.polyline?.show, p.properties?.satellites_in_view, p.properties?.in_view, p.properties?.nearest].filter(Boolean)) {
        for (const s of steps) {
          const [x, y] = s.interval.split("/").map((t) => Date.parse(t));
          assert.ok(x >= a && y <= b && y > x, "a held value is cut to the part's range");
        }
      }
      if (p.polyline) assert.ok(p.polyline.show.every((s) => s.boolean === true), "a part adds the intervals a line is shown in, and hides nothing");
    }
  });

  // Every sample of the whole scene is in some part, and the object's count covers its whole time with no gap.
  for (const t of TRACKS) {
    const got = new Set(all.flatMap((packets) => packets.filter((p) => p.id === t.id).flatMap((p) => timesOf(p.position))));
    assert.deepEqual([...got].sort((x, y) => x - y), t.samples.map((s) => s[0] * 1000));
  }
  const objectTimes = new Set(all.flatMap((packets) => packets.filter((p) => p.id === GROUND_ID).flatMap((p) => timesOf(p.position))));
  assert.equal(objectTimes.size, POINTS.length);
  const counts = all.flatMap((packets) => packets.filter((p) => p.id === GROUND_ID).flatMap((p) => p.properties.satellites_in_view));
  assert.equal(counts[0].interval.split("/")[0], "2026-12-31T06:00:00.000Z");
  assert.equal(counts[counts.length - 1].interval.split("/")[1], "2026-12-31T08:00:00.000Z");
  for (let i = 1; i < counts.length; i += 1) assert.equal(counts[i].interval.split("/")[0], counts[i - 1].interval.split("/")[1]);
  // The distance: one value for each of the satellites' sampled instants, across the parts, none twice but the shared ends.
  const km = new Map();
  for (const packets of all) {
    for (const p of packets.filter((x) => x.id === GROUND_ID && x.properties.nearest_km)) {
      const epoch = Date.parse(p.properties.nearest_km.epoch);
      for (let i = 0; i < p.properties.nearest_km.number.length; i += 2) km.set(epoch + p.properties.nearest_km.number[i] * 1000, p.properties.nearest_km.number[i + 1]);
    }
  }
  assert.equal(km.size, TRACKS[0].samples.length);
  // The lines shown across the parts are the satellites' intervals above the object's horizon, no more and no less.
  for (const t of TRACKS) {
    const shown = all.flatMap((packets) => packets.filter((p) => p.id === linkId(t.id)).flatMap((p) => p.polyline.show));
    const total = shown.reduce((s, x) => s + Date.parse(x.interval.split("/")[1]) - Date.parse(x.interval.split("/")[0]), 0);
    const whole = SCENE.visible[t.id].reduce((s, i) => s + Date.parse(i.stop) - Date.parse(i.start), 0);
    assert.equal(total, whole);
  }
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(all)));
});
