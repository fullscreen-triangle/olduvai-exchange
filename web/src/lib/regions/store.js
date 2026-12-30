/**
 * The regions a participant has drawn, kept in their browser.
 *
 * # ⚠️ Why the browser, and what that means
 *
 * The profile is the exchange's and the same for everyone (note 58). A region is not: it is a
 * participant's own drawing of their own ground ("my farm", "the wet corner"). Nothing on the
 * server keeps a participant's drawings yet, so they are kept under one `localStorage` key, as
 * a GeoJSON FeatureCollection, and they can be written to a file and read back (`io.js` of the
 * helicopter regions package). Another browser does not see them, and clearing the site's data
 * removes them. The page says so.
 *
 * The server is told the outline of a region only when a comparison inside it is asked for
 * (`ring.js`), and the points inside it a reading is made at; never its label or note.
 *
 * `history` is the undo list: each change pushes the collection it replaced.
 */

import { fromGeoJSON, toCollection } from "./helicopter/index.js";

export const STORAGE_KEY = "olduvai.regions.v1";

/** How many changes can be undone. */
export const UNDO_DEPTH = 50;

/** The colours offered for a region, in the order offered. Bright enough to read over imagery. */
export const COLOURS = Object.freeze(["#f2c14e", "#4fd1c5", "#f78fb3", "#9be15d", "#7aa2f7", "#ff8c42", "#ffffff"]);

/** Regions from what was stored, or none. A stored value that cannot be read is not thrown away silently: `skipped` says so. */
export function readStored(text) {
  if (!text) return { features: [], skipped: [] };
  try {
    return fromGeoJSON(text);
  } catch (e) {
    return { features: [], skipped: [`what was stored could not be read (${String(e.message ?? e)})`] };
  }
}

export const serialise = (features) => JSON.stringify(toCollection(features));

/** The state after a change: the new features, with the old ones pushed on the undo list. */
export function changed(state, features) {
  return { features, history: [...state.history, state.features].slice(-UNDO_DEPTH) };
}

/** The state after an undo, or the same state when there is nothing to undo. */
export function undone(state) {
  if (!state.history.length) return state;
  return { features: state.history[state.history.length - 1], history: state.history.slice(0, -1) };
}

/** Load from the browser; `{features, skipped}`. */
export function load(storage = globalThis.localStorage) {
  try {
    return readStored(storage?.getItem(STORAGE_KEY));
  } catch {
    return { features: [], skipped: ["this browser does not let the page keep anything"] };
  }
}

/** Save to the browser; `false` when it could not. */
export function save(features, storage = globalThis.localStorage) {
  try {
    storage.setItem(STORAGE_KEY, serialise(features));
    return true;
  } catch {
    return false;
  }
}

/** The next free "Region n" label. */
export function nextLabel(features, base = "Region") {
  const used = new Set(features.map((f) => f.properties.label));
  for (let n = features.length + 1; ; n += 1) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}
