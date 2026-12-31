/**
 * What follows from a grid of heights that are bands: slope, the way a cell faces,
 * ruggedness, the horizon, and what drains into a cell.
 *
 * # Heights are bands, so slopes are bands
 *
 * The terrain extension reads every height as `[low, high]` (the product quotes 4 m either
 * side, entered as a hard bound; `lib/gdt/record.js`). A slope is a difference of heights
 * over a distance, so it is a band too, and here it is carried through exactly: the gradient
 * is a weighted sum of the nine heights around a cell (Horn 1981), and the band of a
 * weighted sum of bands is the sum taken at the ends that make it least and greatest.
 *
 * ⚠️ On gentle ground this band is wide. With heights known to 4 m either side and cells
 * 30 m across, the gradient of a flat cell lies anywhere between about 8 degrees one way and
 * 8 degrees the other. So for most cells of a plain, which way the cell faces is **not
 * decided**, and this says so (`aspect: null`, `faces: "undecided"`) instead of printing the
 * direction the middle values happen to give.
 *
 * `slope_mid` is the slope of the middle heights. It is one admissible value, not the
 * answer; views that colour by it say so.
 *
 * # What is not here
 *
 * No curvature. It is a second difference of heights, and at this band every cell's
 * curvature band holds zero. The terrain extension decides drainage itself (north, east,
 * south, west, a pit, or open); [`drainedInto`] only counts along its decisions.
 *
 * Pure. Tests: `node --test web/src/lib/science/science.test.mjs`.
 */

const DEG = 180 / Math.PI;

/** Horn's weights for the eastward and northward gradient, rows running south. */
const WX = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
const WY = [1, 2, 1, 0, 0, 0, -1, -2, -1];

/** The band of a weighted sum of bands: `{low, high, mid}`. */
function weighted(weights, lo, hi) {
  let low = 0;
  let high = 0;
  let mid = 0;
  for (let i = 0; i < weights.length; i += 1) {
    const w = weights[i];
    low += w > 0 ? w * lo[i] : w * hi[i];
    high += w > 0 ? w * hi[i] : w * lo[i];
    mid += (w * (lo[i] + hi[i])) / 2;
  }
  return { low, high, mid };
}

/** The least and greatest absolute value a number in `[low, high]` can have. */
const magnitude = ({ low, high }) => (low <= 0 && high >= 0 ? [0, Math.max(-low, high)] : [Math.min(Math.abs(low), Math.abs(high)), Math.max(Math.abs(low), Math.abs(high))]);

const SECTORS = Object.freeze(["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"]);

/** The eighth of the compass a bearing (degrees clockwise from north) falls in. */
export const sectorOf = (bearing) => SECTORS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];

/**
 * Slope and facing of every inner cell.
 *
 * `lo`, `hi`: the height bands in metres, row by row from the north-west corner. `dx`, `dy`:
 * the cell's size east and north, in metres. Returns arrays over all cells; a cell on the
 * edge of the grid has no neighbours on one side and gets `NaN` and `null`.
 *
 * - `slope_low`, `slope_high`: the band of the slope, in degrees.
 * - `slope_mid`: the slope of the middle heights.
 * - `aspect`: the bearing the cell faces (downhill), from the middle heights, or `null` where
 *   the bands allow a level cell.
 * - `faces`: that bearing's eighth of the compass, `"undecided"`, or `"edge"`.
 */
export function slopes(lo, hi, rows, cols, dx, dy) {
  const n = rows * cols;
  const out = {
    slope_low: new Float64Array(n).fill(NaN),
    slope_high: new Float64Array(n).fill(NaN),
    slope_mid: new Float64Array(n).fill(NaN),
    aspect: new Array(n).fill(null),
    faces: new Array(n).fill("edge"),
  };
  const zl = new Array(9);
  const zh = new Array(9);
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      let k = 0;
      let known = true;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const at = (r + dr) * cols + (c + dc);
          zl[k] = lo[at];
          zh[k] = hi[at];
          if (!Number.isFinite(zl[k]) || !Number.isFinite(zh[k])) known = false;
          k += 1;
        }
      }
      const at = r * cols + c;
      if (!known) {
        out.faces[at] = "undecided";
        continue;
      }
      const gx = weighted(WX, zl, zh);
      const gy = weighted(WY, zl, zh);
      const sx = { low: gx.low / (8 * dx), high: gx.high / (8 * dx) };
      const sy = { low: gy.low / (8 * dy), high: gy.high / (8 * dy) };
      const [ax0, ax1] = magnitude(sx);
      const [ay0, ay1] = magnitude(sy);
      out.slope_low[at] = Math.atan(Math.hypot(ax0, ay0)) * DEG;
      out.slope_high[at] = Math.atan(Math.hypot(ax1, ay1)) * DEG;
      const mx = gx.mid / (8 * dx);
      const my = gy.mid / (8 * dy);
      out.slope_mid[at] = Math.atan(Math.hypot(mx, my)) * DEG;
      // Level is allowed when both components' bands hold zero.
      if (ax0 === 0 && ay0 === 0) {
        out.faces[at] = "undecided";
      } else {
        // The ground falls against the gradient.
        const bearing = (Math.atan2(-mx, -my) * DEG + 360) % 360;
        out.aspect[at] = bearing;
        out.faces[at] = sectorOf(bearing);
      }
    }
  }
  return out;
}

