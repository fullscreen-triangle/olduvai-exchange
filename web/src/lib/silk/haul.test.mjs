/**
 * `haul.js` — the hop gradient and the route band.
 *
 * ⚠️ The cases that matter are the ones where a convenient implementation would produce a
 * confident-looking row:
 *
 * - **Four identical provider estimates must not become a point.** That is the measured
 *   Harare–Bulawayo response, and a point band wins every separation test.
 * - **A hop that gains less than the origin's own sigma is not progress.** The donor used a
 *   fixed 1 km; here the floor is whatever the caller's position uncertainty is.
 * - **A failed route call yields no evidence**, not a wide guess.
 * - **`nextHops` must be stable under reordering of its input**, or the board reshuffles on
 *   every fetch.
 *
 * Coordinates below are public city centres, used as arithmetic fixtures.
 *
 * Run: `node --test web/src/lib/silk/haul.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { isUnknown, stamp, width } from "./cell.js";
import { MINUTES } from "./journey.js";
import { greatCircleKm } from "./probes.js";
import {
  ORIGIN_ID,
  nextHops,
  routeTimeCell,
  routeWidthSource,
  routeProbe,
  arrivalMs,
  mergeStops,
  nearestStops,
  planRoutes,
} from "./haul.js";

const T0 = 1_700_000_000_000;
const NOW = stamp(T0, 1000);

const HARARE = { latitude: -17.8252, longitude: 31.0335 };
const BULAWAYO = { latitude: -20.1325, longitude: 28.6265 };
const KWEKWE = { id: "kwekwe", name: "Kwekwe", latitude: -18.9281, longitude: 29.8149 };
const GWERU = { id: "gweru", name: "Gweru", latitude: -19.4500, longitude: 29.8167 };
const MUTARE = { id: "mutare", name: "Mutare", latitude: -18.9707, longitude: 32.6709 };
const NEARBY = { id: "nearby", name: "Next door", latitude: -17.8262, longitude: 31.0325 };

test("only stops that leave less distance to the target are hops", () => {
  const hops = nextHops(HARARE, BULAWAYO, [KWEKWE, GWERU, MUTARE], { floorKm: 1 });
  // Mutare is east of Harare; Bulawayo is south-west. It is further away, not a hop.
  assert.deepEqual(hops.map((h) => h.stop.id), ["gweru", "kwekwe"]);
});

test("a hop reports its geometry, and progress plus remaining is the distance from here", () => {
  const [hop] = nextHops(HARARE, BULAWAYO, [GWERU], { floorKm: 1 });
  const here = greatCircleKm(HARARE, BULAWAYO);
  assert.ok(Math.abs(hop.progressKm + hop.remainingKm - here) < 1e-9);
  assert.ok(Math.abs(hop.segmentKm - greatCircleKm(HARARE, GWERU)) < 1e-9);
  assert.ok(hop.directness > 0 && hop.directness <= 1);
  assert.equal(hop.stop, GWERU);
});

test("hops are ordered by progress, most first", () => {
  const hops = nextHops(HARARE, BULAWAYO, [KWEKWE, GWERU], { floorKm: 1 });
  assert.ok(hops[0].progressKm > hops[1].progressKm);
});

test("the order does not depend on the order the stops arrived in", () => {
  const a = nextHops(HARARE, BULAWAYO, [KWEKWE, GWERU, NEARBY], { permissive: true });
  const b = nextHops(HARARE, BULAWAYO, [NEARBY, GWERU, KWEKWE], { permissive: true });
  assert.deepEqual(a.map((h) => h.stop.id), b.map((h) => h.stop.id));
});

test("equal progress is broken by id, not by input order", () => {
  const twinA = { ...GWERU, id: "b-twin" };
  const twinB = { ...GWERU, id: "a-twin" };
  const hops = nextHops(HARARE, BULAWAYO, [twinA, twinB], { floorKm: 1 });
  assert.deepEqual(hops.map((h) => h.stop.id), ["a-twin", "b-twin"]);
});

test("a hop gaining less than the position's sigma is hidden, and shown when permissive", () => {
  // The neighbour is ~150 m toward the target. With a 2 km position sigma the participant may
  // already be past it.
  assert.deepEqual(nextHops(HARARE, BULAWAYO, [NEARBY], { floorKm: 2 }), []);
  const shown = nextHops(HARARE, BULAWAYO, [NEARBY], { permissive: true });
  assert.equal(shown.length, 1);
  assert.ok(shown[0].progressKm > 0 && shown[0].progressKm < 0.5);
});

test("the same stop is a hop for a well-located origin and not for a poorly-located one", () => {
  // ⭐ The donor's fixed 1 km could not make this distinction.
  assert.equal(nextHops(HARARE, BULAWAYO, [NEARBY], { floorKm: 0.02 }).length, 1);
  assert.equal(nextHops(HARARE, BULAWAYO, [NEARBY], { floorKm: 5 }).length, 0);
});

test("the floor has no default: omitting it throws rather than guessing", () => {
  assert.throws(() => nextHops(HARARE, BULAWAYO, [GWERU]), /floorKm/);
  assert.doesNotThrow(() => nextHops(HARARE, BULAWAYO, [GWERU], { permissive: true }));
});

test("a stop at the origin is not a hop, and minSegmentKm drops short ones", () => {
  const atOrigin = { id: "here", ...HARARE };
  assert.deepEqual(nextHops(HARARE, BULAWAYO, [atOrigin], { permissive: true }), []);
  assert.deepEqual(nextHops(HARARE, BULAWAYO, [KWEKWE], { floorKm: 1, minSegmentKm: 500 }), []);
});

test("missing coordinates yield no hops and no throw", () => {
  assert.deepEqual(nextHops(null, BULAWAYO, [GWERU], { floorKm: 1 }), []);
  assert.deepEqual(nextHops(HARARE, null, [GWERU], { floorKm: 1 }), []);
  assert.deepEqual(nextHops(HARARE, HARARE, [GWERU], { floorKm: 1 }), []);
  assert.deepEqual(nextHops(HARARE, BULAWAYO, [{ id: "x" }, null], { floorKm: 1 }), []);
  assert.deepEqual(nextHops(HARARE, BULAWAYO, undefined, { floorKm: 1 }), []);
});

// ---------------------------------------------------------------------------

/** The measured response: Harare–Bulawayo by truck at midnight. Four identical estimates. */
const FLAT = { travel_s: 22871, no_traffic_s: 22871, historic_s: 22871, live_s: 22871 };

