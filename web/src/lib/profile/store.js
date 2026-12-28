/**
 * The profile the exchange works toward. There is one.
 *
 * # ⭐ What changed: one profile, the exchange's, and not a book of them
 *
 * Note 54 kept a book of profiles in each browser and reported every item for whichever was
 * selected. A participant who had written "maize near Gaborone" was then shown Gaborone's
 * weather, ground, sky and roads, while the reasons (note 57) were worked out for Skukuza: two
 * places on one exchange, and every tool pulling toward a different one.
 *
 * There is now **one profile** ([`PROFILE`]), for one piece of ground (`lib/reason/example.js`),
 * and every item, every reason and every extension assembled at run time is for it. Nothing is
 * written, chosen or removed by a participant, and nothing about it is kept in the browser: it
 * is the same for everyone who signs in (note 58).
 *
 * ⚠️ The profile's place is **declared**, not observed. A page that reports for it says so
 * (`centre.declared` from the feeds), and nothing a profile says enters the position log.
 *
 * ⚠️ A book kept by an earlier build (`localStorage` key `olduvai.profiles.v1`) is no longer
 * read. It is left where it is: removing something a participant wrote is not this file's to do.
 */

import { PROFILE_VERSION, WX } from "../gdw/profile.js";
import { EXAMPLE_PLACE, EXAMPLE_TITLE } from "../reason/example.js";

/** A profile of a place alone: nothing is required of the weather there. */
export function placeProfile({ place, title }) {
  if (!place || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) {
    throw new Error("a profile needs a place with a latitude and a longitude");
  }
  const where = [place.name, place.country].filter(Boolean).join(", ");
  return {
    profile_version: PROFILE_VERSION,
    id: slug(`place-${place.name ?? "here"}`),
    title: title ?? (where || "A place"),
    profile_of: WX,
    crop: null,
    place: {
      name: place.name ?? null,
      country: place.country ?? null,
      region: place.region ?? null,
      latitude: place.latitude,
      longitude: place.longitude,
      elevation_m: Number.isFinite(place.elevation_m) ? place.elevation_m : null,
      source: place.source ?? "entered",
    },
    season: null,
    settings: {},
    stages: [],
    requirements: [],
  };
}

export const slug = (text) =>
  String(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);

/** Whether this is something the pages can report for: a version they read and a place. */
export function usable(p) {
  return (
    !!p &&
    typeof p === "object" &&
    typeof p.id === "string" &&
    p.id.length > 0 &&
    p.profile_version === PROFILE_VERSION &&
    Number.isFinite(p.place?.latitude) &&
    Number.isFinite(p.place?.longitude) &&
    Math.abs(p.place.latitude) <= 90 &&
    Math.abs(p.place.longitude) <= 180
  );
}

/** Whether a profile states requirements of the weather (a crop profile does; a place does not). */
export const hasRequirements = (p) => Array.isArray(p?.requirements) && p.requirements.length > 0 && !!p.season;

/**
 * The one profile: a place alone, so nothing is required of its weather.
 *
 * ⚠️ Frozen, with its place. A page that changed it would change it for every other page in the
 * tab and for nobody else, which is the disagreement this file was rewritten to end.
 */
export const PROFILE = (() => {
  const p = placeProfile({ place: EXAMPLE_PLACE, title: EXAMPLE_TITLE });
  Object.freeze(p.place);
  return Object.freeze(p);
})();

/** `lat,lon` to five places (about a metre), the form the feeds read as `at=`. */
export const placeParam = (place) => `${place.latitude.toFixed(5)},${place.longitude.toFixed(5)}`;

/** Read `at=lat,lon`. `null` for anything that is not two numbers on the Earth. */
export function parsePlaceParam(text) {
  if (typeof text !== "string") return null;
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const latitude = Number(m[1]);
  const longitude = Number(m[2]);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}
