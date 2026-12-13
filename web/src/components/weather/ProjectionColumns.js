import dynamic from "next/dynamic";
import { useMemo, useState } from "react";

import { MEASURES } from "@/lib/gdw/profile";
import { VERDICT_COLOUR } from "@/lib/gdw/report";
import { bandText, num } from "@/lib/gdw/units";
import { Chip, short, threshold } from "./ReportSummary";

/**
 * ⚠️ Both mount browser-only code — spectacular's WebAssembly crossfilter and a canvas height
 * field — so they are loaded on the client and never rendered on the server.
 */
const ProjectionExplore = dynamic(() => import("./ProjectionExplore"), { ssr: false });
const ProfileTerrain = dynamic(() => import("./ProfileTerrain"), { ssr: false });

/**
 * The projection workbench: where every statement of a report comes from, in three columns.
 *
 * # ⭐ Modelled on raw2dcat's lineage viewer, for a forecast instead of a file
 *
 * raw2dcat (`doerrm/raw2dcat-converter`, `web/`) shows a run's metadata as source bytes, semantic
 * mapping and output side by side, and a selection in any column selects the statements it belongs
 * to in the other two. The same shape fits a weather report exactly:
 *
 * | Column | raw2dcat | here |
 * |---|---|---|
 * | **A · source** | the `.lex` bytes, the sequence file | the forecast hours: the ensemble's bands per variable |
 * | **B · mapping** | source field → property → value, per node | requirement → measure → engine tool → slot → band → verdict |
 * | **C · output** | Turtle, JSON-LD, Explore | Explore (spectacular), terrain (Dendra), the profile as SHACL, the runs as TriG, the scene |
 *
 * Selecting an hour in A selects every statement made about that hour; selecting a requirement or
 * a statement in B marks its hours in A; a brush in Explore dims, in A and B, what does not pass it.
 * The panel below follows one statement from the members' band through the engine's K1 record to
 * the verdict — the lineage of one number.
 *
 * ⚠️ No ribbons across the gutters, which raw2dcat draws. Its columns hold a few hundred
 * statements; a sixteen-day report holds a few thousand, and ribbons at that density are a grey
 * wash. Highlight and dimming carry the same link and stay readable.
 */
