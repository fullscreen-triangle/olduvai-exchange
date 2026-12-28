import { test } from "node:test";
import assert from "node:assert/strict";

import { buildProfile } from "../gdw/profile.js";
import { LEFT_RAIL, RIGHT_RAIL } from "../navigation.js";
import { FAMILIES, ITEMS, LAYERS, PROFILES_HREF, familyOf, labelOf, listedFamilies } from "./items.js";
import { EXAMPLE_PLACE, EXAMPLE_TITLE } from "../reason/example.js";
import { DATASETS } from "../registry/catalogue.js";
import { PROFILE, hasRequirements, parsePlaceParam, placeParam, placeProfile, usable } from "./store.js";
import * as store from "./store.js";

const maize = () => buildProfile({ crop: "maize", place: EXAMPLE_PLACE, now: "2026-12-11T00:00:00Z" });

test("the list covers every page of the two rails, names none twice, and invents none", () => {
  const filed = FAMILIES.flatMap((f) => f.items);
  assert.equal(new Set(filed).size, filed.length, "a page is filed in two families");
  const rail = [...LEFT_RAIL, ...RIGHT_RAIL].map((e) => e.href);
  for (const href of filed) assert.ok(rail.includes(href), `${href} is in a family and in no rail`);

  const listed = listedFamilies().flatMap((f) => f.items);
  assert.equal(new Set(listed).size, listed.length, "a page is listed twice");
  for (const href of rail) {
    if (href === PROFILES_HREF) continue;
    assert.ok(listed.includes(href), `${href} is in a rail and not in the list`);
  }
  // A page filed in no family is listed under Exchange, never under a family about the profile.
  const exchange = listedFamilies().find((f) => f.key === "exchange").items;
  for (const href of listed) if (!filed.includes(href)) assert.ok(exchange.includes(href), href);
});

test("an item belongs to a family that is about the profile, and names a layer the scene has", () => {
  const layers = new Set(LAYERS.map((l) => l.key));
  for (const [href, item] of Object.entries(ITEMS)) {
    assert.equal(familyOf(href)?.profile, true, href);
    assert.ok(item.question.endsWith("?"), `${href}: the question is a question`);
    assert.ok(item.reads.includes("place") || item.reads.includes("crop"), href);
    if (item.layer !== null) assert.ok(layers.has(item.layer), `${href}: no layer ${item.layer}`);
  }
  assert.equal(familyOf("/dashboard/position").profile, false);
  assert.equal(labelOf("/dashboard/crop-weather"), "Requirements");
  assert.equal(labelOf("/dashboard/finance"), "Finance");
});

test("a crop profile and a place profile are both usable; only the first has requirements", () => {
  const crop = maize();
  const place = placeProfile({ place: EXAMPLE_PLACE });
  assert.ok(usable(crop) && usable(place));
  assert.equal(hasRequirements(crop), true);
  assert.equal(hasRequirements(place), false);
  assert.equal(place.title, "Skukuza, South Africa");
  assert.throws(() => placeProfile({ place: { name: "nowhere" } }), /latitude/);
});

test("there is one profile, for the exchange's piece of ground, and nothing can change it", () => {
  assert.ok(usable(PROFILE));
  assert.equal(PROFILE.id, "place-skukuza");
  assert.equal(PROFILE.title, EXAMPLE_TITLE);
  assert.equal(PROFILE.place.latitude, EXAMPLE_PLACE.latitude);
  assert.equal(PROFILE.place.longitude, EXAMPLE_PLACE.longitude);
  assert.equal(hasRequirements(PROFILE), false, "a place alone: nothing is required of its weather");
  assert.ok(Object.isFrozen(PROFILE) && Object.isFrozen(PROFILE.place));
  assert.throws(() => {
    "use strict";
    PROFILE.place.latitude = 0;
  }, TypeError);
  assert.equal(placeParam(PROFILE.place), "-25.01970,31.49690");
});

test("no book of profiles is kept: nothing is added, chosen, removed or stored", () => {
  for (const gone of ["STORAGE_KEY", "emptyBook", "parseBook", "serialise", "selectedOf", "added", "replaced", "removed", "selecting"]) {
    assert.equal(gone in store, false, `${gone} is the arithmetic of a book, and there is one profile`);
  }
});

test("every catalogued record covers the profile's place", () => {
  const { latitude, longitude } = PROFILE.place;
  for (const d of DATASETS) {
    const { west, south, east, north } = d.spatial;
    assert.ok(west <= longitude && longitude <= east && south <= latitude && latitude <= north, d.id);
  }
});

test("a place travels to a feed as lat,lon and comes back the same to a metre", () => {
  assert.equal(placeParam(EXAMPLE_PLACE), "-25.01970,31.49690");
  assert.deepEqual(parsePlaceParam("-25.01970,31.49690"), { latitude: -25.0197, longitude: 31.4969 });
  for (const bad of ["", "abc", "91,0", "0,181", "1;2", "1,2,3", undefined, "1e3,2"]) {
    assert.equal(parsePlaceParam(bad), null, String(bad));
  }
});
