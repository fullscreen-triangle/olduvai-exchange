/**
 * kage's reports, read into statements.
 *
 * kage reads the physical imprints image formation leaves in a video (`kage inspect --json`, class
 * `Report` of `schema/kage.yaml`) and places several recordings on one timeline (`kage align
 * --json`, class `AlignReport`). Of everything it reports, three readings bear on a claim about
 * where, when or how a video was made:
 *
 * | Measure (finding) | Facet | Why it is a claim facet |
 * |---|---|---|
 * | `absolute latitude` (`disc_setting`) | `place`, as a belt `|φ| ∈ [lo, hi]` | the angle the Sun or Moon sets at |
 * | `playback factor` (`star_rotation`, `disc_drift`) | `playback` | Earth's rotation as a clock |
 * | `grid nominal frequency` (`enf_flicker`) | `grid` | lights flicker at twice the grid's frequency |
 *
 * ⭐ A latitude **belt** can never support a claimed disc — a belt around the planet is not
 * inside a farm — it can only contradict one. That is not a weakness of the adapter: it is what
 * a setting angle says, and `validate.js` treats it exactly so.
 *
 * ⚠️ The **ground** (`ground.statements` of kind `place` or `time`) is what the file states about
 * itself: kage marks it `stated` and *"not verified: tags can be removed, kept through
 * re-encoding or written by anyone"*. It is carried with `basis: "stated"`, shown on the page,
 * and never counted toward support.
 *
 * ⚠️ An **align report** carries offsets *between* recordings and distances *between* cameras.
 * Neither is an instant or a place, so it yields no statement until one recording's start is
 * placed by something else; the adapter says so in `notes` rather than inventing an epoch.
 *
 * Sensors are kage's chain parts scoped to the recording: `"<sha256>#image_sensor"`. Readings
 * of one transducer share it, which is kage's own rule ("readings of one transducer by one
 * method are one holder").
 */

import { ShapeError, disc, holderOf, interval, seconds, statement } from "../statements.js";

const isObject = (v) => v != null && typeof v === "object" && !Array.isArray(v);

/** Does this parsed JSON look like a kage inspect report (or a list of them)? */
export function isKageReport(v) {
  const one = (r) =>
    isObject(r) &&
    typeof r.engine === "string" &&
    r.engine.startsWith("kage") &&
    isObject(r.recording) &&
    "frame_rate_hz" in r.recording &&
    Array.isArray(r.findings);
  return Array.isArray(v) ? v.length > 0 && v.every(one) : one(v);
}

/** Does this parsed JSON look like a kage align report? */
export function isKageAlign(v) {
  return (
    isObject(v) &&
    typeof v.engine === "string" &&
    v.engine.startsWith("kage") &&
    Array.isArray(v.edges) &&
    Array.isArray(v.timeline)
  );
}

/**
 * ISO 6709 in its decimal-degree form, the one cameras write: `+48.1371+011.5753/` with an
 * optional height. ⚠️ Anything else is left as words — a degrees-minutes form read as decimal
 * degrees would put the place kilometres away.
 */
function iso6709(text) {
  const m = /^\s*([+-]\d{1,2}(?:\.\d+)?)([+-]\d{1,3}(?:\.\d+)?)(?:[+-]\d+(?:\.\d+)?)?(?:CRS[^/]*)?\/?\s*$/.exec(text);
  if (!m) return null;
  return disc(Number(m[1]), Number(m[2]), 0);
}

function readInspect(r, graph) {
  const holder = holderOf(r.engine, "kage");
  const rec = r.recording.sha256 || r.recording.name;
  const out = [];
  const notes = [];
  const keys = (chain) => (Array.isArray(chain) ? chain : []).map((p) => `${rec}#${p}`);

  for (const f of r.findings) {
    const bearing = [];
    for (const m of f.measures ?? []) {
      const b = interval(m.band);
      if (!b) continue;
      const common = {
        graph,
        holder,
        sensors: keys(f.chain),
        basis: m.basis ?? "derived",
        status: f.reading,
        text: f.detail ?? "",
      };
      if (m.name === "absolute latitude") {
        out.push(statement({ ...common, facet: "place", subject: "absolute latitude", band: { kind: "abs-latitude", ...b } }));
        bearing.push(m.name);
      } else if (m.name === "playback factor") {
        out.push(statement({ ...common, facet: "playback", subject: `playback factor (${f.signature})`, band: b }));
        bearing.push(m.name);
      } else if (m.name === "grid nominal frequency") {
        out.push(statement({ ...common, facet: "grid", subject: "grid nominal frequency", band: b }));
        bearing.push(m.name);
      }
    }
    // ⚠️ Every other finding is real and simply about something no claim facet names (one
    // sensor, one rigid world). Listed so the page can say what was read and not used.
    if (!bearing.length) {
      notes.push(`${r.recording.name}: ${f.signature} ${f.outcome === "reading" ? f.reading : f.outcome} — bears on no claim facet`);
    }
  }

  for (const s of r.ground?.statements ?? []) {
    const common = {
      graph,
      holder,
      sensors: [`${rec}#ground:${s.key}`],
      basis: "stated",
      status: "stated",
      text: `${s.key} = ${s.value} (${r.ground.detail ?? "stated by the file about itself"})`,
    };
    if (s.kind === "time") {
      const t = seconds(s.value);
      out.push(statement({ ...common, facet: "time", subject: s.key, band: t == null ? null : { start: t, end: t } }));
    } else if (s.kind === "place") {
      out.push(statement({ ...common, facet: "place", subject: s.key, band: iso6709(String(s.value)) }));
    }
  }

  for (const c of r.commitments ?? []) {
    notes.push(`${r.recording.name}: commitment ${c.commitment} ${c.status} — ${c.detail}`);
  }
  return { statements: out, notes };
}

/** Read a kage report, a list of them, or an align report. Throws `ShapeError` on anything else. */
export function readKage(v, graph) {
  if (isKageAlign(v)) {
    return {
      kind: "kage align",
      holder: holderOf(v.engine, "kage"),
      statements: [],
      notes: [
        `${v.recordings?.length ?? 0} recordings on one timeline (${(v.statuses ?? [])
          .map((s) => `${s.channel}: ${s.status}`)
          .join(", ")}). Offsets between recordings are not instants: they bear on no claim facet until one recording's start is placed by another graph.`,
      ],
    };
  }
  if (!isKageReport(v)) {
    throw new ShapeError(
      "not a kage report: expected the output of `kage inspect --json` (engine \"kage …\", recording with frame_rate_hz, findings) or of `kage align --json` (edges, timeline)"
    );
  }
  const reports = Array.isArray(v) ? v : [v];
  const statements = [];
  const notes = [];
  for (const r of reports) {
    const got = readInspect(r, graph);
    statements.push(...got.statements);
    notes.push(...got.notes);
  }
  return { kind: "kage inspect", holder: holderOf(reports[0].engine, "kage"), statements, notes };
}
