/**
 * Haulage: the hop gradient, and a router's answer as a band.
 *
 * # ⭐ What "Silk's shortest path" is, ported as what it is
 *
 * `notes/40-framework-implementation.md` §3.1: *"It is not Dijkstra on a static graph. It is the
 * hop gradient in `network.js` — descend residual distance to target — ranked by the cell
 * algebra, so a route wins only when its cell is separated from the runner-up."*
 *
 * So there are two halves, and they live in different files on purpose:
 *
 *   - **Which hops are candidates** — `nextHops` below. Geometry only: a stop qualifies if
 *     going there leaves less distance to the target than there is now.
 *   - **Which candidate wins** — not here. `journey.js:surveyField` ranks cells and declines
 *     when they overlap; `root.js` decides where to spend a probe to pull them apart.
 *
 * ⚠️ `nextHops` therefore **sorts but does not choose**. The order it returns — most progress
 * first — is a reading order for a list, and nothing downstream may treat its first element as
 * a recommendation. A hop that gains 40 km over a washed-out road is worse than one that gains
 * 30 over a sealed one, and only the cells know that.
 *
 * # ⚠️ What was not carried from the donor, and what replaces it
 *
 * **The station table.** The donor resolved ids against eleven hardcoded German rail stations.
 * *Replaced by:* the caller passes stops with coordinates — from the catalogue the BFF queries
 * (`lib/api/places.js`), from the aerodromes the engine already folds, or a place the
 * participant named. No coordinate literal appears in this file, for the reason
 * `notes/42` §3.4 gives for dropping the terrain donor's presets.
 *
 * **The 1 km "meaningful progress" rule.** The donor hid any hop that gained less than
 * `1.0` km, a number with no source. *Replaced by:* `floorKm`, which the caller must state and
 * which has an obvious honest value — **how well the origin is known**. A hop that gains less
 * than the position's own sigma is not distinguishable from no progress at all: the
 * participant may already be past it. That turns an authored threshold into the uncertainty the
 * engine already carries.
 *
 * **Speed classes.** The donor's `CLASSES[cls].kmh` table priced every hop's time from its
 * train class. *Replaced by:* `probes.js:geometryProbe`, which takes a `{slowKmh, fastKmh}`
 * bracket from its caller, and `routeProbe` here, which asks a router.
 *
 * # ⚠️ No clock, no RNG, no I/O
 *
 * `routeProbe` returns a provider that is *called with* `ctx.now` and *calls* an injected
 * fetcher. Nothing in this file reads a clock or a network on its own.
 */

import { UNIT, cell, unknown, stamp } from "./cell.js";
import { MINUTES } from "./journey.js";
import { greatCircleKm } from "./probes.js";

const isCoord = (p) =>
  p != null && Number.isFinite(p.latitude) && Number.isFinite(p.longitude);

/**
 * The hops from `origin` that move toward `target`.
 *
 * `stops` are `{ id, name, kind, latitude, longitude, … }`; whatever else a stop carries is
 * returned untouched on `hop.stop`. Each hop is
 * `{ stop, segmentKm, progressKm, remainingKm, directness }`:
 *
 *   - `segmentKm` — origin to the stop;
 *   - `remainingKm` — the stop to the target;
 *   - `progressKm` — how much closer the target is from the stop than from here;
 *   - `directness` — `progressKm / segmentKm`, in `(0, 1]`. 1 is a stop exactly on the line to
 *     the target; 0.1 is ten kilometres driven for each one gained.
 *
 * ⚠️ All four are **great-circle** figures. They are the free prior — what can be said before
 * any call — and a road between the same two points is longer. Nothing here is a driving
 * distance, and the page that shows these labels them.
 *
 * ⚠️ `floorKm` is required unless `permissive`. There is no default because the honest value
 * is the caller's position sigma, and a default would be the donor's `1.0` under another name.
 * Called without it, this throws — a quiet fallback would hide or show hops by a rule nobody
 * stated.
 *
 * ⭐ `permissive` keeps every hop with positive progress, however small. The donor's two views
 * survive as that one switch: the curated list, and the list where the participant decides.
 */
