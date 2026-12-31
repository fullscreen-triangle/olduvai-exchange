import { useRef, useState } from "react";

import { SEQUENTIAL, SERIES, bands, extent, finite, fmt, linear, share } from "../../lib/charts/scale.js";
import { layoutTree, ternary, treemap } from "../../lib/charts/shape.js";
import { ACCENT, AxisY, DIM, INK, Key, LINE, MARGIN, MUTED, Nothing, Svg, area, pathOf, textStyle, useLink } from "./base.js";

/**
 * Charts of many variables, of hierarchies, of sets and of flows: parallel coordinates, a
 * matrix of scatters, a tree, a dendrogram, a treemap, an UpSet plot, a Venn diagram, an
 * alluvial diagram and a triangle of three shares.
 */

/**
 * Parallel coordinates: one line per row across one axis per field, each axis on its own
 * scale. Dragging along an axis selects the rows whose value lies in the range.
 */
export function Parallel({ id, rows, fields, color = null, w = 1000, h = 320, colors = null, most = 1200 }) {
  const link = useLink(id);
  const svg = useRef(null);
  const [drag, setDrag] = useState(null);
  const m = { l: 30, r: 30, t: 34, b: 14 };
  const a = area(w, h, m);
  const usable = rows.filter((r) => fields.every((f) => finite(r[f.name])));
  if (!usable.length) return <Nothing why="no row holds every field" />;
  const sx = (i) => a.x0 + (a.w * i) / (fields.length - 1);
  const scales = fields.map((f) => linear(extent(usable.map((r) => r[f.name]), 0.02), [a.y1, a.y0]));
  const names = color ? [...new Set(usable.map((r) => r[color]))] : [];
  const palette = colors ?? Object.fromEntries(names.map((n, i) => [n, SERIES[i % SERIES.length]]));
  const every = Math.max(1, Math.ceil(usable.length / most));
  const picking = Boolean(link.selection);
  const toSvg = (e) => {
    const box = svg.current.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * w, ((e.clientY - box.top) / box.height) * h];
  };
  return (
    <div>
      {color && <Key items={names.map((n) => ({ name: n, color: palette[n] }))} />}
      {every > 1 && <p className="x-small x-muted" style={{ margin: 0 }}>Every {every}th of {usable.length.toLocaleString("en-GB")} rows is drawn.</p>}
      <Svg
        w={w}
        h={h}
        label="parallel coordinates"
        ref={svg}
        style={{ display: "block", width: "100%", height: "auto", touchAction: "pan-x", cursor: link.linked ? "ns-resize" : "default" }}
        onPointerDown={(e) => {
          if (!link.linked) return;
          const [x, y] = toSvg(e);
          const axis = Math.round(((x - a.x0) / a.w) * (fields.length - 1));
          if (axis < 0 || axis >= fields.length) return;
          setDrag({ axis, y0: y, y1: y });
        }}
        onPointerMove={(e) => drag && setDrag({ ...drag, y1: toSvg(e)[1] })}
        onPointerUp={() => {
          if (!drag) return;
          const s = scales[drag.axis];
          const [lo, hi] = [s.invert(Math.max(drag.y0, drag.y1)), s.invert(Math.min(drag.y0, drag.y1))];
          setDrag(null);
          if (Math.abs(drag.y1 - drag.y0) < 3) return link.set(null);
          link.set(usable.filter((r) => r[fields[drag.axis].name] >= lo && r[fields[drag.axis].name] <= hi).map((r) => r.record));
        }}
      >
        {usable.map((r, i) => {
          const lit = link.lit(r.record);
          if (i % every && !(picking && lit)) return null;
          return <path key={r.record} d={pathOf(fields.map((f, k) => [sx(k), scales[k](r[f.name])]))} fill="none" stroke={color ? palette[r[color]] : ACCENT} strokeWidth="0.8" opacity={picking ? (lit ? 0.8 : 0.04) : 0.28} />;
        })}
        {fields.map((f, k) => (
          <g key={f.name}>
            <line x1={sx(k)} x2={sx(k)} y1={a.y0} y2={a.y1} stroke={MUTED} />
            <text x={sx(k)} y={a.y0 - 18} textAnchor="middle" style={{ ...textStyle, fill: INK }}>
              {f.label ?? f.name}
            </text>
            <text x={sx(k)} y={a.y0 - 5} textAnchor="middle" style={textStyle}>
              {fmt(scales[k].domain[1], 3)}
            </text>
            <text x={sx(k)} y={a.y1 + 11} textAnchor="middle" style={textStyle}>
              {fmt(scales[k].domain[0], 3)}
            </text>
          </g>
        ))}
        {drag && <rect x={sx(drag.axis) - 7} width="14" y={Math.min(drag.y0, drag.y1)} height={Math.abs(drag.y1 - drag.y0)} fill={INK} opacity="0.25" />}
      </Svg>
    </div>
  );
}

