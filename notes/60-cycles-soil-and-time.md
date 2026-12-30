# 60 — Cycles, the soil below, and time

A place with no instrument on it is still sampled from orbit, at instants known to the
second. This note records what was built on that idea for the one profile, Skukuza: four
reasons, the soil under the terrain's cells, and a scene of satellites and ground on one
clock. Each part is separate, so any of them can be taken out without the others.

Everything here was run for 25.0197 degrees south, 31.4969 degrees east on 29 Dec 2026. The
figures are what came back that day.

## 1. The idea

Three things were said, and they are one idea.

1. **Timing makes up for instruments.** A satellite passes at an instant that is known ahead.
   What it reads then is one sample of whatever was happening on the ground. If that is a
   cycle, samples at known instants fix the cycle, and the cycle gives a value with a band
   at any instant nobody sampled.
2. **Cycles are nested.** The year's greening holds some hundreds of days, and each day is a
   cycle of its own. A short cycle that is measured says something about the long one it
   sits in. Counting the short cycles since a known start places the long one.
3. **Predict the next capture, then compare.** The instant of the next capture is known. So
   what it will read can be said beforehand, and what it then reads either falls inside the
   band or does not. What arrives between two captures may move the prediction.

"Terrain" was meant as the ground as a body: soil, its composition and what lies below it.
The relief of note 59 is the frame that hangs on.

## 2. A cycle as a record

`web/src/lib/cycle/cycle.js` keeps a cycle as a record and not as a line through points:

| Field | What it holds |
|---|---|
| period | how long one turn takes; stated, never fitted |
| mean, swing, peak | each with a low and a high |
| misfit | how far the samples lie from the fitted cycle |
| basis | `measured` when the samples are a sensor's, `computed` otherwise |
| inside | the longer cycle this one turns within |

The fit is least squares of harmonics at the stated period. The low and high of a quantity
are two standard errors. Neighbouring readings are not independent, so those intervals are
narrower than the truth by an unknown factor. They tell two cycles apart; a prediction's band
is not built from them.

## 3. The four reasons

All four are entries in `web/src/lib/reason/reasons.js`. Their slots are bound through the
registry as note 57 describes. A slot may now say `all`, which takes every dataset that
covers it: two satellites reading one quantity at different hours are two samples of one
cycle.

### 3.1 `season-stage`: where the season stands

How far into its season the ground is, read three ways that do not depend on one another.

| Reading | From | For 31 Jan 2026 |
|---|---|---|
| The count | days since the season's start | day 65 to 72 |
| The colour | greenness, set against 25 earlier seasons | fits 144 days of the season |
| The shape of the day | the surface's day swing, against 14 earlier seasons | fits 192 days |

The season runs from the year's low point, which the fitted cycle puts near 7 September. Its
start is the first reading that stands clear of the season's lowest and is followed by
another that does. The start is known only to between two readings, and that gap is all the
doubt in the count.

The table is the point about counting. In earlier seasons colour placed the season to within
about 210 days as a median, and the count to within 15.

Greenness is from Terra and Aqua (1,157 readings since 2000, each with the day it was
taken). The day's cycle is fitted through up to four passes of the two satellites in each
8-day period, each pass at its own local hour. Terra's morning pass has drifted from near
10:30 to near 09:00; because every sample carries its hour, the fitted day does not drift.

For 29 Dec 2026 the answer is that the season had not started by the newest reading, of
20 November. By that day of the season, 19 of 26 earlier seasons had.

### 3.2 `next-capture`: the next capture, cell by cell

Sentinel-2 returns to this ground every 10 days at the same second. `passes.js` measures
that from the record instead of assuming it: Sentinel-2B kept its repeat to within 5.2
seconds over 174 returns. The next capture was due on 2 Jan 2027 at 08:07:03 Coordinated Universal Time (UTC).

Each capture is summed into the terrain's second level of cells, 1,024 cells of about 112 m
by 124 m. A cell with any pixel that is not a clear view is not read.

