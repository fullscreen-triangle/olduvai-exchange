/**
 * The root: where judgment lives, and the only place it does.
 *
 * # ⭐ Judgment at the root, determinism below
 *
 * `tree.js` leaves a seat empty in its diagram — *"ROOT: the model's seat — judgment lives in
 * root.js"* — and until this file existed nothing sat in it, so `journey.js`, `tree.js` and
 * `probes.js` were a library no page could drive. Everything under the root is mechanical:
 * probes call, legs compose, cells narrow and widen by fixed rules. The root is the one agent
 * that **decides**, and what it decides is narrow:
 *
 *   - probe this route with something free;
 *   - pay for a metered probe on that one;
 *   - stop carrying a route that can no longer win;
 *   - ⭐ **do nothing**, because the leader is separated and no call could change the ranking.
 *
 * The last is a real decision and should be a common one. A root that acts on every tick is a
 * schedule, not a judge.
 *
 * # ⭐ The decider's authority is bounded by construction
 *
 * A decider — the heuristic here, or a model behind `modelDecider` — chooses **where to look,
 * never what the answer is**. It is handed a field of bands and hands back one of four verbs
 * and a route id. It cannot narrow a cell by asserting; only a probe returning evidence does
 * that. A decider that decides badly wastes calls. It cannot fabricate an arrival time.
 *
 * That is `README.md`'s rule for models — *read-broad, write-narrow* — applied to routing, and
 * it is structural rather than prompted. Three things enforce it, none of them a sentence in a
 * prompt:
 *
 * 1. `act` accepts four actions and ignores everything else a decision object carries.
 * 2. A metered probe is refused when the budget is spent, whoever asked for it.
 * 3. ⚠️ **A kill is honoured only for a route that has already lost** — see `canKill`. The
 *    donor let a decider kill any route, and killing the leader *is* choosing the answer: the
 *    field then "converges" on whatever is left. Here a route may be dropped only once the
 *    cell algebra has separated it from the best known candidate, so a kill can prune the
 *    field and can never re-rank it.
 *
 * # ⚠️ Departures from the donor
 *
 * 1. **No clock.** The donor's `tick` and `act` called `stampNow()`. `tick(now, …)` takes the
 *    moment, as everything else in this directory does, and a missing one throws. Same log,
 *    same sequence of moments, same trace — tested.
 * 2. **Spend is counted where it was spent, once.** The donor's decider read `spend` off a
 *    route's own cell, but probes observe on *legs*, so that number was always zero and the
 *    heuristic could never conclude that free probes were exhausted: it re-ran the first free
 *    probe for ever and never escalated. `survey` here reports what the route's **legs** hold
 *    and how many (leg, probe) pairs are still worth asking. ⚠️ Not `Agent.spend`, which
 *    counts every answer twice — see `_spendOf`.
 * 3. **An attempt is remembered whether or not it answered.** A free probe that returns nothing
 *    leaves no evidence, so "which probes has this leg used" read off the evidence list — the
 *    donor's rule — retries a dead provider on every tick. Attempts are recorded here, and one
 *    becomes worth repeating only once it is stale.
 * 4. **No `SPAWN_ROUTE`.** The donor's enum carried it and nothing implemented it. A decider
 *    cannot discover a route: that takes a network or a map, which is I/O, and I/O does not
 *    happen inside the tree. The replacement is `addRoute`, called by whoever does have the
 *    network — a hook, on arrival at a new place.
 * 5. **Ticks are serialised.** Two overlapping `tick` calls would interleave their awaits and
 *    make the trace depend on which provider answered first. They queue.
 * 6. **An unparseable model answer falls back to the heuristic**, not to `NOTHING`. The donor
 *    held still on garbage, so a model that had started replying in prose silently froze the
 *    journey with a reason nobody read.
 *
 * # ⚠️ No clock, no RNG, no I/O
 *
 * Nothing here reads a clock or a network. Providers do, and they arrive through a
 * `ProbeRegistry`; `askModel` does, and it is injected by the caller. This file does not
 * import `fetch` and must not start.
 */

