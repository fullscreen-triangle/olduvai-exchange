/**
 * Dendra's terrain sampler, as olduvai already had it — plus the keyless fallback and a
 * hillshade.
 *
 * # ⭐ What was ported, and what was found already here
 *
 * The donor is `buhera-west/web/src/dendra/terrain.ts` (commit
 * `ffa02c99daad7c71f9847c1766b2678f256a6820`): `fetchHeightField` stitches 3×3 Mapbox
 * Terrain-RGB tiles around an anchor into a 768×768 grid of metres, and `sampleHeight` reads it
 * bilinearly at local metres east and south of the anchor.
 *
 * ⚠️ **Olduvai has had the same sampler since note 42**: `lib/api/mapboxTerrain.js:buildHeightmap`
 * stitches the same 3×3 tiles, decodes the same encoding, and hands a georeferenced grid to
 * `lib/silk/terrain.js:heightmapFrom`, whose `sampleHeightmap` is the same bilinear read. It is
 * stricter than the donor in three ways the donor lacks — transparent pixels are gaps (`NaN`)
 * rather than ground at −10000 m, a grid that would run off the tiled latitude range is refused
 * rather than wrapped onto another continent, and the vertical accuracy of the survey is carried
 * apart from the raster step. So this file does **not** port the donor's fetch: a second copy
 * of the tile arithmetic, looser than the first, is the drift `cell.js` opens by apologising for.
 *
 * What this file adds is what the donor offered and the existing module did not:
 *
 * 1. **[`sampleHeight`] in the donor's frame** — local metres, `x` east and `z` south of the
 *    anchor — over an olduvai heightmap, for code written against Dendra's API.
 * 2. **A zoom chosen to cover a second point.** The weather view needs the forecast provider's
 *    grid point on the same drawing as the holding, and that point can sit several kilometres
 *    away (`lib/api/openmeteo.js` measures a ~7.8 km cell). [`zoomCovering`] picks the finest
 *    zoom whose 3×3 grid is guaranteed to contain it.
 * 3. **A keyless fallback.** Without `NEXT_PUBLIC_MAPBOX_TOKEN` the donor throws `missing
 *    Mapbox token`. Here the same question is asked of Open-Meteo's `/v1/elevation`
 *    (`lib/api/elevation.js`): 9×9 samples, coarser, and stated as coarser.
 * 4. **[`hillshade`]**, pure, so the drawing is testable without a canvas.
 *
 * # ⚠️ The resolution travels with the field
 *
 * Every field this returns carries `source`, `stepM` (what the raster resolves) and `demStepM`
 * (what the survey under it resolved), and `resolutionText` is the sentence a page prints under
 * the drawing. A hillshade of 9×9 samples 500 m apart and one of 768×768 pixels 9 m apart look
 * alike at a glance; only the caption tells a reader which one they are looking at.
 */

import { buildHeightmap, SRTM_VERTICAL_ACCURACY_M } from "../api/mapboxTerrain.js";
import { fetchElevationGrid, SAMPLE_DEG, DEM_STEP_M, DEM_STEP_DEG } from "../api/elevation.js";
import { TILE_SIZE, heightmapFrom, metresPerPixel, sampleHeightmap } from "../silk/terrain.js";
import { distanceM } from "../silk/geodesy.js";

/** The finest zoom tried — `lib/api/mapboxTerrain.js`'s default, for the reason it gives. */
export const MAX_ZOOM = 14;

/** The coarsest zoom tried. At z10 the guaranteed half-extent is ~38 km at the equator. */
export const MIN_ZOOM = 10;

/**
 * Margin applied to the distance a grid must cover, so the covered point is not drawn on the
 * last pixel row. ⚠️ Authored; it decides only how much ground surrounds the mark.
 */
export const COVER_MARGIN = 1.2;

/** Half the side of the fallback grid, in samples — `lib/api/elevation.js` uses 9×9. */
const FALLBACK_SPAN = 4;

/** North–south and east–west ground distances from `a` to `b`, in metres. */
export function componentDistancesM(a, b) {
  return {
    ns: distanceM(a, { latitude: b.latitude, longitude: a.longitude }),
    ew: distanceM(a, { latitude: a.latitude, longitude: b.longitude }),
  };
}

/**
 * The finest zoom in [`MIN_ZOOM`, `MAX_ZOOM`] whose 3×3 tile grid is guaranteed to contain
 * `cover` when centred on `centre`, or `null` when none is.
 *
 * ⚠️ *Guaranteed* means one full tile on each side: the centre tile is the one holding the anchor,
 * and the anchor can sit at its very edge, so only the neighbouring tile's width is certain.
 */
