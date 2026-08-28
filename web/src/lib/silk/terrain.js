/**
 * Terrain as a second opinion about the ground.
 *
 * Ported from `physics/buhera-west/couloir/src/components/terrain/` — `mapbox.js` for the
 * Terrain-RGB decode and `terrainSampling.js` for bilinear sampling, slope, and classification.
 * The extraction decisions, including what was left behind and what replaces it, are recorded in
 * `notes/42-terrain-engine-extraction.md`.
 *
 * # ⭐ Why a second elevation source at all
 *
 * `lib/api/elevation.js` already reads Open-Meteo's DEM at a measured 0.00106° step — about 90 m,
 * 3-arc-second. That gives an elevation number. A number is not a fact about the ground; it is one
 * provider's opinion, and quoting it alone reports a confidence nobody earned.
 *
 * Mapbox Terrain-RGB is a different DEM, resampled from different underlying surveys, delivered as
 * PNG tiles. Two independent readings of the same pixel is the `TRIANGLE` rule from `probes.js`
 * applied to the ground: when they overlap, the intersection is a band narrower than either source
 * could justify alone; when they do not, that disagreement is the finding, and `fuseElevation`
 * widens rather than picking a winner.
 *
 * ⚠️ **Neither source is authoritative.** There is no branch here that prefers Mapbox because it
 * is finer-grained. Tile resolution is what the raster resolves, not what the ground was measured
 * at — a z14 pixel is ~9.5 m wide and may still carry a value interpolated from a 90 m survey.
 * `heightmapFrom` records `stepM` and the caller supplies `demFloorM` separately for exactly this
 * reason: the two numbers are different claims and the code refuses to conflate them.
 *
 * # ⭐ Classification returns a set
 *
 * The donor's `classifyAt` picks one of `deep water / shoreline / grass / forest / scrub / rock /
 * snow` from hard thresholds, so a sample at 0.3499 is grass and one at 0.3501 is forest, with
 * nothing recording that the DEM's own error bar spans both. That is the point-mistaken-for-a-band
 * confusion this whole directory exists to refuse.
 *
 * `classesAt` returns **every class whose band overlaps the elevation cell**. One name means the
 * terrain resolved it. Three mean it did not, and the page can say so instead of flickering
 * between labels across adjacent pixels.
 *
 * # ⚠️ What is deliberately absent
 *
 * - **No procedural terrain.** The donor carries an Ashima simplex 3D port and an fBm + ridge +
 *   terrace chain so it can render plausible ground where no DEM loaded. Nothing here invents
 *   elevation: a hole in the raster becomes `unknown(UNIT.METRES)`, which composes and ranks like
 *   any other cell and never wins a separation test.
 * - **No `findSpawnPoint`.** It called `Math.random()` up to 200 times looking for a walkable
 *   spot. This directory's purity contract forbids an RNG; the caller names the point it wants.
 * - **No clock, no network, no canvas.** Every function here is a pure function of its arguments.
 *   Tile fetching and PNG decoding live in `lib/api/mapboxTerrain.js`, which is the acquisition
 *   boundary; everything below takes a plain heightmap object and could be handed one built from
 *   any source.
 */

import { UNIT, cell, unknown, isUnknown, intersect } from "./cell.js";

/** Mapbox Terrain-RGB tiles are 256×256. */
export const TILE_SIZE = 256;

/** Earth's equatorial circumference in metres, as used by the Web Mercator pixel scale. */
export const EARTH_CIRCUMFERENCE_M = 40075016.686;

/**
 * The narrowest elevation band this module will report, in metres.
 *
 * ⚠️ Not a tolerance chosen for looks. Terrain-RGB quantises elevation to 0.1 m per encoding step
 * (`(R·65536 + G·256 + B) · 0.1`), so a decoded height is already a 0.1 m-wide band before any
 * other error enters. A cell narrower than the encoding's own step would be claiming precision the
 * transport does not carry.
 */
export const RGB_QUANTUM_M = 0.1;

/**
 * Vertical error attributed to horizontal sampling, as a fraction of local relief per sample step.
 *
 * A DEM value describes a cell, not a point, so asking for the elevation between two samples means
 * accepting that the ground inside that cell may deviate by roughly the local gradient times half
 * the step. This turns a slope into a half-width, which is the honest way to answer "how high is
 * it here" from a grid.
 */