import { separated, width, isUnknown, isStale, TransactionClock } from "./cell.js";
import { surveyField, DEFAULT_BETA } from "./journey.js";
import { createRoot, spawnRoute, spawnLeg, runProbe, KIND } from "./tree.js";
import { TIER } from "./probes.js";

// ---------------------------------------------------------------------------
// What the root may do
// ---------------------------------------------------------------------------

/**
 * The four actions. ⚠️ A closed set: `act` refuses anything else, and that refusal is one of
 * the three structural bounds in the header.
 */
export const ACTION = Object.freeze({
  /** No call can change the ranking. A real decision, not an absence of one. */
  NOTHING: "nothing",
  PROBE_FREE: "probe_free",
  PROBE_METERED: "probe_metered",
  KILL_ROUTE: "kill_route",
});

const ACTIONS = new Set(Object.values(ACTION));

/**
 * How many headways an attempt stays fresh before the same probe is worth asking again.
 *
 * ⚠️ Authored, with `HEADWAY_MS`'s standing. Ten headways is fifteen minutes: long enough that
 * a quiet board does not re-ask the same question every tick, short enough that a standing
 * journey notices the world moved.
 */
export const DEFAULT_REFRESH_HEADWAYS = 10;

const dimensionCell = (c, dimension) =>
  dimension === "price" ? c.price : dimension === "weather" ? c.weather : c.time;

// ---------------------------------------------------------------------------
// The deterministic decider — the control arm
// ---------------------------------------------------------------------------

const freeLeft = (c, ctx) =>
  Number.isFinite(c.freeRemaining)
    ? c.freeRemaining
    : Math.max(0, (ctx?.freeProbesAvailable ?? 3) - (c.spend?.tier0 ?? 0));

const meteredLeft = (c) => (Number.isFinite(c.meteredRemaining) ? c.meteredRemaining : Infinity);

/**
 * A fixed policy over the same field a model sees.
 *
 * ⭐ Deliberately reasonable rather than a strawman: free before metered, only where a call can
 * change something, nothing when the field is settled. If judgment cannot beat this, that is a
 * finding worth having — and because both deciders share an interface and a trace format,
 * *"does judgment beat a schedule?"* is an experiment instead of an assertion.
 *
 * `field` is `Orchestrator.survey`'s result. `ctx` carries `meteredBudget` and, for a field
 * that does not report `freeRemaining` itself, `freeProbesAvailable`.
 *
 * ⚠️ **An unmeasured contender is worth a look even when the field is convergent.** `rank`
 * excludes unknowns from choosing the leader, so a field of one measured route and one nobody
 * has looked at reports a leader and no overlap. The donor read that as settled and held still
 * — leaving the second route unexamined for good, on the strength of knowing nothing about it.
 */
export function heuristicDecider(field, ctx = {}) {
  const contenders = field?.contenders ?? [];
  if (!contenders.length) return { action: ACTION.NOTHING, why: "no live contenders" };

  const pairs = field.overlappingPairs ?? [];
  const unknowns = contenders.filter((c) => c.unknown);

  if (field.state === "convergent" && !field.callWouldHelp && !unknowns.length) {
    return { action: ACTION.NOTHING, why: "leader separated; no call changes ranking" };
  }

  // ⭐ Only these can change the ranking: a route nobody has measured, and the members of a pair
  // that cannot be told apart. A measured route separated from everything is spend that buys
  // nothing, however wide it is.
  const inPair = new Set(pairs.flatMap((p) => [p.a, p.b]));
  const worthAsking = contenders
    .filter((c) => c.unknown || inPair.has(c.id))
    // Unknown first, then widest: the most uncertainty per call.
    .sort((a, b) => (a.unknown !== b.unknown ? (a.unknown ? -1 : 1) : b.width - a.width));

  const free = worthAsking.find((c) => freeLeft(c, ctx) > 0);
  if (free) {
    return {
      action: ACTION.PROBE_FREE,
      target: free.id,
      why: free.unknown
        ? "unmeasured contender; a free probe costs nothing"
        : "cells overlap and a free probe is still unasked",
    };
  }

  if (!((ctx.meteredBudget ?? 0) > 0)) {
    return { action: ACTION.NOTHING, why: "free probes exhausted and no metered budget" };
  }

  const byId = new Map(contenders.map((c) => [c.id, c]));
  const payable = (id) => !byId.has(id) || meteredLeft(byId.get(id)) > 0;

  const unmeasured = unknowns.find((c) => meteredLeft(c) > 0);
  if (unmeasured) {
    return {
      action: ACTION.PROBE_METERED,
      target: unmeasured.id,
      why: "free probes exhausted and the contender is still unmeasured",
    };
  }

  for (const p of pairs) {
    // The wider of the pair first: narrowing it is what most likely separates them.
    const other = p.widerIs === p.a ? p.b : p.a;
    const target = [p.widerIs, other].find(payable);
    if (target) {
      return {
        action: ACTION.PROBE_METERED,
        target,
        why: "free probes exhausted and cells still overlap",
      };
    }
  }

  return { action: ACTION.NOTHING, why: "nothing left to ask" };
}

