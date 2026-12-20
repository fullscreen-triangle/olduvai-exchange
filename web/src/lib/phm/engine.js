/**
 * Philharmonic's rules, loaded into the browser.
 *
 * # What this wraps
 *
 * Philharmonic (`distributed/verum/philharmonic`) catalogues a vehicle by the life it has, not by
 * its specification sheet. Its core takes a machine's declaration (the parts that wear and how
 * long each lasts), and the life the machine has had (meter readings, recorded work, service
 * acts, fuel). It answers where every part stands: `due` when every value in its band says so,
 * `not_due` when none does, `inspect` in between, or `refused` with one sentence of the shape
 * `label: blocker; needs remedy`.
 *
 * ⭐ That is the rule `lib/silk/cell.js` states from this side, that a band is never narrowed to
 * a point to make a decision easier, so the core is mounted and not re-derived.
 *
 * # Why the compiled package sits in `public/`, like the track and weather engines
 *
 * `lib/gdc/engine.js` gives the argument in full and it applies unchanged: the core is another
 * workspace, and a transcription of its arithmetic into JavaScript would be a second
 * implementation that agrees today. So the package is vendored as built:
 * `public/phm/phm_wasm.js` and `phm_wasm_bg.wasm`, from the commit in `ENGINE_BUILD`.
 *
 * ⚠️ The artifact can go stale against its source. `ENGINE_BUILD` records what was built, and
 * `lib/vendored.test.mjs` checks that the files served are the files recorded.
 *
 * # ⭐ Nothing leaves the browser
 *
 * Every function takes JSON and returns JSON in this tab. A machine's record says where its
 * keeper works and how much, and no route under `pages/api` sees it.
 *
 * # Usable outside a page
 *
 * `load()` is browser-only. `wrap(mod)` takes an initialised glue module from anywhere, so the
 * tests start the same bytes under Node (`initSync`) and run the engine the page runs.
 */

/** What the vendored artifact was built from. */
export const ENGINE_BUILD = Object.freeze({
  repository: "github.com/fullscreen-triangle/verum",
  path: "philharmonic/crates/philharmonic-wasm",
  commit: "584ce410228ac72922a49517543d41b317a12ecb",
  command:
    "wasm-pack build crates/philharmonic-wasm --target web --release --out-name phm_wasm -- --locked",
  sha256: {
    "phm_wasm.js": "d05c60839a9ae2e31e387fff7c7d5a151ed226cf549524e2a3ad50a540c01d02",
    "phm_wasm_bg.wasm": "2c4f875548096d598d74b46927d6b6daea6612f14e03d279daf5e32203d488e3",
  },
});

const GLUE_URL = "/phm/phm_wasm.js";
const WASM_URL = "/phm/phm_wasm_bg.wasm";

let ready = null;

/**
 * Load and instantiate the engine once, and return it wrapped.
 *
 * ⚠️ `webpackIgnore` is load-bearing, for the reason `lib/gdc/engine.js` gives. ⚠️ A failed load
 * clears the memo, so one dropped connection is not permanent.
 */
export function load() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("the machine engine runs in the browser only"));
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

const text = (v) => (typeof v === "string" ? v : JSON.stringify(v));

/** The engine's functions over an initialised glue module, with JSON parsed. */
export function wrap(mod) {
  let manifest = null;
  return {
    /** The package, its version and what each function takes. Parsed once. */
    describe() {
      manifest ??= JSON.parse(mod.describe());
      return manifest;
    },
    /**
     * Where every part of one machine stands on `today` (`YYYY-MM-DD`).
     *
     * Returns `{ on, problems, standing, closure }`, or `{ refused }` with the sentence that says
     * what could not be read. ⚠️ A record with problems is still stood: the problems are listed
     * beside the answer.
     */
    machine(model, life, today) {
      return JSON.parse(mod.machine(text(model), text(life), String(today)));
    },
    /** A vehicle's life under a use: `{ problems, report }` or `{ refused }`. */
    report(model, terms, profile) {
      return JSON.parse(mod.report(text(model), text(terms), text(profile)));
    },
    sha256: (value) => mod.sha256(String(value)),
  };
}
