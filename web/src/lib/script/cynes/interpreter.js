/**
 * CyneScript interpreter: walks the tree, with a cumulative state, and reports every statement.
 *
 * # ⭐ Every verb is one of three things, and the table is the design
 *
 * | verb | kind | what it does here |
 * |---|---|---|
 * | `declare coord`, `const`, `partition`, assignment | REAL | binds a value |
 * | `emit`, `log`, `output` | REAL | shows a value |
 * | `if`, `for` | REAL | control flow, bounded |
 * | `track NAME { … }`, `track show` | REAL | a track typed into the script, and its shape |
 * | `entropy` | REAL | trajectory features of a loaded track (`../features.js`) |
 * | `position show`, `accuracy check` | REAL | reads the loaded estimate; compares its sigma |
 * | `load position from ledger` | PROBE | the engine's folded estimate, via the `position` provider |
 * | `satellites show` | PROBE | what is overhead, via the `satellites` provider |
 * | `atmosphere` | PROBE | the weather feed's cells, via the `weather` provider |
 * | `load track` | PROBE | a track handed in by the page, via the `track` provider |
 * | `measure` | DECLINED | nothing reads a molecular mode |
 * | `satellite constellation` | DECLINED | satellites are not created by declaring them |
 * | `triangulate` | DECLINED | no pseudoranges exist; reports what is overhead and stops |
 * | `resolve position from` | DECLINED | a position is not recoverable from a track's features |
 * | `validate circular closure` | DECLINED | the closure is true by construction |
 * | `validate position against known` | DECLINED | there is no known position |
 *
 * REAL is computed from data that was actually loaded, by a pure function with a test. PROBE
 * asks an endpoint this application already serves, through a provider the caller injects — so
 * this file does no I/O. DECLINED is a first-class result: a step that states the reason, cites
 * the audit that established it, and names what is offered instead.
 *
 * # ⚠️ Why the declined verbs still parse, run and report
 *
 * `notes/40` §3.2 forbids fabrication, and the cheap way to comply would be to delete the six
 * verbs above from the grammar. That would be wrong twice. A reader arriving with a donor
 * script would get a syntax error on its central lines and learn nothing about *why*; and the
 * tutorials' fifth level — the one that teaches what this system will not claim — would have
 * nothing to run. `notes/42` gives the rule this follows: *"every rejection names its
 * replacement in the same paragraph."* Here the paragraph is the step.
 *
 * # ⭐ `null` is the position until something loads one
 *
 * The donor's `scriptExecutor.js` starts at `{ lat: 48.1351, lng: 11.5656 }` — Munich — so
 * every script "worked" anywhere on Earth. Here `state.position` is `null`, and a statement that reads it
 * before `load position from ledger` is **declined**, with a detail naming that missing line.
 * ⚠️ And loading can itself leave it `null`: the ledger answers an unobserved participant with
 * its uninformed prior, a placeholder at a 200 km sigma, and `rests_on_observation: false` is
 * the field that says so (`pages/api/feeds/[feed].js` makes the same check for the same
 * reason). A prior is not loaded as a position.
 *
 * # ⚠️ Units
 *
 * A number may carry one of the donor's nine units. Values are held in the base unit of their
 * dimension (m, Hz, K, Pa); adding or comparing across dimensions is an **error**, not a wide
 * result, and so is comparing a quantity with a bare number — `position.sigma < 50` is refused
 * and `position.sigma < 50 m` is not. `cell.js` checks units on every binary operation for the
 * same reason: a mismatch silently tolerated looks exactly like an answer.
 *
 * ⚠️ There is no unit for seconds or for metres per second, because the donor's `S` is the
 * coordinate constructor. Durations and speeds are therefore bare numbers, in seconds and
 * metres per second, and every step that reports one says so in words.
 *
 * # ⚠️ Pure
 *
 * No clock, no RNG, no I/O. `now` is accepted and handed to providers untouched; no verb reads
 * it. The only awaits in this file are on providers.
 */

import { STATUS, step, ask, describeRefusal } from "../executor.js";
import { trackFeatures, normalisedFeatures, regionsContaining, PACE_REFERENCE_MPS } from "../features.js";
import { distanceM } from "../../silk/geodesy.js";

// ---------------------------------------------------------------------------
// The declined verbs
// ---------------------------------------------------------------------------

/**
 * Why each declined verb is declined, and what stands in its place.
 *
 * ⚠️ Each entry is `{ summary, reason, instead, reference }` and all four are required. A
 * decline with no `instead` is the failure `pages/dashboard/terrain.js` records in the user's
 * own words: *"if you do not like some idea, then you should provide an alternative."*
 */
export const DECLINES = Object.freeze({
  resolve: {
    summary: "No position is resolved from an S(…) triple",
    reason:
      "A place cannot be recovered from three numbers computed from a track. The donor's demonstration that it could — the 0.22 m \"circular closure\" — stored each triple beside the GPS coordinate it was computed from and then looked the same triples up in that same table, so every point found itself. The residual was the distance between points whose triples happened to collide, not a positioning error; adding noise would have made it smaller.",
    instead:
      "`load position from ledger` reads the estimate the engine folded from recorded observations, with the sigma it actually has.",
    reference: "notes/22-sighthound-audit.md §3",
  },
  circular_closure: {
    summary: "The circular closure is not validated",
    reason:
      "This check cannot fail, so passing it would say nothing. In the donor the set of points queried and the table they are looked up in are the same points; the round trip returns its own input by construction. A test has to be able to come out otherwise before its result is evidence.",
    instead:
      "`accuracy check target = N m` compares the loaded estimate's own stated sigma with a target you choose, and it can fail.",
    reference: "notes/22-sighthound-audit.md §3; notes/24-moriarty-positioning-audit.md §5",
  },
  position_against_known: {
    summary: "There is no known position to validate against",
    reason:
      "No ground truth exists here, and none existed in the donor: it has no reference data and no tests. Every position source in this system is a noisy instrument that states its own error, and none of them is the reference the others are checked against.",
    instead:
      "Sources are combined by weight rather than checked against each other. `position show` reports the fold and its sigma; the Position page reports whether the cached estimate equals a refold of the log.",
    reference: "notes/22-sighthound-audit.md §4; notes/33-position-fusion.md §1.1",
  },
  constellation: {
    summary: "No satellites are created",
    reason:
      "Declaring a constellation does not put anything in orbit. The donor's \"virtual satellites\" are invented coordinates — nine hardcoded points in its web tool — and the position its runtime derives from them is an elevation-weighted average of the points beneath them, which is not a fix. Nothing transmits from them, so nothing can be received.",
    instead:
      "`satellites show` lists what is actually above your horizon now, propagated by the server from published orbital elements.",
    reference: "notes/22-sighthound-audit.md §1, §3",
  },
  triangulate: {
    summary: "No position is triangulated",
    reason:
      "A satellite fix is solved from pseudoranges — the measured travel time of a signal from each satellite — and this system has none. It works downstream of a receiver's own fix: there is no raw GNSS observable anywhere in it. Knowing which satellites are overhead tells you where they are, not where you are.",
    instead:
      "`load position from ledger` gives the folded estimate; `satellites show` gives what is overhead.",
    reference: "notes/22-sighthound-audit.md §1",
  },
  measure: {
    summary: "Nothing is measured",
    reason:
      "The modalities name molecular degrees of freedom, and no instrument in this system reads one. The donor produced these \"measurements\" from a formula rather than from a sensor; it has no signal-based atmospheric sensing, implemented or designed.",
    instead:
      "`atmosphere at here` reads the weather feed as asserted context; `entropy` computes the features of a loaded track.",
    reference: "notes/22-sighthound-audit.md §5",
  },
  atmosphere_elsewhere: {
    summary: "The weather feed is read only at your own position",
    reason:
      "An S(…) triple or a name is not a place. The feed is centred on the position folded from your observation log, because a grid drawn around a coordinate nobody observed looks exactly like one drawn around a measured position.",
    instead: "`atmosphere at here`, after a position has been observed.",
    reference: "web/src/pages/api/feeds/[feed].js",
  },
});

