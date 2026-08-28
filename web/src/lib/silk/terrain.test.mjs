/**
 * Tests for `terrain.js`.
 *
 * Each block below targets a specific way this module could be wrong in a way that still *looks*
 * right on a page — which is the only kind of bug that matters here, since a terrain map that is
 * subtly mirrored or quietly over-confident renders perfectly and reads as authoritative.
 *
 * The failure modes under test:
 *
 * 1. **North/south inversion.** Row 0 of a tile grid is north, so latitude runs backwards through
 *    the array. Getting this wrong mirrors the terrain about its centre line and is invisible
 *    without a known-asymmetric fixture.
 * 2. **Invented ground.** A gap in the raster must propagate as `unknown`, never as sea level.
 * 3. **Constant error bars.** Steep and flat ground are not known to the same precision; a fixed
 *    half-width would be false confidence exactly where terrain is hardest.
 * 4. **Averaging disagreement.** Two DEMs that do not overlap must widen, not meet in the middle.
 * 5. **Picking a class at a boundary.** A sample whose band straddles a threshold must return both
 *    classes, not whichever side the midpoint fell.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { UNIT, cell, unknown, isUnknown, width, mid } from "./cell.js";
import {
  TILE_SIZE,
  RGB_QUANTUM_M,
  AGREEMENT,
  TERRAIN_CLASSES,
  lngLatToTile,
  tileToLngLat,
  metresPerPixel,
  decodeTerrainRgb,
  heightmapFrom,
  contains,
  sampleHeightmap,
  slopeAt,
  elevationCell,
  fuseElevation,
  classesAt,
  classifyRGB,
} from "./terrain.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/**
 * A 3×3 raster over a 0.02° square, with elevation rising strictly northward.
 *
 * Row 0 (northernmost) is 300 m, row 2 (southernmost) is 100 m. Asymmetric on purpose: a
 * north/south inversion swaps 300 and 100 and every other assertion still passes.
 */
function risingNorth() {
  return heightmapFrom({
    data: new Float64Array([300, 300, 300, 200, 200, 200, 100, 100, 100]),
    width: 3,
    height: 3,
    north: -17.81,
    south: -17.83,
    west: 31.02,
    east: 31.04,
    stepM: 1000,
    demFloorM: 1,
    source: "fixture",
  });
}

/** Same geometry, rising eastward instead, for the aspect assertions. */
function risingEast() {
  return heightmapFrom({
    data: new Float64Array([100, 200, 300, 100, 200, 300, 100, 200, 300]),
    width: 3,
    height: 3,
    north: -17.81,
    south: -17.83,
    west: 31.02,
    east: 31.04,
    stepM: 1000,
    demFloorM: 1,
    source: "fixture",
  });
}

/** Dead flat, for the "no aspect on level ground" case and the narrow-band case. */
function flat(h = 1400) {
  return heightmapFrom({
    data: new Float64Array(9).fill(h),
    width: 3,
    height: 3,
    north: -17.81,
    south: -17.83,
    west: 31.02,
    east: 31.04,
    stepM: 1000,
    demFloorM: 1,
    source: "fixture",
  });
}

const CENTRE = { lat: -17.82, lng: 31.03 };

// ---------------------------------------------------------------------------
// Tile arithmetic
// ---------------------------------------------------------------------------

test("lngLatToTile and tileToLngLat round-trip through a tile's north-west corner", () => {
  const z = 12;
  const t = lngLatToTile(31.03, -17.82, z);
  const corner = tileToLngLat(t.x, t.y, z);

  // The corner is north-west of the point it contains: greater latitude, lesser longitude.
  assert.ok(corner.lat >= -17.82, `corner lat ${corner.lat} should be north of the point`);
  assert.ok(corner.lng <= 31.03, `corner lng ${corner.lng} should be west of the point`);

  // And re-tiling the corner lands back on the same tile.
  const again = lngLatToTile(corner.lng + 1e-9, corner.lat - 1e-9, z);
  assert.equal(again.x, t.x);
  assert.equal(again.y, t.y);
});

