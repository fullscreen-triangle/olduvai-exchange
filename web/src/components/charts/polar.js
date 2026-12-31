import { SERIES, finite, fmt } from "../../lib/charts/scale.js";
import { ACCENT, DIM, INK, Key, LINE, MUTED, Nothing, Svg, pathOf, textStyle, useLink } from "./base.js";

/**
 * Charts round a centre: a sky or a horizon by bearing, a rose of directions, and a
 * hodograph of winds.
 *
 * Bearings are clockwise from north, north up. In a sky plot the centre is straight
 * overhead and the rim is the level horizon, so the distance from the centre is the angle
 * from overhead. In a bearing plot the radius is a quantity that grows outwards.
 */

const RAD = Math.PI / 180;
const at = (cx, cy, r, bearing) => [cx + r * Math.sin(bearing * RAD), cy - r * Math.cos(bearing * RAD)];
const COMPASS = [["N", 0], ["E", 90], ["S", 180], ["W", 270]];

function Rings({ cx, cy, R, rings, labelOf }) {
  return (
    <g>
      {rings.map((ring) => (
        <g key={ring.value}>
          <circle cx={cx} cy={cy} r={ring.r} fill="none" stroke={LINE} />
          <text x={cx + 3} y={cy - ring.r + 11} style={textStyle}>
            {labelOf(ring.value)}
          </text>
        </g>
      ))}
      {Array.from({ length: 12 }, (_, i) => i * 30).map((b) => {
        const [x, y] = at(cx, cy, R, b);
        return <line key={b} x1={cx} y1={cy} x2={x} y2={y} stroke={LINE} />;
      })}
      <circle cx={cx} cy={cy} r={R} fill="none" stroke={MUTED} opacity="0.6" />
      {COMPASS.map(([name, b]) => {
        const [x, y] = at(cx, cy, R + 12, b);
        return (
          <text key={name} x={x} y={y + 4} textAnchor="middle" style={{ ...textStyle, fill: INK }}>
            {name}
          </text>
        );
      })}
    </g>
  );
}

/**
 * The sky from a place. `points`: `[{bearing, elevation, series, record, t}]`, drawn only
 * where the elevation is at or above the level horizon; points of one series that follow
 * one another closely in `t` are joined. `horizon`: `[{bearing, low, high}]`, the band of
 * the ground's horizon, shaded from the rim inwards.
 */
export function SkyPlot({ id, points, horizon = null, w = 480, colors = null, join = null, label = "the sky from the place" }) {
  const link = useLink(id);
  const h = w;
  const cx = w / 2;
  const cy = h / 2;
  const R = w / 2 - 26;
  const radius = (elevation) => (R * (90 - elevation)) / 90;
  const up = points.filter((p) => finite(p.elevation) && finite(p.bearing) && p.elevation >= 0);
  if (!up.length && !horizon) return <Nothing why="nothing is above the level horizon" />;
  const names = [...new Set(up.map((p) => p.series))];
  const palette = colors ?? Object.fromEntries(names.map((n, i) => [n, SERIES[i % SERIES.length]]));
  const rings = [0, 30, 60].map((e) => ({ value: e, r: radius(e) }));
  const tracks = [];
  if (join != null) {
    for (const name of names) {
      let run = [];
      let before = null;
      for (const p of up.filter((q) => q.series === name)) {
        if (before != null && p.t - before > join) {
          tracks.push({ name, run });
          run = [];
        }
        run.push(at(cx, cy, radius(p.elevation), p.bearing));
        before = p.t;
      }
      if (run.length) tracks.push({ name, run });
    }
  }
  const ground = horizon?.filter((b) => finite(b.high) && finite(b.low));
  return (
    <div>
      <Key items={names.map((n) => ({ name: n, color: palette[n] }))} />
      <Svg w={w} h={h} label={label}>
        <Rings cx={cx} cy={cy} R={R} rings={rings} labelOf={(e) => `${e}°`} />
        {ground?.length > 0 && (
          <g>
            <path
              d={`${pathOf(ground.map((b) => at(cx, cy, R, b.bearing)))}Z${pathOf([...ground].reverse().map((b) => at(cx, cy, radius(Math.max(0, b.high)), b.bearing)))}Z`}
              fill={MUTED}
              fillRule="evenodd"
              opacity="0.22"
            >
              <title>up to the upper end of the ground&apos;s horizon</title>
            </path>
            <path d={`${pathOf(ground.map((b) => at(cx, cy, radius(Math.max(0, b.low)), b.bearing)))}Z`} fill="none" stroke={MUTED} strokeDasharray="3 3">
              <title>the lower end of the ground&apos;s horizon</title>
            </path>
          </g>
        )}
        {tracks.map((t, i) => (
          <path key={i} d={pathOf(t.run)} fill="none" stroke={palette[t.name]} strokeWidth="1.2" opacity="0.7" />
        ))}
        {up.map((p) => {
          const [x, y] = at(cx, cy, radius(p.elevation), p.bearing);
          return (
            <circle key={p.record} cx={x} cy={y} r="2.4" fill={palette[p.series] ?? ACCENT} opacity={link.lit(p.record) ? 0.95 : DIM} style={{ cursor: "pointer" }} onClick={() => link.toggle([p.record])}>
              <title>{`${p.series}: ${fmt(p.elevation, 3)}° up, bearing ${fmt(p.bearing, 3)}°`}</title>
            </circle>
          );
        })}
      </Svg>
    </div>
  );
}