function decline(line, verb, key, extra = "", data = undefined) {
  const d = DECLINES[key];
  const detail = [d.reason, extra, `Instead: ${d.instead}`].filter(Boolean).join(" ");
  return step(line, verb, STATUS.DECLINED, d.summary, detail, { reference: d.reference, ...(data ?? {}) });
}

// ---------------------------------------------------------------------------
// Values and units
// ---------------------------------------------------------------------------

/** Each unit's dimension — named by its base unit — and the factor to that base. */
export const UNIT_TABLE = Object.freeze({
  mm: ["m", 0.001],
  cm: ["m", 0.01],
  m: ["m", 1],
  km: ["m", 1000],
  Hz: ["Hz", 1],
  THz: ["Hz", 1e12],
  K: ["K", 1],
  Pa: ["Pa", 1],
  hPa: ["Pa", 100],
});

const num = (v, unit = null) => ({ k: "num", v, unit });
const str = (v) => ({ k: "str", v });
const bool = (v) => ({ k: "bool", v });
const coord = (v, label = null) => ({ k: "coord", v, label });
const record = (kind, fields) => ({ k: "record", kind, fields });

/** A number for reading: six significant figures, and an exponent only at the extremes. */
export function formatNumber(v) {
  if (v === null || v === undefined) return "undefined";
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e9 || a < 1e-4)) return v.toExponential(3);
  return String(Number(v.toPrecision(6)));
}

export function formatValue(value) {
  if (!value) return "undefined";
  switch (value.k) {
    case "num":
      return value.unit ? `${formatNumber(value.v)} ${value.unit}` : formatNumber(value.v);
    case "str":
      return value.v;
    case "bool":
      return value.v ? "true" : "false";
    case "coord":
      return `S(${value.v.map(formatNumber).join(", ")})${value.label ? ` — ${value.label}` : ""}`;
    case "record":
      return `${value.kind} { ${Object.entries(value.fields)
        .map(([key, v]) => `${key}: ${formatValue(v)}`)
        .join(", ")} }`;
    default:
      return "undefined";
  }
}

/** The script is wrong at this line. Becomes a step with status `error`. */
class RuntimeError extends Error {}

/** Something this line reads has not been loaded. Becomes a step with status `declined`. */
class Missing extends Error {
  constructor(what, message) {
    super(message);
    this.what = what;
  }
}

/** The run reached its bound. Unwinds everything; becomes the final step. */
class Halt extends Error {}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

class Run {
  constructor({ state, providers, now, limits }) {
    this.state = state;
    this.providers = providers ?? {};
    this.now = now ?? null;
    this.limits = limits;
    this.steps = [];
    this.features = new Map();
  }

  push(s) {
    if (this.steps.length >= this.limits.maxSteps) throw new Halt();
    this.steps.push(s);
    return s;
  }

  // -- what a statement may read -------------------------------------------

  position() {
    if (this.state.position) return this.state.position;
    const asked = this.state.asked?.position;
    if (asked === "unobserved") {
      throw new Missing(
        "position",
        "The ledger was asked and holds no observed position — only its 200 km prior — so there is nothing to read here. Record a fix on the Position page, then run `load position from ledger` again."
      );
    }
    if (asked === "refused") {
      throw new Missing(
        "position",
        "A position was asked for and the source did not answer, so none is loaded. See the `load position from ledger` step above for the gate it named."
      );
    }
    throw new Missing(
      "position",
      "This line reads the position, and none has been loaded. Add `load position from ledger` above it. The sandbox has no default location: a coordinate it supplied itself would be a position nobody observed."
    );
  }

  track(name = null) {
    const key = name ?? this.state.currentTrack;
    if (!key) {
      throw new Missing(
        "track",
        "This line reads a track, and none has been loaded. Define one in the script with `track NAME { t: e, n … }`, or hand one in with `load track`."
      );
    }
    const found = this.state.tracks[key];
    if (!found) {
      const known = Object.keys(this.state.tracks);
      throw new Missing(
        "track",
        `No track named "${key}" has been loaded.${known.length ? ` Loaded: ${known.join(", ")}.` : ""}`
      );
    }
    return { name: key, ...found };
  }

  featuresOf(name = null) {
    const t = this.track(name);
    if (!this.features.has(t.name)) this.features.set(t.name, trackFeatures(t.points));
    const f = this.features.get(t.name);
    if (!f.ok) throw new Missing("track", `Track "${t.name}" cannot be measured: ${f.reason}.`);
    return { name: t.name, features: f };
  }

  lookup(name, node) {
    if (Object.prototype.hasOwnProperty.call(this.state.variables, name)) {
      return this.state.variables[name];
    }
    if (Object.prototype.hasOwnProperty.call(this.state.voided, name)) {
      throw new Missing(
        "name",
        `"${name}" was never produced: the statement on line ${this.state.voided[name]} that would have stored it was declined.`
      );
    }
    throw new RuntimeError(`"${name}" is not defined (line ${node.line}, column ${node.column}).`);
  }

  bind(name, value) {
    this.state.variables[name] = value;
    delete this.state.voided[name];
  }

  // -- expressions ---------------------------------------------------------

