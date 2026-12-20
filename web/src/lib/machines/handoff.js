/**
 * Handing a recording to the Machines page from the Tracks page, without it leaving the tab.
 *
 * The carrier is `sessionStorage`, for the reason `lib/script/handoff.js` and
 * `lib/witness/handoff.js` give: a recording says where a machine was, and a query string would
 * put that in the address bar and the access log.
 *
 * ⭐ What is handed is the track engine's container, as it wrote it. `notes/49` §4: *"What is
 * handed over is the report, never a reading of it."* The Machines page reads it with
 * `lib/machines/work.js`, the reader it uses for a container dropped as a file, and keeps only
 * the stretches: the coordinates are forgotten as soon as the keeper has chosen a machine.
 *
 * ⚠️ A container that does not fit is refused whole. A recording with windows missing would be
 * counted as a shorter day's work.
 *
 * Both functions take the storage object as an argument, so nothing here touches `window`.
 */

export const MACHINES_INBOX_KEY = "olduvai:machines-inbox";

/** The bound on what is written, in characters, as on the Witness shelf. */
export const MAX_INBOX_CHARS = 2_000_000;

const isText = (v) => typeof v === "string" && v.length > 0;

/** Leave one recording for the Machines page: `{ ok: true }` or `{ ok: false, reason }`. Never throws. */
export function handRecording(storage, { name, text } = {}) {
  if (!storage || typeof storage.setItem !== "function") return { ok: false, reason: "no storage available in this tab" };
  if (!isText(name) || !isText(text)) return { ok: false, reason: "a recording is a name and the container's JSON text" };
  try {
    JSON.parse(text);
  } catch (e) {
    return { ok: false, reason: `${name}: not JSON (${e.message})` };
  }
  const written = JSON.stringify({ name, text });
  if (written.length > MAX_INBOX_CHARS) {
    return {
      ok: false,
      reason: `the recording is ${written.length.toLocaleString("en")} characters and the hand-off takes ${MAX_INBOX_CHARS.toLocaleString("en")}; it is not trimmed to fit, because a shortened recording would be counted as less work. Save container.json on the Tracks page and open it on the Machines page`,
    };
  }
  try {
    storage.setItem(MACHINES_INBOX_KEY, written);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: String(e?.message ?? e) };
  }
}

/** The recording waiting for the Machines page, `{ name, text }`, or `null`. Checked again on the way out. */
export function readInbox(storage) {
  let raw = null;
  try {
    raw = storage?.getItem(MACHINES_INBOX_KEY) ?? null;
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!isText(v?.name) || !isText(v?.text)) return null;
    JSON.parse(v.text);
    return { name: v.name, text: v.text };
  } catch {
    return null;
  }
}

/** Forget the recording. */
export function clearInbox(storage) {
  try {
    storage?.removeItem(MACHINES_INBOX_KEY);
  } catch {
    // A storage area that cannot be written to holds nothing to forget.
  }
}
