import { useEffect, useMemo, useState } from "react";

import { formatArea, measure } from "@/lib/regions/helicopter/index.js";
import { VARIABLES, ahead, analogue, between, byMonth, calendarOf, composedYear, dateOf, dayOf, decompose, newestAgainst, positionOf } from "@/lib/regions/project";
import { BandChart, MembersStrip, RangeChart, SERIES, fmt } from "./charts";
import { MAX_POINTS, WEATHER_FROM_YEAR, readHistory } from "./history";

/**
 * History projected onto one region: the year's cycle, the months, and what lies ahead.
 *
 * The method is `lib/regions/project.js`: decompose the region's readings into the year's
 * cycle and a measured band, compose them for any date, and set the coming weeks beside each
 * past year's.
 */

export const MONTH_TICKS = Array.from({ length: 12 }, (_, m) => ({ at: positionOf(dayOf(`2001-${String(m + 1).padStart(2, "0")}-01`)), label: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m] }));

/** At most this many samples are drawn as dots; the fit uses all of them. */
const MAX_DOTS = 2500;

export const thin = (samples) => {
  const step = Math.max(1, Math.ceil(samples.length / MAX_DOTS));
  return samples.filter((_, i) => i % step === 0).map(([t, v]) => [positionOf(t), v]);
};

export const PEAK_WORDS = { temperature: ["warmest", "coolest"], tmax: ["hottest days", "mildest days"], tmin: ["warmest nights", "coldest nights"], rain: ["wettest", "driest"], et0: ["most demanding", "least demanding"], greenness: ["greenest", "least green"] };

export function yearsBetween(a, b) {
  const out = [];
  for (let y = a; y <= b; y += 1) out.push(y);
  return out;
}

