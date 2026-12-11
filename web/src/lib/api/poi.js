/**
 * Markets, stations and aerodromes near a point, from TomTom's place search.
 *
 * # ⭐ Why a second source of places, when `places.js` already asks OpenStreetMap
 *
 * Because the first one was measured not answering. `places.js` records it: from the machine
 * this was developed on, the public Overpass endpoint took 44 seconds for a small query and its
 * status page said the address was banned; both mirrors answered with an error page. A board
 * whose only list of destinations comes from a volunteer service is a board that is empty on
 * the days that service is having one.
 *
 * ⭐ It is also the rule this repository already applies to everything it is unsure of —
 * `notes/38` §3.1, *"for each question the system is meant to close, three independent probes
 * or the determination is not grounded"*. Where can this be taken is such a question. OSM and
 * TomTom are two differently-sourced catalogues of the same ground, and a market present in
 * both is better attested than one present in either.
 *
 * ⚠️ The transport route reports each source's outcome separately and merges nothing silently:
 * a participant sees *"12 places from TomTom; OpenStreetMap did not answer"*, not a list whose
 * origin they have to guess.
 *
 * # ⚠️ Which categories, and the one that was deliberately left out
 *
 * The category ids below were read from the provider's own `poiCategories` listing rather than
 * from documentation. `Market` (7332) has four children, and one of them — 7332005,
 * *supermarkets and hypermarkets* — is excluded: a first query around a city centre returned
 * twenty results of which fourteen were supermarket branches. A supermarket buys through a
 * head office, not at its loading bay, so those rows would have been fourteen places a farmer
 * cannot sell to, listed first because they were nearest.
 *
 * # ⚠️ Metered, and asserted
 *
 * Billed per call, so it is cached like `places.js` and asked once per board. And it is a
 * commercial map's claim about where a place is — context, never an observation.
 */

const TIMEOUT_MS = 8000;
const CACHE_MS = 6 * 3600_000;
const FAILURE_CACHE_MS = 5 * 60_000;

/** The provider's ceiling on a nearby search's radius, in metres. */
export const MAX_RADIUS_M = 50_000;

/** The provider's ceiling on results per call. */
const LIMIT = 100;

/**
 * Provider category id → the kinds this exchange uses. Same vocabulary as `places.js`.
 *
 * ⚠️ Matched on the **leaf** ids for markets, so the supermarket child never matches by
 * inheriting from its parent. Stations and aerodromes are matched on the parent, whose children
 * are all acceptable.
 */
const KIND_BY_CATEGORY = Object.freeze({
  7332002: "market", // informal market
  7332003: "market", // public market
  7332004: "market", // farmers market
  7335: "wholesale", // agricultural business
  7335002: "wholesale",
  7335003: "wholesale",
  7335004: "wholesale",
  7380: "station",
  7380002: "station",
  7380003: "station",
  7380004: "station",
  7380005: "station",
  7380006: "station",
  7383: "aerodrome",
  7383002: "aerodrome",
  7383003: "aerodrome",
  7383004: "aerodrome",
  7383005: "aerodrome",
});

/**
 * What is asked for. The supermarket leaf is absent — see the module header.
 *
 * ⚠️ So is `9361066`, *wholesale club*, which was asked for at first. Around a city centre it
 * returned fifty-four rows and the board's first six included an electrical wholesaler: the
 * category means "sells in bulk", not "buys produce". `Agricultural Business` (7335) is the
 * category that is about this trade, and it is the only one the `wholesale` kind now draws on
 * from this provider.
 */
const CATEGORY_SET = "7332002,7332003,7332004,7335,7380,7383";

const GRID_DEG = 0.05;
const snap = (v) => Math.round(v / GRID_DEG) * GRID_DEG;
const cache = new Map();

