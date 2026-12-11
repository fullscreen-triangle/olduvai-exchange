/**
 * Named places a consignment could be hauled to, from OpenStreetMap.
 *
 * # ⭐ What this replaces
 *
 * The donor's journey planner ran over eleven hardcoded German rail stations.
 * `notes/40-framework-implementation.md` §5 names the replacement: *"the vendored global
 * aerodrome list already in `data/airports.csv`, plus OSM transit stops via the existing
 * `api/osm.js`, so the graph is global."* ⚠️ That last clause was written in the present tense
 * about a file that did not exist here — the donor has an `api/osm.js`, this repository never
 * did. This is it, written for what an exchange needs rather than copied for what a transit app
 * did: the donor queried traffic signals, buildings and bus stops, none of which a load of
 * maize can be delivered to.
 *
 * # ⭐ Why these kinds, and why each is a *probe* in note 38's sense
 *
 * `notes/38-direction.md` §3.2 says why the nearest aerodrome was always the right shape of
 * question: it takes an item (a holding) and yields a **named, catalogued** item carrying
 * distinctions a bare coordinate does not draw. The same holds for each kind here, and that —
 * not coverage — is the test for inclusion:
 *
 *   - `market` (`amenity=marketplace`) — where produce is sold;
 *   - `town` (`place=city|town`) — where it is eaten, and where a haulier can be found;
 *   - `station` (`railway=station`) — a mode change to rail;
 *   - `aerodrome` (`aeroway=aerodrome`) — a mode change to air;
 *   - `wholesale` (`shop=wholesale`) — a buyer who takes a lorry-load.
 *
 * ⚠️ Only **named** features are asked for. An unnamed marketplace polygon is a real place and
 * a useless row: nobody can be told to drive to it.
 *
 * # ⚠️ `asserted`, by a community database
 *
 * OpenStreetMap says where a market is; nobody here visited it. It is the ruling
 * `observe/[source].js` already makes for OpenCellID and OpenFlights, and for the same reason.
 * Coverage is also uneven in exactly the regions this exchange serves — a district with no
 * mapped marketplace has markets, and no mapper. So an empty list is reported as *nothing is
 * mapped here*, never as *there is nowhere to sell*.
 *
 * # ⚠️ A shared public service
 *
 * The Overpass endpoint is run by volunteers and rate-limited per address. Results are cached
 * in memory against a coarsened position, because places do not move and a page reload should
 * not cost a stranger's server a query. A deployment with real traffic should point
 * `OVERPASS_URL` at its own instance.
 */

const DEFAULT_ENDPOINT = "https://overpass-api.de/api/interpreter";

/**
 * ⚠️ Longer than the 8 s the other clients allow, and still short of what a slow answer takes.
 *
 * Measured from this repository's development machine: a 30 km `place` query answered in 44 s,
 * and the service's status page reported the address as banned outright. The two public mirrors
 * tried in its place answered `200` in under a second — with an HTML page saying their database
 * was offline. So the realistic outcomes are *quick answer*, *quick refusal dressed as success*,
 * and *nothing for most of a minute*, and waiting out the third would hold the whole board for
 * a source that is one of two. Twelve seconds keeps a healthy endpoint and drops a sick one.
 */
const TIMEOUT_MS = 12_000;

/**
 * How long a failure is remembered.
 *
 * ⭐ Without this, a banned or broken endpoint is re-asked on every page load, which is both
 * twelve seconds of dead air each time and precisely the behaviour that gets an address banned.
 * Five minutes is long enough to stop that and short enough that a recovered endpoint is
 * noticed within one sitting.
 */
const FAILURE_CACHE_MS = 5 * 60_000;

/** Places do not move. Six hours is short only relative to how rarely the answer changes. */
const CACHE_MS = 6 * 3600_000;

/**
 * ⚠️ The largest radius a query may ask for, in km.
 *
 * Not a product decision about how far a lorry goes — a limit on what one request may cost the
 * public endpoint. `place=town` within 150 km is a few hundred nodes; within 500 km it is a
 * country. A caller wanting further afield names a target and asks along the way.
 */
export const MAX_RADIUS_KM = 150;

/** How many elements a single query may return. Beyond this the list is a map, not a choice. */
const MAX_ELEMENTS = 400;

/**
 * The cache key's grid, in degrees: ~5.5 km.
 *
 * ⚠️ Coarsened so that a position re-folded a few metres away reuses the answer — and the
 * query is sent **at the coarsened coordinate**, not the exact one, so the cache is keyed on
 * what was actually asked. It has a second effect worth stating: the public endpoint is told
 * where the participant is only to within this grid.
 */
const GRID_DEG = 0.05;

const cache = new Map();

const snap = (v) => Math.round(v / GRID_DEG) * GRID_DEG;

function kindOf(tags) {
  if (!tags) return null;
  if (tags.amenity === "marketplace") return "market";
  if (tags.aeroway === "aerodrome") return "aerodrome";
  if (tags.railway === "station") return "station";
  if (tags.shop === "wholesale") return "wholesale";
  if (tags.place === "city" || tags.place === "town") return "town";
  return null;
}

/**
 * One Overpass element as a stop, or `null` when it cannot be one.
 *
 * ⚠️ A way or relation is placed at the `center` Overpass computes for it. That is a centroid of
 * the mapped outline, good to the size of the feature — fine for "which market", wrong for
 * "which gate". The stop says which it is in `geometry`.
 */
