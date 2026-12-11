/**
 * Weather profiles: what a grower needs the weather to do, written as a schema.
 *
 * # ⭐ What a profile is
 *
 * *"Weather for wheat production in Botswana"* is not a forecast. It is a **schema**: a place, a
 * season divided into stages, and for each stage the conditions the crop needs — *no frost at
 * flowering*, *no heat above 32 °C at anthesis*, *leaves not wet for long during tillering*.
 * A report is then the **projection** of a forecast onto that schema: every requirement, every
 * hour of the forecast that falls in its stage, and a verdict per hour.
 *
 * In the terms of the W3C Profiles Vocabulary, a profile here is a `prof:Profile` of the weather
 * extension: it narrows which of the extension's tools and slots matter, and constrains their
 * values. `profileTurtle` writes it that way — the profile, its resource descriptors, and one SHACL
 * node shape per requirement — so a catalogue that knows DCAT-AP-PLUS can hold it, and a SHACL
 * processor can test a run of the extension against it without this code.
 *
 * # ⚠️ Every threshold here is a template default, not a citation
 *
 * The crop templates carry numbers — 0 °C at flowering, 32 °C at anthesis, 1–4 m/s for spraying —
 * because an empty form is not a usable starting point. They are **asserted** values of the sort an
 * agronomy extension leaflet gives, and they are marked so on every requirement (`basis`) and on
 * the page. They are not cited here, they are not tuned to a cultivar, and the stage lengths are
 * typical rather than measured for any field. The grower or their agronomist edits them; the report
 * says which values it was run against.
 *
 * ⚠️ Writing a reference beside each number would have looked more authoritative and been less
 * honest: the values were chosen as plausible defaults, and a citation would claim a provenance
 * they do not have.
 *
 * # ⭐ Measures go through the engine where the engine has a tool
 *
 * A requirement names a **measure**. Some measures are forecast variables read as they come
 * (air temperature, relative humidity, precipitation). The others are answered by the weather
 * engine from those bands: dew point and its depression, wet-bulb temperature, apparent
 * temperature, and the wind at the height of the crop. `MEASURES` names the tool for each, so a
 * reader can see which numbers the engine derived and which the provider asserted.
 */

import { toSI } from "./units.js";

/** The weather extension's namespace, and the sub-namespace profiles are written in. */
export const WX = "https://w3id.org/nfdi-de/dcat-ap-plus/weather/";
export const WXP = `${WX}profile/`;

/** The schema version of the profile JSON. Bump it when a field changes meaning. */
export const PROFILE_VERSION = 1;

// ---------------------------------------------------------------------------
// Measures
// ---------------------------------------------------------------------------

/**
 * What a requirement can measure.
 *
 * `source` measures are forecast variables. `tool` measures are answered by the engine: `tool` is
 * the engine tool, `slot` its output slot, and `inputs` names which forecast variables and which
 * profile settings fill its input slots. `minus` makes a difference of two slots
 * (`temperature − dew_point`), computed as interval subtraction — see `report.js` for why that is
 * conservative.
 *
 * `units` are the display units a threshold may be typed in; the first is the default.
 */
export const MEASURES = Object.freeze({
  temperature: {
    label: "Air temperature at 2 m",
    source: "temperature",
    slot: "temperature",
    units: ["°C", "K"],
  },
  relative_humidity: {
    label: "Relative humidity at 2 m",
    source: "relative_humidity",
    slot: "relative_humidity",
    units: ["%"],
  },
  precipitation: {
    label: "Precipitation in the hour",
    source: "precipitation",
    slot: "precipitation",
    units: ["mm"],
  },
  wind_speed: {
    label: "Wind at 10 m",
    source: "wind_speed",
    slot: "wind_speed",
    units: ["m/s", "km/h"],
  },
  dew_point: {
    label: "Dew point",
    tool: "dew-point",
    slot: "dew_point",
    units: ["°C", "K"],
  },
  dew_point_depression: {
    label: "Air temperature minus dew point",
    tool: "dew-point",
    slot: "dew_point",
    minus: true,
    // A difference of temperatures: K and °C intervals are the same size, so both read alike.
    units: ["K"],
  },
  wet_bulb_temperature: {
    label: "Wet-bulb temperature",
    tool: "wet-bulb-temperature",
    slot: "wet_bulb_temperature",
    units: ["°C", "K"],
  },
  apparent_temperature: {
    label: "Apparent temperature in the shade",
    tool: "apparent-temperature",
    slot: "apparent_temperature",
    units: ["°C", "K"],
  },
  wind_at_crop: {
    label: "Wind at crop height",
    tool: "wind-at-height",
    slot: "target_wind_speed",
    units: ["m/s", "km/h"],
  },
});

