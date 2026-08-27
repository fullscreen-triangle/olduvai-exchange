/**
 * Probes: the one place in the tree that touches a network, and the tier boundary that decides
 * whether it should.
 *
 * # ⭐ The organising idea: infrastructure emitting for its own reasons is free
 *
 * A phone standing in a market receives GNSS, cell, and WiFi whether or not anyone asked. A
 * forecast already fetched for one point covers every point in its grid cell. Those signals cost
 * nothing at the margin, so a leg exhausts them **before** it spends anything:
 *
 * - **TIER 0 — free.** Signals already arriving, or already cached. No call, no key, no cent.
 * - **TIER 1 — metered.** A directions or matrix call, a live board, a fresh forecast.
 *
 * A leg escalates to tier 1 only when the free signals leave its cell too wide to separate from
 * a rival's. ⭐ That maps exactly onto this codebase's existing key gating: `tomtom.js` already
 * returns `{ok: false, reason: "no TOMTOM_API_KEY configured"}` rather than a degraded number,
 * which is the honest shape. A tier-1 probe with no key is **unavailable**, and the honest
 * result is an unknown cell.
 *
 * ⚠️ Tier is scheduling metadata and carries no weight in the calculus. A tier-1 answer is not
 * more true than a tier-0 one; it merely cost money. `tree.js` says the same thing at the seam.
 *
 * # ⚠️ What was NOT ported from the donor, and what replaces it
 *
 * Silk's `scheduleProbe` and `geometryProbe` resolve station ids against `network.js` — eleven
 * hardcoded German rail stations with a `CLASSES[cls].kmh` speed table. That table is the
 * `seed.rs` failure mode `tree.js`'s header names as the thing to avoid: numbers nobody can
 * point at a measurement for.
 *
 * ⭐ The *idea* survives and the table does not. A free prior from geometry, computed before any
 * call, is right — so `geometryProbe` here takes **coordinates from its caller** rather than
 * resolving an id, and takes its speed bracket as an explicit `{ fastKmh, slowKmh }` pair the
 * caller must state. The caller is then the one who has to justify the number, which is where
 * the justification belongs.
 *
 * # ⭐ The one genuine addition: probes in threes
 *
 * The donor's probes are a flat registry. `triangulate` is new here. Three independent probes of
 * one quantity either intersect to a point they all support, or they do not — and when they do
 * not, the disagreement is the measurement. Two probes that disagree cannot tell you which is
 * wrong; three can tell you that one is an outlier. See `triangulate`'s own note.
 *
 * # ⚠️ No clock
 *
 * Every donor probe called `stampNow()`. Here a provider is called with a `ctx` that **must**
 * carry `ctx.now`, and a probe that cannot find one throws rather than reading a clock. Same
 * rule as `cell.js`, `journey.js`, and `tree.js`; see `journey.js`'s header for why.
 */

import {
  UNIT,
  cell,
  fromFloor,
  unknown,
  isUnknown,
  width,
  intersect,
  stamp,
  HEADWAY_MS,
  DEFAULT_CLOCK_FLOOR_MS,
} from "./cell.js";

import { MINUTES, EXPOSURE_UNIT } from "./journey.js";

/** ⚠️ Scheduling metadata only. See the module header. */
export const TIER = Object.freeze({ FREE: 0, METERED: 1 });

/**
 * The speed of light, used to convert a position accuracy into a timing floor.
 *
 * ⭐ This is a genuine derivation rather than a fudge: a receiver's position error and its
 * timing error are related by exactly this constant. It is a *lower* bound, because it assumes
 * the whole position error is clock-driven when in practice geometry and multipath contribute.
 */
const C_METRES_PER_SEC = 299_792_458;

