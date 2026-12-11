/**
 * Geometry on the sphere, and on a flat local frame: the handful of functions a route record
 * and a reach ring need.
 *
 * # ⭐ Where these come from, and why they were rewritten rather than carried
 *
 * `notes/22-sighthound-audit.md` §2 credits `sighthound-core` with *"`GpsPoint`, haversine,
 * bearing, R-tree index, Douglas-Peucker. Solid and unremarkable"* and then §4 records that the
 * workspace holding it **does not build** — three of its nine members are absent from disk — and
 * that it has no tests. So there is nothing to import: the donor is a description of four
 * functions, and these are those four written against tests that could have failed.
 *
 * ⚠️ **One donor behaviour was deliberately not reproduced.** Its Douglas-Peucker measures
 * perpendicular distance in *degrees* and multiplies by 111 320. A degree of longitude is that
 * long only on the equator; at 48°N it is 74 km, so an east-west deviation is overstated by
 * half and the tolerance is in effect a third tighter across a north-south track than across
 * an east-west one. A track is simplified differently depending on which way it runs. `simplify` below takes points already in a local metric frame — east and north in
 * metres, which is what the track engine emits — so the tolerance means the same thing in every
 * direction.
 *
 * # ⚠️ No clock, no RNG, no I/O
 *
 * Same contract as every other file in this folder. Everything here is a function of its
 * arguments.
 */

/**
 * Mean Earth radius in metres (IUGG).
 *
 * ⚠️ The same value `probes.js` uses for `greatCircleKm`, in the other unit. A sphere is wrong
 * by up to 0.3% against the ellipsoid, which on a 100 km haul is 300 m: fine for a bearing and
 * for a reach ring, and the reason nothing here is offered as a survey distance.
 */
export const EARTH_RADIUS_M = 6_371_008.8;

const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

const isCoord = (p) =>
  p != null && Number.isFinite(p.latitude) && Number.isFinite(p.longitude);

