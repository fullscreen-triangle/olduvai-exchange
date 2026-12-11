import { isUnknown } from "@/lib/silk/cell";
import { cellText, clock, colour, duration, fixed, iso, systemLabel } from "@/lib/gdc/format";

/**
 * One session, as the cells `lib/silk/track.js` reads out of it.
 *
 * # ⭐ The order is the argument
 *
 * What the record rests on comes first, then how much of the journey was corroborated, and only
 * then a distance. A reader who meets "375 – 391 m" before "9 of 9 windows" has read a
 * measurement; one who meets them in this order has read a measurement *and its coverage*, and
 * those are different things to know about a haul.
 *
 * ⚠️ **`carried` is shown only when it differs from `admitted`.** When every window is solved
 * they are the same cell and a second row would be a second number for one fact. When they
 * differ, the row says what the difference is made of — windows no second sensor corroborated —
 * rather than leaving two distances for the reader to reconcile.
 */
export default function TrackSummary({ summary }) {
  const { distance, speed, geometry } = summary;
  const { counts } = distance;
  const admittedKnown = !isUnknown(distance.admitted);
  const sameCell =
    admittedKnown &&
    !isUnknown(distance.carried) &&
    distance.admitted.lo === distance.carried.lo &&
    distance.admitted.hi === distance.carried.hi;

  return (
    <div>
      <p className="mb-4 text-[13px] leading-relaxed text-muted/80">
        This rests on {summary.rests_on}. The engine can say the file&apos;s sensors agree with
        one another; it cannot say the file is a true record of a journey.
      </p>

      <dl className="divide-y divide-border/60 rounded-xl border border-border bg-surface/30 px-5 py-1 text-sm">
        <Row term="Windows corroborated">
          {counts.total === 0 ? (
            "none — the session has no reference geometry to measure along"
          ) : (
            <>
              <span className="text-light/90">
                {counts.solved} of {counts.total}
              </span>
              <span className="text-muted/60">
                {" "}
                — {duration(distance.admittedSeconds)} of {duration(distance.carriedSeconds)}
              </span>
            </>
          )}
        </Row>

        <Row term="Distance, admitted">
          <span className={admittedKnown ? "text-light/90" : ""}>
            {cellText(distance.admitted, "m")}
          </span>
          {!admittedKnown && counts.total > 0 && (
            <span className="text-muted/60">
              {" "}
              — no window had two solutions with disjoint sensor sets
            </span>
          )}
        </Row>

        {!sameCell && counts.total > 0 && (
          <Row term="Distance, carried">
            {cellText(distance.carried, "m")}
            <span className="text-muted/60">
              {" "}
              — includes {counts.total - counts.solved} window
              {counts.total - counts.solved === 1 ? "" : "s"} nothing corroborated
            </span>
          </Row>
        )}

        <Row term="Mean speed, admitted windows">
          {cellText(speed, "m/s", 2)}
          {!isUnknown(speed) && (
            <span className="text-muted/60">
              {" "}
              ({fixed(speed.lo * 3.6, 1)} – {fixed(speed.hi * 3.6, 1)} km/h)
            </span>
          )}
        </Row>

        <Row term="Elapsed">
          {duration(summary.seconds)}
          <span className="text-muted/60"> — from {iso(summary.start)}</span>
        </Row>

        {geometry && (
          <Row term="Reference geometry">
            {geometry.kind}, {geometry.basis}
            <span className="text-muted/60">
              {" "}
              — {fixed(geometry.length_m, 0)} m{geometry.closed ? ", closed" : ""}
            </span>
          </Row>
        )}
      </dl>

      <Dwells summary={summary} />
      <Agreement rows={summary.agreement} />
    </div>
  );
}

/**
 * Where a mode change could have happened.
 *
 * ⚠️ The heading says "cannot tell from standing still", not "stops", and the difference is the
 * whole content of `track.js`'s header. A band that includes zero is a statement about what the
 * record resolves. `moved at most` is the size of what could have happened unseen.
 */
