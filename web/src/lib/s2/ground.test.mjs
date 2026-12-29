/**
 * What is read onto the terrain's cells: the coordinate arithmetic, a capture summed into
 * cells, the catalogue's answer, the passes of the temperature product, and soil.
 *
 * No network: every input is made up here or is a small piece of a recorded answer.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { capturesOf, FILES } from "../api/sentinel2.js";
import { MODIS, modisUrls, passRows, takenDays } from "../api/sources.js";
import { fromUtm, toUtm, zoneOf } from "../geo/utm.js";
import { bandOf, columnOf, fromMercator, impossible, medianOf, packFloats, sumSoil, textureOf, toMercator, transformOf, unpackFloats } from "../soil/soil.js";
import { MISSING, boundsOf, cellAt, gridOf, pack, pixelCells, sumCapture, unpack } from "./cells.js";

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what ?? ""} ${a} is not within ${tol} of ${b}`);

test("degrees to metres and back, against a grid reference known from elsewhere", () => {
  // Berlin, 52.52 N 13.405 E, is 33U 391779 5820072 on any map that prints the grid.
  const berlin = toUtm(52.52, 13.405, zoneOf(32633));
  near(berlin.easting, 391779.3, 0.5);
  near(berlin.northing, 5820072.2, 0.5);
  const z = zoneOf(32736);
  assert.deepEqual(z, { zone: 36, south: true });
  const p = toUtm(-25.0197, 31.4969, z);
  const back = fromUtm(p.easting, p.northing, z);
  near(back.latitude, -25.0197, 1e-8);
  near(back.longitude, 31.4969, 1e-8);
  assert.equal(zoneOf(4326), null);
  const m = toMercator(-25.0197, 31.4969);
  const q = fromMercator(m.x, m.y);
  near(q.latitude, -25.0197, 1e-9);
  near(q.longitude, 31.4969, 1e-9);
});

/** A terrain scene of 8 × 8 cells of one arc second, with a level of 2 × 2 cells four on a side. */
const scene = {
  georeference: { west: "31.5", north: "-25", step_across: String(1 / 3600), step_down: String(1 / 3600) },
  surface: { levels: [{ rows: 8, cols: 8, span: 1 }, { rows: 2, cols: 2, span: 4 }] },
};

test("the grid's edge lies half a step outside the first sample, and a point finds its cell", () => {
  const grid = gridOf(scene, 1);
  assert.equal(grid.cells, 4);
  near(grid.west, 31.5 - 0.5 / 3600, 1e-12);
  near(grid.north, -25 + 0.5 / 3600, 1e-12);
  const b = boundsOf(grid);
  near(b.east - b.west, 8 / 3600, 1e-12);
  assert.equal(cellAt(grid, -25, 31.5), 0, "the first sample is inside the first cell");
  assert.equal(cellAt(grid, -25 - 7 / 3600, 31.5 + 7 / 3600), 3);
  assert.equal(cellAt(grid, -25 + 1 / 3600, 31.5), -1);
  assert.equal(cellAt(grid, -25, 31.5 + 8 / 3600), -1);
});

test("a capture is summed into cells; a cell with one pixel that is not a clear view is not read", () => {
  const grid = gridOf(scene, 1);
  const zone = zoneOf(32736);
  const b = boundsOf(grid);
  const nw = toUtm(b.north, b.west, zone);
  const se = toUtm(b.south, b.east, zone);
  // A made-up image whose corner sits just outside the grid, with 10 m pixels.
  const origin_e = Math.floor(nw.easting / 20) * 20 - 20;
  const origin_n = Math.ceil(nw.northing / 20) * 20 + 20;
  const width = (Math.ceil((se.easting - origin_e) / 20) + 1) * 2;
  const height = (Math.ceil((origin_n - se.northing) / 20) + 1) * 2;
  const cells = pixelCells(grid, zone, { origin_e, origin_n, size: 10 }, { x0: 0, y0: 0, width, height });
  const counts = [0, 0, 0, 0];
  for (const c of cells) if (c >= 0) counts[c] += 1;
  assert.ok(counts.every((n) => n > 100), `each cell holds over a hundred pixels: ${counts}`);
  assert.ok(cells.includes(-1), "pixels outside the grid belong to no cell");

  const red = new Uint16Array(width * height).fill(1000);
  const nir = new Uint16Array(width * height).fill(3000);
  const sclWidth = width / 2;
  const scl = new Uint8Array(sclWidth * (height / 2)).fill(4);
  // One cloud pixel over cell 1, and dark water over cell 2 with stored numbers below zero.
  const inCell = (k) => cells.findIndex((c) => c === k);
  const at1 = inCell(1);
  scl[(Math.floor(at1 / width) >> 1) * sclWidth + ((at1 % width) >> 1)] = 9;
  cells.forEach((c, i) => {
    if (c === 2) {
      red[i] = 50;
      nir[i] = 40;
    }
  });
  const sum = sumCapture(grid, cells, { red, nir, scl, width, height, sclWidth, scale: 0.0001, offset: 0 });
  assert.equal(sum.ndvi[0], 5000, "(0.3 - 0.1) / (0.3 + 0.1)");
  assert.equal(sum.ndvi[1], MISSING);
  assert.equal(sum.unclear, 1);
  assert.equal(sum.read, 3);
  near(sum.ndvi[2] / 10000, (40 - 50) / 90, 1e-3, "water");
  // With a zero point above the stored numbers, a pixel is read as reflecting nothing, not less.
  const shifted = sumCapture(grid, cells, { red, nir, scl, width, height, sclWidth, scale: 0.0001, offset: -0.01 });
  assert.equal(shifted.ndvi[2], MISSING, "a cell that reflects nothing in either band has no index");
  assert.ok(shifted.ndvi[0] > 5000 && shifted.ndvi[0] <= 10000);

  const back = unpack(pack(sum.ndvi));
  assert.equal(back.length, 4);
  near(back[0], 0.5, 1e-6);
  assert.ok(Number.isNaN(back[1]));
});

