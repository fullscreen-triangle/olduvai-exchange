/**
 * Fill an assembled extension: read its readings, then answer its slots as of a day.
 *
 * Two steps, kept apart on purpose:
 *
 * - `readAll` fetches. It is the only part that waits on anything, and what it returns is
 *   plain data.
 * - `answer` is arithmetic and two engines over that data, with no network and no clock. It
 *   takes the day it is asked for as an argument. ⭐ So the same function answers for today
 *   and for any past day, which is how the answer is checked against what then happened
 *   (`check.js`): the check does not imitate the forecast, it **is** the forecast, asked of
 *   an earlier day.
 *
 * # A filled slot
 *
 * `status` is one of: `stated`, `read`, `derived`, `estimated`, or `open`. An open slot has
 * `needs`: what would fill it. A slot that takes an open slot is open, and its `needs` names
 * that slot, so the first missing thing can be found by reading down the list.
 *
 * ⚠️ An estimate is the engine's or it is absent. When the decisions engine declines
 * (too few past values for the error budget, or a value it will not take), the slot is open
 * with the engine's own sentence. Nothing here fills in a number of its own.
 */

import { CYCLE_TOOLS, deriveCycle } from "./cycles.js";
import { digest, latestEvent, readingMeasure, sameTimeOfYear, totalMeasure, totalOver, valueAt, yearsAlike } from "./series.js";

/**
 * Read every bound reading slot. `read(datasetId, place, window, onProgress)` resolves to a
 * series `{dataset, variable, unit, period_days, rows, dropped, cell}` or rejects.
 * Returns `{series: {slot: series}, failed: {slot: reason}}`.
 */
export async function readAll(extension, read, onProgress = () => {}) {
  const place = extension.generated_for.place;
  const reading = extension.slots.filter((s) => s.role === "reading" && s.status === "bound");
  const series = {};
  const failed = {};
  await Promise.all(
    reading.map(async (s) => {
      try {
        const ids = s.binding.datasets ?? [s.binding.dataset];
        if (ids.length === 1) {
          series[s.slot] = await read(ids[0], place, s.window, (done, total) => onProgress(s.slot, done, total));
          return;
        }
        // Every dataset that covers the slot: read each, and keep them apart as well as joined.
        const progress = ids.map(() => [0, 0]);
        const parts = await Promise.all(
          ids.map((id, i) =>
            read(id, place, s.window, (done, total) => {
              progress[i] = [done, total];
              onProgress(s.slot, progress.reduce((n, p) => n + p[0], 0), progress.reduce((n, p) => n + p[1], 0));
            })
          )
        );
        series[s.slot] = joined(parts);
      } catch (e) {
        failed[s.slot] = String(e?.message ?? e);
      }
    })
  );
  return { series, failed, made: {} };
}

/**
 * Several datasets' readings of one variable as one series, in order of date, with each
 * dataset's own series kept under `parts`. A row gains its dataset as a last element.
 * ⚠️ The joined series is as late as its latest part, so nothing is counted as known before
 * every part would have had it.
 */
export function joined(parts) {
  const rows = parts.flatMap((p) => p.rows.map((r) => [...r, p.dataset])).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dropped = {};
  for (const p of parts) for (const [k, v] of Object.entries(p.dropped ?? {})) dropped[k] = (dropped[k] ?? 0) + v;
  return {
    dataset: parts.map((p) => p.dataset).join("+"),
    variable: parts[0].variable,
    unit: parts[0].unit,
    period_days: Math.max(...parts.map((p) => p.period_days)),
    lag_days: Math.max(...parts.map((p) => p.lag_days ?? 0)),
    rows,
    dropped,
    cell: parts[0].cell ?? null,
    parts: Object.fromEntries(parts.map((p) => [p.dataset, p])),
  };
}

/** The decisions engine's `reference-class` at one error budget, as `values → {low, high} | null`. */
export function estimator(dcs, alpha) {
  if (!dcs) return null;
  return (values) => {
    try {
      const out = dcs.referenceClass({ past: values, alpha });
      return out.estimate ? { low: out.estimate.low, high: out.estimate.high } : null;
    } catch {
      return null;
    }
  };
}

const fewestMemo = new WeakMap();

/** The fewest past values the engine takes at this error budget, asked of the engine. */
export function fewest(dcs, alpha) {
  let memo = fewestMemo.get(dcs);
  if (!memo) fewestMemo.set(dcs, (memo = new Map()));
  if (!memo.has(alpha)) {
    const out = dcs.referenceClass({ past: [1], alpha });
    memo.set(alpha, out.estimate ? 1 : out.detail.needs.records.need);
  }
  return memo.get(alpha);
}

const open = (needs, more = {}) => ({ status: "open", needs, ...more });

/**
 * Answer every slot as of `asOf`.
 *
 * `series` is `readAll`'s; `failed` its failures; `dcs` the wrapped decisions engine or
 * `null`; `engines` any other wrapped engine a tool of the reason is an entry's (`mbi`, the
 * microbiology core). Returns `{slots: {name: filled}, target}`.
 */