export function nextHops(origin, target, stops, { floorKm, permissive = false, minSegmentKm = 0 } = {}) {
  if (!isCoord(origin) || !isCoord(target)) return [];
  if (!permissive && !(floorKm >= 0)) {
    throw new Error(
      "nextHops: `floorKm` is required - pass the origin's position sigma, or ask for `permissive`"
    );
  }

  const here = greatCircleKm(origin, target);
  if (!(here > 0)) return [];
  const floor = permissive ? 0 : floorKm;

  const hops = [];
  for (const stop of stops ?? []) {
    if (!isCoord(stop)) continue;
    const segmentKm = greatCircleKm(origin, stop);
    const remainingKm = greatCircleKm(stop, target);
    const progressKm = here - remainingKm;
    // ⚠️ Strictly greater: a hop that gains exactly the floor is not distinguishable from one
    // that gains nothing, which is what the floor means.
    if (!(progressKm > floor)) continue;
    // A stop at the origin is not a hop. `segmentKm` of zero would also make directness
    // infinite, which is one more way for a degenerate row to sort first.
    if (!(segmentKm > 0) || segmentKm < minSegmentKm) continue;
    hops.push({
      stop,
      segmentKm,
      progressKm,
      remainingKm,
      directness: Math.min(1, progressKm / segmentKm),
    });
  }

  // ⚠️ Ties broken by id, so the same stops in a different input order give the same list. A
  // board that reshuffled itself on each fetch would look like new information.
  hops.sort(
    (a, b) =>
      b.progressKm - a.progressKm || String(a.stop.id).localeCompare(String(b.stop.id))
  );
  return hops;
}

/**
 * A router's summary as a time cell, in minutes.
 *
 * `route` is the shape `lib/api/routing.js` returns: `travel_s` and, where the provider had
 * them, `no_traffic_s`, `historic_s` and `live_s`.
 *
 * # ⭐ The band is the provider's spread, floored
 *
 * The four estimates bracket what the provider thinks the road can do: free flow at one end,
 * live incidents at the other. Their hull is the band, and it is not authored — it comes from
 * the provider's data for this road at this hour.
 *
 * ⚠️ **But the hull alone is not enough, and the first live call showed why.** Harare to
 * Bulawayo, 432 km, at midnight: all four estimates came back `22871` seconds. A hull of four
 * equal numbers is a point, and a point wins every separation test it enters — so the road the
 * provider knew *least* about (no probe data, hence no variation) would have ranked as the most
 * certain route on the board. `cell.js:fromFloor` refuses a zero floor for exactly this reason.
 *
 * So the band is widened to at least `relativeFloor` of the best estimate either side. That
 * number **is** authored, and is required rather than defaulted so the caller has to state it
 * where a reader can see it. `notes/24` §4.1 names what should replace it: *"observed variance
 * on your actual lanes"* — which is what the Tracks rail measures, one recorded haul at a time.
 *
 * Returns `unknown(MINUTES)` when there is no usable estimate or no stated floor. An unknown
 * composes and ranks and never wins, which is the right fate for a leg nobody could route.
 */
export function routeTimeCell(route, { relativeFloor } = {}) {
  if (!route || !(relativeFloor > 0)) return unknown(MINUTES);
  const best = route.travel_s;
  if (!Number.isFinite(best) || best <= 0) return unknown(MINUTES);

  const estimates = [best, route.no_traffic_s, route.historic_s, route.live_s].filter(
    (s) => Number.isFinite(s) && s > 0
  );
  const floor = best * relativeFloor;
  const lo = Math.min(...estimates, best - floor);
  const hi = Math.max(...estimates, best + floor);
  return cell(Math.max(0, lo) / 60, hi / 60, MINUTES);
}

/**
 * Whether the band's width came from the provider or from the floor.
 *
 * ⭐ Worth a function because it is the difference between two sentences the page must not
 * confuse: *"the provider's own estimates range this widely"* and *"the provider gave one number
 * and this is the margin we put round it"*. Returns `"provider"`, `"floor"`, or `null` when
 * there is no band to describe.
 */
export function routeWidthSource(route, { relativeFloor } = {}) {
  if (!route || !(relativeFloor > 0) || !Number.isFinite(route.travel_s)) return null;
  const estimates = [route.travel_s, route.no_traffic_s, route.historic_s, route.live_s].filter(
    (s) => Number.isFinite(s) && s > 0
  );
  // ⚠️ Compared end by end, not as a total width. Free flow well below the best estimate with
  // nothing above it is still the provider setting one end of the band; a width test would call
  // that "floor" whenever the one-sided spread happened to be under twice the margin.
  const floor = route.travel_s * relativeFloor;
  const beyond =
    Math.min(...estimates) < route.travel_s - floor ||
    Math.max(...estimates) > route.travel_s + floor;
  return beyond ? "provider" : "floor";
}