/**
 * Ruggedness of every inner cell (Riley and others 1999): the root of the summed squared
 * differences between a cell's height and its eight neighbours', from the middle heights, in
 * metres. `NaN` on the edge.
 */
export function ruggedness(mid, rows, cols) {
  const out = new Float64Array(rows * cols).fill(NaN);
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      const z = mid[r * cols + c];
      let s = 0;
      for (let dr = -1; dr <= 1; dr += 1) for (let dc = -1; dc <= 1; dc += 1) if (dr || dc) s += (mid[(r + dr) * cols + (c + dc)] - z) ** 2;
      out[r * cols + c] = Math.sqrt(s);
    }
  }
  return out;
}

const STEP = Object.freeze({ north: [-1, 0], east: [0, 1], south: [1, 0], west: [0, -1] });

/**
 * How many cells drain into each cell, itself not counted, along the terrain extension's
 * decisions.
 *
 * `drain[i]` is `"north"`, `"east"`, `"south"`, `"west"` (the cell it sheds to), or anything
 * else (a pit, undecided, none), which sheds nowhere. Water that leaves the grid is lost to
 * the count, so a cell's number is what drains into it **from inside the window**.
 */
export function drainedInto(drain, rows, cols) {
  const n = rows * cols;
  const to = new Int32Array(n).fill(-1);
  const into = new Int32Array(n);
  for (let i = 0; i < n; i += 1) {
    const step = STEP[drain[i]];
    if (!step) continue;
    const r = Math.floor(i / cols) + step[0];
    const c = (i % cols) + step[1];
    if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
    to[i] = r * cols + c;
    into[to[i]] += 1;
  }
  const count = new Int32Array(n);
  const left = Int32Array.from(into);
  const queue = [];
  for (let i = 0; i < n; i += 1) if (left[i] === 0) queue.push(i);
  let done = 0;
  while (queue.length) {
    const i = queue.pop();
    done += 1;
    const t = to[i];
    if (t < 0) continue;
    count[t] += count[i] + 1;
    left[t] -= 1;
    if (left[t] === 0) queue.push(t);
  }
  // Cells left over shed to one another in a ring; the extension's decisions should not make
  // one, and a ring has no count.
  return { count, in_a_ring: n - done };
}

/**
 * The horizon from one cell: for each bearing, the band of the highest angle the ground
 * inside the grid rises to.
 *
 * `eye` metres are added to the observer's height. The upper end takes each far cell at its
 * highest and the observer at its lowest; the lower end the other way round. ⚠️ Only the
 * ground inside the grid is looked at, so a ridge beyond it is not in the answer; `reach_m`
 * says how far the grid reaches along each bearing.
 */
export function horizon(lo, hi, rows, cols, dx, dy, at, { bearings = 72, eye = 2 } = {}) {
  const r0 = Math.floor(at / cols);
  const c0 = at % cols;
  const eyeLow = lo[at] + eye;
  const eyeHigh = hi[at] + eye;
  const out = [];
  for (let b = 0; b < bearings; b += 1) {
    const bearing = (b * 360) / bearings;
    const east = Math.sin(bearing / DEG);
    const north = Math.cos(bearing / DEG);
    const stepM = Math.min(dx, dy);
    let low = -Infinity;
    let high = -Infinity;
    let reach = 0;
    for (let d = stepM; ; d += stepM) {
      const c = Math.round(c0 + (east * d) / dx);
      const r = Math.round(r0 - (north * d) / dy);
      if (r < 0 || r >= rows || c < 0 || c >= cols) break;
      const i = r * cols + c;
      if (i === at || !Number.isFinite(lo[i]) || !Number.isFinite(hi[i])) continue;
      reach = d;
      low = Math.max(low, Math.atan((lo[i] - eyeHigh) / d) * DEG);
      high = Math.max(high, Math.atan((hi[i] - eyeLow) / d) * DEG);
    }
    out.push({ bearing, low: Number.isFinite(low) ? low : null, high: Number.isFinite(high) ? high : null, reach_m: reach });
  }
  return out;
}

/**
 * How brightly each inner cell is lit by a light at a bearing and a height in the sky, from
 * 0 (turned away) to 1 (facing it), from the middle heights. `NaN` on the edge.
 *
 * The usual relief shading: the cosine of the angle between the cell's upward normal and the
 * light. It is a way of seeing the shape of the middle surface, not a reading.
 */
export function shade(mid, rows, cols, dx, dy, { azimuth, altitude }) {
  const out = new Float64Array(rows * cols).fill(NaN);
  const zenith = (90 - altitude) / DEG;
  const from = azimuth / DEG;
  // The light's direction, pointing from the ground to the light: east, north, up.
  const le = Math.sin(zenith) * Math.sin(from);
  const ln = Math.sin(zenith) * Math.cos(from);
  const lu = Math.cos(zenith);
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      let gx = 0;
      let gy = 0;
      let k = 0;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const z = mid[(r + dr) * cols + (c + dc)];
          gx += WX[k] * z;
          gy += WY[k] * z;
          k += 1;
        }
      }
      gx /= 8 * dx;
      gy /= 8 * dy;
      // The upward normal of z(east, north) is (-gx, -gy, 1), normalised.
      const lit = (-gx * le - gy * ln + lu) / Math.hypot(gx, gy, 1);
      out[r * cols + c] = Number.isFinite(lit) ? Math.max(0, lit) : NaN;
    }
  }
  return out;
}
