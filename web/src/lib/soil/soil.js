/**
 * Soil, as the maps give it: arithmetic with no network in it.
 *
 * Two maps are read (`lib/api/soil.js`):
 *
 * - **iSDAsoil**: Africa at 30 m, two depths (0 to 20 cm and 20 to 50 cm), with the depth to
 *   bedrock. It is summed into the terrain's cells, as a satellite capture is
 *   (`lib/s2/cells.js`), so soil and greenness are stated of the same ground.
 * - **SoilGrids**: the world at 250 m, six depths down to 2 m. One column, at the place.
 *
 * # ⚠️ Neither is a measurement of this ground
 *
 * Both are **predictions**: a model trained on soil samples taken elsewhere, carried to every
 * pixel by what satellites and terrain show there. No auger went into these cells. So every
 * value here is `computed`, and each comes with the map's own statement of how far off it
 * may be: a standard deviation (iSDAsoil) or a 5% and a 95% quantile (SoilGrids). The
 * interval is that statement and nothing added.
 *
 * # How a stored number becomes a value
 *
 * iSDAsoil stores whole numbers, some of them logarithms. Each map's own record says how to
 * turn one back (`back-transformation`: `x`, `x/10`, `expm1(x/10)`, …) and in what unit. That
 * rule is **read from the record at run time** (`transformOf`); it is not copied here, and a
 * rule this file does not know leaves the property unread with the rule quoted.
 */

import { cellAt } from "../s2/cells.js";

/** The soil properties read from iSDAsoil, in the order they are shown. */
export const PROPERTIES = Object.freeze([
  { id: "ph", label: "pH (in water)", digits: 1 },
  { id: "clay_content", label: "Clay", digits: 0 },
  { id: "sand_content", label: "Sand", digits: 0 },
  { id: "silt_content", label: "Silt", digits: 0 },
  { id: "stone_content", label: "Stones", digits: 0 },
  { id: "carbon_organic", label: "Organic carbon", digits: 1 },
  { id: "nitrogen_total", label: "Total nitrogen", digits: 2 },
  { id: "bulk_density", label: "Bulk density", digits: 2 },
  { id: "cation_exchange_capacity", label: "Cation exchange capacity", digits: 1 },
  { id: "phosphorous_extractable", label: "Extractable phosphorus", digits: 1 },
  { id: "potassium_extractable", label: "Extractable potassium", digits: 0 },
  { id: "bedrock_depth", label: "Depth to bedrock", digits: 0 },
]);

/** The standard deviations either side of a predicted mean that make its interval. */
export const SIGMAS = 2;

/**
 * A back-transformation rule as a function, or `null` for one this does not know.
 * Known: none stated (the stored number is the value), `x`, `x/N`, `expm1(x/N)`.
 */
export function transformOf(rule) {
  // A record that states no rule stores the value itself (clay in per cent, bedrock in cm).
  if (rule == null) return (x) => x;
  const text = String(rule).replace(/\s+/g, "");
  if (text === "x") return (x) => x;
  let m = /^x\/(\d+(?:\.\d+)?)$/.exec(text);
  if (m) {
    const n = Number(m[1]);
    return (x) => x / n;
  }
  m = /^expm1\(x\/(\d+(?:\.\d+)?)\)$/.exec(text);
  if (m) {
    const n = Number(m[1]);
    return (x) => Math.expm1(x / n);
  }
  return null;
}

/** The depth a band's name stands for: `mean_20_50` → `{kind: "mean", top: 20, bottom: 50}`. */
export function bandOf(name) {
  const m = /^(mean|stdev)_(\d+)_(\d+)$/.exec(String(name));
  return m ? { kind: m[1], top: Number(m[2]), bottom: Number(m[3]) } : null;
}

const R = 6378137;
const RAD = Math.PI / 180;