  evaluate(node) {
    switch (node.type) {
      case "NumberLiteral": {
        if (!node.unit) return num(node.value);
        const [base, factor] = UNIT_TABLE[node.unit];
        return num(node.value * factor, base);
      }
      case "StringLiteral":
        return str(node.value);
      case "SCoord":
        return this.scoord(node);
      case "VariableRef":
        return this.lookup(node.name, node);
      case "MemberRef":
        return this.member(node);
      case "UnaryOp":
        return this.unary(node);
      case "BinaryOp":
        return this.binary(node);
      case "CallExpr":
        return this.call(node);
      default:
        throw new RuntimeError(`This expression cannot be evaluated (${node.type}).`);
    }
  }

  scoord(node) {
    const parts = [node.sk, node.st, node.se].map((e) => this.plain(this.evaluate(e), "an S(…) component"));
    for (const p of parts) {
      if (!(p >= 0 && p <= 1)) {
        throw new RuntimeError(`S(…) components are fractions between 0 and 1; ${formatNumber(p)} is not.`);
      }
    }
    return coord(parts);
  }

  /** A bare finite number, or an error naming what needed one. */
  plain(value, what) {
    if (value?.k !== "num" || value.unit || !Number.isFinite(value.v)) {
      throw new RuntimeError(`${what} must be a plain number, not ${formatValue(value)}.`);
    }
    return value.v;
  }

  member(node) {
    const { object, field } = node;

    if (object === "position") {
      const p = this.position();
      switch (field) {
        case "latitude":
          return num(p.latitude);
        case "longitude":
          return num(p.longitude);
        case "sigma":
          return num(p.sigma_m, "m");
        case "observations":
          return num(p.observation_count);
        case "source":
          return str(p.strongest_source ?? "unknown");
        default:
          throw new RuntimeError(`position has no field "${field}". It has: latitude, longitude, sigma, observations, source.`);
      }
    }

    if (object === "track") {
      const { name, features: f } = this.featuresOf();
      const defined = (v, label) => {
        if (v === null || v === undefined) {
          throw new Missing("undefined", `Track "${name}" has no defined ${label}: it never moved, or never turned between two moving segments.`);
        }
        return v;
      };
      switch (field) {
        case "count":
          return num(f.count);
        case "duration":
          return num(f.duration_s);
        case "length":
          return num(f.length_m, "m");
        case "mean_speed":
          return num(defined(f.mean_speed_mps, "mean speed"));
        case "speed_cv":
          return num(defined(f.speed_cv, "speed variation"));
        case "mean_turn":
          return num(defined(f.mean_turn_deg, "mean turn"));
        default:
          throw new RuntimeError(`track has no field "${field}". It has: count, duration, length, mean_speed, speed_cv, mean_turn.`);
      }
    }

    const value = this.lookup(object, node);
    if (value.k === "coord") {
      const index = { sk: 0, st: 1, se: 2, variability: 0, pace: 1, turning: 2 }[field];
      if (index === undefined) {
        throw new RuntimeError(`A coordinate has the fields sk, st, se (also read as variability, pace, turning), not "${field}".`);
      }
      if (value.v[index] === null) {
        throw new Missing("undefined", `"${object}.${field}" is not defined: the track it was computed from has no such feature.`);
      }
      return num(value.v[index]);
    }
    if (value.k === "record") {
      if (!Object.prototype.hasOwnProperty.call(value.fields, field)) {
        throw new RuntimeError(`"${object}" has no field "${field}". It has: ${Object.keys(value.fields).join(", ")}.`);
      }
      const inner = value.fields[field];
      if (inner === null) throw new Missing("undefined", `"${object}.${field}" was not reported by the source.`);
      return inner;
    }
    throw new RuntimeError(`"${object}" is ${formatValue(value)}, which has no fields.`);
  }

  unary(node) {
    const v = this.evaluate(node.operand);
    if (node.operator === "!") {
      if (v.k !== "bool") throw new RuntimeError(`"!" applies to a comparison, not to ${formatValue(v)}.`);
      return bool(!v.v);
    }
    if (v.k !== "num") throw new RuntimeError(`"-" applies to a number, not to ${formatValue(v)}.`);
    return num(-v.v, v.unit);
  }

  binary(node) {
    const op = node.operator;

    // ⚠️ Evaluated left to right with no short-circuit: both sides are always read, so a
    // statement that mentions an unloaded position declines whichever way the left side fell.
    const a = this.evaluate(node.left);
    const b = this.evaluate(node.right);

    if (op === "&&" || op === "||") {
      if (a.k !== "bool" || b.k !== "bool") {
        throw new RuntimeError(`"${op}" joins two comparisons, not ${formatValue(a)} and ${formatValue(b)}.`);
      }
      return bool(op === "&&" ? a.v && b.v : a.v || b.v);
    }

    if (op === "+" && (a.k === "str" || b.k === "str")) {
      return str(formatValue(a) + formatValue(b));
    }

    if (op === "==" || op === "!=") {
      if (a.k !== b.k || !["num", "str", "bool"].includes(a.k)) {
        throw new RuntimeError(`${formatValue(a)} and ${formatValue(b)} are different kinds of value and cannot be compared.`);
      }
      if (a.k === "num") this.sameDimension(a, b, "compare");
      return bool(op === "==" ? a.v === b.v : a.v !== b.v);
    }

    if (a.k !== "num" || b.k !== "num") {
      throw new RuntimeError(`"${op}" needs two numbers, not ${formatValue(a)} and ${formatValue(b)}.`);
    }

    switch (op) {
      case "<":
      case ">":
      case "<=":
      case ">=":
        this.sameDimension(a, b, "compare");
        return bool(op === "<" ? a.v < b.v : op === ">" ? a.v > b.v : op === "<=" ? a.v <= b.v : a.v >= b.v);
      case "+":
      case "-":
        this.sameDimension(a, b, op === "+" ? "add" : "subtract");
        return num(op === "+" ? a.v + b.v : a.v - b.v, a.unit);
      case "*":
        if (a.unit && b.unit) {
          throw new RuntimeError(`${a.unit} times ${b.unit} is not a unit this language has.`);
        }
        return num(a.v * b.v, a.unit ?? b.unit);
      case "/":
      case "%": {
        if (b.v === 0) throw new RuntimeError("Division by zero.");
        if (op === "%") {
          this.sameDimension(a, b, "take the remainder of");
          return num(a.v % b.v, a.unit);
        }
        if (a.unit && b.unit) {
          this.sameDimension(a, b, "divide");
          return num(a.v / b.v);
        }
        if (b.unit) throw new RuntimeError(`A plain number divided by ${b.unit} is not a unit this language has.`);
        return num(a.v / b.v, a.unit);
      }
      default:
        throw new RuntimeError(`Unknown operator "${op}".`);
    }
  }

