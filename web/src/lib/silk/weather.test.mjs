/**
 * `weather.js` — the projection, the bounded horizon, and the refusal to invent weather.
 *
 * ⚠️ The cases below target where a plausible implementation goes wrong rather than line
 * coverage. Four in particular:
 *
 * - **No observation must not read as good weather.** Zero exposure is the *best possible*
 *   score, so a null forecast defaulting to zero would make the least-observed hop win. It has
 *   to be `unknown()`.
 * - **The horizon must saturate.** If widening kept growing, a week-out forecast would be
 *   unusably wide and the zero-Lyapunov corollary this file cites would be contradicted by the
 *   code citing it.
 * - **Missing fields widen, they do not default.** A forecast with no wind reading is less
 *   certain, not calm.
 * - **A proxy pays the full horizon.** Current conditions stood in for an arrival six hours out
 *   carry no forward information, and must be visibly wider than a real forecast entry.
 *
 * ⭐ And the composition test at the end is the one that matters structurally: an exposure cell
 * from this file has to drop into `journey.js` unchanged, or the [0,1] rescale was wrong.
 *
 * Run: `node --test web/src/lib/silk/weather.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { cell, unknown, isUnknown, width, mid, stamp, compose } from "./cell.js";
import { EXPOSURE_UNIT, DEFAULT_BETA, evidence, JourneyCell, surveyField } from "./journey.js";
import {
  EXPOSURE_MAX,
  HORIZON_SATURATION,
  HORIZON_HALF_MS,
  FORECAST_FLOOR,
  FORECAST_STEP_MS,
  DRIVERS,
  ROAD_DRIVERS,
  DRIVER_PROFILES,
  projectExposure,
  horizonWidening,
  exposureCell,
  namedDrivers,
  dominantDriver,
  exposureLabel,
  forecastAt,
  weatherReading,
  asProbeResult,
} from "./weather.js";

const T0 = 1_700_000_000_000;
const at = (ms = T0) => stamp(ms, 0);
const HOUR = 3600_000;

/** A benign observation: mild, still, dry, clear. Every field present. */
const CALM = Object.freeze({
  main: { temp: 15 },
  wind: { speed: 2 },
  weather: [{ id: 800, main: "Clear" }],
  visibility: 10_000,
});

const withMain = (over) => ({ ...CALM, ...over });

// --- the clock is an argument -------------------------------------------------

test("weatherReading refuses to read a clock", () => {
  // ⭐ The purity rule, asserted. The donor defaulted `nowMs` to `Date.now()` and stamped its
  // return with `stampNow()`; both are arguments here, and neither has a fallback.
  assert.throws(() => weatherReading({ observation: CALM }), /`now` is required/);
  assert.throws(() => weatherReading({ observation: CALM, now: null }), /`now` is required/);
  assert.throws(() => weatherReading({ observation: CALM, now: {} }), /`now` is required/);
});

test("the reading is stamped with the moment it was given", () => {
  // ⚠️ Not with the moment it was computed. Two readings of the same observation at the same
  // stamp must be identical, or the evidence log stops replaying.
  const r1 = weatherReading({ observation: CALM, now: at() });
  const r2 = weatherReading({ observation: CALM, now: at() });
  assert.equal(r1.stamp.tMs, T0);
  assert.deepEqual(r1.cell, r2.cell);
  assert.equal(r1.label, r2.label);
});

// --- the projection ------------------------------------------------------------

test("a null observation has no exposure and six missing fields", () => {
  const { exposure, scores, missing } = projectExposure(null);
  assert.equal(exposure, null);
  assert.deepEqual(scores, {});
  assert.equal(missing, 6, "one per driver - nothing was seen at all");
});

test("calm weather scores near zero without scoring below it", () => {
  const { exposure, missing } = projectExposure(CALM);
  assert.equal(missing, 0);
  assert.ok(exposure >= 0 && exposure < 0.02, `expected a near-zero exposure, got ${exposure}`);
});

test("heat and ice are opposite tails of one field and never both fire", () => {
  // ⭐ One measurement, two drivers. A day cannot be simultaneously heat-restricted and icy, and
  // the thresholds are far enough apart that the arithmetic cannot claim otherwise.
  const hot = projectExposure(withMain({ main: { temp: 38 } }));
  const cold = projectExposure(withMain({ main: { temp: -6 } }));
  assert.equal(hot.scores.heat, 1);
  assert.equal(hot.scores.ice, 0);
  assert.equal(cold.scores.ice, 1);
  assert.equal(cold.scores.heat, 0);
});

