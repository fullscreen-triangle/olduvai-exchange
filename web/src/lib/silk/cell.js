/**
 * The cell algebra, in the browser.
 *
 * # ⚠️ Why this file exists at all, which is the first thing to be suspicious of
 *
 * This is a **second implementation** of arithmetic that already exists, tested, in
 * `crates/olduvai-core/src/cell.rs`. `positions.rs` opens by warning that a second
 * implementation of a calculation is how two implementations start to drift, and that warning
 * applies here with full force.
 *
 * It is here anyway because the alternative is worse, and the reason is mechanical rather than
 * a matter of taste. `crates/olduvai-wasm` exports the address and agent surfaces and nothing
 * from `cell`; there is no built wasm package under `web/`; and `web/package.json` depends on
 * no olduvai crate. So today the browser cannot call the Rust. The choice is not *"one
 * implementation or two"* — it is *"two implementations, or the BFF cannot rank anything"*.
 *
 * ⭐ **So the drift is made checkable instead of being accepted.** This file is a transcription
 * of the Rust, function for function, and `cell.test.mjs` runs the same vectors the Rust tests
 * run, asserting the same answers. A transcription that cannot prove itself against its
 * original is exactly the situation `positions.rs` warns about; one that can is a cache with a
 * verify step, which is the pattern this codebase already uses for the estimate.
 *
 * ⚠️ **The rule for changing this file: change `cell.rs` first.** The Rust is the definition,
 * this is the copy, and the test is what keeps that true. If the two ever disagree, the Rust is
 * right.
 *
 * ⭐ The standing intent is that this file eventually gets **deleted**, not maintained — once
 * `olduvai-wasm` exports `cell` and `web/` builds a wasm package, the browser calls the one
 * implementation and the copy goes away.
 *
 * # ⚠️ What was deliberately NOT transcribed from Silk's original `cell.js`
 *
 * Silk's version had a `stampNow()` reading the wall clock. It is absent here for the same
 * reason it is absent from `cell.rs`: every function in this module is a pure function of its
 * arguments, so a timestamp is an argument. The caller reads the clock, once, and passes the
 * moment down. That is what makes a ranking reproducible from a log.
 */

/** The smallest half-width a cell may claim. Below this a band is a point pretending. */
export const MIN_HALF_WIDTH = Number.EPSILON;

/**
 * ⚠️ Units are checked on every binary operation, and a mismatch is an error rather than a wide
 * result. Adding minutes to euros has no meaning, and silently returning a very wide cell would
 * let that meaninglessness propagate looking like uncertainty.
 */
export const UNIT = Object.freeze({
  MILLIS: "millis",
  MONEY: "money",
  TONNES: "tonnes",
  METRES: "metres",
  RATIO: "ratio",
  OTHER: "other",
});

const UNIT_LABEL = Object.freeze({
  millis: "ms",
  money: "money",
  tonnes: "t",
  metres: "m",
  ratio: "ratio",
  other: "generic",
});

/**
 * Errors carry a `code` so a caller can branch without parsing English.
 *
 * Codes mirror `cell.rs`'s `CellError` variants: `not_an_interval`, `zero_floor`,
 * `unit_mismatch`, `empty`.
 */
export class CellError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CellError";
    this.code = code;
  }
}

function requireSameUnit(a, b) {
  if (a.unit !== b.unit) {
    throw new CellError(
      "unit_mismatch",
      `cannot combine ${UNIT_LABEL[a.unit] ?? a.unit} with ${UNIT_LABEL[b.unit] ?? b.unit}`
    );
  }
}

/**
 * A band, never a point.
 *
 * ⭐ Frozen on construction. A cell that can be mutated in place is a cell whose width can be
 * narrowed by an assignment somewhere, and narrowing without evidence is the one thing this
 * whole module exists to prevent.
 */
export function cell(lo, hi, unit = UNIT.OTHER) {
  // ⚠️ Written as `!(hi >= lo)` rather than `hi < lo` so a NaN bound fails here instead of
  // sliding through as a comparison that is false either way.
  if (!(hi >= lo)) {
    throw new CellError("not_an_interval", `[${lo}, ${hi}] is not an interval`);
  }
  return Object.freeze({ lo, hi, unit });
}

