/**
 * The section pages: one per kind of ground truth the profile has readings of.
 *
 * A section sits under a family of the rail and draws that family's readings as many
 * charts of many kinds, all on the page at once. The catalogue page (`/dashboard/science`)
 * is the index: each of its 250 templates names the section and the chart that draws it.
 *
 * `family` is the key of a family in `lib/profile/items.js`.
 */
export const SECTIONS = Object.freeze([
  {
    id: "climate",
    href: "/dashboard/climate",
    label: "Climate",
    family: "weather",
    badge: "a weather archive",
    question: "What has the weather of this ground been, year on year, and what shape does its year have?",
    method:
      "Daily temperature, rain and reference evapotranspiration since 1991, from a weather archive (a model pulled toward observations) for the cell that holds the place. Drawn as series, as years laid over one another, as box plots, violins and ridges by month, as heat maps and calendars, and as the relations and cycles in the day's numbers.",
    blurb: "Temperature and rain since 1991: series, the year's shape, spreads by month, calendars, cycles",
  },
  {
    id: "atmosphere",
    href: "/dashboard/atmosphere",
    label: "Atmosphere",
    family: "weather",
    badge: "a weather model",
    question: "What is the air doing above this ground, level by level, and at its surface hour by hour?",
    method:
      "A weather model's column of air at pressure levels, on a skew-T log-P diagram and a tephigram, with its winds on a hodograph and its three days as time–height sections. The weather engine works out the column's water, freezing level, convective energy and lifted index as bands. At the surface: where the wind blows from, the sun's radiation, and the shape of the day.",
    blurb: "The column of air on a skew-T and a tephigram, winds aloft, the wind rose, radiation, the shape of the day",
  },
  {
    id: "relief",
    href: "/dashboard/relief",
    label: "Relief",
    family: "ground",
    badge: "the elevation model",
    question: "What is the shape of this ground: how high, how steep, facing which way, and what can be seen from it?",
    method:
      "16,384 cells of an elevation model, each height a band as the terrain extension reads it. Drawn as a raster with lines of equal height, as shaded relief, as slope bands, as a rose of the ways cells face, as arrows down the fall of the ground, as profiles through the place, as the horizon round the compass, and as how alike heights are by distance.",
    blurb: "Heights with contour lines, shading, slope as a band, facing, profiles, the horizon",
  },
  {
    id: "soil",
    href: "/dashboard/soil",
    label: "Soil",
    family: "ground",
    badge: "two soil products, one reanalysis",
    question: "What is the soil here made of, layer by layer, and how does it warm, wet and dry?",
    method:
      "Two soil products' bands for each property and layer, side by side; iSDAsoil's cells across the ground as rasters and as a triangle of texture; and a weather archive's soil in four layers as depth–time sections, the year's wave in each layer, and the wetting and drying of the top layer. None of it was measured at the place.",
    blurb: "Properties down the profile, texture, cells across the ground, depth–time sections, wetting and drying",
  },
  {
    id: "vegetation",
    href: "/dashboard/vegetation",
    label: "Vegetation",
    family: "life",
    badge: "greenness from orbit",
    question: "How green has this ground been, how does its year run, and which years ran alike?",
    method:
      "Greenness (NDVI) every 16 days since 2000 from two satellites, and Sentinel-2 captures cell by cell. Drawn as the record, the year's shape over a band of the usual, each reading's departure, years clustered by their curves, years passing between thirds from season to season, sets of rain years, the rain before, the two satellites against each other, burns and what followed, and the newest pictures.",
    blurb: "The record, the year's shape, years compared, the rain before, burns, the newest pictures",
  },
  {
    id: "wildlife",
    href: "/dashboard/wildlife",
    label: "Plants and animals",
    family: "life",
    badge: "records reported to GBIF",
    question: "What has been recorded living on and around this ground, and when?",
    method:
      "Records of organisms reported to GBIF in a box of about 20 km around the place: counts for the whole box by class, year, month and kind of record, and a sample of records drawn as a tree and a treemap of their taxonomy. A count of records counts observers as much as organisms, and the page says so wherever it matters.",
    blurb: "Records of organisms around the place: by class, as a tree of life, by season, by how they were made",
  },
  {
    id: "changed",
    href: "/dashboard/changed",
    label: "Change in charts",
    family: "change",
    badge: "the change test",
    question: "Between two satellite captures of this ground, what changed: at which sizes, in which bands, and by how much?",
    method:
      "The change test's answer for the newest clear capture and the clear one nearest a year before it, drawn as its numbers: blocks certified at each size from 10 m to 640 m, maps of them, the bands each changed in, and for the strongest blocks the interval the earlier capture allows beside what the later one read. The pictures of the two captures are on the Changes page.",
    blurb: "What the change test certified between two captures: by block size, by band, and block by block",
  },
  {
    id: "checks",
    href: "/dashboard/checks",
    label: "Checks",
    family: "change",
    badge: "the exchange's own answers",
    question: "Did the bands the exchange gave hold when the reading came, and what do its answers rest on?",
    method:
      "Every past forecast of greenness, made with only what was known that day, is held to the reading that then came: the bands and the readings, how often the bands held, and the misses set out by size, season and normality. Then each reason's answer is followed back, slot by slot, to the instruments under it.",
    blurb: "Past forecasts held to what was read, the misses, and what each answer rests on",
  },
  {
    id: "passes",
    href: "/dashboard/passes",
    label: "Passes",
    family: "sky",
    badge: "published elements",
    question: "Where are the satellites that read this ground, when are they above it, and how well do they keep their orbits?",
    method:
      "Five satellites' positions through today, computed from published orbital elements by the exchange's engine: the sky from the place with the ground's horizon, the passes as a timeline, the tracks over the Earth, distance and its rate of change, and for every Sentinel-2 capture how well it kept the orbit's repeat and where the sun stood.",
    blurb: "The sky from the place, passes, ground tracks, distance, orbit repeats, the sun at each capture",
  },
  {
    id: "orbits",
    href: "/dashboard/orbits",
    label: "Orbits and ground",
    family: "sky",
    badge: "one clock, one globe",
    question: "Where are the satellites that read this ground, and what on the ground can they see, on one clock?",
    method:
      "A globe playing one scene in time: the satellites on their orbits and objects on the ground, with a line between a satellite and a ground object while the satellite is above that object's horizon. The ground object follows a stated path, a line drawn on the Regions page, or a recording of yours.",
    blurb: "A globe with the satellites and a moving ground object on one clock, and the lines of sight between them",
  },
]);

export const section = (id) => SECTIONS.find((s) => s.id === id) ?? null;
