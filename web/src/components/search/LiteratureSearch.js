import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Note, Panel } from "@/components/finance/ui";
import { Coverage, Failure, Highlight, searchCall } from "@/components/search/shared";
import SpectacularView from "@/components/spectacular/SpectacularView";
import { pollDelay, byDocument, latestStage } from "@/lib/search/folly";
import { missing, paperColumns, paperRows, papersSpec } from "@/lib/search/papers";

/**
 * Search the published literature with folly.
 *
 * A run is a sequence of *stages*. Each probes the scholarly indexes, reads what they return,
 * ranks the passages, and says whether they cover the question. Then it learns the phrases
 * the papers themselves use and probes again with those. That is how a question written in a
 * farmer's words ("groundnuts going mouldy in the store") reaches papers written in a
 * scientist's ("aflatoxin contamination during storage"), which no single search would.
 *
 * ⭐ A phrase folly learned is a button. Choosing one adds a stage probing with it, so a
 * participant can follow the field's own vocabulary rather than guessing it.
 *
 * # ⭐ How long a run takes is the participant's choice, and the quick one is the default
 *
 * A run reading **abstracts** asks the six indexes and ranks what they return: measured, the
 * first stage in about a second and two stages in ten. A run reading **full texts** also
 * fetches the open papers, which is where a methods section is, and takes tens of seconds a
 * stage (`crates/olduvai-server/src/search.rs`, `Depth`). The page says what each reads and
 * what it costs beside the choice, and never picks the slow one for anybody.
 *
 * A run is started and then read while it runs: quickly at first, because the first stage of
 * an abstracts run lands within a couple of seconds, then less often. It is kept for the
 * participant who started it and listed below the form.
 */

const STAGE_CHOICES = [1, 2, 3];
const DEPTHS = [
  { id: "abstracts", label: "Abstracts", hint: "seconds" },
  { id: "full", label: "Full texts", hint: "up to a minute a stage" },
];

/** Why a stage exists, in words; folly's own `seed` stage needs none. */
const INTENT = { frontier: "learned phrases", user: "your phrase" };

const STATE_LABEL = {
  running: "Running",
  finished: "Finished",
  failed: "Failed",
  timeout: "Stopped: out of time",
};

