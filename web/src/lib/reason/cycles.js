/**
 * The runner's side of the cycle tools: how a slot bound to one of them is filled.
 *
 * `lib/cycle/` holds the arithmetic and knows nothing of slots. This file is the join: it
 * takes a slot of a reason, the series that were read and the day asked for, calls the
 * arithmetic on **what was known that day**, and returns a filled slot in the runner's form
 * (`run.js`). It also holds the two things a reason about cycles needs that a reason about
 * one estimate does not: its own check against the past, and its own verdict.
 *
 * # ⭐ Two reasons use it
 *
 * - `season-stage`: where the season stands, by the count, the colour and the shape of the
 *   day (`lib/cycle/season.js`). Its verdict is whether the three agree.
 * - `next-capture`: what the next satellite capture will read, cell by cell, and how the
 *   newest one compared (`lib/cycle/capture.js`). Its verdict is an interval with a record,
 *   like `vegetation-ahead`'s, so it uses the same verdict rule.
 *
 * # What is kept out of a slot
 *
 * A slot's value goes into the record of the run, which is kept in the browser. The
 * per-cell arrays of a capture and a whole derived series are too large for that and are
 * not needed to recompute the answer from the readings. They are put in `made[slot]`, which
 * lasts as long as the page, and the views read them there.
 *
 * No network and no clock. `estimate(values)` is the decisions engine's `reference-class` at
 * the reason's error budget, returning `{low, high}` or `null`.
 */

import { predictCaptures } from "../cycle/capture.js";
import { YEAR_DAYS, at as valueAtTime, around, cycleOf } from "../cycle/cycle.js";
import { strataHeat, waveBelow } from "../cycle/ground.js";
import { REPEAT_DAYS, passesOf } from "../cycle/passes.js";
import { START_SHARE, against, bandOver, calendarDay, dayCycles, dayToDate, daysFitting, lineUp, seasonsOf, startOf, takenOn, timed, widthOf, yearCycle } from "../cycle/season.js";
import { unpack } from "../s2/cells.js";
import { NAMES, WATERLOGGED, networkFor, setOut, situationOf } from "../soil/life.js";
import { unpackFloats } from "../soil/soil.js";
import { dateOf, dayOf, knownAt } from "./series.js";
import { verdict } from "./verdict.js";

const open = (needs, more = {}) => ({ status: "open", needs, ...more });
const DAY_MS = 86400000;
const r3 = (x) => Math.round(x * 1000) / 1000;

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * The rows of a series that were known on `asOf`.
 *
 * ⭐ A series joined from several datasets is judged row by row, each by the delay of the
 * dataset it came from. Judged by the latest part, the readings of the prompter satellite
 * would be hidden until the slower one caught up, though they are there to be read.
 */
function knownRows(series, asOf) {
  if (!series.parts) return series.rows.filter((r) => knownAt(series, r[0], asOf));
  return series.rows.filter((r) => knownAt(series.parts[r[r.length - 1]] ?? series, r[0], asOf));
}

/** A cycle record without its covariance: what a reader and a record need of it. */
function slim(cycle) {
  const { cov, ...rest } = cycle;
  return rest;
}

/**
 * Samples of a series as `[[day, value]]` for lining up on seasons. Greenness carries the
 * day each composite was taken; a derived day cycle stands for the middle of its period.
 */
function samplesOf(series, rows, column = 1) {
  if (series.middle_days) return rows.map((r) => [dayOf(r[0]) + series.middle_days, r[column]]);
  return timed(rows);
}

/** The tools this file fills. */
export const CYCLE_TOOLS = Object.freeze(["year-cycle", "day-cycles", "season-start", "count-since", "stage-from-reading", "next-pass", "predict-capture", "thermal-diffusivity", "wave-at-depth", "soil-situation", "scope"]);

/** The depths, in centimetres, a surface cycle is carried to. */
export const DEPTHS_CM = Object.freeze([5, 10, 20, 30, 50, 100, 150, 200]);

/** The layers of the reanalysis's soil, in centimetres (`lib/api/sources.js:SOIL_LAYERS`). */
const WEATHER_LAYERS = Object.freeze([[0, 7], [7, 28], [28, 100], [100, 255]]);

/**
 * Fill one slot bound to a cycle tool. `ctx` is `{slots, series, made, asOf, params, estimate}`.
 */
