/**
 * A digital elevation model over a region, from Mapbox Terrain-RGB tiles.
 *
 * # ⭐ Why a second elevation source
 *
 * `lib/api/elevation.js` already reads Open-Meteo's `/v1/elevation` at a measured 0.00106 deg
 * (~90 m). This is not a replacement for it. Note 42 §2.2 states the reason and it is the whole
 * justification for the module: **two DEMs are the triangle rule applied to ground height.** One
 * source is a point pretending to be a fact; two that overlap give a band narrower than either,
 * and two that disagree give a band that says so. `silk/terrain.js:fuseElevation` is where that
 * happens — this file only acquires the second reading.
 *
 * ⚠️ Neither source is authoritative. If this one is unavailable the page shows the Open-Meteo
 * band alone and labels it `single`, which is a weaker claim, not a broken one.
 *
 * # ⭐ Why tiles rather than more points
 *
 * Open-Meteo answers only for coordinates you name, and `MAX_COORDINATES` caps a request at 100.
 * One Terrain-RGB tile is 256x256 = 65,536 samples, and the 3x3 grid below is 589,824 samples in
 * nine requests. That is the direct answer to the standing requirement that terrain be **already
 * there** when the page opens: a tile covers a neighbourhood, so one fetch preloads the region
 * instead of the point.
 *
 * # ⚠️ This is a tier-1 (metered) source
 *
 * `probes.js` draws the line: infrastructure emitting for its own reasons is free, a provider
 * billing per call is metered. Nine tile requests per view is real spend. ⚠️ Per `tree.js:280`,
 * tier is scheduling metadata only — **a tier-1 answer is not more true than a tier-0 one**, so
 * nothing downstream may prefer this reading over Open-Meteo's on the grounds that it cost money.
 *
 * # ⚠️ Browser-only, and deliberately so
 *
 * Decoding a PNG means letting a browser decode a PNG: `Image` plus a canvas `getImageData`.
 * That is why this lives in `lib/api/` and not in `lib/silk/` — the silk modules are pure and
 * testable, and everything this function produces is handed straight to `heightmapFrom`, which
 * is. ⚠️ `loadImage` is a **parameter** so a caller can supply its own decoder; the default is
 * the browser one. Nothing here is reachable from a Next.js API route.
 *
 * # ⚠️ Tile resolution is not DEM resolution
 *
 * A z14 pixel is ~9.5 m wide at the equator. The elevation inside it may still have been surveyed
 * at 30 m or 90 m — Terrain-RGB is resampled from mixed sources. `stepM` (what the raster
 * resolves) and `demFloorM` (how well the ground was actually measured) are returned as separate
 * numbers for exactly this reason, and `elevationCell` uses the worse of them.
 */

import { TILE_SIZE, decodeTerrainRgb, heightmapFrom, metresPerPixel } from "../silk/terrain.js";

/** Tiles per side. Nine tiles is 768x768 samples around the centre. */
const GRID_SIDE = 3;

/**
 * ⭐ Default zoom.
 *
 * z14 at Harare's latitude is ~9 m per pixel, so the 3x3 grid spans about 7 km — a holding and
 * its approaches, which is the scale the terrain rail is asked about. Higher zoom buys resolution
 * the underlying survey does not have; lower zoom loses the slope that is the entire reason for
 * fetching a finer grid at all (note 42 §3.2).
 */
export const DEFAULT_ZOOM = 14;

/**
 * ⚠️ The vertical accuracy attributed to the underlying survey, in metres.
 *
 * Mapbox does not publish a per-pixel provenance, and the sources behind Terrain-RGB differ by
 * region. SRTM's stated absolute vertical accuracy is 16 m at 90% confidence, and that is the
 * coarsest thing likely to be under a given pixel outside the well-surveyed areas. Using it
 * everywhere is a deliberate over-estimate: a band that is too wide declines to rank, which is
 * recoverable, while one that is too narrow asserts a difference that was never measured.
 *
 * ⭐ It is exported so the page can state it rather than implying the 0.1 m encoding step is an
 * accuracy claim. The encoding is how finely the number is *transmitted*, not how well the ground
 * was *known*.
 */
export const SRTM_VERTICAL_ACCURACY_M = 16;

const TIMEOUT_MS = 12000;

/**
 * Load one image URL through the browser's decoder.
 *
 * ⚠️ `crossOrigin` must be set before `src` or the canvas is tainted and `getImageData` throws a
 * SecurityError — which surfaces as terrain that silently never loads. Mapbox serves the required
 * CORS header, so this works; the ordering is the trap.
 */
function browserLoadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("tile did not load"));
    img.src = url;
  });
}

/**
 * Fetch a DEM over the region around a point.
 *
 * Returns `{ok: true, heightmap, tiles, zoom, ...}` or `{ok: false, reason}`.
 * ⚠️ Never throws — the same contract as `elevation.js`, `tomtom.js` and `opencellid.js`, so a
 * failed provider is a stated absence rather than a 500.
 */
