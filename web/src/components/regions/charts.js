import { useMemo, useRef, useState } from "react";

/**
 * The charts of the Regions page, drawn as SVG with no library.
 *
 * - `BandChart`: one line per series with its band behind it, and the samples as faint dots.
 *   Used for the year's cycle (x is the position in the year) and for the cycle carried ahead
 *   (x is a date).
 * - `RangeChart`: per month, a dot at the median and a whisker from 10% to 90%, series side by
 *   side. A dot and a whisker and not a bar, because a bar of temperature from zero says
 *   nothing.
 * - `MembersStrip`: one dot per past year on one axis, with the 10%–90% range shaded.
 *
 * Every chart answers hover with the values under the pointer, and has a legend when it shows
 * two series. Colours are the page's: one series is drawn in blue, two in blue and orange
 * (checked for colour-blind separation on the page's dark panel).
 */

export const SERIES = Object.freeze(["#338ced", "#e76624"]);
const GRID = "#303030";
const AXIS = "#474747";
const TEXT = "#8a8a94";
const W = 640;
const PAD = { left: 48, right: 14, top: 14, bottom: 26 };

/** A value as the page prints it, by unit. */
export function fmt(v, unit) {
  if (!Number.isFinite(v)) return "–";
  if (unit === "mm") return `${v.toFixed(v < 10 ? 1 : 0)} mm`;
  if (unit === "°C") return `${v.toFixed(1)} °C`;
  return v.toFixed(2);
}

/** About `n` round ticks over `[lo, hi]`. */
function ticks(lo, hi, n = 5) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
  const out = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(Number(t.toFixed(10)));
  return out;
}

function extent(values, pad = 0.06) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!Number.isFinite(lo)) return [0, 1];
  const span = hi - lo || Math.abs(hi) || 1;
  return [lo - span * pad, hi + span * pad];
}

function Legend({ series }) {
  if (series.length < 2) return null;
  return (
    <div className="x-legend" style={{ display: "flex", gap: "1rem", fontSize: "0.8rem", color: "var(--muted)", margin: "0.2rem 0 0.4rem" }}>
      {series.map((s) => (
        <span key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
          <span aria-hidden style={{ width: 14, height: 3, borderRadius: 2, background: s.colour, display: "inline-block" }} />
          <span style={{ color: "var(--ink)" }}>{s.label}</span>
        </span>
      ))}
    </div>
  );
}

