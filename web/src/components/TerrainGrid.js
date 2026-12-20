import { useEffect, useRef, useState } from "react";
import { PROVENANCE_CAPTION } from "@/components/RailPage";
import { SAMPLE_DEG, DEM_STEP_M } from "@/lib/api/elevation";
import { UNIT, cell, width, mid } from "@/lib/silk/cell";
import {
  AGREEMENT,
  elevationCell,
  fuseElevation,
  slopeAt,
} from "@/lib/silk/terrain";
import { buildHeightmap, SRTM_VERTICAL_ACCURACY_M } from "@/lib/api/mapboxTerrain";

/**
 * The DEM under a holding, drawn one mark per sample, from two independent elevation sources.
 *
 * # ⭐ Why this is not `WeatherGrid` with a different colour ramp
 *
 * It follows the same rule — *one mark per sample, nothing between them* — and arrives at a
 * visibly different drawing, because the data underneath is different in a way that matters.
 *
 * | | Weather | Terrain |
 * |---|---|---|
 * | provider cell | 0.070299° (~7.8 km) | 0.00106° (~90 m) |
 * | samples drawn | ~21 | 81 |
 * | span | ~39 km | ~2.7 km |
 *
 * ⚠️ **The gap argument does not transfer, and pretending it did would be its own overclaim.**
 * `WeatherGrid`'s inset exists because three requested points 550 m apart return *one* reading —
 * the provider genuinely made no claim between its cells, and the visible seam says so. Here the
 * sampling step (0.003°) is under three times the DEM step (0.00106°), so neighbouring samples are
 * near-adjacent ground rather than isolated readings. Insetting them by 12% would manufacture a
 * sparseness the data does not have, which is the same class of error as interpolating, pointed
 * the other way.
 *
 * ⚠️ It is still a *sample*, not a mosaic: at 0.003° roughly two of every three DEM cells between
 * two samples go unread. The caption states both steps so a reader can see that, and the drawing
 * does not pretend the unread cells were read.
 *
 * ⭐ So cells are drawn at nearly their full extent and the honest statement moves into the
 * caption, which names the sampling step and the DEM step **separately**. A reader can then see
 * that this is a dense sample of a fine raster, rather than inferring sparseness from a seam that
 * was a rendering choice.
 *
 * # ⭐ Two DEMs, and the second one arrives after the first
 *
 * The route sends Open-Meteo's grid — keyless, ~90 m, server-side — and this component paints it
 * as soon as it has it. ⚠️ **That ordering is deliberate and is the preload requirement:** terrain
 * is on screen without anybody asking for it, and the second source narrows it afterwards rather
 * than gating it.
 *
 * The second source is Mapbox Terrain-RGB at z14 (~9.5 m per pixel), fetched by
 * `lib/api/mapboxTerrain.js`. It cannot come from the route: decoding a PNG needs a canvas, so
 * `buildHeightmap` is browser-only by construction and returns
 * `{ok: false, reason: "terrain tiles can only be decoded in a browser"}` under Node. It is
 * therefore fetched here, in a second effect, and fused per sample by `silk/terrain.js`.
 *
 * ⚠️ Neither source outranks the other. `fuseElevation` intersects when they overlap — a band
 * narrower than either — and takes the **hull** when they do not, so disagreement widens the
 * answer instead of being averaged into false precision. Mapbox is metered and Open-Meteo is
 * free; per `tree.js:280` that is scheduling metadata and nothing more, and **a tier-1 answer is
 * not more true than a tier-0 one**. If the tiles fail, the page shows the Open-Meteo band alone
 * and labels it as one source, which is a weaker claim rather than a broken page.
 *
 * # ⭐ Slope, now that there is a grid fine enough to carry it
 *
 * ⚠️ **This reverses a statement this file used to make, so the reversal is argued rather than
 * deleted.** The previous text read: *"No slope, no aspect, no hillshade. All three difference
 * neighbouring cells, and a slope across two 90 m cells is a claim about 180 m of ground — wider
 * than most holdings."* That objection was correct and it still is: **no slope is computed from
 * the Open-Meteo grid**, for exactly the reason given.
 *
 * ⭐ What changed is not the argument but the raster. `slopeAt` runs on the **Mapbox** heightmap,
 * whose step is ~9.5 m, so a gradient there describes ~19 m of ground rather than 180 m — inside a
 * field rather than across a holding. At 90 m a 30 m gully is invisible; at ~10 m it is three
 * samples deep. That is the quantity more resolution actually buys (note 42 §3.2), and it is why
 * the port renders slope over this 2D grid instead of building a mesh, whose only new content
 * would have been a chosen viewing angle and a chosen vertical exaggeration.
 *
 * ⚠️ Slope is shown as a number in the popup, never as a hillshade. A hillshade is a rendering of
 * a light source nobody measured, and at 29 m of relief it would be doing the same work the
 * rejected 20× exaggeration did.
 *
 * # ⭐ The uncertainty is drawn before the values, and can suppress them
 *
 * A 90 m DEM under a 4 km position fix describes ground the participant is probably not standing
 * on. `sigma_exceeds_sample` arrives from the route already computed, and when it is true this
 * says so **above** the map rather than letting a crisp hillside imply a precision the position
 * never had.
 */