/**
 * A band from a midpoint and a measured floor.
 *
 * ⚠️ `beta` must exceed `MIN_HALF_WIDTH`. A zero floor claims a measurement with no error,
 * which no measurement has; accepting it would let one confident-looking source win every
 * separation test against honestly-reported ones.
 */
export function fromFloor(midpoint, beta, unit = UNIT.OTHER) {
  if (!(beta > MIN_HALF_WIDTH)) {
    throw new CellError("zero_floor", `floor ${beta} is not a positive width`);
  }
  return cell(midpoint - beta, midpoint + beta, unit);
}

/**
 * The infinite band: the honest representation of a quantity nobody has measured.
 *
 * ⭐ This is the type the exchange lacked. A missing commodity price used to be *absent*, so
 * the assistant either omitted it or the model supplied one. An unknown cell composes and ranks
 * like any other and simply never wins a separation test.
 */
export const unknown = (unit = UNIT.OTHER) =>
  Object.freeze({ lo: -Infinity, hi: Infinity, unit });

export const isUnknown = (c) => !Number.isFinite(c.lo) || !Number.isFinite(c.hi);

export const width = (c) => c.hi - c.lo;

/**
 * The midpoint, or `null` when there is not one.
 *
 * ⚠️ `null` rather than `NaN`, so an unknown has to be handled at the point of use rather than
 * poisoning every arithmetic result downstream of it.
 */
export const mid = (c) => (isUnknown(c) ? null : (c.lo + c.hi) / 2);

export const widen = (c, delta) =>
  delta <= 0 || isUnknown(c) ? c : cell(c.lo - delta, c.hi + delta, c.unit);

export const scale = (c, k) =>
  isUnknown(c)
    ? c
    : k >= 0
      ? cell(c.lo * k, c.hi * k, c.unit)
      : cell(c.hi * k, c.lo * k, c.unit);

/** Touching counts as overlapping: two bands meeting at a point are not distinguishable. */
export const overlaps = (a, b) => a.lo <= b.hi && b.lo <= a.hi;

export function gap(a, b) {
  if (overlaps(a, b)) return 0;
  return a.lo > b.hi ? a.lo - b.hi : b.lo - a.hi;
}

/**
 * Are these two distinguishable at floor `beta`?
 *
 * ⭐ The decision procedure. Separation is on the **gap**, not on the midpoints: a midpoint
 * comparison always yields an answer, including when the two quantities are indistinguishable
 * given what was actually measured. This one can say no.
 *
 * ⚠️ An unknown is never separated from anything, including from another unknown. Knowing
 * nothing about two quantities is not grounds for ordering them.
 */
export function separated(a, b, beta) {
  if (isUnknown(a) || isUnknown(b)) return false;
  return gap(a, b) > beta;
}

/**
 * Two independent observations of the same quantity, combined.
 *
 * The truth is in both bands, so it is in the overlap.
 *
 * ⚠️ Returns `null` on disjoint inputs, and **that is information rather than a failure**: two
 * sources that cannot both be right have told you something real. There is deliberately no
 * fallback that averages them, because averaging destroys exactly that signal.
 */
export function intersect(a, b) {
  requireSameUnit(a, b);
  const lo = Math.max(a.lo, b.lo);
  const hi = Math.min(a.hi, b.hi);
  if (hi < lo) return null;
  return cell(lo, hi, a.unit);
}

/**
 * Interval addition: the parts of a whole.
 *
 * Uncertainty accumulates upward with nobody writing error-propagation code — a parent band is
 * wider than any of its children's, because that is what interval addition does.
 */
export function compose(cells) {
  if (!cells.length) throw new CellError("empty", "compose: no cells");
  let lo = 0;
  let hi = 0;
  for (const c of cells) {
    requireSameUnit(cells[0], c);
    lo += c.lo;
    hi += c.hi;
  }
  return cell(lo, hi, cells[0].unit);
}