// ---------------------------------------------------------------------------
// The model decider — the root's seat
// ---------------------------------------------------------------------------

/**
 * The prompt a model sees.
 *
 * ⭐ Deliberately **not** raw API responses. Handed those, a model must first decide what is
 * relevant, which is where an LLM orchestrator becomes unpredictable and expensive. Handed a
 * field of bands with their widths and overlaps, the question is narrow and structured — which
 * is what makes a small local model workable in this seat.
 *
 * ⚠️ The sentence *"you do not decide arrival times or costs"* is there so the ordinary case is
 * right. It is not what holds the boundary; `act` is. See the header.
 */
export function buildDecisionPrompt(field, ctx = {}) {
  const rows = (field.contenders ?? [])
    .map((c) => {
      const w = c.unknown ? "UNKNOWN" : `${c.width.toFixed(1)}`;
      const age = Number.isFinite(c.ageMs) ? `${(c.ageMs / 1000).toFixed(0)}s` : "?";
      const spend = c.spend ?? { tier0: 0, tier1: 0 };
      const left = Number.isFinite(c.freeRemaining) ? `, free left=${c.freeRemaining}` : "";
      return `  ${c.id} (${c.label}): width=${w} ${field.dimension}, age=${age}, calls=${spend.tier0}free/${spend.tier1}paid${left}`;
    })
    .join("\n");

  const pairs = (field.overlappingPairs ?? []).length
    ? field.overlappingPairs.map((p) => `  ${p.a} <-> ${p.b} (wider: ${p.widerIs})`).join("\n")
    : "  none";

  return `You are choosing where to look next among candidate routes for one journey.
You do not decide arrival times or costs; you decide WHERE TO SPEND THE NEXT CALL.

Ranking dimension: ${field.dimension}
State: ${field.state}${field.leader ? ` (leader: ${field.leader})` : ""}

Contenders:
${rows || "  none"}

Overlapping pairs (only these, and UNKNOWN contenders, can change the ranking):
${pairs}

Metered budget remaining: ${ctx.meteredBudget ?? 0}

Rules:
- A call on a route that is measured and in no overlapping pair buys nothing.
  Doing nothing is a valid and often correct answer.
- Free probes cost nothing; exhaust them before paying.
- A route with UNKNOWN width cannot be ranked at all until it is observed.
- KILL only a route that has clearly lost. A route that could still win will not be killed.

Reply with exactly one line:
NOTHING | PROBE_FREE <id> | PROBE_METERED <id> | KILL <id>`;
}

/**
 * Parse a model's reply into a decision.
 *
 * Returns `{ action, target, why, parsed }`. ⚠️ `parsed: false` is the signal `modelDecider`
 * falls back on; the `NOTHING` beside it is only what a caller using this function directly
 * gets, since holding still is the one action that cannot spend or drop anything.
 *
 * ⚠️ Only the **first non-empty line** is read. A model that answers `NOTHING` and then
 * reasons its way to `PROBE_METERED x` three lines later has answered `NOTHING`; reading on
 * would let the longest reply win.
 */
