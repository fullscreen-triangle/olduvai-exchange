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
