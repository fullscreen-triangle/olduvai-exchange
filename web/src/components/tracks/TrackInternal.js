/**
 * The engine's model systems: what it inferred that no sensor reported directly.
 *
 * # ⚠️ Read this before reading the charts
 *
 * The engine was written against **wearable** recordings, and three of its systems are models
 * of a person on foot: Keller's propulsion model (force and anaerobic energy per unit mass), a
 * spring–mass model of a runner's vertical excursion, and heart rate. They are drawn here
 * because they are part of what the engine computed and hiding a computed thing is its own kind
 * of dishonesty — but **on a haulage trace they describe nothing**. A lorry has no stride.
 *
 * ⭐ That is not a defect of the page, and it is visible on it. `TrackSummary`'s agreement
 * table shows `keller` *declined* window after window on a vehicle recording, which is the
 * decision procedure correctly reporting that a runner's model does not fit. These charts are
 * the other half of that statement: what the model would have had to be true.
 *
 * So this section is collapsed by default in `TrackWorkbench`, and says in its summary what it
 * is. The window-speed chart is the exception — `v = Δs / W` is just the admitted increments
 * over time, and means the same thing for any vehicle.
 */

const PALETTE = ["#4aa8ff", "#ff7f3f", "#2fc48d", "#ff6fae", "#b68cff"];

function Chart({ title, unit, lines }) {
  const xs = [];
  const ys = [];
  for (const l of lines) {
    for (const [x, y] of l.points ?? []) {
      xs.push(x);
      ys.push(y);
    }
    for (const [x, lo, hi] of l.band ?? []) {
      xs.push(x);
      ys.push(lo, hi);
    }
  }
  if (!xs.length) return null;

  const W = 520;
  const H = 190;
  const m = { l: 50, r: 10, t: 10, b: 24 };
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  let y0 = Math.min(...ys);
  let y1 = Math.max(...ys);
  if (!(y1 > y0)) [y0, y1] = [y0 - 1, y1 + 1];
  const pad = 0.08 * (y1 - y0);
  [y0, y1] = [y0 - pad, y1 + pad];
  const X = (x) => m.l + ((x - x0) / Math.max(x1 - x0, 1e-9)) * (W - m.l - m.r);
  const Y = (y) => H - m.b - ((y - y0) / (y1 - y0)) * (H - m.t - m.b);

  return (
    <figure className="rounded-xl border border-border bg-surface/30 p-3">
      <figcaption className="mb-1 text-[12px] text-muted">
        {title} <span className="text-muted/50">({unit}) against t (s)</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${title}, ${unit}`}>
        {[0, 1, 2, 3, 4].map((i) => {
          const y = y0 + ((y1 - y0) * i) / 4;
          return (
            <g key={`y${i}`}>
              <line x1={m.l} x2={W - m.r} y1={Y(y)} y2={Y(y)} stroke="#1c1c20" />
              <text x={4} y={Y(y) + 4} className="fill-muted" fontSize={10}>
                {y.toPrecision(3)}
              </text>
            </g>
          );
        })}
        {[0, 1, 2, 3, 4].map((i) => {
          const x = x0 + ((x1 - x0) * i) / 4;
          return (
            <text key={`x${i}`} x={X(x) - 8} y={H - 6} className="fill-muted" fontSize={10}>
              {x.toFixed(0)}
            </text>
          );
        })}
        {lines.map((l) => (
          <g key={l.label}>
            {l.band?.length > 0 && (
              <polygon
                points={[
                  ...l.band.map(([x, , hi]) => `${X(x)},${Y(hi)}`),
                  ...[...l.band].reverse().map(([x, lo]) => `${X(x)},${Y(lo)}`),
                ].join(" ")}
                fill={l.colour}
                fillOpacity={0.22}
              />
            )}
            {l.points?.length > 0 &&
              (l.dots ? (
                l.points.map(([x, y], i) => (
                  <circle key={i} cx={X(x)} cy={Y(y)} r={2.2} fill={l.colour} />
                ))
              ) : (
                <path
                  d={l.points.map(([x, y], i) => `${i ? "L" : "M"}${X(x)},${Y(y)}`).join(" ")}
                  stroke={l.colour}
                  fill="none"
                  strokeWidth={1.5}
                />
              ))}
          </g>
        ))}
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-muted/70">
        {lines.map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: l.colour }} />
            {l.label}
          </span>
        ))}
      </div>
    </figure>
  );
}

export default function TrackInternal({ session }) {
  const internal = session.internal ?? { keller: [], spring_mass: [], heart_rate: [] };
  const rel = (t) => t - session.start;
  const k = internal.keller ?? [];

  const springRecordings = [...new Set((internal.spring_mass ?? []).map((p) => p.recording))];
  const springLines = springRecordings.flatMap((r, i) => {
    const pts = internal.spring_mass.filter((p) => p.recording === r);
    const c = PALETTE[(i + 3) % PALETTE.length];
    return [
      { label: `${r}: predicted`, colour: c, band: pts.map((p) => [rel(p.t), p.predicted[0], p.predicted[1]]) },
      { label: `${r}: measured`, colour: c, points: pts.map((p) => [rel(p.t), p.measured]), dots: true },
    ];
  });

  const heartRecordings = [...new Set((internal.heart_rate ?? []).map((p) => p.recording))];
  const heartLines = heartRecordings.map((r, i) => ({
    label: r,
    colour: PALETTE[i % PALETTE.length],
    points: internal.heart_rate.filter((p) => p.recording === r).map((p) => [rel(p.t), p.bpm]),
  }));

  const charts = [
    {
      title: "Admitted window speed",
      unit: "m/s",
      lines: [{ label: "v = Δs / W", colour: PALETTE[0], points: k.map((p) => [rel(p.t), p.v]) }],
    },
    {
      title: "Keller propulsive force per unit mass",
      unit: "N/kg",
      lines: [
        {
          label: "band over (τ, σ, E0)",
          colour: PALETTE[1],
          band: k.map((p) => [rel(p.t), p.force[0], p.force[1]]),
        },
      ],
    },
    {
      title: "Keller anaerobic energy per unit mass",
      unit: "kJ/kg",
      lines: [
        {
          label: "band over (τ, σ, E0)",
          colour: PALETTE[2],
          band: k.map((p) => [rel(p.t), p.energy[0] / 1000, p.energy[1] / 1000]),
        },
      ],
    },
    { title: "Spring–mass vertical excursion", unit: "m", lines: springLines },
    { title: "Heart rate", unit: "1/min", lines: heartLines },
  ].filter((c) => c.lines.some((l) => (l.points?.length ?? 0) + (l.band?.length ?? 0) > 0));

  if (!charts.length) {
    return <p className="text-sm text-muted">The engine inferred no model variables for this session.</p>;
  }

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {charts.map((c) => (
        <Chart key={c.title} {...c} />
      ))}
    </div>
  );
}
