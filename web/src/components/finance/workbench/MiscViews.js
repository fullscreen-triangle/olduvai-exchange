/**
 * The places, receipts and conventions views of the workbench.
 *
 * Places: the lot's place claims and evidence (column A), the decisions of the `jurisdiction`
 * and `window` tools (column B), their JSON (column C). Receipts: what each answer read, byte
 * for byte, and whether running it again gives the same digest. Conventions: every constant a
 * person chose, with its reason.
 */
import { useEffect, useState } from "react";

import useToWitness from "@/components/witness/useToWitness";
import { fixToEvidence, parseRefusal, placeGraphs, regionLabel } from "@/lib/finance/shape";

import { Button, JsonView, Note, RowGrid, Select, Status, Tabs, TextView, call, cx } from "./kit";

const REFUSALS = {
  absent: "nothing to go on",
  underdetermined: "the evidence does not decide it",
  subfloor: "finer than the evidence resolves",
  unsupported: "a shadow can refute a window, never confirm one",
  inconsistent: "the record contradicts itself",
  unparsable: "a field could not be read",
  defect: "the two computations disagreed",
};

export function PlaceSource({ fin, selection, select }) {
  const [tab, setTab] = useState("claims");
  const [note, setNote] = useState(null);
  const { form, setForm } = fin;
  const stepIds = form.steps.map((s) => s.id);
  const set = (key) => (rows) => setForm({ ...form, [key]: rows });

  const importFixes = async () => {
    const r = await fetch("/api/observe/gps").then((x) => x.json()).catch(() => null);
    const step = form.places[0]?.step ?? stepIds[stepIds.length - 1];
    const rows = (r?.data?.readings ?? []).map((o, i) => fixToEvidence(o, step, form.evidence.length + i)).filter(Boolean);
    if (!rows.length) return setNote("Your position log holds no fixes yet. Record one on the GPS page first.");
    setForm({ ...form, evidence: [...form.evidence, ...rows] });
    setNote(`Filed ${rows.length} fix${rows.length === 1 ? "" : "es"} under ${step}. They all come from your handset, so they count as one source.`);
  };

  return (
    <>
      <Tabs
        label="A · claims"
        active={tab}
        onPick={setTab}
        tabs={[
          { id: "claims", label: `claims ${form.places.length}` },
          { id: "evidence", label: `evidence ${form.evidence.length}` },
        ]}
      />
      <div className={cx("paneBody")}>
        {tab === "claims" && (
          <>
            <RowGrid
              rows={form.places}
              setRows={set("places")}
              mark={(row) => (selection?.kind === "step" && selection.id === row.step ? "primary" : null)}
              onSelect={(row) => select({ kind: "step", id: row.step })}
              addLabel="add a claim"
              blank={() => ({ step: stepIds[0] ?? "", lon: "", lat: "", radius: "100", start: "", end: "", source: "" })}
              columns={[
                { key: "step", label: "step", width: "100px", render: (r, i, patch) => <Select value={r.step} options={stepIds} onChange={(v) => patch({ step: v })} label="step" /> },
                { key: "lon", label: "lon", width: "80px" },
                { key: "lat", label: "lat", width: "80px" },
                { key: "radius", label: "radius m", width: "70px" },
                { key: "start", label: "from (UTC)", width: "150px", render: (r, i, patch) => <input type="datetime-local" value={r.start} onChange={(e) => patch({ start: e.target.value })} aria-label="from" /> },
                { key: "end", label: "to (UTC)", width: "150px", render: (r, i, patch) => <input type="datetime-local" value={r.end} onChange={(e) => patch({ end: e.target.value })} aria-label="to" /> },
                { key: "source", label: "source", width: "100px" },
              ]}
            />
            <p className={cx("hint")}>Where and when each step is claimed to have taken place. The claim alone decides nothing; evidence from independent sources does.</p>
          </>
        )}
        {tab === "evidence" && (
          <>
            <div className={cx("sideActions")}>
              <Button tone="secondary" onClick={importFixes}>
                Use my fixes
              </Button>
            </div>
            {note && <Note>{note}</Note>}
            <RowGrid
              rows={form.evidence}
              setRows={set("evidence")}
              mark={(row) => (selection?.kind === "step" && selection.id === row.step ? "related" : null)}
              addLabel="add evidence"
              blank={() => ({ step: form.places[0]?.step ?? stepIds[0] ?? "", id: `e-${form.evidence.length + 1}`, kind: "position", sensors: "", time: "", lon: "", lat: "", accuracy: "", bearingLower: "", bearingUpper: "", source: "" })}
              columns={[
                { key: "step", label: "step", width: "90px", render: (r, i, patch) => <Select value={r.step} options={stepIds} onChange={(v) => patch({ step: v })} label="step" /> },
                { key: "id", label: "id", width: "70px" },
                { key: "kind", label: "kind", width: "84px", render: (r, i, patch) => <Select value={r.kind} options={["position", "shadow"]} onChange={(v) => patch({ kind: v })} label="kind" /> },
                { key: "sensors", label: "sensors", width: "100px", placeholder: "gps, cell…" },
                { key: "time", label: "time (UTC)", width: "150px", render: (r, i, patch) => <input type="datetime-local" step="1" value={r.time} onChange={(e) => patch({ time: e.target.value })} aria-label="time" /> },
                { key: "lon", label: "lon", width: "76px" },
                { key: "lat", label: "lat", width: "76px" },
                { key: "accuracy", label: "± m", width: "56px" },
                { key: "bearingLower", label: "shadow ≥°", width: "66px" },
                { key: "bearingUpper", label: "≤°", width: "56px" },
              ]}
            />
            <p className={cx("hint")}>A position fix rules out the regions its disc misses; a shadow&apos;s bearing can refute a claimed window, never confirm one. Rows whose sensors share a declared ancestor are one source.</p>
          </>
        )}
      </div>
    </>
  );
}