/** A matrix of scatters: every pair of fields, the same axes down a column and along a row. */
export function ScatterMatrix({ id, rows, fields, color = null, w = 1000, colors = null, most = 700 }) {
  const link = useLink(id);
  const n = fields.length;
  const gap = 8;
  const left = 34;
  const cell = (w - left - gap * (n - 1)) / n;
  const h = n * cell + gap * (n - 1) + 22;
  const usable = rows.filter((r) => fields.every((f) => finite(r[f.name])));
  if (!usable.length) return <Nothing why="no row holds every field" />;
  const every = Math.max(1, Math.ceil(usable.length / most));
  const shown = usable.filter((_, i) => i % every === 0);
  const domains = fields.map((f) => extent(usable.map((r) => r[f.name]), 0.04));
  const names = color ? [...new Set(usable.map((r) => r[color]))] : [];
  const palette = colors ?? Object.fromEntries(names.map((nm, i) => [nm, SERIES[i % SERIES.length]]));
  const panels = [];
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      const x0 = left + c * (cell + gap);
      const y0 = r * (cell + gap);
      const sx = linear(domains[c], [x0 + 3, x0 + cell - 3]);
      const sy = linear(domains[r], [y0 + cell - 3, y0 + 3]);
      panels.push(
        <g key={`${r}-${c}`}>
          <rect x={x0} y={y0} width={cell} height={cell} fill="none" stroke={LINE} />
          {r === c ? (
            <text x={x0 + cell / 2} y={y0 + cell / 2 + 4} textAnchor="middle" style={{ ...textStyle, fill: INK }}>
              {fields[r].label ?? fields[r].name}
            </text>
          ) : (
            shown.map((row) => <circle key={row.record} cx={sx(row[fields[c].name])} cy={sy(row[fields[r].name])} r="1.3" fill={color ? palette[row[color]] : ACCENT} opacity={link.lit(row.record) ? 0.6 : 0.05} />)
          )}
          {c === 0 && (
            <text x={x0 - 4} y={y0 + 10} textAnchor="end" style={textStyle}>
              {fmt(domains[r][1], 3)}
            </text>
          )}
          {r === n - 1 && (
            <text x={x0 + cell} y={y0 + cell + 12} textAnchor="end" style={textStyle}>
              {fmt(domains[c][1], 3)}
            </text>
          )}
        </g>
      );
    }
  }
  return (
    <div>
      {color && <Key items={names.map((nm) => ({ name: nm, color: palette[nm] }))} />}
      {every > 1 && <p className="x-small x-muted" style={{ margin: 0 }}>Every {every}th of {usable.length.toLocaleString("en-GB")} rows is drawn.</p>}
      <Svg w={w} h={h} label="every pair of the fields">
        {panels}
      </Svg>
    </div>
  );
}

/**
 * A tree, root at the left: each node a dot as large as its count, joined to its parent.
 * `root` is `lib/charts/shape.js:nest`'s. Clicking a node selects its rows.
 */
