import {
  ROLE_COLOUR,
  STATUS_COLOUR,
  band,
  colour,
  fixed,
  systemLabel,
} from "@/lib/gdc/format";

/**
 * The decision, window by window: which systems offered a solution, and what became of each.
 *
 * # ⭐ Why this is drawn at all, when the summary already has the totals
 *
 * A total of "58 of 60 corroborated" does not say *which two*, or whether the two failures are
 * one bad stretch of road or the first and last windows of every recording. The timeline does:
 * one column per window, one row per declared system, and a cell's colour is the role that
 * system's solution played there. A receiver that drops out under a bridge is a vertical stripe;
 * a model that never fits is a horizontal one.
 *
 * ⚠️ **An absent cell is drawn absent.** A system that offered nothing in a window has no
 * rectangle there, only the outline of the slot. Filling it with the `open` colour would say
 * the system answered and was unresolved, which is a different event from not answering.
 *
 * # The selected window
 *
 * Below the timeline, every candidate band for one window on a shared axis, with the admitted
 * (or carried) value as a shaded column behind them. That is the corroboration made visible:
 * the bands that overlap the column are the ones that agreed.
 */

const CELL = 22;
const ROW = 20;
const LABEL = 150;

export default function TrackNodes({ session, selected, onSelect }) {
  const incs = session.increments ?? [];
  if (!incs.length) {
    return (
      <p className="text-sm leading-relaxed text-muted">
        No increment nodes. The session has no reference geometry, so there is no line to measure
        distance along — a recording with too few fixes, or none at all.
      </p>
    );
  }

  const ids = (session.systems ?? []).map((d) => d.id);
  const width = LABEL + incs.length * CELL + 8;
  const height = (ids.length + 1) * ROW + 22;
  const index = Math.min(selected, incs.length - 1);

  return (
    <div>
      <p className="mb-3 text-[13px] leading-relaxed text-muted/80">
        One column per {fixed(session.window_s, 0)} s window on the reference clock. The top row
        is the node&apos;s status; each row below is one system&apos;s solution in that window.
      </p>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface/30 p-3">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          role="img"
          aria-label="Decision timeline: one column per window, one row per system"
        >
          <text x={4} y={ROW - 6} className="fill-muted" fontSize={11}>
            node status
          </text>
          {ids.map((id, r) => (
            <text key={id} x={4} y={(r + 2) * ROW - 6} className="fill-muted" fontSize={11}>
              {systemLabel(id)}
            </text>
          ))}

          {incs.map((inc, k) => {
            const x = LABEL + k * CELL;
            const isSelected = k === index;
            return (
              <g key={inc.id} onClick={() => onSelect(k)} style={{ cursor: "pointer" }}>
                <title>{`${inc.id} — ${inc.status}`}</title>
                {isSelected && (
                  <rect
                    x={x - 2}
                    y={0}
                    width={CELL + 1}
                    height={height - 18}
                    fill="none"
                    stroke="#ececee"
                    strokeWidth={1}
                    rx={3}
                  />
                )}
                <rect
                  x={x}
                  y={2}
                  width={CELL - 3}
                  height={ROW - 4}
                  rx={2}
                  fill={STATUS_COLOUR[inc.status] ?? "#565c66"}
                />
                {ids.map((id, r) => {
                  const cand = (inc.candidates ?? []).find((c) => c.system === id);
                  return (
                    <rect
                      key={id}
                      x={x}
                      y={(r + 1) * ROW + 2}
                      width={CELL - 3}
                      height={ROW - 4}
                      rx={2}
                      fill={cand ? ROLE_COLOUR[cand.role] ?? "#565c66" : "none"}
                      stroke={cand ? "none" : "#26262b"}
                    />
                  );
                })}
                {k % 5 === 0 && (
                  <text x={x + 2} y={height - 5} className="fill-muted" fontSize={10} opacity={0.7}>
                    {k}
                  </text>
                )}
                {/* A transparent hit target over the whole column, so the gaps between rows
                    are clickable too. */}
                <rect x={x} y={0} width={CELL} height={height - 18} fill="transparent" />
              </g>
            );
          })}
        </svg>
      </div>

      <Legend />
      <Detail session={session} inc={incs[index]} />
    </div>
  );
}

function Key({ fill, stroke, children }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-block h-2.5 w-2.5 rounded-sm"
        style={{ background: fill ?? "transparent", border: stroke ? `1px solid ${stroke}` : "none" }}
      />
      {children}
    </span>
  );
}

function Legend() {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted/70">
      <Key fill={STATUS_COLOUR.solved}>solved / corroborating</Key>
      <Key fill={STATUS_COLOUR.undecided}>undecided</Key>
      <Key fill={STATUS_COLOUR.assumed}>assumed</Key>
      <Key fill={ROLE_COLOUR.declined}>declined</Key>
      <Key fill={ROLE_COLOUR.open}>open</Key>
      <Key stroke="#3a3a42">no solution offered</Key>
    </div>
  );
}

