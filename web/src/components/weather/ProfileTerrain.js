import { useEffect, useMemo, useRef, useState } from "react";

import { heightField, hillshade } from "@/lib/dendra/terrain";
import { compile } from "@/lib/script/dendra/index";
import { distanceM } from "@/lib/silk/geodesy";

/**
 * The ground a weather profile is projected onto: the holding, the point the forecast is
 * actually for, and the distance between them, drawn on Dendra's terrain.
 *
 * # ⭐ Why this drawing belongs beside a weather report
 *
 * A profile is written for a holding. The report it receives is for wherever the forecast
 * provider's grid point is — Open-Meteo snaps a request to its own cell centre and says where
 * (`lib/api/openmeteo.js` measures cells ~7.8 km tall; the ensemble API put a Gaborone request
 * ~14 km away). Every number in the report is a statement about *that* point. Showing the two
 * marks on the same ground, with the distance and the relief between them, is the projection made
 * visible: a reader sees whether the forecast's point stands on the same slope, the same valley
 * floor, the same height as the field — or does not.
 *
 * ⚠️ The drawing does not correct for the difference. Moving a value across a distance and a
 * height is the weather extension's job, with declared gradient bounds (`temperature-at-point`
 * and its siblings); a picture that nudged a number would be doing it without the bounds.
 *
 * # ⚠️ To scale, deliberately
 *
 * The hillshade uses the ground's real slope — no vertical exaggeration — for the reason
 * `pages/dashboard/terrain.js` gives: a 29 m holding drawn at 20× is an impression, and this
 * application states measurements. A flat holding therefore draws as an almost even grey, and the
 * caption gives the relief in metres so that evenness is read as flatness rather than as missing
 * data. Missing samples are left transparent, never filled.
 *
 * ⚠️ The footprint is drawn as a plain latitude–longitude rectangle. Over the few kilometres a
 * 3×3 tile grid spans, the difference from Web Mercator's spacing is well under a pixel; it is
 * the same approximation `lib/silk/terrain.js:sampleHeightmap` makes.
 *
 * Props:
 *
 * - `place` — `{ latitude, longitude, name? }`, the holding (the scene's anchor).
 * - `forecastPoint` — optional `{ latitude, longitude }`, the grid point the provider answered
 *   for. Without it, only the holding is marked.
 * - `scene` — optional `.dra` text (`lib/dendra/scene.js:profileScene`), shown folded with its
 *   token dump from the ported lexer.
 */
