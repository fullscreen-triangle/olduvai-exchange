# 62 — Regions: ground a participant draws, and what the records say of it

A participant can now draw on a map: the boundary of a farm, a field, a pivot, a dam, a road.
Each shape is named, noted and tagged. The records the exchange already reads are then
projected onto it. This note records what was built, who does what, and what came back for two
regions drawn near Skukuza on 30 Dec 2026.

## 1. Who does what

| Part | Whose | Where |
|---|---|---|
| Shapes, labels, measuring on the ellipsoid, masks, laying one region over another, GeoJSON | helicopter (the regions package) | the regions package of the helicopter repository, vendored into `web/src/lib/regions/helicopter/` |
| Reading the records at points inside a region | the exchange's readers | `web/src/lib/regions/read.js`, `web/src/pages/api/regions/weather.js` |
| Taking the readings apart into cycles and putting them back together | the exchange's cycles (note 60) | `web/src/lib/regions/project.js` |
| The change test inside a region | kage's test, as ported in note 61 | `web/src/lib/change/compare.js` (`mask`) |
| The page | the exchange | `web/src/pages/dashboard/regions.js`, `web/src/components/regions/` |

The helicopter files are copied byte for byte. `web/src/lib/regions/build.js` records the
SHA-256 of each, and `regions.test.mjs` checks them. `commit` names the helicopter commit they
were copied from, `36dbaad` on its `reorganise-root` branch.

## 2. Drawing

| Tool | How |
|---|---|
| Select (V) | click a region; drag a white handle to move a vertex, drag a half-way handle to add one, right-click a vertex to remove it |
| Point (P) | one click |
| Line (L) | click each vertex; double-click, Enter, or a second click on the last vertex finishes |
| Polygon (G) | click each vertex; a click on the first vertex, a double-click or Enter closes it |
| Rectangle (R) | two opposite corners |
| Circle (C) | the centre, then a point on the edge; edited by a centre handle and an edge handle |

Backspace takes back a vertex while drawing, Escape stops, Delete removes the selected region,
and Ctrl+Z undoes up to 50 changes. What is being drawn is measured as it is drawn. A region
just drawn opens with its name selected, ready to be typed over.

A region is a GeoJSON Feature, as Request for Comments (RFC) 7946 defines it. It carries `label`, `note`, `tags`, `colour`, `shape`,
and for a circle `centre` and `radius_m`. Files written here open in any geographic information system. Files written by one, or by
geojson.io, are read, and anything that is not read is named.

⚠️ **Regions are kept in the participant's browser**, under one key. The profile is the
exchange's and the same for everyone (note 58); a drawing of one's own farm is not. Nothing on
the server keeps drawings yet, so another browser does not see them, and the page says to write
them to a file. The server is told only the points a reading is made at, and for a change test
the region's outline. Never its name or note.

⚠️ The map's imagery is Mapbox's satellite basemap, a mosaic of captures of different dates. It
is for finding and drawing ground. Change is read from dated Sentinel-2 captures, on the
Changes and Growth pages.

## 3. Measuring

- **Area** is taken in the cylindrical equal-area projection of the authalic sphere. That
  projection preserves area exactly, so a polygon's area is the sum over its projected edges.
  The tests hold a one-degree cell to a numerical integral of the ellipsoid's area element
  (to 1e-9) and the whole ellipsoid to its published area.
- **Lengths** are geodesics, by Vincenty's solutions. The tests hold them to the Flinders Peak
  to Buninyong line to within 1 cm.
- An edge is taken as straight in the equal-area projection, not as a geodesic. For a field
  the difference is far below what can be drawn.

## 4. Projecting the records

A region is read at points inside it, laid at each source's spacing. Weather is read at up to
four points on the reanalysis's grid of about 7.8 km. Greenness is read at one, two or four of
the Terra and Aqua cells of 250 m, one unless more are asked for. A region smaller than one cell is
read at one point inside it. Points that fall in one cell of the reanalysis give one answer and
are counted once.

⚠️ Greenness is slow the first time. One satellite's year at one cell took 37 to 67 s from the
subsetting service on 30 Dec 2026; read again, it comes from the cache at once. Four cells over
six years, the first default, did not finish within 500 s. The page now starts at one cell and
three years and says what the first read costs.

The readings are then handled as note 60 handles any two readers of one quantity, as samples
of **one cycle**:

1. **Decompose.** The year's cycle is fitted at its stated period with two harmonics. Daily
   values are fitted as they are. Rain and evapotranspiration are fitted as monthly totals of
   complete months. Greenness is fitted reading by reading, each dated by the day it was taken,
   from both satellites together.
2. **The band.** The 10% and 90% quantiles of what the cycle leaves over. Four samples in five
   lay that close to the cycle. No distribution is assumed.
3. **Compose.** The cycle and its band at any date: through the year, and over the 120 days
   ahead. The page says this is what the history says of each coming day, not a forecast.
4. **Each past year as a member.** The next 30, 90 or 180 days as each past year had them,
   with their median and their 10% and 90% years. No model is used.
5. **Compare.** Two regions, or one region in two periods, cycle with cycle: the mean, the
   swing, and the dates of peak and trough, each with two standard errors. A row says the
   intervals do not overlap or that they overlap.

⚠️ The intervals of step 5 treat neighbouring days as independent, so they are narrower than
the truth. The page says so under every table.

### 4.1 For two regions near Skukuza

A field of 119 ha drawn just north-east of the place, and a block of 112 km² some 40 km west.
Each was read at one point. Weather was read from 1991 to 28 Dec 2026, and fitted on 1991 to
2025.