test("four identical estimates become a floored band, never a point", () => {
  const c = routeTimeCell(FLAT, { relativeFloor: 0.1 });
  assert.equal(c.unit, MINUTES);
  assert.ok(width(c) > 0);
  assert.ok(Math.abs(c.lo - (22871 * 0.9) / 60) < 1e-9);
  assert.ok(Math.abs(c.hi - (22871 * 1.1) / 60) < 1e-9);
  assert.equal(routeWidthSource(FLAT, { relativeFloor: 0.1 }), "floor");
});

test("a spread wider than the floor sets the band, and is attributed to the provider", () => {
  const congested = { travel_s: 3600, no_traffic_s: 2700, historic_s: 3300, live_s: 4500 };
  const c = routeTimeCell(congested, { relativeFloor: 0.05 });
  assert.deepEqual([c.lo, c.hi], [45, 75]);
  assert.equal(routeWidthSource(congested, { relativeFloor: 0.05 }), "provider");
});

test("a one-sided spread still counts as the provider's, end by end", () => {
  // Free flow is far below the estimate; nothing is above it. The lower end is the provider's.
  const oneSided = { travel_s: 3600, no_traffic_s: 2400, historic_s: 3600, live_s: 3600 };
  const c = routeTimeCell(oneSided, { relativeFloor: 0.1 });
  assert.equal(c.lo, 40);
  assert.ok(Math.abs(c.hi - 66) < 1e-9);
  assert.equal(routeWidthSource(oneSided, { relativeFloor: 0.1 }), "provider");
});

test("absent estimates are skipped, not read as zero", () => {
  const partial = { travel_s: 3600, no_traffic_s: null, historic_s: undefined, live_s: null };
  const c = routeTimeCell(partial, { relativeFloor: 0.1 });
  assert.ok(Math.abs(c.lo - 54) < 1e-9);
  assert.ok(Math.abs(c.hi - 66) < 1e-9);
});