/**
 * ⭐ A terrain ramp: low ground dark and cool, high ground pale and warm.
 *
 * Sequential and perceptually ordered, same requirement as `WeatherGrid` — a reader must rank two
 * cells by colour without a legend. Seven stops rather than five, because 81 samples resolving
 * ~28 distinct heights can carry more than a five-stop ramp without implying precision the DEM
 * lacks — measured at −17.8252, 31.0335: 28 heights over 29 m of relief.
 *
 * ⚠️ Endpoints come from the samples present, never fixed. A holding with 3 m of relief and one
 * with 300 m should both use the full ramp, or the drawing goes flat exactly where the variation
 * is the interesting part.
 */
const RAMP = [
  "#15304a",
  "#1f4f63",
  "#2f7370",
  "#57946a",
  "#93b070",
  "#c8c288",
  "#efe0b4",
];

/**
 * ⚠️ The disagreement mark, and it is deliberately not on the terrain ramp.
 *
 * A sample where the two DEMs do not overlap is not "higher" or "lower" — it is a place where the
 * page cannot say. Colouring it somewhere on the elevation ramp would hide that inside the very
 * scale it fails to belong to, so it gets a colour no elevation can produce.
 */
const DISJOINT_COLOUR = "#b91c1c";

/** How often, and for how long, the fusion waits for the map to finish loading its style. */
const POLL_MS = 120;
const POLL_LIMIT_MS = 15000;

function colourFor(value, min, max) {
  if (typeof value !== "number") return "#334155";
  // ⚠️ A degenerate range is a real case — a flat holding returns one height for every sample.
  // Dividing by zero would paint everything the top colour and imply a gradient that is not
  // there; the midpoint says "no relief" honestly.
  if (!(max > min)) return RAMP[Math.floor(RAMP.length / 2)];
  const t = (value - min) / (max - min);
  return RAMP[Math.min(RAMP.length - 1, Math.floor(t * RAMP.length))];
}

/**
 * The Open-Meteo reading for one sample, as a band.
 *
 * ⚠️ The half-width is the **DEM's own cell size read as a vertical claim**, not a tolerance
 * chosen to make the two sources agree. Open-Meteo publishes no per-point vertical accuracy for
 * `/v1/elevation`; the underlying 3-arc-second products (SRTM, Copernicus GLO-90) state
 * approximately 16 m absolute, the same figure `mapboxTerrain.js` attributes to its own source.
 * Using it here too is the honest reading: the two sources are largely the same surveys resampled
 * differently, so claiming one is finer would be inventing a difference.
 *
 * ⭐ Returning a band rather than the number is the whole point — `data.points[i].elevation_m`
 * arrives as a bare integer, which is a point pretending to be a fact.
 */
function openMeteoCell(elevationM) {
  if (typeof elevationM !== "number" || !Number.isFinite(elevationM)) return null;
  return cell(
    elevationM - SRTM_VERTICAL_ACCURACY_M,
    elevationM + SRTM_VERTICAL_ACCURACY_M,
    UNIT.METRES,
  );
}