/**
 * The worst part, not the sum of the parts.
 *
 * ⭐ Not every quantity accumulates along a path. Time and money do; exposure to bad weather
 * does not — a journey through three stations does not suffer the sum of three storms, it
 * suffers the worst one. Summing would rank a long fair-weather route below a short blizzard.
 *
 * The dominating child's **whole band** is kept, not just its upper bound: collapsing to a
 * point would assert a precision no child has.
 *
 * ⚠️ Any unknown part makes the whole unknown. The leg nobody forecast might be the bad one,
 * and treating it as benign would rank an unobserved route above an observed one.
 */
export function composeWorst(cells) {
  if (!cells.length) throw new CellError("empty", "composeWorst: no cells");
  for (const c of cells) requireSameUnit(cells[0], c);
  if (cells.some(isUnknown)) return unknown(cells[0].unit);
  return cells.reduce((w, c) => (c.hi > w.hi ? c : w), cells[0]);
}

/** What a ranking concluded. */
export const RANKING = Object.freeze({ CONVERGENT: "convergent", DECLINED: "declined" });

/**
 * Rank a field of bands, returning a **verdict** rather than a sorted list.
 *
 * ⭐ A sorted list always has a first element, so a caller handed one treats it as the answer
 * whether or not the data supported picking it. Making "I cannot separate these" a distinct
 * state forces the caller to handle it.
 *
 * # ⭐ The subtle part: why unknowns are partitioned out rather than sorted
 *
 * An unknown has `lo === -Infinity`, so sorting naively on `lo` puts it **first** and hands it
 * the leader slot on the strength of knowing nothing. Worse, nothing can be separated from an
 * infinite band, so a single unknown would drag every other candidate into the contender set
 * and force a decline — one unquoted commodity suppressing a ranking that was otherwise
 * decided.
 *
 * ⚠️ That is not honest decline; it is a bug wearing decline's clothes. So unknowns are
 * excluded from choosing the leader, and still reported in `ranked` — an unmeasured candidate
 * is a live hypothesis and must stay visible, or the page reads "no such option" when it means
 * "we have not looked yet".
 *
 * Returns indices into `cells`, so the caller keeps whatever objects it was ranking.
 */
export function rank(cells, beta, lowerIsBetter = true) {
  if (!cells.length) {
    return { state: RANKING.DECLINED, leader: null, contenders: [], ranked: [] };
  }

  const known = [];
  const unknowns = [];
  cells.forEach((c, i) => (isUnknown(c) ? unknowns : known).push(i));

  const key = (i) => (lowerIsBetter ? cells[i].lo : -cells[i].hi);
  // ⚠️ NaN compares Equal, matching the Rust's `partial_cmp(...).unwrap_or(Ordering::Equal)`.
  known.sort((a, b) => {
    const d = key(a) - key(b);
    return Number.isNaN(d) ? 0 : d < 0 ? -1 : d > 0 ? 1 : 0;
  });

  const ranked = [...known, ...unknowns];

  // ⚠️ An all-unknown field declines and names every candidate a contender. It has not failed;
  // it has correctly reported that nothing has been measured yet.
  if (!known.length) {
    return { state: RANKING.DECLINED, leader: null, contenders: ranked, ranked };
  }

  const best = cells[known[0]];
  const contenders = known.filter((i) => !separated(best, cells[i], beta));

  return contenders.length === 1
    ? { state: RANKING.CONVERGENT, leader: known[0], contenders, ranked }
    : { state: RANKING.DECLINED, leader: null, contenders, ranked };
}

export function describe(c) {
  const u = UNIT_LABEL[c.unit] ?? c.unit;
  return isUnknown(c) ? `[unknown ${u}]` : `[${c.lo.toFixed(2)}, ${c.hi.toFixed(2)}] ${u}`;
}

// ---------------------------------------------------------------------------
// Ageing — evidence dies by widening, never by an eviction rule
// ---------------------------------------------------------------------------

/**
 * The reference interval staleness is measured against, in milliseconds.
 *
 * ⚠️ Authored, and the one tuning constant here. What matters is the **shape**, not the value:
 * widening is monotone in age, so evidence eventually stops being separated from the field
 * whatever this is set to. Changing it changes how fast, never whether.
 */
export const HEADWAY_MS = 90_000;

/** The uncertainty attributed to a timestamp carrying no quality signal at all. */
export const DEFAULT_CLOCK_FLOOR_MS = 30_000;

