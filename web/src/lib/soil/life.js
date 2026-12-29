/**
 * What the life in a soil can make from what the soil holds: the stated basis and the
 * situation, for the microbiology extension to complete.
 *
 * # ⭐ Three bases, kept apart as the extension keeps them
 *
 * - **Stated**: a network of reactions (`REACTIONS`). These are the steps soil microbiology
 *   describes soils as carrying out: decay, the turns of the nitrogen cycle, the making and
 *   the burning of methane. They are written here, by the exchange, in the extension's
 *   exchange format. ⚠️ They are **not a model of this soil's organisms**. No sample was
 *   taken; which organisms live here is not known. `by` names the kind of organism known to
 *   carry a step out, as a class, never as a finding.
 * - **Supplied**: the situation (`situationOf`): which compounds are present, read from the
 *   soil maps and from how wet the ground runs. Each seed says what it rests on.
 * - **Derived**: the scope, the extension's (`lib/mbi/engine.js`): which compounds can be
 *   made, in how many steps, by which reaction first.
 *
 * # ⚠️ What "can be made" does and does not say
 *
 * It says every input of some chain of steps is present. It says nothing of how fast, how
 * much, or whether the organisms are there.
 *
 * And the extension's network cannot say that a compound **stops** a reaction, only that one
 * is needed. Oxygen stops fermentation, methane-making and the reduction of nitrate. So that
 * knowledge is applied before the extension is asked: a step marked `without: "oxygen"` is
 * left out of the network when oxygen is among the seeds (`networkFor`). ⚠️ That is the
 * exchange's doing and a simplification: a drained soil still has airless crumbs in which
 * those steps run.
 *
 * No network and no engine here.
 */

/** Above this share of the pores filled with water, air no longer reaches into the soil. */
export const WATERLOGGED = 0.9;

const SOLIDS_DENSITY = 2.65; // kg/dm³

/**
 * The steps, as `{id, label, by, makes, from, without?}`. Stoichiometry is by presence
 * (every input needed, every output made): the scope asks which compounds, not how much.
 */
export const REACTIONS = Object.freeze([
  { id: "decay-with-air", label: "decay in air (respiration)", by: "decomposers", from: ["organic_carbon", "oxygen"], makes: ["carbon_dioxide", "water"] },
  { id: "ammonification", label: "release of ammonium from organic matter", by: "decomposers", from: ["organic_nitrogen", "water"], makes: ["ammonium"] },
  { id: "nitritation", label: "oxidation of ammonium to nitrite", by: "ammonia oxidisers", from: ["ammonium", "oxygen"], makes: ["nitrite", "water"] },
  { id: "nitratation", label: "oxidation of nitrite to nitrate", by: "nitrite oxidisers", from: ["nitrite", "oxygen"], makes: ["nitrate"] },
  { id: "nitrogen-fixation", label: "fixing of nitrogen from the air", by: "free-living nitrogen fixers", from: ["dinitrogen", "organic_carbon"], makes: ["ammonium"] },
  { id: "methane-oxidation", label: "burning of methane", by: "methane oxidisers", from: ["methane", "oxygen"], makes: ["carbon_dioxide", "water"] },
  { id: "phosphate-release", label: "release of phosphate from the soil's store", by: "phosphate solubilisers", from: ["extractable_phosphorus", "organic_carbon"], makes: ["phosphate"] },
  { id: "fermentation", label: "fermentation of organic matter", by: "fermenters", from: ["organic_carbon", "water"], makes: ["acetate", "hydrogen", "carbon_dioxide"], without: "oxygen" },
  { id: "nitrate-reduction", label: "reduction of nitrate to nitrite", by: "denitrifiers", from: ["nitrate", "organic_carbon"], makes: ["nitrite", "carbon_dioxide"], without: "oxygen" },
  { id: "nitrite-reduction", label: "reduction of nitrite to nitrous oxide", by: "denitrifiers", from: ["nitrite", "organic_carbon"], makes: ["nitrous_oxide", "carbon_dioxide"], without: "oxygen" },
  { id: "nitrous-oxide-reduction", label: "reduction of nitrous oxide to nitrogen", by: "denitrifiers", from: ["nitrous_oxide", "organic_carbon"], makes: ["dinitrogen", "carbon_dioxide"], without: "oxygen" },
  { id: "methane-from-acetate", label: "making of methane from acetate", by: "methane makers", from: ["acetate"], makes: ["methane", "carbon_dioxide"], without: "oxygen" },
  { id: "methane-from-hydrogen", label: "making of methane from hydrogen", by: "methane makers", from: ["hydrogen", "carbon_dioxide"], makes: ["methane", "water"], without: "oxygen" },
]);

/** What a compound is called in a sentence. */
export const NAMES = Object.freeze({
  organic_carbon: "organic carbon",
  organic_nitrogen: "organic nitrogen",
  extractable_phosphorus: "extractable phosphorus",
  water: "water",
  oxygen: "oxygen",
  dinitrogen: "nitrogen gas",
  carbon_dioxide: "carbon dioxide",
  ammonium: "ammonium",
  nitrite: "nitrite",
  nitrate: "nitrate",
  nitrous_oxide: "nitrous oxide",
  phosphate: "phosphate",
  acetate: "acetate",
  hydrogen: "hydrogen",
  methane: "methane",
});