  /**
   * ⚠️ A quantity against a bare number is refused as firmly as metres against hertz. `sigma <
   * 50` reads naturally and means nothing until someone says fifty *what*; the hint says how to
   * write it.
   */
  sameDimension(a, b, verb) {
    if (a.unit === b.unit) return;
    if (!a.unit || !b.unit) {
      const withUnit = a.unit ? a : b;
      throw new RuntimeError(
        `Cannot ${verb} ${formatValue(a)} and ${formatValue(b)}: one has a unit and the other does not. Write the bare number with a unit, such as ${formatNumber((a.unit ? b : a).v)} ${withUnit.unit}.`
      );
    }
    throw new RuntimeError(`Cannot ${verb} ${a.unit} and ${b.unit}.`);
  }

  call(node) {
    const args = node.arguments.map((a) => this.evaluate(a));
    const need = (n) => {
      if (args.length !== n) {
        throw new RuntimeError(`${node.function}() takes ${n} argument${n === 1 ? "" : "s"}, not ${args.length}.`);
      }
    };
    const number = (v) => {
      if (v.k !== "num") throw new RuntimeError(`${node.function}() takes numbers, not ${formatValue(v)}.`);
      return v;
    };

    switch (node.function) {
      case "abs":
      case "floor":
      case "ceil":
      case "round": {
        need(1);
        const v = number(args[0]);
        return num(Math[node.function](v.v), v.unit);
      }
      case "sqrt": {
        need(1);
        const v = this.plain(args[0], "sqrt()'s argument");
        if (v < 0) throw new RuntimeError("sqrt() of a negative number.");
        return num(Math.sqrt(v));
      }
      case "min":
      case "max": {
        if (args.length < 1) throw new RuntimeError(`${node.function}() needs at least one argument.`);
        const first = number(args[0]);
        let best = first.v;
        for (const other of args.slice(1)) {
          this.sameDimension(first, number(other), "compare");
          best = Math[node.function](best, other.v);
        }
        return num(best, first.unit);
      }
      case "modulo": {
        need(2);
        const a = this.plain(args[0], "modulo()'s first argument");
        const b = this.plain(args[1], "modulo()'s second argument");
        if (b === 0) throw new RuntimeError("Division by zero.");
        return num(a % b);
      }
      case "speed": {
        need(1);
        const i = this.plain(args[0], "speed()'s index");
        const { name, features: f } = this.featuresOf();
        const seg = f.segments.find((s) => s.index === i);
        if (!seg) {
          throw new RuntimeError(`Track "${name}" has no segment ${formatNumber(i)}; its segments are numbered 0 to ${f.count - 2}.`);
        }
        return num(seg.speed);
      }
      case "time": {
        need(1);
        const i = this.plain(args[0], "time()'s index");
        const { name, features: f } = this.featuresOf();
        if (!Number.isInteger(i) || i < 0 || i >= f.local.length) {
          throw new RuntimeError(`Track "${name}" has no point ${formatNumber(i)}; its points are numbered 0 to ${f.local.length - 1}.`);
        }
        return num(f.local[i].t);
      }
      case "turn": {
        need(1);
        const i = this.plain(args[0], "turn()'s index");
        const { name, features: f } = this.featuresOf();
        if (!Number.isInteger(i) || i < 1 || i > f.count - 2) {
          throw new RuntimeError(`Track "${name}" has no turn at point ${formatNumber(i)}; a turn needs a point either side, so they are numbered 1 to ${f.count - 2}.`);
        }
        const found = f.turns.find((t) => t.index === i);
        if (!found) {
          throw new Missing("undefined", `Track "${name}" has no turn at point ${i}: one of the two segments meeting there has no length, so it has no direction.`);
        }
        return num(found.turn);
      }
      default:
        throw new RuntimeError(
          `There is no function "${node.function}". Available: abs, floor, ceil, round, sqrt, min, max, modulo, and — over the loaded track — speed(i), time(i), turn(i).`
        );
    }
  }

  // -- statements ----------------------------------------------------------

  async block(statements) {
    for (const stmt of statements) await this.statement(stmt);
  }

  /**
   * Run one statement, turning the two internal signals into steps.
   *
   * ⚠️ A `Missing` is a **decline**, not an error. The script is well-formed and asks a fair
   * question; the answer is that something it depends on was never loaded, and the detail says
   * which line would load it.
   */
  async statement(stmt) {
    const verb = VERB[stmt.type]?.(stmt) ?? stmt.type;
    try {
      await this.dispatch(stmt, verb);
    } catch (e) {
      if (e instanceof Halt) throw e;
      // A block header that could not be evaluated runs none of its body, and says so: a
      // reader must not have to infer from missing steps that a branch was skipped.
      const skipped =
        stmt.type === "IfStmt" ? " Neither branch was run." : stmt.type === "ForLoopStmt" ? " The loop was not run." : "";
      if (e instanceof Missing) {
        this.void(stmt);
        this.push(
          step(stmt.line, verb, STATUS.DECLINED, MISSING_SUMMARY[e.what] ?? "This line could not be run", e.message + skipped)
        );
        return;
      }
      if (e instanceof RuntimeError) {
        this.void(stmt);
        this.push(step(stmt.line, verb, STATUS.ERROR, "This line is wrong", e.message + skipped));
        return;
      }
      throw e;
    }
  }

  /** Record the names a statement would have bound, so a later read of one can say why not. */
  void(stmt) {
    const names = [stmt.storeAs, stmt.intoVar, stmt.type === "AssignmentStmt" ? stmt.target : null, stmt.type === "CoordinateDecl" || stmt.type === "ConstDecl" ? stmt.name : null];
    for (const name of names) {
      if (name && !Object.prototype.hasOwnProperty.call(this.state.variables, name)) {
        this.state.voided[name] = stmt.line;
      }
    }
  }

