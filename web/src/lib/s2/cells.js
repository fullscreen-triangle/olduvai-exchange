/**
 * A satellite scene laid on the terrain's own cells.
 *
 * # ⭐ Why the terrain's cells
 *
 * The ground of a profile is already cut into cells by the terrain extension: a grid of
 * degrees read from the elevation model, with coarser levels that are exact groups of the
 * finer ones (`lib/gdt/record.js`). A capture from orbit comes on another grid, of metres.
 * If each kept its own grid, nothing read from orbit could be said about a cell of the
 * ground. So a capture is **summed into the terrain's cells**: every 10 m pixel is given to
 * the cell its centre falls in, and a cell's greenness is that of its pixels' reflectance
 * taken together, as if the cell had been one pixel.
 *
 * The level used is the terrain's second (`LEVEL`): cells four terrain cells on a side,
 * about 112 m by 124 m at Skukuza, each holding some 140 pixels. The finest level would
 * hold nine pixels a cell, too few to say whether a cell is clear of cloud.
 *
 * # What a cell holds, and when it holds nothing
 *
 * The normalised difference vegetation index of the cell: (near-infrared − red) over
 * (near-infrared + red), from the summed surface reflectance of its pixels.
 *
 * ⚠️ A cell is read **only when every one of its pixels is a clear view of the ground**. The
 * scene's own classification decides that: vegetation, bare ground, water and unclassified
 * are clear; cloud, cloud shadow, cirrus, dark or saturated pixels, snow and missing data
 * are not. A cell with one such pixel is not read at all. Half a cell is not a cell, and a
 * mean over the clear half would be a value for ground nobody defined.
 *
 * No network and no file here: arrays in, arrays out, so the tests run on small made-up
 * scenes.
 */

import { fromUtm } from "../geo/utm.js";

/** The terrain level a capture is summed into (0 is the finest). */
export const LEVEL = 1;

/** The value that stands for *not read* in a packed capture. */
export const MISSING = -32768;

/** The scene classes that are a clear view of the ground (Sentinel-2 scene classification). */
export const CLEAR = Object.freeze({ 4: "vegetation", 5: "bare ground", 6: "water", 7: "unclassified" });

/**
 * The grid a capture is summed into, from a terrain record's scene.
 *
 * `{rows, cols, span, west, north, step, cells}`: `rows` by `cols` cells, each `span` terrain
 * cells on a side; `west` and `north` are the outer edge of the first cell, in degrees.
 * ⚠️ The elevation file's samples are points at the cell centres, so the edge lies half a
 * step outside the first sample.
 */
export function gridOf(terrainScene, level = LEVEL) {
  const geo = terrainScene.georeference;
  const l = terrainScene.surface.levels[level];
  const step = Number(geo.step_across);
  const stepDown = Number(geo.step_down);
  return {
    rows: l.rows,
    cols: l.cols,
    span: l.span,
    level,
    west: Number(geo.west) - step / 2,
    north: Number(geo.north) + stepDown / 2,
    step_across: step,
    step_down: stepDown,
    cells: l.rows * l.cols,
  };
}

/** The corners of the grid in degrees: `{west, south, east, north}`. */
export function boundsOf(grid) {
  return {
    west: grid.west,
    north: grid.north,
    east: grid.west + grid.cols * grid.span * grid.step_across,
    south: grid.north - grid.rows * grid.span * grid.step_down,
  };
}

/** The index of the cell a point in degrees falls in, or -1 outside the grid. */
export function cellAt(grid, latitude, longitude) {
  const col = Math.floor((longitude - grid.west) / (grid.step_across * grid.span));
  const row = Math.floor((grid.north - latitude) / (grid.step_down * grid.span));
  if (row < 0 || col < 0 || row >= grid.rows || col >= grid.cols) return -1;
  return row * grid.cols + col;
}

