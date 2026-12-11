/**
 * Trajectory features: what the donor called S-entropy, under its own name.
 *
 * # ⭐ What this replaces, and what it keeps
 *
 * The donor's `gps_trajectory.py` computes three "S-entropy coordinates" and describes them as
 * the atmosphere's partition state at a point. `notes/22-sighthound-audit.md` §5 traced them:
 *
 * > *Relabelled, `S_k`/`S_t`/`S_e` are **three heuristics over velocity variance, velocity
 * > magnitude, and turn angle.** They are trajectory features. Nothing downstream requires the
 * > atmospheric interpretation — the theory is separable from the code without loss.*
 *
 * So the three quantities are kept and the interpretation is not. They are real, they are cheap,
 * and they do describe a track: how uneven its speed was, how fast it went, how much it turned.
 * A stop-start run to a depot and a steady haul on a trunk road differ in exactly these three
 * numbers. What they are **not** is a measurement of air, and nothing here says so.
 *
 * ⚠️ **What was not carried, and what stands in its place.** The donor squashes each feature
 * through a hand-tuned curve with fixed "Munich October" constants —
 * `S_k = 0.55 + 0.15·tanh(2·cv)`, `S_t = 0.4·0.25 + 0.6·v/15`, `S_e = 0.35 + 0.15·(1 − cos θ)`
 * — which pins every track into a narrow band around a number someone chose, and makes two very
 * different tracks look alike. **Replacement:** the raw features in their own units, and — only
 * because the scripting language has a three-number coordinate type that tutorials use —
 * [`normalisedFeatures`], a triple in `[0, 1]` whose every normaliser is named in its return
 * value and marked authored or bounded.
 *
 * # ⚠️ No clock, no RNG, no I/O
 *
 * Every function here is a function of the points it is given.
 */

import { distanceM, bearingDeg } from "../silk/geodesy.js";

/**
 * The reference pace for [`normalisedFeatures`], in metres per second.
 *
 * ⚠️ **Authored.** 120 km/h, a common statutory open-road limit, chosen because `README.md`
 * requires a normaliser to come from *"physical or contractual bounds, never from observed
 * data"* and a legal limit is the nearest thing a road speed has to one. It is not a property
 * of any track; a caller with a better bound — a fleet's governed speed — passes its own.
 */
export const PACE_REFERENCE_MPS = 120 / 3.6;

const finite = (x) => typeof x === "number" && Number.isFinite(x);

/**
 * Which frame a list of points is in: `"metres"`, `"degrees"`, or `null`.
 *
 * ⚠️ Decided from the **first** point and then required of all of them by [`toLocal`]. A track
 * mixing the two frames is not a track, and guessing per point would silently put a latitude
 * of 48 next to a northing of 48 m.
 */
export function frameOf(points) {
  const p = points?.[0];
  if (!p) return null;
  if (finite(p.e) && finite(p.n)) return "metres";
  if (finite(p.lat) && finite(p.lon)) return "degrees";
  return null;
}

/**
 * Normalise a track to `{ t, e, n }` in metres, east and north of its own first point.
 *
 * Returns `{ ok: true, points, frame }` or `{ ok: false, reason }`.
 *
 * ⭐ A geographic track is laid out by distance and bearing from its first point (an azimuthal
 * projection), using the two functions `lib/silk/geodesy.js` already tests. Over a track's own
 * extent that is exact along rays from the origin and wrong by a fraction of a percent across
 * them at tens of kilometres — small against GPS noise, and the reason these features are
 * offered as descriptions of a track's shape, never as a survey of it.
 *
 * ⚠️ Fewer than two points is refused. One point has no speed and no direction, and every
 * feature below would be a division by zero dressed as a zero.
 */
export function toLocal(points) {
  if (!Array.isArray(points) || points.length < 2) {
    return { ok: false, reason: "a track needs at least two points" };
  }
  const frame = frameOf(points);
  if (!frame) {
    return { ok: false, reason: "points must be {t, e, n} in metres or {t, lat, lon} in degrees" };
  }

  const out = [];
  if (frame === "metres") {
    for (const p of points) {
      if (!finite(p.t) || !finite(p.e) || !finite(p.n)) {
        return { ok: false, reason: "every point needs a finite t, e and n" };
      }
      out.push({ t: p.t, e: p.e, n: p.n });
    }
    return { ok: true, points: out, frame };
  }

  const origin = { latitude: points[0].lat, longitude: points[0].lon };
  for (const p of points) {
    if (!finite(p.t) || !finite(p.lat) || !finite(p.lon)) {
      return { ok: false, reason: "every point needs a finite t, lat and lon" };
    }
    if (Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) {
      return { ok: false, reason: "a latitude is within 90 degrees and a longitude within 180" };
    }
    const here = { latitude: p.lat, longitude: p.lon };
    const d = distanceM(origin, here);
    const b = bearingDeg(origin, here);
    // `bearingDeg` is null for a point coincident with the origin, where the offset is zero.
    const rad = b === null ? 0 : (b * Math.PI) / 180;
    out.push({ t: p.t, e: d * Math.sin(rad), n: d * Math.cos(rad) });
  }
  return { ok: true, points: out, frame };
}

