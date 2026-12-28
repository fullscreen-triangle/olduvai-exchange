// The script the exchange writes for a place, and the record as the page is sent it.
//
// `fixtures/skukuza-8.run.json` is what the engine (commit a7fe677d59db) answered to the script
// of `scriptFor` for Skukuza with a window of 8 cells a side and pyramids by 2, read from the
// tile S26_00_E031_00 on 28 Dec 2026. `fixtures/valley.run.json` is its answer to its own
// example, which has a cell nothing was read of.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { BAND_M, WINDOWS, compact, floorMetres, groundOf, refusalOf, sceneOf, scriptFor, summaryOf, tileOf } from "./record.js";
import { aspectOf, drawingOf } from "./scene.js";
import { EXAMPLE_PLACE } from "../reason/example.js";
import { DATASETS, dataset, noticeOf } from "../registry/catalogue.js";
import { EXTENSIONS } from "../registry/extensions.js";

const read = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const skukuza = read("skukuza-8.run.json");
const valley = read("valley.run.json");

test("a place has one tile, named by its south-west corner", () => {
  const tile = tileOf(EXAMPLE_PLACE);
  assert.equal(tile.label, "S26_00_E031_00");
  assert.equal(tile.heights.file, "Copernicus_DSM_COG_10_S26_00_E031_00_DEM.tif");
  assert.equal(tile.heights.url, "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S26_00_E031_00_DEM/Copernicus_DSM_COG_10_S26_00_E031_00_DEM.tif");
  assert.equal(tile.filling.url, "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S26_00_E031_00_DEM/AUXFILES/Copernicus_DSM_COG_10_S26_00_E031_00_FLM.tif");
  // North and east of the origin, the corner is the whole part; south and west it is one below.
  assert.equal(tileOf({ latitude: 50.9021, longitude: 6.5388 }).label, "N50_00_E006_00");
  assert.equal(tileOf({ latitude: -0.5, longitude: -0.5 }).label, "S01_00_W001_00");
  assert.equal(tileOf({ latitude: 0.5, longitude: -78.2 }).label, "N00_00_W079_00");
});

test("the script names the place, the file and its mask, and nothing a visitor typed", () => {
  const tile = tileOf(EXAMPLE_PLACE);
  const script = scriptFor(EXAMPLE_PLACE, tile, WINDOWS[0]);
  assert.match(script, /^terrain floor 1 dm$/m);
  assert.match(script, /around lat=-25\.0197 lon=31\.4969 rows=128 cols=128$/m);
  assert.match(script, new RegExp(`band=${BAND_M} m method="radar interferometry`));
  assert.match(script, /is 2 missing=-32767 .* ground=index /);
  assert.match(script, /is 1, 3, 4, 5, 6, 7, 8, 9 missing=-32767 .* ground=icon /);
  // No number with an exponent, which the engine does not read.
  assert.doesNotMatch(scriptFor({ latitude: 1e-7, longitude: 12.123456789 }, tile, 32), /\de-/);
});

test("the engine's own answer for Skukuza is what the fixture holds", () => {
  assert.equal(skukuza.format, "terrain-run/0");
  assert.equal(skukuza.exit, 0);
  assert.equal(refusalOf(skukuza), null);
  const geo = skukuza.records[0].scenes[0].georeference;
  assert.equal(geo.file, tileOf(EXAMPLE_PLACE).heights.file);
  assert.equal(geo.sha256, "10c5bd10eb45c048f290d6d48096c5654b1503f7b497d8b1dfa131676be8d143");
});

test("what is drawn from the compact record is what is drawn from the whole one", () => {
  for (const run of [skukuza, valley]) {
    const whole = run.records[0].scenes.find((s) => s.surfaces.length);
    const back = sceneOf(compact(run));
    const surface = whole.surfaces[0];
    assert.equal(back.surfaces[0].levels.length, surface.levels.length);
    surface.levels.forEach((level, depth) => {
      for (const mode of ["band", "status", "drainage"]) {
        const options = { surface: surface.name, level: depth, mode, exaggeration: 1, aspect: aspectOf(whole) };
        const a = drawingOf({ ...whole, positions: [] }, options);
        const b = drawingOf(back, options);
        assert.deepEqual(b, a, `${surface.name} level ${depth} as ${mode}`);
      }
      // The cells themselves: the same term, counts, status and drainage, in the same order.
      level.cells.forEach((cell, at) => {
        const got = back.surfaces[0].levels[depth].cells[at];
        assert.deepEqual(
          [got.row, got.col, got.term, got.cells, got.interval, got.status, got.drain ?? null, got.declared],
          [cell.row, cell.col, cell.term, cell.cells, cell.interval, cell.status, cell.drain ?? null, cell.declared]
        );
      });
    });
  }
});