/** One result as a stop, or `null` when it is not one of the kinds asked for. */
export function normalise(result) {
  const name = typeof result?.poi?.name === "string" ? result.poi.name.trim() : "";
  const latitude = result?.position?.lat;
  const longitude = result?.position?.lon;
  if (!name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const ids = Array.isArray(result.poi.categorySet) ? result.poi.categorySet.map((c) => c?.id) : [];
  const kind = ids.map((id) => KIND_BY_CATEGORY[id]).find(Boolean);
  // ⚠️ A result whose categories include none asked for is dropped rather than labelled
  // "other". The provider widens a category search when few results match, and an unlabelled
  // row is how a supermarket would get back in.
  if (!kind) return null;

  return {
    id: `tomtom:${result.id ?? `${latitude.toFixed(5)},${longitude.toFixed(5)}`}`,
    name,
    kind,
    latitude,
    longitude,
    geometry: "point",
    population: null,
    iata: null,
    locality:
      typeof result.address?.municipality === "string" ? result.address.municipality : null,
  };
}

/**
 * Fetch places of the wanted kinds within `radiusKm` of a point.
 *
 * Returns `{ok: true, places, radius_km, centre, truncated, cached}` or `{ok: false, reason}` —
 * the same shape as `places.js`, so the route treats the two sources alike. Never throws.
 */
export async function fetchPois({ latitude, longitude, radiusKm }) {
  const key = process.env.TOMTOM_API_KEY;
  if (!key) return { ok: false, reason: "no TOMTOM_API_KEY configured" };
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, reason: "a position is needed to search around" };
  }
  if (!(radiusKm > 0)) return { ok: false, reason: "a search radius is needed" };

  const radiusM = Math.min(radiusKm * 1000, MAX_RADIUS_M);
  const centre = { latitude: snap(latitude), longitude: snap(longitude) };
  const cacheKey = `${centre.latitude.toFixed(2)},${centre.longitude.toFixed(2)},${Math.round(radiusM)}`;

  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < (hit.value.ok ? CACHE_MS : FAILURE_CACHE_MS)) {
    return { ...hit.value, cached: true };
  }
  const refuse = (reason) => {
    const value = { ok: false, reason };
    cache.set(cacheKey, { at: Date.now(), value });
    return { ...value, cached: false };
  };

  const url =
    `https://api.tomtom.com/search/2/nearbySearch/.json?key=${encodeURIComponent(key)}` +
    `&lat=${centre.latitude.toFixed(4)}&lon=${centre.longitude.toFixed(4)}` +
    `&radius=${Math.round(radiusM)}&limit=${LIMIT}&categorySet=${CATEGORY_SET}&language=en-GB`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let body;
  try {
    const r = await fetch(url, { headers: { accept: "application/json" }, signal: controller.signal });
    if (!r.ok) {
      return refuse(
        r.status === 403
          ? "the place-search provider rejected the credential (HTTP 403)"
          : `the place-search provider answered HTTP ${r.status}`
      );
    }
    body = await r.json();
  } catch (e) {
    return refuse(
      e?.name === "AbortError"
        ? "the place-search provider did not answer in time"
        : "the place-search provider could not be reached"
    );
  } finally {
    clearTimeout(timer);
  }

  const results = Array.isArray(body?.results) ? body.results : [];
  const seen = new Map();
  for (const result of results) {
    const place = normalise(result);
    if (!place) continue;
    // Two stalls of one market are one destination. Same rule, same grid as `places.js`.
    const k = `${place.kind}|${place.name.toLowerCase()}|${place.latitude.toFixed(2)},${place.longitude.toFixed(2)}`;
    if (!seen.has(k)) seen.set(k, place);
  }

  const total = body?.summary?.totalResults;
  const value = {
    ok: true,
    places: [...seen.values()],
    radius_km: radiusM / 1000,
    centre,
    // ⚠️ The provider says how many matched in all. More than were returned means the list is
    // the nearest hundred, not every market in range.
    truncated: Number.isFinite(total) ? total > results.length : results.length >= LIMIT,
  };
  cache.set(cacheKey, { at: Date.now(), value });
  return { ...value, cached: false };
}
