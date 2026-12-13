import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import TrackWorkbench from "@/components/tracks/TrackWorkbench";
import { findEntry } from "@/lib/navigation";

/**
 * Recorded journeys, analysed in the browser.
 *
 * # ⚠️ Why this page does not use `RailPage`
 *
 * Every other rail page is `<RailPage>{(data) => …}</RailPage>`: fetch the entry's endpoint,
 * render the gate it names or the data it returns. That shape assumes the page's content comes
 * from a route. This one's does not — the engine runs in this tab on files the participant
 * drops, and `lib/gdc/engine.js` explains why no route may see them.
 *
 * ⭐ So there is no endpoint to be blocked and no gate to render, and wrapping the workbench in
 * `RailPage` would have meant inventing a route whose only job was to answer `{ok: true}` so
 * the children would mount. A route that exists to satisfy a component is the BFF equivalent of
 * a placeholder. The frame is reproduced instead — same layout, same heading from the same
 * manifest entry, same agent instance at the foot — and the manifest entry carries `api: null`
 * to say so in the one place a reader would look.
 *
 * ⚠️ The entry also carries `blockedBy: null`. `lib/ai/agents.js` tells the assistant *"this
 * page has no data"* whenever a gate is named, which is right for a blocked rail and would be
 * false here: the participant may be looking at a fully analysed journey.
 */
export default function Page() {
  const entry = findEntry("/dashboard/tracks");

  return (
    <DashboardLayout title={entry.label}>
      <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-4 pb-24 pt-24 sm:px-8 sm:pt-32">
        <div className="animate-fade-in">
          <h1 className="text-2xl font-normal tracking-tight text-light">{entry.label}</h1>
          <p className="mt-1.5 text-sm text-muted">{entry.blurb}</p>

          <div className="mt-8">
            <TrackWorkbench />
          </div>

          <div className="mt-12 border-t border-border/60 pt-8">
            <h2 className="mb-4 text-[11px] uppercase tracking-widest text-muted/70">
              Ask about tracks
            </h2>
            <Assistant placeholder="Ask about tracks" />
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