  async dispatch(stmt, verb) {
    switch (stmt.type) {
      case "CoordinateDecl": {
        const value = this.scoord(stmt.value);
        this.declare(stmt.name, value);
        this.push(
          step(stmt.line, verb, STATUS.OK, `${stmt.name} = ${formatValue(value)}`, "A named triple of fractions. It is three numbers; nothing here reads it as the state of anything.")
        );
        return;
      }
      case "ConstDecl": {
        const value = this.evaluate(stmt.value);
        const kind = { number: "num", string: "str", coord: "coord", measurement: "record" }[stmt.valueType];
        if (value.k !== kind) {
          throw new RuntimeError(`${stmt.name} is declared a ${stmt.valueType}, and ${formatValue(value)} is not one.`);
        }
        this.declare(stmt.name, value);
        this.state.constants[stmt.name] = true;
        this.push(step(stmt.line, verb, STATUS.OK, `${stmt.name} = ${formatValue(value)}`, "A constant: a later assignment to this name is an error."));
        return;
      }
      case "PartitionDecl": {
        this.state.partitions[stmt.name] = {
          regions: stmt.regions.map((r) => ({ name: r.name, bounds: r.bounds })),
        };
        this.push(
          step(
            stmt.line,
            verb,
            STATUS.OK,
            `Partition ${stmt.name}: ${stmt.regions.length} region${stmt.regions.length === 1 ? "" : "s"}`,
            `Regions of the feature cube, each three intervals over (variability, pace, turning): ${stmt.regions
              .map((r) => `${r.name} = ${r.bounds.map(([lo, hi]) => `${formatNumber(lo)}:${formatNumber(hi)}`).join(", ")}`)
              .join("; ")}. ⚠️ The boundaries are yours — authored in this script, not measured — and \`entropy\` will report every region a track falls in, which may be several or none.`
          )
        );
        return;
      }
      case "OrbitDecl": {
        let asked = "";
        try {
          asked = ` (${formatValue(this.evaluate(stmt.count))} at altitude ${formatValue(this.evaluate(stmt.altitude))})`;
        } catch {
          asked = "";
        }
        this.push(decline(stmt.line, verb, "constellation", `"${stmt.name}"${asked} was not created.`));
        return;
      }
      case "SatellitesStmt":
        return this.satellites(stmt, verb);
      case "TrackDecl":
        return this.trackDecl(stmt, verb);
      case "TrackShowStmt":
        return this.trackShow(stmt, verb);
      case "LoadTrackStmt":
        return this.loadTrack(stmt, verb);
      case "LoadPositionStmt":
        return this.loadPosition(stmt, verb);
      case "MeasurementStmt":
        if (stmt.subtype === "measure") {
          this.void(stmt);
          this.push(decline(stmt.line, verb, "measure", stmt.modality ? `Asked for: ${stmt.modality}.` : ""));
          return;
        }
        if (stmt.subtype === "atmosphere") return this.atmosphere(stmt, verb);
        return this.entropy(stmt, verb);
      case "PositionStmt":
        return this.positionStmt(stmt, verb);
      case "ValidationStmt":
        this.push(
          decline(
            stmt.line,
            verb,
            stmt.validationType,
            stmt.validationType === "circular_closure"
              ? `Asked for: rmse < ${formatNumber(stmt.threshold)}${stmt.thresholdUnit ? ` ${stmt.thresholdUnit}` : ""}.`
              : ""
          )
        );
        return;
      case "EmitStmt": {
        if (stmt.emitType === "log") {
          this.push(step(stmt.line, verb, STATUS.OK, stmt.message));
          return;
        }
        if (stmt.emitType === "emit") {
          const value = this.lookup(stmt.identifier, stmt);
          this.push(step(stmt.line, verb, STATUS.OK, `${stmt.identifier} = ${formatValue(value)}`));
          return;
        }
        this.push(step(stmt.line, verb, STATUS.OK, formatValue(this.evaluate(stmt.value))));
        return;
      }
      case "AssignmentStmt": {
        if (this.state.constants[stmt.target]) {
          throw new RuntimeError(`"${stmt.target}" is a constant and cannot be assigned to.`);
        }
        const value = this.evaluate(stmt.value);
        this.bind(stmt.target, value);
        this.push(step(stmt.line, verb, STATUS.OK, `${stmt.target} = ${formatValue(value)}`));
        return;
      }
      case "IfStmt": {
        const condition = this.evaluate(stmt.condition);
        if (condition.k !== "bool") {
          throw new RuntimeError(`An "if" needs a comparison, not ${formatValue(condition)}.`);
        }
        const branch = condition.v ? stmt.thenBranch : stmt.elseBranch;
        this.push(
          step(
            stmt.line,
            verb,
            STATUS.OK,
            condition.v ? "Condition holds" : stmt.elseBranch ? "Condition does not hold: running the else branch" : "Condition does not hold: nothing to run"
          )
        );
        if (branch) await this.block(branch);
        return;
      }
      case "ForLoopStmt":
        return this.forLoop(stmt, verb);
      default:
        throw new RuntimeError(`This statement cannot be run (${stmt.type}).`);
    }
  }

  /**
   * ⚠️ Re-declaring a constant to the **same** value is allowed, and only that. State is
   * cumulative across runs, so running a script twice meets its own `const` lines again; an
   * error there would make every script with a constant fail on its second run for having
   * done nothing wrong. A *different* value is still refused — that is the case a constant
   * exists to catch.
   */
  declare(name, value) {
    if (this.state.constants[name]) {
      const same = JSON.stringify(this.state.variables[name]) === JSON.stringify(value);
      if (!same) {
        throw new RuntimeError(
          `"${name}" is already a constant, ${formatValue(this.state.variables[name])}, and cannot be given a different value.`
        );
      }
    }
    this.bind(name, value);
  }

  /**
   * ⚠️ A loop that would exceed its bound is declined **before its first iteration**, not cut
   * off part-way. A loop stopped at iteration 1000 of 5000 has produced a fifth of an answer
   * that looks like a whole one; a loop not started has produced nothing to misread.
   */
  async forLoop(stmt, verb) {
    const start = this.plain(this.evaluate(stmt.start), "A loop's start");
    const end = this.plain(this.evaluate(stmt.end), "A loop's end");
    const by = stmt.step ? this.plain(this.evaluate(stmt.step), "A loop's step") : 1;
    if (by === 0) throw new RuntimeError("A loop's step cannot be zero.");
    if (this.state.constants[stmt.variable]) {
      throw new RuntimeError(`"${stmt.variable}" is a constant and cannot be a loop variable.`);
    }

    // Inclusive of `end`, counting up or down by the sign of the step.
    const span = (end - start) / by;
    const count = span < 0 ? 0 : Math.floor(span + 1e-9) + 1;

    if (count > this.limits.maxIterations) {
      this.push(
        step(
          stmt.line,
          verb,
          STATUS.DECLINED,
          "This loop was not run",
          `It would make ${count} iterations and a run is bounded at ${this.limits.maxIterations} per loop. It was not started, rather than started and cut off, so nothing below is a partial result. Narrow the range or raise the step.`
        )
      );
      return;
    }

    const header = this.push(
      step(stmt.line, verb, STATUS.OK, `${stmt.variable} from ${formatNumber(start)} to ${formatNumber(end)}${by === 1 ? "" : ` by ${formatNumber(by)}`}: ${count} iteration${count === 1 ? "" : "s"}`)
    );
    for (let k = 0; k < count; k += 1) {
      this.bind(stmt.variable, num(start + k * by));
      await this.block(stmt.body);
    }
    if (count === 0) header.detail = "The range is empty in the direction of the step, so the body did not run.";
  }

