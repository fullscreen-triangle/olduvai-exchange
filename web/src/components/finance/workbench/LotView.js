/**
 * The lot: column A is what the participant entered, column B every figure the tool computed
 * from it, column C the tool's answer as JSON and the receipt that lets anyone compute it again.
 *
 * ⭐ A selection in one column marks the rows it belongs to in the others. A step marks every
 * figure that concerns it, including figures that *rest on* it — an estimated outlay or a place
 * claim — because that is the question a participant asks of a wide band: which of my entries
 * is it wide because of?
 */
import { useMemo, useState } from "react";

import { local } from "@/lib/finance/shape";

import { BandText, Button, JsonView, KIND, Note, RowGrid, Select, Status, Tabs, cx } from "./kit";

const ACTIVITIES = [
  "planted",
  "input_purchase",
  "sprayed",
  "irrigated",
  "green_up",
  "harvested",
  "stored",
  "dispatched",
  "delivered",
];

export function LotSource({ fin, selection, select, related }) {
  const [tab, setTab] = useState("steps");
  const { form, setForm } = fin;
  const set = (key) => (rows) => setForm({ ...form, [key]: rows });
  const parties = form.parties.map((p) => p.id);
  const stepIds = form.steps.map((s) => s.id);
  const mark = (row) =>
    selection?.kind === "step" && selection.id === row.id ? "primary" : related.has(row.id) ? "related" : null;

  return (
    <>
      <Tabs
        label="A · source"
        active={tab}
        onPick={setTab}
        tabs={[
          { id: "steps", label: `steps ${form.steps.length}` },
          { id: "parties", label: `parties ${form.parties.length}` },
          { id: "uses", label: `uses ${form.uses.length}` },
          { id: "sensors", label: `sensors ${form.sensors.length}` },
        ]}
      />
      <div className={cx("crumbs")}>
        lot{" "}
        <input
          style={{ width: 120, height: 18 }}
          value={form.lot}
          aria-label="lot name"
          onChange={(e) => setForm({ ...form, lot: e.target.value })}
        />{" "}
        period{" "}
        <input
          style={{ width: 80, height: 18 }}
          value={form.period}
          aria-label="period"
          onChange={(e) => setForm({ ...form, period: e.target.value })}
        />
      </div>
      <div className={cx("paneBody")}>
        {tab === "steps" && (
          <RowGrid
            rows={form.steps}
            setRows={set("steps")}
            mark={mark}
            onSelect={(row) => select({ kind: "step", id: row.id })}
            addLabel="add a step"
            blank={() => ({
              id: `step-${form.steps.length + 1}`,
              party: parties[0] ?? "",
              activity: "harvested",
              label: "",
              unit: "tonnes",
              quantityLower: "",
              quantityUpper: "",
              outlayLower: "",
              outlayUpper: "",
              basis: "supplied",
              source: "",
            })}
            columns={[
              { key: "id", label: "step", width: "90px" },
              { key: "party", label: "party", width: "90px", render: (r, i, patch) => <Select value={r.party} options={parties} onChange={(v) => patch({ party: v })} label="party" /> },
              { key: "activity", label: "activity", width: "110px", render: (r, i, patch) => <Select value={r.activity} options={ACTIVITIES} onChange={(v) => patch({ activity: v })} label="activity" /> },
              { key: "quantityLower", label: "qty ≥", width: "60px" },
              { key: "quantityUpper", label: "qty ≤", width: "60px", placeholder: "point" },
              { key: "unit", label: "unit", width: "70px", render: (r, i, patch) => <Select value={r.unit} options={["tonnes", "bags"]} onChange={(v) => patch({ unit: v })} label="unit" /> },
              { key: "outlayLower", label: "outlay ≥", width: "70px" },
              { key: "outlayUpper", label: "outlay ≤", width: "70px", placeholder: "point" },
              { key: "basis", label: "basis", width: "84px", render: (r, i, patch) => <Select value={r.basis} options={["supplied", "assumed"]} onChange={(v) => patch({ basis: v })} label="basis" /> },
              { key: "source", label: "source", width: "110px", placeholder: "invoice, ticket…" },
            ]}
          />
        )}
        {tab === "parties" && (
          <>
            <RowGrid
              rows={form.parties}
              setRows={set("parties")}
              addLabel="add a party"
              blank={() => ({ id: `party-${form.parties.length + 1}`, label: "", kind: "firm" })}
              columns={[
                { key: "id", label: "party", width: "110px" },
                { key: "label", label: "name", width: "1fr" },
                { key: "kind", label: "kind", width: "90px", render: (r, i, patch) => <Select value={r.kind} options={["firm", "person", "public"]} onChange={(v) => patch({ kind: v })} label="kind" /> },
              ]}
            />
            <p className={cx("hint")}>A person or a public body is never liable for the levy: the levy on its step is carried by the firms it drew on.</p>
          </>
        )}
        {tab === "uses" && (
          <>
            <RowGrid
              rows={form.uses}
              setRows={set("uses")}
              addLabel="add a use"
              blank={() => ({ step: stepIds[1] ?? "", uses: stepIds[0] ?? "", quantityLower: "", quantityUpper: "", basis: "supplied" })}
              columns={[
                { key: "step", label: "step", width: "1fr", render: (r, i, patch) => <Select value={r.step} options={stepIds} onChange={(v) => patch({ step: v })} label="step" /> },
                { key: "uses", label: "draws on", width: "1fr", render: (r, i, patch) => <Select value={r.uses} options={stepIds} onChange={(v) => patch({ uses: v })} label="draws on" /> },
                { key: "quantityLower", label: "qty ≥", width: "70px" },
                { key: "quantityUpper", label: "qty ≤", width: "70px", placeholder: "point" },
              ]}
            />
            <p className={cx("hint")}>How much of an earlier step&apos;s output a step drew on, in that step&apos;s unit. It decides what share of the earlier outlay the later step carries.</p>
          </>
        )}
        {tab === "sensors" && (
          <>
            <RowGrid
              rows={form.sensors}
              setRows={set("sensors")}
              addLabel="add a dependency"
              blank={() => ({ sensor: "", depends_on: "" })}
              columns={[
                { key: "sensor", label: "sensor", width: "1fr" },
                { key: "depends_on", label: "depends on", width: "1fr" },
              ]}
            />
            <Note>A dependency can only merge sources: two sensors that share a handset, an account or a clock count as one witness. Adding rows here never makes evidence stronger.</Note>
            {fin.setup?.sensors?.length > 0 && (
              <p className={cx("hint")}>
                Declared by the exchange: {fin.setup.sensors.map((d) => `${d.sensor} → ${d.depends_on}`).join(", ")}.
              </p>
            )}
          </>
        )}
      </div>
    </>
  );
}

