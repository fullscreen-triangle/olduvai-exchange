# 63. Scientific views: a catalogue of 250, drawn from the profile's readings

**Status:** built, on the page *Scientific views* (`/dashboard/science`). The numbers in §8
are from the staging copy on 31 December 2026.

## 1. What was asked

Three notes arrived in [`notes/scientific/`](scientific/), written by another assistant that
knew this exchange in part:

- `01-scientific-metrics.md`: quantities and measures a scientist would want for Skukuza;
- `03-scientific-visualisations.md`: 250 kinds of scientific view, in ten families;
- `04-physical-quantity-inspector.md`: a panel that says what a mark is made of, selection of
  bands by a range, and proposed additions to spectacular.

The request was to go through the suggestions and implement the views, with spectacular:
its crossfilter, and its TypeScript side. The three notes are kept as they came. §7 lists
what in them did not fit the exchange.

## 2. What is built

One page, three parts.

1. **The catalogue.** All 250 templates of note 03, under its numbers. Each is one of:
   - **drawn**: a figure of linked views over a table of what the exchange reads for the
     profile's place;
   - **on a page**: an existing page already draws it, and the template links there;
   - **not drawn**: with what it would need.

   The counts are computed from the catalogue (`web/src/lib/science/catalogue.js`, `tally`)
   and printed by the page. Today: 106 drawn, 8 on a page, 136 not drawn.

2. **The figure.** spectacular draws a few views of one table and links them: a brush in one
   filters the others. The open template is in the address (`?t=73`), and so is the value a
   figure is drawn for (`&for=clay`), so a view can be linked to.

3. **The inspector.** A selection of one row opens as a record (§5). A selection of many is
   summed up as what it spans; no mean is taken.

Also built:

- **Bands selected by a range**, as *possible*, *certain* or *excluded* (§6).
- **A figure saved as SVG** carries its own description: the template, what a row is, where
  the rows come from, how many were selected, the template's limit, and the sentences
  printed with it.
- **The registry** now enters spectacular as mounted, with one tool, `linked-views`.

The page reads nothing new. It reads through the routes the other pages ask
(`/api/sources/…`, `/api/regions/weather`, `/api/orbit/tracks`), the reasons' reader, the
weather engine and the decisions engine. A table is read when a template that needs it is
opened, and kept for the tab.

## 3. Why 250 templates are not 250 renderers

spectacular (commit `fe7ff38`, the one already vendored) has twelve kinds of view: scatter,
histogram, bars, strip, matrix, interval, density, 3D scatter, and four views of edges (arc,
sankey, layers, 3D network). Nothing was added to it.

A template becomes a figure by what is put in the table's columns:

| Template | How it is drawn |
|---|---|
| A map of cells (2, 6, 7, 72, 94) | a scatter of each cell's place, coloured by its value |
| A 3D terrain or soil volume (3, 13) | a 3D scatter of cells at their heights or depths |
| A transect (10) | brush a strip of cells on the map; a second scatter shows their heights along it |
| A skyplot (23) | a scatter of directions turned into a flat sky: distance from the centre is the angle from overhead |
| A visibility timeline (24) | an interval per pass, from rising to setting |
| A depth–time section (107) | a scatter of time against depth, coloured by the value |
| A phase portrait (151) | a scatter of a state against its change in a day |
| A Bland–Altman plot (219) | a scatter of two methods' difference against their mean |
| A derivation graph (171) | edges drawn in layers, from instruments to the answer |

Every figure was held to spectacular's own validator (the file spec.ts of its viz package) at
three widths, and passed. The exchange keeps a copy of the rules a figure can break
(`views.js:problemsOf`) so its tests can check the same without the other repository.

## 4. The tables

A table is rows that are the same kind of thing, so a count of rows means something. Each
row has a `record`: the identifier a selection reports.

