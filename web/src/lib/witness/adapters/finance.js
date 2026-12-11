/**
 * dcat-ap-plus-finance's place tools, read into statements (notes/46 §1).
 *
 * | Tool | Gives | Facet |
 * |---|---|---|
 * | `jurisdiction` | the declared region an activity took place in, by a margin over independent sources | `area`, held at the record's claimed disc and window |
 * | `window` | `window_held: false` when shadows refute a claimed window | `time`, as an **excluded** window |
 *
 * ⭐ `window_held: true` is never written — *"a shadow never confirms a window"* (the lane's
 * fixtures README) — so the `time` statements here can only contradict. They are written as
 * `{start, end, excludes: true}` and `validate.js` reads them that way: a claimed window that
 * lies inside a refuted one is contradicted; any other claimed window is untouched.
 *
 * ⚠️ An area decision supports a claimed region when it names that region and contradicts it
 * when it names another. That second half rests on the regions of one levy table being
 * disjoint, which is what a table that sets one levy per region has to be; a table of
 * overlapping regions would need this adapter to say so.
 */

import { disc, statement, window } from "../statements.js";
import { readK1Pair } from "./gdw.js";

const union = (rows) => (Array.isArray(rows) ? rows.flatMap((r) => (Array.isArray(r?.sensors) ? r.sensors : [])) : []);

function readFinanceRecord(tool, rec, a, { graph, holder }) {
  const c = rec.inputs?.claim ?? {};
  const place = disc(c.lat, c.lon, c.radius);
  const w = window(c.start, c.end);
  const sensors = union(rec.inputs?.evidence);
  if (tool === "jurisdiction") {
    const region = a.values?.jurisdiction;
    return {
      statements: [
        statement({
          graph,
          holder,
          facet: "area",
          subject: "jurisdiction",
          band: typeof region === "string" ? { area: region, status: "decided" } : null,
          place,
          time: w,
          sensors,
          status: a.refused ? "refused" : "decided",
          text: `${a.record}: ${a.refused ?? `in ${region}`}`,
        }),
      ],
      notes: [],
    };
  }
  if (tool === "window") {
    const held = a.values?.window_held;
    return {
      statements: [
        statement({
          graph,
          holder,
          facet: "time",
          subject: "claimed window",
          band: held === false && w ? { ...w, excludes: true } : null,
          place,
          sensors,
          status: a.refused ? "refused" : held === false ? "refuted" : String(held),
          text: `${a.record}: ${a.refused ?? (held === false ? "no instant of the window could cast the observed shadows" : `window_held ${held}`)}`,
        }),
      ],
      notes: [],
    };
  }
  return { statements: [], notes: [`${a.record}: ${tool} — not a place or time tool`] };
}

/** Is this K1 request one of the finance lane's place tools? */
export function isFinanceRequest(req) {
  return req?.tool === "jurisdiction" || req?.tool === "window";
}

/** Read a finance K1 request + answer pair. */
export function readFinanceK1(request, answer, graph) {
  return readK1Pair(request, answer, graph, "dcat-ap-plus-finance", readFinanceRecord);
}