export function parseDecision(reply) {
  const line = String(reply ?? "")
    .split("\n")
    .map((l) => l.trim().replace(/^[`*>\-\s]+|[`*.\s]+$/g, ""))
    .find((l) => l.length);
  if (!line) return { action: ACTION.NOTHING, why: "empty reply", parsed: false };

  const [verb, target] = line.split(/\s+/);
  const needsTarget = (action) =>
    target
      ? { action, target, why: "model", parsed: true }
      : { action: ACTION.NOTHING, why: `no target: ${line}`, parsed: false };

  switch (verb.toUpperCase()) {
    case "NOTHING":
      return { action: ACTION.NOTHING, why: "model chose to hold", parsed: true };
    case "PROBE_FREE":
      return needsTarget(ACTION.PROBE_FREE);
    case "PROBE_METERED":
      return needsTarget(ACTION.PROBE_METERED);
    case "KILL":
      return needsTarget(ACTION.KILL_ROUTE);
    default:
      return { action: ACTION.NOTHING, why: `unparsed: ${line.slice(0, 80)}`, parsed: false };
  }
}

/**
 * A decider backed by a model.
 *
 * `askModel` is any `async (prompt) => string`, injected so the model can be swapped, mocked,
 * or absent. ⚠️ **It is the caller's to wire** — to the existing assistant route, per
 * `notes/40` §5, so there is one model surface in the system. Nothing in this directory may
 * reach a network.
 *
 * ⭐ Every way the model can fail degrades to the heuristic, and says so in `why`:
 * it throws; it answers something `parseDecision` cannot read; it names a route that is not in
 * the field. A model failure must never take the journey down, and must never be silent.
 */
export function modelDecider(askModel) {
  return async (field, ctx = {}) => {
    const fallback = (reason) => {
      const d = heuristicDecider(field, ctx);
      return { ...d, why: `${reason}; heuristic: ${d.why}` };
    };

    let reply;
    try {
      reply = await askModel(buildDecisionPrompt(field, ctx));
    } catch (e) {
      return fallback(`model failed (${e?.message ?? e})`);
    }

    const decision = parseDecision(reply);
    if (!decision.parsed) return fallback(`model answer unreadable (${decision.why})`);

    if (decision.action !== ACTION.NOTHING) {
      const known = (field.contenders ?? []).some((c) => c.id === decision.target);
      if (!known) return fallback(`model named "${decision.target}", which is not in the field`);
    }

    return { action: decision.action, target: decision.target, why: decision.why };
  };
}

// ---------------------------------------------------------------------------
// The orchestrator
// ---------------------------------------------------------------------------

export class Orchestrator {
  /**
   * @param {string} fromId
   * @param {string} targetId
   * @param {object} opts
   *   - `at` — ⚠️ required: the stamp the journey starts at. See `tree.js`.
   *   - `decider` — `(field, ctx) => decision`, sync or async. Default `heuristicDecider`.
   *   - `beta` — the separation floor: a number used for every dimension, or
   *     `{ time, price, weather }`. Default `journey.js`'s `DEFAULT_BETA`. ⚠️ A single number is
   *     only right for a tree that ranks on one dimension — eight minutes is not eight euros.
   *   - `registry` — a `ProbeRegistry`. May be replaced later (`orch.registry = …`) as the
   *     journey moves; the tree and everything it has learned stay.
   *   - `meteredBudget` — how many metered calls this journey may make. Default 10.
   *   - `refreshHeadways` — how long an attempt stays fresh. Default `DEFAULT_REFRESH_HEADWAYS`.
   */
  constructor(fromId, targetId, opts = {}) {
    this.root = createRoot(fromId, targetId, opts.at);
    this.decider = opts.decider || heuristicDecider;
    this.beta = opts.beta ?? DEFAULT_BETA;
    this.registry = opts.registry || null;
    this.meteredBudget = opts.meteredBudget ?? 10;
    this.refreshHeadways = opts.refreshHeadways ?? DEFAULT_REFRESH_HEADWAYS;
    this.txClock = new TransactionClock();
    /**
     * ⭐ One entry per tick: what the root saw, what it decided, why, and what came of it.
     * Plain data with no clock reading in it, so two runs over one evidence log are comparable
     * with `deepEqual` — and so *"did spend cluster where information arrived?"* can be asked
     * of a single run.
     */
    this.trace = [];
    /** Routes a decider dropped, with the reason. Kept: a kill is part of the record. */
    this.killed = [];
    this._attempts = new Map();
    this._queue = Promise.resolve();
  }