test("ice outweighs heat at equal severity, because it stops trains", () => {
  // ⚠️ This is the rail-specific weighting doing its job. A generic weather score would rank
  // these the same; the whole reason for `DRIVERS` is that they are not the same for rail.
  const hot = projectExposure(withMain({ main: { temp: 38 } })).exposure;
  const icy = projectExposure(withMain({ main: { temp: -6 } })).exposure;
  assert.ok(icy > hot, `ice ${icy} should exceed heat ${hot}`);
  assert.equal(DRIVERS.ice.weight > DRIVERS.heat.weight, true);
});

test("gusts count for more than the mean wind", () => {
  // ⚠️ Taking the mean would understate exactly the condition that closes a line.
  const steady = projectExposure(withMain({ wind: { speed: 14 } })).scores.wind;
  const gusty = projectExposure(withMain({ wind: { speed: 14, gust: 28 } })).scores.wind;
  assert.ok(gusty > steady);
  assert.ok(Math.abs(steady - (14 - 12) / 18) < 1e-9);
});

test("a thunderstorm code raises wind beyond what its rainfall says", () => {
  // ⭐ Lightning on overhead lines is not a rainfall quantity, so the code carries information
  // the millimetres do not.
  const storm = projectExposure({
    ...CALM,
    weather: [{ id: 211, main: "Thunderstorm" }],
  });
  assert.ok(storm.scores.wind >= 0.45);
  const plain = projectExposure(CALM);
  assert.ok(storm.exposure > plain.exposure);
});

test("snow coded but unquantified still registers", () => {
  // ⚠️ A feed that says "Snow" with no depth has told us something. Reading the absent
  // millimetres as zero would score a snowstorm as clear.
  const coded = projectExposure({ ...CALM, weather: [{ id: 601, main: "Snow" }] });
  assert.equal(coded.scores.snow, 0.5);
  assert.ok(coded.exposure > 0.1);
});

test("measured snow beats a bare snow code", () => {
  const coded = projectExposure({ ...CALM, weather: [{ id: 601, main: "Snow" }] });
  const measured = projectExposure({
    ...CALM,
    weather: [{ id: 601, main: "Snow" }],
    snow: { "1h": 4 },
  });
  assert.equal(measured.scores.snow, 1);
  assert.ok(measured.exposure > coded.exposure);
});

test("rain is weighted low, because ordinary rain barely affects rail", () => {
  // ⭐ The one place this scale visibly departs from a consumer weather app.
  const rain = projectExposure({ ...CALM, weather: [{ id: 500, main: "Rain" }], rain: { "1h": 8 } });
  const snow = projectExposure({ ...CALM, weather: [{ id: 601, main: "Snow" }], snow: { "1h": 4 } });
  assert.equal(rain.scores.rain, 1);
  assert.equal(snow.scores.snow, 1);
  assert.ok(snow.exposure > rain.exposure * 3);
});

test("fog comes from visibility, and from a code when visibility is absent", () => {
  const thick = projectExposure({ ...CALM, visibility: 1_000 });
  assert.ok(Math.abs(thick.scores.fog - 1) < 1e-9);
  const noVis = { main: { temp: 15 }, wind: { speed: 2 }, weather: [{ id: 741, main: "Fog" }] };
  assert.equal(projectExposure(noVis).scores.fog, 0.4);
});

test("exposure is clamped to the ratio range even in the worst case", () => {
  // ⚠️ The composition into `journey.js` assumes [0, 1]. A score that could exceed 1 would make
  // an exposure cell that `composeWorst` ranks against a different scale.
  const worst = {
    main: { temp: -20 },
    wind: { speed: 40, gust: 50 },
    weather: [{ id: 602, main: "Snow" }],
    snow: { "3h": 20 },
    rain: { "3h": 20 },
    visibility: 0,
  };
  const { exposure } = projectExposure(worst);
  assert.ok(exposure <= EXPOSURE_MAX);
  assert.ok(exposure > 0.8, `a blizzard should be near the top of the scale, got ${exposure}`);
});