/** The comparisons a requirement can make. */
export const OPS = Object.freeze({
  "at-most": "at most",
  "at-least": "at least",
  between: "between",
});

// ---------------------------------------------------------------------------
// Crop templates
// ---------------------------------------------------------------------------

const ASSERTED = "asserted: template default, not a cited value — set your own";

/**
 * Starting points for a profile. ⚠️ See the module header: stage lengths and thresholds are
 * template defaults. `sowing` is month-day by hemisphere, the usual sowing time for a rainfed or
 * (for wheat) irrigated winter crop at low latitudes; it is a default for the date field and
 * nothing else.
 */
export const CROPS = Object.freeze({
  wheat: {
    label: "Wheat",
    commodity: "wheat",
    aliases: ["wheat", "winter wheat", "spring wheat"],
    sowing: { south: "05-15", north: "10-15" },
    irrigated: true,
    // A ripening crop is short; a field of wheat is rougher than mown grass and smoother than maize.
    settings: { crop_height_m: 0.9, roughness_length_m: [0.05, 0.12], measurement_height_m: 10 },
    stages: [
      { key: "establishment", label: "Establishment", start_day: 0, end_day: 25 },
      { key: "tillering", label: "Tillering", start_day: 25, end_day: 55 },
      { key: "stem-extension", label: "Stem extension", start_day: 55, end_day: 75 },
      { key: "heading-flowering", label: "Heading and flowering", start_day: 75, end_day: 95 },
      { key: "grain-fill", label: "Grain fill", start_day: 95, end_day: 125 },
      { key: "ripening-harvest", label: "Ripening and harvest", start_day: 125, end_day: 145 },
    ],
    requirements: [
      {
        id: "no-frost-at-flowering",
        label: "No frost at heading and flowering",
        measure: "temperature",
        stages: ["heading-flowering"],
        op: "at-least",
        threshold: { lo: 0, unit: "°C" },
        why: "Frost at heading and flowering kills florets, so the ear sets fewer grains.",
      },
      {
        id: "no-heat-at-flowering",
        label: "No heat at flowering",
        measure: "temperature",
        stages: ["heading-flowering"],
        op: "at-most",
        threshold: { hi: 32, unit: "°C" },
        why: "Heat at anthesis makes pollen sterile.",
      },
      {
        id: "no-heat-in-grain-fill",
        label: "No heat in grain fill",
        measure: "temperature",
        stages: ["grain-fill"],
        op: "at-most",
        threshold: { hi: 34, unit: "°C" },
        why: "Heat shortens grain fill, and the grain is lighter.",
      },
      {
        id: "leaves-dry",
        label: "Leaves not wet with dew",
        measure: "dew_point_depression",
        stages: ["tillering", "stem-extension", "heading-flowering", "grain-fill"],
        op: "at-least",
        threshold: { lo: 2, unit: "K" },
        why: "Air within about 2 K of its dew point wets leaves, and rust spores need wet leaves to infect.",
      },
      {
        id: "spray-window",
        label: "Wind fit for spraying",
        measure: "wind_at_crop",
        stages: "any",
        op: "between",
        threshold: { lo: 1, hi: 4, unit: "m/s" },
        why: "Spray drifts in stronger wind; in near calm an inversion can carry fine droplets away.",
      },
      {
        id: "dry-at-harvest",
        label: "Dry at harvest",
        measure: "precipitation",
        stages: ["ripening-harvest"],
        op: "at-most",
        threshold: { hi: 0.2, unit: "mm" },
        why: "Rain on a ripe crop delays harvest and can make grain sprout in the ear.",
      },
      {
        id: "field-work-heat",
        label: "Field work in heat",
        measure: "wet_bulb_temperature",
        stages: "any",
        op: "at-most",
        threshold: { hi: 26, unit: "°C" },
        why: "The wet-bulb temperature limits how well a body sheds heat by sweating.",
      },
    ],
  },

  maize: {
    label: "Maize",
    commodity: "maize",
    aliases: ["maize", "corn", "mealies"],
    sowing: { south: "11-20", north: "04-20" },
    irrigated: false,
    settings: { crop_height_m: 2.0, roughness_length_m: [0.1, 0.25], measurement_height_m: 10 },
    stages: [
      { key: "emergence", label: "Emergence", start_day: 0, end_day: 14 },
      { key: "vegetative", label: "Vegetative growth", start_day: 14, end_day: 55 },
      { key: "tasselling-silking", label: "Tasselling and silking", start_day: 55, end_day: 75 },
      { key: "grain-fill", label: "Grain fill", start_day: 75, end_day: 120 },
      { key: "maturity-harvest", label: "Maturity and harvest", start_day: 120, end_day: 150 },
    ],
    requirements: [
      {
        id: "no-frost-young",
        label: "No frost on young plants",
        measure: "temperature",
        stages: ["emergence", "vegetative"],
        op: "at-least",
        threshold: { lo: 0, unit: "°C" },
        why: "Frost kills exposed leaf tissue.",
      },
      {
        id: "no-heat-at-silking",
        label: "No heat at silking",
        measure: "temperature",
        stages: ["tasselling-silking"],
        op: "at-most",
        threshold: { hi: 35, unit: "°C" },
        why: "Heat at silking shortens pollen life, and fewer kernels are set.",
      },
      {
        id: "silks-not-dried",
        label: "Air not too dry at silking",
        measure: "relative_humidity",
        stages: ["tasselling-silking"],
        op: "at-least",
        threshold: { lo: 30, unit: "%" },
        why: "Very dry air desiccates exposed silks.",
      },
      {
        id: "spray-window",
        label: "Wind fit for spraying",
        measure: "wind_at_crop",
        stages: "any",
        op: "between",
        threshold: { lo: 1, hi: 4, unit: "m/s" },
        why: "Spray drifts in stronger wind; in near calm an inversion can carry fine droplets away.",
      },
      {
        id: "dry-at-harvest",
        label: "Dry at harvest",
        measure: "precipitation",
        stages: ["maturity-harvest"],
        op: "at-most",
        threshold: { hi: 0.2, unit: "mm" },
        why: "Rain on mature cobs delays harvest and favours ear rots.",
      },
      {
        id: "field-work-heat",
        label: "Field work in heat",
        measure: "wet_bulb_temperature",
        stages: "any",
        op: "at-most",
        threshold: { hi: 26, unit: "°C" },
        why: "The wet-bulb temperature limits how well a body sheds heat by sweating.",
      },
    ],
  },

  sorghum: {
    label: "Sorghum",
    commodity: null,
    aliases: ["sorghum", "mabele"],
    sowing: { south: "12-01", north: "05-15" },
    irrigated: false,
    settings: { crop_height_m: 1.5, roughness_length_m: [0.08, 0.2], measurement_height_m: 10 },
    stages: [
      { key: "emergence", label: "Emergence", start_day: 0, end_day: 14 },
      { key: "vegetative", label: "Vegetative growth", start_day: 14, end_day: 50 },
      { key: "booting-flowering", label: "Booting and flowering", start_day: 50, end_day: 70 },
      { key: "grain-fill", label: "Grain fill", start_day: 70, end_day: 100 },
      { key: "maturity-harvest", label: "Maturity and harvest", start_day: 100, end_day: 125 },
    ],
    requirements: [
      {
        id: "no-heat-at-flowering",
        label: "No heat at flowering",
        measure: "temperature",
        stages: ["booting-flowering"],
        op: "at-most",
        threshold: { hi: 38, unit: "°C" },
        why: "Heat at flowering makes pollen sterile.",
      },
      {
        id: "no-cold-at-flowering",
        label: "No cold nights at flowering",
        measure: "temperature",
        stages: ["booting-flowering"],
        op: "at-least",
        threshold: { lo: 15, unit: "°C" },
        why: "Cool nights at booting reduce pollen viability.",
      },
      {
        id: "spray-window",
        label: "Wind fit for spraying",
        measure: "wind_at_crop",
        stages: "any",
        op: "between",
        threshold: { lo: 1, hi: 4, unit: "m/s" },
        why: "Spray drifts in stronger wind; in near calm an inversion can carry fine droplets away.",
      },
      {
        id: "dry-at-harvest",
        label: "Dry at harvest",
        measure: "precipitation",
        stages: ["maturity-harvest"],
        op: "at-most",
        threshold: { hi: 0.2, unit: "mm" },
        why: "Rain on mature heads causes grain mould.",
      },
      {
        id: "field-work-heat",
        label: "Field work in heat",
        measure: "wet_bulb_temperature",
        stages: "any",
        op: "at-most",
        threshold: { hi: 26, unit: "°C" },
        why: "The wet-bulb temperature limits how well a body sheds heat by sweating.",
      },
    ],
  },
});