export function Tree({ id, root, w = 1000, rowHeight = 16, maxDepth = 4, minValue = 1 }) {
  const link = useLink(id);
  const prune = (n, d) => ({ ...n, children: d >= maxDepth ? [] : n.children.filter((c) => c.value >= minValue).map((c) => prune(c, d + 1)) });
  const { nodes, links, leaves, depth } = layoutTree(prune(root, 0));
  if (nodes.length < 2) return <Nothing why="the tree has one node" />;
  const h = Math.max(120, leaves * rowHeight + 20);
  const right = 190;
  const sx = (d) => 12 + ((w - right - 12) * d) / Math.max(1, depth);
  const sy = (x) => 10 + ((h - 20) * (x + 0.5)) / leaves;
  const size = (v) => 2 + Math.sqrt(v / root.value) * 14;
  return (
    <Svg w={w} h={h} label="a tree of the rows">
      {links.map((l, i) => (
        <path key={i} d={`M${sx(l.from.depth)},${sy(l.from.x)}C${(sx(l.from.depth) + sx(l.to.depth)) / 2},${sy(l.from.x)} ${(sx(l.from.depth) + sx(l.to.depth)) / 2},${sy(l.to.x)} ${sx(l.to.depth)},${sy(l.to.x)}`} fill="none" stroke={MUTED} opacity="0.5" />
      ))}
      {nodes.map((n, i) => {
        const lit = n.rows.some((r) => link.lit(r.record));
        return (
          <g key={i} opacity={lit ? 1 : DIM} style={{ cursor: "pointer" }} onClick={() => link.toggle(n.rows.map((r) => r.record))}>
            <title>{`${n.name}: ${n.value.toLocaleString("en-GB")}`}</title>
            <circle cx={sx(n.depth)} cy={sy(n.x)} r={size(n.value)} fill={SERIES[n.depth % SERIES.length]} fillOpacity="0.75" />
            {(n.kids.length === 0 || n.depth === 0) && (
              <text x={sx(n.depth) + size(n.value) + 4} y={sy(n.x) + 3.5} style={textStyle}>
                {`${n.name} (${n.value.toLocaleString("en-GB")})`}
              </text>
            )}
            {n.kids.length > 0 && n.depth > 0 && (
              <text x={sx(n.depth)} y={sy(n.x) - size(n.value) - 2} textAnchor="middle" style={{ ...textStyle, fill: INK }}>
                {n.name}
              </text>
            )}
          </g>
        );
      })}
    </Svg>
  );
}

/**
 * A dendrogram: leaves along the bottom, each join drawn at the distance at which its two
 * halves were joined. `root` is `lib/charts/shape.js:cluster`'s.
 */
export function Dendrogram({ root, w = 1000, h = 300, yLabel = "distance at which two groups join", colorOf = null }) {
  if (!root || !root.children?.length) return <Nothing why="fewer than two items to join" />;
  const { nodes, links, leaves } = layoutTree(root, { by: "height" });
  const m = { ...MARGIN, b: 46 };
  const a = area(w, h, m);
  const sx = (x) => a.x0 + (a.w * (x + 0.5)) / leaves;
  const sy = linear([0, root.height * 1.05 || 1], [a.y1, a.y0]);
  return (
    <Svg w={w} h={h} label="a dendrogram">
      <AxisY scale={sy} a={a} label={yLabel} />
      {links.map((l, i) => (
        <path key={i} d={`M${sx(l.from.x)},${sy(l.from.y)}H${sx(l.to.x)}V${sy(l.to.y)}`} fill="none" stroke={ACCENT} strokeWidth="1.2" />
      ))}
      {nodes
        .filter((n) => !n.kids.length)
        .map((n) => (
          <text key={n.name} transform={`translate(${sx(n.x) + 3},${a.y1 + 6}) rotate(60)`} style={{ ...textStyle, fill: colorOf ? colorOf(n.name) : MUTED }}>
            {n.name}
          </text>
        ))}
    </Svg>
  );
}

/**
 * A treemap: each child of the root a rectangle as large as its count, and inside it its
 * own children. Clicking a rectangle selects its rows.
 */
export function Treemap({ id, root, w = 1000, h = 380, depth = 2 }) {
  const link = useLink(id);
  if (!root.children.length) return <Nothing why="nothing to divide" />;
  const boxes = [];
  const lay = (node, x, y, bw, bh, d, color) => {
    for (const [i, c] of treemap(node.children, x, y, bw, bh).entries()) {
      const fill = d === 0 ? SERIES[i % SERIES.length] : color;
      boxes.push({ ...c, d, fill });
      if (d + 1 < depth && c.children?.length && c.w > 40 && c.h > 30) lay(c, c.x + 2, c.y + 14, c.w - 4, c.h - 16, d + 1, fill);
    }
  };
  lay(root, 0, 0, w, h, 0, null);
  return (
    <Svg w={w} h={h} label="a treemap of the rows">
      {boxes.map((b, i) => {
        const lit = b.rows.some((r) => link.lit(r.record));
        return (
          <g key={i} opacity={lit ? 1 : DIM} style={{ cursor: "pointer" }} onClick={() => link.toggle(b.rows.map((r) => r.record))}>
            <title>{`${b.name}: ${b.value.toLocaleString("en-GB")}`}</title>
            <rect x={b.x + 0.5} y={b.y + 0.5} width={Math.max(0, b.w - 1)} height={Math.max(0, b.h - 1)} fill={b.fill} fillOpacity={b.d === 0 ? 0.28 : 0.5} stroke="var(--paper)" />
            {b.w > 46 && b.h > 13 && (
              <text x={b.x + 4} y={b.y + 11} style={{ fontSize: 10.5, fill: INK }}>
                {String(b.name).length > b.w / 6.2 ? `${String(b.name).slice(0, Math.max(1, Math.floor(b.w / 6.2) - 1))}…` : b.name}
              </text>
            )}
          </g>
        );
      })}
    </Svg>
  );
}