// --- missing fields widen ------------------------------------------------------

test("a missing field is counted rather than defaulted", () => {
  const noWind = projectExposure({ main: { temp: 15 }, weather: [{ id: 800 }], visibility: 10_000 });
  assert.equal(noWind.missing, 1);
  assert.equal(noWind.scores.wind, 0, "scored zero for arithmetic, but reported as unseen");
});

test("missing fields widen the band rather than moving it", () => {
  // ⭐ The distinction the whole file turns on. Absent data makes us less certain; it does not
  // make the weather better or worse.
  const full = exposureCell(CALM, 0);
  const partial = exposureCell({ main: { temp: 15 } }, 0);
  assert.equal(partial.missing, 3, "wind, precipitation and visibility all unseen");
  assert.ok(width(partial.cell) > width(full.cell));
  // ⚠️ The claim is about the projection, not about the rendered midpoint. Comparing midpoints
  // would be wrong at the ends of the scale: a band pinned to `lo = 0` can only widen upward, so
  // its midpoint rises with its width. That is the clamp, not a bias in the projection.
  assert.equal(
    projectExposure({ main: { temp: 15 } }).exposure,
    projectExposure(CALM).exposure,
    "the unseen fields changed the certainty and not the estimate"
  );
});

test("away from the scale edge, widening leaves the midpoint alone", () => {
  // ⭐ The same claim where the clamp cannot interfere, which is where it is visible as a claim
  // about the projection rather than about the arithmetic of a boundary.
  // ⚠️ The exposure has to be high enough that the widened band still fits inside [0, 1], or the
  // clamp takes over again. Hard frost puts it near the middle of the scale.
  const seen = { main: { temp: -6 }, wind: { speed: 2 }, weather: [{ id: 800 }], visibility: 10_000 };
  const unseen = { main: { temp: -6 } };
  const full = exposureCell(seen, 0);
  const partial = exposureCell(unseen, 0);
  assert.ok(full.cell.lo > 0 && partial.cell.lo > 0, "neither band touches the scale edge");
  assert.ok(width(partial.cell) > width(full.cell));
  assert.ok(Math.abs(mid(partial.cell) - mid(full.cell)) < 1e-9);
});

// --- the bounded horizon -------------------------------------------------------

test("widening is zero at no horizon and never negative", () => {
  assert.equal(horizonWidening(0), 0);
  assert.equal(horizonWidening(-HOUR), 0);
  assert.equal(horizonWidening(NaN), 0);
  assert.equal(horizonWidening(Infinity), HORIZON_SATURATION);
});

test("widening reaches half its ceiling at the half-horizon", () => {
  assert.ok(Math.abs(horizonWidening(HORIZON_HALF_MS) - HORIZON_SATURATION / 2) < 1e-12);
});

test("widening saturates and never exceeds the cube diameter", () => {
  // ⭐ The zero-Lyapunov corollary, asserted rather than merely cited. A year out is still
  // bounded by sqrt(3)/2, which is what makes this file's header a claim and not a decoration.
  const year = 365 * 24 * HOUR;
  assert.ok(horizonWidening(year) < HORIZON_SATURATION);
  assert.ok(horizonWidening(year) > HORIZON_SATURATION * 0.99);
  for (const h of [HOUR, 6 * HOUR, 24 * HOUR, 30 * 24 * HOUR, year]) {
    assert.ok(horizonWidening(h) <= HORIZON_SATURATION, `${h}ms exceeded the ceiling`);
  }
});

test("widening is monotone in the horizon", () => {
  // ⚠️ Saturating must not mean non-monotone. A 12h forecast is never tighter than a 6h one.
  let prev = -1;
  for (const h of [0, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, 48 * HOUR]) {
    const w = horizonWidening(h);
    assert.ok(w > prev, `widening went backwards at ${h}ms`);
    prev = w;
  }
});

test("the growth between successive days shrinks", () => {
  // ⭐ Saturation stated as the thing you would actually observe: day 1 to day 2 costs more
  // certainty than day 6 to day 7. Exponential growth would give the opposite ordering.
  const day = 24 * HOUR;
  const d1 = horizonWidening(day) - horizonWidening(0);
  const d2 = horizonWidening(2 * day) - horizonWidening(day);
  const d7 = horizonWidening(7 * day) - horizonWidening(6 * day);
  assert.ok(d1 > d2);
  assert.ok(d2 > d7);
});

