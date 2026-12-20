import { test } from "node:test";
import assert from "node:assert/strict";

import { distanceM } from "../silk/geodesy.js";
import { cellRect, heightAt, heightRange, ramp, skyDirection, thin, toLocal, triangles, windToward } from "./geometry.js";

const place = { latitude: -24.6545, longitude: 25.9086 };
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

test("north is −z and east is +x, in metres", () => {
  const n = toLocal(place, place.latitude + 0.01, place.longitude);
  const e = toLocal(place, place.latitude, place.longitude + 0.01);
  assert.ok(n.z < 0 && Math.abs(n.x) < 1e-9);
  assert.ok(e.x > 0 && Math.abs(e.z) < 1e-9);
  near(-n.z, 1113.2, 0.1, "0.01° of latitude");
});

test("the flat sheet agrees with the great circle to two parts in a thousand over 30 km", () => {
  for (const [dLat, dLon] of [[0.2, 0.0], [0.0, 0.25], [0.15, -0.2], [-0.2, 0.2]]) {
    const p = { latitude: place.latitude + dLat, longitude: place.longitude + dLon };
    const flat = Math.hypot(...Object.values(toLocal(place, p.latitude, p.longitude)));
    const great = distanceM(place, p);
    // The sheet's metres per degree are the sphere's mean; geodesy.js uses the same sphere.
    assert.ok(Math.abs(flat - great) / great < 2e-3, `${dLat},${dLon}: ${flat} against ${great}`);
  }
});

const raster = () => {
  // 5 wide, 4 tall; row 0 is the north row. One sample is missing.
  const data = new Float32Array(20).map((_, k) => 100 + k);
  data[7] = NaN;
  return { data, width: 5, height: 4, north: place.latitude + 0.01, south: place.latitude - 0.01, west: place.longitude - 0.01, east: place.longitude + 0.01 };
};

test("thinning keeps the raster's edges, skips samples and averages none", () => {
  const all = thin(raster(), place, 160);
  assert.deepEqual([all.cols, all.rows, all.stride], [5, 4, 1]);
  assert.equal(all.h[0], 100);
  assert.ok(Number.isNaN(all.h[7]));
  assert.ok(all.x[0] < 0 && all.x[4] > 0 && all.z[0] < 0 && all.z[3] > 0, "west and north are negative");

  const coarse = thin(raster(), place, 3);
  assert.equal(coarse.stride, 2);
  assert.deepEqual([coarse.cols, coarse.rows], [3, 3], "columns 0, 2, 4 and rows 0, 2, 3");
  assert.deepEqual([...coarse.h], [100, 102, 104, 110, 112, 114, 115, 117, 119], "every value is a sample of the raster");
});

test("a missing sample leaves a hole: no triangle touches it", () => {
  const grid = thin(raster(), place);
  const index = triangles(grid);
  assert.equal(index.length % 3, 0);
  assert.ok(!index.includes(7));
  // 4 × 3 cells, and the four that share the missing corner are left out.
  assert.equal(index.length / 6, 12 - 4);
  assert.deepEqual(heightRange(grid), { low: 100, high: 119 });
});

test("a height is read from the nearest sample, and not at all outside the grid or at a hole", () => {
  const grid = thin(raster(), place);
  assert.equal(heightAt(grid, grid.x[0], grid.z[0]), 100);
  assert.equal(heightAt(grid, grid.x[4] - 1, grid.z[3] - 1), 119);
  assert.equal(heightAt(grid, grid.x[2], grid.z[1]), null, "the missing sample");
  assert.equal(heightAt(grid, grid.x[4] + 50, 0), null);
  assert.equal(heightRange({ h: new Float32Array([NaN, NaN]) }), null);
});

test("the sky: north on the horizon, east, and straight up", () => {
  const n = skyDirection(0, 0);
  const e = skyDirection(90, 0);
  const up = skyDirection(123, 90);
  near(n.z, -1, 1e-12, "north"); near(n.x, 0, 1e-12, "north x");
  near(e.x, 1, 1e-12, "east"); near(e.z, 0, 1e-12, "east z");
  near(up.y, 1, 1e-12, "zenith");
  const d = skyDirection(217, 34);
  near(Math.hypot(d.x, d.y, d.z), 1, 1e-12, "a unit vector");
});

test("a wind from the north is drawn going south", () => {
  const s = windToward(0);
  near(s.z, 1, 1e-12, "south"); near(s.x, 0, 1e-12, "south x");
  const w = windToward(90); // from the east, going west
  near(w.x, -1, 1e-12, "west");
});

test("a weather cell keeps its ground extent, less the gap round it", () => {
  const cell = { latitude: place.latitude, longitude: place.longitude, height_deg: 0.070299, width_deg: 0.0774 };
  const r = cellRect(place, cell, 0.12);
  near(r.x, 0, 1e-9, "centred"); near(r.z, 0, 1e-9, "centred");
  near(r.depth, 0.070299 * 111320 * 0.88, 0.5, "depth");
  assert.ok(r.width < 0.0774 * 111320 * 0.88, "a degree of longitude is shorter away from the equator");
  assert.equal(cellRect(place, cell, 0).depth > r.depth, true);
});

test("the colour scale is clamped, and a scale with no width is its middle", () => {
  assert.deepEqual(ramp(-5, 0, 10), ramp(0, 0, 10));
  assert.deepEqual(ramp(99, 0, 10), ramp(10, 0, 10));
  assert.deepEqual(ramp(7, 7, 7), ramp(5, 0, 10));
  for (const c of ramp(3.3, 0, 10)) assert.ok(c >= 0 && c <= 1);
});
