import GateReference from "@/components/GateReference";
import { Panel } from "@/components/finance/ui";
import { GATES } from "@/lib/navigation";

/**
 * Pieces the search scopes share: the call, the gate, the coverage verdict, and highlighting.
 */

/** `{ok, status, data}` or `{ok:false, status, failure}`. Never throws. */
export async function searchCall(op, { method = "GET", body } = {}) {
  try {
    const r = await fetch(`/api/search/${op}`, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await r.json().catch(() => null);
    if (json?.ok) return { ok: true, status: r.status, data: json.data };
    return {
      ok: false,
      status: r.status,
      failure: json ?? { reason: "offline", detail: "The search did not answer." },
    };
  } catch {
    return {
      ok: false,
      status: 0,
      failure: { reason: "offline", detail: "The exchange could not be reached." },
    };
  }
}

/** A failure: a gate from the manifest when it names one, otherwise the server's own words. */
export function Failure({ failure }) {
  if (!failure) return null;
  const gateKey = failure.reason === "unauthenticated" ? "no-session" : failure.blockedBy;
  const gate = gateKey ? GATES[gateKey] : null;
  if (gate) {
    return (
      <Panel label={gate.title}>
        <p className="text-sm leading-relaxed text-muted">{gate.detail}</p>
        {failure.note && <p className="mt-2 text-[12px] leading-relaxed text-muted/80">{failure.note}</p>}
        <GateReference gate={gate} className="mt-3 text-[11px] text-muted/50" />
      </Panel>
    );
  }
  return (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-[13px] leading-relaxed text-amber-200/90">
      {failure.detail ?? failure.reason}
    </div>
  );
}

const VERDICTS = {
  covered: {
    label: "Covered",
    look: "border-emerald-500/40 bg-emerald-500/10 text-emerald-200",
    gloss: "One passage holds every word you searched for.",
  },
  partial: {
    label: "Partial",
    look: "border-amber-500/40 bg-amber-500/10 text-amber-200",
    gloss: "Most of what you asked came back, but no single passage holds all of it.",
  },
  declined: {
    label: "Declined",
    look: "border-red-500/40 bg-red-500/10 text-red-200",
    gloss: "The words that carry your question did not come back. What is shown is not an answer to it.",
  },
};

/**
 * The coverage verdict, with the words that did and did not come back. A declined search is
 * shown as declined, above its results, so a near-miss is never read as an answer.
 */
export function Coverage({ coverage, corpusName }) {
  if (!coverage) return null;
  const v = VERDICTS[coverage.verdict] ?? VERDICTS.declined;
  const terms = coverage.terms ?? [];
  return (
    <div className="rounded-xl border border-border bg-surface/40 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] uppercase tracking-widest ${v.look}`}>
          {v.label}
        </span>
        <span className="text-[13px] text-muted">{v.gloss}</span>
      </div>
      {terms.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {terms.map((t) => {
            const absent = t.df === 0;
            const back = t.inResults ?? t.in_results;
            return (
              <span
                key={t.term}
                title={
                  absent
                    ? `${corpusName ?? "The corpus"} never uses this word`
                    : back
                      ? "In at least one result"
                      : `${corpusName ?? "The corpus"} uses it, but no result does`
                }
                className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${
                  absent
                    ? "border-red-500/30 text-red-300/80 line-through"
                    : back
                      ? "border-border text-light"
                      : "border-dashed border-border text-muted"
                }`}
              >
                {t.term}
              </span>
            );
          })}
        </div>
      )}
      {coverage.reason && <p className="mt-2 text-[11px] leading-relaxed text-muted/60">{coverage.reason}</p>}
    </div>
  );
}

function escape(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * `text` with every occurrence of one of `terms` marked, plural included ("band", "bands").
 * Only a plural: a prefix rule marked "note" for the query word "not", and a mark on a word
 * the search did not match says it matched.
 */
export function Highlight({ text, terms }) {
  if (!text) return null;
  const usable = (terms ?? []).filter((t) => t && t.length > 1);
  if (usable.length === 0) return text;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${usable.map(escape).join("|")})(?:e?s)?(?![\\p{L}\\p{N}])`, "giu");
  const out = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(
      <mark key={m.index} className="rounded-sm bg-primary/25 px-0.5 text-light">
        {m[0]}
      </mark>
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