test("tile indices stay inside the 2^z grid at the antimeridian and equator", () => {
  const z = 4;
  const n = 2 ** z;
  for (const [lng, lat] of [[-180, 0], [179.999, 0], [0, 0], [0, 85], [0, -85]]) {
    const t = lngLatToTile(lng, lat, z);
    assert.ok(t.x >= 0 && t.x < n, `x ${t.x} out of range at ${lng},${lat}`);
    assert.ok(t.y >= 0 && t.y < n, `y ${t.y} out of range at ${lng},${lat}`);
  }
});

test("metresPerPixel shrinks with latitude and halves with each zoom level", () => {
  const eq = metresPerPixel(0, 12);
  const mid50 = metresPerPixel(50, 12);
  assert.ok(mid50 < eq, "a pixel covers less ground away from the equator");

  // cos(50°) ≈ 0.643.
  assert.ok(Math.abs(mid50 / eq - Math.cos((50 * Math.PI) / 180)) < 1e-9);

  assert.ok(Math.abs(metresPerPixel(0, 13) * 2 - eq) < 1e-9, "one zoom level halves the scale");

  // Sanity against the published figure: ~156.5 m/px at the equator, zoom 0, 256 px tiles.
  assert.ok(Math.abs(metresPerPixel(0, 0) - 40075016.686 / TILE_SIZE) < 1e-6);
});

test("decodeTerrainRgb matches Mapbox's documented anchors", () => {
  // All-zero is the format's floor.
  assert.equal(decodeTerrainRgb(0, 0, 0), -10000);
  // One blue step is one quantum.
  assert.ok(Math.abs(decodeTerrainRgb(0, 0, 1) - (-10000 + RGB_QUANTUM_M)) < 1e-9);
  // A green step is 256 quanta.
  assert.ok(Math.abs(decodeTerrainRgb(0, 1, 0) - (-10000 + 25.6)) < 1e-9);
});

// ---------------------------------------------------------------------------
// Failure mode 1: north/south inversion
// ---------------------------------------------------------------------------

test("sampleHeightmap reads row 0 as north, not south", () => {
  const hm = risingNorth();

  // Near the northern edge the fixture is 300 m; near the southern edge it is 100 m. If latitude
  // were run forward through the array these two would be swapped and every other test would still
  // pass.
  const north = sampleHeightmap(hm, hm.north, 31.03);
  const south = sampleHeightmap(hm, hm.south, 31.03);

  assert.ok(Math.abs(north - 300) < 1e-9, `north edge read ${north}, expected 300`);
  assert.ok(Math.abs(south - 100) < 1e-9, `south edge read ${south}, expected 100`);
});

test("sampleHeightmap interpolates linearly between rows", () => {
  const hm = risingNorth();
  // Exactly on the centre row.
  assert.ok(Math.abs(sampleHeightmap(hm, -17.82, 31.03) - 200) < 1e-9);
  // A quarter of the way down from north: between the 300 and 200 rows, so 250.
  const quarter = hm.north - (hm.north - hm.south) * 0.25;
  assert.ok(Math.abs(sampleHeightmap(hm, quarter, 31.03) - 250) < 1e-9);
});

test("contains and sampleHeightmap agree about the footprint", () => {
  const hm = risingNorth();
  assert.equal(contains(hm, -17.82, 31.03), true);
  assert.equal(contains(hm, -17.9, 31.03), false, "south of the footprint");
  assert.equal(contains(hm, -17.82, 31.5), false, "east of the footprint");
  assert.equal(sampleHeightmap(hm, -17.9, 31.03), null);
  assert.equal(sampleHeightmap(hm, -17.82, 31.5), null);
});

// ---------------------------------------------------------------------------
// Failure mode 2: invented ground
// ---------------------------------------------------------------------------

test("a gap in the raster yields null, never sea level", () => {
  const hm = heightmapFrom({
    data: new Float64Array([300, NaN, 300, 200, 200, 200, 100, 100, 100]),
    width: 3,
    height: 3,
    north: -17.81,
    south: -17.83,
    west: 31.02,
    east: 31.04,
    stepM: 1000,
  });
  // The gap is in the northern row; sampling near it must decline rather than treating NaN as 0.
  const near = sampleHeightmap(hm, hm.north, 31.03);
  assert.equal(near, null, "a missing neighbour must not be interpolated as zero");
});