The prediction for a cell is its own year, fitted to every earlier capture, plus what is
left of its latest miss. A miss fades over 20 days; that lifetime was chosen on the first
half of the blind predictions. Rain is used only when it has been found to move greenness.

| | |
|---|---|
| Captures listed since 1 Feb 2022 | 382 |
| Used (at least half the cells clear) | 184 |
| Predicted blind, after two years of history | 111 |
| Held to a band, second half only | 56 |
| Inside the band | 45, which is 80% against a promised 80% |
| Newest capture, 28 Dec 2026 | 9 of 1,024 cells outside their bands |

Every past prediction was made from the captures before it. The band is the decisions
engine's, from the misses of those blind predictions.

Asked of 20 Dec 2026, the reason named 23 Dec 08:07:03.406 for the next capture. The
satellite took it at 08:07:03.229.

The Predictions page had been shut since note 30 on one condition: a prediction has to be
recomputable years later by someone without the model that made it. This one is least
squares and order statistics over public captures, so the page now shows it.

### 3.3 `ground-below`: the day and the year carried down

The surface's day and year are carried into the ground by conduction, stratum by stratum.

| Depth | The day swings | Late by | The year swings | Late by |
|---|---|---|---|---|
| surface | 21.7 K | | 10.0 K | |
| 10 cm | 10.3 K | 2.8 hours | 9.6 K | 2 days |
| 50 cm | 0.5 K | 14.6 hours | 8.2 K | 12 days |
| 1 m | 0.0 K | | 6.6 K | 24 days |
| 2 m | 0.0 K | | 4.3 K | 49 days |

The two cycles that are nested in time are layered in depth: the top decimetres live by the
day, the metre below by the season.

Each stratum's diffusivity comes from its sand and density, by Johansen's rule, and from how
wet a weather model's soil runs. Quartz is taken to be the sand share, which the maps do not
give. That is the largest entry in the rule.

Nothing here was measured below the surface. So the verdict is never "answered". The check
sets the result beside a weather model's own soil at four depths, and the verdict is "agree"
or "differ". For Skukuza it differs. From each one's own top layer down to 1.8 m, 48% of the
swing is left here and 49% there. But it arrives 42 days later here and 69 there.

### 3.4 `soil-life`: what the soil's life can make

The microbiology extension is mounted. Its core gives the scope of a set of compounds in a
network of reactions: what can be made, in how many steps, by which reaction first.

The extension reads models of single organisms. A soil is not one, so the three bases are
kept apart as the extension keeps them:

- **Stated**: 13 steps soils are known to carry out, written in `web/src/lib/soil/life.js`.
- **Supplied**: which compounds are present, from the soil maps and from how wet the top
  layer is.
- **Derived**: the scope, by the extension's core.

On 29 Dec 2026 the pores of the top layer were 11% full of water, so air reached in. The
steps could make ammonium, nitrite, nitrate and phosphate. Flooded, they could make acetate,
hydrogen and methane, and no nitrate. The top layer was full enough to shut the air out on 18
of 5,477 days since 2012.

No organism is claimed. Which organisms live in this soil is not known, since no sample was
taken. "Can make" says the inputs of some chain of steps are present, and nothing of how
fast.

The extension's network can say a compound is needed and cannot say one prevents. So a step
that oxygen stops is left out of the network while oxygen is present. That is the exchange's
doing, and a simplification.

## 4. The soil below the terrain

The Terrain page now sets out the soil of the same cells, and the cell drawing can be
coloured by any soil property.

| Map | Gives | At the place |
|---|---|---|
| iSDAsoil, 30 m, two depths | 11 properties over 1,024 cells | sandy clay loam, pH 6.4, 6.6 g/kg organic carbon |
| SoilGrids, 250 m, six depths to 2 m | the column at the place | clay from 20% at the surface to 32% below 30 cm |

Both are predictions from soil samples taken elsewhere. The page says so once, plainly, and
shows each number with the map's own interval.

