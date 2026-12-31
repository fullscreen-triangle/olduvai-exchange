# 64. Sections of charts, a chart library, and satellites with ground objects on one globe

**Status:** built and live. The numbers in §6 are from the staging copy on 31 December 2026.

## 1. What was wrong with note 63's page

Note 63 put the whole catalogue of 250 scientific views on one page and drew every template
with the same few of spectacular's views: a scatter, a histogram, bars, a strip. The owner's
words on seeing it:

- "the scientific views only switch through 4 charts .. the list had more than 48 chart types
  and you used none of them".
- "I was expecting you to have added more sections, and more charts".
- "implement all the remaining sections, like weather, ground, flora and fauna, changes and
  more sections to the satellites".
- "you never implemented the cesiumjs czml tools that showed satellites and ground objects
  with combined gps".

Three things followed.

- A box plot has to be a box plot, and a wind rose a rose. Note 63 refused 13 templates "for
  want of a mark" and drew the rest as scatters. It had misread "250 templates are not 250
  renderers": the kinds of chart are a few dozen, and they have to exist.
- The views belong in the sections of the rail (Weather, Ground, Flora and fauna, Change,
  Sky), many to a page, and not behind a selector that shows one at a time.
- The scene of note 60 in CZML (Cesium's format for things that move in time) sat behind a
  button at the foot of the Predictions page. It held no ground object, and it was never seen.

## 2. The chart library

Charts are drawn by the exchange as plain SVG, in `web/src/components/charts/`. The
arithmetic under them is in `web/src/lib/charts/`:

- scales and ticks, quartiles, and a smoothed density;
- lines of equal value, by marching squares;
- a tree from rows, a clustering, and a squarified treemap;
- the parts of overlapping sets, and flows between stages;
- a Morlet wavelet transform, and a triangle of three shares.

No dependency was added. spectacular is kept for what only it does here: 3D scatters and
graphs of edges.

| File | Charts |
|---|---|
| `cartesian.js` | lines, bands, areas, steps, stems, points with reference lines (one component, in layers); grouped and stacked bars; bands by category; lanes of time |
| `distribution.js` | box plots, violins, smoothed densities, ridges |
| `matrix.js` | heat maps, a calendar of days, a raster of cells with contour lines, arrows over a grid |
| `polar.js` | a sky plot, a quantity by bearing, a rose, a hodograph |
| `thermo.js` | a skew-T log-P diagram and a tephigram |
| `structure.js` | parallel coordinates, a matrix of scatters, a tree, a dendrogram, a treemap, an UpSet plot, a Venn diagram, an alluvial diagram, a ternary plot |

Charts of one table share a selection (`base.js`: `Linked`, `useLink`). A click on a mark
selects the rows behind it. So does a drag across a line chart, or along an axis of parallel
coordinates. The other charts of the table dim the rest, and the selection opens below as
records, through note 63's inspector. Picking changes what is lit and no number that is
printed.

## 3. The sections

Ten pages, each a section of the rail, each with all its charts on the page at once.

| Family | Page | What it draws |
|---|---|---|
| Weather | Climate | temperature and rain since 1991: series with bands, years laid over one another, box plots, violins and ridges by month, heat maps, a calendar, parallel coordinates, a matrix of scatters, a spectrum, a scalogram |
| Weather | Atmosphere | a column of air on a skew-T and a tephigram, a hodograph, profiles, time–height sections, the column's figures as bands, a wind rose, radiation, the shape of the day |
| Ground | Relief | heights with contour lines, shaded relief, slope as a band, a rose of facing, arrows down the fall, profiles through the place, the horizon round the compass, a variogram |
| Ground | Soil | two soil products' bands layer by layer, cells across the ground, a triangle of texture, depth–time sections, the year's wave in each layer, a phase portrait |
| Flora and fauna | Vegetation | the record of greenness, the year's shape over a band, years clustered, years passing between thirds, sets of rain years, the rain before, two satellites against each other, burns, the newest pictures |
| Flora and fauna | Plants and animals | records reported to the Global Biodiversity Information Facility (GBIF): by class, as a treemap and a tree of taxonomy, by season, by how they were made |
| Change | Change in charts | what the change test certified between two captures: by block size, as maps, by band, block by block |
| Change | Checks | past forecasts held to what was read, the misses, and what each answer rests on |
| Sky | Passes | the sky from the place with the ground's horizon, passes as a timeline, ground tracks, distance and its rate, orbit repeats, the sun at each capture |
| Sky | Orbits and ground | §5 |

Every chart names the catalogue's templates it draws. `web/scripts/drawn-index.mjs` reads
those from the pages and writes `web/src/lib/science/drawn.js`; a test fails when that file is
out of date. The catalogue page uses it: each template lists the section and chart that draws
it, and a template is refused only while nothing draws it.

## 4. New readings

- **A column of air** (`lib/science/sounding.js`): a weather model's temperature, humidity
  and wind at pressure levels, from Open-Meteo, read in the browser. It is not a balloon.
  The weather engine's sounding tools are asked of it: water in the column, freezing level,
  convective energy, lifted index, each a band or the engine's refusal.
- **Hours at the surface** (`lib/science/surface.js`): the same provider's hourly values with
  wind direction and the sun's radiation, 92 days back and 7 ahead. Not a station.
- **Records of organisms** (`lib/api/gbif.js`): occurrence records of the Global Biodiversity
  Information Facility (GBIF) in a box of 0.1° either way from the place. Counts for
  the whole box come from GBIF. Single records are a sample: the first 300 for each of the
  ten largest classes. GBIF is added to the privacy notice's list of services; the corners of
  the box are sent, and nothing else.

A count of records counts observers as much as organisms: 81% of the box's records are birds,
and two datasets of bird sightings hold 74% of it. The page says so wherever a count is drawn.

## 5. Satellites and ground objects on one globe

`/dashboard/orbits` plays one CZML scene in a Cesium globe (`components/time/OrbitScene.js`,
`lib/czml/ground.js`): the five satellites on their orbits, the place, the ground window, the
regions a participant drew, and one object that moves on the ground. A line joins a satellite
to the object while the satellite is above the object's own level horizon.

The ground object is one of three, and the page says which:

- the edge of the ground window at 40 km/h, **stated by the page**, not recorded;
- a line drawn on the Regions page, moved along at 40 km/h;
- a file in the GPS Exchange Format (GPX), the participant's own recording, read in the
  browser and not uploaded.

Three things are taken from the two Cesium examples the owner pasted:

- the document arrives in parts, each handed to the globe shortly before the clock reaches
  it, with a list of which parts are loaded;
- the camera can follow the object or a satellite;
- a property carried in the CZML is read on every tick and printed: how many satellites are
  above the object's horizon, and the nearest one's distance.

Not in it: GPS satellites. Their orbits are beyond the near-earth model the engine implements,
and it refuses them.

## 6. What was checked

- The web application: 989 tests pass. ESLint passes on the whole of `web/src`.
- The charts were first rendered outside the app, over the real Skukuza readings, and looked
  at before any page was built on them.
- On the staging copy, in Chrome, signed in, at 1360 px and at 390 px:
  - each of nine section pages drew every panel, with no failing request, no page error and
    no sideways overflow. Panels: Relief 19, Soil 18, Climate 18, Atmosphere 23, Vegetation
    32, Plants and animals 12, Passes 22, Checks 17, Change in charts 14;
  - on Climate, clicking a box of the box plot selected 1,116 of 13,149 days and summed them
    up below;
  - Orbits and ground reached its ready state with two canvases and a part loaded. A picture
    of it shows the globe, two satellites with their orbits and the object at Skukuza.
- The catalogue: 139 of 250 templates are drawn, 130 of them on section pages as 161 charts
  of 59 kinds. 3 are on another page. 108 are not drawn: 45 for no reading, 33 for no
  recording, 25 for no model, 5 not applicable. None is refused for want of a mark.
- On the live site every new page answers; it was not opened signed in.

Not checked:

- the globe's follow buttons and speeds, a GPX file, and a drawn line;
- dragging to select on a line chart and on parallel coordinates (only clicking was driven);
- a real phone or a touch screen;
- the saturated adiabats of the two diagrams above 500 hPa.

## 7. What is open

- **The catalogue page still draws its own figures** with spectacular for 106 templates. It is
  now the index; the sections are where the charts are.
- **108 templates wait** for a reading (radar, a flux tower, a river gauge), a recording, or a
  model the exchange does not run.
- **Plants and animals is a sample**, and leans to recent records. Animals as a reason (what
  will be seen, when) is not built.
- **The first read of a table is slow** where a source is asked a year at a time.
- **GPS satellites** need a propagator for orbits of half a day.