/**
 * The candidates of one window on a shared axis.
 *
 * ⚠️ The axis is fitted to the bands actually present, with 5% padding, and is **not** forced to
 * include zero. A window where every band sits between 40 and 42 m needs its 2 m of disagreement
 * to be visible; anchoring at zero would draw six indistinguishable slivers at the right edge.
 * The tick labels carry the scale, so nothing is hidden by the choice.
 */
function Detail({ session, inc }) {
  if (!inc) return null;
  const candidates = inc.candidates ?? [];
  const bands = candidates.map((c) => c.band).filter(Array.isArray);
  if (Array.isArray(inc.value)) bands.push(inc.value);

  const rel = (t) => fixed(t - session.start, 0);
  const heading = (
    <p className="text-sm text-light/90">
      Window {inc.id.split("/").pop()} · {rel(inc.t0)}–{rel(inc.t1)} s ·{" "}
      <span style={{ color: STATUS_COLOUR[inc.status] }}>{inc.status}</span>
      <span className="text-muted">
        {" "}
        · Δs {band(inc.value)} m · depth {inc.depth ?? "–"}
      </span>
    </p>
  );

  if (!bands.length) {
    return (
      <div className="mt-5 rounded-xl border border-border bg-surface/30 p-4">
        {heading}
        <p className="mt-2 text-sm text-muted">No system offered a solution in this window.</p>
      </div>
    );
  }

  let lo = Math.min(...bands.map((b) => b[0]));
  let hi = Math.max(...bands.map((b) => b[1]));
  if (!(hi > lo)) [lo, hi] = [lo - 1, hi + 1];
  const pad = 0.05 * (hi - lo);
  [lo, hi] = [lo - pad, hi + pad];

  const W = 620;
  const left = 150;
  const rowH = 20;
  const height = (candidates.length + 1) * rowH + 26;
  const x = (v) => left + ((v - lo) / (hi - lo)) * (W - left - 10);
  const ticks = 6;

  return (
    <div className="mt-5 rounded-xl border border-border bg-surface/30 p-4">
      {heading}
      <div className="mt-3 overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${height}`} width={W} height={height} role="img" aria-label="Candidate bands for the selected window">
          {Array.isArray(inc.value) && (
            <rect
              x={x(inc.value[0])}
              y={0}
              width={Math.max(1, x(inc.value[1]) - x(inc.value[0]))}
              height={height - 22}
              fill={STATUS_COLOUR[inc.status] ?? "#565c66"}
              opacity={0.16}
            />
          )}
          {candidates.map((c, r) => {
            const y = r * rowH + 8;
            return (
              <g key={c.system}>
                <text x={4} y={y + 9} className="fill-muted" fontSize={11}>
                  {systemLabel(c.system)}
                </text>
                <rect
                  x={x(c.band[0])}
                  y={y}
                  width={Math.max(1.5, x(c.band[1]) - x(c.band[0]))}
                  height={10}
                  rx={2}
                  fill={colour(c.system)}
                  opacity={c.role === "declined" ? 0.35 : c.role === "open" ? 0.6 : 1}
                  stroke={c.role === "declined" ? ROLE_COLOUR.declined : "none"}
                />
              </g>
            );
          })}
          {Array.from({ length: ticks + 1 }, (_, i) => {
            const v = lo + ((hi - lo) * i) / ticks;
            return (
              <g key={i}>
                <line x1={x(v)} x2={x(v)} y1={height - 22} y2={height - 18} stroke="#3a3a42" />
                <text x={x(v) - 10} y={height - 5} className="fill-muted" fontSize={10}>
                  {v.toFixed(Math.abs(hi - lo) < 10 ? 1 : 0)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="text-[11px] uppercase tracking-widest text-muted/60">
            <tr className="border-b border-border/60">
              <th className="py-2 pr-4 font-normal">System</th>
              <th className="py-2 pr-4 font-normal">Band (m)</th>
              <th className="py-2 pr-4 font-normal">Role</th>
              <th className="py-2 font-normal">Margin</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60 tabular-nums text-muted">
            {candidates.map((c) => (
              <tr key={c.system}>
                <td className="py-2 pr-4 text-light/90">{systemLabel(c.system)}</td>
                <td className="py-2 pr-4">{band(c.band)}</td>
                <td className="py-2 pr-4" style={{ color: ROLE_COLOUR[c.role] }}>
                  {c.role}
                </td>
                <td className="py-2">{c.margin === null ? "" : fixed(c.margin, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {candidates.some((c) => c.margin !== null) && (
        // ⚠️ Dimensionless, and labelled so. The engine reports a declined candidate's margin as
        // its gap to the admitted value divided by the two half-widths added together — so 1.2
        // means "clear of it by 1.2 combined half-widths", not 1.2 m. A header reading
        // "Margin (m)" was the first thing written here and it was wrong.
        <p className="mt-2 text-[12px] leading-relaxed text-muted/60">
          Margin is the gap between a declined band and the admitted value, in units of their two
          half-widths combined. It has no unit of its own.
        </p>
      )}
    </div>
  );
}
