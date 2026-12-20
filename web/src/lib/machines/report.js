/**
 * One machine's report, and the rows a page shows from it.
 *
 * # ⭐ The engine decides; this file arranges
 *
 * `buildReport` asks the vendored engine (`lib/phm/engine.js`) where every part stands and
 * whether the counts agree. Every standing, band, due day and sentence in the report is the
 * engine's. What is added here is arrangement: rows with ids, the source rows each one rests on,
 * and the clash between a due window and a season the keeper named.
 *
 * ⚠️ `concerns` is for marking rows, never for computing. It repeats the engine's rule for which
 * reading and which stretches a count uses, so that selecting a part lights the lines it rests
 * on. If the two ever disagree the marks are wrong and the figures are still the engine's.
 *
 * # The report is the thing handed on
 *
 * `notes/49` §4: *"What is handed over is the report, never a reading of it."* The object
 * `buildReport` returns is what the page saves to a file and what Witness reads with
 * `lib/witness/adapters/phm.js`.
 *
 * No clock here: `today` is passed in.
 */

export const REPORT_FORMAT = "philharmonic-machine/1";

const METER_OF = { distance: "km", hours: "hours" };
const DIAL = { distance: "odometer", hours: "hour meter" };
const UNIT = { distance: "km", hours: "h" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `2026-03-04` as `4 Mar 2026`. Anything else is returned as it came. */
export function dayText(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(day ?? "");
}

function number(x) {
  const abs = Math.abs(x);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return x.toLocaleString("en", { maximumFractionDigits: digits });
}

/** A band as text: one figure when its ends print alike, otherwise both. */
export function bandText(band, unit = "") {
  if (!band || !Number.isFinite(band.lo) || !Number.isFinite(band.hi)) return "—";
  const lo = number(band.lo);
  const hi = number(band.hi);
  const tail = unit ? ` ${unit}` : "";
  return lo === hi ? `${lo}${tail}` : `${lo} to ${hi}${tail}`;
}

/** A share of a life as a percentage band, rounded outward so it never reads narrower. */
export function shareText(band) {
  if (!band) return "—";
  // 22 / 40 * 100 is 55.00000000000001 in binary; a billionth of a percent is not a reason to
  // print 56.
  const lo = Math.floor(band.lo * 100 + 1e-9);
  const hi = Math.ceil(band.hi * 100 - 1e-9);
  return lo === hi ? `${lo}%` : `${lo} to ${hi}%`;
}

/**
 * The due windows that fall inside a season the keeper named.
 *
 * A part that is already due is not listed: it is due now, whatever the season. ⚠️ The window is
 * the engine's, from the earliest day the part can fall due to the latest. A season that touches
 * any day of it is a clash, because nothing rules that day out.
 */
export function clashes(standing, busy) {
  const out = [];
  for (const due of standing ?? []) {
    if (due.standing === "due" || due.standing === "refused" || !due.due_from || !due.due_until) continue;
    (busy ?? []).forEach((season, i) => {
      if (season.to < due.due_from || season.from > due.due_until) return;
      out.push({
        part: due.key,
        season: i,
        service_by: season.from,
        sentence: `${due.name} falls due between ${dayText(due.due_from)} and ${dayText(due.due_until)}, inside ${season.label || "a busy season"} (${dayText(season.from)} to ${dayText(season.to)}); service it before ${dayText(season.from)}`,
      });
    });
  }
  return out;
}

/**
 * The report of one machine on a day, or `{ refused }` with the engine's sentence.
 *
 * `engine` is `wrap(mod)` from `lib/phm/engine.js`.
 */
export function buildReport(engine, machine, today) {
  const answer = engine.machine(machine.model, machine.life, today);
  if (answer.refused) return { refused: answer.refused };
  const about = engine.describe();
  return {
    format: REPORT_FORMAT,
    engine: { name: "philharmonic", version: about.version },
    machine: { id: machine.id, label: machine.label, kind: machine.kind },
    on: answer.on,
    model: machine.model,
    life: machine.life,
    busy: machine.busy ?? [],
    problems: answer.problems,
    standing: answer.standing,
    closure: answer.closure,
    clashes: clashes(answer.standing, machine.busy),
  };
}

const indexes = (list, keep) => (list ?? []).flatMap((row, i) => (keep(row) ? [i] : []));

/** The source rows one count of a part rests on. */
function countConcerns(life, meter, on) {
  const key = METER_OF[meter];
  const readings = indexes(life.readings, (r) => r[key] && r.date <= on);
  const latest = readings.reduce((best, i) => (best == null || life.readings[i].date >= life.readings[best].date ? i : best), null);
  const after = latest == null ? null : life.readings[latest].date;
  const work = indexes(life.work, (w) => w[key] && w.date <= on && (after == null ? w.date >= life.in_service : w.date > after));
  return [...(latest == null ? [] : [`reading:${latest}`]), ...work.map((i) => `work:${i}`)];
}

function partConcerns(report, due) {
  const { life, model, on } = report;
  const part = model.parts.find((p) => p.key === due.key) ?? {};
  const acts = indexes(life.acts, (a) => a.part === due.key && a.date <= on);
  const last = acts.reduce((best, i) => (best == null || life.acts[i].date >= life.acts[best].date ? i : best), null);
  return [
    ...(last == null ? [] : [`act:${last}`]),
    ...(part.life_hours ? countConcerns(life, "hours", on) : []),
    ...(part.life_km ? countConcerns(life, "distance", on) : []),
  ];
}

function closureConcerns(life, c) {
  const key = METER_OF[c.meter];
  const inside = (d) => d > c.from && d <= c.to;
  return [
    ...indexes(life.readings, (r) => r[key] && (r.date === c.from || r.date === c.to)).map((i) => `reading:${i}`),
    ...indexes(life.work, (w) => w[key] && inside(w.date)).map((i) => `work:${i}`),
    ...(c.meter === "hours" ? indexes(life.fuel, (f) => inside(f.date)).map((i) => `fuel:${i}`) : []),
  ];
}

const ORDER = { due: 0, inspect: 1, refused: 2, not_due: 3 };

/**
 * The report as rows: one per part, one per stretch between two readings, one per clash.
 *
 * Each row is `{ id, group, label, status, text, basis, concerns, … }`. Parts come most urgent
 * first, and within one standing in the declaration's order.
 */
export function rows(report) {
  if (!report || report.refused) return [];
  const out = [];
  const parts = [...report.standing].sort((a, b) => ORDER[a.standing] - ORDER[b.standing]);
  for (const due of parts) {
    out.push({
      id: `part:${due.key}`,
      group: "part",
      label: due.name,
      act: due.act,
      status: due.standing,
      text: due.refusal ?? shareText(due.used),
      used: due.used,
      basis: due.basis,
      binding: due.binding,
      since: due.since,
      due,
      concerns: partConcerns(report, due),
    });
  }
  for (const c of report.closure) {
    out.push({
      id: `closure:${c.meter}:${c.from}:${c.to}`,
      group: "closure",
      label: `${DIAL[c.meter]}, ${dayText(c.from)} to ${dayText(c.to)}`,
      status: c.closes,
      text: c.legs
        .map((leg) => `${leg.name} ${leg.implied ? bandText(leg.implied, UNIT[c.meter]) : "—"}`)
        .join(" · "),
      unit: UNIT[c.meter],
      closure: c,
      concerns: closureConcerns(report.life, c),
    });
  }
  report.clashes.forEach((clash, i) => {
    out.push({
      id: `clash:${i}`,
      group: "season",
      label: report.standing.find((d) => d.key === clash.part)?.name ?? clash.part,
      status: "clash",
      text: clash.sentence,
      clash,
      concerns: [`busy:${clash.season}`, `part:${clash.part}`],
    });
  });
  return out;
}

/** How many parts stand where, and how many stretches do not close. */
export function tally(report) {
  const t = { due: 0, inspect: 0, not_due: 0, refused: 0, incoherent: 0, clashes: 0 };
  if (!report || report.refused) return t;
  for (const d of report.standing) t[d.standing] += 1;
  t.incoherent = report.closure.filter((c) => c.closes === "incoherent").length;
  t.clashes = report.clashes.length;
  return t;
}

const BINDING = {
  distance: "Distance is the count that is ahead.",
  hours: "Running hours are the count that is ahead.",
  time: "The calendar is the count that is ahead.",
  either: "The bands do not say which count is ahead.",
};

const BASIS = {
  observed: "observed: read from a record by an extension",
  declared: "declared: stated by the keeper or the maker",
  assumed: "assumed: a default nobody has stood behind",
};

/**
 * How a row was reached, as sentences in the order a reader would ask.
 *
 * Nothing here is computed again: each sentence prints a figure the engine returned, or a line of
 * the record the keeper entered.
 */
export function lineage(report, row) {
  if (!row) return [];
  const { life, model } = report;
  if (row.group === "part") {
    const due = row.due;
    const part = model.parts.find((p) => p.key === due.key) ?? {};
    const lives = [
      part.life_hours ? bandText(part.life_hours, "h") : null,
      part.life_km ? bandText(part.life_km, "km") : null,
      part.life_months ? bandText(part.life_months, "months") : null,
    ].filter(Boolean);
    const out = [
      lives.length ? `Declared life under reference conditions: ${lives.join(", or ")} (${part.basis}).` : "No life is declared for this part.",
      ...(part.factors ?? []).map((f) => `Under ${f.condition}, it wears ${bandText(f.factor)} times as fast (on ${f.axis}).`),
      `Counted since ${dayText(due.since)}${life.acts.some((a) => a.part === due.key && a.date === due.since) ? ", when it was last restored" : ", when the machine entered service"}.`,
    ];
    for (const id of row.concerns) {
      const [kind, i] = id.split(":");
      if (kind === "reading") {
        const r = life.readings[i];
        out.push(`Reading of ${dayText(r.date)}: ${[r.hours ? bandText(r.hours, "h") : null, r.km ? bandText(r.km, "km") : null].filter(Boolean).join(", ")}.`);
      }
    }
    if (due.work_counted) out.push(`${due.work_counted} recorded stretch${due.work_counted === 1 ? "" : "es"} of work counted after that reading.`);
    if (due.refusal) out.push(due.refusal);
    else {
      out.push(`Life used: ${shareText(due.used)}. ${BINDING[due.binding] ?? ""}`.trim());
      if (due.due_hours) out.push(`Falls due at ${bandText(due.due_hours, "h")} on the hour meter.`);
      if (due.due_km) out.push(`Falls due at ${bandText(due.due_km, "km")} on the odometer.`);
      if (due.due_from) out.push(due.due_from === due.due_until ? `Falls due on ${dayText(due.due_from)}.` : `Falls due between ${dayText(due.due_from)} and ${dayText(due.due_until)}.`);
      else out.push("No due day: no yearly rate is known for this count.");
    }
    out.push(`Known by: ${BASIS[due.basis] ?? due.basis}.`);
    return out;
  }
  if (row.group === "closure") {
    const c = row.closure;
    return [
      ...c.legs.map((leg) =>
        leg.implied
          ? `The ${leg.name} gives ${bandText(leg.implied, row.unit)} (${leg.basis}${leg.sensors?.length ? `; ${leg.sensors.join(", ")}` : ""}).`
          : leg.refusal,
      ),
      c.closes === "coherent"
        ? "Every pair of bands overlaps: the counts agree."
        : c.closes === "open"
          ? "Only one way of knowing gave a band, so nothing is held against it."
          : null,
      ...c.sentences,
    ].filter(Boolean);
  }
  return [row.text];
}