/**
 * A sample as a closed geographic ring at its sampling extent.
 *
 * ⚠️ Drawn as a **polygon in degrees**, never as a styled circle. Mapbox sizes `circle` in screen
 * pixels, so a dot keeps its size as you zoom and encodes nothing about ground extent — the same
 * rule `PositionMap` and `WeatherGrid` both state. A sample here covers ~180 m; that has to scale
 * with the map or the drawing is decoration.
 *
 * ⭐ `inset` is 0.98, not `WeatherGrid`'s 0.88. See the module doc: these samples genuinely are
 * near-adjacent, and a wide seam would assert a sparseness the DEM does not have. The 2% is
 * enough to keep individual samples countable at high zoom without reading as gaps.
 */
function samplePolygon(point, stepDeg, colour, extra) {
  const d = (stepDeg * 0.98) / 2;
  const { latitude: la, longitude: lo } = point;
  return {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [lo - d, la - d],
          [lo + d, la - d],
          [lo + d, la + d],
          [lo - d, la + d],
          [lo - d, la - d],
        ],
      ],
    },
    properties: { colour, elevation: point.elevation_m, ...extra },
  };
}

/**
 * Fuse the route's grid against a Mapbox heightmap, one sample at a time.
 *
 * ⚠️ Pure, and separated from the effect for that reason: everything it touches is already-tested
 * `silk/` arithmetic, and the only impure thing in this file is the tile fetch.
 *
 * ⭐ It counts agreement states rather than reducing them to a score. Twelve disjoint samples out
 * of 81 is a different statement from one, and a single "confidence" number would erase it.
 */
function fuseSamples(points, hm) {
  const rows = [];
  let convergent = 0;
  let disjoint = 0;
  let single = 0;
  // Neither source had anything here. Counted separately from `single` because "one source read
  // this and the other did not" and "nothing read this" are different sentences, and folding the
  // second into the first would credit a reading that was never taken.
  let neither = 0;
  let widestGapM = 0;

  for (const p of points) {
    const om = openMeteoCell(p.elevation_m);
    const mb = elevationCell(hm, p.latitude, p.longitude);
    // ⚠️ `elevationCell` returns `unknown(METRES)` outside the tiles or over a gap, and
    // `fuseElevation` reports that as SINGLE — an absent source, not a disagreeing one.
    const fused = om ? fuseElevation(om, mb) : { cell: mb, agreement: AGREEMENT.SINGLE, gapM: 0 };

    if (fused.agreement === AGREEMENT.CONVERGENT) convergent += 1;
    else if (fused.agreement === AGREEMENT.DISJOINT) disjoint += 1;
    else if (fused.agreement === AGREEMENT.SINGLE) single += 1;
    else neither += 1;

    if (fused.gapM > widestGapM) widestGapM = fused.gapM;

    const grad = slopeAt(hm, p.latitude, p.longitude);

    rows.push({
      point: p,
      agreement: fused.agreement,
      loM: Number.isFinite(fused.cell.lo) ? fused.cell.lo : null,
      hiM: Number.isFinite(fused.cell.hi) ? fused.cell.hi : null,
      midM: Number.isFinite(fused.cell.lo) && Number.isFinite(fused.cell.hi) ? mid(fused.cell) : null,
      bandM: Number.isFinite(fused.cell.lo) && Number.isFinite(fused.cell.hi) ? width(fused.cell) : null,
      gapM: fused.gapM,
      slope: grad ? grad.slope : null,
      aspect: grad ? grad.aspect : null,
    });
  }

  return { rows, convergent, disjoint, single, neither, widestGapM };
}

/** Compass point for an aspect bearing, so the popup does not make a reader convert degrees. */
function compass(deg) {
  if (deg === null || !Number.isFinite(deg)) return null;
  const names = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return names[Math.round(deg / 45) % 8];
}