// ---------------------------------------------------------------------------
// From a sentence to a profile
// ---------------------------------------------------------------------------

/**
 * Read a request such as *"weather for wheat production in Botswana"*.
 *
 * Returns `{crop, place}` — the crop key it recognised (or `null`) and the place phrase after the
 * last ` in ` / ` at ` / ` near ` (or `null`). ⚠️ It recognises; it does not guess. A sentence that
 * names no known crop returns `crop: null`, and the page asks, rather than picking the nearest
 * template — which would be this function deciding what someone grows.
 */
export function parseRequest(text) {
  const s = String(text ?? "").trim();
  const lower = s.toLowerCase();
  let crop = null;
  let at = Infinity;
  for (const [key, c] of Object.entries(CROPS)) {
    for (const alias of c.aliases) {
      const i = lower.search(new RegExp(`\\b${alias}\\b`));
      if (i >= 0 && i < at) {
        crop = key;
        at = i;
      }
    }
  }
  const m = /\b(?:in|at|near|around)\s+([^,.;]+?)\s*$/i.exec(s);
  const place = m ? m[1].trim() : null;
  return { crop, place: place || null };
}

/** `"south"` or `"north"`: which sowing default applies. The equator counts as north. */
export const hemisphere = (latitude) => (latitude < 0 ? "south" : "north");

