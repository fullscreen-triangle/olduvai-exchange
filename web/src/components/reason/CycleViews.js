import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { placeParam } from "@/lib/profile/store";
import { calendarDay } from "@/lib/cycle/season";
import { LEVEL } from "@/lib/s2/cells";
import { NAMES, REACTIONS } from "@/lib/soil/life";

/**
 * What a reason about cycles shows beside its verdict.
 *
 * - `CaptureViews`: the ground's cells, coloured by what the newest capture read, what was
 *   predicted for it beforehand, which cells fell outside their bands, and what is predicted
 *   for the capture that has not come. They are drawn **on the terrain's own boxes**
 *   (`TerrainCells`), since a capture is summed into those cells. Beneath: how each earlier
 *   prediction did, when the satellites pass, and what a prediction is made of.
 * - `StageViews`: the band earlier seasons give at each day of the season, for greenness and
 *   for the day's swing, with this season's readings and the count laid over them.
 *
 * Both read `made`, the runner's larger results (`lib/reason/cycles.js`), which last as long
 * as the page.
 */

const TimeScene = dynamic(() => import("@/components/time/TimeScene"), { ssr: false });

const TerrainCells = dynamic(() => import("@/components/terrain/TerrainCells"), {
  ssr: false,
  loading: () => <div className="x-scene" aria-busy="true" />,
});

const STATUS_COLOR = { 1: "#4c9a6a", 2: "#6f9bd1", 3: "#d0584a", 4: "#8a8a8a" };
const STATUS_WORD = { 1: "inside its band", 2: "below its band", 3: "above its band", 4: "with no band yet" };
const GREEN_STOPS = [
  [0.05, [140, 109, 63]],
  [0.25, [201, 179, 106]],
  [0.45, [127, 174, 90]],
  [0.65, [47, 125, 59]],
  [0.9, [16, 78, 36]],
];

/** A greenness as a CSS colour: brown where bare, dark green where dense. */
export function greenOf(v) {
  if (v == null || Number.isNaN(v)) return null;
  const x = Math.max(GREEN_STOPS[0][0], Math.min(GREEN_STOPS[GREEN_STOPS.length - 1][0], v));
  for (let i = 1; i < GREEN_STOPS.length; i += 1) {
    const [b, cb] = GREEN_STOPS[i];
    const [a, ca] = GREEN_STOPS[i - 1];
    if (x <= b) {
      const f = (x - a) / (b - a);
      return `rgb(${ca.map((c, k) => Math.round(c + f * (cb[k] - c))).join(", ")})`;
    }
  }
  return null;
}

const GREEN_LEGEND = [0.1, 0.3, 0.5, 0.7].map((v) => ({ color: greenOf(v), text: v.toFixed(1) })).concat([{ color: greenOf(0.9), text: "0.9 greenness" }]);
const STATUS_LEGEND = [
  { color: STATUS_COLOR[1], text: "inside its band" },
  { color: STATUS_COLOR[3], text: "greener than predicted" },
  { color: STATUS_COLOR[2], text: "less green than predicted" },
  { color: STATUS_COLOR[4], text: "no band yet" },
];

const n3 = (x) => (typeof x === "number" && !Number.isNaN(x) ? x.toFixed(3) : "—");
const pct = (x) => `${Math.round(x * 100)}%`;
const when = (iso) => `${new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}, ${iso.slice(11, 19)} UTC`;
const dayText = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const SATELLITE = { "sentinel-2a": "Sentinel-2A", "sentinel-2b": "Sentinel-2B", "sentinel-2c": "Sentinel-2C" };

function useTerrain(place) {
  const [state, setState] = useState({ status: "loading" });
  const at = placeParam(place);
  useEffect(() => {
    let gone = false;
    fetch(`/api/sources/copernicus-glo30?at=${at}`)
      .then((r) => r.json())
      .then((body) => {
        if (gone) return;
        setState(body.ok ? { status: "ready", terrain: body.data.terrain } : { status: "none", why: body.note ?? body.reason ?? "the terrain record could not be read" });
      })
      .catch(() => !gone && setState({ status: "none", why: "the terrain record could not be fetched" }));
    return () => {
      gone = true;
    };
  }, [at]);
  return state;
}