export function deriveCycle(s, ctx) {
  const { slots, series, made, asOf, params, estimate } = ctx;
  const tool = s.binding.tool;

  if (tool === "year-cycle") {
    const src = series[s.takes.series];
    const rows = knownRows(src, asOf);
    // `of` names a column of a derived series (the day's `mean`, its `swing`); `harmonics`
    // says how many waves the year is fitted as.
    const column = s.of ? src.columns?.[s.of] : 1;
    if (column == null) return open(`a column named ${s.of} in ${src.variable}`);
    const cycle = s.of
      ? cycleOf({ name: "year", quantity: `${s.of} of ${src.variable}`, unit: src.unit, period: YEAR_DAYS, period_unit: "d", harmonics: s.harmonics ?? 2, samples: samplesOf(src, rows, column), basis: "measured", epoch: "1970-01-01" })
      : yearCycle(rows, { quantity: src.variable, unit: src.unit, harmonics: s.harmonics ?? 2 });
    if (cycle.needs) return open(cycle.needs);
    made[s.slot] = cycle;
    return {
      status: "derived",
      cycle: slim(cycle),
      peak_day: calendarDay(cycle.peak.value),
      trough_day: calendarDay(cycle.trough.value),
      readings: rows.length,
    };
  }

  if (tool === "day-cycles") {
    const src = series[s.takes.series];
    if (!src.parts) return open("the passes of each satellite kept apart; this series came as one");
    if (!series[s.slot]) {
      const out = dayCycles(Object.fromEntries(Object.entries(src.parts).map(([id, part]) => [id, part.rows])));
      series[s.slot] = {
        dataset: `day cycles of ${Object.keys(src.parts).join(" and ")}`,
        variable: "day_swing_of_surface_temperature",
        unit: "K",
        period_days: src.period_days,
        lag_days: src.lag_days ?? 0,
        middle_days: Math.floor(src.period_days / 2),
        columns: { swing: 1, mean: 2, peak_hour: 3 },
        rows: out.rows,
        dropped: out.dropped,
      };
    }
    const mine = series[s.slot];
    const rows = knownRows(mine, asOf);
    if (!rows.length) return open("periods with at least three passes; there are none");
    const newest = rows[rows.length - 1];
    return {
      status: "derived",
      readings: rows.length,
      first: rows[0][0],
      last: newest[0],
      dropped: mine.dropped,
      newest: { date: newest[0], swing: newest[1], mean: newest[2], peak_hour: newest[3], passes: newest[4], misfit: newest[5] },
      four_pass: rows.filter((r) => r[4] >= 4).length,
      median_misfit: median(rows.flatMap((r) => (r[5] == null ? [] : [r[5]]))),
    };
  }

  if (tool === "season-start") {
    const src = series[s.takes.series];
    const cycle = made[s.takes.cycle];
    const samples = timed(knownRows(src, asOf));
    const seasons = seasonsOf(samples, cycle);
    const current = seasons[seasons.length - 1];
    const newest = samples[samples.length - 1];
    const earlier = seasons.slice(0, -1).flatMap((season) => {
      const st = startOf(season, cycle);
      return st ? [{ index: season.index, from: season.from, ...st }] : [];
    });
    const st = startOf(current, cycle);
    const offsets = earlier.map((e) => e.mid - e.from);
    const usual = estimate && offsets.length ? estimate(offsets.map((o) => Math.max(0, o))) : null;
    const dayOfSeason = newest[0] - current.from;
    made[s.slot] = { cycle, seasons, earlier, current, start: st };
    let lowest = Infinity;
    for (const [, v] of current.samples) if (v < lowest) lowest = v;
    return {
      status: "derived",
      season_from: dateOf(current.from),
      newest: dateOf(newest[0]),
      newest_value: newest[1],
      day_of_season: dayOfSeason,
      started: !!st,
      low: st ? dateOf(st.low) : null,
      high: st ? dateOf(st.high) : null,
      provisional: st ? st.provisional : null,
      lowest: r3(lowest),
      threshold: r3((st ? st.lowest : lowest) + START_SHARE * cycle.swing.value),
      rise: r3(START_SHARE * cycle.swing.value),
      earlier: earlier.length,
      started_by_now: offsets.filter((o) => o <= dayOfSeason).length,
      usual: usual ? { low: Math.round(usual.low), high: Math.round(usual.high) } : null,
    };
  }

  if (tool === "count-since") {
    const start = slots[s.takes.start];
    const st = made[s.takes.start]?.start;
    if (!start.started || !st) {
      return open(`the season to have started: greenness has not yet stood ${start.rise} above this season's lowest (${start.lowest}) for two readings running`, { not_started: true });
    }
    const newest = dayOf(start.newest);
    const today = dayOf(asOf);
    return {
      status: "derived",
      on: start.newest,
      low: newest - st.high,
      high: newest - st.low,
      today_low: today - st.high,
      today_high: today - st.low,
      start_low: dateOf(st.low),
      start_high: dateOf(st.high),
      provisional: st.provisional,
    };
  }

  if (tool === "stage-from-reading") {
    const src = series[s.takes.series];
    const info = made[s.takes.start];
    const st = info?.start;
    if (!st) return open("the season to have started", { not_started: true });
    if (!estimate) return open("the decisions engine, which is not loaded");
    const rows = knownRows(src, asOf);
    const samples = samplesOf(src, rows);
    if (!samples.length) return open(`a reading of ${src.variable}`);
    const lined = lineUp(samples, info.earlier);
    const band = bandOver(lined, estimate);
    if (!band.steps.length) {
      return open(`more earlier seasons with a start and readings of ${src.variable}: there are ${lined.filter((l) => l.points.length).length}, and the engine declined every day of the season`);
    }
    const newest = samples[samples.length - 1];
    const half = params[s.with.half_band];
    const ranges = daysFitting(band, newest[1] - half, newest[1] + half);
    const count = { low: newest[0] - st.high, high: newest[0] - st.low };
    const vs = against(count, ranges);
    made[s.slot] = { band, lined, newest, ranges, points: samples.filter(([day]) => day >= st.mid - 48).map(([day, value]) => [day - st.mid, value]) };
    return {
      status: "estimated",
      class: s.class,
      reading: newest[1],
      reading_on: dateOf(newest[0]),
      half_band: half,
      ranges,
      width_days: widthOf(ranges),
      count_then: count,
      fits: vs.fits,
      by: vs.by,
      nearest: vs.nearest ?? vs.range ?? null,
      seasons: lined.filter((l) => l.points.length).length,
      steps: band.steps.length,
      declined: band.declined,
      coverage: 1 - params.alpha,
    };
  }

  if (tool === "next-pass") {
    const src = series[s.takes.series];
    const until = Date.parse(`${asOf}T23:59:59Z`);
    const listed = src.captures.filter((c) => Date.parse(c.time) <= until);
    if (listed.length < 4) return open(`at least four captures by ${asOf}; there are ${listed.length}`);
    const out = passesOf(listed, until);
    made[s.slot] = out;
    if (!out.next) return open("a satellite that has returned to this ground on its repeat at least three times and is still doing so", { groups: out.groups });
    return { status: "derived", next: out.next, groups: out.groups, listed: listed.length };
  }

  if (tool === "predict-capture") {
    if (!estimate) return open("the decisions engine, which is not loaded");
    const src = series[s.takes.series];
    const until = Date.parse(`${asOf}T23:59:59Z`);
    const known = src.captures.filter((c) => Date.parse(c.time) <= until);
    const next = slots[s.takes.next].next;
    const rainSeries = s.uses?.rain ? series[s.uses.rain] : null;
    const out = predictCaptures({
      captures: known.map((c) => ({ ...c, cells: cellsOf(c) })),
      cells: src.grid.cells,
      next,
      rain: rainSeries ? rainOf(rainSeries) : null,
      estimate,
      alpha: params.alpha,
    });
    if (out.needs) return open(out.needs, { used: out.used, left_out: out.left_out });
    // When the question is asked for an earlier day, the capture that was "next" has since
    // been taken: hold the prediction to it.
    const taken = src.captures.find((c) => Math.abs(c.t - next.t) < 0.02 && c.cells);
    out.happened = taken ? holdTo(out.next, cellsOf(taken), taken) : null;
    made[s.slot] = { ...out, grid: src.grid };
    if (!out.next?.window || out.next.window.low == null) return open("enough earlier misses of this procedure for the engine to give a band", { blind: out.blind });
    return {
      status: "estimated",
      class: s.class,
      low: out.next.window.low,
      high: out.next.window.high,
      median: out.next.window.predicted,
      coverage: 1 - params.alpha,
      records: out.rows.filter((r) => r.miss != null).length,
      due: out.next.time,
      platform: out.next.platform,
      kept_within_s: out.next.kept_within_s,
      cells: out.next.window.cells,
      banded_cells: out.next.banded,
      captures_used: out.used,
      captures_left_out: out.left_out,
      tau_days: out.tau_days,
      rain: { used: out.rain.used, why: out.rain.why ?? null, b: out.rain.b ?? null, se: out.rain.se ?? null, known_for_next: out.next.rain_known },
      newest: { id: out.newest.id, time: out.newest.time, platform: out.newest.platform, ...out.newest.counts },
      outside_before: out.outside_before,
      happened: out.happened ? { id: out.happened.id, time: out.happened.time, ...out.happened.counts, window_actual: out.happened.window_actual } : null,
    };
  }

  if (tool === "thermal-diffusivity") {
    const src = series[s.takes.soil];
    const by = Object.fromEntries((src.column ?? []).map((p) => [p.property, p]));
    for (const need of ["sand", "clay", "bdod"]) {
      if (!by[need]?.depths.length) return open(`the ${need === "bdod" ? "bulk density" : need} of the soil column, which the soil service did not give`);
    }
    const depthOf = (id, top) => by[id].depths.find((d) => d.top === top);
    const strata = by.sand.depths.flatMap((d) => {
      const clay = depthOf("clay", d.top);
      const density = depthOf("bdod", d.top);
      if (!clay || !density || d.mid == null || density.mid == null) return [];
      return [{ top: d.top, bottom: d.bottom, sand: d.mid, clay: clay.mid, bulk_density: { low: density.low ?? density.mid, mid: density.mid, high: density.high ?? density.mid } }];
    });
    if (!strata.length) return open("a stratum of the soil column with sand, clay and bulk density all given");
    // How wet each stratum runs, from the reanalysis: the 5th to the 95th of its daily values.
    const weather = s.uses?.weather ? series[s.uses.weather] : null;
    let wetOf = null;
    if (weather) {
      const rows = knownRows(weather, asOf);
      const ranges = WEATHER_LAYERS.map((_, i) => {
        const v = rows.map((r) => r[5 + i]).sort((a, b) => a - b);
        return v.length >= 30 ? { low: v[Math.floor(0.05 * (v.length - 1))], high: v[Math.ceil(0.95 * (v.length - 1))] } : null;
      });
      wetOf = (top, bottom) => {
        const mid = (top + bottom) / 2;
        const i = WEATHER_LAYERS.findIndex(([a, b]) => mid >= a && mid < b);
        return i >= 0 ? ranges[i] : null;
      };
    }
    const heat = strataHeat(strata, wetOf, YEAR_DAYS);
    made[s.slot] = heat;
    const r = (x, n) => Math.round(x * 10 ** n) / 10 ** n;
    return {
      status: "derived",
      moisture: heat.every((h) => h.moisture_read) ? "read" : heat.some((h) => h.moisture_read) ? "partly read" : "assumed",
      strata: heat.map((h) => ({
        top: h.top,
        bottom: h.bottom,
        sand: r(h.sand, 0),
        clay: r(h.clay, 0),
        bulk_density: r(h.bulk_density, 2),
        moisture: { low: r(h.moisture.low, 3), high: r(h.moisture.high, 3), read: h.moisture_read },
        conductivity: r(h.conductivity, 2),
        kappa_mm2_s: { low: r(h.kappa.low * 1e6, 3), mid: r(h.kappa.mid * 1e6, 3), high: r(h.kappa.high * 1e6, 3) },
        day_cm: { low: r(h.day_m.low * 100, 1), mid: r(h.day_m.mid * 100, 1), high: r(h.day_m.high * 100, 1) },
        year_m: { low: r(h.year_m.low, 2), mid: r(h.year_m.mid, 2), high: r(h.year_m.high, 2) },
      })),
    };
  }

  if (tool === "wave-at-depth") {
    const heat = made[s.takes.soil];
    const year = made[s.takes.year];
    const swing = made[s.takes.swing];
    const days = slots[s.takes.days];
    const today = dayOf(asOf);
    const r = (x, n) => Math.round(x * 10 ** n) / 10 ** n;
    // The day's swing at this time of year, from the year's cycle of the day's swing.
    const daySwing = valueAtTime(swing, today);
    const dayWave = waveBelow(heat, DEPTHS_CM, { swing: daySwing, peak: days.newest.peak_hour }, 24, "day_m");
    const yearWave = waveBelow(heat, DEPTHS_CM, { swing: year.swing.value, peak: year.peak.value }, YEAR_DAYS, "year_m");
    const rows = yearWave.map((y) => {
      const d = dayWave.find((x) => x.depth_cm === y.depth_cm);
      // Where the year's wave stands at this depth today: the mean, and the wave delayed.
      const now = year.mean.value + (y.swing.mid / 2) * Math.cos((2 * Math.PI * (today - year.peak.value - y.delay.mid)) / YEAR_DAYS);
      return {
        depth_cm: y.depth_cm,
        day_swing: { low: r(d.swing.low, 2), mid: r(d.swing.mid, 2), high: r(d.swing.high, 2) },
        day_delay_h: { low: r(d.delay.low, 1), mid: r(d.delay.mid, 1), high: r(d.delay.high, 1) },
        year_swing: { low: r(y.swing.low, 1), mid: r(y.swing.mid, 1), high: r(y.swing.high, 1) },
        year_delay_d: { low: Math.round(y.delay.low), mid: Math.round(y.delay.mid), high: Math.round(y.delay.high) },
        year_peak_day: calendarDay(y.peak),
        now_K: r(now, 1),
      };
    });
    if (!rows.length) return open("a stratum of the soil column reaching the first depth");
    made[s.slot] = { rows, heat, year, daySwing, surface: { day_swing: daySwing, day_peak_hour: days.newest.peak_hour, year_swing: year.swing.value, year_peak: year.peak.value, mean: year.mean.value } };
    return {
      status: "derived",
      basis: "computed",
      surface: { day_swing: r(daySwing, 1), day_peak_hour: days.newest.peak_hour, year_swing: r(year.swing.value, 1), year_peak_day: calendarDay(year.peak.value), mean_K: r(year.mean.value, 1) },
      rows,
      deepest_cm: rows[rows.length - 1].depth_cm,
    };
  }

  if (tool === "soil-situation") {
    const src = series[s.takes.soil];
    if (!src.column?.length) return open("the soil column, which the soil service did not give");
    // How wet the top layer runs, from the weather model: on the day asked for, and how
    // often it has been full enough to shut the air out.
    const weather = s.uses?.weather ? series[s.uses.weather] : null;
    let moisture = null;
    if (weather) {
      const rows = knownRows(weather, asOf);
      if (rows.length) {
        const top = rows.map((r) => r[5]);
        const density = src.column.find((p) => p.property === "bdod")?.depths[0]?.mid;
        const porosity = density ? Math.max(0.05, 1 - density / 2.65) : null;
        moisture = {
          now: rows[rows.length - 1][5],
          on: rows[rows.length - 1][0],
          low: Math.min(...top),
          high: Math.max(...top),
          days: rows.length,
          waterlogged_days: porosity ? top.filter((m) => m / porosity >= WATERLOGGED).length : null,
          first: rows[0][0],
        };
      }
    }
    // Extractable phosphorus is on the 30 m maps only: the place's own cell, top 20 cm.
    const cells = s.uses?.cells ? series[s.uses.cells] : null;
    let phosphorus = null;
    const p = cells?.properties?.find((x) => x.id === "phosphorous_extractable" && !x.why)?.depths.find((d) => d.top === 0);
    if (p && cells.place_cell >= 0) {
      const at = (text) => unpackFloats(text)[cells.place_cell];
      const value = at(p.value);
      if (!Number.isNaN(value)) phosphorus = { value, low: at(p.low), high: at(p.high) };
    }
    const sit = situationOf({ column: src.column, moisture, phosphorus });
    const flooded = situationOf({ column: src.column, moisture, phosphorus, flooded: true });
    made[s.slot] = { now: sit, flooded, moisture };
    return {
      status: "derived",
      seeds: sit.seeds,
      aerated: sit.aerated,
      saturation: sit.saturation == null ? null : Math.round(sit.saturation * 100) / 100,
      moisture: moisture && { now: moisture.now, on: moisture.on, low: moisture.low, high: moisture.high, days: moisture.days, waterlogged_days: moisture.waterlogged_days, first: moisture.first },
    };
  }

  if (tool === "scope") {
    const mbi = ctx.engines?.mbi;
    if (!mbi) return open("the microbiology extension's core, which is not loaded");
    const sit = made[s.takes.situation];
    const which = s.with?.situation === "flooded" ? sit.flooded : sit.now;
    const seeds = which.seeds.filter((x) => x.present).map((x) => x.compound);
    const { network, left_out } = networkFor(seeds);
    let scope;
    try {
      scope = mbi.scope(network, seeds);
    } catch (e) {
      return open("a network the microbiology core takes", { sentence: String(e?.message ?? e).slice(0, 200) });
    }
    const rows = setOut(scope, seeds);
    return {
      status: "derived",
      basis: "computed",
      seeds,
      reactions: network.reactions.length,
      left_out,
      can: rows.filter((r) => r.status === "can").map((r) => ({ compound: r.compound, generation: r.generation, step: r.step, by: r.by })),
      cannot: rows.filter((r) => r.status === "cannot").map((r) => r.compound),
      rows,
    };
  }

  return undefined;
}

