/**
 * The columns of the Machines workbench.
 *
 * | Column | Service view | Declaration view |
 * |---|---|---|
 * | A | the record: readings, work, service acts, fuel, busy seasons | the machine and its use |
 * | B | where each part stands, and whether the counts agree | the parts and their declared lives |
 * | C | the service plan, and the report as it is handed on | the declaration as the engine reads it |
 *
 * ⭐ Every standing, band and due day in column B is the engine's (`lib/phm/engine.js`). The
 * forms here only write the record. ⚠️ A row the keeper types is stored as `declared`; a form
 * that could choose `observed` would let the record confirm its own inputs, the rule the foreman
 * form states for `weighbridge`. Observed work arrives only from the Tracks page.
 */
import { useMemo, useState } from "react";

import { Button, FieldRow, JsonView, Note, Select, Tabs, cx } from "@/components/finance/workbench/kit";
import { bandText, dayText, shareText } from "@/lib/machines/report";
import { bandFrom } from "@/lib/machines/store";
import { CONDITIONS, TEMPLATE_SOURCE, kindOf } from "@/lib/machines/templates";

const MARK = {
  due: ["st-declined", "● due"],
  inspect: ["st-undecided", "◐ inspect"],
  not_due: ["st-solved", "✓ not due"],
  refused: ["st-refused", "✗ refused"],
  coherent: ["st-solved", "✓ agree"],
  incoherent: ["st-inconsistent", "≠ disagree"],
  open: ["muted", "○ one count"],
  clash: ["st-undecided", "! season"],
};

export function Standing({ value }) {
  const [tone, word] = MARK[value] ?? ["muted", value ?? "—"];
  return <span className={cx("st", tone)}>{word}</span>;
}

const BASIS_WORD = { observed: "observed", declared: "declared", assumed: "assumed" };

const figures = (row) =>
  [row.hours ? bandText(row.hours, "h") : null, row.km ? bandText(row.km, "km") : null, row.litres ? bandText(row.litres, "l") : null]
    .filter(Boolean)
    .join(" · ") || "—";

/** The lists of a life, each with what a row shows and the form that adds one. */
const LISTS = [
  { id: "readings", kind: "reading", label: "readings", title: "Readings of the dials" },
  { id: "work", kind: "work", label: "work", title: "Recorded work" },
  { id: "acts", kind: "act", label: "service", title: "Service carried out" },
  { id: "fuel", kind: "fuel", label: "fuel", title: "Fuel put in" },
  { id: "busy", kind: "busy", label: "seasons", title: "Busy seasons" },
];

function mark(selection, related, id) {
  return selection?.id === id ? "primary" : related.has(id) ? "related" : null;
}

