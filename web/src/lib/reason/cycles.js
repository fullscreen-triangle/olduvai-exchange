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
import { REPEAT_DAYS, passesOf } from "../cycle/passes.js";
import { START_SHARE, against, bandOver, calendarDay, dayCycles, dayToDate, daysFitting, lineUp, seasonsOf, startOf, takenOn, timed, widthOf, yearCycle } from "../cycle/season.js";
import { unpack } from "../s2/cells.js";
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
function samplesOf(series, rows) {
  if (series.middle_days) return rows.map((r) => [dayOf(r[0]) + series.middle_days, r[1]]);
  return timed(rows);
}

/** The tools this file fills. */
export const CYCLE_TOOLS = Object.freeze(["year-cycle", "day-cycles", "season-start", "count-since", "stage-from-reading", "next-pass", "predict-capture"]);

/**
 * Fill one slot bound to a cycle tool. `ctx` is `{slots, series, made, asOf, params, estimate}`.
 */
export function deriveCycle(s, ctx) {
  const { slots, series, made, asOf, params, estimate } = ctx;
  const tool = s.binding.tool;

  if (tool === "year-cycle") {
    const src = series[s.takes.series];
    const rows = knownRows(src, asOf);
    const cycle = yearCycle(rows, { quantity: src.variable, unit: src.unit });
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
