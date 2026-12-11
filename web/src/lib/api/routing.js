/**
 * TomTom's routing API, for the transport rail.
 *
 * # ⭐ Why a router at all, when the donor had a shortest-path algorithm
 *
 * The donor's own route planner was FWDC, and `notes/24-moriarty-positioning-audit.md` §4.3 is
 * unambiguous about it: *"FWDC unusable. Use OSRM, Valhalla, or pgRouting on OSM extracts —
 * mature, benchmarked, and they handle turn restrictions and time-dependent costs FWDC has no
 * representation for."* `notes/22` §6(d) says the same of the donor's "graph-free" search. So the
 * shortest path here is somebody else's, and that is the design rather than a shortfall in it.
 *
 * ⭐ What survives from FWDC is the one idea that note credits — §4.1: *"carry transport costs
 * as intervals rather than point estimates, and refuse to rank two routes whose intervals
 * overlap."* A router is usually asked for a number. This one is asked for **four**.
 *
 * # ⭐ The band is the provider's own disagreement with itself
 *
 * `computeTravelTimeFor=all` returns one route and four travel times over it:
 *
 *   - `noTrafficTravelTimeInSeconds` — free flow;
 *   - `historicTrafficTravelTimeInSeconds` — typical for this hour and weekday;
 *   - `liveTrafficIncidentsTravelTimeInSeconds` — with what is on the road now;
 *   - `travelTimeInSeconds` — its single best estimate.
 *
 * `haul.js` turns the spread of those into the leg's time cell. Note 24 §4.1 goes on: *"the
 * interval width should be driven by observed variance on your actual lanes, not a global β₀"*.
 * This is not that — nobody has observed variance on these lanes yet — but it is the nearest
 * thing that is not authored: the width comes from the provider's data for this road at this
 * hour, and a road with no congestion data returns four nearly equal numbers and a narrow band,
 * which is the provider saying it has nothing to vary them by.
 *
 * ⚠️ So a narrow band here means *the provider's estimates agree*, not *the journey is
 * predictable*. On a rural road with no probe vehicles the four agree because three of them are
 * the same model run. The page says which case it is by showing all four.
 *
 * # ⚠️ This is `asserted`, and metered
 *
 * A route is a third party's claim about a road network; nobody here drove it. And each call is
 * billed, which is why this is a tier-1 probe: `root.js` spends it only where a free prior left
 * two routes overlapping, and a caller with no key gets `{ok: false}` — an unavailable probe,
 * never a degraded one.
 */

const TIMEOUT_MS = 8000;

/** How long to wait before the single retry of a rate-limited call. Just over the provider's one-second window. */
const RETRY_AFTER_MS = 1100;

/**
 * The vehicle profiles the route may be computed for.
 *
 * ⚠️ `truck` is not a cosmetic choice. TomTom routes a truck around restrictions a car may
 * ignore and applies lower speed limits, so the same two points give a longer, slower answer —
 * the one a consignment will actually experience. It is the default for that reason, and the
 * mode is echoed in the response so a time is never quoted without the vehicle it is for.
 */
export const TRAVEL_MODES = Object.freeze(["truck", "car", "van"]);

const isCoord = (p) =>
  p != null &&
  Number.isFinite(p.latitude) &&
  Number.isFinite(p.longitude) &&
  Math.abs(p.latitude) <= 90 &&
  Math.abs(p.longitude) <= 180;

/**
 * Fetch a route summary between two points.
 *
 * Returns `{ok: true, route}` or `{ok: false, reason}`. ⚠️ Never throws — the contract every
 * client in this folder keeps.
 *
 * `route` carries the four travel times **unrounded, in seconds**, and the length in metres.
 * Nothing is converted here: the declaration upstream states `{time: "s", distance: "m"}`, and a
 * client that quietly returned minutes would put the route and its declared units in
 * disagreement.
 */
