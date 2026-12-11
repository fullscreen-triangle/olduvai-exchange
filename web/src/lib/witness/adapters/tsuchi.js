/**
 * tsuchi's reports, read into statements.
 *
 * tsuchi reads the imprints a recording chain leaves in audio (`tsuchi inspect --json`, class
 * `Report` of `schema/tsuchi.yaml`; one report is an object, several are a list). Two parts of
 * it bear on a claim:
 *
 * | Report part | Facet | Read as |
 * |---|---|---|
 * | `mains_hum` finding, measure `nominal frequency` | `grid` | the grid the hum's equipment ran on, Hz |
 * | `claim` (`--claim-area`) | `area` | tsuchi's own check of a named area: consistent, contradicted, undecided |
 *
 * ⭐ The `areas` list is **not** turned into an area statement. tsuchi's table is stated and
 * partial — *"an area absent from the table yields no claim check, never a guess"* — so an area
 * missing from the list says nothing about it. Botswana, Zimbabwe and Zambia are not in the table
 * at all; a claim there is checked through the `grid` facet, against the grid frequency the
 * claimant states for their area, and the list is quoted in the statement's text.
 *
 * ⚠️ tsuchi's `consistent` is, in its own schema's words, *"not an attestation"*. The area
 * statement carries the status as written, and `validate.js` reads `consistent` as silence and
 * `contradicted` as a contradiction.
 *
 * Sensors are the finding's chain parts scoped to the recording (`"<sha256>#mains_supply"`), the
 * same key kage uses, so a video's flicker and its own soundtrack's hum count as one source.
 */

import { ShapeError, holderOf, interval, statement } from "../statements.js";

const isObject = (v) => v != null && typeof v === "object" && !Array.isArray(v);

/** Does this parsed JSON look like a tsuchi report (or a list of them)? */
export function isTsuchiReport(v) {
  const one = (r) =>
    isObject(r) &&
    typeof r.engine === "string" &&
    r.engine.startsWith("tsuchi") &&
    isObject(r.recording) &&
    Array.isArray(r.findings);
  return Array.isArray(v) ? v.length > 0 && v.every(one) : one(v);
}

function readOne(r, graph) {
  const holder = holderOf(r.engine, "tsuchi");
  const rec = r.recording.sha256 || r.recording.name;
  const statements = [];
  const notes = [];
  const areas = (r.areas ?? []).map((a) => a.name);

  for (const f of r.findings) {
    const sensors = (f.chain ?? []).map((p) => `${rec}#${p}`);
    const nominal = (f.measures ?? []).find((m) => m.name === "nominal frequency");
    const b = nominal ? interval(nominal.band) : null;
    if (f.signature === "mains_hum" && b) {
      statements.push(
        statement({
          graph,
          holder,
          facet: "grid",
          subject: "grid nominal frequency",
          band: b,
          sensors,
          basis: nominal.basis ?? "derived",
          status: f.reading,
          text: `${f.detail}${areas.length ? ` — grids at this frequency in tsuchi's table: ${areas.join(", ")}` : ""}`,
        })
      );
    } else {
      notes.push(`${r.recording.name}: ${f.signature} ${f.outcome === "reading" ? f.reading : f.outcome} — bears on no claim facet`);
    }
  }

  if (isObject(r.claim) && typeof r.claim.area === "string") {
    // The check rests on the hum, so on the hum's chain.
    const hum = r.findings.find((f) => f.signature === "mains_hum");
    statements.push(
      statement({
        graph,
        holder,
        facet: "area",
        subject: "claimed area",
        band: { area: r.claim.area, status: r.claim.claim_status },
        sensors: (hum?.chain ?? ["mains_supply"]).map((p) => `${rec}#${p}`),
        basis: "derived",
        status: r.claim.claim_status,
        text: r.claim.detail ?? "",
      })
    );
  }
  return { statements, notes };
}

/** Read a tsuchi report or a list of them. Throws `ShapeError` on anything else. */
export function readTsuchi(v, graph) {
  if (!isTsuchiReport(v)) {
    throw new ShapeError(
      "not a tsuchi report: expected the output of `tsuchi inspect --json` (engine \"tsuchi …\", recording, findings)"
    );
  }
  const reports = Array.isArray(v) ? v : [v];
  const statements = [];
  const notes = [];
  for (const r of reports) {
    const got = readOne(r, graph);
    statements.push(...got.statements);
    notes.push(...got.notes);
  }
  return { kind: "tsuchi inspect", holder: holderOf(reports[0].engine, "tsuchi"), statements, notes };
}
