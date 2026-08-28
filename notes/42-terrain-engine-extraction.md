# The terrain engine: what is worth taking, and what replaces the rest

Donor: `physics/buhera-west/couloir/src/components/terrain/` — 14 files, ~120 kB, backed by
`couloir/docs/terrain-shader-computing/terrain-shader-computing.tex` (118 kB) and a Python
validation script under that paper's `experiments/`.

This note follows the rule from note 39's session: **every rejection names its replacement in
the same paragraph.** Nothing is dropped with only a reason attached.

## 1. Inventory, by what the file actually does

```
 26805  TerrainEngine.jsx      react-three-fiber scene, HUD, camera modes
 18826  StreetViewEngine.jsx   street-level variant
 13805  sentropy.js            terrain -> atmosphere partition volumes
 11238  terrainSampling.js     CPU height/slope/classify, simplex noise
  8946  TerrainTools.jsx       HUD sliders
  8423  WalkerController.jsx   first-person walker, terrain-following
  7568  mapbox.js              Terrain-RGB tile fetch + decode
  6664  TerrainMesh.jsx        GPU-displaced mesh
  6210  LocationPanel.jsx      preset location picker
  5787  TerrainStadium.jsx     stadium overlay
  5690  atmosphereTexture.js   3D texture upload
  3439  AtmosphereSky.jsx      sky dome
  3103  DirectionalLasers.jsx  N/S/E/W beams
        shaders/               GLSL
```

Three layers, and they separate cleanly:

1. **Acquisition** — `mapbox.js`. Real DEM from Terrain-RGB tiles.
2. **Interrogation** — `terrainSampling.js`. Height, slope, material class at a point.
3. **Presentation and physics** — everything else. Three.js, GLSL, atmospheric volumes.

## 2. ⭐ What is taken: layers 1 and 2, as pure functions

### 2.1 Terrain-RGB decoding is the real find

`mapbox.js:135` carries the exact decode:

```js
const m = -10000 + ((r * 65536 + g * 256 + b) * 0.1)
```

That is Mapbox's documented Terrain-RGB encoding, and it changes what this repo can afford.
Today `lib/api/elevation.js` asks Open-Meteo for **81 points in one request, capped at 100**
(`MAX_COORDINATES`), one request per view. One Terrain-RGB tile is 256x256 = **65 536
elevation samples**, and the donor fetches a 3x3 grid for **589 824 samples in nine requests**.

⭐ This is the direct answer to the standing preload requirement — *"my terrain ... is supposed
to be already rendered, I do not have to ask for that information."* A tile covers a region,
so one fetch preloads the neighbourhood rather than the point. Open-Meteo's endpoint cannot do
that: it answers only for coordinates you name.

### 2.2 ⭐ It is a *second* DEM, which is the point

The repo already has one elevation source at a measured 0.00106 deg (~90 m, 3-arc-second). This
adds a second at a different resolution from a different provider.

⚠️ **That is not redundancy, it is the triangle rule.** `probes.js:TRIANGLE` and note 38's
`thm:triangle`: two probes that disagree have told you only that one is wrong. So neither DEM
is authoritative. Two readings that overlap give an elevation cell narrower than either; two
that do not overlap widen it and the page says so. The existing single-source elevation number
is a point pretending to be a fact — this is the module that turns it into a band.

Resolutions, for the record:

| source | cell | samples per fetch | key |
|---|---|---|---|
| Open-Meteo `/v1/elevation` | 0.00106 deg (~90 m) | 81, capped 100 | keyless |
| Mapbox Terrain-RGB z14 | ~9.5 m at the equator | 589 824 | `NEXT_PUBLIC_MAPBOX_TOKEN` |

⚠️ The Mapbox figure is *tile* resolution, not DEM resolution. Terrain-RGB is resampled from
mixed underlying sources — SRTM, and better data where it exists. A z14 pixel is 9.5 m wide;
the elevation in it may still come from a 30 m or 90 m DEM. **The tile step is what the raster
resolves, not what the ground was measured at**, and the module reports them as separate
numbers rather than letting the finer one stand for both.

### 2.3 Surface interrogation, as cells

`terrainSampling.js` gives bilinear `sampleHeightmap`, finite-difference `terrainSlope`, and
`classifyAt` returning one of `deep water / shoreline / grass / forest / scrub / rock / snow`.

