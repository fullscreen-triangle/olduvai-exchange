/**
 * `handoff.js` — a track crossing a navigation, and what must not come out the other side.
 *
 * ⚠️ The failure modes these cases are chosen for:
 *
 * - **Trusting what was stored.** Anything on the origin can write the key. A malformed value
 *   must come back as "nothing usable", never as a track.
 * - **A silently truncated track.** Past the bound the hand-off is refused whole; a shortened
 *   track would be measured as a shorter journey.
 * - **A throwing storage area.** Quota exceeded and storage disabled are ordinary browser
 *   states, and neither function may throw.
 * - **Extra fields riding along.** Only `t` and the two coordinates are stored.
 *
 * The storage below is a plain object: nothing here touches a browser.
 *
 * Run: `node --test web/src/lib/script/handoff.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { SANDBOX_TRACK_KEY, MAX_HANDED_POINTS, handTrack, readHandedTrack, clearHandedTrack } from "./handoff.js";

function memory() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
  };
}

const POINTS = [
  { t: 0, e: 0, n: 0 },
  { t: 10, e: 30, n: 0 },
];

test("a track handed over is read back as the provider shape", () => {
  const s = memory();
  assert.deepEqual(handTrack(s, { label: "the Tracks page", points: POINTS }), { ok: true });
  assert.deepEqual(readHandedTrack(s), { ok: true, data: { label: "the Tracks page", points: POINTS } });
});

test("geographic points are carried as such", () => {
  const s = memory();
  const geo = [{ t: 0, lat: 0, lon: 30 }, { t: 60, lat: 0.01, lon: 30 }];
  handTrack(s, { points: geo });
  assert.deepEqual(readHandedTrack(s).data, { label: "another page", points: geo });
});

test("only time and the two coordinates are stored", () => {
  const s = memory();
  handTrack(s, { label: "x", points: POINTS.map((p) => ({ ...p, heart_rate: 150, device: "serial-123" })) });
  assert.doesNotMatch(s.map.get(SANDBOX_TRACK_KEY), /heart_rate|serial-123/);
});

test("nothing handed over is a refusal that says where a track comes from", () => {
  const r = readHandedTrack(memory());
  assert.deepEqual([r.ok, r.reason], [false, "no_track"]);
  assert.match(r.note, /Tracks page/);
  assert.equal(readHandedTrack(null).reason, "no_track");
  assert.equal(readHandedTrack({}).reason, "no_track");
});

test("a track that is too short, too long or malformed is refused whole", () => {
  const s = memory();
  for (const points of [
    null,
    [],
    [POINTS[0]],
    [{ t: 0, e: 0, n: 0 }, { t: 10, e: NaN, n: 0 }],
    [{ t: 0, e: 0, n: 0 }, { t: 10, lat: 1, lon: 1 }],
    [{ e: 0, n: 0 }, { e: 1, n: 1 }],
    Array.from({ length: MAX_HANDED_POINTS + 1 }, (_, i) => ({ t: i, e: i, n: 0 })),
  ]) {
    assert.equal(handTrack(s, { points }).ok, false);
  }
  assert.equal(s.map.size, 0);
  assert.equal(handTrack(s, { points: Array.from({ length: MAX_HANDED_POINTS }, (_, i) => ({ t: i, e: i, n: 0 })) }).ok, true);
});

test("what is read is checked again, whoever wrote it", () => {
  const s = memory();
  for (const raw of ["not json", "{}", '{"points":[]}', '{"points":[{"t":0,"e":0,"n":0}]}', '{"points":[{"t":0,"e":0,"n":0},{"t":"10","e":1,"n":1}]}', "null", "3"]) {
    s.map.set(SANDBOX_TRACK_KEY, raw);
    const r = readHandedTrack(s);
    assert.deepEqual([r.ok, r.reason], [false, "malformed_track"], raw);
  }
});

test("a storage area that throws is contained in both directions", () => {
  const full = { setItem() { throw new Error("QuotaExceededError"); }, getItem() { throw new Error("SecurityError"); }, removeItem() { throw new Error("no"); } };
  assert.deepEqual(handTrack(full, { points: POINTS }), { ok: false, reason: "QuotaExceededError" });
  assert.equal(readHandedTrack(full).reason, "no_track");
  assert.doesNotThrow(() => clearHandedTrack(full));
  assert.doesNotThrow(() => clearHandedTrack(null));
  assert.equal(handTrack(null, { points: POINTS }).ok, false);
});

test("clearing forgets the track", () => {
  const s = memory();
  handTrack(s, { points: POINTS });
  clearHandedTrack(s);
  assert.equal(readHandedTrack(s).ok, false);
});