/**
 * An UpSet plot: a bar for each combination of sets that holds members (those in exactly
 * those sets), over a grid of dots that says which sets the combination is. `data` is
 * `lib/charts/shape.js:intersections`'s.
 */
export function UpSet({ id, data, w = 1000, most = 24, recordsOf = null, unit = "members" }) {
  const link = useLink(id);
  const parts = data.parts.slice(0, most);
  if (!parts.length) return <Nothing why="the sets hold nothing" />;
  const left = 250;
  const barH = 150;
  const rowH = 18;
  const h = barH + data.sets.length * rowH + 30;
  const sx = bands(parts.map((_, i) => i), [left, w - 10], 0.25);
  const sy = linear([0, Math.max(...parts.map((p) => p.members.length)) * 1.08], [barH, 12]);
  const sizeMax = Math.max(...data.sets.map((s) => s.size));
  return (
    <Svg w={w} h={h} label="which sets each member is in">
      <AxisY scale={sy} a={{ x0: left, x1: w - 10, y0: 12, y1: barH }} label={`${unit} in exactly these sets`} count={4} />
      {parts.map((p, i) => {
        const records = recordsOf ? p.members.flatMap(recordsOf) : null;
        const lit = !records || records.some((r) => link.lit(r));
        return (
          <g key={i} opacity={lit ? 1 : DIM} style={{ cursor: records ? "pointer" : "default" }} onClick={() => records && link.toggle(records)}>
            <title>{`${p.sets.join(" + ")}: ${p.members.length} — ${p.members.slice(0, 12).join(", ")}${p.members.length > 12 ? ", …" : ""}`}</title>
            <rect x={sx(i)} width={sx.width} y={sy(p.members.length)} height={barH - sy(p.members.length)} fill={ACCENT} />
            <text x={sx.centre(i)} y={sy(p.members.length) - 3} textAnchor="middle" style={textStyle}>
              {p.members.length}
            </text>
            {data.sets.map((s, k) => (
              <circle key={s.name} cx={sx.centre(i)} cy={barH + 16 + k * rowH} r="4.5" fill={p.sets.includes(s.name) ? INK : LINE} />
            ))}
            {p.sets.length > 1 && (
              <line x1={sx.centre(i)} x2={sx.centre(i)} y1={barH + 16 + Math.min(...p.sets.map((n) => data.sets.findIndex((s) => s.name === n))) * rowH} y2={barH + 16 + Math.max(...p.sets.map((n) => data.sets.findIndex((s) => s.name === n))) * rowH} stroke={INK} strokeWidth="1.6" />
            )}
          </g>
        );
      })}
      {data.sets.map((s, k) => (
        <g key={s.name}>
          <rect x={left - 12 - (70 * s.size) / sizeMax} width={(70 * s.size) / sizeMax} y={barH + 10 + k * rowH} height="12" fill={MUTED} opacity="0.5" />
          <text x={left - 88} y={barH + 20 + k * rowH} textAnchor="end" style={textStyle}>
            {`${s.name} (${s.size})`}
          </text>
        </g>
      ))}
    </Svg>
  );
}

/**
 * A Venn diagram of two or three sets: circles that overlap, with the count of members in
 * each part written in it. ⚠️ The areas are not to scale; the numbers are the content.
 */
