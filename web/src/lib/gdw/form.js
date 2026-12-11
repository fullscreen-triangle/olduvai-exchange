/**
 * A form for any tool's inputs, built from the manifest.
 *
 * Ported from the extension's `ui/src/client/form.ts`. ⭐ The form is derived, never written per
 * tool: the manifest names each slot's kind, unit and typical range, so the 45 tools need one form
 * builder rather than 45 forms, and a tool added to the engine appears here with no change.
 *
 * ⚠️ The prefill sits near the middle of each slot's **typical** range. The manifest says of
 * `typical` that it is "for forms and tests, never a limit" — so the prefill is a starting point to
 * overwrite, and the engine, not the form, says what a value may be.
 */

const round = (x) => Number(x.toPrecision(6));

/** One field per input slot; a quantity field holds both of its K1 slots. */
export function formFor(tool) {
  return tool.inputs.map((slot) => {
    switch (slot.kind) {
      case "quantity": {
        const [a, b] = slot.typical;
        const mid = (a + b) / 2;
        const half = (b - a) / 40;
        return {
          kind: "quantity",
          slot,
          k1: [slot.k1[0], slot.k1[1]],
          low: round(mid - half),
          high: round(mid + half),
          point: false,
        };
      }
      case "point":
        return {
          kind: "point",
          slot,
          k1: [slot.k1[0]],
          value: Math.round((slot.typical[0] + slot.typical[1]) / 2),
        };
      case "boolean":
        return { kind: "boolean", slot, k1: [slot.k1[0]], value: false };
      case "term":
        return { kind: "term", slot, k1: [slot.k1[0]], value: slot.terms?.[0] ?? "" };
      case "list":
        return { kind: "json", slot, k1: [slot.k1[0]], text: "[]" };
      default:
        return { kind: "json", slot, k1: [slot.k1[0]], text: "" };
    }
  });
}

/**
 * The inputs of one record from a form. ⚠️ JSON that does not parse is left out rather than
 * guessed at, so the engine reports the slot `absent` in its own words; the parse error is
 * returned beside it so the page can say which field it was.
 */
export function inputsOf(fields) {
  const inputs = {};
  const errors = [];
  for (const f of fields) {
    switch (f.kind) {
      case "quantity":
        inputs[f.k1[0]] = Number(f.low);
        inputs[f.k1[1]] = Number(f.point ? f.low : f.high);
        break;
      case "point":
        inputs[f.k1[0]] = Number(f.value);
        break;
      case "boolean":
      case "term":
        inputs[f.k1[0]] = f.value;
        break;
      case "json":
        if (String(f.text).trim() === "") break;
        try {
          inputs[f.k1[0]] = JSON.parse(f.text);
        } catch (e) {
          errors.push(`${f.slot.slot}: ${e.message}`);
        }
        break;
    }
  }
  return { inputs, errors };
}