  /** The separation floor for one dimension. */
  betaFor(dimension = "time") {
    if (typeof this.beta === "number") return this.beta;
    return this.beta?.[dimension] ?? DEFAULT_BETA[dimension] ?? DEFAULT_BETA.time;
  }

  /** Live route hypotheses. */
  routes() {
    return this.root.live().filter((a) => a.kind === KIND.ROUTE);
  }

  /**
   * Add a route hypothesis and its legs.
   *
   * `path` is the ids it passes through, at least two. `hops[i]`, when given, rides on leg
   * `i`'s payload as `hop` — whatever the caller's providers need to ask about that leg, since
   * a provider is called with `ctx.leg`.
   *
   * ⭐ This is the only way a route enters the tree, and it is the caller's call, not a
   * decider's. See departure 4.
   */
  addRoute(path, hops = []) {
    if (!Array.isArray(path) || path.length < 2) {
      throw new Error("addRoute: a route needs at least two places");
    }
    const route = spawnRoute(this.root, path);
    for (let i = 0; i < path.length - 1; i += 1) {
      const leg = spawnLeg(route, path[i], path[i + 1]);
      leg.payload.hop = hops[i] ?? null;
    }
    return route;
  }

  /** A live route by agent id. */
  findRoute(id) {
    return this.routes().find((r) => r.id === id) ?? null;
  }

  /**
   * A live route by the places it passes through.
   *
   * ⭐ What a caller checks before `addRoute`, so that arriving somewhere new **adds** the
   * hypotheses that place offers instead of respawning the ones already held. Respawning is
   * how accumulated evidence gets thrown away, which is the failure this whole tree replaces.
   */
  findPath(path) {
    const key = path.join("\u0000");
    return this.routes().find((r) => (r.payload.path ?? []).join("\u0000") === key) ?? null;
  }

  _legs(route) {
    return route.live().filter((a) => a.kind === KIND.LEG);
  }

  _fresh(leg, name, now) {
    const at = this._attempts.get(`${leg.id}\u0000${name}`);
    return at !== undefined && !isStale(now.tMs - at, this.refreshHeadways);
  }

  /** How many (leg, probe) pairs of `tier` are still worth asking on this route at `now`. */
  _remaining(route, tier, now) {
    if (!this.registry) return 0;
    const probes = this.registry.byTier(tier);
    let n = 0;
    for (const leg of this._legs(route)) {
      for (const p of probes) if (!this._fresh(leg, p.name, now)) n += 1;
    }
    return n;
  }

  /**
   * What the root sees: `journey.js`'s `surveyField` over the routes, with what a decider needs
   * to know about spend.
   *
   * ⚠️ Each contender's `spend` is replaced by what the route's **legs** hold, and
   * `freeRemaining` / `meteredRemaining` are added. `surveyField` reports the route cell's own
   * evidence, which is empty by construction — probes observe on legs — so its `spend` says
   * nothing was ever asked. See departure 2.
   */
  survey(dimension = "time", now = null) {
    if (!now) throw new Error("survey: `now` is required - read the clock once and pass it down");
    const routes = this.routes();
    for (const r of routes) r.recompose();
    const field = surveyField(
      routes.map((r) => r.cell),
      this.betaFor(dimension),
      dimension,
      now
    );
    const byId = new Map(routes.map((r) => [r.id, r]));
    return {
      ...field,
      contenders: field.contenders.map((c) => {
        const route = byId.get(c.id);
        return {
          ...c,
          spend: this._spendOf(route),
          freeRemaining: this._remaining(route, TIER.FREE, now),
          meteredRemaining: this._remaining(route, TIER.METERED, now),
        };
      }),
    };
  }