/** The layers a capture run lays on the terrain's cells. */
function captureLayers(out) {
  const layers = [];
  const band = (lo, hi) => (Number.isNaN(lo) ? "no band yet" : `band ${n3(lo)} to ${n3(hi)}`);
  const held = (id, label, what, title) => {
    layers.push({
      id,
      label,
      level: LEVEL,
      legend: STATUS_LEGEND,
      colorOf: (c) => (what.status[c] ? STATUS_COLOR[what.status[c]] : null),
      sayOf: (c) =>
        what.status[c]
          ? `${title}: read ${n3(what.actual[c])}, predicted ${n3(what.predicted[c])} (${band(what.low[c], what.high[c])}): ${STATUS_WORD[what.status[c]]}.`
          : `${title}: this cell was not a clear view.`,
    });
  };
  const n = out.newest;
  held("newest-held", "newest: against its band", n, `Capture of ${dayText(n.time)}`);
  layers.push({
    id: "newest-read",
    label: "newest: read",
    level: LEVEL,
    legend: GREEN_LEGEND,
    colorOf: (c) => greenOf(n.actual[c]),
    sayOf: (c) => (Number.isNaN(n.actual[c]) ? `Capture of ${dayText(n.time)}: this cell was not a clear view.` : `Capture of ${dayText(n.time)}: read ${n3(n.actual[c])}.`),
  });
  layers.push({
    id: "newest-predicted",
    label: "newest: predicted",
    level: LEVEL,
    legend: GREEN_LEGEND,
    colorOf: (c) => greenOf(n.predicted[c]),
    sayOf: (c) => `Predicted for ${dayText(n.time)}, before it was read: ${n3(n.predicted[c])} (${band(n.low[c], n.high[c])}).`,
  });
  if (out.next) {
    const x = out.next;
    layers.push({
      id: "next-predicted",
      label: "next: predicted",
      level: LEVEL,
      legend: GREEN_LEGEND,
      colorOf: (c) => greenOf(x.predicted[c]),
      sayOf: (c) => (Number.isNaN(x.predicted[c]) ? "This cell has been seen too seldom to be predicted." : `Predicted for ${dayText(x.time)}: ${n3(x.predicted[c])} (${band(x.low[c], x.high[c])}).`),
    });
  }
  if (out.happened) {
    held("then-held", "what then came", { ...out.happened, predicted: out.next.predicted, low: out.next.low, high: out.next.high }, `Capture of ${dayText(out.happened.time)}`);
  }
  return layers;
}