const DAY_MS = 86_400_000;

function utcDate(y, md) {
  const [m, d] = md.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export const isoDate = (d) => d.toISOString().slice(0, 10);

/** Days from `a` to `b` (dates or ISO strings), whole days, UTC. */
export function daysBetween(a, b) {
  return Math.floor((new Date(b).getTime() - new Date(a).getTime()) / DAY_MS);
}

/**
 * The sowing date to start the form with: the season that contains `now` if one does, else the
 * next one.
 *
 * ⭐ Not simply "the next sowing date". For maize in Botswana in December, the next date is eleven
 * months away, and a report would show nothing of the crop that is in the ground now. ⚠️ Not
 * simply "the last one" either: for wheat in December the last season ended in October, and a
 * report against a finished season would say every stage is out of the window without saying when
 * the next begins. `now` is passed in — nothing in this module reads a clock.
 */
export function defaultSowing(cropKey, latitude, now) {
  const crop = CROPS[cropKey];
  const md = crop.sowing[hemisphere(latitude)];
  const length = seasonLength(crop.stages);
  const t = new Date(now);
  const y = t.getUTCFullYear();
  for (const year of [y - 1, y]) {
    const sown = utcDate(year, md);
    const age = daysBetween(sown, t);
    if (age >= 0 && age < length) return isoDate(sown);
  }
  const thisYear = utcDate(y, md);
  return isoDate(thisYear.getTime() > t.getTime() ? thisYear : utcDate(y + 1, md));
}

export const seasonLength = (stages) => Math.max(...stages.map((s) => s.end_day));

const slug = (s) =>
  String(s)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);

/**
 * Build a profile from a template, a place and a sowing date.
 *
 * `place` is `{name, country?, region?, latitude, longitude, elevation_m?, source}` where `source`
 * says how the point was obtained (`"geocoded"`, `"position"`, `"entered"`). ⚠️ A geocoded country
 * or town is a **point**, not a farm: the page says so, and a report run on it is about that point.
 *
 * The returned object is plain JSON; editing a threshold is editing this object, and the report
 * reads nothing else.
 */