// --- the cell -------------------------------------------------------------------

test("no observation is unknown and not zero", () => {
  // ⚠️⚠️ The single most dangerous defect available here. Zero is the best possible exposure, so
  // an unforecast hop defaulting to zero would outrank every hop anybody bothered to check.
  const { cell: c, drivers, missing } = exposureCell(null, 0);
  assert.ok(isUnknown(c));
  assert.equal(c.unit, EXPOSURE_UNIT);
  assert.equal(drivers, null);
  assert.equal(missing, 6);
});

test("an unknown exposure cell carries the ratio unit so composition still type-checks", () => {
  // ⭐ `compose` refuses to mix units, and the refusal has to survive the unknown case or a
  // missing forecast would crash the board it was meant to widen.
  const { cell: c } = exposureCell(null, 0);
  assert.doesNotThrow(() => compose([c, cell(0.2, 0.4, EXPOSURE_UNIT)]));
});

test("no band collapses to a point, however certain the reading", () => {
  // ⭐ No forecast is exact, so there is no horizon at which the band becomes a number.
  // ⚠️ At the ends of the scale the floor is one-sided: calm weather sits at exposure 0 and the
  // lower bound clamps there, so the band reaches the floor on the only side that has room. The
  // invariant is that it reaches it, not that it is symmetric.
  const calm = exposureCell(CALM, 0).cell;
  assert.equal(calm.lo, 0);
  assert.ok(calm.hi >= FORECAST_FLOOR - 1e-12);
  const mid = exposureCell({ ...CALM, main: { temp: -2 } }, 0).cell;
  assert.ok(width(mid) >= FORECAST_FLOOR * 2 - 1e-12, "away from the edges it is two-sided");
});

test("the band is clamped to the scale at both ends", () => {
  // ⚠️ A calm reading at a long horizon would otherwise produce a negative lower bound, and a
  // blizzard an upper bound above 1 — either of which breaks the ratio contract.
  const calmFar = exposureCell(CALM, 48 * HOUR).cell;
  assert.equal(calmFar.lo, 0);
  const blizzard = {
    main: { temp: -20 },
    wind: { speed: 45 },
    weather: [{ id: 602, main: "Snow" }],
    snow: { "1h": 10 },
    visibility: 100,
  };
  // ⚠️ This asserted `=== EXPOSURE_MAX`, and passed only because the horizon ceiling was still on
  // the donor's [0, 10] scale: 0.866 a side pushed any storm's upper bound past 1, so the clamp
  // always bound. With the ceiling rescaled the widest band is 0.035 + 0.087 a side and this
  // blizzard (exposure 0.805: no rain, and heat and ice cannot both be present) tops out at
  // 0.92 — inside the scale, which is the bound doing its job. The contract the clamp protects
  // is `hi <= EXPOSURE_MAX`, and that is what is asserted now, at any horizon.
  for (const h of [0, 48 * HOUR, Infinity]) {
    const c = exposureCell(blizzard, h).cell;
    assert.ok(c.hi <= EXPOSURE_MAX && c.lo >= 0, `[${c.lo}, ${c.hi}] left the scale at ${h}`);
  }
  assert.ok(exposureCell(blizzard, 48 * HOUR).cell.hi > 0.9);
});

test("a distant forecast is wider than a near one for the same weather", () => {
  const near = exposureCell(CALM, HOUR).cell;
  const far = exposureCell(CALM, 24 * HOUR).cell;
  assert.ok(width(far) > width(near));
});

// --- drivers --------------------------------------------------------------------

test("drivers come back as an array of names, strongest first", () => {
  // ⚠️ An array because that is what `journey.js` carries as `weatherDrivers` and what
  // `composeWorst` hands upward. A score map would not survive that path.
  const icyWind = {
    main: { temp: -4 },
    wind: { speed: 25 },
    weather: [{ id: 800 }],
    visibility: 10_000,
  };
  const drivers = namedDrivers(projectExposure(icyWind).scores);
  assert.ok(Array.isArray(drivers));
  assert.equal(drivers[0], "ice", "ice outweighs wind at these levels");
  assert.ok(drivers.includes("wind"));
});

