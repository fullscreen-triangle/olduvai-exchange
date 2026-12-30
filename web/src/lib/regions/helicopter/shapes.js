/**
 * Regions drawn on a map: a shape, a label, and what the shape measures.
 *
 * A region is a GeoJSON Feature (RFC 7946), so any GIS reads it. Its `properties` hold what a
 * person said about it and how it was drawn:
 *
 * | property | holds |
 * |---|---|
 * | `label` | the name given to it ("north field"), never empty |
 * | `note` | free text, may be empty |
 * | `tags` | short words to group regions by ("farm", "water") |
 * | `colour` | a CSS colour for drawing it |
 * | `shape` | how it was drawn: `point`, `line`, `polygon`, `rectangle`, `circle` |
 * | `centre`, `radius_m` | for a circle, what was drawn; the polygon is derived from them |
 * | `created`, `modified` | ISO 8601 instants |
 *
 * A circle is kept as its polygon (128 vertices on the geodesic circle) so that every reader
 * of GeoJSON sees the same shape, and its centre and radius are kept beside it so that it can
 * be edited as a circle.
 */

import { direct, pathLength, polygonArea, ringArea, equalAreaPlane, lonDiff } from "./geodesy.js";

export const SHAPES = Object.freeze(["point", "line", "polygon", "rectangle", "circle"]);

/** Vertices of a drawn circle. */
export const CIRCLE_STEPS = 128;

let counter = 0;
/** An id that is unique within one session and readable in a file. */
export function newId(now = Date.now()) {
  counter = (counter + 1) % 1e6;
  return `r-${now.toString(36)}-${counter.toString(36)}`;
}

/** A closed copy of a ring (first vertex repeated at the end). */
export function closeRing(ring) {
  if (!ring.length) return [];
  const [f, l] = [ring[0], ring[ring.length - 1]];
  return f[0] === l[0] && f[1] === l[1] ? ring.map((p) => [p[0], p[1]]) : [...ring.map((p) => [p[0], p[1]]), [f[0], f[1]]];
}

/** The ring of a geodesic circle around `centre` of `radius_m`, closed. */
export function circleRing(centre, radius_m, steps = CIRCLE_STEPS) {
  const ring = [];
  for (let i = 0; i < steps; i += 1) ring.push(direct(centre, (360 * i) / steps, radius_m));
  return closeRing(ring);
}

/** The ring of a rectangle with sides along parallels and meridians, from two opposite corners. */
export function rectangleRing(a, b) {
  const w = Math.min(a[0], b[0]);
  const e = Math.max(a[0], b[0]);
  const s = Math.min(a[1], b[1]);
  const n = Math.max(a[1], b[1]);
  return [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ];
}

/**
 * A region from what was drawn.
 *
 * `shape` is one of `SHAPES`; `coords` is a point for `point`, a path for `line`, a ring (open
 * or closed) for `polygon`, two corners for `rectangle`, and `{centre, radius_m}` for `circle`.
 */
export function region({ shape, coords, label, note = "", tags = [], colour = "#f2c14e", id = newId(), now = new Date().toISOString() }) {
  if (!SHAPES.includes(shape)) throw new Error(`a region is drawn as one of ${SHAPES.join(", ")}; not "${shape}"`);
  let geometry;
  const extra = {};
  if (shape === "point") geometry = { type: "Point", coordinates: [coords[0], coords[1]] };
  else if (shape === "line") geometry = { type: "LineString", coordinates: coords.map((p) => [p[0], p[1]]) };
  else if (shape === "polygon") geometry = { type: "Polygon", coordinates: [closeRing(coords)] };
  else if (shape === "rectangle") geometry = { type: "Polygon", coordinates: [rectangleRing(coords[0], coords[1])] };
  else {
    const { centre, radius_m } = coords;
    if (!(radius_m > 0)) throw new Error("a circle needs a radius above zero");
    geometry = { type: "Polygon", coordinates: [circleRing(centre, radius_m)] };
    extra.centre = [centre[0], centre[1]];
    extra.radius_m = radius_m;
  }
  const text = String(label ?? "").trim();
  return {
    type: "Feature",
    id,
    geometry,
    properties: {
      label: text || "Unnamed region",
      note: String(note ?? ""),
      tags: [...new Set((tags ?? []).map((t) => String(t).trim()).filter(Boolean))],
      colour,
      shape,
      ...extra,
      created: now,
      modified: now,
    },
  };
}

/** A copy of `feature` with some properties changed and `modified` set. */
export function relabel(feature, changes, now = new Date().toISOString()) {
  const properties = { ...feature.properties, ...changes, modified: now };
  if (!String(properties.label ?? "").trim()) properties.label = feature.properties.label;
  return { ...feature, properties };
}

/**
 * A copy of `feature` with new vertices. A rectangle whose corner was moved is no longer a
 * rectangle and becomes a polygon; a circle is redrawn from a new centre or radius.
 */
export function reshape(feature, coords, now = new Date().toISOString()) {
  const p = feature.properties;
  if (p.shape === "circle" && coords && !Array.isArray(coords)) {
    return { ...feature, geometry: { type: "Polygon", coordinates: [circleRing(coords.centre, coords.radius_m)] }, properties: { ...p, centre: coords.centre, radius_m: coords.radius_m, modified: now } };
  }
  const t = feature.geometry.type;
  const geometry =
    t === "Point" ? { type: "Point", coordinates: coords } : t === "LineString" ? { type: "LineString", coordinates: coords } : { type: "Polygon", coordinates: [closeRing(coords), ...feature.geometry.coordinates.slice(1)] };
  const { centre, radius_m, ...rest } = p;
  void centre;
  void radius_m;
  const shape = p.shape === "rectangle" || p.shape === "circle" ? "polygon" : p.shape;
  return { ...feature, geometry, properties: { ...rest, shape, modified: now } };
}

