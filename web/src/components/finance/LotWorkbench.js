/**
 * The Costs page: describe one lot along its record, and see what it embodies.
 *
 * # What the participant enters, and what comes back
 *
 * A lot is the steps that made it (the foreman's closed set of activities: input purchase,
 * planting, harvest, storage, dispatch, delivery), who took each step, what each cost its party
 * and how much each drew on another. `dcat-ap-plus-finance` then computes, for every step, the
 * outlay **embodied** in its output through every earlier step, and for every party the cost
 * statement (own, upstream, gate, downstream, true, ledger, hidden) and the levy.
 *
 * # ⚠️ Every figure is a band, and every band says what it rests on
 *
 * An outlay entered as `assumed` (an estimate rather than an invoice) is listed in `rests_on` of
 * every value it reaches, and so is a place claim the evidence does not decide. The result view
 * prints those lists in words beside the numbers, never in a tooltip: a cost resting on the
 * participant's own estimate is a different kind of number from one resting on invoices, and
 * the page is where that difference is either kept or lost.
 *
 * ⚠️ The example lot's empty fields are empty on purpose. Its numbers are placeholders to show
 * the shape, and the fields the participant must know are left blank so a submission fails
 * loudly rather than computing a cost from a number nobody chose.
 */
import { useMemo, useState } from "react";

import { exampleLot, lotRequest } from "@/lib/finance/shape";

import LotResult from "./LotResult";
import { ClaimRows, EvidenceRows, SensorRows, remove, update } from "./rows";
import { Button, Field, Note, Panel, Problems, Refused, Select, call } from "./ui";

const KINDS = [
  ["firm", "firm — liable for the levy"],
  ["person", "person — never liable"],
  ["public", "public body"],
];

