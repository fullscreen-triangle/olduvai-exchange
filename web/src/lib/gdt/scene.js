/**
 * From a terrain record to boxes: the drawing rules of the terrain extension.
 *
 * # What was ported
 *
 * The donor is `ui/src/render/scene.ts` of `geodcat-ap-plus-terrain` (commit
 * `a7fe677d59db9b303a234873503dc1956ef7e05d`). It is the part of that interface that decides
 * what is drawn; its own WebGL program is not ported, because the exchange already has a
 * renderer and the profile's other layers stand on the same ground
 * (`components/scene/ProfileScene.js`). `scene.test.mjs` holds this file to the donor's tests,
 * on the answer its engine gives for the donor's own example.
 *
 * # The rules, which add nothing to the record
 *
 * - A cell is a box. Nothing is drawn between cells: no slope and no smoothing.
 * - The box is solid up to the lowest count the completion left, and translucent from there to
 *   the highest. The translucent part is what is not known.
 * - A cell nothing was read of is an outline on the base. A cell that is part of a contest is
 *   an outline in the colour of a contest.
 * - A coarse cell holds the exact sum of the cells inside it. Its mean height, the count
 *   divided by the number of those cells, is computed here, where it is shown.
 * - A cell that drains to one neighbour gets a bar with a head; a pit gets a mark.
 *
 * ⚠️ Two changes from the donor, neither to a rule. The lowest and highest means are found by
 * a loop where the donor spreads them into `Math.min`, which a grid of some ten thousand cells
 * can overrun. And the colours of a height are the caller's (`ramp`), because the donor's blue
 * ramp was chosen for a light page.
 *
 * A scene is `{ grid: {rows, cols, cell}, floor, georeference, surfaces: [{name, ground, unit,
 * levels: [{rows, cols, span, cells: [{row, col, term, cells, declared, interval, status,
 * drain?}]}]}], positions, show }`: the document `terrain-run/0` of the engine, one grid of it.
 */

export const hex = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);

/** One hue, light for low and dark for high: the donor's ramp of heights. */
export const HEIGHT_RAMP = ["#b6d5f8", "#84b9f3", "#519ced", "#257de0", "#1b64be", "#0f4a96"].map(hex);

/** The colour of each status of a term. Open has none: an open cell is an outline. */
export const STATUS_COLORS = Object.freeze({
  read: "#257de0",
  derived: "#00b894",
  assumed: "#f47230",
  open: "#8a8a8a",
  contested: "#dc3c3d",
});

export const NEUTRAL = hex("#9a9a9a");
export const RECEIVER = hex("#257de0");
export const PIT = hex("#6a4ce2");
export const POSITION = hex("#f47230");

/** A colour on a list of stops, for a share between 0 and 1. */
export function rampOver(stops, share) {
  const at = Math.min(Math.max(share, 0), 1) * (stops.length - 1);
  const low = Math.floor(at);
  const high = Math.min(low + 1, stops.length - 1);
  const mix = at - low;
  return [0, 1, 2].map((channel) => stops[low][channel] * (1 - mix) + stops[high][channel] * mix);
}

/** Whether something was read or derived of a cell: its interval is narrower than its range. */
export const isKnown = (cell) => cell.interval !== null && cell.status !== "open";

const GAP = 0.04;

/**
 * The boxes of one surface at one level, or `null` when the scene has no such surface or level.
 *
 * `options`: `surface`, `level`, `mode` (`"band"`, `"status"` or `"drainage"`), `exaggeration`
 * (how much taller than its share of the grid the relief is drawn), `aspect` (how wide a cell
 * is drawn for its depth) and `ramp` (the stops a height is coloured on).
 *
 * A box is `{x, z, w, d, y0, y1, color, cell}`: its corner and size in finest cells, its
 * bottom and top in the units of the drawing, and the index of its cell in the level (−1 for a
 * mark that stands for no cell).
 */
