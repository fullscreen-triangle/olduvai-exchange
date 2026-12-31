import { skewT, tephigram } from "../../lib/science/sounding.js";
import { INK, Key, LINE, MUTED, Nothing, Svg, pathOf, textStyle } from "./base.js";

/**
 * The two diagrams a sounding is read on: the skew-T log-P and the tephigram.
 *
 * Both draw one column of air (temperature and dew point against pressure) over the same
 * background of lines: isobars, isotherms, dry adiabats, saturated adiabats and lines of
 * equal mixing ratio. The geometry is `lib/science/sounding.js`'s; a point there is in a
 * unit square with y upward, and this turns it into the drawing's pixels and clips it.
 *
 * ⚠️ The saturated adiabats are a background grid computed with constants held fixed
 * (Bolton's saturation pressure, a constant latent heat); they are within about half a
 * kelvin of the weather engine's own parcel at 500 hPa. The convective indices printed with
 * the diagram are the engine's, not read off these lines.
 */

const ISOBARS = [1000, 850, 700, 500, 400, 300, 200, 100];
const TEMP = "#d0584a";
const DEW = "#6f9bd1";

function Diagram({ id, geometry, levels, w, h, label, isotherms, thetas, wets, ratios, ground }) {
  const m = { l: 44, r: 12, t: 8, b: 30 };
  const px = (p) => (p ? [m.l + p.x * (w - m.l - m.r), h - m.b - p.y * (h - m.t - m.b)] : null);
  const line = (pts) => pathOf(pts.map(px));
  const air = levels.filter((l) => !l.below_ground && Number.isFinite(l.pressure));
  if (air.length < 2) return <Nothing why="fewer than two levels of air" />;
  const sorted = [...air].sort((a, b) => b.pressure - a.pressure);
  return (
    <div>
      <Key
        items={[
          { name: "temperature", color: TEMP },
          { name: "dew point", color: DEW },
          { name: "dry adiabat", color: "#8a6f4a" },
          { name: "saturated adiabat", color: "#4c9a6a" },
          { name: "mixing ratio (g/kg)", color: "#8a6fc7" },
        ]}
      />
      <Svg w={w} h={h} label={label}>
        <defs>
          <clipPath id={`clip-${id}`}>
            <rect x={m.l} y={m.t} width={w - m.l - m.r} height={h - m.t - m.b} />
          </clipPath>
        </defs>
        <g clipPath={`url(#clip-${id})`}>
          {isotherms.map((t) => (
            <path key={`t${t}`} d={line(geometry.isotherm(t))} fill="none" stroke={t === 0 ? MUTED : LINE} strokeWidth={t === 0 ? 1.2 : 1} />
          ))}
          {thetas.map((th) => (
            <path key={`d${th}`} d={line(geometry.dryAdiabat(th))} fill="none" stroke="#8a6f4a" strokeWidth="0.7" opacity="0.7" />
          ))}
          {wets.map((tw) => (
            <path key={`w${tw}`} d={line(geometry.moistAdiabat(tw))} fill="none" stroke="#4c9a6a" strokeWidth="0.7" strokeDasharray="5 3" opacity="0.8" />
          ))}
          {ratios.map((r) => (
            <path key={`r${r}`} d={line(geometry.mixingRatio(r))} fill="none" stroke="#8a6fc7" strokeWidth="0.7" strokeDasharray="1.5 3" opacity="0.9" />
          ))}
          {ISOBARS.map((p) => (
            <path key={`p${p}`} d={line(geometry.isobar(p))} fill="none" stroke={LINE} />
          ))}
          {Number.isFinite(ground) && <path d={line(geometry.isobar(ground))} fill="none" stroke={INK} strokeDasharray="6 3" opacity="0.6" />}
          <path d={line(sorted.map((l) => geometry.point(l.dew_point, l.pressure)))} fill="none" stroke={DEW} strokeWidth="2" />
          <path d={line(sorted.map((l) => geometry.point(l.temperature, l.pressure)))} fill="none" stroke={TEMP} strokeWidth="2" />
          {sorted.map((l) => {
            const p = px(geometry.point(l.temperature, l.pressure));
            return p ? (
              <circle key={l.record} cx={p[0]} cy={p[1]} r="2.2" fill={TEMP}>
                <title>{`${l.pressure} hPa (${l.height} m): ${l.temperature} °C, dew point ${l.dew_point} °C`}</title>
              </circle>
            ) : null;
          })}
        </g>
        <rect x={m.l} y={m.t} width={w - m.l - m.r} height={h - m.t - m.b} fill="none" stroke={MUTED} opacity="0.6" />
        {ISOBARS.map((p) => {
          const at = px(geometry.isobar(p)[0]);
          return at && at[1] > m.t && at[1] < h - m.b + 1 ? (
            <text key={p} x={m.l - 5} y={at[1] + 3.5} textAnchor="end" style={textStyle}>
              {p}
            </text>
          ) : null;
        })}
        <text transform={`translate(11,${h / 2}) rotate(-90)`} textAnchor="middle" style={{ ...textStyle, fill: INK }}>
          pressure (hPa)
        </text>
        {isotherms.map((t) => {
          const at = px(geometry.isotherm(t)[0]);
          return at && at[0] > m.l + 4 && at[0] < w - m.r - 4 && Math.abs(at[1] - (h - m.b)) < 2 ? (
            <text key={t} x={at[0]} y={h - m.b + 13} textAnchor="middle" style={textStyle}>
              {t}
            </text>
          ) : null;
        })}
        <text x={(m.l + w - m.r) / 2} y={h - 3} textAnchor="middle" style={{ ...textStyle, fill: INK }}>
          temperature (°C) where an isotherm meets the bottom
        </text>
      </Svg>
    </div>
  );
}

const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

/** A skew-T log-P diagram of one column: pressure falls upward on a log scale, isotherms lean to the right. */
export function SkewT({ id = "skewt", levels, ground = null, w = 640, h = 560 }) {
  const g = {
    point: (t, p) => skewT.point(t, p),
    isotherm: (t) => skewT.isotherm(t),
    isobar: (p) => skewT.isobar(p),
    dryAdiabat: (th) => skewT.dryAdiabat(th),
    moistAdiabat: (tw) => skewT.moistAdiabat(tw),
    mixingRatio: (r) => skewT.mixingRatio(r),
  };
  return <Diagram id={id} geometry={g} levels={levels} ground={ground} w={w} h={h} label="skew-T log-P diagram" isotherms={range(-120, 50, 10)} thetas={range(250, 450, 20)} wets={range(0, 32, 8)} ratios={[1, 2, 4, 8, 16]} />;
}

/** A tephigram of one column: isotherms and dry adiabats straight and at right angles, isobars nearly level. */
export function Tephigram({ id = "tephi", levels, ground = null, w = 640, h = 560 }) {
  const g = {
    point: (t, p) => tephigram.point(t, p),
    isotherm: (t) => tephigram.isotherm(t),
    isobar: (p) => tephigram.isobar(p),
    dryAdiabat: (th) => tephigram.dryAdiabat(th),
    moistAdiabat: (tw) => tephigram.moistAdiabat(tw),
    mixingRatio: (r) => tephigram.mixingRatio(r),
  };
  return <Diagram id={id} geometry={g} levels={levels} ground={ground} w={w} h={h} label="tephigram" isotherms={range(-120, 50, 10)} thetas={range(250, 450, 20)} wets={range(0, 32, 8)} ratios={[1, 2, 4, 8, 16]} />;
}