/**
 * For a window of scene pixels, the cell each pixel's centre falls in.
 *
 * `window` is `{x0, y0, width, height}` in pixels of an image whose pixel (0, 0) has its
 * outer corner at (`origin_e`, `origin_n`) metres and whose pixels are `size` metres.
 * Returns an `Int16Array`, row by row, -1 for a pixel outside the grid.
 */
export function pixelCells(grid, zone, { origin_e, origin_n, size }, window) {
  const out = new Int16Array(window.width * window.height);
  for (let j = 0; j < window.height; j += 1) {
    const northing = origin_n - (window.y0 + j + 0.5) * size;
    for (let i = 0; i < window.width; i += 1) {
      const easting = origin_e + (window.x0 + i + 0.5) * size;
      const p = fromUtm(easting, northing, zone);
      out[j * window.width + i] = cellAt(grid, p.latitude, p.longitude);
    }
  }
  return out;
}

/**
 * Sum one capture into the grid's cells.
 *
 * `red` and `nir` are the 10 m bands over one window, as stored (digital numbers); `scl` is
 * the classification over the same ground at 20 m, so its window is half the size each way.
 * `cells` is `pixelCells` for the 10 m window. `scale` and `offset` turn a stored number into
 * reflectance, and are the scene's own.
 *
 * ⚠️ A stored number below the scene's zero point is read as zero reflectance. The product
 * allows such numbers (its correction for the air can overshoot over dark water and deep
 * shade), and a surface cannot reflect less than nothing. Left as they are, they make the
 * index of a river cell anything from -3 to 3.
 *
 * Returns `{ndvi: Int16Array (index × 10000, MISSING where not read), read, unclear, empty}`:
 * how many cells were read, how many had a pixel that was not a clear view, and how many had
 * no pixel at all.
 */
export function sumCapture(grid, cells, { red, nir, scl, width, height, sclWidth, scale, offset }) {
  const sumRed = new Float64Array(grid.cells);
  const sumNir = new Float64Array(grid.cells);
  const all = new Int32Array(grid.cells);
  const bad = new Int32Array(grid.cells);
  for (let j = 0; j < height; j += 1) {
    for (let i = 0; i < width; i += 1) {
      const at = j * width + i;
      const cell = cells[at];
      if (cell < 0) continue;
      all[cell] += 1;
      const cls = scl[(j >> 1) * sclWidth + (i >> 1)];
      const r = red[at];
      const n = nir[at];
      if (!(cls in CLEAR) || r === 0 || n === 0) {
        bad[cell] += 1;
        continue;
      }
      sumRed[cell] += Math.max(0, r * scale + offset);
      sumNir[cell] += Math.max(0, n * scale + offset);
    }
  }
  const ndvi = new Int16Array(grid.cells).fill(MISSING);
  let read = 0;
  let unclear = 0;
  let empty = 0;
  for (let c = 0; c < grid.cells; c += 1) {
    if (all[c] === 0) empty += 1;
    else if (bad[c] > 0 || sumRed[c] + sumNir[c] <= 0) unclear += 1;
    else {
      ndvi[c] = Math.round(((sumNir[c] - sumRed[c]) / (sumNir[c] + sumRed[c])) * 10000);
      read += 1;
    }
  }
  return { ndvi, read, unclear, empty };
}

/** A packed capture as text: its 16-bit values, low byte first, in base64. */
export function pack(ndvi) {
  const bytes = new Uint8Array(ndvi.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < ndvi.length; i += 1) view.setInt16(i * 2, ndvi[i], true);
  let text = "";
  for (let i = 0; i < bytes.length; i += 1) text += String.fromCharCode(bytes[i]);
  return btoa(text);
}

/** The reverse of `pack`: a `Float32Array` of the index itself, `NaN` where not read. */
export function unpack(text) {
  const raw = atob(text);
  const out = new Float32Array(raw.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    let v = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8);
    if (v >= 32768) v -= 65536;
    out[i] = v === MISSING ? NaN : v / 10000;
  }
  return out;
}
