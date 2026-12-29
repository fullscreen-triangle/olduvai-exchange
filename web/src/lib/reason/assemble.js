/**
 * Assemble a run-time extension for a reason: bind each of its slots through the registry.
 *
 * # ⭐ What comes out
 *
 * An extension in the form of contract K6: a profile's slots, each either `stated` or
 * `derived by <entry>.<tool>`, and the tools it uses. It differs from an extension in a
 * repository in one way: **it is generated for one reason at one place on one day, and it is
 * not kept.** What is kept is the record of the run (`run.js:record`).
 *
 * # How a slot is bound
 *
 * - `stated`: to whoever states it. Nothing to decide.
 * - `reading`: the weather extension's `covering` tool is asked which catalogued datasets
 *   cover the place, the window and the variable. The first that covers **and has a reader**
 *   is bound. ⚠️ Two different failures are kept apart: *nothing in the catalogue covers
 *   this*, and *a dataset covers it and nothing here reads it*. They need different work.
 * - `derived` / `estimated`: the tool is looked up among mounted entries. A tool declared by
 *   an entry that is not mounted leaves the slot open, naming the entry.
 *
 * A slot that could not be bound is `open` with what it `needs`. Slots that take an open
 * slot are open too, and say which; that is decided when the run is filled, since it depends
 * on what the readings turn out to hold.
 *
 * No network and no clock here: `gdw` is the wrapped weather engine, `asOf` is given.
 */

import { catalogueRows, DATASETS } from "../registry/catalogue.js";
import { EXTENSIONS, declaredBy, findTool } from "../registry/extensions.js";
import { addDays } from "./series.js";

const stamp = (date) => `${date}T00:00:00Z`;

/** The window a reading slot is asked over: all of the record, the last `years`, or `since` a date. */
export function windowOf(slot, asOf) {
  return { from: slot.years ? addDays(asOf, -Math.round(slot.years * 365.25)) : slot.since ?? null, to: asOf };
}

/**
 * `reason` from `reasons.js`; `place` `{latitude, longitude}`; `asOf` `YYYY-MM-DD`; `params`
 * the reason's parameters; `gdw` the wrapped weather engine or `null`.
 */
export function assemble(reason, { place, asOf, params, gdw, datasets = DATASETS }) {
  const rows = catalogueRows(asOf, datasets);
  const used = new Map();
  const slots = reason.slots.map((s) => {
    const base = { slot: s.slot, role: s.role, unit: s.unit ?? null, doc: s.doc ?? null, optional: !!s.optional };

    if (s.role === "stated") {
      return { ...base, status: "bound", binding: { kind: "stated", by: s.by } };
    }

    if (s.role === "reading") {
      const window = windowOf(s, asOf);
      if (!gdw) {
        return { ...base, variable: s.variable, window, status: "open", needs: "the weather extension's `covering` tool, to choose a dataset; its engine is not loaded" };
      }
      const claim = {
        latitude: place.latitude,
        longitude: place.longitude,
        radius: reason.radius_m,
        start: stamp(window.from ?? "1900-01-01"),
        end: stamp(asOf),
        variables: [s.variable],
      };
      const out = gdw.evaluate("covering", { claim, catalogue: rows });
      if (out.refused) {
        return { ...base, variable: s.variable, window, status: "open", needs: "an answer from `covering`", sentence: out.refused };
      }
      const covering = out.values.covering;
      const readers = covering.map((id) => datasets.find((d) => d.id === id)).filter((d) => d?.reader);
      const readable = readers[0];
      if (!covering.length) {
        return { ...base, variable: s.variable, window, covering, status: "open", needs: `a dataset in the catalogue that covers this place and window for ${s.variable}` };
      }
      if (!readable) {
        return { ...base, variable: s.variable, window, covering, status: "open", needs: `a reader for ${covering.join(" or ")}: it covers this, and nothing here fetches its readings` };
      }
      return {
        ...base,
        variable: s.variable,
        window,
        covering,
        status: "bound",
        // ⭐ A slot that says `all` takes every dataset that covers it and can be read, not the
        // first: two satellites reading the same quantity at different hours are two samples
        // of one cycle, and choosing one would throw the other away.
        binding: {
          kind: "dataset",
          dataset: readable.id,
          ...(s.all && readers.length > 1 ? { datasets: readers.map((d) => d.id) } : {}),
          entry: "geodcat-ap-plus-consumer",
          chosen_by: "geodcat-ap-plus-weather.covering",
        },
      };
    }

    // derived, estimated
    const found = findTool(s.tool, s.entry ?? null);
    // `of` and `harmonics` say which column of a derived series a cycle is fitted to, and as
    // how many waves; they are the reason's, and travel with the slot.
    const inputs = { takes: s.takes, with: s.with ?? {}, ...(s.uses ? { uses: s.uses } : {}), ...(s.of ? { of: s.of } : {}), ...(s.harmonics ? { harmonics: s.harmonics } : {}) };
    if (!found) {
      const owner = declaredBy(s.tool);
      return {
        ...base,
        ...inputs,
        class: s.class ?? null,
        status: "open",
        needs: owner ? `${owner.label} (${owner.id}) to be mounted: it declares \`${s.tool}\`` : `a registered tool named \`${s.tool}\``,
      };
    }
    used.set(`${found.entry.id}.${found.tool.name}`, { entry: found.entry.id, ...found.tool });
    // A tool of the exchange that asks an engine for its bands brings that engine's tool in.
    for (const asked of found.tool.asks ?? []) {
      const a = findTool(asked);
      if (a) used.set(`${a.entry.id}.${a.tool.name}`, { entry: a.entry.id, ...a.tool });
    }
    return { ...base, ...inputs, class: s.class ?? null, status: "bound", binding: { kind: "tool", entry: found.entry.id, tool: found.tool.name } };
  });

  if (slots.some((s) => s.binding?.kind === "dataset")) {
    const c = findTool("covering");
    used.set(`${c.entry.id}.covering`, { entry: c.entry.id, ...c.tool });
  }

  return {
    name: reason.id,
    generated_for: { reason: reason.id, place: { latitude: place.latitude, longitude: place.longitude }, as_of: asOf, params },
    kept: false,
    slots,
    tools: [...used.values()],
    datasets: [...new Set(slots.filter((s) => s.binding?.kind === "dataset").flatMap((s) => s.binding.datasets ?? [s.binding.dataset]))],
    entries: EXTENSIONS.filter((e) => [...used.values()].some((t) => t.entry === e.id) || (e.id === "geodcat-ap-plus-consumer" && slots.some((s) => s.binding?.kind === "dataset"))).map((e) => e.id),
  };
}