const unpacked = new WeakMap();

/** A capture's cells as numbers, unpacked once. */
function cellsOf(capture) {
  if (!capture.cells) return null;
  if (capture.cells instanceof Float32Array) return capture.cells;
  if (!unpacked.has(capture)) unpacked.set(capture, unpack(capture.cells));
  return unpacked.get(capture);
}

const rains = new WeakMap();

/** A rain series as a lookup by day number. */
function rainOf(series) {
  if (!rains.has(series)) {
    const byDay = new Map();
    for (const [date, mm] of series.rows) byDay.set(dayOf(date), mm);
    rains.set(series, { byDay, lag_days: series.lag_days ?? 0 });
  }
  return rains.get(series);
}

/** A prediction's cells held to the capture that then came. */
function holdTo(next, actual, capture) {
  const status = new Uint8Array(actual.length);
  const counts = { within: 0, below: 0, above: 0, unread: 0, unbanded: 0 };
  let sum = 0;
  let n = 0;
  for (let c = 0; c < actual.length; c += 1) {
    if (Number.isNaN(actual[c])) {
      counts.unread += 1;
      continue;
    }
    if (!Number.isNaN(next.predicted[c])) {
      sum += actual[c];
      n += 1;
    }
    if (Number.isNaN(next.low[c])) {
      status[c] = 4;
      counts.unbanded += 1;
    } else {
      const k = actual[c] < next.low[c] ? 2 : actual[c] > next.high[c] ? 3 : 1;
      status[c] = k;
      counts[k === 1 ? "within" : k === 2 ? "below" : "above"] += 1;
    }
  }
  return { id: capture.id, time: capture.time, platform: capture.platform, actual, status, counts, window_actual: n ? sum / n : null };
}

