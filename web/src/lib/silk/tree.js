/**
 * The bounded delegation tree.
 *
 * ```
 *                     ROOT            the model's seat — judgment lives in root.js
 *                       |
 *         +-------------+-------------+
 *         |             |             |
 *      ROUTE A       ROUTE B       ROUTE C     candidate route hypotheses
 *         |
 *    +----+----+
 *    |         |
 *   LEG 1    LEG 2                            hop / transfer scale
 *    |                                --- deterministic below here ---
 *  +-+--+
 *  |    |
 * PROBE PROBE                                 one API call each
 * ```
 *
 * # ⭐ The bound is ownership, not a budget threshold
 *
 * An agent exists because a parent needed something answered, and it dissolves when it has
 * answered. Nothing can spawn without a caller, so nothing runs unowned.
 *
 * The alternative — a flat population of workers with a global budget check — needs an external
 * governor, which is the kind of parameter that gets tuned rather than derived. This codebase
 * has been bitten by exactly that shape before: the hardcoded sigmas in `seed.rs` are numbers
 * nobody can point at a measurement for. Delegation makes the bound structural instead.
 *
 * ⭐ **Termination** falls out the same way. Delegation bounds breadth; depth terminates because
 * a probe's task is a single API call, which cannot decompose further. The leaf level is defined
 * by *irreducibility of the task*, not by a depth counter that someone chose.
 *
 * ⚠️ Everything in this file is deterministic. The root's judgment is in `root.js`; this is the
 * mechanics it acts through, and the split is load-bearing — it is what lets the same tree be
 * driven by a heuristic or by a model and the results compared.
 *
 * # ⚠️ Two departures from the donor
 *
 * 1. **No clock.** `born` is a required `at`, as in `journey.js`. See that file's header.
 * 2. **No module-global id counter.** The donor's `let nextId = 0` at module scope makes agent
 *    ids depend on how many agents any *other* tree happened to create first, so the same
 *    journey rendered twice in one process gets different ids. Ids are minted per-tree here,
 *    from a counter the root owns, which makes a rendered tree reproducible — the same property
 *    `journey.js` gives a board.
 */

import { JourneyCell, composeJourney, evidence } from "./journey.js";

export const KIND = Object.freeze({
  ROOT: "root",
  ROUTE: "route",
  LEG: "leg",
  PROBE: "probe",
});

/**
 * What each kind may spawn.
 *
 * ⭐ A probe spawns nothing, and that empty list is the irreducibility rule written down: its
 * task is one API call and there is nothing below it to delegate to.
 */
const MAY_SPAWN = Object.freeze({
  [KIND.ROOT]: [KIND.ROUTE],
  [KIND.ROUTE]: [KIND.LEG],
  [KIND.LEG]: [KIND.PROBE],
  [KIND.PROBE]: [],
});

/**
 * The per-tree id counter.
 *
 * ⚠️ Held in an object rather than a closure variable so every agent in one tree shares one, and
 * two trees never share. A child inherits its parent's minter, so the root's is the tree's.
 */
const newMinter = () => {
  let n = 0;
  return (kind) => `${kind}-${(n += 1)}`;
};

export class Agent {
  /**
   * @param {string} kind one of `KIND`
   * @param {object} opts `{ label, parent, payload, at, mint }`
   *   - `at` — the stamp this agent was born at. ⚠️ Required at a root; inherited from the
   *     parent's minter otherwise. See the module header.
   */
  constructor(kind, { label = "", parent = null, payload = {}, at = null, mint = null } = {}) {
    const minter = mint || (parent ? parent._mint : newMinter());
    const born = at || (parent ? parent.born : null);
    if (!born) {
      throw new Error("Agent: `at` is required at the root - an agent that cannot be aged never dies");
    }
    this._mint = minter;
    this.id = minter(kind);
    this.kind = kind;
    this.label = label || this.id;
    this.parent = parent;
    this.children = [];
    this.payload = payload;
    this.cell = new JourneyCell(this.id, { label: this.label, at: born });
    this.born = born;
    this.dissolved = false;
  }

