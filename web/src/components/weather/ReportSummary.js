import { VERDICTS, VERDICT_COLOUR } from "@/lib/gdw/report";
import { bandText } from "@/lib/gdw/units";
import { OPS } from "@/lib/gdw/profile";

/**
 * The report in one screen: where the season stands, and one line per requirement.
 *
 * ⭐ The line leads with what a grower acts on. For a requirement bound to a stage, that is the
 * first hour it is violated. For an every-stage requirement like the spray window, it is the
 * **hours when it is met** — "when can I spray" — because over sixteen days such a requirement is
 * nearly always violated somewhere, and "violated" alone says nothing a grower can use.
 *
 * ⚠️ The counts bar shows hours, not probability. Its widths are how many forecast hours fell in
 * each verdict, and the caption says so.
 */
export default function ReportSummary({ report, onSelect }) {
  const { season, source, window } = report;
  const stage = report.profile.stages.find((s) => s.key === season.stage);
  return (
    <div className="space-y-4">
      <p className="text-[13px] leading-relaxed text-light/90">
        {season.state === "in-season" && (
          <>
            Day {season.day} of {season.length} after sowing on {season.sowing} — <b>{stage?.label}</b>.
          </>
        )}
        {season.state === "before-sowing" && (
          <>
            Sowing is on {season.sowing}, in {season.starts_in_days} days. No stage falls in this forecast;
            only requirements that hold at every stage are checked.
          </>
        )}
        {season.state === "after-harvest" && (
          <>
            The season sown on {season.sowing} ended {season.day - season.length} days ago. Change the sowing
            date to check another season.
          </>
        )}{" "}
        The forecast runs {window.hours} hours, {short(window.start)} to {short(window.end)}: {source.model_label},{" "}
        {source.members} members.
      </p>

      <ul className="divide-y divide-border/60 rounded-xl border border-border bg-surface/30">
        {report.verdicts.map((v) => {
          const r = report.profile.requirements.find((x) => x.id === v.requirement);
          const asked = window.hours - v.counts["out-of-window"];
          const met = v.runs.filter((x) => x.verdict === "met").sort((a, b) => b.hours - a.hours);
          return (
            <li key={v.requirement} className="px-4 py-3">
              <button
                type="button"
                className="flex w-full items-start justify-between gap-4 text-left"
                onClick={() => onSelect?.({ requirement: v.requirement })}
              >
                <span>
                  <span className="text-sm text-light/90">{r.label}</span>
                  <span className="block text-[12px] text-muted/70">
                    {threshold(r)}
                    {r.stages === "any" ? " · every stage" : ` · ${r.stages.length} stage${r.stages.length > 1 ? "s" : ""}`}
                  </span>
                </span>
                <Chip verdict={v.verdict} />
              </button>
              {asked > 0 && (
                <>
                  <Bar counts={v.counts} total={asked} />
                  <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
                    {v.first_violation && <>First violated {short(v.first_violation)}. </>}
                    {r.stages === "any" && met.length > 0 && (
                      <>
                        Met in {met.length} stretch{met.length > 1 ? "es" : ""}; longest {met[0].hours} h from{" "}
                        {short(met[0].start)}.{" "}
                      </>
                    )}
                    {v.counts.undecided > 0 && (
                      <>The members disagree in {v.counts.undecided} of {asked} hours. </>
                    )}
                    {v.counts.refused > 0 && <>The engine refused {v.counts.refused} hours. </>}
                  </p>
                </>
              )}
              {asked === 0 && (
                <p className="mt-1 text-[12px] text-muted/60">None of its stages falls in this forecast.</p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] leading-relaxed text-muted/50">
        Bars count forecast hours by verdict. A verdict is about the forecast: met means every member of the
        ensemble keeps to the threshold, which is not a promise that the weather will.
      </p>
    </div>
  );
}

export function Chip({ verdict }) {
  return (
    <span
      className="shrink-0 rounded-full px-2 py-0.5 text-[11px]"
      style={{
        color: verdict === "out-of-window" ? "#8a8a94" : VERDICT_COLOUR[verdict],
        border: `1px solid ${VERDICT_COLOUR[verdict]}`,
      }}
    >
      {verdict.replace(/-/g, " ")}
    </span>
  );
}

function Bar({ counts, total }) {
  return (
    <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-border/40">
      {VERDICTS.filter((v) => v !== "out-of-window").map((v) =>
        counts[v] ? (
          <span
            key={v}
            title={`${counts[v]} h ${v}`}
            style={{ width: `${(100 * counts[v]) / total}%`, background: VERDICT_COLOUR[v] }}
          />
        ) : null
      )}
    </div>
  );
}

export function threshold(r) {
  const t = r.threshold;
  if (r.op === "between") return `${bandText(t.lo, t.hi, t.unit)}`;
  return `${OPS[r.op]} ${r.op === "at-least" ? t.lo : t.hi} ${t.unit}`;
}

/** `Fri 11 Dec 14:00`, in the forecast's own local time (the offset is in the string). */
export function short(iso) {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return `${day} ${m[4]}`;
}