export function Venn({ data, w = 480 }) {
  const sets = data.sets.slice(0, 3);
  if (sets.length < 2) return <Nothing why="fewer than two sets" />;
  const h = sets.length === 2 ? 250 : 360;
  const r = 110;
  const centres = sets.length === 2 ? [[w / 2 - 62, 125], [w / 2 + 62, 125]] : [[w / 2 - 66, 135], [w / 2 + 66, 135], [w / 2, 245]];
  const count = (names) => data.parts.filter((p) => p.sets.length === names.length && names.every((n) => p.sets.includes(n))).reduce((n, p) => n + p.members.length, 0);
  const names = sets.map((s) => s.name);
  const spots = sets.length === 2
    ? [[[names[0]], [centres[0][0] - 50, 130]], [[names[1]], [centres[1][0] + 50, 130]], [names, [w / 2, 130]]]
    : [
        [[names[0]], [centres[0][0] - 52, 115]],
        [[names[1]], [centres[1][0] + 52, 115]],
        [[names[2]], [w / 2, 300]],
        [[names[0], names[1]], [w / 2, 100]],
        [[names[0], names[2]], [w / 2 - 62, 215]],
        [[names[1], names[2]], [w / 2 + 62, 215]],
        [names, [w / 2, 175]],
      ];
  return (
    <div>
      <Key items={sets.map((s, i) => ({ name: `${s.name} (${s.size})`, color: SERIES[i] }))} />
      <Svg w={w} h={h} label="which sets share members">
        {centres.map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r={r} fill={SERIES[i]} fillOpacity="0.22" stroke={SERIES[i]} />
        ))}
        {spots.map(([which, [x, y]], i) => (
          <text key={i} x={x} y={y} textAnchor="middle" style={{ fontSize: 15, fill: INK }}>
            {count(which)}
          </text>
        ))}
      </Svg>
    </div>
  );
}

/**
 * An alluvial diagram: a column of categories per stage, and bands between neighbouring
 * stages as wide as the rows that go from one category to the other. `data` is
 * `lib/charts/shape.js:flows`'s; `order` fixes the order of categories in every column.
 */
export function Alluvial({ id, data, order = null, w = 1000, h = 340, colors = null, labels = null }) {
  const link = useLink(id);
  const m = { l: 10, r: 10, t: 24, b: 8 };
  const a = area(w, h, m);
  const stages = data.columns;
  if (stages.length < 2) return <Nothing why="fewer than two stages" />;
  const names = order ?? [...new Set(stages.flatMap((s) => s.categories.map((c) => c.name)))];
  const palette = colors ?? Object.fromEntries(names.map((n, i) => [n, SERIES[i % SERIES.length]]));
  const barW = 12;
  const sx = (i) => a.x0 + ((a.w - barW) * i) / (stages.length - 1);
  const total = Math.max(...stages.map((s) => s.categories.reduce((n, c) => n + c.count, 0)));
  const pad = 6;
  const k = (a.h - pad * (names.length - 1)) / total;
  const boxes = stages.map((s) => {
    let y = a.y0;
    const out = new Map();
    for (const name of names) {
      const c = s.categories.find((q) => q.name === name);
      if (!c) continue;
      out.set(name, { y, h: c.count * k, out: 0, into: 0, count: c.count });
      y += c.count * k + pad;
    }
    return out;
  });
  const links = [...data.links].sort((p, q) => names.indexOf(p.from) - names.indexOf(q.from) || names.indexOf(p.to) - names.indexOf(q.to));
  return (
    <div>
      <Key items={names.map((n) => ({ name: n, color: palette[n] }))} />
      <Svg w={w} h={h} label="rows passing from stage to stage">
        {links.map((l, i) => {
          const from = boxes[l.stage].get(l.from);
          const to = boxes[l.stage + 1].get(l.to);
          if (!from || !to) return null;
          const hh = l.count * k;
          const y0 = from.y + from.out;
          const y1 = to.y + to.into;
          from.out += hh;
          to.into += hh;
          const x0 = sx(l.stage) + barW;
          const x1 = sx(l.stage + 1);
          const mid = (x0 + x1) / 2;
          const lit = l.rows.some((r) => link.lit(r.record));
          return (
            <path key={i} d={`M${x0},${y0}C${mid},${y0} ${mid},${y1} ${x1},${y1}V${y1 + hh}C${mid},${y1 + hh} ${mid},${y0 + hh} ${x0},${y0 + hh}Z`} fill={palette[l.from]} opacity={lit ? 0.42 : 0.06} style={{ cursor: "pointer" }} onClick={() => link.toggle(l.rows.map((r) => r.record))}>
              <title>{`${l.from} → ${l.to}: ${l.count}`}</title>
            </path>
          );
        })}
        {stages.map((s, i) => (
          <g key={s.stage}>
            <text x={sx(i) + barW / 2} y={a.y0 - 8} textAnchor={i === 0 ? "start" : i === stages.length - 1 ? "end" : "middle"} style={{ ...textStyle, fill: INK }}>
              {labels?.[i] ?? s.stage}
            </text>
            {[...boxes[i].entries()].map(([name, b]) => (
              <rect key={name} x={sx(i)} width={barW} y={b.y} height={Math.max(1, b.h)} fill={palette[name]}>
                <title>{`${labels?.[i] ?? s.stage}, ${name}: ${b.count}`}</title>
              </rect>
            ))}
          </g>
        ))}
      </Svg>
    </div>
  );
}

