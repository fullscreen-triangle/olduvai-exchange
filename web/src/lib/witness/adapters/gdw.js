/**
 * geodcat-ap-plus-weather's outputs, read into statements.
 *
 * Two shapes are read:
 *
 * 1. **A K1 request and its answer** (contract K1 of the hinde programme: `{tool, takes, gives,
 *    files, records}` and `{answers: [{record, values | refused}]}`). ⚠️ An answer alone names
 *    its records but not their questions — `temperature-at-point` answers a band without saying
 *    where or when — so an answer is read **only beside its request**, paired by record id.
 *    Dropped alone, it is refused with a sentence that says so.
 * 2. **A crop-weather report** written by `lib/gdw/report.js`: a profile, the forecast source
 *    it read, and one statement per requirement, hour and slot.
 *
 * | Tool / part | Facet | Place and time |
 * |---|---|---|
 * | `temperature-at-point`, `dew-point-at-point`, `relative-humidity-at-point`, `pressure-at-point`, `wind-speed-at-point` | `quantity` | the request's `target` |
 * | `occurred` | `phenomenon` | the question's disc and window |
 * | report `statements[]` | `quantity` | the source's grid point, the statement's hour |
 * | any other tool | — | none: derived from inputs the request states; listed in `notes` |
 *
 * ⭐ **A refusal is carried, not dropped.** `underdetermined: corpus; needs 2 independent
 * sources…` is the weather tool saying why there is no value, and the page shows it as a
 * statement with no band beside the ones that have bands. It can neither support nor
 * contradict, which is the point.
 *
 * Sensors: the union of the sensors of the rows the tool decided over (`observations[].sensors`,
 * `evidence[].sensors`). An at-point answer has already counted its own independent sources;
 * here it is **one** holder, because it is one decision. A report's statements rest on its
 * forecast model — gdw's rule that *a model run is one sensor* — so every hour of one report is
 * one source, and a frost-free fortnight from one model is single-sourced however many hours it
 * spans.
 */

import { ShapeError, disc, holderOf, interval, seconds, statement, window } from "../statements.js";

const isObject = (v) => v != null && typeof v === "object" && !Array.isArray(v);

/** The unit of each K1 slot an at-point tool or a report gives, as gdw publishes them (QUDT). */
export const SLOT_UNIT = Object.freeze({
  temperature: "K",
  dew_point: "K",
  frost_point: "K",
  wet_bulb_temperature: "K",
  apparent_temperature: "K",
  wind_chill: "K",
  humidex: "K",
  relative_humidity: "1",
  pressure: "Pa",
  wind_speed: "m/s",
  target_wind_speed: "m/s",
  precipitation: "mm",
  vapour_pressure: "Pa",
  saturation_vapour_pressure: "Pa",
});

const AT_POINT = new Set([
  "temperature-at-point",
  "dew-point-at-point",
  "relative-humidity-at-point",
  "pressure-at-point",
  "wind-speed-at-point",
]);

/** A K1 request: the question side. */
export function isK1Request(v) {
  return isObject(v) && typeof v.tool === "string" && Array.isArray(v.takes) && Array.isArray(v.records);
}

/** A K1 answer: the decision side. */
export function isK1Answer(v) {
  return isObject(v) && Array.isArray(v.answers) && v.answers.every((a) => isObject(a) && typeof a.record === "string");
}

/** A report written by `lib/gdw/report.js`. */
export function isGdwReport(v) {
  return isObject(v) && isObject(v.profile) && isObject(v.source) && Array.isArray(v.statements);
}

/** The slots a K1 `values` object gives as bands: `{temperature: {lo, hi}}`. */
function bands(values) {
  const out = {};
  for (const [k, v] of Object.entries(values ?? {})) {
    const m = /^(.*)_low$/.exec(k);
    if (m && Number.isFinite(v) && Number.isFinite(values[`${m[1]}_high`])) {
      out[m[1]] = { lo: v, hi: values[`${m[1]}_high`] };
    }
  }
  return out;
}

const union = (rows) => (Array.isArray(rows) ? rows.flatMap((r) => (Array.isArray(r?.sensors) ? r.sensors : [])) : []);

/**
 * Pair a K1 request with its answer and read the records both name.
 *
 * `extension` names the holder ("geodcat-ap-plus-weather", "dcat-ap-plus-finance"), because K1
 * answers do not carry an engine string; `readRecord` turns one record into statements.
 */
export function readK1Pair(request, answer, graph, extension, readRecord) {
  if (!isK1Request(request) || !isK1Answer(answer)) {
    throw new ShapeError("not a K1 request and answer: expected {tool, takes, records} and {answers: [{record, values | refused}]}");
  }
  const holder = { extension, engine: `${extension} · ${request.tool}` };
  const byId = new Map(request.records.map((r) => [r.record, r]));
  const statements = [];
  const notes = [];
  let unmatched = 0;
  for (const a of answer.answers) {
    const rec = byId.get(a.record);
    if (!rec) {
      unmatched += 1;
      continue;
    }
    const got = readRecord(request.tool, rec, a, { graph, holder });
    statements.push(...got.statements);
    notes.push(...got.notes);
  }
  if (unmatched) notes.push(`${unmatched} answer(s) name records this request does not hold — not read`);
  return { kind: `K1 ${request.tool}`, holder, statements, notes };
}

