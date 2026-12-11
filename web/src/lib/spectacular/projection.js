/**
 * The Explore views of a weather report, as spectacular specs.
 *
 * # What is drawn
 *
 * A report (`lib/gdw/report.js`) is a profile projected onto a forecast. One **statement** is
 * one requirement at one hour: the band the engine derived for the requirement's slot, the
 * threshold the profile set, and the verdict that follows from how the two lie. These
 * builders turn the statements into rows and the rows into two specs:
 *
 *   - **`crossfilterSpec`**: one row per statement. Bars of verdict, requirement, stage and
 *     tool; histograms of the hour and of how much of each band lies past its threshold; a
 *     timeline strip (hour × requirement, coloured by verdict); a requirement × verdict
 *     matrix; and every band as an interval, per requirement on its own scale.
 *   - **`flowSpec`**: two rows per statement, as edges requirement → tool and tool → verdict,
 *     drawn as a layered flow. This is the Sankey of the projection: which requirements go
 *     through which of the engine's tools and come out with which verdicts.
 *
 * ⭐ Both specs carry `key: "statement"`, the statement's id. That is what links them to each
 * other and to the workbench's other columns: a selection in either reports statement ids,
 * and a selection made elsewhere is pushed in with `Handle.select(ids)`. A flow row is an
 * edge, not a statement, so two of its rows share each key. spectacular's key is a nominal
 * dimension, so selecting a key selects both, which is the right meaning.
 *
 * # ⚠️ Why the flow is a second spec and not a third column of a Sankey
 *
 * spectacular's `sankey` joins two columns (source → target) and every row is one edge.
 * Requirement → tool → verdict is three columns, which needs two edges per statement, and a
 * table whose rows are edges cannot also be the table whose rows are statements without
 * doubling every count in the bars. So the three-step flow is `layers` over a table of its
 * own, and the requirement → verdict Sankey would only repeat the matrix, so it is left out.
 *
 * # ⚠️ "Past the threshold", not band width
 *
 * A histogram of band *width* would put kelvin, metres per second and millimetres on one axis.
 * What is comparable across requirements is the share of a band that lies on the violating
 * side of its threshold: 0 for a band entirely within limits, 1 for a band entirely past them,
 * and anything between for the undecided ones. That is `beyond`, and its histogram shows at a
 * glance how close the undecided statements were. The widths themselves are in the interval
 * view, each requirement on its own axis in its own unit.
 *
 * Pure, no DOM. Specs were checked with `spectacular validate`; tests:
 * `node --test web/src/lib/spectacular/projection.test.mjs`.
 */

import { columns } from "./wire.js";

/** The verdicts, in the order the views list them. */
export const VERDICTS = Object.freeze(["violated", "undecided", "met", "refused", "out-of-window"]);

/**
 * One colour per verdict, the same in every view.
 *
 * ⭐ Chosen for the site's near-black background: red and amber read as the two that need
 * attention, green as settled, violet for a refusal (the engine declined to answer, which is
 * neither good nor bad news about the weather), and grey for hours outside the requirement's
 * stage, which should recede.
 */
export const VERDICT_PALETTE = Object.freeze({
  violated: "#d0584a",
  undecided: "#d9a441",
  met: "#4c9a6a",
  refused: "#8a6fc7",
  "out-of-window": "#4a4a52",
});

/** The label of statements that apply in every stage. */
export const ANY_STAGE = "any stage";

const OPS = Object.freeze({ "at-most": "≤", "at-least": "≥", between: "in" });

/** The QUDT units the engine's slots use, as a reader writes them. Unknown ones lose `unit:`. */
const UNIT_SYMBOLS = Object.freeze({
  "unit:K": "K",
  "unit:DEG_C": "°C",
  "unit:PA": "Pa",
  "unit:HectoPA": "hPa",
  "unit:M": "m",
  "unit:MilliM": "mm",
  "unit:M-PER-SEC": "m/s",
  "unit:KiloM-PER-HR": "km/h",
  "unit:W-PER-M2": "W/m²",
  "unit:DEG": "°",
  "unit:UNITLESS": "",
});

export function unitSymbol(unit) {
  if (!unit) return "";
  return UNIT_SYMBOLS[unit] ?? unit.replace(/^unit:/, "");
}

/**
 * The name a requirement goes by inside the views: its label, kept short.
 *
 * ⚠️ spectacular cuts category labels at about 20 characters, from the left, so
 * `requirementLabel`'s `"Frost at flowering (≥ 0 °C)"` arrived as `"…t flowering (≥ 0 °C)"`,
 * losing the part that says what it is. The views use the bare label, and the limit is in the
 * workbench's own columns. Two requirements with one label get their ids appended, since a
 * category is a name and two requirements must not merge into one bar.
 */