  /**
   * One tick: age, survey, decide, act, record.
   *
   * ⭐ This does **not** do fixed work on a fixed schedule. The decision is made fresh against
   * observed state each time, and `NOTHING` is a common and correct outcome.
   *
   * ⚠️ `now` is required. Evidence ages against it, probes stamp against it, and the trace is
   * a function of the sequence of moments it was given and nothing else.
   *
   * ⚠️ A decider that throws, or returns something that is not a decision, costs this tick and
   * not the journey: the tick records `NOTHING` and the reason.
   */
  tick(now, dimension = "time") {
    if (!now || !Number.isFinite(now.tMs)) {
      return Promise.reject(
        new Error("tick: `now` is required - read the clock once and pass it down")
      );
    }
    const run = this._queue.then(() => this._tick(now, dimension));
    // The queue must survive a failed tick, or one rejection would poison every later one.
    this._queue = run.catch(() => {});
    return run;
  }

  async _tick(now, dimension) {
    // Evidence ages, cells widen, and a route that stops being distinct stops winning — never
    // by an eviction rule.
    this.root.decay(now);

    const field = this.survey(dimension, now);
    const ctx = {
      now,
      dimension,
      meteredBudget: this.meteredBudget,
      freeProbesAvailable: this.registry ? this.registry.byTier(TIER.FREE).length : 0,
    };

    let decision;
    try {
      decision = normalise(await this.decider(field, ctx));
    } catch (e) {
      decision = { action: ACTION.NOTHING, target: null, why: `decider threw (${e?.message ?? e})` };
    }

    const result = await this.act(decision, field, now);

    const entry = {
      at: now.tMs,
      dimension,
      state: field.state,
      leader: field.leader,
      contenders: field.contenders.length,
      overlapping: field.overlappingPairs.length,
      unmeasured: field.contenders.filter((c) => c.unknown).length,
      action: decision.action,
      target: decision.target,
      why: decision.why,
      result,
      lambda: this.txClock.lambda,
      meteredBudget: this.meteredBudget,
    };
    this.trace.push(entry);
    return entry;
  }

  /**
   * Carry out a decision. Returns a small plain record of what happened.
   *
   * ⚠️ This is the boundary. Whatever a decider returned, only these four things can happen,
   * and each is checked against the tree's own state rather than against the decider's word.
   */
  async act(decision, field, now) {
    if (!now) throw new Error("act: `now` is required - read the clock once and pass it down");
    const dimension = field?.dimension ?? "time";

    switch (decision?.action) {
      case ACTION.NOTHING:
        return { ok: true, did: "nothing" };

      case ACTION.PROBE_FREE:
        return this.probe(decision.target, TIER.FREE, now, dimension);

      case ACTION.PROBE_METERED:
        if (!(this.meteredBudget > 0)) return { ok: false, did: "budget exhausted" };
        return this.probe(decision.target, TIER.METERED, now, dimension);

      case ACTION.KILL_ROUTE: {
        const route = this.findRoute(decision.target);
        if (!route) return { ok: false, did: "no such route" };
        if (!this.canKill(route, dimension)) {
          return { ok: false, did: "refused: this route could still win", route: route.label };
        }
        this.killed.push({ id: route.id, label: route.label, at: now.tMs, why: decision.why ?? "" });
        route.dissolve();
        return { ok: true, did: "killed", route: route.label };
      }

      default:
        return { ok: false, did: `unknown action ${String(decision?.action)}` };
    }
  }

