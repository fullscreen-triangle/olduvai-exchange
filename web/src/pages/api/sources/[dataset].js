import { fail, methodNotAllowed, notImplemented } from "@/lib/api/upstream";
import { requireAccount } from "@/lib/api/session";
import { ENGINE_BUILD, readTerrain } from "@/lib/api/gdt";
import { MODIS, readArchive, readModisYear } from "@/lib/api/sources";
import { parsePlaceParam } from "@/lib/profile/store";
import { dataset as datasetOf } from "@/lib/registry/catalogue";

/**
 * The readings of one catalogued dataset for a declared place.
 *
 *   GET /api/sources/mod13q1?at=lat,lon&year=2016
 *   GET /api/sources/mcd64a1?at=lat,lon&year=2016
 *   GET /api/sources/open-meteo-archive?at=lat,lon&from=2000-01-01&to=2026-12-20
 *   GET /api/sources/copernicus-glo30?at=lat,lon
 *
 * The first three give rows of readings. The last gives a terrain record: the elevation model
 * is read by the terrain extension, started as a program (`lib/api/gdt.js`), and what comes
 * back is its answer for a window of cells around the place.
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
    got = await readArchive({ ...place, from, to });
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