test("the compact record is a small part of the answer and keeps what the engine said", () => {
  const terrain = compact(skukuza);
  assert.equal(terrain.format, "olduvai-terrain/0");
  assert.ok(JSON.stringify(terrain).length * 10 < JSON.stringify(skukuza).length);
  assert.deepEqual(terrain.said.map((o) => o.says), skukuza.outcomes.map((o) => o.says));
  assert.deepEqual(terrain.readings, [
    { method: "radar interferometry (Copernicus DEM GLO-30)", ground: "index", source: "Copernicus DEM on AWS, tile S26_00_E031_00", cells: 64 },
  ]);
  assert.ok(terrain.scene.surface.levels[0].ground.every((g) => g === 1));
  assert.equal(sceneOf(terrain).surfaces[0].levels[0].cells[0].ground, "index");
});

test("the summary counts cells and gives heights in metres", () => {
  const s = summaryOf(compact(skukuza));
  assert.deepEqual([s.cells, s.known, s.open, s.contested, s.measured, s.computed], [64, 64, 0, 0, 64, 0]);
  // Every interval is the file's height give or take the band, so no cell is narrower.
  assert.ok(s.high_m - s.low_m >= 2 * BAND_M);
  // The profile states 359 m for the place; the window around it has to hold that.
  assert.ok(s.low_m < EXAMPLE_PLACE.elevation_m && EXAMPLE_PLACE.elevation_m < s.high_m);
  // One arc second: about 31 m down, and shorter across by the cosine of the latitude.
  assert.ok(Math.abs(s.cell_m.down - 30.92) < 0.01);
  assert.ok(Math.abs(s.cell_m.across - 30.92 * Math.cos((25.02 * Math.PI) / 180)) < 0.05);
  assert.equal(s.receiver + s.pit + s.undecided, 64);

  const v = summaryOf(compact(valley));
  assert.deepEqual([v.cells, v.known, v.open], [36, 35, 1]);
  assert.equal(v.receiver, 8);
  assert.equal(v.cell_m, null);
});

test("the ground of the scene has the place in its middle and a height for every cell", () => {
  const terrain = compact(skukuza);
  const g = groundOf(terrain, EXAMPLE_PLACE);
  assert.deepEqual([g.rows, g.cols, g.stride], [8, 8, 1]);
  // The window is centred on the cell the place falls in: four cells either side, less one.
  assert.ok(g.x[0] < 0 && g.x[7] > 0 && g.z[0] < 0 && g.z[7] > 0);
  assert.ok(Math.abs(g.x[4]) < g.width && Math.abs(g.z[4]) < g.depth);
  // West to east and north to south, one cell apart.
  assert.ok(Math.abs(g.x[1] - g.x[0] - g.width) < 1e-6);
  assert.ok(Math.abs(g.z[1] - g.z[0] - g.depth) < 1e-6);
  for (let at = 0; at < 64; at += 1) assert.ok(Math.abs(g.top[at] - g.h[at] - 2 * BAND_M) < 0.11);
  // A record with no place has no ground in the scene's frame.
  assert.equal(groundOf(compact(valley), EXAMPLE_PLACE), null);
});

test("a refusal is found, and a run that is not the engine's is one", () => {
  assert.equal(refusalOf(valley), null);
  const refused = { ...skukuza, outcomes: [{ line: 5, text: "terrain grid from …", kind: "refusal", says: "absent: needs a window that lies inside the file" }] };
  assert.equal(refusalOf(refused).says, "absent: needs a window that lies inside the file");
  assert.match(refusalOf({ format: "terrain-run/0", exit: 2, diagnostics: [{ line: 3, column: 1, message: "expected a subject" }] }).says, /line 3: expected a subject/);
  assert.ok(refusalOf({ format: "something-else" }));
  assert.throws(() => compact({ records: [{ scenes: [] }] }), /no grid with a surface/);
});

test("a floor is read as metres", () => {
  assert.equal(floorMetres("1 dm"), 0.1);
  assert.equal(floorMetres("5 cm"), 0.05);
  assert.equal(floorMetres("one foot"), null);
});

test("the elevation model is in the catalogue with its notice, and the extension is mounted", () => {
  const record = dataset("copernicus-glo30");
  assert.equal(record.reader, "terrain-engine");
  assert.deepEqual(record.provides, ["surface_height"]);
  assert.match(noticeOf("copernicus-glo30"), /Copernicus WorldDEM-30/);
  assert.equal(noticeOf("mod13q1"), null);
  assert.equal(DATASETS.filter((d) => d.reader === "terrain-engine").length, 1);
  const extension = EXTENSIONS.find((e) => e.id === "geodcat-ap-plus-terrain");
  assert.equal(extension.mounted, "server");
  assert.equal(extension.module, "lib/api/gdt.js");
});