/**
 * How much to widen a cell whose evidence is `ageMs` old.
 *
 * ⭐ Linear, deliberately. The property that makes death-by-widening work is *monotone
 * increase*, and linear has it. A tuned exponential would add parameters nobody could justify
 * from a measurement.
 *
 * ⚠️ Zero for a non-positive or non-finite age. Evidence timestamped in the future is a clock
 * problem, and widening on it would let a bad clock erase good evidence.
 */
export function stalenessWidening(ageMs, ratePerHeadway = 1.0) {
  if (!(ageMs > 0) || !Number.isFinite(ageMs)) return 0;
  return (ageMs / HEADWAY_MS) * ratePerHeadway;
}

export const isStale = (ageMs, maxHeadways) => stalenessWidening(ageMs, 1.0) > maxHeadways;

/**
 * A moment, with the uncertainty of the moment itself.
 *
 * ⚠️ A timestamp is a measurement and carries a floor like any other. Two stamps from different
 * sources are not comparable to better than their combined floor.
 */
export function stamp(tMs, floorMs = DEFAULT_CLOCK_FLOOR_MS) {
  return Object.freeze({ tMs, floorMs: Math.max(0, floorMs) });
}

/** A stamp whose floor is the pessimistic default, for a clock that reported no quality. */
export const coarseStamp = (tMs) => stamp(tMs, DEFAULT_CLOCK_FLOOR_MS);

/** Age of `s` as of `now`, with the combined floor that age is known to. */
export function ageAsOf(s, now) {
  return { age: now.tMs - s.tMs, floor: s.floorMs + now.floorMs };
}

export const stampCell = (s) => cell(s.tMs - s.floorMs, s.tMs + s.floorMs, UNIT.MILLIS);

/**
 * The clock floor implied by how much a set of time sources disagree.
 *
 * ⭐ Measured rather than chosen: if three sources disagree by 800 ms, the clock is known to
 * 800 ms and saying otherwise is a claim nothing supports. Fewer than two usable offsets leaves
 * nothing to measure, so the pessimistic default stands.
 */
export function clockFloorFromSources(offsetsMs) {
  const finite = (offsetsMs ?? []).filter((x) => Number.isFinite(x));
  if (finite.length < 2) return DEFAULT_CLOCK_FLOOR_MS;
  // ⚠️ **Half** the spread, floored at `MIN_HALF_WIDTH`. This returned the *full* spread until
  // the transaction clock was transcribed, and `cell.rs` has always halved it — the true time
  // lies inside the envelope of the sources' disagreement, so the envelope's half-width is the
  // floor. That was exactly the drift this file's header warns about, and it survived because
  // the conformance test had been written against this copy's answer (800) instead of the
  // Rust's (`[10, 12, 11] < 2.0`, which a full spread fails). The Rust is right; this is the
  // correction, and `cell.test.mjs` now carries the Rust's own vectors.
  return Math.max((Math.max(...finite) - Math.min(...finite)) / 2, MIN_HALF_WIDTH);
}

// ---------------------------------------------------------------------------
// One helper with no Rust counterpart, and why it is here anyway
// ---------------------------------------------------------------------------
//
// ⚠️ This heading said *two*. The second was `transactable`, which has had a definition in
// `cell.rs` since `transactionInterval` needed one: a function cannot be defined in terms of a
// helper that exists only in the copy. `rankByCell` is the one that remains browser-only.

/**
 * `rank`, over objects that *carry* a cell rather than over bare cells.
 *
 * ⚠️ **Not new arithmetic.** It projects each item to a cell, calls [`rank`], and maps the
 * returned indices back to items. Every decision — the unknown partition, the separation test,
 * the decline — happens in `rank`, so this cannot drift from `cell.rs` independently of the
 * function it wraps. That is deliberate: this is the call site the whole tree uses, and if it
 * had its own sort it would be a third implementation.
 *
 * ⭐ `leader` is an item or `null`; `contenders` and `ranked` are items. Callers ranking
 * journeys never touch an index.
 */