// ── the check ────────────────────────────────────────────────────────────────────────────

/**
 * Hold a reason about cycles to the past. Returns the same shape as `check.js:check`
 * (`{classes, rows, first, last}`), so the verdict rule and the views read it alike.
 *
 * - `capture`: the check is the procedure's own. Every earlier capture in the second half
 *   of the record was predicted before it was read (`capture.js`), with a band from the
 *   misses before it; the engine's `coverage-monitor` counts how many it held.
 * - `stage`: for every earlier season that had enough seasons before it, each reading of
 *   that season is placed by colour and by the shape of the day, from the seasons before it
 *   only, and compared with that season's own count.
 */
export function checkCycles(reason, { series, made }, slots, params, dcs, estimate) {
  if (reason.goal.kind === "capture") {
    const slot = reason.goal.among[0];
    const out = made[slot];
    if (!out || !out.outcomes?.length || !dcs) return { classes: {}, rows: [], first: null, last: null };
    const seen = dcs.coverage(out.outcomes);
    const kept = out.rows.filter((r) => r.hit);
    const rows = kept.map((r, i) => ({ slot, as_of: r.time.slice(0, 10), target: r.time.slice(0, 10), low: r.low, high: r.high, actual: r.actual, records: null, hit: seen.hits[i] }));
    return {
      classes: {
        [slot]: {
          total: seen.total,
          within: seen.within,
          below: seen.below,
          above: seen.above,
          rate: seen.rate,
          median_width: out.median_width,
          declined: out.blind - out.tuned_on - seen.total,
          first: rows[0]?.as_of ?? null,
          last: rows[rows.length - 1]?.as_of ?? null,
        },
      },
      rows,
      first: rows[0]?.as_of ?? null,
      last: rows[rows.length - 1]?.as_of ?? null,
    };
  }

  if (reason.goal.kind === "wave") {
    // ⭐ There is no probe to hold this to. What there is, is another computation: a weather
    // model's soil. Its year at each of its four layers is fitted as one wave, as the
    // surface's was, and set beside the wave carried down to the middle of that layer.
    const slot = reason.goal.among[0];
    const out = made[slot];
    const weather = series[reason.goal.against];
    if (!out || !weather) return { classes: {}, rows: [], first: null, last: null };
    const rows = [];
    WEATHER_LAYERS.forEach(([a, b], i) => {
      const depth = (a + b) / 2;
      const samples = weather.rows.map((r) => [dayOf(r[0]), r[1 + i] + 273.15]);
      const c = cycleOf({ name: "year", quantity: "soil_temperature", unit: "K", period: YEAR_DAYS, period_unit: "d", harmonics: 1, samples, basis: "computed", epoch: "1970-01-01" });
      const mine = waveBelow(out.heat, [depth], { swing: out.surface.year_swing, peak: out.surface.year_peak }, YEAR_DAYS, "year_m")[0];
      if (c.needs || !mine) return;
      const off = around(mine.peak, c.peak.value, YEAR_DAYS);
      const late = { low: mine.delay.low - mine.delay.mid, high: mine.delay.high - mine.delay.mid };
      rows.push({
        slot,
        as_of: weather.rows[weather.rows.length - 1][0],
        layer: `${a} to ${b} cm`,
        depth_cm: depth,
        swing: { low: mine.swing.low, mid: mine.swing.mid, high: mine.swing.high },
        read_swing: c.swing.value,
        fits_swing: c.swing.value >= mine.swing.low && c.swing.value <= mine.swing.high,
        peak_day: calendarDay(mine.peak),
        read_peak_day: calendarDay(c.peak.value),
        peak_off_days: Math.round(off),
        fits_peak: off >= late.low - 7 && off <= late.high + 7,
        mean_gap: out.surface.mean - c.mean.value,
        samples: c.samples,
        mine_peak: mine.peak,
        read_peak: c.peak.value,
      });
    });
    // ⭐ The two start from different surfaces: a satellite's sunlit skin and a model's top
    // layer of soil. What conduction itself adds is seen by taking each from its own top
    // layer down: how much of the swing is left at the deepest layer, and how many days later.
    const top = rows[0];
    const deep = rows[rows.length - 1];
    const down =
      top && deep && deep !== top
        ? {
            from_cm: top.depth_cm,
            to_cm: deep.depth_cm,
            share: deep.swing.mid / top.swing.mid,
            read_share: deep.read_swing / top.read_swing,
            days: Math.round(around(top.mine_peak, deep.mine_peak, YEAR_DAYS)),
            read_days: Math.round(around(top.read_peak, deep.read_peak, YEAR_DAYS)),
          }
        : null;
    const total = rows.length;
    return {
      classes: {
        [slot]: {
          total,
          swing_fits: rows.filter((r) => r.fits_swing).length,
          peak_fits: rows.filter((r) => r.fits_peak).length,
          mean_gap: median(rows.map((r) => r.mean_gap)),
          down,
          first: weather.rows[0]?.[0] ?? null,
          last: weather.rows[weather.rows.length - 1]?.[0] ?? null,
        },
      },
      rows,
      first: weather.rows[0]?.[0] ?? null,
      last: weather.rows[weather.rows.length - 1]?.[0] ?? null,
    };
  }

  // stage
  const info = made.season_start;
  if (!info || !estimate) return { classes: {}, rows: [], first: null, last: null };
  const rows = [];
  const countWidths = [];
  for (const def of reason.slots.filter((s) => s.tool === "stage-from-reading")) {
    const src = series[def.takes.series];
    if (!src) continue;
    const samples = samplesOf(src, src.rows);
    const half = params[def.with.half_band];
    for (let i = 1; i < info.earlier.length; i += 1) {
      const season = info.earlier[i];
      const before = info.earlier.slice(0, i);
      const band = bandOver(lineUp(samples, before), estimate);
      if (!band.steps.length) continue;
      for (const [day, value] of samples) {
        const s = day - season.mid;
        if (s < 0 || s > 240) continue;
        const count = { low: day - season.high, high: day - season.low };
        const ranges = daysFitting(band, value - half, value + half);
        const vs = against(count, ranges);
        rows.push({ slot: def.slot, as_of: dateOf(day), season: season.index, day: Math.round(s), fits: vs.fits, by: vs.by, width: widthOf(ranges), none: !ranges.length });
        if (def.slot === reason.goal.among[0]) countWidths.push(count.high - count.low);
      }
    }
  }
  const classes = {};
  for (const slot of reason.goal.among) {
    const mine = rows.filter((r) => r.slot === slot);
    if (!mine.length) {
      classes[slot] = { total: 0 };
      continue;
    }
    const fits = mine.filter((r) => r.fits).length;
    const off = mine.filter((r) => !r.fits && r.by != null);
    classes[slot] = {
      total: mine.length,
      fits,
      rate: fits / mine.length,
      behind: off.filter((r) => r.by < 0).length,
      ahead: off.filter((r) => r.by > 0).length,
      nowhere: mine.filter((r) => r.none).length,
      median_width: median(mine.map((r) => r.width)),
      median_off: median(off.map((r) => Math.abs(r.by))),
      seasons: new Set(mine.map((r) => r.season)).size,
      first: mine[0].as_of,
      last: mine[mine.length - 1].as_of,
    };
  }
  classes.count = { median_width: median(countWidths) };
  rows.sort((a, b) => (a.as_of < b.as_of ? -1 : 1));
  return { classes, rows, first: rows[0]?.as_of ?? null, last: rows[rows.length - 1]?.as_of ?? null };
}