test("no stated floor, or no usable estimate, is unknown", () => {
  assert.ok(isUnknown(routeTimeCell(FLAT)));
  assert.ok(isUnknown(routeTimeCell(FLAT, { relativeFloor: 0 })));
  assert.ok(isUnknown(routeTimeCell(null, { relativeFloor: 0.1 })));
  assert.ok(isUnknown(routeTimeCell({ travel_s: NaN }, { relativeFloor: 0.1 })));
  assert.ok(isUnknown(routeTimeCell({ travel_s: 0 }, { relativeFloor: 0.1 })));
  assert.equal(routeWidthSource(FLAT), null);
});

test("the band never goes below zero minutes", () => {
  const c = routeTimeCell({ travel_s: 60 }, { relativeFloor: 2 });
  assert.equal(c.lo, 0);
});

test("a routed leg is evidence with an unknown price and a stamp at now", async () => {
  const probe = routeProbe(async () => ({ ok: true, route: FLAT }), HARARE, BULAWAYO, {
    relativeFloor: 0.1,
  });
  const result = await probe({ now: NOW });
  assert.ok(width(result.timeCell) > 0);
  assert.ok(isUnknown(result.priceCell));
  assert.equal(result.stamp.tMs, T0);
  assert.equal(result.widthSource, "floor");
  assert.equal(result.route, FLAT);
});

test("a failed route call yields no evidence rather than a wide guess", async () => {
  const opts = { relativeFloor: 0.1 };
  const failed = routeProbe(async () => ({ ok: false, reason: "no key" }), HARARE, BULAWAYO, opts);
  assert.equal(await failed({ now: NOW }), null);
  const empty = routeProbe(async () => null, HARARE, BULAWAYO, opts);
  assert.equal(await empty({ now: NOW }), null);
  const unfloored = routeProbe(async () => ({ ok: true, route: FLAT }), HARARE, BULAWAYO, {});
  assert.equal(await unfloored({ now: NOW }), null);
});

test("a route probe refuses to run without a moment, and does not call out first", async () => {
  let called = false;
  const probe = routeProbe(
    async () => {
      called = true;
      return { ok: true, route: FLAT };
    },
    HARARE,
    BULAWAYO,
    { relativeFloor: 0.1 }
  );
  await assert.rejects(() => probe({}), /ctx\.now/);
  assert.equal(called, false);
});

test("a route probe with a missing endpoint does not call the provider", async () => {
  let called = false;
  const probe = routeProbe(
    async () => {
      called = true;
      return { ok: true, route: FLAT };
    },
    HARARE,
    null,
    { relativeFloor: 0.1 }
  );
  assert.equal(await probe({ now: NOW }), null);
  assert.equal(called, false);
});

test("arrival is now plus the band's midpoint, and null when the time is unknown", () => {
  assert.equal(arrivalMs(NOW, { lo: 50, hi: 70 }), T0 + 60 * 60_000);
  assert.equal(arrivalMs(NOW, { lo: -Infinity, hi: Infinity }), null);
  assert.equal(arrivalMs(null, { lo: 50, hi: 70 }), null);
  assert.equal(arrivalMs(NOW, null), null);
});

// ---------------------------------------------------------------------------

const MBARE_OSM = { id: "osm:node/1", name: "Mbare Musika", kind: "market", latitude: -17.8580, longitude: 31.0380, source: "osm" };
const MBARE_TT = { id: "tomtom:9", name: "MBARE MUSIKA", kind: "market", latitude: -17.8583, longitude: 31.0384, source: "tomtom" };
const MBARE_STATION = { id: "osm:node/2", name: "Mbare Musika", kind: "station", latitude: -17.8581, longitude: 31.0381, source: "osm" };
const OTHER_MBARE = { id: "osm:node/3", name: "Mbare Musika", kind: "market", latitude: -18.2, longitude: 31.4, source: "osm" };

test("one place in two catalogues becomes one stop that records both", () => {
  const out = mergeStops([MBARE_OSM, MBARE_TT], { withinKm: 1 });
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "osm:node/1");
  assert.deepEqual(out[0].sources, ["osm", "tomtom"]);
  // ⚠️ The first row's coordinates, not a mean neither catalogue asserted.
  assert.equal(out[0].latitude, MBARE_OSM.latitude);
});

test("merging needs the same kind, the same name, and nearness - any one missing keeps them apart", () => {
  assert.equal(mergeStops([MBARE_OSM, MBARE_STATION], { withinKm: 1 }).length, 2);
  assert.equal(mergeStops([MBARE_OSM, OTHER_MBARE], { withinKm: 1 }).length, 2);
  const renamed = { ...MBARE_TT, name: "Mbare Market" };
  assert.equal(mergeStops([MBARE_OSM, renamed], { withinKm: 1 }).length, 2);
});

