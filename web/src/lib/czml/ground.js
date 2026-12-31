/**
 * Something on the ground and the satellites above it, in one CZML document on one clock.
 *
 * # ⭐ What this adds to `scene.js`
 *
 * `scene.js` writes the satellites, the place and what was read of the ground. This file
 * writes a thing that **moves on the ground**: a vehicle, a person, a herd's collar. CZML
 * says where it is the same way it says where a satellite is, a list of instants each with
 * a position, so the two can share a document and a clock. Once they do, a question can be
 * asked of both at every instant: which satellites are above this object's horizon now?
 * The answer is drawn as a line from the satellite to the object, and kept on the object
 * as properties a page can read each tick.
 *
 * # ⭐ Where the object's positions come from, and what each is
 *
 * - `parseGpx`: a recording. A GPX file's track points, each with the instant it was taken.
 *   These are the only positions here that were **recorded**.
 * - `alongLine`: a statement. A line and a speed give positions by arithmetic. ⚠️ Nothing
 *   was observed moving there; a caller that draws such a path says it is stated.
 *
 * # ⚠️ What "in view" means here, and what it does not
 *
 * A satellite is in view of the object when it is above the object's **level horizon**: its
 * elevation, worked out from the object's own position at that instant (`look()` of
 * `lib/science/tables.js`, WGS 84, straight lines), is at or above zero. It does not mean
 * the ground lets it be seen (hills are not asked), and it does not mean the satellite's
 * sensor is pointed at the object or taking anything.
 *
 * The instants a satellite rises and sets are found by joining two samples of its elevation
 * with a straight line and taking where that line crosses the horizon. With a sample a
 * minute that is good to a few seconds, not to the second.
 *
 * # ⭐ In parts, as the clock needs them
 *
 * A day of five satellites and a moving object is some tens of thousands of numbers. The
 * document is cut into time ranges (`partsOf`). The **head** names everything in the scene
 * and holds what does not change. Each **part** carries only what happens in its range, for
 * the same ids, so a globe can be handed a part shortly before its clock gets there and
 * the part adds to what is already drawn (`packetsForPart`).
 *
 * ⚠️ Three things about how a globe reads parts decide how they are written:
 *
 * - A sampled position **adds** from part to part. Where a range ends between two samples,
 *   the part also carries the sample just beyond the end, so every instant inside a range
 *   can be drawn from that part alone.
 * - A value that holds over an interval adds too, but a later interval **covers** an
 *   earlier one where they overlap. So the head says once that every line is hidden over
 *   the whole clock, and the parts add only the intervals a line is shown in. A part that
 *   repeated "hidden over the whole clock" would wipe what earlier parts had shown.
 * - An `availability` **replaces** the one before it. It is given once, in the head, for
 *   the whole of an object's time.
 * - A globe joins the samples it holds, whatever lies between them. Handed the first part
 *   and the third and not the second, it draws a satellite through the second on a curve
 *   between two samples hours apart. So parts are handed over without leaving a hole
 *   (`partsNeeded`).
 *
 * As in `scene.js`, this is a format for drawing. No network, no clock, no page: every
 * instant is given, and everything returned is plain data.
 */

import { direct, inverse } from "../regions/helicopter/geodesy.js";
import { look } from "../science/tables.js";
import { SATELLITE_COLOR, documentPacket, groundPacket, placePacket, satellitePacket } from "./scene.js";

const ms = (t) => (typeof t === "number" ? t : Date.parse(t));
const iso = (t) => new Date(ms(t)).toISOString();
const rgba = (c, a = 255) => ({ rgba: [c[0], c[1], c[2], a] });
const finite = (x) => typeof x === "number" && Number.isFinite(x);
const ALWAYS = "0000-01-01T00:00:00Z/9999-12-31T00:00:00Z";
const DARK = [10, 10, 11];

/** The id of the object on the ground, in every packet about it. */
export const GROUND_ID = "ground-object";

/** The colour the object on the ground is drawn in: none of the satellites'. */
export const GROUND_COLOR = Object.freeze([242, 193, 78]);

/** The id of the line between a satellite and the object on the ground. */
export const linkId = (satelliteId) => `link-${satelliteId}`;

/** The most positions `alongLine` makes. Past this it refuses, with the reason. */
export const MAX_POSITIONS = 40000;

