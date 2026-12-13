import { useEffect, useMemo, useRef, useState } from "react";
import { colour, systemLabel } from "@/lib/gdc/format";
import { simplify } from "@/lib/silk/geodesy";

/**
 * The session's tracks and admitted geopoints, in the engine's own local frame.
 *
 * # ⭐ Why there is no map under this
 *
 * `PositionMap`, `WeatherGrid` and `TerrainGrid` all draw on Mapbox, and the obvious thing is
 * to put this on Mapbox too. It is drawn on a bare canvas instead, on a metre grid, for two
 * reasons that are both about what the drawing would otherwise say.
 *
 * **Tile requests are a disclosure.** `lib/gdc/engine.js` keeps a recording inside the tab: no
 * route sees it. A basemap centred on the track would fetch tiles for exactly the place the
 * consignment was, from a third party, and the page's one privacy property would be gone the
 * moment it rendered.
 *
 * **The frame is the measurement's frame.** The engine works in East-North-Up metres about the
 * session origin, and the geopoint ellipses below are *in those metres* — along-track and
 * cross-track half-widths. Drawn on Web Mercator they would need re-projecting and would pick
 * up the map's scale distortion; drawn here, a 4 m half-width is 4 m on the grid beside it.
 *
 * # ⚠️ What each mark is, because they look alike and are not
 *
 * - **Solid line with dots** — a receiver's own fixes. One system's raw observation.
 * - **Dashed line** — a system's cumulative increments laid along the reference geometry: where
 *   that system *alone* says the vehicle had got to. Not a path it measured.
 * - **Ellipse** — an admitted geopoint node, at its along/cross half-widths. Solid outline when
 *   solved, dashed when not.
 *
 * ⚠️ **Long tracks are simplified for drawing, and only for drawing.** Past `DRAW_LIMIT` points
 * a track is passed through Douglas-Peucker at a tolerance of one screen pixel in metres, so
 * what is dropped could not have been seen anyway. No distance on this page comes from these
 * points — see `geodesy.js` on why `simplify` must stay a drawing aid.
 */

const DRAW_LIMIT = 4000;
const FG = "#ececee";
const MUTED = "#8a8a94";
const GRID = "#1c1c20";

function niceStep(span) {
  const raw = span / 5;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((x) => x >= raw) ?? 10 * p;
}