export function CaptureViews({ made, slots, place, placeName }) {
  const out = made?.prediction;
  const passes = made?.passes_ahead;
  const ground = useTerrain(place);
  const layers = useMemo(() => (out?.newest ? captureLayers(out) : []), [out]);
  const e = slots.prediction;

  if (!out?.newest) return null;
  const checkedRows = out.rows.filter((r) => r.hit);
  return (
    <>
      <section style={{ marginTop: "1.2rem" }} data-view="capture-cells">
        <h2 className="x-h2">The ground, cell by cell</h2>
        <p className="x-muted x-small">
          The boxes are the terrain&apos;s {out.grid.rows} × {out.grid.cols} cells, at their heights. Choose what they are coloured by: what the newest capture read, what was
          predicted for it before it was read, which cells fell outside their bands, and what is predicted for the capture still to come.
        </p>
        {ground.status === "ready" && <TerrainCells terrain={ground.terrain} place={place} layers={layers} initial={{ level: LEVEL, mode: "newest-held" }} />}
        {ground.status === "loading" && <div className="x-scene" aria-busy="true" />}
        {ground.status === "none" && <p className="x-muted">The cells cannot be drawn: {ground.why}</p>}
        {/* The other half of "predict, then compare": the newest capture held to the one before
            it by kage's change test (note 61), block by block at 10 m, not cell by cell. */}
        {out.newest.before && (
          <p className="x-small" data-view="capture-compare" style={{ marginTop: "0.6rem" }}>
            The newest capture ({dayText(out.newest.time)}) against the one used before it ({dayText(out.newest.before.time)}), block by block from 10 m to 640 m, by
            the change test:{" "}
            <Link href={`/dashboard/change?a=${encodeURIComponent(out.newest.before.id)}&b=${encodeURIComponent(out.newest.id)}`} style={{ color: "var(--accent)" }}>
              Changes
            </Link>{" "}
            ·{" "}
            <Link href={`/dashboard/growth?a=${encodeURIComponent(out.newest.before.id)}&b=${encodeURIComponent(out.newest.id)}`} style={{ color: "var(--accent)" }}>
              Growth
            </Link>
            <span className="x-muted">. A cell outside its band here says the capture was not what the ground&apos;s own past predicted; a certified block there says the two captures differ by more than the satellite, the air and the sun explain.</span>
          </p>
        )}
      </section>

      <section style={{ marginTop: "1.2rem" }} data-view="capture-record">
        <h2 className="x-h2">Each earlier capture, predicted before it was read</h2>
        <p className="x-muted x-small">
          The mean over the ground. The shaded band is what was predicted for a capture from the captures before it; the dot is what it then read. Beneath, the share
          of that capture&apos;s cells that fell outside their own usual range: a tall bar is a day when the ground as a whole did something its cycle did not say.
        </p>
        <BandChart rows={checkedRows} />
      </section>

      <TimeScene out={out} place={place} placeName={placeName ?? "the place"} />

      <section style={{ marginTop: "1.2rem" }} className="x-grid" data-view="capture-how">
        <div>
          <h2 className="x-h2">When the satellites pass</h2>
          <div className="x-scroll">
            <table className="x-table">
              <thead>
                <tr>
                  <th>satellite</th>
                  <th>time of day (UTC)</th>
                  <th className="x-num">captures</th>
                  <th className="x-num">returns checked</th>
                  <th className="x-num">kept its repeat within</th>
                  <th>still returning</th>
                </tr>
              </thead>
              <tbody>
                {(passes?.groups ?? []).map((g) => (
                  <tr key={`${g.platform}-${g.time_of_day}`}>
                    <td>{SATELLITE[g.platform] ?? g.platform}</td>
                    <td>{g.time_of_day}</td>
                    <td className="x-num">{g.captures}</td>
                    <td className="x-num">{g.gaps_checked}</td>
                    <td className="x-num">{g.kept_within_s == null ? "—" : g.kept_within_s > 600 ? `${(g.kept_within_s / 86400).toFixed(1)} days` : `${g.kept_within_s} s`}</td>
                    <td>{g.live ? "yes" : "no"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="x-muted x-small">
            A satellite on a repeating orbit is over the same ground every ten days at the same second. One that has kept that to seconds is used as a clock; one that has
            not is listed and not used.
            {out.happened && e?.due ? ` The capture predicted here was due at ${e.due.slice(11, 23)} and was taken at ${out.happened.time.slice(11, 23)}.` : ""}
          </p>
        </div>
        <div>
          <h2 className="x-h2">What a prediction is made of</h2>
          <dl className="x-facts">
            <dt>the cell&apos;s year</dt>
            <dd>
              a cycle of two harmonics, fitted to every earlier capture of the cell. Over the whole ground it swings {n3(out.year.swing.value)} about a mean of{" "}
              {n3(out.year.mean.value)} and peaks near {calendarDay(out.year.peak.value)}.
            </dd>
            <dt>its latest miss</dt>
            <dd>
              carried forward, fading over {out.tau_days} days. That lifetime left the smallest miss on the first {out.tuned_on} blind predictions (
              {out.tau_tried.map((t) => `${t.tau_days} d: ${n3(t.rms)}`).join(", ")}).
            </dd>
            <dt>rain between</dt>
            <dd>
              {out.rain.used
                ? `used: ${out.rain.days} days of rain ending ${out.rain.before_days} days before a capture moved greenness by ${n3(out.rain.b)} for each natural-log step above the usual (give or take ${n3(2 * out.rain.se)}).`
                : `not used: ${out.rain.why}${out.rain.b != null ? ` (${n3(out.rain.b)}, give or take ${n3(2 * out.rain.se)})` : ""}.`}
            </dd>
            <dt>captures</dt>
            <dd>
              {out.used} used, from {dayText(out.first)}; {out.left_out} left out because fewer than half the cells were a clear view. The first two years are history only;{" "}
              {out.blind} captures after them were predicted blind.
            </dd>
          </dl>
        </div>
      </section>
    </>
  );
}

/** Predicted band and what was read, capture by capture, with the share of cells outside beneath. */
function BandChart({ rows }) {
  if (!rows.length) return <p className="x-muted">No capture has been held to a band yet.</p>;
  const W = 760;
  const H = 250;
  const pad = { l: 44, r: 10, t: 10, b: 22 };
  const barH = 46;
  const plotH = H - pad.t - pad.b - barH - 14;
  const t0 = rows[0].t;
  const t1 = rows[rows.length - 1].t;
  const lo = Math.min(...rows.map((r) => Math.min(r.low, r.actual)));
  const hi = Math.max(...rows.map((r) => Math.max(r.high, r.actual)));
  const x = (t) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - lo) / Math.max(1e-6, hi - lo)) * plotH;
  const area = `${rows.map((r, i) => `${i ? "L" : "M"}${x(r.t).toFixed(1)},${y(r.high).toFixed(1)}`).join(" ")} ${[...rows].reverse().map((r) => `L${x(r.t).toFixed(1)},${y(r.low).toFixed(1)}`).join(" ")} Z`;
  const barTop = pad.t + plotH + 14;
  const ticks = [lo, (lo + hi) / 2, hi];
  const months = [];
  for (let d = new Date(Math.ceil(t0) * 86400000); d.getTime() / 86400000 <= t1; d.setUTCMonth(d.getUTCMonth() + 1, 1)) {
    if (d.getUTCDate() === 1 && d.getUTCMonth() % 3 === 0) months.push(new Date(d));
  }
  return (
    <svg className="x-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${rows.length} captures: the band predicted for each and what it read`}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="x-chart-grid" />
          <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="x-chart-text">{v.toFixed(2)}</text>
        </g>
      ))}
      {months.map((d) => (
        <text key={d.toISOString()} x={x(d.getTime() / 86400000)} y={H - 6} textAnchor="middle" className="x-chart-text">
          {d.toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" })}
        </text>
      ))}
      <path d={area} className="x-chart-band" />
      {rows.map((r) => (
        <g key={r.time}>
          <circle cx={x(r.t)} cy={y(r.actual)} r={3} fill={r.hit === "within" ? STATUS_COLOR[1] : r.hit === "above" ? STATUS_COLOR[3] : STATUS_COLOR[2]}>
            <title>{`${dayText(r.time)}: predicted ${n3(r.low)} to ${n3(r.high)}, read ${n3(r.actual)} (${r.hit})`}</title>
          </circle>
          {r.cells_above != null && (
            <>
              <rect x={x(r.t) - 2} width={4} y={barTop + barH * (1 - r.cells_above - r.cells_below)} height={barH * r.cells_above} fill={STATUS_COLOR[3]}>
                <title>{`${dayText(r.time)}: ${pct(r.cells_above)} of cells above their usual range, ${pct(r.cells_below)} below`}</title>
              </rect>
              <rect x={x(r.t) - 2} width={4} y={barTop + barH * (1 - r.cells_below)} height={barH * r.cells_below} fill={STATUS_COLOR[2]} />
            </>
          )}
        </g>
      ))}
      <line x1={pad.l} x2={W - pad.r} y1={barTop + barH} y2={barTop + barH} className="x-chart-grid" />
      <text x={pad.l - 6} y={barTop + 8} textAnchor="end" className="x-chart-text">100%</text>
      <text x={pad.l - 6} y={barTop + barH} textAnchor="end" className="x-chart-text">0</text>
    </svg>
  );
}