function Dwells({ summary }) {
  const { dwells, distance } = summary;
  if (distance.counts.total === 0) return null;

  return (
    <div className="mt-6">
      <Label>Windows the record cannot tell from standing still</Label>
      {dwells.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted">
          None. In every window that has a band, the band excludes zero — every distance the
          sensors support is movement.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface/30">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-widest text-muted/60">
              <tr className="border-b border-border/60">
                <th className="px-4 py-2.5 font-normal">From</th>
                <th className="px-4 py-2.5 font-normal">For</th>
                <th className="px-4 py-2.5 font-normal">Moved at most</th>
                <th className="px-4 py-2.5 font-normal">Near</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 tabular-nums text-muted">
              {dwells.map((d) => (
                <tr key={d.t0}>
                  <td className="px-4 py-2.5 text-light/90">{clock(d.t0)}</td>
                  <td className="px-4 py-2.5">
                    {duration(d.seconds)}
                    <span className="text-muted/50"> · {d.windows} win</span>
                  </td>
                  <td className="px-4 py-2.5">{fixed(d.movedAtMostM, 0)} m</td>
                  <td className="px-4 py-2.5">
                    {d.at ? (
                      <>
                        {fixed(d.at.latitude, 5)}, {fixed(d.at.longitude, 5)}
                        <span className="text-muted/50">
                          {" "}
                          ± {fixed(d.at.alongM, 0)} m along, {fixed(d.at.crossM, 0)} m across
                        </span>
                      </>
                    ) : (
                      "–"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dwells.length > 0 && (
        <p className="mt-2 text-[12px] leading-relaxed text-muted/60">
          Each row is a place a load could have changed vehicle without the record showing it —
          not evidence that one did. Times are UTC.
        </p>
      )}
    </div>
  );
}

/**
 * What the decision procedure did with each system's solutions.
 *
 * ⚠️ `declined` is not "wrong" — see `systemAgreement` in `track.js`. The caption says what the
 * column counts and leaves the diagnosis to the reader, who knows which sensor was on which
 * vehicle and the table does not.
 */
function Agreement({ rows }) {
  if (!rows.length) return null;
  return (
    <div className="mt-6">
      <Label>How each system&apos;s solutions were used</Label>
      <div className="overflow-x-auto rounded-xl border border-border bg-surface/30">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] uppercase tracking-widest text-muted/60">
            <tr className="border-b border-border/60">
              <th className="px-4 py-2.5 font-normal">System</th>
              <th className="px-4 py-2.5 text-right font-normal">Corroborating</th>
              <th className="px-4 py-2.5 text-right font-normal">Declined</th>
              <th className="px-4 py-2.5 text-right font-normal">Open</th>
              <th className="px-4 py-2.5 text-right font-normal">Offered</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60 tabular-nums text-muted">
            {rows.map((r) => (
              <tr key={r.system}>
                <td className="px-4 py-2.5 text-light/90">
                  <span
                    className="mr-2 inline-block h-2 w-2 rounded-full align-middle"
                    style={{ background: colour(r.system) }}
                  />
                  {systemLabel(r.system)}
                </td>
                <td className="px-4 py-2.5 text-right">{r.corroborating}</td>
                <td className="px-4 py-2.5 text-right">{r.declined}</td>
                <td className="px-4 py-2.5 text-right">{r.open}</td>
                <td className="px-4 py-2.5 text-right">{r.offered}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-muted/60">
        A declined solution was disjoint from a set the others agreed on. That is a finding about
        an instrument or a model&apos;s parameters — a pace model fitted to a runner will be
        declined on a lorry — and it is not a ruling on which sensor is right.
      </p>
    </div>
  );
}

function Row({ term, children }) {
  return (
    <div className="flex justify-between gap-6 py-2.5">
      <dt className="shrink-0 text-muted/70">{term}</dt>
      <dd className="text-right text-muted">{children}</dd>
    </div>
  );
}

function Label({ children }) {
  return (
    <p className="mb-2 text-[11px] uppercase tracking-widest text-muted/70">{children}</p>
  );
}