export function zoomCovering(centre, cover) {
  if (!cover) return MAX_ZOOM;
  const { ns, ew } = componentDistancesM(centre, cover);
  const need = Math.max(ns, ew) * COVER_MARGIN;
  for (let z = MAX_ZOOM; z >= MIN_ZOOM; z--) {
    if (TILE_SIZE * metresPerPixel(centre.latitude, z) >= need) return z;
  }
  return null;
}

/** The fallback grid's sample step, in degrees, wide enough to hold `cover`. */
export function fallbackStepDeg(centre, cover) {
  if (!cover) return SAMPLE_DEG;
  const dLat = Math.abs(cover.latitude - centre.latitude);
  const dLon = Math.abs(cover.longitude - centre.longitude);
  return Math.max(SAMPLE_DEG, (Math.max(dLat, dLon) * COVER_MARGIN) / FALLBACK_SPAN);
}

/**
 * An olduvai heightmap from `fetchElevationGrid`'s points.
 *
 * Points are placed by their own coordinates rather than by their order, because the fetch drops
 * points the provider had no value for; a gap stays `NaN`, which `sampleHeightmap` reads as
 * missing and [`hillshade`] leaves transparent. Row 0 is north, as `heightmapFrom` requires.
 */
export function heightmapFromElevationGrid(grid) {
  const step = grid.sample_deg;
  const { latitude, longitude } = grid.requested;
  const side = 2 * FALLBACK_SPAN + 1;
  const data = new Float64Array(side * side).fill(NaN);
  for (const p of grid.points) {
    const col = Math.round((p.longitude - longitude) / step) + FALLBACK_SPAN;
    const row = FALLBACK_SPAN - Math.round((p.latitude - latitude) / step);
    if (col < 0 || col >= side || row < 0 || row >= side) continue;
    data[row * side + col] = p.elevation_m;
  }
  return heightmapFrom({
    data,
    width: side,
    height: side,
    north: latitude + FALLBACK_SPAN * step,
    south: latitude - FALLBACK_SPAN * step,
    west: longitude - FALLBACK_SPAN * step,
    east: longitude + FALLBACK_SPAN * step,
    stepM: distanceM({ latitude, longitude }, { latitude: latitude + step, longitude }),
    // The survey's step, not a vertical accuracy: Open-Meteo states neither, so the horizontal
    // DEM step measured in elevation.js is the only number this source is entitled to.
    demFloorM: DEM_STEP_M,
    source: "open-meteo /v1/elevation",
  });
}

/**
 * A height field around `place`, containing `cover` when one is given.
 *
 * Returns `{ ok: true, heightmap, source, zoom, stepM, demStepM, resolutionText, covers }` or
 * `{ ok: false, reason, tried }`. ⚠️ Never throws — the contract of every provider module here.
 *
 * Mapbox Terrain-RGB first when a token is configured (finer: ~9 m pixels at z14), else, or when
 * it fails, Open-Meteo's keyless DEM at 9×9 samples. `tried` lists every source asked and what it
 * said, so a page can state why it drew the coarser one.
 */
export async function heightField({
  place,
  cover = null,
  token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? null,
  loadImage,
  fetchGrid = fetchElevationGrid,
} = {}) {
  if (!place || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) {
    return { ok: false, reason: "a place is needed to choose which ground to read", tried: [] };
  }
  const tried = [];

  if (token) {
    const zoom = zoomCovering(place, cover);
    if (zoom === null) {
      tried.push({ source: "mapbox.terrain-rgb", reason: "the forecast point is too far from the holding for a 3×3 tile grid" });
    } else {
      const r = await buildHeightmap({
        latitude: place.latitude,
        longitude: place.longitude,
        zoom,
        token,
        ...(loadImage ? { loadImage } : {}),
      });
      if (r.ok) {
        const stepM = r.stepM;
        return {
          ok: true,
          heightmap: r.heightmap,
          source: "mapbox.terrain-rgb",
          zoom,
          stepM,
          demStepM: null,
          verticalM: SRTM_VERTICAL_ACCURACY_M,
          resolutionText:
            `Mapbox Terrain-RGB, z${zoom}: 3×3 tiles, ${r.heightmap.width}×${r.heightmap.height} pixels ` +
            `${stepM.toFixed(1)} m apart. The survey under a pixel may be coarser; ` +
            `its vertical accuracy is taken as ${SRTM_VERTICAL_ACCURACY_M} m (SRTM's stated figure).`,
          covers: cover ? sampleHeightmap(r.heightmap, cover.latitude, cover.longitude) !== null : null,
          tried,
        };
      }
      tried.push({ source: "mapbox.terrain-rgb", reason: r.reason });
    }
  } else {
    tried.push({ source: "mapbox.terrain-rgb", reason: "no NEXT_PUBLIC_MAPBOX_TOKEN configured" });
  }

  const step = fallbackStepDeg(place, cover);
  const grid = await fetchGrid({ latitude: place.latitude, longitude: place.longitude, step });
  if (!grid?.ok) {
    tried.push({ source: "open-meteo /v1/elevation", reason: grid?.reason ?? "no answer" });
    return { ok: false, reason: "no elevation source answered", tried };
  }
  let heightmap;
  try {
    heightmap = heightmapFromElevationGrid(grid);
  } catch (e) {
    tried.push({ source: "open-meteo /v1/elevation", reason: e.message });
    return { ok: false, reason: "the elevation grid was not a valid footprint", tried };
  }
  return {
    ok: true,
    heightmap,
    source: "open-meteo /v1/elevation",
    zoom: null,
    stepM: heightmap.stepM,
    demStepM: DEM_STEP_M,
    verticalM: null,
    resolutionText:
      `Open-Meteo elevation: 9×9 samples ${grid.sample_deg.toFixed(4)}° (~${Math.round(heightmap.stepM)} m) apart, ` +
      `${grid.distinct} distinct heights, on a DEM measured at ~${DEM_STEP_M} m (${DEM_STEP_DEG}°). ` +
      `Coarser than the tile source, which needs NEXT_PUBLIC_MAPBOX_TOKEN.`,
    covers: cover ? sampleHeightmap(heightmap, cover.latitude, cover.longitude) !== null : null,
    tried,
  };
}

