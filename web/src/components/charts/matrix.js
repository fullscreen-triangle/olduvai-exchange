import { useMemo } from "react";

import { SEQUENTIAL, bands, extent, finite, fmt, share } from "../../lib/charts/scale.js";
import { contour } from "../../lib/charts/shape.js";
import { AxisBands, DIM, INK, MARGIN, MUTED, Nothing, RampKey, Svg, area, textStyle, useLink } from "./base.js";

/**
 * Charts that colour a grid: a heat map of two categories, a calendar of days, a raster of
 * cells of ground with lines of equal value, and arrows over a grid.
 *
 * ⭐ The colour of a cell is the value given for it, and the key states the two ends of the
 * colours. A cell with no value is left empty, so "not read" does not look like "low".
 */

/**
 * A heat map. `cells`: `[{x, y, value, records?}]`; `xs`, `ys` give the order of the two
 * axes (first appearance otherwise). `print` writes each value in its cell; `rowHeight`
 * makes rows taller than the cells are wide (a section of a few layers over many months).
 */
export function Heatmap({ id, cells, xs = null, ys = null, ramp = SEQUENTIAL, domain = null, xLabel, yLabel, label, w = 640, cell = null, rowHeight = null, print = false, left = 90, xEvery = 1, yEvery = 1, format = fmt }) {
  const link = useLink(id);
  const columns = xs ?? [...new Set(cells.map((c) => c.x))];
  const lines = ys ?? [...new Set(cells.map((c) => c.y))];
  if (!cells.length) return <Nothing why="no cell has a value" />;
  const m = { ...MARGIN, l: left, t: 6 };
  const side = cell ?? Math.max(4, Math.min(26, (w - m.l - m.r) / columns.length));
  const tall = rowHeight ?? side;
  const h = m.t + m.b + lines.length * tall;
  const a = area(w, h, m);
  const sx = bands(columns, [a.x0, a.x0 + columns.length * side], 0);
  const sy = bands(lines, [a.y0, a.y1], 0);
  const [lo, hi] = domain ?? extent(cells.map((c) => c.value));
  const small = side < 14;
  return (
    <div>
      <RampKey ramp={ramp} low={lo} high={hi} label={label} />
      <Svg w={w} h={h} label={label}>
        <AxisBands scale={sx} a={{ ...a, x1: a.x0 + columns.length * side }} label={xLabel} every={xEvery} max={Math.max(3, Math.floor((side * xEvery) / 6.3))} />
        <AxisBands scale={sy} a={a} side="left" label={yLabel} every={yEvery} max={Math.floor((left - 14) / 6.3)} />
        {cells.map((c) => {
          if (!finite(c.value)) return null;
          const lit = !c.records || c.records.some((r) => link.lit(r));
          return (
            <g key={`${c.x}|${c.y}`} opacity={lit ? 1 : DIM} style={{ cursor: c.records ? "pointer" : "default" }} onClick={() => c.records && link.toggle(c.records)}>
              <title>{`${c.y}, ${c.x}: ${format(c.value)}`}</title>
              <rect x={sx(c.x)} y={sy(c.y)} width={side + 0.4} height={tall + 0.4} fill={ramp(share(c.value, lo, hi))} />
              {print && !small && (
                <text x={sx(c.x) + side / 2} y={sy(c.y) + tall / 2 + 3.5} textAnchor="middle" style={{ fontSize: 9.5, fill: INK }}>
                  {format(c.value, 2)}
                </text>
              )}
            </g>
          );
        })}
      </Svg>
    </div>
  );
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const dayNumber = (date) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000);

/**
 * A calendar: one row of weeks per year, one small square per day, coloured by the day's
 * value. `days`: `[{date, value, record?}]`.
 */