⭐ Taken, with one change that matters. The donor's classifier picks a class from hard
thresholds:

```js
if (elev < 0.35 && slope < 0.3) return 'grass'
if (elev < 0.55 && slope < 0.5) return 'forest'
```

A sample at `elev = 0.3499` is grass and one at `0.3501` is forest, and neither reports that
the DEM's own error bar spans both. ⚠️ **That is the point-not-band confusion this codebase
exists to refuse.** So the port returns a class **set**: every class whose threshold band
overlaps the elevation cell. One class means the terrain resolved it; three mean it did not,
and the page says "grass or forest" rather than flipping between them across adjacent pixels.

## 3. ⚠️ What is not taken, and what replaces it

### 3.1 The procedural fBm chain — replaced by declining

`terrainSampling.js` carries a full Ashima simplex 3D port and an fBm + ridge + terrace chain,
so the donor can render terrain where no DEM was loaded.

⚠️ **Rejected outright, and this is the one rejection with no softening.** Synthesising ground
that was never measured is exactly the failure `cell.js` was written against. A farmer looking
at invented contours cannot tell them from surveyed ones.

⭐ **Replacement:** where the donor falls through to noise, this port returns `unknown(METRES)`.
An unknown cell composes and ranks like any other and never wins a separation test, so a hole
in the DEM propagates as a hole instead of as plausible-looking hills. Same rule
`elevation.js` already follows: *"A point the provider had no data for is dropped, not
zero-filled."*

### 3.2 The 3D renderer — the existing objection stands, unchanged

`TerrainEngine.jsx`, `TerrainMesh.jsx`, `WalkerController.jsx`, `AtmosphereSky.jsx`, the
shaders: not ported.

`pages/dashboard/terrain.js` already argues this and the argument survives the new data:
measured at -17.8252, 31.0335, 81 samples over 2.7 km returned 28 distinct heights across
**29 m of relief** — to scale, a plane tilted half a degree. The exaggeration needed to make
that look like terrain is a number chosen for effect.

⚠️ **What changes with Terrain-RGB is the sample count, not the relief.** 590k samples of a
half-degree slope is still a half-degree slope. More data does not create a hill.

⭐ **Replacement, and it is new rather than a restatement:** the finer grid buys **slope**,
which the coarse grid could not resolve and which is what the ground actually being asked
about. At 90 m spacing a 30 m gully is invisible; at ~10 m it is three samples deep. So the
port renders slope and aspect over the existing 2D drawing — the quantity that changes with
resolution — instead of a mesh, whose only new content would be a chosen viewing angle.

### 3.3 `sentropy.js` — deferred, not rejected, and the difference is recorded

⚠️ This is the genuinely hard call in the donor, so it gets stated rather than waved through.

`sentropy.js` builds an atmospheric volume `(Sk, St, Se, n_ref)` per voxel from four mechanisms
(M1..M4, Eqs. 8-11 of the paper), driven by a terrain partition state `(n, l, m, s)` derived
from DEM + satellite RGB. Its constants are pinned to the validation script line-for-line
(`DEFAULT_PARAMS`, lines 29-63), and `partitionFromSurface` carries a real correction in its
comment: reading `(n, l, m)` as integers "forces snow pixels to decode as 100 % water". This
is not decoration.

It is deferred for one reason: **`lib/silk/weather.js` already answers the question a rail
page asks.** Weather here is exposure — a lower-is-better scalar over six weighted drivers that
drops into `rankByCell` with no special case. `sentropy.js` produces an optical/refractive
volume for rendering; nothing on any rail consumes a refractive index.

⭐ **What replaces it now:** the *inputs* it needs are ported anyway — `classifyRGB` (satellite
RGB to water/veg/snow/sand/rock fractions) is a standalone pure function, and the surface
temperature model in `partitionFromSurface` is a lapse rate plus a latitude band. Land cover
is a real terrain product on its own, and it is what a holding's page can use today.

⭐ **What would un-defer it:** a question whose answer needs the column rather than the
surface. Visibility along a sight line, or refraction correction on a low-elevation satellite —
`orbit.rs` already computes elevation angles, and a satellite at 5 deg is looking through the
column this file models. When that question is asked, the file is here and its constants are
validated. Recorded so this is a decision with a trigger, not a file quietly forgotten.