test("elevationCell over a gap or outside the footprint is unknown", () => {
  const hm = risingNorth();
  assert.equal(isUnknown(elevationCell(hm, -17.95, 31.03)), true);

  const holed = heightmapFrom({
    data: new Float64Array([NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN]),
    width: 3,
    height: 3,
    north: -17.81,
    south: -17.83,
    west: 31.02,
    east: 31.04,
    stepM: 1000,
  });
  const c = elevationCell(holed, CENTRE.lat, CENTRE.lng);
  assert.equal(isUnknown(c), true);
  assert.equal(c.unit, UNIT.METRES);
});

test("heightmapFrom rejects malformed geometry rather than accepting it quietly", () => {
  const base = {
    data: new Float64Array(9),
    width: 3,
    height: 3,
    north: -17.81,
    south: -17.83,
    west: 31.02,
    east: 31.04,
    stepM: 1000,
  };
  assert.throws(() => heightmapFrom({ ...base, data: new Float64Array(8) }), /does not match/);
  assert.throws(() => heightmapFrom({ ...base, north: -17.9 }), /must exceed south/);
  assert.throws(() => heightmapFrom({ ...base, east: 31.0 }), /must exceed west/);
});

// ---------------------------------------------------------------------------
// Slope and aspect
// ---------------------------------------------------------------------------

test("slopeAt recovers a known gradient", () => {
  const hm = risingNorth();
  // 100 m of rise per grid step, and stepM is 1000 m, so the gradient is 0.1.
  const g = slopeAt(hm, CENTRE.lat, CENTRE.lng);
  assert.ok(Math.abs(g.slope - 0.1) < 1e-9, `slope ${g.slope}, expected 0.1`);
  assert.ok(g.riseNorth > 0, "the fixture rises northward");
});

test("aspect points downhill, in compass degrees", () => {
  // Rising north means downhill is south: bearing 180.
  const north = slopeAt(risingNorth(), CENTRE.lat, CENTRE.lng);
  assert.ok(Math.abs(north.aspect - 180) < 1e-6, `aspect ${north.aspect}, expected 180`);

  // Rising east means downhill is west: bearing 270.
  const east = slopeAt(risingEast(), CENTRE.lat, CENTRE.lng);
  assert.ok(Math.abs(east.aspect - 270) < 1e-6, `aspect ${east.aspect}, expected 270`);
});

test("flat ground has no aspect rather than a north-facing one", () => {
  const g = slopeAt(flat(), CENTRE.lat, CENTRE.lng);
  assert.equal(g.slope, 0);
  assert.equal(g.aspect, null, "0 would read as 'north'; level ground faces nowhere");
});

test("slopeAt declines at the edge rather than returning a one-sided difference", () => {
  const hm = risingNorth();
  assert.equal(slopeAt(hm, hm.north, 31.03), null, "no northern neighbour exists here");
});

// ---------------------------------------------------------------------------
// Failure mode 3: constant error bars
// ---------------------------------------------------------------------------

test("a steep sample is known less precisely than a flat one", () => {
  const steep = elevationCell(risingNorth(), CENTRE.lat, CENTRE.lng);
  const level = elevationCell(flat(200), CENTRE.lat, CENTRE.lng);

  assert.ok(
    width(steep) > width(level),
    `steep band ${width(steep)} should exceed flat band ${width(level)}`,
  );
  // Both still centre on the right height.
  assert.ok(Math.abs(mid(steep) - 200) < 1e-6);
  assert.ok(Math.abs(mid(level) - 200) < 1e-6);
});

test("the band never falls below the encoding quantum", () => {
  // A flat map claiming perfect vertical accuracy still cannot beat the transport's 0.1 m step.
  const hm = heightmapFrom({
    data: new Float64Array(9).fill(50),
    width: 3,
    height: 3,
    north: -17.81,
    south: -17.83,
    west: 31.02,
    east: 31.04,
    stepM: 1000,
    demFloorM: 0,
  });
  const c = elevationCell(hm, CENTRE.lat, CENTRE.lng);
  assert.ok(width(c) >= 2 * RGB_QUANTUM_M - 1e-12, `band ${width(c)} is finer than the encoding`);
});

