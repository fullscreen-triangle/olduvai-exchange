/**
 * The sandbox executor: one interface, any number of grammars.
 *
 * # What this is
 *
 * `notes/40-framework-implementation.md` §3.2: two donor trees independently invented the same
 * thing — a small declarative language, a lexer, a cumulative execution state, and a visual
 * output — and *"building two sandboxes would be duplicating the work. One `Sandbox` component,
 * one executor interface, two grammars."* This file is the interface. It parses nothing and
 * knows no verb; it holds the contract a grammar has to meet and the guarantees a page can rely
 * on whichever grammar ran.
 *
 * # ⭐ The interface a grammar implements
 *
 * ```js
 * {
 *   id: "cynes",                      // stable key; the registry refuses a duplicate
 *   label: "CyneScript",              // what the picker shows
 *   extensions: [".cynes"],           // informational
 *   parse(source) -> { program, diagnostics },
 *   execute(program, { state, providers, now, limits }) -> Promise<{ steps, state }>,
 * }
 * ```
 *
 * - `diagnostics` are `{ severity: "error" | "warning", message, line, column, length }`. Any
 *   `error` stops the run before `execute` is called: a script that did not parse is not run in
 *   part.
 * - `steps` are `{ line, verb, status, summary, detail, data? }` with `status` one of
 *   [`STATUS`]. They are the whole output — there is no log array beside them.
 * - `state` is plain data. `execute` receives a private copy and returns the next one.
 *
 * ⭐ **Adding the second grammar is a registration, not a change here.** `registry.js` calls
 * `executor.register(cynes)`; dendra, when it is ported, is one more line there, and
 * `components/Sandbox.js` picks it up from `executor.list()` without being edited. If a grammar
 * ever needs this file to branch on its id, the abstraction has failed — the same test
 * `lib/ai/agents.js` applies to the pipeline.
 *
 * # ⚠️ The rule every grammar inherits: the executor must not fabricate
 *
 * Note 40 §3.2 states it and this file is where it is enforced structurally rather than by
 * convention. The donor interpreter (`moriarty/src/utils/scriptExecutor.js`) began with
 * `position: { lat: 48.1351, lng: 11.5656 }` — Munich — drew "precision" points from
 * `Math.random`, and answered its routing verb with three hardcoded coordinates. So:
 *
 * - [`createState`] starts with `position: null`. There is no default location anywhere in
 *   this folder, for the reason `notes/42` §3.4 gives: a coordinate that ships in the bundle is
 *   a position nobody observed.
 * - **A grammar does no I/O.** Anything from outside arrives through `providers`, which the
 *   caller injects, and through [`ask`], which turns every way a provider can fail into one
 *   shape. `lib/script` therefore has no `fetch`, no clock and no RNG, and its tests run
 *   without a network.
 * - **"Could not" is a result, not an exception.** A verb that cannot honestly be performed
 *   returns a step with status `declined` — a stated reason and the thing offered instead — and
 *   a provider that did not answer returns `unknown`. Neither is an error, and neither is a
 *   silent no-op: the donor compiler skipped tokens it did not recognise, so a script could
 *   "run" having ignored half its lines.
 *
 * # ⚠️ The four statuses are a closed set, and they mean different things
 *
 * | status | means | whose move |
 * |---|---|---|
 * | `ok` | done, from data that was actually loaded | — |
 * | `declined` | this system will not do that, here is why and what it does instead | the author's |
 * | `unknown` | it was asked and nothing answered — a gate, an outage, an unobserved position | the participant's |
 * | `error` | the script is wrong at this line | the author's |
 *
 * A page that rendered `declined` in red would teach a reader that the sandbox is broken when
 * it is being exact. [`normaliseStep`] coerces anything outside the set to `error`, naming the
 * grammar, so a new grammar cannot invent a fifth status the UI has no rendering for.
 */

/** The closed set of step statuses. See the table in the module header. */
export const STATUS = Object.freeze({
  OK: "ok",
  DECLINED: "declined",
  UNKNOWN: "unknown",
  ERROR: "error",
});

const STATUSES = new Set(Object.values(STATUS));

/**
 * Execution bounds.
 *
 * ⚠️ Authored, and the only tuning constants here. They exist because a script is typed by a
 * person into a browser tab: `for i = 0 to 1000000000 do` must end, and it must end as a stated
 * decline rather than as a frozen page. What matters is that a bound exists; a script that
 * genuinely needs more is past what a teaching sandbox is for.
 */