test("calm weather names no driver at all", () => {
  // ⚠️ Not "rain, 0.0". Listing a driver that is not driving anything would overstate what was
  // observed, and the label would read as a warning when nothing is wrong.
  assert.equal(namedDrivers(projectExposure(CALM).scores), null);
  assert.equal(dominantDriver(projectExposure(CALM).scores), null);
});

test("the dominant driver is by weighted contribution, not raw score", () => {
  // ⭐ Heavy rain scores higher than light snow on the raw scale, but snow stops trains and rain
  // does not. Weighting is the whole point of ranking them.
  const both = {
    ...CALM,
    weather: [{ id: 500, main: "Rain" }, { id: 601, main: "Snow" }],
    rain: { "1h": 8 },
    snow: { "1h": 1 },
  };
  const { scores } = projectExposure(both);
  assert.equal(scores.rain, 1, "rain is at the top of its raw scale");
  assert.equal(scores.snow, 0.25, "snow is at a quarter of its");
  // ⚠️ 1 x 0.8 and 0.25 x 3.2 are both 0.8 - an exact tie, which is the honest place for the
  // boundary to sit. A hair either side decides it, and the raw scores never do.
  assert.equal(scores.rain * DRIVERS.rain.weight, scores.snow * DRIVERS.snow.weight);
  const lighter = projectExposure({ ...both, snow: { "1h": 0.9 } });
  assert.equal(dominantDriver(lighter.scores), "rain", "0.225 x 3.2 falls under 1 x 0.8");
  const heavier = projectExposure({ ...both, snow: { "1h": 1.1 } });
  assert.equal(dominantDriver(heavier.scores), "snow", "0.275 x 3.2 clears it");
});

// --- labels ---------------------------------------------------------------------

test("an unknown cell has no label rather than a reassuring one", () => {
  assert.equal(exposureLabel(unknown(EXPOSURE_UNIT)), null);
  assert.equal(exposureLabel(null), null);
});

test("a band straddling a boundary is labelled as a range", () => {
  // ⚠️ Reporting the midpoint's word would hide the straddle, and a hop called "mild" when it
  // might be "rough" has been described dishonestly.
  assert.equal(exposureLabel(cell(0.02, 0.05, EXPOSURE_UNIT)), "clear");
  assert.equal(exposureLabel(cell(0.05, 0.2, EXPOSURE_UNIT)), "clear-mild");
  assert.equal(exposureLabel(cell(0.05, 0.6, EXPOSURE_UNIT)), "clear-severe");
});

test("a label names its driver only when there is something to name", () => {
  assert.equal(exposureLabel(cell(0.3, 0.4, EXPOSURE_UNIT), ["ice"]), "rough · ice");
  assert.equal(exposureLabel(cell(0.01, 0.05, EXPOSURE_UNIT), ["rain"]), "clear");
  assert.equal(exposureLabel(cell(0.3, 0.4, EXPOSURE_UNIT), null), "rough");
  assert.equal(exposureLabel(cell(0.3, 0.4, EXPOSURE_UNIT), []), "rough");
});

// --- forecast lookup -------------------------------------------------------------

test("the nearest forecast entry to the arrival wins, not the nearest to now", () => {
  // ⭐ What matters is the weather when you get there.
  const list = [
    { dt: (T0 + 0) / 1000, main: { temp: 15 } },
    { dt: (T0 + 3 * HOUR) / 1000, main: { temp: 5 } },
    { dt: (T0 + 6 * HOUR) / 1000, main: { temp: -5 } },
  ];
  assert.equal(forecastAt(list, T0 + 5 * HOUR).main.temp, -5);
  assert.equal(forecastAt(list, T0 + HOUR).main.temp, 15);
});

test("an empty or malformed list yields no entry rather than throwing", () => {
  assert.equal(forecastAt([], T0), null);
  assert.equal(forecastAt(null, T0), null);
  assert.equal(forecastAt([{ nope: 1 }], T0), null);
  assert.equal(forecastAt([{ dt: T0 / 1000 }], NaN), null);
});

// --- the reading -----------------------------------------------------------------

test("with nothing at all the reading is unknown and says so", () => {
  const r = weatherReading({ now: at() });
  assert.ok(isUnknown(r.cell));
  assert.equal(r.source, "none");
  assert.equal(r.label, null);
  assert.equal(r.drivers, null);
});