/**
 * The segments between consecutive points: `{ index, t0, t1, dt, length, speed, heading }`.
 *
 * `heading` is degrees clockwise from north, or `null` for a segment of zero length.
 *
 * ⚠️ A pair whose timestamps do not increase is **skipped and counted**, not repaired. Time
 * running backwards between two fixes is a fault in the record; a speed computed across it
 * would be negative or infinite, and clamping it would hide the fault inside a mean.
 */
export function segments(local) {
  const out = [];
  let skipped = 0;
  for (let i = 1; i < local.length; i += 1) {
    const a = local[i - 1];
    const b = local[i];
    const dt = b.t - a.t;
    if (!(dt > 0)) {
      skipped += 1;
      continue;
    }
    const de = b.e - a.e;
    const dn = b.n - a.n;
    const length = Math.sqrt(de * de + dn * dn);
    out.push({
      index: i - 1,
      t0: a.t,
      t1: b.t,
      dt,
      length,
      speed: length / dt,
      heading: length > 0 ? ((Math.atan2(de, dn) * 180) / Math.PI + 360) % 360 : null,
    });
  }
  return { segments: out, skipped };
}

/** Path length in metres: the sum of segment lengths. */
export function pathLength(segs) {
  return segs.reduce((s, x) => s + x.length, 0);
}

/**
 * Mean speed in m/s: distance over time, or `null` when no time elapsed.
 *
 * ⭐ Total distance over total time — the time-weighted mean of the segment speeds — rather
 * than the plain average of them. A receiver logging once a second on the move and once a
 * minute at rest would otherwise report a "mean speed" dominated by however many samples it
 * happened to take while moving.
 */
export function meanSpeed(segs) {
  const time = segs.reduce((s, x) => s + x.dt, 0);
  return time > 0 ? pathLength(segs) / time : null;
}

/**
 * Coefficient of variation of speed: time-weighted standard deviation over the mean.
 *
 * ⚠️ `null` when the mean is zero. A track that never moved has no *relative* variation to
 * report, and answering `0` would say "perfectly steady" of something that was not travelling.
 */
export function speedVariation(segs) {
  const mean = meanSpeed(segs);
  if (mean === null || !(mean > 0)) return null;
  const time = segs.reduce((s, x) => s + x.dt, 0);
  const variance = segs.reduce((s, x) => s + x.dt * (x.speed - mean) ** 2, 0) / time;
  return Math.sqrt(variance) / mean;
}

/**
 * The turn at each vertex between two moving segments: `{ index, t, turn }`, `turn` in
 * `[0, 180]` degrees.
 *
 * ⚠️ Only between segments that both have a heading. A zero-length segment has no direction,
 * and — the case that matters in practice — a receiver standing still jitters by a few metres
 * in random directions, which reads as a string of violent turns. Those are not measured here
 * as zero or as anything else; the vertex is simply not a turn.
 */
export function turnAngles(segs) {
  const out = [];
  for (let i = 1; i < segs.length; i += 1) {
    const a = segs[i - 1];
    const b = segs[i];
    // Two segments either side of a skipped pair do not share a vertex.
    if (b.index !== a.index + 1) continue;
    if (a.heading === null || b.heading === null) continue;
    const raw = Math.abs(b.heading - a.heading) % 360;
    out.push({ index: b.index, t: b.t0, turn: raw > 180 ? 360 - raw : raw });
  }
  return out;
}

/** Mean absolute turn in degrees, or `null` when the track has no vertex that is a turn. */
export function meanTurn(turns) {
  return turns.length ? turns.reduce((s, x) => s + x.turn, 0) / turns.length : null;
}

