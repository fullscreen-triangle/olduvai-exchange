/**
 * A run as tables for spectacular: the readings behind the answer, and the check.
 *
 * Two tables, each drawn as linked views (`components/spectacular/SpectacularView.js`):
 *
 * - **the readings**: every greenness reading, by day of the year and across the record,
 *   coloured by its part in the answer: the past values the chosen estimate was given, the
 *   other readings at the target's time of year, the last twelve months, the rest.
 * - **the check**: every past forecast of every class, with what then happened, coloured by
 *   whether the interval held.
 *
 * Nothing here computes an answer. A reader who brushes the years the estimate used sees
 * them across the record; that is the point of drawing them.
 */

import { columns } from "../spectacular/wire.js";
import { dayOf } from "./series.js";

const dayOfYear = (date) => dayOf(date) - dayOf(`${date.slice(0, 4)}-01-01`) + 1;
const decimalYear = (date) => Number(date.slice(0, 4)) + (dayOfYear(date) - 1) / 365.25;
const round = (x, n = 4) => Math.round(x * 10 ** n) / 10 ** n;

export const PARTS = Object.freeze(["given to the estimate", "target's time of year", "last twelve months", "earlier"]);
const PART_PALETTE = Object.freeze({
  "given to the estimate": "#c2703f",
  "target's time of year": "#d9a441",
  "last twelve months": "#ececee",
  earlier: "#4a4a52",
});

/**
 * One row per greenness reading. `given` are the past values of the chosen estimate,
 * `sameTime` those of `past_same_time`; both lists of `{date}`.
 */
export function readingRows(series, { given = [], sameTime = [], asOf }) {
  const used = new Set(given.map((p) => p.date));
  const target = new Set(sameTime.map((p) => p.date));
  const recent = dayOf(asOf) - 365;
  return series.rows.map(([date, value]) => ({
    reading: date,
    day: dayOfYear(date),
    year: round(decimalYear(date), 3),
    greenness: value,
    part: used.has(date) ? PARTS[0] : target.has(date) ? PARTS[1] : dayOf(date) > recent ? PARTS[2] : PARTS[3],
  }));
}

const READING_FIELDS = {
  reading: { type: "nominal" },
  day: { type: "quantitative" },
  year: { type: "quantitative" },
  greenness: { type: "quantitative" },
  part: { type: "nominal" },
};

export const readingColumns = (rows) => columns(rows, READING_FIELDS);

export function readingSpec(rows, { columns: grid = 4, title = "Greenness readings" } = {}) {
  const wide = Math.min(grid, 4);
  const present = PARTS.filter((p) => rows.some((r) => r.part === p));
  return {
    version: "spectacular/v0",
    title,
    data: { columns: "external" },
    key: "reading",
    fields: {
      reading: { type: "nominal", title: "reading (first day of its period)" },
      day: { type: "quantitative", title: "day of the year" },
      year: { type: "quantitative", title: "year" },
      greenness: { type: "quantitative", title: "greenness (NDVI)" },
      part: { type: "nominal", title: "part in the answer", domain: present, palette: { ...PART_PALETTE } },
    },
    views: [
      { id: "through-year", type: "scatter", title: "Through the year", x: "day", y: "greenness", color: "part", brush: "xy", span: Math.min(2, wide), pointSize: 3 },
      { id: "record", type: "scatter", title: "Across the record", x: "year", y: "greenness", color: "part", brush: "xy", span: Math.min(2, wide), pointSize: 3 },
      { id: "part", type: "bars", title: "Part in the answer", field: "part", color: "part", brush: "select", span: Math.min(2, wide) },
      { id: "values", type: "histogram", title: "Greenness", field: "greenness", bins: 30, brush: "x", span: Math.min(2, wide) },
    ],
    layout: { columns: wide },
  };
}

export const HITS = Object.freeze(["within", "below", "above"]);
const HIT_PALETTE = Object.freeze({ within: "#4c9a6a", below: "#6f9bd1", above: "#d0584a" });

/** One row per checked forecast and class. `labels` maps an estimate slot to its class in words. */
export function checkRows(checked, labels) {
  return checked.rows.map((r) => ({
    forecast: `${r.slot}|${r.as_of}`,
    class: labels[r.slot] ?? r.slot,
    asked: round(decimalYear(r.as_of), 3),
    day: dayOfYear(r.target),
    actual: r.actual,
    low: r.low,
    high: r.high,
    width: round(r.high - r.low),
    miss: round(r.actual < r.low ? r.actual - r.low : r.actual > r.high ? r.actual - r.high : 0),
    hit: r.hit,
  }));
}

const CHECK_FIELDS = {
  forecast: { type: "nominal" },
  class: { type: "nominal" },
  asked: { type: "quantitative" },
  day: { type: "quantitative" },
  actual: { type: "quantitative" },
  width: { type: "quantitative" },
  miss: { type: "quantitative" },
  hit: { type: "nominal" },
};

export const checkColumns = (rows) => columns(rows, CHECK_FIELDS);

export function checkSpec(rows, { columns: grid = 4, title = "Past forecasts, held to what happened" } = {}) {
  const wide = Math.min(grid, 4);
  const classes = [...new Set(rows.map((r) => r.class))];
  return {
    version: "spectacular/v0",
    title,
    data: { columns: "external" },
    key: "forecast",
    fields: {
      forecast: { type: "nominal", title: "forecast" },
      class: { type: "nominal", title: "past years given", domain: classes },
      asked: { type: "quantitative", title: "year asked" },
      day: { type: "quantitative", title: "target day of the year" },
      actual: { type: "quantitative", title: "greenness that was read" },
      width: { type: "quantitative", title: "width of the interval" },
      miss: { type: "quantitative", title: "how far outside (0 inside)" },
      hit: { type: "nominal", title: "held?", domain: HITS.filter((h) => rows.some((r) => r.hit === h)), palette: { ...HIT_PALETTE } },
    },
    views: [
      { id: "held", type: "matrix", title: "Class × held", x: "hit", y: "class", brush: "select", span: Math.min(2, wide) },
      { id: "hit", type: "bars", title: "Held?", field: "hit", color: "hit", brush: "select" },
      { id: "width", type: "histogram", title: "Width", field: "width", bins: 24, brush: "x" },
      { id: "when", type: "scatter", title: "What was read, by when it was asked", x: "asked", y: "actual", color: "hit", brush: "xy", span: Math.min(2, wide), pointSize: 3 },
      { id: "season", type: "scatter", title: "Misses through the year", x: "day", y: "miss", color: "hit", brush: "xy", span: Math.min(2, wide), pointSize: 3 },
    ],
    layout: { columns: wide },
  };
}