export default function TrackTrajectory({ session }) {
  const canvasRef = useRef(null);
  const [hidden, setHidden] = useState(() => new Set());

  const tracks = useMemo(() => session.tracks ?? [], [session]);
  const geopoints = useMemo(() => session.geopoints ?? [], [session]);
  const items = useMemo(() => [...tracks.map((t) => t.system), "geopoints"], [tracks]);

  // A new session starts with everything shown; a hidden set keyed by the last session's
  // system ids would silently hide nothing and still look "applied".
  useEffect(() => setHidden(new Set()), [session.id]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth || 640;
      const h = Math.round(w * 0.62);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.height = `${h}px`;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      let e0 = Infinity;
      let e1 = -Infinity;
      let n0 = Infinity;
      let n1 = -Infinity;
      const grow = (e, n) => {
        if (e < e0) e0 = e;
        if (e > e1) e1 = e;
        if (n < n0) n0 = n;
        if (n > n1) n1 = n;
      };
      for (const t of tracks) {
        if (hidden.has(t.system)) continue;
        for (const p of t.points) grow(p.e, p.n);
      }
      if (!hidden.has("geopoints")) for (const g of geopoints) grow(g.e, g.n);

      ctx.font = "11px system-ui, sans-serif";
      if (!Number.isFinite(e0)) {
        ctx.fillStyle = MUTED;
        ctx.fillText("Nothing selected to draw.", 12, 22);
        return;
      }

      const margin = 36;
      const span = Math.max(e1 - e0, n1 - n0, 10);
      const k = Math.min(
        (w - 2 * margin) / Math.max(e1 - e0, 1),
        (h - 2 * margin) / Math.max(n1 - n0, 1)
      );
      const ce = (e0 + e1) / 2;
      const cn = (n0 + n1) / 2;
      const X = (e) => w / 2 + (e - ce) * k;
      const Y = (n) => h / 2 - (n - cn) * k;

      const step = niceStep(span);
      // ⚠️ The step is chosen from the ground the track covers, not from the pixels it is
      // drawn in. On a phone the same grid lines are 35 px apart and their numbers ran into
      // one another, so every line is still drawn and only every `every`-th is numbered.
      const every = Math.max(1, Math.ceil(48 / (step * k)));
      const numbered = (v) => Math.round(v / step) % every === 0;
      ctx.strokeStyle = GRID;
      ctx.lineWidth = 1;
      ctx.fillStyle = MUTED;
      for (let e = Math.floor((ce - w / 2 / k) / step) * step; e <= ce + w / 2 / k; e += step) {
        ctx.beginPath();
        ctx.moveTo(X(e), 0);
        ctx.lineTo(X(e), h);
        ctx.stroke();
        // Not in the corner the northing numbers own, nor under the axis name.
        if (numbered(e) && X(e) > 34 && X(e) < w - 64) ctx.fillText(e.toFixed(0), X(e) + 2, h - 4);
      }
      for (let n = Math.floor((cn - h / 2 / k) / step) * step; n <= cn + h / 2 / k; n += step) {
        ctx.beginPath();
        ctx.moveTo(0, Y(n));
        ctx.lineTo(w, Y(n));
        ctx.stroke();
        if (numbered(n) && Y(n) > 26 && Y(n) < h - 16) ctx.fillText(n.toFixed(0), 2, Y(n) - 2);
      }
      ctx.fillText("E (m) →", w - 56, h - 16);
      ctx.fillText("↑ N (m)", 6, 14);

      for (const t of tracks) {
        if (hidden.has(t.system) || !t.points.length) continue;
        const raw = t.system.startsWith("gnss/");
        // One screen pixel, in metres: anything closer to the drawn line than this is inside
        // the stroke already.
        const points =
          t.points.length > DRAW_LIMIT
            ? simplify(t.points, 1 / k).map((i) => t.points[i])
            : t.points;
        ctx.strokeStyle = colour(t.system);
        ctx.fillStyle = colour(t.system);
        ctx.lineWidth = raw ? 1.2 : 2;
        ctx.setLineDash(raw ? [] : [5, 3]);
        ctx.beginPath();
        points.forEach((p, i) => (i ? ctx.lineTo(X(p.e), Y(p.n)) : ctx.moveTo(X(p.e), Y(p.n))));
        ctx.stroke();
        if (raw && points.length <= DRAW_LIMIT) {
          for (const p of points) ctx.fillRect(X(p.e) - 1.5, Y(p.n) - 1.5, 3, 3);
        }
      }
      ctx.setLineDash([]);

      if (!hidden.has("geopoints")) {
        for (const g of geopoints) {
          const rot = (g.heading_deg * Math.PI) / 180 - Math.PI / 2;
          ctx.beginPath();
          ctx.ellipse(
            X(g.e),
            Y(g.n),
            Math.max(g.along_m * k, 1.5),
            Math.max(g.cross_m * k, 1.5),
            rot,
            0,
            2 * Math.PI
          );
          ctx.globalAlpha = 0.1;
          ctx.fillStyle = FG;
          ctx.fill();
          ctx.globalAlpha = g.status === "solved" ? 0.9 : 0.45;
          ctx.strokeStyle = FG;
          ctx.lineWidth = 1;
          ctx.setLineDash(g.status === "solved" ? [] : [3, 3]);
          ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.setLineDash([]);
          ctx.fillStyle = FG;
          ctx.fillRect(X(g.e) - 2, Y(g.n) - 2, 4, 4);
        }
      }

      // The session origin: where the local frame is pinned, and so where (0, 0) is.
      ctx.fillStyle = "#c2703f";
      ctx.beginPath();
      ctx.arc(X(0), Y(0), 4, 0, 2 * Math.PI);
      ctx.fill();
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [tracks, geopoints, hidden]);

  if (!tracks.length && !geopoints.length) {
    return <p className="text-sm text-muted">This session has no positions to draw.</p>;
  }

  const toggle = (id) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div>
      <p className="mb-3 text-[13px] leading-relaxed text-muted/80">
        Local East-North frame about the session origin (the copper dot), in metres. Solid lines
        are a receiver&apos;s own fixes; dashed lines are each system&apos;s increments laid along
        the reference geometry; ellipses are admitted geopoints at their along- and cross-track
        half-widths. No basemap is loaded, so nothing about where this was leaves the page.
      </p>

      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-muted">
        {items.map((id) => (
          <label key={id} className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              className="accent-primary"
              checked={!hidden.has(id)}
              onChange={() => toggle(id)}
            />
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ background: id === "geopoints" ? FG : colour(id) }}
            />
            {id === "geopoints" ? "admitted geopoints" : systemLabel(id)}
          </label>
        ))}
      </div>

      <canvas
        ref={canvasRef}
        className="w-full rounded-xl border border-border bg-dark"
        aria-label="Tracks and admitted geopoints in local east-north metres"
      />
    </div>
  );
}
