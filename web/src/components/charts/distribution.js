import { SERIES, bands, extent, finite, fmt, linear } from "../../lib/charts/scale.js";
import { boxStats, density } from "../../lib/charts/shape.js";
import { ACCENT, AxisBands, AxisX, AxisY, DIM, INK, Key, MARGIN, MUTED, Nothing, Svg, area, pathOf, useLink } from "./base.js";

/**
 * How values are spread: boxes, violins, smoothed curves, and ridges of curves.
 *
 * ⭐ Each group's mark is made from every reading of the group, and clicking it selects
 * those readings, so a box is a way in to its rows and not a summary that hides them.
 */

function groupsOf(rows, group, value, order) {
  const map = new Map();
  for (const r of rows) {
    const k = r[group] ?? "—";
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  }
  const names = order ? order.filter((n) => map.has(n)) : [...map.keys()];
  return names.map((name) => ({ name, rows: map.get(name), values: map.get(name).map((r) => r[value]).filter(finite) }));
}

/** A box per group: quartiles, median, whiskers within 1.5 boxes of the box, and the values beyond. */
export function BoxPlot({ id, rows, group, value, order = null, yLabel, xLabel, h = 280, w = 640, color = ACCENT, every = 1 }) {
  const link = useLink(id);
  const a = area(w, h, MARGIN);
  const groups = groupsOf(rows, group, value, order).map((g) => ({ ...g, box: boxStats(g.values) })).filter((g) => g.box);
  if (!groups.length) return <Nothing why="no group holds a value" />;
  const sx = bands(groups.map((g) => g.name), [a.x0, a.x1], 0.3);
  const sy = linear(extent(groups.flatMap((g) => [g.box.min, g.box.max]), 0.05), [a.y1, a.y0]);
  return (
    <Svg w={w} h={h} label={`${yLabel} by ${xLabel}`}>
      <AxisY scale={sy} a={a} label={yLabel} />
      <AxisBands scale={sx} a={a} label={xLabel} every={every} max={Math.max(4, Math.floor(sx.step / 6.5))} />
      {groups.map((g) => {
        const x = sx(g.name);
        const c = sx.centre(g.name);
        const lit = g.rows.some((r) => link.lit(r.record));
        return (
          <g key={g.name} opacity={lit ? 1 : DIM} style={{ cursor: "pointer" }} onClick={() => link.toggle(g.rows.map((r) => r.record))}>
            <title>{`${g.name}: median ${fmt(g.box.median)}, quartiles ${fmt(g.box.q1)} to ${fmt(g.box.q3)}, ${g.box.n} readings`}</title>
            <line x1={c} x2={c} y1={sy(g.box.low)} y2={sy(g.box.high)} stroke={color} />
            <rect x={x} width={sx.width} y={sy(g.box.q3)} height={Math.max(1, sy(g.box.q1) - sy(g.box.q3))} fill={color} fillOpacity="0.3" stroke={color} />
            <line x1={x} x2={x + sx.width} y1={sy(g.box.median)} y2={sy(g.box.median)} stroke={INK} strokeWidth="1.6" />
            {g.box.outliers.slice(0, 60).map((v, i) => (
              <circle key={i} cx={c} cy={sy(v)} r="1.8" fill="none" stroke={color} />
            ))}
          </g>
        );
      })}
    </Svg>
  );
}

/** A violin per group: the smoothed density mirrored about the group's axis, with its median. */
export function Violin({ id, rows, group, value, order = null, yLabel, xLabel, h = 300, w = 640, color = ACCENT, every = 1 }) {
  const link = useLink(id);
  const a = area(w, h, MARGIN);
  const groups = groupsOf(rows, group, value, order).filter((g) => g.values.length >= 5);
  if (!groups.length) return <Nothing why="no group holds five values" />;
  const range = extent(groups.flatMap((g) => g.values), 0.05);
  const sx = bands(groups.map((g) => g.name), [a.x0, a.x1], 0.1);
  const sy = linear(range, [a.y1, a.y0]);
  const shapes = groups.map((g) => ({ ...g, d: density(g.values, { points: 48, range }), box: boxStats(g.values) }));
  const peak = Math.max(...shapes.flatMap((g) => g.d.rows.map((p) => p.density)));
  return (
    <Svg w={w} h={h} label={`${yLabel} by ${xLabel}`}>
      <AxisY scale={sy} a={a} label={yLabel} />
      <AxisBands scale={sx} a={a} label={xLabel} every={every} max={Math.max(4, Math.floor(sx.step / 6.5))} />
      {shapes.map((g) => {
        const c = sx.centre(g.name);
        const half = sx.width / 2;
        const right = g.d.rows.map((p) => [c + (p.density / peak) * half, sy(p.x)]);
        const left = [...g.d.rows].reverse().map((p) => [c - (p.density / peak) * half, sy(p.x)]);
        const lit = g.rows.some((r) => link.lit(r.record));
        return (
          <g key={g.name} opacity={lit ? 1 : DIM} style={{ cursor: "pointer" }} onClick={() => link.toggle(g.rows.map((r) => r.record))}>
            <title>{`${g.name}: ${g.values.length} readings, median ${fmt(g.box.median)}; kernel width ${fmt(g.d.bandwidth, 3)}`}</title>
            <path d={`${pathOf([...right, ...left])}Z`} fill={color} fillOpacity="0.32" stroke={color} />
            <line x1={c} x2={c} y1={sy(g.box.q1)} y2={sy(g.box.q3)} stroke={INK} strokeWidth="2.5" />
            <circle cx={c} cy={sy(g.box.median)} r="2.6" fill="var(--paper)" stroke={INK} />
          </g>
        );
      })}
    </Svg>
  );
}

