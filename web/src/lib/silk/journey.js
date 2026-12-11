/**
 * The joint time-price-weather cell, and evidence that accumulates into it.
 *
 * # What this is for
 *
 * A `JourneyCell` is a claim about a route, or about one leg of one: how long it takes, what
 * it costs, how exposed it is to disruption, and how well each of those is known. All three
 * are bands. The claim narrows when evidence arrives and widens as that evidence ages.
 *
 * ⭐ **Evidence accumulates, and that is the entire point.** The pattern this replaces
 * recomputed a route statelessly on every pass, discarding the edges it had already examined.
 * A multi-hop journey *generates information about itself* as it proceeds, so discarding what
 * accumulated throws away exactly the thing that was being accumulated.
 *
 * # ⚠️ The one deliberate departure from the donor: no clock
 *
 * Silk's original called `stampNow()` in four places — in `evidence()`, in the `JourneyCell`
 * constructor, in `decay()`, and in `surveyField()`. Every one of those is a `now` parameter
 * here, with no default that reads a clock.
 *
 * That is not tidying. `crates/olduvai-core/src/lib.rs` states the rule for the engine — *"no
 * clock, no RNG, no I/O"* — and it is the reason `Positions::verify` can re-fold an
 * observation log and check the answer matches the cache. A `decay()` that reads the wall
 * clock is a function of `(claim, when-you-happened-to-call-it)`, so two runs over one log
 * disagree and neither is wrong. Passed a moment, the same log gives the same board every
 * time, and a page can be reproduced from what was recorded rather than only re-observed.
 *
 * ⚠️ The cost is real and falls on callers: **every entry point here takes `now`**, and a
 * caller that has none must read the clock once, at the top, and pass the moment down.
 *
 * # Units
 *
 * Time is minutes, price is money, exposure is a unitless ratio. ⚠️ `beta` is in the units of
 * whichever dimension is being ranked, so switching dimension means switching beta — see
 * `DEFAULT_BETA`.
 */

import {
  UNIT,
  unknown,
  isUnknown,
  width,
  compose,
  composeWorst,
  intersect,
  widen,
  separated,
  rankByCell,
  transactable,
  stalenessWidening,
  ageAsOf,
} from "./cell.js";

/**
 * ⚠️ Minutes, not `UNIT.MILLIS`. A journey's time cell is quoted in minutes throughout, and
 * `DEFAULT_BETA.time = 8` is 8 *minutes*. Tagging these cells as millis would let them compose
 * with a millisecond stamp cell without the unit check firing, which is the one thing the unit
 * check exists to stop.
 */
export const MINUTES = "minutes";

/** Disruption exposure: a unitless 0..1-ish scalar, higher is worse. */
export const EXPOSURE_UNIT = UNIT.RATIO;

// ---------------------------------------------------------------------------
// Evidence
// ---------------------------------------------------------------------------

/**
 * One observation bearing on a journey claim.
 *
 * ⭐ `tier` records **what it cost to obtain**, and the boundary is real rather than a
 * convention:
 *
 * - **0 — free.** Signals the device already receives: GNSS, cell, WiFi, accelerometer, a
 *   cached schedule. A phone in a station receives these whether or not anyone asked.
 * - **1 — metered.** A directions or matrix or isochrone call, a live departure board.
 *
 * The root escalates to tier 1 only when tier-0 signals leave a cell too wide to separate.
 * ⭐ That maps exactly onto this codebase's existing `keyPresent` gating: a tier-1 probe with
 * no key present is not a degraded probe, it is an unavailable one, and the honest result is
 * an unknown cell rather than a fabricated narrow one.
 *
 * ⚠️ `weatherDrivers` rides **on** the evidence rather than being set afterwards. It is an
 * attribute of the observation — which drivers produced this exposure, snow or wind or ice —
 * and assigning it post-construction means any other caller of the same constructor silently
 * loses it.
 *
 * ⚠️ `availability` is a stated window, borrowed from CZML, where an entity outside its
 * interval is **absent rather than defaulted or extrapolated**. A 14:32 departure stops being
 * evidence at 14:32; it does not gradually become less true. `null` means "no stated window",
 * i.e. always valid.
 *
 * ⚠️ `stamp` is required. There is no `stampNow()` default — see the module header.
 */
