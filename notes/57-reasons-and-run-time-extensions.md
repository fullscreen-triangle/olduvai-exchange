# 57 — Reasons: an extension assembled for a reason, and an answer held to the past

The exchange reports by profile (note 54), and a profile is slots to be filled. Until now each
kind of slot had its own page and its own wiring to one provider. That does not scale: a new
extension for every new profile is not tenable.

This note records the mechanism that replaces it, and the first slice built on it.

- The exchange **generates a reason** from a participant's situation.
- It writes the reason as slots, and **assembles an extension for that reason** out of the
  extensions and engines it has registered.
- The engines fill the slots, and **the exchange gives the verdict**, because the extension was
  assembled for a reason and only the exchange knows it.
- The extension is dropped. The record of the run is kept.

The task it is built for is to report and predict the activity of flora and fauna on a given
terrain in Africa. The example terrain is Skukuza, in Kruger National Park (§6).

## 1. The mechanism

| Step | What happens | Where |
|---|---|---|
| 1 | A reason is generated for the selected profile, with why it applies | `web/src/lib/reason/reasons.js` |
| 2 | Each slot is bound through the registry | `web/src/lib/reason/assemble.js` |
| 3 | The readings are fetched for the place | `web/src/lib/reason/read.js`, `web/src/pages/api/sources/[dataset].js` |
| 4 | The slots are answered as of a day | `web/src/lib/reason/run.js` |
| 5 | The same answer is asked of every past day and compared | `web/src/lib/reason/check.js` |
| 6 | The exchange gives its verdict | `web/src/lib/reason/verdict.js` |

A reason is data: a list of slots and a goal. A slot has one of four roles.

- **stated**: given by the profile, the participant or the reason.
- **reading**: a variable at the place over a window. Nothing in a reason names a provider.
- **derived**: a registered tool over other slots.
- **estimated**: a registered engine's estimate, with the past values it was given said in words.

So a new question is a new entry in `reasons.js`. It is not a new extension and not a new page.

A slot that cannot be bound is **open** and says what it needs. Three needs are kept apart,
because they call for different work:

- no dataset in the catalogue covers this place, window and variable;
- a dataset covers it and nothing here reads it;
- the tool is declared by an entry that is not mounted, or by none.

A slot that takes an open slot is open too and names it, so the first missing thing is found by
reading down the list.

## 2. The registry

`web/src/lib/registry/extensions.js` has one entry per extension or engine: what it derives, by
which tool, and **how it is mounted here**. hinde keeps such a registry for the science
extensions. This one is the exchange's own, for what is used here.

| Entry | Mounted | What a reason takes from it |
|---|---|---|
| `geodcat-ap-plus-consumer` | in the page | The dataset record every source is written in (§3) |
| `geodcat-ap-plus-weather` | in the page | `covering`: which datasets cover a place, a window and a variable |
| `decisions` | in the page (new, §5) | `reference-class` for the estimate, `coverage-monitor` for the check |
| `exchange` | this repository | Arithmetic on a series that draws no conclusion (`web/src/lib/reason/series.js`) |
| `geodcat-ap-plus-terrain` | on the server (since note 59) | The ground cell by cell; captures and soil are summed into its cells (note 60) |
| `exchange-cycles` | the exchange's own (since note 60) | A cycle as a record, the season's count, the next capture, a cycle carried into the ground |
| `dcat-ap-plus-microbiology` | in the page (since note 60) | The scope of a set of compounds in a network of reactions |
| kage (its change test, written again here; note 61) | in the exchange | `change`, `growth`: asked by the Changes and Growth pages; no reason names them yet |
| helicopter regions (note 62) | in the page | `measure-region`, `overlay-regions`, `mask-region`: asked by the Regions page; no reason names them yet |
| plasmata, svar, shigenaga, ndombolo, compound, catalysis, route, vehicle | no | Listed so the registry says what exists; a slot that needs one is open |

For an engine that describes itself, the entry lists only the tools a reason has used. The
engine's own manifest stays the full list and is read at run time.

## 3. The catalogue, and how the two source extensions are used

Sources are in the registry through the two extensions named for them. Neither fetches data,
so this is what each contributes here.

- **`geodcat-ap-plus-consumer`** describes a dataset as a GeoDCAT-AP record: where it covers,
  when, where it is read, under what licence. Every source is written in that record
  (`web/src/lib/registry/catalogue.js`), and the Sources tab prints the catalogue as Turtle in
  the vocabulary its catalogue reader reads. The exchange adds three things the record lacks:
  a reader, the length of time one reading stands for, and the unit of each variable.
- **`geodcat-ap-plus-weather`** decides. Its `covering` tool is asked which catalogued datasets
  cover the reason's place, window and variable, and the first that covers and can be read
  fills the slot. The engine was already vendored (note 48); nothing was added to it.

⚠️ The weather extension has no tool for rain totals, soil moisture or evapotranspiration. Rain
therefore comes in as a **reading** from a catalogued dataset, like greenness, and the total
over the days before is arithmetic of the exchange's own.

