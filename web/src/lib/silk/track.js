/**
 * A recorded journey, read as cells.
 *
 * # What this is for
 *
 * `lib/gdc/engine.js` runs the track engine and hands back a *container*: for each session, a
 * list of ten-second **increment nodes**, each carrying the band of distance covered in that
 * window and a status saying whether two solutions with disjoint sensor sets agreed on it. That
 * is the engine's vocabulary. This file translates it into this codebase's — `cell.js` bands
 * that compose, rank and decline — so a recorded haul can sit beside a planned one in
 * `journey.js` without a second notion of "how far".
 *
 * # ⭐ Admitted and carried are two numbers, and the page shows both
 *
 * The engine's own model says of an increment's value: *"Admitted band when solved; carried
 * band when undecided or assumed."* Those are different claims. A solved window's band is one
 * that independent sensor sets corroborated; an undecided window's band is the hull the engine
 * could not narrow, kept so the trajectory does not have a hole in it.
 *
 * ⚠️ Summing them into one total would launder the second kind into the first. So
 * `distanceCells` returns **`admitted`** — the sum over solved windows only, a statement about
 * the part of the journey that was corroborated — and **`carried`**, the sum over every window
 * that has a band. When every window is solved they are the same cell, and when they differ the
 * difference is exactly the uncorroborated part.
 *
 * # ⭐ A stop is "not distinguishable from standing still", with no threshold
 *
 * `notes/22-sighthound-audit.md` §6(a) asked for mode-change detection and noted the donor did
 * not have it, only that *"speed/heading/stop features fall out of existing structures"*. The
 * usual implementation picks a speed — 0.5 m/s, say — and calls anything slower a stop. That
 * number would be authored, and it would be the same number for a receiver good to 3 m and one
 * good to 30 m.
 *
 * The band already carries the answer. A window whose distance band **includes zero** is one
 * the record cannot tell apart from no movement at all; a window whose band excludes zero is
 * one where every value the sensors support is movement. So `dwells` uses `lo <= 0` and nothing
 * else, and a noisy receiver correctly produces longer "cannot tell" runs than a good one. Each
 * dwell also reports `movedAtMostM` — the sum of the upper bounds — which is the honest size of
 * what could have happened while the record was unable to see.
 *
 * ⚠️ **A dwell is where a mode change *could* have occurred, and nothing more.** It is not
 * evidence that one did, and — `notes/22` §6(c) — it is not evidence the journey happened: an
 * unsigned track is an assertion by whoever supplied the file. This module measures the record;
 * it does not authenticate it.
 *
 * # ⚠️ No clock, no RNG, no I/O
 *
 * Every function here is a function of the container it is given.
 */

import { UNIT, cell, unknown, isUnknown, compose, scale } from "./cell.js";

/** Speed cells are quoted in metres per second, the engine's own unit for `Δs / W`. */
export const METRES_PER_SECOND = "m/s";

/** Durations here are seconds: the engine's timestamps are Unix seconds, not milliseconds. */
export const SECONDS = "s";

/** The four statuses the engine can give a node. Mirrors `gdc-core::model::NodeStatus`. */
export const STATUS = Object.freeze({
  SOLVED: "solved",
  UNDECIDED: "undecided",
  ASSUMED: "assumed",
  HELD: "held",
});

/**
 * An engine band `[lo, hi]` as a cell.
 *
 * ⚠️ `null`, a non-array, or a pair that is not an interval becomes **unknown** rather than
 * throwing. A container is data from across a boundary; one malformed band in a
 * ten-thousand-window session should cost that window its value, not the page its render.
 */
export function bandCell(band, unit = UNIT.METRES) {
  if (!Array.isArray(band) || band.length !== 2) return unknown(unit);
  const [lo, hi] = band;
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || !(hi >= lo)) return unknown(unit);
  return cell(lo, hi, unit);
}

/** How many windows carry each status. */
export function statusCounts(session) {
  const counts = { solved: 0, undecided: 0, assumed: 0, held: 0, total: 0 };
  for (const inc of session?.increments ?? []) {
    counts.total += 1;
    if (inc.status in counts) counts[inc.status] += 1;
  }
  return counts;
}

/**
 * The distance covered, as two cells and the time each one spans.
 *
 * Returns `{ admitted, carried, admittedSeconds, carriedSeconds, counts }`.
 *
 * ⚠️ `carried` is **unknown** when any window has no band at all. A sum with an unmeasured
 * term is unmeasured; reporting the sum of the rest would present a lower bound as a total.
 * `admitted` has no such problem because it never claimed to be the whole journey — its
 * `admittedSeconds` says how much of the session it covers, and the page states both.
 */
export function distanceCells(session) {
  const increments = session?.increments ?? [];
  const counts = statusCounts(session);

  const solved = increments.filter((i) => i.status === STATUS.SOLVED);
  const solvedCells = solved.map((i) => bandCell(i.value));
  const admitted =
    solvedCells.length && !solvedCells.some(isUnknown)
      ? compose(solvedCells)
      : unknown(UNIT.METRES);

  const allCells = increments.map((i) => bandCell(i.value));
  const carried =
    allCells.length && !allCells.some(isUnknown) ? compose(allCells) : unknown(UNIT.METRES);

  const span = (list) => list.reduce((s, i) => s + Math.max(0, i.t1 - i.t0), 0);

  return {
    admitted,
    carried,
    admittedSeconds: span(solved),
    carriedSeconds: span(increments),
    counts,
  };
}