  // -- tracks --------------------------------------------------------------

  storeTrack(name, points, origin) {
    this.state.tracks[name] = { points, origin };
    this.state.currentTrack = name;
    this.features.delete(name);
  }

  /**
   * What a page needs to draw a track: its points, and its speed against time.
   *
   * ⚠️ Attached by the verbs that are *about looking* — `track show` carries both, `load
   * track` the shape, `entropy` the speeds it summarised. Declaring a track carries neither:
   * a script that types in three tracks and compares them should not draw each one twice.
   */
  trackShape(name, f) {
    return { track: { name, points: f.local.map((p) => ({ t: p.t, e: p.e, n: p.n })) } };
  }

  speedSeries(f) {
    return {
      series: {
        label: "speed (m/s) against time (s)",
        points: f.segments.map((s) => ({ x: (s.t0 + s.t1) / 2 - f.local[0].t, y: s.speed })),
      },
    };
  }

  trackDecl(stmt, verb) {
    if (stmt.rows.length < 2) {
      throw new RuntimeError(`Track "${stmt.name}" has ${stmt.rows.length} point${stmt.rows.length === 1 ? "" : "s"}; a track needs at least two.`);
    }
    const points =
      stmt.frame === "degrees"
        ? stmt.rows.map((r) => ({ t: r.t, lat: r.a, lon: r.b }))
        : stmt.rows.map((r) => ({ t: r.t, e: r.a, n: r.b }));
    const f = trackFeatures(points);
    if (!f.ok) throw new RuntimeError(`Track "${stmt.name}": ${f.reason}.`);
    this.storeTrack(stmt.name, points, "typed into this script");
    this.features.set(stmt.name, f);
    this.push(
      step(
        stmt.line,
        verb,
        STATUS.OK,
        `Track ${stmt.name}: ${f.count} points over ${formatNumber(f.duration_s)} s, ${formatNumber(f.length_m)} m`,
        `Typed into this script, in ${stmt.frame === "degrees" ? "degrees of latitude and longitude" : "metres east and north"}. It is whatever the script says it is — an example, not a recording. \`track show\` draws it.${f.skipped ? ` ⚠️ ${f.skipped} pair${f.skipped === 1 ? "" : "s"} of points had timestamps that did not increase and were left out.` : ""}`
      )
    );
  }

  trackShow(stmt, verb) {
    const { name, features: f } = this.featuresOf(stmt.name);
    const t = this.track(name);
    this.push(
      step(
        stmt.line,
        verb,
        STATUS.OK,
        `Track ${name}: ${f.count} points over ${formatNumber(f.duration_s)} s, ${formatNumber(f.length_m)} m`,
        `Source: ${t.origin}. Drawn in metres east and north of its own first point.`,
        { ...this.trackShape(name, f), ...this.speedSeries(f) }
      )
    );
  }

  async loadTrack(stmt, verb) {
    const reply = await ask(this.providers, "track", { name: stmt.name, source: stmt.source }, { now: this.now });
    if (!reply.ok) {
      this.push(
        step(
          stmt.line,
          verb,
          STATUS.UNKNOWN,
          "No track was handed to the sandbox",
          `${describeRefusal(reply)} A track can instead be typed into the script: \`track NAME { t: e, n … }\`.`.trim()
        )
      );
      return;
    }
    const points = reply.data?.points;
    const f = trackFeatures(points);
    if (!f.ok) {
      this.push(
        step(stmt.line, verb, STATUS.UNKNOWN, "The track that was handed in cannot be used", `${f.reason}. Nothing was loaded.`)
      );
      return;
    }
    const name = stmt.name ?? "loaded";
    const label = typeof reply.data.label === "string" && reply.data.label ? reply.data.label : "the page";
    this.storeTrack(name, points, `handed in by ${label}`);
    this.features.set(name, f);
    this.push(
      step(
        stmt.line,
        verb,
        STATUS.OK,
        `Track ${name}: ${f.count} points over ${formatNumber(f.duration_s)} s, ${formatNumber(f.length_m)} m`,
        `Handed in by ${label}. ⚠️ A track is supplied by whoever recorded it; the sandbox reads its shape and does not vouch that the journey took place.`,
        this.trackShape(name, f)
      )
    );
  }

  // -- probes --------------------------------------------------------------

  async loadPosition(stmt, verb) {
    const reply = await ask(this.providers, "position", {}, { now: this.now });
    if (!reply.ok) {
      this.state.asked.position = "refused";
      this.push(
        step(stmt.line, verb, STATUS.UNKNOWN, "The position could not be asked for", `${describeRefusal(reply)} No position is loaded.`.trim())
      );
      return;
    }

    const e = reply.data?.estimate;
    const at = e?.at;
    const observed =
      e?.rests_on_observation === true &&
      Number.isFinite(at?.latitude) &&
      Number.isFinite(at?.longitude) &&
      Number.isFinite(e?.sigma_m);

    if (!observed) {
      this.state.position = null;
      this.state.asked.position = "unobserved";
      const sigma = Number.isFinite(e?.sigma_m) ? `${formatNumber(e.sigma_m / 1000)} km` : "200 km";
      this.push(
        step(
          stmt.line,
          verb,
          STATUS.UNKNOWN,
          `Position not known (${sigma} prior)`,
          `The ledger answered with its uninformed prior: a placeholder coordinate at a ${sigma} sigma, which is the encoding of "nobody has observed where you are". It is not loaded as a position, and every line below that reads one will decline. Record a fix on the Position page and run this again.`
        )
      );
      return;
    }

    this.state.position = {
      latitude: at.latitude,
      longitude: at.longitude,
      sigma_m: e.sigma_m,
      observation_count: e.observation_count ?? null,
      strongest_source: e.strongest_source ?? null,
    };
    this.state.asked.position = "observed";
    this.push(
      step(
        stmt.line,
        verb,
        STATUS.OK,
        `Position loaded: ${at.latitude.toFixed(5)}, ${at.longitude.toFixed(5)} ± ${formatNumber(e.sigma_m)} m`,
        `The engine's fold of ${e.observation_count ?? "its"} recorded observation${e.observation_count === 1 ? "" : "s"}${e.strongest_source ? `, strongest source ${e.strongest_source}` : ""}. The sandbox read this from the ledger; it computed none of it.`,
        { position: { ...this.state.position } }
      )
    );
  }