/**
 * A routed leg, as a metered probe.
 *
 * `fetchRoute(from, to)` is injected and resolves to `{ok, route}` or `{ok: false, reason}` —
 * the shape `lib/api/routing.js` returns, reached through the BFF by whoever wires this.
 *
 * ⚠️ **A failure is `null`, not a wide cell.** `tree.js:runProbe` treats a null result as "no
 * evidence" and leaves the leg exactly as wide as it was. Returning a guessed band for a route
 * the provider could not compute would narrow a claim on the strength of a failed call.
 *
 * ⚠️ Price is unknown, always. A router knows nothing about what a haulier charges, and
 * `journey.js` says what an unknown price is: unrankable, not unbuyable.
 *
 * The stamp's floor is one minute: the provider quotes whole seconds for a journey whose
 * departure it rounds to "now", and one headway of slack is the least that claim deserves.
 */
export function routeProbe(fetchRoute, from, to, { relativeFloor } = {}) {
  return async (ctx) => {
    const now = ctx && ctx.now;
    if (!now || !Number.isFinite(now.tMs)) {
      throw new Error("routeProbe: ctx.now is required - read the clock once and pass it down");
    }
    if (!isCoord(from) || !isCoord(to)) return null;
    const res = await fetchRoute(from, to);
    if (!res || res.ok === false || !res.route) return null;
    const timeCell = routeTimeCell(res.route, { relativeFloor });
    if (!Number.isFinite(timeCell.lo)) return null;
    return {
      timeCell,
      priceCell: unknown(UNIT.MONEY),
      stamp: stamp(now.tMs, 60_000),
      route: res.route,
      widthSource: routeWidthSource(res.route, { relativeFloor }),
    };
  };
}

/**
 * When a leg would be reached, given how long the legs before it take.
 *
 * ⭐ Weather is asked for **at the arrival time**, not at the time of asking — `weather.js`
 * makes the same point about `forecastAt`. The arrival time of a leg is the sum of the times
 * before it, which is a band; this returns its midpoint as the hour to look up, and `null` when
 * the time is unknown. `weatherReading` treats a null arrival as "now", and widens for the
 * horizon it was not told about.
 *
 * ⚠️ The midpoint is used to *pick a forecast hour*, and only for that. It is not a predicted
 * arrival and must not be displayed as one — the band is the prediction.
 */
export function arrivalMs(now, timeCellMinutes) {
  if (!now || !Number.isFinite(now.tMs) || !timeCellMinutes) return null;
  const { lo, hi } = timeCellMinutes;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  return now.tMs + ((lo + hi) / 2) * 60_000;
}

// ---------------------------------------------------------------------------
// From a list of stops to the routes worth holding
// ---------------------------------------------------------------------------