test("a coarse survey claim widens the band even on flat ground", () => {
  const coarse = heightmapFrom({
    data: new Float64Array(9).fill(50),
    width: 3,
    height: 3,
    north: -17.81,
    south: -17.83,
    west: 31.02,
    east: 31.04,
    stepM: 1000,
    demFloorM: 16, // roughly SRTM's stated vertical accuracy
  });
  const c = elevationCell(coarse, CENTRE.lat, CENTRE.lng);
  assert.ok(Math.abs(width(c) - 32) < 1e-9, `band ${width(c)}, expected 32`);
});

// ---------------------------------------------------------------------------
// Failure mode 4: averaging disagreement
// ---------------------------------------------------------------------------

test("two overlapping readings narrow to their intersection", () => {
  const a = cell(1400, 1420, UNIT.METRES);
  const b = cell(1410, 1440, UNIT.METRES);
  const f = fuseElevation(a, b);

  assert.equal(f.agreement, AGREEMENT.CONVERGENT);
  assert.equal(f.cell.lo, 1410);
  assert.equal(f.cell.hi, 1420);
  assert.ok(width(f.cell) < width(a) && width(f.cell) < width(b), "agreement narrows");
  assert.equal(f.gapM, 0);
});

test("two disjoint readings widen to the hull and never to the midpoint", () => {
  const a = cell(1400, 1410, UNIT.METRES);
  const b = cell(1450, 1460, UNIT.METRES);
  const f = fuseElevation(a, b);

  assert.equal(f.agreement, AGREEMENT.DISJOINT);
  assert.equal(f.cell.lo, 1400);
  assert.equal(f.cell.hi, 1460);
  assert.equal(f.gapM, 40, "the separation is the finding");

  // The failure this guards: a midpoint answer would be the *narrowest* band produced at the
  // moment the sources agree least.
  assert.ok(width(f.cell) > width(a) && width(f.cell) > width(b), "disagreement must widen");
});

test("fuseElevation is symmetric in its arguments", () => {
  const a = cell(1400, 1410, UNIT.METRES);
  const b = cell(1450, 1460, UNIT.METRES);
  const ab = fuseElevation(a, b);
  const ba = fuseElevation(b, a);
  assert.deepEqual(ab.cell, ba.cell);
  assert.equal(ab.agreement, ba.agreement);
  assert.equal(ab.gapM, ba.gapM);
});

test("an absent source is not evidence", () => {
  const a = cell(1400, 1420, UNIT.METRES);
  const u = unknown(UNIT.METRES);

  const one = fuseElevation(a, u);
  assert.equal(one.agreement, AGREEMENT.SINGLE);
  assert.deepEqual(one.cell, a, "the surviving source passes through unchanged");

  const other = fuseElevation(u, a);
  assert.equal(other.agreement, AGREEMENT.SINGLE);
  assert.deepEqual(other.cell, a);

  const neither = fuseElevation(u, u);
  assert.equal(neither.agreement, AGREEMENT.UNKNOWN);
  assert.equal(isUnknown(neither.cell), true);
});

test("touching bands count as agreement, not disagreement", () => {
  // Adjacent readings that share exactly one endpoint are consistent with each other.
  const f = fuseElevation(cell(1400, 1420, UNIT.METRES), cell(1420, 1450, UNIT.METRES));
  assert.equal(f.agreement, AGREEMENT.CONVERGENT);
  assert.equal(width(f.cell), 0);
});

// ---------------------------------------------------------------------------
// Failure mode 5: picking a class at a boundary
// ---------------------------------------------------------------------------

test("a band straddling a class boundary returns both classes", () => {
  // The grass/scrub boundary sits at 0.35 of the local range. With a 1000 m range and a floor of 0,
  // that is 350 m. A DEM claiming ±20 m at 350 m spans both sides of it.
  const hm = heightmapFrom({
    data: new Float64Array(9).fill(350),
    width: 3,
    height: 3,
    north: -17.81,
    south: -17.83,
    west: 31.02,
    east: 31.04,
    stepM: 1000,
    demFloorM: 20,
  });
  const classes = classesAt(hm, CENTRE.lat, CENTRE.lng, { floorM: 0, rangeM: 1000 });

  assert.ok(classes.includes("grass"), `expected grass in ${JSON.stringify(classes)}`);
  assert.ok(classes.includes("scrub"), `expected scrub in ${JSON.stringify(classes)}`);
  assert.ok(classes.length >= 2, "the boundary is unresolved and the answer should say so");
});

