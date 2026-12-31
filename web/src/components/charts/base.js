import { createContext, forwardRef, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { fmt, ticks as niceTicks } from "../../lib/charts/scale.js";

/**
 * What every chart drawn by the exchange shares: the frame, the axes, the key, and the
 * selection that links charts of one table.
 *
 * ⭐ A chart is an SVG with a fixed drawing width and a `viewBox`, so it scales to the
 * panel it sits in with no measuring, and is drawn the same on the server, in a test and in
 * a browser.
 *
 * # Linking
 *
 * Charts inside one `<Linked>` share a selection of rows. A chart reports the rows of the
 * mark that was clicked (or of the range that was dragged); the selection is the rows that
 * every chart's own pick allows; every chart dims the rest. It is the same idea as
 * spectacular's crossfilter, kept in the page because these marks are not spectacular's.
 * ⚠️ Picking changes what is lit. It changes no number that is printed.
 */

export const MUTED = "var(--muted)";
export const INK = "var(--ink)";
export const LINE = "var(--line)";
export const ACCENT = "var(--accent)";
export const DIM = 0.14;

const LinkedContext = createContext(null);

/** Charts under one `Linked` share a selection. `onChange(Set|null)` hears it. */
export function Linked({ children, onChange }) {
  const [picks, setPicks] = useState({});
  const selection = useMemo(() => {
    const sets = Object.values(picks).filter(Boolean);
    if (!sets.length) return null;
    const [first, ...rest] = [...sets].sort((a, b) => a.size - b.size);
    const out = new Set();
    for (const k of first) if (rest.every((s) => s.has(k))) out.add(k);
    return out;
  }, [picks]);
  const pick = useCallback(
    (id, keys) => {
      setPicks((was) => {
        const next = { ...was, [id]: keys && keys.size ? keys : null };
        return next;
      });
    },
    [setPicks]
  );
  const clear = useCallback(() => setPicks({}), []);
  const value = useMemo(() => ({ picks, selection, pick, clear }), [picks, selection, pick, clear]);
  // Told after the render that changed it, never during it.
  useEffect(() => {
    onChange?.(selection);
  }, [selection]); // eslint-disable-line react-hooks/exhaustive-deps
  return <LinkedContext.Provider value={value}>{children}</LinkedContext.Provider>;
}

/**
 * A chart's part in the linked selection.
 *
 * `lit(record)` says whether a row is in the selection (every row is, when nothing is
 * picked); `toggle(records)` picks those rows for this chart, or drops the pick when they
 * are what it already holds; `mine` is this chart's own pick.
 */
export function useLink(id) {
  const ctx = useContext(LinkedContext);
  const selection = ctx?.selection ?? null;
  const mine = ctx?.picks[id] ?? null;
  const lit = useCallback((record) => !selection || selection.has(String(record)), [selection]);
  const toggle = useCallback(
    (records) => {
      if (!ctx) return;
      const keys = new Set(records.map(String));
      const same = mine && mine.size === keys.size && [...keys].every((k) => mine.has(k));
      ctx.pick(id, same ? null : keys);
    },
    [ctx, id, mine]
  );
  const set = useCallback((records) => ctx?.pick(id, records ? new Set(records.map(String)) : null), [ctx, id]);
  return { selection, mine, lit, toggle, set, linked: Boolean(ctx), clear: ctx?.clear };
}

/** The drawing area inside the margins. */
export function area(w, h, m) {
  return { x0: m.l, x1: w - m.r, y0: m.t, y1: h - m.b, w: w - m.l - m.r, h: h - m.t - m.b };
}

export const MARGIN = Object.freeze({ l: 54, r: 14, t: 10, b: 36 });

/** The SVG of a chart, `w` by `h` drawing units, scaled to its panel. */
export const Svg = forwardRef(function Svg({ w = 640, h = 280, label, children, style, ...rest }, ref) {
  return (
    <svg ref={ref} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} style={style ?? { display: "block", width: "100%", height: "auto", maxWidth: `${w * 1.6}px` }} {...rest}>
      {children}
    </svg>
  );
});

const text = { fill: MUTED, fontSize: 11 };

