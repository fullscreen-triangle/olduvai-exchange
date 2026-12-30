/**
 * Which ground a region holds: points, pixels, blocks, and where to sample it.
 *
 * - `contains(feature, point)`: whether a point is inside a polygonal region (holes excluded).
 * - `maskGrid(grid, feature)`: which pixels of a raster have their centre inside.
 * - `blocksInside(mask, …)`: which square blocks of that raster lie wholly inside.
 * - `samplePoints(feature, spacing_m, max)`: points inside the region at a source's spacing,
 *   for sources that answer for one point at a time.
 *
 * ⚠️ Containment is decided in longitude and latitude with edges straight there. For a field
 * this is the same as on the ground to well under a pixel; it is not right for a region
 * hundreds of kilometres across.
 */

import { metresPerDegree, lonDiff } from "./geodesy.js";
import { bbox, centroid, polygonsOf } from "./shapes.js";

/** Ray casting: whether `[x, y]` is inside a closed ring. */
export function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether a point is inside a polygonal region; `false` for a point or a line region. */
export function contains(feature, point) {
  for (const rings of polygonsOf(feature.geometry ?? feature)) {
    const lon0 = rings[0][0][0];
    const x = lonDiff(lon0, point[0]);
    const local = (ring) => ring.map((p) => [lonDiff(lon0, p[0]), p[1]]);
    if (!inRing(local(rings[0]), x, point[1])) continue;
    let inHole = false;
    for (let k = 1; k < rings.length && !inHole; k += 1) inHole = inRing(local(rings[k]), x, point[1]);
    if (!inHole) return true;
  }
  return false;
}

/**
 * A mask of a raster: 1 where a pixel's centre is inside the region, else 0.
 *
 * `grid` is `{width, height, at(i, j)}` where `at` gives `[lon, lat]` of the centre of the
 * pixel in row `i`, column `j`. Returns a `Uint8Array` of `width × height`, row by row, and
 * `count`, the pixels inside.
 */
export function maskGrid({ width, height, at }, feature) {
  const mask = new Uint8Array(width * height);
  const polys = polygonsOf(feature.geometry);
  if (!polys.length) return { mask, count: 0 };
  const [w, s, e, n] = bbox(feature.geometry);
  let count = 0;
  for (let i = 0; i < height; i += 1) {
    for (let j = 0; j < width; j += 1) {
      const p = at(i, j);
      if (p[0] < w || p[0] > e || p[1] < s || p[1] > n) continue;
      if (contains(feature, p)) {
        mask[i * width + j] = 1;
        count += 1;
      }
    }
  }
  return { mask, count };
}

/**
 * Which blocks of side `size` lie wholly inside a mask. Blocks are laid from pixel
 * `(offset, offset)`, `floor((dim − 2·offset) / size)` to a side, as a block test lays them on
 * the interior of a window. Returns `{inside: Uint8Array, w, h, count}`.
 */
export function blocksInside(mask, width, height, size, offset = 1) {
  const w = Math.floor((width - 2 * offset) / size);
  const h = Math.floor((height - 2 * offset) / size);
  const inside = new Uint8Array(w * h);
  let count = 0;
  for (let r = 0; r < h; r += 1) {
    for (let c = 0; c < w; c += 1) {
      let all = 1;
      for (let i = 0; i < size && all; i += 1) {
        const row = (offset + r * size + i) * width + offset + c * size;
        for (let j = 0; j < size; j += 1) {
          if (!mask[row + j]) {
            all = 0;
            break;
          }
        }
      }
      inside[r * w + c] = all;
      count += all;
    }
  }
  return { inside, w, h, count };
}

/**
 * Points inside a region at a source's spacing, for a source that answers for one point.
 *
 * A grid of `spacing_m` is laid over the region; its nodes inside are the cells the region
 * spans (`spans`). When more than `max` are inside, `max` of them are chosen far apart from
 * each other, starting from the one nearest the centroid. A region smaller than one cell is
 * read at one point inside it. Returns `{points, spans}`.
 */
export function samplePoints(feature, spacing_m, max = 4) {
  if (feature.geometry.type === "Point") return { points: [feature.geometry.coordinates], spans: 1 };
  const verts = feature.geometry.type === "LineString" ? feature.geometry.coordinates : null;
  if (verts) {
    // A path is read at its vertices, thinned to the spacing.
    const kept = [verts[0]];
    for (const p of verts.slice(1)) {
      const last = kept[kept.length - 1];
      const m = metresPerDegree(p[1]);
      if (Math.hypot(lonDiff(last[0], p[0]) * m.lon, (p[1] - last[1]) * m.lat) >= spacing_m) kept.push(p);
    }
    return { points: spread(kept, max, centroid(feature.geometry)), spans: kept.length };
  }
  const [w, s, e, n] = bbox(feature.geometry);
  const c = centroid(feature.geometry);
  const m = metresPerDegree(c[1]);
  let step = spacing_m;
  for (let round = 0; round < 8; round += 1) {
    const dLon = step / m.lon;
    const dLat = step / m.lat;
    const nodes = [];
    // Nodes on a grid anchored at the centroid, so a small region keeps its middle.
    const i0 = Math.floor((s - c[1]) / dLat);
    const i1 = Math.ceil((n - c[1]) / dLat);
    const j0 = Math.floor(lonDiff(c[0], w) / dLon);
    const j1 = Math.ceil(lonDiff(c[0], e) / dLon);
    for (let i = i0; i <= i1; i += 1) {
      for (let j = j0; j <= j1; j += 1) {
        const p = [c[0] + j * dLon, c[1] + i * dLat];
        if (contains(feature, p)) nodes.push(p);
      }
    }
    if (nodes.length) return { points: spread(nodes, max, c), spans: round === 0 ? nodes.length : 1 };
    step /= 2;
  }
  return { points: [c], spans: 1 };
}

/** `max` of `nodes` far apart: the one nearest `start`, then each farthest from those chosen. */
function spread(nodes, max, start) {
  if (nodes.length <= max) return nodes;
  const m = metresPerDegree(start[1]);
  const d2 = (a, b) => (lonDiff(a[0], b[0]) * m.lon) ** 2 + ((a[1] - b[1]) * m.lat) ** 2;
  let first = 0;
  for (let i = 1; i < nodes.length; i += 1) if (d2(nodes[i], start) < d2(nodes[first], start)) first = i;
  const chosen = [nodes[first]];
  const near = nodes.map((p) => d2(p, nodes[first]));
  while (chosen.length < max) {
    let far = 0;
    for (let i = 1; i < nodes.length; i += 1) if (near[i] > near[far]) far = i;
    chosen.push(nodes[far]);
    for (let i = 0; i < nodes.length; i += 1) near[i] = Math.min(near[i], d2(nodes[i], nodes[far]));
  }
  return chosen;
}