// ── a recording ──────────────────────────────────────────────────────────────────────────

const attribute = (text, name) => new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(text)?.[1] ?? null;
const child = (text, name) => new RegExp(`<${name}\\b[^>]*>([^<]*)</${name}\\s*>`, "i").exec(text)?.[1]?.trim() ?? null;
const number = (text) => (text != null && text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : null);

/**
 * The track points of a GPX file, in the order of their instants.
 *
 * Returns `{points, dropped, unplaced, repeated}`. `points` are `{time, latitude, longitude,
 * elevation_m}`; `time` is ISO 8601 in UTC and `elevation_m` is `null` where the file gives
 * no height. `dropped` counts points left out because they carry no instant that can be
 * read: a position with no instant cannot be put on a clock. `unplaced` counts those with no
 * latitude and longitude on the Earth, and `repeated` those whose instant another point
 * already has.
 *
 * ⚠️ Only track points (`trkpt`) are read. Waypoints and route points are places somebody
 * marked, not where something was at an instant. GPX times are UTC by its standard, so a
 * time written without a zone is read as UTC.
 *
 * It reads the text with patterns and needs no browser, so the tests run it.
 */
export function parseGpx(text) {
  const found = [];
  let dropped = 0;
  let unplaced = 0;
  for (const m of String(text ?? "").matchAll(/<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt\s*>)/gi)) {
    const latitude = number(attribute(m[1], "lat"));
    const longitude = number(attribute(m[1], "lon"));
    if (latitude == null || longitude == null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      unplaced += 1;
      continue;
    }
    const written = child(m[2] ?? "", "time");
    const at = written ? Date.parse(/(?:z|[+-]\d\d:?\d\d)$/i.test(written) ? written : `${written}Z`) : NaN;
    if (!Number.isFinite(at)) {
      dropped += 1;
      continue;
    }
    found.push({ at, time: new Date(at).toISOString(), latitude, longitude, elevation_m: number(child(m[2] ?? "", "ele")) });
  }
  found.sort((a, b) => a.at - b.at);
  const points = [];
  let repeated = 0;
  for (const p of found) {
    if (points.length && points[points.length - 1].time === p.time) {
      repeated += 1;
      continue;
    }
    points.push({ time: p.time, latitude: p.latitude, longitude: p.longitude, elevation_m: p.elevation_m });
  }
  return { points, dropped, unplaced, repeated };
}

// ── a statement ──────────────────────────────────────────────────────────────────────────

/**
 * Where an object would be, instant by instant, moving along a line at a constant speed.
 *
 * `coords` are `[longitude, latitude]` vertices. The object starts at the first vertex at
 * `start` and covers the line's length on the ellipsoid (the geodesics of
 * `regions/helicopter/geodesy.js`) at `speed_kmh`. A position is given every `step_s`
 * seconds, at the instant it passes each vertex (so a corner is turned at the corner and
 * not cut), and at the end.
 *
 * Without `until` it goes along the line once and stops at the last vertex. With `until` it
 * keeps going to that instant: round and round a line that ends where it began, there and
 * back along one that does not.
 *
 * Returns `[{time, latitude, longitude, elevation_m: null}]`: no height is stated. ⚠️ These
 * are positions by arithmetic. Nothing was recorded.
 *
 * Throws with a sentence when the line is so short for its time that more than
 * `MAX_POSITIONS` positions would be made.
 */