| | The field |
|---|---|
| Air temperature, daily mean | 22.0 °C; swing 8.1 °C; warmest about 8 Feb (± 2.5 days), coolest about 2 Jul; band −3.1 to +3.3 °C (12,784 days) |
| Rain, monthly totals | mean 46 mm a month; wettest about 10 Jan (± 8 days), driest about 22 Jun; 420 months |
| Monthly medians, rain (Jan to Dec) | 83, 58, 45, 26, 7, 3, 3, 6, 15, 31, 62, 98 mm |
| The next 90 days from 30 Dec, as 35 past years had them | rain: median 233 mm, four years in five 100 to 492 mm; temperature: median 24.9 °C, 23.7 to 25.9 °C |
| Newest temperature, 28 Dec 2026 | 26.4 °C, inside the band the cycle gives for the day (21.7 to 28.1 °C) |

The field in 2009–2025 against itself in 1991–2008: the mean temperature is 0.54 °C higher and
the swing 0.44 °C smaller, both with intervals that do not overlap. The peak and trough dates
overlap, and no rain quantity differs.

The western block against the field: 3.0 °C cooler on the mean, and 42 mm more rain a month,
with a swing 76 mm larger. The intervals of all three are apart.

Laid over the western block at the same size, the field lies wholly inside it. It covers 1.07%
of the block.

Greenness of the field was read at the one cell nearest its centroid, from both satellites over
2025 and 2026 (86 readings). Mean 0.49, swing 0.30, greenest about 10 Feb, least green about 4 Sep, band
−0.10 to +0.13. The newest reading, of 20 Nov 2026, was 0.41, inside the band the cycle gives
for that day (0.38 to 0.61). The four satellite-years took 104 s, two of them from the cache.

## 5. Laying one region over another

`moveTo` keeps each vertex's geodesic distance and direction from the centroid. The region
keeps its size and shape on the ground wherever it is put. Moved about 600 km, from near
Skukuza to near Harare's latitude, a field kept its area and boundary to within 1e-4.

The shared ground of two regions is reported as an interval, never as one number:

- When no edge of one meets an edge of the other, one region holds the other or they are
  apart. That is decided exactly, and the interval is a single value.
- When edges cross, the area is counted on a grid of at least 128 cells across the smaller
  region. Cells wholly inside both give the least the shared area can be. Adding every cell an
  edge passes through gives the most.

## 6. Changes and Growth inside a region

From a region's panel, the Changes and Growth pages open with `?region=<id>`. The 3.84 km
window is then centred on the region's centroid, and only blocks wholly inside the region are
tested. Only those blocks count in the union bound, so a small region is held to its own number
of tests. Noise and the window's gain are still estimated over the whole window. A region wider
than the window is refused with a sentence.

Captures of tile 36JUT, under the calibrated tolerance:

| Pair | Region | Tests | k | Certified |
|---|---|---|---|---|
| 16 → 21 Jul 2025 (fire), four bands | the whole window | 786,384 | 4.84 | 31,850 blocks |
| same | the field, 119 ha | 62,880 | 4.32 | none |
| same | a circle of 500 m over the burn, 79 ha | 41,396 | 4.22 | 8,796 blocks; 99 of 100 at 80 m |
| 23 Nov 2025 → 7 Jan 2026 (rains), greenness, unit gain | the field | 31,440 | 4.16 | growth in every whole block from 40 m up (698 of 699 at 40 m); median greenness 0.27 → 0.61 |

## 7. What is left open

- **Drawings on the server.** A participant's regions live in one browser. Keeping them on
  `olduvai-server`, with the account that drew them, is the next step. It is also the step that
  lets a region be shared with another participant.
- **Simulations onto a region.** Weather and greenness history are projected. The weather
  extension's forecast reports and the ground-below reason of note 60 are still asked of the
  profile's place, not of a drawn region.
- **More points.** Four points per source keeps the public services' load small. A large
  region is read thinly, and the page says at how many points.
- **The basemap's dates.** The basemap is not dated per pixel. A Sentinel-2 capture as a
  drawing base would be.

## 8. What was checked

- helicopter's regions package: 13 tests pass.
- The web application: 884 tests pass, 8 of them new. ESLint passes on every new and changed
  file.
- The page was driven in Chrome (headless, 1500 px wide) against `next dev`. The sign-in check
  was answered by a stub, and the weather route with real archive readings from the same
  reader. Checked: drawing a polygon with its live measure, naming it, dragging a vertex,
  drawing a circle, projecting temperature, comparing two regions on rain, laying one over the
  other, and the regions kept in the browser.
- Greenness was run through the same functions from a script, not through the page.
- **Since run on the staging copy** (30 Dec 2026, commit `bedc248`, Chrome, signed in against
  `olduvai-server`, at 1360 and 390 pixels wide). A rectangle drawn on the map with two clicks
  became a region of 36.4 ha with its boundary and centre. A field of 100.6 ha was read from a
  GeoJSON file. Air temperature was projected onto it: mean 22.0 °C, swing 8.1 °C, warmest
  8 Feb, 12,784 days fitted, which is section 4.1's field again. From its panel the Changes
  page opened limited to it, with 53,304 tests (k = 4.28) and 60 blocks certified between
  7 Jan and 28 Dec 2026. No request failed and nothing overflowed sideways.
- The registry (`web/src/lib/registry/extensions.js`) enters the package as
  `helicopter-regions`, run in the page. No reason names its tools yet.
- Not checked: comparing two regions through the page on the server, and a real phone or
  touch screen. The phone-width run read a file; it did not draw.
