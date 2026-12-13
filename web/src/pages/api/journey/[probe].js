import { fail, forward, methodNotAllowed, notImplemented } from "@/lib/api/upstream";
import { authHeaders, requireAccount, requireSession } from "@/lib/api/session";
import { locate } from "@/lib/api/locate";
import { fetchPlaces, MAX_RADIUS_KM } from "@/lib/api/places";
import { fetchPois } from "@/lib/api/poi";
import { fetchRoute, TRAVEL_MODES } from "@/lib/api/routing";
import { fetchForecast } from "@/lib/api/forecast";
import { geocode } from "@/lib/api/geocode";

/**
 * The transport rail's probes: where a consignment could go, and what it costs to get there.
 *
 * # ⭐ What this route is, in the vocabulary the rest of the app already uses
 *
 * `notes/38-direction.md` §3: *"A probe may be a local computation, a remote retrieval, a
 * deterministic rule, or an inference by a trained model: none of the results below
 * distinguishes these cases."* Each entry in `PROBES` is a remote retrieval — one question, one
 * provider, one answer — and `web/src/lib/silk/tree.js` says what makes that the leaf of the
 * delegation tree: *"a probe's task is a single API call, which cannot decompose further."*
 *
 * So this file is the far side of the seam `tree.js:runProbe` calls `provider`. The tree, the
 * cells, the ranking and the decision about which probe to spend all live in `lib/silk`, in the
 * browser, and none of it is here.
 *
 * # ⚠️ What this route may not do, and does not
 *
 * `lib/api/upstream.js`: *"It may not encode, rank, synthesise, or decide what is admissible."*
 * It would be easy to breach that here — to sort the stops by distance, to pick the best route,
 * to drop a destination that looks too far. None of that happens. `board` returns every stop
 * each source gave, in the order given; `route` returns the provider's four travel times
 * without choosing among them; `forecast` returns the hourly list without picking an hour.
 * `lib/silk/haul.js` and `lib/silk/weather.js` turn those into cells, and `journey.js` ranks.
 *
 * ⚠️ The one thing computed here is which stop came from which source, and that is response
 * shaping: two catalogues' rows are tagged, not merged.
 *
 * # ⚠️ Coordinates: one is never accepted from the client
 *
 * `feeds/[feed].js` refuses `?lat=&lon=` because a feed is a view of the participant's holding,
 * and the holding's position is the engine's fold — a coordinate from the client would draw
 * around a place nobody observed. **That rule holds here for the origin.** `board` locates the
 * participant through the same `locate()` and takes no origin parameter at all.
 *
 * `route` and `forecast` do take coordinates, and the difference is what they are coordinates
 * *of*: the two ends of a leg between catalogued places, and the far end of one. Neither is a
 * claim about where the participant is, neither is folded, and a leg that starts at the holding
 * says so with `from=origin` — which this route resolves through `locate()` rather than trust.
 *
 * # ⚠️ Everything here is `asserted`
 *
 * A catalogue's row, a router's estimate and a forecast are each a third party's statement.
 * The declaration says so once, for all of them, at the boundary where they enter.
 */

/**
 * How far around the holding the board looks for destinations, in km.
 *
 * ⚠️ Authored. It is the scale of a day's haulage out and back on rural roads, and it is capped
 * below by what the providers allow (`places.js`, `poi.js`). It decides how many rows the board
 * starts with and nothing else: a participant who wants further names a target, and the search
 * for *that* goes through `geocode`, which has no radius.
 */
const BOARD_RADIUS_KM = 100;

const SPEC = {
  label: "Transport",
  source: "asserted",
  units: { time: "min", distance: "km", exposure: "ratio" },
  note: "Destinations are rows from two map catalogues and the engine's aerodrome list; times are a routing provider's estimates and a forecast is a model's. ⚠️ None of it was observed by the exchange. These are routes a consignment could take — not legs of an assembled coalition, which stay behind the cohesion gate (notes/30 §7 step 3) — and a leg's cost is settled by the ledger, not by an estimate shown here.",
};

const declarationFor = (extra = {}) => ({
  feed: "transport",
  label: SPEC.label,
  source: SPEC.source,
  units: SPEC.units,
  note: SPEC.note,
  readings: [],
  ...extra,
});

const PROBES = { board, route, forecast, geocode: search };