// ── the verdict of a stage ───────────────────────────────────────────────────────────────

const WORDS = { stage_by_colour: "the colour", stage_by_day: "the shape of the day" };
const span = (r) => (r.from === r.to ? `day ${r.from}` : `days ${r.from} to ${r.to}`);
const pct = (x) => `${Math.round(x * 100)}%`;
const longDate = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * The exchange's verdict on where the season stands.
 *
 * # The rule
 *
 * 1. No start this season: the answer is *not started*, with how many earlier seasons had
 *    started by this day and when the engine puts a start.
 * 2. A start: the stage is the count's. Each other reading either **fits** the count (the
 *    days it belongs to include it) or stands some days **behind** or **ahead** of it.
 * 3. All fit: *agree*. Any does not: *differ*, and the difference is stated in days, because
 *    it is the finding.
 * 4. The check says how much a fit is worth here: how often, in earlier seasons, each
 *    reading fitted the count, and how tightly each places the season on its own.
 *
 * ⚠️ A reading that fits proves little when it fits most of the season. The width of the
 * days it fits is given beside it for that reason.
 */
export function stageVerdict(reason, slots, checked) {
  const start = slots.season_start;
  const count = slots[reason.goal.count];
  const readings = reason.goal.among.map((slot) => ({ slot, e: slots[slot], c: checked?.classes?.[slot] ?? null }));
  const statements = readings.map(({ slot, e, c }) => {
    const base = { slot, of: "exchange.stage-from-reading, bands by decisions.reference-class", class: e?.class ?? null };
    if (!e || e.status !== "estimated") return { ...base, status: "open", text: e?.needs ? `needs ${e.needs}` : "not assembled", sentence: e?.sentence ?? null };
    const where = e.ranges.length ? e.ranges.map(span).join(" and ") : "no day of any earlier season";
    const then = `the count that day was ${e.count_then.low} to ${e.count_then.high}`;
    const how = e.fits ? "it fits" : e.by == null ? "it fits nowhere" : `it is ${Math.abs(e.by)} days ${e.by < 0 ? "behind" : "ahead of"} the count`;
    const past = c?.total ? `; in ${c.seasons} earlier seasons it fitted the count in ${pct(c.rate)} of ${c.total} readings and placed the season to within ${Math.round(c.median_width)} days` : "";
    return { ...base, status: "estimated", fits: e.fits, text: `${r3(e.reading)} on ${e.reading_on} fits ${where} of ${e.seasons} earlier seasons (${e.width_days} days in all); ${then}: ${how}${past}` };
  });

  if (!start || start.status === "open") {
    return { status: "open", slot: null, sentence: "Where the season stands could not be read.", needs: [`season_start: ${start?.needs ?? "not assembled"}`], statements };
  }
  if (!start.started) {
    const usual = start.usual ? ` The decisions engine puts a start between day ${start.usual.low} and day ${start.usual.high} after the low point, from ${start.earlier} earlier seasons.` : "";
    return {
      status: "not-started",
      slot: null,
      sentence:
        `As of the newest reading (${longDate(start.newest)}, day ${start.day_of_season} after the year's low point) this season has not started: greenness read ${r3(start.newest_value)}, ` +
        `and has not stood ${start.rise} above the season's lowest (${start.lowest}) for two readings running. ` +
        `By this day, ${start.started_by_now} of ${start.earlier} earlier seasons had started.${usual}`,
      needs: [],
      statements,
    };
  }
  const have = readings.filter((x) => x.e?.status === "estimated");
  const head = `Day ${count.low} to ${count.high} of the season on ${longDate(count.on)}, counted from a start between ${longDate(count.start_low)} and ${longDate(count.start_high)}${count.provisional ? " (one reading; not yet confirmed by a second)" : ""}.`;
  if (!have.length) {
    return { status: "unchecked", slot: reason.goal.count, low: count.low, high: count.high, sentence: `${head} Neither the colour nor the shape of the day could be set against it.`, needs: readings.map((x) => `${x.slot}: ${x.e?.needs ?? "not assembled"}`), statements };
  }
  const off = have.filter((x) => !x.e.fits);
  const tail = have
    .map((x) => {
      const w = WORDS[x.slot] ?? x.slot;
      if (x.e.fits) return `${w[0].toUpperCase()}${w.slice(1)} fits it`;
      if (x.e.by == null) return `${w[0].toUpperCase()}${w.slice(1)} fits no day of any earlier season`;
      return `${w[0].toUpperCase()}${w.slice(1)} belongs to ${span(x.e.nearest)}: ${Math.abs(x.e.by)} days ${x.e.by < 0 ? "behind" : "ahead of"} the count`;
    })
    .join(". ");
  return {
    status: off.length ? "differ" : "agree",
    slot: reason.goal.count,
    low: count.low,
    high: count.high,
    sentence: `${head} ${tail}.`,
    needs: [],
    statements,
  };
}