export function PlaceAnswers({ fin }) {
  const regions = (fin.setup?.regions ?? []).map((g) => ({ iri: g.iri, label: g.label }));
  const { send, note } = useToWitness("Finance · Places");
  const graphs = placeGraphs(fin.places, fin.placeAsked);
  return (
    <>
      <Tabs label="B · decisions" active="d" onPick={() => {}} tabs={[{ id: "d", label: "jurisdiction · window" }]} />
      <div className={cx("sideActions")}>
        <Button onClick={() => fin.checkPlaces("jurisdiction")} disabled={!!fin.busy}>
          Decide the region
        </Button>
        <Button tone="secondary" onClick={() => fin.checkPlaces("window")} disabled={!!fin.busy}>
          Check the window
        </Button>
        {/* ⭐ The decisions as the tool's own request and answer, read on the Witness page beside
            what a track, a forecast or a recording says about the same place and time. */}
        <Button tone="secondary" onClick={() => send(graphs)} disabled={graphs.length === 0} title="Hands these decisions to the Witness page inside this tab">
          Check a claim against these
        </Button>
      </div>
      {note && <Note tone="bad">{note}</Note>}
      <div className={cx("paneBody")}>
        {["jurisdiction", "window"].map((tool) =>
          fin.places[tool] ? (
            <div key={tool}>
              <div className={cx("groupHead")} style={{ top: 0 }}>
                <span className={cx("cls")}>{tool}</span>
                <span className="muted small">receipt #{fin.places[tool].receipt?.index}</span>
              </div>
              {fin.places[tool].answers.map((a) => (
                <PlaceAnswer key={a.record} answer={a} tool={tool} regions={regions} outside={fin.setup?.outside} />
              ))}
            </div>
          ) : null,
        )}
        {!fin.places.jurisdiction && !fin.places.window && <p className={cx("hint")}>Ask for the region a step took place in, or whether shadows refute its claimed window.</p>}
      </div>
    </>
  );
}

