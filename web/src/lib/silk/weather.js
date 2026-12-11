/**
 * Weather as a ranking dimension.
 *
 * # ⭐ This is not a temperature readout
 *
 * Ranking journeys on "temperature" is meaningless: is 2°C better or worse than 25°C? It depends
 * entirely on what you are doing. What actually ranks — what makes one onward hop preferable to
 * another — is **disruption exposure**: how likely is this leg to strand you, slow you, or make
 * the wait unpleasant.
 *
 * Exposure is a scalar cost, lower-is-better, exactly like time and price. So it drops into
 * `rankByCell` with no special case, and the root ranks on it with the machinery it already has.
 * That is the whole reason for projecting a five-field forecast down to one number.
 *
 * ⚠️ And it is a band, never a point. A forecast is an estimate; the honest representation is an
 * interval whose width is the forecast's own uncertainty. A forecast we do not have is
 * `unknown()` — infinitely wide, ranks, composes, never wins. Nothing here ever invents weather
 * to break a tie.
 *
 * # ⭐ The horizon rule, and why it is bounded
 *
 * The obvious model is "a 6h forecast is wider than a 1h forecast, and it keeps widening" —
 * exponential error growth, the Lorenz picture.
 *
 * The papers behind this repo explicitly deny that. From
 * `cynegeticus/publications/weather-prediction/ober-atmos-scripting.tex`:
 *
 * - `:78` — *"the maximum categorical distance is sqrt(3) (diameter of the [0,1]^3 cube),
 *   PREVENTING UNBOUNDED ERROR GROWTH."*
 * - `:305` — Corollary (Zero Lyapunov Exponent): *"lambda_partition <= ... = 0. The system is
 *   non-chaotic."*
 *
 * Under partition dynamics the state lives in a bounded categorical cube, so forecast divergence
 * **saturates** rather than diverging. Implemented literally: horizon widening approaches
 * `HORIZON_SATURATION` asymptotically and never exceeds it.
 *
 * This is a real commitment rather than a convenience, and it is falsifiable: if long-horizon
 * forecasts here turn out to degrade without bound, this constant is wrong and the corollary with
 * it. Keeping the two connected is the point — the alternative is code that quietly contradicts
 * its own papers.
 *
 * ⚠️ Note this differs from the staleness widening in `cell.js`, which is unbounded. The
 * distinction is real: an **old observation** decays without limit, because we learn nothing more
 * as it ages, while a **forward forecast** is bounded by the dynamics. Different physics,
 * different rule.
 *
 * # ⚠️ Three departures from the donor
 *
 * 1. **No clock.** `weatherReading` takes a required `now`, as everything else in this directory
 *    does. The donor called `stampNow()` and defaulted `nowMs` to `Date.now()`.
 * 2. **Exposure is on [0, 1], not [0, 10].** `journey.js` already fixed `EXPOSURE_UNIT` as
 *    `UNIT.RATIO` and its tests carry cells like `0.7-0.9`. A ratio is also the honest shape: it
 *    is a fraction of the worst disruption the drivers can describe, not a measurement in some
 *    unit. `EXPOSURE_UNIT` is imported rather than redeclared so the two files cannot drift.
 * 3. **Drivers come back as a sorted array of names, not a map of scores.** `journey.js` carries
 *    `weatherDrivers` as an array and `composeWorst` hands the dominating leg's array upward. The
 *    scores stay available on the reading for anyone who wants them.
 */

import { UNIT, cell, unknown, isUnknown } from "./cell.js";
import { EXPOSURE_UNIT } from "./journey.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Exposure is dimensionless on [0, 1] — a ranking coordinate rather than a physical unit, which
 * is why it carries `UNIT.RATIO` so `compose` refuses to mix it with minutes or euros.
 */
export const EXPOSURE_MAX = 1;