/**
 * Everything above, for one track.
 *
 * Returns `{ ok: true, frame, count, duration_s, length_m, mean_speed_mps, speed_cv,
 * mean_turn_deg, skipped, local, segments, turns }` or `{ ok: false, reason }`.
 *
 * ⚠️ `meaning` travels with the numbers. These are descriptions of how a track was driven, and
 * the sentence saying so is attached here, once, so that no caller has to remember to add it
 * and none can forget.
 */
export function trackFeatures(points) {
  const local = toLocal(points);
  if (!local.ok) return { ok: false, reason: local.reason };
  const { segments: segs, skipped } = segments(local.points);
  if (!segs.length) {
    return { ok: false, reason: "no two consecutive points have increasing timestamps" };
  }
  const turns = turnAngles(segs);
  return {
    ok: true,
    frame: local.frame,
    count: local.points.length,
    duration_s: local.points[local.points.length - 1].t - local.points[0].t,
    length_m: pathLength(segs),
    mean_speed_mps: meanSpeed(segs),
    speed_cv: speedVariation(segs),
    mean_turn_deg: meanTurn(turns),
    skipped,
    local: local.points,
    segments: segs,
    turns,
    meaning:
      "features of this track's shape and pacing — they describe how it was travelled and carry no atmospheric meaning",
  };
}

/**
 * The three features as a triple in `[0, 1]`, with every normaliser stated.
 *
 * | component | from | normaliser | kind |
 * |---|---|---|---|
 * | `variability` | speed variation `cv` | `cv / (1 + cv)` | bounded by construction |
 * | `pace` | mean speed | `÷ paceReferenceMps`, clipped at 1 | ⚠️ authored |
 * | `turning` | mean absolute turn | `÷ 180°` | bounded: a turn cannot exceed 180° |
 *
 * ⭐ Two of the three need no chosen constant. `cv / (1 + cv)` is `σ / (σ + μ)`, which lies in
 * `[0, 1)` for any track; a turn is at most a reversal. Only `pace` needs a reference, and it
 * is returned in `normalisers` marked `authored` so a page can say which third of the triple
 * rests on a choice.
 *
 * ⚠️ A component whose feature is undefined is `null`, and stays `null`. A stationary track has
 * no variability and no turning; reporting `0` for them would place it at the "perfectly steady,
 * perfectly straight" corner of the cube, which is a claim about a journey that did not happen.
 *
 * ⚠️ `clipped` is reported rather than hidden. A track averaging faster than the reference is
 * outside what the normaliser was authored for, and the page should say so instead of showing
 * a quiet `1.00`.
 */
export function normalisedFeatures(features, { paceReferenceMps = PACE_REFERENCE_MPS } = {}) {
  const cv = features?.speed_cv;
  const v = features?.mean_speed_mps;
  const turn = features?.mean_turn_deg;
  const usable = finite(paceReferenceMps) && paceReferenceMps > 0;
  const rawPace = finite(v) && usable ? v / paceReferenceMps : null;
  return {
    variability: finite(cv) ? cv / (1 + cv) : null,
    pace: rawPace === null ? null : Math.min(1, rawPace),
    turning: finite(turn) ? turn / 180 : null,
    clipped: rawPace !== null && rawPace > 1,
    label: "normalised trajectory features",
    normalisers: {
      variability: { rule: "cv / (1 + cv)", kind: "bounded" },
      pace: { rule: "mean speed / reference, clipped at 1", reference_mps: usable ? paceReferenceMps : null, kind: "authored" },
      turning: { rule: "mean absolute turn / 180 degrees", kind: "bounded" },
    },
  };
}

/**
 * Which regions of a partition contain a triple.
 *
 * `partition.regions` are `{ name, bounds: [[lo, hi], [lo, hi], [lo, hi]] }` in the triple's
 * own order. Returns the names of every region whose three intervals all contain the
 * corresponding component, bounds included.
 *
 * ⭐ A **list**, for the reason `lib/silk/terrain.js` returns a class *set*: regions are drawn by
 * whoever wrote the script and may overlap or leave gaps. One name means the partition resolved
 * the track; several mean it did not; none means the track falls outside everything declared —
 * and each of those is a different finding.
 *
 * ⚠️ A triple with a `null` component is in **no** region. "Not defined" is not "inside".
 */
export function regionsContaining(partition, triple) {
  const values = [triple?.[0], triple?.[1], triple?.[2]];
  if (!values.every(finite)) return [];
  const names = [];
  for (const region of partition?.regions ?? []) {
    const inside = region.bounds.every(([lo, hi], i) => values[i] >= lo && values[i] <= hi);
    if (inside) names.push(region.name);
  }
  return names;
}
