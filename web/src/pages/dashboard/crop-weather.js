import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import CropWeather from "@/components/weather/CropWeather";
import WeatherTools from "@/components/weather/WeatherTools";
import { findEntry } from "@/lib/navigation";

/**
 * A grower's weather needs as a profile, and the forecast projected onto it.
 *
 * ⚠️ Not a `RailPage`, for the reason `tracks.js` gives: the engine runs in this tab, so there is no
 * endpoint to be blocked and no gate to render, and the manifest entry carries `api: null` to say
 * so. The frame is the same — layout, heading from the manifest, the assistant at the foot.
 *
 * ⭐ Wider than the other pages (`max-w-7xl`). The projection workbench is three columns side by
 * side, and the point of it is reading across them; at the usual `max-w-3xl` they would stack and
 * the link between an hour and its verdicts would be a scroll apart.
 */
export default function Page() {
  const entry = findEntry("/dashboard/crop-weather") ?? { label: "Crop weather", blurb: "" };

  return (
    <DashboardLayout title={entry.label}>
      <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 pb-24 pt-24 sm:px-8 sm:pt-32">
        <div className="animate-fade-in">
          <h1 className="text-2xl font-normal tracking-tight text-light">{entry.label}</h1>
          <p className="mt-1.5 text-sm text-muted">{entry.blurb}</p>

          <div className="mt-8">
            <CropWeather />
          </div>

          {/* ⭐ The engine's whole surface, not only what a crop profile uses. Folded, because a
              grower came for the report; open, it answers any of the 45 tools' questions. */}
          <details className="mt-12 max-w-3xl border-t border-border/60 pt-8">
            <summary className="cursor-pointer text-[11px] uppercase tracking-widest text-muted/70">
              Every tool of the weather engine
            </summary>
            <div className="mt-4">
              <WeatherTools />
            </div>
          </details>

          <div className="mt-12 max-w-3xl border-t border-border/60 pt-8">
            <h2 className="mb-4 text-[11px] uppercase tracking-widest text-muted/70">Ask about crop weather</h2>
            <Assistant placeholder="Ask about crop weather" />
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