/**
 * A quantity by bearing, growing outwards: lines and bands round the compass.
 * `series`: `[{name, points: [{bearing, value, low, high}]}]`.
 */
export function BearingPlot({ series, w = 480, max = null, min = 0, label, unit = "", colors = null }) {
  const h = w;
  const cx = w / 2;
  const cy = h / 2;
  const R = w / 2 - 26;
  const all = series.flatMap((s) => s.points.flatMap((p) => [p.value, p.low, p.high])).filter(finite);
  if (!all.length) return <Nothing why="no bearing has a value" />;
  const top = max ?? Math.max(...all);
  const radius = (v) => (R * (Math.min(top, Math.max(min, v)) - min)) / (top - min || 1);
  const rings = [0.25, 0.5, 0.75, 1].map((f) => ({ value: min + f * (top - min), r: R * f }));
  const palette = colors ?? Object.fromEntries(series.map((s, i) => [s.name, SERIES[i % SERIES.length]]));
  return (
    <div>
      <Key items={series.map((s) => ({ name: s.name, color: palette[s.name] }))} />
      <Svg w={w} h={h} label={label}>
        <Rings cx={cx} cy={cy} R={R} rings={rings} labelOf={(v) => `${fmt(v, 3)}${unit}`} />
        {series.map((s) => {
          const banded = s.points.filter((p) => finite(p.low) && finite(p.high));
          const line = s.points.filter((p) => finite(p.value));
          return (
            <g key={s.name}>
              {banded.length > 2 && (
                <path d={`${pathOf(banded.map((p) => at(cx, cy, radius(p.high), p.bearing)))}Z${pathOf([...banded].reverse().map((p) => at(cx, cy, radius(p.low), p.bearing)))}Z`} fill={palette[s.name]} fillRule="evenodd" opacity="0.3" />
              )}
              {line.length > 1 && <path d={`${pathOf(line.map((p) => at(cx, cy, radius(p.value), p.bearing)))}${s.closed === false ? "" : "Z"}`} fill="none" stroke={palette[s.name]} strokeWidth="1.5" />}
            </g>
          );
        })}
      </Svg>
    </div>
  );
}

/**
 * A rose: one wedge per sector of the compass, as long as its count, split into classes
 * stacked outwards. `sectors`: `[{bearing, parts: [{name, value, records?}]}]`; `width` is
 * a sector's width in degrees.
 */