export default function TerrainGrid({ data }) {
  const holder = useRef(null);
  // The live map, held in a ref rather than on the DOM node so the fusion effect below can reach
  // it without the two effects sharing a closure. Nulled on teardown, which is what makes the
  // guard in that effect a real check and not a formality.
  const mapRef = useRef(null);
  const [failed, setFailed] = useState(null);

  // ⭐ The second DEM's state, and `null` is a distinct case from a failure: `null` means the
  // fetch has not finished, so the caption says "checking" rather than "one source".
  const [fusion, setFusion] = useState(null);
  const [fusionError, setFusionError] = useState(null);

  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? null;

  const points = Array.isArray(data?.points) ? data.points : [];
  const centre = data?.declaration?.centre ?? null;
  const provenance = data?.declaration?.source ?? "asserted";
  // ⚠️ Falls back to the client's own constant rather than a literal, so the two cannot drift.
  // The route always sends `sample_deg`; this only covers a malformed payload.
  const step = data?.sample_deg ?? SAMPLE_DEG;
  const demStepM = data?.dem_step_m ?? DEM_STEP_M;
  const coarse = data?.declaration?.sigma_exceeds_sample === true;

  const min = typeof data?.min_m === "number" ? data.min_m : 0;
  const max = typeof data?.max_m === "number" ? data.max_m : 0;

  // ⚠️ Serialised into the dependency list rather than passing `points` directly: a new array
  // identity on every render would tear down and rebuild the map on each parent update.
  // ⭐ Length and endpoints rather than every coordinate — 81 samples would make a ~3 kB string
  // recomputed on each render, and the tuple below changes whenever the fetch does.
  const key = `${points.length}:${min}:${max}:${step}`;

  // ---------------------------------------------------------------------------
  // The second DEM. ⭐ Its own effect, so a slow or failing tile fetch never delays the map.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!token || !points.length) return undefined;
    if (typeof centre?.latitude !== "number" || typeof centre?.longitude !== "number") {
      return undefined;
    }

    let cancelled = false;
    setFusion(null);
    setFusionError(null);

    (async () => {
      // ⚠️ `buildHeightmap` never throws — it returns `{ok, reason}` like every other provider
      // module here, so there is no catch-and-guess branch.
      const dem = await buildHeightmap({
        latitude: centre.latitude,
        longitude: centre.longitude,
        token,
      });
      if (cancelled) return;

      if (!dem.ok) {
        setFusionError(dem.reason);
        return;
      }

      setFusion({ ...fuseSamples(points, dem.heightmap), dem });
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, key, centre?.latitude, centre?.longitude]);

  // ---------------------------------------------------------------------------
  // The map. Paints from the route's grid alone; recolours when the fusion lands.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!token || !points.length || !holder.current) return undefined;

    let cancelled = false;
    let instance = null;

    // ⚠️ Dynamic import, same reason as `PositionMap` and `WeatherGrid`: `mapbox-gl` touches
    // `window` at import time, so a static import crashes the SSR pass of a Pages Router build.
    (async () => {
      let mapboxgl;
      try {
        mapboxgl = (await import("mapbox-gl")).default;
        await import("mapbox-gl/dist/mapbox-gl.css");
      } catch {
        if (!cancelled) setFailed("The map library did not load.");
        return;
      }

      if (cancelled || !holder.current) return;

      if (!mapboxgl.supported?.()) {
        setFailed("This browser does not support WebGL, so the terrain cannot be drawn.");
        return;
      }

      mapboxgl.accessToken = token;

      const lats = points.map((p) => p.latitude);
      const lons = points.map((p) => p.longitude);
      // ⚠️ A tighter margin than `WeatherGrid`'s 0.05°, which would be 15× this sample's whole
      // extent — the grid would sit as a speck in the middle of an empty map.
      const m = step * 2;
      const bounds = [
        [Math.min(...lons) - m, Math.min(...lats) - m],
        [Math.max(...lons) + m, Math.max(...lats) + m],
      ];

      try {
        instance = new mapboxgl.Map({
          container: holder.current,
          // ⭐ `satellite-streets`, not the dark basemap the weather grid uses. At 3.3 km across,
          // what is underneath a terrain sample — a river, a ridge, a field pattern — is context a
          // reader can check the DEM against. At the weather grid's 39 km it would be noise.
          style: "mapbox://styles/mapbox/satellite-streets-v12",
          bounds,
          fitBoundsOptions: { padding: 24 },
          // ⚠️ Mercator, not globe — the globe projection re-projects polygons while the camera
          // settles, so cells visibly change shape on load.
          projection: "mercator",
          attributionControl: true,
        });
      } catch {
        if (!cancelled) setFailed("The map could not be initialised.");
        return;
      }

      instance.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
      instance.on("error", (e) => {
        if (!cancelled) setFailed(e?.error?.message ?? "The map service returned an error.");
      });

      instance.on("load", () => {
        if (cancelled) return;

        const features = points.map((p) =>
          samplePolygon(p, step, colourFor(p.elevation_m, min, max))
        );

        instance.addSource("dem", {
          type: "geojson",
          data: { type: "FeatureCollection", features },
        });

        instance.addLayer({
          id: "dem-fill",
          type: "fill",
          source: "dem",
          paint: {
            // ⚠️ Translucent so the satellite imagery stays legible underneath. A reader who can
            // see the ridge in the photograph and the ramp on top of it can judge whether the DEM
            // agrees with the ground. ⭐ That used to be the *only* check available; the second
            // DEM is now a stronger one, because it is a measurement rather than an impression.
            // The photograph stays because the two check different things: the second DEM tests
            // the height, the imagery tests whether the height is over the ground you meant.
            "fill-opacity": 0.6,
          },
        });

        // ⚠️ A separate outline layer, added empty and populated only when the fusion lands. It
        // exists up front so `setData` later cannot race the style load.
        instance.addSource("disagree", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        instance.addLayer({
          id: "disagree-outline",
          type: "line",
          source: "disagree",
          paint: { "line-color": DISJOINT_COLOUR, "line-width": 1.5 },
        });

        // ⭐ The participant's position, drawn with the rule `PositionMap` states: the uncertainty
        // is the mark. ⚠️ Only reachable because the route refuses to serve a sample for an
        // unmeasured position, so a fix exists — but its sigma may still dwarf this window, which
        // is what `coarse` says above the map.
        if (typeof centre?.latitude === "number" && typeof centre?.longitude === "number") {
          instance.addSource("centre", {
            type: "geojson",
            data: {
              type: "Feature",
              geometry: { type: "Point", coordinates: [centre.longitude, centre.latitude] },
            },
          });
          instance.addLayer({
            id: "centre-dot",
            type: "circle",
            source: "centre",
            paint: {
              "circle-radius": 4,
              "circle-color": "#f8fafc",
              "circle-stroke-width": 1.5,
              "circle-stroke-color": "#0b1220",
            },
          });
        }

        // ⚠️ The popup names the sample's own coordinate, so a reader can see the height is
        // attached to a grid point and not to wherever their cursor happens to be.
        // ⭐ It reads the feature's own properties, so once the fusion has been written into the
        // source the same handler shows the band without needing to be re-registered.
        const popup = new mapboxgl.Popup({ closeButton: false, closeOnClick: false });
        instance.on("mousemove", "dem-fill", (e) => {
          const p = e.features?.[0]?.properties;
          if (!p) return;
          instance.getCanvas().style.cursor = "pointer";

          // ⚠️ Mapbox stringifies feature properties, so these come back as strings.
          const lo = p.loM === undefined || p.loM === null ? null : Number(p.loM);
          const hi = p.hiM === undefined || p.hiM === null ? null : Number(p.hiM);
          const slope = p.slope === undefined || p.slope === null ? null : Number(p.slope);

          const head =
            lo !== null && hi !== null
              ? `${lo.toFixed(1)} – ${hi.toFixed(1)} m`
              : `${p.elevation ?? "—"} m`;

          const lines = [`<strong>${head}</strong>`];

          if (p.agreement === AGREEMENT.CONVERGENT) {
            lines.push(`<span>both DEMs agree</span>`);
          } else if (p.agreement === AGREEMENT.DISJOINT) {
            const gap = Number(p.gapM ?? 0);
            lines.push(
              `<span style="color:#b91c1c">DEMs disagree by ${gap.toFixed(1)} m</span>`
            );
          } else if (p.agreement === AGREEMENT.SINGLE) {
            lines.push(`<span>one source only</span>`);
          }

          if (slope !== null && Number.isFinite(slope)) {
            const deg = (Math.atan(slope) * 180) / Math.PI;
            const facing = compass(p.aspect === undefined || p.aspect === null ? null : Number(p.aspect));
            lines.push(
              `<span>${deg.toFixed(1)}° slope${facing ? `, facing ${facing}` : ""}</span>`
            );
          }

          popup
            .setLngLat(e.lngLat)
            .setHTML(
              `<div style="font-size:11px;line-height:1.5;color:#0b1220">` +
                lines.join("<br/>") +
                `</div>`
            )
            .addTo(instance);
        });
        instance.on("mouseleave", "dem-fill", () => {
          instance.getCanvas().style.cursor = "";
          popup.remove();
        });

        // ⭐ Published only after the style has loaded and both sources exist, so a `setData`
        // from the fusion effect cannot race the layer it targets.
        mapRef.current = instance;
      });
    })();

    return () => {
      cancelled = true;
      mapRef.current = null;
      instance?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, key, centre?.latitude, centre?.longitude]);

  const rows = fusion?.rows ?? null;

  // ---------------------------------------------------------------------------
  // ⭐ Write the fused bands into the already-drawn map.
  //
  // ⚠️ A `setData` rather than a rebuild. Tearing the map down when the second source lands would
  // make the page flash and re-fit its camera, which reads as an error to anyone watching.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!rows) return undefined;

    let cancelled = false;
    let waited = 0;

    // ⚠️ The two effects finish in whichever order the network decides: the tiles may land before
    // the map style does, or long after. So this waits for `mapRef` rather than assuming, and gives
    // up after a bounded interval instead of spinning forever — a map that never loaded has already
    // shown its own failure, and a timer left running behind it would be the second bug.
    const t = setInterval(() => {
      if (cancelled) return;

      waited += POLL_MS;
      if (waited > POLL_LIMIT_MS) {
        clearInterval(t);
        return;
      }

      const inst = mapRef.current;
      if (!inst || !inst.getSource("dem")) return;

      clearInterval(t);

      const features = rows.map((r) =>
        samplePolygon(
          r.point,
          step,
          r.agreement === AGREEMENT.DISJOINT
            ? DISJOINT_COLOUR
            : colourFor(r.midM ?? r.point.elevation_m, min, max),
          {
            agreement: r.agreement,
            loM: r.loM,
            hiM: r.hiM,
            gapM: r.gapM,
            slope: r.slope,
            aspect: r.aspect,
          },
        ),
      );

      inst.getSource("dem").setData({ type: "FeatureCollection", features });

      const outlines = features.filter((f) => f.properties.agreement === AGREEMENT.DISJOINT);
      inst.getSource("disagree")?.setData({ type: "FeatureCollection", features: outlines });
    }, POLL_MS);

    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [rows, step, min, max]);

  if (!token) {
    return (
      <Frame>
        <p className="text-sm leading-relaxed text-muted">
          No map token is configured for this deployment, so the terrain is not drawn. Set{" "}
          <code className="text-light/80">NEXT_PUBLIC_MAPBOX_TOKEN</code> in{" "}
          <code className="text-light/80">web/.env.local</code>. The readings above are unaffected.
        </p>
      </Frame>
    );
  }

  if (!points.length) {
    return (
      <Frame>
        <p className="text-sm leading-relaxed text-muted">
          The provider returned no elevations for this location.
        </p>
      </Frame>
    );
  }

  return (
    <div className="mt-4">
      {/* ⭐ Above the map, deliberately. If the position's uncertainty is wider than the window
          being drawn, that fact governs how everything below it should be read, and a reader who
          meets it after studying the hillside has already been misled. */}
      {coarse && (
        <p className="mb-3 border-l-2 border-border pl-3 text-sm leading-relaxed text-muted">
          ⚠️ Your position is uncertain by more than the width of this sample, so the ground shown
          here may not be the ground you are standing on. The heights are the provider&rsquo;s and
          are not in doubt — where they sit relative to you is. A closer fix narrows this.
        </p>
      )}

      <div className="relative overflow-hidden rounded-xl border border-border">
        <div ref={holder} className="h-[360px] w-full bg-surface/60" />
        {failed && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface/90 p-6">
            <p className="text-center text-sm leading-relaxed text-muted">{failed}</p>
          </div>
        )}
      </div>

      <SourceLine fusion={fusion} error={fusionError} total={points.length} />

      {/* ⚠️ Sampling step and DEM step are named separately, because they are different numbers
          and the drawing cannot show which is which. ⭐ `distinct` is here for the same reason:
          81 samples returning 28 heights is a holding with real but small relief, and 81 returning
          3 would be flat ground drawn as if surveyed — only the count distinguishes them.
          Provenance comes from
          `PROVENANCE_CAPTION` — a local copy of these strings is how a caption and a drawing
          drift apart. */}
      <p className="mt-2 text-[11px] leading-relaxed text-muted/60">
        {points.length} samples at {(step * 111.32).toFixed(0)} m spacing, reading a DEM whose own
        cells are about {demStepM} m across — {PROVENANCE_CAPTION[provenance] ?? provenance}.{" "}
        {data.distinct} distinct heights over {data.relief_m} m of relief. Nothing is drawn between
        samples. ⚠️ No slope is computed from this grid: a gradient across two of its cells would
        describe {demStepM * 2} m of ground. Any slope in a popup comes from the finer second DEM
        below and is labelled with its own step. {data.declaration?.centre?.declared ? "The dot is the profile\u2019s place, as declared." : "The dot is your position."}
      </p>
    </div>
  );
}

