/**
 * Selecting bands by a range: possible, certain, excluded.
 *
 * A reading with a band `[low, high]` and a selected range `[a, b]` stand in one of three
 * relations, and a brush has to say which it means:
 *
 * - **possible**: the band and the range share a value (`low <= b` and `high >= a`).
 * - **certain**: the whole band lies in the range (`low >= a` and `high <= b`).
 * - **excluded**: they share nothing (`high < a` or `low > b`).
 *
 * Every certain band is also possible. These are relations between sets. They are not
 * confidence levels, and they say nothing about whether a reading is right.
 *
 * ⚠️ A band with an end missing, or with its ends the wrong way round, is **unknown**, and
 * is in none of the three. Counting it as excluded would say the reading lies outside the
 * range, which nobody found.
 *
 * spectacular's `interval` view brushes by overlap, which is "possible". The other two are
 * applied from here, through `Handle.select(keys)`.
 *
 * Pure. Tests: `node --test web/src/lib/science/science.test.mjs`.
 */

export const MODES = Object.freeze(["possible", "certain", "excluded"]);

const finite = (x) => typeof x === "number" && Number.isFinite(x);

/**
 * How the band `[low, high]` stands to the range `[a, b]`: `"certain"`, `"possible"` (shares
 * a value but is not contained), `"excluded"` or `"unknown"`.
 */
export function membership(low, high, a, b) {
  if (!finite(low) || !finite(high) || low > high) return "unknown";
  if (!finite(a) || !finite(b) || a > b) return "unknown";
  if (high < a || low > b) return "excluded";
  if (low >= a && high <= b) return "certain";
  return "possible";
}

/** Whether a relation found by `membership` is selected under `mode`. */
export function selectedUnder(relation, mode) {
  if (mode === "possible") return relation === "possible" || relation === "certain";
  if (mode === "certain") return relation === "certain";
  if (mode === "excluded") return relation === "excluded";
  throw new Error(`mode must be one of ${MODES.join(", ")}, not ${JSON.stringify(mode)}`);
}

/**
 * The keys of the rows selected by a range under a mode, and the count in each relation.
 *
 * `get` names the fields: `{low, high, key}`.
 */
export function selectBands(rows, get, [a, b], mode) {
  const keys = [];
  const counts = { certain: 0, possible: 0, excluded: 0, unknown: 0 };
  for (const row of rows) {
    const relation = membership(row[get.low], row[get.high], a, b);
    counts[relation] += 1;
    if (selectedUnder(relation, mode)) keys.push(String(row[get.key]));
  }
  return { keys, counts };
}

const wrap = (x, period) => ((x % period) + period) % period;

/**
 * The same relation for arcs of a circle (aspect, azimuth, time of day).
 *
 * An arc runs from `low` clockwise to `high`, so `[350, 10]` is the twenty degrees through
 * north. An arc whose ends are equal is a single direction; the whole circle is written
 * `[0, period]`.
 */
export function arcMembership(low, high, a, b, period = 360) {
  if (![low, high, a, b].every(finite) || !(period > 0)) return "unknown";
  const length = (from, to) => (to - from >= period ? period : wrap(to - from, period));
  const bandLength = length(low, high);
  const rangeLength = length(a, b);
  // Where the band starts, measured clockwise from the start of the range.
  const offset = wrap(low - a, period);
  if (offset + bandLength <= rangeLength) return "certain";
  const reverse = wrap(a - low, period);
  if (offset <= rangeLength || reverse <= bandLength) return "possible";
  return "excluded";
}
