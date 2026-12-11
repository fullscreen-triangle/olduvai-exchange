/**
 * The track engine, loaded into the browser.
 *
 * # What this wraps
 *
 * `geodcat-ap-plus-consumer` (in the sighthound repository) reads wearable and vehicle
 * recordings — FIT, TCX, GPX, KML — and reports every value as *the solution of a declared
 * system*: a band, the sensor set that produced it, and a status saying whether two solutions
 * with **disjoint sensor sets** agreed. A value two independent sensors corroborate is
 * `solved`; one they could not narrow is `undecided` and is carried, visibly, as such.
 *
 * ⭐ That is this codebase's own rule arrived at from the other direction. `cell.js` refuses to
 * rank two bands that overlap; the engine refuses to admit a value one sensor vouches for
 * alone. It is why the engine is mounted here rather than re-derived: `notes/22` §6(a) wanted
 * *"a working ingest-and-clean path for carrier GPS traces"* from sighthound's parsers and
 * Kalman filter, and found the Rust workspace holding them did not build. This is that path,
 * from the part of the same repository that does build and is tested.
 *
 * # ⚠️ Why a compiled artifact sits in `public/`, which this repo otherwise avoids
 *
 * `cell.js` opens by apologising for being a second implementation and names the cure:
 * *"once `olduvai-wasm` exports `cell` and `web/` builds a wasm package, the browser calls the
 * one implementation and the copy goes away."* The same reasoning forbids transcribing this
 * engine into JavaScript — it is ~10 crates, and a transcription of a decision procedure is
 * exactly the drift that warning is about. So the engine is used **as compiled**, and the
 * choice left was where the compiled bytes come from:
 *
 *   - **Build it in this workspace** — rejected. The engine declares `rust-version = "1.86"`
 *     and this workspace pins `1.85` for a reason `rust-toolchain.toml` states: a floating-point
 *     codegen difference between compilers would produce divergent addresses silently. Moving
 *     the pin to admit a guest is the wrong trade.
 *   - **A cross-repository path dependency** — rejected. CI checks out one repository.
 *   - ⭐ **Vendor the built package** — `public/gdc/gdc_wasm.js` and `gdc_wasm_bg.wasm`, built
 *     by `wasm-pack build crates/gdc-wasm --target web --release -- --locked` from sighthound
 *     commit `53d9d48`. `web/` needs no Rust to build, CI is unchanged, and the engine that
 *     runs is byte-for-byte the one its own tests ran against.
 *
 * ⚠️ The cost is that the artifact can go stale against its source, and nothing here detects
 * that. `ENGINE_BUILD` below records what was built so a reader can check; `engineVersion()`
 * reports what is actually loaded. If the two ever disagree, the artifact was replaced without
 * this file being told.
 *
 * # ⭐ Nothing leaves the browser
 *
 * `analyse` takes bytes and returns JSON, in this tab. No route under `pages/api` sees a
 * recording, and the page mounts no basemap, so not even a tile request carries the track's
 * location to a third party. That is a property worth keeping deliberately: a haulage trace is
 * a list of where a consignment was and when.
 *
 * ⚠️ It is also why this module is browser-only. It imports from `/gdc/…` at run time, which
 * exists for a page and not for a server render — every export below is safe to *import*
 * anywhere and throws a named error if *called* without a `window`.
 */

/** What the vendored artifact was built from. See the header for why this is written down. */
export const ENGINE_BUILD = Object.freeze({
  repository: "fullscreen-triangle/sighthound",
  path: "geodcat-ap-plus-consumer/crates/gdc-wasm",
  commit: "53d9d4830713910fa8323f3fac43f3008fccc937",
  command: "wasm-pack build crates/gdc-wasm --target web --release -- --locked",
  sha256: {
    "gdc_wasm.js": "e9840f7a294990a9520a7eef47b50bb69b19fbf06f6cd73291022f5e598739f3",
    "gdc_wasm_bg.wasm": "0ab8845ec0c05a4159be953621a6f029b39338b8ebb704c0612f4d688824af60",
  },
});

/** The encodings the engine decodes. Anything else is refused before it is read. */
export const ACCEPTED = /\.(fit|gpx|tcx|kml)$/i;

const GLUE_URL = "/gdc/gdc_wasm.js";
const WASM_URL = "/gdc/gdc_wasm_bg.wasm";

let ready = null;

/**
 * Load and instantiate the engine once.
 *
 * ⚠️ `webpackIgnore` is load-bearing. Without it the bundler tries to resolve `/gdc/…` as a
 * module at build time, fails, and the failure is a build error on a page that otherwise has
 * nothing wrong with it. With it, the import is left for the browser, which fetches the glue
 * from `public/` like any other static file.
 *
 * ⚠️ A failed load clears the memo. Keeping a rejected promise would make one dropped
 * connection permanent for the life of the tab, and the retry button would retry nothing.
 */
export function load() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("the track engine runs in the browser only"));
  }
  if (!ready) {
    ready = (async () => {
      const mod = await import(/* webpackIgnore: true */ GLUE_URL);
      await mod.default({ module_or_path: WASM_URL });
      return mod;
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

/** `"geodcat-ap-plus-consumer 0.1.0"` — what is loaded, as the engine itself reports it. */
export async function engineVersion() {
  return (await load()).engineVersion();
}

/** The engine's default configuration, as pretty-printed JSON. */
export async function defaultConfig() {
  return (await load()).defaultConfig();
}

/**
 * Analyse a set of recordings.
 *
 * `files` are browser `File`s; `configJson` may be empty for the defaults. Returns
 * `{ container, json, ms }` — the parsed container, the exact JSON the engine produced (the
 * exports are computed from *that string*, so it is kept rather than re-serialised), and how
 * long the engine took.
 *
 * ⚠️ Throws on a decode failure or a bad configuration, with the engine's own message. There is
 * no partial result: a container missing the recordings that failed to parse would report a
 * session as single-sourced when a second source was supplied and lost.
 */
export async function analyse(files, configJson = "") {
  const mod = await load();
  const names = files.map((f) => f.name);
  const buffers = await Promise.all(
    files.map(async (f) => new Uint8Array(await f.arrayBuffer()))
  );
  const started = performance.now();
  const json = mod.analyse(names, buffers, configJson);
  const ms = performance.now() - started;
  return { container: JSON.parse(json), json, ms };
}

/**
 * The serialisations, each computed from the container JSON.
 *
 * ⭐ Four views of one object, none of them a second analysis. `catalogue` is a GeoDCAT-AP
 * record of the session — bounding box, temporal coverage, checksums of the input files,
 * access rights; `provenance` is the PROV-O graph in TriG saying which system produced which
 * node from which sensor; `czml` is the session as a time-dynamic scene.
 *
 * ⚠️ Every one of them contains the recorded coordinates. They are downloads the participant
 * chooses to make; nothing here uploads them.
 */
export async function exportsFor(json, sessionId) {
  const mod = await load();
  return {
    container: { name: "container.json", type: "application/json", text: () => json },
    provenance: { name: "graph.trig", type: "application/trig", text: () => mod.exportTrig(json) },
    catalogue: { name: "catalogue.ttl", type: "text/turtle", text: () => mod.exportGeodcat(json) },
    czml: {
      name: mod.czmlName(sessionId),
      type: "application/json",
      text: () => mod.exportCzml(json, sessionId),
    },
  };
}
