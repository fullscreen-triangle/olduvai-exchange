/**
 * The decisions tool, loaded into the browser.
 *
 * # What this wraps
 *
 * `decisions` (physics/stella-lorraine/decisions, its own repository) holds characterised
 * algorithms behind one JSON function: `call(op, input)`, the same function its command line
 * and its MCP server run. Its estimation class answers *how much* with an interval, never a
 * single number, and each end says what it rests on: a bound, an observed value, a forecast
 * calibrated on past records (with the coverage it can state), or a declared value. When the
 * records are too few for the error budget asked for, it gives no number and says how many
 * more it needs.
 *
 * ⭐ That is what the Predictions gate asks of a forecast: *recomputable years later by someone
 * without the model that produced it.* `reference-class` is order statistics over past values
 * (Wilks 1941). There is no model: the same past values give the same interval to anyone.
 *
 * # ⚠️ Why the compiled package sits in `public/`
 *
 * `lib/gdc/engine.js` gives the argument and it applies unchanged: a decision procedure is
 * used as compiled, not transcribed. `tools/decisions-wasm` is the whole wrapper (it exports
 * `decisions_tool::call`), and `scripts/build-decisions-wasm.sh` builds it from a commit of the
 * decisions repository. ⚠️ The artifact can go stale against its source and nothing here
 * detects that; `ENGINE_BUILD` records what was built.
 *
 * # Usable outside a page
 *
 * `load()` is browser-only. `wrap(mod)` takes an initialised glue module from anywhere, so the
 * tests start the same bytes under Node with `initSync`.
 */

/** What the vendored artifact was built from. */
export const ENGINE_BUILD = Object.freeze({
  repository: "git.uni-greifswald.de/sachikonyk/decisions",
  path: "tool (decisions_tool::call), through tools/decisions-wasm of this repository",
  commit: "0fe7e69feff9435f798ae2465f9a98984878ab9a",
  command: "sh scripts/build-decisions-wasm.sh",
  compiler: "rustc 1.98.1, wasm-bindgen 0.2.130",
  sha256: {
    "dcs_wasm.js": "acf95db1dc89676cae57d5000b73c2aaa4c55b06dc7ecf0cff577cf6e27ce519",
    "dcs_wasm_bg.wasm": "d7192ea2052ce7fb4cebe88cd769ff87edec5b41ca97ffeb8b914a0ddef7923c",
  },
});

const GLUE_URL = "/dcs/dcs_wasm.js";
const WASM_URL = "/dcs/dcs_wasm_bg.wasm";

let ready = null;

/** Load and instantiate the engine once, and return it wrapped. A failed load clears the memo. */
export function load() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("the decisions engine runs in the browser only"));
  }
  if (!ready) {
    ready = (async () => {
      const mod = await import(/* webpackIgnore: true */ GLUE_URL);
      await mod.default({ module_or_path: WASM_URL });
      return wrap(mod);
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

/** A failure the tool itself reported: a stable `code` and its message. */
export class DecisionsError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "DecisionsError";
    this.code = code;
  }
}

/** The tool's functions over an initialised glue module, with JSON parsed. */
export function wrap(mod) {
  const call = (op, input = {}) => {
    const out = JSON.parse(mod.call(op, JSON.stringify(input)));
    if (out && out.error) throw new DecisionsError(out.error.code, out.error.message);
    return out;
  };
  return {
    version: () => mod.version(),
    /** Any operation of the tool: `questions`, `select`, `list`, `card`, `describe`, `run`, `estimate`. */
    call,
    /**
     * An interval for a new value from past values of the same kind.
     *
     * Returns the tool's own answer: `estimate` is `{low, high, coverage, basis…}` or `null`,
     * and when it is `null`, `sentence` says why and `detail.needs` what is missing.
     * ⚠️ Throws `DecisionsError` (`invalid`) on a negative or non-finite record.
     */
    referenceClass: ({ past, alpha, sides = "both", unit }) =>
      call("estimate", { algorithm: "reference-class", input: { past, alpha, sides }, unit }),
    /** Whether past estimates held: per outcome `within`, `below` or `above`, and the rate. */
    coverage: (outcomes) => call("run", { algorithm: "coverage-monitor", input: { outcomes } }),
    card: (algorithm) => call("card", { algorithm }),
  };
}