/** The outer rings of a Polygon or MultiPolygon geometry, each with its holes: `[[outer, ...holes]]`. */
export function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  return [];
}

/** Whether the region encloses ground (a polygon), rather than marking a point or a path. */
export const encloses = (feature) => polygonsOf(feature?.geometry).length > 0;

/** Every vertex of a geometry. */
export function verticesOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === "Point") return [geometry.coordinates];
  if (geometry.type === "LineString") return geometry.coordinates;
  return polygonsOf(geometry).flatMap((rings) => rings.flat());
}

/** `[west, south, east, north]` of a geometry. */
export function bbox(geometry) {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const [x, y] of verticesOf(geometry)) {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  }
  return [w, s, e, n];
}

/**
 * The area-weighted centroid of a polygonal region (in the equal-area plane, so weighted by
 * true area), the mean of a path's vertices weighted by length, or the point itself.
 * ⚠️ The centroid of a crescent lies outside it.
 */
export function centroid(geometry) {
  if (geometry.type === "Point") return geometry.coordinates;
  const verts = verticesOf(geometry);
  const plane = equalAreaPlane(verts[0][0]);
  if (geometry.type === "LineString") {
    let sx = 0;
    let sy = 0;
    let sl = 0;
    for (let i = 1; i < verts.length; i += 1) {
      const a = plane.toPlane(verts[i - 1]);
      const b = plane.toPlane(verts[i]);
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      sx += ((a[0] + b[0]) / 2) * l;
      sy += ((a[1] + b[1]) / 2) * l;
      sl += l;
    }
    return sl > 0 ? plane.fromPlane([sx / sl, sy / sl]) : verts[0];
  }
  let ax = 0;
  let ay = 0;
  let aa = 0;
  for (const rings of polygonsOf(geometry)) {
    rings.forEach((ring, k) => {
      const pts = ring.map(plane.toPlane);
      let a = 0;
      let cx = 0;
      let cy = 0;
      for (let i = 0; i < pts.length - 1; i += 1) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[i + 1];
        const c = x0 * y1 - x1 * y0;
        a += c;
        cx += (x0 + x1) * c;
        cy += (y0 + y1) * c;
      }
      // Holes are subtracted whatever their winding.
      const sign = (k === 0 ? 1 : -1) * Math.sign(a || 1);
      aa += sign * a;
      ax += sign * cx;
      ay += sign * cy;
    });
  }
  if (aa === 0) return verts[0];
  return plane.fromPlane([ax / (3 * aa), ay / (3 * aa)]);
}

/**
 * What a region measures: `{area_m2, perimeter_m}` for a polygonal region, `{length_m}` for a
 * path, and `{centroid}` for all.
 */
export function measure(feature) {
  const g = feature.geometry;
  const out = { centroid: centroid(g) };
  if (g.type === "LineString") out.length_m = pathLength(g.coordinates);
  const polys = polygonsOf(g);
  if (polys.length) {
    out.area_m2 = polys.reduce((s, rings) => s + polygonArea(rings), 0);
    out.perimeter_m = polys.reduce((s, rings) => s + rings.reduce((t, r) => t + pathLength(r), 0), 0);
  }
  return out;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Whether segments ab and cd cross at a point interior to both. */
function crosses(a, b, c, d) {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/**
 * What is wrong with a region, as sentences; empty when nothing is. A polygon needs three
 * distinct vertices and no edge crossing another (else its area is not one number).
 */
export function problems(feature) {
  const out = [];
  const g = feature?.geometry;
  if (!g) return ["it has no geometry"];
  for (const [x, y] of verticesOf(g)) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(y) > 90 || Math.abs(x) > 180) {
      out.push("a vertex is not a longitude and a latitude");
      break;
    }
  }
  if (g.type === "LineString" && g.coordinates.length < 2) out.push("a line needs two vertices");
  for (const rings of polygonsOf(g)) {
    for (const ring of rings) {
      const distinct = new Set(ring.map((p) => `${p[0]},${p[1]}`));
      if (distinct.size < 3) {
        out.push("a polygon needs three distinct vertices");
        continue;
      }
      const lon0 = ring[0][0];
      const pts = ring.map((p) => [lonDiff(lon0, p[0]), p[1]]);
      const n = pts.length - 1;
      let crossed = false;
      for (let i = 0; i < n && !crossed; i += 1) {
        for (let j = i + 2; j < n && !crossed; j += 1) {
          if (i === 0 && j === n - 1) continue;
          if (crosses(pts[i], pts[i + 1], pts[j], pts[j + 1])) crossed = true;
        }
      }
      if (crossed) out.push("two of its edges cross, so it does not enclose one area");
      if (Math.abs(ringArea(ring)) === 0) out.push("it encloses no area");
    }
  }
  return out;
}

/** An area as a person reads it: m² below a hectare, hectares below 10 km², else km². */
export function formatArea(m2) {
  if (!Number.isFinite(m2)) return "–";
  if (m2 < 10_000) return `${Math.round(m2).toLocaleString("en-GB")} m²`;
  if (m2 < 10_000_000) return `${(m2 / 10_000).toLocaleString("en-GB", { maximumFractionDigits: m2 < 100_000 ? 2 : 1 })} ha`;
  return `${(m2 / 1e6).toLocaleString("en-GB", { maximumFractionDigits: 1 })} km²`;
}

/** A length as a person reads it: metres below 2 km, else km. */
export function formatLength(m) {
  if (!Number.isFinite(m)) return "–";
  if (m < 2000) return `${Math.round(m).toLocaleString("en-GB")} m`;
  return `${(m / 1000).toLocaleString("en-GB", { maximumFractionDigits: 2 })} km`;
}
