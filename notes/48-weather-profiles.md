# 48 — Weather profiles: geodcat-ap-plus-weather inside the exchange

> *"its now possible for a farmer to generate a profile schema (say, weather for wheat production
> in Botswana), and then get weather reports that fit his requirements."*

`geodcat-ap-plus-weather` (GitLab `k.sachikonye/geodcat-ap-plus-weather`) is the weather and
atmosphere extension of DCAT-AP-PLUS: 45 tools in eight families. Each tool takes bands and gives
the band its model allows, or a refusal sentence `label: blocker; needs remedy`. This note records
what the exchange carries from it, what was built around it, and what stays outside.

---

## 1. What is built

| Item | Where | Page |
|---|---|---|
| The engine, as compiled (wasm-pack, commit `7cb6e8e`) | `web/public/gdw/`, loader `web/src/lib/gdw/engine.js` | — |
| The extension's TypeScript client and form, ported to JS | `lib/gdw/engine.js` (`wrap`), `form.js`, `units.js` | Crop weather → every tool |
| Profiles: crop templates, a sentence read for crop and place, stages, requirements, SHACL | `lib/gdw/profile.js` | Crop weather, step 2 |
| Hourly bands from an ensemble forecast | `lib/gdw/forecast.js` | Crop weather, step 3 |
| The report: every requirement × every hour, a verdict per statement, one K1 run per tool | `lib/gdw/report.js` | Crop weather, step 3 |
| The projection workbench, three columns and a lineage panel | `components/weather/ProjectionColumns.js` | Crop weather |
| Explore views on spectacular (vendored, commit `fe7ff38`) | `web/public/spectacular/`, `lib/spectacular/`, `components/weather/ProjectionExplore.js` | Crop weather → Explore |
| Dendra: the `.dra` lexer as a sandbox grammar, a scene per profile, terrain | `lib/script/dendra/`, `lib/dendra/`, `components/weather/ProfileTerrain.js` | Sandbox; Crop weather → Terrain, Scene |
| Validation across the graphs other extensions wrote | `lib/witness/`, `components/witness/`, `pages/dashboard/witness.js` | Witness |

Tests: `node --test web/src/lib/gdw/*.test.mjs web/src/lib/spectacular/*.test.mjs
web/src/lib/dendra/*.test.mjs web/src/lib/script/dendra/*.test.mjs web/src/lib/witness/*.test.mjs`.
The gdw tests initialise the **vendored** wasm under Node, so the engine they test is the one the
page loads, and the first test checks its SHA-256 against `ENGINE_BUILD`.

## 2. A profile is a schema, and a report is its projection

A profile names a place, a sowing date, stages in days after sowing, and requirements. A
requirement is a measure, a comparison (`at-most`, `at-least`, `between`), a threshold in a display
unit and the stages it holds in. In the W3C Profiles Vocabulary it is a `prof:Profile` of the
weather extension; `profileTurtle` writes it that way, with one SHACL node shape per requirement in
the engine's SI units.

A report crosses the profile with a forecast. Each requirement × hour is a **statement**: the
measure's band, the threshold, and one of four verdicts — `met`, `violated`, `undecided` (the band
straddles the threshold), `refused` (the engine's sentence) — or `out-of-window`. There is no
"probably met": a share of ensemble members would be read as a probability, which the
perturbations of one model are not.

⭐ Measures go through the engine where it has a tool: dew point and its depression, wet-bulb and
apparent temperature, and the wind brought down to crop height by the logarithmic profile
(`wind-at-height`, with the field's roughness length as a band). The report calls each tool once
as a K1 request over all hours, so the extension's own `export` writes each run as a PROV-O graph.

⚠️ One piece of arithmetic is done outside the engine: air temperature minus dew point, by interval
subtraction. It ignores that the dew point rises with the temperature it was derived from, so the
band is wider than the true one. Wider only moves hours to `undecided`.

### 2.1 ⚠️ The thresholds are template defaults

Crop templates exist for wheat, maize and sorghum. Their stage lengths and thresholds are
plausible defaults, marked `asserted: template default, not a cited value` on every requirement
and on the page. No citation is attached, because none was used to choose them.

### 2.2 ⚠️ A country is a point

"Botswana" geocodes to one coordinate. The page says so and takes a field's own coordinates. The
forecast is for the provider's grid point, which the report and the terrain view both show with
its distance from the profile's point.

## 3. Where a forecast's band comes from

Open-Meteo's ensemble API returns every member: 31 for NCEP GEFS at Gaborone, measured
2026-12-11. An hour's band is the members' envelope, widened by half the step the provider reports
in. No width was chosen.

⚠️ That band is the spread of the forecast, not a bound on the weather. `met` means every member
keeps to the threshold. A live run for maize at Gaborone (day 21, vegetative) gave 384 hours and
2,304 statements in about 0.5 s. Frost on young plants was `met` in every hour. The spray window
was `met` in 20 hours and `undecided` in 364, because over sixteen days the members spread wide.
The page therefore leads an every-stage requirement with the stretches of hours in which it is met.

⚠️ The 31 members are one model run, so they count as **one source**, the extension's rule.

## 4. Validation through several graphs, not by computing

Inside the exchange the weather extension sits beside others: the track engine
(`geodcat-ap-plus-consumer`, already mounted under `lib/gdc`), kage for video, tsuchi for audio,
finance. Each writes reports of the same kind: bands, outcomes that say why a value is missing, and
sensor sets or chain parts that say which findings are not independent.

The Witness page reads those reports and checks a claim against them — a place, a time window, a
phenomenon or a quantity. No engine is run again. Each statement supports the claim (its band lies
inside), contradicts it (disjoint), or says nothing decisive (overlap). Statements that share a
sensor or a chain part are grouped as one source. Three independent supporting sources with no
contradiction witness a claim, kage's rule. See `lib/witness/validate.js`.

## 5. What was not carried, and why

- **The extension's TypeScript UI as TypeScript.** `web/` is JavaScript with `jsconfig.json`.
  Adding TypeScript to one corner would add a compiler to the build for three files. The client
  and form were ported and keep the `WasmClient` method names.
- **The `gdw` command and its Node `ProcessClient`.** Nothing here runs on a server; the wasm
  engine is the same code.
- **A SHACL processor in the browser.** The profile's shapes are written for one, and the report
  decides the verdicts itself. SHACL can say only "conforms", so it cannot tell `undecided` from
  `violated`.
- **Climatology.** A report covers the forecast horizon, up to 16 days. When the next season is
  months away, only the every-stage requirements are checked, and the page says when sowing is.

## 6. Vendored artifacts

`web/public/gdw/` and `web/public/spectacular/` are built packages, recorded with their commit and
SHA-256 in `ENGINE_BUILD` in `lib/gdw/engine.js` and `lib/spectacular/runtime.js`.
`.gitattributes` marks them `-text`. Otherwise a Windows checkout with `core.autocrlf=true` would
rewrite the JavaScript glue, and its hash would stop matching. `public/gdc/` predated the rule; it
is covered since note 49 §3, and `web/src/lib/vendored.test.mjs` checks every recorded hash.