export function drawingOf(scene, options) {
  const surface = scene.surfaces.find((candidate) => candidate.name === options.surface);
  const level = surface?.levels[options.level];
  if (!surface || !level) return null;
  const { rows, cols } = scene.grid;
  const span = level.span;
  const stops = options.ramp ?? HEIGHT_RAMP;
  let lowest = Infinity;
  let top = -Infinity;
  let known = 0;
  for (const cell of level.cells) {
    if (!isKnown(cell)) continue;
    known += 1;
    lowest = Math.min(lowest, cell.interval[0] / cell.cells);
    top = Math.max(top, cell.interval[1] / cell.cells);
  }
  if (!known) {
    lowest = 0;
    top = 1;
  }
  // The base lies a little below the lowest cell, so that the lowest cell is a box too.
  const base = lowest - Math.max((top - lowest) * 0.12, 0.5);
  const aspect = options.aspect ?? 1;
  const relief = options.exaggeration * 0.3 * Math.max(rows, cols * aspect);
  const y = (count) => ((count - base) / (top - base)) * relief;

  const drawing = {
    solid: [], band: [], outline: [], marks: [],
    width: cols, depth: rows, height: relief, base, lowest, top,
    known, open: 0, contested: 0,
  };
  level.cells.forEach((cell, index) => {
    const w = Math.min((cell.col + 1) * span, cols) - cell.col * span;
    const d = Math.min((cell.row + 1) * span, rows) - cell.row * span;
    const footprint = { x: cell.col * span + GAP, z: cell.row * span + GAP, w: w - 2 * GAP, d: d - 2 * GAP, cell: index };
    if (!isKnown(cell)) {
      const contested = cell.interval === null;
      if (contested) drawing.contested += 1;
      else drawing.open += 1;
      drawing.outline.push({ ...footprint, y0: 0, y1: relief * 0.02, color: contested ? hex(STATUS_COLORS.contested) : NEUTRAL });
      return;
    }
    const [lo, hi] = [cell.interval[0] / cell.cells, cell.interval[1] / cell.cells];
    const color =
      options.mode === "status" ? hex(STATUS_COLORS[cell.status])
      : options.mode === "drainage" ? NEUTRAL
      : rampOver(stops, (lo - lowest) / Math.max(top - lowest, 1e-9));
    drawing.solid.push({ ...footprint, y0: 0, y1: y(lo), color });
    if (hi > lo) drawing.band.push({ ...footprint, y0: y(lo), y1: y(hi), color });
    if (options.mode === "drainage" && cell.drain && cell.drain.verdict !== "open") {
      const centre = { x: cell.col * span + w / 2, z: cell.row * span + d / 2 };
      const above = y(hi) + relief * 0.01;
      const thick = relief * 0.025;
      if (cell.drain.verdict === "pit") {
        drawing.marks.push({ x: centre.x - 0.14, z: centre.z - 0.14, w: 0.28, d: 0.28, y0: above, y1: above + 0.28, color: PIT, cell: index });
      } else {
        // A bar from the middle of the cell to the edge it drains over, and a head at that edge.
        const [dx, dz] = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[cell.drain.to ?? "north"];
        const reach = 0.5;
        drawing.marks.push({
          x: Math.min(centre.x, centre.x + dx * reach) - (dx === 0 ? 0.04 : 0),
          z: Math.min(centre.z, centre.z + dz * reach) - (dz === 0 ? 0.04 : 0),
          w: dx === 0 ? 0.08 : reach, d: dz === 0 ? 0.08 : reach,
          y0: above, y1: above + thick, color: RECEIVER, cell: index,
        });
        drawing.marks.push({
          x: centre.x + dx * reach - 0.1, z: centre.z + dz * reach - 0.1, w: 0.2, d: 0.2,
          y0: above, y1: above + thick * 2.5, color: RECEIVER, cell: index,
        });
      }
    }
  });
  // A position is a height at a finest cell: a thin pole over the band of its height.
  for (const position of scene.positions ?? []) {
    if (!position.interval) continue;
    const [lo, hi] = position.interval;
    drawing.marks.push({
      x: position.col + 0.42, z: position.row + 0.42, w: 0.16, d: 0.16,
      y0: y(lo), y1: Math.max(y(hi), y(lo) + relief * 0.015), color: POSITION, cell: -1,
    });
  }
  // A cell is drawn as wide as it is on the ground. Only the drawing is stretched: no count is.
  if (aspect !== 1) {
    for (const box of [...drawing.solid, ...drawing.band, ...drawing.outline, ...drawing.marks]) {
      box.x *= aspect;
      box.w *= aspect;
    }
    drawing.width = cols * aspect;
  }
  return drawing;
}

/**
 * How wide a cell of a grid is on the ground for its height. For a grid in degrees, a step of
 * longitude is shorter than the same step of latitude by the cosine of the latitude. The cosine
 * is used for the drawing only.
 */
export function aspectOf(scene) {
  const geo = scene.georeference;
  if (!geo) return 1;
  const [across, down, north] = [Number(geo.step_across), Number(geo.step_down), Number(geo.north)];
  if (!(across > 0 && down > 0)) return 1;
  const middle = north - (down * scene.grid.rows) / 2;
  return (across / down) * (geo.geographic ? Math.cos((middle * Math.PI) / 180) : 1);
}

/** What a cell holds, in words: for the pointer and for readers who do not see the drawing. */
export function describe(cell, unit) {
  const where = `row ${cell.row}, column ${cell.col}`;
  if (cell.interval === null) return `${cell.term} (${where}): part of a contest, no count`;
  const [lo, hi] = cell.interval;
  const counts = lo === hi ? `${lo}` : `${lo} to ${hi}`;
  const mean = cell.cells > 1 ? `; mean of ${cell.cells} cells ${(lo / cell.cells).toFixed(1)} to ${(hi / cell.cells).toFixed(1)}` : "";
  const drain = cell.drain ? `; ${cell.drain.verdict === "receiver" ? `drains ${cell.drain.to}` : cell.drain.verdict === "pit" ? "a pit" : "drainage open"}` : "";
  return `${cell.term} (${where}): ${counts} ${unit}, ${cell.status}${mean}${drain}`;
}
