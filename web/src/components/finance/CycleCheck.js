/**
 * Check one coherence cycle, counting sources under declared sensor dependencies.
 *
 * ⭐ The foreman's check already counts distinct kinds of source ("three declarations from the
 * same farmer are one source"). This adds the second half: readings of different kinds that
 * come from the same device, account or clock are one witness too. The page shows the closure
 * with and without the declared dependencies, so a participant sees what the declaration
 * changed — and that it can only ever turn `incoherent` into `contested`, never the reverse.
 *
 * Computed by `olduvai_core::foreman::check_cycle_with` through `POST /v1/foreman/check`;
 * nothing is stored.
 */
import { useState } from "react";

import { parseBand } from "@/lib/finance/shape";

import { SensorRows, remove, update } from "./rows";
import { Button, Field, Note, Panel, Problems, Refused, Select, call } from "./ui";

const SOURCES = [
  ["asserted", "asserted — your word"],
  ["third_party", "third party"],
  ["instrument", "instrument"],
  ["commercial_record", "commercial record"],
  ["weighbridge", "weighbridge"],
];

export default function CycleCheck() {
  const [name, setName] = useState("harvest");
  const [legs, setLegs] = useState([
    { name: "declared", value: "", source: "asserted", precision: "", sensors: "phone" },
    { name: "weighbridge", value: "", source: "weighbridge", precision: "0.02", sensors: "scale" },
  ]);
  const [deps, setDeps] = useState([]);
  const [problems, setProblems] = useState([]);
  const [failure, setFailure] = useState(null);
  const [result, setResult] = useState(null);

  async function check() {
    const errors = [];
    const cycleLegs = legs.map((l) => {
      const v = parseBand(l.value, "");
      if (!v.band) errors.push(`leg ${l.name || "(unnamed)"}: state the value it implies`);
      const p = l.precision === "" ? null : Number(l.precision);
      if (p !== null && !(p >= 0)) errors.push(`leg ${l.name}: tolerance must be a number ≥ 0`);
      return {
        name: l.name,
        implied: { value: v.band?.lower ?? 0, unit: "tonnes", source: l.source, precision: p },
        sensors: l.sensors.split(/[\s,]+/).filter(Boolean),
      };
    });
    setProblems(errors);
    setFailure(null);
    if (errors.length) return;
    const depends_on = {};
    deps.filter((d) => d.sensor && d.depends_on).forEach((d) => {
      (depends_on[d.sensor] ??= []).push(d.depends_on);
    });
    const r = await call("check", { cycle: { name, legs: cycleLegs }, ancestry: { depends_on } });
    if (r.ok) setResult(r.data);
    else setFailure(r.failure);
  }

  return (
    <div className="mt-8 space-y-4">
      <h2 className="text-[11px] uppercase tracking-widest text-muted/70">Check a cycle</h2>
      <Panel>
        <Note>
          Each leg is one way of arriving at the same quantity, in tonnes. Name the sensors behind
          each leg; then say what those sensors depend on. Legs whose sensors share an ancestor
          count as one source.
        </Note>
        <div className="mt-3 space-y-2">
          <Field label="Cycle" value={name} onChange={(e) => setName(e.target.value)} />
          {legs.map((l, i) => (
            <div key={i} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_0.8fr_1.2fr_0.8fr_1fr_auto]">
              <Field label="Leg" value={l.name} onChange={(e) => setLegs(update(legs, i, { name: e.target.value }))} />
              <Field label="Implies (t)" value={l.value} inputMode="decimal" onChange={(e) => setLegs(update(legs, i, { value: e.target.value }))} />
              <Select label="Source" value={l.source} options={SOURCES} onChange={(e) => setLegs(update(legs, i, { source: e.target.value }))} />
              <Field label="Tolerance" value={l.precision} placeholder="unknown" onChange={(e) => setLegs(update(legs, i, { precision: e.target.value }))} />
              <Field label="Sensors" value={l.sensors} onChange={(e) => setLegs(update(legs, i, { sensors: e.target.value }))} />
              <Button tone="quiet" onClick={() => setLegs(remove(legs, i))}>remove</Button>
            </div>
          ))}
          <Button onClick={() => setLegs([...legs, { name: "", value: "", source: "asserted", precision: "", sensors: "" }])}>Add a leg</Button>
        </div>
        <div className="mt-4">
          <SensorRows rows={deps} setRows={setDeps} />
        </div>
        <div className="mt-4">
          <Button tone="primary" onClick={check}>Check</Button>
        </div>
      </Panel>
      <Problems items={problems} />
      <Refused failure={failure} />
      {result && (
        <Panel label="Closure">
          <p className="text-sm text-light/90">
            {result.coherence.closure}
            <span className="text-muted/60">
              {" "}· {result.coherence.disjoint_sources} independent source{result.coherence.disjoint_sources === 1 ? "" : "s"}
            </span>
          </p>
          <p className="mt-1 text-[12px] text-muted">
            sources: {result.coherence.sources.map((g) => g.join(" + ")).join(" · ")}
          </p>
          <p className="mt-1 text-[12px] text-muted">
            discrepancy {result.coherence.discrepancy.toFixed(2)} · floor β {result.coherence.beta.toFixed(2)} · band{" "}
            {result.coherence.band[0].toFixed(2)} – {result.coherence.band[1].toFixed(2)} t
          </p>
          {result.without_ancestry.closure !== result.coherence.closure && (
            <p className="mt-2 text-[12px] text-amber-200/80">
              Without the declared dependencies this would read {result.without_ancestry.closure}, from{" "}
              {result.without_ancestry.disjoint_sources} sources: the legs disagree, but they are not
              independent witnesses, so the disagreement is among claims rather than with the world.
            </p>
          )}
        </Panel>
      )}
    </div>
  );
}
