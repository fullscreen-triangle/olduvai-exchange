/**
 * The terrain extension, asked about one place: the script, and the record as the page reads it.
 *
 * # ⭐ What the exchange asks of the extension
 *
 * `geodcat-ap-plus-terrain` reads a file of heights and answers with a terrain record: for
 * every cell an interval of whole counts, how it came by it, and where the cell drains as far
 * as the intervals decide. It is asked in its own language, a terrain script, and it is
 * started as a program (`lib/api/gdt.js`). Nothing of its arithmetic is repeated here.
 *
 * This file has no input or output in it. It holds the three things the exchange adds:
 *
 * 1. [`tileOf`]: which public file holds the heights of a place.
 * 2. [`scriptFor`]: the script for a place. ⚠️ Three things in it are the exchange's choice,
 *    not the extension's, and each is copied from the extension's own example
 *    (`examples/hambach.cynes`): the floor of one decimetre, the band, and the reading of the
 *    filling mask. They are stated on the page beside the drawing.
 * 3. [`compact`] and [`sceneOf`]: the engine's answer for 16,384 cells is 23 MB of JSON, most
 *    of it the name and the sentence of every term. The page is sent the counts, the statuses
 *    and the drainage as arrays, and builds the scene back from them. `record.test.mjs` holds
 *    the two to each other: what is drawn from the compact record is what is drawn from the
 *    whole one.
 */

/** One count of height. The extension's example uses the same floor. */
export const FLOOR = "1 dm";

/**
 * The band entered for every height, in metres.
 *
 * ⚠️ The product quotes "below 4 m" at a coverage of 90 %. It is entered as quoted, as a hard
 * bound, which is what the extension's example does. By how much a quoted band should be
 * widened first is not decided in the extension (its gap G5), so nothing here widens it.
 */
export const BAND_M = 4;

/** What a script declares a height may be, in metres: below the lowest land, above the highest. */
export const RANGE_M = Object.freeze([-500, 9000]);

/** The sides of the windows tried, largest first: a window has to lie inside one file. */
export const WINDOWS = Object.freeze([128, 64, 32]);

const BUCKET = "https://copernicus-dem-30m.s3.amazonaws.com";

/**
 * The tile of the Copernicus elevation model that holds a place.
 *
 * A tile is one degree by one degree and is named by its south-west corner.
 */
export function tileOf({ latitude, longitude }) {
  const south = Math.floor(latitude);
  const west = Math.floor(longitude);
  const label = `${south < 0 ? "S" : "N"}${String(Math.abs(south)).padStart(2, "0")}_00_${west < 0 ? "W" : "E"}${String(Math.abs(west)).padStart(3, "0")}_00`;
  const stem = `Copernicus_DSM_COG_10_${label}`;
  return {
    label,
    heights: { file: `${stem}_DEM.tif`, url: `${BUCKET}/${stem}_DEM/${stem}_DEM.tif` },
    filling: { file: `${stem}_FLM.tif`, url: `${BUCKET}/${stem}_DEM/AUXFILES/${stem}_FLM.tif` },
  };
}

// A script reads no number as floating point, and takes none with an exponent.
const number = (value) => String(Number(value.toFixed(6)));

/**
 * The terrain script for a place: a window of `size` cells a side around it.
 *
 * The filling mask says of every cell whether its height is the radar's (2) or was edited (1)
 * or filled from another model (3 to 9). The first is read as an observation (`index`), the
 * others as computed (`icon`). `-32767` stands for a height that is not provided.
 */
export function scriptFor(place, tile, size) {
  const { heights, filling } = tile;
  const source = `Copernicus DEM on AWS, tile ${tile.label}`;
  return [
    `terrain floor ${FLOOR}`,
    "",
    "record new ground",
    "",
    `terrain grid from "${heights.file}" around lat=${number(place.latitude)} lon=${number(place.longitude)} rows=${size} cols=${size}`,
    `terrain surface G unit="dm" range=${RANGE_M[0]}..${RANGE_M[1]} m ground=topSurface`,
    `terrain read G from "${heights.file}" where "${filling.file}" is 2 missing=-32767 band=${BAND_M} m method="radar interferometry (Copernicus DEM GLO-30)" ground=index source="${source}"`,
    `terrain read G from "${heights.file}" where "${filling.file}" is 1, 3, 4, 5, 6, 7, 8, 9 missing=-32767 band=${BAND_M} m method="edited or filled (Copernicus DEM GLO-30)" ground=icon source="${source}"`,
    "terrain pyramid G by=4",
    "terrain pyramid G by=4",
    "terrain drain G",
    "terrain show G as band",
    "",
  ].join("\n");
}

const STATUSES = ["contested", "read", "derived", "assumed", "open"];
const DRAINS = ["none", "open", "pit", "north", "east", "south", "west"];
/** How a height came about: observed (`index`), computed (`icon`) or declared (`symbol`). */
export const GROUNDS = Object.freeze(["none", "index", "icon", "symbol"]);