  /**
   * May this route be dropped without that deciding the ranking?
   *
   * ⭐ Only when it has **already lost**: its cell is measured, and separated at `beta` from
   * the best measured candidate. That is the complement of `rank`'s contender set, so a kill
   * removes something the algebra had excluded and the leader is whoever it was.
   *
   * ⚠️ Three things are therefore never killable: the best candidate; anything overlapping it;
   * and an **unmeasured** route. Dropping a route nobody has looked at is the purest form of
   * deciding by assertion — it is excluded on the strength of knowing nothing about it.
   *
   * ⚠️ This is not how most losing routes go. They die by widening, in `decay`, without anyone
   * deciding anything. A kill only stops the tree carrying one that is already out.
   */
  canKill(route, dimension = "time") {
    const routes = this.routes();
    if (!routes.includes(route)) return false;
    for (const r of routes) r.recompose();
    const own = dimensionCell(route.cell, dimension);
    if (isUnknown(own)) return false;

    let best = null;
    for (const r of routes) {
      const c = dimensionCell(r.cell, dimension);
      if (isUnknown(c)) continue;
      if (best === null || c.lo < dimensionCell(best.cell, dimension).lo) best = r;
    }
    if (best === null || best === route) return false;
    return separated(dimensionCell(best.cell, dimension), own, this.betaFor(dimension));
  }

  /**
   * Run one probe of `tier` on a route: on its widest leg that still has something to ask.
   *
   * ⚠️ **A metered call is charged when a provider is actually called, and only then.** No such
   * route, no registry, nothing left to ask — none of those spent anything, so none of them
   * touch the budget or the transaction clock. A provider that was called and failed *did*
   * cost a call; it is charged, and it narrows nothing.
   *
   * ⚠️ Providers are called with `ctx.leg` (the leg's payload: `fromId`, `toId`, `hop`) and
   * `ctx.route`. A provider that ignores them and closes over one pair of coordinates answers
   * the same thing for every leg it is asked about.
   */
  async probe(routeId, tier, now, dimension = "time") {
    if (!now) throw new Error("probe: `now` is required - read the clock once and pass it down");
    const route = this.findRoute(routeId);
    if (!route) return { ok: false, did: "no such route" };
    if (!this.registry) return { ok: false, did: "no registry" };

    const legs = this._legs(route);
    if (!legs.length) return { ok: false, did: "no legs" };

    const candidates = this.registry.byTier(tier);
    if (!candidates.length) return { ok: false, did: `no tier-${tier} probes` };

    // Widest leg first — the most uncertainty per call. Stable, so equal legs keep path order
    // and the choice does not depend on anything but the tree.
    const legWidth = (l) => {
      const c = dimensionCell(l.cell, dimension);
      return isUnknown(c) ? Infinity : width(c);
    };
    const ordered = legs
      .map((leg, i) => ({ leg, i, w: legWidth(leg) }))
      .sort((a, b) => (b.w === a.w ? a.i - b.i : b.w > a.w ? 1 : -1));

    let chosen = null;
    for (const { leg } of ordered) {
      const p = candidates.find((c) => !this._fresh(leg, c.name, now));
      if (p) {
        chosen = { leg, probe: p };
        break;
      }
    }
    if (!chosen) return { ok: false, did: `tier-${tier} exhausted`, tier };

    const { leg, probe } = chosen;
    if (tier === TIER.METERED) {
      this.meteredBudget -= 1;
      // Spending money is economic activity; looking for free is not.
      this.txClock.advance(1, now, `metered probe ${probe.name}`);
    }
    this._attempts.set(`${leg.id}\u0000${probe.name}`, now.tMs);

    const res = await runProbe(leg, probe.name, tier, probe.provider, {
      now,
      dimension,
      leg: leg.payload,
      route: route.payload,
    });
    route.recompose();

    // ⚠️ Not `...res`. A provider's raw result can be large and can carry whatever the provider
    // put in it; the trace keeps what the tree did with it.
    return res.ok
      ? {
          ok: true,
          did: `probe:${probe.name}`,
          tier,
          leg: leg.label,
          narrowed: res.narrowed,
          contradiction: res.contradiction,
        }
      : { ok: false, did: `probe:${probe.name}`, tier, leg: leg.label, reason: res.reason };
  }