/**
 * A triangle of three shares. `points`: `[{a, b, c, label, color, record}]`; the corners
 * are named by `corners` (top, bottom left, bottom right). `regions`: outlines to draw
 * inside it, each `{name, ring: [[a, b, c], …]}`.
 */
export function Ternary({ id, points, corners, w = 480, regions = [], ramp = SEQUENTIAL, shadeBy = null, shadeLabel = null }) {
  const link = useLink(id);
  const side = w - 80;
  const h = side * (Math.sqrt(3) / 2) + 60;
  const px = ([x, y]) => [40 + x * side, 24 + y * side];
  const usable = points.map((p) => ({ ...p, at: ternary(p.a, p.b, p.c) })).filter((p) => p.at);
  if (!usable.length) return <Nothing why="no point has three shares" />;
  const values = shadeBy ? usable.map(shadeBy) : [];
  const [lo, hi] = extent(values);
  const grid = [];
  for (let i = 1; i < 5; i += 1) {
    const f = i / 5;
    grid.push([ternary(f, 1 - f, 0), ternary(f, 0, 1 - f)], [ternary(1 - f, f, 0), ternary(0, f, 1 - f)], [ternary(1 - f, 0, f), ternary(0, 1 - f, f)]);
  }
  return (
    <div>
      {shadeBy && <p className="x-legend" style={{ margin: "0 0 0.3rem" }}>{shadeLabel}: {fmt(lo)} to {fmt(hi)}, dark to light</p>}
      <Svg w={w} h={h} label="three shares of a whole">
        {grid.map(([p, q], i) => (
          <line key={i} x1={px(p)[0]} y1={px(p)[1]} x2={px(q)[0]} y2={px(q)[1]} stroke={LINE} />
        ))}
        <path d={`${pathOf([ternary(1, 0, 0), ternary(0, 1, 0), ternary(0, 0, 1)].map(px))}Z`} fill="none" stroke={MUTED} />
        {regions.map((region) => (
          <path key={region.name} d={`${pathOf(region.ring.map(([p, q, r]) => px(ternary(p, q, r))))}Z`} fill="none" stroke={MUTED} strokeDasharray="3 3">
            <title>{region.name}</title>
          </path>
        ))}
        <text x={px(ternary(1, 0, 0))[0]} y={px(ternary(1, 0, 0))[1] - 8} textAnchor="middle" style={{ ...textStyle, fill: INK }}>{corners[0]}</text>
        <text x={px(ternary(0, 1, 0))[0]} y={px(ternary(0, 1, 0))[1] + 16} textAnchor="start" style={{ ...textStyle, fill: INK }}>{corners[1]}</text>
        <text x={px(ternary(0, 0, 1))[0]} y={px(ternary(0, 0, 1))[1] + 16} textAnchor="end" style={{ ...textStyle, fill: INK }}>{corners[2]}</text>
        {usable.map((p, i) => {
          const [x, y] = px(p.at);
          const lit = p.record == null || link.lit(p.record);
          return (
            <circle key={p.record ?? i} cx={x} cy={y} r={p.r ?? 3} fill={p.color ?? (shadeBy ? ramp(share(shadeBy(p), lo, hi)) : ACCENT)} opacity={lit ? 0.85 : DIM} style={{ cursor: p.record != null ? "pointer" : "default" }} onClick={() => p.record != null && link.toggle([p.record])}>
              <title>{p.label ?? `${corners[0]} ${fmt(p.a, 3)}, ${corners[1]} ${fmt(p.b, 3)}, ${corners[2]} ${fmt(p.c, 3)}`}</title>
            </circle>
          );
        })}
      </Svg>
    </div>
  );
}