export default function LotWorkbench({ setup }) {
  const [form, setForm] = useState(() => exampleLot());
  const [problems, setProblems] = useState([]);
  const [failure, setFailure] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: typeof value === "function" ? value(f[key]) : value }));
  const partyOptions = form.parties.map((p) => [p.id, p.label || p.id]);
  const stepOptions = form.steps.map((s) => [s.id, s.label || s.id]);
  const activities = setup.activities ?? [];
  const currency = setup.currency?.code ?? "";

  const illustrative = useMemo(() => (setup.illustrative ?? []).join(" and "), [setup]);

  async function submit() {
    setFailure(null);
    const { lot, errors } = lotRequest(form);
    setProblems(errors ?? []);
    if (errors) return;
    setBusy(true);
    const r = await call("assess", lot);
    setBusy(false);
    if (r.ok) setResult(r.data);
    else {
      setResult(null);
      setFailure(r.failure);
    }
  }

  return (
    <div className="space-y-5">
      <Panel label="Before you start">
        <Note>
          Outlays are in {currency}. The levy uses the exchange&apos;s declared regions and rates
          {illustrative && (
            <>
              {" "}
              — ⚠️ <span className="text-amber-200/80">{illustrative} are illustrative</span>, so no levy shown here is owed
            </>
          )}
          . Leave a bound empty for a single value; leave an outlay empty when you do not know it,
          and the result will say what could not be computed rather than assume zero.
        </Note>
      </Panel>

      <Panel label="Lot">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Lot id" value={form.lot} onChange={(e) => set("lot")(e.target.value)} hint="lowercase letters, digits, - or _" />
          <Field label="Period" type="month" value={form.period} onChange={(e) => set("period")(e.target.value)} />
        </div>
      </Panel>

      <Panel label="Who took part">
        <div className="space-y-2">
          {form.parties.map((p, i) => (
            <div key={i} className="grid grid-cols-[1fr_1.5fr_1.5fr_auto] items-end gap-2">
              <Field label="Id" value={p.id} onChange={(e) => set("parties")((rows) => update(rows, i, { id: e.target.value }))} />
              <Field label="Name" value={p.label} onChange={(e) => set("parties")((rows) => update(rows, i, { label: e.target.value }))} />
              <Select label="Kind" value={p.kind} options={KINDS} onChange={(e) => set("parties")((rows) => update(rows, i, { kind: e.target.value }))} />
              <Button tone="quiet" onClick={() => set("parties")((rows) => remove(rows, i))}>remove</Button>
            </div>
          ))}
          <Button onClick={() => set("parties")((rows) => [...rows, { id: "", label: "", kind: "firm" }])}>Add a party</Button>
        </div>
      </Panel>

      <Panel label="Steps of the lot">
        <div className="space-y-2">
          {form.steps.map((s, i) => (
            <div key={i} className="relative rounded-lg border border-border/70 bg-dark/30 p-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Field label="Id" value={s.id} onChange={(e) => set("steps")((rows) => update(rows, i, { id: e.target.value }))} />
                <Select label="Activity" value={s.activity} options={activities.map((a) => [a, a.replace("_", " ")])} onChange={(e) => set("steps")((rows) => update(rows, i, { activity: e.target.value }))} />
                <Select label="Taken by" value={s.party} options={partyOptions} onChange={(e) => set("steps")((rows) => update(rows, i, { party: e.target.value }))} />
                <Field label="Label" value={s.label} onChange={(e) => set("steps")((rows) => update(rows, i, { label: e.target.value }))} />
                <Field label="Quantity from" value={s.quantityLower} inputMode="decimal" onChange={(e) => set("steps")((rows) => update(rows, i, { quantityLower: e.target.value }))} />
                <Field label="Quantity to" value={s.quantityUpper} inputMode="decimal" onChange={(e) => set("steps")((rows) => update(rows, i, { quantityUpper: e.target.value }))} />
                <Select label="Unit" value={s.unit} options={[["tonnes", "tonnes"], ["bags", "bags (no levy per tonne)"]]} onChange={(e) => set("steps")((rows) => update(rows, i, { unit: e.target.value }))} />
                <Field label="Recorded in" value={s.source} placeholder="invoice" onChange={(e) => set("steps")((rows) => update(rows, i, { source: e.target.value }))} />
                <Field label={`Outlay from (${currency})`} value={s.outlayLower} inputMode="decimal" onChange={(e) => set("steps")((rows) => update(rows, i, { outlayLower: e.target.value }))} />
                <Field label={`Outlay to (${currency})`} value={s.outlayUpper} inputMode="decimal" onChange={(e) => set("steps")((rows) => update(rows, i, { outlayUpper: e.target.value }))} />
                <Select
                  className="col-span-2"
                  label="The outlay is"
                  value={s.basis}
                  options={[["supplied", "a record of the period (invoice, ticket)"], ["assumed", "an estimate — listed as an assumed input"]]}
                  onChange={(e) => set("steps")((rows) => update(rows, i, { basis: e.target.value }))}
                />
              </div>
              <button type="button" onClick={() => set("steps")((rows) => remove(rows, i))} className="absolute right-2 top-1.5 text-[11px] text-muted/50 hover:text-red-300">
                remove
              </button>
            </div>
          ))}
          <Button
            onClick={() =>
              set("steps")((rows) => [
                ...rows,
                { id: "", party: partyOptions[0]?.[0] ?? "", activity: activities[0] ?? "planted", label: "", unit: "tonnes", quantityLower: "", quantityUpper: "", outlayLower: "", outlayUpper: "", basis: "supplied", source: "" },
              ])
            }
          >
            Add a step
          </Button>
        </div>
      </Panel>

      <Panel label="Which step drew on which">
        <Note>The quantity drawn is in the unit of the step it is drawn from.</Note>
        <div className="mt-2 space-y-2">
          {form.uses.map((u, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] items-end gap-2">
              <Select label="Step" value={u.step} options={stepOptions} onChange={(e) => set("uses")((rows) => update(rows, i, { step: e.target.value }))} />
              <Select label="drew on" value={u.uses} options={stepOptions} onChange={(e) => set("uses")((rows) => update(rows, i, { uses: e.target.value }))} />
              <Field label="Quantity from" value={u.quantityLower} inputMode="decimal" onChange={(e) => set("uses")((rows) => update(rows, i, { quantityLower: e.target.value }))} />
              <Field label="to" value={u.quantityUpper} inputMode="decimal" onChange={(e) => set("uses")((rows) => update(rows, i, { quantityUpper: e.target.value }))} />
              <Button tone="quiet" onClick={() => set("uses")((rows) => remove(rows, i))}>remove</Button>
            </div>
          ))}
          <Button onClick={() => set("uses")((rows) => [...rows, { step: stepOptions[0]?.[0] ?? "", uses: stepOptions[0]?.[0] ?? "", quantityLower: "", quantityUpper: "", basis: "supplied" }])}>
            Add a use
          </Button>
        </div>
      </Panel>

      <Panel label="Where and when (optional)">
        <Note>
          A claimed place decides which region&apos;s levy applies only if independent evidence
          decides it; otherwise the claim is carried and every levy that uses it says so. See the
          Places page to check claims on their own.
        </Note>
        <div className="mt-3 space-y-4">
          <ClaimRows rows={form.places} setRows={set("places")} steps={stepOptions} />
          <EvidenceRows rows={form.evidence} setRows={set("evidence")} steps={stepOptions} />
          <SensorRows rows={form.sensors} setRows={set("sensors")} declared={setup.sensors} />
        </div>
      </Panel>

      <div className="flex items-center gap-3">
        <Button tone="primary" onClick={submit} disabled={busy}>
          {busy ? "Computing…" : "Compute costs and levy"}
        </Button>
        <Button tone="quiet" onClick={() => { setForm(exampleLot()); setResult(null); setProblems([]); setFailure(null); }}>
          Start again
        </Button>
      </div>

      <Problems items={problems} />
      <Refused failure={failure} />
      {result && <LotResult answer={result} setup={setup} />}
    </div>
  );
}