export const DEFAULT_LIMITS = Object.freeze({
  /** Total steps one run may emit. */
  maxSteps: 400,
  /** Iterations any single loop may make. */
  maxIterations: 1000,
});

/**
 * The cumulative state a run starts from.
 *
 * ⭐ Every field that describes the world is `null` until something loads it. That is the whole
 * discipline: a verb that needs a position finds `null` and declines, where the donor found
 * Munich and carried on.
 *
 * `asked` records that a provider *was* consulted and what it said, so a later decline can tell
 * "you have not loaded a position" from "the ledger was asked and holds none" — two different
 * remedies, and conflating them is the mislabelled-gate failure `lib/navigation.js` documents
 * three times.
 */
export function createState() {
  return {
    position: null,
    asked: { position: null, satellites: null, weather: null },
    overhead: null,
    weather: null,
    tracks: {},
    currentTrack: null,
    variables: {},
    /** Names bound by `const`, which an assignment may not rebind. */
    constants: {},
    partitions: {},
    /** Names a declined statement would have produced, mapped to the line that declined. */
    voided: {},
  };
}

/** Build a step. `detail` and `data` are optional; `status` is checked by the executor. */
export function step(line, verb, status, summary, detail = "", data = undefined) {
  const s = { line, verb, status, summary, detail };
  if (data !== undefined) s.data = data;
  return s;
}

/**
 * Consult an injected provider, and fold every failure into one shape.
 *
 * A provider is `async (args, ctx) => { ok: true, data } | { ok: false, blockedBy?, reason?,
 * note? }`. This returns exactly that shape whatever the provider did:
 *
 * - **not wired** — `{ ok: false, reason: "no_provider" }`. A grammar run in a test, or on a
 *   page that chose not to offer a source, has no provider for it; that is a normal state.
 * - **threw** — `{ ok: false, reason: "provider_failed" }`. A provider is somebody else's code
 *   on the far side of a network, and a throw there must not take the run down with it.
 * - **returned something malformed** — `{ ok: false, reason: "malformed_reply" }`.
 *
 * ⚠️ `blockedBy` passes through untouched. It is the gate vocabulary `lib/navigation.js`
 * defines and `RailPage` renders, and a step that names the same gate the page would have
 * named is what lets a reader act on it.
 */
export async function ask(providers, name, args = {}, ctx = {}) {
  const provider = providers ? providers[name] : null;
  if (typeof provider !== "function") {
    return { ok: false, reason: "no_provider", note: `No "${name}" source is wired into this sandbox.` };
  }
  let reply;
  try {
    reply = await provider(args, ctx);
  } catch (e) {
    return { ok: false, reason: "provider_failed", note: String(e?.message ?? e) };
  }
  if (!reply || typeof reply !== "object" || typeof reply.ok !== "boolean") {
    return { ok: false, reason: "malformed_reply", note: `The "${name}" source did not answer in the agreed shape.` };
  }
  if (reply.ok) return { ok: true, data: reply.data ?? null };
  return {
    ok: false,
    blockedBy: reply.blockedBy ?? null,
    reason: reply.reason ?? "refused",
    note: reply.note ?? "",
  };
}

/**
 * Describe a failed [`ask`] for a step's `detail`.
 *
 * ⚠️ Names the gate when there is one and never paraphrases it. The gate's own wording lives in
 * `lib/navigation.js`; this module must not grow a second copy that can drift.
 */
export function describeRefusal(refusal) {
  const parts = [];
  if (refusal.blockedBy) parts.push(`Gate: ${refusal.blockedBy}.`);
  else if (refusal.reason) parts.push(`Reason: ${refusal.reason}.`);
  if (refusal.note) parts.push(refusal.note);
  return parts.join(" ");
}

function isGrammar(g) {
  return (
    g &&
    typeof g.id === "string" &&
    g.id.length > 0 &&
    typeof g.label === "string" &&
    typeof g.parse === "function" &&
    typeof g.execute === "function"
  );
}

/**
 * Make a step safe to hand to a page.
 *
 * ⚠️ A step outside the closed status set, or one with no summary, is turned into an `error`
 * that says which grammar produced it — never passed through, because the UI has no rendering
 * for it and would draw an empty row.
 */