export async function buildHeightmap({
  latitude,
  longitude,
  zoom = DEFAULT_ZOOM,
  token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? null,
  loadImage = browserLoadImage,
} = {}) {
  if (!token) return { ok: false, reason: "no NEXT_PUBLIC_MAPBOX_TOKEN configured" };

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, reason: "a position is needed to choose which tiles to fetch" };
  }

  if (typeof document === "undefined") {
    // ⚠️ Named rather than left to throw. Decoding a PNG needs a canvas; there is no server-side
    // path here, and a caller that reached this from an API route has a wiring bug, not an outage.
    return { ok: false, reason: "terrain tiles can only be decoded in a browser" };
  }

  // ⚠️ Tile indices are computed from a *fractional* tile coordinate, not from `lngLatToTile`.
  // The centre tile alone is not enough: the neighbours have to be the eight around it, and the
  // fractional position inside the centre tile is what fixes the grid's exact footprint below.
  const n = 2 ** zoom;
  const latRad = (latitude * Math.PI) / 180;
  const fx = ((longitude + 180) / 360) * n;
  const fy = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const cx = Math.floor(fx);
  const cy = Math.floor(fy);

  const half = Math.floor(GRID_SIDE / 2);
  const x0 = cx - half;
  const y0 = cy - half;

  // ⚠️ A grid that runs off the top or bottom of the world would wrap to tiles on the other side
  // of the planet, which decodes into a perfectly plausible heightmap of the wrong continent.
  if (y0 < 0 || y0 + GRID_SIDE > n) {
    return { ok: false, reason: "the region reaches beyond the tiled latitude range" };
  }

  const W = TILE_SIZE * GRID_SIDE;
  const H = TILE_SIZE * GRID_SIDE;

  let canvas;
  let ctx;
  try {
    canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    // `willReadFrequently` keeps the surface in software; this is read once and never composited.
    ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { ok: false, reason: "the browser did not provide a 2D canvas" };
  } catch {
    return { ok: false, reason: "the browser did not provide a 2D canvas" };
  }

  // ⚠️ Longitude wraps and latitude does not. `x` is taken modulo `n` so a grid straddling the
  // antimeridian fetches real tiles, while `y` was bounds-checked above rather than wrapped.
  const tiles = [];
  for (let row = 0; row < GRID_SIDE; row++) {
    for (let col = 0; col < GRID_SIDE; col++) {
      const tx = ((x0 + col) % n + n) % n;
      const ty = y0 + row;
      tiles.push({
        x: tx,
        y: ty,
        col,
        row,
        url:
          `https://api.mapbox.com/v4/mapbox.terrain-rgb/${zoom}/${tx}/${ty}.png` +
          `?access_token=${encodeURIComponent(token)}`,
      });
    }
  }

  const timer = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS),
  );

  let images;
  try {
    images = await Promise.race([Promise.all(tiles.map((t) => loadImage(t.url))), timer]);
  } catch (e) {
    return {
      ok: false,
      reason:
        e?.message === "timeout"
          ? "the terrain provider did not answer in time"
          : "the terrain tiles could not be fetched",
    };
  }

  for (let i = 0; i < tiles.length; i++) {
    ctx.drawImage(images[i], tiles[i].col * TILE_SIZE, tiles[i].row * TILE_SIZE);
  }

  let px;
  try {
    px = ctx.getImageData(0, 0, W, H).data;
  } catch {
    // Tainted canvas. Reached only if the CORS header is missing or `crossOrigin` was set late.
    return { ok: false, reason: "the terrain tiles could not be read back from the canvas" };
  }

  // ⭐ Metres, not a normalised [0,1] height. The donor rescaled here because a GPU shader wanted
  // unit range; rescaling would force every consumer to carry `floorM` and `rangeM` around just to
  // recover a real elevation, and one of them would eventually forget.
  const data = new Float64Array(W * H);
  let minM = Infinity;
  let maxM = -Infinity;
  for (let i = 0; i < W * H; i++) {
    const a = px[i * 4 + 3];
    // ⚠️ A fully transparent pixel is a gap in the tile, not ground at -10000 m. It propagates as
    // NaN, which `sampleHeightmap` turns into `null` and `elevationCell` into `unknown`.
    if (a === 0) {
      data[i] = NaN;
      continue;
    }
    const m = decodeTerrainRgb(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    data[i] = m;
    if (m < minM) minM = m;
    if (m > maxM) maxM = m;
  }

  if (!Number.isFinite(minM)) {
    return { ok: false, reason: "the terrain tiles carried no elevation data" };
  }

  // The footprint of the stitched grid, from its north-west and south-east tile corners.
  const cornerLng = (x) => (x / n) * 360 - 180;
  const cornerLat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;

  const west = cornerLng(x0);
  const east = cornerLng(x0 + GRID_SIDE);
  const north = cornerLat(y0);
  const south = cornerLat(y0 + GRID_SIDE);

  const stepM = metresPerPixel(latitude, zoom);

  let heightmap;
  try {
    heightmap = heightmapFrom({
      data,
      width: W,
      height: H,
      north,
      south,
      west,
      east,
      stepM,
      demFloorM: SRTM_VERTICAL_ACCURACY_M,
      source: "mapbox.terrain-rgb",
    });
  } catch (e) {
    // `heightmapFrom` throws on malformed geometry. Reaching here means the tile arithmetic above
    // is wrong, so it is reported as such rather than as a provider failure.
    return { ok: false, reason: `the tile grid was not a valid footprint: ${e.message}` };
  }

  return {
    ok: true,
    heightmap,
    zoom,
    tiles: tiles.length,
    samples: W * H,
    minHeightM: minM,
    maxHeightM: maxM,
    // ⭐ `floorM` and `rangeM` are what `classesAt` normalises against: the class thresholds are
    // fractions of *local* relief, not absolute altitudes, so a highland plateau does not read as
    // permanent snow. Clamped at 1 m so a dead-flat region cannot divide by zero.
    floorM: Math.max(0, minM),
    rangeM: Math.max(1, maxM - Math.max(0, minM)),
    stepM,
    demFloorM: SRTM_VERTICAL_ACCURACY_M,
  };
}