test("a forecast entry is reported as a forecast", () => {
  const list = [{ dt: (T0 + 6 * HOUR) / 1000, ...CALM }];
  const r = weatherReading({ forecastList: list, arrivalMs: T0 + 6 * HOUR, now: at() });
  assert.equal(r.source, "forecast");
  assert.equal(r.horizonMs, 6 * HOUR);
});

test("current conditions standing in for a future arrival are labelled a proxy", () => {
  // ⭐ Provenance. A proxy is fine; a proxy mistaken for a measurement is not.
  const r = weatherReading({ observation: CALM, arrivalMs: T0 + 6 * HOUR, now: at() });
  assert.equal(r.source, "current-as-proxy");
});

test("a proxy pays the whole horizon and a forecast pays only the residual", () => {
  // ⚠️⚠️ The reason `source` is load-bearing rather than cosmetic. A forecast *for* the arrival
  // has already priced its own horizon error; current conditions have priced nothing, so the
  // full six hours is charged as widening. The proxy must come out visibly wider.
  const arrival = T0 + 6 * HOUR;
  const proxy = weatherReading({ observation: CALM, arrivalMs: arrival, now: at() });
  const forecast = weatherReading({
    forecastList: [{ dt: arrival / 1000, ...CALM }],
    arrivalMs: arrival,
    now: at(),
  });
  assert.ok(
    width(proxy.cell) > width(forecast.cell),
    `proxy ${width(proxy.cell)} should exceed forecast ${width(forecast.cell)}`
  );
  assert.equal(proxy.horizonMs, forecast.horizonMs, "both are the same distance ahead");
});

test("a forecast's residual horizon is capped at half a feed step", () => {
  // ⭐ The feed is 3-hourly, so the worst timing error is 90 minutes however far out the arrival
  // is. A week-out entry is not more wrongly *timed* than a 6h one.
  const far = weatherReading({
    forecastList: [{ dt: (T0 + 7 * 24 * HOUR) / 1000, ...CALM }],
    arrivalMs: T0 + 7 * 24 * HOUR,
    now: at(),
  });
  const near = weatherReading({
    forecastList: [{ dt: (T0 + 2 * HOUR) / 1000, ...CALM }],
    arrivalMs: T0 + 2 * HOUR,
    now: at(),
  });
  assert.ok(Math.abs(width(far.cell) - width(near.cell)) < 1e-9);
  assert.ok(FORECAST_STEP_MS / 2 === 90 * 60_000);
});

test("with no arrival time the reading is for now", () => {
  const r = weatherReading({ observation: CALM, now: at() });
  assert.equal(r.horizonMs, 0);
  assert.equal(r.source, "current-as-proxy");
});

test("an arrival in the past is not a negative horizon", () => {
  const r = weatherReading({ observation: CALM, arrivalMs: T0 - 5 * HOUR, now: at() });
  assert.equal(r.horizonMs, 0);
});

test("the reading explains itself, which is the point of surfacing weather at all", () => {
  const icy = { main: { temp: -5 }, wind: { speed: 3 }, weather: [{ id: 800 }], visibility: 9_000 };
  const r = weatherReading({ observation: icy, now: at() });
  assert.deepEqual(r.drivers[0], "ice");
  assert.match(r.label, /ice/);
  assert.ok(r.scores.ice > 0.8);
  assert.equal(r.missing, 0);
});

// --- the seam into journey.js ------------------------------------------------------

test("an exposure cell drops into a JourneyCell unchanged", () => {
  // ⭐⭐ The structural claim. If the [0,1] rescale were wrong, this is where it would show:
  // `journey.js` fixed `EXPOSURE_UNIT` as a ratio and its own tests use bands like 0.7-0.9.
  const icy = { main: { temp: -5 }, wind: { speed: 3 }, weather: [{ id: 800 }], visibility: 9_000 };
  const r = weatherReading({ observation: icy, now: at() });
  const jc = new JourneyCell("leg", { at: at() });
  jc.observe(
    evidence("weather", null, null, {
      stamp: r.stamp,
      weatherCell: r.cell,
      weatherDrivers: r.drivers,
    })
  );
  assert.equal(jc.weather.unit, EXPOSURE_UNIT);
  assert.deepEqual(jc.weatherDrivers, r.drivers);
  assert.ok(!isUnknown(jc.weather));
});

