import { fail, methodNotAllowed, notImplemented } from "@/lib/api/upstream";
import { requireAccount } from "@/lib/api/session";
import { ENGINE_BUILD, readTerrain } from "@/lib/api/gdt";
import { readOccurrences } from "@/lib/api/gbif";
import { FIRST_DAY, MAX_DAYS, readCaptures } from "@/lib/api/sentinel2";
import { readSoilCells, readSoilColumn } from "@/lib/api/soil";
import { MODIS, readArchive, readModisYear, readSoilArchive } from "@/lib/api/sources";
import { parsePlaceParam } from "@/lib/profile/store";
import { dataset as datasetOf } from "@/lib/registry/catalogue";

/**
 * The readings of one catalogued dataset for a declared place.
 *
 *   GET /api/sources/mod13q1?at=lat,lon&year=2016
 *   GET /api/sources/mcd64a1?at=lat,lon&year=2016
 *   GET /api/sources/open-meteo-archive?at=lat,lon&from=2000-01-01&to=2026-12-20
 *   GET /api/sources/copernicus-glo30?at=lat,lon
 *   GET /api/sources/sentinel-2-l2a?at=lat,lon&from=2026-10-01&to=2026-12-29
 *   GET /api/sources/isdasoil?at=lat,lon
 *   GET /api/sources/soilgrids?at=lat,lon
 *   GET /api/sources/gbif-occurrences?at=lat,lon
 *
 * The first three give rows of readings. The fourth gives a terrain record: the elevation model
 * is read by the terrain extension, started as a program (`lib/api/gdt.js`), and what comes
 * back is its answer for a window of cells around the place. The fifth gives satellite
 * captures of that same window, each summed into the terrain's cells (`lib/api/sentinel2.js`).
 * The last gives what was recorded living in a box around the place: counts of every record
 * and a sample of the records (`lib/api/gbif.js`).
 *
 * A dataset is asked for by its id in `lib/registry/catalogue.js`. One with no reader is
 * refused by name: it is registered, and reading it is not built.
 *
 * ⚠️ `source: "asserted"` on every answer. These are a provider's readings for a declared
 * place. They enter no observation log and carry no evidential weight in the exchange's
 * record; a reason reports what follows from them and says where they came from.
 *
 * ⚠️ A signed-in account is required, as for the feeds: the request spends the server's
 * standing with a public service.
 */
export default async function handler(req, res) {
  if (methodNotAllowed(req, res, "GET")) return;
  const id = String(req.query.dataset ?? "");
  const record = datasetOf(id);
  if (!record) return fail(res, 404, "unknown_dataset", `No dataset "${id}" is in the catalogue.`);
  if (!(await requireAccount(req, res))) return;

  const declaration = {
    feed: id,
    label: record.title,
    source: "asserted",
    units: Object.fromEntries(Object.entries(record.carries).map(([k, v]) => [k, v.unit])),
    note: record.note,
    readings: [],
  };
  if (!record.reader) {
    return notImplemented(res, {
      blockedBy: "no-reader",
      note: `${record.title} is in the catalogue and has no reader: nothing here fetches its readings yet.`,
      declaration,
    });
  }
  const place = parsePlaceParam(String(req.query.at ?? ""));
  if (!place) return fail(res, 422, "bad_place", '`at` must be a latitude and a longitude ("lat,lon").');

  if (record.reader === "terrain-engine") return terrain(res, { id, record, place, declaration });
  if (record.reader === "s2-cells") return captures(req, res, { id, record, place, declaration });
  if (record.reader === "soil-cells" || record.reader === "soil-column") return soil(res, { id, record, place, declaration });
  if (record.reader === "gbif-occurrences") return occurrences(res, { id, record, place, declaration });

  let got;
  let asked;
  if (record.reader === "ornl-modis") {
    const year = Number(req.query.year);
    const thisYear = new Date().getUTCFullYear();
    if (!Number.isInteger(year) || year < MODIS[id].first_year || year > thisYear) {
      return fail(res, 422, "bad_year", `\`year\` must be a year from ${MODIS[id].first_year} to ${thisYear}.`);
    }
    asked = { year };
    got = await readModisYear(id, { ...place, year });
  } else {
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const from = String(req.query.from ?? "");
    const to = String(req.query.to ?? "");
    if (!day.test(from) || !day.test(to) || from > to || from < record.temporal.start) {
      return fail(res, 422, "bad_window", `\`from\` and \`to\` must be dates (YYYY-MM-DD), in order, from ${record.temporal.start} on.`);
    }
    asked = { from, to };
    got = record.reader === "open-meteo-soil" ? await readSoilArchive({ ...place, from, to }) : await readArchive({ ...place, from, to });
  }

  if (!got.ok) {
    return notImplemented(res, {
      blockedBy: "upstream-unreachable",
      upstream: got.reason,
      note: `${record.publisher} did not answer (${got.reason}). Nothing is known to be wrong with the readings; they could not be fetched.`,
      declaration,
    });
  }
  const variable = record.provides[0];
  return res.status(200).json({
    ok: true,
    data: {
      dataset: id,
      variable,
      unit: record.carries[variable].unit,
      period_days: record.period_days,
      at: place,
      asked,
      cell: got.cell,
      rows: got.rows,
      dropped: got.dropped,
      kept: got.kept,
      declaration: { ...declaration, centre: { ...place, declared: true, sigma_m: null } },
    },
  });
}

