/**
 * Reasons: what the exchange sets out to find for a participant, as slots to be filled.
 *
 * # ⭐ A reason is generated; an extension is assembled for it
 *
 * A participant does not know which engine answers what, and should not have to. They have a
 * profile (a place, perhaps a crop), they are looking at something, they ask the Foreman to
 * plan. From that situation the exchange generates a **reason**: a question worth answering
 * for them, written as the slots an answer needs. `lib/reason/assemble.js` then binds every
 * slot through the registry: a reading to a catalogued dataset that covers the place, a
 * derived value to a tool that is mounted. The bound set is an extension that exists for the
 * run. Nothing in a reason names a provider.
 *
 * So a new question is a new entry in this file, in data. It is not a new extension, and not
 * a new page.
 *
 * # A slot
 *
 * - `role: "stated"`: given, by the profile, the participant or the reason itself.
 * - `role: "reading"`: a `variable` at the place over a window; which dataset is decided at
 *   run time by `covering`. The window is the whole record unless the slot says `years`
 *   (the last so many) or `since` (a date).
 * - `role: "derived"`: a registered `tool` over other slots (`takes`), with fixed `with`.
 * - `role: "estimated"`: a registered engine's estimate; `class` says in words which past
 *   values it was given, because an estimate is only as good as that choice.
 *
 * `goal` names what the reason is for, the estimates that may answer it, and how the truth
 * is read once the day has come, which is what lets the answer be checked against the past.
 *
 * # ⭐ Reasons about cycles
 *
 * `season-stage` and `next-capture` rest on one idea (note 60): a place with no instrument is
 * still sampled from orbit at instants known to the second, and what happens on it turns in
 * cycles, short ones inside long ones. Their tools are the exchange's own (`lib/cycle/`),
 * their bands the decisions engine's. `kind` says which check and which verdict a reason
 * takes (`lib/reason/kinds.js`); a reason without one is an estimate over a horizon.
 *
 * # ⚠️ The first reason, and what it is not
 *
 * `vegetation-ahead` asks how green a piece of ground will be some days ahead. It is the
 * first step of reporting the activity of flora and fauna for a terrain; it says nothing yet
 * about animals, and its greenness is one satellite cell, not a species or a crop.
 */