export function viewNames(requirements) {
  const count = new Map();
  for (const r of requirements) count.set(r.label, (count.get(r.label) ?? 0) + 1);
  return new Map(requirements.map((r) => [r.id, count.get(r.label) > 1 ? `${r.label} [${r.id}]` : r.label]));
}

/**
 * The share of `band` past `threshold` under `op`, on [0, 1]; `NaN` when there is no band.
 *
 * ⚠️ A threshold is itself a band `{lo, hi}` (often `lo === hi`). For `at-most` the limit is
 * its upper end and for `at-least` its lower end, the reading most favourable to the
 * requirement: this measures how far a band certainly reaches past the limit, and the verdict
 * logic in `report.js`, not this, decides what counts as violated.
 */
export function beyond(band, threshold, op) {
  if (!band || !threshold) return NaN;
  const { lo, hi } = band;
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) return NaN;
  const upper = Number.isFinite(threshold.hi) ? threshold.hi : threshold.lo;
  const lower = Number.isFinite(threshold.lo) ? threshold.lo : threshold.hi;
  const outside = (x) =>
    op === "at-most" ? x > upper : op === "at-least" ? x < lower : x < lower || x > upper;
  if (hi === lo) return outside(lo) ? 1 : 0;
  const w = hi - lo;
  const clip = (a, b) => Math.max(0, Math.min(hi, b) - Math.max(lo, a));
  if (op === "at-most") return clip(upper, Infinity) / w;
  if (op === "at-least") return clip(-Infinity, lower) / w;
  return (clip(-Infinity, lower) + clip(upper, Infinity)) / w;
}

/**
 * `"Frost at flowering (≤ 0 °C)"`, the label a requirement carries in every view.
 *
 * ⚠️ The limit is printed in the display unit only when the requirement carries its threshold
 * in that unit (`display.threshold`). Otherwise it is printed in the threshold's own unit
 * (`unit:K` → `K`): converting here would be a second unit conversion beside the report's,
 * and printing an SI number beside a display unit (`≤ 273.15 °C`) would be wrong.
 */
export function requirementLabel(req) {
  const shown = req.display?.threshold;
  const t = shown ?? req.threshold ?? null;
  const unit = shown ? req.display?.unit ?? "" : unitSymbol(req.threshold?.unit);
  const fmt = (x) => (Number.isFinite(x) ? String(Math.round(x * 100) / 100) : "?");
  let limit = "";
  if (t) {
    limit =
      req.op === "between"
        ? ` (${OPS[req.op] ?? req.op} ${fmt(t.lo)}–${fmt(t.hi)} ${unit})`
        : ` (${OPS[req.op] ?? req.op} ${fmt(req.op === "at-least" ? t.lo : t.hi)} ${unit})`;
  }
  return `${req.label}${limit.replace(/ \)$/, ")")}`;
}

/**
 * One row per statement, with every field the crossfilter draws.
 *
 * `low`/`high` are in the requirement's display unit (`statement.display`), since each
 * requirement is drawn on its own axis; `beyond` is computed on the SI band and threshold,
 * which share a unit by construction.
 */
export function statementRows(report) {
  const names = viewNames(report.profile.requirements);
  const stages = new Map(report.profile.stages.map((s) => [s.key, s.label]));
  return report.statements.map((s) => {
    const label = names.get(s.requirement) ?? s.requirement;
    return {
      statement: s.id,
      requirement: label,
      stage: s.stage === "any" || s.stage == null ? ANY_STAGE : stages.get(s.stage) ?? s.stage,
      tool: s.tool,
      verdict: s.verdict,
      hour: s.hour,
      beyond: beyond(s.band, s.threshold, s.op),
      low: s.display?.lo,
      high: s.display?.hi,
    };
  });
}

/** The categories of each nominal field, in profile order, so a view's order is stable. */
export function domains(report) {
  const reqs = report.profile.requirements;
  const rows = statementRows(report);
  // ⚠️ Every category a row carries must be in its field's domain, once, or spectacular refuses
  // the spec. Profile order first, then whatever else the rows hold, in the order they hold it:
  // tools come from the statements (a requirement names a measure, not a tool), and an hour that
  // falls in no stage carries the report's `none`.
  const seen = (order, values) => {
    const out = order.filter((v, i) => typeof v === "string" && order.indexOf(v) === i);
    for (const v of values) if (typeof v === "string" && !out.includes(v)) out.push(v);
    return out;
  };
  const stages = report.profile.stages.map((s) => s.label);
  if (rows.some((r) => r.stage === ANY_STAGE)) stages.push(ANY_STAGE);
  return {
    requirement: [...viewNames(reqs).values()],
    stage: seen(stages, rows.map((r) => r.stage)),
    tool: seen([], rows.map((r) => r.tool)),
    verdict: [...VERDICTS],
  };
}

