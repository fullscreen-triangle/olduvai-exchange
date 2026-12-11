/**
 * A weather report for a profile: the forecast projected onto the grower's schema.
 *
 * # ⭐ What projection means here
 *
 * A profile is a schema — stages, and per stage the conditions a crop needs (`profile.js`). A
 * forecast is hours of bands (`forecast.js`). The report crosses them: for every requirement and
 * every hour, a **statement** — the measure's band in that hour, the threshold, and a verdict. The
 * statements are the unit everything else is drawn from: the summary counts them, the workbench
 * links them across its columns, the Explore views filter them, the RDF export writes them.
 *
 * # ⭐ Four verdicts, and why there is no fifth
 *
 *   - `met` — the whole band is on the allowed side of the threshold.
 *   - `violated` — the whole band is on the wrong side.
 *   - `undecided` — the band straddles the threshold. ⚠️ **Not rounded either way.** This is the
 *     same refusal `cell.js` makes when two bands overlap and it declines to rank them: a forecast
 *     whose members disagree about frost has not said there will be frost, and has not said there
 *     will not.
 *   - `refused` — the engine could not answer for that hour, and its sentence says why.
 *
 * And `out-of-window` for an hour outside the stages a requirement names, which is not a verdict
 * but the absence of a question.
 *
 * There is deliberately no "probably met". A fraction of members on each side would be a number,
 * and it would be read as a probability — which an ensemble of one model's perturbations is not.
 *
 * # ⭐ The engine answers in runs, so a run can be exported
 *
 * Each tool a profile needs is called **once**, as a K1 request whose records are the forecast's
 * hours, under the published conventions — not once per hour through `evaluate`. That is the
 * extension's own protocol, so the request and the answer are the objects its `export` turns into
 * a PROV-O run graph: which tool, which convention file (by SHA-256), which inputs, which answers.
 * `report.runs` keeps them for that.
 *
 * # ⚠️ The one piece of arithmetic done here
 *
 * `dew_point_depression` is air temperature minus dew point, and the engine has no tool for a
 * difference. It is computed as interval subtraction, `[T.lo − Td.hi, T.hi − Td.lo]`. ⚠️ That band
 * is **wider** than the true one, because the dew point rises with the temperature it was derived
 * from and the subtraction ignores that. Wider means more hours come out `undecided`, never a
 * verdict the bands do not support: it is conservative, which is the direction a shortcut may err.
 */

import { MEASURES, stagesOn, daysBetween, seasonLength } from "./profile.js";
import { toSI, fromSI } from "./units.js";

export const VERDICTS = Object.freeze(["met", "violated", "undecided", "refused", "out-of-window"]);

/**
 * One colour per verdict, for every view of a report — the summary, the columns, the Explore
 * views — so a colour means the same thing wherever it is seen. ⚠️ `undecided` is not a blend of
 * the other two: it is not "half met", and a colour between green and red would say it was.
 */
export const VERDICT_COLOUR = Object.freeze({
  met: "#6ea87a",
  violated: "#d0604a",
  undecided: "#c9a54a",
  refused: "#8a8a94",
  "out-of-window": "#3a3a42",
});

/**
 * The verdict of one band against one threshold, both in SI.
 * Boundaries count as allowed: `at-most 32` is met by a band whose top is exactly 32.
 */
export function judge(band, op, threshold) {
  const { lo, hi } = band;
  if (op === "at-most") {
    if (hi <= threshold.hi) return "met";
    if (lo > threshold.hi) return "violated";
    return "undecided";
  }
  if (op === "at-least") {
    if (lo >= threshold.lo) return "met";
    if (hi < threshold.lo) return "violated";
    return "undecided";
  }
  if (op === "between") {
    if (lo >= threshold.lo && hi <= threshold.hi) return "met";
    if (hi < threshold.lo || lo > threshold.hi) return "violated";
    return "undecided";
  }
  throw new Error(`no comparison \`${op}\``);
}