function Tip({ tip }) {
  if (!tip) return null;
  return (
    <div
      role="status"
      style={{
        position: "absolute",
        left: `${Math.min(70, Math.max(2, tip.left))}%`,
        top: 4,
        background: "rgb(var(--paper-rgb))",
        border: "1px solid var(--line)",
        borderRadius: 6,
        padding: "0.35rem 0.55rem",
        fontSize: "0.78rem",
        pointerEvents: "none",
        whiteSpace: "nowrap",
        zIndex: 2,
      }}
    >
      <div style={{ color: "var(--ink)", marginBottom: "0.15rem" }}>{tip.title}</div>
      {tip.rows.map((r) => (
        <div key={r.key} style={{ display: "flex", alignItems: "center", gap: "0.35rem", color: "var(--muted)" }}>
          {r.colour && <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, background: r.colour, display: "inline-block" }} />}
          <span>{r.text}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Lines with bands. `series`: `[{key, label, colour, curve: [{x, value, low, high}], dots?: [[x, v]]}]`.
 * `xDomain` and `xTicks` (`[{at, label}]`) set the horizontal axis; `formatX` titles the hover.
 */
export function BandChart({ series, unit, xDomain, xTicks, formatX, height = 240, ariaLabel }) {
  const ref = useRef(null);
  const [tip, setTip] = useState(null);
  const H = height;
  const [x0, x1] = xDomain;
  const [y0, y1] = useMemo(() => extent(series.flatMap((s) => [...s.curve.flatMap((p) => [p.low, p.high, p.value]), ...(s.dots ?? []).map((d) => d[1])])), [series]);
  const sx = (x) => PAD.left + ((x - x0) / (x1 - x0)) * (W - PAD.left - PAD.right);
  const sy = (y) => H - PAD.bottom - ((y - y0) / (y1 - y0)) * (H - PAD.top - PAD.bottom);
  const yt = ticks(y0, y1, 4);

  const onMove = (e) => {
    const box = ref.current.getBoundingClientRect();
    const fx = ((e.clientX - box.left) / box.width) * W;
    const x = x0 + ((fx - PAD.left) / (W - PAD.left - PAD.right)) * (x1 - x0);
    if (x < x0 || x > x1) return setTip(null);
    const rows = series.map((s) => {
      let best = s.curve[0];
      for (const p of s.curve) if (Math.abs(p.x - x) < Math.abs(best.x - x)) best = p;
      return { key: s.key, colour: series.length > 1 ? s.colour : null, text: `${series.length > 1 ? `${s.label}: ` : ""}${fmt(best.value, unit)} (${fmt(best.low, unit)} to ${fmt(best.high, unit)})`, x: best.x };
    });
    setTip({ left: ((sx(rows[0].x) / W) * 100) - 8, title: formatX(rows[0].x), rows, at: rows[0].x });
  };

  return (
    <figure style={{ margin: 0, position: "relative" }} aria-label={ariaLabel}>
      <Legend series={series} />
      <div style={{ position: "relative" }}>
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={ariaLabel} onMouseMove={onMove} onMouseLeave={() => setTip(null)} style={{ display: "block", touchAction: "pan-y" }}>
          {yt.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={sy(t)} y2={sy(t)} stroke={GRID} strokeWidth="1" />
              <text x={PAD.left - 6} y={sy(t) + 4} fill={TEXT} fontSize="11" textAnchor="end">
                {unit === "" ? t.toFixed(2) : t}
              </text>
            </g>
          ))}
          <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke={AXIS} strokeWidth="1" />
          {xTicks.map((t) => (
            <text key={t.at} x={sx(t.at)} y={H - 8} fill={TEXT} fontSize="11" textAnchor="middle">
              {t.label}
            </text>
          ))}
          {series.map((s) => (
            <g key={s.key}>
              {(s.dots ?? []).map((d, i) => (
                <circle key={i} cx={sx(d[0])} cy={sy(d[1])} r="1.6" fill={s.colour} opacity="0.28" />
              ))}
              <path
                d={`${s.curve.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.high).toFixed(1)}`).join("")}${[...s.curve].reverse().map((p) => `L${sx(p.x).toFixed(1)},${sy(p.low).toFixed(1)}`).join("")}Z`}
                fill={s.colour}
                opacity="0.16"
              />
              <path d={s.curve.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.value).toFixed(1)}`).join("")} fill="none" stroke={s.colour} strokeWidth="2" />
            </g>
          ))}
          {tip && <line x1={sx(tip.at)} x2={sx(tip.at)} y1={PAD.top} y2={H - PAD.bottom} stroke={AXIS} strokeWidth="1" />}
        </svg>
        <Tip tip={tip} />
      </div>
    </figure>
  );
}

