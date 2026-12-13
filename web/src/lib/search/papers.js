/**
 * The papers of one literature stage as a flat table, and the spectacular views drawn from it.
 *
 * # What the chart is for
 *
 * A stage returns a ranked list of papers, and a list answers "which is first". It does not
 * show what a reader of a literature asks next: how old is this work, which of it is cited,
 * which can I open, and which index knew about it. Those are four columns of one table, and
 * spectacular draws linked views of one table: brush the years and the other three views
 * and the list below keep only those papers.
 *
 * # ⚠️ What the columns are, and are not
 *
 * Every value is what the index reported for the paper and folly carried: nothing is computed
 * here but a count of passages. In particular:
 *
 * - `citations` is the index's own count. It is a measure of attention, not of being right,
 *   and the chart's title for it says "times cited", never "quality".
 * - `open` has three values. An index that does not say whether a paper is open is `not
 *   stated`, which is neither open nor closed, so it is not folded into either.
 * - A paper with no year or no citation count is `NaN` in that column. spectacular leaves it
 *   out of the views of that column and keeps it in the others, and `paperRows` counts how
 *   many, so the page can say so beside the chart.
 *
 * Nothing found here is evidence on the exchange (`notes/50` §6); the chart is a way of reading
 * a reading list.
 */

import { columns } from "../spectacular/wire.js";
import { byDocument } from "./folly.js";

/** Category order and colour for `open`, fixed so the same answer has the same colour. */
export const OPEN = Object.freeze(["open to read", "not open", "not stated"]);
export const OPEN_PALETTE = Object.freeze({
  "open to read": "#2fa866",
  "not open": "#c9952a",
  "not stated": "#8a8a94",
});

const openLabel = (v) => (v === true ? OPEN[0] : v === false ? OPEN[1] : OPEN[2]);

/**
 * One row per paper the stage ranked, in the stage's own order.
 *
 * `{ paper, title, year, citations, open, index, passages }`. `paper` is the document id as a
 * string: it is the key a selection is reported by.
 */
export function paperRows(stage, documents) {
  return byDocument(stage?.results).flatMap((g) => {
    const doc = documents?.[g.document];
    if (!doc) return [];
    return [
      {
        paper: String(g.document),
        title: doc.title ?? "",
        year: typeof doc.year === "number" ? doc.year : NaN,
        citations: typeof doc.citedBy === "number" ? doc.citedBy : NaN,
        open: openLabel(doc.openAccess),
        index: doc.indexes?.[0] ?? null,
        passages: g.passages.length,
      },
    ];
  });
}

/** How many rows have no value in a quantitative column, for the caption. */
export function missing(rows, field) {
  return rows.filter((r) => !Number.isFinite(r[field])).length;
}

const FIELDS = {
  paper: { type: "nominal" },
  year: { type: "quantitative" },
  citations: { type: "quantitative" },
  open: { type: "nominal" },
  index: { type: "nominal" },
  passages: { type: "quantitative" },
};

/** The wire columns of `paperRows(…)`. */
export function paperColumns(rows) {
  return columns(rows, FIELDS);
}

/**
 * The spec. `grid` is the layout width in grid columns (4 on a wide panel, 2 on a narrow one,
 * 1 on a phone).
 *
 * ⚠️ `open` and `index` carry a `domain` only for the values the rows actually hold: a domain
 * naming a category no row has draws an empty bar that reads as "none of the papers", which is
 * true but is not what was asked.
 *
 * ⚠️ **When no index said whether any paper is open, open access is not charted.** Measured on
 * a live abstracts run: all eight papers were `not stated`, so the "Open to read" view was one
 * bar the full width and every point of the scatter was the same grey. A view of a column with
 * one value shows nothing, and colouring by it hides the points. The views are then coloured
 * by the index that returned each paper, which does vary, and the open-access view is left out.
 */
export function papersSpec(rows, { columns: grid = 4 } = {}) {
  const wide = Math.min(grid, 4);
  const openDomain = OPEN.filter((o) => rows.some((r) => r.open === o));
  const stated = rows.some((r) => r.open !== OPEN[2]);
  const colour = stated ? "open" : "index";
  return {
    version: "spectacular/v0",
    title: "The papers of this stage",
    data: { columns: "external" },
    key: "paper",
    fields: {
      paper: { type: "nominal", title: "paper" },
      year: { type: "quantitative", title: "year published" },
      citations: { type: "quantitative", title: "times cited, as the index counts it" },
      open: {
        type: "nominal",
        title: "open to read",
        ...(openDomain.length ? { domain: openDomain } : {}),
        palette: { ...OPEN_PALETTE },
      },
      index: { type: "nominal", title: "index that returned it" },
      passages: { type: "quantitative", title: "passages ranked" },
    },
    views: [
      { id: "when", type: "scatter", title: "Year and times cited", x: "year", y: "citations", color: colour, brush: "xy", pointSize: 6, span: Math.min(2, wide) },
      { id: "year", type: "histogram", title: "Year published", field: "year", bins: 16, brush: "x" },
      ...(stated ? [{ id: "open", type: "bars", title: "Open to read", field: "open", color: "open", brush: "select" }] : []),
      { id: "index", type: "bars", title: "Index that returned it", field: "index", color: colour, brush: "select", span: stated ? Math.min(2, wide) : 1 },
    ],
    layout: { columns: wide },
  };
}