export default function ProjectionColumns({ report, forecast, engine, scene, turtle }) {
  const [selection, setSelection] = useState(null); // {ids: Set, label}
  const [filter, setFilter] = useState(null); // Set of ids passing Explore's brushes, or null
  const [tab, setTab] = useState("explore");
  const [focus, setFocus] = useState(null); // one statement id for the panel

  const byId = useMemo(() => new Map(report.statements.map((s) => [s.id, s])), [report]);
  const selectedTimes = useMemo(() => {
    if (!selection) return null;
    return new Set([...selection.ids].map((id) => byId.get(id)?.time).filter(Boolean));
  }, [selection, byId]);
  const passingTimes = useMemo(() => {
    if (!filter) return null;
    return new Set([...filter].map((id) => byId.get(id)?.time).filter(Boolean));
  }, [filter, byId]);

  const selectHour = (time) => {
    const ids = new Set(report.statements.filter((s) => s.time === time && s.verdict !== "out-of-window").map((s) => s.id));
    setSelection({ ids, label: `every statement about ${short(time)}` });
  };
  const selectRequirement = (id) => {
    const r = report.profile.requirements.find((x) => x.id === id);
    const ids = new Set(report.statements.filter((s) => s.requirement === id && s.verdict !== "out-of-window").map((s) => s.id));
    setSelection({ ids, label: r.label });
  };
  const selectStatement = (s) => {
    setSelection({ ids: new Set([s.id]), label: `${s.requirement} at ${short(s.time)}` });
    setFocus(s.id);
  };

  const runsTrig = useMemo(() => {
    if (tab !== "runs") return "";
    const base = `https://w3id.org/nfdi-de/dcat-ap-plus/weather/profile/${report.profile.id}`;
    return report.runs.map((r) => `# ${r.tool}\n${engine.exportRun(r.request, r.answer, base)}`).join("\n");
  }, [tab, report, engine]);

  return (
    <div>
      <div className="mb-2 flex min-h-[1.5rem] flex-wrap items-center gap-3 text-[12px] text-muted">
        {selection ? (
          <>
            <span>
              Selected: <span className="text-light/90">{selection.label}</span> — {selection.ids.size} statement
              {selection.ids.size === 1 ? "" : "s"}
            </span>
            <button type="button" className="underline hover:text-light" onClick={() => setSelection(null)}>
              clear
            </button>
          </>
        ) : (
          <span>Select an hour, a requirement or a statement; each column follows.</span>
        )}
        {filter && (
          <button type="button" className="underline hover:text-light" onClick={() => setFilter(null)}>
            {filter.size} pass the Explore brushes — clear
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1.3fr)]">
        <Column title="A · source" note={`${forecast.source.provider}, ${forecast.source.model_label}`}>
          <SourceColumn
            forecast={forecast}
            selectedTimes={selectedTimes}
            passingTimes={passingTimes}
            onSelect={selectHour}
          />
        </Column>

        <Column title="B · mapping" note="requirement → measure → tool → slot → verdict">
          <MappingColumn
            report={report}
            selection={selection}
            filter={filter}
            onRequirement={selectRequirement}
            onStatement={selectStatement}
          />
        </Column>

        <Column
          title="C · output"
          note={
            <span className="flex flex-wrap gap-1">
              {TABS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`rounded-md px-2 py-0.5 ${tab === k ? "bg-surfaceHover text-light" : "hover:text-light"}`}
                >
                  {label}
                </button>
              ))}
            </span>
          }
        >
          {tab === "explore" && (
            <ProjectionExplore
              report={report}
              selected={selection?.ids ?? null}
              onSelect={(ids) => setFilter(ids && ids.size ? ids : null)}
            />
          )}
          {tab === "terrain" && (
            <ProfileTerrain
              place={report.profile.place}
              forecastPoint={{ latitude: forecast.source.latitude, longitude: forecast.source.longitude }}
              scene={scene}
            />
          )}
          {tab === "profile" && <Pre text={turtle} />}
          {tab === "runs" && <Pre text={runsTrig} />}
          {tab === "scene" && <Pre text={scene} />}
          {tab === "json" && <Pre text={JSON.stringify(withoutRuns(report), null, 2).slice(0, 200_000)} />}
        </Column>
      </div>

      {focus && byId.get(focus) && (
        <Lineage statement={byId.get(focus)} report={report} forecast={forecast} onClose={() => setFocus(null)} />
      )}
    </div>
  );
}

const TABS = [
  ["explore", "Explore"],
  ["terrain", "Terrain"],
  ["profile", "Profile · SHACL"],
  ["runs", "Runs · TriG"],
  ["scene", "Scene · .dra"],
  ["json", "Report · JSON"],
];

function withoutRuns(report) {
  const { runs, ...rest } = report;
  return { ...rest, runs: runs.map((r) => ({ tool: r.tool, records: r.request.records.length })) };
}

function Column({ title, note, children }) {
  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-border bg-surface/20">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/60 px-3 py-2">
        <h3 className="text-[11px] uppercase tracking-widest text-muted/80">{title}</h3>
        <span className="text-[11px] text-muted/60">{note}</span>
      </header>
      <div className="max-h-[34rem] min-h-[16rem] overflow-auto">{children}</div>
    </section>
  );
}

const VARS = [
  ["temperature", "T °C"],
  ["relative_humidity", "RH %"],
  ["wind_speed", "wind m/s"],
  ["pressure", "p hPa"],
  ["precipitation", "rain mm"],
];

