/**
 * `scene.js` and `terrain.js` — the scene lexes clean, the terrain is drawn to scale, and the
 * keyless path states its resolution.
 *
 * No network: `heightField` takes `fetchGrid` and runs here without a token, so the fallback is
 * the path exercised; the Mapbox path needs a browser canvas and is `buildHeightmap`'s, tested
 * where that module is.
 *
 * Run: `node --test web/src/lib/dendra/dendra.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { profileScene, SCENE_ZOOM } from "./scene.js";
import {
  zoomCovering,
  fallbackStepDeg,
  heightmapFromElevationGrid,
  heightField,
  hillshade,
  sampleHeight,
  MAX_ZOOM,
} from "./terrain.js";
import { lex } from "../script/dendra/lexer.js";
import { declarations } from "../script/dendra/index.js";
import { heightmapFrom } from "../silk/terrain.js";

const PROFILE = {
  id: "wheat-botswana-gaborone",
  title: "Wheat in Botswana\n(irrigated)",
  crop: { key: "wheat", label: "Wheat" },
  place: { name: "Gaborone, Botswana", latitude: -24.65451, longitude: 25.90859, elevation_m: 1010 },
  season: { sowing: "2026-05-20" },
  stages: [
    { key: "tillering", label: "Tillering", start_day: 20, end_day: 50 },
    { key: "flowering", label: "Heading and flowering", start_day: 75, end_day: 100 },
  ],
  requirements: [
    {
      id: "frost-at-flowering",
      label: "No frost at flowering",
      stage: "flowering",
      tool: "input",
      slot: "temperature",
      op: "above",
      threshold: { lo: 273.15, hi: 273.15, unit: "unit:K" },
      display: { unit: "°C" },
    },
    {
      id: "rust-wetness",
      label: "Leaf wetness # not a comment start problem",
      stage: "tillering",
      tool: "dew-point",
      slot: "dew_point",
      op: "within",
      threshold: { lo: 288.15, hi: 298.15, unit: "unit:K" },
    },
  ],
};

test("the scene of a profile lexes with zero diagnostics", () => {
  const text = profileScene(PROFILE);
  const { diagnostics } = lex(text);
  assert.deepEqual(diagnostics, []);
});

test("the scene declares only §3 productions, anchored at the holding", () => {
  const text = profileScene(PROFILE);
  const ds = declarations(lex(text).tokens);
  assert.deepEqual(
    ds.map((d) => d.verb),
    ["anchor", "field", "field", "field", "observer", "render", "observe"],
  );
  const anchor = ds[0].tokens;
  assert.deepEqual(
    anchor.filter((t) => t.kind === "number").map((t) => t.value),
    [-24.65451, 25.90859, SCENE_ZOOM],
  );
});

test("requirements and stages travel as comments, one line each", () => {
  const text = profileScene(PROFILE);
  assert.match(text, /^# {3}frost-at-flowering: No frost at flowering — input\.temperature above 273\.15 unit:K during flowering$/m);
  assert.match(text, /^# {3}stage flowering: Heading and flowering, days 75–100 after sowing$/m);
  // A newline in a title must not escape its comment.
  assert.match(text, /^# Wheat in Botswana \(irrigated\) — a Dendra scene/m);
});

test("a profile with no place has no scene", () => {
  assert.throws(() => profileScene({ id: "x" }), /no place/);
  assert.throws(() => profileScene({ place: { latitude: NaN, longitude: 1 } }), /no place/);
});

test("the zoom is the finest whose grid surely holds the forecast point", () => {
  const farm = { latitude: -24.65, longitude: 25.91 };
  assert.equal(zoomCovering(farm, null), MAX_ZOOM);
  assert.equal(zoomCovering(farm, { latitude: -24.651, longitude: 25.911 }), 14);
  // The grid point the ensemble API snapped to for this holding: ~11 km away.
  const z = zoomCovering(farm, { latitude: -24.75, longitude: 26.0 });
  assert.ok(z < 14 && z >= 10, `zoom ${z}`);
  assert.equal(zoomCovering(farm, { latitude: -20, longitude: 30 }), null);
});

test("the fallback step widens to hold the forecast point and never falls below the sampling step", () => {
  const farm = { latitude: -24.65, longitude: 25.91 };
  assert.equal(fallbackStepDeg(farm, null), 0.003);
  const s = fallbackStepDeg(farm, { latitude: -24.75, longitude: 26.0 });
  assert.ok(4 * s >= 0.1, `step ${s}`);
});

function grid(step, f) {
  const points = [];
  for (let i = -4; i <= 4; i++)
    for (let j = -4; j <= 4; j++) {
      if (i === 0 && j === 3) continue; // a point the provider had no value for
      const latitude = -24.65 + i * step;
      const longitude = 25.91 + j * step;
      points.push({ latitude, longitude, elevation_m: f(i, j) });
    }
  return {
    ok: true,
    points,
    distinct: new Set(points.map((p) => p.elevation_m)).size,
    sample_deg: step,
    requested: { latitude: -24.65, longitude: 25.91 },
  };
}

test("an elevation grid becomes a heightmap with north at row 0 and the gap kept", () => {
  const hm = heightmapFromElevationGrid(grid(0.003, (i) => 1000 + i)); // rises to the north
  assert.equal(hm.width, 9);
  assert.equal(hm.data[0 * 9 + 4], 1004); // north row
  assert.equal(hm.data[8 * 9 + 4], 996); // south row
  assert.ok(Number.isNaN(hm.data[4 * 9 + 7]));
  assert.ok(hm.stepM > 300 && hm.stepM < 350, `${hm.stepM}`);
});

test("without a token the keyless DEM is used, and the caption says it is coarser", async () => {
  let asked = null;
  const r = await heightField({
    place: { latitude: -24.65, longitude: 25.91 },
    cover: { latitude: -24.655, longitude: 25.915 },
    token: null,
    fetchGrid: async (q) => {
      asked = q;
      return grid(q.step, () => 1000);
    },
  });
  assert.equal(r.ok, true);
  assert.equal(r.source, "open-meteo /v1/elevation");
  assert.equal(asked.step, 0.003);
  assert.equal(r.covers, true);
  assert.match(r.resolutionText, /9×9 samples 0\.0030° \(~334 m\) apart/);
  assert.match(r.tried[0].reason, /NEXT_PUBLIC_MAPBOX_TOKEN/);
});

test("when nothing answers, every source asked is named", async () => {
  const r = await heightField({
    place: { latitude: 1, longitude: 2 },
    token: null,
    fetchGrid: async () => ({ ok: false, reason: "timed out" }),
  });
  assert.equal(r.ok, false);
  assert.deepEqual(r.tried.map((t) => t.reason), ["no NEXT_PUBLIC_MAPBOX_TOKEN configured", "timed out"]);
});

/** A plane rising `rise` metres per metre to the east, ~1 km square. */
function plane(rise) {
  const W = 21;
  const H = 21;
  const lat = 0;
  const step = 0.0005; // ~55.7 m
  const data = new Float64Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = 500 + rise * x * 55.66;
  return heightmapFrom({ data, width: W, height: H, north: lat + 10 * step, south: lat - 10 * step, west: -10 * step, east: 10 * step, stepM: 55.66 });
}