export function rankByCell(items, getCell, beta, lowerIsBetter = true) {
  const verdict = rank(items.map(getCell), beta, lowerIsBetter);
  return {
    state: verdict.state,
    leader: verdict.leader === null ? null : items[verdict.leader],
    contenders: verdict.contenders.map((i) => items[i]),
    ranked: verdict.ranked.map((i) => items[i]),
  };
}

/**
 * The Transaction Theorem: can this be traded at all, given what the two sides can resolve?
 *
 * ⭐ A trade needs *room* — the price band must be wider than the sum of the two sides' own
 * price floors, or there is no interval inside which both can agree without one of them
 * claiming a precision it does not have. This is a **structural** question, answerable without
 * a quote from anybody.
 *
 * ⚠️ An unknown price is transactable, and that asymmetry is the point: an unquoted commodity
 * is not *unbuyable*, it is *unrankable*. Conflating the two is exactly what forces a
 * fabricated price — the system would have to invent a number to admit the hop at all.
 */
export function transactable(buyerFloor, sellerFloor, priceCell) {
  // ⚠️ A floor that is negative or not finite is not a floor. Without this a negative floor
  // satisfies the inequality trivially and `transactionInterval` would return an interval wider
  // than the price band it came from. Checked before the unknown branch, as in `cell.rs`.
  if (!validFloor(buyerFloor) || !validFloor(sellerFloor)) return false;
  if (isUnknown(priceCell)) return true;
  return buyerFloor + sellerFloor <= width(priceCell);
}

const validFloor = (floor) => Number.isFinite(floor) && floor >= 0;

/**
 * Where a deal can actually land: `[P - tau + S_seller, P + tau - S_buyer]`.
 *
 * Each side gives up its own floor from the end of the band that favours it.
 *
 * - `null` — the transaction condition fails. There is no room.
 * - an unknown cell — the price itself is unknown.
 *
 * ⚠️ The second case departs from the donor, which returned `null` for both. They are opposite
 * situations — *no deal is possible* against *nobody has quoted yet* — and one value for both
 * would be `transactable`'s asymmetry thrown away one function later.
 */
export function transactionInterval(buyerFloor, sellerFloor, priceCell) {
  if (!transactable(buyerFloor, sellerFloor, priceCell)) return null;
  if (isUnknown(priceCell)) return unknown(priceCell.unit);
  return cell(priceCell.lo + sellerFloor, priceCell.hi - buyerFloor, priceCell.unit);
}

/**
 * The trading spread, `2 * min(beta_i)`: what the **best single** observer resolves.
 *
 * ⚠️ No observers is an `empty` error and a floor at or below `MIN_HALF_WIDTH` is `zero_floor`,
 * the same two refusals `compose` and `fromFloor` make. The donor answered `Infinity` for an
 * empty list, which reads as a spread somebody measured.
 */
export function tradingSpread(floors) {
  if (!floors || !floors.length) throw new CellError("empty", "tradingSpread: no floors");
  let best = Infinity;
  for (const beta of floors) {
    if (!(beta > MIN_HALF_WIDTH)) {
      throw new CellError("zero_floor", `floor ${beta} is not a positive width`);
    }
    best = Math.min(best, beta);
  }
  return 2 * best;
}

/** The interval every cell supports, or `null` if there is none. */
function joint(cells, who) {
  if (!cells || !cells.length) throw new CellError("empty", `${who}: no cells`);
  let acc = cells[0];
  for (let i = 1; i < cells.length; i += 1) {
    acc = intersect(acc, cells[i]);
    if (acc === null) return null;
  }
  return acc;
}

/**
 * The information spread: the width of what a set of observers support **jointly**, or `null`
 * when they contradict one another.
 *
 * # ⚠️ Not the donor's formula
 *
 * The donor computed this from the observers' *floors alone*, in quadrature —
 * `2 * sqrt(1 / sum(1 / beta_i^2))` — so that `n` equal observers resolve `beta / sqrt(n)`.
 * That treats a half-width as a standard deviation and assumes the observers are independent,
 * and neither holds here. A cell is a **bound**: `intersect` is the only thing that narrows
 * one, and two observers who both report `[0, 10]` intersect to `[0, 10]`, not to the
 * `[1.5, 8.5]` quadrature would announce. Independence is the open question `notes/38` §3.1
 * records, and a formula that assumes the answer asserts it.
 *
 * ⭐ So this is **measured from the cells the observers returned**. The donor's guarantee
 * survives and stops being conditional: an intersection is never wider than its narrowest
 * member, so the information spread never exceeds the trading spread. See `cell.rs`.
 */
