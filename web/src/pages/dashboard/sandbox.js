import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import Sandbox from "@/components/Sandbox";

/**
 * The sandbox: a small language, run in the page, over what this participant has actually
 * observed.
 *
 * # ⭐ What this is, and which note asked for it
 *
 * `notes/40-framework-implementation.md` §3.2 and step 6. Two donor trees each grew a
 * declarative language with a cumulative state and a visual output, and the note's verdict is
 * *one* sandbox running both. This page is that sandbox, with the first of the two grammars —
 * CyneScript, from sighthound — registered; `lib/script/registry.js` is where the second goes.
 *
 * # ⚠️ What it replaces
 *
 * The donor's sandbox page (`moriarty/src/pages/cynegeticus.js`) matched its scripts line by
 * line: it placed its satellites with `Math.random`, read a latitude straight off the first
 * component of an `S(…)` triple (`lat = sk · 180 − 90`), and printed beside it an accuracy
 * drawn from `Math.random`. A second interpreter next to it, which nothing imports, started
 * every script in Munich. Every one of those outputs looked like a result.
 *
 * ⭐ Here the same verbs parse, and each one does one of three things that the page labels: it
 * computes from data that was really loaded, it asks a route this application already serves,
 * or it **declines** — with the reason, the audit that established it, and what is offered
 * instead. The fifth tutorial is mostly declines, and it is the one worth reading.
 *
 * # ⚠️ Why this page is not a `RailPage`
 *
 * `RailPage` fetches the route named in its manifest entry and renders either the data or the
 * gate that blocks it. This page has no single route and no gate: the engine is in the bundle
 * and runs with nothing loaded at all — a script then reports, statement by statement, what
 * it could not ask. So it takes the same frame `RailPage` draws and mounts the same assistant
 * beneath it, and leaves out the fetch that would have nothing to fetch.
 *
 * ⚠️ Wider than a rail page (`max-w-5xl` against `max-w-2xl`) because an editor beside its
 * results needs two columns. Below `lg` the columns stack and the page reads top to bottom.
 */
export default function Page() {
  return (
    <DashboardLayout title="Sandbox">
      <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-4 pb-24 pt-24 sm:px-8 sm:pt-32">
        <div className="animate-fade-in">
          <h1 className="text-2xl font-normal tracking-tight text-light">Sandbox</h1>
          <p className="mt-1.5 text-sm text-muted">
            Scripts over your own position, sky, weather and tracks — every line answered, or
            declined with its reason
          </p>

          <div className="mt-8">
            <Sandbox />
          </div>

          {/* The same assistant every rail page mounts, at the width it has everywhere else. */}
          <div className="mx-auto mt-12 max-w-2xl border-t border-border/60 pt-8">
            <h2 className="mb-4 text-[11px] uppercase tracking-widest text-muted/70">
              Ask about the sandbox
            </h2>
            <Assistant placeholder="Ask about the sandbox" />
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
