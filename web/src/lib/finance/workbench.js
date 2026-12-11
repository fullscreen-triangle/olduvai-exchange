/**
 * The finance workbench's model: what the three columns show, and which rows of one column
 * belong to a row of another.
 *
 * The layout follows the lineage viewer of raw2dcat: a **source** column (what the
 * participant entered, and the tables the tool read), a **figures** column (one row per value
 * the tool computed, grouped by what it describes), and an **output** column (the invoice, the
 * receipt, the tool's JSON). Selecting a row anywhere selects the rows it belongs to everywhere
 * else, and the panel below shows how the selected figure was reached.
 *
 * ⚠️ Shaping only, like `shape.js`: every number here was computed by `dcat-ap-plus-finance`.
 * What this file adds is *which step a figure concerns*, read off the IRIs the server minted,
 * so that a selection can follow it.
 *
 * Run: `node --test web/src/lib/finance/workbench.test.mjs`
 */
import { describeInput, formatBand, local, slugProblem } from "./shape.js";

/** The step id a minted IRI names, or null. */
export function stepOf(iri, base) {
  if (typeof iri !== "string" || !base || !iri.startsWith(`${base}step/`)) return null;
  return iri.slice(`${base}step/`.length);
}

/** The party id a minted IRI names, or null. */
export function partyOf(iri, base) {
  if (typeof iri !== "string" || !base || !iri.startsWith(`${base}party/`)) return null;
  return iri.slice(`${base}party/`.length);
}