export function evidence(kind, timeCell, priceCell, opts = {}) {
  const {
    tier = 0,
    stamp = null,
    source = "",
    availability = null,
    weatherCell = null,
    weatherDrivers = null,
  } = opts;
  if (!stamp) {
    throw new Error("evidence: a stamp is required - read the clock once and pass it down");
  }
  return Object.freeze({
    kind,
    timeCell: timeCell || unknown(MINUTES),
    priceCell: priceCell || unknown(UNIT.MONEY),
    weatherDrivers,
    // ⭐ Weather rides in options rather than as a fourth positional argument: most evidence
    // has nothing to say about weather, and the evidence that does say something says only
    // that. A third positional cell would mean a wall of `unknown(RATIO)` at sites that never
    // observe it.
    weatherCell: weatherCell || unknown(EXPOSURE_UNIT),
    tier,
    stamp,
    source,
    availability,
  });
}

/** Is `window` open at `atMs`? A null window is always open. */
export function isAvailable(window, atMs) {
  if (!window) return true;
  return atMs >= window.start && atMs <= window.end;
}

// ---------------------------------------------------------------------------
// JourneyCell
// ---------------------------------------------------------------------------

/**
 * A claim about a journey, or about one leg of one, held as a joint cell with the evidence
 * that produced it.
 *
 * ⭐ Defaulting every dimension to **unknown** rather than to a guess is the whole discipline:
 * an unpriced hop is an infinitely wide price cell, not a missing value. It composes, it
 * ranks, it simply never wins a separation test.
 */
export class JourneyCell {
  /**
   * @param {string} id
   * @param {object} opts `{ time, price, weather, label, at }` — `at` is the stamp this claim
   *   is considered current as of. ⚠️ Required: a claim with no `lastUpdate` cannot be aged,
   *   and a claim that cannot be aged never dies.
   */
  constructor(id, { time = null, price = null, weather = null, label = "", at = null } = {}) {
    if (!at) {
      throw new Error("JourneyCell: `at` is required - a claim that cannot be aged never dies");
    }
    this.id = id;
    this.label = label || id;
    this.time = time || unknown(MINUTES);
    this.price = price || unknown(UNIT.MONEY);
    // ⚠️ Unknown, not zero. Unknown must never read as "fine" — an unforecast leg is the one
    // that might be bad, and zero exposure is a claim that it is not.
    this.weather = weather || unknown(EXPOSURE_UNIT);
    this.weatherDrivers = null;
    this.evidence = [];
    this.lastUpdate = at;
    // ⚠️ How much staleness widening has already been applied since `lastUpdate`, in minutes.
    // See `decay` for why this has to be remembered.
    this.decayed = 0;
    this.expired = 0;
    this.dead = false;
  }

  /**
   * Record an observation and fold it in.
   *
   * Returns `{ narrowed, contradiction }`.
   */
  observe(ev) {
    this.evidence.push(ev);
    return this.absorb(ev);
  }

