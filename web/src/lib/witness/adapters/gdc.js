/**
 * geodcat-ap-plus-consumer's outputs, read into statements.
 *
 * The consumer writes two documents a claim can be held against:
 *
 * - **`container.json`** (README §9.1) — a track analysis, the one `lib/gdc/engine.js` produces
 *   on the Tracks page. Each session gives a `time` statement (its start and end) and one
 *   `place` statement per geopoint (its position with the along- and cross-track half-widths).
 * - **`submission.json`** (README §14, `schema/geocode.yaml`) — an audiovisual recording
 *   geocoded against a claimed place and time. Its verdict's `located_place` and
 *   `located_window` are statements; the submitter's own claim is carried as `stated`.
 *
 * # ⭐ A geopoint as a disc, conservatively
 *
 * A geopoint's band is a rectangle, `along_m` by `cross_m` half-widths, turned to the heading.
 * The disc that encloses it has radius `√(along² + cross²)`. Using that disc is conservative in
 * both directions `validate.js` asks about: if the enclosing disc lies inside a claimed disc,
 * the rectangle does too; if the enclosing disc misses it, the rectangle does too.
 *
 * # ⚠️ `held` geopoints are carried, not admitted
 *
 * README §7: a geopoint is `held` once an undecided increment has entered its sum — the band
 * contains the hull of observations that were never admitted. Such a band can still contradict
 * a claim (every observation disagreed with it) but it must not support one, so it is given
 * `role: "carried"`.
 *
 * Sensors: a session's statements rest on the sensors of the recordings it holds
 * (`recordings[].sensors[].id`); a submission's on the `read_sensors` of its corroborating
 * solutions. The device clock is the *subject* of a submission's time node, not a sensor of it
 * (README §14.1), so it is not added.
 */

import { ShapeError, disc, holderOf, interval, statement, window } from "../statements.js";

const isObject = (v) => v != null && typeof v === "object" && !Array.isArray(v);

/** A track analysis container. */
export function isGdcContainer(v) {
  return isObject(v) && isObject(v.engine) && v.engine.name === "geodcat-ap-plus-consumer" && Array.isArray(v.sessions);
}

/** A geocoding submission. */
export function isGdcSubmission(v) {
  return isObject(v) && isObject(v.claim) && isObject(v.verdict) && Array.isArray(v.solutions);
}

/** `POINT(lon lat)` — the WKT the consumer writes. Anything else stays words. */
function wktPoint(text) {
  const m = /^\s*POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)\s*$/i.exec(String(text ?? ""));
  return m ? { longitude: Number(m[1]), latitude: Number(m[2]) } : null;
}

function readContainer(c, graph) {
  const holder = holderOf(c.engine, "geodcat-ap-plus-consumer");
  const sensorsOf = new Map(c.recordings?.map((r) => [r.id, (r.sensors ?? []).map((s) => s.id)]) ?? []);
  const statements = [];
  const notes = [];

  for (const s of c.sessions) {
    const sensors = (s.recordings ?? []).flatMap((id) => sensorsOf.get(id) ?? [`${id}`]);
    const w = Number.isFinite(s.start) && Number.isFinite(s.end) && s.end >= s.start ? { start: s.start, end: s.end } : null;
    statements.push(
      statement({
        graph,
        holder,
        facet: "time",
        subject: `session ${s.id}`,
        band: w,
        sensors,
        // Recorded by the devices' clocks, whose offsets the engine bands separately.
        basis: "supplied",
        status: "recorded",
        text: `session ${s.id}: ${s.recordings?.length ?? 0} recording(s) from their first to their last sample`,
      })
    );
    let carried = 0;
    for (const g of s.geopoints ?? []) {
      const r = Math.hypot(g.along_m ?? NaN, g.cross_m ?? NaN);
      const band = disc(g.lat, g.lon, r);
      if (!band) continue;
      const role = g.status === "solved" ? "admitted" : "carried";
      if (role === "carried") carried += 1;
      statements.push(
        statement({
          graph,
          holder,
          facet: "place",
          subject: `geopoint ${g.id}`,
          band,
          time: Number.isFinite(g.t) ? { start: g.t, end: g.t } : null,
          sensors,
          basis: "derived",
          role,
          status: g.status,
          text: `${g.status} position at ${new Date(g.t * 1000).toISOString()}, ±${g.along_m} m along and ±${g.cross_m} m across the track`,
        })
      );
    }
    if (carried) notes.push(`session ${s.id}: ${carried} geopoint(s) held — may contradict a claim, never support one`);
  }
  return { kind: "gdc container", holder, statements, notes };
}

function readSubmission(sub, graph) {
  const holder = holderOf(sub.engine ?? "geodcat-ap-plus-consumer", "geodcat-ap-plus-consumer");
  const v = sub.verdict;
  const sensors = sub.solutions.filter((s) => s.role === "corroborating").flatMap((s) => s.read_sensors ?? []);
  const statements = [];
  const notes = [];

  const lp = v.located_place;
  if (isObject(lp)) {
    const p = wktPoint(lp.geometry);
    statements.push(
      statement({
        graph,
        holder,
        facet: "place",
        subject: "located camera position",
        band: p ? disc(p.latitude, p.longitude, lp.radius_m ?? 0) : null,
        sensors,
        status: v.claim_status,
        text: `verdict ${v.claim_status}: the camera position as solved`,
      })
    );
  }
  const lw = v.located_window;
  if (isObject(lw)) {
    statements.push(
      statement({
        graph,
        holder,
        facet: "time",
        subject: "located first frame",
        band: window(lw.start, lw.end),
        sensors,
        status: v.claim_status,
        text: `verdict ${v.claim_status}: the first frame's instant as solved`,
      })
    );
  }
  if (!isObject(lp) && !isObject(lw)) {
    notes.push(`verdict ${v.claim_status}: no node was solved, so the submission locates nothing`);
  }

  // The submitter's claim: shown beside the verdict, never counted.
  const cp = wktPoint(sub.claim.place?.geometry);
  if (cp) {
    statements.push(
      statement({
        graph,
        holder,
        facet: "place",
        subject: "submitted claim",
        band: disc(cp.latitude, cp.longitude, sub.claim.place.radius_m ?? 0),
        sensors: [`${sub.id ?? graph}#claim`],
        basis: "stated",
        status: "stated",
        text: "the place the submitter claimed",
      })
    );
  }
  if (sub.claim.window) {
    statements.push(
      statement({
        graph,
        holder,
        facet: "time",
        subject: "submitted claim",
        band: window(sub.claim.window.start, sub.claim.window.end),
        sensors: [`${sub.id ?? graph}#claim`],
        basis: "stated",
        status: "stated",
        text: "the window the submitter claimed for the first frame",
      })
    );
  }
  for (const n of sub.nodes ?? []) {
    const b = interval(n.value) ?? interval(n.carried);
    notes.push(`node ${n.quantity}: ${n.status}${b ? ` [${b.lo}, ${b.hi}] ${n.unit ?? ""}` : ""}`);
  }
  return { kind: "gdc submission", holder, statements, notes };
}

/** Read a consumer container or submission. Throws `ShapeError` on anything else. */
export function readGdc(v, graph) {
  if (isGdcContainer(v)) return readContainer(v, graph);
  if (isGdcSubmission(v)) return readSubmission(v, graph);
  throw new ShapeError(
    "not a geodcat-ap-plus-consumer output: expected container.json (engine.name \"geodcat-ap-plus-consumer\", sessions) or submission.json (claim, verdict, solutions)"
  );
}
