/**
 * The arithmetic under the charts the exchange draws itself: scales and ticks, quartiles
 * and densities, lines of equal value, trees, treemaps, sets, flows, wavelets, and the
 * shaping of tables into what a chart draws.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { bands, extent, fmt, linear, log, ramp, share, ticks } from "./scale.js";
import { boxStats, cluster, contour, density, flows, intersections, layoutTree, meanAbsolute, nest, quantileOf, ternary, treemap, wavelet } from "./shape.js";
import { barsBy, cellsBy, coarser, correlationCells, downhill, gridByPlace, gridOf, levelsOf, roseOf, runningMean, seasonThirds, terciles, thirdOf, yearCurves, yearSets } from "../science/derive.js";
import { TEMPLATES, tally } from "../science/catalogue.js";
import { DRAWN } from "../science/drawn.js";
import { SECTIONS } from "../science/sections.js";
import { LEFT_RAIL, RIGHT_RAIL } from "../navigation.js";
import { ITEMS, FAMILIES } from "../profile/items.js";

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test("scales, ticks and colours", () => {
  assert.deepEqual(extent([3, NaN, 1, null, 7]), [1, 7]);
  assert.deepEqual(extent([]), [0, 1]);
  assert.deepEqual(ticks(0, 10, 5), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(ticks(0.13, 0.87, 4), [0.2, 0.4, 0.6, 0.8]);
  assert.deepEqual(ticks(5, 5), [5]);
  const s = linear([0, 10], [100, 200]);
  assert.equal(s(5), 150);
  assert.equal(s.invert(150), 5);
  const l = log([1, 100], [0, 2]);
  assert.ok(near(l(10), 1));
  assert.ok(near(l.invert(1), 10));
  const b = bands(["a", "b"], [0, 100], 0.2);
  assert.equal(b("a"), 5);
  assert.equal(b.width, 40);
  assert.equal(b.centre("b"), 75);
  assert.ok(Number.isNaN(b("c")), "a category the scale does not hold has no place");
  assert.equal(fmt(1234.5678), "1235");
  assert.equal(fmt(0.000012), "1.20e-5");
  assert.equal(fmt(NaN), "–");
  assert.equal(share(5, 0, 10), 0.5);
  assert.equal(share(50, 0, 10), 1, "a value beyond the domain is held to its end");
  assert.ok(Number.isNaN(share(null, 0, 10)));
  const r = ramp([[0, 0, 0], [100, 200, 50]]);
  assert.equal(r(0), "rgb(0,0,0)");
  assert.equal(r(0.5), "rgb(50,100,25)");
  assert.equal(r(1), "rgb(100,200,50)");
  assert.equal(r(NaN), "rgb(60,60,66)", "no value has its own colour, not the low end's");
});

test("a box, a density and lines of equal value", () => {
  const box = boxStats([1, 2, 3, 4, 5, 6, 7, 8, 9, 100]);
  assert.equal(box.median, 5.5);
  assert.equal(box.q1, 3.25);
  assert.equal(box.q3, 7.75);
  assert.equal(box.high, 9, "the whisker ends at the last value within 1.5 boxes");
  assert.deepEqual(box.outliers, [100]);
  assert.equal(boxStats([NaN]), null);
  assert.equal(quantileOf([1, 2, 3], 0.5), 2);

  const d = density([0, 0, 0, 1, 1, 1, 2, 2, 2], { points: 201, range: [-4, 6] });
  const step = 10 / 200;
  const area = d.rows.reduce((sum, p) => sum + p.density * step, 0);
  assert.ok(near(area, 1, 0.01), `a density holds about 1 under it (${area})`);
  assert.ok(d.bandwidth > 0);
  assert.equal(density([1]).rows.length, 0);

  // A plane rising to the east by 1 per cell: the line of 1.5 runs straight down between columns 1 and 2.
  const grid = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3];
  const segs = contour(grid, 3, 4, 1.5);
  assert.equal(segs.length, 2);
  for (const [x1, , x2] of segs) {
    assert.ok(near(x1, 1.5));
    assert.ok(near(x2, 1.5));
  }
  assert.equal(contour(grid, 3, 4, 9).length, 0, "no line where the surface never reaches the level");
  assert.equal(contour([0, NaN, 2, 3, 0, 1, 2, 3], 2, 4, 0.5).length, 0, "a cell with no value breaks the line");
});

test("trees, clusters, treemaps, sets and flows", () => {
  const rows = [{ k: "a", c: "x" }, { k: "a", c: "y" }, { k: "a", c: "y" }, { k: "b", c: null }];
  const tree = nest(rows, ["k", "c"]);
  assert.equal(tree.value, 4);
  assert.deepEqual(tree.children.map((c) => [c.name, c.value]), [["a", 3], ["b", 1]]);
  assert.deepEqual(tree.children[0].children.map((c) => [c.name, c.value]), [["y", 2], ["x", 1]]);
  assert.equal(tree.children[1].children.length, 0, "a row with a key missing stops at the level above");
  const laid = layoutTree(tree);
  assert.equal(laid.leaves, 3);
  assert.equal(laid.depth, 2);

  const joined = cluster([{ name: "p", vector: [0, 0] }, { name: "q", vector: [0, 1] }, { name: "r", vector: [10, 10] }], meanAbsolute);
  assert.equal(joined.members.length, 3);
  const first = joined.children.find((c) => c.members.length === 2);
  assert.deepEqual(first.members.map((m) => m.name).sort(), ["p", "q"], "the nearest two are joined first");
  assert.ok(first.height < joined.height);
  assert.equal(cluster([], meanAbsolute), null);

  const boxes = treemap([{ value: 6 }, { value: 3 }, { value: 1 }, { value: 0 }], 0, 0, 100, 50);
  assert.equal(boxes.length, 3, "a node of no size gets no rectangle");
  assert.ok(near(boxes.reduce((s, b) => s + b.w * b.h, 0), 5000, 1e-6), "the rectangles fill the whole");
  assert.ok(near(boxes[0].w * boxes[0].h, 3000, 1e-6), "a rectangle's area is its share");

  const sets = intersections({ wet: ["2000", "2001", "2002"], green: ["2001", "2002", "2003"], burnt: ["2002"] });
  assert.deepEqual(sets.sets, [{ name: "wet", size: 3 }, { name: "green", size: 3 }, { name: "burnt", size: 1 }]);
  const only = (names) => sets.parts.find((p) => p.sets.length === names.length && names.every((n) => p.sets.includes(n)))?.members ?? [];
  assert.deepEqual(only(["wet"]), ["2000"]);
  assert.deepEqual(only(["wet", "green"]), ["2001"]);
  assert.deepEqual(only(["wet", "green", "burnt"]), ["2002"]);
  assert.equal(sets.parts.reduce((n, p) => n + p.members.length, 0), 4, "every member is in exactly one part");

  const f = flows([{ record: 1, a: "lo", b: "hi" }, { record: 2, a: "lo", b: "lo" }, { record: 3, a: "hi", b: "hi" }, { record: 4, a: "hi", b: null }], ["a", "b"]);
  assert.deepEqual(f.columns[0].categories, [{ name: "lo", count: 2 }, { name: "hi", count: 2 }]);
  assert.equal(f.links.length, 3);
  assert.equal(f.links.find((l) => l.from === "lo" && l.to === "hi").count, 1);

  assert.deepEqual(ternary(100, 0, 0), [0.5, 0]);
  assert.deepEqual(ternary(0, 100, 0), [0, Math.sqrt(3) / 2]);
  assert.equal(ternary(0, 0, 0), null);
});

test("a wavelet finds the period a series swings at", () => {
  const n = 512;
  const values = Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * i) / 32));
  const w = wavelet(values, { periods: [8, 16, 32, 64, 128], steps: 20 });
  const middle = w.power.map((row) => row[10]);
  assert.equal(middle.indexOf(Math.max(...middle)), 2, "the strongest period is the one the series was made with");
  assert.equal(w.times.length, 20);
  assert.ok(w.edge[4] > w.edge[0], "a longer period reaches further in from the ends");
});

test("tables are shaped into cells, grids, roses, curves and sets, keeping the records behind them", () => {
  const rows = [
    { record: "a", m: "Jan", y: "2020", v: 2 },
    { record: "b", m: "Jan", y: "2020", v: 4 },
    { record: "c", m: "Feb", y: "2020", v: null },
    { record: "d", m: "Feb", y: "2021", v: 10 },
  ];
  const mean = cellsBy(rows, "m", "y", "v", "mean");
  assert.deepEqual(mean.find((c) => c.x === "Jan"), { x: "Jan", y: "2020", value: 3, n: 2, records: ["a", "b"] });
  assert.equal(mean.find((c) => c.x === "Feb" && c.y === "2020"), undefined, "a cell with no value is left out, not drawn as zero");
  assert.equal(cellsBy(rows, "m", "y").find((c) => c.x === "Feb" && c.y === "2020").value, 1, "a count counts the row all the same");
  assert.deepEqual(barsBy(rows, "y", "m").find((c) => c.category === "2020" && c.series === "Jan").records, ["a", "b"]);

  const { names, cells } = correlationCells([{ first: "a", second: "b", r: 0.5 }]);
  assert.deepEqual(names, ["a", "b"]);
  assert.equal(cells.length, 4);
  assert.equal(cells.find((c) => c.x === "a" && c.y === "a").value, 1);

  const grid = gridOf([{ record: "p", row: 0, col: 0, h: 1 }, { record: "q", row: 1, col: 1, h: 4 }], "h");
  assert.equal(grid.rows, 2);
  assert.ok(Number.isNaN(grid.values[1]), "a cell that was not given is not a number");
  assert.equal(grid.records[3], "q");
  const placed = gridByPlace([{ record: "sw", east: 0, north: 0, v: 1 }, { record: "ne", east: 100, north: 100, v: 2 }, { record: "nw", east: 0, north: 100, v: 3 }], "v");
  assert.deepEqual([placed.rows, placed.cols], [2, 2]);
  assert.equal(placed.values[0], 3, "the north-west corner comes first");
  assert.deepEqual(levelsOf([311, 318.2, 326], 5), [315, 320, 325]);
  assert.deepEqual(coarser([1, 3, 5, 7, 1, 3, 5, 7], 2, 4, 2).values, [2, 6]);

  // Ground rising to the east falls to the west.
  const heights = [0, 10, 20, 0, 10, 20, 0, 10, 20];
  const down = downhill(heights, 3, 3, 10, 10);
  assert.equal(down.east[4], -1);
  assert.equal(down.north[4], 0);
  assert.ok(Number.isNaN(down.east[0]), "no direction on the edge");

  const rose = roseOf([{ record: 1, b: 2 }, { record: 2, b: 358 }, { record: 3, b: 91 }, { record: 4, b: null }], "b", () => "all");
  assert.equal(rose.without, 1);
  assert.equal(rose.sectors[0].parts[0].value, 2, "bearings either side of north fall in the same sector");
  assert.equal(rose.sectors[4].parts[0].value, 1);

  assert.deepEqual(terciles([1, 2, 3, 4, 5, 6]), [3, 5]);
  assert.equal(thirdOf(1, [3, 5]), "lowest third");
  assert.equal(thirdOf(5, [3, 5]), "highest third");
  assert.equal(thirdOf(null, [3, 5]), null);

  const smoothed = runningMean([1, 2, 3, 4, 5].map((v, i) => ({ record: i, v })), "v", 1);
  assert.deepEqual(smoothed.map((r) => r.smooth), [2, 3, 4], "the ends, where the window is short, are left out");

  const green = [];
  for (const year of ["2020", "2021", "2022"]) for (let p = 0; p < 23; p += 1) green.push({ record: `${year}-${p}`, in_year: year, day: 1 + p * 16, date: `${year}-${String(1 + Math.floor((p * 16) / 31)).padStart(2, "0")}-01`, greenness: 0.3 + Number(year) / 1e4 + p / 100 });
  const curves = yearCurves(green, "greenness");
  assert.equal(curves.items.length, 3);
  assert.equal(curves.items[0].vector.length, 23);
  assert.equal(yearCurves(green.slice(0, 5), "greenness").left_out.length, 1, "a year with too few readings is left out and named");
  const thirds = seasonThirds(green, "greenness");
  assert.ok(thirds.every((y) => y["Dec–Feb"] && y["Sep–Nov"]));
});

test("rain years are put in the sets that were true of them", () => {
  const weather = [];
  const rainOf = { 2000: 1, 2001: 2, 2002: 5 };
  for (const start of [2000, 2001, 2002]) {
    for (let d = 0; d < 365; d += 1) {
      const date = new Date(Date.UTC(start, 6, 1) + d * 86400000).toISOString().slice(0, 10);
      weather.push({ date, rain: rainOf[start], temperature: 20 + (start - 2000) });
    }
  }
  const green = [{ date: "2000-12-01", greenness: 0.5 }, { date: "2001-12-01", greenness: 0.6 }, { date: "2002-12-01", greenness: 0.9 }];
  const { sets, years } = yearSets(weather, green, ["2001-08-15"]);
  assert.deepEqual(sets["wettest third"], ["2002/03"]);
  assert.deepEqual(sets["driest third"], ["2000/01"]);
  assert.deepEqual(sets["a burn was mapped"], ["2001/02"], "a burn in August belongs to the rain year that began in July");
  assert.deepEqual(sets["greenest third at its peak"], ["2002/03"]);
  assert.equal(years.length, 3);
  assert.equal(years[1].burnt, "burnt");
});

test("every section is in the rail and the profile's items, and the index of charts is up to date", () => {
  const hrefs = new Set([...LEFT_RAIL, ...RIGHT_RAIL].map((e) => e.href));
  const families = new Map(FAMILIES.map((f) => [f.key, f]));
  for (const s of SECTIONS) {
    assert.ok(hrefs.has(s.href), `${s.href} is in a rail`);
    assert.ok(ITEMS[s.href], `${s.href} is an item of the profile`);
    assert.ok(families.get(s.family).items.includes(s.href), `${s.href} is listed under its family`);
    assert.ok(DRAWN.some((d) => d.section === s.id), `${s.id} draws at least one template of the catalogue`);
  }
  assert.ok(DRAWN.every((d) => SECTIONS.some((s) => s.id === d.section)), "every chart of the index is on a section that exists");
  assert.ok(DRAWN.every((d) => d.n >= 1 && d.n <= 250));

  const script = fileURLToPath(new URL("../../../scripts/drawn-index.mjs", import.meta.url));
  execFileSync(process.execPath, [script, "--check"], { stdio: "pipe" });

  const t = tally();
  assert.equal(t.in_sections, new Set(DRAWN.map((d) => d.n)).size);
  assert.ok(t.kinds >= 40, `${t.kinds} kinds of chart are drawn`);
  assert.equal(t.why["no-mark"], undefined, "no template is refused for want of a mark");
  for (const tpl of TEMPLATES.filter((x) => x.sections.length)) assert.equal(tpl.state, "drawn", `template ${tpl.n} is drawn in a section, so it is not refused`);
});