/**
 * The network handed to the extension for a set of seeds, in its exchange format.
 * A step that a seed stops is left out; `left_out` lists those steps.
 */
export function networkFor(seeds) {
  const present = new Set(seeds);
  const kept = REACTIONS.filter((r) => !r.without || !present.has(r.without));
  return {
    network: {
      reactions: kept.map((r) => ({
        id: r.id,
        stoichiometry: Object.fromEntries([...r.from.map((c) => [c, -1]), ...r.makes.filter((c) => !r.from.includes(c)).map((c) => [c, 1])]),
        direction: "forward",
        owner: r.by,
      })),
    },
    left_out: REACTIONS.filter((r) => !kept.includes(r)).map((r) => r.id),
  };
}

/**
 * The situation of a stratum: which compounds are present, each with what it rests on.
 *
 * - `column`: the soil column (`lib/soil/soil.js:columnOf`), for organic carbon, nitrogen and
 *   bulk density of the stratum from `top` cm.
 * - `phosphorus`: `{value, low, high}` of extractable phosphorus for the place's cell, or `null`.
 * - `moisture`: `{now, low, high, days, waterlogged_days}` in m³ per m³ for the layer that
 *   holds the stratum, or `null` when how wet the ground runs was not read.
 * - `flooded`: ask for the situation as if the pores were full, whatever was read.
 *
 * A compound whose map allows zero (its low end is not above zero) is still a seed when its
 * middle value is above zero, and says so. Returns `{seeds: [{compound, present, rests_on}],
 * aerated, saturation, porosity}`; `aerated` is `null` when wetness was not read and
 * `flooded` was not asked for, and then oxygen is taken to be present, which is said.
 */
export function situationOf({ column, phosphorus = null, moisture = null, top = 0, flooded = false }) {
  const by = Object.fromEntries((column ?? []).map((p) => [p.property, p]));
  const at = (id) => by[id]?.depths.find((d) => d.top === top) ?? null;
  const carbon = at("soc");
  const nitrogen = at("nitrogen");
  const density = at("bdod");
  const porosity = density?.mid != null ? Math.max(0.05, 1 - density.mid / SOLIDS_DENSITY) : null;
  const saturation = moisture && porosity ? Math.min(1, moisture.now / porosity) : null;
  const aerated = flooded ? false : saturation == null ? null : saturation < WATERLOGGED;
  const range = (d, unit) => (d ? `${d.mid} ${unit} (${d.low} to ${d.high}) at ${d.top} to ${d.bottom} cm, by the soil map` : "not given by the soil map");
  const seeds = [
    { compound: "organic_carbon", present: !!carbon && carbon.mid > 0, rests_on: range(carbon, "g/kg") },
    { compound: "organic_nitrogen", present: !!nitrogen && nitrogen.mid > 0, rests_on: range(nitrogen, "g/kg") },
    {
      compound: "extractable_phosphorus",
      present: !!phosphorus && phosphorus.value > 0,
      rests_on: phosphorus ? `${phosphorus.value.toFixed(1)} ppm (${phosphorus.low.toFixed(1)} to ${phosphorus.high.toFixed(1)}) in the place's cell, by the 30 m map` : "not read",
    },
    {
      compound: "water",
      present: flooded || !moisture || moisture.now > 0,
      rests_on: flooded ? "taken as full, to ask what flooding would change" : moisture ? `${moisture.now.toFixed(3)} m³ of water per m³ of soil on the day asked for, by a weather model` : "not read; soil is taken to hold some water",
    },
    {
      compound: "oxygen",
      present: aerated !== false,
      rests_on: flooded
        ? "absent: the pores are taken as full of water"
        : saturation == null
          ? "how wet the soil is was not read; air is taken to reach it"
          : `the pores are ${Math.round(saturation * 100)}% full of water, ${aerated ? "so air reaches in" : `at or above the ${Math.round(WATERLOGGED * 100)}% at which it no longer does`}`,
    },
    { compound: "dinitrogen", present: aerated !== false, rests_on: aerated === false ? "absent with the air" : "four fifths of the air in the pores" },
    { compound: "carbon_dioxide", present: true, rests_on: "in the soil's air and dissolved in its water" },
  ];
  return { seeds, aerated, saturation, porosity };
}

/**
 * A scope set out for a reader: every compound of the network, whether it is a seed, can be
 * made (with its generation and the step that first makes it) or cannot.
 */
export function setOut(scope, seeds) {
  const given = new Set(seeds);
  const all = new Set([...Object.keys(NAMES)]);
  const step = Object.fromEntries(REACTIONS.map((r) => [r.id, r]));
  return [...all].map((compound) => {
    if (given.has(compound)) return { compound, name: NAMES[compound], status: "present", generation: 0 };
    const g = scope.generation[compound];
    if (g == null) return { compound, name: NAMES[compound], status: "cannot", generation: null };
    const [id] = scope.witness[compound] ?? [];
    return { compound, name: NAMES[compound], status: "can", generation: g, step: id, label: step[id]?.label ?? id, by: step[id]?.by ?? null };
  });
}
