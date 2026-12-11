/**
 * The foreman record inside the workbench: the steps a participant has recorded (column A), the
 * cycles the standing steps close (column B), and the lot the record becomes (column C).
 *
 * ⭐ This is where the record and the finance tool meet. A season recorded step by step becomes
 * a lot with one click, its quantities carried over and its outlays left for the participant to
 * fill: the record says what happened, not what it cost.
 *
 * ⚠️ Every step entered here is stored as `asserted`. The form offers no source, because a form
 * that could choose `weighbridge` would let the record confirm its own inputs.
 */
import { useMemo, useState } from "react";

import { lotFromRecord } from "@/lib/finance/workbench";

import { Button, FieldRow, JsonView, Note, Select, Status, Tabs, cx } from "./kit";

const ACTIVITIES = [
  ["planted", "planted"],
  ["input_purchase", "input purchase"],
  ["sprayed", "sprayed"],
  ["irrigated", "irrigated"],
  ["green_up", "green-up"],
  ["harvested", "harvested"],
  ["stored", "stored"],
  ["dispatched", "dispatched"],
  ["delivered", "delivered"],
];

const CLOSURE = {
  coherent: "the loop closes within the measurement floor",
  incoherent: "the loop does not close, and the gap exceeds the floor β",
  contested: "the legs disagree, but they are not independent sources: these claims disagree with each other, which is not reality disagreeing with a claim",
  sub_floor: "below the floor β, where fraud and measurement noise cannot be told apart: unanswerable, not fine",
  degenerate: "fewer than two legs: nothing to close",
};

export function RecordSource({ fin, selection, select }) {
  const [draft, setDraft] = useState({ activity: "harvested", value: "", unit: "tonnes", precision: "", note: "", supersedes: "" });
  const [problem, setProblem] = useState(null);
  const record = fin.record;
  const superseded = new Set(record?.superseded ?? []);
  const template = "36px 110px 1fr 1fr 70px";

  const submit = async () => {
    const step = { activity: draft.activity };
    if (draft.value.trim() !== "") {
      const value = Number(draft.value);
      if (!Number.isFinite(value) || value < 0) return setProblem("the quantity must be a number, at least zero");
      step.quantity = { value, unit: draft.unit };
      if (draft.precision.trim() !== "") {
        const p = Number(draft.precision) / 100;
        if (!Number.isFinite(p) || p < 0 || p > 1) return setProblem("the tolerance is a percentage between 0 and 100");
        step.quantity.precision = p;
      }
    }
    if (draft.note.trim()) step.note = draft.note.trim();
    if (draft.supersedes !== "") step.supersedes = Number(draft.supersedes);
    setProblem(null);
    const r = await fin.appendStep(step);
    if (r?.ok) setDraft({ ...draft, value: "", precision: "", note: "", supersedes: "" });
    else setProblem(r?.failure?.detail ?? "the step was not recorded");
  };

  return (
    <>
      <Tabs label="A · record" active="steps" onPick={() => {}} tabs={[{ id: "steps", label: `steps ${record?.steps?.length ?? 0}` }]} />
      <div className={cx("paneBody")}>
        {record?.failure && <Note tone="bad">{record.failure.detail ?? record.failure.reason}</Note>}
        <div className={cx("grid")} style={{ minWidth: 0 }}>
          <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
            <span>#</span>
            <span>activity</span>
            <span>quantity</span>
            <span>note</span>
            <span>source</span>
          </div>
          {(record?.steps ?? []).map((st) => (
            <div
              key={st.tick}
              className={cx("row", superseded.has(st.tick) && "dim", selection?.kind === "tick" && selection.id === st.tick && "primary")}
              style={{ gridTemplateColumns: template, cursor: "pointer" }}
              onClick={() => select({ kind: "tick", id: st.tick })}
              title={superseded.has(st.tick) ? "corrected by a later step; kept in the record" : undefined}
            >
              <span className="muted">{st.tick}</span>
              <span>
                {st.activity}
                {st.supersedes != null && <span className="muted small"> corrects {st.supersedes}</span>}
              </span>
              <span className={cx("value")} style={{ textAlign: "left" }}>
                {st.quantity ? `${st.quantity.value} ${st.quantity.unit}${st.quantity.precision != null ? ` ±${Math.round(st.quantity.precision * 100)}%` : ""}` : "—"}
              </span>
              <span className={cx("text")}>{st.note ?? ""}</span>
              <span className="muted small">{st.source}</span>
            </div>
          ))}
        </div>
        <div className={cx("sectionHead")} style={{ marginTop: 8 }}>
          Record a step
        </div>
        <FieldRow label="activity">
          <Select value={draft.activity} options={ACTIVITIES} onChange={(v) => setDraft({ ...draft, activity: v })} label="activity" />
        </FieldRow>
        <FieldRow label="quantity">
          <input value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} placeholder="optional" aria-label="quantity" style={{ width: 90 }} />
          <Select value={draft.unit} options={["tonnes", "bags"]} onChange={(v) => setDraft({ ...draft, unit: v })} label="unit" />
          <input value={draft.precision} onChange={(e) => setDraft({ ...draft, precision: e.target.value })} placeholder="± %" aria-label="tolerance in percent" style={{ width: 60 }} />
        </FieldRow>
        <FieldRow label="note">
          <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="carried, never read" aria-label="note" />
        </FieldRow>
        <FieldRow label="corrects">
          <Select
            value={draft.supersedes}
            options={[["", "nothing (a new step)"], ...(record?.steps ?? []).filter((s) => !superseded.has(s.tick)).map((s) => [String(s.tick), `step ${s.tick} · ${s.activity}`])]}
            onChange={(v) => setDraft({ ...draft, supersedes: v })}
            label="corrects"
          />
        </FieldRow>
        {problem && <Note tone="bad">{problem}</Note>}
        <div className={cx("sideActions")}>
          <Button onClick={submit} disabled={!!fin.busy}>
            Record
          </Button>
        </div>
        <p className={cx("hint")}>
          The record is append-only: a correction is a new step naming the one it corrects, and both stay. Every step is stored as your assertion. {record?.durable ? "It is kept on the server's disk." : "⚠️ The server keeps it in memory only."}
        </p>
      </div>
    </>
  );
}