// ── the stage of the season ──────────────────────────────────────────────────────────────

export function StageViews({ made, slots }) {
  const info = made?.season_start;
  const year = slots.year_of_greenness;
  const days = slots.day_cycles;
  const start = slots.season_start;
  if (!info || year?.status !== "derived") return null;
  const current = info.current;
  const origin = info.start ? info.start.mid : null;
  const count = slots.count?.status === "derived" ? slots.count : null;

  return (
    <>
      <section style={{ marginTop: "1.2rem" }} className="x-grid" data-view="stage-cycles">
        <div>
          <h2 className="x-h2">The long cycle: the year</h2>
          <dl className="x-facts">
            <dt>swing</dt>
            <dd>{n3(year.cycle.swing.value)} of greenness between the lowest and the highest of the year ({n3(year.cycle.swing.low)} to {n3(year.cycle.swing.high)})</dd>
            <dt>peak</dt>
            <dd>near {year.peak_day}, give or take {Math.round(year.cycle.peak.high - year.cycle.peak.value)} days</dd>
            <dt>lowest</dt>
            <dd>near {year.trough_day}: a season is counted from there</dd>
            <dt>fitted to</dt>
            <dd>{year.readings.toLocaleString("en")} readings, each at the day it was taken; they lie {n3(year.cycle.sigma)} from the cycle</dd>
          </dl>
        </div>
        <div>
          <h2 className="x-h2">The short cycle: the day</h2>
          {days?.status === "derived" ? (
            <dl className="x-facts">
              <dt>newest period</dt>
              <dd>
                from {days.newest.date}: the surface swung {days.newest.swing} K about {days.newest.mean} K and peaked near {hourText(days.newest.peak_hour)}, through{" "}
                {days.newest.passes} passes
              </dd>
              <dt>periods</dt>
              <dd>
                {days.readings.toLocaleString("en")} with at least three passes ({days.four_pass.toLocaleString("en")} with four); {days.dropped.too_few_passes} had fewer and
                fix no cycle
              </dd>
              <dt>misfit</dt>
              <dd>{days.median_misfit == null ? "—" : `${days.median_misfit} K`}: how far four passes lie from one wave through them, as a median</dd>
            </dl>
          ) : (
            <p className="x-muted">{days?.needs ?? "not read"}</p>
          )}
        </div>
      </section>

      {origin != null ? (
        <>
          <StageChart
            title="Greenness against the day of the season"
            unit=""
            view="stage-colour"
            bandOf={made.stage_by_colour}
            points={made.stage_by_colour?.points}
            count={count}
            slot={slots.stage_by_colour}
            digits={3}
          />
          <StageChart
            title="The day's swing against the day of the season"
            unit=" K"
            view="stage-day"
            bandOf={made.stage_by_day}
            points={made.stage_by_day?.points}
            count={count}
            slot={slots.stage_by_day}
            digits={1}
          />
        </>
      ) : (
        <section style={{ marginTop: "1.2rem" }} data-view="stage-waiting">
          <h2 className="x-h2">This season so far</h2>
          <p className="x-muted x-small">
            Greenness since the year&apos;s low point ({start.season_from}). The line is what it has to stand above, twice running, for the season to have started.
            {start.usual ? ` The shaded days are when the engine puts a start, from ${start.earlier} earlier seasons.` : ""}
          </p>
          <WaitingChart samples={current.samples} from={current.from} threshold={start.threshold} usual={start.usual} />
        </section>
      )}
    </>
  );
}