test("the same source twice is listed once in sources, and input is not mutated", () => {
  const out = mergeStops([MBARE_OSM, { ...MBARE_OSM, id: "osm:way/7" }], { withinKm: 1 });
  assert.deepEqual(out[0].sources, ["osm"]);
  assert.equal(MBARE_OSM.sources, undefined);
});

test("merging has no default distance", () => {
  assert.throws(() => mergeStops([MBARE_OSM]), /withinKm/);
});

test("nearest stops are nearest first, filtered by kind, cut at the stated limit", () => {
  const stops = [GWERU, KWEKWE, MUTARE, MBARE_OSM, MBARE_STATION].map((s) => ({ kind: "town", ...s }));
  const near = nearestStops(HARARE, stops, { limit: 2 });
  assert.equal(near.length, 2);
  assert.ok(near[0].km <= near[1].km);
  assert.equal(near[0].stop.name, "Mbare Musika");
  const markets = nearestStops(HARARE, stops, { kinds: ["market"], limit: 5 });
  assert.deepEqual(markets.map((r) => r.stop.id), ["osm:node/1"]);
  assert.deepEqual(nearestStops(HARARE, stops, { limit: 0 }), []);
});

test("nearest stops has no default limit, and skips a stop at the origin", () => {
  assert.throws(() => nearestStops(HARARE, [GWERU]), /limit/);
  assert.deepEqual(nearestStops(HARARE, [{ id: "x", kind: "town", ...HARARE }], { limit: 3 }), []);
});

test("with no target, each nearby stop is a one-leg route from the holding", () => {
  const plans = planRoutes(HARARE, [{ kind: "town", ...GWERU }, { kind: "town", ...KWEKWE }], { limit: 5 });
  assert.equal(plans.length, 2);
  for (const p of plans) {
    assert.equal(p.path[0], ORIGIN_ID);
    assert.equal(p.path.length, 2);
    assert.equal(p.hops.length, 1);
    assert.equal(p.hops[0].fromOrigin, true);
    assert.equal(p.via, null);
  }
  assert.deepEqual(plans.map((p) => p.end.id), ["kwekwe", "gweru"]);
});

test("with a target, the direct route is always a hypothesis and via-routes have two legs", () => {
  const target = { id: "byo", name: "Bulawayo", kind: "named", ...BULAWAYO };
  const stops = [{ kind: "town", ...GWERU }, { kind: "town", ...KWEKWE }, { kind: "town", ...MUTARE }];
  const plans = planRoutes(HARARE, stops, { target, floorKm: 1, limit: 5 });
  assert.deepEqual(plans[0].path, [ORIGIN_ID, "byo"]);
  assert.equal(plans[0].via, null);
  const vias = plans.slice(1);
  assert.deepEqual(vias.map((p) => p.via.id), ["gweru", "kwekwe"]);
  for (const p of vias) {
    assert.deepEqual(p.path, [ORIGIN_ID, p.via.id, "byo"]);
    assert.equal(p.hops.length, 2);
    assert.equal(p.hops[0].fromOrigin, true);
    assert.equal(p.hops[1].fromOrigin, false);
    assert.deepEqual(p.hops[1].to, BULAWAYO);
    assert.ok(p.gradient.progressKm > 0);
  }
});

test("the target is never offered as a via-point to itself, and the limit bounds the vias", () => {
  const target = { id: "gweru", name: "Gweru", kind: "town", ...GWERU };
  const stops = [target, { kind: "town", ...KWEKWE }];
  const plans = planRoutes(HARARE, stops, { target, floorKm: 1, limit: 5 });
  assert.ok(plans.every((p) => p.via?.id !== "gweru"));
  const none = planRoutes(HARARE, stops, { target, floorKm: 1, limit: 0 });
  assert.equal(none.length, 1);
});

test("planning toward a target still requires the floor, or permissive", () => {
  const target = { id: "byo", name: "Bulawayo", kind: "named", ...BULAWAYO };
  assert.throws(() => planRoutes(HARARE, [{ kind: "town", ...GWERU }], { target, limit: 3 }), /floorKm/);
  assert.doesNotThrow(() =>
    planRoutes(HARARE, [{ kind: "town", ...GWERU }], { target, permissive: true, limit: 3 })
  );
});