export function alongLine(coords, { start, speed_kmh = 40, step_s = 60, until = null } = {}) {
  const line = (coords ?? []).filter((p, i, all) => i === 0 || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
  const t0 = ms(start);
  if (line.length < 2 || !(speed_kmh > 0) || !(step_s > 0) || !Number.isFinite(t0)) return [];
  const speed = speed_kmh / 3.6;
  const legs = [];
  const reached = [0];
  for (let i = 1; i < line.length; i += 1) {
    const g = inverse(line[i - 1], line[i]);
    if (!g) throw new Error("two vertices of the line are nearly opposite each other on the Earth; no single way between them is defined");
    legs.push({ from: line[i - 1], to: line[i], azimuth: g.azimuth1, length: g.distance });
    reached.push(reached[i - 1] + g.distance);
  }
  const total = reached[reached.length - 1];
  const closed = line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1];
  const end = until == null ? total / speed : (ms(until) - t0) / 1000;
  if (!(end > 0) || !(total > 0)) return [];

  // How far along the line the object is after `t` seconds, laps and turns taken into account.
  const along = (t) => {
    const d = speed * t;
    if (until == null) return Math.min(d, total);
    const lap = Math.floor(d / total);
    const rest = d - lap * total;
    return closed || lap % 2 === 0 ? rest : total - rest;
  };
  // Instants are kept to the millisecond, so a position within a millisecond's travel of a vertex is the vertex.
  const near = speed * 0.001;
  const where = (d) => {
    let i = 0;
    while (i + 1 < legs.length && reached[i + 1] <= d + near) i += 1;
    const s = d - reached[i];
    if (s <= near) return legs[i].from;
    if (s >= legs[i].length - near) return legs[i].to;
    return direct(legs[i].from, legs[i].azimuth, s);
  };

  const laps = until == null ? 1 : Math.ceil((speed * end) / total);
  const count = Math.ceil(end / step_s) + laps * line.length;
  if (count > MAX_POSITIONS) {
    throw new Error(`the line is ${Math.round(total)} m long: going along it at ${speed_kmh} km/h for ${(end / 3600).toFixed(1)} hours is ${laps} times along it and about ${count} positions, and no more than ${MAX_POSITIONS} are made`);
  }
  // Instants in whole milliseconds from the start: the steps, each vertex as it is passed, the end.
  const instants = new Set([Math.round(end * 1000)]);
  for (let k = 0; k * step_s < end; k += 1) instants.add(Math.round(k * step_s * 1000));
  for (let lap = 0; lap < laps; lap += 1) {
    for (const r of reached) {
      const t = (lap * total + (closed || lap % 2 === 0 ? r : total - r)) / speed;
      if (t <= end) instants.add(Math.round(t * 1000));
    }
  }
  return [...instants]
    .sort((a, b) => a - b)
    .map((at) => {
      const [longitude, latitude] = where(along(at / 1000));
      return { time: iso(t0 + at), latitude, longitude, elevation_m: null };
    });
}

/** A box of `side_m` metres centred on a place, with sides along parallels and meridians: `{west, south, east, north}`. */
export function boxAround(place, side_m) {
  const at = [place.longitude, place.latitude];
  const half = side_m / 2;
  return { west: direct(at, 270, half)[0], east: direct(at, 90, half)[0], south: direct(at, 180, half)[1], north: direct(at, 0, half)[1] };
}

/** The edge of a box as a line that ends where it began, from the south-west corner eastward. */
export function ringOf(bounds) {
  return [
    [bounds.west, bounds.south],
    [bounds.east, bounds.south],
    [bounds.east, bounds.north],
    [bounds.west, bounds.north],
    [bounds.west, bounds.south],
  ];
}

// ── the object, from where the satellites are seen ───────────────────────────────────────

/**
 * Where the object is at an instant (`unix` seconds): `{latitude, longitude, elevation_m}`,
 * between the two positions either side by a straight line in degrees, or `null` before its
 * first position and after its last. A height is given only where both sides have one.
 */
export function positionAt(points, unix) {
  const at = unix * 1000;
  const n = points.length;
  if (!n || at < Date.parse(points[0].time) || at > Date.parse(points[n - 1].time)) return null;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (Date.parse(points[mid].time) <= at) lo = mid;
    else hi = mid;
  }
  const a = points[lo];
  const b = points[hi];
  const ta = Date.parse(a.time);
  const tb = Date.parse(b.time);
  const f = tb > ta ? (at - ta) / (tb - ta) : 0;
  const both = finite(a.elevation_m) && finite(b.elevation_m);
  return {
    latitude: a.latitude + (b.latitude - a.latitude) * f,
    longitude: a.longitude + (b.longitude - a.longitude) * f,
    elevation_m: both ? a.elevation_m + (b.elevation_m - a.elevation_m) * f : null,
  };
}

/**
 * A satellite as seen from the object, sample by sample: `[[unix, elevation, range_km]]`.
 *
 * `track` is the engine's (`/api/orbit/tracks`), samples `[unix, latitude, longitude,
 * altitude_km, …]`. Each sample is looked at from where the object is **at that instant**,
 * not from a fixed place. Where the object has no position (outside its recording) the
 * elevation and the distance are `null`: nothing was seen from nowhere.
 *
 * ⚠️ An object with no recorded height is taken to stand on the ellipsoid.
 */