/**
 * Derive a timing floor, in ms, from a browser `GeolocationPosition.accuracy` in metres.
 *
 * ⚠️ A web app cannot reach raw GNSS measurements — the standard Geolocation API exposes only
 * position accuracy. This is a **proxy** for the constellation spread, not the spread itself,
 * and it is recorded as one rather than presented as a measurement of the clock.
 *
 * The light-time bound alone is far too small to matter at journey scale: a 5 m fix gives about
 * 1.7e-5 ms. What actually binds a schedule claim is how recently we observed, not how
 * precisely, so accuracy is also read as a quality proxy — 5 m is a fresh trustworthy fix, 500 m
 * is not — and the floor is the larger of the two, capped at the pessimistic default.
 */
export function receiverFloorFromAccuracy(accuracyMetres) {
  if (!Number.isFinite(accuracyMetres) || accuracyMetres <= 0) {
    return DEFAULT_CLOCK_FLOOR_MS;
  }
  const lightTimeMs = (accuracyMetres / C_METRES_PER_SEC) * 1000;
  const qualityMs = accuracyMetres * 20; // 5m -> 100ms, 500m -> 10s
  return Math.max(lightTimeMs, Math.min(qualityMs, DEFAULT_CLOCK_FLOOR_MS));
}

/**
 * Great-circle distance in km between two `{ latitude, longitude }` points.
 *
 * ⭐ Free, intrinsic, and always available: coordinates in, distance out, with no lookup table
 * and no API. This is what makes the geometry probe a tier-0 probe.
 */