const ident = (text) => text.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const camel = (text) => text.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join("");

/**
 * The assembled extension as a declaration, in the form the extensions write theirs
 * (`terrain.art`, `weather.art`): tools, then one shape with its slots.
 *
 * ⚠️ For reading. It is not compiled by anything and is not written to disk: the extension
 * lasts as long as the run.
 */
export function artText(extension) {
  const g = extension.generated_for;
  const out = [
    `# Run-time extension. Generated for the reason \`${g.reason}\` at ${g.place.latitude.toFixed(5)}, ${g.place.longitude.toFixed(5)} as of ${g.as_of}.`,
    "# It is assembled from registered extensions and is not kept; the record of the run is.",
    "",
    `profile ${ident(extension.name)} {`,
    "  base geodcat",
    `  prefix ox = "https://exchange.groupbench.com/ns/reason/${extension.name}/"`,
    "}",
    "",
  ];
  for (const t of extension.tools) {
    out.push(`# Asks: ${t.question}`);
    out.push(`tool ${ident(t.name)} {`);
    out.push(`  of "${t.entry}"`);
    out.push(`  takes {${t.takes.join(", ")}}`);
    out.push(`  gives {${t.gives.join(", ")}}`);
    out.push("}", "");
  }
  out.push(`shape ${camel(extension.name)} iri ox:${camel(extension.name)} {`);
  const width = Math.max(...extension.slots.map((s) => s.slot.length));
  for (const s of extension.slots) {
    const name = s.slot.padEnd(width);
    const unit = s.unit ? ` unit "${s.unit}"` : "";
    let how;
    if (s.status === "open") how = `open needs "${s.needs.replace(/"/g, "'")}"`;
    else if (s.binding.kind === "stated") how = `stated by ${s.binding.by}`;
    else if (s.binding.kind === "dataset") how = `stated by dataset ${(s.binding.datasets ?? [s.binding.dataset]).map(ident).join(" and ")} chosen by covering`;
    else how = `derived by ${ident(s.binding.tool)}(${[...Object.values(s.takes), ...Object.values(s.uses ?? {}).map((v) => `${v}?`), ...Object.entries(s.with ?? {}).map(([k, v]) => `${k}=${v}`)].join(", ")})`;
    out.push(`  slot ${name} : ${how}${unit}${s.optional ? " optional" : ""}`);
  }
  out.push("}");
  return out.join("\n");
}
