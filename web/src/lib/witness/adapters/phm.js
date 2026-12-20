/**
 * A machine's report (Philharmonic, `lib/machines/report.js`), read into statements.
 *
 * The Machines page writes one report per machine: where each part stands, and for every stretch
 * between two meter readings the ways of knowing how far the meter moved. This adapter carries
 * the second part, because that is the part a claim can be held against: *"this tractor ran 38
 * to 42 hours in the first week of June"*.
 *
 * # What becomes a statement
 *
 * - **A leg of a stretch**, as a `quantity` over the stretch's window: the meter's advance, the
 *   recorded work, the fuel. Each is the band the engine returned.
 * - **A stretch of recorded work**, as a `quantity` on its day.
 * - **A service act**, as a `time` on its day.
 *
 * A part's standing is not carried. It is a verdict about a declared life, and a verdict is not
 * a band another report could support or contradict.
 *
 * # ⭐ Basis and independence
 *
 * A dial read by the keeper, a typed job and a fuel receipt are the keeper's word: `stated`,
 * shown and never counted, the rule for a submitter's own claim in `gdc.js`. Work read from a
 * recording is `derived`, and its sensors are the recording's own. ⚠️ So a stretch counted from a
 * track, and that track's container dropped beside it, share their sensors and are **one**
 * source, which is right: the report read the container and saw nothing the container did not.
 *
 * A leg with no named sensor is keyed to the machine (`<id>#work record`), so two legs of one
 * machine's typed record never count as two witnesses.
 */
import { ShapeError, holderOf, statement } from "../statements.js";

const FORMAT = "philharmonic-machine/1";
const UNIT = { distance: "km", hours: "h" };
const WHAT = { distance: "distance covered", hours: "hours run" };
const KEY = { meter: "meter", record: "work record", fuel: "fuel record" };

const isObject = (v) => v != null && typeof v === "object" && !Array.isArray(v);

/** A machine report, by its fields. */
export function isPhmReport(v) {
  return isObject(v) && v.format === FORMAT && v.engine?.name === "philharmonic" && Array.isArray(v.closure) && isObject(v.machine);
}

/** A calendar day as seconds since the epoch, at its start (UTC). `null` when it is not a day. */
function dayStart(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? "");
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 1000;
  return Number.isFinite(t) ? t : null;
}

/** The window from the start of one day to the end of another. */
function days(from, to) {
  const a = dayStart(from);
  const b = dayStart(to);
  return a == null || b == null || b < a ? null : { start: a, end: b + 86400 };
}

const quantity = (band, unit) => (band && Number.isFinite(band.lo) && Number.isFinite(band.hi) ? { lo: band.lo, hi: band.hi, unit } : null);

export function readPhm(report, graph) {
  if (!isPhmReport(report)) throw new ShapeError(`${graph}: not a machine report`);
  const holder = holderOf(report.engine, "philharmonic");
  const id = report.machine.id;
  const label = report.machine.label ?? id;
  const statements = [];
  const notes = [];

  for (const c of report.closure) {
    // A reading stands for the end of its day, so the stretch runs from the end of the first
    // reading's day to the end of the second's.
    const from = dayStart(c.from);
    const w = days(c.from, c.to);
    const time = w && from != null ? { start: from + 86400, end: w.end } : null;
    for (const leg of c.legs ?? []) {
      const band = quantity(leg.implied, UNIT[c.meter]);
      const observed = leg.name === "record" && leg.basis === "observed";
      statements.push(
        statement({
          graph,
          holder,
          facet: "quantity",
          subject: `${WHAT[c.meter] ?? c.meter} by ${label}`,
          band,
          time,
          sensors: leg.sensors?.length && leg.name === "record" ? leg.sensors : [`${id}#${KEY[leg.name] ?? leg.name}`],
          basis: observed ? "derived" : "stated",
          status: band ? c.closes : "refused",
          text: band
            ? `the ${leg.name} between ${c.from} and ${c.to}`
            : (leg.refusal ?? `the ${leg.name} gives no figure`),
        })
      );
    }
    for (const sentence of c.sentences ?? []) notes.push(sentence);
  }

  for (const w of report.life?.work ?? []) {
    for (const meter of ["hours", "distance"]) {
      const band = quantity(meter === "hours" ? w.hours : w.km, UNIT[meter]);
      if (!band) continue;
      statements.push(
        statement({
          graph,
          holder,
          facet: "quantity",
          subject: `${WHAT[meter]} by ${label}`,
          band,
          time: days(w.date, w.date),
          sensors: w.sensors?.length ? w.sensors : [`${id}#work record`],
          basis: w.basis === "observed" ? "derived" : "stated",
          status: w.basis,
          text: w.source ?? "a stretch of work the keeper entered",
        })
      );
    }
  }

  for (const a of report.life?.acts ?? []) {
    const part = report.model?.parts?.find((p) => p.key === a.part);
    statements.push(
      statement({
        graph,
        holder,
        facet: "time",
        subject: `service of ${label}: ${part?.name ?? a.part}`,
        band: days(a.date, a.date),
        sensors: [`${id}#service record`],
        basis: "stated",
        status: "recorded",
        text: `${part?.act?.label ?? "service"} on ${a.date}, as the keeper entered it`,
      })
    );
  }

  if (statements.length === 0) notes.push("this machine has no stretch between two readings, no recorded work and no service act, so the report states nothing a claim can be held against");
  return { kind: "machine report", holder, statements, notes };
}