export default function LiteratureSearch({ query, run, autoStart, onRun, onQuery }) {
  const [text, setText] = useState(query ?? "");
  const [stages, setStages] = useState(2);
  const [depth, setDepth] = useState("abstracts");
  const [starting, setStarting] = useState(false);
  const [failure, setFailure] = useState(null);
  const [current, setCurrent] = useState(null);
  const [runs, setRuns] = useState(null);
  const started = useRef(false);
  // Bumped when a stage is added, so the same run is read (and polled) again.
  const [tick, setTick] = useState(0);

  const loadRuns = useCallback(async () => {
    const r = await searchCall("literature");
    if (r.ok) setRuns(r.data.runs ?? []);
    else if (r.status === 401) setFailure(r.failure);
  }, []);

  useEffect(() => {
    loadRuns();
  }, [loadRuns]);

  useEffect(() => {
    if (query) setText(query);
  }, [query]);

  const start = useCallback(
    async (q) => {
      const words = (q ?? "").trim();
      if (!words) return;
      setStarting(true);
      setFailure(null);
      const r = await searchCall("literature", { method: "POST", body: { query: words, stages, depth } });
      setStarting(false);
      if (!r.ok) return setFailure(r.failure);
      onQuery?.(words);
      onRun?.(r.data.run);
      loadRuns();
    },
    [stages, depth, onRun, onQuery, loadRuns]
  );

  // From the palette: start once, then the URL carries the run instead.
  useEffect(() => {
    if (autoStart && query && !run && !started.current) {
      started.current = true;
      start(query);
    }
  }, [autoStart, query, run, start]);

  // Read the run, and keep reading while it runs.
  useEffect(() => {
    if (!run) {
      setCurrent(null);
      return;
    }
    let live = true;
    let timer = null;
    const began = Date.now();
    const read = async () => {
      const r = await searchCall(`literature/${run}`);
      if (!live) return;
      if (!r.ok) {
        setFailure(r.failure);
        return;
      }
      setCurrent(r.data);
      if (r.data.state === "running") timer = setTimeout(read, pollDelay(Date.now() - began));
      else loadRuns();
    };
    read();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [run, tick, loadRuns]);

  const branch = async (probe) => {
    setFailure(null);
    const r = await searchCall(`literature/${run}/branch`, { method: "POST", body: { probe } });
    if (!r.ok) return setFailure(r.failure);
    // The run is running again: read it until it stops.
    setCurrent((c) => (c ? { ...c, state: "running" } : c));
    setTick((t) => t + 1);
  };

  return (
    <div className="space-y-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(text);
        }}
        className="space-y-3"
      >
        <div className="flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Groundnuts going mouldy in storage…  Drying chamomile…"
            aria-label="Search the literature"
            className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-4 py-2.5 text-[15px] text-light placeholder:text-muted/50 focus:border-primary/60 focus:outline-none"
          />
          <Button tone="primary" type="submit" disabled={!text.trim() || starting}>
            {starting ? "Starting…" : "Search papers"}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
          <span>Stages</span>
          {STAGE_CHOICES.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setStages(n)}
              className={`rounded-md border px-2 py-0.5 ${
                stages === n ? "border-primary/60 bg-primary/15 text-light" : "border-border hover:text-light"
              }`}
            >
              {n}
            </button>
          ))}
          <span className="mx-1 text-border">|</span>
          <span>Read</span>
          {DEPTHS.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDepth(d.id)}
              aria-pressed={depth === d.id}
              className={`rounded-md border px-2 py-0.5 ${
                depth === d.id ? "border-primary/60 bg-primary/15 text-light" : "border-border hover:text-light"
              }`}
            >
              {d.label} <span className="text-muted/60">· {d.hint}</span>
            </button>
          ))}
        </div>
        <p className="text-[12px] leading-relaxed text-muted/70">
          {depth === "abstracts"
            ? "Reads each paper's title, abstract and keywords. Quick, and enough to find the papers and the field's words for your question."
            : "Also fetches the papers that are open to read, so a passage can come from a paper's body. Slower: the indexes are asked politely, one request a second to each."}
        </p>
      </form>

      <Note>
        Your words are sent to OpenAlex, Europe PMC, PubMed, Crossref, arXiv and CORE, which are
        public indexes of research papers, and to nothing else. Each stage reads what they return,
        learns the phrases the papers share, and searches again with them. A paper is context for
        you to read. It is not evidence on the exchange.
      </Note>

      {failure && <Failure failure={failure} />}

      {current && <Run run={current} onBranch={branch} />}

      {runs && runs.length > 0 && (
        <Panel label="Your literature searches">
          <ul className="divide-y divide-border">
            {runs.map((r) => (
              <li key={r.run}>
                <button
                  type="button"
                  onClick={() => onRun?.(r.run)}
                  className={`flex w-full items-baseline justify-between gap-3 py-2 text-left text-[13px] ${
                    r.run === run ? "text-light" : "text-muted hover:text-light"
                  }`}
                >
                  <span className="truncate">{r.query}</span>
                  <span className="shrink-0 text-[11px] text-muted/60">
                    {STATE_LABEL[r.state] ?? r.state} · {new Date(r.started_ms).toLocaleString()}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function Run({ run, onBranch }) {
  const session = run.session;
  const [chosen, setChosen] = useState(null);
  const stages = session?.stages ?? [];
  const shown = stages.find((s) => s.id === chosen) ?? latestStage(session);
  const running = run.state === "running";

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-normal text-light">{run.query}</h2>
        <span className={`text-[12px] ${running ? "text-primary" : "text-muted"}`}>
          {STATE_LABEL[run.state] ?? run.state}
          {session && ` · ${session.read} read`}
        </span>
      </div>
      {run.detail && <Failure failure={{ detail: run.detail }} />}

      {!session && running && (
        <p className="text-sm text-muted">
          Asking the indexes for the first stage.{" "}
          {run.depth === "full" ? "Reading full texts takes up to a minute." : "This takes a few seconds."}
        </p>
      )}

      {stages.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {stages.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setChosen(s.id)}
              className={`rounded-lg border px-3 py-1.5 text-left text-[12px] ${
                shown?.id === s.id ? "border-primary/60 bg-primary/10 text-light" : "border-border text-muted hover:text-light"
              }`}
            >
              <span className="block">
                Stage {i + 1}
                {INTENT[s.intent] ? ` · ${INTENT[s.intent]}` : ""}
              </span>
              <span className="block text-[11px] text-muted/70">
                {s.finished
                  ? `${s.coverage?.verdict ?? "no verdict"} · ${byDocument(s.results).length} papers · ${Math.round((s.ms ?? 0) / 1000)} s`
                  : "running…"}
              </span>
            </button>
          ))}
        </div>
      )}

      {running && session?.events?.length > 0 && (
        <ul className="space-y-0.5 font-mono text-[11px] text-muted/60">
          {session.events.map((e, i) => (
            <li key={i}>{e.message}</li>
          ))}
        </ul>
      )}

      {shown && shown.finished && (
        <Stage stage={shown} documents={session.documents} running={running} onBranch={onBranch} />
      )}
    </section>
  );
}

/**
 * The stage's papers as linked charts: year against times cited, the years, which are open to
 * read, and which index returned each (`lib/search/papers.js`).
 *
 * ⭐ Brushing any view narrows the others and the list of papers below to the same papers. The
 * list is still in the stage's own order: the chart chooses which papers are shown, never which
 * comes first.
 *
 * ⚠️ Drawn only when asked for. The chart runtime is a download of its own, and a reader who
 * wants the first paper should not wait for it.
 */
