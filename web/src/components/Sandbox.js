import { GATES } from "@/lib/navigation";
import { STATUS, createState } from "@/lib/script/executor";
import { readHandedTrack } from "@/lib/script/handoff";
import { sandboxExecutor } from "@/lib/script/registry";
import { TUTORIALS } from "@/lib/script/tutorials";
import { useCallback, useMemo, useRef, useState } from "react";

/**
 * The sandbox: an editor, a run button, and one row per statement saying what happened to it.
 *
 * # ⭐ One component, whatever grammars are registered
 *
 * `notes/40-framework-implementation.md` §3.2: *"One `Sandbox` component, one executor
 * interface, two grammars."* This component never imports a lexer, a parser or an interpreter.
 * It asks `sandboxExecutor()` what it has and runs the source through it, so the day a second
 * grammar is registered in `lib/script/registry.js` a picker appears here and nothing in this
 * file is edited.
 *
 * # ⭐ This is the only place the sandbox touches the outside
 *
 * `lib/script` does no I/O. Every verb that needs something from beyond the script asks a
 * **provider**, and the four providers are built here — three `fetch`es to routes this
 * application already serves, and one read of this tab's own `sessionStorage`:
 *
 * | provider | asks | which is also |
 * |---|---|---|
 * | `position` | `GET /api/position` | the Position page |
 * | `satellites` | `GET /api/observe/satellites` | the Satellites page |
 * | `weather` | `GET /api/feeds/weather` | the Weather page |
 * | `track` | `sessionStorage` | whatever the Tracks page handed over |
 *
 * ⚠️ So a script can see exactly what those pages can see and nothing more. There is no route
 * written for the sandbox, which means there is no second answer to "where is this
 * participant" for the first one to drift from.
 *
 * ⚠️ `GET /api/observe/satellites` is not free of effect: on a participant's first visit the
 * server folds one `within` observation alongside the passes it reports
 * (`crates/olduvai-server/src/routes.rs`, `seed_source`). Running `satellites show` here does
 * exactly what opening the Satellites page does — no more, and it is said here so that nobody
 * later treats this provider as a pure read.
 *
 * # ⚠️ A declined step is information, and is drawn as such
 *
 * The four statuses mean different things (`lib/script/executor.js`), and the one most likely
 * to be drawn wrong is `declined`. It is not an error: the script is well-formed, and the
 * sandbox is stating — with a reason and an alternative — that it will not pretend to do what
 * the line asks. Drawn in red it would teach a reader that the page is broken at the exact
 * moment it is being most careful. So `declined` takes the site's accent colour, `unknown` is
 * dashed and quiet, and only `error` — the script is wrong at this line — is red.
 */

const STATUS_STYLE = {
  [STATUS.OK]: {
    tag: "done",
    box: "border-border bg-surface/30",
    tagClass: "text-muted/60",
  },
  [STATUS.DECLINED]: {
    tag: "declined, by design",
    box: "border-primary/40 bg-primary/5",
    tagClass: "text-primary",
  },
  [STATUS.UNKNOWN]: {
    tag: "not known",
    box: "border-dashed border-border bg-transparent",
    tagClass: "text-muted",
  },
  [STATUS.ERROR]: {
    tag: "script error",
    box: "border-red-400/40 bg-red-400/5",
    tagClass: "text-red-300",
  },
};

/**
 * Ask one of this application's own routes, and return the provider shape.
 *
 * ⭐ `blockedBy` is passed through by name. It is the gate vocabulary `lib/navigation.js`
 * defines, and a step that names the same gate the page itself would have shown is one the
 * reader already knows how to clear.
 *
 * ⚠️ A bare `401` carries `reason: "unauthenticated"` and **no** `blockedBy` — `requireSession`
 * sends none. `RailPage` maps that onto `no-session` for exactly this reason, and the mapping
 * is repeated here rather than left out: without it a signed-out reader would be told only
 * `unauthenticated`, where every page of the dashboard says *"Not signed in"*.
 *
 * ⚠️ The gate's wording is read from `GATES`, never retyped. A second copy of that sentence
 * here is a second copy that will drift.
 */