function PlaceAnswer({ answer, tool, regions, outside }) {
  const step = String(answer.record).split("/").pop();
  if (answer.values) {
    const text =
      tool === "jurisdiction"
        ? regionLabel(answer.values.jurisdiction, regions, outside)
        : answer.values.window_held === false
          ? "refuted: the shadows could not have been cast in the claimed window"
          : String(answer.values.window_held);
    return (
      <div className={cx("row")} style={{ gridTemplateColumns: "1fr 1.4fr" }}>
        <span style={{ paddingLeft: 12 }}>{step}</span>
        <span className={cx("text")}>{text}</span>
      </div>
    );
  }
  const r = parseRefusal(answer.refused);
  return (
    <div style={{ padding: "3px 8px 3px 20px" }}>
      <div className={cx("head")}>
        {step} <Status value="undecided" /> <span className="muted">{r.label ? REFUSALS[r.label] ?? r.label : "refused"}</span>
      </div>
      <p className="small">needs {r.remedy}</p>
    </div>
  );
}

export function PlaceOutput({ fin }) {
  const [tab, setTab] = useState("jurisdiction");
  return (
    <>
      <Tabs label="C · output" active={tab} onPick={setTab} tabs={[{ id: "jurisdiction", label: "jurisdiction.json" }, { id: "window", label: "window.json" }]} />
      <div className={cx("paneBody")}>{fin.places[tab] ? <JsonView value={fin.places[tab]} /> : <p className={cx("hint")}>Not asked yet.</p>}</div>
    </>
  );
}

// --- receipts -------------------------------------------------------------------------------

