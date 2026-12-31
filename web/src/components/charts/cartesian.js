import { useRef, useState } from "react";

import { SERIES, bands, extent, finite, fmt, linear } from "../../lib/charts/scale.js";
import { ACCENT, AxisBands, AxisX, AxisY, DIM, INK, Key, MARGIN, MUTED, Nothing, Svg, area, pathOf, textStyle, useLink } from "./base.js";

/**
 * Charts on two number axes: lines, bands, areas, steps, spikes, points with reference
 * lines; and the charts on one category axis: grouped bars, bands by category, lanes of
 * time.
 *
 * ⚠️ A line is broken where readings are missing or further apart than `gap`: between two
 * readings nothing was read, and a line across a gap would be drawn, not known.
 */

const groupBy = (rows, field) => {
  const groups = new Map();
  for (const r of rows) {
    const k = field ? r[field] ?? "—" : "";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return groups;
};

/**
 * Layers over two number axes.
 *
 * `layers`: `[{type, x, y, low, high, series, color, gap, width, opacity, r}]`, each drawn
 * over `rows` (or its own `rows`): `"line"`, `"step"`, `"band"` (`low` to `high`),
 * `"area"` (down to zero), `"spikes"` (a stem from zero to each value, with a dot),
 * `"points"`. A layer is ordered by `x`, or by its `by` field (a track is ordered by time);
 * `gap` breaks a line where `x` jumps by more. `rules`: `[{x} | {y} | {diagonal: true}, label, dash]`.
 *
 * Dragging across the plot selects the rows of the first layer whose `x` lies in the range.
 */
export function XY({ id, rows, layers, xLabel, yLabel, rules = [], xDomain = null, yDomain = null, h = 280, w = 640, colors = null, keyTitle = null, xFormat = fmt, yFormat = fmt, zero = false, showKey = true }) {
  const link = useLink(id);
  const svg = useRef(null);
  const [drag, setDrag] = useState(null);
  const a = area(w, h, MARGIN);

  const built = layers.map((layer) => ({ ...layer, rows: layer.rows ?? rows }));
  const xs = [];
  const ys = [];
  for (const layer of built) {
    for (const r of layer.rows) {
      xs.push(r[layer.x]);
      if (layer.type === "band") ys.push(r[layer.low], r[layer.high]);
      else ys.push(r[layer.y]);
    }
  }
  for (const rule of rules) {
    if (finite(rule.y)) ys.push(rule.y);
    if (finite(rule.x)) xs.push(rule.x);
  }
  if (zero) ys.push(0);
  if (!xs.some(finite) || !ys.some(finite)) return <Nothing why="no row holds both values" />;
  const sx = linear(xDomain ?? extent(xs, 0.02), [a.x0, a.x1]);
  const sy = linear(yDomain ?? extent(ys, 0.05), [a.y1, a.y0]);

  const names = [];
  for (const layer of built) for (const k of groupBy(layer.rows, layer.series).keys()) if (k !== "" && !names.includes(k)) names.push(k);
  const palette = colors ?? Object.fromEntries(names.map((n, i) => [n, SERIES[i % SERIES.length]]));
  const colorOf = (layer, name) => layer.color ?? palette[name] ?? ACCENT;
  const picking = Boolean(link.selection);

  const marks = [];
  built.forEach((layer, li) => {
    for (const [name, group] of groupBy(layer.rows, layer.series)) {
      const by = layer.by ?? layer.x;
      const sortedRows = [...group].filter((r) => finite(r[layer.x])).sort((p, q) => p[by] - q[by]);
      const color = colorOf(layer, name);
      const key = `${li}-${name}`;
      const broken = (get) => {
        const pts = [];
        let before = null;
        for (const r of sortedRows) {
          if (layer.gap && before != null && Math.abs(r[layer.x] - before) > layer.gap) pts.push(null);
          const v = get(r);
          pts.push(finite(v) ? [sx(r[layer.x]), sy(v)] : null);
          before = r[layer.x];
        }
        return pts;
      };
      if (layer.type === "line") {
        marks.push(<path key={key} d={pathOf(broken((r) => r[layer.y]))} fill="none" stroke={color} strokeWidth={layer.width ?? 1.4} opacity={picking ? 0.35 : layer.opacity ?? 0.95} />);
      } else if (layer.type === "step") {
        let d = "";
        let last = null;
        for (const r of sortedRows) {
          if (!finite(r[layer.y])) continue;
          const px = sx(r[layer.x]);
          const py = sy(r[layer.y]);
          d += last == null ? `M${px.toFixed(1)},${py.toFixed(1)}` : `H${px.toFixed(1)}V${py.toFixed(1)}`;
          last = py;
        }
        marks.push(<path key={key} d={d} fill="none" stroke={color} strokeWidth={layer.width ?? 1.4} />);
      } else if (layer.type === "band" || layer.type === "area") {
        // One closed shape per unbroken run.
        const runs = [];
        let run = [];
        let before = null;
        for (const r of sortedRows) {
          const lo = layer.type === "band" ? r[layer.low] : 0;
          const hi = layer.type === "band" ? r[layer.high] : r[layer.y];
          const gapped = layer.gap && before != null && r[layer.x] - before > layer.gap;
          if (!finite(lo) || !finite(hi) || gapped) {
            if (run.length) runs.push(run);
            run = [];
          }
          if (finite(lo) && finite(hi)) run.push([sx(r[layer.x]), sy(lo), sy(hi)]);
          before = r[layer.x];
        }
        if (run.length) runs.push(run);
        runs.forEach((pts, ri) => {
          const up = pts.map((p) => `${p[0].toFixed(1)},${p[2].toFixed(1)}`).join("L");
          const down = [...pts].reverse().map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("L");
          marks.push(<path key={`${key}-${ri}`} d={`M${up}L${down}Z`} fill={color} opacity={layer.opacity ?? 0.28} stroke="none" />);
        });
      } else if (layer.type === "spikes") {
        for (const r of sortedRows) {
          if (!finite(r[layer.y])) continue;
          const lit = link.lit(r.record);
          marks.push(
            <g key={`${key}-${r.record}`} opacity={lit ? 1 : DIM}>
              <line x1={sx(r[layer.x])} x2={sx(r[layer.x])} y1={sy(0)} y2={sy(r[layer.y])} stroke={color} strokeWidth="1.5" />
              <circle cx={sx(r[layer.x])} cy={sy(r[layer.y])} r={layer.r ?? 3} fill={color}>
                <title>{`${xFormat(r[layer.x])}: ${yFormat(r[layer.y])}`}</title>
              </circle>
            </g>
          );
        }
      }
      if (layer.type === "points" || (picking && (layer.type === "line" || layer.type === "step"))) {
        const shown = layer.type === "points" ? sortedRows : sortedRows.filter((r) => link.lit(r.record));
        const every = Math.max(1, Math.ceil(shown.length / (layer.most ?? 2500)));
        shown.forEach((r, i) => {
          if (i % every || !finite(r[layer.y])) return;
          const lit = link.lit(r.record);
          marks.push(<circle key={`${key}-p-${r.record}`} cx={sx(r[layer.x])} cy={sy(r[layer.y])} r={layer.r ?? 2.2} fill={color} opacity={lit ? layer.opacity ?? 0.85 : DIM} />);
        });
      }
    }
  });

  const first = built[0];
  const toData = (clientX) => {
    const box = svg.current.getBoundingClientRect();
    return sx.invert(((clientX - box.left) / box.width) * w);
  };
  const dragging = link.linked
    ? {
        onPointerDown: (e) => {
          svg.current.setPointerCapture?.(e.pointerId);
          setDrag([toData(e.clientX), toData(e.clientX)]);
        },
        onPointerMove: (e) => drag && setDrag([drag[0], toData(e.clientX)]),
        onPointerUp: () => {
          if (!drag) return;
          const [p, q] = [Math.min(drag[0], drag[1]), Math.max(drag[0], drag[1])];
          setDrag(null);
          if (Math.abs(sx(q) - sx(p)) < 3) return link.set(null);
          link.set(first.rows.filter((r) => finite(r[first.x]) && r[first.x] >= p && r[first.x] <= q).map((r) => r.record));
        },
      }
    : {};

  return (
    <div>
      {showKey && names.length > 1 && <Key title={keyTitle} items={names.map((n) => ({ name: n, color: palette[n] }))} />}
      <Svg w={w} h={h} label={`${yLabel ?? ""} against ${xLabel ?? ""}`} ref={svg} style={{ display: "block", width: "100%", height: "auto", maxWidth: `${w * 1.6}px`, touchAction: "pan-y", cursor: link.linked ? "crosshair" : "default" }} {...dragging}>
        <AxisX scale={sx} a={a} label={xLabel} format={xFormat} />
        <AxisY scale={sy} a={a} label={yLabel} format={yFormat} />
        {marks}
        {rules.map((rule, i) => {
          if (rule.diagonal) {
            const lo = Math.max(sx.domain[0], sy.domain[0]);
            const hi = Math.min(sx.domain[1], sy.domain[1]);
            return <line key={i} x1={sx(lo)} y1={sy(lo)} x2={sx(hi)} y2={sy(hi)} stroke={MUTED} strokeDasharray="4 3" />;
          }
          if (finite(rule.y)) {
            return (
              <g key={i}>
                <line x1={a.x0} x2={a.x1} y1={sy(rule.y)} y2={sy(rule.y)} stroke={rule.color ?? MUTED} strokeDasharray={rule.dash ?? "4 3"} />
                {rule.label && (
                  <text x={a.x1 - 3} y={sy(rule.y) - 3} textAnchor="end" style={textStyle}>
                    {rule.label}
                  </text>
                )}
              </g>
            );
          }
          return (
            <g key={i}>
              <line x1={sx(rule.x)} x2={sx(rule.x)} y1={a.y0} y2={a.y1} stroke={rule.color ?? MUTED} strokeDasharray={rule.dash ?? "4 3"} />
              {rule.label && (
                <text x={sx(rule.x) + 3} y={a.y0 + 10} style={textStyle}>
                  {rule.label}
                </text>
              )}
            </g>
          );
        })}
        {drag && <rect x={Math.min(sx(drag[0]), sx(drag[1]))} y={a.y0} width={Math.abs(sx(drag[1]) - sx(drag[0]))} height={a.h} fill={INK} opacity="0.12" />}
      </Svg>
    </div>
  );
}

/**
 * Bars side by side: one group of bars per category, one bar per series.
 * `cells`: `[{category, series, value, records}]`.
 */
export function GroupedBars({ id, cells, yLabel, xLabel, h = 260, w = 640, stacked = false, colors = null, every = 1 }) {
  const link = useLink(id);
  const a = area(w, h, MARGIN);
  const categories = [...new Set(cells.map((c) => c.category))];
  const series = [...new Set(cells.map((c) => c.series))];
  if (!cells.length) return <Nothing why="no rows" />;
  const palette = colors ?? Object.fromEntries(series.map((n, i) => [n, SERIES[i % SERIES.length]]));
  const outer = bands(categories, [a.x0, a.x1], 0.2);
  const inner = bands(series, [0, outer.width], 0.05);
  const totals = new Map();
  for (const c of cells) totals.set(c.category, (totals.get(c.category) ?? 0) + (finite(c.value) ? c.value : 0));
  const top = stacked ? Math.max(...totals.values()) : Math.max(...cells.map((c) => (finite(c.value) ? c.value : 0)));
  const sy = linear([0, top * 1.05 || 1], [a.y1, a.y0]);
  const base = new Map();
  return (
    <div>
      <Key items={series.map((n) => ({ name: n, color: palette[n] }))} />
      <Svg w={w} h={h} label={yLabel}>
        <AxisY scale={sy} a={a} label={yLabel} />
        <AxisBands scale={outer} a={a} label={xLabel} every={every} max={Math.max(4, Math.floor(outer.step / 6.5))} />
        {cells.map((c) => {
          if (!finite(c.value)) return null;
          const from = stacked ? base.get(c.category) ?? 0 : 0;
          if (stacked) base.set(c.category, from + c.value);
          const lit = !c.records || c.records.some((r) => link.lit(r));
          return (
            <rect
              key={`${c.category}-${c.series}`}
              x={outer(c.category) + (stacked ? 0 : inner(c.series))}
              width={stacked ? outer.width : inner.width}
              y={sy(from + c.value)}
              height={Math.max(0, sy(from) - sy(from + c.value))}
              fill={palette[c.series]}
              opacity={lit ? 0.92 : DIM}
              style={{ cursor: c.records ? "pointer" : "default" }}
              onClick={() => c.records && link.toggle(c.records)}
            >
              <title>{`${c.category}, ${c.series}: ${fmt(c.value)}`}</title>
            </rect>
          );
        })}
      </Svg>
    </div>
  );
}

/**
 * A band per category: a whisker from `low` to `high`, and a dot at `mid` where one is
 * given. Categories run down the page, so long names fit; `side` splits a category into
 * series drawn one under the other.
 */
export function BandsByCategory({ id, rows, category, low, high, mid = null, series = null, xLabel, w = 640, rowHeight = 22, colors = null, left = 150, showKey = true }) {
  const link = useLink(id);
  const categories = [...new Set(rows.map((r) => r[category]))];
  const names = series ? [...new Set(rows.map((r) => r[series]))] : [""];
  const m = { ...MARGIN, l: left };
  const h = m.t + m.b + categories.length * rowHeight;
  const a = area(w, h, m);
  const xs = rows.flatMap((r) => [r[low], r[high]]);
  if (!xs.some(finite)) return <Nothing why="no band has both its ends" />;
  const sx = linear(extent(xs, 0.04), [a.x0, a.x1]);
  const sy = bands(categories, [a.y0, a.y1], 0.25);
  const palette = colors ?? Object.fromEntries(names.map((n, i) => [n, SERIES[i % SERIES.length]]));
  const slot = sy.width / names.length;
  return (
    <div>
      {series && showKey && <Key items={names.map((n) => ({ name: n, color: palette[n] }))} />}
      <Svg w={w} h={h} label={xLabel}>
        <AxisX scale={sx} a={a} label={xLabel} />
        <AxisBands scale={sy} a={a} side="left" max={Math.floor(left / 6.3)} />
        {rows.map((r) => {
          if (!finite(r[low]) || !finite(r[high])) return null;
          const y = sy(r[category]) + slot * (names.indexOf(series ? r[series] : "") + 0.5);
          const color = palette[series ? r[series] : ""] ?? ACCENT;
          return (
            <g key={r.record} opacity={link.lit(r.record) ? 1 : DIM} style={{ cursor: "pointer" }} onClick={() => link.toggle([r.record])}>
              <title>{`${r[category]}${series ? `, ${r[series]}` : ""}: ${fmt(r[low])} to ${fmt(r[high])}`}</title>
              <line x1={sx(r[low])} x2={sx(r[high])} y1={y} y2={y} stroke={color} strokeWidth="3" strokeLinecap="round" />
              <line x1={sx(r[low])} x2={sx(r[low])} y1={y - 4} y2={y + 4} stroke={color} />
              <line x1={sx(r[high])} x2={sx(r[high])} y1={y - 4} y2={y + 4} stroke={color} />
              {mid && finite(r[mid]) && <circle cx={sx(r[mid])} cy={y} r="3.2" fill="var(--paper)" stroke={color} strokeWidth="1.5" />}
            </g>
          );
        })}
      </Svg>
    </div>
  );
}

/**
 * Lanes of time: one lane per category, a bar from `start` to `end` for each row, and a
 * tick for a row that is an instant.
 */
export function Timeline({ id, rows, lane, start, end = null, color = null, xLabel, w = 1000, laneHeight = 24, colors = null, left = 130, xFormat = fmt, rules = [] }) {
  const link = useLink(id);
  const lanes = [...new Set(rows.map((r) => r[lane]))];
  const m = { ...MARGIN, l: left };
  const h = m.t + m.b + lanes.length * laneHeight;
  const a = area(w, h, m);
  const xs = rows.flatMap((r) => [r[start], end ? r[end] : r[start]]);
  if (!xs.some(finite)) return <Nothing why="no row has a time" />;
  const sx = linear(extent(xs, 0.01), [a.x0, a.x1]);
  const sy = bands(lanes, [a.y0, a.y1], 0.3);
  const names = color ? [...new Set(rows.map((r) => r[color]))] : lanes;
  const palette = colors ?? Object.fromEntries(names.map((n, i) => [n, SERIES[i % SERIES.length]]));
  return (
    <div>
      {color && color !== lane && <Key items={names.map((n) => ({ name: n, color: palette[n] }))} />}
      <Svg w={w} h={h} label={xLabel}>
        <AxisX scale={sx} a={a} label={xLabel} format={xFormat} count={10} />
        <AxisBands scale={sy} a={a} side="left" max={Math.floor(left / 6.3)} />
        {rules.map((rule) => (
          <line key={rule.x} x1={sx(rule.x)} x2={sx(rule.x)} y1={a.y0} y2={a.y1} stroke={MUTED} strokeDasharray="4 3" />
        ))}
        {rows.map((r) => {
          if (!finite(r[start])) return null;
          const x0 = sx(r[start]);
          const x1 = end && finite(r[end]) ? sx(r[end]) : x0;
          const fill = palette[color ? r[color] : r[lane]] ?? ACCENT;
          return (
            <rect key={r.record} x={x0} width={Math.max(1.5, x1 - x0)} y={sy(r[lane])} height={sy.width} fill={fill} opacity={link.lit(r.record) ? 0.9 : DIM} rx="1.5" style={{ cursor: "pointer" }} onClick={() => link.toggle([r.record])}>
              <title>{`${r[lane]}: ${xFormat(r[start])}${end ? ` to ${xFormat(r[end])}` : ""}`}</title>
            </rect>
          );
        })}
      </Svg>
    </div>
  );
}
