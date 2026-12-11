/**
 * Rows → the columns spectacular's runtime takes.
 *
 * The runtime (`runtime.js`) accepts columns in the shape its Python side sends: a
 * quantitative column is a `Float64Array` of values, a nominal one is `Uint32Array` codes into
 * a list of labels. This turns an array of row objects into that, field by field.
 *
 * ⭐ Columns rather than `data: {values: rows}`. Inline rows would also work, but spectacular
 * would then infer each field's type from the values, and a field like `stage` whose values
 * happen to look numeric ("1", "2") would be drawn as a histogram. Declaring the type here,
 * once, per field, is what stops that.
 *
 * ⚠️ A missing quantitative value is `NaN`, never `0`. spectacular skips `NaN` when it finds a
 * field's extent and draws no mark for it; a `0` would be a measurement nobody made, drawn at
 * the origin. A missing nominal value is the label `"—"`, a category of its own, so the bars
 * show how many rows lack it instead of silently dropping them from every count.
 *
 * Pure, no DOM: tested with `node --test web/src/lib/spectacular/wire.test.mjs`.
 */

/** The label a nominal column gives a row with no value. */
export const MISSING = "—";

/**
 * One quantitative column.
 *
 * `get(row)` returns the value; anything that is not a finite number becomes `NaN`.
 */
export function quantitative(rows, get) {
  const values = new Float64Array(rows.length);
  rows.forEach((row, i) => {
    const v = get(row);
    values[i] = typeof v === "number" && Number.isFinite(v) ? v : NaN;
  });
  return { type: "quantitative", values };
}

/**
 * One nominal column.
 *
 * Codes follow first appearance. ⚠️ Category *order* is not set here: a spec's
 * `fields.<f>.domain` decides it, and spectacular applies that to external columns too. Two
 * places setting the order would disagree the first time one of them changed.
 */
export function nominal(rows, get) {
  const codes = new Uint32Array(rows.length);
  const labels = [];
  const index = new Map();
  rows.forEach((row, i) => {
    const raw = get(row);
    const label = raw == null || raw === "" ? MISSING : String(raw);
    let code = index.get(label);
    if (code === undefined) {
      code = labels.length;
      labels.push(label);
      index.set(label, code);
    }
    codes[i] = code;
  });
  return { type: "nominal", codes, labels };
}

/**
 * Every column a spec needs, from a table of `{field: {type, get}}`.
 *
 * `get` defaults to reading the property of the same name.
 */
export function columns(rows, fields) {
  const out = {};
  for (const [name, def] of Object.entries(fields)) {
    const get = def.get ?? ((row) => row[name]);
    if (def.type === "quantitative") out[name] = quantitative(rows, get);
    else if (def.type === "nominal") out[name] = nominal(rows, get);
    else throw new Error(`field "${name}": type must be "quantitative" or "nominal", not ${JSON.stringify(def.type)}`);
  }
  return out;
}

/** The value of row `i` of a wire column, for tests and for reading a selection back. */
export function valueAt(column, i) {
  return column.type === "quantitative" ? column.values[i] : column.labels[column.codes[i]];
}