const hourText = (h) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

function StageChart({ title, unit, view, bandOf, points, count, slot, digits }) {
  if (!bandOf || !slot || slot.status !== "estimated") {
    return (
      <section style={{ marginTop: "1.2rem" }} data-view={view}>
        <h2 className="x-h2">{title}</h2>
        <p className="x-muted">{slot?.needs ? `Needs ${slot.needs}.` : "Not read."}</p>
      </section>
    );
  }
  const steps = bandOf.band.steps;
  const W = 760;
  const H = 210;
  const pad = { l: 48, r: 10, t: 10, b: 24 };
  const s0 = steps[0].s;
  const s1 = steps[steps.length - 1].s;
  const all = [...steps.flatMap((p) => [p.low, p.high]), ...(points || []).map((p) => p[1])];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const x = (s) => pad.l + ((s - s0) / (s1 - s0)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - lo) / Math.max(1e-6, hi - lo)) * (H - pad.t - pad.b);
  const area = `${steps.map((p, i) => `${i ? "L" : "M"}${x(p.s).toFixed(1)},${y(p.high).toFixed(1)}`).join(" ")} ${[...steps].reverse().map((p) => `L${x(p.s).toFixed(1)},${y(p.low).toFixed(1)}`).join(" ")} Z`;
  const fmt = (v) => v.toFixed(digits);
  return (
    <section style={{ marginTop: "1.2rem" }} data-view={view}>
      <h2 className="x-h2">{title}</h2>
      <p className="x-muted x-small">
        The band is what {slot.seasons} earlier seasons read at each day after their start. The green stretches are the days this reading ({fmt(slot.reading)}
        {unit}, {slot.reading_on}) fits; the outlined span is the count on that day ({slot.count_then.low} to {slot.count_then.high}).{" "}
        {slot.fits ? "They meet." : slot.by == null ? "It fits no day." : `They are ${Math.abs(slot.by)} days apart.`}
      </p>
      <svg className="x-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        {[lo, (lo + hi) / 2, hi].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="x-chart-grid" />
            <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="x-chart-text">{fmt(v)}</text>
          </g>
        ))}
        {[0, 60, 120, 180, 240, 300].filter((s) => s >= s0 && s <= s1).map((s) => (
          <text key={s} x={x(s)} y={H - 6} textAnchor="middle" className="x-chart-text">day {s}</text>
        ))}
        <path d={area} className="x-chart-band" />
        {slot.ranges.map((r) => (
          <rect key={r.from} x={x(r.from - 2)} width={Math.max(3, x(r.to + 2) - x(r.from - 2))} y={pad.t} height={H - pad.t - pad.b} fill={STATUS_COLOR[1]} opacity={0.22} />
        ))}
        <rect x={x(slot.count_then.low)} width={Math.max(2, x(slot.count_then.high) - x(slot.count_then.low))} y={pad.t} height={H - pad.t - pad.b} className="x-chart-span" />
        {(points || []).map(([s, v]) => (
          <circle key={`${s}-${v}`} cx={x(Math.max(s0, Math.min(s1, s)))} cy={y(v)} r={3} className="x-chart-dot">
            <title>{`day ${Math.round(s)}: ${fmt(v)}${unit}`}</title>
          </circle>
        ))}
      </svg>
      {count && <p className="x-muted x-small">Counted on today&apos;s date: day {count.today_low} to {count.today_high}.</p>}
    </section>
  );
}