test("the catalogue's answer: one tile, one entry a capture, and the zero point as the flag says", () => {
  const item = (id, time, tile, applied, more = {}) => ({
    id,
    properties: { datetime: time, platform: "sentinel-2b", "grid:code": tile, "proj:epsg": 32736, "eo:cloud_cover": 12.345, "view:sun_elevation": 60.123, "earthsearch:boa_offset_applied": applied, ...more },
    assets: {
      red: { href: `${FILES}a/B04.tif`, "raster:bands": [{ scale: 0.0001, offset: -0.1 }] },
      nir: { href: `${FILES}a/B08.tif` },
      scl: { href: `${FILES}a/SCL.tif` },
    },
  });
  const out = capturesOf({
    features: [
      item("S2B_36JUT_20260103_0_L2A", "2026-01-03T08:07:03.100Z", "MGRS-36JUT", true),
      item("S2B_36JUT_20260103_1_L2A", "2026-01-03T08:07:03.100Z", "MGRS-36JUT", true),
      item("S2B_36JUS_20260103_0_L2A", "2026-01-03T08:07:17.000Z", "MGRS-36JUS", true),
      item("S2B_36JUT_20260113_0_L2A", "2026-01-13T08:07:03.300Z", "MGRS-36JUT", false),
      { id: "broken", properties: {}, assets: {} },
    ],
  });
  assert.equal(out.tile, "MGRS-36JUT");
  assert.deepEqual(out.captures.map((c) => c.id), ["S2B_36JUT_20260103_1_L2A", "S2B_36JUT_20260113_0_L2A"], "the reprocessed id replaces the first; the other tile is left out");
  assert.equal(out.captures[0].offset, 0, "the catalogue says the offset is already taken out of the stored numbers");
  assert.equal(out.captures[1].offset, -0.1, "where it does not say so, the listed offset is used");
  assert.equal(out.captures[0].cloud_cover, 12.3);
  assert.equal(capturesOf({ features: [] }).tile, null);
  assert.throws(() => capturesOf({}), /shape this reader does not know/);
});

test("temperature passes carry their own hours, and a half with no clear view is empty, not zero", () => {
  const part = (rows, scale) => ({ scale, rows });
  const out = passRows(
    part([["2026-01-01", 15200], ["2026-01-09", 0], ["2026-01-17", 15100], ["2026-01-25", 0]], 0.02),
    part([["2026-01-01", 89], ["2026-01-09", 255], ["2026-01-17", 255], ["2026-01-25", 255]], 0.1),
    part([["2026-01-01", 14800], ["2026-01-09", 14750], ["2026-01-17", 14700], ["2026-01-25", 0]], 0.02),
    part([["2026-01-01", 216], ["2026-01-09", 219], ["2026-01-17", 218], ["2026-01-25", 255]], 0.1)
  );
  assert.deepEqual(out.rows, [
    ["2026-01-01", 304, 8.9, 296, 21.6],
    ["2026-01-09", null, null, 295, 21.9],
    ["2026-01-17", null, null, 294, 21.8],
  ]);
  assert.deepEqual(out.dropped, { no_view: 1, no_day: 2, no_night: 0 }, "a temperature with no hour is not a timed sample");
  assert.equal(MODIS.myd11a2.kind, "passes");
  const urls = modisUrls("mod11a2", { latitude: -25, longitude: 31.5, year: 2020 }, new Date("2026-12-29T00:00:00Z"));
  assert.equal(urls.length, 20, "four bands in five ranges of at most ten periods");
  assert.equal(modisUrls("mod13q1", { latitude: -25, longitude: 31.5, year: 2020 }, new Date("2026-12-29T00:00:00Z"), [MODIS.mod13q1.taken]).length, 3);
});

