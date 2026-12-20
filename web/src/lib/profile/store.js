/**
 * The profiles a participant keeps, and which one the pages are reporting for.
 *
 * # ⭐ What changed: a profile is no longer one page's working state
 *
 * Note 48 made a profile a schema: a place, a season, and what the crop needs of the weather.
 * It lived in the Crop weather page's memory and was gone on the next navigation, and every
 * other page reported for somewhere else: wherever the participant's position had been folded.
 * So a grower in one town who wrote a profile for a field in another read a weather report for
 * the field and a terrain, a sky and a traffic page for the town.
 *
 * Now the profile is kept, one of them is selected, and every item that describes a place
 * (the conditions, the ground, the sky, the roads, and the requirements) is reported for the
 * selected profile's place. `items.js` says which pages those are.
 *
 * # ⚠️ Kept in this browser, and nowhere else
 *
 * The book of profiles is in `localStorage`. The exchange's server does not hold it: note 48
 * records that the server sees neither the place nor the crop of a weather profile, and
 * keeping profiles there would end that. A profile therefore does not follow an account to
 * another device; the Profiles page exports one as JSON and opens one from a file.
 *
 * ⚠️ A profile's place is **declared**, not observed. A page that reports for it says so
 * (`centre.declared` from the feeds), and nothing a profile says enters the position log.
 *
 * This file is the arithmetic on the book, with no browser in it. `useProfiles.js` is the hook.
 */

import { PROFILE_VERSION, WX } from "../gdw/profile.js";

/** Where the book is kept. The number is the book's own version, not the profile's. */
export const STORAGE_KEY = "olduvai.profiles.v1";

export const emptyBook = () => ({ selected: null, profiles: [] });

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
 * The book as it was stored, or an empty one.
 *
 * ⚠️ Anything unreadable is dropped and counted, never repaired: a profile whose place did not
 * survive would be reported for a default coordinate, which is a place nobody declared.
 */
export function parseBook(text) {
  let raw;
  try {
    raw = JSON.parse(text ?? "null");
  } catch {
    return { ...emptyBook(), dropped: text ? 1 : 0 };
  }
  if (!raw || !Array.isArray(raw.profiles)) return { ...emptyBook(), dropped: 0 };
  const profiles = [];
  const seen = new Set();
  let dropped = 0;
  for (const p of raw.profiles) {
    if (!usable(p) || seen.has(p.id)) {
      dropped += 1;
      continue;
    }
    seen.add(p.id);
    profiles.push(p);
  }
  const selected = seen.has(raw.selected) ? raw.selected : profiles[0]?.id ?? null;
  return { selected, profiles, dropped };
}

export const serialise = (book) => JSON.stringify({ selected: book.selected, profiles: book.profiles });

export const selectedOf = (book) => book.profiles.find((p) => p.id === book.selected) ?? null;

/** An id no profile in the book has yet: `maize-gaborone-2026`, then `-2`, `-3`. */
export function freeId(book, id) {
  const taken = new Set(book.profiles.map((p) => p.id));
  if (!taken.has(id)) return id;
  let n = 2;
  while (taken.has(`${id}-${n}`)) n += 1;
  return `${id}-${n}`;
}

/** Add a new profile and select it. Its id is changed if another profile has it. */
export function added(book, profile) {
  if (!usable(profile)) throw new Error("not a profile the pages can report for: it needs an id, a place and the profile version");
  const p = { ...profile, id: freeId(book, profile.id) };
  return { selected: p.id, profiles: [...book.profiles, p] };
}

/** Replace the profile that has this id. The selection does not move. */
export function replaced(book, id, profile) {
  if (!usable(profile)) throw new Error("not a profile the pages can report for");
  if (!book.profiles.some((p) => p.id === id)) throw new Error(`no profile \`${id}\``);
  return { selected: book.selected, profiles: book.profiles.map((p) => (p.id === id ? { ...profile, id } : p)) };
}

/** Remove a profile. If it was the selected one, the first that is left is selected. */
export function removed(book, id) {
  const profiles = book.profiles.filter((p) => p.id !== id);
  const selected = book.selected === id ? profiles[0]?.id ?? null : book.selected;
  return { selected, profiles };
}

export function selecting(book, id) {
  return book.profiles.some((p) => p.id === id) ? { ...book, selected: id } : book;
}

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