export const SLOPE_WIDENING = 0.5;

// ---------------------------------------------------------------------------
// Web Mercator tile arithmetic
//
// Ported verbatim from the donor's `mapbox.js`. These are exact, standard, and have no error term
// of their own — they map coordinates to the tile grid Mapbox serves.
// ---------------------------------------------------------------------------

/** Which tile at zoom `z` contains this coordinate. Returns fractional-free integer tile indices. */
export function lngLatToTile(lng, lat, z) {
  const n = 2 ** z;
  const latRad = (lat * Math.PI) / 180;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  return { x, y, z };
}

/** The north-west corner of a tile, in degrees. Inverse of `lngLatToTile` at the corner. */
export function tileToLngLat(x, y, z) {
  const n = 2 ** z;
  const lng = (x / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  return { lng, lat: (latRad * 180) / Math.PI };
}

/**
 * Ground metres covered by one raster pixel at this latitude and zoom.
 *
 * Web Mercator's scale is latitude-dependent, so this shrinks with `cos(lat)`. It is what converts
 * a pixel step into the `stepM` a heightmap reports.
 */
export function metresPerPixel(lat, zoom) {
  return (
    (EARTH_CIRCUMFERENCE_M * Math.cos((lat * Math.PI) / 180)) /
    (TILE_SIZE * 2 ** zoom)
  );
}

/**
 * Decode one Terrain-RGB pixel to metres above sea level.
 *
 * Mapbox's documented encoding, carried across from the donor unchanged. The -10000 offset lets
 * the format represent bathymetry; the 0.1 factor is the quantum recorded in `RGB_QUANTUM_M`.
 */
export function decodeTerrainRgb(r, g, b) {
  return -10000 + (r * 65536 + g * 256 + b) * 0.1;
}

// ---------------------------------------------------------------------------
// Heightmap construction and sampling
// ---------------------------------------------------------------------------

/**
 * Wrap a decoded elevation raster in the geometry needed to address it by coordinate.
 *
 * `data` is metres above sea level in row-major order, row 0 northernmost — the layout a stitched
 * tile grid already has. Nothing is normalised: the donor rescaled to [0,1] because a GPU shader
 * wanted it, and rescaling here would mean every consumer had to carry `floorM`/`rangeM` around to
 * recover a real height. Metres stay metres.
 *
 * `demFloorM` is the caller's claim about the underlying survey's vertical accuracy, kept separate
 * from `stepM` (the raster's horizontal step) because they are different assertions — see the note
 * on tile resolution in this file's header.
 */
export function heightmapFrom({
  data,
  width,
  height,
  north,
  south,
  west,
  east,
  stepM,
  demFloorM = RGB_QUANTUM_M,
  source = "unknown",
}) {
  if (!data || data.length !== width * height) {
    throw new Error(
      `heightmap: data length ${data ? data.length : "null"} does not match ${width}×${height}`,
    );
  }
  if (!(north > south)) {
    throw new Error(`heightmap: north ${north} must exceed south ${south}`);
  }
  if (!(east > west)) {
    throw new Error(`heightmap: east ${east} must exceed west ${west}`);
  }
  return Object.freeze({
    data,
    width,
    height,
    north,
    south,
    west,
    east,
    stepM,
    demFloorM,
    source,
  });
}

/** True when the coordinate falls inside the heightmap's footprint. */
export function contains(hm, lat, lng) {
  return lat <= hm.north && lat >= hm.south && lng >= hm.west && lng <= hm.east;
}

/**
 * Bilinear elevation at a coordinate, in metres, or `null` when outside the footprint.
 *
 * ⚠️ Row 0 is north, so latitude runs *backwards* through the array — `v` is measured downward
 * from `north`. The donor made the same inversion for the same reason and commented it; getting it
 * wrong mirrors the terrain about its own centre line, which looks entirely plausible and is
 * completely wrong.
 *
 * A non-finite sample (the caller's marker for a gap in the raster) makes the whole interpolation
 * non-finite rather than being treated as zero. Sea level is a real elevation; missing data is not.
 */
export function sampleHeightmap(hm, lat, lng) {
  if (!contains(hm, lat, lng)) return null;

  const u = (lng - hm.west) / (hm.east - hm.west);
  const v = (hm.north - lat) / (hm.north - hm.south);

  const fx = Math.min(Math.max(u, 0), 1) * (hm.width - 1);
  const fy = Math.min(Math.max(v, 0), 1) * (hm.height - 1);

  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(hm.width - 1, x0 + 1);
  const y1 = Math.min(hm.height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const h00 = hm.data[y0 * hm.width + x0];
  const h10 = hm.data[y0 * hm.width + x1];
  const h01 = hm.data[y1 * hm.width + x0];
  const h11 = hm.data[y1 * hm.width + x1];

  if (
    !Number.isFinite(h00) ||
    !Number.isFinite(h10) ||
    !Number.isFinite(h01) ||
    !Number.isFinite(h11)
  ) {
    return null;
  }

  const h0 = h00 * (1 - tx) + h10 * tx;
  const h1 = h01 * (1 - tx) + h11 * tx;
  return h0 * (1 - ty) + h1 * ty;
}

/**
 * Slope and aspect at a coordinate, from a central difference over one raster step.
 *
 * `slope` is the tangent of the ground angle — rise over run, dimensionless, so 0.1 is about 5.7°.
 * The donor returned a normal-vector quantity on [0,1]; a tangent is reported instead because it
 * is the number a person can check against a map contour, and because `elevationCell` needs a real
 * gradient to convert into a half-width.
 *
 * `aspect` is the compass bearing the slope faces, in degrees clockwise from north. On flat ground
 * it is `null` rather than 0 — a level surface faces no direction, and 0 would read as "north".
 *
 * Returns `null` when any of the four neighbours falls outside the footprint or is missing, since
 * a one-sided difference at an edge is a different measurement wearing the same name.
 */
export function slopeAt(hm, lat, lng) {
  const stepDegLat = ((hm.north - hm.south) / (hm.height - 1)) || 0;
  const stepDegLng = ((hm.east - hm.west) / (hm.width - 1)) || 0;

  const hN = sampleHeightmap(hm, lat + stepDegLat, lng);
  const hS = sampleHeightmap(hm, lat - stepDegLat, lng);
  const hE = sampleHeightmap(hm, lat, lng + stepDegLng);
  const hW = sampleHeightmap(hm, lat, lng - stepDegLng);

  if (hN === null || hS === null || hE === null || hW === null) return null;

  // Ground distance spanned by the central difference: two steps, each `stepM` wide.
  const run = 2 * hm.stepM;
  if (!(run > 0)) return null;

  const dzdy = (hN - hS) / run; // rise toward north
  const dzdx = (hE - hW) / run; // rise toward east

  const slope = Math.sqrt(dzdx * dzdx + dzdy * dzdy);

  // Aspect points downhill, which is the direction water runs and the direction a person cares
  // about. Bearing measured clockwise from north.
  let aspect = null;
  if (slope > 0) {
    const deg = (Math.atan2(-dzdx, -dzdy) * 180) / Math.PI;
    aspect = (deg + 360) % 360;
  }

  return { slope, aspect, riseNorth: dzdy, riseEast: dzdx };
}

/**
 * Elevation at a coordinate as a band, in metres.
 *
 * The half-width is the worst of three floors, because a band is only as narrow as its widest
 * source of doubt:
 *
 * 1. `RGB_QUANTUM_M` — the transport encoding cannot express anything finer.
 * 2. `demFloorM` — the underlying survey's own vertical accuracy, as claimed by the caller.
 * 3. `SLOPE_WIDENING · slope · stepM` — the ground inside one grid cell varies by roughly the local
 *    gradient across it, so steep terrain is less well described by a grid than flat terrain is.
 *
 * ⚠️ The third term is why this cannot be a constant. Two points in the same raster, one on a
 * floodplain and one on an escarpment, are not known to the same precision, and reporting them
 * with equal bands would be the same false confidence as reporting a point.
 *
 * Outside the footprint, or over a gap, this is `unknown(UNIT.METRES)`.
 */
export function elevationCell(hm, lat, lng) {
  const h = sampleHeightmap(hm, lat, lng);
  if (h === null) return unknown(UNIT.METRES);

  const grad = slopeAt(hm, lat, lng);
  const slopeTerm = grad ? SLOPE_WIDENING * grad.slope * hm.stepM : 0;

  const half = Math.max(RGB_QUANTUM_M, hm.demFloorM, slopeTerm);
  return cell(h - half, h + half, UNIT.METRES);
}

// ---------------------------------------------------------------------------
// Fusing two independent DEMs
// ---------------------------------------------------------------------------

/** What `fuseElevation` did, so a page can say which case it is looking at. */
export const AGREEMENT = Object.freeze({
  /** The two sources overlap; the answer is narrower than either alone. */
  CONVERGENT: "convergent",
  /** They do not overlap. The answer spans both, and that width is the finding. */
  DISJOINT: "disjoint",
  /** Only one source had anything to say. */
  SINGLE: "single",
  /** Neither did. */
  UNKNOWN: "unknown",
});

/**
 * Combine two independent elevation readings of the same place.
 *
 * ⭐ This has no equivalent in the donor, which has one DEM and trusts it. It is the whole reason
 * for porting a second source.
 *
 * - **Overlapping** → the intersection. Two sources that agree constrain the ground more tightly
 *   than either could alone, and that is a real narrowing rather than a chosen one.
 * - **Disjoint** → the hull spanning both. ⚠️ Deliberately *not* the midpoint. Two DEMs 40 m apart
 *   do not mean the ground is 20 m from each; it means at least one is wrong here, and averaging
 *   would report the tightest band at exactly the moment confidence should collapse. Same
 *   reasoning as `composeWorst`.
 * - **One unknown** → the other, unchanged. An absent source is not evidence.
 *
 * Returns `{ cell, agreement, gapM }`, where `gapM` is the separation between the two bands when
 * they are disjoint and 0 otherwise — the number that says how badly the sources disagree.
 */
export function fuseElevation(a, b) {
  const aKnown = a && !isUnknown(a);
  const bKnown = b && !isUnknown(b);

  if (!aKnown && !bKnown) {
    return { cell: unknown(UNIT.METRES), agreement: AGREEMENT.UNKNOWN, gapM: 0 };
  }
  if (!bKnown) return { cell: a, agreement: AGREEMENT.SINGLE, gapM: 0 };
  if (!aKnown) return { cell: b, agreement: AGREEMENT.SINGLE, gapM: 0 };

  const met = intersect(a, b);
  if (met) return { cell: met, agreement: AGREEMENT.CONVERGENT, gapM: 0 };

  const gapM = a.lo > b.hi ? a.lo - b.hi : b.lo - a.hi;
  return {
    cell: cell(Math.min(a.lo, b.lo), Math.max(a.hi, b.hi), UNIT.METRES),
    agreement: AGREEMENT.DISJOINT,
    gapM,
  };
}

// ---------------------------------------------------------------------------
// Land cover
// ---------------------------------------------------------------------------

/**
 * Terrain classes, ordered by the elevation at which they appear.
 *
 * `maxSlope` is the steepest gradient (rise over run) on which the class is plausible: grass does
 * not cling to a cliff. `null` means the class is unconstrained by slope.
 *
 * ⚠️ The elevation bounds are relative to the local range, not absolute metres — a "high" place in
 * a floodplain is not high on an escarpment. `classesAt` takes the range explicitly so this stays
 * an honest statement about the raster in hand rather than a hidden assumption about the world.
 */
export const TERRAIN_CLASSES = Object.freeze([
  { name: "deep water", lo: -Infinity, hi: 0.0, maxSlope: null },
  { name: "shoreline", lo: 0.0, hi: 0.03, maxSlope: null },
  { name: "grass", lo: 0.03, hi: 0.35, maxSlope: 0.3 },
  { name: "forest", lo: 0.03, hi: 0.55, maxSlope: 0.5 },
  { name: "scrub", lo: 0.35, hi: 0.7, maxSlope: 0.8 },
  { name: "rock", lo: 0.55, hi: 0.88, maxSlope: null },
  { name: "snow", lo: 0.88, hi: Infinity, maxSlope: null },
]);

/**
 * Every terrain class consistent with the elevation band and slope at a coordinate.
 *
 * ⭐ A **set**, not a pick. The donor's classifier chose one name from hard thresholds, so
 * neighbouring pixels either side of 0.35 came back as different landscapes with nothing recording
 * that a 0.1 m band spanned the boundary. Here the elevation cell is projected onto the class
 * bands and every class it touches is returned.
 *
 * The result reads as a claim about knowledge, not just about ground: `["grass"]` means the terrain
 * resolved it, `["grass", "forest"]` means the DEM cannot separate them here, and `[]` means the
 * caller asked outside the raster.
 *
 * `waterLevelM` is the elevation the caller treats as the waterline; `floorM` and `rangeM` set the
 * local normalisation. Passing the raster's own min and range is the usual choice.
 */
export function classesAt(hm, lat, lng, { floorM, rangeM, waterLevelM = 0 }) {
  const ec = elevationCell(hm, lat, lng);
  if (isUnknown(ec)) return [];
  if (!(rangeM > 0)) return [];

  // Normalise the band's endpoints against the local range, measured from the waterline so class
  // boundaries mean the same thing whatever the absolute altitude.
  const norm = (m) => (m - Math.max(floorM, waterLevelM)) / rangeM;
  const lo = norm(ec.lo);
  const hi = norm(ec.hi);

  const grad = slopeAt(hm, lat, lng);
  const slope = grad ? grad.slope : 0;

  const out = [];
  for (const c of TERRAIN_CLASSES) {
    // Overlap between the elevation band and the class band.
    if (hi < c.lo || lo > c.hi) continue;
    // A class with a slope ceiling is excluded where the ground is steeper than it allows. Slope
    // is a single measurement rather than a band here, so this is a hard test — see the note in
    // the test file about what would change if slope became a cell.
    if (c.maxSlope !== null && slope > c.maxSlope) continue;
    out.push(c.name);
  }
  return out;
}

/**
 * Fractional land cover from one satellite RGB pixel.
 *
 * Ported from the donor's `sentropy.js`, which uses it to drive an atmospheric partition state.
 * That larger model is deferred rather than rejected — the reasoning is in
 * `notes/42-terrain-engine-extraction.md` §3.3 — but this function stands on its own: land cover is
 * a terrain product a holding's page can use today.
 *
 * ⭐ Fractions, not a label. The donor's own comment argues the point: rounding these to integers
 * "forces snow pixels to decode as 100 % water". A pixel that is half scrub and half bare rock is
 * a real thing to be, and collapsing it to whichever half is larger throws that away.
 *
 * Channels are 0-255. The returned fractions are each on [0,1] and are not constrained to sum to 1,
 * because they are independent likelihoods rather than a partition — bright sand and bright snow
 * genuinely do overlap in a three-channel photograph.
 */
export function classifyRGB(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;

  const brightness = (rn + gn + bn) / 3;
  const maxC = Math.max(rn, gn, bn);
  const minC = Math.min(rn, gn, bn);
  const saturation = maxC === 0 ? 0 : (maxC - minC) / maxC;

  // Water: blue-dominant and dark.
  const water = clamp01((bn - Math.max(rn, gn)) * 3 + (0.35 - brightness));
  // Vegetation: green-dominant. Without a near-infrared band this is the best a visible-light
  // photograph supports, and it is weaker than a real NDVI — recorded rather than papered over.
  const veg = clamp01((gn - Math.max(rn, bn)) * 4);
  // Snow: bright AND desaturated. Each factor is clamped to non-negative before they are
  // multiplied, because two failed conditions must not cancel into a pass: unclamped, dark blue
  // water gives (brightness - 0.7) < 0 and (1 - 2*saturation) < 0, whose product scores a perfect
  // 1 for snow. A pixel that is neither bright nor desaturated is not snow twice over.
  const bright = Math.max(0, brightness - 0.7) * 3.3;
  const desaturated = Math.max(0, 1 - saturation * 2);
  const snow = clamp01(bright * desaturated);
  // Sand: bright, warm, low green relative to red.
  const sand = clamp01((rn - bn) * 2.5 * Math.max(0, brightness - 0.35) * 2.2);
  // Rock: whatever brightness is left once the others are accounted for.
  const rock = clamp01(1 - water - veg - snow - sand);

  return { water, veg, snow, sand, rock };
}

function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
