/**
 * The Machines workbench: the machines a participant keeps, and what each needs now.
 *
 * | Part | Holds |
 * |---|---|
 * | title bar | the command centre (Ctrl+P), the day the fleet is stood on, the theme |
 * | activity bar | the views: service, declaration |
 * | side bar (Ctrl+B) | the fleet, a new machine, the fleet file |
 * | columns A · B · C | the record · where each part stands · the plan and the report |
 * | panel (Ctrl+J) | how the selected figure was reached, the problems, the seasons |
 * | status bar | the engine, the fleet's tally, where the fleet is kept |
 *
 * ⭐ One selection for the whole workbench, as in the finance workbench this is laid out after.
 * Choosing a part marks the readings, the work and the service it rests on; choosing a line of
 * the record marks every figure that rests on it. The address keeps the machine, the view and
 * the selection, so a link reopens them.
 *
 * ⭐ Why the exchange has this rail. Every other rail describes what is around the work: the
 * ground, the sky, the road, the money, the season's record. None of them holds the machine
 * that does the work. `notes/53` gives the argument; the short form is that a recorded journey
 * is also observed wear, and a tractor that stops in the second week of harvest costs more than
 * the service it missed.
 *
 * Every standing is the vendored engine's (`lib/phm/engine.js`). Nothing here computes one, and
 * nothing leaves the tab: the fleet is kept in this browser and in a file the keeper saves.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button, FieldRow, Note, Select, cx, s } from "@/components/finance/workbench/kit";
import useToWitness from "@/components/witness/useToWitness";
import { clearInbox, readInbox } from "@/lib/machines/handoff";
import { bandText, buildReport, dayText, lineage, rows as rowsOf, tally } from "@/lib/machines/report";
import { bandFrom, emptyFleet, newMachine, parseFleet, readFleet, withMachine, withWork, withoutMachine, writeFleet } from "@/lib/machines/store";
import { KINDS, kindOf } from "@/lib/machines/templates";
import { stretchesFromContainer } from "@/lib/machines/work";
import { ENGINE_BUILD, load } from "@/lib/phm/engine";

import { DeclarationColumn, MachineColumn, OutputColumn, PartsColumn, RecordColumn, Standing, StandingColumn } from "./MachineViews";

const VIEWS = [
  { id: "service", icon: "⚒", label: "Service: what each part needs" },
  { id: "declaration", icon: "⚙", label: "Declaration: the machine and its parts" },
];

/** Today in the browser's own calendar, `YYYY-MM-DD`. The keeper's day, not UTC's. */
function localDay() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const slug = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "machine";

