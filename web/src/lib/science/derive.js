/**
 * From tables of readings to what a chart draws.
 *
 * The charts of `components/charts/` take cells, curves, sets, flows and grids. These
 * functions make them from the tables of `tables.js`, and each keeps the `record` of every
 * row behind a mark, so that clicking a cell of a heat map or a box of a box plot selects
 * the readings it was made from.
 *
 * ⚠️ A mean over a cell is a mean of that cell's readings and is named as one wherever it is
 * drawn. A cell with no reading is left out, so it is drawn empty and not as zero.
 *
 * Pure. Tests: `node --test web/src/lib/science/derive.test.mjs`.
 */

const finite = (x) => typeof x === "number" && Number.isFinite(x);
const round = (x, n = 4) => (finite(x) ? Math.round(x * 10 ** n) / 10 ** n : null);

/**
 * Cells of a heat map: the rows grouped by two fields, each cell carrying `how` of a field
 * over its rows (`"mean"`, `"sum"`, `"count"`, `"max"`) and the records behind it.
 */
export function cellsBy(rows, x, y, field = null, how = "count") {
  const cells = new Map();
  for (const r of rows) {
    if (r[x] == null || r[y] == null) continue;
    const key = `${r[x]}\u0000${r[y]}`;
    if (!cells.has(key)) cells.set(key, { x: r[x], y: r[y], values: [], records: [] });
    const c = cells.get(key);
    c.records.push(r.record);
    if (field && finite(r[field])) c.values.push(r[field]);
  }
  const out = [];
  for (const c of cells.values()) {
    let value;
    if (how === "count") value = c.records.length;
    else if (!c.values.length) continue;
    else if (how === "sum") value = c.values.reduce((s, v) => s + v, 0);
    else if (how === "max") value = Math.max(...c.values);
    else value = c.values.reduce((s, v) => s + v, 0) / c.values.length;
    out.push({ x: c.x, y: c.y, value: round(value, 4), n: how === "count" ? c.records.length : c.values.length, records: c.records });
  }
  return out;
}

/** Bars side by side: counts (or a sum of `field`) by a category and a series. */
export function barsBy(rows, category, series, field = null) {
  return cellsBy(rows, category, series, field, field ? "sum" : "count").map((c) => ({ category: c.x, series: c.y, value: c.value, records: c.records }));
}

/** A correlation table (`tables.js:correlationRows`) as the cells of a square, the diagonal filled with 1. */
export function correlationCells(rows) {
  const names = [...new Set(rows.flatMap((r) => [r.first, r.second]))];
  const cells = names.map((n) => ({ x: n, y: n, value: 1 }));
  for (const r of rows) {
    cells.push({ x: r.first, y: r.second, value: r.r }, { x: r.second, y: r.first, value: r.r });
  }
  return { names, cells };
}

/** A field of a table of cells (`row`, `col`) as a grid, row by row: `{values, rows, cols, records}`. */
export function gridOf(rows, field, { row = "row", col = "col" } = {}) {
  let R = 0;
  let C = 0;
  for (const r of rows) {
    if (r[row] + 1 > R) R = r[row] + 1;
    if (r[col] + 1 > C) C = r[col] + 1;
  }
  const values = new Array(R * C).fill(NaN);
  const records = new Array(R * C).fill(null);
  for (const r of rows) {
    const at = r[row] * C + r[col];
    values[at] = finite(r[field]) ? r[field] : NaN;
    records[at] = r.record;
  }
  return { values, rows: R, cols: C, records };
}

/** Rows that carry `east` and `north` as a grid, the north-most row first. */
export function gridByPlace(rows, field) {
  const easts = [...new Set(rows.map((r) => r.east))].sort((a, b) => a - b);
  const norths = [...new Set(rows.map((r) => r.north))].sort((a, b) => b - a);
  const col = new Map(easts.map((e, i) => [e, i]));
  const row = new Map(norths.map((n, i) => [n, i]));
  const values = new Array(easts.length * norths.length).fill(NaN);
  const records = new Array(values.length).fill(null);
  for (const r of rows) {
    const at = row.get(r.north) * easts.length + col.get(r.east);
    values[at] = finite(r[field]) ? r[field] : NaN;
    records[at] = r.record;
  }
  return { values, rows: norths.length, cols: easts.length, records, width_m: easts.length > 1 ? (easts[easts.length - 1] - easts[0]) * (easts.length / (easts.length - 1)) : null, height_m: norths.length > 1 ? (norths[0] - norths[norths.length - 1]) * (norths.length / (norths.length - 1)) : null };
}

/** Round levels between the least and greatest value of a grid, `step` apart. */
export function levelsOf(values, step) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (!finite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const out = [];
  for (let l = Math.ceil(lo / step) * step; l <= hi; l += step) out.push(round(l, 6));
  return out;
}

const COMPASS16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

