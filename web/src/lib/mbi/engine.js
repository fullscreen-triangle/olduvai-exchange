/**
 * The microbiology extension's core, loaded into the browser.
 *
 * # What this wraps
 *
 * `dcat-ap-plus-microbiology` completes a graph of reactions **by computing** where a
 * reasoner would chain assertions. Its core (`microbiology-core`, compiled to WebAssembly)
 * answers one question exactly: from a set of compounds that are present (the *seeds*), which
 * compounds can a network of reactions make, in how many steps, and by which reaction first.
 * It calls the answer the *scope*, and gives each compound its *generation* and a *witness*:
 * the reaction that first produced it. Nothing is estimated; the scope is a closure.
 *
 * # What the exchange brings to it
 *
 * The extension reads models of single organisms. A soil is not one organism, and no model
 * of this soil's life exists. So the exchange states a small network of the steps soils are
 * known to carry out (`lib/soil/life.js`), takes the seeds from the soil record, and asks the
 * core for the scope. The core does not know it is being asked about soil.
 *
 * # ⚠️ Why the compiled package sits in `public/`
 *
 * As for the other engines: a procedure is used as compiled, not transcribed. The package was
 * built in the extension's own checkout on 15 November 2026, at the commit that exposed
 * `scope()`, and is vendored as built; it was not rebuilt here. `ENGINE_BUILD` records it and
 * `lib/vendored.test.mjs` checks the bytes.
 *
 * `load()` is browser-only; `wrap(mod)` takes an initialised glue module from anywhere, so the
 * tests start the same bytes under Node.
 */

/** What the vendored artifact was built from. */
export const ENGINE_BUILD = Object.freeze({
  repository: "git.uni-greifswald.de/sachikonyk/dcat-ap-plus-microbiology",
  path: "crates/microbiology-core through crates/microbiology-wasm (packages/microbiology/wasm)",
  commit: "a164545bb0fdecbdb5426db20b7de7a14fbf0254",
  command: "npm run build in packages/microbiology (wasm-pack, then tsc), run in the extension's checkout",
  compiler: "the toolchain pinned by the extension's rust-toolchain.toml; not rebuilt here",
  sha256: {
    "microbiology.js": "b8cc63583a80457f98c4c93309bd84b7cf8078f5c35c1eadd7a80304957567d0",
    "microbiology_bg.wasm": "e1b4fe3fc1a91996658446dd7db4b40b1a79f508894c77293f477e31052e554e",
  },
});

const GLUE_URL = "/mbi/microbiology.js";
const WASM_URL = "/mbi/microbiology_bg.wasm";

let ready = null;

/** Load and instantiate the core once, and return it wrapped. A failed load clears the memo. */
export function load() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("the microbiology core runs in the browser only"));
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

/** The core's functions over an initialised glue module, with JSON parsed. */
export function wrap(mod) {
  return {
    version: () => mod.version(),
    /**
     * The scope of `seeds` in `network`: `{scope: [compound], generation: {compound: n},
     * witness: {compound: [reaction, "forward" | "reverse"]}}`. A network the core cannot read
     * throws with the core's own sentence.
     */
    scope: (network, seeds) => JSON.parse(mod.scope(JSON.stringify({ network, seeds }))),
  };
}