export function answer(reason, extension, read, asOf, params, dcs, engines = {}) {
  const { series, failed = {} } = read;
  // What the cycle tools make that is too large for a slot (`cycles.js`).
  read.made ??= {};
  const made = read.made;
  const estimate = estimator(dcs, params.alpha);
  const slots = {};
  let target = params.horizon_days != null ? sameDay(asOf, params.horizon_days) : null;

  for (const s of extension.slots) {
    if (s.status === "open") {
      slots[s.slot] = open(s.needs, s.sentence ? { sentence: s.sentence } : {});
      continue;
    }

    if (s.role === "stated") {
      const value = s.slot === "place" ? extension.generated_for.place : s.slot === "as_of" ? asOf : params[s.slot];
      slots[s.slot] = { status: "stated", value, by: s.binding.by };
      continue;
    }

    if (s.role === "reading") {
      const got = series[s.slot];
      slots[s.slot] = got
        ? { status: "read", dataset: got.dataset, ...digest(got), dropped: got.dropped ?? {}, cell: got.cell ?? null, ...(got.summary ?? {}) }
        : open(`the readings of ${s.binding.dataset}: ${failed[s.slot] ?? "they were not read"}`);
      continue;
    }

    // derived, estimated: every slot taken must be filled.
    const blocked = Object.values(s.takes).find((name) => !slots[name] || slots[name].status === "open");
    if (blocked) {
      slots[s.slot] = open(`\`${blocked}\`, which is open`, { blocked_by: blocked });
      continue;
    }
    slots[s.slot] = CYCLE_TOOLS.includes(s.binding.tool)
      ? deriveCycle(s, { slots, series, made, asOf, params, estimate, engines })
      : derive(s, slots, series, asOf, params, dcs);
  }
  // A reason about a capture has no horizon of its own: its target is the day the capture is due.
  if (reason.goal.kind === "capture") target = slots[reason.goal.among[0]]?.due?.slice(0, 10) ?? null;
  return { slots, target };
}

const sameDay = (asOf, days) => new Date(Date.parse(`${asOf}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

function derive(s, slots, series, asOf, params, dcs) {
  const tool = s.binding.tool;
  const withValue = (key) => params[s.with[key]];

  if (tool === "value-at") {
    const r = valueAt(series[s.takes.series], asOf);
    return r.value == null ? open(r.needs) : { status: "derived", value: r.value, date: r.date, age_days: r.age_days };
  }

  if (tool === "total-over") {
    const r = totalOver(series[s.takes.series], asOf, withValue("days"));
    return r.value == null ? open(r.needs) : { status: "derived", value: r.value, days: r.days, from: r.from, to: r.to };
  }

  if (tool === "latest-event") {
    const r = latestEvent(series[s.takes.series], asOf);
    return { status: "derived", value: r.value, age_days: r.age_days ?? null, none_since: r.none_since, read: r.read };
  }

  if (tool === "same-time-of-year") {
    const r = sameTimeOfYear(series[s.takes.series], asOf, params.horizon_days);
    return { status: "derived", past: r.past, target: r.target, missing: r.missing, count: r.past.length };
  }

  if (tool === "years-alike") {
    const all = slots[s.takes.past].past;
    const source = series[s.takes.series];
    const measure = s.with.measure === "total" ? totalMeasure(source, asOf, withValue("days")) : readingMeasure(source, asOf);
    const need = dcs ? fewest(dcs, params.alpha) : 0;
    const keep = Math.max(Math.ceil(all.length / 2), need);
    const r = yearsAlike(all, measure, keep);
    if (r.now == null) return open(`this year's ${s.with.measure === "total" ? "total" : "reading"} of ${source.variable} as of ${asOf}`);
    return { status: "derived", past: r.past, now: r.now, measured: r.measured, count: r.past.length, of: all.length };
  }

  if (tool === "reference-class") {
    if (!dcs) return open("the decisions engine, which is not loaded");
    const past = slots[s.takes.past].past;
    let out;
    try {
      out = dcs.referenceClass({ past: past.map((p) => p.value), alpha: params.alpha, unit: s.unit ?? "1" });
    } catch (e) {
      return open("past values the decisions engine takes", { sentence: `${e.code ?? "error"}: ${e.message}` });
    }
    if (!out.estimate) {
      return open(`${out.detail.needs.records.more} more earlier years: this error budget needs ${out.detail.needs.records.need} and there are ${out.detail.needs.records.have}`, {
        sentence: out.sentence,
        have: out.detail.needs.records.have,
        need: out.detail.needs.records.need,
      });
    }
    return {
      status: "estimated",
      low: out.estimate.low,
      high: out.estimate.high,
      coverage: out.estimate.coverage,
      basis: out.estimate.basis,
      median: out.detail.median,
      records: out.detail.records,
      class: s.class,
    };
  }

  return open(`an implementation of \`${tool}\` in the runner`);
}

/**
 * The record of a run: what was asked, what the extension was, how each slot was filled,
 * and the verdict. ⭐ This is what is kept when the extension is dropped. It holds the
 * digest of every series read and the past values every estimate was given, so the estimate
 * can be recomputed from the record by anyone with the same order-statistics rule.
 */
export function record({ reason, extension, params, slots, target, verdict, check, builds, made }) {
  return {
    kind: "olduvai-reason-run",
    version: 1,
    made,
    reason: reason.id,
    question: reason.question(params),
    place: extension.generated_for.place,
    as_of: extension.generated_for.as_of,
    target,
    params,
    extension: {
      name: extension.name,
      kept: false,
      entries: extension.entries,
      datasets: extension.datasets,
      tools: extension.tools.map((t) => `${t.entry}.${t.name}`),
      slots: extension.slots.map((s) => ({
        slot: s.slot,
        role: s.role,
        status: s.status,
        binding: s.binding ?? null,
        needs: s.needs ?? null,
        covering: s.covering ?? null,
      })),
    },
    slots,
    verdict,
    check: check ? { horizon_days: params.horizon_days, first: check.first, last: check.last, classes: check.classes } : null,
    builds,
  };
}
