import { bearingDeg, distanceM, reachBandM } from "@/lib/silk/geodesy";

/**
 * Where the candidate places lie from the holding: bearing and distance, and nothing else.
 *
 * # ⭐ Why a compass rose and not a map
 *
 * A basemap under these points would draw roads, and the eye would then read the picture as
 * *routes* — this market is on the tar road, that one is across the river. Nothing on this
 * board knows that until a router has been asked, and most rows never are. So the drawing shows
 * only what is known for free about every row: which way it is and how far in a straight line.
 * It is the picture of `haul.js:nextHops`'s inputs, and it is drawn before any call is made.
 *
 * ⚠️ **North is up and distance is to scale; nothing here is a road.** The caption says so, and
 * the leg lines are drawn straight on purpose — a curved line would look like a path somebody
 * traced.
 *
 * # ⭐ The two rings are a band, not a prediction
 *
 * The rings are `reachBandM`: how far `ringMinutes` of driving gets at the participant's stated
 * slow and fast speeds. Between them is where an hour *might* end; outside the outer ring is
 * where it cannot. `geodesy.js` says what that is worth: an outer bound, because no road is
 * consulted. The rings are omitted, not defaulted, when no speed bracket has been stated.
 */

const SIZE = 420;
const PAD = 46;

const KIND_COLOUR = Object.freeze({
  market: "#c2703f",
  wholesale: "#d8a45c",
  town: "#8a8a94",
  station: "#4aa8ff",
  aerodrome: "#b68cff",
  named: "#ececee",
});

export const kindColour = (kind) => KIND_COLOUR[kind] ?? "#8a8a94";