export function greatCircleKm(a, b) {
  if (!a || !b) return NaN;
  const R = 6371.0088;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const la1 = toRad(a.latitude);
  const la2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Read `now` out of a probe context, or refuse.
 *
 * ⚠️ There is no fallback that reads a clock. A provider called without a moment cannot produce
 * a stamp, and a stamp invented at call time would make the same evidence log fold differently
 * on every run.
 */
function requireNow(ctx, who) {
  const now = ctx && ctx.now;
  if (!now || !Number.isFinite(now.tMs)) {
    throw new Error(`${who}: ctx.now is required - read the clock once and pass it down`);
  }
  return now;
}

/** A stamp at `ctx.now`'s moment but with a floor this probe can justify. */
const stampAt = (now, floorMs) => stamp(now.tMs, floorMs);

// ---------------------------------------------------------------------------
// TIER 0 — free
// ---------------------------------------------------------------------------

/**
 * A hop's own scheduled duration, from whatever schedule the caller already holds.
 *
 * ⭐ The floor is one block headway, and that is a **physical** constant rather than a chosen
 * tolerance: a scheduled departure is not a point in time, it is known to within the signalling
 * quantum. Nothing narrower is honest however precise the timetable looks.
 *
 * ⚠️ The donor derived the duration from a class speed table. Here `minutes` comes from the
 * caller, because the caller is the one holding the schedule and the one who can say where the
 * number came from.
 *
 * ⚠️ An unpriced hop yields an unknown price cell, never a zero. A missing fare is not a free
 * journey. Where a price *is* stated, its floor is 15% or one unit — a published fare is a
 * booking class, not a quote.
 */
export function scheduleProbe(hop) {
  return async (ctx) => {
    const now = requireNow(ctx, "scheduleProbe");
    if (!hop || !Number.isFinite(hop.minutes)) return null;
    const headwayMin = HEADWAY_MS / 60000;
    const priceCell =
      hop.price == null || !Number.isFinite(hop.price)
        ? unknown(UNIT.MONEY)
        : fromFloor(hop.price, Math.max(Math.abs(hop.price) * 0.15, 1), UNIT.MONEY);
    return {
      timeCell: fromFloor(hop.minutes, headwayMin, MINUTES),
      priceCell,
      stamp: stampAt(now, HEADWAY_MS),
    };
  };
}

/**
 * A free prior from geometry alone, before any call is made.
 *
 * ⭐ Nothing beats the great circle at the fastest plausible speed, and nothing sane is slower
 * than the great circle at the slowest. So this probe can only ever **widen a claim into
 * honesty** — it cannot invent a narrow band, and it cannot be wrong in the direction that
 * matters.
 *
 * ⚠️ `fastKmh` and `slowKmh` are the caller's to state and to justify. The donor read them from
 * a hardcoded class table; refusing to ship that table is the point, so this probe returns
 * `null` rather than reaching for a default when the bracket is absent.
 */
export function geometryProbe(fromCoord, toCoord, { fastKmh, slowKmh } = {}) {
  return async (ctx) => {
    const now = requireNow(ctx, "geometryProbe");
    const km = greatCircleKm(fromCoord, toCoord);
    if (!Number.isFinite(km)) return null;
    if (!Number.isFinite(fastKmh) || !Number.isFinite(slowKmh)) return null;
    if (fastKmh <= 0 || slowKmh <= 0 || slowKmh > fastKmh) return null;
    const fastest = (km / fastKmh) * 60;
    const slowest = (km / slowKmh) * 60;
    return {
      timeCell: cell(fastest, slowest, MINUTES),
      priceCell: unknown(UNIT.MONEY),
      stamp: stampAt(now, HEADWAY_MS),
      km,
    };
  };
}

/**
 * Whether the device is moving, as an offset band on the time claim.
 *
 * ⭐ A stationary device is a device whose next departure has not happened yet, so a claim about
 * arrival time is worth a few minutes less than it looks. Moving, the claim is what it is. The
 * accelerometer emits this whether or not anyone asked, which is what makes it tier 0.
 */
export function motionProbe(getMotionState) {
  return async (ctx) => {
    const now = requireNow(ctx, "motionProbe");
    const m = getMotionState ? getMotionState() : null;
    if (!m) return null;
    const widenMin = m.moving ? 0 : 5;
    return {
      timeCell: cell(-widenMin, widenMin, MINUTES),
      priceCell: unknown(UNIT.MONEY),
      stamp: stampAt(now, DEFAULT_CLOCK_FLOOR_MS),
    };
  };
}

/**
 * The device's own position fix, read as a timing floor.
 *
 * ⚠️ **An absent fix is not a failure and must not be silent.** No position means a wide band,
 * explicitly stated, rather than no evidence — the difference being that a stated wide band
 * competes in a ranking and loses honestly, where silence lets a rival claim look good by
 * comparison to nothing.
 */
export function gnssProbe(getPosition) {
  return async (ctx) => {
    const now = requireNow(ctx, "gnssProbe");
    const pos = getPosition ? await getPosition() : null;
    if (!pos || !Number.isFinite(pos.accuracy)) {
      return {
        timeCell: cell(-10, 10, MINUTES),
        priceCell: unknown(UNIT.MONEY),
        stamp: stampAt(now, DEFAULT_CLOCK_FLOOR_MS),
        position: null,
      };
    }
    const floorMs = receiverFloorFromAccuracy(pos.accuracy);
    const floorMin = floorMs / 60000;
    return {
      timeCell: cell(-floorMin, floorMin, MINUTES),
      priceCell: unknown(UNIT.MONEY),
      stamp: stampAt(now, floorMs),
      position: pos,
    };
  };
}

/**
 * The satellite geometry overhead, as a timing floor.
 *
 * ⭐ Note what happens with fewer than four satellites: the snapshot reports `solvable: false`,
 * the floor falls back to the pessimistic default, and the cell **widens**. Underground, the
 * system becomes less certain rather than silently wrong — which is CZML's availability
 * discipline expressed as behaviour rather than as a comment.
 *
 * `getSky` returns `{ solvable, floorMs, source }` or null.
 */
export function skyProbe(getSky) {
  return async (ctx) => {
    const now = requireNow(ctx, "skyProbe");
    const snap = getSky ? await getSky() : null;
    if (!snap) return null;
    const floorMs =
      snap.solvable && Number.isFinite(snap.floorMs) ? snap.floorMs : DEFAULT_CLOCK_FLOOR_MS;
    const floorMin = floorMs / 60000;
    return {
      timeCell: cell(-floorMin, floorMin, MINUTES),
      priceCell: unknown(UNIT.MONEY),
      stamp: stampAt(now, floorMs),
      sky: snap,
    };
  };
}

/**
 * A forecast already held, for a point inside a grid cell already fetched.
 *
 * ⭐ This is the sharpest instance of the tier-0 idea in the whole file. `openmeteo.js` resolves
 * to a grid of about 7.8 km, so **one** forecast call covers every point in that cell. The
 * second point asked about inside it is genuinely free: no marginal call, no marginal cent.
 *
 * ⚠️ **A miss is not an error.** It means the root must decide whether to escalate to the
 * metered probe, and that judgment is precisely what the root exists to exercise — so a miss
 * returns an all-unknown result rather than `null`, making the absence visible to the caller
 * instead of indistinguishable from a probe that was never run.
 */
export function cachedWeatherProbe(getCached, coord, arrivalMs) {
  return async (ctx) => {
    const now = requireNow(ctx, "cachedWeatherProbe");
    if (!coord || !Number.isFinite(coord.latitude) || !Number.isFinite(coord.longitude)) {
      return null;
    }
    const hit = getCached ? await getCached(coord.latitude, coord.longitude, arrivalMs) : null;
    if (!hit) {
      return {
        timeCell: unknown(MINUTES),
        priceCell: unknown(UNIT.MONEY),
        weatherCell: unknown(EXPOSURE_UNIT),
        stamp: stampAt(now, DEFAULT_CLOCK_FLOOR_MS),
        cached: false,
      };
    }
    return {
      timeCell: unknown(MINUTES),
      priceCell: unknown(UNIT.MONEY),
      weatherCell: hit.cell || unknown(EXPOSURE_UNIT),
      weatherDrivers: hit.drivers || null,
      stamp: hit.stamp || stampAt(now, DEFAULT_CLOCK_FLOOR_MS),
      cached: true,
    };
  };
}

// ---------------------------------------------------------------------------
// TIER 1 — metered
// ---------------------------------------------------------------------------

/**
 * A fresh forecast for a point no cached grid cell covers.
 *
 * ⚠️ **An unreachable forecast must never rank as good weather.** Every failure path here — a
 * thrown fetch, a `{ok: false}` from a missing key, a malformed body — lands on an all-unknown
 * result. Returning a benign default would let a route nobody could forecast outrank one that
 * was forecast and found fine.
 */
export function weatherProbe(fetchWeather, coord, arrivalMs) {
  return async (ctx) => {
    const now = requireNow(ctx, "weatherProbe");
    const blank = () => ({
      timeCell: unknown(MINUTES),
      priceCell: unknown(UNIT.MONEY),
      weatherCell: unknown(EXPOSURE_UNIT),
      stamp: stampAt(now, DEFAULT_CLOCK_FLOOR_MS),
      availability: null,
    });
    if (!coord || !Number.isFinite(coord.latitude) || !Number.isFinite(coord.longitude)) {
      return null;
    }
    try {
      const res = await fetchWeather(coord.latitude, coord.longitude, arrivalMs);
      // ⭐ `{ok: false, reason}` is the shape `tomtom.js` already returns for a missing key.
      // An unavailable provider is not a degraded one, and this is where that is honoured.
      if (!res || res.ok === false || !res.cell) return blank();
      return {
        timeCell: unknown(MINUTES),
        priceCell: unknown(UNIT.MONEY),
        weatherCell: res.cell,
        weatherDrivers: res.drivers || null,
        stamp: res.stamp || stampAt(now, DEFAULT_CLOCK_FLOOR_MS),
      };
    } catch {
      return blank();
    }
  };
}

/**
 * A live departure board: the delay against the timetable, as an offset band.
 *
 * ⚠️ The floor is one minute, not zero, because a board reports whole minutes and a delay
 * reported as 4 is somewhere in [3, 5]. Taking it as a point would let a live reading claim a
 * precision the display does not have.
 */
export function liveDepartureProbe(fetchDepartures, stopId) {
  return async (ctx) => {
    const now = requireNow(ctx, "liveDepartureProbe");
    const res = await fetchDepartures(stopId);
    if (!res || res.ok === false || !res.departures || !res.departures.length) return null;
    const d = res.departures[0];
    const delayMin = Number.isFinite(d.delayMin) ? d.delayMin : 0;
    return {
      timeCell: fromFloor(delayMin, 1.0, MINUTES),
      priceCell: unknown(UNIT.MONEY),
      stamp: stampAt(now, 60_000),
      // ⭐ A departure stops being evidence when it departs. CZML's window, carried through.
      availability:
        Number.isFinite(d.departsMs) && Number.isFinite(d.windowMs)
          ? { start: d.departsMs - d.windowMs, end: d.departsMs }
          : null,
    };
  };
}

/**
 * A routing matrix duration between two points.
 *
 * ⚠️ **Billing is sources x destinations**, so a caller must request only the pair whose cells
 * actually overlap. Requesting the full matrix "while we are here" is how a probe that was
 * supposed to break one tie pays for breaking none.
 *
 * ⚠️ And a matrix duration is **not** a synthesised intrinsic distance. Routing an intrinsic
 * metric through a paid oracle would forfeit its scaling claim outright. What a matrix answers
 * is the separation cost — what does this journey cost *without* this section — which is a
 * leave-one-out counterfactual and genuinely needs the lookup.
 */
export function matrixProbe(fetchMatrix, fromCoord, toCoord) {
  return async (ctx) => {
    const now = requireNow(ctx, "matrixProbe");
    const res = await fetchMatrix(fromCoord, toCoord);
    if (!res || res.ok === false) return null;
    const secs = Number.isFinite(res.durationSec)
      ? res.durationSec
      : res.durations && res.durations[0] && res.durations[0][1];
    if (!Number.isFinite(secs)) return null;
    return {
      timeCell: fromFloor(secs / 60, 2.0, MINUTES),
      priceCell: unknown(UNIT.MONEY),
      stamp: stampAt(now, 60_000),
    };
  };
}

// ---------------------------------------------------------------------------
// ⭐ Probes in threes
// ---------------------------------------------------------------------------

/**
 * The verdicts `triangulate` can return.
 *
 * - `AGREED` — all three intersect. The result is the intersection, which is narrower than any
 *   of them and supported by all of them.
 * - `OUTLIER` — exactly one disagrees with the other two, which still intersect. The result is
 *   the majority intersection and the dissenter is named.
 * - `SCATTERED` — no two agree, or two separate pairs disagree. ⚠️ The result is **unknown**.
 * - `INSUFFICIENT` — fewer than three usable answers came back.
 */
export const TRIANGLE = Object.freeze({
  AGREED: "agreed",
  OUTLIER: "outlier",
  SCATTERED: "scattered",
  INSUFFICIENT: "insufficient",
});

/**
 * Run three probes of one quantity and reconcile them.
 *
 * ⭐ **Why three and not two.** Two probes that disagree have told you only that one of them is
 * wrong, and no amount of arithmetic on the pair says which. Three can: if two intersect and the
 * third does not, the third is the outlier, and that is a *derived* conclusion rather than a
 * tie-break rule someone chose. This is the only structure in this file that is not in the
 * donor, and it is here because it is the smallest arrangement that turns disagreement into
 * information instead of into a coin toss.
 *
 * ⚠️ **A scatter yields unknown, deliberately.** Three sources that mutually disagree have
 * established that nobody knows, and the arithmetic that would rescue a number from them — a
 * mean, a median, the narrowest band — is exactly the arithmetic that would hide the fact. An
 * unknown composes, ranks, and never wins a separation test, which is the correct fate for a
 * quantity three independent looks could not pin down.
 *
 * ⚠️ Providers that return `null`, that throw, or that answer unknown do not count toward the
 * three. A probe that could not reach its API has not voted.
 *
 * @param {Array<Function>} providers three or more async `(ctx) => result|null`
 * @param {object} ctx passed through to each; must carry `now`
 * @param {string} dimension `"time"` (default), `"price"`, or `"weather"`
 * @returns {Promise<{verdict, cell, agreeing, outlier, answers}>}
 */
export async function triangulate(providers, ctx, dimension = "time") {
  const field = dimension === "price" ? "priceCell" : dimension === "weather" ? "weatherCell" : "timeCell";
  const blankUnit =
    dimension === "price" ? UNIT.MONEY : dimension === "weather" ? EXPOSURE_UNIT : MINUTES;

  const settled = await Promise.all(
    (providers || []).map(async (p, i) => {
      try {
        const r = await p(ctx);
        const c = r && r[field];
        if (!c || isUnknown(c)) return null;
        return { index: i, cell: c, result: r };
      } catch {
        return null;
      }
    })
  );
  const answers = settled.filter(Boolean);

  if (answers.length < 3) {
    return {
      verdict: TRIANGLE.INSUFFICIENT,
      cell: unknown(blankUnit),
      agreeing: answers.map((a) => a.index),
      outlier: null,
      answers,
    };
  }

  // ⭐ Unanimity first: an intersection all three support is narrower than any of them, and is
  // the only outcome that lets three probes buy more than one.
  const all = answers.reduce(
    (acc, a) => (acc === null ? null : intersect(acc, a.cell)),
    answers[0].cell
  );
  if (all !== null) {
    return {
      verdict: TRIANGLE.AGREED,
      cell: all,
      agreeing: answers.map((a) => a.index),
      outlier: null,
      answers,
    };
  }

  // Then: is there exactly one dissenter? Drop each in turn and see whether the rest agree.
  const majorities = [];
  for (let i = 0; i < answers.length; i += 1) {
    const rest = answers.filter((_, j) => j !== i);
    const merged = rest.reduce(
      (acc, a) => (acc === null ? null : intersect(acc, a.cell)),
      rest[0].cell
    );
    if (merged !== null) majorities.push({ dropped: answers[i], merged, rest });
  }

  // ⚠️ More than one candidate majority means the disagreement has no single culprit — dropping
  // any of several answers rescues the rest, so naming one would be arbitrary. That is a scatter.
  if (majorities.length !== 1) {
    return {
      verdict: TRIANGLE.SCATTERED,
      cell: unknown(blankUnit),
      agreeing: [],
      outlier: null,
      answers,
    };
  }

  const m = majorities[0];
  return {
    verdict: TRIANGLE.OUTLIER,
    cell: m.merged,
    agreeing: m.rest.map((a) => a.index),
    outlier: m.dropped.index,
    answers,
  };
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

/**
 * The probes available to a tree, keyed by name and split by tier.
 *
 * ⭐ Registration is where availability is decided **once**, at wiring time, rather than being
 * rediscovered inside every probe. A tier-1 provider whose key is absent should simply not be
 * registered; the root then sees a smaller metered set and escalates to what actually exists,
 * instead of spending a call to be told there is no key.
 */
export class ProbeRegistry {
  constructor() {
    this.probes = new Map();
  }

  /**
   * ⚠️ Re-registering a name throws. Two probes answering to one name means the tree's trace
   * cannot say which one produced a piece of evidence, and the trace is the thing that makes a
   * decision reviewable.
   */
  register(name, tier, provider) {
    if (this.probes.has(name)) throw new Error(`probe "${name}" already registered`);
    if (tier !== TIER.FREE && tier !== TIER.METERED) {
      throw new Error(`probe "${name}": tier must be 0 or 1`);
    }
    if (typeof provider !== "function") {
      throw new Error(`probe "${name}": provider must be a function`);
    }
    this.probes.set(name, { name, tier, provider });
    return this;
  }

  get(name) {
    const p = this.probes.get(name);
    if (!p) throw new Error(`unknown probe "${name}"`);
    return p;
  }

  has(name) {
    return this.probes.has(name);
  }

  /** Probes of a given tier — the free/metered split the root escalates across. */
  byTier(tier) {
    return [...this.probes.values()].filter((p) => p.tier === tier);
  }

  names() {
    return [...this.probes.keys()];
  }

  /** How wide the cheapest option is: how many probes cost nothing to run. */
  freeCount() {
    return this.byTier(TIER.FREE).length;
  }
}