export function Rose({ id, sectors, width = 22.5, w = 480, label, unit = "", colors = null, order = null }) {
  const link = useLink(id);
  const h = w;
  const cx = w / 2;
  const cy = h / 2;
  const R = w / 2 - 26;
  const totals = sectors.map((s) => s.parts.reduce((n, p) => n + (finite(p.value) ? p.value : 0), 0));
  const top = Math.max(...totals, 0);
  if (!top) return <Nothing why="no direction was read" />;
  const names = order ?? [...new Set(sectors.flatMap((s) => s.parts.map((p) => p.name)))];
  const palette = colors ?? Object.fromEntries(names.map((n, i) => [n, SERIES[i % SERIES.length]]));
  const rings = [0.25, 0.5, 0.75, 1].map((f) => ({ value: f * top, r: R * Math.sqrt(f) }));
  // Area, not length, carries the count: the radius grows as the root.
  const radius = (v) => R * Math.sqrt(v / top);
  const wedge = (b, r0, r1) => {
    const a0 = b - width / 2 + 1;
    const a1 = b + width / 2 - 1;
    const [x0, y0] = at(cx, cy, r1, a0);
    const [x1, y1] = at(cx, cy, r1, a1);
    const [x2, y2] = at(cx, cy, r0, a1);
    const [x3, y3] = at(cx, cy, r0, a0);
    return `M${x0.toFixed(1)},${y0.toFixed(1)}A${r1.toFixed(1)},${r1.toFixed(1)} 0 0 1 ${x1.toFixed(1)},${y1.toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}A${r0.toFixed(1)},${r0.toFixed(1)} 0 0 0 ${x3.toFixed(1)},${y3.toFixed(1)}Z`;
  };
  return (
    <div>
      <Key items={names.map((n) => ({ name: n, color: palette[n] }))} />
      <Svg w={w} h={h} label={label}>
        <Rings cx={cx} cy={cy} R={R} rings={rings} labelOf={(v) => `${fmt(v, 3)}${unit}`} />
        {sectors.map((s) => {
          let base = 0;
          return names.map((name) => {
            const part = s.parts.find((p) => p.name === name);
            if (!part || !finite(part.value) || part.value <= 0) return null;
            const from = base;
            base += part.value;
            const lit = !part.records || part.records.some((r) => link.lit(r));
            return (
              <path key={`${s.bearing}-${name}`} d={wedge(s.bearing, radius(from), radius(base))} fill={palette[name]} opacity={lit ? 0.92 : DIM} style={{ cursor: part.records ? "pointer" : "default" }} onClick={() => part.records && link.toggle(part.records)}>
                <title>{`from ${fmt(s.bearing, 4)}°, ${name}: ${fmt(part.value, 4)}${unit}`}</title>
              </path>
            );
          });
        })}
      </Svg>
    </div>
  );
}

/**
 * A hodograph: the wind at each height as a point (eastward, northward), joined from the
 * lowest level up. `levels`: `[{u, v, label}]` in metres a second.
 */
export function Hodograph({ levels, w = 480, label = "wind at each height", tracks = null }) {
  const h = w;
  const cx = w / 2;
  const cy = h / 2;
  const R = w / 2 - 26;
  const lines = tracks ?? [{ name: "", levels }];
  const all = lines.flatMap((t) => t.levels).filter((l) => finite(l.u) && finite(l.v));
  if (!all.length) return <Nothing why="no level has a wind" />;
  const top = Math.ceil(Math.max(...all.map((l) => Math.hypot(l.u, l.v))) / 5) * 5 || 5;
  const k = R / top;
  const rings = [0.25, 0.5, 0.75, 1].map((f) => ({ value: f * top, r: R * f }));
  return (
    <div>
      {lines.length > 1 && <Key items={lines.map((t, i) => ({ name: t.name, color: SERIES[i % SERIES.length] }))} />}
      <Svg w={w} h={h} label={label}>
        <Rings cx={cx} cy={cy} R={R} rings={rings} labelOf={(v) => `${fmt(v, 3)} m/s`} />
        {lines.map((t, i) => {
          const pts = t.levels.filter((l) => finite(l.u) && finite(l.v));
          const color = SERIES[i % SERIES.length];
          return (
            <g key={t.name}>
              <path d={pathOf(pts.map((l) => [cx + l.u * k, cy - l.v * k]))} fill="none" stroke={color} strokeWidth="1.6" />
              {pts.map((l) => (
                <g key={l.label}>
                  <circle cx={cx + l.u * k} cy={cy - l.v * k} r="2.6" fill={color}>
                    <title>{`${l.label}: ${fmt(Math.hypot(l.u, l.v), 3)} m/s, blowing towards ${fmt(((Math.atan2(l.u, l.v) / RAD) + 360) % 360, 3)}°`}</title>
                  </circle>
                  {lines.length === 1 && (
                    <text x={cx + l.u * k + 5} y={cy - l.v * k - 4} style={textStyle}>
                      {l.label}
                    </text>
                  )}
                </g>
              ))}
            </g>
          );
        })}
      </Svg>
    </div>
  );
}