/**
 * A rose of bearings: the rows counted by sector of the compass and by a class.
 * `classOf(row)` names the class; rows with no bearing are counted in `without`.
 */
export function roseOf(rows, bearing, classOf, sectors = 16) {
  const width = 360 / sectors;
  const table = Array.from({ length: sectors }, (_, i) => ({ bearing: i * width, name: sectors === 16 ? COMPASS16[i] : String(i * width), parts: new Map() }));
  let without = 0;
  for (const r of rows) {
    if (!finite(r[bearing])) {
      without += 1;
      continue;
    }
    const s = table[Math.round((((r[bearing] % 360) + 360) % 360) / width) % sectors];
    const k = classOf(r);
    if (!s.parts.has(k)) s.parts.set(k, { name: k, value: 0, records: [] });
    const p = s.parts.get(k);
    p.value += 1;
    p.records.push(r.record);
  }
  return { width, without, sectors: table.map((s) => ({ bearing: s.bearing, name: s.name, parts: [...s.parts.values()] })) };
}

/**
 * Each year's curve through the year: one vector of `slots` values per year, the mean of a
 * field over the readings whose day of the year falls in each slot. Years with fewer than
 * `need` filled slots are left out and named.
 */
export function yearCurves(rows, field, { slots = 23, need = 18 } = {}) {
  const years = new Map();
  for (const r of rows) {
    if (!finite(r[field]) || !finite(r.day)) continue;
    if (!years.has(r.in_year)) years.set(r.in_year, Array.from({ length: slots }, () => []));
    years.get(r.in_year)[Math.min(slots - 1, Math.floor(((r.day - 1) / 366) * slots))].push(r[field]);
  }
  const items = [];
  const left_out = [];
  for (const [year, bins] of [...years.entries()].sort()) {
    const vector = bins.map((b) => (b.length ? b.reduce((s, v) => s + v, 0) / b.length : NaN));
    if (vector.filter(finite).length >= need) items.push({ name: year, vector });
    else left_out.push(year);
  }
  return { items, left_out };
}

/** The values that cut a list into thirds: `[lower, upper]`. */
export function terciles(values) {
  const s = values.filter(finite).sort((a, b) => a - b);
  if (s.length < 3) return [NaN, NaN];
  return [s[Math.floor(s.length / 3)], s[Math.floor((2 * s.length) / 3)]];
}

export const THIRDS = Object.freeze(["lowest third", "middle third", "highest third"]);
export const thirdOf = (v, [lo, hi]) => (!finite(v) ? null : v < lo ? THIRDS[0] : v < hi ? THIRDS[1] : THIRDS[2]);

const SEASONS = Object.freeze([
  { name: "Dec–Feb", months: ["12", "01", "02"] },
  { name: "Mar–May", months: ["03", "04", "05"] },
  { name: "Jun–Aug", months: ["06", "07", "08"] },
  { name: "Sep–Nov", months: ["09", "10", "11"] },
]);
export const SEASON_NAMES = Object.freeze(SEASONS.map((s) => s.name));

/**
 * Each year as a passage through four seasons: the third (of that season, over every year)
 * its mean of a field falls in. December counts with the year it ends in. One row per year
 * that has all four: `{record, year, "Dec–Feb": …, …}`.
 */
export function seasonThirds(rows, field) {
  const means = new Map();
  for (const r of rows) {
    if (!finite(r[field]) || !r.date) continue;
    const month = r.date.slice(5, 7);
    const season = SEASONS.find((s) => s.months.includes(month));
    const year = String(Number(r.date.slice(0, 4)) + (month === "12" ? 1 : 0));
    const key = `${year}\u0000${season.name}`;
    if (!means.has(key)) means.set(key, { year, season: season.name, sum: 0, n: 0 });
    const m = means.get(key);
    m.sum += r[field];
    m.n += 1;
  }
  const bySeason = new Map(SEASON_NAMES.map((n) => [n, []]));
  for (const m of means.values()) bySeason.get(m.season).push(m.sum / m.n);
  const cuts = new Map([...bySeason.entries()].map(([n, v]) => [n, terciles(v)]));
  const years = new Map();
  for (const m of means.values()) {
    if (!years.has(m.year)) years.set(m.year, { record: `year|${m.year}`, year: m.year });
    years.get(m.year)[m.season] = thirdOf(m.sum / m.n, cuts.get(m.season));
  }
  return [...years.values()].filter((y) => SEASON_NAMES.every((n) => y[n])).sort((a, b) => (a.year < b.year ? -1 : 1));
}

/**
 * Sets of rain years (July to June), for charts of sets: the wettest third, the driest
 * third, the warmest third, the years a burn was mapped in, and the years whose greenness
 * peaked in the highest third. A year is a member where the value could be worked out.
 *
 * - `weather`: `tables.js:weatherRows`; `green`: one sensor's `greennessRows`; `burns`: dates.
 */