test("an absent forecast leaves the leg's weather unknown after folding", () => {
  // ⚠️ End to end: nothing observed here must still be nothing observed after it has passed
  // through the evidence machinery.
  const r = weatherReading({ now: at() });
  const jc = new JourneyCell("leg", { at: at() });
  jc.observe(evidence("weather", null, null, { stamp: r.stamp, weatherCell: r.cell }));
  assert.ok(isUnknown(jc.weather));
});

test("a reading adapts to the probe result shape", () => {
  const r = weatherReading({ observation: CALM, now: at() });
  const res = asProbeResult(r);
  assert.equal(res.ok, true);
  assert.equal(res.cell, r.cell);
  assert.equal(res.stamp, r.stamp);
  assert.equal(res.source, "current-as-proxy");
  assert.deepEqual(asProbeResult(null), { ok: false, reason: "no reading" });
});

// --- the scale: beta and the horizon ceiling live on [0, 1] too -----------------

/** A blizzard: hard frost, gale, heavy snow, no visibility. Every field present. */
const BLIZZARD = Object.freeze({
  main: { temp: -8 },
  wind: { speed: 24, gust: 32 },
  weather: [{ id: 602, main: "Snow" }],
  snow: { "1h": 6 },
  visibility: 400,
});

const legWith = (id, reading) => {
  const jc = new JourneyCell(id, { at: at() });
  jc.observe(
    evidence("weather", null, null, {
      stamp: reading.stamp,
      weatherCell: reading.cell,
      weatherDrivers: reading.drivers,
    })
  );
  return jc;
};

test("a clear day and a blizzard separate on the weather dimension", () => {
  // ⚠️ The regression this guards. Exposure was rescaled from the donor's [0, 10] to [0, 1] and
  // the separation floor was not: `DEFAULT_BETA.weather` stayed at 0.8, which on a unit range
  // asks for a gap of four fifths of everything there is. Measured before the fix: calm
  // [0.000, 0.035] against blizzard [0.770, 0.840], gap 0.735 — *not separated*, at zero
  // horizon, with every field present. The weather dimension could only ever decline.
  const calm = legWith("calm", weatherReading({ observation: CALM, now: at() }));
  const storm = legWith("storm", weatherReading({ observation: BLIZZARD, now: at() }));
  const s = surveyField([storm, calm], DEFAULT_BETA.weather, "weather", at());
  assert.equal(s.state, "convergent");
  assert.equal(s.leader, "calm");
  assert.equal(s.callWouldHelp, false);
});

test("they still separate from current conditions six hours ahead", () => {
  // ⚠️ The second half of the same miss. `HORIZON_SATURATION` kept the donor's number, sqrt(3)/2,
  // which on [0, 10] was 9% of the range and on [0, 1] is 87% of it: by six hours the widening
  // alone was 0.433 a side, calm read [0, 0.468], the blizzard [0.337, 1], and they overlapped.
  const arrivalMs = T0 + 6 * HOUR;
  const calm = legWith("calm", weatherReading({ observation: CALM, arrivalMs, now: at() }));
  const storm = legWith("storm", weatherReading({ observation: BLIZZARD, arrivalMs, now: at() }));
  const s = surveyField([storm, calm], DEFAULT_BETA.weather, "weather", at());
  assert.equal(s.state, "convergent");
  assert.equal(s.leader, "calm");
});

test("two fair days do not separate, so the floor is not merely small", () => {
  // ⭐ The other direction. A beta small enough to separate anything would be as useless as one
  // that separates nothing: 15 degrees and still against 17 degrees and a light breeze is not
  // a difference anyone should be routed on.
  const a = legWith("a", weatherReading({ observation: CALM, now: at() }));
  const b = legWith(
    "b",
    weatherReading({ observation: withMain({ main: { temp: 17 }, wind: { speed: 5 } }), now: at() })
  );
  const s = surveyField([a, b], DEFAULT_BETA.weather, "weather", at());
  assert.equal(s.state, "declined");
});

