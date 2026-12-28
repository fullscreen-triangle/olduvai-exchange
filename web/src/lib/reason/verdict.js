/**
 * The exchange's verdict on a reason.
 *
 * # ⭐ Why the verdict is the exchange's
 *
 * Each engine answers its own question and none overrides another: `covering` says which
 * datasets cover a place, `reference-class` gives an interval for each set of past years it
 * is handed, `coverage-monitor` says how often such intervals held. None of them knows why
 * they were asked. The extension was assembled for a reason, and it is against that reason
 * that the answers are read together. That reading is this file, and it is short enough
 * to be a rule and not a judgement:
 *
 * 1. Of the estimates the reason allows (`goal.among`), take those that exist.
 * 2. Of those, take the ones whose check **kept the error budget** on this ground: checked on
 *    at least `MIN_CHECKS` past forecasts, and held at least `1 - alpha` of them.
 * 3. Of those, take the **narrowest** (smallest median width in the check). An interval that
 *    kept its budget and is narrower says more.
 * 4. If none kept its budget, the answer is given as *not held*, with the estimate that came
 *    closest and its measured rate. ⚠️ It is not hidden and not promoted: a reader sees the
 *    interval and that it has missed more often than it promised.
 * 5. If no estimate exists, the reason is *open*, with what each one needs.
 *
 * Every engine's statement stays visible beneath the verdict (`statements`).
 */

export const MIN_CHECKS = 30;

const pct = (x) => `${Math.round(x * 100)}%`;
const fix = (x) => (Math.round(x * 1000) / 1000).toFixed(3).replace(/0$/, "");

/**
 * `slots` from `run.js:answer`; `checked` from `check.js:check` or `null` when it was not run.
 * Returns `{status, slot, low, high, coverage, class, sentence, needs, statements}`.
 */
export function verdict(reason, slots, checked, params) {
  const budget = 1 - params.alpha;
  const candidates = reason.goal.among.map((slot) => ({ slot, e: slots[slot], c: checked?.classes?.[slot] ?? null }));
  const statements = candidates.map(({ slot, e, c }) => statement(slot, e, c, budget));
  const have = candidates.filter((x) => x.e?.status === "estimated");

  if (!have.length) {
    return {
      status: "open",
      slot: null,
      sentence: "No estimate could be made.",
      needs: candidates.map((x) => `${x.slot}: ${x.e?.needs ?? "not assembled"}`),
      statements,
    };
  }

  const pick = (x, status, sentence) => ({
    status,
    slot: x.slot,
    low: x.e.low,
    high: x.e.high,
    coverage: x.e.coverage,
    records: x.e.records,
    class: x.e.class,
    checked: x.c,
    sentence,
    needs: [],
    statements,
  });

  if (!checked) {
    const x = have[have.length - 1];
    return pick(x, "unchecked", `Between ${fix(x.e.low)} and ${fix(x.e.high)}, from ${x.e.class}. It has not been held to the past.`);
  }

  const kept = have.filter((x) => x.c && x.c.total >= MIN_CHECKS && x.c.rate >= budget);
  if (kept.length) {
    const x = kept.reduce((a, b) => (b.c.median_width < a.c.median_width ? b : a));
    return pick(
      x,
      "answered",
      `Between ${fix(x.e.low)} and ${fix(x.e.high)}, from ${x.e.class} (${x.e.records} of them). Asked of ${x.c.total} past days on this ground, such an interval held ${pct(x.c.rate)} of the time; it promises ${pct(budget)}.`
    );
  }

  const tried = have.filter((x) => x.c && x.c.total > 0);
  if (!tried.length) {
    const x = have[have.length - 1];
    return pick(x, "unchecked", `Between ${fix(x.e.low)} and ${fix(x.e.high)}, from ${x.e.class}. There were too few past days to hold it to.`);
  }
  const x = tried.reduce((a, b) => (b.c.rate > a.c.rate ? b : a));
  return pick(
    x,
    "not-held",
    x.c.total < MIN_CHECKS
      ? `Between ${fix(x.e.low)} and ${fix(x.e.high)}, from ${x.e.class}. Only ${x.c.total} past days could be checked, fewer than the ${MIN_CHECKS} the exchange asks for.`
      : `Between ${fix(x.e.low)} and ${fix(x.e.high)}, from ${x.e.class}. Asked of ${x.c.total} past days on this ground, such an interval held ${pct(x.c.rate)} of the time and promises ${pct(budget)}: it has missed more often than it says.`
  );
}

function statement(slot, e, c, budget) {
  const base = { slot, of: "decisions.reference-class", class: e?.class ?? null };
  if (!e || e.status !== "estimated") {
    return { ...base, status: "open", text: e?.needs ? `needs ${e.needs}` : "not assembled", sentence: e?.sentence ?? null };
  }
  const said = `${fix(e.low)} to ${fix(e.high)} from ${e.records} past values, promising ${pct(e.coverage)}`;
  if (!c || !c.total) return { ...base, status: "estimated", low: e.low, high: e.high, text: `${said}; not checked` };
  return {
    ...base,
    status: "estimated",
    low: e.low,
    high: e.high,
    kept: c.total >= MIN_CHECKS && c.rate >= budget,
    text: `${said}; held ${c.within} of ${c.total} past forecasts (${pct(c.rate)}), ${c.below} below and ${c.above} above, median width ${fix(c.median_width)}`,
  };
}