export function ReceiptFiles({ fin, selection }) {
  const index = selection?.kind === "receipt" ? selection.id : fin.receipts[fin.receipts.length - 1]?.index;
  const [full, setFull] = useState(null);
  const [file, setFile] = useState(null);
  useEffect(() => {
    if (index == null) return;
    let gone = false;
    call(`receipts/${index}`).then((r) => {
      if (!gone && r.ok) {
        setFull(r.data);
        setFile(r.data.files?.[0]?.path ?? "stdin");
      }
    });
    return () => {
      gone = true;
    };
  }, [index]);
  if (index == null) return <p className={cx("hint")}>No receipt yet: every answer the tool gives you is receipted.</p>;
  const tabs = [...(full?.files ?? []).map((f) => ({ id: f.path, label: f.path })), ...(full?.stdin ? [{ id: "stdin", label: "request" }] : [])];
  const shown = full?.files?.find((f) => f.path === file);
  return (
    <>
      <Tabs label={`A · receipt #${index}`} active={file} onPick={setFile} tabs={tabs} />
      <div className={cx("crumbs")}>
        {shown ? (
          <>
            sha256 <code>{shown.sha256}</code> · {shown.bytes?.length ?? 0} bytes
          </>
        ) : (
          full?.stdin_sha256 && (
            <>
              sha256 <code>{full.stdin_sha256}</code>
            </>
          )
        )}
      </div>
      <div className={cx("paneBody")}>
        {shown && <TextView text={shown.bytes} />}
        {file === "stdin" && full?.stdin && <JsonView value={safeParse(full.stdin)} />}
      </div>
    </>
  );
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function ReceiptCheck({ fin, selection }) {
  const index = selection?.kind === "receipt" ? selection.id : fin.receipts[fin.receipts.length - 1]?.index;
  const r = fin.receipts.find((x) => x.index === index);
  const check = fin.checks[index];
  return (
    <>
      <Tabs label="B · recompute" active="r" onPick={() => {}} tabs={[{ id: "r", label: "recompute" }]} />
      <div className={cx("paneBody")}>
        {!r && <p className={cx("hint")}>Choose a receipt in the side bar.</p>}
        {r && (
          <>
            <div style={{ padding: "8px 12px" }}>
              <div className={cx("head")}>
                <b>#{r.index}</b> {r.operation} <span className="muted">{r.subject}</span>
              </div>
              <p className="small">
                {r.software} · answer <code>{r.answer_sha256.slice(0, 16)}</code>
                {r.snapshot_key && (
                  <>
                    {" "}
                    · snapshot <code>{r.snapshot_key.slice(0, 16)}</code>
                  </>
                )}
              </p>
            </div>
            <div className={cx("sideActions")}>
              <Button onClick={() => fin.verify(r.index)} disabled={!!fin.busy}>
                {fin.busy === `verify ${r.index}` ? "Running again…" : "Run it again"}
              </Button>
              <a className={cx("button", "secondary")} href={`/api/finance/receipts/${r.index}`} download={`receipt-${r.index}.json`}>
                Download
              </a>
            </div>
            {check && !check.failure && (
              <Note tone={check.matches ? "ok" : "bad"}>
                {check.matches ? "The same bytes: the answer recomputes from what the receipt holds." : "A different answer. Compare the software versions: "}
                {check.software_then !== check.software_now && ` then ${check.software_then}, now ${check.software_now}.`}
              </Note>
            )}
            {check?.failure && <Note tone="bad">{check.failure.detail ?? check.failure.reason}</Note>}
            <p className={cx("hint")}>A receipt holds every file the tool read and the request it was given. Anyone with them and the same version of dcat-ap-plus-finance gets the same digest.</p>
          </>
        )}
      </div>
    </>
  );
}

export function ReceiptSide({ fin, selection, select }) {
  return (
    <>
      <div className={cx("sidebarTitle")}>Receipts</div>
      {fin.receipts.length === 0 && <p className={cx("hint")}>None yet.</p>}
      {[...fin.receipts].reverse().map((r) => (
        <button key={r.index} className={cx("item", "two", selection?.kind === "receipt" && selection.id === r.index && "active")} onClick={() => select({ kind: "receipt", id: r.index })}>
          <span className={cx("iconL")}>#{r.index}</span>
          <span className={cx("name")}>
            {r.operation} <span className="muted small">{r.subject}</span>
          </span>
          {fin.checks[r.index] && !fin.checks[r.index].failure && <span className={cx("badge", fin.checks[r.index].matches ? "ok" : "err")}>{fin.checks[r.index].matches ? "✓" : "≠"}</span>}
        </button>
      ))}
      <p className={cx("hint")}>Held in memory by the server, so a restart clears them; the payment ledger is kept on disk.</p>
    </>
  );
}

// --- conventions ----------------------------------------------------------------------------

export function ConventionSet({ set, label }) {
  const template = "1.3fr 80px 70px 2fr";
  return (
    <>
      <Tabs label={label} active="c" onPick={() => {}} tabs={[{ id: "c", label: set ? `${set.name} ${set.entries?.length ?? 0}` : "—" }]} />
      <div className={cx("crumbs")}>{set && <>{set.file} · sha256 <code>{set.sha256.slice(0, 16)}</code></>}</div>
      <div className={cx("paneBody")}>
        {set && <p className={cx("hint")}>{set.about}</p>}
        <div className={cx("grid")} style={{ minWidth: 0 }}>
          <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
            <span>name</span>
            <span style={{ textAlign: "right" }}>value</span>
            <span>unit</span>
            <span>reason</span>
          </div>
          {(Array.isArray(set?.entries) ? set.entries : Object.entries(set?.entries ?? {}).map(([name, v]) => ({ name, ...(typeof v === "object" ? v : { value: v }) }))).map((e) => (
            <div key={e.name} className={cx("row")} style={{ gridTemplateColumns: template, alignItems: "start", padding: "3px 8px" }}>
              <code>{e.name}</code>
              <span className={cx("value")}>{typeof e.value === "object" ? JSON.stringify(e.value) : String(e.value)}</span>
              <span className="muted small">{e.unit ?? ""}</span>
              <span className="small">{e.rationale ?? e.reason ?? e.basis ?? ""}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

export function ConventionSide({ fin }) {
  return (
    <>
      <div className={cx("sidebarTitle")}>Conventions</div>
      {(fin.conventions?.sets ?? []).map((set) => (
        <div key={set.name} className={cx("item")}>
          <span className={cx("iconL")}>⚙</span>
          <span className={cx("name")}>{set.name}</span>
          <span className={cx("badge")}>{Array.isArray(set.entries) ? set.entries.length : Object.keys(set.entries ?? {}).length}</span>
        </div>
      ))}
      <p className={cx("hint")}>{fin.conventions?.declaration?.note}</p>
    </>
  );
}