### 3.4 `PRESET_LOCATIONS` — not ported, and the reason is not taste

`mapbox.js:222` ships nine presets: Everest, Grand Canyon, Matterhorn, Berlin Olympiastadion,
Buhera West.

⚠️ Not ported, for the same reason note 40 forbids the Munich default `48.1351, 11.5656`: a
coordinate that ships in the bundle is a position nobody observed, and this system folds
position from an observation log. A default location is an unlogged observation with a
confident-looking value.

⭐ **Replacement:** the caller passes the position already folded from the log. No coordinate
literal appears in the module.

## 4. Shape of the port

Two files. `web/src/lib/silk/terrain.js` for everything pure, beside `cell.js` whose algebra it
is built on; `web/src/lib/api/mapboxTerrain.js` for acquisition, beside the other providers.

The split follows the boundary the repo already draws: `silk/` holds functions that are a pure
function of their inputs and are unit-tested without a network, `api/` holds the modules that
talk to a provider and return `{ok, reason}` rather than throwing. Terrain-RGB decoding needs a
canvas, so it belongs on the `api/` side of that line even though the decode arithmetic itself
is pure and lives with the rest in `silk/`.

```js
// acquisition (browser: needs Canvas2D to read tile pixels)
lngLatToTile(lng, lat, z)        -> {x, y, z}
tileToLngLat(x, y, z)            -> {lng, lat}
metresPerPixel(lat, zoom)        -> number
decodeTerrainRgb(r, g, b)        -> metres          // pure, testable without a network
buildHeightmap({lat, lng, zoom, token, loadImage}) -> heightmap | {ok:false, reason}

// interrogation (pure)
sampleHeightmap(hm, lat, lng)    -> metres | null
elevationCell(hm, lat, lng)      -> Cell(METRES)
slopeAt(hm, lat, lng)            -> {slope, aspect} | null
classesAt(hm, lat, lng, opts)    -> string[]        // a SET, never one guess
classifyRGB(r, g, b)             -> {water, veg, snow, sand, rock}
fuseElevation(a, b)              -> Cell(METRES)    // two DEMs, intersect or widen
```

⚠️ **Purity contract.** `crates/olduvai-core/src/lib.rs` states it for Rust and the silk port
holds the JS to it: no clock, no RNG, no I/O in anything that computes. So:

- `buildHeightmap` takes `loadImage` as a **parameter** rather than closing over `Image`. The
  donor's `findSpawnPoint` calls `Math.random()` 200 times; that function is not ported and its
  replacement is that the caller names the point it wants.
- Everything after acquisition is a pure function of the heightmap.
- ⚠️ `document.createElement("canvas")` is unavoidable for reading tile pixels — it is how a
  browser decodes a PNG. It is confined to `buildHeightmap`, which is the acquisition boundary,
  and every function a test exercises takes a plain `{data, width, height}`.

### 4.1 ⭐ `fuseElevation` is the piece with no donor equivalent

The donor has one DEM and trusts it. Here there are two, so:

```
both known, overlapping    -> intersect: the narrower band both support
both known, disjoint       -> the hull, widened: they disagree, and the band says so
one unknown                -> the known one
both unknown               -> unknown(METRES)
```

⚠️ **Disjoint widens rather than averaging.** Two DEMs 40 m apart do not mean the ground is at
the midpoint; it means at least one is wrong about this pixel, and a midpoint would report
false precision at exactly the moment confidence should drop. Same rule as `composeWorst`.

## 5. Order of work

1. `web/src/lib/silk/terrain.js` + `terrain.test.mjs` — interrogation, pure.
1b. `web/src/lib/api/mapboxTerrain.js` — acquisition: tile fetch, stitch, decode.
2. Wire `fuseElevation` into the terrain rail so the page shows a **band and its two sources**.
3. Slope/aspect over the existing 2D grid; no mesh.
4. Deploy — the standing rule is that work is finished on `91.98.157.147`, not locally.

Deferred with triggers, not dropped: `sentropy.js` (§3.3), satellite basemap texture (needs a
question that a colour photograph answers and the class set does not).
