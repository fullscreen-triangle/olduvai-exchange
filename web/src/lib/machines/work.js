/**
 * A recorded journey, read as a stretch of a machine's work.
 *
 * # What this is for
 *
 * A machine's service is counted from what it has done. The keeper can read the dial and type
 * the figure, and between two looks at the dial the Tracks rail already holds the answer: a
 * recording the track engine has analysed. This file reads that analysis, the engine's
 * **container**, into the two amounts a service count needs, distance covered and hours run,
 * each as a band.
 *
 * ⭐ `notes/45` §7 left this open from the other side: *"A recorded haul over a lane is
 * observed variance on that lane. Nothing yet carries one into the other."* A recorded haul is
 * also observed wear on the lorry that made it.
 *
 * # Distance: from what was corroborated to what was carried
 *
 * `lib/silk/track.js` keeps two sums apart. `admitted` is the distance over the windows two
 * disjoint sensor sets agreed on, and `carried` is the sum over every window that has a band.
 * The journey was at least as long as the lower end of what was corroborated and at most as long
 * as the upper end of everything carried, so the stretch is `[admitted.lo, carried.hi]`.
 *
 * ⚠️ When a window has no band at all, `carried` is unknown and the stretch has **no distance**.
 * A sum with an unmeasured term is unmeasured (`track.js` says why), and the page shows the
 * reason in place of a figure.
 *
 * # Hours: from moving to recording, with no threshold
 *
 * An hour meter counts while the engine runs. A recording shows movement, and an engine also
 * runs standing still. So the hours are a band:
 *
 * - the **lower end** is the time in windows whose distance band excludes zero. Every value the
 *   sensors support there is movement, and a machine that moves is running;
 * - the **upper end** is the whole length of the recording. Nothing in it rules out an engine
 *   that idled through every pause.
 *
 * No speed is chosen to call a window "stopped", for the reason `track.js` gives. ⚠️ The band
 * says nothing about the engine before the recording began or after it ended. A machine left
 * running with the recorder off is work the record does not hold, and the hour meter will show
 * it at the next reading.
 *
 * # ⚠️ What a stretch is evidence of
 *
 * `notes/22` §7 stands: an unsigned recording is supplied by the keeper. The engine can say the
 * file's sensors agree with each other and cannot say which machine carried them. A stretch is
 * `observed` because an extension read it from a record, and the sensors' names travel with it
 * so that two stretches from one receiver count as one witness.
 *
 * No clock, no RNG, no I/O: every function here is a function of the container it is given.
 */

import { isUnknown } from "../silk/cell.js";
import { distanceCells, movement } from "../silk/track.js";

const round = (x, digits) => {
  const k = 10 ** digits;
  return Math.round(x * k) / k;
};

/** Seconds since the epoch as a UTC calendar day, `YYYY-MM-DD`. */
export function utcDay(seconds) {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

/** Is this the track engine's container? Detected by fields, as the witness adapters do. */
export function isContainer(v) {
  return Boolean(v) && typeof v === "object" && v.engine?.name === "geodcat-ap-plus-consumer" && Array.isArray(v.sessions);
}

/** The sensors behind a session: those of the recordings it holds. */
export function sensorsOf(container, session) {
  const byRecording = new Map((container.recordings ?? []).map((r) => [r.id, (r.sensors ?? []).map((s) => s.id)]));
  const out = (session.recordings ?? []).flatMap((id) => byRecording.get(id) ?? [String(id)]);
  return [...new Set(out)].sort();
}

/**
 * One session as a stretch of work, in the engine's `Work` shape.
 *
 * Returns `{ ok: true, work, says }` or `{ ok: false, reason }`. `says` lists, in sentences, what
 * the stretch could not give and why. The day is the UTC day the recording **ended**, as the
 * engine's `Work::date` asks.
 *
 * ⚠️ A stretch with neither a distance nor hours is refused: there is nothing to count.
 */
export function stretchFromSession(container, session, { name } = {}) {
  if (!session || !Number.isFinite(session.start) || !Number.isFinite(session.end) || session.end < session.start) {
    return { ok: false, reason: `session ${session?.id ?? "?"}: no start and end; a stretch of work needs both` };
  }
  const says = [];
  const { admitted, carried, counts } = distanceCells(session);

  let km = null;
  if (isUnknown(admitted)) says.push("no window was corroborated by two sensor sets, so the distance is not counted");
  else if (isUnknown(carried)) says.push("a window has no distance band, so the whole distance is unmeasured");
  else km = { lo: round(admitted.lo / 1000, 3), hi: round(carried.hi / 1000, 3) };

  const span = session.end - session.start;
  let hours = null;
  if (span > 0) {
    const moving = (session.increments ?? [])
      .filter((i) => movement(i) === "moving")
      .reduce((sum, i) => sum + Math.max(0, i.t1 - i.t0), 0);
    hours = { lo: round(Math.min(moving, span) / 3600, 3), hi: round(span / 3600, 3) };
  } else {
    says.push("the recording has no length, so no hours are counted");
  }

  if (!km && !hours) return { ok: false, reason: `session ${session.id}: ${says.join("; ")}` };
  const label = name ? `${name}, session ${session.id}` : `session ${session.id}`;
  return {
    ok: true,
    says,
    work: {
      date: utcDay(session.end),
      ...(km ? { km } : {}),
      ...(hours ? { hours } : {}),
      basis: "observed",
      source: `Tracks: ${label}`,
      sensors: sensorsOf(container, session),
    },
    windows: counts,
  };
}

/**
 * Every session of a container as a stretch: `{ stretches, refused }`.
 *
 * `refused` holds one sentence per session that gave nothing to count. A container that is not
 * the track engine's is refused whole, by name.
 */
export function stretchesFromContainer(container, { name } = {}) {
  if (!isContainer(container)) {
    return { stretches: [], refused: [`${name ?? "this file"}: not a track analysis; needs the container the Tracks page produces`] };
  }
  const stretches = [];
  const refused = [];
  for (const session of container.sessions) {
    const read = stretchFromSession(container, session, { name });
    if (read.ok) stretches.push(read);
    else refused.push(read.reason);
  }
  return { stretches, refused };
}

/**
 * The same stretch, recognised when it is handed over twice.
 *
 * ⚠️ A recording counted twice would wear the machine twice. Two stretches with one source and
 * one day are the same stretch, and the later one replaces the earlier.
 */
export const sameStretch = (a, b) => Boolean(a.source) && a.source === b.source && a.date === b.date;