export async function fetchRoute({ from, to, mode = "truck" }) {
  const key = process.env.TOMTOM_API_KEY;
  if (!key) return { ok: false, reason: "no TOMTOM_API_KEY configured" };

  if (!isCoord(from) || !isCoord(to)) {
    return { ok: false, reason: "a route needs two coordinates" };
  }
  if (!TRAVEL_MODES.includes(mode)) {
    return { ok: false, reason: `unknown travel mode "${mode}"` };
  }

  // ⚠️ `lat,lon:lat,lon` — latitude first here, the opposite of the `bbox` order `tomtom.js`
  // warns about. One provider, two conventions; both are spelled out because transposing either
  // returns a well-formed answer for somewhere else.
  const locations =
    `${from.latitude.toFixed(6)},${from.longitude.toFixed(6)}:` +
    `${to.latitude.toFixed(6)},${to.longitude.toFixed(6)}`;

  // ⚠️ `summaryOnly`: no polyline. A route's geometry is hundreds of coordinate pairs this page
  // does not draw, and the same reasoning `tomtom.js` gives for omitting incident geometry.
  const url =
    `https://api.tomtom.com/routing/1/calculateRoute/${locations}/json` +
    `?key=${encodeURIComponent(key)}` +
    `&computeTravelTimeFor=all&traffic=true&routeRepresentation=summaryOnly` +
    `&travelMode=${mode}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let body;
  try {
    let r = await fetch(url, { headers: { accept: "application/json" }, signal: controller.signal });
    // ⚠️ One retry on 429, after a pause, and only one. The provider limits calls per second,
    // and `root.js` asks for several legs in quick succession: the first live board had six
    // calls of which one was refused this way. Without the retry that leg stays unmeasured for
    // as long as the root remembers having asked — a quarter of an hour — over a refusal that
    // would have cleared in a second. A second 429 is reported; this does not loop.
    if (r.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
      r = await fetch(url, { headers: { accept: "application/json" }, signal: controller.signal });
    }
    if (!r.ok) {
      return {
        ok: false,
        reason:
          r.status === 403
            ? "the routing provider rejected the credential (HTTP 403)"
            : r.status === 429
              ? "the routing provider is rate-limiting this key (HTTP 429, twice)"
              : r.status === 400
              ? // ⚠️ TomTom answers 400 when no road connects the two points — an island, a
                // coordinate in a lake, a place its map does not cover. That is an answer about
                // the road network, and it is worded as one rather than as a fault.
                "the routing provider found no drivable route between these points (HTTP 400)"
              : `the routing provider answered HTTP ${r.status}`,
      };
    }
    body = await r.json();
  } catch (e) {
    return {
      ok: false,
      reason:
        e?.name === "AbortError"
          ? "the routing provider did not answer in time"
          : "the routing provider could not be reached",
    };
  } finally {
    clearTimeout(timer);
  }

  const s = body?.routes?.[0]?.summary;
  if (!s || !Number.isFinite(s.travelTimeInSeconds) || !Number.isFinite(s.lengthInMeters)) {
    return { ok: false, reason: "the routing provider returned no route summary" };
  }

  const num = (v) => (Number.isFinite(v) ? v : null);

  return {
    ok: true,
    route: {
      mode,
      length_m: s.lengthInMeters,
      // The provider's single best estimate, and the three it is derived from. `null` where the
      // provider omitted one, which it does where it has no data of that kind for the road.
      travel_s: s.travelTimeInSeconds,
      no_traffic_s: num(s.noTrafficTravelTimeInSeconds),
      historic_s: num(s.historicTrafficTravelTimeInSeconds),
      live_s: num(s.liveTrafficIncidentsTravelTimeInSeconds),
      traffic_delay_s: num(s.trafficDelayInSeconds),
      departure: typeof s.departureTime === "string" ? s.departureTime : null,
      arrival: typeof s.arrivalTime === "string" ? s.arrivalTime : null,
    },
  };
}