/**
 * Elevation at local metres from the anchor — the donor's `sampleHeight(hf, x, z)`, with `x`
 * east and `z` south (north is −z), over an olduvai heightmap centred on `anchor`.
 *
 * ⚠️ The donor returned `hf.min` outside the grid, which is a real-looking height for a place
 * nobody measured. This returns `null` there, as `sampleHeightmap` does.
 */
export function sampleHeight(heightmap, anchor, x, z) {
  const latitude = anchor.latitude - z / 111_320;
  const longitude = anchor.longitude + x / (111_320 * Math.cos((anchor.latitude * Math.PI) / 180));
  return sampleHeightmap(heightmap, latitude, longitude);
}

/**
 * Lambertian hillshade of a heightmap, to scale.
 *
 * Returns a `Float32Array` of `width × height` values in [0, 1] (`NaN` where a neighbour is
 * missing). Light from `azimuthDeg` (clockwise from north, default 315°, the cartographic
 * north-west) at `altitudeDeg` above the horizon (default 45°).
 *
 * ⭐ **No vertical exaggeration.** The slope is rise over run with both in metres: the run from
 * the footprint's real ground width per pixel, the rise from the heights. `pages/dashboard/
 * terrain.js` explains why this application does not scale relief to make it look like terrain —
 * a 29 m holding drawn at 20× is an impression, not a measurement. A flat holding therefore
 * shades almost uniformly, and that is the correct drawing of a flat holding.
 */
export function hillshade(heightmap, { azimuthDeg = 315, altitudeDeg = 45 } = {}) {
  const { data, width: W, height: H, north, south, west, east } = heightmap;
  const midLat = (north + south) / 2;
  const groundW = distanceM({ latitude: midLat, longitude: west }, { latitude: midLat, longitude: east });
  const groundH = distanceM({ latitude: north, longitude: west }, { latitude: south, longitude: west });
  const dx = groundW / Math.max(1, W - 1);
  const dy = groundH / Math.max(1, H - 1);

  const zen = ((90 - altitudeDeg) * Math.PI) / 180;
  // Azimuth to the mathematical angle of the light direction, x east and y north.
  const az = ((450 - azimuthDeg) % 360) * (Math.PI / 180);
  const lx = Math.sin(zen) * Math.cos(az);
  const ly = Math.sin(zen) * Math.sin(az);
  const lz = Math.cos(zen);

  const out = new Float32Array(W * H);
  const at = (x, y) => data[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Central differences, one-sided at the edges. Row 0 is north, so +y in the array is south.
      const dzdx = (at(x + 1, y) - at(x - 1, y)) / (dx * (Math.min(W - 1, x + 1) - Math.max(0, x - 1) || 1));
      const dzdySouth = (at(x, y + 1) - at(x, y - 1)) / (dy * (Math.min(H - 1, y + 1) - Math.max(0, y - 1) || 1));
      const dzdy = -dzdySouth; // northward gradient
      // Surface normal (-dz/dx, -dz/dy, 1), normalised.
      const n = Math.hypot(dzdx, dzdy, 1);
      const v = (-dzdx * lx - dzdy * ly + lz) / n;
      out[y * W + x] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : NaN;
    }
  }
  return out;
}