function SourceColumn({ forecast, selectedTimes, passingTimes, onSelect }) {
  return (
    <table className="w-full text-[12px] tabular-nums">
      <thead className="sticky top-0 bg-surface text-left text-[10px] uppercase tracking-wider text-muted/70">
        <tr>
          <th className="px-2 py-1.5 font-normal">Hour</th>
          {VARS.map(([k, l]) => (
            <th key={k} className="px-2 py-1.5 font-normal">
              {l}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {forecast.hours.map((h) => {
          const sel = selectedTimes?.has(h.time);
          const dim = passingTimes && !passingTimes.has(h.time);
          return (
            <tr
              key={h.time}
              onClick={() => onSelect(h.time)}
              className={`cursor-pointer border-t border-border/30 ${sel ? "bg-primary/15" : "hover:bg-surfaceHover"} ${dim ? "opacity-30" : ""}`}
            >
              <td className="whitespace-nowrap px-2 py-1 text-muted">{short(h.time)}</td>
              {VARS.map(([k]) => {
                const b = h.inputs[k]?.display;
                return (
                  <td key={k} className="whitespace-nowrap px-2 py-1 text-light/80">
                    {b ? bandText(b.lo, b.hi, "", 3) : <span className="text-muted/50">absent</span>}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function MappingColumn({ report, selection, filter, onRequirement, onStatement }) {
  const [open, setOpen] = useState(() => {
    const first = report.verdicts.find((v) => v.verdict !== "out-of-window");
    return new Set(first ? [first.requirement] : []);
  });
  const toggle = (id) =>
    setOpen((o) => {
      const n = new Set(o);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  return (
    <ul className="divide-y divide-border/50">
      {report.profile.requirements.map((r) => {
        const m = MEASURES[r.measure];
        const v = report.verdicts.find((x) => x.requirement === r.id);
        const rows = report.statements.filter((s) => s.requirement === r.id && s.verdict !== "out-of-window");
        const isOpen = open.has(r.id);
        return (
          <li key={r.id} className="px-3 py-2">
            <div className="flex items-start justify-between gap-2">
              <button type="button" className="text-left" onClick={() => onRequirement(r.id)}>
                <span className="text-[13px] text-light/90">{r.label}</span>
                <span className="block text-[11px] text-muted/70">
                  {m.label} → {m.tool ? <code className="text-primary/90">{m.tool}</code> : "forecast as read"} →{" "}
                  <code>{m.slot}</code>
                  {m.minus ? " (T minus it)" : ""} · {threshold(r)}
                </span>
              </button>
              <Chip verdict={v.verdict} />
            </div>
            {rows.length > 0 ? (
              <button type="button" className="mt-1 text-[11px] text-muted underline" onClick={() => toggle(r.id)}>
                {isOpen ? "hide" : "show"} {rows.length} statements
              </button>
            ) : (
              <p className="mt-1 text-[11px] text-muted/50">No hour of the forecast falls in its stages.</p>
            )}
            {isOpen && (
              <ul className="mt-1 space-y-px">
                {rows.map((s) => {
                  const sel = selection?.ids.has(s.id);
                  const dim = filter && !filter.has(s.id);
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => onStatement(s)}
                        className={`flex w-full items-center gap-2 rounded px-1.5 py-0.5 text-left text-[12px] tabular-nums ${sel ? "bg-primary/15" : "hover:bg-surfaceHover"} ${dim ? "opacity-30" : ""}`}
                      >
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: VERDICT_COLOUR[s.verdict] }} />
                        <span className="w-28 shrink-0 text-muted">{short(s.time)}</span>
                        <span className="truncate text-light/80">
                          {s.display ? bandText(s.display.lo, s.display.hi, s.display.unit, 3) : s.refusal}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * One statement, from the members to the verdict.
 *
 * ⭐ Every number here is read from an object the report kept — the forecast's band, the K1 record
 * the engine was sent, the values it answered — and none is recomputed for display. If the panel
 * and the mapping column ever disagree, one of the objects is wrong, not the arithmetic of a view.
 */
function Lineage({ statement: s, report, forecast, onClose }) {
  const r = report.profile.requirements.find((x) => x.id === s.requirement);
  const m = MEASURES[r.measure];
  const hour = forecast.hours.find((h) => h.time === s.time);
  const run = report.runs.find((x) => x.tool === m.tool);
  const recordId = `${report.profile.id}/${m.tool}/${s.time}`;
  const k = run ? run.request.records.findIndex((x) => x.record === recordId) : -1;
  const record = k >= 0 ? run.request.records[k] : null;
  const answer = k >= 0 ? run.answer.answers[k] : null;

  return (
    <section className="mt-3 rounded-xl border border-border bg-surface/30 px-4 py-3 text-[12px]">
      <header className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] uppercase tracking-widest text-muted/80">
          Lineage · {r.label} · {short(s.time)}
        </h3>
        <button type="button" onClick={onClose} className="text-muted hover:text-light">
          close
        </button>
      </header>
      <ol className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <Step n="1" title="Forecast">
          {VARS.map(([v, l]) => {
            const b = hour?.inputs[v]?.display;
            return (
              <div key={v} className="flex justify-between gap-2">
                <span className="text-muted">{l}</span>
                <span>{b ? bandText(b.lo, b.hi, "", 4) : "absent"}</span>
              </div>
            );
          })}
          <p className="mt-1 text-muted/60">
            Envelope of {hour ? Math.max(...Object.values(hour.members)) : 0} members, widened by half the reporting
            step.
          </p>
        </Step>
        <Step n="2" title={m.tool ? `Engine: ${m.tool}` : "Read as forecast"}>
          {record ? (
            <pre className="whitespace-pre-wrap break-all text-[11px] text-light/80">
              {JSON.stringify(record.inputs, null, 1)}
            </pre>
          ) : (
            <p className="text-muted">No engine call: the measure is a forecast variable.</p>
          )}
        </Step>
        <Step n="3" title="Answer">
          {answer?.refused && <p className="text-[#d0604a]">{answer.refused}</p>}
          {answer?.values &&
            Object.entries(answer.values).map(([k2, v]) => (
              <div key={k2} className="flex justify-between gap-2">
                <span className="text-muted">{k2}</span>
                <span>{typeof v === "number" ? num(v, 7) : JSON.stringify(v)}</span>
              </div>
            ))}
          {!answer && s.band && <p>band {bandText(s.band.lo, s.band.hi, "SI", 6)}</p>}
          {s.refusal && !answer && <p className="text-[#d0604a]">{s.refusal}</p>}
        </Step>
        <Step n="4" title="Verdict">
          <p>
            {s.display ? bandText(s.display.lo, s.display.hi, s.display.unit, 4) : "no band"} against {threshold(r)}
          </p>
          <div className="mt-1">
            <Chip verdict={s.verdict} />
          </div>
          <p className="mt-1 text-muted/60">
            {s.verdict === "undecided" && "The band straddles the threshold: the members disagree, and the report does not round it either way."}
            {s.verdict === "met" && "The whole band is on the allowed side."}
            {s.verdict === "violated" && "The whole band is on the wrong side."}
          </p>
        </Step>
      </ol>
    </section>
  );
}

function Step({ n, title, children }) {
  return (
    <li className="min-w-0 rounded-lg border border-border/60 bg-dark/40 px-3 py-2">
      <p className="mb-1 text-[11px] uppercase tracking-wider text-muted/70">
        {n} · {title}
      </p>
      <div className="space-y-0.5 text-light/85">{children}</div>
    </li>
  );
}

function Pre({ text }) {
  return <pre className="whitespace-pre-wrap break-all px-3 py-2 text-[11px] leading-relaxed text-light/80">{text}</pre>;
}
