/**
 * The published constants: every number a person chose, with its unit and its reason.
 *
 * Note 20: *"Whoever controls Φ_R controls the exchange rates: version it and publish it."*
 * Each set carries the digest of its file, so a reader can tell whether two answers were
 * computed under the same conventions.
 */
import { Panel } from "./ui";

const UNIT = {
  "unit:UNITLESS": "",
  "unit:M": "m",
  "unit:KiloM": "km",
  "unit:MilliSEC": "ms",
  "unit:SEC": "s",
  "unit:DEG": "°",
  "unit:DAY": "days",
  "unit:NUM": "",
};

export default function ConventionsTable({ data }) {
  return (
    <div className="space-y-5">
      {(data.sets ?? []).map((set) => (
        <Panel key={set.name} label={set.name}>
          <p className="text-[12px] leading-relaxed text-muted/70">{set.about}</p>
          <p className="mt-1 text-[11px] text-muted/50">
            {set.file} · <span className="font-mono">{set.sha256?.slice(0, 16)}</span>
          </p>
          <ul className="mt-3 divide-y divide-border/50">
            {(set.entries ?? []).map((e) => (
              <li key={e.name} className="py-2">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="font-mono text-[12px] text-light/90">{e.name}</span>
                  <span className="tabular-nums text-[13px] text-light/90">
                    {e.value}
                    {UNIT[e.unit] ? ` ${UNIT[e.unit]}` : ""}
                  </span>
                </div>
                <p className="mt-0.5 text-[12px] leading-relaxed text-muted/70">{e.rationale}</p>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
    </div>
  );
}