export const REASONS = Object.freeze([
  {
    id: "vegetation-ahead",
    label: "Vegetation ahead",
    question: (p) => `How green will this ground be in ${p.horizon_days} days?`,
    /** Why this reason applies to a situation, or `null` when it does not. */
    applies: (situation) =>
      situation?.profile?.place ? "the selected profile declares a place, and vegetation there can be read from orbit" : null,
    params: { horizon_days: 30, alpha: 0.2, before_days: 90 },
    choices: { horizon_days: [16, 30, 60, 90] },
    /** The radius, in metres, a dataset must come within to count as covering the place. */
    radius_m: 250,
    slots: [
      { slot: "place", role: "stated", by: "profile", unit: "°", doc: "the profile's place, as declared" },
      { slot: "as_of", role: "stated", by: "participant", unit: "date", doc: "the day the question is asked for" },
      { slot: "horizon_days", role: "stated", by: "reason", unit: "d", doc: "how far ahead" },
      { slot: "alpha", role: "stated", by: "reason", unit: "1", doc: "the error budget: how often the interval may miss" },
      {
        slot: "greenness",
        role: "reading",
        variable: "normalized_difference_vegetation_index",
        unit: "1",
        doc: "greenness of the ground, every reading there is",
      },
      { slot: "rain", role: "reading", variable: "precipitation_amount", unit: "mm", doc: "rain of each day, as far back as greenness is read", since: "1999-01-01" },
      { slot: "burn", role: "reading", variable: "burn_date", unit: "date", doc: "when the ground burnt, every layer there is", optional: true },
      { slot: "greenness_now", role: "derived", tool: "value-at", takes: { series: "greenness", as_of: "as_of" }, unit: "1", doc: "the latest complete reading" },
      {
        slot: "rain_before",
        role: "derived",
        tool: "total-over",
        takes: { series: "rain", as_of: "as_of" },
        with: { days: "before_days" },
        unit: "mm",
        doc: "rain over the days before",
      },
      { slot: "last_burn", role: "derived", tool: "latest-event", takes: { series: "burn", as_of: "as_of" }, unit: "date", doc: "the latest burn read", optional: true },
      {
        slot: "past_same_time",
        role: "derived",
        tool: "same-time-of-year",
        takes: { series: "greenness", as_of: "as_of", horizon_days: "horizon_days" },
        unit: "1",
        doc: "greenness at the target's time of year, in each earlier year",
      },
      {
        slot: "past_alike_rain",
        role: "derived",
        tool: "years-alike",
        takes: { past: "past_same_time", series: "rain", as_of: "as_of" },
        with: { days: "before_days", measure: "total" },
        unit: "1",
        doc: "the same, for the earlier years nearest this one in rain before",
      },
      {
        slot: "past_alike_green",
        role: "derived",
        tool: "years-alike",
        takes: { past: "past_same_time", series: "greenness", as_of: "as_of" },
        with: { measure: "value" },
        unit: "1",
        doc: "the same, for the earlier years nearest this one in greenness now",
      },
      {
        slot: "ahead_all",
        role: "estimated",
        tool: "reference-class",
        takes: { past: "past_same_time", alpha: "alpha" },
        unit: "1",
        class: "every earlier year",
        doc: "greenness ahead, from every earlier year",
      },
      {
        slot: "ahead_alike_rain",
        role: "estimated",
        tool: "reference-class",
        takes: { past: "past_alike_rain", alpha: "alpha" },
        unit: "1",
        class: "the earlier years nearest in rain over the days before",
        doc: "greenness ahead, from the years alike in rain",
      },
      {
        slot: "ahead_alike_green",
        role: "estimated",
        tool: "reference-class",
        takes: { past: "past_alike_green", alpha: "alpha" },
        unit: "1",
        class: "the earlier years nearest in greenness now",
        doc: "greenness ahead, from the years alike in greenness",
      },
    ],
    goal: {
      slot: "greenness_ahead",
      label: "greenness ahead",
      unit: "1",
      among: ["ahead_alike_green", "ahead_alike_rain", "ahead_all"],
      truth: { series: "greenness", at: "target" },
    },
  },
  {
    id: "season-stage",
    kind: "stage",
    label: "Stage of the season",
    question: () => "How far into its season is this ground, and do its colour and its days agree with the count?",
    applies: (situation) =>
      situation?.profile?.place ? "the selected profile declares a place, and both its greenness and the day's cycle of its surface are sampled from orbit at known times" : null,
    params: { alpha: 0.2, greenness_band: 0.025, swing_band: 2 },
    choices: {},
    radius_m: 250,
    slots: [
      { slot: "place", role: "stated", by: "profile", unit: "°", doc: "the profile's place, as declared" },
      { slot: "as_of", role: "stated", by: "participant", unit: "date", doc: "the day the question is asked for" },
      { slot: "alpha", role: "stated", by: "reason", unit: "1", doc: "the error budget of each band past seasons give" },
      { slot: "greenness_band", role: "stated", by: "reason", unit: "1", doc: "how far a greenness reading may be off: the product's stated accuracy" },
      { slot: "swing_band", role: "stated", by: "reason", unit: "K", doc: "how far a day's swing may be off: one kelvin at each end" },
      {
        slot: "greenness",
        role: "reading",
        variable: "normalized_difference_vegetation_index",
        unit: "1",
        all: true,
        doc: "greenness of the ground from every satellite that reads it, each reading with the day it was taken",
      },
      {
        slot: "passes",
        role: "reading",
        variable: "surface_temperature",
        unit: "K",
        all: true,
        since: "2012-01-01",
        doc: "the surface's temperature as each satellite passed, by day and by night, with the local hour of the pass",
      },
      { slot: "year_of_greenness", role: "derived", tool: "year-cycle", takes: { series: "greenness", as_of: "as_of" }, unit: "1", doc: "the long cycle: the year of greenness, its swing and when it peaks" },
      { slot: "day_cycles", role: "derived", tool: "day-cycles", takes: { series: "passes", as_of: "as_of" }, unit: "K", doc: "the short cycle: the day of the surface in each 8-day period, fitted through the passes" },
      {
        slot: "season_start",
        role: "derived",
        tool: "season-start",
        takes: { series: "greenness", cycle: "year_of_greenness", as_of: "as_of", alpha: "alpha" },
        unit: "date",
        doc: "when this season started: between the last reading before greenness rose clear of its lowest and the first after",
      },
      { slot: "count", role: "derived", tool: "count-since", takes: { start: "season_start", as_of: "as_of" }, unit: "d", doc: "days counted since the start" },
      {
        slot: "stage_by_colour",
        role: "estimated",
        tool: "stage-from-reading",
        takes: { series: "greenness", start: "season_start", as_of: "as_of", alpha: "alpha" },
        with: { half_band: "greenness_band" },
        unit: "d",
        class: "earlier seasons, lined up on their starts",
        doc: "the days of the season today's greenness belongs to",
      },
      {
        slot: "stage_by_day",
        role: "estimated",
        tool: "stage-from-reading",
        takes: { series: "day_cycles", start: "season_start", as_of: "as_of", alpha: "alpha" },
        with: { half_band: "swing_band" },
        unit: "d",
        class: "earlier seasons, lined up on their starts",
        doc: "the days of the season today's day swing belongs to; no colour is read",
      },
    ],
    goal: { kind: "stage", slot: "stage", label: "day of the season", unit: "d", count: "count", among: ["stage_by_colour", "stage_by_day"] },
  },
  {
    id: "next-capture",
    kind: "capture",
    label: "The next capture",
    question: () => "What will the next satellite capture of this ground read, cell by cell, and how did the newest one compare with what was predicted?",
    applies: (situation) =>
      situation?.profile?.place ? "the selected profile declares a place, and a satellite on a repeating orbit returns to it at instants known ahead" : null,
    params: { alpha: 0.2 },
    choices: {},
    radius_m: 2000,
    slots: [
      { slot: "place", role: "stated", by: "profile", unit: "°", doc: "the profile's place, as declared" },
      { slot: "as_of", role: "stated", by: "participant", unit: "date", doc: "the day the question is asked for; an earlier day shows the capture that then came" },
      { slot: "alpha", role: "stated", by: "reason", unit: "1", doc: "the error budget: a cell's band may miss this often" },
      {
        slot: "captures",
        role: "reading",
        variable: "normalized_difference_vegetation_index_by_cell",
        unit: "1",
        since: "2022-02-01",
        doc: "every capture of the ground, summed into the terrain's cells",
      },
      { slot: "rain", role: "reading", variable: "precipitation_amount", unit: "mm", since: "2022-01-01", optional: true, doc: "rain of each day: what arrives between two captures" },
      { slot: "passes_ahead", role: "derived", tool: "next-pass", takes: { series: "captures", as_of: "as_of" }, unit: "date", doc: "when the next capture is due, from how earlier ones kept the orbit's repeat" },
      {
        slot: "prediction",
        role: "estimated",
        tool: "predict-capture",
        takes: { series: "captures", next: "passes_ahead", as_of: "as_of", alpha: "alpha" },
        uses: { rain: "rain" },
        unit: "1",
        class: "this procedure's own earlier misses, each made before its capture was read",
        doc: "greenness at the next capture: each cell's year, what is left of its latest miss, and rain if rain has been found to move it",
      },
    ],
    goal: { kind: "capture", slot: "greenness_at_next_capture", label: "greenness at the next capture, over the ground", unit: "1", among: ["prediction"] },
  },
  {
    id: "ground-below",
    kind: "wave",
    label: "The ground below",
    question: () => "How far down do the day and the year reach into this ground, how large and how late?",
    applies: (situation) =>
      situation?.profile?.place ? "the selected profile declares a place whose surface is sampled from orbit and whose soil is mapped to two metres" : null,
    params: { alpha: 0.2 },
    choices: {},
    radius_m: 500,
    slots: [
      { slot: "place", role: "stated", by: "profile", unit: "°", doc: "the profile's place, as declared" },
      { slot: "as_of", role: "stated", by: "participant", unit: "date", doc: "the day the question is asked for" },
      {
        slot: "passes",
        role: "reading",
        variable: "surface_temperature",
        unit: "K",
        all: true,
        since: "2012-01-01",
        doc: "the surface's temperature as each satellite passed, by day and by night, with the local hour of the pass",
      },
      { slot: "soil_profile", role: "reading", variable: "soil_profile", unit: "per property", doc: "what the ground is made of at six depths to two metres, as a soil map predicts it" },
      {
        slot: "soil_weather",
        role: "reading",
        variable: "soil_temperature_by_layer",
        unit: "°C",
        since: "2012-01-01",
        optional: true,
        doc: "a weather model's soil at four depths: how wet the ground runs, and another computation to set this one beside",
      },
      { slot: "day_cycles", role: "derived", tool: "day-cycles", takes: { series: "passes", as_of: "as_of" }, unit: "K", doc: "the day of the surface in each 8-day period, fitted through the passes" },
      {
        slot: "year_of_surface",
        role: "derived",
        tool: "year-cycle",
        takes: { series: "day_cycles", as_of: "as_of" },
        of: "mean",
        harmonics: 1,
        unit: "K",
        doc: "the year of the surface: the day's mean through the seasons, as one wave",
      },
      {
        slot: "year_of_swing",
        role: "derived",
        tool: "year-cycle",
        takes: { series: "day_cycles", as_of: "as_of" },
        of: "swing",
        harmonics: 2,
        unit: "K",
        doc: "the short cycle inside the long one: how far the surface swings in a day, through the year",
      },
      {
        slot: "diffusivity",
        role: "derived",
        tool: "thermal-diffusivity",
        takes: { soil: "soil_profile" },
        uses: { weather: "soil_weather" },
        unit: "mm²/s",
        doc: "how fast each stratum passes heat on: from its sand, its density and how wet it runs",
      },
      {
        slot: "wave_below",
        role: "derived",
        tool: "wave-at-depth",
        takes: { soil: "diffusivity", year: "year_of_surface", swing: "year_of_swing", days: "day_cycles", as_of: "as_of" },
        unit: "K",
        doc: "the day's and the year's cycle at each depth: how much is left of the swing, and how late it arrives",
      },
    ],
    goal: { kind: "wave", slot: "wave_below", label: "the cycles below the surface", unit: "K", among: ["wave_below"], against: "soil_weather" },
  },
  {
    id: "soil-life",
    kind: "scope",
    label: "What the soil's life can make",
    question: () => "From what this soil holds, which compounds can the life in it make, and what would flooding change?",
    applies: (situation) =>
      situation?.profile?.place ? "the selected profile declares a place whose soil is mapped, and the microbiology extension completes a network of reactions from what is present" : null,
    params: { alpha: 0.2 },
    choices: {},
    radius_m: 500,
    slots: [
      { slot: "place", role: "stated", by: "profile", unit: "°", doc: "the profile's place, as declared" },
      { slot: "as_of", role: "stated", by: "participant", unit: "date", doc: "the day the question is asked for" },
      { slot: "soil_profile", role: "reading", variable: "soil_profile", unit: "per property", doc: "what the top of the ground holds: organic carbon, nitrogen, density, as a soil map predicts them" },
      {
        slot: "soil_weather",
        role: "reading",
        variable: "soil_temperature_by_layer",
        unit: "°C",
        since: "2012-01-01",
        optional: true,
        doc: "a weather model's soil: how full of water the top layer is on the day, and how often it has been full",
      },
      { slot: "soil_cells", role: "reading", variable: "soil_properties_by_cell", unit: "per property", optional: true, doc: "the 30 m soil maps for the place's own cell: its extractable phosphorus" },
      {
        slot: "situation",
        role: "derived",
        tool: "soil-situation",
        takes: { soil: "soil_profile" },
        uses: { weather: "soil_weather", cells: "soil_cells" },
        unit: "compounds",
        doc: "the supplied basis: which compounds are present, each with what it rests on",
      },
      {
        slot: "producible",
        role: "derived",
        tool: "scope",
        entry: "dcat-ap-plus-microbiology",
        takes: { situation: "situation" },
        unit: "compounds",
        doc: "the scope: what can be made from what is present, in how many steps, by which step first",
      },
      {
        slot: "producible_flooded",
        role: "derived",
        tool: "scope",
        entry: "dcat-ap-plus-microbiology",
        takes: { situation: "situation" },
        with: { situation: "flooded" },
        unit: "compounds",
        doc: "the same, were the pores full of water and the air shut out",
      },
    ],
    goal: { kind: "scope", slot: "producible", label: "what can be made", unit: "compounds", among: ["producible"], otherwise: "producible_flooded" },
  },
]);

export const reason = (id) => REASONS.find((r) => r.id === id) ?? null;

/**
 * The reasons a situation gives rise to, each with why.
 *
 * `situation` is what the exchange knows of the participant at this moment: the selected
 * `profile`, and later what they are looking at and what they asked the Foreman.
 */
export function reasonsFor(situation) {
  return REASONS.flatMap((r) => {
    const why = r.applies(situation);
    return why ? [{ reason: r, why }] : [];
  });
}

/** A reason's parameters with a participant's choices laid over its own. */
export function paramsOf(r, chosen = {}) {
  const out = { ...r.params };
  for (const [k, v] of Object.entries(chosen)) {
    if (k in out && Number.isFinite(Number(v))) out[k] = Number(v);
  }
  return out;
}