test("hillshade is to scale: flat ground shades as cos(zenith), a gentle slope barely differs", () => {
  const flat = hillshade(plane(0));
  assert.ok(Math.abs(flat[220] - Math.cos(Math.PI / 4)) < 1e-6);
  // 29 m over ~1.1 km — the holding pages/dashboard/terrain.js measured. To scale it is pale.
  const gentle = hillshade(plane(29 / 1113));
  assert.ok(Math.abs(gentle[220] - flat[220]) < 0.03, `${gentle[220]} vs ${flat[220]}`);
});

test("a slope facing away from a north-west light is darker than one facing it", () => {
  const eastUp = hillshade(plane(0.5))[220]; // faces west, toward the light
  const eastDown = hillshade(plane(-0.5))[220]; // faces east, away from it
  assert.ok(eastUp > eastDown, `${eastUp} > ${eastDown}`);
});

test("sampleHeight reads local metres east and south, and null off the grid", () => {
  const hm = plane(0.1);
  const anchor = { latitude: 0, longitude: 0 };
  const h0 = sampleHeight(hm, anchor, 0, 0);
  const h100 = sampleHeight(hm, anchor, 100, 0);
  assert.ok(Math.abs(h100 - h0 - 10) < 0.2, `${h100 - h0}`);
  assert.equal(sampleHeight(hm, anchor, 50_000, 0), null);
});