export function seenFrom(points, track) {
  return track.samples.map(([unix, latitude, longitude, altitude_km]) => {
    const here = positionAt(points, unix);
    if (!here) return [unix, null, null];
    const seen = look({ latitude: here.latitude, longitude: here.longitude, height_km: (here.elevation_m ?? 0) / 1000 }, { latitude, longitude, altitude_km });
    // Exactly overhead, `look` can round its sine past one and answer with no number. Overhead is 90; the same
    // rounding straight under the object, through the Earth, would be -90, and the distance tells the two apart.
    const elevation = Number.isFinite(seen.elevation) ? seen.elevation : seen.range_km < 6000 ? 90 : -90;
    return [unix, Math.round(elevation * 1000) / 1000, Math.round(seen.range_km * 10) / 10];
  });
}

/** The stretches, in unix seconds, during which the elevation is at or above `min`. */
function spans(samples, min) {
  const out = [];
  let open = null;
  let before = null;
  const crossing = (a, b) => a[0] + ((min - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
  for (const s of samples) {
    if (!finite(s[0]) || !finite(s[1])) {
      if (open != null && before) out.push([open, before[0]]);
      open = null;
      before = null;
      continue;
    }
    const up = s[1] >= min;
    if (up && open == null) open = before && before[1] < min ? crossing(before, s) : s[0];
    else if (!up && open != null) {
      out.push([open, crossing(before, s)]);
      open = null;
    }
    before = s;
  }
  if (open != null && before) out.push([open, before[0]]);
  return out.filter(([a, b]) => b > a);
}

/**
 * The intervals during which a satellite is at or above an elevation: `[{start, stop}]`,
 * ISO 8601.
 *
 * `samples` are `[unix, elevation, …]`. The instant it rises or sets is where a straight
 * line between the sample below and the sample above crosses `minElevation`. A satellite
 * already up at the first sample is up from that sample, and one still up at the last is up
 * until it: nothing is said about before or after what was sampled. A sample with no
 * elevation ends the interval at the sample before it.
 */
export function visibility(samples, minElevation = 0) {
  return spans(samples, minElevation).map(([a, b]) => ({ start: iso(a * 1000), stop: iso(b * 1000) }));
}

/**
 * What is kept on the object about the satellites over it, as CZML custom properties.
 *
 * `tracks` are `[{id, label, samples: [[unix, elevation, range_km?], …]}]`, as seen from
 * the object (`seenFrom`). Returns the `properties` of the object's packet:
 *
 * - `satellites_in_view`: how many are at or above `minElevation`, `[{interval, number}]`.
 * - `in_view`: which, by label, `[{interval, string}]` ("" when none).
 * - `nearest_km`: the straight-line distance to the nearest of all the satellites, above
 *   the horizon or not: `{epoch, number: [seconds, km, …]}`, **one value for each sampled
 *   instant** at which a distance is known. `null` when no sample carries a distance.
 * - `nearest`: which one that is, `[{interval, string}]`, holding from sample to sample.
 *
 * ⚠️ The count is a step and not a sampled number. A globe joins sampled numbers with a
 * line, and between a sample with one satellite and a sample with two it would read one and
 * a half. The count changes at the instants `visibility` finds, the same instants the
 * lines to the satellites appear and go. A distance does change smoothly, so it is sampled.
 *
 * The intervals cover only the time the object has a position. Outside it there is no
 * count, which is not a count of zero.
 */
export function inViewProperty(tracks, minElevation = 0) {
  const up = tracks.map((t) => ({ label: t.label ?? t.id, spans: spans(t.samples, minElevation) }));
  const known = tracks.flatMap((t) => t.samples.filter((s) => finite(s[0]) && finite(s[1])).map((s) => s[0]));
  const satellites_in_view = [];
  const in_view = [];
  if (known.length) {
    const first = Math.min(...known);
    const last = Math.max(...known);
    const edges = [...new Set([first, last, ...up.flatMap((u) => u.spans.flat())])].filter((x) => x >= first && x <= last).sort((a, b) => a - b);
    for (let i = 1; i < edges.length; i += 1) {
      const mid = (edges[i - 1] + edges[i]) / 2;
      const names = up.filter((u) => u.spans.some(([a, b]) => a <= mid && mid < b)).map((u) => u.label);
      const interval = `${iso(edges[i - 1] * 1000)}/${iso(edges[i] * 1000)}`;
      satellites_in_view.push({ interval, number: names.length });
      in_view.push({ interval, string: names.join(", ") });
    }
  }

  // The nearest at each sampled instant, whichever satellite that is.
  const at = new Map();
  for (const t of tracks) {
    for (const s of t.samples) {
      if (!finite(s[0]) || !finite(s[2])) continue;
      const had = at.get(s[0]);
      if (!had || s[2] < had.km) at.set(s[0], { km: s[2], label: t.label ?? t.id });
    }
  }
  const instants = [...at.keys()].sort((a, b) => a - b);
  let nearest_km = null;
  const nearest = [];
  if (instants.length) {
    const epoch = instants[0];
    const packed = [];
    let from = epoch;
    instants.forEach((unix, i) => {
      packed.push(Math.round((unix - epoch) * 1000) / 1000, at.get(unix).km);
      const next = instants[i + 1];
      if (next == null || at.get(next).label !== at.get(unix).label) {
        const until = next ?? unix;
        if (until > from) nearest.push({ interval: `${iso(from * 1000)}/${iso(until * 1000)}`, string: at.get(unix).label });
        from = until;
      }
    });
    nearest_km = { epoch: iso(epoch * 1000), number: packed };
  }
  return { satellites_in_view, in_view, nearest_km, nearest };
}

// ── packets ──────────────────────────────────────────────────────────────────────────────

/**
 * The object on the ground: where it is through time, a point, its name, and the path it
 * has come along.
 *
 * `points` are `{time, latitude, longitude}` in order. The position is sampled: seconds
 * from the first point, then longitude, latitude and height. Between two points it is
 * joined by a straight line, which is what a recording or a stated path supports. `trail_s`
 * and `lead_s` are how many seconds of the path are drawn behind and ahead of it.
 *
 * ⚠️ It is drawn at height zero, on the ellipsoid, where the place and the ground window
 * are drawn. A recorded height is used for the horizon (`seenFrom`), not for the drawing.
 */
export function pathPacket({ id = GROUND_ID, name, points, color = GROUND_COLOR, lead_s = 0, trail_s = 1800 }) {
  const first = Date.parse(points[0].time);
  const last = Date.parse(points[points.length - 1].time);
  const positions = [];
  for (const p of points) positions.push((Date.parse(p.time) - first) / 1000, p.longitude, p.latitude, 0);
  return {
    id,
    name,
    availability: `${iso(first)}/${iso(last)}`,
    position: { epoch: iso(first), cartographicDegrees: positions, interpolationAlgorithm: "LINEAR", interpolationDegree: 1 },
    // Where a camera that follows it stands: nine kilometres to the south and nine up.
    viewFrom: { cartesian: [0, -9000, 9000] },
    point: { pixelSize: 11, color: rgba(color), outlineColor: rgba(DARK), outlineWidth: 2 },
    label: { text: name, font: "13px sans-serif", fillColor: rgba(color), horizontalOrigin: "LEFT", pixelOffset: { cartesian2: [12, -12] }, showBackground: true, backgroundColor: rgba(DARK, 180) },
    path: { leadTime: lead_s, trailTime: trail_s, width: 3, resolution: 30, material: { solidColor: { color: rgba(color, 230) } } },
  };
}

/** `#rgb` or `#rrggbb` as three numbers, or `null` for any other way of writing a colour. */
function hexColour(text) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(text ?? "").trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

const flat = (ring) => ring.flatMap(([lon, lat]) => [lon, lat, 0]);

/**
 * A region drawn on the Regions page (a GeoJSON Feature), with its label.
 *
 * A point is a point; a line is a line along the ground; a polygon is its outline with a
 * faint fill, holes kept. The label of a polygon sits at the mean of its outline's
 * vertices, which is a place to write a name and not a measured centre. A feature with
 * several polygons is drawn as its first, and any other geometry gives `null`: the caller
 * says how many were not drawn.
 */
export function regionPacket(feature) {
  const g = feature?.geometry;
  if (!g) return null;
  const text = String(feature.properties?.label ?? "Region");
  const colour = hexColour(feature.properties?.colour) ?? GROUND_COLOR;
  const base = { id: `region-${feature.id}`, name: text };
  const label = { text, font: "12px sans-serif", fillColor: rgba(colour), horizontalOrigin: "LEFT", pixelOffset: { cartesian2: [8, 0] }, showBackground: true, backgroundColor: rgba(DARK, 180) };
  if (g.type === "Point") {
    return { ...base, position: { cartographicDegrees: [g.coordinates[0], g.coordinates[1], 0] }, point: { pixelSize: 7, color: rgba(colour), outlineColor: rgba(DARK), outlineWidth: 1 }, label };
  }
  if (g.type === "LineString" && g.coordinates.length >= 2) {
    const [lon, lat] = g.coordinates[0];
    return {
      ...base,
      position: { cartographicDegrees: [lon, lat, 0] },
      polyline: { positions: { cartographicDegrees: flat(g.coordinates) }, width: 2, arcType: "GEODESIC", material: { solidColor: { color: rgba(colour, 200) } } },
      label,
    };
  }
  const rings = g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates[0] : null;
  if (!rings?.[0] || rings[0].length < 4) return null;
  const outline = rings[0].slice(0, -1);
  const lon = outline.reduce((s, p) => s + p[0], 0) / outline.length;
  const lat = outline.reduce((s, p) => s + p[1], 0) / outline.length;
  return {
    ...base,
    position: { cartographicDegrees: [lon, lat, 0] },
    polygon: {
      positions: { cartographicDegrees: flat(outline) },
      ...(rings.length > 1 ? { holes: { cartographicDegrees: rings.slice(1).map((r) => flat(r.slice(0, -1))) } } : {}),
      height: 0,
      fill: true,
      material: { solidColor: { color: rgba(colour, 45) } },
      outline: true,
      outlineColor: rgba(colour, 230),
    },
    label,
  };
}

/**
 * A line between two things in the scene, shown only in the given intervals.
 *
 * `from` and `to` are ids; the line's ends are those things' own positions at every instant
 * (`"<id>#position"`), so it follows both as they move. `intervals` are `[{start, stop}]`.
 *
 * `over` is the time the line is said to be **hidden** in before the intervals are laid on
 * top: all time by default, `{from, to}` for a stretch, and `null` for none. `null` is for
 * a later part of a document, which adds intervals to a line an earlier part already hid.
 */
export function linkPacket({ id, from, to, intervals, color = [255, 255, 255], over }) {
  const hidden = over === null ? [] : [{ interval: over ? `${iso(over.from)}/${iso(over.to)}` : ALWAYS, boolean: false }];
  return {
    id,
    name: `${from} above the horizon of ${to}`,
    polyline: {
      positions: { references: [`${from}#position`, `${to}#position`] },
      width: 1.5,
      arcType: "NONE",
      material: { solidColor: { color: rgba(color, 220) } },
      show: [...hidden, ...intervals.map((i) => ({ interval: `${iso(i.start)}/${iso(i.stop)}`, boolean: true }))],
    },
  };
}

// ── the clock, and the parts the document comes in ───────────────────────────────────────

const MINUTE = 60000;

/**
 * The stretch of time a scene's clock runs over: `{from, to, own, cut}`, ISO 8601.
 *
 * With no recording it is from `back_h` hours before `now` to `ahead_h` after, to the
 * minute. A recording that falls inside that stretch is shown on it. One that does not is
 * shown on its **own** time (`own: true`): from `pad_s` seconds before its first point to
 * `pad_s` after its last, and no longer than `max_days` days, since a satellite's track is
 * not asked for more. `cut` says the recording runs on past that.
 */
export function windowOf({ now, points = null, back_h = 6, ahead_h = 18, max_days = 2, pad_s = 300 }) {
  const at = ms(now);
  const today = { from: Math.floor((at - back_h * 3600000) / MINUTE) * MINUTE, to: Math.ceil((at + ahead_h * 3600000) / MINUTE) * MINUTE };
  if (!points?.length) return { from: iso(today.from), to: iso(today.to), own: false, cut: false };
  const first = Date.parse(points[0].time);
  const last = Date.parse(points[points.length - 1].time);
  if (first >= today.from && last <= today.to) return { from: iso(today.from), to: iso(today.to), own: false, cut: false };
  const from = Math.floor((first - pad_s * 1000) / MINUTE) * MINUTE;
  const to = Math.min(Math.ceil((last + pad_s * 1000) / MINUTE) * MINUTE, from + max_days * 86400000);
  return { from: iso(from), to: iso(to), own: true, cut: last > to };
}

/**
 * The time ranges a document is cut into: `[{index, from, to}]`, each `hours` long but the
 * last, which ends where the clock ends. Each begins at the instant the one before it ends,
 * so they cover the clock with no gap, and no instant is inside two.
 */
export function partsOf({ from, to, hours = 6 }) {
  const a = ms(from);
  const b = ms(to);
  const parts = [];
  if (!(b > a) || !(hours > 0)) return parts;
  for (let at = a; at < b; at += hours * 3600000) parts.push({ index: parts.length, from: iso(at), to: iso(Math.min(at + hours * 3600000, b)) });
  return parts;
}

/** The index of the part an instant falls in, or -1 outside the clock. An instant on a boundary is in the part that begins there; the clock's last instant is in the last part. */
export function partAt(parts, time) {
  const at = ms(time);
  if (!parts.length || at < ms(parts[0].from) || at > ms(parts[parts.length - 1].to)) return -1;
  const i = parts.findIndex((p) => at >= ms(p.from) && at < ms(p.to));
  return i < 0 ? parts.length - 1 : i;
}

/**
 * The parts to hand a globe when the clock needs part `index`, in order: that part, and any
 * between it and the parts already handed over (`held`, their indexes). What the globe
 * holds then stays one unbroken stretch of time, with nothing to join across.
 */
export function partsNeeded(held, index) {
  if (!(index >= 0)) return [];
  const lo = Math.min(index, ...held);
  const hi = Math.max(index, ...held);
  const out = [];
  for (let i = lo; i <= hi; i += 1) if (!held.includes(i)) out.push(i);
  return out;
}

/** The items of a time-ordered list a range needs: those inside it, and the one just beyond each end the range does not land on. */
function within(list, timeOf, a, b) {
  const n = list.length;
  if (!n || timeOf(list[n - 1]) < a || timeOf(list[0]) > b) return [];
  let lo = 0;
  while (lo + 1 < n && timeOf(list[lo + 1]) <= a) lo += 1;
  let hi = n - 1;
  while (hi - 1 >= 0 && timeOf(list[hi - 1]) >= b) hi -= 1;
  return list.slice(lo, hi + 1);
}

/** Held values (`[{interval, …}]`) cut to a range; those wholly outside it are left out. */
function clipSteps(steps, a, b) {
  const out = [];
  for (const s of steps) {
    const [x, y] = s.interval.split("/").map((t) => Date.parse(t));
    const lo = Math.max(x, a);
    const hi = Math.min(y, b);
    if (hi > lo) out.push({ ...s, interval: `${iso(lo)}/${iso(hi)}` });
  }
  return out;
}

/** A sampled number (`{epoch, number: [seconds, value, …]}`) cut to a range, with an epoch of its own; `null` when nothing of it is there. */
function clipSampled(sampled, a, b) {
  if (!sampled) return null;
  const epoch = Date.parse(sampled.epoch);
  const pairs = [];
  for (let i = 0; i < sampled.number.length; i += 2) pairs.push([epoch + sampled.number[i] * 1000, sampled.number[i + 1]]);
  const kept = within(pairs, (p) => p[0], a, b);
  if (!kept.length) return null;
  return { epoch: iso(kept[0][0]), number: kept.flatMap(([at, v]) => [Math.round(at - kept[0][0]) / 1000, v]) };
}

/**
 * Everything a scene of satellites and one object on the ground is made of, worked out
 * once: the head of the document, the ranges it is cut into, and what the parts are cut
 * from.
 *
 * - `tracks`: the engine's (`/api/orbit/tracks`), each with `elements` and `samples`.
 * - `object`: `{name, points, color?, lead_s?, trail_s?}`, at least two points in order.
 * - `regions`: GeoJSON features drawn by the participant; `bounds` the ground window.
 * - `from`, `to`, `now`: the clock, and where on it the scene opens.
 *
 * Returns `{from, to, opens, parts, head, tracks, object, seen, visible, property,
 * regions_left_out}`. `head` is the packets to hand a globe first: the document and its
 * clock, the place, the ground window, the regions, and every satellite, the object and
 * every line **without** their samples. `seen[id]` is a satellite as seen from the object,
 * `visible[id]` the intervals it is above the object's horizon, `property` what
 * `inViewProperty` made of them.
 */
export function sceneOf({ name, place, placeName, bounds, from, to, now, tracks, regions = [], object, hours = 6, multiplier = 300 }) {
  if (!object?.points || object.points.length < 2) throw new Error("the object on the ground needs at least two positions with an instant each");
  const thing = { id: GROUND_ID, color: GROUND_COLOR, lead_s: 0, trail_s: 1800, ...object };
  const seen = {};
  const visible = {};
  for (const t of tracks) {
    seen[t.id] = seenFrom(thing.points, t);
    visible[t.id] = visibility(seen[t.id]);
  }
  const property = inViewProperty(tracks.map((t) => ({ id: t.id, label: t.label, samples: seen[t.id] })));

  const first = documentPacket({ name, from, to, now, multiplier });
  // The rectangle `scene.js` draws for the ground, without the readings it carries there.
  const box = groundPacket({ bounds, rows: [], end: to });
  delete box.properties;
  const drawn = regions.map(regionPacket);
  // A packet without its samples: the parts bring those.
  const still = (packet) => {
    const rest = { ...packet };
    delete rest.position;
    return rest;
  };
  const head = [
    first,
    placePacket(place, placeName),
    { ...box, name: "The ground window" },
    ...drawn.filter(Boolean),
    // Where a camera that follows a satellite stands: behind and well above it.
    ...tracks.map((t) => ({ ...still(satellitePacket(t)), viewFrom: { cartesian: [0, -2500000, 2500000] } })),
    still(pathPacket(thing)),
    ...tracks.map((t) => linkPacket({ id: linkId(t.id), from: t.id, to: thing.id, intervals: [], color: SATELLITE_COLOR[t.id], over: { from, to } })),
  ];
  return {
    from: iso(from),
    to: iso(to),
    opens: first.clock.currentTime,
    parts: partsOf({ from, to, hours }),
    head,
    tracks,
    object: thing,
    seen,
    visible,
    property,
    regions_left_out: drawn.filter((p) => !p).length,
  };
}

/**
 * The packets of one part: what happens between `part.from` and `part.to`, for the ids the
 * head named.
 *
 * `scene` is `sceneOf`'s. A satellite's packet carries its positions in the range; the
 * object's carries its positions and its properties there; a line's carries the intervals
 * it is shown in. Something with nothing in the range has no packet. The first packet is a
 * bare document, so a part is a CZML document a globe can be handed by itself, after the
 * head.
 */
export function packetsForPart(part, scene) {
  const a = ms(part.from);
  const b = ms(part.to);
  const packets = [{ id: "document", version: "1.0" }];
  for (const t of scene.tracks) {
    const samples = within(t.samples, (s) => s[0] * 1000, a, b);
    if (samples.length) packets.push({ id: t.id, position: satellitePacket({ ...t, samples }).position });
  }
  const points = within(scene.object.points, (p) => Date.parse(p.time), a, b);
  const properties = {};
  for (const key of ["satellites_in_view", "in_view", "nearest"]) {
    const steps = clipSteps(scene.property[key], a, b);
    if (steps.length) properties[key] = steps;
  }
  const km = clipSampled(scene.property.nearest_km, a, b);
  if (km) properties.nearest_km = km;
  if (points.length || Object.keys(properties).length) {
    packets.push({
      id: scene.object.id,
      ...(points.length ? { position: pathPacket({ ...scene.object, points }).position } : {}),
      ...(Object.keys(properties).length ? { properties } : {}),
    });
  }
  for (const t of scene.tracks) {
    const shown = clipSteps(
      scene.visible[t.id].map((i) => ({ interval: `${i.start}/${i.stop}`, boolean: true })),
      a,
      b
    );
    if (shown.length) packets.push({ id: linkId(t.id), polyline: { show: shown } });
  }
  return packets;
}