/** Column B: every figure, grouped by what it describes. */
export function Figures({ fin, selection, select, relatedFigures }) {
  const [filter, setFilter] = useState("");
  const [kinds, setKinds] = useState(new Set(["embodied", "statement", "place", "levy"]));
  const rows = useMemo(
    () => fin.rows.filter((r) => kinds.has(r.groupKind) && `${r.group} ${r.label} ${r.text ?? ""}`.toLowerCase().includes(filter.toLowerCase())),
    [fin.rows, kinds, filter],
  );
  const groups = [];
  for (const r of rows) {
    const g = groups.find((x) => x.name === r.group);
    if (g) g.rows.push(r);
    else groups.push({ name: r.group, kind: r.groupKind, detail: r.groupDetail, rows: [r] });
  }
  const template = "1.1fr 1fr 90px";
  const regionName = (iri) =>
    !iri ? "undecided" : iri === fin.setup?.outside ? "outside every declared region" : fin.setup?.regions?.find((g) => g.iri === iri)?.label ?? local(iri, "urn:x-olduvai:region/");

  return (
    <>
      <Tabs label="B · figures" active="figures" onPick={() => {}} tabs={[{ id: "figures", label: `figures ${fin.rows.length}` }]} />
      <div className={cx("toolbar")}>
        <input placeholder="filter figures" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ flex: 1 }} aria-label="filter figures" />
      </div>
      <div className={cx("chips")}>
        {["embodied", "statement", "place", "levy"].map((k) => (
          <button
            key={k}
            className={cx("chip", kinds.has(k) && "on")}
            onClick={() => {
              const next = new Set(kinds);
              next.has(k) ? next.delete(k) : next.add(k);
              setKinds(next);
            }}
          >
            <i className={cx("dot")} style={{ background: KIND[k] }} />
            {k}
          </button>
        ))}
        <span className="muted" style={{ marginLeft: "auto", fontSize: 11 }}>
          {rows.length} shown
        </span>
      </div>
      <div className={cx("paneBody")}>
        {!fin.answer && (
          <div className={cx("welcome")} style={{ margin: "4vh 16px" }}>
            <p>Nothing assessed yet. Enter the steps of a lot in column A, then press <b>Assess</b> (Ctrl+Enter).</p>
            <p className="muted">Every figure comes back as a band with its status and the entries it rests on; none is rounded to a point.</p>
          </div>
        )}
        {fin.answer && (
          <div className={cx("grid")} style={{ minWidth: 0 }}>
            <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
              <span>figure</span>
              <span style={{ textAlign: "right" }}>value</span>
              <span style={{ textAlign: "center" }}>status</span>
            </div>
            {groups.map((g) => (
              <div key={g.name}>
                <div className={cx("groupHead")}>
                  <i className={cx("bar")} style={{ background: KIND[g.kind] }} />
                  <span className={cx("cls")}>{g.name}</span>
                  <span className="muted small">{g.detail}</span>
                </div>
                {g.rows.map((r) => (
                  <div
                    key={r.key}
                    className={cx("row", selection?.kind === "figure" && selection.id === r.key ? "primary" : relatedFigures.has(r.key) ? "related" : null)}
                    style={{ gridTemplateColumns: template, cursor: "pointer" }}
                    onClick={() => select({ kind: "figure", id: r.key })}
                    title={r.caption}
                  >
                    <span style={{ paddingLeft: 12 }}>
                      {r.label}
                      {r.restsOn.length > 0 && <span className="muted small"> · rests on {r.restsOn.length}</span>}
                    </span>
                    {r.groupKind === "place" ? <span className={cx("text")} style={{ textAlign: "right" }}>{regionName(r.region)}</span> : <BandText cell={r.value} unit={r.unit} />}
                    <Status value={r.status} title={r.reasons.join(", ")} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

/** Column C: the answer as the tool wrote it, and its receipt. */
export function LotOutput({ fin, highlight }) {
  const [tab, setTab] = useState("answer");
  const receipt = fin.answer?.receipt;
  return (
    <>
      <Tabs
        label="C · output"
        active={tab}
        onPick={setTab}
        tabs={[
          { id: "answer", label: "statements.json" },
          { id: "receipt", label: "receipt" },
          { id: "request", label: "lot.json" },
        ]}
      />
      <div className={cx("paneBody")}>
        {tab === "answer" && (fin.answer ? <JsonView value={fin.answer.result} highlight={highlight} note={`dcat-ap-plus-finance statements · snapshot ${fin.answer.result?.snapshot_key?.slice(0, 16) ?? "—"}`} /> : <p className={cx("hint")}>No answer yet.</p>)}
        {tab === "receipt" && (receipt ? <JsonView value={receipt} note="Every file the tool read, by digest; the bytes are kept on the server so the answer can be computed again (Receipts)." /> : <p className={cx("hint")}>No receipt yet.</p>)}
        {tab === "request" && <JsonView value={fin.lot.lot ?? { errors: fin.lot.errors }} highlight={highlight} note="What is sent to the server: the lot as you entered it." />}
      </div>
    </>
  );
}

export function LotSide({ fin, selection, select, rowsByStep }) {
  return (
    <>
      <div className={cx("sidebarTitle")}>Lot · {fin.form.lot}</div>
      <div className={cx("sideActions")}>
        <Button onClick={fin.assess} disabled={!!fin.busy} title="Ctrl+Enter">
          {fin.busy === "assess" ? "Assessing…" : "Assess"}
        </Button>
        <Button tone="secondary" onClick={fin.fromRecord} disabled={!fin.record?.steps?.length} title="Build the lot from the standing steps of your foreman record">
          From foreman record
        </Button>
        <Button tone="secondary" onClick={fin.example}>
          Example
        </Button>
      </div>
      <div className={cx("sectionHead")}>Parties</div>
      {fin.form.parties.map((p) => (
        <div key={p.id} className={cx("item")}>
          <span className={cx("iconL")}>{p.kind === "firm" ? "▣" : p.kind === "person" ? "◉" : "◇"}</span>
          <span className={cx("name")}>{p.label || p.id}</span>
          <span className="muted small">{p.kind}</span>
        </div>
      ))}
      <div className={cx("sectionHead")}>Steps</div>
      {fin.form.steps.map((st) => {
        const figs = rowsByStep.get(st.id) ?? [];
        const open = figs.filter((r) => r.status !== "solved").length;
        return (
          <button key={st.id} className={cx("item", selection?.kind === "step" && selection.id === st.id && "active")} onClick={() => select({ kind: "step", id: st.id })}>
            <span className={cx("iconL")}>›</span>
            <span className={cx("name")}>
              {st.id} <span className="muted small">{st.activity}</span>
            </span>
            {figs.length > 0 && <span className={cx("badge", open ? "warn" : "ok")} title={`${figs.length} figures, ${open} not solved`}>{figs.length}</span>}
          </button>
        );
      })}
      {fin.answer && (
        <>
          <div className={cx("sectionHead")}>Answer</div>
          <div className={cx("item")}>
            <span className={cx("iconL")}>#</span>
            <span className={cx("name")}>
              snapshot <code>{fin.answer.result?.snapshot_key?.slice(0, 12)}</code>
            </span>
          </div>
        </>
      )}
    </>
  );
}