/**
 * The bounded-divergence ceiling.
 *
 * ⭐ sqrt(3) is the diameter of the unit categorical cube (`ober-atmos-scripting.tex:78`), the
 * most a forecast can be wrong by under partition dynamics. Halved because the widening is
 * applied to each side of the band, and divided by ten for the scale — see below.
 *
 * ⚠️ **This was `sqrt(3) / 2`, the donor's number on the donor's scale.** There exposure ran
 * over [0, 10], so 0.866 a side was 9% of the range. Departure 2 in this file's header moved
 * exposure onto [0, 1] and divided `FORECAST_FLOOR`, the missing-field widening and the label
 * thresholds by ten; this constant was missed, and the comment was reworded to say the cube's
 * diameter applies "on the [0, 1] exposure range" directly.
 *
 * It cannot, and the reason is checkable rather than a matter of reading the paper differently.
 * A ceiling of 0.866 a side is wider than half the scale, so the clamp to [0, 1] in
 * `exposureCell` always binds before the ceiling does: every far-horizon band is the whole
 * range, and "divergence saturates" is indistinguishable from "divergence is unbounded and we
 * clipped it". The header calls this constant *falsifiable*; at 0.866 it was not. Measured at
 * six hours from current conditions: widening 0.433 a side, a calm day `[0, 0.468]`, a blizzard
 * `[0.337, 1]` — overlapping, so the weather dimension declined between the two cases it most
 * exists to tell apart.
 *
 * ⭐ At `sqrt(3) / 20` the ratio to the range is the donor's again, the widest possible band is
 * `FORECAST_FLOOR + 0.087` a side, and a mid-scale forecast at any horizon stays strictly inside
 * the scale — so the bound, not the clamp, is what limits it. `weather.test.mjs` asserts that.
 */
export const HORIZON_SATURATION = Math.sqrt(3) / 20;

/**
 * Horizon at which widening reaches half its ceiling.
 *
 * ~6h: forecasts are noticeably softer by the afternoon, and are not much softer again by day 3.
 * That second clause is the saturation, stated as an observation about forecasts rather than as a
 * property of this formula.
 */
export const HORIZON_HALF_MS = 6 * 3600_000;

/**
 * Floor on any forecast band.
 *
 * ⭐ No forecast is exact. This is the same role `MIN_HALF_WIDTH` plays in `cell.js` and
 * `HEADWAY_MS` plays for schedules: a floor set by the thing being measured, not a tolerance
 * somebody picked to make the output look tidy.
 */
export const FORECAST_FLOOR = 0.035;

/**
 * The forecast feed's own granularity: 3-hourly steps.
 *
 * ⭐ This bounds how wrong the nearest-entry lookup can be about **timing**: at worst an arrival
 * falls midway between two steps, so the residual horizon is half a step. Measured from the feed
 * rather than chosen.
 */
export const FORECAST_STEP_MS = 3 * 3600_000;

/**
 * Weights over the disruption drivers.
 *
 * ⚠️ These are **estimated, not derived**, and rail-specific on purpose. Snow and ice dominate
 * because they stop rail traffic outright; heat matters because of speed restrictions; wind
 * matters for exposed viaducts and overhead lines. Rain is weighted low because ordinary rain
 * barely affects trains, even though it dominates every consumer weather app.
 *
 * ⭐ What is *not* estimated is the band structure around them. A wrong weight moves a midpoint
 * inside a band that was honestly wide to begin with; it cannot manufacture a confident answer.
 * That asymmetry is why a guessed weight is tolerable here and a guessed width would not be.
 */
export const DRIVERS = Object.freeze({
  snow: { weight: 3.2, why: "stops rail outright" },
  ice: { weight: 3.0, why: "points freeze, conductor rail fails" },
  wind: { weight: 2.0, why: "overhead line and exposed viaducts" },
  heat: { weight: 1.4, why: "speed restrictions on rail" },
  fog: { weight: 0.9, why: "signalling margins, not stoppage" },
  rain: { weight: 0.8, why: "mostly a comfort issue for rail" },
});

/**
 * The same six drivers, weighted for a loaded lorry on rural roads.
 *
 * # ⭐ Why a second table, rather than reusing the rail one for the transport rail
 *
 * The weights above say what each kind of weather costs *a train*, and the note beside them is
 * candid that this is deliberate: *"Rain is weighted low because ordinary rain barely affects
 * trains."* For produce on an unsealed road that sentence is backwards. Rain is what closes
 * the road — a drift floods, a black-cotton stretch ruts until nothing loaded gets through —
 * and heat, which costs a train a speed restriction, costs an unrefrigerated load of tomatoes
 * the load. Ranking two haulage routes with the rail weights would call a storm-bound route
 * "mild" and say so with a band around it.
 *
 * ⚠️ **These are estimated, not derived — exactly as the rail weights are — and nothing here
 * has been measured against a haul.** The `why` strings say what each number is standing in
 * for. What `notes/24` §4.1 says of route times applies to these too: the honest replacement is
 * observed outcomes on the participant's own lanes, which the Tracks rail can begin to supply.
 *
 * ⚠️ **Only the weights differ; the severity scales are shared.** `projectExposure` still
 * scores rain on 0–8 mm/h, wind on 12–30 m/s, heat from 30 °C. Those scales describe how bad
 * the weather is, the weights describe what that badness costs a given kind of vehicle, and
 * keeping one set of scales means a "severe" day is the same day under either profile. A reader
 * comparing the two is comparing consequences, not two definitions of rain.
 */