export function normaliseStep(raw, grammarId) {
  if (!raw || typeof raw !== "object" || !STATUSES.has(raw.status) || typeof raw.summary !== "string") {
    return step(
      Number.isFinite(raw?.line) ? raw.line : 0,
      typeof raw?.verb === "string" ? raw.verb : "?",
      STATUS.ERROR,
      `The ${grammarId} grammar returned a step this executor cannot show`,
      "A step must carry a status of ok, declined, unknown or error, and a summary."
    );
  }
  const s = step(
    Number.isFinite(raw.line) ? raw.line : 0,
    typeof raw.verb === "string" ? raw.verb : "?",
    raw.status,
    raw.summary,
    typeof raw.detail === "string" ? raw.detail : ""
  );
  if (raw.data !== undefined) s.data = raw.data;
  return s;
}

/**
 * Copy plain state.
 *
 * ⚠️ JSON, deliberately. State is specified as plain data, and a round trip through JSON is the
 * check that it still is: a grammar that stored a function, a `Map`, or a `NaN` in state would
 * see it vanish here on the first run instead of surviving until something tried to persist it.
 */
function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

export class Executor {
  constructor() {
    this.grammars = new Map();
  }

  /**
   * ⚠️ Re-registering an id throws. Two grammars answering to one id would make a saved
   * script's meaning depend on registration order — the same reason `ProbeRegistry` in
   * `lib/silk/probes.js` refuses a duplicate name.
   */
  register(grammar) {
    if (!isGrammar(grammar)) {
      throw new Error("a grammar needs an id, a label, parse(source) and execute(program, ctx)");
    }
    if (this.grammars.has(grammar.id)) {
      throw new Error(`grammar "${grammar.id}" is already registered`);
    }
    this.grammars.set(grammar.id, grammar);
    return this;
  }

  has(id) {
    return this.grammars.has(id);
  }

  /** `{ id, label, extensions }` for each grammar, in registration order. */
  list() {
    return [...this.grammars.values()].map((g) => ({
      id: g.id,
      label: g.label,
      extensions: g.extensions ?? [],
    }));
  }

  /**
   * Parse and run a script.
   *
   * Returns `{ ok, grammar, diagnostics, steps, state }` and **never throws**: an unknown
   * grammar, a parse failure and a grammar that itself threw are all reported in that shape.
   *
   * ⭐ `state` in, `state` out. Passing the previous run's state back in is what makes execution
   * cumulative — a position loaded by one script is there for the next — and passing nothing
   * starts from [`createState`]. The caller's object is never mutated, so a run that fails
   * leaves the page holding exactly what it held before.
   *
   * ⚠️ `ok` means *the script ran*, not *every step succeeded*. A run whose every step was
   * declined is `ok: true`, because declining is the executor working.
   */
  async run(source, { grammar, providers = {}, now = null, limits = DEFAULT_LIMITS, state = null } = {}) {
    const before = state ? cloneState(state) : createState();
    const g = this.grammars.get(grammar);

    if (!g) {
      return {
        ok: false,
        grammar: grammar ?? null,
        diagnostics: [
          {
            severity: "error",
            message: `No grammar named "${grammar}" is registered. Known: ${[...this.grammars.keys()].join(", ") || "none"}.`,
            line: 1,
            column: 1,
            length: 0,
          },
        ],
        steps: [],
        state: before,
      };
    }

    let parsed;
    try {
      parsed = g.parse(String(source ?? ""));
    } catch (e) {
      parsed = {
        program: null,
        diagnostics: [
          { severity: "error", message: `The parser failed: ${e?.message ?? e}`, line: 1, column: 1, length: 0 },
        ],
      };
    }

    const diagnostics = parsed?.diagnostics ?? [];
    if (!parsed?.program || diagnostics.some((d) => d.severity === "error")) {
      return { ok: false, grammar: g.id, diagnostics, steps: [], state: before };
    }

    try {
      const result = await g.execute(parsed.program, {
        state: cloneState(before),
        providers,
        now,
        limits: { ...DEFAULT_LIMITS, ...limits },
      });
      return {
        ok: true,
        grammar: g.id,
        diagnostics,
        steps: (result?.steps ?? []).map((s) => normaliseStep(s, g.id)),
        state: result?.state ? cloneState(result.state) : before,
      };
    } catch (e) {
      // ⚠️ The state is rolled back to `before`. A grammar that threw part-way has a state
      // nobody can vouch for, and handing it on would make the next run cumulative over a
      // half-executed script.
      return {
        ok: false,
        grammar: g.id,
        diagnostics,
        steps: [
          step(0, "run", STATUS.ERROR, `The ${g.id} grammar failed while running`, String(e?.message ?? e)),
        ],
        state: before,
      };
    }
  }
}
