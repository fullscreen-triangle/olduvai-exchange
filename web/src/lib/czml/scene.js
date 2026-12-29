/**
 * A scene in time, as CZML: the satellites on their orbits, the ground, and what was read
 * and predicted of it, on one clock.
 *
 * # ⭐ Why CZML, and only here
 *
 * CZML is the format a Cesium globe plays: a list of packets, each a thing with properties
 * that are **functions of time**. A satellite's position, the interval a prediction stands
 * for, a reading that holds until the next one: all are said the same way, for something in
 * orbit and something on the ground alike. That is exactly what a scene of passes and
 * readings needs.
 *
 * ⚠️ It is a format for **drawing**, and this is the boundary it is written at (note 33
 * §8). Nothing reads a CZML document back as a record. A sampled position in it is
 * interpolated between samples by a rule chosen for looks; the record of where the
 * satellite was is the element set and the instant, which `lib/api/orbit.js` keeps beside
 * every track.
 *
 * # ⭐ In parts, as the clock needs them
 *
 * A CZML document can arrive in parts that add to the same things. Two are made here:
 *
 * - `historyPart`: the place, the ground, the satellites' tracks, and every capture that has
 *   been taken, each with what was predicted for it beforehand and what it then read.
 * - `predictionPart`: what is predicted for the capture that has not come. It is **issued
 *   ahead**, and stands from the instant it was made until the capture is due. When the
 *   capture comes, a later history part adds its reading to the same ground.
 *
 * A value that is read holds from its capture until the next one, as a step. ⚠️ It is not
 * joined to the next by a line: between two captures nothing was read, and a slope there
 * would be drawn, not known.
 *
 * No network and no clock: every instant is given.
 */

const iso = (t) => (typeof t === "number" ? new Date(t).toISOString() : new Date(t).toISOString());
const rgba = (r, g, b, a = 255) => ({ rgba: [r, g, b, a] });

/** The colours a satellite is drawn in, by id; white for one not listed. */
export const SATELLITE_COLOR = Object.freeze({
  "sentinel-2a": [150, 150, 150],
  "sentinel-2b": [233, 131, 77],
  "sentinel-2c": [111, 155, 209],
  terra: [76, 154, 106],
  aqua: [208, 88, 74],
});

/** The first packet: the document and its clock. */
export function documentPacket({ name, from, to, now, multiplier = 300 }) {
  const start = iso(from);
  const stop = iso(to);
  const current = iso(Math.min(Math.max(Date.parse(iso(now)), Date.parse(start)), Date.parse(stop)));
  return {
    id: "document",
    name,
    version: "1.0",
    clock: { interval: `${start}/${stop}`, currentTime: current, multiplier, range: "LOOP_STOP", step: "SYSTEM_CLOCK_MULTIPLIER" },
  };
}

/** A satellite from an engine track (`lib/api/orbit.js:readTrack`). */
export function satellitePacket(track) {
  const [r, g, b] = SATELLITE_COLOR[track.id] ?? [255, 255, 255];
  const first = track.samples[0][0];
  const last = track.samples[track.samples.length - 1][0];
  const positions = [];
  for (const [unix, lat, lon, altKm] of track.samples) positions.push(Math.round((unix - first) * 1000) / 1000, lon, lat, Math.round(altKm * 1000));
  return {
    id: track.id,
    name: track.label,
    availability: `${iso(first * 1000)}/${iso(last * 1000)}`,
    description: `${track.label}: propagated by the exchange's engine from elements fetched ${track.elements.fetched_at.slice(0, 16)}Z${track.fresh ? "" : "; the elements are older than their useful age"}`,
    position: { epoch: iso(first * 1000), cartographicDegrees: positions, interpolationAlgorithm: "LAGRANGE", interpolationDegree: 5 },
    point: { pixelSize: 9, color: rgba(r, g, b), outlineColor: rgba(10, 10, 11), outlineWidth: 1 },
    label: { text: track.label, font: "12px sans-serif", fillColor: rgba(r, g, b), horizontalOrigin: "LEFT", pixelOffset: { cartesian2: [10, 0] }, showBackground: true, backgroundColor: rgba(10, 10, 11, 180) },
    path: { leadTime: 1500, trailTime: 3000, width: 1.5, resolution: 60, material: { solidColor: { color: rgba(r, g, b, track.fresh ? 200 : 90) } } },
  };
}

/** The profile's place: a point on the ground with its name. */
export function placePacket(place, name) {
  return {
    id: "place",
    name,
    position: { cartographicDegrees: [place.longitude, place.latitude, 0] },
    point: { pixelSize: 10, color: rgba(233, 131, 77), outlineColor: rgba(255, 255, 255), outlineWidth: 1 },
    label: { text: name, font: "13px sans-serif", fillColor: rgba(255, 255, 255), horizontalOrigin: "LEFT", pixelOffset: { cartesian2: [12, 0] }, showBackground: true, backgroundColor: rgba(10, 10, 11, 180) },
  };
}