test("the day a composite was taken: a late-December period can be taken in January", () => {
  const out = takenDays({ rows: [["2025-01-01", 12], ["2025-12-19", 360], ["2025-12-19", 360], ["2025-12-27", 3], ["2025-06-10", -1]] });
  assert.equal(out["2025-01-01"], "2025-01-12");
  assert.equal(out["2025-12-19"], "2025-12-26");
  assert.equal(out["2025-12-27"], "2026-01-03");
  assert.equal(out["2025-06-10"], undefined);
});

// ── soil ─────────────────────────────────────────────────────────────────────────────────

test("a stored soil number is turned back by its record's rule, and an unknown rule is not guessed", () => {
  assert.equal(transformOf("x/10")(64), 6.4);
  assert.equal(transformOf("x")(21), 21);
  assert.equal(transformOf(null)(200), 200, "a record with no rule stores the value itself");
  near(transformOf("expm1(x/10)")(20), Math.expm1(2), 1e-12);
  near(transformOf(" expm1( x / 100 ) ")(56), Math.expm1(0.56), 1e-12);
  assert.equal(transformOf("%3000"), null);
  assert.equal(transformOf("log(x)"), null);
  assert.deepEqual(bandOf("mean_20_50"), { kind: "mean", top: 20, bottom: 50 });
  assert.deepEqual(bandOf("stdev_0_200"), { kind: "stdev", top: 0, bottom: 200 });
  assert.equal(bandOf("thumbnail"), null);
});

test("a nitrogen map that says more nitrogen than carbon is refused, in a sentence, and no other rule is chosen", () => {
  const why = impossible({ nitrogen: 273.7, carbon: 6.6, unit: "g/kg", rule: "expm1(x/10)" });
  assert.match(why, /give 273\.7 g\/kg of nitrogen where the same cells hold 6\.6 g\/kg of organic carbon/);
  assert.match(why, /does not choose another$/);
  assert.equal(impossible({ nitrogen: 0.7, carbon: 6.6, unit: "g/kg", rule: "x" }), null);
  assert.equal(impossible({ nitrogen: null, carbon: 6.6, unit: "g/kg", rule: "x" }), null);
  assert.equal(medianOf(new Float32Array([3, NaN, 1, 2])), 2);
});

test("soil is summed into cells with the map's own interval, and a cell with a missing pixel is not read", () => {
  const grid = gridOf(scene, 1);
  const b = boundsOf(grid);
  const nw = toMercator(b.north, b.west);
  const se = toMercator(b.south, b.east);
  const size = 30;
  const origin_x = nw.x - 45;
  const origin_y = nw.y + 45;
  const window = { x0: 0, y0: 0, width: Math.ceil((se.x - origin_x) / size) + 1, height: Math.ceil((origin_y - se.y) / size) + 1 };
  const n = window.width * window.height;
  const mean = new Uint8Array(n).fill(64);
  const stdev = new Uint8Array(n).fill(2);
  // One missing pixel, placed inside the last cell.
  const p = toMercator(b.south + 3 / 3600, b.east - 3 / 3600);
  mean[Math.floor((origin_y - p.y) / size) * window.width + Math.floor((p.x - origin_x) / size)] = 255;
  const sum = sumSoil(grid, { origin_x, origin_y, size }, window, { mean, stdev, back: transformOf("x/10"), nodata: 255 });
  assert.equal(sum.read, 3);
  near(sum.value[0], 6.4, 1e-6);
  near(sum.low[0], 6.0, 1e-6, "two standard deviations below");
  near(sum.high[0], 6.8, 1e-6);
  assert.ok(Number.isNaN(sum.value[3]));
  const back = unpackFloats(packFloats(sum.value));
  near(back[1], 6.4, 1e-6);
  assert.ok(Number.isNaN(back[3]));
});

test("texture from sand, silt and clay; the column of a soil service's answer", () => {
  assert.equal(textureOf(61, 14, 21), "sandy clay loam");
  assert.equal(textureOf(90, 5, 5), "sand");
  assert.equal(textureOf(20, 20, 60), "clay");
  assert.equal(textureOf(40, 40, 20), "loam");
  assert.equal(textureOf(0, 0, 0), null);
  const column = columnOf({
    properties: {
      layers: [
        {
          name: "phh2o",
          unit_measure: { d_factor: 10, target_units: "-" },
          depths: [
            { range: { top_depth: 0, bottom_depth: 5 }, values: { "Q0.05": 53, "Q0.5": 68, "Q0.95": 81, mean: 67 } },
            { range: { top_depth: 5, bottom_depth: 15 }, values: { "Q0.05": null, "Q0.5": null, "Q0.95": null, mean: null } },
          ],
        },
      ],
    },
  });
  assert.deepEqual(column, [{ property: "phh2o", unit: "-", depths: [{ top: 0, bottom: 5, low: 5.3, mid: 6.8, high: 8.1, mean: 6.7 }] }]);
  assert.throws(() => columnOf({ properties: {} }), /shape this reader does not know/);
});