export function RecordColumn({ machine, today, selection, related, select, update }) {
  const [tab, setTab] = useState("readings");
  const [draft, setDraft] = useState({ date: today, hours: "", km: "", litres: "", part: "", label: "", to: today });
  const [problem, setProblem] = useState(null);
  const list = LISTS.find((l) => l.id === tab);
  const kind = kindOf(machine.kind);
  const hasKm = kind?.meters.includes("km") ?? true;
  const hasHours = kind?.meters.includes("hours") ?? true;
  const rowsOf = tab === "busy" ? machine.busy : machine.life[tab] ?? [];
  // Selecting a figure in column B opens the list its first source line is in.
  const wanted = useMemo(() => [...related].map((id) => id.split(":")[0]), [related]);
  const template = tab === "busy" ? "1fr 96px 96px 20px" : tab === "acts" ? "96px 1fr 1fr 20px" : tab === "work" ? "96px 1fr 1fr 20px" : "96px 1fr 20px";

  const setList = (rows) => update(tab === "busy" ? { ...machine, busy: rows } : { ...machine, life: { ...machine.life, [tab]: rows } });

  const add = () => {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(draft.date) ? draft.date : null;
    if (!day) return setProblem("a row needs its day");
    const hours = draft.hours.trim() ? bandFrom(draft.hours) : undefined;
    const km = draft.km.trim() ? bandFrom(draft.km) : undefined;
    if (hours === null || km === null) return setProblem("a figure is one number, or a range written 38-42");
    let row;
    if (tab === "busy") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.to) || draft.to < day) return setProblem("a season ends on or after the day it begins");
      row = { label: draft.label.trim() || "Busy season", from: day, to: draft.to };
    } else if (tab === "fuel") {
      const litres = bandFrom(draft.litres);
      if (!litres) return setProblem("a fill needs its litres");
      row = { date: day, litres };
    } else {
      if (tab !== "acts" && !hours && !km) return setProblem(tab === "work" ? "a stretch of work needs its hours or its distance" : "a reading needs the figure on a dial");
      row = { date: day, ...(km ? { km } : {}), ...(hours ? { hours } : {}) };
      if (tab === "acts") {
        if (!draft.part) return setProblem("a service names the part it restored");
        row.part = draft.part;
      }
      if (tab === "work") Object.assign(row, { basis: "declared", source: "entered by the keeper" });
    }
    setProblem(null);
    setList([...rowsOf, row].sort((a, b) => (a.date ?? a.from).localeCompare(b.date ?? b.from)));
    setDraft({ ...draft, hours: "", km: "", litres: "", label: "" });
  };

  const partName = (key) => machine.model.parts.find((p) => p.key === key)?.name ?? key;

  return (
    <>
      <Tabs
        label="A · record"
        active={tab}
        onPick={setTab}
        tabs={LISTS.map((l) => ({ id: l.id, label: `${l.label} ${(l.id === "busy" ? machine.busy : machine.life[l.id] ?? []).length}`, dot: wanted.includes(l.kind) && tab !== l.id }))}
      />
      <div className={cx("paneBody")}>
        <div className={cx("grid")} style={{ minWidth: 0 }}>
          <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
            {tab === "busy" ? (
              <>
                <span>season</span>
                <span>from</span>
                <span>to</span>
              </>
            ) : (
              <>
                <span>day</span>
                {tab === "acts" && <span>part restored</span>}
                <span>{tab === "fuel" ? "litres" : tab === "acts" ? "dials then" : "figures"}</span>
                {tab === "work" && <span>known by</span>}
              </>
            )}
            <span />
          </div>
          {rowsOf.map((row, i) => {
            const id = `${list.kind}:${i}`;
            return (
              <div key={i} className={cx("row", mark(selection, related, id))} style={{ gridTemplateColumns: template, cursor: "pointer" }} onClick={() => select({ id })}>
                {tab === "busy" ? (
                  <>
                    <span>{row.label}</span>
                    <span className="muted">{dayText(row.from)}</span>
                    <span className="muted">{dayText(row.to)}</span>
                  </>
                ) : (
                  <>
                    <span className="muted">{dayText(row.date)}</span>
                    {tab === "acts" && <span>{partName(row.part)}</span>}
                    <span className={cx("value")} style={{ textAlign: "left" }}>
                      {figures(row)}
                    </span>
                    {tab === "work" && (
                      <span className={cx("text")} title={[row.source, ...(row.sensors ?? [])].filter(Boolean).join(" · ")}>
                        {BASIS_WORD[row.basis] ?? row.basis}
                        {row.source ? ` · ${row.source}` : ""}
                      </span>
                    )}
                  </>
                )}
                <button
                  className={cx("x")}
                  title="remove this row"
                  onClick={(e) => {
                    e.stopPropagation();
                    setList(rowsOf.filter((_, j) => j !== i));
                  }}
                >
                  ×
                </button>
              </div>
            );
          })}
          {rowsOf.length === 0 && <p className={cx("hint")} style={{ paddingTop: 8 }}>{EMPTY[tab]}</p>}
        </div>

        <div className={cx("sectionHead")} style={{ marginTop: 8 }}>
          {ADD[tab]}
        </div>
        {tab === "busy" && (
          <FieldRow label="season">
            <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Harvest" aria-label="name of the season" />
          </FieldRow>
        )}
        <FieldRow label={tab === "busy" ? "from" : "day"}>
          <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} aria-label="day" />
          {tab === "busy" && <input type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} aria-label="last day of the season" />}
        </FieldRow>
        {tab === "acts" && (
          <FieldRow label="part">
            <Select value={draft.part} options={[["", "choose the part restored"], ...machine.model.parts.map((p) => [p.key, `${p.name} · ${p.act.label}`])]} onChange={(v) => setDraft({ ...draft, part: v })} label="part restored" />
          </FieldRow>
        )}
        {tab === "fuel" && (
          <FieldRow label="litres">
            <input value={draft.litres} onChange={(e) => setDraft({ ...draft, litres: e.target.value })} placeholder="180" aria-label="litres" inputMode="decimal" />
          </FieldRow>
        )}
        {tab !== "fuel" && tab !== "busy" && hasHours && (
          <FieldRow label={tab === "work" ? "hours run" : "hour meter"}>
            <input value={draft.hours} onChange={(e) => setDraft({ ...draft, hours: e.target.value })} placeholder={tab === "work" ? "7 or 6-8" : "1240"} aria-label={tab === "work" ? "hours run" : "hour meter"} inputMode="decimal" />
          </FieldRow>
        )}
        {tab !== "fuel" && tab !== "busy" && hasKm && (
          <FieldRow label={tab === "work" ? "distance, km" : "odometer, km"}>
            <input value={draft.km} onChange={(e) => setDraft({ ...draft, km: e.target.value })} placeholder={tab === "work" ? "120 or 110-130" : "84200"} aria-label={tab === "work" ? "distance in km" : "odometer in km"} inputMode="decimal" />
          </FieldRow>
        )}
        {problem && <Note tone="bad">{problem}</Note>}
        <div className={cx("sideActions")}>
          <Button onClick={add}>Add</Button>
        </div>
        <p className={cx("hint")}>{HINT[tab]}</p>
      </div>
    </>
  );
}

