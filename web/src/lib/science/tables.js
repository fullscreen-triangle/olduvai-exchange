/**
 * The readings of the one profile as flat tables, one row per record.
 *
 * Every scientific view of the exchange (`views.js`) is drawn by spectacular over one of
 * these tables, and spectacular's crossfilter links the views of a table: a brush in one
 * filters the others. A table is rows that are the same kind of thing (one greenness
 * reading, one cell of ground, one hour's band of one quantity), so a count of rows means
 * something.
 *
 * Each row has a `record`: an identifier that says which reading it is. A selection reports
 * those, and the inspector (`records.js`) turns one back into what the reading is.
 *
 * ⚠️ Nothing here fetches, and nothing here decides. The builders take what the exchange's
 * readers and engines returned and lay it out. A value that was not read is `null` (drawn as
 * no mark), never zero.
 *
 * Pure. Tests: `node --test web/src/lib/science/science.test.mjs`.
 */

import { symbol } from "../gdw/units.js";
import { unpack } from "../s2/cells.js";
import { unpackFloats } from "../soil/soil.js";
import { addDays, dayOf } from "../reason/series.js";
import { drainedInto, horizon, ruggedness, shade, slopes } from "./ground.js";
import { agreement, lagged, usualBy } from "./stats.js";

const finite = (x) => typeof x === "number" && Number.isFinite(x);
export const round = (x, n = 4) => (finite(x) ? Math.round(x * 10 ** n) / 10 ** n : null);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** `"03 Mar"`: sorts as a calendar does and reads as a month. */
export const monthOf = (date) => `${date.slice(5, 7)} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
export const MONTH_DOMAIN = Object.freeze(MONTHS.map((m, i) => `${String(i + 1).padStart(2, "0")} ${m}`));
export const dayOfYear = (date) => dayOf(date) - dayOf(`${date.slice(0, 4)}-01-01`) + 1;
export const decimalYear = (date) => round(Number(date.slice(0, 4)) + (dayOfYear(date) - 1) / 365.25, 3);

const when = (date) => ({ year: decimalYear(date), day: dayOfYear(date), month: monthOf(date), in_year: date.slice(0, 4) });

// ── greenness ────────────────────────────────────────────────────────────────────────────

/**
 * One row per greenness reading. `parts`: `[{dataset, sensor, series}]`, a series' rows
 * being `[first day of the period, value, day taken?]`.
 *
 * `usual` is the mean of the same sensor's readings for the same period of the year over
 * every year read; `anomaly` is the reading less that.
 */
export function greennessRows(parts) {
  const rows = [];
  for (const { dataset, sensor, series } of parts) {
    const mine = series.rows.map(([date, value, taken]) => ({ record: `${dataset}|${date}`, dataset, sensor, date, taken: taken ?? null, ...when(date), greenness: finite(value) ? value : null }));
    const usual = usualBy(mine, (r) => r.date.slice(5), (r) => r.greenness);
    for (const r of mine) {
      const u = usual(r);
      rows.push({ ...r, usual: round(u.usual), anomaly: round(u.anomaly), usual_n: u.n });
    }
  }
  return rows;
}

/**
 * Terra's and Aqua's readings of the same ground, paired where their periods overlap.
 *
 * Aqua's sixteen-day periods start eight days after Terra's, so a pair shares eight days.
 * Returns the pairs and their agreement (`stats.js:agreement`, Terra less Aqua).
 */
export function sensorPairs(terra, aqua) {
  const byDate = new Map(terra.rows.map(([date, value]) => [date, value]));
  const rows = [];
  for (const [date, value] of aqua.rows) {
    const earlier = addDays(date, -8);
    const t = byDate.get(earlier);
    if (!finite(t) || !finite(value)) continue;
    rows.push({ record: `pair|${earlier}`, terra_date: earlier, aqua_date: date, ...when(date), terra: t, aqua: value, mean: round((t + value) / 2), difference: round(t - value) });
  }
  const { rows: _, ...summary } = agreement(rows.map((r) => [r.terra, r.aqua]));
  return { rows, summary };
}

// ── surface temperature ──────────────────────────────────────────────────────────────────

/**
 * One row per pass of a satellite that read the surface's temperature. A series' rows are
 * `[first day of the period, day K, day hour, night K, night hour]`; hours are local solar.
 */
export function surfaceRows(parts) {
  const rows = [];
  for (const { dataset, sensor, series } of parts) {
    const mine = [];
    for (const [date, dayK, dayHour, nightK, nightHour] of series.rows) {
      if (finite(dayK)) mine.push({ record: `${dataset}|${date}|day`, dataset, sensor, pass: "day", overpass: `${sensor}, day`, date, ...when(date), temperature: dayK, hour: finite(dayHour) ? dayHour : null });
      if (finite(nightK)) mine.push({ record: `${dataset}|${date}|night`, dataset, sensor, pass: "night", overpass: `${sensor}, night`, date, ...when(date), temperature: nightK, hour: finite(nightHour) ? nightHour : null });
    }
    const usual = usualBy(mine, (r) => `${r.pass}${r.date.slice(5)}`, (r) => r.temperature);
    for (const r of mine) {
      const u = usual(r);
      rows.push({ ...r, usual: round(u.usual, 2), anomaly: round(u.anomaly, 2), usual_n: u.n });
    }
  }
  return rows;
}

// ── the soil of the reanalysis ───────────────────────────────────────────────────────────

/**
 * One row per day and layer of the reanalysis's soil. `series.rows` are
 * `[date, t0, t1, t2, t3, m0, m1, m2, m3]`; `layers` are `[top, bottom]` in centimetres.
 * `moisture_change` is the layer's water content less the day before's.
 */
export function soilLayerRows(series, layers) {
  const rows = [];
  const labels = layers.map(([a, b]) => `${a}–${b} cm`);
  let before = null;
  for (const row of series.rows) {
    const date = row[0];
    const consecutive = before && dayOf(date) - dayOf(before[0]) === 1;
    layers.forEach(([top, bottom], i) => {
      const temperature = row[1 + i];
      const moisture = row[1 + layers.length + i];
      rows.push({
        record: `soil|${date}|${top}-${bottom}`,
        date,
        ...when(date),
        layer: labels[i],
        depth: (top + bottom) / 2,
        top,
        bottom,
        temperature: finite(temperature) ? temperature : null,
        moisture: finite(moisture) ? moisture : null,
        moisture_change: consecutive && finite(moisture) && finite(before[1 + layers.length + i]) ? round(moisture - before[1 + layers.length + i]) : null,
      });
    });
    before = row;
  }
  return { rows, layers: labels };
}

// ── the weather of each day ──────────────────────────────────────────────────────────────

/**
 * One row per day of the weather archive. `rows` are `[date, mean, max, min, rain, et0]`
 * (°C, °C, °C, mm, mm). `deficit` is rain less the reference evapotranspiration; it is a
 * difference of two of the archive's numbers, not a water balance (no runoff, no storage).
 */
export function weatherRows(rows) {
  const mine = rows.map(([date, temperature, tmax, tmin, rain, et0]) => ({
    record: `day|${date}`,
    date,
    ...when(date),
    temperature: finite(temperature) ? temperature : null,
    tmax: finite(tmax) ? tmax : null,
    tmin: finite(tmin) ? tmin : null,
    range: finite(tmax) && finite(tmin) ? round(tmax - tmin, 1) : null,
    rain: finite(rain) ? rain : null,
    et0: finite(et0) ? et0 : null,
    deficit: finite(rain) && finite(et0) ? round(rain - et0, 2) : null,
    wet: !finite(rain) ? null : rain >= 1 ? "1 mm or more" : rain > 0 ? "under 1 mm" : "none",
  }));
  // Rain added up from each 1 July: the rain year of a summer-rain country.
  let sum = 0;
  let whole = true;
  for (const r of mine) {
    if (r.date.slice(5) === "07-01") {
      sum = 0;
      whole = true;
    }
    if (r.rain == null) whole = false;
    else sum += r.rain;
    r.rain_since_july = whole ? round(sum, 1) : null;
    r.rain_year = r.date.slice(5) >= "07-01" ? `${r.date.slice(0, 4)}/${String(Number(r.date.slice(2, 4)) + 1).padStart(2, "0")}` : `${Number(r.date.slice(0, 4)) - 1}/${r.date.slice(2, 4)}`;
  }
  const usual = usualBy(mine, (r) => r.date.slice(5), (r) => r.temperature);
  return mine.map((r) => {
    const u = usual(r);
    return { ...r, usual: round(u.usual, 2), anomaly: round(u.anomaly, 2), usual_n: u.n };
  });
}

// ── greenness and the rain before it ─────────────────────────────────────────────────────

export const RAIN_WINDOWS = Object.freeze([16, 32, 64, 96]);

/**
 * One row per greenness reading, with the rain that fell in the days before its period
 * began. `green` rows are `greennessRows` of one sensor; `weather` rows are `weatherRows`.
 * A window with a day of rain missing gives `null`.
 */
export function responseRows(green, weather) {
  const rain = new Map(weather.map((r) => [dayOf(r.date), r.rain]));
  const total = (end, days) => {
    let s = 0;
    for (let d = end - days; d < end; d += 1) {
      const v = rain.get(d);
      if (!finite(v)) return null;
      s += v;
    }
    return round(s, 1);
  };
  return green.map((g) => {
    const end = dayOf(g.date);
    const row = { record: g.record, date: g.date, year: g.year, day: g.day, month: g.month, in_year: g.in_year, greenness: g.greenness, anomaly: g.anomaly };
    for (const days of RAIN_WINDOWS) row[`rain_${days}`] = total(end, days);
    return row;
  });
}

/**
 * Correlations at each lag, in sixteen-day periods, on Terra's axis of 23 periods a year.
 *
 * Three pairs: greenness after itself (the year's cycle shows as a wave), the anomaly of
 * greenness after itself (what is left once the usual year is taken away), and the anomaly of
 * greenness after the anomaly of the rain that fell in a period. `maxLag` periods.
 */
export function lagRows(green, weather, maxLag = 23) {
  const rain = new Map(weather.map((r) => [dayOf(r.date), r.rain]));
  const years = [...new Set(green.map((g) => Number(g.in_year)))].sort((a, b) => a - b);
  if (!years.length) return [];
  const first = years[0];
  const n = (years[years.length - 1] - first + 1) * 23;
  const value = new Array(n).fill(NaN);
  const anomaly = new Array(n).fill(NaN);
  const fell = new Array(n).fill(NaN);
  const slots = [];
  for (const g of green) {
    const at = (Number(g.in_year) - first) * 23 + Math.round((g.day - 1) / 16);
    if (at < 0 || at >= n) continue;
    if (finite(g.greenness)) value[at] = g.greenness;
    if (finite(g.anomaly)) anomaly[at] = g.anomaly;
    let s = 0;
    let whole = true;
    for (let d = dayOf(g.date); d < dayOf(g.date) + 16; d += 1) {
      const v = rain.get(d);
      if (!finite(v)) whole = false;
      else s += v;
    }
    if (whole) fell[at] = s;
    slots.push({ at, period: at % 23 });
  }
  // Rain's own usual year, per period, so that wet seasons do not stand in for wet spells.
  const usual = usualBy(slots.filter((s) => finite(fell[s.at])), (s) => s.period, (s) => fell[s.at]);
  const rainAnomaly = new Array(n).fill(NaN);
  for (const s of slots) {
    const u = usual(s);
    if (u.anomaly != null) rainAnomaly[s.at] = u.anomaly;
  }
  const out = [];
  const add = (pair, x, y) => {
    for (const { lag, r, n: pairs } of lagged(x, y, maxLag)) {
      out.push({ record: `${pair}|${lag}`, pair, lag, lag_days: lag * 16, r: round(r), pairs });
    }
  };
  add("greenness after greenness", value, value);
  add("greenness anomaly after itself", anomaly, anomaly);
  add("greenness anomaly after rain anomaly", rainAnomaly, anomaly);
  return out;
}

/**
 * Greenness around each burn: the readings from 96 days before a mapped burn to 400 days
 * after, with the days since it. `burns` are dates; `green` rows are one sensor's.
 */
export function recoveryRows(green, burns) {
  const rows = [];
  for (const burn of burns) {
    const at = dayOf(burn);
    for (const g of green) {
      const since = dayOf(g.date) - at;
      if (since < -96 || since > 400) continue;
      rows.push({ record: `${burn}|${g.record}`, burn, reading: g.record, since, greenness: g.greenness, anomaly: g.anomaly, side: since < 0 ? "before the burn" : "after the burn" });
    }
  }
  return rows;
}

// ── the ground ───────────────────────────────────────────────────────────────────────────

/** Metres in one degree of latitude and of longitude at a latitude (WGS 84 series). */
export function metresPerDegree(latitude) {
  const p = (latitude * Math.PI) / 180;
  return {
    north: 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p) - 0.0023 * Math.cos(6 * p),
    east: 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p),
  };
}

/** The light a relief is shaded under: from the north-west, half way up the sky. */
export const LIGHT = Object.freeze({ azimuth: 315, altitude: 45 });

const STATUSES = ["contested", "read", "derived", "assumed", "open"];
const DRAINS = ["none", "undecided", "pit", "north", "east", "south", "west"];

/** The finest level of a terrain scene as height bands in metres, with the cell's size. */
export function heightsOf(scene, floorM) {
  const level = scene.surface.levels[0];
  const geo = scene.georeference;
  const north = Number(geo.north);
  const per = metresPerDegree(north - (level.rows / 2) * Number(geo.step_down));
  const lo = level.lo.map((v) => (v == null ? NaN : v * floorM));
  const hi = level.hi.map((v) => (v == null ? NaN : v * floorM));
  return { rows: level.rows, cols: level.cols, lo, hi, dx: Number(geo.step_across) * per.east, dy: Number(geo.step_down) * per.north, level };
}

/**
 * One row per cell of the ground. `scene` is a terrain record's scene
 * (`lib/gdt/record.js`), `floorM` the metres in one count of height.
 *
 * `east` and `north` are metres from the window's south-west corner. `drain` and `status`
 * are the terrain extension's own words; `drained` counts the cells that drain into a cell
 * along its decisions.
 */
export function terrainRows(scene, floorM) {
  const { rows: R, cols: C, lo, hi, dx, dy, level } = heightsOf(scene, floorM);
  const mid = lo.map((v, i) => (v + hi[i]) / 2);
  const s = slopes(lo, hi, R, C, dx, dy);
  const rug = ruggedness(mid, R, C);
  const lit = shade(mid, R, C, dx, dy, LIGHT);
  const drain = level.drain.map((d) => DRAINS[d] ?? "none");
  const { count } = drainedInto(drain, R, C);
  const lowest = Math.min(...lo.filter(Number.isFinite));
  const rows = [];
  for (let i = 0; i < R * C; i += 1) {
    const r = Math.floor(i / C);
    const c = i % C;
    rows.push({
      record: `G[${r},${c}]`,
      at: i,
      row: r,
      col: c,
      east: round(c * dx, 1),
      north: round((R - 1 - r) * dy, 1),
      low: round(lo[i], 1),
      high: round(hi[i], 1),
      height: round(mid[i], 1),
      above_lowest: round(mid[i] - lowest, 1),
      slope_low: round(s.slope_low[i], 2),
      slope_high: round(s.slope_high[i], 2),
      slope: round(s.slope_mid[i], 2),
      aspect: s.aspect[i] == null ? null : round(s.aspect[i], 1),
      faces: s.faces[i],
      rugged: round(rug[i], 2),
      shade: round(lit[i], 3),
      drain: drain[i],
      drained: count[i],
      status: STATUSES[level.status[i]] ?? "open",
    });
  }
  return { rows, cell: { east_m: dx, north_m: dy }, lowest };
}

/** One row per cell of every level of the scene: the same ground at 1, 2 and 4 cells a side. */
export function terrainLevelRows(scene, floorM) {
  const base = heightsOf(scene, floorM);
  const rows = [];
  const labels = [];
  scene.surface.levels.forEach((level, depth) => {
    const side = Math.round(base.dx * level.span);
    const label = `${level.span} × ${level.span} cells (about ${side} m)`;
    labels.push(label);
    for (let i = 0; i < level.rows * level.cols; i += 1) {
      if (level.lo[i] == null) continue;
      const n = level.n[i] || 1;
      const r = Math.floor(i / level.cols);
      const c = i % level.cols;
      const low = (level.lo[i] * floorM) / n;
      const high = (level.hi[i] * floorM) / n;
      rows.push({
        record: `G^${depth}[${r},${c}]`,
        level: label,
        cells: n,
        east: round((c + 0.5) * level.span * base.dx, 1),
        north: round((level.rows - r - 0.5) * level.span * base.dy, 1),
        low: round(low, 2),
        high: round(high, 2),
        height: round((low + high) / 2, 2),
        width: round(high - low, 2),
      });
    }
  });
  return { rows, levels: labels };
}

/** The horizon from the cell the place falls in: one row per bearing (`ground.js:horizon`). */
export function horizonRows(scene, floorM, at) {
  const { rows: R, cols: C, lo, hi, dx, dy } = heightsOf(scene, floorM);
  return horizon(lo, hi, R, C, dx, dy, at).map((h) => ({
    record: `horizon|${h.bearing}`,
    bearing: h.bearing,
    low: round(h.low, 2),
    high: round(h.high, 2),
    width: h.low == null ? null : round(h.high - h.low, 2),
    reach: Math.round(h.reach_m),
  }));
}

// ── soil ─────────────────────────────────────────────────────────────────────────────────

/** A property's name in both soil products, where both carry it in the same unit. */
export const SOIL_SAME = Object.freeze({
  clay: { column: "clay", cells: "clay_content", label: "clay", unit: "%" },
  sand: { column: "sand", cells: "sand_content", label: "sand", unit: "%" },
  silt: { column: "silt", cells: "silt_content", label: "silt", unit: "%" },
  ph: { column: "phh2o", cells: "ph", label: "pH in water", unit: "" },
  carbon: { column: "soc", cells: "carbon_organic", label: "organic carbon", unit: "g/kg" },
  density: { column: "bdod", cells: "bulk_density", label: "bulk density", unit: "g/cm³" },
  cec: { column: "cec", cells: "cation_exchange_capacity", label: "cation exchange capacity", unit: "cmol/kg" },
});

const ONLY_COLUMN = { cfvo: ["coarse fragments (SoilGrids)", "cm³/100 cm³"], nitrogen: ["nitrogen", "g/kg"] };

/**
 * One row per property, depth and product: the band each soil product gives at the place.
 *
 * - SoilGrids (`column`): the 5th to 95th percentile of its prediction, the median as `mid`.
 * - iSDAsoil (`cells`): the band of the cell the place falls in (its mean, two standard
 *   deviations either side, as `lib/soil/soil.js` reads it).
 *
 * ⚠️ Both are models' predictions, trained on overlapping soil profiles. Two of them
 * agreeing is not two observations agreeing.
 */
export function soilBandRows(column, cells) {
  const rows = [];
  const nameOf = (id) => Object.entries(SOIL_SAME).find(([, s]) => s.column === id);
  for (const p of column ?? []) {
    const same = nameOf(p.property);
    const [label, unit] = same ? [same[1].label, same[1].unit] : ONLY_COLUMN[p.property] ?? [p.property, p.unit];
    for (const d of p.depths) {
      if (!finite(d.low) || !finite(d.high)) continue;
      rows.push({
        record: `soilgrids|${p.property}|${d.top}-${d.bottom}`,
        product: "SoilGrids",
        property: label,
        unit,
        depth: `${d.top}–${d.bottom} cm`,
        top: d.top,
        bottom: d.bottom,
        low: d.low,
        high: d.high,
        mid: finite(d.mid) ? d.mid : null,
        width: round(d.high - d.low, 3),
        band: `${String(d.top).padStart(3, "0")}–${d.bottom} cm, SoilGrids`,
      });
    }
  }
  if (cells) {
    for (const p of cells.properties) {
      if (p.why) continue;
      const same = Object.values(SOIL_SAME).find((s) => s.cells === p.id);
      for (const d of p.depths) {
        const at = cells.place_cell;
        if (at == null || at < 0) continue;
        const low = unpackFloats(d.low)[at];
        const high = unpackFloats(d.high)[at];
        const value = unpackFloats(d.value)[at];
        if (!finite(low) || !finite(high)) continue;
        rows.push({
          record: `isdasoil|${p.id}|${d.top}-${d.bottom}`,
          product: "iSDAsoil",
          property: same ? same.label : `${p.label} (iSDAsoil)`,
          unit: same ? same.unit : p.unit ?? "",
          depth: `${d.top}–${d.bottom} cm`,
          top: d.top,
          bottom: d.bottom,
          low: round(low, 3),
          high: round(high, 3),
          mid: finite(value) ? round(value, 3) : null,
          width: round(high - low, 3),
          band: `${String(d.top).padStart(3, "0")}–${d.bottom} cm, iSDAsoil`,
        });
      }
    }
  }
  return rows;
}

/**
 * One row per cell and depth of one property of the soil cells, for the ground around the
 * place. `east` and `north` are metres from the window's south-west corner.
 */
export function soilCellRows(cells, propertyId) {
  const p = cells.properties.find((x) => x.id === propertyId && !x.why);
  if (!p) return { rows: [], needs: `the property ${propertyId} among those read` };
  const g = cells.grid;
  const per = metresPerDegree(g.north - (g.rows * g.span * g.step_down) / 2);
  const dx = g.span * g.step_across * per.east;
  const dy = g.span * g.step_down * per.north;
  const rows = [];
  for (const d of p.depths) {
    const value = unpackFloats(d.value);
    const low = unpackFloats(d.low);
    const high = unpackFloats(d.high);
    for (let i = 0; i < g.cells; i += 1) {
      if (!finite(value[i])) continue;
      const r = Math.floor(i / g.cols);
      const c = i % g.cols;
      rows.push({
        record: `${p.id}|${d.top}-${d.bottom}|${i}`,
        depth: `${d.top}–${d.bottom} cm`,
        down: -(d.top + d.bottom) / 2,
        east: round((c + 0.5) * dx, 1),
        north: round((g.rows - r - 0.5) * dy, 1),
        value: round(value[i], 3),
        low: round(low[i], 3),
        high: round(high[i], 3),
        width: finite(low[i]) && finite(high[i]) ? round(high[i] - low[i], 3) : null,
        here: i === cells.place_cell ? "the place's cell" : "another cell",
      });
    }
  }
  return { rows, label: p.label, unit: p.unit ?? "", cell_m: Math.round(dx) };
}

// ── captures ─────────────────────────────────────────────────────────────────────────────

/**
 * One row per Sentinel-2 capture of the place: when, by which satellite, how clear, where
 * the sun stood, and the days since the capture before it.
 */
export const REPEAT_DAYS = 10;

export function captureRows(captures, cellsTotal) {
  const rows = [];
  let before = null;
  const lastOf = new Map();
  for (const c of [...captures].sort((a, b) => (a.time < b.time ? -1 : 1))) {
    const date = c.time.slice(0, 10);
    const t = Date.parse(c.time) / 86400000;
    // Seconds by which this capture missed a whole number of the orbit's ten-day repeats
    // after the same satellite's capture before it.
    const earlier = lastOf.get(c.platform);
    const repeats = earlier == null ? 0 : Math.round((t - earlier) / REPEAT_DAYS);
    const off = repeats >= 1 ? round((t - earlier - repeats * REPEAT_DAYS) * 86400, 1) : null;
    lastOf.set(c.platform, t);
    let clear = null;
    let greenness = null;
    if (c.cells) {
      const cells = unpack(c.cells);
      let s = 0;
      let n = 0;
      for (const v of cells) {
        if (!Number.isNaN(v)) {
          s += v;
          n += 1;
        }
      }
      clear = round(n / (cellsTotal || cells.length), 3);
      greenness = n ? round(s / n) : null;
    }
    rows.push({
      record: c.id,
      time: c.time,
      date,
      ...when(date),
      platform: c.platform,
      cloud: finite(c.cloud_cover) ? c.cloud_cover : null,
      sun_elevation: finite(c.sun_elevation) ? c.sun_elevation : null,
      sun_azimuth: finite(c.sun_azimuth) ? c.sun_azimuth : null,
      clear,
      greenness,
      gap: before == null ? null : round(t - before, 2),
      repeat_off: off != null && Math.abs(off) < 3600 ? off : null,
      read: c.cells ? "read" : c.why ? "not fetched" : "no clear cell",
    });
    before = t;
  }
  return rows;
}

/**
 * One row per reading or acquisition of every source: what was read, and when. `sources`:
 * `[{source, dates}]`.
 */
export function eventRows(sources) {
  const rows = [];
  for (const { source, dates } of sources) {
    for (const date of dates) rows.push({ record: `${source}|${date}`, source, date, ...when(date) });
  }
  return rows;
}

// ── the air ──────────────────────────────────────────────────────────────────────────────

/** The weather engine's tools asked of each hour, in an order that lets one feed the next. */
export const AIR_TOOLS = Object.freeze([
  "saturation-vapour-pressure",
  "vapour-pressure",
  "dew-point",
  "wet-bulb-temperature",
  "virtual-temperature",
  "potential-temperature",
  "equivalent-potential-temperature",
  "lifting-condensation-level",
  "humidity",
  "air-density",
  "sound-speed",
  "dynamic-viscosity",
  "pressure-altitude",
  "density-altitude",
  "radio-refractivity",
  "optical-refractivity",
  "apparent-temperature",
  "wind-chill",
]);

/**
 * What the page states so that a tool can be asked. The optical tool wants the light's
 * wavelength; green light, the middle of the range the tool is for, is stated here and
 * shown as stated.
 */
export const AIR_STATED = Object.freeze({ wavelength: { value: 5.5e-7, why: "green light of 550 nm, the middle of the range the optical tool is for" } });

/**
 * One row per hour and quantity of the air: the forecast's bands, and what the weather
 * engine derives from them.
 *
 * - `forecast`: `lib/gdw/forecast.js:bandsFromEnsemble`, whose bands span the members of an
 *   ensemble.
 * - `engine`: the weather engine (`describe()`, `evaluate(tool, inputs)`).
 * - `hours`: how many hours from the first to take.
 *
 * A tool is given every band it takes, whether the forecast's or an earlier tool's, so
 * `depth` is how many tools stand between a row and the forecast. A tool that refuses gives
 * a row with no band and the engine's own sentence: a refusal is a record too. A tool with an
 * input nothing holds is **not asked**, and its row says which input; that sentence is this
 * file's, not the engine's.
 */
export function airRows(forecast, engine, { hours = 168, tools = AIR_TOOLS, stated = AIR_STATED } = {}) {
  const manifest = engine.describe();
  const defs = tools.map((name) => manifest.tools.find((t) => t.name === name)).filter(Boolean);
  // Each quantity's unit, as the manifest gives it for the slot wherever a tool takes or gives it.
  const units = new Map();
  for (const t of manifest.tools) for (const io of [...t.inputs, ...t.outputs]) if (!units.has(io.slot)) units.set(io.slot, symbol(io.unit));
  const named = (slot) => (units.get(slot) ? `${slot} (${units.get(slot)})` : slot);
  const rows = [];
  const taken = forecast.hours.slice(0, hours);
  const t0 = Date.parse(taken[0]?.time ?? "");
  for (const h of taken) {
    const hour = round((Date.parse(h.time) - t0) / 3600000, 2);
    const held = {};
    const depth = {};
    const unitOf = {};
    for (const [slot, band] of Object.entries(h.inputs)) {
      if (slot === "precipitation") continue;
      held[`${slot}_low`] = band.lo;
      held[`${slot}_high`] = band.hi;
      depth[slot] = 0;
      rows.push({ record: `air|${h.time}|${slot}`, time: h.time, hour, quantity: slot, named: named(slot), family: "forecast", basis: "reading", tool: "ensemble forecast", low: round(band.lo, 6), high: round(band.hi, 6), width: round(band.hi - band.lo, 6), depth: 0, steps: "0", status: "band", sentence: null });
    }
    for (const [slot, s] of Object.entries(stated)) {
      held[`${slot}_low`] = s.value;
      held[`${slot}_high`] = s.value;
      depth[slot] = 0;
      rows.push({ record: `air|${h.time}|${slot}`, time: h.time, hour, quantity: slot, named: named(slot), family: "stated", basis: "stated", tool: "stated by the page", low: s.value, high: s.value, width: 0, depth: 0, steps: "0", status: "band", sentence: s.why });
    }
    for (const tool of defs) {
      const inputs = {};
      let missing = null;
      let deep = 0;
      for (const input of tool.inputs) {
        if (input.kind !== "quantity") {
          missing = input.slot;
          break;
        }
        const [lowKey, highKey] = input.k1;
        if (held[lowKey] == null || held[highKey] == null) {
          missing = input.slot;
          break;
        }
        inputs[lowKey] = held[lowKey];
        inputs[highKey] = held[highKey];
        deep = Math.max(deep, depth[input.slot] ?? 0);
      }
      const out = missing ? null : engine.evaluate(tool.name, inputs);
      for (const output of tool.outputs) {
        if (output.kind !== "quantity") continue;
        const [lowKey, highKey] = output.k1;
        const low = out?.values?.[lowKey];
        const high = out?.values?.[highKey];
        const got = finite(low) && finite(high);
        // The first tool to give a quantity keeps it; a second would overwrite a band another
        // row already rests on.
        if (got && held[lowKey] == null) {
          held[lowKey] = low;
          held[highKey] = high;
          depth[output.slot] = deep + 1;
        }
        unitOf[output.slot] = output.unit;
        rows.push({
          record: `air|${h.time}|${output.slot}`,
          time: h.time,
          hour,
          quantity: output.slot,
          named: named(output.slot),
          family: tool.family,
          basis: "derived",
          tool: tool.name,
          low: got ? low : null,
          high: got ? high : null,
          width: got ? round(high - low, 6) : null,
          depth: deep + 1,
          steps: String(deep + 1),
          takes: tool.inputs.map((i) => i.slot),
          status: got ? "band" : missing ? "not asked" : "refused",
          sentence: got ? null : missing ? `not asked: no band is held for ${missing}` : out.refused ?? "the engine gave no band",
        });
      }
    }
  }
  return rows;
}

/**
 * The weather engine's tools as edges: one row per input a tool takes for an output it
 * gives. `held` names the quantities there are bands for; a tool whose inputs are all held
 * is `"can be asked"`, any other names what it waits for.
 */
export function toolEdges(manifest, held) {
  const have = new Set(held);
  const rows = [];
  for (const tool of manifest.tools) {
    const missing = tool.inputs.filter((i) => !have.has(i.slot)).map((i) => i.slot);
    for (const input of tool.inputs) {
      for (const output of tool.outputs) {
        rows.push({
          record: `${tool.name}|${input.slot}|${output.slot}`,
          tool: tool.name,
          family: tool.family,
          source: input.slot,
          target: output.slot,
          state: missing.length ? "waits for an input" : "can be asked",
          waits_for: missing.join(", ") || null,
          held: have.has(input.slot) ? "held" : "not held",
        });
      }
    }
  }
  return rows;
}

// ── satellites ───────────────────────────────────────────────────────────────────────────

const A = 6378.137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const RAD = Math.PI / 180;

/** Earth-centred, Earth-fixed kilometres of a point given by latitude, longitude and height (WGS 84). */
export function ecef(latitude, longitude, heightKm) {
  const p = latitude * RAD;
  const l = longitude * RAD;
  const n = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  return [(n + heightKm) * Math.cos(p) * Math.cos(l), (n + heightKm) * Math.cos(p) * Math.sin(l), (n * (1 - E2) + heightKm) * Math.sin(p)];
}

/**
 * Where a satellite stands as seen from a place: `{azimuth, elevation, range_km}`, from the
 * point under it and its height. Straight lines; the air's bending is not applied.
 */
export function look(place, sub) {
  const o = ecef(place.latitude, place.longitude, place.height_km ?? 0);
  const s = ecef(sub.latitude, sub.longitude, sub.altitude_km);
  const d = [s[0] - o[0], s[1] - o[1], s[2] - o[2]];
  const p = place.latitude * RAD;
  const l = place.longitude * RAD;
  const east = -Math.sin(l) * d[0] + Math.cos(l) * d[1];
  const north = -Math.sin(p) * Math.cos(l) * d[0] - Math.sin(p) * Math.sin(l) * d[1] + Math.cos(p) * d[2];
  const up = Math.cos(p) * Math.cos(l) * d[0] + Math.cos(p) * Math.sin(l) * d[1] + Math.sin(p) * d[2];
  const range = Math.hypot(d[0], d[1], d[2]);
  return { azimuth: (Math.atan2(east, north) / RAD + 360) % 360, elevation: Math.asin(up / range) / RAD, range_km: range };
}

/**
 * One row per sample of each satellite's track.
 *
 * `tracks`: the engine's (`/api/orbit/tracks`), samples `[unix, latitude, longitude,
 * altitude_km, elevation_deg]`. The engine gives the elevation; the bearing and the distance
 * are worked out here from the point under the satellite, and `elevation_here` is this
 * file's elevation, kept beside the engine's so the two can be compared.
 *
 * `horizonAt(bearing)` gives the ground's horizon band at a bearing, or `null`; with it,
 * `sky` says whether a satellite above the level horizon is clear of the ground.
 */
export function trackRows(tracks, place, horizonAt = null) {
  const rows = [];
  for (const track of tracks) {
    const t0 = track.samples[0]?.[0] ?? 0;
    const mine = track.samples.map(([unix, latitude, longitude, altitude_km, elevation]) => {
      const seen = look(place, { latitude, longitude, altitude_km });
      // The engine's elevation is the one used; this file's is kept beside it.
      return { unix, latitude, longitude, altitude_km, elevation: finite(elevation) ? elevation : seen.elevation, engine: finite(elevation), here: seen.elevation, azimuth: seen.azimuth, range_km: seen.range_km, fixed: ecef(latitude, longitude, altitude_km) };
    });
    mine.forEach((s, i) => {
      const a = mine[i - 1];
      const b = mine[i + 1];
      const rate = a && b ? (b.range_km - a.range_km) / (b.unix - a.unix) : null;
      const up = s.elevation >= 0;
      let sky = "below the level horizon";
      if (up) {
        const h = horizonAt ? horizonAt(s.azimuth) : null;
        sky = !h || h.low == null ? "above the level horizon" : s.elevation > h.high ? "clear of the ground" : s.elevation < h.low ? "behind the ground" : "undecided against the ground";
      }
      const zenith = 90 - s.elevation;
      rows.push({
        record: `${track.id}|${s.unix}`,
        satellite: track.label ?? track.id,
        unix: s.unix,
        hours: round((s.unix - t0) / 3600, 4),
        latitude: s.latitude,
        longitude: s.longitude,
        altitude: s.altitude_km,
        elevation: s.elevation,
        elevation_here: round(s.here, 2),
        elevation_difference: s.engine ? round(s.here - s.elevation, 3) : null,
        x: round(s.fixed[0], 1),
        y: round(s.fixed[1], 1),
        z: round(s.fixed[2], 1),
        azimuth: round(s.azimuth, 2),
        range: round(s.range_km, 1),
        range_rate: rate == null ? null : round(rate, 4),
        sky,
        sky_east: up ? round(zenith * Math.sin(s.azimuth * RAD), 2) : null,
        sky_north: up ? round(zenith * Math.cos(s.azimuth * RAD), 2) : null,
      });
    });
  }
  return rows;
}

/** One row per pass: each stretch a satellite stays above the level horizon. */
export function passRows(trackRowsOf) {
  const rows = [];
  let open = null;
  const close = () => {
    if (open) rows.push({ ...open, minutes: round((open.set - open.rise) * 60, 1), record: `${open.satellite}|${open.rise}` });
    open = null;
  };
  for (const r of trackRowsOf) {
    const up = finite(r.elevation) && r.elevation >= 0;
    if (open && (!up || open.satellite !== r.satellite)) close();
    if (!up) continue;
    if (!open) open = { satellite: r.satellite, rise: r.hours, set: r.hours, highest: r.elevation, rise_azimuth: r.azimuth, set_azimuth: r.azimuth, nearest: r.range };
    open.set = r.hours;
    open.set_azimuth = r.azimuth;
    open.highest = Math.max(open.highest, r.elevation);
    open.nearest = Math.min(open.nearest, r.range);
  }
  close();
  return rows;
}

// ── what an answer rests on ──────────────────────────────────────────────────────────────

/**
 * A reason's assembled extension as edges, one row per thing a slot takes.
 *
 * `extension` is `lib/reason/assemble.js:assemble`'s. `sensorsOf(dataset)` names the
 * instruments a dataset's readings come from. Edges run sensor → dataset → reading slot →
 * derived slot → … → the goal's slots.
 */
export function restsOnEdges(reason, extension, sensorsOf) {
  const rows = [];
  const add = (source, target, kind, extra = {}) => rows.push({ record: `${reason.id}|${source}→${target}`, reason: reason.label, source, target, kind, ...extra });
  for (const s of extension.slots) {
    const role = s.role;
    if (role === "reading") {
      const ids = s.binding?.datasets ?? (s.binding?.dataset ? [s.binding.dataset] : []);
      for (const id of ids) {
        add(id, s.slot, "is read from", { role });
        for (const sensor of sensorsOf(id)) add(sensor, id, "is made by", { role: "dataset" });
      }
      if (!ids.length) add("no dataset covers it", s.slot, "is open", { role });
    } else if (role === "derived" || role === "estimated") {
      for (const from of Object.values(s.takes ?? {})) add(from, s.slot, s.binding?.tool ? `by ${s.binding.tool}` : "takes", { role, tool: s.binding?.tool ?? null });
      for (const from of Object.values(s.uses ?? {})) add(from, s.slot, s.binding?.tool ? `by ${s.binding.tool}` : "uses", { role, tool: s.binding?.tool ?? null });
    }
  }
  return rows;
}

/**
 * One row per slot of an assembled extension: its role, how many steps it stands from a
 * reading, and the instruments it rests on. `edges` are `restsOnEdges`'; `depth` and
 * `sources` come from `metrics.js` (`depths`, `ancestry`); `isSensor(name)` says whether a
 * source is an instrument.
 */
export function slotRows(reason, extension, depth, sources, isSensor) {
  return extension.slots.map((s) => {
    const sensors = (sources.get(s.slot) ?? []).filter(isSensor);
    return {
      record: `${reason.id}|${s.slot}`,
      reason: reason.label,
      slot: s.slot,
      role: s.role,
      state: s.status === "open" ? "open" : "bound",
      tool: s.binding?.tool ?? (s.role === "reading" ? "read" : s.role),
      steps: depth.has(s.slot) ? String(depth.get(s.slot)) : "none",
      sensors: sensors.length,
      rests_on: sensors.join("; ") || null,
      needs: s.needs ?? null,
      goal: reason.goal?.among?.includes(s.slot) ? "an estimate of the goal" : "another slot",
    };
  });
}

/** One row per slot and instrument it rests on. */
export function ancestryRows(reason, extension, sources, isSensor) {
  const rows = [];
  for (const s of extension.slots) {
    for (const sensor of (sources.get(s.slot) ?? []).filter(isSensor)) {
      rows.push({ record: `${reason.id}|${s.slot}|${sensor}`, reason: reason.label, slot: s.slot, sensor, role: s.role, goal: reason.goal?.among?.includes(s.slot) ? "an estimate of the goal" : "another slot" });
    }
  }
  return rows;
}

/**
 * One row per instrument two slots both rest on, for every pair of slots. Two estimates of
 * one goal that appear here are not independent confirmations of each other.
 */
export function sharedRows(reason, extension, sources, isSensor) {
  const rows = [];
  const slots = extension.slots.filter((s) => s.role !== "stated");
  const among = new Set(reason.goal?.among ?? []);
  for (const a of slots) {
    for (const b of slots) {
      if (a.slot === b.slot) continue;
      const mine = new Set((sources.get(a.slot) ?? []).filter(isSensor));
      for (const sensor of (sources.get(b.slot) ?? []).filter(isSensor)) {
        if (mine.has(sensor)) rows.push({ record: `${reason.id}|${a.slot}|${b.slot}|${sensor}`, reason: reason.label, slot: a.slot, other: b.slot, sensor, both: among.has(a.slot) && among.has(b.slot) ? "two estimates of the goal" : "other pairs" });
      }
    }
  }
  return rows;
}

// ── cells of the captures ────────────────────────────────────────────────────────────────

const cellPlace = (grid, i) => {
  const per = metresPerDegree(grid.north - (grid.rows * grid.span * grid.step_down) / 2);
  const dx = grid.span * grid.step_across * per.east;
  const dy = grid.span * grid.step_down * per.north;
  const r = Math.floor(i / grid.cols);
  const c = i % grid.cols;
  return { east: round((c + 0.5) * dx, 1), north: round((grid.rows - r - 0.5) * dy, 1) };
};

/** One row per cell of each of the newest `count` captures that were read. */
export function indexMapRows(captures, grid, count = 6) {
  const read = [...captures].filter((c) => c.cells).sort((a, b) => (a.time < b.time ? -1 : 1)).slice(-count);
  const rows = [];
  for (const c of read) {
    const cells = unpack(c.cells);
    const capture = `${c.time.slice(0, 10)} ${c.platform}`;
    for (let i = 0; i < cells.length; i += 1) {
      if (Number.isNaN(cells[i])) continue;
      rows.push({ record: `${c.id}|${i}`, capture, ...cellPlace(grid, i), greenness: round(cells[i]) });
    }
  }
  return { rows, captures: read.map((c) => `${c.time.slice(0, 10)} ${c.platform}`) };
}

/**
 * One row per cell of the ground the captures are summed into: over every capture read,
 * how often the cell was clear, and the mean and spread of its greenness.
 */
export function cellQualityRows(captures, grid) {
  const n = grid.cells;
  const seen = new Int32Array(n);
  const sum = new Float64Array(n);
  const squares = new Float64Array(n);
  let total = 0;
  for (const c of captures) {
    if (!c.cells) continue;
    total += 1;
    const cells = unpack(c.cells);
    for (let i = 0; i < n; i += 1) {
      const v = cells[i];
      if (Number.isNaN(v)) continue;
      seen[i] += 1;
      sum[i] += v;
      squares[i] += v * v;
    }
  }
  const rows = [];
  for (let i = 0; i < n; i += 1) {
    const mean = seen[i] ? sum[i] / seen[i] : null;
    rows.push({
      record: `cell|${i}`,
      ...cellPlace(grid, i),
      clear_share: total ? round(seen[i] / total, 3) : null,
      times_clear: seen[i],
      mean: round(mean),
      spread: seen[i] > 1 ? round(Math.sqrt(Math.max(0, (squares[i] - seen[i] * mean * mean) / (seen[i] - 1)))) : null,
    });
  }
  return { rows, captures: total };
}

// ── two soil products on one property ────────────────────────────────────────────────────

/**
 * Where the two soil products' bands for one property can be set side by side: one row per
 * pair of layers that share depth. `relation` is `"share values"` or `"share none"`; the
 * shared band is given only in the first case.
 *
 * ⚠️ The layers differ (0–5 cm against 0–20 cm), so a pair compares two different pieces of
 * soil. And a shared band is narrower than either only if both products are right.
 */
export function soilOverlapRows(bands) {
  const rows = [];
  const a = bands.filter((b) => b.product === "SoilGrids");
  const b = bands.filter((x) => x.product === "iSDAsoil");
  for (const x of a) {
    for (const y of b) {
      if (x.property !== y.property || x.unit !== y.unit) continue;
      if (x.bottom <= y.top || y.bottom <= x.top) continue;
      const low = Math.max(x.low, y.low);
      const high = Math.min(x.high, y.high);
      const shares = low <= high;
      rows.push({
        record: `${x.record}×${y.record}`,
        property: x.property,
        unit: x.unit,
        layers: `${x.depth} and ${y.depth}`,
        relation: shares ? "share values" : "share none",
        low: shares ? round(low, 3) : null,
        high: shares ? round(high, 3) : null,
        width_first: x.width,
        width_second: y.width,
        width_shared: shares ? round(high - low, 3) : null,
        narrower_by: shares && Math.min(x.width, y.width) > 0 ? round(1 - (high - low) / Math.min(x.width, y.width), 3) : null,
      });
    }
  }
  return rows;
}

// ── small tables made from columns ───────────────────────────────────────────────────────

/** The sources as supports: one row per dataset, with its cell's size and its period. */
export function supportRows(datasets) {
  return datasets
    .filter((d) => d.reader)
    .map((d) => ({
      record: d.id,
      dataset: d.id,
      carries: d.provides[0],
      cell: finite(d.resolution_m) ? d.resolution_m : null,
      period: finite(d.period_days) ? d.period_days : null,
      since: d.temporal?.start ? Number(d.temporal.start.slice(0, 4)) : null,
      repeats: d.period_days ? "repeats" : "one survey",
    }));
}

/**
 * Half the mean squared difference of heights at each distance, along rows (east–west) and
 * along columns (north–south): the variogram of the middle heights. `maxCells` cells apart.
 */
export function variogramRows(terrain, cell, maxCells = 40) {
  const rows = [];
  const R = Math.max(...terrain.map((t) => t.row)) + 1;
  const C = Math.max(...terrain.map((t) => t.col)) + 1;
  const z = new Float64Array(R * C).fill(NaN);
  for (const t of terrain) z[t.row * C + t.col] = t.height;
  for (const [direction, dr, dc, step] of [["east–west", 0, 1, cell.east_m], ["north–south", 1, 0, cell.north_m]]) {
    for (let h = 1; h <= maxCells; h += 1) {
      let s = 0;
      let n = 0;
      for (let r = 0; r + dr * h < R; r += 1) {
        for (let c = 0; c + dc * h < C; c += 1) {
          const a = z[r * C + c];
          const b = z[(r + dr * h) * C + (c + dc * h)];
          if (Number.isNaN(a) || Number.isNaN(b)) continue;
          s += (a - b) ** 2;
          n += 1;
        }
      }
      if (n) rows.push({ record: `${direction}|${h}`, direction, distance: round(h * step, 1), half_squared: round(s / (2 * n), 3), pairs: n });
    }
  }
  return rows;
}

/**
 * How much of a daily series' variance lies at each period: the squared size of its Fourier
 * terms, for whole numbers of waves over the record from 1 to `waves`. The series must have
 * no gaps; the mean is taken off first.
 */
export function spectrumRows(values, name, { waves = 400, stepDays = 1 } = {}) {
  const n = values.length;
  const m = values.reduce((s, v) => s + v, 0) / n;
  const rows = [];
  for (let k = 1; k <= Math.min(waves, Math.floor(n / 2)); k += 1) {
    let re = 0;
    let im = 0;
    const w = (2 * Math.PI * k) / n;
    for (let i = 0; i < n; i += 1) {
      re += (values[i] - m) * Math.cos(w * i);
      im -= (values[i] - m) * Math.sin(w * i);
    }
    const power = (2 * (re * re + im * im)) / (n * n);
    rows.push({ record: `${name}|${k}`, series: name, waves: k, period: round((n * stepDays) / k, 2), per_year: round((k * 365.2422) / (n * stepDays), 4), power: round(power, 6) });
  }
  const total = rows.reduce((s, r) => s + r.power, 0);
  for (const r of rows) r.share = total > 0 ? round(r.power / total, 5) : null;
  return rows;
}

/** Pearson's r for every pair of named columns: `columns` is `{name: values}`, row-aligned. */
export function correlationRows(columns, pearsonOf) {
  const names = Object.keys(columns);
  const rows = [];
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      const { r, n } = pearsonOf(columns[names[i]], columns[names[j]]);
      rows.push({ record: `${names[i]}|${names[j]}`, first: names[i], second: names[j], pair: `${names[i]} and ${names[j]}`, r: round(r), pairs: n });
    }
  }
  return rows;
}

// ── change between two captures ──────────────────────────────────────────────────────────

/**
 * One row per block the change test certified, from a comparison of two captures
 * (`lib/api/change.js:compareCaptures`): its size, where it lies, the bands it changed in,
 * the band it changed most in, how many standard deviations beyond the interval the later
 * reading lay (`z`), that reading, and the interval the earlier capture allows.
 */
export function changeRows(data) {
  const span = data.side * data.pixel_m;
  return data.result.blocks.map((b) => {
    const side = b.size * data.pixel_m;
    return {
      record: `block|${b.size}|${b.row}|${b.col}`,
      side,
      size: `${side} m`,
      east: round((b.col + 0.5) * side, 1),
      north: round(span - (b.row + 0.5) * side, 1),
      bands: (b.bands ?? [b.band]).join(" + "),
      band_list: b.bands ?? [b.band],
      band: b.band,
      in_bands: (b.bands ?? [b.band]).length,
      z: b.z,
      after: b.after,
      lo: b.lo,
      hi: b.hi,
      way: finite(b.after) && finite(b.hi) && b.after > b.hi ? "brighter than allowed" : "darker than allowed",
    };
  });
}

/** A level's packed block codes as a grid: 0 not tested, 1 tested and not certified, 2 and 3 certified. */
export function changeCodes(level) {
  const raw = atob(level.codes);
  const values = new Array(level.w * level.h).fill(NaN);
  for (let i = 0; i < values.length && i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    values[i] = code === 0 ? NaN : code === 1 ? 0 : 1;
  }
  return { values, rows: level.h, cols: level.w };
}