async function askRoute(path) {
  let response;
  try {
    response = await fetch(path, { headers: { accept: "application/json" } });
  } catch {
    return {
      ok: false,
      reason: "offline",
      note: "The application server did not respond. Nothing is wrong with the script; this page could not ask.",
    };
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    return { ok: false, reason: `http_${response.status}`, note: "The route answered with something that is not JSON." };
  }

  if (body?.ok) return { ok: true, data: body.data };

  const blockedBy = body?.blockedBy ?? (body?.reason === "unauthenticated" ? "no-session" : null);
  const gate = blockedBy ? GATES[blockedBy] : null;
  return {
    ok: false,
    blockedBy,
    reason: body?.reason ?? `http_${response.status}`,
    note: [gate ? `${gate.title}.` : "", body?.note ?? gate?.detail ?? (typeof body?.detail === "string" ? body.detail : "")]
      .filter(Boolean)
      .join(" "),
  };
}

const PROVIDERS = {
  position: () => askRoute("/api/position"),
  satellites: () => askRoute("/api/observe/satellites"),
  weather: () => askRoute("/api/feeds/weather"),
  // ⚠️ Read at the moment a script asks, not when the page mounts: a track handed over from
  // another tab-visit after this component rendered must still be found.
  track: async () => readHandedTrack(typeof window === "undefined" ? null : window.sessionStorage),
};