/** Web Mercator (EPSG:3857) metres to degrees. */
export function fromMercator(x, y) {
  return { longitude: x / R / RAD, latitude: (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / RAD };
}

/** Degrees to Web Mercator metres. */
export function toMercator(latitude, longitude) {
  return { x: R * longitude * RAD, y: R * Math.log(Math.tan(Math.PI / 4 + (latitude * RAD) / 2)) };
}

/**
 * Sum one depth of one property into the grid's cells.
 *
 * `mean` and `stdev` are the stored numbers of a window of the map; `window` is `{x0, y0,
 * width, height}` in pixels of an image whose pixel (0, 0) has its outer corner at
 * (`origin_x`, `origin_y`) and whose pixels are `size` metres of Web Mercator. `back` turns a
 * stored number into a value; `nodata` is the stored number that means none.
 *
 * A cell's value is the mean of its pixels' values, and its interval the mean of their lows
 * and of their highs. ⚠️ That treats the pixels' errors as moving together, which is the
 * cautious reading: averaging does not narrow it. A cell with any pixel missing is not read.
 *
 * Returns `{value, low, high}` as `Float32Array`s (`NaN` where not read) and `read`.
 */
export function sumSoil(grid, { origin_x, origin_y, size }, window, { mean, stdev, back, nodata }) {
  const sum = new Float64Array(grid.cells);
  const lo = new Float64Array(grid.cells);
  const hi = new Float64Array(grid.cells);
  const all = new Int32Array(grid.cells);
  const bad = new Int32Array(grid.cells);
  for (let j = 0; j < window.height; j += 1) {
    const y = origin_y - (window.y0 + j + 0.5) * size;
    for (let i = 0; i < window.width; i += 1) {
      const p = fromMercator(origin_x + (window.x0 + i + 0.5) * size, y);
      const cell = cellAt(grid, p.latitude, p.longitude);
      if (cell < 0) continue;
      all[cell] += 1;
      const at = j * window.width + i;
      const m = mean[at];
      const s = stdev ? stdev[at] : 0;
      if (m === nodata || (stdev && s === nodata)) {
        bad[cell] += 1;
        continue;
      }
      sum[cell] += back(m);
      lo[cell] += back(m - SIGMAS * s);
      hi[cell] += back(m + SIGMAS * s);
    }
  }
  const value = new Float32Array(grid.cells).fill(NaN);
  const low = new Float32Array(grid.cells).fill(NaN);
  const high = new Float32Array(grid.cells).fill(NaN);
  let read = 0;
  for (let c = 0; c < grid.cells; c += 1) {
    if (!all[c] || bad[c]) continue;
    value[c] = sum[c] / all[c];
    low[c] = lo[c] / all[c];
    high[c] = hi[c] / all[c];
    read += 1;
  }
  return { value, low, high, read };
}

/** A `Float32Array` as base64 text, low byte first. */
export function packFloats(values) {
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  let text = "";
  for (let i = 0; i < bytes.length; i += 1) text += String.fromCharCode(bytes[i]);
  return btoa(text);
}

/** The reverse of `packFloats`. */
export function unpackFloats(text) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

/**
 * The soil texture class of the United States Department of Agriculture's triangle, from the
 * shares of sand, silt and clay in per cent. `null` when the three do not add up to a soil.
 */
export function textureOf(sand, silt, clay) {
  const total = sand + silt + clay;
  if (!(total > 0)) return null;
  const s = (sand / total) * 100;
  const i = (silt / total) * 100;
  const c = (clay / total) * 100;
  if (i + 1.5 * c < 15) return "sand";
  if (i + 1.5 * c >= 15 && i + 2 * c < 30) return "loamy sand";
  if ((c >= 7 && c < 20 && s > 52 && i + 2 * c >= 30) || (c < 7 && i < 50 && i + 2 * c >= 30)) return "sandy loam";
  if (c >= 7 && c < 27 && i >= 28 && i < 50 && s <= 52) return "loam";
  if ((i >= 50 && c >= 12 && c < 27) || (i >= 50 && i < 80 && c < 12)) return "silt loam";
  if (i >= 80 && c < 12) return "silt";
  if (c >= 20 && c < 35 && i < 28 && s > 45) return "sandy clay loam";
  if (c >= 27 && c < 40 && s > 20 && s <= 45) return "clay loam";
  if (c >= 27 && c < 40 && s <= 20) return "silty clay loam";
  if (c >= 35 && s > 45) return "sandy clay";
  if (c >= 40 && i >= 40) return "silty clay";
  if (c >= 40 && s <= 45 && i < 40) return "clay";
  return "loam";
}

/**
 * A SoilGrids answer as a column: `[{property, unit, depths: [{top, bottom, low, mid, high,
 * mean}]}]`. `low` and `high` are the map's 5% and 95% quantiles and `mid` its median, each
 * divided by the factor the answer gives; a depth with no value is left out.
 */
export function columnOf(body) {
  const layers = body?.properties?.layers;
  if (!Array.isArray(layers)) throw new Error("the soil service answered in a shape this reader does not know");
  return layers.map((layer) => {
    const f = Number(layer.unit_measure?.d_factor) || 1;
    const depths = [];
    for (const d of layer.depths ?? []) {
      const v = d.values ?? {};
      if (typeof v["Q0.5"] !== "number" && typeof v.mean !== "number") continue;
      const of = (x) => (typeof x === "number" ? Math.round((x / f) * 1000) / 1000 : null);
      depths.push({ top: d.range.top_depth, bottom: d.range.bottom_depth, low: of(v["Q0.05"]), mid: of(v["Q0.5"]), high: of(v["Q0.95"]), mean: of(v.mean) });
    }
    return { property: layer.name, unit: layer.unit_measure?.target_units ?? "", depths };
  });
}

/** The middle value of the numbers that are numbers, or `null`. */
export function medianOf(values) {
  const s = Array.from(values).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Whether two properties read from the maps can both be true of one soil.
 *
 * ⭐ A rule read from a record is trusted only as far as its result is possible. Soil holds
 * several times more organic carbon than nitrogen, never less. If the nitrogen map, turned
 * back by its own record's rule, says a cell holds more nitrogen than the carbon map says it
 * holds carbon, one of the two records is wrong, and it is not for this reader to say which
 * rule was meant. `impossible` returns the sentence, and the property is then not read.
 *
 * `nitrogen` and `carbon` are the middle values over the cells, in the same unit.
 */
export function impossible({ nitrogen, carbon, unit, rule }) {
  if (nitrogen == null || carbon == null || nitrogen <= carbon) return null;
  return `its record's rule (${rule}) and unit (${unit}) give ${nitrogen.toFixed(1)} ${unit} of nitrogen where the same cells hold ${carbon.toFixed(1)} ${unit} of organic carbon. No soil holds more nitrogen than carbon, so the record is wrong about the rule or the unit, and this reader does not choose another`;
}
