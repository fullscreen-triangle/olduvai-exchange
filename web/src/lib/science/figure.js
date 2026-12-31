/**
 * A figure that leaves the page keeps the words a reader needs to read it.
 *
 * spectacular's `Handle.toSVG()` gives the views as drawn. [`withContext`] writes into that
 * file, as its `<title>` and `<desc>`, the template, what a row is, where the rows come
 * from, how many were selected, the template's limit and the sentences printed with the
 * figure. A picture saved without them would be a picture of marks.
 *
 * Pure. Tests: `node --test web/src/lib/science/science.test.mjs`.
 */

const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * `svg` with a title and a description put in after its opening tag.
 *
 * - `t`: the template (`catalogue.js`); `title`: the figure's title as drawn;
 * - `about`: `{row, from}` of the table (`load.js:TABLES`);
 * - `facts`: the sentences printed with the figure;
 * - `rows`, `selected`: how many rows the table holds, and how many passed the brushes
 *   (`null` when nothing was brushed).
 *
 * Text that is not an SVG is returned as it came.
 */
export function withContext(svg, { t, title, about, facts = [], rows, selected = null }) {
  const lines = [
    `Template ${t.n}: ${title}. ${t.what}`,
    `One row is ${about.row}. Read from ${about.from}.`,
    selected == null ? `${rows} rows; nothing was brushed.` : `${selected} of ${rows} rows were selected when it was saved.`,
    t.limit ?? null,
    ...facts,
  ].filter(Boolean);
  const start = svg.indexOf("<svg");
  const at = start < 0 ? -1 : svg.indexOf(">", start);
  if (at < 0) return svg;
  return `${svg.slice(0, at + 1)}<title>${esc(title)}</title><desc>${esc(lines.join(" "))}</desc>${svg.slice(at + 1)}`;
}