export default async function handler(req, res) {
  if (methodNotAllowed(req, res, "GET")) return;

  // ⚠️ An account, for every probe. `forecast` and `geocode` ask outside services on the
  // exchange's behalf and forward nothing to `olduvai-server`, so without this they answered
  // anyone who knew the address.
  if (!(await requireAccount(req, res))) return;

  const probe = PROBES[req.query.probe];
  if (!probe) {
    return fail(
      res,
      404,
      "unknown_probe",
      `No journey probe named "${req.query.probe}". Known probes: ${Object.keys(PROBES).join(", ")}.`
    );
  }
  return probe(req, res);
}

/** Parse `"lat,lon"` into a coordinate, or `null`. Bounds are checked; nothing is clamped. */
function parseCoord(text) {
  if (typeof text !== "string") return null;
  const parts = text.split(",");
  if (parts.length !== 2) return null;
  const latitude = Number(parts[0]);
  const longitude = Number(parts[1]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

/**
 * The board: the participant's position and every stop the sources returned.
 *
 * ⭐ Three sources, asked in parallel, each reported on its own line of `sources` whether it
 * answered or not. A source that fails does not fail the board — a board with two catalogues'
 * rows and a note that the third did not answer is more useful and no less honest than a 503.
 *
 * ⚠️ But **all three failing is not an empty board**. Returned as `ok` with no stops, the page
 * would say "nothing mapped near you", which is a claim about the ground. So that case is
 * reported as what it is: the providers were unreachable.
 *
 * ⚠️ The stops are not deduplicated across sources. The same market from OSM and from TomTom
 * arrives as two rows with two ids and two (slightly different) coordinates, and collapsing
 * them needs a distance threshold — a constant in a route, which `upstream.js` forbids. Two
 * catalogues agreeing is also information, and `lib/silk` is where it would be used.
 */
async function board(req, res) {
  const declaration = declarationFor();

  const located = await locate(req, declaration, { centredOn: "The transport board" });
  if (!located.ok) return notImplemented(res, located.response);
  const { at, estimate } = located;

  const [pois, places, aerodromes] = await Promise.all([
    fetchPois({ latitude: at.latitude, longitude: at.longitude, radiusKm: BOARD_RADIUS_KM }),
    fetchPlaces({
      latitude: at.latitude,
      longitude: at.longitude,
      radiusKm: Math.min(BOARD_RADIUS_KM, MAX_RADIUS_KM),
    }),
    forward("/v1/aerodromes", { headers: authHeaders(req) }),
  ]);

  const tag = (list, source) => (list ?? []).map((p) => ({ ...p, source }));

  // ⚠️ The engine's list is `third_party` in `observe/[source].js`'s ruling — OpenFlights
  // asserting where a runway is. It is tagged with its own source for the same reason the two
  // map catalogues are: a reader should be able to tell which database a row came from.
  const engineStops = aerodromes.ok
    ? (aerodromes.data?.airports ?? [])
        .filter((a) => Number.isFinite(a?.latitude) && Number.isFinite(a?.longitude))
        .map((a) => ({
          id: `openflights:${a.icao ?? a.iata ?? a.name}`,
          name: a.name,
          kind: "aerodrome",
          latitude: a.latitude,
          longitude: a.longitude,
          geometry: "point",
          population: null,
          iata: a.iata || null,
          source: "engine",
        }))
    : [];

  const sources = [
    {
      name: "tomtom",
      label: "TomTom place search",
      ok: pois.ok,
      count: pois.ok ? pois.places.length : 0,
      reason: pois.ok ? null : pois.reason,
      radius_km: pois.ok ? pois.radius_km : null,
      truncated: pois.ok ? pois.truncated : null,
    },
    {
      name: "osm",
      label: "OpenStreetMap",
      ok: places.ok,
      count: places.ok ? places.places.length : 0,
      reason: places.ok ? null : places.reason,
      radius_km: places.ok ? places.radius_km : null,
      truncated: places.ok ? places.truncated : null,
    },
    {
      name: "engine",
      label: "Vendored aerodrome list",
      ok: aerodromes.ok,
      count: engineStops.length,
      reason: aerodromes.ok ? null : aerodromes.reason,
      radius_km: null,
      truncated: null,
    },
  ];

  if (sources.every((s) => !s.ok)) {
    return notImplemented(res, {
      blockedBy: "upstream-unreachable",
      note: `None of the three sources of destinations answered: ${sources
        .map((s) => `${s.label} — ${s.reason}`)
        .join("; ")}. This is an outage, not a statement about what is near you.`,
      declaration,
    });
  }

  const stops = [
    ...tag(pois.ok ? pois.places : [], "tomtom"),
    ...tag(places.ok ? places.places : [], "osm"),
    ...engineStops,
  ];

  return res.status(200).json({
    ok: true,
    data: {
      origin: {
        latitude: at.latitude,
        longitude: at.longitude,
        sigma_m: estimate.sigma_m ?? null,
        strongest_source: estimate.strongest_source ?? null,
      },
      stops,
      sources,
      // Stated, so the page can show what the provider was asked rather than re-deriving it.
      travel_modes: TRAVEL_MODES,
      routing_available: Boolean(process.env.TOMTOM_API_KEY),
      declaration: declarationFor({
        readings: stops,
        centre: {
          latitude: at.latitude,
          longitude: at.longitude,
          sigma_m: estimate.sigma_m ?? null,
        },
      }),
    },
  });
}

/**
 * One routed leg.
 *
 * `?from=origin|lat,lon&to=lat,lon&mode=truck`. ⚠️ Requires a session outright, unlike `board`:
 * this is the metered call, and a signed-out visitor has no holding to route from.
 *
 * ⚠️ A provider refusal is answered `200 {ok: false, reason}`, not a 5xx. `haul.js:routeProbe`
 * reads that shape and returns `null` — no evidence — and a 502 would reach the browser as a
 * thrown fetch for what is, most of the time, an answer: *no road connects these two points*.
 */
async function route(req, res) {
  if (requireSession(req, res)) return;

  const to = parseCoord(req.query.to);
  if (!to) return fail(res, 400, "bad_request", "`to` must be `latitude,longitude`.");

  const mode = typeof req.query.mode === "string" ? req.query.mode : "truck";
  if (!TRAVEL_MODES.includes(mode)) {
    return fail(res, 400, "bad_request", `\`mode\` must be one of ${TRAVEL_MODES.join(", ")}.`);
  }

  let from;
  if (req.query.from === "origin" || req.query.from === undefined) {
    const located = await locate(req, declarationFor(), { centredOn: "A route from the holding" });
    if (!located.ok) return notImplemented(res, located.response);
    from = located.at;
  } else {
    from = parseCoord(req.query.from);
    if (!from) {
      return fail(res, 400, "bad_request", "`from` must be `origin` or `latitude,longitude`.");
    }
  }

  const result = await fetchRoute({ from, to, mode });
  return res.status(200).json(
    result.ok
      ? // ⭐ Stamped from `SPEC`, never from the provider — the rule `feeds/[feed].js` states.
        { ok: true, data: { route: result.route, source: SPEC.source } }
      : { ok: false, reason: "provider_refused", detail: result.reason }
  );
}

/**
 * The hourly forecast at the far end of a leg.
 *
 * `?at=lat,lon`. Keyless, so no session is demanded — the same reasoning by which the weather
 * feed is readable. ⚠️ `at` is a destination; this route never forecasts for the holding by
 * coordinate, because the weather *feed* already does that from the folded position.
 */
async function forecast(req, res) {
  const at = parseCoord(req.query.at);
  if (!at) return fail(res, 400, "bad_request", "`at` must be `latitude,longitude`.");

  const result = await fetchForecast(at);
  return res.status(200).json(
    result.ok
      ? {
          ok: true,
          data: { list: result.list, at: result.at, step_s: result.step_s, source: SPEC.source },
        }
      : { ok: false, reason: "provider_refused", detail: result.reason }
  );
}

/**
 * A place name to candidate coordinates, for naming a target.
 *
 * ⚠️ Returns the provider's list in the provider's order and picks nothing. See
 * `lib/api/geocode.js` on why the first result is not "the" answer.
 */
async function search(req, res) {
  const result = await geocode(req.query.q);
  return res.status(200).json(
    result.ok
      ? { ok: true, data: { results: result.results, source: SPEC.source } }
      : { ok: false, reason: "provider_refused", detail: result.reason }
  );
}
