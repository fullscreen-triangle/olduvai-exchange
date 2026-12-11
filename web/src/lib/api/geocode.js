/**
 * A place name to a coordinate, for naming a haulage target.
 *
 * # ⭐ Why this is needed, and why it is not a position source
 *
 * The transport rail descends distance toward a **target**, and a participant states a target
 * as a name — "Mbare", "Beira" — not as a latitude. Something has to turn the one into the
 * other. Open-Meteo's geocoder is keyless and is the provider this repository already chose
 * for weather and elevation, so it is asked rather than a fourth vendor being added.
 *
 * ⚠️ **A geocoded coordinate is where a named place is. It is never where the participant
 * is.** That is the distinction `feeds/[feed].js` draws when it refuses `?lat=&lon=`: a
 * coordinate from the client must not stand in for an observed position. The result here feeds
 * only the *far end* of a journey. It is not an `Observation`, and nothing may fold it.
 *
 * # ⚠️ Names are ambiguous, and the answer is a list
 *
 * There is a Victoria Falls in two countries and a Chipinge that is a town and a district.
 * This returns up to `MAX_RESULTS` candidates with their country and region and lets the
 * participant choose. Picking the first would be this module deciding, silently, which place
 * someone meant — and the first result is ordered by the provider's notion of prominence, not
 * by nearness to the holding.
 */

const TIMEOUT_MS = 8000;

export const MAX_RESULTS = 6;

/**
 * Search for a place by name.
 *
 * Returns `{ok: true, results}` — possibly empty, which is an answer — or `{ok: false, reason}`.
 * Never throws.
 */
export async function geocode(name) {
  const query = typeof name === "string" ? name.trim() : "";
  // ⚠️ The provider answers a one-character query with an error and a two-character one with
  // exact matches only. Refusing below two here gives one stated reason instead of two
  // different provider behaviours to explain.
  if (query.length < 2) return { ok: false, reason: "a place name needs at least two characters" };
  if (query.length > 120) return { ok: false, reason: "that is too long to be a place name" };

  const url =
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}` +
    `&count=${MAX_RESULTS}&language=en&format=json`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let body;
  try {
    const r = await fetch(url, { headers: { accept: "application/json" }, signal: controller.signal });
    if (!r.ok) return { ok: false, reason: `HTTP ${r.status}` };
    body = await r.json();
  } catch (e) {
    return { ok: false, reason: e?.name === "AbortError" ? "timed out" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }

  // ⭐ No `results` key at all is how the provider says "nothing matched". That is `ok` with an
  // empty list: the search worked and found nothing, which the page words differently from an
  // outage.
  const raw = Array.isArray(body?.results) ? body.results : [];

  const results = raw
    .filter((r) => Number.isFinite(r?.latitude) && Number.isFinite(r?.longitude) && r?.name)
    .map((r) => ({
      id: `geonames:${r.id}`,
      name: r.name,
      kind: "named",
      latitude: r.latitude,
      longitude: r.longitude,
      country: typeof r.country === "string" ? r.country : null,
      region: typeof r.admin1 === "string" ? r.admin1 : null,
      population: Number.isFinite(r.population) ? r.population : null,
    }));

  return { ok: true, results };
}
