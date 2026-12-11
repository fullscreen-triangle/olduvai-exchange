/**
 * The one shape every extension's report is read into, so a claim can be held against all of
 * them at once.
 *
 * # ⭐ Reading, not computing
 *
 * kage, tsuchi, geodcat-ap-plus-consumer, geodcat-ap-plus-weather and dcat-ap-plus-finance each
 * write a report: bands, outcomes that say why a value is missing, and the parts of the chain
 * each finding rests on. The witness layer **reads those reports and compares their bands**. It
 * runs no engine, fits nothing and fills no gap. Where a report says nothing about a facet, the
 * statement list says nothing about it either, and the page shows that as silence.
 *
 * ⚠️ That is why an adapter never turns a point into a band, nor a band into a point. A report
 * that gives a band is carried as that band, and a report that gives only a sentence is carried
 * as a sentence with no band (`band: null`), which can never support or contradict anything.
 *
 * # The statement
 *
 * ```text
 * {
 *   id       unique across one reading of files ("s1", "s2", …), set by `adapters/index.js`
 *   graph    the file it was read from (the name the participant dropped)
 *   holder   { extension, engine }  — who wrote it: "kage", "kage 0.0.0"
 *   facet    place | time | phenomenon | quantity | playback | grid | area
 *   subject  what the band is about: "absolute latitude", "air_temperature", "hail", …
 *   band     facet-specific (below), or null when the report gives words only
 *   time     an instant or window the statement holds at, when the report gives one
 *   place    a disc the statement holds at, when the report gives one
 *   sensors  the independence key: two statements sharing any entry are one source
 *   basis    stated | supplied | derived — a "stated" statement is shown and never counted
 *   role     admitted | carried — a "carried" band (an undecided node's hull) may contradict
 *            a claim and never supports one
 *   status   the extension's own word for it ("present", "solved", "refused", …)
 *   text     the extension's own sentence, verbatim where it wrote one
 * }
 * ```
 *
 * Bands by facet:
 *
 * | facet | band |
 * |---|---|
 * | `place` | `{ kind: "disc", latitude, longitude, radius_m }` or `{ kind: "abs-latitude", lo, hi }` |
 * | `time` | `{ start, end }`, seconds since the Unix epoch (UTC) |
 * | `phenomenon` | `{ phenomenon, occurred, disc, window }` — a decided yes/no over a disc and window |
 * | `quantity` | `{ lo, hi, unit }` |
 * | `playback` | `{ lo, hi }` — times faster than real time |
 * | `grid` | `{ lo, hi }`, Hz — the nominal frequency of the mains grid |
 * | `area` | `{ area, status }` — a named region and the extension's verdict on it |
 *
 * # ⭐ The independence key
 *
 * Every extension says which findings are not independent, each in its own words: kage and
 * tsuchi list **chain parts** (`image_sensor`, `microphone`, `mains_supply`, …), the consumer
 * and the weather tools list **sensors** (a model run is one sensor). Both become strings in
 * `sensors`. Chain parts are scoped to the recording they belong to — `"<sha256>#microphone"` —
 * because two different files' microphones are two microphones, while kage's flicker and
 * tsuchi's hum read from **one** file both rest on that file's `mains_supply`, and the shared
 * key makes them one source, as kage's README says of that coupling.
 */

/** The facets a claim can be held against. */
export const FACETS = Object.freeze([
  "place",
  "time",
  "phenomenon",
  "quantity",
  "playback",
  "grid",
  "area",
]);

/** What a facet is, in the words the page prints beside it. */
export const FACET_LABEL = Object.freeze({
  place: "where",
  time: "when",
  phenomenon: "what happened",
  quantity: "how much",
  playback: "how fast it plays",
  grid: "which mains grid",
  area: "which region",
});

/** The order of strength of a basis: README §1.1 of geodcat-ap-plus-consumer. */
export const BASES = Object.freeze(["stated", "supplied", "derived"]);

/** Raised by an adapter for a shape it does not read. The message is the sentence the page shows. */
export class ShapeError extends Error {
  constructor(message) {
    super(message);
    this.name = "ShapeError";
  }
}

/**
 * Build a statement, checking the fields every consumer relies on.
 *
 * ⚠️ Throws on a malformed statement rather than repairing it: an adapter that produced one has
 * a bug, and a statement with a quietly defaulted band would be counted as evidence.
 */
export function statement({
  graph,
  holder,
  facet,
  subject,
  band = null,
  time = null,
  place = null,
  sensors = [],
  basis = "derived",
  role = "admitted",
  status = null,
  text = "",
}) {
  if (!FACETS.includes(facet)) throw new Error(`unknown facet ${JSON.stringify(facet)}`);
  if (!BASES.includes(basis)) throw new Error(`unknown basis ${JSON.stringify(basis)}`);
  if (role !== "admitted" && role !== "carried") throw new Error(`unknown role ${JSON.stringify(role)}`);
  if (!holder || typeof holder.extension !== "string") throw new Error("a statement needs a holder");
  return Object.freeze({
    id: null,
    graph: String(graph ?? ""),
    holder: Object.freeze({ extension: holder.extension, engine: holder.engine ?? holder.extension }),
    facet,
    subject: String(subject ?? ""),
    band,
    time,
    place,
    sensors: Object.freeze([...new Set(sensors.map(String))].sort()),
    basis,
    role,
    status,
    text: String(text ?? ""),
  });
}

/**
 * An instant or window as seconds since the epoch.
 *
 * Accepts a number (already seconds) or an RFC 3339 string. Returns `null` for anything else:
 * ⚠️ a time the report does not give is absent, never "now".
 */
export function seconds(t) {
  if (typeof t === "number" && Number.isFinite(t)) return t;
  if (typeof t !== "string" || !t.trim()) return null;
  // A bare date-time without a zone is local to somebody; the reports here all write zones,
  // and one that does not is not guessed at.
  if (!/(Z|[+-]\d\d:?\d\d)$/i.test(t.trim())) return null;
  const ms = Date.parse(t);
  return Number.isFinite(ms) ? ms / 1000 : null;
}

/** A window `{start, end}` in seconds, or `null` when either end is missing or reversed. */
export function window(start, end) {
  const a = seconds(start);
  const b = seconds(end);
  if (a == null || b == null || b < a) return null;
  return { start: a, end: b };
}

/** A disc band, or `null` when the coordinates are not numbers. */
export function disc(latitude, longitude, radius_m = 0) {
  if (![latitude, longitude, radius_m].every(Number.isFinite)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || radius_m < 0) return null;
  return { kind: "disc", latitude, longitude, radius_m };
}

/** `[lo, hi]`, `{lower, upper}`, `{lo, hi}` or `{low, high}` → `{lo, hi}`, or `null`. */
export function interval(b) {
  if (b == null) return null;
  let lo;
  let hi;
  if (Array.isArray(b)) [lo, hi] = b;
  else if ("lower" in b) ({ lower: lo, upper: hi } = b);
  else if ("lo" in b) ({ lo, hi } = b);
  else if ("low" in b) ({ low: lo, high: hi } = b);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) return null;
  return { lo, hi };
}

/** The holder of a report from its `engine` string: `"kage 0.0.0"` → `{extension: "kage", …}`. */
export function holderOf(engine, fallback) {
  const s = typeof engine === "string" ? engine : engine?.name ? `${engine.name} ${engine.version ?? ""}`.trim() : "";
  return { extension: s.split(/\s+/)[0] || fallback, engine: s || fallback };
}