  /**
   * Fold one piece of evidence into the cells **without recording it**.
   *
   * Split out from `observe` so `decay` can rebuild the claim from the evidence that is still
   * valid, without duplicating the evidence list.
   *
   * ⚠️ A contradiction — two disjoint observations of one quantity — is **information, not an
   * error**. A cancelled service, a stale probe. The newer observation wins and the conflict
   * is reported; there is deliberately no fallback that averages the two, because averaging
   * destroys exactly the signal that they disagreed.
   */
  absorb(ev) {
    let narrowed = false;
    let contradiction = false;

    const fold = (field, obs) => {
      if (!obs || isUnknown(obs)) return;
      const current = this[field];
      const next = isUnknown(current) ? obs : intersect(current, obs);
      if (next === null) {
        contradiction = true;
        this[field] = obs; // newer observation wins
      } else {
        narrowed = narrowed || width(next) < width(current);
        this[field] = next;
      }
    };

    fold("time", ev.timeCell);
    fold("price", ev.priceCell);
    if (ev.weatherCell && !isUnknown(ev.weatherCell)) {
      fold("weather", ev.weatherCell);
      if (ev.weatherDrivers) this.weatherDrivers = ev.weatherDrivers;
    }

    this.lastUpdate = ev.stamp;
    // Fresh evidence restarts the ageing: the claim is current as of this stamp.
    this.decayed = 0;
    return { narrowed, contradiction };
  }

  /**
   * Age this claim against the moment `now`.
   *
   * ⭐ **Death by cell-widening, never by an eviction rule.** A claim whose evidence is old
   * widens until it is no longer separated from the field, at which point it stops being a
   * distinct class. Nothing deletes it; it simply stops winning.
   *
   * Two mechanisms, in order:
   *
   * 1. **The step.** Evidence outside its stated `availability` window is *absent*. The
   *    evidence **list stays complete** — it is the record — and the claim is rebuilt from
   *    what is still valid. With nothing left valid the claim is unknown, which is the honest
   *    state and one that can never win a separation test.
   * 2. **The widening.** Continuous, monotone in age.
   *
   * ⚠️ The three dimensions widen at different rates, and the ratios are authored: a departure
   * time is invalidated by a single signalling decision, a fare by a booking-class change, but
   * the weather in two hours is largely settled by the weather now. The scale factors also
   * convert minutes of staleness into the other dimensions' units — they do not share a scale,
   * and pretending they did would make an hour on a platform look like a blizzard.
   *
   * # ⚠️ Idempotent in `now`, which it was not
   *
   * The widening owed at `now` is a function of the claim's age, `now - lastUpdate`. This method
   * used to apply that whole amount on **every call** without recording that it had: aged once
   * at +90 s a claim widened by one headway, aged again at +180 s it widened by two *more*, for
   * three where two were owed. So a claim's width depended on how often somebody looked — a
   * board ticking every 30 s widened roughly ten times faster than one ticking every 5 min over
   * the same ten minutes — and calling `decay` twice with one `now` gave two different claims,
   * which is the property the header says this file exists to have.
   *
   * ⭐ `decayed` is what has already been applied since `lastUpdate`; only the difference is
   * applied now. Any sequence of calls ending at the same `now` leaves the same claim. Fresh
   * evidence resets it, because `absorb` moves `lastUpdate`.
   *
   * Returns the widening applied **by this call**, in minutes.
   */
  decay(now, ratePerHeadway = 1.0) {
    if (!now) throw new Error("decay: `now` is required");

    const expiredCount = this.evidence.filter(
      (e) => e.availability && !isAvailable(e.availability, now.tMs)
    ).length;

    if (expiredCount) {
      this.expired += expiredCount;
      const stillValid = this.evidence.filter(
        (e) => !e.availability || isAvailable(e.availability, now.tMs)
      );
      this.time = unknown(MINUTES);
      this.price = unknown(UNIT.MONEY);
      this.weather = unknown(EXPOSURE_UNIT);
      this.weatherDrivers = null;
      for (const e of stillValid) this.absorb(e);
      // The claim was rebuilt from raw evidence, so none of the widening below has been applied.
      this.decayed = 0;
      // ⚠️ `absorb` sets lastUpdate from the evidence it folded, so with nothing left valid it
      // would keep the stamp of the expired evidence. Pin it to the newest survivor, or to
      // `now` when there are none — a claim supported by nothing is current as of now and
      // infinitely wide, which is the correct pair of statements.
      this.lastUpdate = stillValid.length
        ? stillValid.reduce((n, e) => (e.stamp.tMs > n.tMs ? e.stamp : n), stillValid[0].stamp)
        : now;
    }

    const { age } = ageAsOf(this.lastUpdate, now);
    const owed = stalenessWidening(age, ratePerHeadway);
    const delta = owed - this.decayed;
    // ⚠️ Also covers a `now` earlier than one already aged against: nothing is un-widened.
    if (!(delta > 0)) return 0;
    this.decayed = owed;
    this.time = widen(this.time, delta);
    this.price = widen(this.price, delta * 0.25);
    this.weather = widen(this.weather, delta * 0.05);
    return delta;
  }