function readWeatherRecord(tool, rec, a, { graph, holder }) {
  const inputs = rec.inputs ?? {};
  if (AT_POINT.has(tool)) {
    const t = inputs.target ?? {};
    const at = seconds(t.time);
    const common = {
      graph,
      holder,
      facet: "quantity",
      place: disc(t.latitude, t.longitude, 0),
      time: at == null ? null : { start: at, end: at },
      sensors: union(inputs.observations),
    };
    if (a.refused) {
      const slot = tool.replace(/-at-point$/, "").replaceAll("-", "_");
      return {
        statements: [statement({ ...common, subject: slot, status: "refused", text: `${a.record}: ${a.refused}` })],
        notes: [],
      };
    }
    return {
      statements: Object.entries(bands(a.values)).map(([slot, b]) =>
        statement({ ...common, subject: slot, band: { ...b, unit: SLOT_UNIT[slot] ?? "" }, status: "answered", text: `${a.record}: ${tool}` })
      ),
      notes: [],
    };
  }
  if (tool === "occurred") {
    const q = inputs.question ?? {};
    const d = disc(q.latitude, q.longitude, q.radius);
    const w = window(q.start, q.end);
    const common = {
      graph,
      holder,
      facet: "phenomenon",
      subject: String(q.phenomenon ?? ""),
      place: d,
      time: w,
      sensors: union(inputs.evidence),
    };
    if (a.refused || typeof a.values?.occurred !== "boolean") {
      return {
        statements: [statement({ ...common, status: "refused", text: `${a.record}: ${a.refused ?? "no decision"}` })],
        notes: [],
      };
    }
    return {
      statements: [
        statement({
          ...common,
          band: d && w ? { phenomenon: String(q.phenomenon), occurred: a.values.occurred, disc: d, window: w } : null,
          status: a.values.occurred ? "occurred" : "did not occur",
          text: `${a.record}: ${q.phenomenon} ${a.values.occurred ? "occurred" : "did not occur"} within ${q.radius} m between ${q.start} and ${q.end}`,
        }),
      ],
      notes: [],
    };
  }
  // Every other tool derives a value from inputs the request states; it places nothing in the
  // world, so it bears on no facet of a claim about a place and a time.
  const what = a.refused ? `refused — ${a.refused}` : Object.keys(bands(a.values)).join(", ") || "answered";
  return { statements: [], notes: [`${a.record}: ${tool} ${what} — derived from stated inputs, no place or time`] };
}

/** Read a weather K1 request + answer pair. */
export function readGdwK1(request, answer, graph) {
  return readK1Pair(request, answer, graph, "geodcat-ap-plus-weather", readWeatherRecord);
}

/** Read a report of `lib/gdw/report.js`. */
export function readGdwReport(r, graph) {
  if (!isGdwReport(r)) {
    throw new ShapeError("not a crop-weather report: expected {profile, source, statements} as lib/gdw/report.js writes it");
  }
  const src = r.source;
  const holder = { extension: "geodcat-ap-plus-weather", engine: `geodcat-ap-plus-weather · ${src.provider ?? "forecast"} ${src.model ?? ""}`.trim() };
  // gdw: a model run is one sensor. Every ensemble member of the run is that sensor.
  const sensors = [`${src.provider ?? "forecast"}:${src.model ?? "model"}${src.run ? `@${src.run}` : ""}`];
  const place = disc(src.latitude, src.longitude, 0);
  const statements = [];
  for (const s of r.statements) {
    const b = interval(s.band);
    const at = seconds(s.time);
    statements.push(
      statement({
        graph,
        holder,
        facet: "quantity",
        subject: String(s.slot ?? ""),
        band: b ? { ...b, unit: s.unit ?? s.band?.unit ?? SLOT_UNIT[s.slot] ?? "" } : null,
        place,
        time: at == null ? null : { start: at, end: at },
        sensors,
        status: s.verdict ?? null,
        text: `${s.requirement ?? ""}${s.stage ? ` (${s.stage})` : ""}: ${s.tool ?? ""} → ${s.slot ?? ""}${s.refused ? ` — refused: ${s.refused}` : ""}`,
      })
    );
  }
  const notes = (r.verdicts ?? []).map(
    (v) => `requirement ${v.requirement ?? v.id ?? "?"}${v.stage ? ` (${v.stage})` : ""}: ${v.verdict ?? v.status ?? "?"}`
  );
  const members = src.members ? `, ${src.members} members` : "";
  notes.unshift(`${src.provider ?? "forecast"} ${src.model ?? ""}${members}: every statement rests on one model run, so on one source`);
  return { kind: "crop-weather report", holder, statements, notes };
}
