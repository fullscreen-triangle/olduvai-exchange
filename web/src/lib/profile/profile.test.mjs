import { test } from "node:test";
import assert from "node:assert/strict";

import { buildProfile } from "../gdw/profile.js";
import { LEFT_RAIL, RIGHT_RAIL } from "../navigation.js";
import { FAMILIES, ITEMS, LAYERS, PROFILES_HREF, familyOf, labelOf, listedFamilies } from "./items.js";
import {
  added, emptyBook, freeId, hasRequirements, parseBook, parsePlaceParam, placeParam, placeProfile, removed, replaced,
  selectedOf, selecting, serialise, usable,
} from "./store.js";

const gaborone = { name: "Gaborone", country: "Botswana", latitude: -24.6545, longitude: 25.9086 };
const maize = () => buildProfile({ crop: "maize", place: gaborone, now: "2026-12-11T00:00:00Z" });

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
  const place = placeProfile({ place: gaborone });
  assert.ok(usable(crop) && usable(place));
  assert.equal(hasRequirements(crop), true);
  assert.equal(hasRequirements(place), false);
  assert.equal(place.title, "Gaborone, Botswana");
  assert.throws(() => placeProfile({ place: { name: "nowhere" } }), /latitude/);
});

test("adding selects, a second profile with the same id gets its own, and removing reselects", () => {
  let book = added(emptyBook(), maize());
  assert.equal(book.selected, "maize-gaborone-2026");
  book = added(book, maize());
  assert.equal(book.selected, "maize-gaborone-2026-2");
  assert.equal(freeId(book, "maize-gaborone-2026"), "maize-gaborone-2026-3");
  book = selecting(book, "maize-gaborone-2026");
  assert.equal(selectedOf(book).id, "maize-gaborone-2026");
  assert.equal(selecting(book, "no-such").selected, "maize-gaborone-2026");
  book = removed(book, "maize-gaborone-2026");
  assert.equal(book.selected, "maize-gaborone-2026-2");
  assert.equal(removed(book, "maize-gaborone-2026-2").selected, null);
});

test("replacing keeps the id and the selection", () => {
  const book = added(emptyBook(), maize());
  const edited = { ...maize(), id: "something-else", title: "My field" };
  const next = replaced(book, "maize-gaborone-2026", edited);
  assert.equal(next.profiles[0].id, "maize-gaborone-2026");
  assert.equal(next.profiles[0].title, "My field");
  assert.throws(() => replaced(book, "absent", edited), /no profile/);
});

test("a stored book survives a round trip, and what cannot be read is dropped and counted", () => {
  const book = added(added(emptyBook(), maize()), placeProfile({ place: gaborone }));
  const back = parseBook(serialise(book));
  assert.deepEqual(back.profiles, book.profiles);
  assert.equal(back.selected, book.selected);
  assert.equal(back.dropped, 0);

  const broken = JSON.stringify({ selected: "gone", profiles: [maize(), { id: "x" }, { ...maize(), place: {} }, maize()] });
  const read = parseBook(broken);
  assert.equal(read.profiles.length, 1);
  assert.equal(read.dropped, 3);
  assert.equal(read.selected, "maize-gaborone-2026", "a selection that no longer exists falls to the first profile");
  assert.deepEqual(parseBook("{not json"), { selected: null, profiles: [], dropped: 1 });
  assert.deepEqual(parseBook(null), { selected: null, profiles: [], dropped: 0 });
});

test("a place travels to a feed as lat,lon and comes back the same to a metre", () => {
  assert.equal(placeParam(gaborone), "-24.65450,25.90860");
  assert.deepEqual(parsePlaceParam("-24.65450,25.90860"), { latitude: -24.6545, longitude: 25.9086 });
  for (const bad of ["", "abc", "91,0", "0,181", "1;2", "1,2,3", undefined, "1e3,2"]) {
    assert.equal(parsePlaceParam(bad), null, String(bad));
  }
});