/** The bottom axis of a number scale: ticks, grid lines and a label. */
export function AxisX({ scale, a, label, count = 6, format = fmt, grid = true, values = null }) {
  const [d0, d1] = scale.domain;
  const at = values ?? niceTicks(Math.min(d0, d1), Math.max(d0, d1), count);
  return (
    <g>
      {at.map((t) => (
        <g key={t}>
          {grid && <line x1={scale(t)} x2={scale(t)} y1={a.y0} y2={a.y1} stroke={LINE} />}
          <text x={scale(t)} y={a.y1 + 14} textAnchor="middle" style={text}>
            {format(t)}
          </text>
        </g>
      ))}
      <line x1={a.x0} x2={a.x1} y1={a.y1} y2={a.y1} stroke={MUTED} opacity="0.5" />
      {label && (
        <text x={(a.x0 + a.x1) / 2} y={a.y1 + 30} textAnchor="middle" style={{ ...text, fill: INK }}>
          {label}
        </text>
      )}
    </g>
  );
}

/** The left axis of a number scale. */
export function AxisY({ scale, a, label, count = 5, format = fmt, grid = true, values = null }) {
  const [d0, d1] = scale.domain;
  const at = values ?? niceTicks(Math.min(d0, d1), Math.max(d0, d1), count);
  return (
    <g>
      {at.map((t) => (
        <g key={t}>
          {grid && <line x1={a.x0} x2={a.x1} y1={scale(t)} y2={scale(t)} stroke={LINE} />}
          <text x={a.x0 - 6} y={scale(t) + 3.5} textAnchor="end" style={text}>
            {format(t)}
          </text>
        </g>
      ))}
      <line x1={a.x0} x2={a.x0} y1={a.y0} y2={a.y1} stroke={MUTED} opacity="0.5" />
      {label && (
        <text transform={`translate(${a.x0 - 40},${(a.y0 + a.y1) / 2}) rotate(-90)`} textAnchor="middle" style={{ ...text, fill: INK }}>
          {label}
        </text>
      )}
    </g>
  );
}

/** Category names under (or beside) a band scale. Long names are cut, and say so on hover. */
export function AxisBands({ scale, a, side = "bottom", label, max = 14, every = 1 }) {
  const cut = (s) => (String(s).length > max ? `${String(s).slice(0, max - 1)}…` : String(s));
  return (
    <g>
      {scale.categories.map((c, i) =>
        i % every ? null : side === "bottom" ? (
          <text key={c} x={scale.centre(c)} y={a.y1 + 14} textAnchor="middle" style={text}>
            <title>{String(c)}</title>
            {cut(c)}
          </text>
        ) : (
          <text key={c} x={a.x0 - 6} y={scale.centre(c) + 3.5} textAnchor="end" style={text}>
            <title>{String(c)}</title>
            {cut(c)}
          </text>
        )
      )}
      {label && side === "bottom" && (
        <text x={(a.x0 + a.x1) / 2} y={a.y1 + 30} textAnchor="middle" style={{ ...text, fill: INK }}>
          {label}
        </text>
      )}
      {label && side === "left" && (
        <text transform={`translate(${a.x0 - a.x0 + 10},${(a.y0 + a.y1) / 2}) rotate(-90)`} textAnchor="middle" style={{ ...text, fill: INK }}>
          {label}
        </text>
      )}
    </g>
  );
}

/** A key of named colours, as HTML above a chart. */
export function Key({ items, title }) {
  if (!items?.length) return null;
  return (
    <div className="x-legend" style={{ margin: "0 0 0.3rem" }}>
      {title && <span>{title}</span>}
      {items.map((it) => (
        <span key={it.name}>
          <i style={{ background: it.color }} />
          {it.name}
        </span>
      ))}
    </div>
  );
}

/** A key for a ramp: its two ends and a strip of the colours between. */
export function RampKey({ ramp, low, high, label, steps = 24 }) {
  return (
    <div className="x-legend" style={{ margin: "0 0 0.3rem", alignItems: "center" }}>
      {label && <span>{label}</span>}
      <span>{fmt(low)}</span>
      <span style={{ display: "inline-flex", height: "0.7rem", width: "8rem", borderRadius: "3px", overflow: "hidden" }}>
        {Array.from({ length: steps }, (_, i) => (
          <i key={i} style={{ flex: 1, margin: 0, borderRadius: 0, height: "100%", background: ramp(i / (steps - 1)) }} />
        ))}
      </span>
      <span>{fmt(high)}</span>
    </div>
  );
}

/** A sentence in place of a chart that has nothing to draw. */
export function Nothing({ why }) {
  return <p className="x-small x-muted">Not drawn: {why}.</p>;
}

/** A path through points, broken wherever a point is missing. */
export function pathOf(points) {
  let d = "";
  let pen = false;
  for (const p of points) {
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`;
    pen = true;
  }
  return d;
}

export const textStyle = text;