function WaitingChart({ samples, from, threshold, usual }) {
  if (!samples.length) return null;
  const W = 760;
  const H = 190;
  const pad = { l: 48, r: 10, t: 10, b: 24 };
  const s1 = Math.max(120, samples[samples.length - 1][0] - from + 10, usual ? usual.high + 10 : 0);
  const vals = [...samples.map((p) => p[1]), threshold];
  const lo = Math.min(...vals) - 0.02;
  const hi = Math.max(...vals) + 0.02;
  const x = (s) => pad.l + (s / s1) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  return (
    <svg className="x-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Greenness since the year's low point, against what it must stand above to have started">
      {[lo, (lo + hi) / 2, hi].map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="x-chart-grid" />
          <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="x-chart-text">{v.toFixed(2)}</text>
        </g>
      ))}
      {[0, 30, 60, 90, 120, 150, 180].filter((s) => s <= s1).map((s) => (
        <text key={s} x={x(s)} y={H - 6} textAnchor="middle" className="x-chart-text">day {s}</text>
      ))}
      {usual && <rect x={x(usual.low)} width={Math.max(2, x(usual.high) - x(usual.low))} y={pad.t} height={H - pad.t - pad.b} className="x-chart-band" />}
      <line x1={pad.l} x2={W - pad.r} y1={y(threshold)} y2={y(threshold)} className="x-chart-line" />
      {samples.map(([d, v]) => (
        <circle key={d} cx={x(d - from)} cy={y(v)} r={3} className="x-chart-dot">
          <title>{`day ${Math.round(d - from)}: ${v.toFixed(3)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

// ── the ground below ─────────────────────────────────────────────────────────────────────

const band = (x, unit = "") => `${x.mid}${unit} (${x.low} to ${x.high})`;

/**
 * The strata and their heat properties, then the two cycles at each depth: a table, and the
 * swing against depth as a drawing, the day's fading within half a metre and the year's
 * reaching two.
 */
export function WaveViews({ made, slots }) {
  const d = slots.diffusivity;
  const w = slots.wave_below;
  if (d?.status !== "derived" || w?.status !== "derived") return null;
  const W = 760;
  const H = 240;
  const pad = { l: 52, r: 12, t: 12, b: 26 };
  const deepest = w.deepest_cm;
  const top = Math.max(w.surface.day_swing, w.surface.year_swing);
  const x = (v) => pad.l + (v / top) * (W - pad.l - pad.r);
  const y = (cm) => pad.t + (cm / deepest) * (H - pad.t - pad.b);
  const line = (key, end) => [`M${x(key === "day_swing" ? w.surface.day_swing : w.surface.year_swing).toFixed(1)},${y(0).toFixed(1)}`, ...w.rows.map((r) => `L${x(r[key][end]).toFixed(1)},${y(r.depth_cm).toFixed(1)}`)].join(" ");
  const area = (key) => `${line(key, "high")} ${[...w.rows].reverse().map((r) => `L${x(r[key].low).toFixed(1)},${y(r.depth_cm).toFixed(1)}`).join(" ")} L${x(key === "day_swing" ? w.surface.day_swing : w.surface.year_swing).toFixed(1)},${y(0).toFixed(1)} Z`;
  return (
    <>
      <section style={{ marginTop: "1.2rem" }} data-view="wave-depth">
        <h2 className="x-h2">The day and the year, going down</h2>
        <p className="x-muted x-small">
          How far the temperature swings at each depth. The day&apos;s cycle (orange) is spent within half a metre; the year&apos;s (pale) is still felt at two. Each band runs
          from the soil at its driest to its wettest and across the map&apos;s interval for its density. Computed; no probe is in this ground.
        </p>
        <svg className="x-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The swing of the day's and the year's temperature cycle against depth">
          {[0, 50, 100, 150, 200].filter((cm) => cm <= deepest).map((cm) => (
            <g key={cm}>
              <line x1={pad.l} x2={W - pad.r} y1={y(cm)} y2={y(cm)} className="x-chart-grid" />
              <text x={pad.l - 6} y={y(cm) + 4} textAnchor="end" className="x-chart-text">{cm === 0 ? "surface" : `${cm} cm`}</text>
            </g>
          ))}
          {[0, 5, 10, 15, 20].filter((k) => k <= top).map((k) => (
            <text key={k} x={x(k)} y={H - 8} textAnchor="middle" className="x-chart-text">{k} K</text>
          ))}
          <path d={area("year_swing")} className="x-chart-band" />
          <path d={line("year_swing", "mid")} fill="none" stroke="var(--ink)" strokeWidth="1.5" />
          <path d={area("day_swing")} fill="var(--accent)" opacity="0.25" />
          <path d={line("day_swing", "mid")} fill="none" stroke="var(--accent)" strokeWidth="1.5" />
        </svg>
        <div className="x-scroll" style={{ marginTop: "0.6rem" }}>
          <table className="x-table" data-wave="rows">
            <thead>
              <tr>
                <th className="x-num">depth</th>
                <th className="x-num">the day swings</th>
                <th className="x-num">and is late by</th>
                <th className="x-num">the year swings</th>
                <th className="x-num">and is late by</th>
                <th>the year peaks near</th>
                <th className="x-num">the year&apos;s wave today</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="x-num">surface</td>
                <td className="x-num">{w.surface.day_swing} K</td>
                <td className="x-num">peaks at {hourText(w.surface.day_peak_hour)}</td>
                <td className="x-num">{w.surface.year_swing} K</td>
                <td className="x-num">—</td>
                <td>{w.surface.year_peak_day}</td>
                <td className="x-num">—</td>
              </tr>
              {w.rows.map((r) => (
                <tr key={r.depth_cm}>
                  <td className="x-num">{r.depth_cm} cm</td>
                  <td className="x-num">{band(r.day_swing, " K")}</td>
                  <td className="x-num">{band(r.day_delay_h, " h")}</td>
                  <td className="x-num">{band(r.year_swing, " K")}</td>
                  <td className="x-num">{band(r.year_delay_d, " d")}</td>
                  <td>{r.year_peak_day}</td>
                  <td className="x-num">{(r.now_K - 273.15).toFixed(1)} °C</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="x-muted x-small">
          &ldquo;The year&apos;s wave today&rdquo; is the year&apos;s mean with the delayed wave added, at that depth, on the day asked for; the day&apos;s cycle rides on it. The surface
          is what the satellites see on clear days: the sunlit skin, hotter by day than the soil a centimetre under it.
        </p>
      </section>

      <section style={{ marginTop: "1.2rem" }} data-view="wave-strata">
        <h2 className="x-h2">What the ground is made of, and how it passes heat on</h2>
        <div className="x-scroll">
          <table className="x-table" data-wave="strata">
            <thead>
              <tr>
                <th>stratum</th>
                <th className="x-num">sand · clay</th>
                <th className="x-num">density</th>
                <th className="x-num">water, driest to wettest</th>
                <th className="x-num">conducts</th>
                <th className="x-num">diffusivity</th>
                <th className="x-num">a day reaches</th>
                <th className="x-num">a year reaches</th>
              </tr>
            </thead>
            <tbody>
              {d.strata.map((st) => (
                <tr key={st.top}>
                  <td style={{ whiteSpace: "nowrap" }}>{st.top} to {st.bottom} cm</td>
                  <td className="x-num">{st.sand}% · {st.clay}%</td>
                  <td className="x-num">{st.bulk_density} kg/dm³</td>
                  <td className="x-num">
                    {st.moisture.low} to {st.moisture.high} m³/m³{st.moisture.read ? "" : " (assumed)"}
                  </td>
                  <td className="x-num">{st.conductivity} W/m/K</td>
                  <td className="x-num">{band(st.kappa_mm2_s, " mm²/s")}</td>
                  <td className="x-num">{band(st.day_cm, " cm")}</td>
                  <td className="x-num">{band(st.year_m, " m")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="x-muted x-small">
          &ldquo;Reaches&rdquo; is the depth at which a cycle has shrunk to about a third (1/e) of what it was at the top of the stratum. Sand, clay and density are the soil
          map&apos;s predictions; how wet the stratum runs is{" "}
          {d.moisture === "assumed" ? "not read, and is taken from nearly dry to nearly full" : "the 5th to the 95th of a weather model's daily values for the layer that holds it"}.
          Conductivity is Johansen&apos;s rule with quartz taken to be the sand share, which the maps do not give.
        </p>
      </section>
    </>
  );
}

/** A wave's check: the year at each depth of the weather model's soil, beside the one carried down. */
export function WaveCheck({ checked }) {
  if (!checked || !checked.rows.length) {
    return <p className="x-muted">There is nothing to set this beside: the weather model&apos;s soil was not read.</p>;
  }
  const c = Object.values(checked.classes)[0];
  return (
    <article>
      <h2 className="x-h2">Set beside another computation</h2>
      <p className="x-method">
        No probe is in this ground, so this is not held to a measurement. A weather model keeps a soil of its own at four depths, pulled toward what is observed in the
        air above. Its year at each depth is fitted as one wave ({checked.first} to {checked.last}) and set beside the surface&apos;s year carried down to the middle of that
        layer. Two computations that agree are still two computations.
      </p>
      <div className="x-scroll">
        <table className="x-table" data-wave="check">
          <thead>
            <tr>
              <th>layer of the weather model</th>
              <th className="x-num">the year swings, carried down</th>
              <th className="x-num">in the weather model</th>
              <th>fits</th>
              <th>peaks near, carried down</th>
              <th>in the weather model</th>
              <th className="x-num">apart</th>
              <th>fits</th>
            </tr>
          </thead>
          <tbody>
            {checked.rows.map((r) => (
              <tr key={r.layer}>
                <td>{r.layer}</td>
                <td className="x-num">{r.swing.mid.toFixed(1)} K ({r.swing.low.toFixed(1)} to {r.swing.high.toFixed(1)})</td>
                <td className="x-num">{r.read_swing.toFixed(1)} K</td>
                <td><span className={r.fits_swing ? "x-yes" : "x-no"}>{String(r.fits_swing)}</span></td>
                <td>{r.peak_day}</td>
                <td>{r.read_peak_day}</td>
                <td className="x-num">{Math.abs(r.peak_off_days)} d {r.peak_off_days >= 0 ? "later" : "earlier"}</td>
                <td><span className={r.fits_peak ? "x-yes" : "x-no"}>{String(r.fits_peak)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c?.down && (
        <p>
          Each taken from its own top layer down to {c.down.to_cm} cm: {pct(c.down.share)} of the swing is left here and {pct(c.down.read_share)} in the weather
          model&apos;s soil; it arrives {c.down.days} days later here and {c.down.read_days} there.
        </p>
      )}
      <p className="x-muted x-small">
        The two start from different surfaces. The satellite sees the sunlit skin on clear days; the weather model&apos;s top layer is seven centimetres of soil under
        whatever grows on it. A swing fits when the weather model&apos;s lies inside the band carried down; a peak fits within a week of the band of its delay.
      </p>
    </article>
  );
}

// ── what the soil's life can make ────────────────────────────────────────────────────────

const stepsText = (n) => `${n} ${n === 1 ? "step" : "steps"}`;

/**
 * The situation (what is present, and what each seed rests on), then every compound of the
 * network: present, makeable (in how many steps, by which step first) or not, as the soil
 * is on the day and as it would be flooded. Last, the steps themselves, since the answer is
 * only as good as the network that was stated.
 */
export function ScopeViews({ slots }) {
  const sit = slots.situation;
  const now = slots.producible;
  const wet = slots.producible_flooded;
  if (sit?.status !== "derived" || now?.status !== "derived") return null;
  const flooded = wet?.status === "derived" ? Object.fromEntries(wet.rows.map((r) => [r.compound, r])) : null;
  const cell = (r) => {
    if (!r) return "—";
    if (r.status === "present") return <span className="x-tag">present</span>;
    if (r.status === "cannot") return <span className="x-no">cannot be made</span>;
    return (
      <>
        <span className="x-yes">can be made</span> in {stepsText(r.generation)}
        <div className="x-muted x-small">first by {r.label}; {r.by}</div>
      </>
    );
  };
  return (
    <>
      <section style={{ marginTop: "1.2rem" }} data-view="scope-situation">
        <h2 className="x-h2">What is present: the situation</h2>
        <p className="x-muted x-small">
          Everything below follows from this list. Each compound says what its presence rests on; the soil values are a map&apos;s predictions, not samples.
        </p>
        <div className="x-scroll">
          <table className="x-table" data-scope="seeds">
            <thead>
              <tr>
                <th>compound</th>
                <th>present</th>
                <th>rests on</th>
              </tr>
            </thead>
            <tbody>
              {sit.seeds.map((x) => (
                <tr key={x.compound}>
                  <td>{NAMES[x.compound]}</td>
                  <td><span className={x.present ? "x-yes" : "x-no"}>{x.present ? "yes" : "no"}</span></td>
                  <td>{x.rests_on}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section style={{ marginTop: "1.2rem" }} data-view="scope-compounds">
        <h2 className="x-h2">What can be made of it</h2>
        <p className="x-muted x-small">
          The scope, as the microbiology extension computes it: a compound can be made when every input of some chain of steps is present. The count is the number
          of steps from what is present; the step named is the one that first makes it.
        </p>
        <div className="x-scroll">
          <table className="x-table" data-scope="compounds">
            <thead>
              <tr>
                <th>compound</th>
                <th>as the soil is on the day{sit.aerated === false ? " (no air reaches in)" : ""}</th>
                {flooded && <th>were it flooded</th>}
              </tr>
            </thead>
            <tbody>
              {now.rows.map((r) => (
                <tr key={r.compound}>
                  <td>{r.name}</td>
                  <td>{cell(r)}</td>
                  {flooded && <td>{cell(flooded[r.compound])}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section style={{ marginTop: "1.2rem" }} data-view="scope-network">
        <h2 className="x-h2">The steps that were stated</h2>
        <p className="x-muted x-small">
          The network handed to the extension: {REACTIONS.length} steps soil microbiology describes soils as carrying out, written by the exchange. They are not a
          model of this soil&apos;s organisms. A step that oxygen stops is left out while air reaches into the soil
          {now.left_out.length ? ` (${now.left_out.length} are left out on the day)` : ""}; that is the exchange&apos;s doing, since the extension&apos;s network can say a
          compound is needed but not that one prevents.
        </p>
        <div className="x-scroll">
          <table className="x-table" data-scope="steps">
            <thead>
              <tr>
                <th>step</th>
                <th>needs</th>
                <th>makes</th>
                <th>carried out by</th>
                <th>on the day</th>
              </tr>
            </thead>
            <tbody>
              {REACTIONS.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.label}
                    <div className="x-muted x-small"><code>{r.id}</code></div>
                  </td>
                  <td>{r.from.map((c) => NAMES[c]).join(", ")}</td>
                  <td>{r.makes.map((c) => NAMES[c]).join(", ")}</td>
                  <td>{r.by}</td>
                  <td>{now.left_out.includes(r.id) ? <span className="x-muted">left out: oxygen stops it</span> : "in the network"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