export function buildProfile({ crop: cropKey, place, sowing, now, title }) {
  const crop = CROPS[cropKey];
  if (!crop) throw new Error(`no crop template \`${cropKey}\`; known: ${Object.keys(CROPS).join(", ")}`);
  if (!place || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) {
    throw new Error("a profile needs a place with a latitude and a longitude");
  }
  const sown = sowing ?? defaultSowing(cropKey, place.latitude, now);
  const where = [place.name, place.country].filter(Boolean).join(", ");
  return {
    profile_version: PROFILE_VERSION,
    id: slug(`${cropKey}-${place.name ?? "here"}-${sown.slice(0, 4)}`),
    title: title ?? `Weather for ${crop.label.toLowerCase()} production in ${where || "this place"}`,
    profile_of: WX,
    crop: { key: cropKey, label: crop.label, commodity: crop.commodity },
    place: {
      name: place.name ?? null,
      country: place.country ?? null,
      region: place.region ?? null,
      latitude: place.latitude,
      longitude: place.longitude,
      elevation_m: Number.isFinite(place.elevation_m) ? place.elevation_m : null,
      source: place.source ?? "entered",
    },
    season: { sowing: sown, irrigated: crop.irrigated },
    settings: { ...crop.settings, basis: ASSERTED },
    stages: crop.stages.map((s) => ({ ...s })),
    requirements: crop.requirements.map((r) => ({
      ...r,
      threshold: { ...r.threshold },
      stages: r.stages === "any" ? "any" : [...r.stages],
      basis: ASSERTED,
    })),
  };
}

/**
 * Check a profile someone edited. Returns a list of problems in words, empty when it is usable.
 * ⚠️ A problem is reported, never repaired: a threshold with its ends swapped is the grower's
 * mistake to see, not this function's to fix silently.
 */
export function checkProfile(p) {
  const out = [];
  if (!p || typeof p !== "object") return ["not a profile"];
  if (p.profile_version !== PROFILE_VERSION)
    out.push(`profile_version is ${p.profile_version}; this page reads ${PROFILE_VERSION}`);
  if (!Number.isFinite(p.place?.latitude) || !Number.isFinite(p.place?.longitude))
    out.push("the place has no latitude and longitude");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.season?.sowing ?? "")) out.push("the sowing date is not YYYY-MM-DD");
  const stageKeys = new Set((p.stages ?? []).map((s) => s.key));
  for (const s of p.stages ?? []) {
    if (!(s.end_day > s.start_day)) out.push(`stage ${s.key} ends before it starts`);
  }
  const ids = new Set();
  for (const r of p.requirements ?? []) {
    if (ids.has(r.id)) out.push(`two requirements are called ${r.id}`);
    ids.add(r.id);
    const m = MEASURES[r.measure];
    if (!m) {
      out.push(`${r.id}: no measure \`${r.measure}\``);
      continue;
    }
    if (!OPS[r.op]) out.push(`${r.id}: no comparison \`${r.op}\``);
    if (!m.units.includes(r.threshold?.unit))
      out.push(`${r.id}: ${m.label.toLowerCase()} is compared in ${m.units.join(" or ")}, not ${r.threshold?.unit}`);
    const { lo, hi } = r.threshold ?? {};
    if ((r.op === "at-least" || r.op === "between") && !Number.isFinite(lo)) out.push(`${r.id}: no lower threshold`);
    if ((r.op === "at-most" || r.op === "between") && !Number.isFinite(hi)) out.push(`${r.id}: no upper threshold`);
    if (r.op === "between" && lo > hi) out.push(`${r.id}: the lower threshold is above the upper`);
    if (r.stages !== "any") {
      for (const k of r.stages ?? []) if (!stageKeys.has(k)) out.push(`${r.id}: no stage \`${k}\``);
    }
  }
  return out;
}

/**
 * Where the season is on a given day: the stage keys that contain `date`, or `[]` when the crop is
 * not in the ground. Stages are half-open, `[start_day, end_day)`, so a day on a boundary belongs to
 * the later stage only.
 */
export function stagesOn(profile, date) {
  const day = daysBetween(profile.season.sowing, date);
  return profile.stages.filter((s) => day >= s.start_day && day < s.end_day).map((s) => s.key);
}

// ---------------------------------------------------------------------------
// The profile as RDF
// ---------------------------------------------------------------------------