  /**
   * Spawn a child, enforcing the ownership bound and the irreducibility rule.
   *
   * ⚠️ A probe attempting to spawn **throws**. It is a programming error rather than a runtime
   * condition, and letting it succeed quietly would mean the tree no longer bounds anything.
   */
  spawn(kind, opts = {}) {
    if (this.dissolved) throw new Error(`${this.id}: dissolved agents cannot spawn`);
    const allowed = MAY_SPAWN[this.kind] || [];
    if (!allowed.includes(kind)) {
      throw new Error(
        `${this.kind} may not spawn ${kind} (allowed: ${allowed.join(", ") || "none"})`
      );
    }
    const child = new Agent(kind, { ...opts, parent: this });
    this.children.push(child);
    return child;
  }

  /**
   * Dissolve: this agent has answered and its parent holds the result.
   *
   * ⚠️ **This is not how a losing route dies.** A route hypothesis dies by cell-widening — its
   * evidence ages, its cell widens, and it stops being separated from the field. Dissolution is
   * for agents that *completed*, chiefly probes. Keeping the two distinct matters because one is
   * success and the other is irrelevance, and a trace that conflated them could not answer why
   * any particular route stopped being considered.
   */
  dissolve() {
    this.dissolved = true;
    for (const c of this.children) c.dissolve();
    return this;
  }

  /** Live children only. */
  live() {
    return this.children.filter((c) => !c.dissolved);
  }

  /**
   * Rebuild this agent's cell from its live children.
   *
   * ⭐ Uncertainty accumulates upward and nobody writes error-propagation code: interval
   * addition does it, and `composeJourney` picks `composeWorst` for the one dimension that does
   * not accumulate.
   *
   * ⚠️ A childless agent keeps its own cell untouched. A leg that was probed directly is not
   * "empty", it is measured, and recomposing it from an empty child list would erase the
   * observation.
   */
  recompose() {
    const kids = this.live();
    if (!kids.length) return this.cell;
    for (const k of kids) k.recompose();
    const composed = composeJourney(this.id, kids.map((k) => k.cell), this.label);
    // ⚠️ The composed cell is a fresh JourneyCell, so it starts with an empty evidence list.
    // Carry our own observations across or the trace loses everything this agent saw directly.
    composed.evidence = this.cell.evidence;
    composed.expired = this.cell.expired;
    this.cell = composed;
    return this.cell;
  }

  /** Absorb an observation into this agent's own cell. */
  observe(ev) {
    return this.cell.observe(ev);
  }

  /**
   * Age this subtree against `now`. Returns the total widening applied, in minutes.
   *
   * ⚠️ `now` is required, all the way down. See `journey.js`'s header.
   */
  decay(now, ratePerHeadway = 1.0) {
    if (!now) throw new Error("decay: `now` is required");
    let total = this.cell.decay(now, ratePerHeadway);
    for (const c of this.live()) total += c.decay(now, ratePerHeadway);
    return total;
  }

  /**
   * Aggregate spend across the whole subtree, dissolved agents included.
   *
   * ⭐ Dissolved probes still count. They are what the tree *paid*, and a spend trace that
   * forgot completed work would report a tree as cheaper the more of it had finished.
   *
   * ⚠️ **An answer is counted once, however many agents hold it.** `runProbe` records one
   * evidence object on the probe and on its leg, so a sum over cells counted every answered
   * call twice. The answer is one frozen object (`journey.js:evidence`), so it is counted by
   * identity: two agents holding the same object hold one answer, and two calls that happened
   * to return equal bands are still two answers. The split by tier is `JourneyCell.spend`'s.
   */
  spend() {
    const answers = new Set();
    const collect = (agent) => {
      for (const e of agent.cell.evidence) answers.add(e);
      for (const c of agent.children) collect(c);
    };
    collect(this);
    let tier0 = 0;
    let tier1 = 0;
    for (const e of answers) {
      if (e.tier === 0) tier0 += 1;
      else tier1 += 1;
    }
    return { tier0, tier1, total: tier0 + tier1 };
  }