export function Calendar({ id, days, ramp = SEQUENTIAL, domain = null, label, w = 1000, format = fmt }) {
  const link = useLink(id);
  const byYear = new Map();
  for (const d of days) {
    if (!finite(d.value)) continue;
    const y = d.date.slice(0, 4);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(d);
  }
  const years = [...byYear.keys()].sort();
  if (!years.length) return <Nothing why="no day has a value" />;
  const [lo, hi] = domain ?? extent(days.map((d) => d.value));
  const left = 44;
  const s = (w - left - 8) / 54;
  const block = 7 * s + 8;
  const h = years.length * block + 14;
  return (
    <div>
      <RampKey ramp={ramp} low={lo} high={hi} label={label} />
      <Svg w={w} h={h} label={label}>
        {years.map((y, yi) => {
          const first = dayNumber(`${y}-01-01`);
          // Monday is 0: 1 January 1970 (day 0) was a Thursday.
          const offset = (((first + 3) % 7) + 7) % 7;
          return (
            <g key={y} transform={`translate(0,${yi * block + 8})`}>
              <text x={left - 8} y={block / 2} textAnchor="end" style={textStyle}>
                {y}
              </text>
              {byYear.get(y).map((d) => {
                const n = dayNumber(d.date) - first + offset;
                const lit = d.record == null || link.lit(d.record);
                return (
                  <rect key={d.date} x={left + Math.floor(n / 7) * s} y={(n % 7) * s} width={s - 0.6} height={s - 0.6} fill={ramp(share(d.value, lo, hi))} opacity={lit ? 1 : DIM} style={{ cursor: d.record != null ? "pointer" : "default" }} onClick={() => d.record != null && link.toggle([d.record])}>
                    <title>{`${d.date} (${WEEKDAYS[n % 7]}): ${format(d.value)}`}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}
      </Svg>
    </div>
  );
}

/**
 * A raster of cells of ground: `values` row by row from the north-west corner, coloured by
 * a ramp, with lines of equal value drawn over it at `levels`, and a mark at one cell.
 *
 * ⭐ Colours are drawn as a few dozen classes, one path each, so a grid of sixteen thousand
 * cells is forty shapes and not sixteen thousand. The key gives the exact ends.
 */
export function Raster({ id, values, rows, cols, ramp = SEQUENTIAL, domain = null, levels = [], label, w = 480, classes = 36, mark = null, records = null, xLabel, yLabel, width_m = null, height_m = null, shade = null }) {
  const link = useLink(id);
  const m = { l: 46, r: 10, t: 6, b: 34 };
  const side = (w - m.l - m.r) / cols;
  const h = m.t + m.b + rows * side;
  const [lo, hi] = domain ?? extent(values);
  const paths = useMemo(() => {
    const d = Array.from({ length: classes }, () => "");
    for (let r = 0; r < rows; r += 1) {
      let c = 0;
      while (c < cols) {
        const v = values[r * cols + c];
        if (!finite(v)) {
          c += 1;
          continue;
        }
        const k = Math.min(classes - 1, Math.floor(share(v, lo, hi) * classes));
        let run = 1;
        while (c + run < cols) {
          const u = values[r * cols + c + run];
          if (!finite(u) || Math.min(classes - 1, Math.floor(share(u, lo, hi) * classes)) !== k) break;
          run += 1;
        }
        d[k] += `M${(m.l + c * side).toFixed(1)},${(m.t + r * side).toFixed(1)}h${(run * side + 0.3).toFixed(1)}v${(side + 0.3).toFixed(1)}h${(-run * side - 0.3).toFixed(1)}z`;
        c += run;
      }
    }
    return d;
  }, [values, rows, cols, lo, hi, classes, side]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useMemo(
    () =>
      levels.map((level) => ({
        level,
        d: contour(values, rows, cols, level)
          .map(([x1, y1, x2, y2]) => `M${(m.l + (x1 + 0.5) * side).toFixed(1)},${(m.t + (y1 + 0.5) * side).toFixed(1)}L${(m.l + (x2 + 0.5) * side).toFixed(1)},${(m.t + (y2 + 0.5) * side).toFixed(1)}`)
          .join(""),
      })),
    [values, rows, cols, levels, side] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const picked = link.selection && records;
  const dim = useDim(picked ? records : null, link.selection, rows, cols, side, m);
  if (!values.some(finite)) return <Nothing why="no cell has a value" />;
  return (
    <div>
      <RampKey ramp={ramp} low={lo} high={hi} label={label} />
      <Svg w={w} h={h} label={label}>
        {paths.map((d, k) => (d ? <path key={k} d={d} fill={ramp((k + 0.5) / classes)} /> : null))}
        {shade && <path d={shade} fill="#000" opacity="0.28" />}
        {dim && <path d={dim} fill="var(--paper)" opacity="0.78" />}
        {lines.map((l) => (
          <path key={l.level} d={l.d} fill="none" stroke={INK} strokeWidth="0.7" opacity="0.75">
            <title>{`${fmt(l.level)}`}</title>
          </path>
        ))}
        {mark && <circle cx={m.l + (mark.col + 0.5) * side} cy={m.t + (mark.row + 0.5) * side} r="5" fill="none" stroke="var(--accent)" strokeWidth="2" />}
        <rect x={m.l} y={m.t} width={cols * side} height={rows * side} fill="none" stroke={MUTED} opacity="0.5" />
        {width_m && (
          <text x={m.l + (cols * side) / 2} y={h - 8} textAnchor="middle" style={{ ...textStyle, fill: INK }}>
            {xLabel ?? `${fmt(width_m / 1000, 3)} km west to east`}
          </text>
        )}
        {height_m && (
          <text transform={`translate(14,${m.t + (rows * side) / 2}) rotate(-90)`} textAnchor="middle" style={{ ...textStyle, fill: INK }}>
            {yLabel ?? `${fmt(height_m / 1000, 3)} km south to north`}
          </text>
        )}
        {levels.length > 0 && (
          <text x={m.l + cols * side} y={h - 8} textAnchor="end" style={textStyle}>
            {`lines every ${fmt(levels.length > 1 ? levels[1] - levels[0] : levels[0])}`}
          </text>
        )}
      </Svg>
    </div>
  );
}

/** One path over the cells that are not in the selection, to dim them. */
function useDim(records, selection, rows, cols, side, m) {
  return useMemo(() => {
    if (!records || !selection) return null;
    let d = "";
    for (let i = 0; i < rows * cols; i += 1) {
      if (selection.has(String(records[i]))) continue;
      d += `M${(m.l + (i % cols) * side).toFixed(1)},${(m.t + Math.floor(i / cols) * side).toFixed(1)}h${side.toFixed(1)}v${side.toFixed(1)}h${(-side).toFixed(1)}z`;
    }
    return d;
  }, [records, selection, rows, cols, side]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Arrows over a grid: one arrow per `step` cells, pointing the way `(east, north)` gives
 * and as long as its size, over a faint raster of `under`.
 */
export function Vectors({ east, north, rows, cols, step = 6, w = 480, label, color = "var(--accent)", under = null, ramp = SEQUENTIAL }) {
  const m = { l: 10, r: 10, t: 6, b: 10 };
  const side = (w - m.l - m.r) / cols;
  const h = m.t + m.b + rows * side;
  const sizes = [];
  for (let i = 0; i < rows * cols; i += 1) if (finite(east[i]) && finite(north[i])) sizes.push(Math.hypot(east[i], north[i]));
  if (!sizes.length) return <Nothing why="no cell has a direction" />;
  const longest = Math.max(...sizes) || 1;
  const arrows = [];
  for (let r = Math.floor(step / 2); r < rows; r += step) {
    for (let c = Math.floor(step / 2); c < cols; c += step) {
      const i = r * cols + c;
      if (!finite(east[i]) || !finite(north[i])) continue;
      const k = (step * side * 0.9) / longest;
      const x = m.l + (c + 0.5) * side;
      const y = m.t + (r + 0.5) * side;
      const dx = east[i] * k;
      const dy = -north[i] * k;
      const len = Math.hypot(dx, dy);
      if (len < 0.6) continue;
      const ux = dx / len;
      const uy = dy / len;
      const head = Math.min(4, len * 0.4);
      arrows.push(`M${(x - dx / 2).toFixed(1)},${(y - dy / 2).toFixed(1)}L${(x + dx / 2).toFixed(1)},${(y + dy / 2).toFixed(1)}M${(x + dx / 2 - ux * head - uy * head * 0.6).toFixed(1)},${(y + dy / 2 - uy * head + ux * head * 0.6).toFixed(1)}L${(x + dx / 2).toFixed(1)},${(y + dy / 2).toFixed(1)}L${(x + dx / 2 - ux * head + uy * head * 0.6).toFixed(1)},${(y + dy / 2 - uy * head - ux * head * 0.6).toFixed(1)}`);
    }
  }
  return (
    <div>
      <p className="x-legend" style={{ margin: "0 0 0.3rem" }}>
        {label}; the longest arrow is {fmt(longest, 3)}
      </p>
      <Svg w={w} h={h} label={label}>
        {under && <RasterUnder values={under} rows={rows} cols={cols} side={side} m={m} ramp={ramp} />}
        <path d={arrows.join("")} fill="none" stroke={color} strokeWidth="1.1" />
        <rect x={m.l} y={m.t} width={cols * side} height={rows * side} fill="none" stroke={MUTED} opacity="0.5" />
      </Svg>
    </div>
  );
}

function RasterUnder({ values, rows, cols, side, m, ramp, classes = 16 }) {
  const [lo, hi] = extent(values);
  const d = Array.from({ length: classes }, () => "");
  for (let i = 0; i < rows * cols; i += 1) {
    if (!finite(values[i])) continue;
    const k = Math.min(classes - 1, Math.floor(share(values[i], lo, hi) * classes));
    d[k] += `M${(m.l + (i % cols) * side).toFixed(1)},${(m.t + Math.floor(i / cols) * side).toFixed(1)}h${(side + 0.3).toFixed(1)}v${(side + 0.3).toFixed(1)}h${(-side - 0.3).toFixed(1)}z`;
  }
  return <g opacity="0.45">{d.map((p, k) => (p ? <path key={k} d={p} fill={ramp((k + 0.5) / classes)} /> : null))}</g>;
}