/** The engine inputs a tool needs in one hour, from the forecast bands and the profile settings. */
function toolInputs(tool, hour, settings) {
  const b = (name) => hour.inputs[name];
  const pair = (slot, band) => (band ? { [`${slot}_low`]: band.lo, [`${slot}_high`]: band.hi } : {});
  switch (tool) {
    case "dew-point":
      return { ...pair("temperature", b("temperature")), ...pair("relative_humidity", b("relative_humidity")) };
    case "wet-bulb-temperature":
      return {
        ...pair("temperature", b("temperature")),
        ...pair("relative_humidity", b("relative_humidity")),
        ...pair("pressure", b("pressure")),
      };
    case "apparent-temperature":
      return {
        ...pair("temperature", b("temperature")),
        ...pair("relative_humidity", b("relative_humidity")),
        ...pair("wind_speed", b("wind_speed")),
      };
    case "wind-at-height": {
      const z0 = settings.roughness_length_m;
      return {
        ...pair("wind_speed", b("wind_speed")),
        height_low: settings.measurement_height_m,
        height_high: settings.measurement_height_m,
        target_height_low: settings.crop_height_m,
        target_height_high: settings.crop_height_m,
        roughness_length_low: Array.isArray(z0) ? z0[0] : z0,
        roughness_length_high: Array.isArray(z0) ? z0[1] : z0,
      };
    }
    default:
      throw new Error(`the report does not know how to fill \`${tool}\``);
  }
}

/**
 * Build the report.
 *
 * `engine` is `wrap(mod)` from `engine.js` (in the page, `await load()`; in the tests, the same
 * bytes under Node). `now` is passed in: nothing here reads a clock.
 */
export function buildReport(profile, forecast, engine, { now }) {
  const manifest = engine.describe();
  const conventionsText = engine.conventions();
  const files = { "conventions.json": conventionsText };
  const hours = forecast.hours;
  const t0 = hours.length ? new Date(hours[0].time).getTime() : 0;

  // Which hours each requirement asks about.
  const applies = profile.requirements.map((r) =>
    hours.map((h) => r.stages === "any" || stagesOn(profile, h.time).some((k) => r.stages.includes(k)))
  );

  // One K1 run per tool, over every hour any requirement using it asks about.
  const tools = [...new Set(profile.requirements.map((r) => MEASURES[r.measure]?.tool).filter(Boolean))];
  const runs = [];
  const answers = {}; // tool -> hour index -> {values} | {refused}
  for (const tool of tools) {
    const wanted = hours.filter((_, i) =>
      profile.requirements.some((r, j) => MEASURES[r.measure].tool === tool && applies[j][i])
    );
    if (!wanted.length) continue;
    const records = wanted.map((h) => ({
      record: `${profile.id}/${tool}/${h.time}`,
      inputs: toolInputs(tool, h, profile.settings),
    }));
    const request = engine.buildRequest(tool, records, conventionsText);
    const answer = engine.answer(request, files);
    runs.push({ tool, request, answer });
    answers[tool] = {};
    answer.answers.forEach((a, k) => {
      answers[tool][wanted[k].index] = a.refused ? { refused: a.refused } : { values: a.values };
    });
  }

  const statements = [];
  const verdicts = [];
  profile.requirements.forEach((r, j) => {
    const m = MEASURES[r.measure];
    const unit = r.threshold.unit;
    // ⚠️ A difference of temperatures is a size: no 273.15 offset either way.
    const si = (x) => (x === undefined || x === null ? null : m.minus ? x : toSI(x, unit));
    const display = (x) => (m.minus ? x : fromSI(x, unit));
    const threshold = { lo: si(r.threshold.lo), hi: si(r.threshold.hi) };
    const counts = Object.fromEntries(VERDICTS.map((v) => [v, 0]));
    let firstViolation = null;

    hours.forEach((h, i) => {
      const id = `${r.id}@${h.time}`;
      const stage = r.stages === "any" ? "any" : stagesOn(profile, h.time).find((k) => r.stages.includes(k)) ?? "none";
      const base = {
        id,
        requirement: r.id,
        stage,
        time: h.time,
        hour: (new Date(h.time).getTime() - t0) / 3_600_000,
        tool: m.tool ?? "forecast",
        slot: m.slot,
        op: r.op,
        threshold,
      };
      if (!applies[j][i]) {
        counts["out-of-window"] += 1;
        statements.push({ ...base, band: null, display: null, verdict: "out-of-window" });
        return;
      }
      let band = null;
      let refusal = null;
      if (m.source) {
        const b = h.inputs[m.source];
        if (b) band = { lo: b.lo, hi: b.hi };
        else refusal = `absent: corpus; needs a ${m.source.replace(/_/g, " ")} value from the forecast for this hour`;
      } else {
        const a = answers[m.tool]?.[i];
        if (!a) refusal = "absent: stage; needs the engine run for this hour";
        else if (a.refused) refusal = a.refused;
        else {
          const lo = a.values[`${m.slot}_low`];
          const hi = a.values[`${m.slot}_high`];
          if (m.minus) {
            const t = h.inputs.temperature;
            band = { lo: t.lo - hi, hi: t.hi - lo };
          } else band = { lo, hi };
        }
      }
      if (!band) {
        counts.refused += 1;
        statements.push({ ...base, band: null, display: null, verdict: "refused", refusal });
        return;
      }
      const verdict = judge(band, r.op, threshold);
      counts[verdict] += 1;
      if (verdict === "violated" && !firstViolation) firstViolation = h.time;
      statements.push({
        ...base,
        band,
        display: { lo: display(band.lo), hi: display(band.hi), unit },
        verdict,
      });
    });

    const asked = hours.length - counts["out-of-window"];
    const verdict =
      asked === 0
        ? "out-of-window"
        : counts.violated
          ? "violated"
          : counts.undecided || counts.refused
            ? "undecided"
            : "met";
    verdicts.push({
      requirement: r.id,
      label: r.label,
      verdict,
      counts,
      first_violation: firstViolation,
      runs: spans(statements.filter((s) => s.requirement === r.id)),
    });
  });

  return {
    report_version: 1,
    profile,
    source: forecast.source,
    engine: { package: manifest.package, version: manifest.version },
    generated_at: new Date(now).toISOString(),
    season: seasonAt(profile, now),
    window: hours.length ? { start: hours[0].time, end: hours[hours.length - 1].time, hours: hours.length } : null,
    statements,
    verdicts,
    runs,
  };
}

