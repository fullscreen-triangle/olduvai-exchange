import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import WitnessBoard from "@/components/witness/WitnessBoard";
import { findEntry } from "@/lib/navigation";

/**
 * A claim, held against the graphs other extensions wrote.
 *
 * # ⭐ Validation through several graphs, not computing
 *
 * Inside the exchange the weather tools work beside kage (video), tsuchi (audio), the track
 * engine and the finance tools. Each already decided what its own evidence supports and wrote it
 * down as bands with the sensors they rest on. This page reads those reports and asks one
 * question of each band: inside the claim, disjoint from it, or neither. A farmer's "hail hit my
 * holding that afternoon" is then witnessed, corroborated, single-sourced, contested,
 * contradicted or unsupported, by independent sources counted the way the extensions count them.
 *
 * # ⚠️ Why this page does not use `RailPage`
 *
 * For the reason `tracks.js` gives: the content comes from files the participant drops, read in
 * this tab, so there is no endpoint to fetch and no gate to render. The frame is reproduced.
 *
 * ⚠️ `findEntry` may return `null` until the manifest carries this route; the page then uses its
 * own title rather than failing to render.
 */
export default function Page() {
  const entry = findEntry("/dashboard/witness") ?? {
    label: "Witness",
    blurb: "Check a claim against the graphs other extensions wrote",
  };

  return (
    <DashboardLayout title={entry.label}>
      <div className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-4 pb-24 pt-24 sm:px-8 sm:pt-32">
        <div className="animate-fade-in">
          <h1 className="text-2xl font-normal tracking-tight text-light">{entry.label}</h1>
          <p className="mt-1.5 text-sm text-muted">{entry.blurb}</p>

          <div className="mt-8">
            <WitnessBoard />
          </div>

          <div className="mt-12 border-t border-border/60 pt-8">
            <h2 className="mb-4 text-[11px] uppercase tracking-widest text-muted/70">Ask about a claim</h2>
            <Assistant placeholder="Ask about a claim" />
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