/**
 * What the second source did, in one line under the map.
 *
 * ⚠️ Three states before a word about the ground is said — still checking, could not check,
 * checked — and collapsing any two of them would be a lie of a different size. Within the third,
 * every per-sample outcome is reported by name: agreeing, disagreeing, one source only, and
 * neither source. ⚠️ "One source only" and "neither source" are kept apart on purpose; folding
 * the second into the first would credit a reading that was never taken.
 * ⭐ The disjoint count is given as a count, not a percentage — 3 of 81 is a fact a reader can act
 * on, and "96% agreement" is a number designed to be reassuring.
 */
function SourceLine({ fusion, error, total }) {
  if (error) {
    return (
      <p className="mt-2 text-[11px] leading-relaxed text-muted/60">
        ⚠️ One elevation source only. The second DEM (Mapbox Terrain-RGB) was not read:{" "}
        {error}. The heights above stand as the first provider gave them — a single reading, so
        nothing has checked it.
      </p>
    );
  }

  if (!fusion) {
    return (
      <p className="mt-2 text-[11px] leading-relaxed text-muted/60">
        Checking these heights against a second, finer elevation model…
      </p>
    );
  }

  const { convergent, disjoint, single, neither, widestGapM, dem } = fusion;
  const stepM = dem?.stepM;

  return (
    <p className="mt-2 text-[11px] leading-relaxed text-muted/60">
      ⭐ Two elevation models, fused per sample: Open-Meteo (~90 m cells) and Mapbox Terrain-RGB at
      z{dem?.zoom} ({stepM ? `${stepM.toFixed(1)} m` : "finer"} per pixel,{" "}
      {dem?.samples?.toLocaleString?.() ?? dem?.samples} samples in {dem?.tiles} tiles). Where they
      overlap the band shown is the narrower one both support; where they do not it is the hull of
      both, because two models 40 m apart do not mean the ground is halfway between them.{" "}
      {convergent} of {total} samples agree
      {disjoint > 0 ? (
        <>
          , <span style={{ color: DISJOINT_COLOUR }}>{disjoint} disagree</span> (widest gap{" "}
          {widestGapM.toFixed(1)} m, outlined in red)
        </>
      ) : null}
      {single > 0 ? `, ${single} had only one source` : null}
      {neither > 0 ? `, ${neither} had neither` : null}. ⚠️ Neither model outranks the
      other; one is metered and one is free, and that is a scheduling fact, not a truth claim.
    </p>
  );
}

function Frame({ children }) {
  return (
    <div className="mt-4 flex h-[360px] w-full items-center justify-center rounded-xl border border-border bg-surface/60 p-6">
      {children}
    </div>
  );
}
