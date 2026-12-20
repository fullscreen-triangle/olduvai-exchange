/**
 * spectacular, loaded into the browser.
 *
 * # What this wraps
 *
 * spectacular draws linked views of **one flat table**: bars, histograms, strips, intervals,
 * matrices and edge views (Sankey, layers), all filtering one another through a crossfilter
 * that runs in WebAssembly. A page hands it a spec (plain JSON: which fields, which views)
 * and columns; a brush in any view filters every other view.
 *
 * ⭐ It is here for the same reason the raw2dcat lineage viewer uses it: a weather report is a
 * few thousand *statements* (one requirement, one hour, one band, one verdict), and the
 * question a reader brings is never "show me row 1,412". It is "which requirement fails, in
 * which stage, on which days, and how wide were the bands when it did". That is a crossfilter
 * question, and answering it with hand-drawn charts would mean writing the linking a second
 * time.
 *
 * # ⚠️ Why a compiled file sits in `public/`
 *
 * The same argument as `lib/gdc/engine.js`, and the same answer. spectacular's viz package is
 * TypeScript over a Rust crossfilter compiled to WASM; it is not published to npm, and
 * raw2dcat reaches it through a path alias into a checkout. A path into another repository
 * does not survive CI, and adding a TypeScript toolchain plus a WASM build to this app to
 * compile a guest is the wrong trade. So the **single-file build** is vendored:
 * `public/spectacular/spectacular.js`, the runtime spectacular ships inside its Python wheel,
 * with the crossfilter worker and its WASM inlined. One file, no other request.
 *
 * ⭐ It was rebuilt from the commit below into a scratch directory, and the rebuild is
 * byte-identical to the file in spectacular's own `python/src/spectacular/static/`. So what
 * runs here is what spectacular's Python users run, not a variant.
 *
 * ⚠️ The file can go stale against its source and nothing here detects that. `ENGINE_BUILD`
 * records what was vendored so a reader can rebuild and compare hashes.
 *
 * ⚠️ The hash is of the file **with LF line endings**, as built. A Windows checkout with
 * `core.autocrlf=true` rewrites it to CRLF on disk. It still runs, but the hash no longer
 * matches; the fix is a `.gitattributes` line marking `web/public/spectacular/*` as `-text`.
 *
 * # Browser-only
 *
 * The runtime touches `document` and starts a Worker on import, so every export below is safe
 * to *import* anywhere and throws a named error if *called* during a server render.
 */

/** What the vendored file was built from. */
export const ENGINE_BUILD = Object.freeze({
  repository: "fullscreen-triangle/spectacular",
  branch: "rebuild",
  path: "packages/viz/src/notebook.ts",
  commit: "fe7ff38b11e819fafb0e121160f6cb392571d752",
  command: "npx vite build -c vite.notebook.config.ts (packages/viz)",
  sha256: {
    "spectacular.js": "f4b19fb1e6e9d546d6ae355dc5069895cd4035e7911b6415d3dd8ed58e4ec793",
    "spectacular.schema.json": "821943d5c51ef502947ebda05e45778fbdcdbbd0bf723d2370b66f2c5dee1243",
  },
});

const RUNTIME_URL = "/spectacular/spectacular.js";

let ready = null;

/**
 * Load the runtime once.
 *
 * ⚠️ `webpackIgnore` is load-bearing, as in `lib/gdc/engine.js`: without it the bundler tries
 * to resolve `/spectacular/…` at build time and fails the build of every page importing this.
 *
 * ⚠️ A failed load clears the memo, so a dropped connection is not permanent for the tab.
 */
export function load() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("spectacular runs in the browser only"));
  }
  if (!ready) {
    ready = import(/* webpackIgnore: true */ RUNTIME_URL)
      .then((mod) => {
        const show = mod.show ?? globalThis.spectacularNotebook?.show;
        if (typeof show !== "function") {
          throw new Error(`${RUNTIME_URL} loaded but exports no show()`);
        }
        return { show };
      })
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}

/**
 * Draw `spec` over `columns` (wire columns from `wire.js`) into `el`.
 *
 * Returns the spectacular `Handle` (`onUpdate`, `selectedRows`, `selectedKeys`, `select`,
 * `toSVG`, `destroy`).
 *
 * ⚠️ A spec spectacular refuses does not resolve to a handle: the runtime draws its own
 * problem list into `el` (each problem with its JSON path), and this throws with the same
 * problems in the message, so a caller cannot mistake an undrawn chart for an empty one.
 *
 * ⭐ No theme is set unless the spec names one. Left to itself the runtime follows the
 * operating system's colour scheme, and since note 54 so does the page round it
 * (`styles/globals.css`). While the site was dark only, `theme: "dark"` was forced here; kept,
 * it would now put black panels on a pale page for a reader whose system is light.
 */
export async function draw(el, spec, columns) {
  const { show } = await load();
  const payload = { spec, columns: columns ?? null };
  const { handle, problems } = await show(el, payload);
  if (!handle) {
    const text = problems.map((p) => `${p.path || "/"} ${p.message}`).join("; ");
    throw new Error(`the views were not drawn: ${text}`);
  }
  return handle;
}