/**
 * The first statement of a run that was refused, as `{line, text, says}`, or `null`.
 * A script with a line that cannot be read is not run at all; that is a refusal of line 0.
 */
export function refusalOf(run) {
  if (!run || run.format !== "terrain-run/0") return { line: 0, text: "", says: "the engine answered in a form this reader does not know" };
  if (run.exit === 2) {
    const d = run.diagnostics?.[0];
    return { line: d?.line ?? 0, text: "", says: d ? `line ${d.line}: ${d.message}` : "a line of the script could not be read" };
  }
  const refused = (run.outcomes ?? []).find((o) => o.kind === "refusal" || o.kind === "failed");
  return refused ? { line: refused.line, text: refused.text, says: refused.says } : null;
}

/**
 * What the page is sent of a run: the first grid of its first record, as arrays.
 *
 * Per level: `lo` and `hi` are the ends of each cell's interval (`null` for a cell in a
 * contest), `status` an index into the statuses, `drain` an index into the drainage verdicts,
 * `n` the number of finest cells a cell holds. The finest level also has `ground`, an index
 * into the grounds: how the first reading of the cell was made. Cells are in rows, west to
 * east, north first.
 * ⚠️ A run whose cells are not exactly its grid is refused here: the arrays would then put a
 * count under the wrong cell.
 */
export function compact(run) {
  const record = run.records?.[0];
  const scene = record?.scenes?.find((s) => s.surfaces.length) ?? null;
  const surface = scene?.surfaces[0];
  if (!record || !scene || !surface) throw new Error("the run holds no grid with a surface");

  const groundOfTerm = new Map();
  for (const reading of record.readings) if (!groundOfTerm.has(reading.term)) groundOfTerm.set(reading.term, GROUNDS.indexOf(reading.ground));

  const levels = surface.levels.map((level, depth) => {
    const count = level.rows * level.cols;
    if (level.cells.length !== count) throw new Error(`a level of ${level.rows} by ${level.cols} holds ${level.cells.length} cells`);
    const out = { rows: level.rows, cols: level.cols, span: level.span, lo: new Array(count), hi: new Array(count), status: new Array(count), drain: new Array(count), n: new Array(count) };
    if (depth === 0) out.ground = new Array(count);
    for (const cell of level.cells) {
      const at = cell.row * level.cols + cell.col;
      if (out.status[at] !== undefined) throw new Error(`cell ${cell.row}, ${cell.col} is listed twice`);
      out.lo[at] = cell.interval ? cell.interval[0] : null;
      out.hi[at] = cell.interval ? cell.interval[1] : null;
      out.status[at] = STATUSES.indexOf(cell.status);
      out.drain[at] = !cell.drain ? 0 : cell.drain.verdict === "receiver" ? DRAINS.indexOf(cell.drain.to) : DRAINS.indexOf(cell.drain.verdict);
      out.n[at] = cell.cells;
      if (out.ground) out.ground[at] = Math.max(groundOfTerm.get(cell.term) ?? 0, 0);
    }
    return out;
  });

  // The readings, counted by how they were made: every cell has its own, and they differ only
  // in the term.
  const made = new Map();
  for (const reading of record.readings) {
    const key = `${reading.method}\u0000${reading.ground}\u0000${reading.source}`;
    const group = made.get(key) ?? { method: reading.method, ground: reading.ground, source: reading.source, cells: 0 };
    group.cells += 1;
    made.set(key, group);
  }

  const first = surface.levels[0].cells[0];
  return {
    format: "olduvai-terrain/0",
    record: { name: record.name, consistent: record.consistent, terms: record.terms.length, rules: record.rules.length, readings: record.readings.length },
    readings: [...made.values()],
    said: run.outcomes.map(({ line, kind, says }) => ({ line, kind, says })),
    tally: run.tally,
    scene: {
      grid: scene.grid,
      floor: scene.floor,
      georeference: scene.georeference,
      show: scene.show,
      surface: { name: surface.name, ground: surface.ground, unit: surface.unit, declared: first ? first.declared : null, levels },
    },
  };
}

/** The scene `lib/gdt/scene.js` draws, built back from a compact record. */
export function sceneOf(terrain) {
  const { grid, floor, georeference, show, surface } = terrain.scene;
  const levels = surface.levels.map((level, depth) => ({
    rows: level.rows,
    cols: level.cols,
    span: level.span,
    cells: level.status.map((status, at) => {
      const row = Math.floor(at / level.cols);
      const col = at % level.cols;
      const cell = {
        row,
        col,
        term: depth === 0 ? `${surface.name}[${row},${col}]` : `${surface.name}^${depth}[${row},${col}]`,
        cells: level.n[at],
        declared: surface.declared ? [surface.declared[0] * level.n[at], surface.declared[1] * level.n[at]] : null,
        interval: level.lo[at] === null ? null : [level.lo[at], level.hi[at]],
        status: STATUSES[status],
      };
      if (level.ground) cell.ground = GROUNDS[level.ground[at]];
      const drain = DRAINS[level.drain[at]];
      if (drain !== "none") cell.drain = drain === "open" || drain === "pit" ? { verdict: drain } : { verdict: "receiver", to: drain };
      return cell;
    }),
  }));
  return { grid, floor, georeference, show, positions: [], surfaces: [{ name: surface.name, ground: surface.ground, unit: surface.unit, levels }] };
}

