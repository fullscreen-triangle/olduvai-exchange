/**
 * The arithmetic of a profile's scene, with no renderer in it.
 *
 * # The frame
 *
 * Local metres about the profile's place: `x` east, `y` up, `z` **south**. It is Dendra's frame
 * (`lib/dendra/terrain.js:sampleHeight` reads `x` east and `z` south of the anchor) and
 * three.js's right-handed one, so north is `−z` and a camera looking along `−z` looks north.
 *
 * ⚠️ A place is turned into metres on a flat sheet tangent at the profile's place: a degree of
 * latitude is a fixed length and a degree of longitude shrinks with the cosine of the
 * latitude **of the place**. Over the tens of kilometres a scene spans, the error against the
 * great-circle distance is under two parts in a thousand; `geometry.test.mjs` holds it there.
 * Nothing here is used to state a distance on a page: those come from `lib/silk/geodesy.js`.
 *
 * # ⚠️ What a drawing may and may not join up
 *
 * The exchange's rule for a provider's readings is one mark per reading and nothing between
 * them (`components/WeatherGrid.js`). The scene keeps it: a weather cell is a tile of its own
 * ground extent with a gap round it, an incident is the provider's own line. The terrain a
 * field wide is the terrain extension's cells, one box each and nothing between them
 * (`lib/gdt/scene.js`). Only the terrain a district wide is a surface, because it is thinned
 * from a height raster whose neighbouring samples are adjacent ground; where samples are
 * missing the surface has a hole.
 */

const M_PER_DEG_LAT = 111_320;

/** Metres east (`x`) and south (`z`) of the place. */
export function toLocal(place, latitude, longitude) {
  const cos = Math.cos((place.latitude * Math.PI) / 180);
  return {
    x: (longitude - place.longitude) * M_PER_DEG_LAT * cos,
    z: (place.latitude - latitude) * M_PER_DEG_LAT,
  };
}

/**
 * A heightmap thinned to at most `maxSide` samples a side, as a grid of metres.
 *
 * Takes every `stride`-th sample, the last row and column included, so the mesh covers the
 * raster's whole footprint. ⚠️ It skips samples and never averages them: an averaged height is
 * one no survey reported. `stride` is returned so the caption can say what was skipped.
 *
 * Returns `{ cols, rows, stride, x, z, h }`: `x[i]` and `z[j]` are metres from the place, and
 * `h[j * cols + i]` is the height in metres or `NaN` where the raster has none.
 */
export function thin(heightmap, place, maxSide = 160) {
  const { width, height, data, north, south, west, east } = heightmap;
  const stride = Math.max(1, Math.ceil((Math.max(width, height) - 1) / (maxSide - 1)));
  const pick = (n) => {
    const out = [];
    for (let k = 0; k < n - 1; k += stride) out.push(k);
    out.push(n - 1);
    return out;
  };
  const is = pick(width);
  const js = pick(height);
  const x = is.map((i) => toLocal(place, place.latitude, west + ((east - west) * i) / (width - 1)).x);
  const z = js.map((j) => toLocal(place, north - ((north - south) * j) / (height - 1), place.longitude).z);
  const h = new Float32Array(is.length * js.length);
  for (let b = 0; b < js.length; b++) {
    for (let a = 0; a < is.length; a++) {
      const v = data[js[b] * width + is[a]];
      h[b * is.length + a] = Number.isFinite(v) ? v : NaN;
    }
  }
  return { cols: is.length, rows: js.length, stride, x, z, h };
}

/**
 * The triangles of a thinned grid, two per cell, leaving out every cell with a missing corner.
 *
 * ⚠️ A hole, not a guess: a triangle through a missing sample would draw ground at a height
 * that was made up to close the surface.
 */
export function triangles(grid) {
  const { cols, rows, h } = grid;
  const index = [];
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      if (Number.isNaN(h[a]) || Number.isNaN(h[b]) || Number.isNaN(h[c]) || Number.isNaN(h[d])) continue;
      index.push(a, c, b, b, c, d);
    }
  }
  return index;
}

