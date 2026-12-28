/**
 * The catalogue: every source of readings the exchange knows, as a dataset record.
 *
 * # ⭐ A source is a record, not a wire
 *
 * A reason needs a quantity at a place over a window: greenness, rain, a burn date, a
 * sighting. Nothing here says *"greenness comes from this provider"*. A source is described
 * the way `geodcat-ap-plus-consumer` describes a dataset (a GeoDCAT-AP record: where it
 * covers, when, what it carries, where it is read and under what licence), and which
 * source fills a slot is **decided at run time** by the weather extension's `covering` tool
 * over these records (`lib/reason/assemble.js`). Adding a source is adding a record.
 *
 * # What the exchange adds to the record
 *
 * - `reader`: how the readings are fetched here (`lib/api/sources.js`), or `null`. ⚠️ A
 *   dataset that covers a claim and has no reader fills nothing; the slot says a reader is
 *   what it needs. Two of those below are in that state on purpose: they are registered
 *   so a reason about animals finds them, and reading them is not built.
 * - `period_days`: how long one reading stands for. A 16-day composite is not known until
 *   its sixteen days are over, and a check of a forecast must not read it earlier. `null`
 *   for a dataset that is one survey and not a series.
 * - `carries`: per variable, the unit and what a reading is.
 *
 * ⚠️ `temporal.end: null` means *still being added to*. `covering` needs both ends, so
 * `catalogueRows` closes an open record at the day asked for.
 *
 * Checked on 2026-12-28 by fetching from each service for 25.0197° S, 31.4969° E (Skukuza):
 * the counts and dates in `note` are what came back that day.
 */

export const WORLD = Object.freeze({ west: -180, south: -90, east: 180, north: 90 });