function PapersChart({ rows, onKeys }) {
  const cols = useMemo(() => paperColumns(rows), [rows]);
  const build = useCallback((grid) => papersSpec(rows, { columns: grid }), [rows]);
  const noYear = missing(rows, "year");
  const noCount = missing(rows, "citations");
  return (
    <div className="rounded-xl border border-border bg-surface/40 p-4">
      <SpectacularView spec={build} columns={cols} onKeys={onKeys} minHeight={300} />
      <p className="mt-3 text-[12px] leading-relaxed text-muted/70">
        Drag across a chart, or choose a bar, to keep only those papers here and in the list. Times cited is each
        index&apos;s own count: a measure of attention, not of being right.
        {(noYear > 0 || noCount > 0) &&
          ` ${noYear} of ${rows.length} papers have no year and ${noCount} no citation count; they are left out of those charts and kept in the list.`}
      </p>
    </div>
  );
}

function Stage({ stage, documents, running, onBranch }) {
  const terms = (stage.coverage?.terms ?? []).map((t) => t.term);
  const rows = useMemo(() => paperRows(stage, documents), [stage, documents]);
  const [charted, setCharted] = useState(false);
  const [keys, setKeys] = useState(null);
  const groups = byDocument(stage.results);
  const shown = charted && keys ? groups.filter((g) => keys.has(String(g.document))) : groups;
  return (
    <div className="space-y-4">
      <Coverage coverage={stage.coverage} corpusName="The papers read so far" />

      {rows.length >= 3 && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            aria-pressed={charted}
            onClick={() => {
              setCharted((c) => !c);
              setKeys(null);
            }}
            className="rounded-lg border border-border px-3 py-1.5 text-[12px] text-light transition-colors hover:bg-surfaceHover"
          >
            {charted ? "Hide the chart" : "Chart these papers"}
          </button>
          <span className="text-[12px] text-muted/70">
            {charted && keys
              ? `${shown.length} of ${groups.length} papers selected`
              : `${groups.length} papers: by year, times cited, open access and index`}
          </span>
        </div>
      )}
      {charted && <PapersChart rows={rows} onKeys={setKeys} />}

      {stage.results.length === 0 ? (
        <p className="text-sm text-muted">This stage ranked no passages.</p>
      ) : (
        <ol className="space-y-3">
          {shown.map((g) => (
            <Paper key={g.document} passages={g.passages} doc={documents[g.document]} terms={terms} />
          ))}
        </ol>
      )}

      {stage.phrases.length > 0 && (
        <Panel label="Phrases the papers share">
          <p className="mb-3 text-[12px] leading-relaxed text-muted/70">
            Words at least two papers use for this subject. Choose one to search again with it.
            {running && " Wait for the run to finish first."}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {stage.phrases.map((p) => (
              <button
                key={p.text}
                type="button"
                disabled={running}
                onClick={() => onBranch(`"${p.text}"`)}
                title={`${p.documents} papers${p.new ? ", new in this stage" : ""}`}
                className="rounded-md border border-border px-2 py-1 text-[12px] text-light transition-colors hover:border-primary/60 hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {p.text}
                {p.new && <span className="ml-1 text-[10px] text-primary">new</span>}
              </button>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}

function Paper({ passages, doc, terms }) {
  const [more, setMore] = useState(false);
  if (!doc) return null;
  const [result, ...rest] = passages;
  const marked = (r) => [...terms, ...(r.matched ?? [])];
  const who = doc.authors.length ? `${doc.authors.join(", ")}${doc.moreAuthors ? ` +${doc.moreAuthors}` : ""}` : null;
  return (
    <li className="rounded-xl border border-border bg-surface/60 p-4">
      <a
        href={doc.url ?? (doc.doi ? `https://doi.org/${doc.doi}` : undefined)}
        target="_blank"
        rel="noreferrer"
        className="text-[14px] text-light hover:text-primary"
      >
        {doc.title ?? doc.url}
      </a>
      <p className="mt-1 text-[12px] text-muted">
        {[who, doc.year, doc.venue].filter(Boolean).join(" · ")}
      </p>
      {result.text && (
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          {result.label && <span className="mr-1.5 text-[11px] uppercase tracking-wider text-muted/50">{result.label}</span>}
          <Highlight text={result.text} terms={marked(result)} />
        </p>
      )}
      {rest.length > 0 && (
        <button type="button" onClick={() => setMore((m) => !m)} className="mt-2 text-[11px] text-muted hover:text-light">
          {more ? "Hide" : `${rest.length} more passage${rest.length === 1 ? "" : "s"} from this paper`}
        </button>
      )}
      {more &&
        rest.map((r, i) => (
          <p key={i} className="mt-2 border-l border-border pl-3 text-[12px] leading-relaxed text-muted">
            {r.label && <span className="mr-1.5 text-[11px] uppercase tracking-wider text-muted/50">{r.label}</span>}
            <Highlight text={r.text} terms={marked(r)} />
          </p>
        ))}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted/60">
        {doc.doi && <span className="font-mono">doi:{doc.doi}</span>}
        {doc.citedBy != null && <span>cited by {doc.citedBy}</span>}
        {doc.indexes.length > 0 && <span>via {doc.indexes.join(", ")}</span>}
        {doc.openAccess && (
          <a href={doc.openAccess} target="_blank" rel="noreferrer" className="text-primary/80 hover:text-primary">
            free full text
          </a>
        )}
      </div>
    </li>
  );
}