/** Smoothed densities as curves on one axis, one per group. */
export function Densities({ rows, group = null, value, xLabel, h = 260, w = 640, colors = null }) {
  const a = area(w, h, MARGIN);
  const groups = group ? groupsOf(rows, group, value) : [{ name: "", values: rows.map((r) => r[value]).filter(finite) }];
  const usable = groups.filter((g) => g.values.length >= 5);
  if (!usable.length) return <Nothing why="fewer than five values" />;
  const range = extent(usable.flatMap((g) => g.values), 0.08);
  const curves = usable.map((g) => ({ ...g, d: density(g.values, { points: 90, range }) }));
  const sx = linear(range, [a.x0, a.x1]);
  const sy = linear([0, Math.max(...curves.flatMap((g) => g.d.rows.map((p) => p.density))) * 1.05], [a.y1, a.y0]);
  const palette = colors ?? Object.fromEntries(curves.map((g, i) => [g.name, SERIES[i % SERIES.length]]));
  return (
    <div>
      {group && <Key items={curves.map((g) => ({ name: `${g.name} (${g.values.length})`, color: palette[g.name] }))} />}
      <Svg w={w} h={h} label={`density of ${xLabel}`}>
        <AxisX scale={sx} a={a} label={xLabel} />
        <AxisY scale={sy} a={a} label="density" />
        {curves.map((g) => (
          <path key={g.name} d={pathOf(g.d.rows.map((p) => [sx(p.x), sy(p.density)]))} fill="none" stroke={palette[g.name] ?? ACCENT} strokeWidth="1.6">
            <title>{`${g.name}: kernel width ${fmt(g.d.bandwidth, 3)} (Silverman's rule)`}</title>
          </path>
        ))}
      </Svg>
    </div>
  );
}

/** One smoothed density per group, each on its own line down the page: how a spread moves from group to group. */
export function Ridges({ id, rows, group, value, order = null, xLabel, w = 640, rowHeight = 26, color = ACCENT, left = 70 }) {
  const link = useLink(id);
  const groups = groupsOf(rows, group, value, order).filter((g) => g.values.length >= 5);
  if (!groups.length) return <Nothing why="no group holds five values" />;
  const m = { ...MARGIN, l: left, t: 30 };
  const h = m.t + m.b + groups.length * rowHeight;
  const a = area(w, h, m);
  const range = extent(groups.flatMap((g) => g.values), 0.05);
  const sx = linear(range, [a.x0, a.x1]);
  const curves = groups.map((g) => ({ ...g, d: density(g.values, { points: 70, range }) }));
  const peak = Math.max(...curves.flatMap((g) => g.d.rows.map((p) => p.density)));
  return (
    <Svg w={w} h={h} label={`${xLabel} by group`}>
      <AxisX scale={sx} a={a} label={xLabel} />
      {curves.map((g, i) => {
        const base = a.y0 + (i + 1) * rowHeight;
        const pts = g.d.rows.map((p) => [sx(p.x), base - (p.density / peak) * rowHeight * 2.2]);
        const lit = g.rows.some((r) => link.lit(r.record));
        return (
          <g key={g.name} opacity={lit ? 1 : DIM} style={{ cursor: "pointer" }} onClick={() => link.toggle(g.rows.map((r) => r.record))}>
            <path d={`${pathOf(pts)}L${sx(range[1]).toFixed(1)},${base}L${sx(range[0]).toFixed(1)},${base}Z`} fill={color} fillOpacity="0.28" stroke={color} />
            <text x={a.x0 - 6} y={base - 2} textAnchor="end" style={{ fill: MUTED, fontSize: 11 }}>
              {g.name}
            </text>
          </g>
        );
      })}
    </Svg>
  );
}