export const DATASETS = Object.freeze([
  {
    id: "mod13q1",
    title: "MODIS/Terra vegetation indices, 16-day, 250 m (MOD13Q1)",
    publisher: "NASA LP DAAC; served by the ORNL DAAC subsetting service",
    landing: "https://modis.ornl.gov/data/modis_webservice.html",
    access_url: "https://modis.ornl.gov/rst/api/v1/MOD13Q1/subset",
    format: "application/json",
    spatial: WORLD,
    temporal: { start: "2000-02-18", end: null },
    resolution_m: 231.7,
    period_days: 16,
    cadence: "one composite every 16 days",
    rights: "NASA Earth science data: no restriction on reuse; cite the product.",
    license: null,
    reader: "ornl-modis",
    provides: ["normalized_difference_vegetation_index"],
    carries: {
      normalized_difference_vegetation_index: {
        unit: "1",
        doc: "greenness of the cell the place falls in: the best view within a 16-day period, dated by the period's first day",
      },
    },
    note: "616 composites, 18 Feb 2000 to 17 Nov 2026, for the cell at Skukuza. A composite flagged as cloud, snow or fill is not used.",
  },
  {
    id: "mcd64a1",
    title: "MODIS/Terra+Aqua burned area, monthly, 500 m (MCD64A1)",
    publisher: "NASA LP DAAC; served by the ORNL DAAC subsetting service",
    landing: "https://modis.ornl.gov/data/modis_webservice.html",
    access_url: "https://modis.ornl.gov/rst/api/v1/MCD64A1/subset",
    format: "application/json",
    spatial: WORLD,
    temporal: { start: "2000-11-01", end: null },
    resolution_m: 463.3,
    period_days: 31,
    cadence: "one layer a month",
    rights: "NASA Earth science data: no restriction on reuse; cite the product.",
    license: null,
    reader: "ornl-modis",
    provides: ["burn_date"],
    carries: {
      burn_date: { unit: "date", doc: "the day the cell the place falls in was mapped as burnt, in a month; none when the month has no burn" },
    },
    note: "312 monthly layers, Nov 2000 to Oct 2026, for the cell at Skukuza.",
  },
  {
    id: "open-meteo-archive",
    title: "Open-Meteo historical weather (reanalysis)",
    publisher: "Open-Meteo",
    landing: "https://open-meteo.com/en/docs/historical-weather-api",
    access_url: "https://archive-api.open-meteo.com/v1/archive",
    format: "application/json",
    spatial: WORLD,
    temporal: { start: "1940-01-01", end: null },
    resolution_m: null,
    period_days: 1,
    cadence: "daily, a few days behind today",
    rights: "Attribution: weather data by Open-Meteo.com.",
    license: "https://creativecommons.org/licenses/by/4.0/",
    reader: "open-meteo-archive",
    provides: ["precipitation_amount"],
    carries: {
      precipitation_amount: {
        unit: "mm",
        doc: "rain of one day on the provider's grid cell. It is a reanalysis: modelled from observations, not a gauge at the place",
      },
    },
    note: "Answered for a cell centred 24.9912° S, 31.4855° E at 361 m; daily values back to 1950 were read.",
  },
  {
    id: "gbif-occurrences",
    title: "GBIF occurrence records",
    publisher: "Global Biodiversity Information Facility",
    landing: "https://www.gbif.org/occurrence/search",
    access_url: "https://api.gbif.org/v1/occurrence/search",
    format: "application/json",
    spatial: WORLD,
    temporal: { start: "1900-01-01", end: null },
    resolution_m: null,
    period_days: 1,
    cadence: "added to continuously",
    rights: "Per record: CC BY 4.0, CC BY-NC 4.0 or CC0.",
    license: null,
    reader: null,
    provides: ["occurrence"],
    carries: { occurrence: { unit: "record", doc: "a named organism recorded at a place and time. A count of records counts observers as much as organisms" } },
    note: "676,368 records in a 33 × 40 km box around Skukuza: 664,689 animals (two bird atlases give about 510,000), 9,540 plants, 10,820 mammals.",
  },
  {
    id: "snapshot-safari-kruger",
    title: "Snapshot Kruger camera traps, season 1 (LILA BC)",
    publisher: "Snapshot Safari; hosted by LILA BC",
    landing: "https://lila.science/datasets/snapshot-kruger",
    access_url: "https://storage.googleapis.com/public-datasets-lila/snapshot-safari/KRU/KRU_S1.csv.zip",
    format: "text/csv",
    // ⚠️ The park's box, not the cameras': the release gives location ids and no coordinates.
    spatial: { west: 30.89, south: -25.53, east: 32.03, north: -22.33 },
    // ⚠️ The page states neither date. 2018 is when the grid was set up, 29 Dec 2019 when the
    // release was posted.
    temporal: { start: "2018-01-01", end: "2019-12-29" },
    resolution_m: null,
    period_days: 1,
    cadence: "one release",
    rights: "Community Data License Agreement, permissive.",
    license: "https://cdla.io/permissive-1-0/",
    reader: null,
    provides: ["occurrence"],
    carries: { occurrence: { unit: "image", doc: "a camera-trap image labelled with what is in it" } },
    note: "10,072 images in 4,747 sequences, 46 categories: impala 1,379, elephant 470, buffalo 252; 6,532 are empty.",
  },
  {
    id: "copernicus-glo30",
    title: "Copernicus elevation model GLO-30, public release 2021",
    publisher: "European Union and ESA; produced by Airbus Defence and Space; hosted on Amazon S3 by Sinergise",
    landing: "https://registry.opendata.aws/copernicus-dem/",
    access_url: "https://copernicus-dem-30m.s3.amazonaws.com/",
    format: "image/tiff",
    // ⚠️ The world's box. A file exists only for a degree that holds land.
    spatial: WORLD,
    // ⚠️ Years, not days: the terrain extension's manifest of datasets says the radar was
    // flown from 2011 to 2015, and the ends written here are the ends of those years.
    temporal: { start: "2011-01-01", end: "2015-12-31" },
    resolution_m: 30,
    period_days: null,
    cadence: "one survey; not repeated",
    rights: "Licence for Copernicus DEM instance COP-DEM-GLO-30-F Global 30m Full, Free & Open.",
    license: null,
    // The wording the licence requires beside anything published from the model.
    notice:
      "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved",
    reader: "terrain-engine",
    provides: ["surface_height"],
    carries: {
      surface_height: {
        unit: "dm",
        doc: "height of the top surface in each cell of one arc second: the ground, or what stands on it (canopy, roofs). An interval of whole decimetres, the stated height give or take the product's band",
      },
    },
    note: "Tile S26_00_E031_00, fetched 28 Dec 2026. Around Skukuza the terrain extension read 16,384 cells, all measured by the radar and none filled in, between 310 m and 374 m.",
  },
]);

