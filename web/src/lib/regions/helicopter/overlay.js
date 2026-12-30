/**
 * One region laid over another.
 *
 * - `moveTo(feature, target)`: the same shape, the same size on the ground, centred elsewhere.
 *   Each vertex keeps its geodesic distance and direction from the centroid. That is what a
 *   farmer means by "put my field over there": the field, not its outline on a flat map.
 * - `relate(a, b)`: how much ground two regions share. The shared area of two arbitrary
 *   polygons is computed on a grid, and so it is given as **an interval**: the cells wholly
 *   inside both are a lower bound, and adding every cell an edge of either passes through gives
 *   an upper bound. The true value lies between, whatever the shapes; a finer grid narrows it.
 */

import { direct, equalAreaPlane, inverse } from "./geodesy.js";
import { inRing } from "./inside.js";
import { centroid, circleRing, measure, polygonsOf, verticesOf } from "./shapes.js";

function moveGeometry(geometry, from, to) {
  const move = (p) => {
    const g = inverse(from, p);
    return g && g.distance > 0 ? direct(to, g.azimuth1, g.distance) : [to[0], to[1]];
  };
  if (geometry.type === "Point") return { type: "Point", coordinates: [to[0], to[1]] };
  if (geometry.type === "LineString") return { type: "LineString", coordinates: geometry.coordinates.map(move) };
  if (geometry.type === "Polygon") return { type: "Polygon", coordinates: geometry.coordinates.map((r) => r.map(move)) };
  if (geometry.type === "MultiPolygon") return { type: "MultiPolygon", coordinates: geometry.coordinates.map((p) => p.map((r) => r.map(move))) };
  throw new Error(`a ${geometry.type} cannot be moved`);
}

/** `feature` moved so its centroid is at `target` (`[lon, lat]`), keeping its size and shape. */
export function moveTo(feature, target) {
  const from = centroid(feature.geometry);
  const p = feature.properties ?? {};
  if (p.shape === "circle" && p.centre && p.radius_m) {
    return { ...feature, geometry: { type: "Polygon", coordinates: [circleRing(target, p.radius_m)] }, properties: { ...p, centre: [target[0], target[1]], moved_from: from } };
  }
  return { ...feature, geometry: moveGeometry(feature.geometry, from, target), properties: { ...p, moved_from: from } };
}

/** For each cell of a grid, 0 outside, 1 wholly inside, 2 an edge passes through. */
function classify(rings, grid) {
  const { nx, ny, x0, y0, dx, dy } = grid;
  const state = new Uint8Array(nx * ny);
  const gx = (x) => (x - x0) / dx;
  const gy = (y) => (y - y0) / dy;
  const mark = (r, c) => {
    if (r >= 0 && r < ny && c >= 0 && c < nx) state[r * nx + c] = 2;
  };
  for (const ring of rings) {
    for (let k = 0; k < ring.length - 1; k += 1) {
      const ax = gx(ring[k][0]);
      const ay = gy(ring[k][1]);
      const bx = gx(ring[k + 1][0]);
      const by = gy(ring[k + 1][1]);
      const eps = 1e-9;
      const rlo = Math.floor(Math.min(ay, by) - eps);
      const rhi = Math.floor(Math.max(ay, by) + eps);
      for (let r = rlo; r <= rhi; r += 1) {
        // The part of the edge with r ≤ y ≤ r + 1, and the columns it spans.
        let xa;
        let xb;
        if (Math.abs(by - ay) < 1e-12) {
          xa = Math.min(ax, bx);
          xb = Math.max(ax, bx);
        } else {
          const t0 = Math.max(0, Math.min(1, (r - ay) / (by - ay)));
          const t1 = Math.max(0, Math.min(1, (r + 1 - ay) / (by - ay)));
          const xs = ax + (bx - ax) * t0;
          const xe = ax + (bx - ax) * t1;
          xa = Math.min(xs, xe);
          xb = Math.max(xs, xe);
        }
        for (let c = Math.floor(xa - eps); c <= Math.floor(xb + eps); c += 1) mark(r, c);
      }
    }
  }
  // A cell no edge passes through is wholly inside or wholly outside, and its centre decides.
  // The centres of one row are decided together: where the row's centre line crosses the edges
  // of every ring (outer and holes alike), sorted, and the parity of crossings to the left.
  const edges = [];
  for (const ring of rings) for (let k = 0; k < ring.length - 1; k += 1) edges.push(ring[k][0], ring[k][1], ring[k + 1][0], ring[k + 1][1]);
  const xs = [];
  for (let r = 0; r < ny; r += 1) {
    const y = y0 + (r + 0.5) * dy;
    xs.length = 0;
    for (let e = 0; e < edges.length; e += 4) {
      const ya = edges[e + 1];
      const yb = edges[e + 3];
      if (ya > y !== yb > y) xs.push(edges[e] + ((y - ya) * (edges[e + 2] - edges[e])) / (yb - ya));
    }
    if (!xs.length) continue;
    xs.sort((p, q) => p - q);
    let k = 0;
    for (let c = 0; c < nx; c += 1) {
      const x = x0 + (c + 0.5) * dx;
      while (k < xs.length && xs[k] < x) k += 1;
      if (k % 2 === 1 && state[r * nx + c] !== 2) state[r * nx + c] = 1;
    }
  }
  return state;
}

/** States of several polygons on one grid, merged: 1 if wholly inside any, else 2 if on an edge of any. */
function classifyAll(polys, grid) {
  const out = new Uint8Array(grid.nx * grid.ny);
  for (const rings of polys) {
    const s = classify(rings, grid);
    for (let i = 0; i < out.length; i += 1) {
      if (s[i] === 1) out[i] = 1;
      else if (s[i] === 2 && out[i] !== 1) out[i] = 2;
    }
  }
  return out;
}