export const ROAD_DRIVERS = Object.freeze({
  rain: { weight: 2.6, why: "unsealed roads rut and close; drifts flood" },
  snow: { weight: 3.0, why: "closes roads outright where it falls" },
  ice: { weight: 3.0, why: "a loaded vehicle cannot hold a grade" },
  heat: { weight: 2.2, why: "perishables in an unrefrigerated load" },
  fog: { weight: 1.6, why: "unlit roads, livestock and pedestrians on them" },
  wind: { weight: 1.2, why: "high-sided and sheeted loads" },
});

/** The profiles a caller may ask for, by name. `rail` is the default everywhere. */
export const DRIVER_PROFILES = Object.freeze({ rail: DRIVERS, road: ROAD_DRIVERS });

const maxWeight = (drivers) => Object.values(drivers).reduce((s, d) => s + d.weight, 0);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Below this a "dominant" driver is noise, and naming it would overstate what was seen. */
const DRIVER_NOISE_FLOOR = 0.025;

// ---------------------------------------------------------------------------
// Projection: five weather fields down to one ranking coordinate
// ---------------------------------------------------------------------------

/**
 * Project a weather observation onto the exposure scalar.
 *
 * Accepts the OpenWeather-shaped record (`main`, `wind`, `weather[]`, optional `rain`/`snow`,
 * `visibility`) and is tolerant of missing fields — a partial forecast is normal and must degrade
 * to a **wider band**, never to a throw and never to a default.
 *
 * ⚠️ `missing` is returned rather than swallowed. Reporting what was absent, instead of
 * substituting a plausible value for it, is the same provenance discipline the probes follow: a
 * silently substituted default is how a positioning system ends up citing itself.
 *
 * @returns {{exposure: number|null, scores: object, missing: number}}
 */
export function projectExposure(obs, drivers = DRIVERS) {
  if (!obs) return { exposure: null, scores: {}, missing: 6 };

  const main = obs.main || {};
  const wind = obs.wind || {};
  const conditions = Array.isArray(obs.weather) ? obs.weather : [];
  const codes = conditions.map((c) => (c && c.main ? String(c.main).toLowerCase() : ""));
  const ids = conditions.map((c) => (c && Number.isFinite(c.id) ? c.id : 0));

  let missing = 0;
  const scores = {};

  // --- temperature: heat and ice are opposite tails of one field ---
  const tempC = Number.isFinite(main.temp) ? main.temp : null;
  if (tempC == null) {
    missing += 1;
    scores.heat = 0;
    scores.ice = 0;
  } else {
    // Heat restrictions begin around 30°C and bite hard by 38°C.
    scores.heat = clamp((tempC - 30) / 8, 0, 1);
    // Ice risk rises below +2°C and is total by -6°C.
    scores.ice = clamp((2 - tempC) / 8, 0, 1);
  }

  // --- wind ---
  const windMs = Number.isFinite(wind.speed) ? wind.speed : null;
  if (windMs == null) {
    missing += 1;
    scores.wind = 0;
  } else {
    // Gusts matter more than the mean, so take whichever is reported higher.
    const gust = Number.isFinite(wind.gust) ? wind.gust : windMs;
    const effective = Math.max(windMs, gust);
    // Speed restrictions start around 20 m/s; lines close nearer 30 m/s.
    scores.wind = clamp((effective - 12) / 18, 0, 1);
  }

  // --- precipitation ---
  const rainMm = obs.rain ? obs.rain["1h"] ?? obs.rain["3h"] ?? 0 : 0;
  const snowMm = obs.snow ? obs.snow["1h"] ?? obs.snow["3h"] ?? 0 : 0;
  const hasRainCode = codes.some((c) => c === "rain" || c === "drizzle" || c === "thunderstorm");
  const hasSnowCode = codes.some((c) => c === "snow");

  if (!obs.rain && !obs.snow && !conditions.length) missing += 1;

  scores.rain = clamp(rainMm / 8, 0, 1);
  if (hasRainCode && scores.rain === 0) scores.rain = 0.3; // coded but unquantified
  scores.snow = clamp(snowMm / 4, 0, 1);
  if (hasSnowCode && scores.snow === 0) scores.snow = 0.5;

  // Thunderstorms carry lightning risk to overhead lines beyond what the rainfall says.
  if (ids.some((id) => id >= 200 && id < 300)) {
    scores.wind = Math.max(scores.wind, 0.45);
  }

  // --- visibility ---
  const vis = Number.isFinite(obs.visibility) ? obs.visibility : null;
  const hasFogCode = codes.some((c) => c === "fog" || c === "mist" || c === "haze");
  if (vis == null && !conditions.length) {
    missing += 1;
    scores.fog = 0;
  } else if (vis == null) {
    scores.fog = hasFogCode ? 0.4 : 0;
  } else {
    // 10 km is the feed's "clear" ceiling; below 1 km is genuinely bad.
    scores.fog = clamp((10_000 - vis) / 9_000, 0, 1);
  }

  let sum = 0;
  for (const [k, spec] of Object.entries(drivers)) sum += (scores[k] || 0) * spec.weight;
  const exposure = (sum / maxWeight(drivers)) * EXPOSURE_MAX;

  return { exposure: clamp(exposure, 0, EXPOSURE_MAX), scores, missing };
}