| Table | One row is | Read from |
|---|---|---|
| greenness, pairs | a greenness reading; a pair of Terra's and Aqua's | MODIS, every 16 days, since 2000 and 2002 |
| surface | a pass that read the surface's temperature | MODIS, every 8 days, since 2012 |
| soil | a day and layer of soil | the weather archive's soil (a reanalysis), since 2012 |
| weather, wet | a day of weather | the weather archive, since 1991 |
| response, lags, recovery | greenness with the rain before it; a correlation at a lag; greenness near a burn | the tables above, and the burnt-area dataset |
| terrain, levels, horizon, variogram | a cell of ground; a cell at one of three sizes; a bearing; a distance | the elevation model, read by the terrain extension |
| soilBands, soilOverlap, soilCells | a property, layer and product; a pair of layers; a cell | SoilGrids and iSDAsoil |
| captures, indexMap, cellQuality, events | a capture; a cell of a capture; a cell over all captures; a reading that was made | the Sentinel-2 catalogue, and every dataset read at intervals |
| air, airNow, tools | an hour and quantity of the air; the first hour; an input a tool takes | an ensemble forecast, and the weather engine's 45 tools |
| tracks, passes | a sample of a satellite's track; a pass | published elements, carried forward by the exchange's engine |
| rests, slots, ancestry, shared | what a slot takes; a slot; an instrument under a slot; an instrument two slots share | each reason's extension, as assembled for the place |
| distribution, qq, correlations, spectrum | a value with its rank; a value against a normal's; a pair of columns; a period | the tables above |
| check | a past forecast | the reason "vegetation ahead", run for every past reading |
| supports | a dataset | the exchange's catalogue of sources |

Two things are computed here that were not computed before.

**Slope and facing, as bands.** The terrain extension reads each height as a band, 4 m
either side. A slope is a weighted difference of nine heights, so it is carried through as a
band too (`ground.js`). On gentle ground that band is wide: a flat cell's slope lies anywhere
up to about 8°. Which way a cell faces is given only where the bands rule out a level cell.

**What an answer rests on.** Each reason's extension is followed back from every slot to the
instruments under it (`metrics.js`: `depths`, `ancestry`, `independent`). Two estimates that
end in the same instrument are counted as one observation.

## 5. The record behind a mark

`records.js:describe` turns a row into eight parts, the same whatever view it came from:
quantity, support (ground, time, reference), resolution and uncertainty, derivation (with
inputs that open in turn), evidence, decision, provenance, and limits.

Two words are kept apart.

- **Basis** says how a value arose: *reading*, *derived*, *estimated*, *stated*. The four
  words are the roles a reason's slots already carry.
- **Decision** says what was decided about it. The exchange has no rule that admits or
  excludes a reading, so most records say so. Where something is decided, the record gives
  it: a past forecast held or missed; the weather engine refused, with its sentence; a tool
  was not asked, with the input it lacks.

A band is printed as its two ends and its width. No middle is printed for it.

## 6. Selecting bands by a range

For a band `[low, high]` and a range `[a, b]` (`select.js`):

- **possible**: they share a value;
- **certain**: the whole band lies in the range;
- **excluded**: they share none.

A band with an end missing is in none of the three, and is counted apart. The three are relations
between sets, not confidence levels. spectacular's own brush on intervals is "possible"; the
other two are applied by the page and pushed into the views with `Handle.select`. The same
relation is written for arcs of a circle (bearings), with the wrap through north.

## 7. What in the three notes did not fit

- **An admission rule.** The notes give every record a decision of admitted, excluded,
  contested or open. The exchange decides nothing about readings; reasons give verdicts on
  their own answers, and a slot is bound or open. So the inspector's decision is "none" for
  most records, and templates that need an admission rule (177, 178) are not drawn.
- **Basis words.** The notes use observed, derived, declared. The exchange's four roles are
  used instead (§5); "estimated" has no counterpart in the notes.
- **A quantity registry.** The notes name GeoDCAT-AP-PLUS as a registry of quantity kinds,
  and QUDT (Quantities, Units, Dimensions and Types). Nothing in the exchange binds a
  quantity to QUDT. The weather engine's manifest carries, for each of its slots, a unit and
  a name from the CF (Climate and Forecast) conventions, and the inspector shows those.
- **Proposed spectacular keys.** The keys named scientific and datasets, an interval mode
  under crossfilter, and the record contracts of note 04 are proposals, as that note says.
  The library takes one flat table per spec, and that is how it is used.