/**
 * Intervals that hold a value from each instant to the next: `[{interval, number}]`. The
 * last holds until `end`. Rows with no value are skipped, so the value before them stands.
 */
export function stepsOf(rows, valueOf, end) {
  const have = rows.filter((r) => typeof valueOf(r) === "number" && Number.isFinite(valueOf(r)));
  return have.map((r, i) => ({ interval: `${iso(r.time)}/${iso(i + 1 < have.length ? have[i + 1].time : end)}`, number: Math.round(valueOf(r) * 10000) / 10000 }));
}

/**
 * The ground: the box the terrain's cells cover, carrying what was read of it and what was
 * predicted for each capture beforehand.
 *
 * `bounds` is `{west, south, east, north}` in degrees; `rows` are the captures predicted
 * blind (`lib/cycle/capture.js`), each `{time, actual, predicted, low?, high?}`. The custom
 * properties `read`, `predicted`, `band_low` and `band_high` are each a step through time.
 */
export function groundPacket({ bounds, rows, end }) {
  return {
    id: "ground",
    name: "The ground of the profile",
    rectangle: {
      coordinates: { wsenDegrees: [bounds.west, bounds.south, bounds.east, bounds.north] },
      height: 0,
      fill: true,
      material: { solidColor: { color: rgba(76, 154, 106, 110) } },
      outline: true,
      outlineColor: rgba(255, 255, 255, 200),
    },
    properties: {
      read: stepsOf(rows, (r) => r.actual, end),
      predicted: stepsOf(rows, (r) => r.predicted, end),
      band_low: stepsOf(rows, (r) => r.low, end),
      band_high: stepsOf(rows, (r) => r.high, end),
    },
  };
}

/**
 * A line from a satellite to the place while it is taking a capture: shown for a minute
 * either side of each capture instant, and at no other time.
 */
export function capturePacket(id, satelliteId, times) {
  const [r, g, b] = SATELLITE_COLOR[satelliteId] ?? [255, 255, 255];
  return {
    id,
    name: `Captures by ${satelliteId}`,
    polyline: {
      positions: { references: [`${satelliteId}#position`, "place#position"] },
      width: 2,
      arcType: "NONE",
      material: { solidColor: { color: rgba(r, g, b) } },
      show: [{ interval: "0000-01-01T00:00:00Z/9999-12-31T00:00:00Z", boolean: false }, ...times.map((t) => ({ interval: `${iso(Date.parse(iso(t)) - 60000)}/${iso(Date.parse(iso(t)) + 60000)}`, boolean: true }))],
    },
  };
}

/**
 * The first part: document, place, ground with every capture read so far, the satellites and
 * the lines of their captures.
 *
 * `captures` are `[{time, platform}]` inside the window; a line is drawn only for a
 * satellite that has a track.
 */
export function historyPart({ name, place, placeName, bounds, from, to, now, tracks, rows, captures = [] }) {
  const packets = [documentPacket({ name, from, to, now }), placePacket(place, placeName), groundPacket({ bounds, rows, end: to })];
  for (const t of tracks) {
    packets.push(satellitePacket(t));
    const times = captures.filter((c) => c.platform === t.id).map((c) => c.time);
    if (times.length) packets.push(capturePacket(`captures-${t.id}`, t.id, times));
  }
  return packets;
}

/**
 * The second part: the prediction for the capture still to come. It adds to the ground the
 * interval the prediction stands for, from the instant it was issued to the instant the
 * capture is due, and a line for the capture itself if the satellite has a track.
 *
 * `next` is `{time, platform, window: {predicted, low, high}}`. Returns `[]` when there is
 * no prediction, or it was due before it was issued.
 */
export function predictionPart({ issued, next, to, hasTrack = false }) {
  if (!next?.window || next.window.predicted == null) return [];
  const due = Date.parse(next.time);
  if (!(due > Date.parse(iso(issued)))) return [];
  const interval = `${iso(issued)}/${iso(due)}`;
  const one = (v) => [{ interval, number: Math.round(v * 10000) / 10000 }];
  const packets = [
    {
      id: "ground",
      properties: {
        next_predicted: one(next.window.predicted),
        ...(next.window.low != null ? { next_low: one(next.window.low), next_high: one(next.window.high) } : {}),
        next_due: [{ interval, string: next.time }],
      },
    },
  ];
  // The line of the capture itself is drawn only when the scene's clock reaches that far.
  if (hasTrack && due <= Date.parse(iso(to))) packets.push(capturePacket(`next-${next.platform}`, next.platform, [next.time]));
  return packets;
}