const STATEMENT_FIELDS = {
  statement: { type: "nominal" },
  requirement: { type: "nominal" },
  stage: { type: "nominal" },
  tool: { type: "nominal" },
  verdict: { type: "nominal" },
  hour: { type: "quantitative" },
  beyond: { type: "quantitative" },
  low: { type: "quantitative" },
  high: { type: "quantitative" },
};

/** The wire columns of `statementRows(report)`. */
export function crossfilterColumns(report) {
  return columns(statementRows(report), STATEMENT_FIELDS);
}

/**
 * The crossfilter spec. `columns` is the layout width in grid columns (4 on a wide panel, 2
 * on a narrow one), as raw2dcat's crossfilter chooses it from the panel's width.
 */
export function crossfilterSpec(report, { columns: grid = 4 } = {}) {
  const d = domains(report);
  const wide = Math.min(grid, 4);
  return {
    version: "spectacular/v0",
    title: report.profile.title,
    data: { columns: "external" },
    key: "statement",
    fields: {
      statement: { type: "nominal", title: "statement" },
      requirement: { type: "nominal", title: "requirement", domain: d.requirement },
      stage: { type: "nominal", title: "stage", domain: d.stage },
      tool: { type: "nominal", title: "engine tool", domain: d.tool },
      verdict: { type: "nominal", title: "verdict", domain: d.verdict, palette: { ...VERDICT_PALETTE } },
      hour: { type: "quantitative", title: "hours from the first forecast hour" },
      beyond: { type: "quantitative", title: "share of the band past the threshold" },
      low: { type: "quantitative", title: "band, low" },
      high: { type: "quantitative", title: "band, high" },
    },
    views: [
      { id: "verdict", type: "bars", title: "Verdict", field: "verdict", brush: "select" },
      { id: "requirement", type: "bars", title: "Requirement", field: "requirement", color: "verdict", brush: "select", span: Math.min(2, wide) },
      { id: "stage", type: "bars", title: "Stage", field: "stage", color: "verdict", brush: "select" },
      { id: "timeline", type: "strip", title: "Each hour of each requirement", x: "hour", y: "requirement", color: "verdict", brush: "x", span: wide, pointSize: 3 },
      { id: "hour", type: "histogram", title: "Hour", field: "hour", bins: 48, brush: "x", span: Math.min(2, wide) },
      { id: "beyond", type: "histogram", title: "Past the threshold", field: "beyond", bins: 20, brush: "x" },
      { id: "tool", type: "bars", title: "Engine tool", field: "tool", color: "verdict", brush: "select" },
      { id: "matrix", type: "matrix", title: "Requirement × verdict", x: "verdict", y: "requirement", brush: "select", span: Math.min(2, wide) },
      { id: "bands", type: "interval", title: "Bands, each requirement on its own scale", low: "low", high: "high", label: "requirement", color: "verdict", scale: "label", span: Math.min(2, wide) },
    ],
    layout: { columns: wide },
  };
}

/**
 * Two edge rows per statement: requirement → tool, tool → verdict.
 *
 * ⚠️ A tool and a requirement are both nodes of one graph, so their names must not collide.
 * Tool names are the engine's, hyphenated (`dew-point`), and requirement labels are prose
 * (`Frost at flowering`), so they do not; verdicts are prefixed to keep `met` from ever meeting a tool or
 * requirement named `met`.
 */
export function flowRows(report) {
  return statementRows(report).flatMap((r) => [
    { statement: r.statement, source: r.requirement, target: r.tool },
    { statement: r.statement, source: r.tool, target: `→ ${r.verdict}` },
  ]);
}

/** The wire columns of `flowRows(report)`. */
export function flowColumns(report) {
  return columns(flowRows(report), {
    statement: { type: "nominal" },
    source: { type: "nominal" },
    target: { type: "nominal" },
  });
}

/** The layered flow requirement → engine tool → verdict. */
export function flowSpec(report) {
  return {
    version: "spectacular/v0",
    title: `${report.profile.title}: requirement → engine tool → verdict`,
    data: { columns: "external" },
    key: "statement",
    fields: {
      statement: { type: "nominal" },
      source: { type: "nominal", title: "from" },
      target: { type: "nominal", title: "to" },
    },
    views: [
      { id: "flow", type: "layers", title: "Requirement → engine tool → verdict", source: "source", target: "target", brush: "select", height: 360 },
    ],
    layout: { columns: 1 },
  };
}
