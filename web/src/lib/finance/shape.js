/**
 * Shaping for the finance pages: form state to request, answer to display.
 *
 * ⚠️ **Shaping only.** Nothing here computes a cost, decides a region or judges a claim — those
 * are `dcat-ap-plus-finance`'s, reached through `olduvai-server`. What lives here is parsing a
 * typed number, building the JSON the server reads, and turning an IRI back into the name the
 * participant typed. A threshold constant appearing in this file would be a second
 * implementation of the tool, which is the thing `lib/api/upstream.js` forbids.
 *
 * Run: `node --test web/src/lib/finance/shape.test.mjs`
 */

/**
 * A band from two typed strings. An empty upper bound is the point `[lower, lower]`.
 *
 * Returns `{ band }` or `{ error }` — never a guessed number. An empty lower bound is
 * `{ band: null }`, which means "not stated", and the tool treats it as such.
 */
export function parseBand(lower, upper) {
  const lo = String(lower ?? "").trim();
  const hi = String(upper ?? "").trim();
  if (lo === "" && hi === "") return { band: null };
  if (lo === "") return { error: "a band needs its lower bound" };
  const l = Number(lo);
  const u = hi === "" ? null : Number(hi);
  if (!Number.isFinite(l) || (u !== null && !Number.isFinite(u))) {
    return { error: `not a number: ${!Number.isFinite(l) ? lo : hi}` };
  }
  if (l < 0 || (u !== null && u < 0)) return { error: "a band cannot be negative" };
  if (u !== null && u < l) return { error: `upper ${u} is below lower ${l}` };
  return { band: u === null || u === l ? { lower: l } : { lower: l, upper: u } };
}

const fmt = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

/** `[l, u]` as text; a point as one number; nothing as an em dash. Never a midpoint. */
export function formatBand(cell) {
  if (!cell || cell.lower === null || cell.lower === undefined) return "—";
  const upper = cell.upper ?? cell.lower;
  return upper === cell.lower ? fmt.format(cell.lower) : `${fmt.format(cell.lower)} – ${fmt.format(upper)}`;
}