/**
 * Mean speed over the admitted windows, in m/s.
 *
 * ⭐ Over the *admitted* windows only, and divided by *their* duration — not by the session's.
 * Dividing admitted distance by total elapsed time would report a slower journey every time a
 * window went undecided, which is a statement about the sensors and not about the lorry.
 *
 * ⚠️ The duration is treated as exact. Window edges sit on the reference clock's grid; the
 * uncertainty that matters is in the distance, and it is already in the band.
 */
export function speedCell(session) {
  const { admitted, admittedSeconds } = distanceCells(session);
  if (isUnknown(admitted) || !(admittedSeconds > 0)) return unknown(METRES_PER_SECOND);
  const perSecond = scale(admitted, 1 / admittedSeconds);
  return cell(perSecond.lo, perSecond.hi, METRES_PER_SECOND);
}

/**
 * Is this window distinguishable from standing still?
 *
 * - `"moving"` — the band excludes zero: every supported value is movement.
 * - `"indistinct"` — the band includes zero: the record cannot tell this from no movement.
 * - `"unmeasured"` — there is no band.
 *
 * ⚠️ There is deliberately no `"stopped"`. A band of `[0, 16]` m does not say the vehicle
 * stopped; it says nothing in the record rules that out. See the module header.
 */
export function movement(increment) {
  const c = bandCell(increment?.value);
  if (isUnknown(c)) return "unmeasured";
  return c.lo > 0 ? "moving" : "indistinct";
}

/**
 * Runs of consecutive windows the record cannot tell from standing still.
 *
 * Each dwell is `{ t0, t1, seconds, windows, movedAtMostM, at }` where `at` is the admitted
 * geopoint nearest in time to the middle of the run, or `null` when the session has none.
 *
 * `minSeconds` is a **display filter, not a claim**: it hides runs too short to be worth a row.
 * It does not alter which windows count, and the default of zero hides nothing.
 *
 * ⚠️ An unmeasured window **ends** a run rather than extending it. A gap in the record is not
 * a stop; treating it as one would turn every dropped window into a checkpoint.
 */
export function dwells(session, { minSeconds = 0 } = {}) {
  const increments = session?.increments ?? [];
  const geopoints = session?.geopoints ?? [];
  const out = [];
  let run = null;

  const close = () => {
    if (!run) return;
    const seconds = run.t1 - run.t0;
    if (seconds >= minSeconds) {
      const middle = (run.t0 + run.t1) / 2;
      let nearest = null;
      for (const g of geopoints) {
        if (!nearest || Math.abs(g.t - middle) < Math.abs(nearest.t - middle)) nearest = g;
      }
      out.push({
        t0: run.t0,
        t1: run.t1,
        seconds,
        windows: run.windows,
        movedAtMostM: run.movedAtMostM,
        at: nearest
          ? {
              latitude: nearest.lat,
              longitude: nearest.lon,
              alongM: nearest.along_m,
              crossM: nearest.cross_m,
              status: nearest.status,
            }
          : null,
      });
    }
    run = null;
  };

  for (const inc of increments) {
    if (movement(inc) !== "indistinct") {
      close();
      continue;
    }
    const hi = bandCell(inc.value).hi;
    if (!run) run = { t0: inc.t0, t1: inc.t1, windows: 0, movedAtMostM: 0 };
    run.t1 = inc.t1;
    run.windows += 1;
    run.movedAtMostM += Math.max(0, hi);
  }
  close();

  return out;
}

/**
 * Per-system agreement: for each system that offered a solution, how its candidates were used.
 *
 * Returns rows `{ system, corroborating, declined, open, offered }` in the order systems are
 * declared.
 *
 * ⭐ This is the engine's cross-check made legible. A system that is `declined` in most windows
 * is one whose band kept landing outside what two others agreed on — a miscalibrated odometer,
 * a model whose parameters do not fit this vehicle. That is worth a row of its own, because it
 * is a finding about an instrument rather than about any one window.
 *
 * ⚠️ `declined` is not "wrong". The engine declines a candidate that is disjoint from an
 * admitted clique; the clique could itself be two sensors sharing a fault. This table reports
 * what the decision procedure did, not which sensor is right.
 */
export function systemAgreement(session) {
  const rows = new Map();
  for (const decl of session?.systems ?? []) {
    rows.set(decl.id, { system: decl.id, corroborating: 0, declined: 0, open: 0, offered: 0 });
  }
  for (const inc of session?.increments ?? []) {
    for (const cand of inc.candidates ?? []) {
      let row = rows.get(cand.system);
      if (!row) {
        row = { system: cand.system, corroborating: 0, declined: 0, open: 0, offered: 0 };
        rows.set(cand.system, row);
      }
      row.offered += 1;
      if (cand.role in row) row[cand.role] += 1;
    }
  }
  return [...rows.values()];
}

/**
 * One session, summarised for a page or for the assistant's context.
 *
 * ⚠️ Carries `rests_on` — the plain statement of what kind of evidence this is — so nothing
 * downstream has to remember it. A track file is supplied by the participant: the engine can
 * say the file's sensors agree with each other, and cannot say the file is a true record.
 */
export function summarise(session) {
  const d = distanceCells(session);
  return {
    id: session.id,
    start: session.start,
    end: session.end,
    seconds: session.end - session.start,
    recordings: (session.recordings ?? []).length,
    geometry: session.geometry ?? null,
    distance: d,
    speed: speedCell(session),
    dwells: dwells(session),
    agreement: systemAgreement(session),
    rests_on:
      "a file the participant supplied — corroborated between its own sensors, not attested by anyone else",
  };
}
