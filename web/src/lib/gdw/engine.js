/**
 * The weather engine, loaded into the browser.
 *
 * # What this wraps
 *
 * `geodcat-ap-plus-weather` (GitLab `k.sachikonye/geodcat-ap-plus-weather`) is the weather and
 * atmosphere extension of DCAT-AP-PLUS: 45 tools in eight families — moist air, hydrostatics,
 * properties of air, wind, comfort, radiation, soundings, and decisions from several sources.
 * Every tool takes its inputs as **bands** (`<slot>_low`, `<slot>_high`) and returns the band its
 * model allows for every point inside them, or one refusal sentence of the shape
 * `label: blocker; needs remedy`. A second, independent computation checks every answer inside
 * the engine; when the two disagree the engine refuses with `defect: engine` rather than answer.
 *
 * ⭐ That is the rule `lib/silk/cell.js` states from this side — a band is never narrowed to a point
 * to make a decision easier — so the engine is mounted rather than re-derived.
 *
 * # ⚠️ Why the compiled package sits in `public/`, like the track engine
 *
 * `lib/gdc/engine.js` gives the argument in full and it applies unchanged: the engine is a
 * workspace of six crates with its own pinned toolchain (1.88, against this workspace's 1.85),
 * and a transcription of its tools into JavaScript is exactly the second implementation
 * `cell.js` apologises for being. So the package is **vendored as built**:
 * `public/gdw/gdw_wasm.js` and `gdw_wasm_bg.wasm`, from the commit in `ENGINE_BUILD`.
 *
 * ⚠️ The artifact can go stale against its source and nothing here detects that. `ENGINE_BUILD`
 * records what was built so a reader can check; `describe().version` reports what is loaded.
 *
 * # ⭐ Nothing leaves the browser
 *
 * Every function takes JSON and returns JSON in this tab. A profile, a farm's coordinates and the
 * report built from them never reach a route under `pages/api` — only the forecast request does,
 * and that carries the coordinates Open-Meteo needs and nothing else (see
 * `pages/api/weather/ensemble.js`).
 *
 * # Usable outside a page
 *
 * `load()` is browser-only: it imports from `/gdw/…`, which exists for a page and not for a
 * server render. `wrap(mod)` is not — it takes an initialised glue module from anywhere, so the
 * tests initialise the same bytes under Node (`initSync`) and exercise the same engine the page
 * runs. There is one engine and two ways to start it, not two engines.
 */

/** What the vendored artifact was built from. */
export const ENGINE_BUILD = Object.freeze({
  repository: "gitlab.com/k.sachikonye/geodcat-ap-plus-weather",
  path: "crates/gdw-wasm",
  commit: "7cb6e8e9eda62aac202894c875a5b977fa33e9ad",
  command:
    "wasm-pack build crates/gdw-wasm --target web --release --out-name gdw_wasm -- --locked",
  sha256: {
    "gdw_wasm.js": "fc39724c347aa9d3e581ca063db53e799551a0bb053195ad2299126140da2e31",
    "gdw_wasm_bg.wasm": "02cbe9b7eaaa92a3a19f4366e2502bb171a92efb8171a7973e607e83085f528a",
  },
});

const GLUE_URL = "/gdw/gdw_wasm.js";
const WASM_URL = "/gdw/gdw_wasm_bg.wasm";

let ready = null;

/**
 * Load and instantiate the engine once, and return it wrapped.
 *
 * ⚠️ `webpackIgnore` is load-bearing, for the reason `lib/gdc/engine.js` gives: without it the
 * bundler tries to resolve `/gdw/…` at build time and fails the build of a page that has nothing
 * wrong with it. ⚠️ A failed load clears the memo, so one dropped connection is not permanent.
 */
export function load() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("the weather engine runs in the browser only"));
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

/**
 * The engine's functions over an initialised glue module, with JSON parsed.
 *
 * The method names follow the extension's TypeScript `WasmClient` (`ui/src/client/wasm.ts`), so
 * code written against one reads against the other.
 */
export function wrap(mod) {
  let manifest = null;
  return {
    /** The manifest: every tool, its slots, conventions and method. Parsed once. */
    describe() {
      manifest ??= JSON.parse(mod.describe());
      return manifest;
    },
    /** The text of the published conventions.json. */
    conventions: () => mod.conventions(),
    /** The ontology, the SHACL shapes (Turtle) and the tool catalogue (TriG). */
    ontology: () => mod.ontology(),
    shapes: () => mod.shapes(),
    catalogue: () => mod.catalogue(),
    sha256: (text) => mod.sha256(text),
    /**
     * One record: `inputs` by K1 slot name, in the slot's SI unit (K, Pa, m/s, fractions).
     * Returns `{values}` or `{refused}`. `conventions` empty means the published ones.
     */
    evaluate(tool, inputs, conventions = "") {
      return JSON.parse(mod.evaluate(tool, JSON.stringify(inputs), conventions));
    },
    /** A K1 request answered with its files given as `{path: text}`. Throws on a malformed request. */
    answer(request, files) {
      return JSON.parse(mod.answer(text(request), JSON.stringify(files)));
    },
    /** A K1 request for `records`, its one file the conventions text, digested here. */
    buildRequest(tool, records, conventionsText, path = "conventions.json") {
      const t = findTool(this.describe(), tool);
      return {
        tool: t.name,
        takes: t.takes,
        gives: t.gives,
        files: [{ path, sha256: mod.sha256(conventionsText) }],
        records: recordList(records),
      };
    },
    /** The run of a request and its answer as TriG: provenance, inputs, answers. */
    exportRun: (request, answer, base) => mod._export(text(request), text(answer), base),
  };
}

/** The nine labels and six blockers of a refusal (contract K1). */
export const LABELS = Object.freeze([
  "absent", "starved", "unsupported", "underdetermined", "subfloor", "inert", "inconsistent",
  "unparsable", "defect",
]);
export const BLOCKERS = Object.freeze(["stage", "corpus", "plan", "model", "budget", "engine"]);

/** Split a refusal sentence; `null` when it is not of the K1 shape. */
export function parseRefusal(sentence) {
  const m = /^([a-z]+): ([a-z]+); needs (.+)$/s.exec(sentence ?? "");
  if (!m || !LABELS.includes(m[1]) || !BLOCKERS.includes(m[2])) return null;
  return { label: m[1], blocker: m[2], needs: m[3], sentence };
}

export function findTool(manifest, name) {
  const t = manifest.tools.find((x) => x.name === name);
  if (!t) throw new Error(`no tool \`${name}\` in ${manifest.package} ${manifest.version}`);
  return t;
}

/** The tools grouped by family, families in manifest order. */
export function families(manifest) {
  const out = new Map();
  for (const t of manifest.tools) {
    if (!out.has(t.family)) out.set(t.family, []);
    out.get(t.family).push(t);
  }
  return out;
}

export function recordList(records) {
  return Array.isArray(records)
    ? records
    : Object.entries(records).map(([record, inputs]) => ({ record, inputs }));
}

function text(v) {
  return typeof v === "string" ? v : JSON.stringify(v);
}