  /** Ask what is overhead. Shared by `satellites show` and by `triangulate`'s report. */
  async overhead() {
    const reply = await ask(this.providers, "satellites", {}, { now: this.now });
    if (!reply.ok) {
      this.state.asked.satellites = "refused";
      return { ok: false, refusal: reply };
    }
    const detail = reply.data?.detail;
    if (!detail || !Array.isArray(detail.passes)) {
      this.state.asked.satellites = "unobserved";
      return { ok: false, unobserved: true };
    }
    const passes = detail.passes
      .filter((p) => Number.isFinite(p?.elevation_deg))
      .sort((a, b) => b.elevation_deg - a.elevation_deg);
    this.state.asked.satellites = "observed";
    this.state.overhead = {
      passes,
      min_elevation_deg: detail.min_elevation_deg ?? null,
      at_julian: detail.at_julian ?? null,
    };
    return { ok: true, overhead: this.state.overhead };
  }

  async satellites(stmt, verb) {
    const result = await this.overhead();
    if (!result.ok) {
      this.push(
        result.unobserved
          ? step(
              stmt.line,
              verb,
              STATUS.UNKNOWN,
              "Nothing to propagate against",
              "The server holds orbital elements and will not centre a sky on a position nobody observed: it would report satellites over one country to a reader in another. Record a fix on the Position page and run this again."
            )
          : step(stmt.line, verb, STATUS.UNKNOWN, "What is overhead could not be asked for", describeRefusal(result.refusal))
      );
      return;
    }
    const { passes, min_elevation_deg: mask } = result.overhead;
    const top = passes
      .slice(0, 5)
      .map(
        (p) =>
          `#${p.catalog_number} at ${formatNumber(Number(p.elevation_deg.toFixed(1)))}° elevation, azimuth ${formatNumber(Number((p.azimuth_deg ?? NaN).toFixed(0)))}°, ${formatNumber(Number((p.range_km ?? NaN).toFixed(0)))} km`
      )
      .join("; ");
    this.push(
      step(
        stmt.line,
        verb,
        STATUS.OK,
        `${passes.length} satellite${passes.length === 1 ? "" : "s"} above ${mask ?? "the mask"}° now`,
        `Propagated by the server from published two-line elements, around your folded position.${top ? ` Highest: ${top}.` : ""} ⚠️ This is where they are. A satellite overhead is a window in which a sensor could see you, not an observation of where you are.`,
        { passes, min_elevation_deg: mask }
      )
    );
  }

  async atmosphere(stmt, verb) {
    if (stmt.location !== null && stmt.location !== "here") {
      this.void(stmt);
      this.push(decline(stmt.line, verb, "atmosphere_elsewhere"));
      return;
    }
    const reply = await ask(this.providers, "weather", {}, { now: this.now });
    if (!reply.ok) {
      this.state.asked.weather = "refused";
      this.void(stmt);
      this.push(step(stmt.line, verb, STATUS.UNKNOWN, "The weather feed could not be read", describeRefusal(reply)));
      return;
    }

    const cells = reply.data?.cells ?? reply.data?.declaration?.readings ?? [];
    const centre = reply.data?.declaration?.centre ?? reply.data?.requested ?? null;
    if (!Array.isArray(cells) || !cells.length) {
      this.state.asked.weather = "refused";
      this.void(stmt);
      this.push(step(stmt.line, verb, STATUS.UNKNOWN, "The weather feed returned no cells", "Nothing is known to be wrong with the forecast; nothing came back to read."));
      return;
    }

    // The provider's own cell nearest the centre. No value is interpolated between cells.
    let nearest = cells[0];
    if (centre && Number.isFinite(centre.latitude) && Number.isFinite(centre.longitude)) {
      let best = Infinity;
      for (const c of cells) {
        const d = distanceM(centre, c);
        if (d < best) {
          best = d;
          nearest = c;
        }
      }
    }

    const field = (v) => (Number.isFinite(v) ? num(v) : null);
    const reading = record("weather", {
      temperature_c: field(nearest.temperature_c),
      humidity_pct: field(nearest.humidity_pct),
      precipitation_mm: field(nearest.precipitation_mm),
      wind_ms: field(nearest.wind_ms),
      cells: num(cells.length),
    });
    this.state.asked.weather = "observed";
    this.state.weather = reading;
    for (const name of [stmt.storeAs, stmt.intoVar]) if (name) this.declare(name, reading);

    const say = (v, unit) => (Number.isFinite(v) ? `${formatNumber(v)} ${unit}` : `no ${unit} reported`);
    const unused = [
      stmt.modality ? `the word "${stmt.modality}" names a molecular mode nothing here measures` : "",
      stmt.param !== null ? `the argument (${formatNumber(stmt.param)}) has no meaning here` : "",
    ].filter(Boolean);
    this.push(
      step(
        stmt.line,
        verb,
        STATUS.OK,
        `Weather in your cell: ${say(nearest.temperature_c, "°C")}, ${say(nearest.humidity_pct, "% humidity")}, ${say(nearest.precipitation_mm, "mm")}, wind ${say(nearest.wind_ms, "m/s")}`,
        `Asserted by the forecast provider on its own grid — context, not evidence, and not a measurement of your field. ${cells.length} cell${cells.length === 1 ? "" : "s"} came back; this is the one nearest your folded position, and nothing is interpolated between cells.${unused.length ? ` Not used: ${unused.join("; ")}.` : ""}`,
        { weather: { ...nearest }, cells: cells.length, source: "asserted" }
      )
    );
  }

  // -- features ------------------------------------------------------------