export default function Sandbox() {
  const executor = useMemo(() => sandboxExecutor(), []);
  const grammars = useMemo(() => executor.list(), [executor]);

  const [tutorialId, setTutorialId] = useState(TUTORIALS[0].id);
  const [grammar, setGrammar] = useState(TUTORIALS[0].grammar);
  const [source, setSource] = useState(TUTORIALS[0].source);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  /**
   * ⭐ Cumulative state, held here and handed back in on each run.
   *
   * A position loaded by one script is there for the next, which is the property the donor's
   * executor was built around. ⚠️ Choosing a tutorial resets it: a tutorial is meant to be
   * read from its first line, and one that silently inherited a position from the script
   * before it would run differently for every reader.
   */
  const [state, setState] = useState(() => createState());

  const tutorial = TUTORIALS.find((t) => t.id === tutorialId) ?? null;

  const choose = (t) => {
    setTutorialId(t.id);
    setGrammar(t.grammar);
    setSource(t.source);
    setResult(null);
    setState(createState());
  };

  const run = useCallback(async () => {
    if (running) return;
    setRunning(true);
    try {
      // ⚠️ The clock is read here, once, and passed down. `lib/script` reads none.
      const outcome = await executor.run(source, {
        grammar,
        providers: PROVIDERS,
        now: Date.now(),
        state,
      });
      setResult(outcome);
      setState(outcome.state);
    } finally {
      setRunning(false);
    }
  }, [executor, grammar, running, source, state]);

  const reset = () => {
    setState(createState());
    setResult(null);
  };

  const errorLines = new Set();
  const warningLines = new Set();
  for (const d of result?.diagnostics ?? []) {
    (d.severity === "error" ? errorLines : warningLines).add(d.line);
  }

  return (
    <div>
      {/* Tutorials. Buttons rather than a select: there are five, and seeing all five titles
          at once is the ladder. */}
      <div className="flex flex-wrap gap-2">
        {TUTORIALS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => choose(t)}
            aria-pressed={t.id === tutorialId}
            className={`rounded-lg border px-3 py-1.5 text-xs transition-colors ${
              t.id === tutorialId
                ? "border-primary/60 bg-primary/10 text-light"
                : "border-border text-muted hover:bg-surfaceHover hover:text-light"
            }`}
          >
            <span className="tabular-nums text-muted/60">{t.level}</span> {t.title}
          </button>
        ))}
      </div>
      {tutorial && (
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">{tutorial.description}</p>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* ------------------------------------------------------------ editor */}
        <div>
          <Editor
            value={source}
            onChange={(next) => {
              setSource(next);
              // Edited text is no longer the tutorial it started as.
              if (tutorial && next !== tutorial.source) setTutorialId(null);
            }}
            onRun={run}
            errorLines={errorLines}
            warningLines={warningLines}
          />

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={run}
              disabled={running || !source.trim()}
              className="rounded-lg bg-primary px-4 py-1.5 text-sm text-dark transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {running ? "Running…" : "Run"}
            </button>
            <button
              type="button"
              onClick={reset}
              className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted transition-colors hover:bg-surfaceHover hover:text-light"
            >
              Forget loaded state
            </button>
            {grammars.length > 1 && (
              <label className="flex items-center gap-2 text-xs text-muted">
                Language
                <select
                  value={grammar}
                  onChange={(e) => setGrammar(e.target.value)}
                  className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-light"
                >
                  {grammars.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span className="text-[11px] text-muted/50">Ctrl or ⌘ + Enter runs</span>
          </div>

          <Loaded state={state} />
        </div>

        {/* ----------------------------------------------------------- results */}
        <div aria-live="polite">
          {!result && (
            <div className="rounded-xl border border-border bg-surface/30 p-5">
              <p className="mb-2 text-[11px] uppercase tracking-widest text-muted/70">Nothing run yet</p>
              <p className="text-sm leading-relaxed text-muted">
                Each statement gets one row here saying what happened to it. A row can be{" "}
                <span className="text-light/90">done</span>,{" "}
                <span className="text-primary">declined by design</span> — the sandbox will not
                pretend to do it, and says what it does instead —{" "}
                <span className="text-light/90">not known</span>, when a source was asked and
                did not answer, or a <span className="text-red-300">script error</span>.
              </p>
            </div>
          )}

          {result && <Diagnostics diagnostics={result.diagnostics} ran={result.ok} />}

          {result && result.steps.length > 0 && (
            <>
              <Tally steps={result.steps} />
              <ol className="mt-3 space-y-2">
                {result.steps.map((s, i) => (
                  <Step key={`${i}-${s.line}-${s.verb}`} step={s} />
                ))}
              </ol>
            </>
          )}

          {result && result.ok && result.steps.length === 0 && (
            <p className="text-sm text-muted">The script ran and had no statements in it.</p>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A plain textarea with a line-number gutter.
 *
 * ⚠️ Deliberately not a code-editor dependency. Every diagnostic and every step is reported by
 * line number, so the one thing the editor must do is show line numbers that stay aligned with
 * the text; a gutter scrolled in step with an unwrapped textarea does that in thirty lines.
 *
 * ⚠️ `wrap="off"` is load-bearing. With soft wrapping a long line occupies two visual rows and
 * every number below it is one row out, which sends a reader to the wrong line for each error
 * after it.
 */
function Editor({ value, onChange, onRun, errorLines, warningLines }) {
  const gutter = useRef(null);
  const lines = value.split("\n").length;

  return (
    <div className="flex h-[30rem] overflow-hidden rounded-xl border border-border bg-surface/40 font-mono text-[13px] leading-[1.55]">
      <div
        ref={gutter}
        aria-hidden="true"
        className="select-none overflow-hidden border-r border-border/60 py-3 pl-3 pr-2 text-right text-muted/40"
      >
        {Array.from({ length: lines }, (_, i) => {
          const n = i + 1;
          const tone = errorLines.has(n) ? "text-red-300" : warningLines.has(n) ? "text-primary" : "";
          return (
            <div key={n} className={`tabular-nums ${tone}`}>
              {n}
            </div>
          );
        })}
      </div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            onRun();
          }
        }}
        wrap="off"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label="Script"
        className="h-full w-full resize-none overflow-auto bg-transparent px-3 py-3 text-light/90 outline-none placeholder:text-muted/40"
        placeholder="load position from ledger"
      />
    </div>
  );
}

/**
 * What the sandbox is currently holding, in one line.
 *
 * ⭐ Stated because state is cumulative: a line that reads the position succeeds or declines
 * depending on something an *earlier run* did, and without this a reader has no way to see
 * which. ⚠️ "No position loaded" is said outright rather than shown as an empty field — it is
 * the sandbox's starting condition and the reason half of a first script declines.
 */
function Loaded({ state }) {
  const tracks = Object.keys(state.tracks ?? {});
  const variables = Object.keys(state.variables ?? {}).length;
  const position = state.position
    ? `position loaded (± ${Math.round(state.position.sigma_m)} m)`
    : state.asked?.position === "unobserved"
      ? "no position: the ledger holds none"
      : "no position loaded";
  return (
    <p className="mt-3 text-[11px] leading-relaxed text-muted/60">
      Holding: {position} · {tracks.length ? `tracks ${tracks.join(", ")}` : "no track"} ·{" "}
      {variables} name{variables === 1 ? "" : "s"}. This carries into the next run.
    </p>
  );
}

function Diagnostics({ diagnostics, ran }) {
  if (!diagnostics.length) return null;
  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-border bg-surface/30">
      <p className="border-b border-border/60 px-5 py-2.5 text-[11px] uppercase tracking-widest text-muted/70">
        {ran ? "Parsed, with warnings" : "Not run — the script did not parse"}
      </p>
      <ul className="divide-y divide-border/60">
        {diagnostics.map((d, i) => (
          <li key={`${d.line}-${d.column}-${i}`} className="flex gap-3 px-5 py-2.5 text-sm">
            <span className={`shrink-0 font-mono text-xs tabular-nums ${d.severity === "error" ? "text-red-300" : "text-primary"}`}>
              {d.line}:{d.column}
            </span>
            <span className="text-muted">{d.message}</span>
          </li>
        ))}
      </ul>
      {!ran && (
        <p className="border-t border-border/60 px-5 py-2.5 text-[11px] leading-relaxed text-muted/60">
          Nothing was executed. A script that does not parse is not run in part: a line skipped
          is an instruction silently not followed.
        </p>
      )}
    </div>
  );
}

/** How many steps took each status. Zero counts are left out rather than shown as "0". */
function Tally({ steps }) {
  const counts = {};
  for (const s of steps) counts[s.status] = (counts[s.status] ?? 0) + 1;
  return (
    <p className="text-[11px] uppercase tracking-widest text-muted/70">
      {steps.length} step{steps.length === 1 ? "" : "s"}
      {[STATUS.OK, STATUS.DECLINED, STATUS.UNKNOWN, STATUS.ERROR]
        .filter((k) => counts[k])
        .map((k) => (
          <span key={k} className={`ml-3 normal-case tracking-normal ${STATUS_STYLE[k].tagClass}`}>
            {counts[k]} {STATUS_STYLE[k].tag}
          </span>
        ))}
    </p>
  );
}

function Step({ step }) {
  const style = STATUS_STYLE[step.status] ?? STATUS_STYLE[STATUS.ERROR];
  const data = step.data ?? {};
  return (
    <li className={`rounded-xl border px-4 py-3 ${style.box}`}>
      <div className="flex items-baseline justify-between gap-4">
        <span className="font-mono text-[11px] text-muted/70">
          <span className="tabular-nums text-muted/40">{step.line || "–"}</span> {step.verb}
        </span>
        <span className={`shrink-0 text-[11px] ${style.tagClass}`}>{style.tag}</span>
      </div>
      <p className="mt-1 break-words text-sm leading-relaxed text-light/90">{step.summary}</p>
      {step.detail && <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{step.detail}</p>}

      {data.track?.points?.length > 1 && <TrackPlot points={data.track.points} />}
      {data.series?.points?.length > 1 && <SeriesPlot series={data.series} />}
      {Array.isArray(data.passes) && data.passes.length > 0 && <Passes passes={data.passes} />}

      {data.reference && <p className="mt-2 text-[11px] text-muted/50">{data.reference}</p>}
    </li>
  );
}

const PLOT_W = 320;
const PLOT_H = 150;
const PAD = 10;

/**
 * A track, drawn to scale in its own local frame.
 *
 * ⚠️ **One scale for both axes.** A track stretched to fill the box would turn a straight
 * road into a diagonal and a gentle bend into a hairpin; the shape is the content, so east and
 * north share a single metres-per-pixel and the unused direction is left empty.
 *
 * ⚠️ No basemap, on purpose: a tile request would send the track's location to a third party,
 * and the frame here is metres from the track's own first point, which is nowhere in
 * particular until someone says otherwise.
 */
function TrackPlot({ points }) {
  const es = points.map((p) => p.e);
  const ns = points.map((p) => p.n);
  const e0 = Math.min(...es);
  const n0 = Math.min(...ns);
  const spanE = Math.max(...es) - e0;
  const spanN = Math.max(...ns) - n0;
  const scale = Math.min((PLOT_W - 2 * PAD) / (spanE || 1), (PLOT_H - 2 * PAD) / (spanN || 1));
  const offX = (PLOT_W - spanE * scale) / 2;
  const offY = (PLOT_H - spanN * scale) / 2;
  const x = (e) => offX + (e - e0) * scale;
  const y = (n) => PLOT_H - offY - (n - n0) * scale;
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(p.e).toFixed(1)},${y(p.n).toFixed(1)}`).join(" ");
  const extent = Math.max(spanE, spanN);

  return (
    <figure className="mt-3">
      <svg
        viewBox={`0 0 ${PLOT_W} ${PLOT_H}`}
        className="w-full max-w-sm rounded-lg border border-border/60 bg-dark/40"
        role="img"
        aria-label={`Track of ${points.length} points, about ${Math.round(extent)} metres across`}
      >
        <path d={path} fill="none" stroke="#c2703f" strokeWidth="1.5" strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle key={i} cx={x(p.e)} cy={y(p.n)} r={i === 0 ? 3 : 1.8} fill={i === 0 ? "#ececee" : "#c2703f"} />
        ))}
      </svg>
      <figcaption className="mt-1 text-[11px] text-muted/50">
        To scale, north up, about {Math.round(extent)} m across. The pale dot is the first point.
      </figcaption>
    </figure>
  );
}

/** A series against time. Its own vertical scale, from zero, with the top value stated. */
function SeriesPlot({ series }) {
  const pts = series.points;
  const xs = pts.map((p) => p.x);
  const x0 = Math.min(...xs);
  const spanX = Math.max(...xs) - x0 || 1;
  const top = Math.max(...pts.map((p) => p.y), 0) || 1;
  const h = 70;
  const x = (v) => PAD + ((v - x0) / spanX) * (PLOT_W - 2 * PAD);
  const y = (v) => h - PAD - (v / top) * (h - 2 * PAD);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join(" ");

  return (
    <figure className="mt-3">
      <svg
        viewBox={`0 0 ${PLOT_W} ${h}`}
        className="w-full max-w-sm rounded-lg border border-border/60 bg-dark/40"
        role="img"
        aria-label={series.label}
      >
        <line x1={PAD} x2={PLOT_W - PAD} y1={h - PAD} y2={h - PAD} stroke="#26262b" />
        <path d={path} fill="none" stroke="#8a8a94" strokeWidth="1.5" strokeLinejoin="round" />
        {pts.map((p, i) => (
          <circle key={i} cx={x(p.x)} cy={y(p.y)} r="1.8" fill="#ececee" />
        ))}
      </svg>
      <figcaption className="mt-1 text-[11px] text-muted/50">
        {series.label}; the baseline is zero and the top of the box is {Number(top.toPrecision(3))}.
      </figcaption>
    </figure>
  );
}

/**
 * What is overhead, as a short table.
 *
 * ⚠️ Capped at eight rows with the remainder counted. The full list is in the step's data; a
 * hundred satellites in a results column would push every later step off the screen.
 */
function Passes({ passes }) {
  const shown = passes.slice(0, 8);
  const num = (v, digits) => (Number.isFinite(v) ? v.toFixed(digits) : "–");
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full max-w-sm text-left text-[12px] tabular-nums text-muted">
        <thead className="text-[11px] text-muted/60">
          <tr>
            <th className="py-1 pr-3 font-normal">Catalogue</th>
            <th className="py-1 pr-3 font-normal">Elevation (deg)</th>
            <th className="py-1 pr-3 font-normal">Azimuth (deg)</th>
            <th className="py-1 font-normal">Range (km)</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((p, i) => (
            <tr key={`${p.catalog_number}-${i}`} className="border-t border-border/40">
              <td className="py-1 pr-3">{p.catalog_number ?? "–"}</td>
              <td className="py-1 pr-3">{num(p.elevation_deg, 1)}</td>
              <td className="py-1 pr-3">{num(p.azimuth_deg, 0)}</td>
              <td className="py-1">{num(p.range_km, 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {passes.length > shown.length && (
        <p className="mt-1 text-[11px] text-muted/50">and {passes.length - shown.length} more, lower in the sky.</p>
      )}
    </div>
  );
}