- **Proposed marks.** Line, ribbon, polar, raster, contour, box, violin, tree and others are
  not in spectacular. 13 templates are not drawn for want of a mark (4, 198, 201, 203, 204,
  209, 234, 239, 244 to 248).
- **Names.** "Skukuza experimental observatory" and "Hinde" are not names the exchange uses:
  it has one profile and its own registry. Note 04 names an engine, tsuchi, that the registry
  does not hold. The numbering skips 02.
- **Note 01's quantities.** Of its sections, the exchange reads some of: terrain, the air
  (derived by the weather engine), remote sensing (greenness and surface temperature), soil and fire. It reads nothing of satellite clocks, radar, flux towers,
  rivers, cameras, sound or a moving observer. The list was not counted item by item.

Four things the notes had right were followed. 250 templates are not 250 renderers. A
narrower band is not a more accurate one. Two computations of one thing are not two
observations. Filtering must not change a conclusion.

## 8. What was checked

- The web application: 908 tests pass, 24 of them new (`science.test.mjs`). ESLint passes on
  every new and changed file.
- Every figure (98) against spectacular's own validator, at 4, 2 and 1 columns: no problem.
- On the staging copy, in Chrome, signed in, at 1360 px and at 390 px:
  - the catalogue lists 250 templates: 106 drawn, 8 on a page, 136 not drawn;
  - at 1360 px, each of the 106 drawn templates was opened and drew from rows, with no
    failing request and no page error;
  - a template that is not drawn says what it needs; one drawn elsewhere links there;
  - possible, certain and excluded select the counts they print;
  - a selection of many rows is summed up; one opens as a record; an input of that record
    opens in turn, and Back returns;
  - a brush drawn with the mouse in a histogram filtered 13,149 rows to 7,026.
- The first read of a table took up to 35 seconds (greenness: 52 years asked a year at a
  time); a table already read opens in under a second.

What the tables showed that day:

- **Ground.** 16,384 cells of about 28 m by 31 m. Facing is decided for 75 of 15,876 inner
  cells. The terrain extension decides drainage for 1 of 16,384 cells. Over all bearings the
  horizon from the place lies between −1.55° and 11.88° above level.
- **Greenness.** 607 readings by Terra and 550 by Aqua. Over 542 pairs, Terra reads 0.003
  above Aqua on average; 95 of 100 differences lie between −0.106 and 0.112 if they are
  normal. The departure of greenness follows the departure of rain most closely 16 days
  later (r = 0.35, 598 pairs of periods).
- **Burns.** Seven are mapped in the cell, from 2001 to 2024.
- **Captures.** 383, of which 277 were read. Over 378 repeats, a capture came within 6.1 s of
  the instant the orbit's ten-day repeat gives.
- **Satellites.** Five tracked, 14,405 samples. The page's height above the horizon is within
  0.005° of the engine's.
- **Soil.** All 35 pairs of layers of the two soil products share a value.
- **Air.** The weather engine refused wind chill for all 168 hours: the air is warmer than
  the index is defined for. 20 of its 45 tools can be asked with the bands held.
- **Reasons.** 54 slots in 5 reasons, none open. "Vegetation ahead" has three estimates of
  its goal and "stage of the season" two; in each, all rest on one instrument, so each
  counts as one independent observation.
- **Past forecasts.** Of 393 bands made from every earlier year, 334 held (85%); the reason
  allows 20% to miss.

Not checked: the page on the live site signed in; a real phone or a touch screen; every
drawn template at 390 px (eight were opened there); the saved SVG opened in another program.

## 9. What is open

- **Marks spectacular lacks.** Lines of equal height, lines across parallel axes, boxes,
  violins and trees. Adding them is a change to spectacular, which was not made from here.
- **A brush cannot be restored from the address.** The template and the value it is drawn
  for are in the address; the brushes are not, because spectacular takes no brush to start
  with.
- **Pinning and comparing records** (note 04, §2.7) is not built: one record is open at a time.
- **Readings the catalogue waits for.** 58 templates need a reading the exchange does not
  take: a sounding, wind direction, radar, a flux tower, a river gauge.
- **The first read is slow.** Greenness is asked a year at a time, as the Reasons page asks it.
- **The wavelength of light** for the optical tool (550 nm) is stated by the page, and shown
  as stated.