/** Great-circle distance in metres between two `{ latitude, longitude }` points. */
export function distanceM(a, b) {
  if (!isCoord(a) || !isCoord(b)) return NaN;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Initial bearing from `a` to `b`, degrees clockwise from north, in `[0, 360)`.
 *
 * ⚠️ `null` for coincident points. Two identical coordinates have no direction between them,
 * and `atan2(0, 0)` would answer `0` — north — which is a confident statement about nothing.
 */
export function bearingDeg(a, b) {
  if (!isCoord(a) || !isCoord(b)) return null;
  if (a.latitude === b.latitude && a.longitude === b.longitude) return null;
  const la1 = toRad(a.latitude);
  const la2 = toRad(b.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const y = Math.sin(dLon) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * The point reached from `from` after `metres` along initial bearing `bearing`.
 *
 * Longitude is normalised to `[-180, 180)` so a ring drawn across the antimeridian does not
 * come back with a 359° jump in the middle of it.
 */
export function destinationPoint(from, bearing, metres) {
  if (!isCoord(from) || !Number.isFinite(bearing) || !Number.isFinite(metres)) return null;
  const delta = metres / EARTH_RADIUS_M;
  const theta = toRad(bearing);
  const la1 = toRad(from.latitude);
  const lo1 = toRad(from.longitude);
  const sinLa2 = Math.sin(la1) * Math.cos(delta) + Math.cos(la1) * Math.sin(delta) * Math.cos(theta);
  const la2 = Math.asin(Math.max(-1, Math.min(1, sinLa2)));
  const lo2 =
    lo1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(la1),
      Math.cos(delta) - Math.sin(la1) * sinLa2
    );
  return {
    latitude: toDeg(la2),
    longitude: ((toDeg(lo2) + 540) % 360) - 180,
  };
}

/**
 * A closed ring of points all `metres` from `centre`.
 *
 * ⭐ This is the one working piece of the donor's `web_tool.py` — its "reachable region" — and
 * it is worth saying exactly what it is: **the set of places at one great-circle distance**. It
 * is not where a lorry can get to. No road is consulted, so the ring is an outer bound: nothing
 * outside it is reachable at that speed, and most of what is inside it is not reachable either.
 * `journey` code that wants a claim about roads must ask a router; this is the free prior.
 *
 * The first point is repeated last, so the ring closes without the caller remembering to.
 */
export function ring(centre, metres, steps = 72) {
  if (!isCoord(centre) || !(metres > 0) || !(steps >= 3)) return [];
  const out = [];
  for (let i = 0; i < steps; i += 1) {
    out.push(destinationPoint(centre, (360 * i) / steps, metres));
  }
  out.push(out[0]);
  return out;
}

/**
 * The band of distances reachable in `minutes` at a stated speed bracket, in metres.
 *
 * ⚠️ `slowKmh` and `fastKmh` have no defaults, for the reason `probes.js` gives for
 * `geometryProbe`: a speed table shipped in the module is a number nobody can point at a
 * measurement for. The caller states the bracket, so the caller is the one who has to justify
 * it — and a caller that cannot gets `null` rather than a ring drawn at somebody's guess.
 */
export function reachBandM(minutes, { slowKmh, fastKmh } = {}) {
  if (!(minutes > 0)) return null;
  if (!Number.isFinite(slowKmh) || !Number.isFinite(fastKmh)) return null;
  if (slowKmh <= 0 || fastKmh < slowKmh) return null;
  const hours = minutes / 60;
  return { lo: slowKmh * hours * 1000, hi: fastKmh * hours * 1000 };
}

/**
 * Distance from point `p` to the segment `a`–`b`, all in one flat metric frame `{e, n}`.
 *
 * ⚠️ To the **segment**, not to the infinite line through it. A point beyond an endpoint is
 * measured to that endpoint, otherwise a track that doubles back would be judged close to a
 * chord it never came near.
 */
export function segmentDistance(p, a, b) {
  const de = b.e - a.e;
  const dn = b.n - a.n;
  const len2 = de * de + dn * dn;
  // ⚠️ `Math.sqrt(x*x + y*y)`, not `Math.hypot`. `hypot` guards against overflow that cannot
  // occur at track scale and measured about twice as slow here (82 ns against 42 ns a call),
  // in the one function `simplify` calls in its inner loop.
  if (len2 === 0) {
    const pe = p.e - a.e;
    const pn = p.n - a.n;
    return Math.sqrt(pe * pe + pn * pn);
  }
  const t = Math.max(0, Math.min(1, ((p.e - a.e) * de + (p.n - a.n) * dn) / len2));
  const re = p.e - (a.e + t * de);
  const rn = p.n - (a.n + t * dn);
  return Math.sqrt(re * re + rn * rn);
}

/**
 * Douglas-Peucker simplification of a track in a flat metric frame.
 *
 * Returns the **indices** kept, ascending, so the caller keeps whatever objects it passed in —
 * timestamps, bands, statuses — and nothing here has to know about them.
 *
 * ⭐ Iterative, not recursive. A day's logging at 1 Hz is 86 400 points, and the worst case for
 * the recursive form is a depth equal to the point count.
 *
 * ⚠️ **This is a drawing aid and must stay one.** It discards points that lie within
 * `toleranceM` of the simplified line, which is exactly right for putting ten thousand fixes on
 * a canvas and exactly wrong for anything that measures: the kept points understate path length
 * by construction. Distance comes from the engine's admitted increments (`track.js`), never
 * from summing the survivors of this function.
 */
export function simplify(points, toleranceM) {
  const n = points?.length ?? 0;
  if (n <= 2 || !(toleranceM > 0)) return Array.from({ length: n }, (_, i) => i);

  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];

  while (stack.length) {
    const [first, last] = stack.pop();
    let worst = 0;
    let index = -1;
    for (let i = first + 1; i < last; i += 1) {
      const d = segmentDistance(points[i], points[first], points[last]);
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (index !== -1 && worst > toleranceM) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }

  const out = [];
  for (let i = 0; i < n; i += 1) if (keep[i]) out.push(i);
  return out;
}