/** Soil at a place: the 30 m maps summed into the terrain's cells, or the column to 2 m. */
async function soil(res, { id, record, place, declaration }) {
  const cells = record.reader === "soil-cells";
  const got = cells ? await readSoilCells(place) : await readSoilColumn(place);
  if (!got.ok) {
    return notImplemented(res, {
      blockedBy: TERRAIN_GATE[got.blockedBy] ?? "upstream-unreachable",
      upstream: got.reason,
      note: `${record.publisher} could not be read (${got.reason}).`,
      declaration,
    });
  }
  const variable = record.provides[0];
  const { ok, ...rest } = got;
  return res.status(200).json({
    ok: true,
    data: {
      dataset: id,
      variable,
      unit: record.carries[variable].unit,
      at: place,
      ...rest,
      // ⭐ Said with the readings, not only in the catalogue: these are a model's predictions.
      basis: "computed",
      declaration: { ...declaration, centre: { ...place, declared: true, sigma_m: null } },
    },
  });
}

/**
 * What was recorded living in a box around a place: counts of every record GBIF holds for the
 * box, and a sample of the records. It takes no year and no dates: the counts by year are of
 * the whole record.
 */
async function occurrences(res, { id, record, place, declaration }) {
  const got = await readOccurrences(place);
  if (!got.ok) {
    return notImplemented(res, {
      blockedBy: "upstream-unreachable",
      upstream: got.reason,
      note: `${record.publisher} did not answer (${got.reason}). Nothing is known to be wrong with the records; they could not be fetched.`,
      declaration,
    });
  }
  const variable = record.provides[0];
  const { ok, ...rest } = got;
  return res.status(200).json({
    ok: true,
    data: {
      dataset: id,
      variable,
      unit: record.carries[variable].unit,
      at: place,
      ...rest,
      declaration: {
        ...declaration,
        // The count is of every record in the box; the records sent are the sample.
        readings: [`${got.total} records counted in the box`, `${got.records.length} of them read`],
        readings_count: got.total,
        centre: { ...place, declared: true, sigma_m: null },
      },
    },
  });
}

/** The captures of a place over a stretch of days, summed into the terrain's cells. */
async function captures(req, res, { id, record, place, declaration }) {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const from = String(req.query.from ?? "");
  const to = String(req.query.to ?? "");
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;
  if (!day.test(from) || !day.test(to) || !(days >= 0) || days >= MAX_DAYS || from < FIRST_DAY) {
    return fail(res, 422, "bad_window", `\`from\` and \`to\` must be dates (YYYY-MM-DD), in order, at most ${MAX_DAYS} days apart, from ${FIRST_DAY} on.`);
  }
  const got = await readCaptures(place, from, to);
  if (!got.ok) {
    return notImplemented(res, {
      blockedBy: TERRAIN_GATE[got.blockedBy] ?? "upstream-unreachable",
      upstream: got.reason,
      note: got.blockedBy === "upstream-unreachable" ? `The catalogue of captures did not answer (${got.reason}). Nothing is known to be wrong with the captures; they could not be listed.` : got.reason,
      declaration,
    });
  }
  const variable = record.provides[0];
  return res.status(200).json({
    ok: true,
    data: {
      dataset: id,
      variable,
      unit: record.carries[variable].unit,
      period_days: record.period_days,
      at: place,
      asked: { from, to },
      grid: got.grid,
      tile: got.tile,
      captures: got.captures,
      failed: got.failed,
      kept: got.kept,
      notice: record.notice ?? null,
      declaration: { ...declaration, readings_count: got.captures.length, centre: { ...place, declared: true, sigma_m: null } },
    },
  });
}

const TERRAIN_GATE = {
  "engine-not-installed": "terrain-engine",
  "no-tile": "terrain-no-tile",
  "engine-refused": "terrain-refused",
  "upstream-unreachable": "upstream-unreachable",
};

/** The terrain record of a place, or the reason there is none. */
async function terrain(res, { id, record, place, declaration }) {
  const got = await readTerrain(place);
  if (!got.ok) {
    return notImplemented(res, {
      blockedBy: TERRAIN_GATE[got.blockedBy] ?? "terrain-refused",
      upstream: got.reason,
      note:
        got.blockedBy === "upstream-unreachable"
          ? `The bucket of the elevation model did not answer (${got.reason}). Nothing is known to be wrong with the heights; the file could not be fetched.`
          : got.reason,
      declaration,
    });
  }
  const variable = record.provides[0];
  const level = got.terrain.scene.surface.levels[0];
  return res.status(200).json({
    ok: true,
    data: {
      dataset: id,
      variable,
      unit: record.carries[variable].unit,
      at: place,
      asked: { rows: level.rows, cols: level.cols },
      terrain: got.terrain,
      script: got.script,
      tile: got.tile,
      engine: { ...got.engine, build: ENGINE_BUILD },
      notice: record.notice ?? null,
      read_at: got.read_at,
      kept: got.kept,
      declaration: {
        ...declaration,
        readings: got.terrain.readings.map((r) => `${r.cells} cells by ${r.method}`),
        readings_count: got.terrain.record.readings,
        centre: { ...place, declared: true, sigma_m: null },
      },
    },
  });
}