export default function MachinesWorkbench() {
  const [engine, setEngine] = useState(null);
  const [engineError, setEngineError] = useState(null);
  const [fleet, setFleet] = useState(emptyFleet);
  const [loaded, setLoaded] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [note, setNote] = useState(null);
  const [machineId, setMachineId] = useState(null);
  const [view, setView] = useState("service");
  const [selection, setSelection] = useState(null);
  const [today, setToday] = useState("");
  const [sidebar, setSidebar] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  const [panelTab, setPanelTab] = useState("lineage");
  const [panelHeight, setPanelHeight] = useState(200);
  const [theme, setTheme] = useState("dark");
  const [palette, setPalette] = useState(false);
  const [inbox, setInbox] = useState(null);
  const fileInput = useRef(null);
  const witness = useToWitness("Machines");

  // On arrival: the engine, the kept fleet, the day, the address bar, and anything Tracks left.
  useEffect(() => {
    load().then(setEngine, (e) => setEngineError(String(e?.message ?? e)));
    const kept = readFleet(window.localStorage);
    setFleet(kept.fleet);
    setNote(kept.note);
    setToday(localDay());
    // The reader's own choice if they made one; otherwise their system's, as the rest of the
    // exchange follows it (`styles/globals.css`).
    const t = window.localStorage.getItem("olduvai:machines:theme") ?? (window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark");
    if (t === "light" || t === "dark") setTheme(t);
    if (window.matchMedia?.("(max-width: 900px)").matches) setPanelOpen(false);
    const handed = readInbox(window.sessionStorage);
    if (handed) setInbox(readRecording(handed.name, handed.text));
    setLoaded(true);
  }, []);

  // ⭐ The machine, the view and the selection are kept in the address's **fragment**, not its
  // query. `pages/_app.js` keys a page on `router.asPath`, so a page whose query changes is
  // unmounted and mounted again: every selection would reload the workbench and drop what was
  // typed, and a query written on arrival can chase its own remount. The router does not see a
  // fragment written with `history.replaceState`, so the page stays mounted, and a link still
  // reopens the same figure.
  useEffect(() => {
    if (!loaded) return;
    const q = new URLSearchParams(window.location.hash.slice(1));
    if (VIEWS.some((v) => v.id === q.get("view"))) setView(q.get("view"));
    const wanted = q.get("machine");
    if (wanted && fleet.machines.some((m) => m.id === wanted)) setMachineId(wanted);
    else if (fleet.machines[0]) setMachineId(fleet.machines[0].id);
    if (q.get("sel")) setSelection({ id: q.get("sel") });
    setArrived(true);
    // Only on arrival; afterwards the state writes the address, not the reverse.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  useEffect(() => {
    // Not before the address has been read: the first write would otherwise erase it.
    if (!arrived) return;
    const q = new URLSearchParams({ view });
    if (machineId) q.set("machine", machineId);
    if (selection) q.set("sel", selection.id);
    const next = `${window.location.pathname}${window.location.search}#${q}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, "", next);
    }
  }, [view, machineId, selection, arrived]);

  const keep = useCallback((next) => {
    setFleet(next);
    setNote(writeFleet(window.localStorage, next));
  }, []);

  const machine = fleet.machines.find((m) => m.id === machineId) ?? null;
  const update = useCallback((m) => keep(withMachine(fleet, m)), [fleet, keep]);

  const report = useMemo(() => {
    if (!engine || !machine || !today) return null;
    try {
      return buildReport(engine, machine, today);
    } catch (e) {
      return { refused: `engine: ${String(e?.message ?? e)}; needs the page reloaded` };
    }
  }, [engine, machine, today]);
  const rows = useMemo(() => rowsOf(report), [report]);

  // Every machine's tally, for the side bar. A fleet is tens of machines and the engine answers
  // in under a millisecond, so this is recomputed with the fleet and not kept.
  const tallies = useMemo(() => {
    const out = new Map();
    if (!engine || !today) return out;
    for (const m of fleet.machines) {
      try {
        out.set(m.id, tally(buildReport(engine, m, today)));
      } catch {
        out.set(m.id, null);
      }
    }
    return out;
  }, [engine, fleet, today]);

  // What the selection touches in the other columns.
  const related = useMemo(() => {
    const out = new Set();
    if (!selection) return out;
    const row = rows.find((r) => r.id === selection.id);
    if (row) for (const id of row.concerns) out.add(id);
    else for (const r of rows) if (r.concerns.includes(selection.id)) out.add(r.id);
    return out;
  }, [selection, rows]);

  const select = useCallback((sel) => {
    setSelection(sel);
    if (window.matchMedia?.("(max-width: 900px)").matches) return;
    setPanelOpen(true);
    setPanelTab("lineage");
  }, []);

  const problems = useMemo(() => {
    const out = [];
    if (engineError) out.push({ severity: "error", message: `The machine engine did not load: ${engineError}`, source: "engine" });
    if (note) out.push({ severity: "warning", message: note, source: "storage" });
    if (report?.refused) out.push({ severity: "error", message: report.refused, source: "engine" });
    if (report && !report.refused) {
      for (const p of report.problems) out.push({ severity: "error", message: p, source: "record" });
      for (const r of rows) {
        if (r.group === "closure") for (const sentence of r.closure.sentences) out.push({ severity: "warning", message: sentence, source: "counts", id: r.id });
        if (r.group === "closure") for (const leg of r.closure.legs) if (leg.refusal) out.push({ severity: "warning", message: leg.refusal, source: "counts", id: r.id });
        if (r.group === "part" && r.due.refusal) out.push({ severity: "warning", message: r.due.refusal, source: "parts", id: r.id });
      }
    }
    return out;
  }, [engineError, note, report, rows]);

  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "p") {
        e.preventDefault();
        setPalette(true);
      } else if (mod && key === "b") {
        e.preventDefault();
        setSidebar((x) => !x);
      } else if (mod && key === "j") {
        e.preventDefault();
        setPanelOpen((x) => !x);
      } else if (e.key === "Escape") {
        if (palette) setPalette(false);
        else setSelection(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [palette]);

  const items = useMemo(
    () => [
      ...VIEWS.map((v) => ({ kind: "view", id: v.id, label: v.label })),
      ...fleet.machines.map((m) => ({ kind: "machine", id: m.id, label: `${m.label} · ${kindOf(m.kind)?.label ?? m.kind}` })),
      ...rows.map((r) => ({ kind: r.group, id: r.id, label: `${r.label} · ${r.status.replace("_", " ")}` })),
    ],
    [fleet, rows],
  );
  const choose = (item) => {
    setPalette(false);
    if (item.kind === "view") return setView(item.id);
    if (item.kind === "machine") return (setMachineId(item.id), setSelection(null));
    setView("service");
    select({ id: item.id });
  };

  const startDrag = (e) => {
    const y0 = e.clientY;
    const h0 = panelHeight;
    const move = (ev) => setPanelHeight(Math.max(90, Math.min(window.innerHeight - 200, h0 - (ev.clientY - y0))));
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const openFile = async (file) => {
    const text = await file.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      return setNote(`${file.name}: not JSON, so neither a fleet nor a recording.`);
    }
    if (json?.format) {
      const parsed = parseFleet(text);
      if (!parsed.ok) return setNote(`${file.name}: ${parsed.reason}.`);
      keep(parsed.fleet);
      setMachineId(parsed.fleet.machines[0]?.id ?? null);
      return setSelection(null);
    }
    setInbox(readRecording(file.name, text));
  };

  const countInbox = (id) => {
    const target = fleet.machines.find((m) => m.id === id);
    if (!target || !inbox?.stretches.length) return;
    const { machine: next, added, replaced } = withWork(target, inbox.stretches.map((x) => x.work));
    keep(withMachine(fleet, next));
    setMachineId(id);
    setView("service");
    setSelection(null);
    clearInbox(window.sessionStorage);
    setInbox({ ...inbox, stretches: [], done: `${added} stretch${added === 1 ? "" : "es"} added to ${target.label}${replaced ? `, ${replaced} already there and replaced` : ""}.` });
  };

  const t = report && !report.refused ? tally(report) : null;
  const selectedRow = rows.find((r) => r.id === selection?.id) ?? null;

  return (
    <div className={s.wb} data-theme={theme}>
      <div className={cx("titlebar")}>
        <span className={cx("logo")}>◆</span>
        <span>Olduvai · machines</span>
        <button className={cx("commandCenter")} onClick={() => setPalette(true)}>
          ⌕ Go to a machine, a part or a view (Ctrl+P)
        </button>
        <input type="date" value={today} onChange={(e) => /^\d{4}-\d{2}-\d{2}$/.test(e.target.value) && setToday(e.target.value)} aria-label="the day the fleet is stood on" title="the day the fleet is stood on" style={{ height: 22, fontSize: 12 }} />
        <button
          className={cx("titleButton")}
          onClick={() => {
            const next = theme === "dark" ? "light" : "dark";
            setTheme(next);
            window.localStorage.setItem("olduvai:machines:theme", next);
          }}
          title="switch between dark and light"
        >
          {theme === "dark" ? "☀" : "☾"}
        </button>
      </div>

      <div className={cx("main")}>
        <nav className={cx("activitybar")} aria-label="views">
          {VIEWS.map((v) => (
            <button key={v.id} className={cx(view === v.id && "on")} title={v.label} aria-label={v.label} onClick={() => (view === v.id ? setSidebar((x) => !x) : setView(v.id))}>
              {v.icon}
              <span className={cx("activityLabel")}>{v.label.split(":")[0]}</span>
            </button>
          ))}
        </nav>

        {sidebar && (
          <aside className={cx("sidebar")}>
            <FleetSide
              fleet={fleet}
              tallies={tallies}
              machineId={machineId}
              today={today}
              pick={(id) => (setMachineId(id), setSelection(null))}
              add={(m) => (keep(withMachine(fleet, m)), setMachineId(m.id), setSelection(null), setView("service"))}
              remove={(id) => {
                const next = withoutMachine(fleet, id);
                keep(next);
                setMachineId(next.machines[0]?.id ?? null);
                setSelection(null);
              }}
              save={() => download("fleet.json", JSON.stringify(fleet, null, 2))}
              open={() => fileInput.current?.click()}
            />
            <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => (e.target.files?.[0] && openFile(e.target.files[0]), (e.target.value = ""))} />
          </aside>
        )}

        <div className={cx("workbench")}>
          {inbox && <Inbox inbox={inbox} fleet={fleet} machineId={machineId} count={countInbox} forget={() => (clearInbox(window.sessionStorage), setInbox(null))} />}
          {!machine ? (
            <div className={cx("welcome")}>
              <h1>No machine yet</h1>
              <p>Add the tractor, the lorry or the pump you keep, in the side bar. Enter what its dial shows, and hand its recorded journeys over from the Tracks page: each part is then counted from the work the machine has done, and the page says what is due, what to look at, and what comes next.</p>
              <p className="muted">The fleet is kept in this browser and in a file you save. No route sees it.</p>
              {engineError && <Note tone="bad">The machine engine did not load: {engineError}</Note>}
            </div>
          ) : (
            <div className={cx("editors")}>
              {view === "service" ? (
                <>
                  <section className={cx("pane", "wide")}>
                    <RecordColumn key={machine.id} machine={machine} today={today} selection={selection} related={related} select={select} update={update} />
                  </section>
                  <section className={cx("pane", "wide")}>
                    <StandingColumn report={report} rows={rows} selection={selection} related={related} select={select} />
                  </section>
                  <section className={cx("pane")}>
                    <OutputColumn
                      report={report}
                      rows={rows}
                      selection={selection}
                      witnessNote={witness.note}
                      onSave={() => download(`${slug(machine.label)}.machine.json`, JSON.stringify(report, null, 2))}
                      onWitness={() => witness.send([{ name: `${slug(machine.label)}.machine.json`, json: report }])}
                    />
                  </section>
                </>
              ) : (
                <>
                  <section className={cx("pane")}>
                    <MachineColumn key={machine.id} machine={machine} update={update} />
                  </section>
                  <section className={cx("pane", "wide")}>
                    <PartsColumn key={machine.id} machine={machine} update={update} selection={selection} select={select} />
                  </section>
                  <section className={cx("pane")}>
                    <DeclarationColumn machine={machine} selection={selection} />
                  </section>
                </>
              )}
            </div>
          )}
          {panelOpen && (
            <>
              <div className={cx("hsplitter")} onMouseDown={startDrag} role="separator" aria-orientation="horizontal" />
              <div style={{ height: panelHeight, flex: "none" }}>
                <div className={cx("panel")} style={{ height: "100%" }}>
                  <div className={cx("panelTabs")}>
                    {[
                      ["lineage", null],
                      ["problems", <span key="b" className={cx("badge", problems.some((p) => p.severity === "error") ? "err" : problems.length ? "warn" : null)}>{problems.length}</span>],
                      ["seasons", <span key="c" className={cx("badge", t?.clashes ? "warn" : null)}>{t?.clashes ?? 0}</span>],
                    ].map(([id, badge]) => (
                      <button key={id} className={cx(panelTab === id && "on")} onClick={() => setPanelTab(id)}>
                        {id}
                        {badge}
                      </button>
                    ))}
                    <span className={cx("spacer")} />
                    <button onClick={() => setPanelOpen(false)} title="close the panel (Ctrl+J)">
                      ×
                    </button>
                  </div>
                  <div className={cx("panelBody")}>
                    {panelTab === "lineage" && <Lineage report={report} row={selectedRow} selection={selection} machine={machine} rows={rows} select={select} />}
                    {panelTab === "problems" && (
                      <div>
                        {problems.length === 0 && <p className={cx("empty")}>Nothing stops or qualifies the answers shown.</p>}
                        {problems.map((p, i) => (
                          <div key={i} className={cx("problem", p.severity)} style={{ cursor: p.id ? "pointer" : "default" }} onClick={() => p.id && select({ id: p.id })}>
                            <span className={cx("sev")}>{p.severity === "error" ? "⊗" : "⚠"}</span>
                            <span>{p.message}</span>
                            <span className="muted"> · {p.source}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {panelTab === "seasons" && (
                      <div>
                        {!(report?.clashes?.length > 0) && <p className={cx("empty")}>{machine?.busy?.length ? "No part falls due inside a season you named." : "No busy season is named. Name one under A · record, seasons."}</p>}
                        {(report?.clashes ?? []).map((c, i) => (
                          <div key={i} className={cx("problem", "warning")} style={{ cursor: "pointer" }} onClick={() => select({ id: `part:${c.part}` })}>
                            <span className={cx("sev")}>⚠</span>
                            <span>{c.sentence}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <footer className={cx("statusbar")}>
        <span title={`${ENGINE_BUILD.repository} at ${ENGINE_BUILD.commit.slice(0, 12)}`}>{engine ? `philharmonic ${engine.describe().version}` : engineError ? "engine not loaded" : "loading the engine…"}</span>
        <span>
          {fleet.machines.length} machine{fleet.machines.length === 1 ? "" : "s"}
        </span>
        {t && (
          <button onClick={() => (setPanelOpen(true), setPanelTab("problems"))} className={t.due ? cx("bad") : t.inspect ? cx("warn") : null}>
            ● {t.due} due · ◐ {t.inspect} inspect · ✓ {t.not_due} not due{t.refused ? ` · ✗ ${t.refused} refused` : ""}
          </button>
        )}
        {t?.incoherent > 0 && <span className={cx("warn")}>≠ {t.incoherent} stretch{t.incoherent === 1 ? "" : "es"} where the counts disagree</span>}
        <span className={note ? cx("warn") : null} title={note ?? "localStorage in this browser; save the fleet to a file to keep a second copy"}>
          {note ? "not kept" : "kept in this browser"}
        </span>
        <span className={cx("spacer")} />
        {selection && <span>{selection.id}</span>}
      </footer>

      {palette && <Palette items={items} onChoose={choose} onClose={() => setPalette(false)} />}
    </div>
  );
}

/** A container's text read into stretches, with the sentences for what it could not give. */
function readRecording(name, text) {
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { name, stretches: [], refused: [`${name}: not JSON (${e.message})`] };
  }
  return { name, ...stretchesFromContainer(json, { name }) };
}

function Inbox({ inbox, fleet, machineId, count, forget }) {
  const [target, setTarget] = useState(machineId ?? fleet.machines[0]?.id ?? "");
  useEffect(() => {
    if (!target && fleet.machines[0]) setTarget(fleet.machines[0].id);
  }, [fleet, target]);
  return (
    <div style={{ borderBottom: "1px solid var(--border)", padding: "6px 0", flex: "none" }}>
      <div className={cx("sectionHead")}>A recording from {inbox.name}</div>
      {inbox.stretches.map((x, i) => (
        <div key={i} className={cx("fact")} style={{ padding: "0 12px" }}>
          {dayText(x.work.date)}: <code>{[x.work.hours ? bandText(x.work.hours, "h") : null, x.work.km ? bandText(x.work.km, "km") : null].filter(Boolean).join(" · ")}</code>
          <span className="muted small"> · {x.work.sensors.join(", ") || "no sensor named"}</span>
          {x.says.map((line) => (
            <div key={line} className="muted small">
              {line}
            </div>
          ))}
        </div>
      ))}
      {inbox.refused?.map((line) => (
        <Note key={line} tone="bad">
          {line}
        </Note>
      ))}
      {inbox.done && <Note tone="ok">{inbox.done}</Note>}
      {inbox.stretches.length > 0 && (
        <>
          <p className={cx("hint")}>Hours run from the time in windows that are certainly movement up to the whole recording. Distance runs from what two sensor sets corroborated up to everything carried. The coordinates are not kept.</p>
          <div className={cx("sideActions")}>
            {fleet.machines.length > 0 ? (
              <>
                <Select value={target} options={fleet.machines.map((m) => [m.id, m.label])} onChange={setTarget} label="the machine that did this work" />
                <Button onClick={() => count(target)}>Count as this machine&apos;s work</Button>
              </>
            ) : (
              <span className="muted">Add the machine that did this work, in the side bar, then count it.</span>
            )}
            <Button tone="secondary" onClick={forget}>
              Forget it
            </Button>
          </div>
        </>
      )}
      {inbox.stretches.length === 0 && (
        <div className={cx("sideActions")}>
          <Button tone="secondary" onClick={forget}>
            Close
          </Button>
        </div>
      )}
    </div>
  );
}

function FleetSide({ fleet, tallies, machineId, today, pick, add, remove, save, open }) {
  const [draft, setDraft] = useState({ kind: "tractor", label: "", day: "", yearly: "" });
  const [problem, setProblem] = useState(null);
  const kind = kindOf(draft.kind);
  const byKm = kind.meters.includes("km");
  const submit = () => {
    const label = draft.label.trim();
    if (!label) return setProblem("a machine needs a name you will know it by");
    const band = bandFrom(draft.yearly);
    try {
      const m = newMachine({
        id: `m-${Date.now().toString(36)}`,
        kind: draft.kind,
        label,
        day: draft.day || today,
        yearly: band ? { [byKm ? "km" : "hours"]: [band.lo, band.hi] } : {},
      });
      setProblem(null);
      setDraft({ ...draft, label: "", yearly: "" });
      add(m);
    } catch (e) {
      setProblem(e.message);
    }
  };
  return (
    <>
      <div className={cx("sidebarTitle")}>Fleet</div>
      {fleet.machines.length === 0 && <p className={cx("hint")}>No machine yet.</p>}
      {fleet.machines.map((m) => {
        const t = tallies.get(m.id);
        return (
          <button key={m.id} className={cx("item", m.id === machineId && "active")} onClick={() => pick(m.id)} title={kindOf(m.kind)?.label}>
            <span className={cx("iconL")}>{ICON[m.kind] ?? "▣"}</span>
            <span className={cx("name")}>{m.label}</span>
            {t?.due > 0 && <span className={cx("badge", "err")} title="parts due">{t.due}</span>}
            {t && !t.due && t.inspect > 0 && <span className={cx("badge", "warn")} title="parts to inspect">{t.inspect}</span>}
            {t && !t.due && !t.inspect && <span className={cx("badge")} title="nothing due">✓</span>}
          </button>
        );
      })}
      <div className={cx("sectionHead")}>Add a machine</div>
      <FieldRow label="kind">
        <Select value={draft.kind} options={KINDS.map((k) => [k.id, k.label])} onChange={(v) => setDraft({ ...draft, kind: v })} label="kind of machine" />
      </FieldRow>
      <FieldRow label="name">
        <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Blue tractor" aria-label="name of the machine" />
      </FieldRow>
      <FieldRow label="in service">
        <input type="date" value={draft.day || today} onChange={(e) => setDraft({ ...draft, day: e.target.value })} aria-label="day it entered service" />
      </FieldRow>
      <FieldRow label={byKm ? "km a year" : "hours a year"}>
        <input value={draft.yearly} onChange={(e) => setDraft({ ...draft, yearly: e.target.value })} placeholder={byKm ? "20000-30000" : "600-900"} aria-label={byKm ? "distance covered in a year, km" : "hours run in a year"} inputMode="decimal" />
      </FieldRow>
      {problem && <Note tone="bad">{problem}</Note>}
      <div className={cx("sideActions")}>
        <Button onClick={submit}>Add</Button>
      </div>
      <p className={cx("hint")}>The yearly figure is your own estimate, as a range. It is asked for and not filled in, because it decides the day a part falls due.</p>
      <div className={cx("sectionHead")}>The fleet file</div>
      <div className={cx("sideActions")}>
        <Button tone="secondary" onClick={save} disabled={!fleet.machines.length}>
          Save
        </Button>
        <Button tone="secondary" onClick={open}>
          Open
        </Button>
        {machineId && (
          <Button tone="danger" onClick={() => window.confirm("Remove this machine and its record from this browser?") && remove(machineId)}>
            Remove
          </Button>
        )}
      </div>
      <p className={cx("hint")}>⚠ The fleet is kept in this browser only. Save it to a file to have a second copy. Open also takes a container.json saved on the Tracks page.</p>
    </>
  );
}

const ICON = { tractor: "⛭", harvester: "⛭", lorry: "⛟", pickup: "⛟", engine: "⚙" };

function Lineage({ report, row, selection, machine, rows, select }) {
  if (!selection) return <p className={cx("empty")}>Select a part, or a line of the record, to see what it rests on.</p>;
  if (row && report && !report.refused) {
    return (
      <div>
        <div className={cx("head")}>
          <b>{row.label}</b> <Standing value={row.status} />
        </div>
        {lineage(report, row).map((line, i) => (
          <p key={i} className={cx("fact")}>
            {line}
          </p>
        ))}
      </div>
    );
  }
  // A line of the record: say which figures rest on it.
  const resting = rows.filter((r) => r.concerns.includes(selection.id));
  const [kind, i] = selection.id.split(":");
  const list = kind === "busy" ? machine?.busy : machine?.life[{ reading: "readings", work: "work", act: "acts", fuel: "fuel" }[kind]];
  const line = list?.[Number(i)];
  if (!line) return <p className={cx("empty")}>That selection is not on this machine.</p>;
  return (
    <div>
      <div className={cx("head")}>
        <b>
          {kind} of {dayText(line.date ?? line.from)}
        </b>
      </div>
      {line.source && <p className={cx("fact")}>From: {line.source}.</p>}
      {line.sensors?.length > 0 && <p className={cx("fact")}>Sensors behind it: {line.sensors.join(", ")}.</p>}
      <p className={cx("fact")}>{resting.length ? "These figures rest on it:" : "No figure rests on it on this day."}</p>
      {resting.map((r) => (
        <div key={r.id} className={cx("check")} style={{ cursor: "pointer" }} onClick={() => select({ id: r.id })}>
          <Standing value={r.status} /> <span>{r.label}</span>
        </div>
      ))}
    </div>
  );
}

function Palette({ items, onChoose, onClose }) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter((i) => words.every((w) => `${i.kind} ${i.label}`.toLowerCase().includes(w))).slice(0, 80);
  return (
    <div className={cx("paletteBackdrop")} onMouseDown={onClose}>
      <div className={cx("palette")} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="go to">
        <input
          autoFocus
          value={q}
          placeholder="a machine, a part, a view"
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setAt((a) => Math.min(a + 1, shown.length - 1));
            else if (e.key === "ArrowUp") setAt((a) => Math.max(a - 1, 0));
            else if (e.key === "Enter" && shown[at]) onChoose(shown[at]);
            else if (e.key === "Escape") onClose();
          }}
        />
        <div className={cx("paletteList")}>
          {shown.map((item, i) => (
            <div key={`${item.kind}-${item.id}`} className={cx("paletteItem", i === at && "on")} onMouseEnter={() => setAt(i)} onClick={() => onChoose(item)}>
              <span className={cx("paletteKind")}>{item.kind}</span>
              <span>{item.label}</span>
            </div>
          ))}
          {!shown.length && <div className={cx("paletteItem")}>nothing matches</div>}
        </div>
      </div>
    </div>
  );
}