test("a confident sample well inside one band returns one class", () => {
  const hm = heightmapFrom({
    data: new Float64Array(9).fill(150), // 0.15 of a 1000 m range: squarely grass/forest territory
    width: 3,
    height: 3,
    north: -17.81,
    south: -17.83,
    west: 31.02,
    east: 31.04,
    stepM: 1000,
    demFloorM: 1,
  });
  const classes = classesAt(hm, CENTRE.lat, CENTRE.lng, { floorM: 0, rangeM: 1000 });
  assert.ok(classes.length >= 1, "a resolved sample still names something");
  assert.ok(!classes.includes("snow"), "0.15 of the range is not snow");
  assert.ok(!classes.includes("deep water"), "above the waterline is not water");
});

test("classesAt returns nothing outside the raster rather than guessing", () => {
  const hm = risingNorth();
  assert.deepEqual(classesAt(hm, -17.95, 31.03, { floorM: 0, rangeM: 1000 }), []);
});

test("classesAt declines when the caller supplies no local range", () => {
  // A zero range means every class boundary collapses onto one elevation; there is nothing to say.
  const hm = flat(200);
  assert.deepEqual(classesAt(hm, CENTRE.lat, CENTRE.lng, { floorM: 200, rangeM: 0 }), []);
});

test("the class table is ordered and its bands cover the range without a hole", () => {
  // Guards against an edit that leaves a gap, which would make some elevations classless and look
  // like missing data rather than a table bug.
  const covered = [];
  for (let x = 0; x <= 1; x += 0.01) {
    const hit = TERRAIN_CLASSES.some((c) => x >= c.lo && x <= c.hi);
    if (!hit) covered.push(x.toFixed(2));
  }
  assert.deepEqual(covered, [], `elevations with no class: ${covered.join(", ")}`);
});

// ---------------------------------------------------------------------------
// Land cover from satellite RGB
// ---------------------------------------------------------------------------

test("classifyRGB separates the obvious cases", () => {
  const water = classifyRGB(20, 40, 110);
  assert.ok(water.water > water.veg && water.water > water.snow, "dark blue reads as water");

  const veg = classifyRGB(40, 130, 45);
  assert.ok(veg.veg > veg.water && veg.veg > veg.sand, "green reads as vegetation");

  const snow = classifyRGB(245, 248, 250);
  assert.ok(snow.snow > snow.veg, "bright and desaturated reads as snow");

  const sand = classifyRGB(220, 195, 130);
  assert.ok(sand.sand > sand.water, "warm and bright reads as sand");
});

test("classifyRGB returns fractions on [0,1], never a label", () => {
  for (const [r, g, b] of [[0, 0, 0], [255, 255, 255], [128, 128, 128], [255, 0, 0]]) {
    const c = classifyRGB(r, g, b);
    for (const [k, v] of Object.entries(c)) {
      assert.ok(Number.isFinite(v), `${k} at ${r},${g},${b} is not finite`);
      assert.ok(v >= 0 && v <= 1, `${k} = ${v} at ${r},${g},${b} is outside [0,1]`);
    }
  }
});

test("failing two conditions does not pass one: dark saturated pixels are not snow", () => {
  // Regression. Snow is bright AND desaturated, and the first draft multiplied the two shortfalls
  // without clamping them: dark blue water failed both conditions, the two negatives cancelled,
  // and it scored a perfect 1.0 for snow. A lake rendered as a snowfield looks entirely plausible
  // on a map, which is why this gets its own test rather than living inside the case above.
  for (const [r, g, b] of [[20, 40, 110], [0, 0, 255], [10, 60, 10], [40, 130, 45]]) {
    const c = classifyRGB(r, g, b);
    assert.ok(c.snow < 0.5, `${r},${g},${b} scored ${c.snow} for snow`);
  }

  // And the genuine article still reads as snow.
  assert.ok(classifyRGB(245, 248, 250).snow > 0.5);
});

test("a mixed pixel stays mixed rather than collapsing to its largest share", () => {
  // The donor's own comment: rounding these to integers "forces snow pixels to decode as 100 %
  // water". A pixel that is partly two things must report both.
  const c = classifyRGB(150, 160, 120);
  const nonZero = Object.values(c).filter((v) => v > 0.01).length;
  assert.ok(nonZero >= 2, `expected a mixture, got ${JSON.stringify(c)}`);
});