export function Cycles({ fin }) {
  const cycles = fin.record?.cycles ?? [];
  return (
    <>
      <Tabs label="B · cycles" active="cycles" onPick={() => {}} tabs={[{ id: "cycles", label: `cycles ${cycles.length}` }]} />
      <div className={cx("paneBody")}>
        {cycles.length === 0 && (
          <p className={cx("hint")}>
            No cycle closes yet. The consignment loop needs a standing <b>dispatched</b> and a standing <b>delivered</b> step, both with a quantity in the same unit.
          </p>
        )}
        {cycles.map((c) => (
          <div key={c.cycle} style={{ padding: "6px 12px", borderBottom: "1px solid var(--border-soft)" }}>
            <div className={cx("head")}>
              <b>{c.cycle}</b> <span className={cx("chip", "static")}>{c.closure}</span>
            </div>
            <p className="muted small">{CLOSURE[c.closure]}</p>
            <div className={cx("trail")}>
              {(c.sources ?? []).map((legs, i) => (
                <div key={i} className={cx("step")}>
                  <div className={cx("stepStage")}>source {i + 1}</div>
                  <code>{legs.join(" + ")}</code>
                </div>
              ))}
            </div>
            <p className="small">
              discrepancy <code>{c.discrepancy}</code> · floor β <code>{Number(c.beta).toFixed(2)}</code> · band <code>{Number(c.band?.[0]).toFixed(2)} – {Number(c.band?.[1]).toFixed(2)}</code>
            </p>
          </div>
        ))}
        <Note>Coherence is not truth: a self-consistent record of things that did not happen passes every check here.</Note>
      </div>
    </>
  );
}

export function RecordAsLot({ fin, go }) {
  const preview = useMemo(() => (fin.record?.steps ? lotFromRecord(fin.record, { lot: fin.form.lot || "my-lot" }) : null), [fin.record, fin.form.lot]);
  return (
    <>
      <Tabs label="C · as a lot" active="lot" onPick={() => {}} tabs={[{ id: "lot", label: "lot.json" }]} />
      <div className={cx("paneBody")}>
        <div className={cx("sideActions")}>
          <Button
            disabled={!preview?.steps?.length}
            onClick={() => {
              fin.fromRecord();
              go("lot");
            }}
          >
            Use as the lot
          </Button>
        </div>
        <p className={cx("hint")}>
          The standing steps, in order, each drawing on the one before. Outlays are blank: fill them in the lot before assessing. A quantity with a tolerance becomes its band; one without stays a point marked assumed.
        </p>
        {preview && <JsonView value={preview} />}
      </div>
    </>
  );
}

export function ForemanSide({ fin, selection, select }) {
  const superseded = new Set(fin.record?.superseded ?? []);
  return (
    <>
      <div className={cx("sidebarTitle")}>Foreman record</div>
      <div className={cx("sideActions")}>
        <Button tone="secondary" onClick={fin.loadRecord}>
          Reload
        </Button>
      </div>
      <div className={cx("sectionHead")}>Standing steps</div>
      {(fin.record?.steps ?? [])
        .filter((s) => !superseded.has(s.tick))
        .map((s) => (
          <button key={s.tick} className={cx("item", selection?.kind === "tick" && selection.id === s.tick && "active")} onClick={() => select({ kind: "tick", id: s.tick })}>
            <span className={cx("iconL")}>{s.tick}</span>
            <span className={cx("name")}>{s.activity}</span>
            {s.quantity && <span className="muted small">{s.quantity.value} {s.quantity.unit}</span>}
          </button>
        ))}
      <div className={cx("sectionHead")}>Cycles</div>
      {(fin.record?.cycles ?? []).map((c) => (
        <div key={c.cycle} className={cx("item")}>
          <span className={cx("iconL")}>○</span>
          <span className={cx("name")}>consignment</span>
          <Status value={c.closure === "incoherent" ? "declined" : c.closure === "contested" ? "undecided" : "solved"} title={c.closure} />
        </div>
      ))}
    </>
  );
}
