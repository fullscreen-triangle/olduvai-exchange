/**
 * What `dcat-ap-plus-finance statements` said about one lot, laid out for a person.
 *
 * Four tables, in the order a reader asks: what each step embodies (the lot's cost as it
 * travels), what each party bears, where each claimed step was decided to be, and the levy.
 *
 * ⭐ `true` and `hidden` are the columns most likely to surprise. `hidden` is what a party
 * would not see by tracing its suppliers `ledger_depth` tiers deep, and `downstream` is the
 * outlay of persons and public bodies attributed to the firms they drew on. Both are printed
 * with a sentence, because a column header alone reads as a typo.
 */
import { describeInput, local, regionLabel } from "@/lib/finance/shape";

import { Band, Panel, ReceiptLine, Status, StatusCaption } from "./ui";

const COLUMNS = [
  ["own", "own", "the party's own outlay"],
  ["upstream", "upstream", "embodied in what it drew on, through every tier"],
  ["gate", "gate", "own + upstream: what it hands on"],
  ["downstream", "downstream", "outlay of persons and public bodies attributed to it"],
  ["true", "true", "gate + downstream"],
  ["hidden", "hidden", "what a one-tier ledger would not show"],
];

const REASONS = {
  "nothing-observed": "no evidence bears on the claimed place and window",
  contested: "independent sources disagree about the region",
  "below-resolution": "the claimed point is closer to a boundary than any fix resolves",
  "margin-below-threshold": "too few independent sources to rule out every other region",
};

export default function LotResult({ answer, setup }) {
  const r = answer.result ?? {};
  const base = answer.base;
  const unit = answer.currency;
  const label = (iri) => {
    const a = (r.agents ?? []).find((x) => x.agent === iri);
    return a?.label || local(iri, base);
  };
  const stepLabel = (iri) => {
    const a = (r.activities ?? []).find((x) => x.activity === iri);
    return a?.label || local(iri, base);
  };
  const outlay = Object.keys(r.activities?.[0]?.embodied ?? {})[0];
  const regions = (setup.regions ?? []).map((g) => ({ iri: g.iri, label: g.label }));

  return (
    <div className="space-y-5">
      <Panel label="What each step embodies">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[11px] text-muted/60">
              <th className="pb-2 font-normal">Step</th>
              <th className="pb-2 font-normal">Taken by</th>
              <th className="pb-2 text-right font-normal">Embodied outlay</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {(r.activities ?? []).map((a) => {
              const e = a.embodied?.[outlay];
              return (
                <tr key={a.activity} className="align-top">
                  <td className="py-2 text-light/90">{a.label || local(a.activity, base)}</td>
                  <td className="py-2 text-muted">{label(a.agent)}</td>
                  <td className="py-2 text-right">
                    {e?.declined ? <span className="text-[12px] text-red-300/80">declined: {e.declined}</span> : <Band cell={e} unit={unit} />}
                    {e?.rests_on?.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-amber-200/70">rests on {e.rests_on.map((x) => describeInput(x, base)).join("; ")}</p>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-3 text-[11px] leading-relaxed text-muted/60">
          The embodied outlay of a step is its own outlay plus the share of every earlier
          step&apos;s that its output carries. The last step&apos;s figure is what the lot embodies
          on arrival. A wide band means the quantities entered were wide, not that the arithmetic
          is loose.
        </p>
      </Panel>

      <Panel label="What each party bears">
        {(r.statements ?? []).length === 0 && <p className="text-[13px] text-muted">No firm took part, so no statement is formed — persons and public bodies have none.</p>}
        <div className="space-y-4">
          {(r.statements ?? []).map((st) => (
            <div key={`${st.firm}-${st.dimension}`}>
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-light/90">{label(st.firm)}</span>
                <Status value={st.status} />
              </div>
              <StatusCaption value={st.status} />
              <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3">
                {COLUMNS.map(([key, name, caption]) => (
                  <div key={key} className="text-[12px]" title={caption}>
                    <dt className="text-muted/60">{name}</dt>
                    <dd>
                      <Band cell={st[key]} unit={unit} />
                    </dd>
                  </div>
                ))}
              </dl>
              {st.reasons?.length > 0 && <p className="mt-1 text-[11px] text-amber-200/70">because: {st.reasons.join(", ")}</p>}
              {st.rests_on?.length > 0 && <p className="mt-1 text-[11px] text-amber-200/70">rests on {st.rests_on.map((x) => describeInput(x, base)).join("; ")}</p>}
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-muted/60">
          own · upstream · gate · downstream · true · hidden: {COLUMNS.map(([, , c]) => c).join(" · ")}.
        </p>
      </Panel>

      {(r.places ?? []).length > 0 && (
        <Panel label="Where the claimed steps were">
          <ul className="divide-y divide-border/50">
            {r.places.map((p) => (
              <li key={p.activity} className="py-2.5">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-sm text-light/90">{stepLabel(p.activity)}</span>
                  <span className="text-[12px] text-muted">
                    {p.region ? regionLabel(p.region, regions, setup.outside) : "region undecided"}
                  </span>
                </div>
                {p.reason && <p className="mt-0.5 text-[11px] text-amber-200/70">{REASONS[p.reason] ?? p.reason}</p>}
                <p className="mt-1 text-[12px] text-muted">
                  place <Status value={p.place} /> · window <Status value={p.window} /> · levy applied in{" "}
                  {p.applied.map((x) => regionLabel(x, regions, setup.outside)).join(", ") || "—"}
                </p>
                <p className="mt-1 text-[11px] text-muted/60">
                  {p.sources.length} independent source{p.sources.length === 1 ? "" : "s"}
                  {p.sources.length > 0 && ": "}
                  {p.sources.map((s) => `${s.rows.join(" + ")} (${s.sensors.join(", ")})`).join("; ")}
                  {p.required !== null && ` · ${p.required} needed to rule a region out`}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {r.tax && (
        <Panel label={setup.levy_label ?? "Levy"}>
          <ul className="divide-y divide-border/50">
            {r.tax.liabilities.map((li) => (
              <li key={li.firm} className="py-2.5">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-sm text-light/90">{label(li.firm)}</span>
                  <span className="text-[12px]">
                    <Band cell={li.total} unit={unit} /> <Status value={li.status} />
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-muted/60">
                  own <Band cell={li.own} /> · attributed <Band cell={li.attributed} /> · assessed {li.assessed} {unit}
                  {li.status !== "solved" && " (nothing is assessed unless the liability is solved)"}
                </p>
                {li.rests_on?.length > 0 && <p className="mt-0.5 text-[11px] text-amber-200/70">rests on {li.rests_on.map((x) => describeInput(x, base)).join("; ")}</p>}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] leading-relaxed text-muted/60">
            Persons are never liable: the levy on a person&apos;s step is carried by the firms it drew
            on. Raised <Band cell={r.tax.raised} unit={unit} />, levied <Band cell={r.tax.levied} unit={unit} />, unattributable <Band cell={r.tax.unattributable} unit={unit} />.
          </p>
        </Panel>
      )}

      <ReceiptLine receipt={answer.receipt} />
    </div>
  );
}