  /**
   * `entropy`: the donor's S-entropy, computed as what it is.
   *
   * ⚠️ The name is the donor's and is kept so its scripts parse. The step never uses it for
   * the result: what comes back is called trajectory features, in a sentence that says they
   * carry no atmospheric meaning, because that is the whole finding of `notes/22` §5.
   */
  entropy(stmt, verb) {
    const { name, features: f } = this.featuresOf(stmt.trackName);
    const norm = normalisedFeatures(f);
    const triple = [norm.variability, norm.pace, norm.turning];
    const value = coord(triple, norm.label);
    for (const target of [stmt.storeAs, stmt.intoVar]) if (target) this.declare(target, value);

    const regions = {};
    for (const [pname, partition] of Object.entries(this.state.partitions)) {
      regions[pname] = regionsContaining(partition, triple);
    }

    const say = (v, digits, unit) => (v === null ? "not defined" : `${formatNumber(Number(v.toFixed(digits)))}${unit}`);
    const regionText = Object.entries(regions)
      .map(([pname, names]) =>
        names.length === 1
          ? `In partition ${pname} it falls in ${names[0]}.`
          : names.length
            ? `In partition ${pname} it falls in ${names.join(" and ")} — the regions overlap there, so the partition does not resolve it.`
            : `In partition ${pname} it falls in no declared region.`
      )
      .join(" ");
    const unused = [
      stmt.modality ? `the word "${stmt.modality}" names a molecular mode and selects nothing` : "",
      stmt.location !== null ? "`at` was ignored — these are features of a track, not of a place" : "",
    ].filter(Boolean);

    this.push(
      step(
        stmt.line,
        verb,
        STATUS.OK,
        `Trajectory features of ${name}: speed variation ${say(f.speed_cv, 3, "")}, mean speed ${say(f.mean_speed_mps, 2, " m/s")}, mean turn ${say(f.mean_turn_deg, 1, "°")}`,
        [
          `These are ${f.meaning}.`,
          `As ${norm.label}: ${formatValue(coord(triple))} over (variability, pace, turning). Variability is cv / (1 + cv) and turning is the mean turn over 180° — both bounded by construction. ⚠️ Pace is mean speed over an authored reference of ${formatNumber(Number((PACE_REFERENCE_MPS * 3.6).toFixed(0)))} km/h${norm.clipped ? ", and this track exceeds it, so pace is clipped at 1" : ""}.`,
          regionText,
          unused.length ? `Not used: ${unused.join("; ")}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
        {
          features: {
            speed_cv: f.speed_cv,
            mean_speed_mps: f.mean_speed_mps,
            mean_turn_deg: f.mean_turn_deg,
            length_m: f.length_m,
            duration_s: f.duration_s,
          },
          normalised: norm,
          regions,
          ...this.speedSeries(f),
        }
      )
    );
  }

  // -- position ------------------------------------------------------------

  async positionStmt(stmt, verb) {
    switch (stmt.action) {
      case "resolve":
        this.push(decline(stmt.line, verb, "resolve"));
        return;

      case "triangulate": {
        let wanted = "";
        try {
          wanted = formatValue(this.evaluate(stmt.satelliteCount));
        } catch {
          wanted = "";
        }
        const sky = await this.overhead();
        const extra = sky.ok
          ? `For what it is worth: ${sky.overhead.passes.length} satellite${sky.overhead.passes.length === 1 ? " is" : "s are"} really above ${sky.overhead.min_elevation_deg ?? "the mask"}° now${wanted ? `, and you asked for ${wanted}` : ""} — the count changes nothing, because none of them is being received.`
          : "What is overhead could not be asked for either, which changes nothing here.";
        this.push(decline(stmt.line, verb, "triangulate", extra, sky.ok ? { passes: sky.overhead.passes } : undefined));
        return;
      }

      case "show": {
        const p = this.position();
        this.push(
          step(
            stmt.line,
            verb,
            STATUS.OK,
            `Position: ${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)} ± ${formatNumber(p.sigma_m)} m`,
            `One sigma, from ${p.observation_count ?? "the"} recorded observation${p.observation_count === 1 ? "" : "s"}${p.strongest_source ? `; strongest source ${p.strongest_source}` : ""}.`,
            { position: { ...p } }
          )
        );
        return;
      }

      default: {
        // accuracy_check
        if (!stmt.unit) {
          throw new RuntimeError(`A target needs a unit of length: accuracy check target = ${formatNumber(stmt.targetAccuracy)} m.`);
        }
        const [dimension, factor] = UNIT_TABLE[stmt.unit];
        if (dimension !== "m") {
          throw new RuntimeError(`A position's accuracy is a length; ${stmt.unit} is not one.`);
        }
        if (!(stmt.targetAccuracy > 0)) {
          throw new RuntimeError("A target must be greater than zero: no position is known exactly.");
        }
        const target = stmt.targetAccuracy * factor;

        // ⚠️ `unknown`, not `declined` and not a failed check. With no position there is no
        // sigma to compare, and "fail" would say the estimate is worse than the target when
        // the truth is that there is no estimate.
        if (!this.state.position) {
          let why;
          try {
            this.position();
          } catch (e) {
            why = e.message;
          }
          this.push(step(stmt.line, verb, STATUS.UNKNOWN, `Cannot say whether the position is within ${formatNumber(target)} m`, why));
          return;
        }

        const sigma = this.state.position.sigma_m;
        const passed = sigma <= target;
        this.push(
          step(
            stmt.line,
            verb,
            STATUS.OK,
            passed
              ? `Within target: sigma ${formatNumber(sigma)} m ≤ ${formatNumber(target)} m`
              : `Outside target: sigma ${formatNumber(sigma)} m > ${formatNumber(target)} m`,
            "Compares the estimate's own stated one-sigma uncertainty with your target. ⚠️ It is a statement about how well the sources agree, not a comparison with a surveyed truth — there is none.",
            { passed, sigma_m: sigma, target_m: target }
          )
        );
      }
    }
  }
}

const MISSING_SUMMARY = Object.freeze({
  position: "No position is loaded",
  track: "No track is loaded",
  name: "That value was never produced",
  undefined: "That quantity is not defined for this track",
});

/** The verb a step is labelled with, per statement. */
const VERB = Object.freeze({
  CoordinateDecl: () => "declare coord",
  ConstDecl: () => "const",
  PartitionDecl: () => "partition",
  OrbitDecl: () => "satellite constellation",
  SatellitesStmt: () => "satellites show",
  TrackDecl: () => "track",
  TrackShowStmt: () => "track show",
  LoadTrackStmt: () => "load track",
  LoadPositionStmt: () => "load position",
  MeasurementStmt: (s) => s.subtype,
  PositionStmt: (s) =>
    ({ resolve: "resolve position", triangulate: "triangulate", show: "position show", accuracy_check: "accuracy check" })[s.action],
  ValidationStmt: (s) => (s.validationType === "circular_closure" ? "validate circular closure" : "validate position"),
  EmitStmt: (s) => s.emitType,
  AssignmentStmt: () => "assign",
  IfStmt: () => "if",
  ForLoopStmt: () => "for",
});

/**
 * Run a parsed program against a state.
 *
 * Returns `{ steps, state }`. `state` is mutated in place and returned; the executor hands this
 * function a private copy, so the caller's object is untouched.
 *
 * ⚠️ When the step bound is reached the run stops and says so in a final `declined` step. The
 * state is returned as it stood — everything reported above that step did happen.
 */
export async function execute(program, { state, providers = {}, now = null, limits }) {
  const run = new Run({ state, providers, now, limits });
  try {
    await run.block(program.body);
  } catch (e) {
    if (!(e instanceof Halt)) throw e;
    run.steps.push(
      step(
        run.steps[run.steps.length - 1]?.line ?? 0,
        "run",
        STATUS.DECLINED,
        `Stopped: this run reached its bound of ${limits.maxSteps} steps`,
        "Everything above did run. Nothing below was started. A script that reports this many steps is usually logging inside a loop; move the report outside it."
      )
    );
  }
  return { steps: run.steps, state: run.state };
}