/** Metres in one count of a floor such as `"1 dm"`, or `null` for a floor this does not read. */
export function floorMetres(floor) {
  const m = /^(\d+(?:\.\d+)?)\s*(mm|cm|dm|m|km)$/.exec(String(floor ?? "").trim());
  if (!m) return null;
  return Number(m[1]) * { mm: 0.001, cm: 0.01, dm: 0.1, m: 1, km: 1000 }[m[2]];
}

/**
 * What a compact record says in numbers, for the page's short answer.
 *
 * Heights are in metres: a count times the floor. `low` and `high` are the lowest end and the
 * highest end over the finest cells, so every height of the window lies between them as far
 * as the band holds.
 */
export function summaryOf(terrain) {
  const level = terrain.scene.surface.levels[0];
  const metres = floorMetres(terrain.scene.floor) ?? 1;
  let low = Infinity;
  let high = -Infinity;
  const count = { cells: level.status.length, known: 0, open: 0, contested: 0, receiver: 0, pit: 0, undecided: 0 };
  level.status.forEach((status, at) => {
    const name = STATUSES[status];
    if (level.lo[at] === null) count.contested += 1;
    else if (name === "open") count.open += 1;
    else {
      count.known += 1;
      low = Math.min(low, level.lo[at]);
      high = Math.max(high, level.hi[at]);
    }
    const drain = DRAINS[level.drain[at]];
    if (drain === "pit") count.pit += 1;
    else if (drain === "open") count.undecided += 1;
    else if (drain !== "none") count.receiver += 1;
  });
  const geo = terrain.scene.georeference;
  const stepDown = geo ? Number(geo.step_down) : NaN;
  const stepAcross = geo ? Number(geo.step_across) : NaN;
  const middle = geo ? Number(geo.north) - (stepDown * level.rows) / 2 : NaN;
  const M_PER_DEG = 111_320;
  return {
    ...count,
    rows: level.rows,
    cols: level.cols,
    low_m: count.known ? low * metres : null,
    high_m: count.known ? high * metres : null,
    measured: terrain.readings.filter((r) => r.ground === "index").reduce((n, r) => n + r.cells, 0),
    computed: terrain.readings.filter((r) => r.ground !== "index").reduce((n, r) => n + r.cells, 0),
    // ⚠️ For a caption only: a degree of latitude taken as a fixed length, as the drawing does.
    cell_m: geo?.geographic && stepDown > 0 ? { down: stepDown * M_PER_DEG, across: stepAcross * M_PER_DEG * Math.cos((middle * Math.PI) / 180) } : null,
  };
}

/**
 * The ground as `lib/scene/geometry.js` reads one: metres east and south of the place for the
 * centre of every finest cell, and the lowest height left of each.
 *
 * ⚠️ `h` is the lower end of a cell's interval, in metres, because that is what a box is solid
 * up to. A cell with no count has `NaN`.
 */
export function groundOf(terrain, place) {
  const level = terrain.scene.surface.levels[0];
  const geo = terrain.scene.georeference;
  if (!geo?.geographic) return null;
  const metres = floorMetres(terrain.scene.floor) ?? 1;
  const [north, west, down, across] = [Number(geo.north), Number(geo.west), Number(geo.step_down), Number(geo.step_across)];
  // A value stands for the centre of its cell when the file says so; otherwise the corner is given.
  const shift = geo.pixel_is_point ? 0 : 0.5;
  const M_PER_DEG = 111_320;
  const cos = Math.cos((place.latitude * Math.PI) / 180);
  const x = Array.from({ length: level.cols }, (_, i) => (west + (i + shift) * across - place.longitude) * M_PER_DEG * cos);
  const z = Array.from({ length: level.rows }, (_, j) => (place.latitude - (north - (j + shift) * down)) * M_PER_DEG);
  const h = new Float32Array(level.rows * level.cols);
  const top = new Float32Array(level.rows * level.cols);
  for (let at = 0; at < h.length; at += 1) {
    const known = level.lo[at] !== null && STATUSES[level.status[at]] !== "open";
    h[at] = known ? level.lo[at] * metres : NaN;
    top[at] = known ? level.hi[at] * metres : NaN;
  }
  return { cols: level.cols, rows: level.rows, stride: 1, x, z, h, top, width: Math.abs(across) * M_PER_DEG * cos, depth: Math.abs(down) * M_PER_DEG };
}