  /** Depth-first walk over live agents, this one first. */
  *walk() {
    yield this;
    for (const c of this.live()) yield* c.walk();
  }

  /**
   * ⭐ The tree's shape is a trace of the root's reasoning, which is worth rendering not for
   * debugging but because *"does judgment beat a fixed schedule?"* is only answerable if the
   * decisions were recorded.
   */
  render(indent = 0) {
    const pad = "  ".repeat(indent);
    const s = this.spend();
    const lines = [
      `${pad}${this.kind} ${this.label} - ${this.cell.describe()} [t0:${s.tier0} t1:${s.tier1}]`,
    ];
    for (const c of this.live()) lines.push(c.render(indent + 1));
    return lines.join("\n");
  }
}

// ---------------------------------------------------------------------------
// Construction helpers
// ---------------------------------------------------------------------------

/** The root holds the journey and is the model's seat. */
export function createRoot(fromId, targetId, at) {
  if (!at) throw new Error("createRoot: `at` is required");
  return new Agent(KIND.ROOT, {
    label: `${fromId} to ${targetId}`,
    payload: { fromId, targetId },
    at,
  });
}

/**
 * Spawn a route hypothesis under the root.
 *
 * ⭐ Route agents are a **layer**, not the whole design. The root explores, finds several viable
 * routes, and spawns one child per route; those siblings are the competing hypotheses. Routes as
 * independent trees was the obvious alternative and is wrong — nobody would hold the comparison
 * between them, and the comparison is the entire point.
 */
export function spawnRoute(root, path) {
  return root.spawn(KIND.ROUTE, { label: path.join(" - "), payload: { path } });
}

/**
 * Spawn a leg under a route.
 *
 * ⭐ Forking is just delegation: a leg facing two indistinguishable continuations spawns two
 * children, bounded by its parent's willingness to authorise the spend. There is deliberately no
 * separate forking rule to tune.
 */
export function spawnLeg(route, fromId, toId) {
  return route.spawn(KIND.LEG, { label: `${fromId} to ${toId}`, payload: { fromId, toId } });
}

/** Spawn a probe under a leg. Irreducible: one call, one answer, then dissolve. */
export function spawnProbe(leg, name, tier) {
  return leg.spawn(KIND.PROBE, { label: name, payload: { name, tier } });
}

/**
 * Run a probe: call its provider, fold the result into the leg, dissolve.
 *
 * ⭐ `provider` is a pluggable async seam — the only place in this subtree that touches the
 * network. Everything above it is a pure function of what providers returned, which is what
 * makes a tree replayable from its evidence.
 *
 * ⚠️ **A failure dissolves the probe and returns a reason; it never throws and never observes.**
 * A probe that could not reach its API has produced *no evidence*, and the leg's cell stays as
 * wide as it was. That is the honest outcome — the alternative, folding in a default, would
 * narrow a claim on the strength of a failed call.
 *
 * ⚠️ `tier` is scheduling metadata. It records what the call cost, and carries no weight in the
 * calculus: a tier-1 answer is not more true than a tier-0 one.
 */
export async function runProbe(leg, name, tier, provider, ctx) {
  const probe = spawnProbe(leg, name, tier);
  try {
    const result = await provider(ctx);
    if (!result) {
      probe.dissolve();
      return { ok: false, reason: "no result" };
    }
    const ev = evidence(name, result.timeCell, result.priceCell, {
      tier,
      source: name,
      stamp: result.stamp,
      // ⭐ A probe that observes no weather leaves the cell absent and `evidence` defaults it to
      // unknown. A probe never has to say "no opinion" explicitly.
      weatherCell: result.weatherCell || null,
      weatherDrivers: result.weatherDrivers || null,
      availability: result.availability || null,
    });
    probe.observe(ev);
    const folded = leg.observe(ev);
    probe.dissolve();
    return { ok: true, ...folded, result };
  } catch (e) {
    probe.dissolve();
    return { ok: false, reason: String(e) };
  }
}