export function normalise(element) {
  const tags = element?.tags;
  const kind = kindOf(tags);
  const name = typeof tags?.name === "string" ? tags.name.trim() : "";
  if (!kind || !name) return null;

  const latitude = element.type === "node" ? element.lat : element.center?.lat;
  const longitude = element.type === "node" ? element.lon : element.center?.lon;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const population = Number.parseInt(tags.population, 10);

  return {
    id: `osm:${element.type}/${element.id}`,
    name,
    kind,
    latitude,
    longitude,
    geometry: element.type === "node" ? "point" : "centroid",
    // ⚠️ As tagged, which is often a decade-old census figure or absent. Carried because it is
    // the only size signal there is; never used to rank.
    population: Number.isFinite(population) ? population : null,
    iata: typeof tags.iata === "string" ? tags.iata : null,
  };
}

function buildQuery(latitude, longitude, radiusM) {
  const around = `(around:${Math.round(radiusM)},${latitude.toFixed(4)},${longitude.toFixed(4)})`;
  return [
    `[out:json][timeout:20];`,
    `(`,
    `nwr${around}[amenity=marketplace][name];`,
    // ⚠️ Nodes only for `place`: a town's node is its named centre. Its boundary relation, if
    // mapped, would return the same town a second time at a different point.
    `node${around}[place~"^(city|town)$"][name];`,
    `nwr${around}[railway=station][name];`,
    `nwr${around}[aeroway=aerodrome][name];`,
    `nwr${around}[shop=wholesale][name];`,
    `);`,
    `out center tags ${MAX_ELEMENTS};`,
  ].join("");
}

/**
 * Fetch named places within `radiusKm` of a point.
 *
 * Returns `{ok: true, places, radius_km, centre, truncated, cached}` or `{ok: false, reason}`.
 * Never throws.
 *
 * ⚠️ `truncated` is true when the provider returned as many elements as were asked for, which
 * means there were probably more. A list cut off at the limit is not the list of places within
 * the radius, and saying so is the difference between "these are the options" and "these are
 * some options".
 */
export async function fetchPlaces({ latitude, longitude, radiusKm }) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, reason: "a position is needed to search around" };
  }
  if (!(radiusKm > 0)) return { ok: false, reason: "a search radius is needed" };

  const radius = Math.min(radiusKm, MAX_RADIUS_KM);
  const centre = { latitude: snap(latitude), longitude: snap(longitude) };
  const key = `${centre.latitude.toFixed(2)},${centre.longitude.toFixed(2)},${Math.round(radius)}`;

  const hit = cache.get(key);
  // ⚠️ `Date.now()` here is cache bookkeeping in an I/O module, not a value any calculation
  // reads. `lib/silk` is the layer with the no-clock rule, and nothing from this line reaches it.
  if (hit && Date.now() - hit.at < (hit.value.ok ? CACHE_MS : FAILURE_CACHE_MS)) {
    return { ...hit.value, cached: true };
  }

  // Every failure leaves through here, so every failure is remembered. See `FAILURE_CACHE_MS`.
  const refuse = (reason) => {
    const value = { ok: false, reason };
    cache.set(key, { at: Date.now(), value });
    return { ...value, cached: false };
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let body;
  try {
    const r = await fetch(process.env.OVERPASS_URL || DEFAULT_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
        // ⚠️ Overpass asks automated clients to identify themselves. A generic product name and
        // nothing else: no contact address, no deployment host, nothing about the participant.
        "user-agent": "olduvai-exchange-web",
      },
      body: `data=${encodeURIComponent(buildQuery(centre.latitude, centre.longitude, radius * 1000))}`,
      signal: controller.signal,
    });
    if (!r.ok) {
      return refuse(
        r.status === 429
          ? "the places provider is rate-limiting this address (HTTP 429)"
          : r.status === 504
            ? "the places provider timed out scanning this area (HTTP 504)"
            : `the places provider answered HTTP ${r.status}`
      );
    }
    // ⚠️ Checked before parsing, because Overpass reports a dead database as `200 OK` with an
    // HTML page. Left to `r.json()` that throws a syntax error, which the catch below would
    // report as "could not be reached" — about a server that was reached and said, in prose,
    // exactly what was wrong with it.
    if (!(r.headers.get("content-type") ?? "").includes("json")) {
      return refuse("the places provider answered with an error page instead of data");
    }
    body = await r.json();
  } catch (e) {
    return refuse(
      e?.name === "AbortError"
        ? "the places provider did not answer in time"
        : "the places provider could not be reached"
    );
  } finally {
    clearTimeout(timer);
  }

  const elements = Array.isArray(body?.elements) ? body.elements : [];

  // ⚠️ Deduplicated on kind and name within ~1 km. OSM routinely holds a station as both a
  // node and a building outline, and an aerodrome as a node and an area; without this the board
  // lists one place twice and the two rows "agree" with each other.
  const seen = new Map();
  for (const element of elements) {
    const place = normalise(element);
    if (!place) continue;
    const cellKey = `${place.kind}|${place.name.toLowerCase()}|${place.latitude.toFixed(2)},${place.longitude.toFixed(2)}`;
    const prior = seen.get(cellKey);
    // Prefer the node: it is the mapper's chosen point, where a centroid is a computed one.
    if (!prior || (prior.geometry !== "point" && place.geometry === "point")) {
      seen.set(cellKey, place);
    }
  }

  const value = {
    ok: true,
    places: [...seen.values()],
    radius_km: radius,
    centre,
    truncated: elements.length >= MAX_ELEMENTS,
  };
  cache.set(key, { at: Date.now(), value });
  return { ...value, cached: false };
}
