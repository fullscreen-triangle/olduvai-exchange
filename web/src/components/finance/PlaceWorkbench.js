/**
 * The Places page: which declared region a step took place in, and whether its claimed window
 * survives the shadows in its photographs.
 *
 * # The two questions, and why they answer differently
 *
 * `jurisdiction` rules a region out once enough *independent* sources exclude it, the number
 * set by the error budget in the published conventions. One region left is the answer;
 * otherwise the tool refuses, and says what would decide it.
 *
 * `window` can only say **no**. A shadow the Sun could not have cast at the claimed place in
 * the claimed window refutes the window; a shadow it could have cast proves nothing, since
 * the same shadow is cast on other days. So a consistent photograph is reported as a refusal
 * (`unsupported`), and the page explains that rather than showing it as a failure.
 *
 * ⭐ "Use my fixes" files the participant's own position log as evidence. The browser's GPS and
 * the tower lookup both run on their handset, which `data/finance/sensors.csv` declares, so
 * however many fixes are imported they count as one source — and one source never decides a
 * region on its own. The page shows that happening instead of hiding it.
 */
import { useState } from "react";

import { fixToEvidence, parseRefusal, placeRequest, regionLabel } from "@/lib/finance/shape";

import { ClaimRows, EvidenceRows, SensorRows } from "./rows";
import { Button, Note, Panel, Problems, ReceiptLine, Refused, call } from "./ui";

const LABELS = {
  absent: "nothing to go on",
  underdetermined: "the evidence does not decide it",
  subfloor: "finer than the evidence resolves",
  unsupported: "a shadow can refute a window, never confirm one",
  inconsistent: "the record contradicts itself",
  unparsable: "a field could not be read",
  defect: "the two computations disagreed",
};

export default function PlaceWorkbench({ setup }) {
  const [claims, setClaims] = useState([
    { step: "delivery", lon: "", lat: "", radius: "100", start: "", end: "", source: "" },
  ]);
  const [evidence, setEvidence] = useState([]);
  const [sensors, setSensors] = useState([]);
  const [problems, setProblems] = useState([]);
  const [failure, setFailure] = useState(null);
  const [answers, setAnswers] = useState({});
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);

  const records = claims.map((c) => [c.step, c.step]);
  const regions = (setup.regions ?? []).map((g) => ({ iri: g.iri, label: g.label }));

  async function useMyFixes() {
    setNote(null);
    try {
      const r = await fetch("/api/observe/gps").then((x) => x.json());
      const step = claims[0]?.step ?? "delivery";
      const rows = (r.data?.readings ?? []).map((o, i) => fixToEvidence(o, step, i)).filter(Boolean);
      if (!rows.length) {
        setNote("Your position log holds no fixes yet. Record one on the GPS page first.");
        return;
      }
      setEvidence((e) => [...e, ...rows]);
      setNote(`Filed ${rows.length} fix${rows.length === 1 ? "" : "es"} from your log under ${step}. They all come from your handset, so they count as one source.`);
    } catch {
      setNote("Your position log could not be read.");
    }
  }

  async function ask(tool) {
    setFailure(null);
    const { request, errors } = placeRequest({ claims, evidence, sensors });
    setProblems(errors ?? []);
    if (errors) return;
    setBusy(tool);
    const r = await call(tool, request);
    setBusy(null);
    if (r.ok) setAnswers((a) => ({ ...a, [tool]: r.data }));
    else setFailure(r.failure);
  }

  return (
    <div className="space-y-5">
      <Panel label="Declared regions">
        <ul className="space-y-0.5 text-[13px] text-muted">
          {regions.map((g) => (
            <li key={g.iri}>{g.label}</li>
          ))}
          <li className="text-muted/60">and the outside of all of them</li>
        </ul>
        {(setup.illustrative ?? []).includes("regions.csv") && (
          <p className="mt-2 text-[11px] text-amber-200/70">
            ⚠️ Illustrative boundaries: no body&apos;s declared table has been adopted yet.
          </p>
        )}
      </Panel>

      <Panel label="Claims">
        <ClaimRows rows={claims} setRows={setClaims} stepLabel="Record" />
      </Panel>

      <Panel label="Evidence">
        <div className="mb-3 flex items-center gap-3">
          <Button onClick={useMyFixes}>Use my fixes</Button>
          {note && <Note>{note}</Note>}
        </div>
        <EvidenceRows rows={evidence} setRows={setEvidence} steps={records} stepLabel="For record" />
      </Panel>

      <Panel label="Sensor dependencies">
        <SensorRows rows={sensors} setRows={setSensors} declared={setup.sensors} />
      </Panel>

      <div className="flex gap-3">
        <Button tone="primary" onClick={() => ask("jurisdiction")} disabled={!!busy}>
          {busy === "jurisdiction" ? "Deciding…" : "Decide the region"}
        </Button>
        <Button tone="primary" onClick={() => ask("window")} disabled={!!busy}>
          {busy === "window" ? "Checking…" : "Check the window"}
        </Button>
      </div>

      <Problems items={problems} />
      <Refused failure={failure} />

      {["jurisdiction", "window"].map((tool) =>
        answers[tool] ? (
          <Panel key={tool} label={tool === "jurisdiction" ? "Region" : "Window"}>
            <ul className="divide-y divide-border/50">
              {answers[tool].answers.map((a) => (
                <Answer key={a.record} answer={a} tool={tool} regions={regions} outside={setup.outside} />
              ))}
            </ul>
            <div className="mt-3">
              <ReceiptLine receipt={answers[tool].receipt} />
            </div>
          </Panel>
        ) : null
      )}
    </div>
  );
}

function Answer({ answer, tool, regions, outside }) {
  if (answer.values) {
    const text =
      tool === "jurisdiction"
        ? regionLabel(answer.values.jurisdiction, regions, outside)
        : answer.values.window_held === false
          ? "refuted — the shadows could not have been cast in the claimed window"
          : String(answer.values.window_held);
    return (
      <li className="py-2.5">
        <div className="flex items-baseline justify-between gap-4">
          <span className="text-sm text-light/90">{answer.record}</span>
          <span className={`text-[13px] ${tool === "window" ? "text-red-300/90" : "text-emerald-300/90"}`}>{text}</span>
        </div>
      </li>
    );
  }
  const r = parseRefusal(answer.refused);
  return (
    <li className="py-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-sm text-light/90">{answer.record}</span>
        <span className="text-[12px] text-amber-200/80">{r.label ? LABELS[r.label] ?? r.label : "refused"}</span>
      </div>
      <p className="mt-0.5 text-[12px] leading-relaxed text-muted">needs {r.remedy}</p>
    </li>
  );
}
