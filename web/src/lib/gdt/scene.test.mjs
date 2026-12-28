// The drawing adds nothing to the record: a box for what is known, a band for what is not, an
// outline where nothing was read.
//
// These are the tests of the donor (`ui/tests/scene.test.ts` of geodcat-ap-plus-terrain, commit
// a7fe677d59db), on the answer its engine gives for its own example `examples/valley.cynes`.
// `fixtures/valley.run.json` is that answer, as `gdt run --json` printed it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { aspectOf, describe, drawingOf } from "./scene.js";

const run = JSON.parse(readFileSync(new URL("./fixtures/valley.run.json", import.meta.url), "utf8"));
const scene = run.records[0].scenes[0];
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

test("one box for every cell that was read, and an outline for the one that was not", () => {
  const drawing = drawingOf(scene, { surface: "H", level: 0, mode: "band", exaggeration: 1 });
  assert.equal(drawing.solid.length, 35);
  assert.equal(drawing.band.length, 35);
  assert.equal(drawing.outline.length, 1);
  assert.equal(drawing.outline[0].cell, 3 * 6 + 3);
  assert.deepEqual([drawing.known, drawing.open, drawing.contested], [35, 1, 0]);
  // The band of a cell starts where its solid box ends, and no box leaves its own cell.
  for (const band of drawing.band) {
    const solid = drawing.solid.find((box) => box.cell === band.cell);
    assert.equal(band.y0, solid.y1);
    assert.ok(band.y1 > band.y0);
    assert.ok(band.w < 1 && band.d < 1);
  }
  // The rover is one more mark: a pole at its cell.
  assert.equal(drawing.marks.length, 1);
});

test("the boxes are ordered as the counts are ordered", () => {
  const drawing = drawingOf(scene, { surface: "H", level: 0, mode: "band", exaggeration: 1 });
  const cells = scene.surfaces[0].levels[0].cells;
  const top = (cell) => drawing.solid.find((box) => box.cell === cell).y1;
  // 31.2 m in the corner, 20.2 m at the mouth of the valley.
  assert.ok(cells[0].interval[0] > cells[5 * 6 + 3].interval[0]);
  assert.ok(top(0) > top(5 * 6 + 3));
  // A taller relief stretches every box by the same factor.
  const taller = drawingOf(scene, { surface: "H", level: 0, mode: "band", exaggeration: 2 });
  close(taller.solid[0].y1, drawing.solid[0].y1 * 2);
});

test("a coarse cell is shown at its mean height, with the band the unread cell leaves", () => {
  const drawing = drawingOf(scene, { surface: "H", level: 1, mode: "status", exaggeration: 1 });
  assert.equal(drawing.solid.length, 9);
  const coarse = scene.surfaces[0].levels[1].cells;
  const holdsUnread = coarse.findIndex((cell) => cell.row === 1 && cell.col === 1);
  const width = (band) => band.y1 - band.y0;
  const widest = drawing.band.reduce((a, b) => (width(b) > width(a) ? b : a));
  assert.equal(widest.cell, holdsUnread);
  assert.equal(coarse[holdsUnread].status, "derived");
});

test("where the inner cells drain is marked, and nothing on the edge", () => {
  const drawing = drawingOf(scene, { surface: "H", level: 0, mode: "drainage", exaggeration: 1 });
  const cells = scene.surfaces[0].levels[0].cells;
  const settled = cells.filter((cell) => cell.drain?.verdict === "receiver");
  assert.equal(settled.length, 8);
  assert.ok(settled.every((cell) => cell.row > 0 && cell.row < 5 && cell.col > 0 && cell.col < 5));
  // Two marks for a receiver (a bar and its head), and the pole of the rover.
  assert.equal(drawing.marks.length, settled.length * 2 + 1);
});

test("a cell of a grid in degrees is drawn as wide as it is on the ground", () => {
  // A grid without a place is drawn square.
  assert.equal(aspectOf(scene), 1);
  // Cells of 1.5 by 1 arc seconds at 51 degrees north are nearly square on the ground.
  const placed = { ...scene, georeference: { file: "tile.tif", sha256: "", row: 0, col: 0, system: "EPSG:4326", geographic: true,
    pixel_is_point: true, west: "6", north: "51", step_across: String(1 / 2400), step_down: String(1 / 3600) } };
  close(aspectOf(placed), 1.5 * Math.cos((51 * Math.PI) / 180), 1e-3);
  const square = drawingOf(scene, { surface: "H", level: 0, mode: "band", exaggeration: 1 });
  const wide = drawingOf(scene, { surface: "H", level: 0, mode: "band", exaggeration: 1, aspect: 2 });
  assert.equal(wide.width, square.width * 2);
  close(wide.solid[1].x, square.solid[1].x * 2);
  // The relief is drawn in proportion to the footprint, so every box grows by one factor.
  const factor = wide.height / square.height;
  assert.equal(factor, 2);
  wide.solid.forEach((box, index) => close(box.y1, square.solid[index].y1 * factor));
});

test("a cell is said in words", () => {
  const cells = scene.surfaces[0].levels[0].cells;
  assert.equal(describe(cells[0], "dm"), "H[0,0] (row 0, column 0): 307 to 317 dm, read; drainage open");
  assert.equal(drawingOf(scene, { surface: "none", level: 0, mode: "band", exaggeration: 1 }), null);
});

test("the caller's colours are used for a height, and only there", () => {
  const stops = [[0, 0, 0], [1, 1, 1]];
  const band = drawingOf(scene, { surface: "H", level: 0, mode: "band", exaggeration: 1, ramp: stops });
  const lowest = band.solid.reduce((a, b) => (b.y1 < a.y1 ? b : a));
  const highest = band.solid.reduce((a, b) => (b.y1 > a.y1 ? b : a));
  assert.deepEqual(lowest.color, [0, 0, 0]);
  // A box is coloured by the lowest count left of its cell, on a scale that ends at the highest
  // count of any cell. So the tallest box is the lightest, and is not the last stop.
  assert.equal(highest.color[0], Math.max(...band.solid.map((box) => box.color[0])));
  assert.ok(highest.color[0] > 0.8 && highest.color[0] < 1);
  const status = drawingOf(scene, { surface: "H", level: 0, mode: "status", exaggeration: 1, ramp: stops });
  assert.notDeepEqual(status.solid[0].color, band.solid[0].color);
});
