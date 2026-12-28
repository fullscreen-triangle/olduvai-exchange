/**
 * The example terrain: Skukuza, in Kruger National Park, South Africa.
 *
 * Chosen as the place in Africa with the most kinds of open record for one piece of ground:
 * a satellite vegetation index since 2000, burned area since 2000, daily weather since 1940,
 * some 676,000 sighting records in the surrounding 33 × 40 km, and labelled camera-trap
 * images (`lib/registry/catalogue.js` has each, with what was read on 2026-12-28).
 *
 * The coordinates are those of the Skukuza flux tower (FLUXNET site ZA-Kru: 25.0197° S,
 * 31.4969° E, 359 m), so the satellite cell read here is the one the tower stands in.
 * ⚠️ The tower's own record is not used: its open copy covers 2000 to 2002 only.
 *
 * `fixtures/skukuza.json` holds the readings recorded for this place, which the tests run on.
 */
export const EXAMPLE_PLACE = Object.freeze({
  name: "Skukuza",
  region: "Kruger National Park",
  country: "South Africa",
  latitude: -25.0197,
  longitude: 31.4969,
  elevation_m: 359,
  source: "example",
});

export const EXAMPLE_TITLE = "Skukuza, Kruger National Park";