export function informationSpread(cells) {
  const j = joint(cells, "informationSpread");
  return j === null ? null : width(j);
}

/**
 * What the additional observers bought, as a half-width: `(narrowest - joint) / 2`.
 *
 * - `null` — the observers contradict one another. ⚠️ Not zero: a contradiction is not "no
 *   gain", it is the most informative thing the set could have said.
 * - `0` — nothing was gained: one observer, several that agree exactly, or nobody measured
 *   anything.
 *
 * ⭐ Never negative, by construction. That is the form of the donor's theorem which holds
 * without assuming independence.
 */
export function informationPremium(cells) {
  const j = joint(cells, "informationPremium");
  if (j === null) return null;
  const narrowest = Math.min(...cells.map(width));
  if (!Number.isFinite(narrowest)) return 0;
  return (narrowest - width(j)) / 2;
}

// ---------------------------------------------------------------------------
// The clock stack
// ---------------------------------------------------------------------------

/**
 * The four clocks a claim can be stamped against, coarsest last.
 *
 * ⭐ A stack rather than one clock because two agents accumulate at different rates. Under a
 * transaction clock alone an idle agent is frozen, and *"nothing is happening economically"*
 * looks identical to *"this evidence is stale"*. Keeping wall time beside it tells them apart.
 *
 * ⚠️ The floors are authored, with the standing of `HEADWAY_MS`. `RECEIVER` in particular is
 * what a caller gets before it has a measured figure from `clockFloorFromSources`.
 *
 * ⚠️ `TRANSACTION.floorMs` is `null`, and that is not a missing value: a transaction clock
 * does not measure milliseconds, so it has no floor in this unit.
 */
export const LEVELS = Object.freeze({
  ATOMIC: Object.freeze({ name: "atomic", floorMs: 1e-5 }),
  RECEIVER: Object.freeze({ name: "receiver", floorMs: 1.0 }),
  SCHEDULE: Object.freeze({ name: "schedule", floorMs: HEADWAY_MS }),
  TRANSACTION: Object.freeze({ name: "transaction", floorMs: null }),
});

/**
 * A clock that advances by economic activity rather than by elapsed time.
 *
 * Paying for a metered probe advances it; committing to a leg advances it; standing on a
 * platform does not.
 *
 * ⚠️ Pure: `advance` takes the stamp it is told. The donor's callers read `stampNow()` at the
 * call site. Here the moment is an argument, for the reason in this file's header.
 *
 * ⚠️ **No decrement.** The reading is a monotone count of what was committed; a clock that can
 * be wound back cannot answer "has anything happened since".
 */
export class TransactionClock {
  #lambda = 0;
  #events = [];

  /** The current reading. */
  get lambda() {
    return this.#lambda;
  }

  /** Every advance so far, oldest first. A copy: the record is not the caller's to edit. */
  get events() {
    return this.#events.slice();
  }

  /**
   * Accumulate `magnitude` of activity at stamp `at`, returning the new reading.
   *
   * ⚠️ A zero, negative, NaN or infinite magnitude advances nothing **and records nothing**.
   * "Nothing happened" is not an event; logging it would make the event count grow with the
   * number of times somebody looked.
   */
  advance(magnitude, at, label = "") {
    if (!(magnitude > 0) || !Number.isFinite(magnitude)) return this.#lambda;
    this.#lambda += magnitude;
    this.#events.push(Object.freeze({ lambda: this.#lambda, magnitude, stamp: at, label }));
    return this.#lambda;
  }

  /**
   * How fast this clock has run relative to `other`.
   *
   * ⚠️ `null` when `other` has not advanced. The donor answered `Infinity`; a ratio against a
   * stopped clock is undefined rather than infinitely large.
   */
  ratioTo(other) {
    return other.lambda > 0 ? this.#lambda / other.lambda : null;
  }

  /** Has anything been committed since the reading `mark`? Strict. */
  advancedSince(mark) {
    return this.#lambda > mark;
  }
}