const EMPTY = {
  readings: "No reading yet. A reading is what a dial showed on a day.",
  work: "No recorded work yet. Hand a recording over from the Tracks page, or enter a stretch here.",
  acts: "No service entered. Until one is, every part is counted from the day the machine entered service.",
  fuel: "No fuel entered. With the tank size and the fuel burnt in an hour declared, fuel is a third way of knowing how long the machine ran.",
  busy: "No season named. Name the weeks the machine cannot be spared, and a part that falls due inside them is flagged early.",
};
const ADD = { readings: "Add a reading", work: "Add a stretch of work", acts: "Add a service", fuel: "Add a fill", busy: "Name a busy season" };
const HINT = {
  readings: "A reading stands for the end of its day. One figure is taken as exact; a range is written 1238-1242.",
  work: "A stretch you type is your statement. Work read from a recording on the Tracks page is observed, and keeps the names of the sensors behind it.",
  acts: "Leave the dials empty and the count of that day is used. A service restarts the count of its part and of no other.",
  fuel: "Fuel bought is not fuel burnt: the tank held something at each end, so the engine widens the figure by one tank.",
  busy: "A part whose due window touches a season is listed with the day to service it by.",
};

export function StandingColumn({ report, rows, selection, related, select }) {
  const groups = [
    ["part", "Parts"],
    ["closure", "Do the counts agree?"],
    ["season", "Due inside a busy season"],
  ];
  const template = "92px 1fr 104px 132px";
  if (report?.refused) {
    return (
      <>
        <Tabs label="B · standing" active="s" onPick={() => {}} tabs={[{ id: "s", label: "refused" }]} />
        <div className={cx("paneBody")}>
          <Note tone="bad">{report.refused}</Note>
        </div>
      </>
    );
  }
  return (
    <>
      <Tabs label="B · standing" active="s" onPick={() => {}} tabs={[{ id: "s", label: `on ${dayText(report?.on)}` }]} />
      <div className={cx("paneBody")}>
        <div className={cx("grid")} style={{ minWidth: 0 }}>
          {groups.map(([group, title]) => {
            const list = rows.filter((r) => r.group === group);
            if (!list.length) return null;
            return (
              <div key={group}>
                {group === "part" ? (
                  <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
                    <span>{title}</span>
                    <span />
                    <span>life used</span>
                    <span>falls due</span>
                  </div>
                ) : (
                  <div className={cx("thead")} style={{ gridTemplateColumns: "1fr" }}>
                    <span>{title}</span>
                  </div>
                )}
                {list.map((row) => (
                  <div key={row.id} className={cx("row", mark(selection, related, row.id))} style={{ gridTemplateColumns: group === "part" ? template : "92px 1fr", cursor: "pointer", alignItems: "start", padding: "3px 8px" }} onClick={() => select({ id: row.id })}>
                    <Standing value={row.status} />
                    {group === "part" ? (
                      <>
                        <span>
                          {row.label}
                          <span className="muted small"> · {row.act} · {BASIS_WORD[row.basis]}</span>
                          {row.due.refusal && <div className="muted small" style={{ whiteSpace: "normal" }}>{row.due.refusal}</div>}
                        </span>
                        <span className={cx("value")}>{row.due.refusal ? "—" : shareText(row.used)}</span>
                        <span className="muted small" style={{ whiteSpace: "normal" }}>{dueText(row.due)}</span>
                      </>
                    ) : (
                      <span style={{ whiteSpace: "normal" }}>
                        {group === "closure" && <b>{row.label}: </b>}
                        {row.text}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <Note>
          A part is <b>due</b> only when every value in its band says so, and <b>not due</b> only when none does. <b>Inspect</b> means the figures do not decide it: look at the part.
        </Note>
      </div>
    </>
  );
}

function dueText(due) {
  if (due.refusal) return "";
  const at = [due.due_hours ? `at ${bandText(due.due_hours, "h")}` : null, due.due_km ? `at ${bandText(due.due_km, "km")}` : null].filter(Boolean).join(", ");
  const when = due.due_from ? (due.due_from === due.due_until ? dayText(due.due_from) : `${dayText(due.due_from)} to ${dayText(due.due_until)}`) : null;
  return [at, when].filter(Boolean).join(" · ") || "no rate known";
}

/** The service plan in words: what to do now, what to look at, and what comes next. */
export function planLines(report, rows) {
  if (!report || report.refused) return [];
  const parts = rows.filter((r) => r.group === "part");
  const by = new Map(report.clashes.map((c) => [c.part, c.service_by]));
  const lines = [`Service plan for ${report.machine.label}, on ${dayText(report.on)}`, ""];
  const section = (title, list, say) => {
    if (!list.length) return;
    lines.push(title);
    for (const r of list) lines.push(`  ${r.due.act}: ${r.label}${say(r)}`);
    lines.push("");
  };
  section("Do now", parts.filter((r) => r.status === "due"), (r) => ` (${shareText(r.used)} of its life used)`);
  section("Look at the part", parts.filter((r) => r.status === "inspect"), (r) => ` (${shareText(r.used)} used: the figures do not decide it)`);
  const ahead = parts.filter((r) => r.status === "not_due").sort((a, b) => (a.due.due_from ?? "9999").localeCompare(b.due.due_from ?? "9999"));
  section("Coming", ahead, (r) => {
    const when = r.due.due_from ? `, between ${dayText(r.due.due_from)} and ${dayText(r.due.due_until)}` : ", no due day known";
    return `${when}${by.has(r.due.key) ? `; before ${dayText(by.get(r.due.key))}, ahead of the busy season` : ""}`;
  });
  section("No figure", parts.filter((r) => r.status === "refused"), (r) => `: ${r.due.refusal}`);
  const open = rows.filter((r) => r.group === "closure" && r.status === "incoherent");
  if (open.length) {
    lines.push("The counts disagree");
    for (const r of open) for (const s of r.closure.sentences) lines.push(`  ${s}`);
    lines.push("");
  }
  if (parts.some((r) => r.basis === "assumed")) lines.push(`⚠ Some lives are ${TEMPLATE_SOURCE}. Type the figures from the operator's manual in the declaration.`);
  return lines;
}

export function OutputColumn({ report, rows, selection, onWitness, onSave, witnessNote }) {
  const [tab, setTab] = useState("plan");
  const plan = useMemo(() => planLines(report, rows), [report, rows]);
  const key = selection?.id?.startsWith("part:") ? `"key": "${selection.id.slice(5)}"` : null;
  return (
    <>
      <Tabs
        label="C · output"
        active={tab}
        onPick={setTab}
        tabs={[
          { id: "plan", label: "service plan" },
          { id: "report", label: "report.json" },
        ]}
      />
      <div className={cx("paneBody")}>
        <div className={cx("sideActions")}>
          <Button tone="secondary" onClick={onSave} disabled={!report || !!report.refused}>
            Save the report
          </Button>
          <Button tone="secondary" onClick={onWitness} disabled={!report || !!report.refused}>
            Check a claim against it
          </Button>
        </div>
        {witnessNote && <Note tone="bad">{witnessNote}</Note>}
        {tab === "plan" ? (
          <div style={{ padding: "4px 12px 24px", whiteSpace: "pre-wrap", fontSize: 12.5, lineHeight: "19px" }}>{plan.join("\n") || "No machine is stood yet."}</div>
        ) : (
          <JsonView value={report ?? {}} note="What is saved, and what the Witness page reads." highlight={key ? (line) => line.includes(key) : null} />
        )}
      </div>
    </>
  );
}

/* ── The declaration view ─────────────────────────────────────────────────────────────────── */

const pair = (band) => (band ? (band.lo === band.hi ? String(band.lo) : `${band.lo}-${band.hi}`) : "");

/** A text input that holds what is typed and commits a band (or its absence) when it is left. */
function BandInput({ band, onCommit, label, placeholder, optional = true }) {
  const [text, setText] = useState(null);
  const shown = text ?? pair(band);
  const bad = text != null && text.trim() !== "" && !bandFrom(text);
  return (
    <input
      value={shown}
      placeholder={placeholder}
      aria-label={label}
      inputMode="decimal"
      style={bad ? { outline: "1px solid var(--bad)" } : undefined}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text == null) return;
        const b = text.trim() === "" ? null : bandFrom(text);
        if (b || (optional && text.trim() === "")) onCommit(b);
        setText(null);
      }}
    />
  );
}

export function MachineColumn({ machine, update }) {
  const kind = kindOf(machine.kind);
  const usage = machine.life.usage;
  const stated = (band) => ({ band, basis: "declared", source: "the keeper's estimate" });
  const setUsage = (patch) => update({ ...machine, life: { ...machine.life, usage: { ...usage, ...patch } } });
  const setAttribute = (key, band) => {
    const attributes = { ...machine.model.attributes };
    if (band) attributes[key] = { band, basis: "declared", source: "the keeper, from the machine's plate or manual" };
    else delete attributes[key];
    update({ ...machine, model: { ...machine.model, attributes } });
  };
  const setShare = (key, band) => {
    const conditions = { ...usage.conditions };
    if (band && band.hi <= 100) conditions[key] = stated({ lo: band.lo / 100, hi: band.hi / 100 });
    else delete conditions[key];
    setUsage({ conditions });
  };
  const percent = (s) => (s ? { lo: Math.round(s.band.lo * 100), hi: Math.round(s.band.hi * 100) } : null);
  const used = new Set(machine.model.parts.flatMap((p) => p.factors.map((f) => f.condition)));
  return (
    <>
      <Tabs label="A · machine" active="m" onPick={() => {}} tabs={[{ id: "m", label: kind?.label ?? machine.kind }]} />
      <div className={cx("paneBody")}>
        <FieldRow label="name">
          <input value={machine.label} onChange={(e) => update({ ...machine, label: e.target.value, model: { ...machine.model, name: e.target.value } })} aria-label="name of the machine" />
        </FieldRow>
        <FieldRow label="make, model">
          <input value={machine.model.make} onChange={(e) => update({ ...machine, model: { ...machine.model, make: e.target.value } })} placeholder="as on the plate" aria-label="make and model" />
        </FieldRow>
        <FieldRow label="in service">
          <input type="date" value={machine.life.in_service} onChange={(e) => /^\d{4}-\d{2}-\d{2}$/.test(e.target.value) && update({ ...machine, life: { ...machine.life, in_service: e.target.value } })} aria-label="day it entered service" />
        </FieldRow>
        <div className={cx("sectionHead")}>A year of work, as you estimate it</div>
        {kind?.meters.includes("hours") && (
          <FieldRow label="hours run">
            <BandInput band={usage.annual_hours?.band} placeholder="600-900" label="hours run in a year" optional={kind.meters.includes("km")} onCommit={(b) => setUsage(b && b.lo > 0 ? { annual_hours: stated(b) } : { annual_hours: undefined })} />
          </FieldRow>
        )}
        {kind?.meters.includes("km") && (
          <FieldRow label="distance, km">
            <BandInput band={usage.annual_km.band} placeholder="20000-30000" label="distance in a year, km" optional={false} onCommit={(b) => b && b.lo > 0 && setUsage({ annual_km: stated(b) })} />
          </FieldRow>
        )}
        <p className={cx("hint")}>Used for the day a part falls due, and only until two readings a month apart, or a month of recorded work, give a rate of their own.</p>
        <div className={cx("sectionHead")}>Share of the work, in percent</div>
        {CONDITIONS.filter((c) => used.has(c.key)).map((c) => (
          <FieldRow key={c.key} label={c.label.toLowerCase()}>
            <BandInput band={percent(usage.conditions[c.key])} placeholder="not stated" label={`share of work ${c.label.toLowerCase()}, in percent`} onCommit={(b) => setShare(c.key, b)} />
          </FieldRow>
        ))}
        <p className={cx("hint")}>A share you leave empty is unknown, anywhere from never to always. The parts it bears on get a wider band, and more of them read inspect.</p>
        <div className={cx("sectionHead")}>For the fuel check</div>
        <FieldRow label="tank, litres">
          <BandInput band={machine.model.attributes.tank_l?.band} placeholder="not declared" label="tank size in litres" onCommit={(b) => setAttribute("tank_l", b)} />
        </FieldRow>
        <FieldRow label="litres an hour">
          <BandInput band={machine.model.attributes.fuel_l_per_hour?.band} placeholder="8-12" label="fuel burnt in an hour of work, litres" onCommit={(b) => setAttribute("fuel_l_per_hour", b && b.lo > 0 ? b : null)} />
        </FieldRow>
        <p className={cx("hint")}>With both declared, fuel bought between two hour-meter readings says how long the machine can have run.</p>
      </div>
    </>
  );
}

export function PartsColumn({ machine, update, selection, select }) {
  const template = "1fr 82px 92px 70px 74px";
  const setPart = (key, patch) =>
    update({
      ...machine,
      model: { ...machine.model, parts: machine.model.parts.map((p) => (p.key === key ? clean({ ...p, ...patch, basis: "declared" }) : p)) },
    });
  return (
    <>
      <Tabs label="B · parts" active="p" onPick={() => {}} tabs={[{ id: "p", label: `parts ${machine.model.parts.length}` }]} />
      <div className={cx("paneBody")}>
        <div className={cx("grid")} style={{ minWidth: 0 }}>
          <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
            <span>part</span>
            <span>hours</span>
            <span>km</span>
            <span>months</span>
            <span>known by</span>
          </div>
          {machine.model.parts.map((p) => (
            <div key={p.key} className={cx("row", selection?.id === `part:${p.key}` && "primary")} style={{ gridTemplateColumns: template }} onClick={() => select({ id: `part:${p.key}` })}>
              <span title={p.act.label}>{p.name}</span>
              <BandInput band={p.life_hours} label={`life of ${p.name} in hours`} onCommit={(b) => setPart(p.key, { life_hours: b && b.lo > 0 ? b : undefined })} />
              <BandInput band={p.life_km} label={`life of ${p.name} in km`} onCommit={(b) => setPart(p.key, { life_km: b && b.lo > 0 ? b : undefined })} />
              <BandInput band={p.life_months} label={`life of ${p.name} in months`} onCommit={(b) => setPart(p.key, { life_months: b && b.lo > 0 ? b : undefined })} />
              <span className={p.basis === "assumed" ? cx("st", "st-undecided") : "muted small"}>{BASIS_WORD[p.basis]}</span>
            </div>
          ))}
        </div>
        <Note>
          A life marked <b>assumed</b> is a {TEMPLATE_SOURCE}. Type the figure from the operator&apos;s manual, as one number or a range, and that part becomes <b>declared</b>.
        </Note>
      </div>
    </>
  );
}

/** A part without the keys whose value was cleared, so the engine reads "no life in that count". */
function clean(part) {
  const out = { ...part };
  for (const key of ["life_hours", "life_km", "life_months"]) if (out[key] === undefined) delete out[key];
  return out;
}

export function DeclarationColumn({ machine, selection }) {
  const key = selection?.id?.startsWith("part:") ? `"key": "${selection.id.slice(5)}"` : null;
  return (
    <>
      <Tabs label="C · declaration" active="d" onPick={() => {}} tabs={[{ id: "d", label: "declaration.json" }]} />
      <div className={cx("paneBody")}>
        <JsonView value={machine.model} note="The machine as the engine reads it." highlight={key ? (line) => line.includes(key) : null} />
      </div>
    </>
  );
}