// ---------------------------------------------------------------------------
// The band
// ---------------------------------------------------------------------------

/**
 * Bounded horizon widening. See the module header on the zero-Lyapunov corollary.
 *
 * ⭐ Saturating, **not** exponential: `h / (h + half)` approaches 1 asymptotically, so the
 * widening approaches `HORIZON_SATURATION` and never exceeds it. A forecast ten days out is wider
 * than one an hour out, by a bounded factor.
 */
export function horizonWidening(horizonMs) {
  if (Number.isNaN(horizonMs) || horizonMs == null) return 0;
  if (horizonMs <= 0) return 0;
  // An unbounded horizon saturates rather than vanishing. Falling through to zero here would
  // have read an infinitely distant arrival as perfectly certain, which is the zero-for-unknown
  // confusion this whole file exists to refuse.
  if (!Number.isFinite(horizonMs)) return HORIZON_SATURATION;
  return HORIZON_SATURATION * (horizonMs / (horizonMs + HORIZON_HALF_MS));
}

/**
 * Build the exposure cell for one observation at one horizon.
 *
 * ⚠️ A null observation returns `unknown()`, **not zero**. Zero exposure means "measured, and it
 * is fine"; unknown means "we did not look". Conflating them would rank an unobserved station as
 * the best possible weather, which is the single most dangerous defect available in this design.
 *
 * Three sources of width, all of them real:
 * - the forecast floor — no forecast is exact;
 * - the horizon — bounded, per the corollary;
 * - the missing fields — absent data widens rather than defaults.
 */
export function exposureCell(obs, horizonMs = 0, drivers = DRIVERS) {
  const { exposure, scores, missing } = projectExposure(obs, drivers);
  if (exposure == null) {
    return { cell: unknown(EXPOSURE_UNIT), scores: {}, drivers: null, missing };
  }

  const beta = FORECAST_FLOOR + horizonWidening(horizonMs) + missing * 0.04;

  return {
    cell: cell(
      Math.max(0, exposure - beta),
      Math.min(EXPOSURE_MAX, exposure + beta),
      EXPOSURE_UNIT
    ),
    scores,
    drivers: namedDrivers(scores, drivers),
    missing,
  };
}

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------

/**
 * The drivers actually doing the work, strongest first.
 *
 * ⭐ An array of names rather than the donor's score map, because that is what `journey.js`
 * carries and what `composeWorst` hands upward. Below `DRIVER_NOISE_FLOOR` a driver is noise and
 * naming it would overstate what was observed, so it is dropped rather than listed at zero.
 */
export function namedDrivers(scores, drivers = DRIVERS) {
  if (!scores) return null;
  const ranked = Object.entries(drivers)
    .map(([k, spec]) => [k, (scores[k] || 0) * spec.weight])
    .filter(([, score]) => score > DRIVER_NOISE_FLOOR)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);
  return ranked.length ? ranked : null;
}