/** The name the participant typed, from an IRI the server minted under `base`. */
export function local(iri, base) {
  if (typeof iri !== "string") return "";
  const rest = base && iri.startsWith(base) ? iri.slice(base.length) : iri;
  return rest.replace(/^(party|step)\//, "");
}

/** What an assumed input is, in words: an outlay someone estimated, or a place claim. */
export function describeInput(name, base) {
  if (name.startsWith("place:")) return `the place claimed for ${local(name.slice(6), base)}`;
  const m = name.match(/^direct-cost:([^|]+)\|/);
  if (m) return `the estimated outlay of ${local(m[1], base)}`;
  return name;
}

/** A region's label, or "outside every declared region". */
export function regionLabel(iri, regions, outside) {
  if (iri === outside) return "outside every declared region";
  const r = (regions ?? []).find((x) => x.iri === iri || x.region === iri);
  return r?.label ?? iri ?? "—";
}

/**
 * A refusal, `<label>: <blocker>; needs <remedy>`, split for display. A sentence that is not
 * in that shape is returned whole as the remedy, so nothing the tool said is dropped.
 */
export function parseRefusal(sentence) {
  const m = String(sentence ?? "").match(/^([a-z]+): ([a-z]+); needs (.*)$/s);
  return m ? { label: m[1], blocker: m[2], remedy: m[3] } : { label: null, blocker: null, remedy: sentence };
}

const SLUG = /^[a-z0-9_-]{1,64}$/;

/** Ids become part of an IRI upstream; say so here, before a round trip. */
export function slugProblem(id, what) {
  return SLUG.test(id ?? "") ? null : `${what} "${id ?? ""}" must be 1–64 lowercase letters, digits, - or _`;
}

/**
 * The lot the server reads, from the form's rows. Returns `{ lot }` or `{ errors }`, listing
 * every problem at once rather than the first.
 */
export function lotRequest(form) {
  const errors = [];
  const band = (lo, hi, where) => {
    const r = parseBand(lo, hi);
    if (r.error) errors.push(`${where}: ${r.error}`);
    return r.band ?? null;
  };
  const p = slugProblem(form.lot, "lot");
  if (p) errors.push(p);

  const parties = form.parties.map((x) => {
    const e = slugProblem(x.id, "party");
    if (e) errors.push(e);
    return { id: x.id, label: x.label || x.id, kind: x.kind };
  });
  const steps = form.steps.map((s) => {
    const e = slugProblem(s.id, "step");
    if (e) errors.push(e);
    const out = {
      id: s.id,
      party: s.party,
      activity: s.activity,
      label: s.label ?? "",
      unit: s.unit,
      basis: s.basis,
      source: s.source ?? "",
    };
    const q = band(s.quantityLower, s.quantityUpper, `step ${s.id} quantity`);
    if (q) out.quantity = q;
    const o = band(s.outlayLower, s.outlayUpper, `step ${s.id} outlay`);
    if (o) out.outlay = o;
    return out;
  });
  const uses = form.uses.map((u) => {
    const q = band(u.quantityLower, u.quantityUpper, `${u.step} uses ${u.uses}`);
    if (!q) errors.push(`${u.step} uses ${u.uses}: state the quantity drawn`);
    return { step: u.step, uses: u.uses, quantity: q ?? { lower: 0 }, basis: u.basis ?? "supplied" };
  });
  const places = (form.places ?? []).map((c) => claim(c, errors, c.step));
  const evidence = (form.evidence ?? []).map((e) => evidenceRow(e, errors));
  const sensors = (form.sensors ?? []).filter((d) => d.sensor && d.depends_on);
  if (errors.length) return { errors };
  return {
    lot: {
      lot: form.lot,
      period: form.period,
      parties,
      steps,
      uses,
      places: places.map((c) => ({ step: c.step, ...c.claim })),
      evidence: evidence.map((e) => ({ step: e.step, ...e.row })),
      sensors,
    },
  };
}

function number(v, what, errors, { optional = false } = {}) {
  const s = String(v ?? "").trim();
  if (s === "") {
    if (!optional) errors.push(`${what} is missing`);
    return null;
  }
  const n = Number(s);
  if (!Number.isFinite(n)) errors.push(`${what}: not a number`);
  return n;
}

/** A datetime-local value (no zone) read as UTC, which is how the form labels it. */
export function utc(value) {
  const s = String(value ?? "").trim();
  if (s === "") return null;
  return /Z$|[+-]\d\d:\d\d$/.test(s) ? s : `${s.length === 16 ? `${s}:00` : s}Z`;
}

function claim(c, errors, where) {
  return {
    step: c.step,
    claim: {
      lon: number(c.lon, `${where} claim longitude`, errors),
      lat: number(c.lat, `${where} claim latitude`, errors),
      radius: number(c.radius, `${where} claim radius`, errors),
      start: utc(c.start) ?? (errors.push(`${where} claim start is missing`), ""),
      end: utc(c.end) ?? (errors.push(`${where} claim end is missing`), ""),
      source: c.source ?? "",
    },
  };
}

function evidenceRow(e, errors) {
  const where = `evidence ${e.id || "(unnamed)"}`;
  if (!e.id) errors.push(`${where}: give it an id`);
  const sensors = String(e.sensors ?? "").split(/[\s,]+/).filter(Boolean);
  if (!sensors.length) errors.push(`${where}: name the sensor that produced it`);
  sensors.forEach((s) => {
    const p = slugProblem(s, "sensor");
    if (p) errors.push(p);
  });
  const row = { id: e.id, kind: e.kind, sensors, source: e.source ?? "" };
  const time = utc(e.time);
  if (time) row.time = time;
  if (e.kind === "position") {
    row.lon = number(e.lon, `${where} longitude`, errors);
    row.lat = number(e.lat, `${where} latitude`, errors);
    row.accuracy = number(e.accuracy, `${where} accuracy`, errors);
  } else {
    row.bearing_lower = number(e.bearingLower, `${where} bearing from`, errors);
    row.bearing_upper = number(e.bearingUpper, `${where} bearing to`, errors);
  }
  return { step: e.step, row };
}

/**
 * Records for `jurisdiction` or `window`, from the places form: one record per claim, carrying
 * the evidence rows filed under it.
 */
export function placeRequest(form) {
  const errors = [];
  const records = form.claims.map((c) => {
    const p = slugProblem(c.step, "record");
    if (p) errors.push(p);
    const { claim: cl } = claim(c, errors, c.step);
    delete cl.source;
    const evidence = form.evidence
      .filter((e) => e.step === c.step)
      .map((e) => evidenceRow(e, errors).row)
      .map(({ source, ...rest }) => rest);
    return { record: c.step, claim: cl, evidence };
  });
  if (!records.length) errors.push("add a claim to check");
  const sensors = (form.sensors ?? []).filter((d) => d.sensor && d.depends_on);
  return errors.length ? { errors } : { request: { records, sensors } };
}

/**
 * A place decision as the K1 request and answer the tool was given and gave.
 *
 * `sent` is what [`placeRequest`] built and the server relayed, `answers` what came back. The
 * server writes this request itself before it runs the tool (`finance.rs:tool_request`); this is
 * the same object rebuilt in the tab, so that a decision can be handed to the Witness page
 * (`lib/witness/handoff.js`) and read there by the adapter that reads a dropped K1 pair.
 *
 * ⚠️ Without `files`. The server's request lists the tables the tool read with their SHA-256,
 * and the tab never sees those bytes. The receipt holds them. The Witness adapter reads the
 * claim, the evidence and its sensors, and none of the three is in a table.
 *
 * ⚠️ `null` for any other tool, and for a decision whose request was not kept: a pair is not
 * made up from an answer alone, because an answer names its records and not their questions.
 */
export function placeK1(tool, sent, answers) {
  if (tool !== "jurisdiction" && tool !== "window") return null;
  if (!Array.isArray(sent?.records) || sent.records.length === 0 || !Array.isArray(answers)) return null;
  return {
    request: {
      tool,
      takes: ["claim", "evidence"],
      gives: [tool === "window" ? "window_held" : "jurisdiction"],
      records: sent.records.map((r) => ({ record: r.record, inputs: { claim: r.claim, evidence: r.evidence } })),
    },
    answer: { answers },
  };
}

/**
 * The decisions of the Places view as the files the Witness page reads (`lib/witness/handoff.js`): for each tool that was asked,
 * its K1 request and answer.
 *
 * ⚠️ A tool that was not asked contributes nothing, and an answer whose request was not kept is
 * left out with it (`placeK1`), because the Witness adapters refuse an answer without its
 * question.
 */
export function placeGraphs(places, asked) {
  return ["jurisdiction", "window"].flatMap((tool) => {
    const pair = placeK1(tool, asked?.[tool], places?.[tool]?.answers);
    return pair
      ? [
          { name: `places.${tool}.request.json`, json: pair.request },
          { name: `places.${tool}.answer.json`, json: pair.answer },
        ]
      : [];
  });
}

/**
 * A starting lot: inputs bought from a dealer, a season on one holding, a haulier's delivery.
 *
 * ⚠️ **Every number in it is a placeholder for the participant to replace**, and the form
 * labels it so. It exists to show which fields matter, not to suggest what maize costs.
 */
export function exampleLot(seed) {
  const lon = seed?.longitude ?? 29.8;
  const lat = seed?.latitude ?? -19.45;
  return {
    lot: "lot-1",
    period: new Date().toISOString().slice(0, 7),
    parties: [
      { id: "dealer", label: "Input dealer", kind: "firm" },
      { id: "holding", label: "My holding", kind: "person" },
      { id: "haulier", label: "Haulier", kind: "firm" },
    ],
    steps: [
      { id: "inputs", party: "dealer", activity: "input_purchase", label: "Seed and fertiliser", unit: "tonnes", quantityLower: "0.4", quantityUpper: "", outlayLower: "", outlayUpper: "", basis: "supplied", source: "invoice" },
      { id: "harvest", party: "holding", activity: "harvested", label: "Harvest", unit: "tonnes", quantityLower: "", quantityUpper: "", outlayLower: "", outlayUpper: "", basis: "assumed", source: "own estimate" },
      { id: "delivery", party: "haulier", activity: "delivered", label: "Delivery to buyer", unit: "tonnes", quantityLower: "", quantityUpper: "", outlayLower: "", outlayUpper: "", basis: "supplied", source: "haulage note" },
    ],
    uses: [
      { step: "harvest", uses: "inputs", quantityLower: "0.4", quantityUpper: "", basis: "supplied" },
      { step: "delivery", uses: "harvest", quantityLower: "", quantityUpper: "", basis: "supplied" },
    ],
    places: [
      { step: "delivery", lon: String(lon), lat: String(lat), radius: "100", start: "", end: "", source: "delivery note" },
    ],
    evidence: [],
    sensors: [],
  };
}

/**
 * A fix from the participant's own observation log as an evidence row.
 *
 * ⭐ The sensor is named by the channel, `gps` or `cell`, because those are the names
 * `data/finance/sensors.csv` declares as sharing the participant's handset. So importing both
 * kinds of fix yields one source, not two — which is the point of the declaration.
 * `taken_at` is a Julian date (`orbit::Utc`); the conversion is calendar arithmetic, not a
 * judgement.
 */
export function fixToEvidence(obs, step, index) {
  if (obs?.kind !== "fix") return null;
  const ms = (obs.taken_at - 2440587.5) * 86_400_000;
  const time = Number.isFinite(ms) ? new Date(Math.round(ms / 1000) * 1000).toISOString().replace(".000Z", "Z") : "";
  const sensor = obs.source === "third_party" ? "cell" : "gps";
  return {
    step,
    id: `${sensor}-${index + 1}`,
    kind: "position",
    sensors: sensor,
    time: time.slice(0, 19),
    lon: String(obs.at?.longitude ?? ""),
    lat: String(obs.at?.latitude ?? ""),
    accuracy: String(obs.sigma_m ?? ""),
    source: obs.source === "third_party" ? "tower lookup" : "handset GPS",
  };
}