test("the horizon ceiling leaves room inside the scale", () => {
  // ⚠️ The ceiling is only a claim if it can bind. At sqrt(3)/2 it exceeded half the range, so
  // the clamp to [0, 1] always bound first and "bounded divergence" was untestable: every
  // far-horizon band was simply the whole scale. Below a half-range it is the corollary, not
  // the clamp, that limits a mid-scale forecast.
  assert.ok(FORECAST_FLOOR + HORIZON_SATURATION < EXPOSURE_MAX / 2);
  const far = exposureCell(withMain({ main: { temp: -2 }, wind: { speed: 21 } }), 1e15).cell;
  assert.ok(far.lo > 0 && far.hi < EXPOSURE_MAX, `[${far.lo}, ${far.hi}] hit the clamp`);
});

// ---------------------------------------------------------------------------
// The road profile
// ---------------------------------------------------------------------------

/** A day of heavy rain and nothing else: 20 C, light wind, 8 mm in the hour, clear visibility. */
const DOWNPOUR = {
  main: { temp: 20 },
  wind: { speed: 3 },
  rain: { "1h": 8 },
  visibility: 10_000,
  weather: [{ main: "Rain", id: 0 }],
};

test("the default profile is the rail one, so nothing that existed changes", () => {
  assert.equal(DRIVER_PROFILES.rail, DRIVERS);
  assert.deepEqual(projectExposure(DOWNPOUR), projectExposure(DOWNPOUR, DRIVERS));
  assert.deepEqual(exposureCell(DOWNPOUR, 0), exposureCell(DOWNPOUR, 0, DRIVERS));
});

test("heavy rain is a much larger share of exposure for a lorry than for a train", () => {
  // ⭐ The reason the second table exists. Same weather, same severity scores; what differs is
  // what that severity costs.
  const rail = projectExposure(DOWNPOUR, DRIVERS);
  const road = projectExposure(DOWNPOUR, ROAD_DRIVERS);
  assert.deepEqual(road.scores, rail.scores);
  assert.ok(road.exposure > rail.exposure * 2, `${road.exposure} vs ${rail.exposure}`);
});

test("the two profiles disagree about which of rain and wind is worse, in the stated direction", () => {
  const gale = { main: { temp: 20 }, wind: { speed: 26 }, visibility: 10_000, weather: [{ main: "Clouds", id: 0 }] };
  assert.ok(projectExposure(gale, DRIVERS).exposure > projectExposure(DOWNPOUR, DRIVERS).exposure);
  assert.ok(projectExposure(DOWNPOUR, ROAD_DRIVERS).exposure > projectExposure(gale, ROAD_DRIVERS).exposure);
});

test("a profile's exposure stays on the scale, and a clear day is zero under either", () => {
  const clear = { main: { temp: 20 }, wind: { speed: 2 }, visibility: 10_000, weather: [{ main: "Clouds", id: 0 }] };
  const worst = {
    main: { temp: -10 },
    wind: { speed: 40 },
    rain: { "1h": 50 },
    snow: { "1h": 50 },
    visibility: 0,
    weather: [{ main: "Snow", id: 0 }],
  };
  for (const profile of Object.values(DRIVER_PROFILES)) {
    assert.equal(projectExposure(clear, profile).exposure, 0);
    const e = projectExposure(worst, profile).exposure;
    assert.ok(e > 0.5 && e <= EXPOSURE_MAX, String(e));
  }
});

test("a reading names its drivers from the profile it was asked under", () => {
  const road = weatherReading({ observation: DOWNPOUR, now: at(), drivers: ROAD_DRIVERS });
  assert.equal(road.drivers[0], "rain");
  const rail = weatherReading({ observation: DOWNPOUR, now: at() });
  assert.ok(road.cell.lo > rail.cell.hi, "a downpour should separate road exposure from rail");
});

test("a downpour and a dry day separate on the road profile at the default weather beta", () => {
  const dry = { main: { temp: 20 }, wind: { speed: 2 }, visibility: 10_000, weather: [{ main: "Clouds", id: 0 }] };
  const a = legWith("wet", weatherReading({ observation: DOWNPOUR, now: at(), drivers: ROAD_DRIVERS }));
  const b = legWith("dry", weatherReading({ observation: dry, now: at(), drivers: ROAD_DRIVERS }));
  const s = surveyField([a, b], DEFAULT_BETA.weather, "weather", at());
  assert.equal(s.state, "convergent");
  assert.equal(s.leader, "dry");
});