/**
 * Consecutive hours with one verdict, as `{verdict, start, end, hours}`. ⭐ For a requirement like
 * the spray window, the runs of `met` hours *are* the answer — "when can I spray" — and the overall
 * verdict ("violated somewhere in sixteen days") is the least useful line about it.
 */
export function spans(statements) {
  const out = [];
  for (const s of statements) {
    const last = out[out.length - 1];
    if (last && last.verdict === s.verdict) {
      last.end = s.time;
      last.hours += 1;
    } else out.push({ verdict: s.verdict, start: s.time, end: s.time, hours: 1 });
  }
  return out;
}

/** Where the season stands at `now`: day after sowing, the stage, or how long until it starts. */
export function seasonAt(profile, now) {
  const day = daysBetween(profile.season.sowing, now);
  const length = seasonLength(profile.stages);
  const stage = profile.stages.find((s) => day >= s.start_day && day < s.end_day) ?? null;
  return {
    sowing: profile.season.sowing,
    day,
    length,
    stage: stage?.key ?? null,
    state: day < 0 ? "before-sowing" : day >= length ? "after-harvest" : "in-season",
    starts_in_days: day < 0 ? -day : null,
  };
}

/**
 * The report as flat rows for a table, a CSV or a crossfilter: one row per statement, with the
 * requirement's label and the band in display units. Out-of-window and refused rows carry `null`
 * bands — a crossfilter needs a number, and a caller that wants to draw them chooses `NaN` itself.
 */
export function statementRows(report) {
  const labels = Object.fromEntries(report.profile.requirements.map((r) => [r.id, r.label]));
  return report.statements.map((s) => ({
    id: s.id,
    requirement: s.requirement,
    label: labels[s.requirement],
    stage: s.stage,
    time: s.time,
    hour: s.hour,
    tool: s.tool,
    slot: s.slot,
    verdict: s.verdict,
    lo: s.display?.lo ?? null,
    hi: s.display?.hi ?? null,
    unit: s.display?.unit ?? null,
    width: s.display ? s.display.hi - s.display.lo : null,
    refusal: s.refusal ?? null,
  }));
}