  /**
   * What one route has cost: its legs' evidence, plus anything observed on the route itself.
   *
   * ⚠️ **Not `route.spend()`.** `tree.js`'s `runProbe` folds an answer into the probe *and*
   * into its leg, and `Agent.spend` sums both, so the tree's own count is two for every call
   * that answered — `tree.test.mjs` pins `{ tier1: 2 }` after a single probe. That is harmless
   * as a trace of who holds a copy and wrong as a number to decide on: a decider comparing it
   * with "how many free probes exist" would conclude the free tier was exhausted at half way.
   * A leg's evidence list has each answer exactly once, so that is what is counted, dissolved
   * legs included — a route that was killed still cost what it cost.
   */
  _spendOf(route) {
    let tier0 = 0;
    let tier1 = 0;
    const add = (s) => {
      tier0 += s.tier0;
      tier1 += s.tier1;
    };
    add(route.cell.spend());
    for (const leg of route.children) if (leg.kind === KIND.LEG) add(leg.cell.spend());
    return { tier0, tier1, total: tier0 + tier1 };
  }

  /**
   * What the whole journey has cost in answers received, killed routes included.
   *
   * ⚠️ Counts calls that **answered**. A provider that was called and returned nothing left no
   * evidence, so it is not here; `txClock.lambda` is the count of metered calls *made*, and
   * `responsiveness().meteredSpent` reports it.
   */
  spend() {
    let tier0 = 0;
    let tier1 = 0;
    for (const route of this.root.children) {
      if (route.kind !== KIND.ROUTE) continue;
      const s = this._spendOf(route);
      tier0 += s.tier0;
      tier1 += s.tier1;
    }
    return { tier0, tier1, total: tier0 + tier1 };
  }

  /**
   * Responsiveness: did spend cluster where a call could change something?
   *
   * ⭐ Measurable from a **single** trace, with no control run. Comparing total spend against a
   * fixed policy measures the weather on the day, not the judgment; this asks instead whether
   * each action was taken when there was something to learn and each hold when there was not.
   *
   * - `precision` — of the ticks that acted, the fraction where the field had an overlap or an
   *   unmeasured contender. A call made on a settled field bought nothing.
   * - `restraint` — of the ticks that held, the fraction where the field was settled.
   * - `spendRate` — ⚠️ a flat rate near 1 is the symptom of a root that is not responding.
   *
   * ⚠️ An empty trace scores 1 on both, which is "nothing to fault", not "good".
   */
  responsiveness() {
    const open = (t) => t.overlapping > 0 || t.unmeasured > 0;
    const acting = this.trace.filter((t) => t.action !== ACTION.NOTHING);
    const idle = this.trace.filter((t) => t.action === ACTION.NOTHING);
    return {
      ticks: this.trace.length,
      acted: acting.length,
      heldStill: idle.length,
      precision: acting.length ? acting.filter(open).length / acting.length : 1,
      restraint: idle.length ? idle.filter((t) => !open(t)).length / idle.length : 1,
      spendRate: this.trace.length ? acting.length / this.trace.length : 0,
      meteredSpent: this.txClock.lambda,
      meteredRemaining: this.meteredBudget,
    };
  }

  /** The tree, as text. Its shape is the trace of what the root chose to look at. */
  render() {
    return this.root.render();
  }
}

/** Coerce whatever a decider returned into a decision, or into a recorded refusal. */
function normalise(d) {
  if (!d || !ACTIONS.has(d.action)) {
    return {
      action: ACTION.NOTHING,
      target: null,
      why: `decider returned no recognisable decision (${String(d?.action)})`,
    };
  }
  const needsTarget = d.action !== ACTION.NOTHING;
  if (needsTarget && (typeof d.target !== "string" || !d.target.length)) {
    return { action: ACTION.NOTHING, target: null, why: `${d.action} named no route` };
  }
  return {
    action: d.action,
    target: needsTarget ? d.target : null,
    why: typeof d.why === "string" && d.why.length ? d.why : "no reason given",
  };
}