export default function HaulRose({ origin, rows, target, speeds, ringMinutes = 60, leaderId, contenderIds }) {
  if (!origin) return null;

  const points = [];
  const seen = new Set();
  const add = (stop, role) => {
    if (!stop || seen.has(stop.id)) return;
    const metres = distanceM(origin, stop);
    const bearing = bearingDeg(origin, stop);
    if (!Number.isFinite(metres) || bearing === null) return;
    seen.add(stop.id);
    points.push({ stop, role, metres, bearing });
  };
  for (const row of rows) {
    add(row.plan.via, "via");
    add(row.plan.end, row.plan.end.id === target?.id ? "target" : "end");
  }

  const reach = reachBandM(ringMinutes, speeds);
  // ⚠️ Scaled to the furthest *place*, never to the rings. The first live board had six markets
  // within two kilometres and an outer ring at seventy: scaled to the ring, every market was the
  // same pixel. The places are what the drawing is for; a ring that does not fit is left off and
  // the caption says the stated speeds reach past everything shown.
  const furthest = Math.max(...points.map((p) => p.metres), 1);
  const radius = SIZE / 2 - PAD;
  const scale = radius / furthest;
  const fits = (metres) => metres * scale <= radius + 0.5;
  const c = SIZE / 2;
  const xy = (p) => {
    const a = ((p.bearing - 90) * Math.PI) / 180;
    return [c + Math.cos(a) * p.metres * scale, c + Math.sin(a) * p.metres * scale];
  };
  const byId = new Map(points.map((p) => [p.stop.id, p]));
  const labelled = [];
  // Targets and via-points are labelled before plain ends, so the name that survives a
  // crowded corner is the one the board is routing toward.
  points.sort((a, b) => (a.role === "end") - (b.role === "end"));
  const contenders = new Set(contenderIds ?? []);

  return (
    <figure>
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="mx-auto w-full max-w-md"
        role="img"
        aria-label="Candidate places by bearing and straight-line distance from the holding"
      >
        {/* Cardinal ticks. Only N is labelled: one fixed reference is enough to read the rest. */}
        {[0, 90, 180, 270].map((deg) => {
          const a = ((deg - 90) * Math.PI) / 180;
          return (
            <line
              key={deg}
              x1={c + Math.cos(a) * (SIZE / 2 - PAD + 6)}
              y1={c + Math.sin(a) * (SIZE / 2 - PAD + 6)}
              x2={c + Math.cos(a) * (SIZE / 2 - PAD + 14)}
              y2={c + Math.sin(a) * (SIZE / 2 - PAD + 14)}
              stroke="#3a3a42"
            />
          );
        })}
        <text x={c} y={PAD - 22} textAnchor="middle" className="fill-muted" fontSize={11}>
          N
        </text>

        {reach && fits(reach.hi) && (
          <g>
            <circle cx={c} cy={c} r={reach.hi * scale} fill="#c2703f" fillOpacity={0.04} stroke="#c2703f" strokeOpacity={0.35} strokeDasharray="3 4" />
            <text x={c + 4} y={c - reach.hi * scale - 4} className="fill-muted" fontSize={10} opacity={0.8}>
              {ringMinutes} min at {speeds.fastKmh} km/h
            </text>
          </g>
        )}
        {reach && fits(reach.lo) && (
          <g>
            <circle cx={c} cy={c} r={reach.lo * scale} fill="none" stroke="#c2703f" strokeOpacity={0.35} strokeDasharray="3 4" />
            <text x={c + 4} y={c - reach.lo * scale - 4} className="fill-muted" fontSize={10} opacity={0.8}>
              {ringMinutes} min at {speeds.slowKmh} km/h
            </text>
          </g>
        )}

        {/* Straight leg lines: holding → via → end. See the header on why they are not curved. */}
        {rows.map((row) => {
          const end = byId.get(row.plan.end.id);
          if (!end) return null;
          const via = row.plan.via ? byId.get(row.plan.via.id) : null;
          const [ex, ey] = xy(end);
          const stroke = row.id === leaderId ? "#2fa866" : contenders.has(row.id) ? "#c9952a" : "#26262b";
          const d = via
            ? `M${c},${c} L${xy(via)[0]},${xy(via)[1]} L${ex},${ey}`
            : `M${c},${c} L${ex},${ey}`;
          return <path key={row.id} d={d} fill="none" stroke={stroke} strokeWidth={row.id === leaderId ? 1.6 : 1} />;
        })}

        {points.map((p) => {
          const [x, y] = xy(p);
          const right = x >= c;
          // A label is dropped when it would sit on top of one already drawn. The point stays,
          // and its name is in the row above and in the hover title.
          const crowded = labelled.some(([lx, ly]) => Math.abs(lx - x) < 60 && Math.abs(ly - y) < 11);
          if (!crowded) labelled.push([x, y]);
          return (
            <g key={p.stop.id}>
              <title>{`${p.stop.name} — ${(p.metres / 1000).toFixed(1)} km, bearing ${p.bearing.toFixed(0)}°`}</title>
              {p.role === "target" ? (
                <rect x={x - 5} y={y - 5} width={10} height={10} fill="none" stroke="#ececee" strokeWidth={1.4} />
              ) : (
                <circle cx={x} cy={y} r={4} fill={kindColour(p.stop.kind)} />
              )}
              {!crowded && (
                <text
                  x={x + (right ? 8 : -8)}
                  y={y + 3}
                  textAnchor={right ? "start" : "end"}
                  className="fill-muted"
                  fontSize={10}
                >
                  {p.stop.name.length > 22 ? `${p.stop.name.slice(0, 21)}…` : p.stop.name}
                </text>
              )}
            </g>
          );
        })}

        {/* The holding. Copper, like the origin dot on the Tracks canvas. */}
        <circle cx={c} cy={c} r={4.5} fill="#c2703f" stroke="#0a0a0b" strokeWidth={1.5} />
      </svg>
      <figcaption className="mt-2 text-center text-[11px] leading-relaxed text-muted/60">
        North up, straight-line distance to scale; the holding is the centre. Lines are legs, not
        roads.{" "}
        {!reach
          ? "State a speed bracket to draw what it could reach."
          : fits(reach.lo) || fits(reach.hi)
            ? "A dashed ring bounds where a stated speed could reach — no road was consulted."
            : `Everything shown is nearer than ${ringMinutes} minutes at ${speeds.slowKmh} km/h in a straight line, so no ring fits.`}
      </figcaption>
    </figure>
  );
}
