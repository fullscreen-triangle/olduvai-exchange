/**
 * Formatting for the track engine's container: times, bands, identifiers.
 *
 * ⚠️ Pure, and separate from `engine.js` on purpose. That file needs a browser and a compiled
 * artifact; this one needs neither, so it is the part a test can run. Anything that formats a
 * value from the container belongs here, where a wrong unit or a silently-rendered `NaN` can be
 * caught without loading WebAssembly.
 */

/** The engine's timestamps are Unix **seconds**. `2023-11-14T22:13:20Z`. */
export function iso(t) {
  if (!Number.isFinite(t)) return "–";
  return new Date(t * 1000).toISOString().replace(".000Z", "Z");
}

/** `22:13:20` — the time of day of a Unix-seconds timestamp, UTC. */
export function clock(t) {
  return Number.isFinite(t) ? iso(t).slice(11, 19) : "–";
}

/**
 * A number to fixed digits, or an en dash.
 *
 * ⚠️ The dash is the point. `undefined.toFixed` throws and `NaN.toFixed(2)` prints `"NaN"`,
 * and a table cell reading `NaN` is read as a broken page rather than as "no value" — which is
 * what it almost always means in a container, where an absent optional is `null`.
 */
export function fixed(x, digits = 2) {
  return x === null || x === undefined || !Number.isFinite(x) ? "–" : x.toFixed(digits);
}

/** An engine band `[lo, hi]` as text, or an en dash when there is none. */
export function band(b, digits = 1) {
  return Array.isArray(b) && b.length === 2 ? `[${fixed(b[0], digits)}, ${fixed(b[1], digits)}]` : "–";
}

/**
 * A `cell.js` band as text with its unit, and an unknown as words.
 *
 * ⚠️ An unknown renders as `not known`, never as `[-∞, ∞]` and never as a dash. The dash means
 * "this field is absent"; an unknown cell means "this was asked and nothing measured it", and a
 * reader should be able to tell those apart.
 */
export function cellText(c, unit, digits = 0) {
  if (!c || !Number.isFinite(c.lo) || !Number.isFinite(c.hi)) return "not known";
  return `${c.lo.toFixed(digits)} – ${c.hi.toFixed(digits)} ${unit}`;
}

/** Seconds as `1 h 02 min`, `4 min 10 s`, or `38 s`. */
export function duration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "–";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h) return `${h} h ${String(m).padStart(2, "0")} min`;
  if (m) return `${m} min ${String(r).padStart(2, "0")} s`;
  return `${r} s`;
}

/** Bytes as KiB or MiB. Binary units, said as such. */
export function bytes(n) {
  if (!Number.isFinite(n)) return "–";
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MiB` : `${(n / 1024).toFixed(1)} KiB`;
}

/** The first twelve characters of a digest: enough to tell two apart, short enough to read. */
export function short(digest) {
  return typeof digest === "string" ? digest.slice(0, 12) : "–";
}

/** Sensor kind of a sensor id `<recording>:<kind>`. */
export function sensorKind(id) {
  return typeof id === "string" ? id.slice(id.lastIndexOf(":") + 1) : "";
}

/** System family of a system id `<family>/<recording>`; a bare id is its own family. */
export function family(system) {
  return typeof system === "string" ? system.split("/")[0] : "";
}

/** `gnss · garmin` for `gnss/garmin-20231114T221318Z`; a bare family is left alone. */
export function systemLabel(system) {
  if (typeof system !== "string") return "";
  const [f, r] = system.split("/");
  return r ? `${f} · ${r.split("-")[0]}` : f;
}

/**
 * One colour per system family.
 *
 * ⚠️ By family, not by system id, so the two GNSS receivers in a session share a hue and are
 * told apart by label. The alternative — a colour per id — runs out at five recordings and,
 * worse, makes a receiver's colour depend on how many others were loaded with it.
 */
const FAMILY_COLOUR = Object.freeze({
  gnss: "#4aa8ff",
  odometer: "#ffaa33",
  speed: "#ff7f3f",
  stride: "#b68cff",
  "spring-mass": "#2fc48d",
  power: "#ff6fae",
  air: "#86d0ff",
  keller: "#9a9aa4",
});

export function colour(system) {
  return FAMILY_COLOUR[family(system)] ?? "#c8c8d0";
}

/**
 * Status and role colours, shared by every view so a legend can never disagree with a chart.
 *
 * ⚠️ `undecided` is amber and not red. Red would read as an error, and an undecided node is
 * the engine working correctly: it was offered solutions that did not corroborate one another
 * and said so. `declined` is the red one — a candidate disjoint from an admitted clique.
 */
export const STATUS_COLOUR = Object.freeze({
  solved: "#2fa866",
  undecided: "#c9952a",
  assumed: "#7d828c",
  held: "#565c66",
});

export const ROLE_COLOUR = Object.freeze({
  corroborating: "#2fa866",
  declined: "#d5564c",
  open: "#565c66",
});