export default function ProfileTerrain({ place, forecastPoint = null, scene = null }) {
  const [field, setField] = useState({ status: "idle" });
  const canvasRef = useRef(null);

  const lat = place?.latitude;
  const lon = place?.longitude;
  const fLat = forecastPoint?.latitude;
  const fLon = forecastPoint?.longitude;

  useEffect(() => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setField({ status: "idle" });
      return;
    }
    let cancelled = false;
    setField({ status: "loading" });
    const cover = Number.isFinite(fLat) && Number.isFinite(fLon) ? { latitude: fLat, longitude: fLon } : null;
    heightField({ place: { latitude: lat, longitude: lon }, cover }).then((r) => {
      if (!cancelled) setField(r.ok ? { status: "ready", ...r } : { status: "failed", ...r });
    });
    return () => {
      cancelled = true;
    };
  }, [lat, lon, fLat, fLon]);

  const shade = useMemo(() => (field.status === "ready" ? hillshade(field.heightmap) : null), [field]);

  const relief = useMemo(() => {
    if (field.status !== "ready") return null;
    let min = Infinity;
    let max = -Infinity;
    for (const v of field.heightmap.data) {
      if (!Number.isFinite(v)) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    return Number.isFinite(min) ? { min, max } : null;
  }, [field]);

  const distanceKm =
    Number.isFinite(fLat) && Number.isFinite(fLon) && Number.isFinite(lat) && Number.isFinite(lon)
      ? distanceM({ latitude: lat, longitude: lon }, { latitude: fLat, longitude: fLon }) / 1000
      : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || field.status !== "ready" || !shade) return;
    const hm = field.heightmap;
    const W = hm.width;
    const H = hm.height;
    const D = 480;

    // ⭐ The raster at its own resolution first, then scaled without smoothing: a 9×9 keyless
    // grid draws as 81 blocks, which is what it is. Smoothing would draw a surface nobody sampled.
    const raw = document.createElement("canvas");
    raw.width = W;
    raw.height = H;
    const rctx = raw.getContext("2d");
    const img = rctx.createImageData(W, H);
    for (let i = 0; i < W * H; i++) {
      const s = shade[i];
      if (!Number.isFinite(s)) continue; // transparent: a gap stays a gap
      const v = Math.round(28 + s * 200);
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = Math.round(v * 1.02);
      img.data[i * 4 + 3] = 255;
    }
    rctx.putImageData(img, 0, 0);

    canvas.width = D;
    canvas.height = D;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, D, D);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(raw, 0, 0, D, D);

    // Samples are cell centres: the footprint's edges sit half a cell inside the drawing.
    const toPx = (la, lo) => ({
      x: (((lo - hm.west) / (hm.east - hm.west)) * (W - 1) + 0.5) * (D / W),
      y: (((hm.north - la) / (hm.north - hm.south)) * (H - 1) + 0.5) * (D / H),
    });
    const inside = (p) => p.x >= 0 && p.x <= D && p.y >= 0 && p.y <= D;

    const farm = toPx(lat, lon);
    const grid = Number.isFinite(fLat) && Number.isFinite(fLon) ? toPx(fLat, fLon) : null;

    if (grid && inside(grid)) {
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "rgba(236,236,238,0.7)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(farm.x, farm.y);
      ctx.lineTo(grid.x, grid.y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = "#ececee";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(grid.x, grid.y, 7, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(grid.x - 10, grid.y);
      ctx.lineTo(grid.x + 10, grid.y);
      ctx.moveTo(grid.x, grid.y - 10);
      ctx.lineTo(grid.x, grid.y + 10);
      ctx.stroke();
    }

    ctx.fillStyle = "#c2703f";
    ctx.strokeStyle = "#0a0a0b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(farm.x, farm.y, 6, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }, [field, shade, lat, lon, fLat, fLon]);

  const tokens = useMemo(() => (scene ? compile(scene) : null), [scene]);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return (
      <p className="text-sm text-muted">
        No place yet. The ground is read once the profile names a holding.
      </p>
    );
  }

  const gridOutside =
    field.status === "ready" && forecastPoint && field.covers === false;

  return (
    <div>
      <div className="rounded-xl border border-border bg-surface/30 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
          <span className="text-light/90">
            {place.name ?? "Holding"}{" "}
            <span className="text-muted/70">
              {lat.toFixed(4)}, {lon.toFixed(4)}
            </span>
          </span>
          {distanceKm !== null && (
            <span className="text-muted">
              forecast point{" "}
              <span className="text-light/90">{distanceKm.toFixed(1)} km</span> from the holding
            </span>
          )}
        </div>

        <div className="mt-3 flex justify-center">
          {field.status === "loading" && <p className="py-24 text-sm text-muted">Reading the ground…</p>}
          {field.status === "failed" && (
            <div className="py-10 text-sm text-muted">
              <p>The ground could not be read here.</p>
              <ul className="mt-2 space-y-1 text-[12px] text-muted/70">
                {field.tried.map((t) => (
                  <li key={t.source}>
                    {t.source}: {t.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {field.status === "ready" && (
            <canvas
              ref={canvasRef}
              className="aspect-square w-full max-w-[480px] rounded-lg bg-dark"
              aria-label={`Hillshade of the ground around ${place.name ?? "the holding"}`}
            />
          )}
        </div>

        {field.status === "ready" && (
          <div className="mt-3 space-y-1.5 text-[12px] leading-relaxed text-muted/80">
            <p>
              <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-primary align-middle" /> the
              holding
              {forecastPoint && (
                <>
                  {" "}
                  · <span className="text-light/90">⊕</span> the point the forecast is for
                </>
              )}
              {relief && (
                <>
                  {" "}
                  · ground {Math.round(relief.min)}–{Math.round(relief.max)} m, relief{" "}
                  {Math.round(relief.max - relief.min)} m, drawn to scale (no vertical exaggeration)
                </>
              )}
            </p>
            {gridOutside && (
              <p className="text-primary">
                The forecast point lies outside the ground drawn here; the distance above still holds.
              </p>
            )}
            <p className="text-muted/60">{field.resolutionText}</p>
            {field.tried.length > 0 && (
              <p className="text-muted/50">
                Not used: {field.tried.map((t) => `${t.source} (${t.reason})`).join("; ")}.
              </p>
            )}
          </div>
        )}
      </div>

      {scene && (
        <details className="mt-4 rounded-xl border border-border bg-surface/20">
          <summary className="cursor-pointer px-4 py-2.5 text-[12px] text-muted hover:text-light">
            Scene (.dra) — the profile as Dendra declarations
            {tokens && !tokens.ok && <span className="ml-2 text-primary">{tokens.diagnostics.length} lexing problems</span>}
          </summary>
          <div className="grid grid-cols-1 gap-4 border-t border-border/60 p-4 lg:grid-cols-2">
            <pre className="overflow-x-auto whitespace-pre text-[11.5px] leading-relaxed text-light/85">{scene}</pre>
            <pre className="max-h-96 overflow-auto whitespace-pre text-[11px] leading-relaxed text-muted">
              {tokens?.dump}
            </pre>
          </div>
          <p className="border-t border-border/60 px-4 py-2 text-[11px] text-muted/50">
            Lexed by the Dendra port in <code>lib/script/dendra</code>. Dendra has no parser or resolver yet,
            so the scene is checked for tokens only; the requirements ride along as comments.
          </p>
        </details>
      )}
    </div>
  );
}