  /** Total evidence cost so far, split by tier. The spend trace. */
  spend() {
    let tier0 = 0;
    let tier1 = 0;
    for (const e of this.evidence) {
      if (e.tier === 0) tier0 += 1;
      else tier1 += 1;
    }
    return { tier0, tier1, total: this.evidence.length };
  }

  /**
   * Is this hop buyable at all?
   *
   * ⭐ The Transaction Theorem, answered with no fare API: a trade needs room, and the price
   * band must be wider than the sum of the two sides' own floors.
   */
  isTransactable(buyerFloor = 2, sellerFloor = 2) {
    return transactable(buyerFloor, sellerFloor, this.price);
  }

  /** ⚠️ Unknowns render as `?`, never as a number. A reader must see that nobody measured it. */
  describe() {
    const t = isUnknown(this.time)
      ? "time ?"
      : `${this.time.lo.toFixed(0)}-${this.time.hi.toFixed(0)}min`;
    const p = isUnknown(this.price)
      ? "price ?"
      : `${this.price.lo.toFixed(0)}-${this.price.hi.toFixed(0)}`;
    const w = isUnknown(this.weather)
      ? "wx ?"
      : `wx ${this.weather.lo.toFixed(1)}-${this.weather.hi.toFixed(1)}`;
    return `${this.label}: ${t}, ${p}, ${w}`;
  }
}

// ---------------------------------------------------------------------------
// Composition up the tree
// ---------------------------------------------------------------------------

/**
 * Compose child claims into a parent claim.
 *
 * ⭐ A parent holding three legs does **not** sum three estimates — it composes three bands,
 * and the result is wider than any child's. Uncertainty accumulates upward correctly with
 * nobody writing error-propagation code.
 *
 * ⚠️ Weather uses `composeWorst`, not `compose`. Exposure does not accumulate along a path: a
 * journey through three stations does not suffer the sum of three storms, it suffers the worst
 * one. Summing would rank a long fair-weather route below a short blizzard, inverting the
 * thing the traveller is being told.
 *
 * ⚠️ The parent's `lastUpdate` is the **oldest** child's. A chain is only as fresh as its
 * stalest link, and taking the newest would let one recently-probed leg make a stale route
 * look current.
 */
export function composeJourney(id, children, label = "") {
  if (!children.length) throw new Error("composeJourney: no children");
  const oldest = children.reduce(
    (o, c) => (c.lastUpdate.tMs < o.tMs ? c.lastUpdate : o),
    children[0].lastUpdate
  );
  const jc = new JourneyCell(id, { label, at: oldest });
  jc.time = compose(children.map((c) => c.time));
  jc.price = compose(children.map((c) => c.price));
  jc.weather = composeWorst(children.map((c) => c.weather));
  // Carry the drivers of whichever leg dominates, so the parent can say *why*.
  const worstChild = children.reduce(
    (w, c) =>
      !isUnknown(c.weather) && (isUnknown(w.weather) || c.weather.hi > w.weather.hi) ? c : w,
    children[0]
  );
  jc.weatherDrivers = worstChild ? worstChild.weatherDrivers : null;
  jc.children = children;
  return jc;
}