export function yearSets(weather, green, burns) {
  const rainYear = (date) => (date.slice(5) >= "07-01" ? Number(date.slice(0, 4)) : Number(date.slice(0, 4)) - 1);
  const label = (y) => `${y}/${String(y + 1).slice(2)}`;
  const acc = new Map();
  const of = (y) => {
    if (!acc.has(y)) acc.set(y, { rain: 0, days: 0, temp: 0, tn: 0, peak: -Infinity });
    return acc.get(y);
  };
  for (const r of weather) {
    const a = of(rainYear(r.date));
    if (finite(r.rain)) {
      a.rain += r.rain;
      a.days += 1;
    }
    if (finite(r.temperature)) {
      a.temp += r.temperature;
      a.tn += 1;
    }
  }
  for (const g of green) if (finite(g.greenness)) of(rainYear(g.date)).peak = Math.max(of(rainYear(g.date)).peak, g.greenness);
  const whole = [...acc.entries()].filter(([, a]) => a.days >= 360);
  const rainCuts = terciles(whole.map(([, a]) => a.rain));
  const tempCuts = terciles(whole.map(([, a]) => a.temp / a.tn));
  const peaks = whole.filter(([, a]) => Number.isFinite(a.peak));
  const peakCuts = terciles(peaks.map(([, a]) => a.peak));
  const burnt = new Set(burns.map((d) => rainYear(d)));
  const sets = { "wettest third": [], "driest third": [], "warmest third": [], "a burn was mapped": [], "greenest third at its peak": [] };
  const table = [];
  for (const [y, a] of whole.sort((p, q) => p[0] - q[0])) {
    const name = label(y);
    if (a.rain >= rainCuts[1]) sets["wettest third"].push(name);
    if (a.rain < rainCuts[0]) sets["driest third"].push(name);
    if (a.temp / a.tn >= tempCuts[1]) sets["warmest third"].push(name);
    if (burnt.has(y)) sets["a burn was mapped"].push(name);
    if (Number.isFinite(a.peak) && a.peak >= peakCuts[1]) sets["greenest third at its peak"].push(name);
    table.push({ record: `rainyear|${name}`, rain_year: name, starts: y, rain: round(a.rain, 1), temperature: round(a.temp / a.tn, 2), peak: Number.isFinite(a.peak) ? round(a.peak) : null, burnt: burnt.has(y) ? "burnt" : "not burnt" });
  }
  return { sets, years: table };
}

/**
 * The downhill direction of every inner cell of a grid of heights, as an eastward and a
 * northward part (rise over run, pointing the way the ground falls). `NaN` on the edge.
 */
export function downhill(heights, rows, cols, dx, dy) {
  const east = new Array(rows * cols).fill(NaN);
  const north = new Array(rows * cols).fill(NaN);
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      const gx = (heights[r * cols + c + 1] - heights[r * cols + c - 1]) / (2 * dx);
      const gy = (heights[(r - 1) * cols + c] - heights[(r + 1) * cols + c]) / (2 * dy);
      if (!finite(gx) || !finite(gy)) continue;
      // `0 - x` and not `-x`: level ground falls nowhere, and a zero should not carry a sign.
      east[r * cols + c] = 0 - gx;
      north[r * cols + c] = 0 - gy;
    }
  }
  return { east, north };
}

/** A grid made coarser by taking the mean of blocks of `by` × `by` cells. */
export function coarser(values, rows, cols, by) {
  const R = Math.floor(rows / by);
  const C = Math.floor(cols / by);
  const out = new Array(R * C).fill(NaN);
  for (let r = 0; r < R; r += 1) {
    for (let c = 0; c < C; c += 1) {
      let s = 0;
      let n = 0;
      for (let i = 0; i < by; i += 1) {
        for (let j = 0; j < by; j += 1) {
          const v = values[(r * by + i) * cols + c * by + j];
          if (finite(v)) {
            s += v;
            n += 1;
          }
        }
      }
      if (n) out[r * C + c] = s / n;
    }
  }
  return { values: out, rows: R, cols: C };
}

/**
 * A series smoothed by a running mean over `window` rows either side, for drawing a trend
 * beside the readings. The ends, where the window is short, are left out.
 */
export function runningMean(rows, field, window) {
  const out = [];
  let sum = 0;
  let n = 0;
  const q = [];
  for (let i = 0; i < rows.length; i += 1) {
    const v = rows[i][field];
    q.push(v);
    if (finite(v)) {
      sum += v;
      n += 1;
    }
    if (q.length > 2 * window + 1) {
      const gone = q.shift();
      if (finite(gone)) {
        sum -= gone;
        n -= 1;
      }
    }
    if (q.length === 2 * window + 1) out.push({ ...rows[i - window], smooth: n ? sum / n : null });
  }
  return out;
}