/** The step ids an assumed input names (`place:<step>`, `direct-cost:<step>|…`). */
export function inputSteps(restsOn, base) {
  const out = [];
  for (const name of restsOn ?? []) {
    const m = String(name).match(/^(?:place:|direct-cost:)([^|]+)/);
    const s = m && stepOf(m[1], base);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

const STATEMENT_ROWS = [
  ["own", "own outlay"],
  ["upstream", "embodied in what it drew on"],
  ["gate", "own + upstream"],
  ["downstream", "attributed from persons and public bodies"],
  ["true", "gate + downstream"],
  ["hidden", "what a ledger of its depth would not show"],
];

/**
 * Every figure of an assessment as a row: `{ key, group, groupKind, label, value, unit,
 * status, reasons, restsOn, concerns, trail, detail }`. `concerns` lists the step ids the
 * figure is about, which is what links it to the source column.
 */
export function figures(answer, steps) {
  const r = answer?.result;
  if (!r) return [];
  const base = answer.base;
  const unit = answer.currency;
  const rows = [];
  const byParty = (party) => steps.filter((s) => s.party === party).map((s) => s.id);
  const labelOf = (iri) => r.agents?.find((a) => a.agent === iri)?.label || local(iri, base);

  for (const a of r.activities ?? []) {
    const step = stepOf(a.activity, base);
    for (const [dim, cell] of Object.entries(a.embodied ?? {})) {
      const dimName = dim.split("/").pop();
      rows.push({
        key: `embodied|${a.activity}|${dim}`,
        group: `step ${step ?? local(a.activity, base)}`,
        groupKind: "embodied",
        groupDetail: a.label || "",
        label: `embodied ${dimName}`,
        value: cell?.declined ? null : cell,
        unit: dimName === "outlay" ? unit : cell?.unit?.split("/").pop(),
        status: cell?.declined ? "declined" : cell?.incomplete ? "undecided" : "solved",
        reasons: cell?.declined ? [cell.declined] : [],
        restsOn: cell?.rests_on ?? [],
        concerns: [step, ...inputSteps(cell?.rests_on, base)].filter(Boolean),
        trail: [
          { stage: "entered", what: "outlay and quantity of the step", value: step },
          { stage: "uses", what: "shares of earlier steps its output carries" },
          { stage: "embodied", what: "own + carried", value: formatBand(cell) },
        ],
        detail: null,
      });
    }
  }

  for (const st of r.statements ?? []) {
    const party = partyOf(st.firm, base);
    const dimName = String(st.dimension).split("/").pop();
    for (const [field, caption] of STATEMENT_ROWS) {
      if (!st[field]) continue;
      rows.push({
        key: `statement|${st.firm}|${st.dimension}|${field}`,
        group: `party ${party ?? labelOf(st.firm)}`,
        groupKind: "statement",
        groupDetail: `${labelOf(st.firm)} · ${dimName}`,
        label: field,
        caption,
        value: st[field],
        unit: dimName === "outlay" ? unit : null,
        status: st.status,
        reasons: st.reasons ?? [],
        restsOn: st.rests_on ?? [],
        concerns: [...byParty(party), ...inputSteps(st.rests_on, base)],
        trail: [
          { stage: "own", value: formatBand(st.own) },
          { stage: "upstream", value: formatBand(st.upstream) },
          { stage: "gate", value: formatBand(st.gate) },
          { stage: "downstream", value: formatBand(st.downstream) },
          { stage: "true", value: formatBand(st.true) },
        ],
        detail: st.detail ?? null,
      });
    }
  }

  for (const p of r.places ?? []) {
    const step = stepOf(p.activity, base);
    rows.push({
      key: `place|${p.activity}`,
      group: `place of ${step ?? local(p.activity, base)}`,
      groupKind: "place",
      groupDetail: `${p.sources?.length ?? 0} independent source${p.sources?.length === 1 ? "" : "s"}`,
      label: "region",
      text: p.region ?? "undecided",
      region: p.region,
      status: p.region ? "solved" : "undecided",
      reasons: p.reason ? [p.reason] : [],
      restsOn: p.rests_on_claim ? [`place:${p.activity}`] : [],
      concerns: [step].filter(Boolean),
      trail: (p.sources ?? []).map((s) => ({
        stage: `source: ${s.sensors.join(" + ")}`,
        what: `rows ${s.rows.join(", ")}`,
        value: `${s.possible?.length ?? 0} region(s) possible`,
      })),
      place: p,
      detail: null,
    });
  }

  for (const li of r.tax?.liabilities ?? []) {
    const party = partyOf(li.firm, base);
    rows.push({
      key: `levy|${li.firm}`,
      group: `levy of ${party ?? labelOf(li.firm)}`,
      groupKind: "levy",
      groupDetail: r.tax.label ?? "levy",
      label: "liability",
      value: li.total,
      unit,
      assessed: li.assessed,
      status: li.status,
      reasons: li.reasons ?? [],
      restsOn: li.rests_on ?? [],
      concerns: [...byParty(party), ...inputSteps(li.rests_on, base)],
      trail: [
        { stage: "own", value: formatBand(li.own) },
        { stage: "attributed", value: formatBand(li.attributed) },
        { stage: "liability", value: formatBand(li.total) },
        { stage: "assessed", what: "lower endpoint, rounded down", value: li.assessed },
      ],
      detail: li.detail ?? null,
    });
  }
  for (const row of rows) row.concerns = [...new Set(row.concerns)];
  return rows;
}

/** Rows of `rows` that concern any of `stepIds`. */
export function related(rows, stepIds) {
  const want = new Set(stepIds);
  return rows.filter((r) => r.concerns.some((s) => want.has(s))).map((r) => r.key);
}

/**
 * A lot, in the form's shape, from the standing steps of a foreman record.
 *
 * Every step is the participant's own (one party, `me`, a person unless they say otherwise),
 * in the order recorded, each drawing on the one before. ⚠️ A record step carries no outlay, so
 * outlays are left blank for the participant to fill; a quantity with a stated tolerance
 * becomes the band it implies, and one without stays a point marked `assumed`, because an
 * unstated tolerance is not a measured one.
 */
export function lotFromRecord(record, { lot = "my-lot", kind = "person", period } = {}) {
  const superseded = new Set(record?.superseded ?? []);
  const standing = (record?.steps ?? []).filter((s) => !superseded.has(s.tick));
  const steps = standing.map((s) => {
    const q = s.quantity;
    const unit = q?.unit === "bags" ? "bags" : "tonnes";
    let lower = "";
    let upper = "";
    if (q && (q.unit === "tonnes" || q.unit === "bags")) {
      const p = typeof q.precision === "number" ? q.precision : null;
      lower = String(p ? round(q.value * (1 - p)) : q.value);
      upper = p ? String(round(q.value * (1 + p))) : "";
    }
    return {
      id: `${s.activity.replace(/_/g, "-")}-${s.tick}`,
      party: "me",
      activity: s.activity,
      label: s.note ?? "",
      unit,
      quantityLower: lower,
      quantityUpper: upper,
      outlayLower: "",
      outlayUpper: "",
      basis: q?.precision != null ? "supplied" : "assumed",
      source: `foreman record, step ${s.tick}`,
    };
  });
  const uses = steps.slice(1).map((s, i) => ({
    step: s.id,
    uses: steps[i].id,
    quantityLower: steps[i].quantityLower,
    quantityUpper: steps[i].quantityUpper,
    basis: "supplied",
  }));
  return {
    lot,
    period: period ?? new Date().toISOString().slice(0, 7),
    parties: [{ id: "me", label: "Me", kind }],
    steps,
    uses: uses.filter((u) => u.quantityLower !== ""),
    places: [],
    evidence: [],
    sensors: [],
  };
}

function round(v) {
  return Math.round(v * 1e6) / 1e6;
}

/** A sale form as the server reads it, or `{ errors }`. Amounts stay strings for the tool. */
export function saleRequest(form, parties) {
  const errors = [];
  const p = slugProblem(form.sale, "sale");
  if (p) errors.push(p);
  if (!parties.some((x) => x.id === form.seller)) errors.push("choose which party sells");
  if (!String(form.buyer ?? "").trim()) errors.push("name the buyer");
  const lines = (form.lines ?? []).map((l, i) => {
    const where = `line ${i + 1}`;
    if (!String(l.item ?? "").trim()) errors.push(`${where}: describe the item`);
    if (!String(l.unit ?? "").trim()) errors.push(`${where}: give the unit`);
    const q = String(l.quantityLower ?? "").trim();
    const qu = String(l.quantityUpper ?? "").trim();
    const price = String(l.unitPrice ?? "").trim();
    if (q === "" || !Number.isFinite(Number(q))) errors.push(`${where}: the quantity delivered`);
    if (qu !== "" && !Number.isFinite(Number(qu))) errors.push(`${where}: the upper quantity is not a number`);
    if (price === "" || !Number.isFinite(Number(price))) errors.push(`${where}: the agreed unit price`);
    return {
      item: String(l.item ?? "").trim(),
      unit: String(l.unit ?? "").trim(),
      quantity: qu === "" || qu === q ? q : { lower: q, upper: qu },
      unit_price: price,
    };
  });
  if (!lines.length) errors.push("add a line");
  if (errors.length) return { errors };
  return { sale: { sale: form.sale, seller: form.seller, buyer: String(form.buyer).trim(), lines } };
}

/** What a gateway status means for the invoice, in words. */
export const PAYMENT_STATE = {
  pending: "asked of the gateway, not yet paid",
  paid: "paid: a status the gateway signed says so, for the amount initiated",
  failed: "cancelled or failed; nothing was collected",
  refused: "the gateway refused to start it",
  disputed: "disputed by the payer; the gateway holds the funds",
  refunded: "refunded to the payer",
  inconsistent: "a signed status named another amount; not treated as paid",
  unknown: "a status this ledger does not recognise",
};

/** Everything that stops or qualifies an answer, for the Problems tab. */
export function problems({ errors, failure, rows, invoice, setup, chain }) {
  const out = [];
  for (const e of errors ?? []) out.push({ severity: "error", message: e, source: "form" });
  if (failure) out.push({ severity: "error", message: failure.detail ?? failure.reason, source: failure.reason ?? "server" });
  for (const r of rows ?? []) {
    if (r.status && r.status !== "solved") {
      out.push({
        severity: "warning",
        message: `${r.group} › ${r.label} is ${r.status}${r.reasons.length ? `: ${r.reasons.join(", ")}` : ""}`,
        source: "tool",
        key: r.key,
      });
    }
  }
  for (const reason of invoice?.reasons ?? []) out.push({ severity: "warning", message: reason, source: "invoice" });
  for (const name of setup?.illustrative ?? []) {
    out.push({ severity: "warning", message: `${name} is illustrative: no levy shown is owed`, source: "declared tables" });
  }
  if (chain && chain.intact === false) {
    out.push({ severity: "error", message: `the payment ledger's chain is broken at entry ${chain.broken_at}`, source: "ledger" });
  }
  return out;
}

/** Assumed inputs in words, for the derivation panel. */
export function restsOnText(restsOn, base) {
  return (restsOn ?? []).map((x) => describeInput(x, base));
}

/** Command-palette entries over everything the workbench holds. */
export function paletteItems({ steps, rows, payments, receipts, views }) {
  return [
    ...views.map((v) => ({ kind: "view", label: v.label, id: v.id })),
    ...steps.map((s) => ({ kind: "step", label: `${s.id} · ${s.activity}`, id: s.id })),
    ...rows.map((r) => ({ kind: "figure", label: `${r.group} › ${r.label}`, id: r.key })),
    ...payments.map((p) => ({ kind: "payment", label: `${p.reference} · ${p.state}`, id: p.reference })),
    ...receipts.map((r) => ({ kind: "receipt", label: `#${r.index} ${r.operation} · ${r.subject}`, id: r.index })),
  ];
}

/** Case-insensitive match of every word of `query`, in any order. */
export function matches(item, query) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${item.kind} ${item.label}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}
