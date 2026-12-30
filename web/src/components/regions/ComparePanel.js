import { useEffect, useMemo, useState } from "react";

import { centroid, encloses, formatArea, measure, moveTo, relate } from "@/lib/regions/helicopter/index.js";
import { VARIABLES, between, byMonth, calendarOf, compareCycles, composedYear, decompose } from "@/lib/regions/project";
import { BandChart, RangeChart, SERIES, fmt } from "./charts";
import { WEATHER_FROM_YEAR, readHistory } from "./history";
import { MONTH_TICKS, PEAK_WORDS, thin, yearsBetween } from "./ProjectPanel";

/**
 * One region set against another, or against itself in another period.
 *
 * Both are taken apart into the year's cycle by the same method (`lib/regions/project.js`), and
 * the cycles are compared: means, swings and the dates of peak and trough, each with its
 * interval. On the map, the first region can be laid over the second at the same size, so the
 * ground each covers can be seen side by side.
 */

const QUANTITY = { mean: "mean", swing: "swing, peak to trough", peak: "peak", trough: "trough" };

export default function ComparePanel({ features, selectedId, onGhost }) {
  const thisYear = new Date().getUTCFullYear();
  const usable = features.filter((f) => f.geometry.type !== "LineString" || f.geometry.coordinates.length >= 2);
  const [aId, setA] = useState(selectedId ?? usable[0]?.id ?? "");
  const [bId, setB] = useState(selectedId ?? usable[0]?.id ?? "");
  const [variable, setVariable] = useState("temperature");
  const greenness = VARIABLES[variable].source === "greenness";
  const half = Math.floor((WEATHER_FROM_YEAR + thisYear - 1) / 2);
  const [pa, setPa] = useState({ from: WEATHER_FROM_YEAR, to: half });
  const [pb, setPb] = useState({ from: half + 1, to: thisYear - 1 });
  const [lay, setLay] = useState(false);
  const [run, setRun] = useState({ status: "idle" });

  const a = usable.find((f) => f.id === aId) ?? null;
  const b = usable.find((f) => f.id === bId) ?? null;
  const same = a && b && a.id === b.id;

  // One region in two periods, or two regions over one period, unless the participant says otherwise.
  useEffect(() => {
    const first = greenness ? thisYear - 3 : WEATHER_FROM_YEAR;
    const last = greenness ? thisYear : thisYear - 1;
    const mid = Math.floor((first + last) / 2);
    if (same) {
      setPa({ from: first, to: mid });
      setPb({ from: mid + 1, to: last });
    } else {
      setPa({ from: first, to: last });
      setPb({ from: first, to: last });
    }
    setRun({ status: "idle" });
  }, [same, greenness, thisYear]);

  useEffect(() => {
    if (!features.some((f) => f.id === aId) && usable[0]) setA(usable[0].id);
    if (!features.some((f) => f.id === bId) && usable[0]) setB(usable[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [features]);

  // The first region laid over the second, at the same size.
  const overlay = useMemo(() => {
    if (!a || !b || same) return null;
    const moved = moveTo(a, centroid(b.geometry));
    if (!encloses(a) || !encloses(b)) return { moved, relation: null, here: null };
    return { moved, relation: relate(moved, b), here: relate(a, b) };
  }, [a, b, same]);

  useEffect(() => {
    onGhost(lay && overlay ? overlay.moved : null);
  }, [lay, overlay, onGhost]);
  useEffect(() => () => onGhost(null), [onGhost]);

  const compare = async () => {
    setRun({ status: "loading", progress: "Reading…" });
    try {
      const greennessYears = yearsBetween(Math.min(pa.from, pb.from), Math.max(pa.to, pb.to));
      const ha = await readHistory(a, variable, { greennessYears, onProgress: (p) => setRun({ status: "loading", progress: `${a.properties.label}: ${p}` }) });
      const hb = same ? ha : await readHistory(b, variable, { greennessYears, onProgress: (p) => setRun({ status: "loading", progress: `${b.properties.label}: ${p}` }) });
      setRun({ status: "ready", ha, hb, pa: { ...pa }, pb: { ...pb }, labels: [a.properties.label, b.properties.label] });
    } catch (e) {
      setRun({ status: "failed", why: e.message });
    }
  };

  const view = useMemo(() => {
    if (run.status !== "ready") return null;
    const da = decompose(between(run.ha.samples, run.pa.from, run.pa.to), { variable });
    const db = decompose(between(run.hb.samples, run.pb.from, run.pb.to), { variable });
    if (da.needs || db.needs) return { needs: da.needs ?? db.needs };
    const name = (label, p) => (same ? `${p.from}–${p.to}` : `${label}, ${p.from}–${p.to}`);
    const sa = { key: "a", label: name(run.labels[0], run.pa), colour: SERIES[0] };
    const sb = { key: "b", label: name(run.labels[1], run.pb), colour: SERIES[1] };
    return {
      rows: compareCycles(da, db),
      cycles: [
        { ...sa, curve: composedYear(da).map((p) => ({ x: p.pos, value: p.value, low: p.low, high: p.high })), dots: thin(between(run.ha.samples, run.pa.from, run.pa.to)).slice(0, 1200) },
        { ...sb, curve: composedYear(db).map((p) => ({ x: p.pos, value: p.value, low: p.low, high: p.high })), dots: thin(between(run.hb.samples, run.pb.from, run.pb.to)).slice(0, 1200) },
      ],
      months: [
        { ...sa, months: byMonth(variable, run.ha.series, run.pa.from, run.pa.to) },
        { ...sb, months: byMonth(variable, run.hb.series, run.pb.from, run.pb.to) },
      ],
      names: [sa.label, sb.label],
      // Two regions read in the very same cells of a source are one reading, not two.
      oneCell: !same && run.ha.cellKeys.length === run.hb.cellKeys.length && run.ha.cellKeys.every((k) => run.hb.cellKeys.includes(k)),
    };
  }, [run, variable, same]);

  if (!usable.length) return <p className="x-muted">Draw a region first. Two regions can then be compared, or one region with itself in two periods.</p>;
  const v = VARIABLES[variable];
  const yearOptions = greenness ? yearsBetween(2000, thisYear) : yearsBetween(WEATHER_FROM_YEAR, thisYear - 1);
  const period = (p, set, label) => (
    <span style={{ display: "inline-flex", gap: "0.3rem", alignItems: "center" }}>
      <select className="x-in" aria-label={`${label}: first year`} value={p.from} onChange={(e) => set({ ...p, from: Math.min(Number(e.target.value), p.to) })}>
        {yearOptions.map((y) => (
          <option key={y}>{y}</option>
        ))}
      </select>
      <span className="x-muted">to</span>
      <select className="x-in" aria-label={`${label}: last year`} value={p.to} onChange={(e) => set({ ...p, to: Math.max(Number(e.target.value), p.from) })}>
        {yearOptions.map((y) => (
          <option key={y}>{y}</option>
        ))}
      </select>
    </span>
  );
  const pick = (value, set, label, colour) => (
    <label style={{ display: "grid", gap: "0.2rem" }}>
      <span className="x-name" style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center" }}>
        <span aria-hidden style={{ width: 10, height: 10, borderRadius: 5, background: colour, display: "inline-block" }} />
        {label}
      </span>
      <select className="x-in" value={value} onChange={(e) => set(e.target.value)}>
        {usable.map((f) => (
          <option key={f.id} value={f.id}>
            {f.properties.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
        <div style={{ display: "grid", gap: "0.4rem" }}>
          {pick(aId, setA, "first", SERIES[0])}
          {period(pa, setPa, "first")}
        </div>
        <div style={{ display: "grid", gap: "0.4rem" }}>
          {pick(bId, setB, "second", SERIES[1])}
          {period(pb, setPb, "second")}
        </div>
      </div>
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "end", marginTop: "0.6rem", flexWrap: "wrap" }}>
        <label style={{ display: "grid", gap: "0.2rem" }}>
          <span className="x-name">quantity</span>
          <select className="x-in" value={variable} onChange={(e) => setVariable(e.target.value)}>
            {Object.entries(VARIABLES).map(([k, x]) => (
              <option key={k} value={k}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="x-btn x-primary" onClick={compare} disabled={!a || !b || run.status === "loading"}>
          Compare
        </button>
      </div>
      <p className="x-muted" style={{ fontSize: "0.82rem", margin: "0.5rem 0 0" }}>
        {same ? "One region with itself: the same readings, cut into two periods." : "Two regions, each read at points inside it, each over its own period."}
      </p>

      {overlay && (
        <div style={{ marginTop: "0.8rem", borderTop: "1px solid var(--line)", paddingTop: "0.6rem" }}>
          <label style={{ display: "inline-flex", gap: "0.4rem", alignItems: "center" }}>
            <input type="checkbox" checked={lay} onChange={(e) => setLay(e.target.checked)} />
            Lay {a.properties.label} over {b.properties.label} on the map, at the same size
          </label>
          {overlay.relation && (
            <p style={{ margin: "0.4rem 0 0" }}>
              {a.properties.label} is {formatArea(overlay.relation.a)}, {b.properties.label} is {formatArea(overlay.relation.b)}. Laid on {b.properties.label}, {a.properties.label} covers {pct(overlay.relation.of_b)} of it, and {pct(overlay.relation.of_a)} of {a.properties.label} falls inside.
              {overlay.here.both.high > 0 ? ` Where they are drawn, they share ${formatArea(overlay.here.both.low)} to ${formatArea(overlay.here.both.high)}.` : " Where they are drawn, they share no ground."}
            </p>
          )}
          <p className="x-muted" style={{ fontSize: "0.8rem", margin: "0.3rem 0 0" }}>Shared ground is counted on a grid, so it is given as the least and the most it can be.</p>
        </div>
      )}

      {run.status === "loading" && <p className="x-muted">{run.progress}</p>}
      {run.status === "failed" && <p className="x-muted">Nothing could be compared: {run.why}</p>}
      {view?.needs && <p className="x-muted">The readings do not fix a cycle: {view.needs}.</p>}
      {view && !view.needs && (
        <div style={{ display: "grid", gap: "1.2rem", marginTop: "1rem" }}>
          {view.oneCell && (
            <p style={{ margin: 0 }}>
              <strong>Both regions fall in the same cells of the source</strong>, so for this quantity they are one reading and cannot differ here. Weather is on a grid of about 7.8 km; greenness separates ground 250 m apart.
            </p>
          )}
          <section>
            <h3 className="x-h2">The two years, taken apart</h3>
            <BandChart series={view.cycles} unit={v.unit} xDomain={[0, 365.2422]} xTicks={MONTH_TICKS} formatX={calendarOf} ariaLabel={`${v.label}: two cycles`} />
          </section>
          <section>
            <h3 className="x-h2">Cycle against cycle</h3>
            <table className="x-table">
              <thead>
                <tr>
                  <th />
                  <th>{view.names[0]}</th>
                  <th>{view.names[1]}</th>
                  <th className="x-num">second less first</th>
                  <th>the intervals</th>
                </tr>
              </thead>
              <tbody>
                {view.rows.map((r) => {
                  const date = r.quantity === "peak" || r.quantity === "trough";
                  const words = PEAK_WORDS[variable];
                  const show = (q) => (date ? `${calendarOf(q.value)}${q.low == null ? "" : ` ± ${Math.round((q.high - q.low) / 2)} d`}` : `${fmt(q.value, v.unit)}${q.low == null ? "" : ` (${fmt(q.low, v.unit)} to ${fmt(q.high, v.unit)})`}`);
                  return (
                    <tr key={r.quantity}>
                      <th style={{ fontWeight: 400, textAlign: "left" }}>{r.quantity === "peak" ? words[0] : r.quantity === "trough" ? words[1] : QUANTITY[r.quantity]}</th>
                      <td>{show(r.a)}</td>
                      <td>{show(r.b)}</td>
                      <td className="x-num">{date ? `${r.diff > 0 ? "+" : ""}${Math.round(r.diff)} days` : `${r.diff > 0 ? "+" : ""}${fmt(r.diff, v.unit)}`}</td>
                      <td>{r.verdict === "differ" ? <strong>do not overlap</strong> : "overlap"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="x-muted" style={{ fontSize: "0.8rem" }}>
              &quot;Do not overlap&quot; means the two intervals of two standard errors are apart. Those intervals treat neighbouring readings as independent and are narrower than the truth, so a gap that is small against the band about each cycle is weak evidence.
            </p>
          </section>
          <section>
            <h3 className="x-h2">Month by month</h3>
            <RangeChart series={view.months} unit={v.unit} ariaLabel={`${v.label} by month, both`} />
          </section>
        </div>
      )}
    </div>
  );
}

const pct = (i) => (Math.abs(i.high - i.low) < 0.005 ? `${Math.round(i.low * 100)}%` : `${Math.round(i.low * 100)}% to ${Math.round(i.high * 100)}%`);
