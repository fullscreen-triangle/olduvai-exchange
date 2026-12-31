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
 *   what it needs. One of those below (the camera traps) is in that state on purpose: it is
 *   registered so a reason about animals finds it, and reading it is not built.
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
    id: "myd13q1",
    title: "MODIS/Aqua vegetation indices, 16-day, 250 m (MYD13Q1)",
    publisher: "NASA LP DAAC; served by the ORNL DAAC subsetting service",
    landing: "https://modis.ornl.gov/data/modis_webservice.html",
    access_url: "https://modis.ornl.gov/rst/api/v1/MYD13Q1/subset",
    format: "application/json",
    spatial: WORLD,
    temporal: { start: "2002-07-04", end: null },
    resolution_m: 231.7,
    period_days: 16,
    cadence: "one composite every 16 days, eight days after Terra's",
    rights: "NASA Earth science data: no restriction on reuse; cite the product.",
    license: null,
    reader: "ornl-modis",
    provides: ["normalized_difference_vegetation_index"],
    carries: {
      normalized_difference_vegetation_index: {
        unit: "1",
        doc: "greenness of the cell the place falls in, from the afternoon satellite: the best view within a 16-day period that starts eight days after Terra's, with the day it was taken",
      },
    },
    note: "562 composites, 4 Jul 2002 to 25 Nov 2026, for the cell at Skukuza. With Terra's it gives a reading every eight days.",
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
    id: "mod11a2",
    title: "MODIS/Terra land surface temperature, 8-day, 1 km (MOD11A2)",
    publisher: "NASA LP DAAC; served by the ORNL DAAC subsetting service",
    landing: "https://modis.ornl.gov/data/modis_webservice.html",
    access_url: "https://modis.ornl.gov/rst/api/v1/MOD11A2/subset",
    format: "application/json",
    spatial: WORLD,
    temporal: { start: "2000-02-18", end: null },
    resolution_m: 926.6,
    period_days: 8,
    cadence: "one period every 8 days: a morning and an evening pass",
    rights: "NASA Earth science data: no restriction on reuse; cite the product.",
    license: null,
    reader: "ornl-modis",
    provides: ["surface_temperature"],
    carries: {
      surface_temperature: {
        unit: "K",
        doc: "temperature of the surface of the cell the place falls in, as the satellite passed: the mean of the clear day views and of the clear night views of an 8-day period, each with the local solar hour of the views",
      },
    },
    note: "1,229 periods, 18 Feb 2000 to 25 Nov 2026, for the cell at Skukuza. Terra's day pass was near 10:30 in its first years and near 09:00 in 2026; each reading carries its own hour.",
  },
  {
    id: "myd11a2",
    title: "MODIS/Aqua land surface temperature, 8-day, 1 km (MYD11A2)",
    publisher: "NASA LP DAAC; served by the ORNL DAAC subsetting service",
    landing: "https://modis.ornl.gov/data/modis_webservice.html",
    access_url: "https://modis.ornl.gov/rst/api/v1/MYD11A2/subset",
    format: "application/json",
    spatial: WORLD,
    temporal: { start: "2002-07-04", end: null },
    resolution_m: 926.6,
    period_days: 8,
    cadence: "one period every 8 days: an afternoon pass and one after midnight",
    rights: "NASA Earth science data: no restriction on reuse; cite the product.",
    license: null,
    reader: "ornl-modis",
    provides: ["surface_temperature"],
    carries: {
      surface_temperature: {
        unit: "K",
        doc: "the same quantity from the afternoon satellite: with Terra's, up to four passes at four hours of the day in each 8-day period",
      },
    },
    note: "1,123 periods, 4 Jul 2002 to 11 Dec 2026, for the cell at Skukuza.",
  },
  {
    id: "sentinel-2-l2a",
    title: "Sentinel-2 surface reflectance, level 2A, 10 m (cloud-optimised GeoTIFF)",
    publisher: "European Union and ESA (Copernicus); indexed by Element 84 Earth Search; hosted on Amazon S3",
    landing: "https://registry.opendata.aws/sentinel-2-l2a-cogs/",
    access_url: "https://earth-search.aws.element84.com/v1/search",
    format: "image/tiff",
    spatial: WORLD,
    // ⚠️ The archive goes back to 2015. Read from 1 Feb 2022 only: on 25 Jan 2022 the zero
    // point of reflectance changed, and this reader does not join the two (lib/api/sentinel2.js).
    temporal: { start: "2022-02-01", end: null },
    resolution_m: 10,
    period_days: 1,
    cadence: "each of three satellites returns every 10 days, to the second",
    rights: "Copernicus Sentinel data: free, full and open access. Anything published from it says it contains modified Copernicus Sentinel data and the year.",
    license: null,
    notice: "contains modified Copernicus Sentinel data, 2022 to 2026",
    reader: "s2-cells",
    provides: ["normalized_difference_vegetation_index_by_cell"],
    carries: {
      normalized_difference_vegetation_index_by_cell: {
        unit: "1",
        doc: "greenness of each terrain cell at the instant of one capture: red and near-infrared reflectance of every 10 m pixel in the cell, taken together. A cell with any pixel that is not a clear view is not read",
      },
    },
    note: "382 captures of tile 36JUT, 1 Feb 2022 to 28 Dec 2026, at about 08:07:03 UTC each; 274 had at least one clear cell.",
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
    id: "open-meteo-soil",
    title: "Open-Meteo historical weather: soil temperature and water by depth (reanalysis)",
    publisher: "Open-Meteo",
    landing: "https://open-meteo.com/en/docs/historical-weather-api",
    access_url: "https://archive-api.open-meteo.com/v1/archive",
    format: "application/json",
    spatial: WORLD,
    temporal: { start: "1950-01-01", end: null },
    resolution_m: null,
    period_days: 1,
    cadence: "daily, a few days behind today",
    rights: "Attribution: weather data by Open-Meteo.com.",
    license: "https://creativecommons.org/licenses/by/4.0/",
    reader: "open-meteo-soil",
    provides: ["soil_temperature_by_layer"],
    carries: {
      soil_temperature_by_layer: {
        unit: "°C",
        doc: "the day's mean temperature and water content of the soil at four depths (0 to 7, 7 to 28, 28 to 100 and 100 to 255 cm) on the provider's grid cell. A weather model's soil, not a probe's: it is another computation to hold one against, and the only source here of how wet the ground is",
      },
    },
    note: "Answered for a cell centred 24.9912° S, 31.4855° E at 361 m. On 1 Jan 2025 it gave 29.8 °C at 0 to 7 cm and 29.0 °C at 28 to 100 cm.",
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
    reader: "gbif-occurrences",
    provides: ["occurrence"],
    carries: {
      occurrence: {
        unit: "record",
        doc: "a named organism recorded at a place and time: its kingdom, phylum, class, order, family, genus and species as far as it was named, the day, and the kind of record (seen by a person, a specimen, a material sample). Read for a box 0.1° either way from the place: counts of every record by year, month, kind, kingdom, class and dataset, and the first 300 records of each of the ten classes with the most. A count of records counts observers as much as organisms",
      },
    },
    note: "Read 31 Dec 2026: 356,061 records in the 22 × 20 km box around Skukuza, dated 1912 to 2026. 349,653 are animals, 4,400 plants, 1,951 bacteria, 18 fungi; 288,521 are birds, 47,638 insects, 5,502 mammals. 262,036 (74%) come from two datasets of bird sightings, eBird's observations and the Southern African Bird Atlas Project 2. 304,682 were seen by a person, 44,313 are material samples, 6,733 preserved specimens.",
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
  {
    id: "isdasoil",
    title: "iSDAsoil: soil properties of Africa at 30 m, two depths",
    publisher: "Innovative Solutions for Decision Agriculture (iSDA); hosted on Amazon S3",
    landing: "https://registry.opendata.aws/isdasoil/",
    access_url: "https://isdasoil.s3.amazonaws.com/soil_data/collection.json",
    format: "image/tiff",
    spatial: { west: -31.47, south: -34.9, east: 57.09, north: 37.65 },
    // ⚠️ The years of the samples and satellite views the maps were made from, as the
    // collection's own record gives them. The maps are one work, not a series.
    temporal: { start: "2001-01-01", end: "2017-01-01" },
    resolution_m: 30,
    period_days: null,
    cadence: "one set of maps; not repeated",
    rights: "Attribution: iSDAsoil (Hengl and others, Scientific Reports 11, 6130, 2021).",
    license: "https://creativecommons.org/licenses/by/4.0/",
    reader: "soil-cells",
    provides: ["soil_properties_by_cell"],
    carries: {
      soil_properties_by_cell: {
        unit: "per property",
        doc: "acidity, clay, sand, silt, stones, organic carbon, bulk density, exchange capacity, extractable phosphorus and potassium at 0 to 20 cm and 20 to 50 cm, and the depth to bedrock, summed into the terrain's cells. Predicted by a model from soil samples taken elsewhere, each with the map's own standard deviation; not measured in these cells",
      },
    },
    note: "Read 29 Dec 2026 for the 1,024 cells around Skukuza: a sandy clay loam (61% sand, 21% clay, 14% silt at the place), pH 6.4, 6.6 g/kg of organic carbon in the top 20 cm, bedrock at the map's limit of 200 cm. Its nitrogen map is not read: turned back by its own record's rule it gives more nitrogen than carbon.",
  },
  {
    id: "soilgrids",
    title: "SoilGrids 2.0: soil properties of the world at 250 m, six depths to 2 m",
    publisher: "ISRIC World Soil Information",
    landing: "https://www.isric.org/explore/soilgrids",
    access_url: "https://rest.isric.org/soilgrids/v2.0/properties/query",
    format: "application/json",
    spatial: WORLD,
    temporal: { start: "1905-01-01", end: "2016-12-31" },
    resolution_m: 250,
    period_days: null,
    cadence: "one set of maps; not repeated",
    rights: "Attribution: SoilGrids, ISRIC World Soil Information.",
    license: "https://creativecommons.org/licenses/by/4.0/",
    reader: "soil-column",
    provides: ["soil_profile"],
    carries: {
      soil_profile: {
        unit: "per property",
        doc: "acidity, clay, sand, silt, coarse fragments, organic carbon, nitrogen, bulk density and exchange capacity of the 250 m cell the place falls in, at six depths from the surface to 2 m. Predicted by a model from soil profiles described elsewhere, each with a 5% and a 95% quantile; not measured at the place",
      },
    },
    note: "Read 29 Dec 2026 for the cell at Skukuza: clay rises from 20% at the surface to 32% below 30 cm, organic carbon falls from 11.6 to 2.6 g/kg, nitrogen from 1.1 to 0.4 g/kg. The service took 30 to 40 seconds a request that day.",
  },
]);

export const dataset = (id) => DATASETS.find((d) => d.id === id) ?? null;

/** The notice a licence requires beside anything drawn from a dataset, or `null`. */
export const noticeOf = (id) => dataset(id)?.notice ?? null;

const stamp = (date) => `${date}T00:00:00Z`;

/**
 * The catalogue as `covering` reads it: a box, a window and the variables, per dataset.
 * `asOf` (YYYY-MM-DD) closes a record that is still being added to, and leaves out one that
 * had not begun by then.
 */
export function catalogueRows(asOf, datasets = DATASETS) {
  // ⚠️ A record that begins after the day asked for did not exist on that day. Closing it at
  // that day would give it an end before its start, and `covering` refuses a catalogue that
  // holds such a row, for every dataset in it. So it is left out: on that day it covered nothing.
  return datasets.filter((d) => d.temporal.end || d.temporal.start <= asOf).map((d) => ({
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