/**
 * The verdict on what the ground does below the surface.
 *
 * It is never *answered*: nothing was measured down there. The status is `computed`, or,
 * once the reanalysis's soil has been set beside it, `agree` or `differ` with that other
 * computation. ⚠️ Agreement between two computations is not a measurement; it says the
 * conduction rule and the soil maps are not far from what a weather model's ground does.
 */
export function waveVerdict(reason, slots, checked) {
  const slot = reason.goal.among[0];
  const w = slots[slot];
  const statements = [];
  for (const dep of ["diffusivity", "year_of_surface", "year_of_swing"]) {
    const f = slots[dep];
    if (f?.status === "open") statements.push({ slot: dep, of: "exchange-cycles", status: "open", text: `needs ${f.needs}`, sentence: f.sentence ?? null });
  }
  if (!w || w.status !== "derived") {
    return { status: "open", slot: null, sentence: "What the ground does below the surface could not be computed.", needs: [`${slot}: ${w?.needs ?? "not assembled"}`], statements };
  }
  const at = (cm) => w.rows.find((r) => r.depth_cm === cm);
  const ten = at(10);
  const fifty = at(50);
  const metre = at(100);
  const two = at(200) ?? w.rows[w.rows.length - 1];
  const dry = slots.diffusivity.moisture === "assumed" ? " How wet the soil is was not read, so each figure spans nearly dry to nearly full." : "";
  const parts = [
    `At the surface the ground swings ${w.surface.day_swing} K through a day at this time of year, and ${w.surface.year_swing} K through the year, peaking near ${w.surface.year_peak_day}.`,
    ten ? `Ten centimetres down the day's cycle is ${ten.day_swing.mid} K (${ten.day_swing.low} to ${ten.day_swing.high}) and ${ten.day_delay_h.mid} hours late${fifty ? `; at fifty it is ${fifty.day_swing.mid} K` : ""}.` : "",
    metre ? `The year's cycle is still ${metre.year_swing.mid} K (${metre.year_swing.low} to ${metre.year_swing.high}) a metre down, ${metre.year_delay_d.mid} days late${two && two !== metre ? `, and ${two.year_swing.mid} K at ${two.depth_cm / 100} m, ${two.year_delay_d.mid} days late` : ""}.` : "",
    `Computed from the surface the satellites see and the soil the maps predict; nothing was measured below the surface.${dry}`,
  ].filter(Boolean);
  const c = checked?.classes?.[slot];
  if (!c || !c.total) {
    return { status: "computed", slot, sentence: parts.join(" "), needs: [], statements };
  }
  for (const r of checked.rows) {
    statements.push({
      slot: `${r.layer}`,
      of: "the reanalysis's soil, as one wave a year",
      status: "estimated",
      fits: r.fits_swing && r.fits_peak,
      text: `carried down to ${r.depth_cm} cm the year swings ${r.swing.mid.toFixed(1)} K (${r.swing.low.toFixed(1)} to ${r.swing.high.toFixed(1)}) and peaks near ${r.peak_day}; the reanalysis swings ${r.read_swing.toFixed(1)} K and peaks near ${r.read_peak_day} (${Math.abs(r.peak_off_days)} days ${r.peak_off_days >= 0 ? "later" : "earlier"}): the swing ${r.fits_swing ? "fits" : "does not fit"}, the timing ${r.fits_peak ? "fits" : "does not fit"}`,
    });
  }
  const all = c.swing_fits === c.total && c.peak_fits === c.total;
  if (c.down) {
    parts.push(
      `Each taken from its own top layer down to ${c.down.to_cm} cm: ${pct(c.down.share)} of the swing is left here and ${pct(c.down.read_share)} in the weather model's soil; it arrives ${c.down.days} days later here and ${c.down.read_days} there.`
    );
  }
  parts.push(
    `Set beside a weather model's soil at its ${c.total} depths, the year's swing fits at ${c.swing_fits} and its timing at ${c.peak_fits}. The satellite's surface runs ${Math.abs(c.mean_gap).toFixed(1)} K ${c.mean_gap >= 0 ? "warmer" : "cooler"} than that model's soil on average: it sees the sunlit skin, on clear days only.`
  );
  return { status: all ? "agree" : "differ", slot, sentence: parts.join(" "), needs: [], statements };
}