const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Per month a median dot and a 10%–90% whisker. `series`: `[{key, label, colour, months: [{month, median, p10, p90, n}]}]`. */
export function RangeChart({ series, unit, height = 220, ariaLabel }) {
  const ref = useRef(null);
  const [tip, setTip] = useState(null);
  const H = height;
  const [y0raw, y1] = extent(series.flatMap((s) => s.months.flatMap((m) => [m.p10, m.p90])));
  const y0 = unit === "mm" ? 0 : y0raw;
  const slot = (W - PAD.left - PAD.right) / 12;
  const sy = (y) => H - PAD.bottom - ((y - y0) / (y1 - y0)) * (H - PAD.top - PAD.bottom);
  const off = (k) => (series.length === 1 ? 0 : (k - (series.length - 1) / 2) * 10);
  const yt = ticks(y0, y1, 4);
  const onMove = (e) => {
    const box = ref.current.getBoundingClientRect();
    const fx = ((e.clientX - box.left) / box.width) * W;
    const m = Math.floor((fx - PAD.left) / slot);
    if (m < 0 || m > 11) return setTip(null);
    setTip({
      left: ((PAD.left + (m + 0.5) * slot) / W) * 100 - 8,
      title: MONTH_NAMES[m],
      rows: series.map((s) => {
        const r = s.months[m];
        return { key: s.key, colour: series.length > 1 ? s.colour : null, text: `${series.length > 1 ? `${s.label}: ` : ""}median ${fmt(r.median, unit)}, 10–90% ${fmt(r.p10, unit)} to ${fmt(r.p90, unit)} (${r.n} years)` };
      }),
      m,
    });
  };
  return (
    <figure style={{ margin: 0 }} aria-label={ariaLabel}>
      <Legend series={series} />
      <div style={{ position: "relative" }}>
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={ariaLabel} onMouseMove={onMove} onMouseLeave={() => setTip(null)} style={{ display: "block" }}>
          {yt.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={sy(t)} y2={sy(t)} stroke={GRID} strokeWidth="1" />
              <text x={PAD.left - 6} y={sy(t) + 4} fill={TEXT} fontSize="11" textAnchor="end">
                {unit === "" ? t.toFixed(2) : t}
              </text>
            </g>
          ))}
          <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke={AXIS} strokeWidth="1" />
          {tip && <rect x={PAD.left + tip.m * slot} y={PAD.top} width={slot} height={H - PAD.top - PAD.bottom} fill="#ffffff" opacity="0.04" />}
          {MONTHS.map((l, m) => (
            <text key={m} x={PAD.left + (m + 0.5) * slot} y={H - 8} fill={TEXT} fontSize="11" textAnchor="middle">
              {l}
            </text>
          ))}
          {series.map((s, k) =>
            s.months.map((r, m) => {
              if (!Number.isFinite(r.median)) return null;
              const x = PAD.left + (m + 0.5) * slot + off(k);
              return (
                <g key={`${s.key}-${m}`}>
                  <line x1={x} x2={x} y1={sy(r.p10)} y2={sy(r.p90)} stroke={s.colour} strokeWidth="2" strokeLinecap="round" opacity="0.7" />
                  <circle cx={x} cy={sy(r.median)} r="4" fill={s.colour} stroke="rgb(var(--paper-rgb))" strokeWidth="2" />
                </g>
              );
            })
          )}
        </svg>
        <Tip tip={tip} />
      </div>
    </figure>
  );
}

/** One dot per past year. `members`: `[{year, value}]`, with the median and the 10%–90% range. */
export function MembersStrip({ members, median, p10, p90, unit, colour = SERIES[0], ariaLabel }) {
  const [tip, setTip] = useState(null);
  const H = 70;
  const [x0raw, x1] = extent(members.map((m) => m.value), 0.08);
  const x0 = unit === "mm" ? Math.min(0, x0raw) : x0raw;
  const sx = (x) => PAD.left + ((x - x0) / (x1 - x0)) * (W - PAD.left - PAD.right);
  const xt = ticks(x0, x1, 5);
  return (
    <figure style={{ margin: 0, position: "relative" }} aria-label={ariaLabel}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={ariaLabel} style={{ display: "block" }} onMouseLeave={() => setTip(null)}>
        {Number.isFinite(p10) && <rect x={sx(p10)} y={10} width={Math.max(1, sx(p90) - sx(p10))} height={28} fill={colour} opacity="0.14" rx="3" />}
        {Number.isFinite(median) && <line x1={sx(median)} x2={sx(median)} y1={6} y2={42} stroke={colour} strokeWidth="2" />}
        {members.map((m, i) => (
          <circle
            key={m.year}
            cx={sx(m.value)}
            cy={18 + (i % 3) * 6}
            r="5"
            fill={colour}
            stroke="rgb(var(--paper-rgb))"
            strokeWidth="2"
            onMouseEnter={() => setTip({ left: (sx(m.value) / W) * 100 - 6, title: String(m.year), rows: [{ key: "v", text: fmt(m.value, unit) }] })}
          />
        ))}
        <line x1={PAD.left} x2={W - PAD.right} y1={48} y2={48} stroke={AXIS} strokeWidth="1" />
        {xt.map((t) => (
          <text key={t} x={sx(t)} y={64} fill={TEXT} fontSize="11" textAnchor="middle">
            {unit === "" ? t.toFixed(2) : t}
          </text>
        ))}
      </svg>
      <Tip tip={tip} />
    </figure>
  );
}