⚠️ The consumer's catalogue reader is not in the package vendored here. Its record and its
coverage rule are used; the coverage test itself is run by `covering`. Its reader also needs
both ends of a period, so a dataset still being added to is written with no end date and that
reader would not read it.

Five datasets are catalogued. The counts are what each service returned for Skukuza on
28 December 2026.

| Dataset | Carries | Read here | What came back |
|---|---|---|---|
| `mod13q1` | greenness (vegetation index), 16-day, 232 m cells | yes | 616 composites since 18 Feb 2000; 9 dropped as cloud |
| `mcd64a1` | burn date, monthly, 463 m cells | yes | 312 layers since Nov 2000; 7 months with a burn |
| `open-meteo-archive` | daily rain (a reanalysis, not a gauge) | yes | every day since 1 Jan 1999 was read |
| `gbif-occurrences` | sighting records | not yet | 676,368 records in the 33 × 40 km around |
| `snapshot-safari-kruger` | labelled camera-trap images | not yet | 10,072 images, 46 categories |

The readers are in `web/src/lib/api/sources.js`. The satellite service answers ten dates a
request and took about 7 s for a year of record, so a place's first read takes minutes. The
server keeps finished years on disk (`OLDUVAI_SOURCE_CACHE`, default `~/.cache/olduvai-sources`)
and the second read is immediate. Staging and live share that directory, so a place read on
one is already read on the other.

## 4. The first reason: vegetation ahead

*How green will this ground be in 30 days?* Greenness is the vegetation index of the one
satellite cell the place falls in, between 0 (bare) and 1 (dense green).

| Slot | Role | Filled by |
|---|---|---|
| `place`, `as_of`, `horizon_days`, `alpha` | stated | profile, participant, reason |
| `greenness`, `rain`, `burn` | reading | the dataset `covering` takes |
| `greenness_now`, `rain_before`, `last_burn` | derived | `exchange.value-at`, `total-over`, `latest-event` |
| `past_same_time` | derived | greenness at the target's time of year, in each earlier year |
| `past_alike_rain`, `past_alike_green` | derived | the half of those years nearest this one in rain over the 90 days before, or in greenness now |
| `ahead_all`, `ahead_alike_rain`, `ahead_alike_green` | estimated | `decisions.reference-class` over each set |

### 4.1 The estimate

`reference-class` sorts the past values and takes two of them as the ends of an interval. With
`n` values and an error budget `alpha`, the interval holds the next value with probability at
least `(k - j) / (n + 1)`, whatever the distribution, provided the next value is exchangeable
with the past ones. With too few values it gives no number and says how many more it needs.
The exchange passes that sentence on and fills in nothing of its own.

There is no model. The record of a run holds the past values each estimate was given, and a
test recomputes all three intervals from the record by sorting (`reason.test.mjs`).

### 4.2 ⚠️ What is known on a day

A 16-day composite is not known until its sixteen days are over, and the provider publishes
late: on 28 December the newest composite was dated 17 November. A series carries the delay
measured when it was read (`lag_days`), and a reading counts as known only once its period and
that delay have passed. Every function that is asked "as of" a day reads only what was known
on it (`series.js:knownAt`).

### 4.3 The check

Whether this year is exchangeable with earlier years is not something the engine can know. So
the same extension is answered as of every earlier day on which the series gained a reading,
from what was known that day. Each interval is then compared with what was read on its target
day, and `coverage-monitor` counts how often the interval held.

The check does not imitate the forecast. It calls the same function (`run.js:answer`) with an
earlier day. With the delay counted in, each past forecast has readings exactly as old as
today's forecast has.

⚠️ The checked forecasts overlap, so the count is not that many independent trials. The rate
says how the procedure has done on this ground. It is not a probability with an error bar.

### 4.4 The verdict

Each engine answers its own question and none overrides another. The exchange reads them
together by a rule (`verdict.js`):

1. Take the estimates that exist.
2. Keep those whose check held at least `1 - alpha` of at least 30 past forecasts.
3. Of those, take the narrowest.
4. If none kept its budget, give the one that came closest as *not held*, with its rate.
5. If no estimate exists, the reason is *open*, with what each one needs.

Every estimate's statement stays visible under the verdict.

## 5. The decisions tool in the browser

`decisions` answers through one function, `decisions_tool::call(op, json)`. The wrapper in
`tools/decisions-wasm` exports that function, so the page runs the code the command line runs.
`scripts/build-decisions-wasm.sh` builds it from a commit of the decisions repository and puts
two files in `web/public/dcs/`. `web/src/lib/dcs/engine.js` records the commit and the two
digests, and `vendored.test.mjs` checks them, as for the other vendored engines.

The build ran on the server, because this machine's disk was full. Two things were installed
there for it: the `wasm32-unknown-unknown` target and `wasm-bindgen-cli` 0.2.130. The source of
`decisions` was copied to a build directory and removed after the build.

## 6. The example terrain

Skukuza was chosen as the place in Africa with the most kinds of open record for one piece of
ground. The profile was added from the Profiles page with a button; since note 58 it is the
exchange's only profile and nothing is added. The
coordinates are those of the Skukuza flux tower, 25.0197° S, 31.4969° E.