export const dataset = (id) => DATASETS.find((d) => d.id === id) ?? null;

/** The notice a licence requires beside anything drawn from a dataset, or `null`. */
export const noticeOf = (id) => dataset(id)?.notice ?? null;

const stamp = (date) => `${date}T00:00:00Z`;

/**
 * The catalogue as `covering` reads it: a box, a window and the variables, per dataset.
 * `asOf` (YYYY-MM-DD) closes a record that is still being added to.
 */
export function catalogueRows(asOf, datasets = DATASETS) {
  return datasets.map((d) => ({
    dataset: d.id,
    west: d.spatial.west,
    south: d.spatial.south,
    east: d.spatial.east,
    north: d.spatial.north,
    start: stamp(d.temporal.start),
    end: stamp(d.temporal.end ?? asOf),
    variables: [...d.provides],
  }));
}

const box = (s) => `POLYGON((${s.west} ${s.south}, ${s.east} ${s.south}, ${s.east} ${s.north}, ${s.west} ${s.north}, ${s.west} ${s.south}))`;
const lit = (text) => `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/**
 * The catalogue as Turtle, in the vocabulary `geodcat-ap-plus-consumer`'s catalogue reader
 * reads (`dct:spatial` with `dcat:bbox`, `dct:temporal` with `dcat:startDate` and `endDate`,
 * `dcat:distribution` with `dcat:accessURL`, `dct:license`).
 *
 * ⚠️ A record still being added to is written with no `dcat:endDate`. That reader needs both
 * ends, so it would not read such a record; the open end is stated here because closing it
 * with today's date would be a false statement tomorrow.
 */
export function catalogueTurtle(datasets = DATASETS) {
  const out = [
    "@prefix dcat: <http://www.w3.org/ns/dcat#> .",
    "@prefix dct: <http://purl.org/dc/terms/> .",
    "@prefix foaf: <http://xmlns.com/foaf/0.1/> .",
    "@prefix gsp: <http://www.opengis.net/ont/geosparql#> .",
    "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .",
    "",
  ];
  for (const d of datasets) {
    const lines = [
      `<urn:x-olduvai:dataset/${d.id}> a dcat:Dataset ;`,
      `  dct:identifier ${lit(d.id)} ;`,
      `  dct:title ${lit(d.title)} ;`,
      `  dct:description ${lit(d.note)} ;`,
      `  dct:publisher [ a foaf:Agent ; foaf:name ${lit(d.publisher)} ] ;`,
      `  dcat:landingPage <${d.landing}> ;`,
      `  dct:spatial [ a dct:Location ; dcat:bbox ${lit(box(d.spatial))}^^gsp:wktLiteral ] ;`,
      `  dct:temporal [ a dct:PeriodOfTime ; dcat:startDate "${d.temporal.start}"^^xsd:date${d.temporal.end ? ` ; dcat:endDate "${d.temporal.end}"^^xsd:date` : ""} ] ;`,
      ...d.provides.map((v) => `  dcat:keyword ${lit(v)} ;`),
      d.resolution_m != null ? `  dcat:spatialResolutionInMeters ${d.resolution_m} ;` : null,
      d.period_days != null ? `  dcat:temporalResolution "P${d.period_days}D"^^xsd:duration ;` : null,
      d.license ? `  dct:license <${d.license}> ;` : null,
      `  dct:rights ${lit(d.rights)} ;`,
      `  dcat:distribution [ a dcat:Distribution ; dcat:accessURL <${d.access_url}> ; dcat:mediaType ${lit(d.format)} ] .`,
      "",
    ];
    out.push(...lines.filter((l) => l !== null));
  }
  return out.join("\n");
}