/** The lowest and highest finite heights of a grid, or `null` when it has none. */
export function heightRange(grid) {
  let low = Infinity;
  let high = -Infinity;
  for (const v of grid.h) {
    if (Number.isNaN(v)) continue;
    if (v < low) low = v;
    if (v > high) high = v;
  }
  return Number.isFinite(low) ? { low, high } : null;
}

/** The height of a thinned grid at local metres, from the nearest sample, or `null`. */
export function heightAt(grid, x, z) {
  const nearest = (xs, v) => {
    if (v < Math.min(xs[0], xs[xs.length - 1]) || v > Math.max(xs[0], xs[xs.length - 1])) return -1;
    let best = 0;
    for (let k = 1; k < xs.length; k++) if (Math.abs(xs[k] - v) < Math.abs(xs[best] - v)) best = k;
    return best;
  };
  const i = nearest(grid.x, x);
  const j = nearest(grid.z, z);
  if (i < 0 || j < 0) return null;
  const v = grid.h[j * grid.cols + i];
  return Number.isNaN(v) ? null : v;
}

/**
 * The direction of a point of the sky, as a unit vector in the scene's frame.
 *
 * Azimuth is degrees clockwise from north, elevation degrees above the horizon: north on the
 * horizon is `(0, 0, −1)`, east `(1, 0, 0)`, straight up `(0, 1, 0)`.
 */
export function skyDirection(azimuthDeg, elevationDeg) {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  return { x: Math.cos(el) * Math.sin(az), y: Math.sin(el), z: -Math.cos(el) * Math.cos(az) };
}

/**
 * Which way the air is going, on the ground plane, for a wind **from** `fromDeg`.
 *
 * ⚠️ A provider gives the direction a wind comes from. An arrow is read as where something is
 * going, so it points the other way: a wind from the north (0°) is drawn pointing south, `+z`.
 */
export function windToward(fromDeg) {
  const to = ((fromDeg + 180) * Math.PI) / 180;
  return { x: Math.sin(to), z: -Math.cos(to) };
}

/**
 * A weather cell's rectangle in local metres: its centre and its width and depth on the ground.
 *
 * `inset` is the share of the cell left as a gap round it, as `WeatherGrid` leaves one, so two
 * neighbouring cells are never read as one surface.
 */
export function cellRect(place, cell, inset = 0.12) {
  const centre = toLocal(place, cell.latitude, cell.longitude);
  const cos = Math.cos((cell.latitude * Math.PI) / 180);
  return {
    x: centre.x,
    z: centre.z,
    width: cell.width_deg * M_PER_DEG_LAT * cos * (1 - inset),
    depth: cell.height_deg * M_PER_DEG_LAT * (1 - inset),
  };
}

/**
 * A colour for a value on a scale, as `[r, g, b]` in 0–1.
 *
 * The stops are four of the categorical colours GeoDCAT Studio charts with, cold to hot. `t`
 * is clamped to the scale's ends, and a scale with no width gives the middle colour: every
 * cell the same is a statement too.
 */
export const RAMP = Object.freeze([
  [0.145, 0.49, 0.878], // #257de0
  [0.0, 0.722, 0.58], // #00b894
  [0.949, 0.651, 0.0], // #f2a600
  [0.925, 0.275, 0.278], // #ec4647
]);

export function ramp(value, low, high) {
  const t = high > low ? Math.min(1, Math.max(0, (value - low) / (high - low))) : 0.5;
  const f = t * (RAMP.length - 1);
  const k = Math.min(RAMP.length - 2, Math.floor(f));
  const u = f - k;
  return RAMP[k].map((c, n) => c + (RAMP[k + 1][n] - c) * u);
}

export const rampCss = (value, low, high) => {
  const [r, g, b] = ramp(value, low, high);
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
};

/** Half the side of the ground a scale shows, in metres. */
export const SCALES = Object.freeze({
  // The finest terrain there is: one 3×3 grid of tiles at the heightmap's own zoom.
  field: { label: "Field", halfM: null },
  // Wide enough for the traffic box (±0.1°) and the nearer weather cells (7.8 km each).
  district: { label: "District", halfM: 16_000 },
});
