import { useEffect, useRef, useState } from "react";
import { Button, Note } from "@/components/finance/ui";
import { Coverage, Failure, Highlight, searchCall } from "@/components/search/shared";

/**
 * Search the exchange's own words: the notes, the README and the crates' module docs.
 *
 * ⭐ Typing previews; Enter searches. A preview is spraypaint's dry run — the same passages,
 * nothing committed — because its count of committed searches has no decrement path and a
 * box that committed on every keystroke would inflate it with half-words. The preview is
 * labelled as one, and the coverage verdict is shown above the passages either way, so a
 * declined search is never read as an answer.
 */

// ⚠️ Authored: how long typing must pause before a preview is asked for. A preview is cheap
// now (the server remembers one, and builds its corpus at start), so the pause only has to
// outlast the gap between two keystrokes of someone still typing.
const PREVIEW_DELAY_MS = 220;
const MIN_PREVIEW_CHARS = 3;

/** `41-spraypaint` → `41 · spraypaint`; the crates' scenes say what they are. */
export function sceneTitle(scene) {
  if (scene === "readme") return "README";
  if (scene === "olduvai-core" || scene === "olduvai-server") return `${scene} · module docs`;
  const m = /^(\d+)-(.+)$/.exec(scene ?? "");
  return m ? `${m[1]} · ${m[2].replace(/-/g, " ")}` : scene;
}

export default function ExchangeSearch({ query, onQuery }) {
  const [text, setText] = useState(query ?? "");
  const [state, setState] = useState({ status: "idle" });
  const seq = useRef(0);
  // The query this component searched itself, so the page echoing it back into the URL does
  // not search it a second time.
  const own = useRef(null);

  const run = async (q, dryRun) => {
    const mine = ++seq.current;
    setState((s) => ({ ...s, status: dryRun ? "previewing" : "searching" }));
    const r = await searchCall("exchange", {
      method: "POST",
      body: { query: q, budget: 8, dry_run: dryRun },
    });
    if (mine !== seq.current) return; // a newer keystroke won
    setState(r.ok ? { status: "ready", data: r.data, query: q } : { status: "failed", failure: r.failure });
  };

  // A query arriving from the page (the palette, a link) is searched, not previewed.
  useEffect(() => {
    if (query && query.trim() && query.trim() !== own.current) {
      setText(query);
      run(query.trim(), false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    const q = text.trim();
    if (q.length < MIN_PREVIEW_CHARS || q === (query ?? "").trim()) return;
    const t = setTimeout(() => run(q, true), PREVIEW_DELAY_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const submit = (e) => {
    e.preventDefault();
    const q = text.trim();
    if (!q) return;
    own.current = q;
    onQuery?.(q);
    run(q, false);
  };

  const data = state.data;
  const terms = data?.query_terms ?? [];
  const results = data?.results ?? [];
  const contributing = (data?.allocation ?? []).filter((a) => a.allocated > 0).length;

  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="How does the exchange decide…  Why is a cost a band…"
          aria-label="Search the exchange's notes"
          className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-4 py-2.5 text-[15px] text-light placeholder:text-muted/50 focus:border-primary/60 focus:outline-none"
        />
        <Button tone="primary" type="submit" disabled={!text.trim()}>
          Search
        </Button>
      </form>

      <Note>
        Searches the exchange&apos;s research notes, its README and the module docs of its Rust
        crates. Results are ranked within each note and shared out across notes, so one long note
        cannot fill the page. Nothing found here is evidence about anyone.
      </Note>

      {state.status === "failed" && <Failure failure={state.failure} />}

      {data && (
        <div className={`space-y-4 transition-opacity ${state.status === "previewing" || state.status === "searching" ? "opacity-60" : ""}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] text-muted/60">
            <span>
              {data.dry_run ? (
                <>Preview, nothing committed. Press Enter to search.</>
              ) : (
                <>Search #{data.committed_count} on this index</>
              )}
            </span>
            {results.length > 0 && (
              <span>
                {results.length} passage{results.length === 1 ? "" : "s"} from {contributing} source
                {contributing === 1 ? "" : "s"}, clearing price {Number(data.price).toFixed(2)}
              </span>
            )}
          </div>

          <Coverage coverage={data.coverage} corpusName="The exchange's notes" />

          {results.length === 0 ? (
            <p className="text-sm text-muted">No passage of the notes uses these words.</p>
          ) : (
            <ol className="space-y-3">
              {results.map((r) => (
                <Passage key={`${r.path}:${r.start_line}`} result={r} terms={terms} />
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

function Passage({ result, terms }) {
  const [open, setOpen] = useState(false);
  const lines =
    result.evidence_start_line && result.evidence_end_line
      ? `${result.evidence_start_line}–${result.evidence_end_line}`
      : `${result.start_line}–${result.end_line}`;
  return (
    <li className="rounded-xl border border-border bg-surface/60 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-medium text-light">{sceneTitle(result.scene)}</p>
        <p className="font-mono text-[11px] text-muted/60">
          {result.source}:{lines}
        </p>
      </div>
      <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-muted">
        <Highlight text={result.snippet} terms={terms} />
      </pre>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {(result.matched_terms ?? []).map((t) => (
          <span key={t} className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted">
            {t}
          </span>
        ))}
        {result.passage && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="ml-auto text-[11px] text-muted hover:text-light"
          >
            {open ? "Hide the passage" : `Lines ${result.start_line}–${result.end_line}`}
          </button>
        )}
      </div>
      {open && (
        <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-dark/60 p-3 font-mono text-[12px] leading-relaxed text-muted">
          <Highlight text={result.passage} terms={terms} />
        </pre>
      )}
    </li>
  );
}