/** The single dominant driver, for the one-word label a hop row can show. */
export function dominantDriver(scores, drivers = DRIVERS) {
  const named = namedDrivers(scores, drivers);
  return named ? named[0] : null;
}

/**
 * A short human label for an exposure cell.
 *
 * ⚠️ Bands, not points — so the label describes the **whole band** and says so when the band
 * straddles a boundary, rather than picking the midpoint's word and hiding the straddle. A hop
 * reported as "mild" when it might be "rough" has been described dishonestly.
 */
export function exposureLabel(c, drivers = null) {
  if (!c || isUnknown(c)) return null;
  const band = (v) => (v < 0.12 ? 0 : v < 0.28 ? 1 : v < 0.5 ? 2 : 3);
  const words = ["clear", "mild", "rough", "severe"];
  const lo = band(c.lo);
  const hi = band(c.hi);
  const word = lo === hi ? words[lo] : `${words[lo]}-${words[hi]}`;
  const driver = Array.isArray(drivers) && drivers.length ? drivers[0] : null;
  return driver && hi > 0 ? `${word} · ${driver}` : word;
}

/**
 * Pick the forecast entry nearest an arrival time.
 *
 * ⭐ What matters is the weather **when you get there**, not when you asked. Entries carry `dt` in
 * seconds, as the feed reports it.
 */
export function forecastAt(list, atMs) {
  if (!Array.isArray(list) || !list.length || !Number.isFinite(atMs)) return null;
  let best = null;
  let bestGap = Infinity;
  for (const entry of list) {
    const t = entry && Number.isFinite(entry.dt) ? entry.dt * 1000 : null;
    if (t == null) continue;
    const gap = Math.abs(t - atMs);
    if (gap < bestGap) {
      bestGap = gap;
      best = entry;
    }
  }
  return best;
}

/**
 * The full weather reading for one place at one arrival time.
 *
 * ⚠️ `now` is a required stamp. See `journey.js`'s header — a reading that read the wall clock
 * would make a board a function of when it was drawn, and the same evidence log would stop
 * producing the same board.
 *
 * ⭐ Returns everything the UI needs to *explain* the number, which is the point of surfacing
 * weather at all: a traveller choosing between two hops wants to know it is snow at one and wind
 * at the other, not that one scored 0.41.
 *
 * ⚠️ `source` is provenance and is load-bearing. A forecast entry is **for** the arrival time and
 * already carries the model's own horizon error, so the residual gap is at most half a step.
 * Current conditions used as a proxy carry no forward information at all, so the whole horizon has
 * to be paid for as widening. Same saturating rule either way; only the horizon fed to it differs.
 * A proxy is fine; a proxy mistaken for a measurement is not.
 */
export function weatherReading({
  observation = null,
  forecastList = null,
  arrivalMs = null,
  now = null,
  drivers: profile = DRIVERS,
} = {}) {
  if (!now || !Number.isFinite(now.tMs)) {
    throw new Error("weatherReading: `now` is required - read the clock once and pass it down");
  }
  const at = Number.isFinite(arrivalMs) ? arrivalMs : now.tMs;
  const horizonMs = Math.max(0, at - now.tMs);

  const entry = forecastList ? forecastAt(forecastList, at) : null;
  const obs = entry || observation;

  const effHorizon = entry ? Math.min(horizonMs, FORECAST_STEP_MS / 2) : horizonMs;
  const { cell: c, scores, drivers, missing } = exposureCell(obs, effHorizon, profile);

  return {
    cell: c,
    drivers,
    scores,
    missing,
    horizonMs,
    label: exposureLabel(c, drivers),
    source: entry ? "forecast" : observation ? "current-as-proxy" : "none",
    stamp: now,
  };
}

/**
 * Adapt a reading into the `{ok, cell, drivers, stamp}` shape `weatherProbe` expects.
 *
 * ⭐ The seam between this file and `probes.js`. Keeping it here rather than in `probes.js` means
 * the probe stays ignorant of what a forecast looks like, and a second forecast provider can be
 * wired in by writing another adapter rather than by editing the probe.
 */
export function asProbeResult(reading) {
  if (!reading) return { ok: false, reason: "no reading" };
  return {
    ok: true,
    cell: reading.cell,
    drivers: reading.drivers,
    label: reading.label,
    source: reading.source,
    stamp: reading.stamp,
  };
}