/** The cycle's facts as table rows. */
export function CycleFacts({ dec, variable, extra = [] }) {
  const v = VARIABLES[variable];
  const c = dec.cycle;
  const band = (q) => (q.low == null ? "" : ` (${fmt(q.low, v.unit)} to ${fmt(q.high, v.unit)})`);
  const days = (q) => (q.low == null ? "" : `, ± ${Math.round((q.high - q.low) / 2)} days`);
  const [hi, lo] = PEAK_WORDS[variable];
  const rows = [
    ["mean", `${fmt(c.mean.value, v.unit)}${band(c.mean)}`],
    ["swing, peak to trough", `${fmt(c.swing.value, v.unit)}${band(c.swing)}`],
    [hi, `${calendarOf(c.peak.value)}${days(c.peak)}`],
    [lo, `${calendarOf(c.trough.value)}${days(c.trough)}`],
    ["band about the cycle", `${fmt(dec.band.low, v.unit)} to ${fmt(dec.band.high, v.unit)}: four samples in five lay this close`],
    ["samples fitted", `${dec.n.toLocaleString("en-GB")}`],
    ...extra,
  ];
  return (
    <table className="x-table" style={{ maxWidth: "40rem" }}>
      <tbody>
        {rows.map(([k, val]) => (
          <tr key={k}>
            <th style={{ fontWeight: 400, color: "var(--muted)", textAlign: "left", paddingRight: "1rem" }}>{k}</th>
            <td>{val}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function ProjectPanel({ feature }) {
  const now = new Date();
  const thisYear = now.getUTCFullYear();
  const [variable, setVariable] = useState("temperature");
  const greenness = VARIABLES[variable].source === "greenness";
  const [years, setYears] = useState({ from: WEATHER_FROM_YEAR, to: thisYear - 1 });
  const [span, setSpan] = useState(90);
  const [greenPoints, setGreenPoints] = useState(1);
  const [run, setRun] = useState({ status: "idle" });

  // Greenness is read year by year from a slow public service, so it starts with three years.
  useEffect(() => {
    setYears(greenness ? { from: thisYear - 2, to: thisYear } : { from: WEATHER_FROM_YEAR, to: thisYear - 1 });
    setRun({ status: "idle" });
  }, [greenness, thisYear]);
  useEffect(() => setRun({ status: "idle" }), [feature?.id, variable]);

  const read = async () => {
    setRun({ status: "loading", progress: "Choosing points inside the region…" });
    try {
      const history = await readHistory(feature, variable, { greennessYears: yearsBetween(years.from, years.to), greennessPoints: greenPoints, onProgress: (p) => setRun({ status: "loading", progress: p }) });
      setRun({ status: "ready", history, years: { ...years } });
    } catch (e) {
      setRun({ status: "failed", why: e.message });
    }
  };

  const view = useMemo(() => {
    if (run.status !== "ready") return null;
    const { history } = run;
    const samples = greenness ? history.samples : between(history.samples, run.years.from, run.years.to);
    const dec = decompose(samples, { variable });
    if (dec.needs) return { needs: dec.needs };
    const today = dayOf(now.toISOString());
    return {
      dec,
      samples,
      year: composedYear(dec).map((p) => ({ x: p.pos, value: p.value, low: p.low, high: p.high })),
      months: byMonth(variable, history.series, run.years.from, run.years.to),
      ahead: ahead(dec, today, 120).map((p) => ({ x: p.day, value: p.value, low: p.low, high: p.high })),
      newest: newestAgainst(dec, history.samples),
      analogue: greenness ? null : analogue(variable, history.series.filter((s) => s.day >= dayOf(`${run.years.from}-01-01`)), today, span),
    };
    // `now` is read once per render; the view depends on the run and the span.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, span, variable, greenness]);

  if (!feature) return <p className="x-muted">Select a region on the map or in the list, then project its history here.</p>;
  const v = VARIABLES[variable];
  const m = measure(feature);
  const startOptions = greenness ? yearsBetween(2000, thisYear) : yearsBetween(WEATHER_FROM_YEAR, thisYear - 1);

  return (
    <div>
      <p style={{ margin: "0 0 0.6rem" }}>
        <strong>{feature.properties.label}</strong> <span className="x-muted">{m.area_m2 != null ? formatArea(m.area_m2) : feature.geometry.type === "Point" ? "a point" : "a line"}</span>
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem", alignItems: "end" }}>
        <label style={{ display: "grid", gap: "0.2rem", flex: "1 1 100%" }}>
          <span className="x-name">quantity</span>
          <select className="x-in" value={variable} onChange={(e) => setVariable(e.target.value)}>
            {Object.entries(VARIABLES).map(([k, x]) => (
              <option key={k} value={k}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: "grid", gap: "0.2rem" }}>
          <span className="x-name">from</span>
          <select className="x-in" value={years.from} onChange={(e) => setYears({ ...years, from: Math.min(Number(e.target.value), years.to) })}>
            {startOptions.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <label style={{ display: "grid", gap: "0.2rem" }}>
          <span className="x-name">to</span>
          <select className="x-in" value={years.to} onChange={(e) => setYears({ ...years, to: Math.max(Number(e.target.value), years.from) })}>
            {startOptions.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        {greenness && (
          <label style={{ display: "grid", gap: "0.2rem" }}>
            <span className="x-name">cells read</span>
            <select className="x-in" value={greenPoints} onChange={(e) => setGreenPoints(Number(e.target.value))}>
              {[1, 2, 4].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="x-btn x-primary" onClick={read} disabled={run.status === "loading"}>
          Project onto {feature.properties.label}
        </button>
      </div>
      <p className="x-muted" style={{ fontSize: "0.82rem", margin: "0.5rem 0 0" }}>
        {greenness
          ? `Greenness from Terra and Aqua (250 m cells), every 16 days, each dated by the day it was taken; both satellites are samples of one cycle. The cells are chosen spread over the region. Read for the first time, each satellite's year at each cell takes up to about a minute from a slow public service, so three years at one cell take a few minutes; read again, it is kept.`
          : `A reanalysis on a grid of about 7.8 km (Open-Meteo), read at up to ${MAX_POINTS} points inside the region. A field smaller than a grid cell is one point. Modelled from observations; not a gauge on the field.`}
      </p>

      {run.status === "loading" && <p className="x-muted">{run.progress}</p>}
      {run.status === "failed" && <p className="x-muted">Nothing could be read: {run.why}</p>}
      {view?.needs && <p className="x-muted">The readings do not fix a cycle: {view.needs}.</p>}
      {view && !view.needs && (
        <div style={{ display: "grid", gap: "1.2rem", marginTop: "1rem" }}>
          <section>
            <h3 className="x-h2">The year, taken apart</h3>
            <p className="x-muted" style={{ fontSize: "0.85rem", marginTop: 0 }}>
              {run.years.from}–{run.years.to}. The line is the year&apos;s cycle fitted to every sample; the shade is where four samples in five lay about it; the dots are the samples.
              {run.history.cells > 1 ? ` Read at ${run.history.points.length} points in ${run.history.cells} grid cells; each day is their mean.` : " Read at one point."}
            </p>
            <BandChart series={[{ key: "a", label: feature.properties.label, colour: SERIES[0], curve: view.year, dots: thin(view.samples) }]} unit={v.unit} xDomain={[0, 365.2422]} xTicks={MONTH_TICKS} formatX={calendarOf} ariaLabel={`${v.label}, the year's cycle at ${feature.properties.label}`} />
            <CycleFacts dec={view.dec} variable={variable} />
            <p className="x-muted" style={{ fontSize: "0.8rem" }}>
              The intervals on the mean, swing and dates treat the samples as independent, and neighbouring days are not; they are narrower than the truth. The band about the cycle assumes nothing.
            </p>
          </section>

          <section>
            <h3 className="x-h2">Month by month</h3>
            <p className="x-muted" style={{ fontSize: "0.85rem", marginTop: 0 }}>
              Each year&apos;s {v.agg === "sum" ? "total" : "mean"} for the month: the dot is the median year, the whisker runs from the 10% to the 90% year.
            </p>
            <RangeChart series={[{ key: "a", label: feature.properties.label, colour: SERIES[0], months: view.months }]} unit={v.unit} ariaLabel={`${v.label} by month at ${feature.properties.label}`} />
          </section>

          <section>
            <h3 className="x-h2">Ahead of today</h3>
            {view.newest && (
              <p style={{ marginTop: 0 }}>
                The newest reading, {dateOf(view.newest.day)}, was {fmt(view.newest.value, v.unit)}: <strong>{view.newest.verdict === "inside" ? "inside" : view.newest.verdict}</strong> the band the cycle gives for that day ({fmt(view.newest.low, v.unit)} to {fmt(view.newest.high, v.unit)}).
              </p>
            )}
            <BandChart
              series={[{ key: "a", label: feature.properties.label, colour: SERIES[0], curve: view.ahead }]}
              unit={v.unit}
              xDomain={[view.ahead[0].x, view.ahead[view.ahead.length - 1].x]}
              xTicks={view.ahead.filter((_, i) => i % 6 === 0).map((p) => ({ at: p.x, label: dateOf(p.x).slice(5) }))}
              formatX={(x) => dateOf(x)}
              ariaLabel={`${v.label} composed for the next 120 days`}
            />
            <p className="x-muted" style={{ fontSize: "0.82rem" }}>The cycle carried forward with its band: what the history says of each coming day, not a forecast of the weather.</p>
            {view.analogue && (
              <div style={{ marginTop: "0.8rem" }}>
                <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap" }}>
                  <span>The next</span>
                  <span className="x-seg">
                    {[30, 90, 180].map((d) => (
                      <button key={d} type="button" className={`x-btn ${span === d ? "on" : ""}`} onClick={() => setSpan(d)}>
                        {d} days
                      </button>
                    ))}
                  </span>
                  <span>as each past year had them</span>
                </div>
                {view.analogue.members.length ? (
                  <>
                    <p style={{ margin: "0.5rem 0" }}>
                      {v.agg === "sum" ? "Total" : "Mean"} {v.short.toLowerCase()} over the {span} days from today, in {view.analogue.members.length} past years: median <strong>{fmt(view.analogue.median, v.unit)}</strong>, four years in five between {fmt(view.analogue.p10, v.unit)} and {fmt(view.analogue.p90, v.unit)}.
                    </p>
                    <MembersStrip members={view.analogue.members} median={view.analogue.median} p10={view.analogue.p10} p90={view.analogue.p90} unit={v.unit} ariaLabel="one dot per past year" />
                  </>
                ) : (
                  <p className="x-muted">No past year has these days read.</p>
                )}
              </div>
            )}
          </section>
          {run.history.failures.length > 0 && <p className="x-muted">Not read: {run.history.failures.slice(0, 3).join("; ")}{run.history.failures.length > 3 ? "; …" : ""}</p>}
        </div>
      )}
    </div>
  );
}