iSDAsoil stores whole numbers, some of them logarithms. The rule that turns one back is read
from each map's own record at run time. The nitrogen map's rule gives 274 g/kg of nitrogen
where the same cells hold 6.6 g/kg of organic carbon. No soil holds more nitrogen than
carbon, so that map is not read, and the page says why.

## 5. The time scene

The Predictions page has a globe with a clock, opened on request. Four satellites move on
their orbits: the two Sentinel-2 satellites the prediction rests on, and Terra and Aqua. A
line joins a satellite to the place while it takes a capture. Under the globe, at the
clock's instant, are the last reading, what had been predicted for it, and what is predicted
for the next capture.

- **Orbits** are the engine's. `POST /v1/orbit/track` propagates a track from elements the
  caller supplies. The element set compiled into the engine dates from August 2026, and
  elements are good for about a fortnight.
- **Elements** are fetched for five named satellites and kept twelve hours. The SatNOGS
  database is asked first, because Celestrak does not answer the server at all.
- **The document** is in the Cesium Language (CZML), in two parts: the history, and the prediction issued ahead, which
  adds to the same ground. A reading holds from its capture to the next as a step. Note 33
  said a CZML serialiser belongs at the presentation boundary; this is that boundary.
- **The globe** is Cesium, served from this site's own files and fetched when the scene is
  opened. No Cesium ion token is set or needed.

The engine's orbit puts Sentinel-2C 87 degrees above Skukuza at 08:07 on 28 December, the
minute its capture was taken. Nothing in the capture's record was used to compute that.

## 6. What was caught on the way

- **Sentinel-2's zero point.** The catalogue lists an offset on every band and, beside it,
  says the offset is already taken out of the stored numbers. Applying it again gave a
  dry-season blue reflectance of -0.04. The flag is followed.
- **A dataset that had not begun.** Closing an open record at an earlier day gave it an end
  before its start, and `covering` then refused the whole catalogue. Such a record is now
  left out on that day.
- **Two satellites, two delays.** A joined series judged by its slower part hid the prompter
  satellite's newest readings. Each row is now judged by its own dataset's delay.
- **Diffusivity peaks in between.** Water makes soil conduct better and harder to warm, so
  diffusivity is highest at a middling wetness. The band is taken over steps of wetness.
- **The tab forgot the reason.** The reason shown is now in the page's address.

## 7. What is left open

- **kage.** It was named for predicting a capture and comparing. As read on 29 Dec 2026 it
  compares recordings and makes none, and it reads video. The prediction is the exchange's.
  Since 30 Dec 2026 kage's change test runs here on still captures
  ([note 61](61-change-and-growth.md)), and the Predictions page hands it the newest capture
  and the one before. Still open: holding the *predicted* capture to the real one by that
  test. The prediction is one greenness value for a cell of about 112 m, and the test needs
  two images on one 10 m grid.
- **The season's newest reading is five weeks old.** The 16-day greenness product is
  published about a month late. Sentinel-2 reads the same ground within a day, on another
  scale; the two are not joined.
- **Geostationary and lidar readings between captures** are not read. Meteosat's surface
  temperature every 15 minutes needs an account with its publisher.
- **The Skukuza flux tower** measures soil temperature, and is not read. It is the
  measurement the ground-below reason would be held to.
- **Animals.** Nothing here reads a sighting or a camera trap.
- **Cesium ion, TomTom.** No token of either is used. The scene needs none.

## 8. What was checked

- 864 tests of the web application pass; 53 are new. The engine's 99 tests pass on the
  server, four of them new. The local disk was full, so the engine was not built locally.
- Chrome was driven against the staging build at 1360 and 390 pixels wide, signed in, for
  the Predictions page, each new reason, the soil view and the time scene. No check failed
  on the last run of each.
- The live site answers for the new pages and files. It was not driven signed in.
- Not checked: a real phone, and the time scene on a real graphics card.