const listOf = (names) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/**
 * The verdict on what the soil's life can make.
 *
 * Like the wave below ground it is never *answered*: it is `computed`, a closure over a
 * stated network and a supplied situation. The sentence gives the situation first, since
 * everything follows from it, then what can be made in it and what cannot, then what
 * flooding would change, and last what is not known.
 */
export function scopeVerdict(reason, slots) {
  const sit = slots.situation;
  const now = slots[reason.goal.among[0]];
  const wet = slots[reason.goal.otherwise];
  const statements = [];
  if (!sit || sit.status !== "derived" || !now || now.status !== "derived") {
    return { status: "open", slot: null, sentence: "What this soil's life can make could not be worked out.", needs: [`situation: ${sit?.needs ?? "not assembled"}`, `${reason.goal.among[0]}: ${now?.needs ?? "not assembled"}`], statements };
  }
  for (const c of now.can) {
    statements.push({ slot: c.compound, of: "dcat-ap-plus-microbiology.scope", status: "estimated", fits: true, text: `${NAMES[c.compound]} can be made in ${c.generation} ${c.generation === 1 ? "step" : "steps"}; the step that first makes it is ${c.step}, which ${c.by} carry out` });
  }
  const present = sit.seeds.filter((x) => x.present).map((x) => NAMES[x.compound]);
  const air =
    sit.aerated == null
      ? "How wet the soil is was not read, so air is taken to reach into it."
      : sit.aerated
        ? `Its pores are ${Math.round(sit.saturation * 100)}% full of water on ${longDate(sit.moisture.on)}, so air reaches in${sit.moisture.waterlogged_days === 0 ? `; on none of the ${sit.moisture.days.toLocaleString("en")} days since ${longDate(sit.moisture.first)} was the top of this soil full enough to shut the air out` : `; it was full enough to shut the air out on ${sit.moisture.waterlogged_days} of ${sit.moisture.days.toLocaleString("en")} days since ${longDate(sit.moisture.first)}`}.`
        : `Its pores are ${Math.round(sit.saturation * 100)}% full of water on ${longDate(sit.moisture.on)}: air no longer reaches in.`;
  const parts = [
    `This soil holds ${listOf(present)}. ${air}`,
    `From that, the steps soils are known to carry out can make ${listOf(now.can.map((c) => NAMES[c.compound]))}${now.cannot.length ? `, and cannot make ${listOf(now.cannot.map((c) => NAMES[c]))}` : ""}.`,
  ];
  if (wet?.status === "derived") {
    const gained = wet.can.map((c) => c.compound).filter((c) => !now.can.some((x) => x.compound === c) && !now.seeds.includes(c));
    const lost = now.can.map((c) => c.compound).filter((c) => !wet.can.some((x) => x.compound === c) && !wet.seeds.includes(c));
    parts.push(`Were it flooded, so that no air reached in, it could make ${gained.length ? listOf(gained.map((c) => NAMES[c])) : "nothing more"}${lost.length ? `, and no longer ${listOf(lost.map((c) => NAMES[c]))}` : ""}.`);
  }
  parts.push("Which organisms live in this soil is not known: no sample was taken, and the soil itself is a map's prediction. \"Can make\" says the inputs of some chain of steps are present, and nothing of how fast or how much.");
  return { status: "computed", slot: reason.goal.among[0], sentence: parts.join(" "), needs: [], statements };
}