// ---------------------------------------------------------------------------
// The decision surface
// ---------------------------------------------------------------------------

/**
 * Default separation floors, one per dimension.
 *
 * ⚠️ In the units of the dimension: minutes, money, exposure points. A caller switching
 * dimension must switch beta with it, or it is comparing eight euros to eight minutes.
 *
 * ⚠️ **`weather` is 0.08, and it was 0.8.** The donor's exposure ran over [0, 10] and its floor
 * was 0.8 of those points. `weather.js` moved exposure onto [0, 1] — `EXPOSURE_UNIT` is a ratio
 * — and divided its own constants by ten, but this one lives in a different file and kept the
 * donor's number. On a unit range 0.8 asks for a gap of four fifths of the whole scale.
 * Measured: a calm day `[0.000, 0.035]` against a blizzard `[0.770, 0.840]` has a gap of 0.735,
 * so the two were *not separated* and a ranking on weather could only decline. Nothing caught
 * it because no test ranked on this dimension with this constant; `weather.test.mjs` now does,
 * in both directions — a blizzard must separate from a calm day, two fair days must not.
 */
export const DEFAULT_BETA = Object.freeze({ time: 8.0, price: 3.0, weather: 0.08 });

/**
 * Rank a field of claims and return a **verdict plus the diagnostics needed to decide where to
 * look next**.
 *
 * ⭐ This is deliberately not raw API responses. Handed those, a model must first decide what
 * is relevant, which is where an LLM orchestrator becomes unpredictable and expensive. Handed
 * a field of bands with their widths and overlaps, the question is narrow and structured:
 * *these cells are wide, these overlap, where does the next call buy separation?*
 *
 * ⭐ All three dimensions are **costs**, lower-is-better — which is why weather is projected to
 * a disruption-exposure scalar rather than left as a temperature. A dimension that did not
 * order this way would need its own ranking rule; this one does not.
 *
 * ⚠️ `contenders` in the returned object is built from the verdict's **`ranked`**, not from its
 * `contenders`. An unknown-celled candidate is excluded from deciding the leader but is still a
 * live hypothesis and must stay visible. Reporting only the contenders would make an unobserved
 * hop vanish from the board, which reads as *"no such hop"* when it means *"we have not looked
 * yet"* — and that is the confusion this whole module exists to prevent.
 */
export function surveyField(cells, beta, dimension = "time", now = null) {
  if (!now) throw new Error("surveyField: `now` is required");
  const get = (c) =>
    dimension === "price" ? c.price : dimension === "weather" ? c.weather : c.time;
  const live = cells.filter((c) => !c.dead);

  const verdict = rankByCell(live, get, beta);

  // ⭐ The overlapping pairs are the ONLY places a call can change the ranking. Everything else
  // is spend that buys nothing.
  const overlappingPairs = [];
  for (let i = 0; i < verdict.contenders.length; i += 1) {
    for (let j = i + 1; j < verdict.contenders.length; j += 1) {
      const a = verdict.contenders[i];
      const b = verdict.contenders[j];
      if (!separated(get(a), get(b), beta)) {
        overlappingPairs.push({
          a: a.id,
          b: b.id,
          // Which is wider tells the root which one to probe.
          widerIs: width(get(a)) >= width(get(b)) ? a.id : b.id,
        });
      }
    }
  }

  return {
    state: verdict.state,
    dimension,
    leader: verdict.leader ? verdict.leader.id : null,
    contenders: verdict.ranked.map((c) => ({
      id: c.id,
      label: c.label,
      width: width(get(c)),
      unknown: isUnknown(get(c)),
      ageMs: ageAsOf(c.lastUpdate, now).age,
      spend: c.spend(),
    })),
    overlappingPairs,
    // ⭐ If nothing overlaps, no call can change the ranking and the root should spend
    // **nothing**. "Spawns nothing" is a real decision and should be a common one.
    callWouldHelp: overlappingPairs.length > 0,
  };
}