const interval = (low, high) => ({ low, high });

/** Whether segments pq and rs meet, touching included. */
function meet(p, q, r, t) {
  const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const on = (a, b, c) => Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1]);
  const d1 = o(r, t, p);
  const d2 = o(r, t, q);
  const d3 = o(p, q, r);
  const d4 = o(p, q, t);
  if (d1 !== d2 && d3 !== d4) return true;
  return (d1 === 0 && on(r, t, p)) || (d2 === 0 && on(r, t, q)) || (d3 === 0 && on(p, q, r)) || (d4 === 0 && on(p, q, t));
}

const inPolys = (polys, [x, y]) => polys.some((rings) => inRing(rings[0], x, y) && !rings.slice(1).some((h) => inRing(h, x, y)));

/**
 * When no edge of one region meets an edge of the other, how they lie is decided exactly:
 * `"a-in-b"`, `"b-in-a"` or `"apart"`. `null` when edges meet (the grid then bounds the share).
 */
function exactRelation(A, B) {
  const edges = (polys) => polys.flatMap((rings) => rings.flatMap((r) => r.slice(0, -1).map((p, i) => [p, r[i + 1]])));
  const ea = edges(A);
  const eb = edges(B);
  if (ea.length * eb.length > 4e6) return null;
  for (const [p, q] of ea) for (const [r, t] of eb) if (meet(p, q, r, t)) return null;
  const va = A[0][0][0];
  const vb = B[0][0][0];
  // With no edges meeting, one vertex of each decides: every vertex of a region lies on the
  // same side of the other's boundary.
  const aInB = inPolys(B, va);
  const bInA = inPolys(A, vb);
  if (aInB && !bInA) return "a-in-b";
  if (bInA && !aInB) return "b-in-a";
  if (!aInB && !bInA) return "apart";
  return null;
}

/**
 * How much ground regions `a` and `b` share, on a grid of `cells` to the longer side of the
 * box that holds both.
 *
 * Returns areas in m²: `a`, `b` (exact, as `measure` gives them), `both` and `either` (each
 * `{low, high}`), and as shares `of_a` (= both / a), `of_b` and `jaccard` (= both / either),
 * each `{low, high}`. Both regions must enclose ground.
 */
export function relate(a, b, { cells = 256 } = {}) {
  const pa = polygonsOf(a.geometry);
  const pb = polygonsOf(b.geometry);
  if (!pa.length || !pb.length) throw new Error("only regions that enclose ground share ground");
  const all = [...verticesOf(a.geometry), ...verticesOf(b.geometry)];
  const plane = equalAreaPlane(all[0][0]);
  const toP = (polys) => polys.map((rings) => rings.map((r) => r.map(plane.toPlane)));
  const A = toP(pa);
  const Bp = toP(pb);
  let xmin = Infinity;
  let ymin = Infinity;
  let xmax = -Infinity;
  let ymax = -Infinity;
  for (const p of [...A, ...Bp].flat(2)) {
    if (p[0] < xmin) xmin = p[0];
    if (p[0] > xmax) xmax = p[0];
    if (p[1] < ymin) ymin = p[1];
    if (p[1] > ymax) ymax = p[1];
  }
  const areaA = measure(a).area_m2;
  const areaB = measure(b).area_m2;
  const exact = exactRelation(A, Bp);
  let both;
  let cellM = 0;
  if (exact) {
    // No edge of one meets an edge of the other: one holds the other, or they are apart.
    const v = exact === "a-in-b" ? areaA : exact === "b-in-a" ? areaB : 0;
    both = interval(v, v);
  } else {
    const side = Math.max(xmax - xmin, ymax - ymin) || 1;
    // The smaller region has to span enough cells for its own bounds to be tight: at least 128
    // across, up to 2048 cells to the box's side.
    const span = (polys) => {
      const pts = polys.flat(2);
      return Math.max(Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1]))) || side;
    };
    const small = Math.min(span(A), span(Bp));
    const d = side / Math.min(2048, Math.max(cells, Math.ceil((128 * side) / small)));
    cellM = d;
    const pad = d / 2;
    const grid = { x0: xmin - pad, y0: ymin - pad, dx: d, dy: d, nx: Math.ceil((xmax - xmin + 2 * pad) / d), ny: Math.ceil((ymax - ymin + 2 * pad) / d) };
    const sa = classifyAll(A, grid);
    const sb = classifyAll(Bp, grid);
    const cell = d * d;
    let bothLow = 0;
    let bothHigh = 0;
    let eitherLow = 0;
    let eitherHigh = 0;
    for (let i = 0; i < sa.length; i += 1) {
      const x = sa[i];
      const y = sb[i];
      if (x === 1 && y === 1) bothLow += cell;
      if (x && y) bothHigh += cell;
      if (x === 1 || y === 1) eitherLow += cell;
      if (x || y) eitherHigh += cell;
    }
    // The exact areas tighten the grid's counts: the shared part is no larger than either
    // region, and what either covers is a + b less what both cover.
    both = interval(Math.max(bothLow, areaA + areaB - eitherHigh, 0), Math.min(bothHigh, areaA, areaB, areaA + areaB - eitherLow));
  }
  const either = interval(areaA + areaB - both.high, areaA + areaB - both.low);
  return {
    a: areaA,
    b: areaB,
    cell_m: cellM,
    exact: !!exact,
    both,
    either,
    of_a: interval(both.low / areaA, Math.min(1, both.high / areaA)),
    of_b: interval(both.low / areaB, Math.min(1, both.high / areaB)),
    jaccard: interval(both.low / either.high, Math.min(1, both.high / either.low)),
  };
}