const SATELLITE = { "sentinel-2a": "Sentinel-2A", "sentinel-2b": "Sentinel-2B", "sentinel-2c": "Sentinel-2C" };

/**
 * The verdict on the next capture: the estimate rule of `verdict.js`, unchanged, with the two
 * things a capture adds said first and last. First, **when**: the instant the capture is
 * due, and how well that satellite has kept its repeat here. Last, **what the newest capture
 * did**: how many cells it left outside their bands, against what earlier captures left.
 */
export function captureVerdict(reason, slots, checked, params) {
  const v = verdict(reason, slots, checked, params);
  const e = slots[reason.goal.among[0]];
  if (e?.status !== "estimated") return v;
  const when = `The next capture is due on ${longDate(e.due.slice(0, 10))} at ${e.due.slice(11, 19)} UTC, by ${SATELLITE[e.platform] ?? e.platform}, which has returned to this ground every ${REPEAT_DAYS} days to within ${e.kept_within_s} s.`;
  const n = e.newest;
  const read = n.within + n.below + n.above;
  const out = n.below + n.above;
  const usual = e.outside_before?.share_median != null ? ` Earlier captures left a median of ${pct(e.outside_before.share_median)} of their cells outside, and at most ${pct(e.outside_before.share_max)}.` : "";
  const newest = read
    ? ` The newest capture (${longDate(n.time.slice(0, 10))}) was predicted before it was read: ${out.toLocaleString("en")} of its ${read.toLocaleString("en")} cells fell outside their bands (${n.above.toLocaleString("en")} above, ${n.below.toLocaleString("en")} below).${usual}`
    : "";
  return { ...v, sentence: `${when} Over the ${e.cells.toLocaleString("en")} cells of the ground, greenness is predicted ${v.sentence[0].toLowerCase()}${v.sentence.slice(1)}${newest}` };
}

export { DAY_MS, dayToDate, takenOn };