const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
const lit = (s) => `"${esc(s)}"`;
const dec = (x) => {
  const s = String(Number(x));
  return /[.eE]/.test(s) ? `"${s}"^^xsd:decimal` : `"${s}.0"^^xsd:decimal`;
};

/**
 * The profile as Turtle: a `prof:Profile` of the weather extension, and one SHACL node shape per
 * requirement.
 *
 * ⭐ A shape states what **met** means, in the engine's own SI unit: *"a derived value of slot
 * `wx:slot/temperature` conforms when its band's upper bound is at most 305.15 K."* SHACL can say
 * conforms or does not; it cannot say *undecided*. So a band that straddles the threshold fails the
 * shape exactly as a violating band does, and the report — not the shape — is where the two are
 * told apart. ⚠️ The shapes target nothing on their own (no `sh:targetClass`): which values are in
 * a requirement's stage depends on the time of each value and the sowing date, which SHACL Core
 * cannot express, so a host applies a shape to the values a report selected.
 */
export function profileTurtle(profile) {
  const base = `${WXP}${profile.id}`;
  const lines = [
    "@prefix wx: <https://w3id.org/nfdi-de/dcat-ap-plus/weather/> .",
    "@prefix prof: <http://www.w3.org/ns/dx/prof/> .",
    "@prefix role: <http://www.w3.org/ns/dx/prof/role/> .",
    "@prefix sh: <http://www.w3.org/ns/shacl#> .",
    "@prefix dcterms: <http://purl.org/dc/terms/> .",
    "@prefix geo: <http://www.opengis.net/ont/geosparql#> .",
    "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .",
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
    "",
    `<${base}> a prof:Profile ;`,
    `    dcterms:title ${lit(profile.title)}@en ;`,
    `    prof:isProfileOf <${WX}> ;`,
    `    dcterms:spatial [ a dcterms:Location ; geo:asWKT "POINT(${profile.place.longitude} ${profile.place.latitude})"^^geo:wktLiteral ] ;`,
    `    dcterms:temporal [ a dcterms:PeriodOfTime ; dcterms:startDate "${profile.season.sowing}"^^xsd:date ] ;`,
    `    prof:hasResource <${base}#shapes> .`,
    "",
    `<${base}#shapes> a prof:ResourceDescriptor ;`,
    "    prof:hasRole role:validation ;",
    `    dcterms:conformsTo <http://www.w3.org/ns/shacl#> ;`,
    `    prof:hasArtifact <${base}#shapes> .`,
  ];
  for (const r of profile.requirements) {
    const m = MEASURES[r.measure];
    const unit = r.threshold.unit;
    const shape = `<${base}#${r.id}>`;
    const stages = r.stages === "any" ? "any stage" : r.stages.join(", ");
    lines.push(
      "",
      `${shape} a sh:NodeShape ;`,
      `    rdfs:label ${lit(r.label)}@en ;`,
      `    rdfs:comment ${lit(`${r.why} Stages: ${stages}. Basis: ${r.basis ?? ASSERTED}.`)}@en ;`,
      `    sh:property [ sh:path wx:slot ; sh:hasValue <${WX}slot/${m.slot}> ] ;`
    );
    if (m.minus) {
      // ⚠️ A difference of two slots (air temperature minus dew point) bounds no single value, so
      // SHACL Core cannot state it as a bound on one band. The shape is written, so the profile
      // stays complete, and deactivated, so no processor reports a conformance it did not test.
      lines.push(
        `    rdfs:comment ${lit(`${m.label} ${OPS[r.op]} ${r.threshold.lo ?? r.threshold.hi} K: a difference of two slots, decided by the report, not by this shape.`)}@en ;`,
        "    sh:deactivated true ."
      );
      continue;
    }
    const bounds = [];
    const conv = (x) => toSI(x, unit);
    if (r.op === "at-least" || r.op === "between")
      bounds.push(`sh:property [ sh:path ( wx:band wx:lowerBound ) ; sh:minInclusive ${dec(conv(r.threshold.lo))} ]`);
    if (r.op === "at-most" || r.op === "between")
      bounds.push(`sh:property [ sh:path ( wx:band wx:upperBound ) ; sh:maxInclusive ${dec(conv(r.threshold.hi))} ]`);
    lines.push(`    ${bounds.join(" ;\n    ")} .`);
  }
  return lines.join("\n") + "\n";
}
