/**
 * Hold an answer to the past: ask the same question of every earlier day, and compare.
 *
 * # ⭐ Why a reason is checked before it is believed
 *
 * `reference-class` gives an interval that holds the next value with a stated probability
 * **provided the next value is exchangeable with the past ones**. Whether this year's
 * ground is exchangeable with earlier years' is not something the engine can know. A trend,
 * a fire, a change of land use: each voids the promise, and the interval looks the same.
 *
 * What can be done is to look. For every past day on which the series gained a reading, the
 * same extension is answered **as of that day, from what was known that day** (`run.js:answer`,
 * unchanged), and its interval is compared with what the series read once the target day
 * came. The decisions engine's `coverage-monitor` counts how often the interval held.
 *
 * ⚠️ The checked forecasts overlap: one made on 1 November and one made on 17 November
 * share most of their past. So the count is not that many independent trials, and the rate
 * is read as "how this procedure has done on this ground", not as a probability with an
 * error bar.
 *
 * No network and no clock: it runs over the series already read.
 */

import { addDays, knownFrom, readingFor } from "./series.js";
import { answer } from "./run.js";

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * `read` is `readAll`'s result; `dcs` the wrapped decisions engine. Returns
 * `{classes: {slot: {...}}, rows, first, last}`; `rows` is one per checked forecast and class.
 */
export function check(reason, extension, read, params, dcs) {
  const truth = read.series[reason.goal.truth.series];
  const rows = [];
  const declined = Object.fromEntries(reason.goal.among.map((slot) => [slot, 0]));
  if (!truth || !dcs) return { classes: {}, rows, first: null, last: null };

  for (const [date] of truth.rows) {
    // The day this reading became known is a day the question could have been asked. ⭐ With
    // the series' delay counted in, the newest reading on that day is exactly as old as the
    // newest reading is today, so the past forecasts are no better informed than this one.
    const asOf = knownFrom(truth, date);
    const target = addDays(asOf, params.horizon_days);
    const actual = readingFor(truth, target);
    if (!actual) continue;
    const { slots } = answer(reason, extension, read, asOf, params, dcs);
    for (const slot of reason.goal.among) {
      const e = slots[slot];
      if (e?.status !== "estimated") {
        declined[slot] += 1;
        continue;
      }
      rows.push({ slot, as_of: asOf, target, low: e.low, high: e.high, actual: actual.value, records: e.records });
    }
  }

  const classes = {};
  for (const slot of reason.goal.among) {
    const mine = rows.filter((r) => r.slot === slot);
    if (!mine.length) {
      classes[slot] = { total: 0, declined: declined[slot] };
      continue;
    }
    const seen = dcs.coverage(mine.map((r) => ({ low: r.low, high: r.high, actual: r.actual })));
    mine.forEach((r, i) => {
      r.hit = seen.hits[i];
    });
    classes[slot] = {
      total: seen.total,
      within: seen.within,
      below: seen.below,
      above: seen.above,
      rate: seen.rate,
      median_width: median(mine.map((r) => r.high - r.low)),
      declined: declined[slot],
      first: mine[0].as_of,
      last: mine[mine.length - 1].as_of,
    };
  }
  return { classes, rows, first: rows[0]?.as_of ?? null, last: rows[rows.length - 1]?.as_of ?? null };
}
