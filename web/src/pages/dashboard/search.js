import GateReference from "@/components/GateReference";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import DashboardLayout from "@/components/DashboardLayout";
import { Panel } from "@/components/finance/ui";
import ExchangeSearch from "@/components/search/ExchangeSearch";
import LiteratureSearch from "@/components/search/LiteratureSearch";
import { ENTRIES } from "@/components/search/SearchPalette";
import { searchCall } from "@/components/search/shared";
import { GATES } from "@/lib/navigation";
import { searchPages } from "@/lib/search/pages";

/**
 * Search, one page with four scopes.
 *
 * notes/28 says matching is search and there is no second system: finding a buyer is the same
 * traversal as finding a document, with a richer result. So the scope that finds participants
 * sits here beside the others. It is gated, and it says why, rather than being left out as if
 * it were a different product.
 *
 * The scope, the words and a literature run live in the URL (`?in=&q=&run=`), so a search can
 * be reloaded, sent, and returned to.
 */

const SCOPES = [
  { id: "exchange", label: "This exchange", hint: "notes, README, module docs" },
  { id: "literature", label: "Literature", hint: "papers and preprints" },
  { id: "pages", label: "Pages", hint: "the dashboard" },
  { id: "participants", label: "Participants", hint: "listings and coalitions" },
];

export default function SearchPage() {
  const router = useRouter();
  const { in: scopeParam, q, run, go } = router.query;
  const scope = SCOPES.some((s) => s.id === scopeParam) ? scopeParam : "exchange";
  const [scopes, setScopes] = useState(null);

  useEffect(() => {
    searchCall("scopes").then((r) => r.ok && setScopes(r.data));
  }, []);

  const set = useCallback(
    (changes) => {
      const next = { ...router.query, ...changes };
      Object.keys(next).forEach((k) => (next[k] == null || next[k] === "") && delete next[k]);
      router.replace({ pathname: router.pathname, query: next }, undefined, { shallow: true });
    },
    [router]
  );

  return (
    <DashboardLayout title="Search">
      <div className="mx-auto max-w-3xl px-4 pb-24 pt-24 sm:px-8 sm:pt-28">
        <h1 className="text-2xl font-normal tracking-tight text-light">Search</h1>
        <p className="mt-2 text-sm text-muted">
          What the exchange says about itself, what research says about a crop or a practice, and
          where things are on this dashboard. Every search says whether it found what you asked
          for, and says so when it did not.
        </p>

        <nav className="mt-6 flex flex-wrap gap-2" aria-label="Search scopes">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => set({ in: s.id, run: s.id === "literature" ? run : undefined, go: undefined })}
              className={`rounded-lg border px-3 py-1.5 text-left transition-colors ${
                scope === s.id ? "border-primary/60 bg-primary/10 text-light" : "border-border text-muted hover:text-light"
              }`}
            >
              <span className="block text-[13px]">{s.label}</span>
              <span className="block text-[11px] text-muted/60">
                <ScopeState scope={s.id} scopes={scopes} fallback={s.hint} />
              </span>
            </button>
          ))}
        </nav>

        <div className="mt-6">
          {scope === "exchange" && (
            <ExchangeSearch query={typeof q === "string" ? q : ""} onQuery={(words) => set({ q: words })} />
          )}
          {scope === "literature" && (
            <LiteratureSearch
              query={typeof q === "string" ? q : ""}
              run={typeof run === "string" ? run : null}
              autoStart={go === "1"}
              onQuery={(words) => set({ q: words })}
              onRun={(id) => set({ run: id, go: undefined })}
            />
          )}
          {scope === "pages" && <PagesScope query={typeof q === "string" ? q : ""} onQuery={(words) => set({ q: words })} />}
          {scope === "participants" && <ParticipantsScope detail={scopes?.participants?.detail} />}
        </div>
      </div>
    </DashboardLayout>
  );
}

/** One line under each scope's name: ready, or what it waits on. */
function ScopeState({ scope, scopes, fallback }) {
  const s = scopes?.[scope];
  if (scope === "pages") return `${ENTRIES.length} pages`;
  if (!s) return fallback;
  if (!s.ready) return GATES[s.blockedBy]?.title ?? "not available";
  if (scope === "exchange") return `${s.documents} documents · ${s.scenes} sources`;
  if (scope === "literature") return `${s.channels.length} indexes`;
  return fallback;
}

function PagesScope({ query, onQuery }) {
  const [text, setText] = useState(query);
  const hits = useMemo(() => (text.trim() ? searchPages(text, ENTRIES) : ENTRIES), [text]);
  return (
    <div className="space-y-4">
      <input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onQuery(e.target.value);
        }}
        placeholder="Receipts, weather, transport…"
        aria-label="Find a page"
        className="w-full rounded-lg border border-border bg-surface px-4 py-2.5 text-[15px] text-light placeholder:text-muted/50 focus:border-primary/60 focus:outline-none"
      />
      {hits.length === 0 ? (
        <p className="text-sm text-muted">No page uses these words. Pages are found by their name and description, and a misspelt word finds nothing.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface/40">
          {hits.map((e) => (
            <li key={e.href}>
              <Link href={e.href} className="flex items-baseline gap-3 px-4 py-3 hover:bg-surfaceHover">
                <span className="w-16 shrink-0 text-[10px] uppercase tracking-widest text-muted/50">{e.rail}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] text-light">{e.label}</span>
                  {e.blurb && <span className="block text-[12px] leading-relaxed text-muted">{e.blurb}</span>}
                </span>
                {e.blockedBy && GATES[e.blockedBy] && (
                  <span className="shrink-0 text-[10px] text-muted/60">{GATES[e.blockedBy].title}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ParticipantsScope({ detail }) {
  const gate = GATES["cohesion-gate"];
  return (
    <div className="space-y-4">
      <Panel label={gate?.title ?? "Behind the cohesion gate"}>
        <p className="text-sm leading-relaxed text-muted">{gate?.detail}</p>
        {detail && <p className="mt-2 text-[12px] leading-relaxed text-muted/80">{detail}</p>}
        <GateReference gate={gate} className="mt-3 text-[11px] text-muted/50" />
      </Panel>
      <p className="text-[13px] leading-relaxed text-muted">
        When it opens, this scope is the same search as the others with a richer answer: not a
        passage but a participant, and for the hardest questions a set of participants who can
        together make a delivery happen. Results will be ordered by how well they are evidenced,
        and a participant ranked low can rise by producing records. Until then nothing here
        ranks anyone.
      </p>
    </div>
  );
}