For 28 December 2026 and 30 days ahead (27 January 2027), the recorded series give:

| | |
|---|---|
| Greenness now | 0.386, the reading of 17 November, 41 days old |
| Rain over the 90 days to 20 December | 86.4 mm |
| Last burn read | 24 July 2024 |
| From every earlier year (25) | 0.397 to 0.729; held 334 of 393 past forecasts (85%), median width 0.328 |
| From the 13 years nearest in rain | 0.393 to 0.729; held 321 of 393 (82%), median width 0.258 |
| From the 13 years nearest in greenness | 0.393 to 0.729; held 325 of 389 (84%), median width 0.296 |
| **Verdict** | answered: 0.393 to 0.729, from the years nearest in rain |

The promise is 80%. All three classes kept it; the verdict takes the narrowest over the check.
Today's three intervals are almost the same, which is itself the finding: late January at
Skukuza has read between 0.39 and 0.73 in nearly every year.

Asked as of 15 January 2016, the drought season, the reading on the target day (0.267) lay
below every interval. The check counts it as a miss.

These series are `web/src/lib/reason/fixtures/skukuza.json`, and the tests run on them.

⚠️ The flux tower's own record is not used. Its official release is restricted, and the openly
licensed copy covers 2000 to 2002 only.

## 7. The page

Reasons, under *Flora and fauna* in the list (`/dashboard/reasons`), in the extensions' form.

- **Report**: the inputs (profile, day asked for, horizon), the verdict with each estimate's
  statement, the slots with what filled each, and every reading drawn by its part in the answer.
- **Check**: per class, how many past forecasts held, fell below or above, and the median width;
  then the past forecasts drawn by when they were asked and by time of year.
- **Extension**: the assembled extension as a declaration, and the registry it came from.
- **Sources**: the catalogue, which dataset fills which slot, and the catalogue as Turtle.

Setting the day asked for to an earlier day shows what then happened beside the interval.

Both engines run in the tab. The server is asked only for readings and is told the place and
nothing else. The record of a run is kept in the browser (the newest 20) and can be downloaded.

The privacy notice names the two services the server now asks (`web/src/lib/legal.js`): the
satellite subsetting service of Oak Ridge National Laboratory's data centre for NASA, and
Open-Meteo's archive.

## 8. What was checked

- **Tests.** 794 web tests pass, 26 of them the reason's (`web/src/lib/reason/reason.test.mjs`).
  They start the vendored weather and decisions engines under Node and run on the series
  recorded for Skukuza. Among what they hold:
  - `covering` takes the right dataset and no other;
  - each of the three open needs is reported as itself;
  - no forecast in the check was given a reading that was not known on its day;
  - every interval is recomputed from the record by sorting.
- **The decisions package** gives the same answers as the native `decisions` program for the
  tool's own examples: the interval 28 to 62 at coverage 0.8, and the refusal for three records.
- **In a browser**, on a build made on the server:
  - the example is added from Profiles;
  - the run ends *answered* with sixteen slots and none open;
  - both sets of views are drawn, and the record is kept;
  - the three other tabs open without running again;
  - an earlier day shows what then happened;
  - a longer horizon runs without reading again;
  - at 390 px nothing overflows, and the page is near-black.
- **Timing.** The first read of Skukuza's greenness took 259 s on the server, and the whole
  burn record a further 127 s. With the readings kept, the same run took 4 to 6 s.
- **Live.** Deployed; the page, the engine files and the privacy notice answer, and a source
  route refuses a request that is not signed in.

On the day it was deployed the live page read rain up to 28 December: 100.6 mm over 90 days.
The recorded series stop at 20 December. So the live page gave 0.393 to 0.692 from the years
nearest in rain, held 323 of 393.

Not checked: a signed-in run on the live site in a browser; a place other than Skukuza; how the
satellite service treats many places read at once; a real phone.

## 9. Open

- **Fauna is not built.** Two datasets of sightings are catalogued and neither has a reader, so
  a reason about animals would find them and leave its slot open. Camera positions are not
  published for the Kruger release, only location ids.
- **Greenness is one cell.** It is not a species, a crop or a count of plants.
- **Reasons come from one fact so far**: the profile declares a place. What the participant is
  looking at, and what they asked the Foreman, do not yet generate reasons.
- **No scene layer.** The reason is not yet drawn over the profile's terrain.
- **Engines not mounted**: plasmata (whether a reading keeps to physics), svar, shigenaga,
  ndombolo, and the compound and catalysis extensions. Each is in the registry. The terrain
  extension was in this list and is mounted since note 59.
- **The rule's two numbers are the exchange's choice**: 30 past forecasts, and half the earlier
  years for a class of years alike.
- **The Predictions page is unchanged.** Its gate is about a yield forecast from the ledger.
  What is shown here meets that gate's condition for what it estimates, and is not a yield.
  Since note 60 the page shows the prediction of the next satellite capture, which meets the
  same condition; it is still not a yield.
- **Records are kept in the browser only**, like profiles.