const normalName = (name) =>
  String(name ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Merge rows that are one place listed by more than one catalogue.
 *
 * # ⚠️ Why this is not cosmetic
 *
 * The board asks OpenStreetMap and TomTom for the same ground, so a market both of them know
 * arrives twice, a few metres apart. Left as two stops they become two routes with all but
 * identical cells — and **two routes that can never be separated force a decline, permanently,
 * whenever that market is the best destination.** The ranking would be defeated by the place
 * being well attested, which is the wrong way round.
 *
 * ⭐ So duplicates are folded into one stop that *records* the agreement: `sources` lists every
 * catalogue that had it. Two independent catalogues placing the same name in the same spot is
 * the nearest thing to corroboration a destination list can offer, and the page shows it.
 *
 * ⚠️ The rule is deliberately narrow — the **same kind**, the **same name** once case and
 * punctuation are removed, and within `withinKm`. A looser match would merge "Market Square"
 * with "Market Street"; this one would rather list a place twice than merge two.
 *
 * ⚠️ `withinKm` has no default and is the caller's to state, like every distance threshold in
 * this folder. The merged stop keeps the coordinates of the first row it saw, so the result
 * does not depend on averaging two catalogues' positions into a point neither asserted.
 */
export function mergeStops(stops, { withinKm } = {}) {
  if (!(withinKm >= 0)) {
    throw new Error("mergeStops: `withinKm` is required - state how close counts as one place");
  }
  const merged = [];
  for (const stop of stops ?? []) {
    if (!isCoord(stop)) continue;
    const key = `${stop.kind}|${normalName(stop.name)}`;
    const twin = merged.find(
      (m) => m.key === key && greatCircleKm(m.stop, stop) <= withinKm
    );
    const source = stop.source ?? null;
    if (twin) {
      if (source && !twin.stop.sources.includes(source)) twin.stop.sources.push(source);
    } else {
      merged.push({ key, stop: { ...stop, sources: source ? [source] : [] } });
    }
  }
  return merged.map((m) => m.stop);
}

/**
 * The `limit` stops nearest `origin`, optionally of given kinds, nearest first.
 *
 * ⚠️ **A bound on how many routes are held, not a judgement about which are good.** Every route
 * costs probes, and a board of two hundred would spend its whole budget measuring places forty
 * kilometres further than anyone would drive. "Nearest" is the one selection that needs no
 * opinion — and the page says the list was cut by distance, so a participant who wants the
 * thirteenth-nearest market knows to ask for it.
 *
 * `limit` has no default for that reason: the caller is choosing a budget and must say so.
 */
export function nearestStops(origin, stops, { kinds = null, limit } = {}) {
  if (!isCoord(origin)) return [];
  if (!Number.isInteger(limit) || limit < 0) {
    throw new Error("nearestStops: `limit` is required - it is the caller's budget, not a default");
  }
  const wanted = Array.isArray(kinds) && kinds.length ? new Set(kinds) : null;
  const rows = [];
  for (const stop of stops ?? []) {
    if (!isCoord(stop)) continue;
    if (wanted && !wanted.has(stop.kind)) continue;
    const km = greatCircleKm(origin, stop);
    if (!(km > 0)) continue;
    rows.push({ stop, km });
  }
  rows.sort((a, b) => a.km - b.km || String(a.stop.id).localeCompare(String(b.stop.id)));
  return rows.slice(0, limit);
}

/** The id a route's path uses for the participant's own position. */
export const ORIGIN_ID = "origin";

/**
 * The route hypotheses for a board.
 *
 * Returns plans `{ path, hops, via, end, label }`, where `path` is the list of place ids a
 * route passes through (what `Orchestrator.addRoute` takes) and `hops[i]` is what leg `i`'s
 * probes need: `{ from, to, fromOrigin }` with coordinates at both ends.
 *
 * Two shapes, and which one depends on whether a target was named:
 *
 *   - **No target** — each of the nearest `limit` stops is a destination in its own right: one
 *     leg, origin to stop. The question is *where could this go*.
 *   - **A target** — the direct route, origin to target, **and** one two-leg route through each
 *     of the first `limit` hops of `nextHops`. The question is *which way*, and the direct route
 *     is always a hypothesis: a via-point has to beat it, not merely exist.
 *
 * ⚠️ `fromOrigin` marks a leg that starts at the holding. The fetcher uses it to ask the BFF
 * for `from=origin`, so the server resolves the position through `locate()` instead of being
 * handed a coordinate by the browser — see `pages/api/journey/[probe].js` on why.
 *
 * ⚠️ Order is the selection order, not a ranking. See the module header.
 */
export function planRoutes(origin, stops, { target = null, floorKm, permissive = false, limit, kinds = null } = {}) {
  if (!isCoord(origin)) return [];
  const here = { latitude: origin.latitude, longitude: origin.longitude };
  const leg = (from, to, fromOrigin) => ({
    from: { latitude: from.latitude, longitude: from.longitude },
    to: { latitude: to.latitude, longitude: to.longitude },
    fromOrigin,
  });

  if (!target) {
    return nearestStops(origin, stops, { kinds, limit }).map(({ stop }) => ({
      path: [ORIGIN_ID, stop.id],
      hops: [leg(here, stop, true)],
      via: null,
      end: stop,
      label: stop.name,
    }));
  }

  if (!isCoord(target)) return [];
  const plans = [
    {
      path: [ORIGIN_ID, target.id],
      hops: [leg(here, target, true)],
      via: null,
      end: target,
      label: `${target.name}, direct`,
    },
  ];
  const candidates = (stops ?? []).filter(
    (s) => s.id !== target.id && (!kinds || !kinds.length || kinds.includes(s.kind))
  );
  for (const hop of nextHops(origin, target, candidates, { floorKm, permissive }).slice(0, limit)) {
    plans.push({
      path: [ORIGIN_ID, hop.stop.id, target.id],
      hops: [leg(here, hop.stop, true), leg(hop.stop, target, false)],
      via: hop.stop,
      end: target,
      label: `${target.name}, via ${hop.stop.name}`,
      gradient: {
        segmentKm: hop.segmentKm,
        progressKm: hop.progressKm,
        remainingKm: hop.remainingKm,
        directness: hop.directness,
      },
    });
  }
  return plans;
}
