/**
 * Handing a report to the Witness page from the page that wrote it, without it leaving the tab.
 *
 * # What this is for
 *
 * The Witness page checks a claim against the reports several extensions wrote. Three of those
 * extensions run inside this application: the track engine (Tracks), the weather tools (Crop
 * weather) and the finance tools (Finance → Places). Until this module each of their reports
 * reached the Witness page by being downloaded on one page and dropped on another, so the two
 * halves of the application met only through the participant's downloads folder.
 *
 * ⭐ The carrier is `sessionStorage`, for the reason `lib/script/handoff.js` gives for a track:
 * it is scoped to one tab and one origin, is never sent with a request, and is gone when the tab
 * closes. Every one of these reports says where something was — a holding, a consignment, a
 * step of a lot — and none of it is the exchange's to keep.
 *
 * # The contract
 *
 * One key, [`WITNESS_SHELF_KEY`], holding a JSON array of `{ from, name, text }`: the page that
 * handed the file over, the name the Witness page shows for it, and the file's text. The owning
 * page calls [`handGraphs`]; the Witness page calls [`readShelf`]. A file handed over again
 * under the same name replaces the earlier one, so asking a question twice does not leave two
 * answers to it on the shelf.
 *
 * # ⚠️ What is handed over is the report, never a reading of it
 *
 * The text is what the extension wrote, and `lib/witness/adapters/` reads it on the Witness page
 * exactly as it reads a dropped file. Nothing here knows a facet or a band. A hand-off that
 * carried statements would be a second place where a report is interpreted, and the two would
 * drift.
 *
 * # ⚠️ A shelf that does not fit is refused, not trimmed
 *
 * A report with half its statements is read as an extension that said less than it did, and a
 * missing contradiction is the worst thing this page could lose. Past [`MAX_SHELF_CHARS`] the
 * hand-off writes nothing and says so; the file can still be downloaded and dropped.
 *
 * # Pure, in the sense `lib/script/handoff.js` means
 *
 * Every function takes the storage object as an argument and none touches `window`.
 */

/** The single `sessionStorage` key the shelf uses. */
export const WITNESS_SHELF_KEY = "olduvai:witness-shelf";

/**
 * ⚠️ Authored: how long the stored shelf may be, in UTF-16 code units, which is what a browser's
 * storage quota counts. Browsers allow a few million per origin and the sandbox's track key
 * shares that allowance, so the shelf takes two million and leaves the rest.
 *
 * It is the length of the string that is **written**, not the sum of the reports' own lengths:
 * a report is JSON held as a string inside JSON, so every quote in it is escaped and the stored
 * form is longer. Measured 2026-12-11: a live sixteen-day maize report is 1,072,875 characters
 * as a file, so one such report and a track fit, and two such reports do not.
 */
export const MAX_SHELF_CHARS = 2_000_000;

const isText = (v) => typeof v === "string" && v.length > 0;

/** One shelf entry, or `null` when it is not one. Checked on the way in and on the way out. */
function entry(e) {
  if (!e || typeof e !== "object") return null;
  if (!isText(e.name) || !isText(e.text)) return null;
  try {
    JSON.parse(e.text);
  } catch {
    return null;
  }
  return { from: isText(e.from) ? e.from : "another page", name: e.name, text: e.text };
}

function stored(storage) {
  let raw;
  try {
    raw = storage.getItem(WITNESS_SHELF_KEY);
  } catch {
    return { entries: [], dropped: 0 };
  }
  if (!raw) return { entries: [], dropped: 0 };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { entries: [], dropped: 1 };
  }
  if (!Array.isArray(parsed)) return { entries: [], dropped: 1 };
  const entries = parsed.map(entry);
  return { entries: entries.filter(Boolean), dropped: entries.filter((e) => !e).length };
}

function write(storage, entries, serialised = JSON.stringify(entries)) {
  try {
    if (entries.length === 0) storage.removeItem(WITNESS_SHELF_KEY);
    else storage.setItem(WITNESS_SHELF_KEY, serialised);
    return null;
  } catch (e) {
    return String(e?.message ?? e);
  }
}

/**
 * Leave reports on the shelf for the Witness page.
 *
 * `files` is `[{ name, json }]` or `[{ name, text }]`; `from` names the page in the words the
 * Witness page prints ("Tracks", "Finance · Places"). Returns `{ ok: true, held }` with the
 * number of files now on the shelf, or `{ ok: false, reason }` — and then **nothing was
 * written**, not even the files that would have fitted, because a K1 answer without its request
 * is refused by the adapters and half a hand-off would look like a fault of the report.
 *
 * ⚠️ Never throws: a full or disabled storage area is an ordinary state for a browser to be in.
 */
export function handGraphs(storage, { from, files } = {}) {
  if (!storage || typeof storage.setItem !== "function" || typeof storage.getItem !== "function") {
    return { ok: false, reason: "no storage available in this tab" };
  }
  if (!Array.isArray(files) || files.length === 0) return { ok: false, reason: "nothing to hand over" };

  const incoming = [];
  for (const f of files) {
    let text = f?.text;
    if (text === undefined && f?.json !== undefined) {
      try {
        text = JSON.stringify(f.json);
      } catch (e) {
        return { ok: false, reason: `${f?.name ?? "a file"}: could not be written as JSON (${e.message})` };
      }
    }
    const e = entry({ from, name: f?.name, text });
    if (!e) return { ok: false, reason: `${isText(f?.name) ? f.name : "a file"}: a report is a name and JSON text` };
    incoming.push(e);
  }
  if (new Set(incoming.map((e) => e.name)).size !== incoming.length) {
    return { ok: false, reason: "two of the files share a name, so one would replace the other" };
  }

  const names = new Set(incoming.map((e) => e.name));
  const next = [...stored(storage).entries.filter((e) => !names.has(e.name)), ...incoming];
  const serialised = JSON.stringify(next);
  if (serialised.length > MAX_SHELF_CHARS) {
    return {
      ok: false,
      reason: `the shelf would hold ${serialised.length.toLocaleString("en")} characters and takes ${MAX_SHELF_CHARS.toLocaleString("en")}; a report is not trimmed to fit, because a shortened one would be read as an extension that said less`,
    };
  }
  const failed = write(storage, next, serialised);
  return failed ? { ok: false, reason: failed } : { ok: true, held: next.length };
}

/**
 * Read the shelf: `{ files: [{ name, text, from }], dropped }`.
 *
 * ⚠️ What is read is **checked again**, not trusted because this module wrote it. Anything on
 * the origin can write to the key. An entry that is not a name and JSON text is left out and
 * counted in `dropped`, so the page can say that something on the shelf was unreadable rather
 * than show fewer files and no reason.
 */
export function readShelf(storage) {
  if (!storage || typeof storage.getItem !== "function") return { files: [], dropped: 0 };
  const { entries, dropped } = stored(storage);
  return { files: entries, dropped };
}

/** Take the named files off the shelf. Never throws; returns how many are left. */
export function dropFromShelf(storage, names) {
  if (!storage || typeof storage.getItem !== "function") return 0;
  const gone = new Set(Array.isArray(names) ? names : [names]);
  const left = stored(storage).entries.filter((e) => !gone.has(e.name));
  write(storage, left);
  return left.length;
}

/** Forget everything handed over. Never throws. */
export function clearShelf(storage) {
  try {
    storage?.removeItem?.(WITNESS_SHELF_KEY);
  } catch {
    // A storage area that refuses a removal has nothing more to say about it.
  }
}
