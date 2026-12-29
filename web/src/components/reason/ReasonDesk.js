import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Field, PlaceFields, Refusal, Values } from "@/components/ext/parts";
import { CaptureViews, ScopeViews, StageViews, WaveCheck, WaveViews } from "@/components/reason/CycleViews";
import SpectacularView from "@/components/spectacular/SpectacularView";
import { ENGINE_BUILD as DCS_BUILD, load as loadDcs } from "@/lib/dcs/engine";
import { ENGINE_BUILD as GDW_BUILD, load as loadGdw } from "@/lib/gdw/engine";
import { ENGINE_BUILD as MBI_BUILD, load as loadMbi } from "@/lib/mbi/engine";
import { PROFILES_HREF } from "@/lib/profile/items";
import { artText, assemble } from "@/lib/reason/assemble";
import { checkOf, verdictOf } from "@/lib/reason/kinds";
import { makeReader } from "@/lib/reason/read";
import { paramsOf, reasonsFor } from "@/lib/reason/reasons";
import { answer, readAll, record } from "@/lib/reason/run";
import { readingFor } from "@/lib/reason/series";
import { MIN_CHECKS } from "@/lib/reason/verdict";
import { checkColumns, checkRows, checkSpec, readingColumns, readingRows, readingSpec } from "@/lib/reason/views";
import { DATASETS, catalogueTurtle } from "@/lib/registry/catalogue";
import { EXTENSIONS } from "@/lib/registry/extensions";

/**
 * A reason, run for the profile.
 *
 * # What happens when this mounts
 *
 * 1. The reasons that apply to the profile are generated (`lib/reason/reasons.js`).
 * 2. For the one shown, an extension is **assembled**: each slot is bound through the
 *    registry, readings to a dataset the weather engine's `covering` tool says covers the
 *    place (`assemble.js`).
 * 3. The readings are fetched (`read.js`), the slots answered as of the day asked for
 *    (`run.js`), and the same answer asked of every past day (`check.js`).
 * 4. The exchange gives its verdict (`verdict.js`), with each engine's statement beneath.
 * 5. The extension is dropped; the record of the run is kept in this browser.
 *
 * Both engines run in this tab. The server is asked only for readings, and it is told the
 * place and nothing else.
 *
 * ⚠️ The check takes about a second of arithmetic. It runs after the answer is on the page,
 * so a reader sees the estimate, marked as not yet held to the past, and then the verdict.
 */

const KEPT_KEY = "olduvai.reasons.v1";
const KEPT_MAX = 20;

const today = () => new Date().toISOString().slice(0, 10);
const n3 = (x) => (typeof x === "number" ? x.toFixed(3) : "—");
const pct = (x) => `${Math.round(x * 100)}%`;

function readKept() {
  try {
    const list = JSON.parse(window.localStorage.getItem(KEPT_KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function keepRecord(rec) {
  const same = (a) => a.reason === rec.reason && a.as_of === rec.as_of && a.params?.horizon_days === rec.params.horizon_days && a.place?.latitude === rec.place.latitude && a.place?.longitude === rec.place.longitude;
  const list = [rec, ...readKept().filter((a) => !same(a))].slice(0, KEPT_MAX);
  try {
    window.localStorage.setItem(KEPT_KEY, JSON.stringify(list));
  } catch {
    // Storage switched off or full: the record lasts as long as the page, and can be downloaded.
  }
  return list.length;
}

function download(name, type, body) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const STATUS_WORDS = {
  agree: "they agree",
  differ: "they differ",
  computed: "computed, not measured",
  "not-started": "not started",
  answered: "answered",
  unchecked: "not yet held to the past",
  "not-held": "not held",
  open: "open",
};

/**
 * `only` fixes the reason shown (the Predictions page shows one); without it the reader
 * chooses among those that apply.
 */
export default function ReasonDesk({ profile, tab, only = null, chosen: asked = null, onChoose = null }) {
  const applicable = useMemo(() => reasonsFor({ profile }), [profile]);
  // ⭐ Which reason is shown lives in the page's address when the page gives one (`chosen`,
  // `onChoose`), so a change of tab, a reload or a link keeps it. Without one it is kept here.
  const [own, setOwn] = useState(null);
  const reasonId = asked ?? own;
  const setReasonId = (id) => (onChoose ? onChoose(id) : setOwn(id));
  const chosenReason = applicable.find((a) => a.reason.id === (only ?? reasonId)) ?? (only ? null : applicable[0]) ?? null;
  const r = chosenReason?.reason ?? null;

  const [chosen, setChosen] = useState({});
  const params = useMemo(() => (r ? paramsOf(r, chosen) : null), [r, chosen]);
  const [asOf, setAsOf] = useState(null);
  const [state, setState] = useState({ phase: "idle" });
  const [progress, setProgress] = useState({});
  const [kept, setKept] = useState(0);

  useEffect(() => {
    setAsOf(today());
    setKept(readKept().length);
  }, []);

  const latitude = profile.place.latitude;
  const longitude = profile.place.longitude;
  const horizon = params?.horizon_days;

  useEffect(() => {
    if (!r || !asOf || !params) return undefined;
    let gone = false;
    const place = { latitude, longitude };
    setProgress({});
    setState({ phase: "engines" });

    (async () => {
      // The microbiology core is loaded only for a reason that asks a scope of it.
      const [g, d, m] = await Promise.allSettled([loadGdw(), loadDcs(), r.kind === "scope" ? loadMbi() : Promise.resolve(null)]);
      if (gone) return;
      const gdw = g.status === "fulfilled" ? g.value : null;
      const dcs = d.status === "fulfilled" ? d.value : null;
      const engines = { mbi: m.status === "fulfilled" ? m.value : null };
      const extension = assemble(r, { place, asOf, params, gdw });
      setState({ phase: "reading", extension });

      const read = await readAll(extension, makeReader(today()), (slot, done, total) => {
        if (!gone) setProgress((p) => ({ ...p, [slot]: [done, total] }));
      });
      if (gone) return;

      const a = answer(r, extension, read, asOf, params, dcs, engines);
      const base = { extension, read, slots: a.slots, target: a.target };
      setState({ phase: "checking", ...base, checked: null, verdict: verdictOf(r, a.slots, null, params) });

      // Let the answer paint before a second of arithmetic holds the tab.
      await new Promise((resolve) => setTimeout(resolve, 40));
      if (gone) return;
      const checked = dcs ? checkOf(r, extension, read, a.slots, params, dcs) : null;
      const v = verdictOf(r, a.slots, checked, params);
      const rec = record({
        reason: r,
        extension,
        params,
        slots: a.slots,
        target: a.target,
        verdict: v,
        check: checked,
        builds: { "geodcat-ap-plus-weather": GDW_BUILD.commit, decisions: DCS_BUILD.commit, ...(engines.mbi ? { "dcat-ap-plus-microbiology": MBI_BUILD.commit } : {}) },
        made: new Date().toISOString(),
      });
      setKept(keepRecord(rec));
      setState({ phase: "done", ...base, checked, verdict: v, record: rec });
    })().catch((err) => {
      if (!gone) setState({ phase: "failed", error: String(err?.message ?? err) });
    });

    return () => {
      gone = true;
    };
    // `params` changes identity with `chosen`; the horizon is the part of it a run depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, asOf, horizon, latitude, longitude]);

  if (!r) {
    return (
      <Refusal label="no reason" blocker="profile" needs="a profile that some reason applies to. Every reason so far needs a declared place." />
    );
  }

  const { extension, slots, verdict: v, checked, read } = state;
  const defs = new Map(r.slots.map((s) => [s.slot, s]));

  return (
    <>
      {tab === "report" && (
        <>
          <div className="x-grid">
            <section className="x-inputs" aria-label="Inputs">
              <h2 className="x-h2">Inputs</h2>
              <Field name="profile" doc="what this reason was generated for">
                <span>{profile.title}</span>{" "}
                <Link href={PROFILES_HREF} className="x-small" style={{ color: "var(--accent)" }}>
                  about
                </Link>
              </Field>
              {applicable.length > 1 && !only && (
                <Field name="reason" doc="what the exchange sets out to find">
                  <select className="x-in" value={r.id} onChange={(e) => setReasonId(e.target.value)} aria-label="reason">
                    {applicable.map((a) => (
                      <option key={a.reason.id} value={a.reason.id}>
                        {a.reason.label}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <PlaceFields place={profile.place} />
              <Field name="as_of" unit="date" doc="the day the question is asked for; an earlier day shows what then happened">
                <input
                  className="x-in"
                  type="date"
                  style={{ width: "11rem" }}
                  value={asOf ?? ""}
                  max={today()}
                  min="2001-01-01"
                  onChange={(e) => e.target.value && setAsOf(e.target.value)}
                  aria-label="as of"
                />
              </Field>
              {r.choices.horizon_days && (
                <Field name="horizon_days" unit="d" doc="how far ahead">
                  <span className="x-seg">
                    {r.choices.horizon_days.map((h) => (
                      <button key={h} type="button" className={`x-btn ${h === params.horizon_days ? "on" : ""}`} aria-pressed={h === params.horizon_days} onClick={() => setChosen((c) => ({ ...c, horizon_days: h }))}>
                        {h}
                      </button>
                    ))}
                  </span>
                </Field>
              )}
              <Field name="alpha" unit="1" doc="the error budget: the interval may miss this often">
                <input className="x-in" style={{ width: "5rem" }} readOnly value={params.alpha} aria-label="error budget" />
              </Field>
              <p className="x-muted x-small" style={{ marginBottom: 0 }}>
                Generated because {chosenReason.why}.
              </p>
            </section>

            <section className="x-result" aria-label="Answer" aria-live="polite">
              <h2 className="x-h2">Answer</h2>
              {(state.phase === "idle" || state.phase === "engines") && <p className="x-muted">Loading the engines…</p>}
              {state.phase === "reading" && <Reading extension={extension} progress={progress} />}
              {state.phase === "failed" && <Refusal label="failed" blocker="engine" needs="the run to finish; it stopped" sentence={state.error} />}
              {v && <Verdict r={r} v={v} slots={slots} params={params} target={state.target} checking={state.phase === "checking"} truth={r.goal.truth ? read?.series?.[r.goal.truth.series] : null} />}
            </section>
          </div>

          {slots && (
            <section style={{ marginTop: "1.2rem" }}>
              <h2 className="x-h2">Slots</h2>
              <p className="x-muted x-small">
                The profile this reason needs filled, in order. A slot that is open says what it needs; one that takes an open slot is open too.
              </p>
              <div className="x-scroll">
                <table className="x-table">
                  <thead>
                    <tr>
                      <th>slot</th>
                      <th>status</th>
                      <th>value</th>
                      <th>filled by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {extension.slots.map((s) => (
                      <tr key={s.slot}>
                        <td>
                          <code>{s.slot}</code>
                          {s.unit && <span className="x-muted"> ({s.unit})</span>}
                          <div className="x-muted x-small">{s.doc}</div>
                        </td>
                        <td>
                          <span className={`x-tag ${slots[s.slot].status === "open" ? "" : "x-accent"}`}>{slots[s.slot].status}</span>
                        </td>
                        <td>{slotText(defs.get(s.slot), slots[s.slot])}</td>
                        <td className="x-small">{bindingText(s)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {slots && r.kind === "capture" && state.phase !== "reading" && <CaptureViews made={read?.made} slots={slots} place={profile.place} placeName={profile.title} />}
          {slots && r.kind === "stage" && state.phase !== "reading" && <StageViews made={read?.made} slots={slots} />}
          {slots && r.kind === "wave" && state.phase !== "reading" && <WaveViews made={read?.made} slots={slots} />}
          {slots && r.kind === "scope" && state.phase !== "reading" && <ScopeViews slots={slots} />}

          {slots && !r.kind && read?.series?.greenness && state.phase !== "reading" && (
            <section style={{ marginTop: "1.2rem" }}>
              <h2 className="x-h2">The readings behind it</h2>
              <p className="x-muted x-small">
                Every reading of the cell, coloured by its part in the answer. Brush a view to see the same readings in the others.
              </p>
              <ReadingViews r={r} series={read.series.greenness} slots={slots} verdict={v} asOf={asOf} />
            </section>
          )}

          {state.record && (
            <section style={{ marginTop: "1.2rem" }}>
              <h2 className="x-h2">Record</h2>
              <p className="x-muted x-small">
                The extension is dropped when you leave; the record of the run is kept in this browser ({kept} kept, the newest {KEPT_MAX} at most). It
                holds the past values each estimate was given, so the interval can be recomputed from it by sorting them.
              </p>
              <div className="x-actions">
                <button type="button" className="x-btn" onClick={() => download(`${r.id}.${state.record.as_of}.record.json`, "application/json", JSON.stringify(state.record, null, 2))}>
                  Download this record
                </button>
                <button type="button" className="x-btn" onClick={() => download("reason-records.json", "application/json", JSON.stringify(readKept(), null, 2))}>
                  Download all kept
                </button>
              </div>
            </section>
          )}
        </>
      )}

      {tab === "check" &&
        (r.kind === "stage" ? (
          <StageCheck r={r} state={state} />
        ) : r.kind === "scope" ? (
          <Refusal
            label="nothing to hold it to"
            blocker="measurement"
            needs="a sample of this soil. The answer is a closure over the steps that were stated and the compounds that are present: it has no past to be asked of, and nothing here measures what this soil's life makes"
          />
        ) : r.kind === "wave" ? (
          state.phase === "done" ? <WaveCheck checked={state.checked} /> : <p className="x-muted">The check runs once the readings are in. {state.phase === "failed" ? state.error : "Still working…"}</p>
        ) : (
          <CheckTab r={r} state={state} params={params} />
        ))}
      {tab === "extension" && <ExtensionTab extension={extension} />}
      {tab === "sources" && <SourcesTab extension={extension} slots={slots} />}
    </>
  );
}

function Reading({ extension, progress }) {
  const reading = extension.slots.filter((s) => s.role === "reading" && s.status === "bound");
  return (
    <div>
      <p className="x-muted">Reading. The first read of a place takes a few minutes; the server keeps what it has read.</p>
      <dl className="x-facts">
        {reading.map((s) => {
          const [done, total] = progress[s.slot] ?? [0, null];
          return (
            <div key={s.slot} style={{ display: "contents" }}>
              <dt>{s.slot}</dt>
              <dd>
                {(s.binding.datasets ?? [s.binding.dataset]).join(", ")}: {total ? `${done} of ${total}` : "asking…"}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function Verdict({ r, v, slots, params, target, checking, truth }) {
  const happened = truth && target ? readingFor(truth, target) : null;
  const rows = [];
  if (v.slot && r.kind === "scope") {
    const now = slots.producible;
    rows.push({ slot: "can_be_made", doc: "compounds within reach of what is present", text: String(now.can.length) });
    rows.push({ slot: "steps_in_the_network", doc: `of ${now.reactions + now.left_out.length} stated; the rest are steps oxygen stops`, text: String(now.reactions) });
  } else if (v.slot && r.kind === "wave") {
    const w = slots.wave_below;
    const at = (cm) => w.rows.find((x) => x.depth_cm === cm);
    for (const cm of [10, 100]) {
      const x = at(cm);
      if (!x) continue;
      rows.push(cm === 10 ? { slot: "day_at_10_cm", doc: `swing of the day's cycle; ${x.day_delay_h.mid} hours late`, low: x.day_swing.low, high: x.day_swing.high, unit: "K" } : { slot: "year_at_1_m", doc: `swing of the year's cycle; ${x.year_delay_d.mid} days late`, low: x.year_swing.low, high: x.year_swing.high, unit: "K" });
    }
  } else if (v.slot && r.kind === "stage") {
    rows.push({ slot: r.goal.slot, doc: `counted on ${slots.count.on}`, low: v.low, high: v.high, unit: "d" });
  } else if (v.slot && r.kind === "capture") {
    rows.push({ slot: r.goal.slot, doc: `the mean over the ground at the capture due on ${target}`, low: v.low, high: v.high, unit: "" });
    const came = slots.prediction?.happened;
    if (came?.window_actual != null) {
      const inside = came.window_actual >= v.low && came.window_actual <= v.high;
      rows.push({ slot: "what_then_happened", doc: `capture of ${came.time.slice(0, 10)}: ${n3(came.window_actual)} over the ground, ${inside ? "inside" : "outside"} the interval; ${came.within} cells inside their bands, ${came.above} above, ${came.below} below`, yes: inside });
    }
  } else if (v.slot) {
    rows.push({ slot: r.goal.slot, doc: `on ${target}, ${params.horizon_days} days ahead`, low: v.low, high: v.high, unit: "" });
  }
  const now = slots.greenness_now;
  if (now?.status === "derived") rows.push({ slot: "greenness_now", doc: `reading of ${now.date}, ${now.age_days} days old`, low: now.value, high: now.value, unit: "" });
  const rain = slots.rain_before;
  if (rain?.status === "derived") rows.push({ slot: "rain_before", doc: `${rain.from} to ${rain.to}`, low: Math.round(rain.value * 10) / 10, high: Math.round(rain.value * 10) / 10, unit: "mm" });
  const burn = slots.last_burn;
  if (burn?.status === "derived") rows.push({ slot: "last_burn", doc: burn.value ? `${burn.age_days} days before` : `in ${burn.read} monthly layers`, text: burn.value ?? `none since ${burn.none_since}` });
  if (happened && v.slot) {
    const inside = happened.value >= v.low && happened.value <= v.high;
    rows.push({ slot: "what_then_happened", doc: `reading of ${happened.date}: ${n3(happened.value)}, ${inside ? "inside" : "outside"} the interval`, yes: inside });
  }

  const status =
    checking && (v.status === "unchecked" || v.status === "computed")
      ? "holding it to the past…"
      : r.kind === "stage" && v.status === "agree"
        ? "the three agree"
        : STATUS_WORDS[v.status];
  return (
    <>
      <p style={{ marginTop: 0 }}>
        <span className={`x-tag ${v.status === "answered" ? "x-accent" : ""}`}>{status}</span>
      </p>
      <p>{v.sentence}</p>
      {v.status === "open" && (
        <ul className="x-small">
          {v.needs.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {rows.length > 0 && <Values rows={rows} />}
      <details className="x-details" style={{ marginTop: "0.8rem" }}>
        <summary>{r.kind === "stage" ? "What each reading said" : r.kind === "wave" ? "Depth by depth, beside the weather model" : r.kind === "scope" ? "Compound by compound" : "What each estimate said"} ({v.statements.length})</summary>
        <ul className="x-small" style={{ paddingLeft: "1.1rem" }}>
          {v.statements.map((s) => (
            <li key={s.slot} style={{ marginBottom: "0.3rem" }}>
              <code>{s.slot}</code> <span className="x-muted">({s.of}{s.class ? `, ${s.class}` : ""})</span>
              <br />
              {s.text}
              {s.kept === false && <span className="x-held"> — did not keep its budget</span>}
              {s.sentence && <code className="x-sentence">{s.sentence}</code>}
            </li>
          ))}
        </ul>
      </details>
      <p className="x-muted x-small" style={{ marginBottom: 0 }}>
        {r.kind === "capture"
          ? "Greenness is the vegetation index of a cell of the ground, between 0 (bare) and 1 (dense green), from red and near-infrared light. It is not a count of plants or animals."
          : r.kind === "scope"
            ? "A step is a kind of reaction soils are known to carry out, stated by the exchange. The answer is a closure over those steps and what is present; it is not a measurement and not a rate."
            : r.kind === "wave"
            ? "A swing is the difference between the warmest and the coolest of a cycle. Everything below the surface here is computed from the surface and the soil; none of it is a probe's reading."
            : r.kind === "stage"
            ? "A day of the season is counted from this season's start. Greenness is the vegetation index of one satellite cell about 230 m across; the day's swing is of a surface cell about 1 km across."
            : "Greenness is the vegetation index of one satellite cell about 230 m across, between 0 (bare) and 1 (dense green). It is not a count of plants or animals."}
      </p>
    </>
  );
}

function slotText(def, f) {
  if (f.status === "open") {
    return (
      <>
        <strong>needs </strong>
        {f.needs}
        {f.sentence && <code className="x-sentence">{f.sentence}</code>}
      </>
    );
  }
  if (f.status === "stated") {
    if (def.slot === "place") return `${f.value.latitude.toFixed(5)}, ${f.value.longitude.toFixed(5)}`;
    return String(f.value);
  }
  if (f.status === "read") {
    const lost = Object.entries(f.dropped ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`);
    if (f.properties && f.cells) return `${f.properties} soil properties over ${f.cells.toLocaleString("en")} cells; predicted by the maps, not measured here`;
    if (f.properties) return `${f.properties} properties at ${f.depths ?? "six"} depths; predicted by the map, not measured at the place`;
        return `${f.captures ? `${f.captures.toLocaleString("en")} captures, ${f.readings.toLocaleString("en")} with clear cells` : `${f.readings.toLocaleString("en")} readings`}, ${f.first} to ${f.last}${f.lag_days ? `; the newest is ${f.lag_days} days late` : ""}${lost.length ? `; dropped: ${lost.join(", ")}` : ""}`;
  }
  if (f.status === "estimated" && def.tool === "stage-from-reading") {
    const where = f.ranges.length ? f.ranges.map((x) => (x.from === x.to ? `day ${x.from}` : `days ${x.from}–${x.to}`)).join(", ") : "no day";
    return `${n3(f.reading)} on ${f.reading_on} fits ${where} of ${f.seasons} earlier seasons; the count then was ${f.count_then.low}–${f.count_then.high}: ${f.fits ? "fits" : f.by == null ? "fits nowhere" : `${Math.abs(f.by)} days ${f.by < 0 ? "behind" : "ahead"}`}`;
  }
  if (f.status === "estimated" && def.tool === "predict-capture") {
    return `${n3(f.low)} – ${n3(f.high)} over ${f.cells.toLocaleString("en")} cells at the capture due ${f.due.slice(0, 19)}Z, promising ${pct(f.coverage)}, from ${f.records} blind predictions; ${f.banded_cells.toLocaleString("en")} cells have a band of their own`;
  }
  if (f.status === "estimated") return `${n3(f.low)} – ${n3(f.high)}, promising ${pct(f.coverage)}, from ${f.records} past values (median ${n3(f.median)})`;
  if (def.tool === "soil-situation") {
    const present = f.seeds.filter((x) => x.present).length;
    return `${present} of ${f.seeds.length} compounds present; ${f.aerated == null ? "how wet the soil is was not read" : `pores ${Math.round(f.saturation * 100)}% full of water, ${f.aerated ? "air reaches in" : "no air reaches in"}`}`;
  }
  if (def.tool === "scope") return `${f.can.length} compounds can be made from ${f.seeds.length} present, through ${f.reactions} steps${f.left_out.length ? ` (${f.left_out.length} left out: oxygen stops them)` : ""}; ${f.cannot.length} cannot`;
  if (def.tool === "thermal-diffusivity") {
    const t = f.strata[0];
    return `${f.strata.length} strata to ${f.strata[f.strata.length - 1].bottom} cm; at the top ${t.kappa_mm2_s.mid} mm²/s (${t.kappa_mm2_s.low} to ${t.kappa_mm2_s.high}): a day reaches ${t.day_cm.mid} cm and a year ${t.year_m.mid} m; how wet it runs is ${f.moisture}`;
  }
  if (def.tool === "wave-at-depth") {
    const a = f.rows.find((x) => x.depth_cm === 10);
    const b = f.rows.find((x) => x.depth_cm === 100);
    return `${f.rows.length} depths to ${f.deepest_cm} cm${a ? `; at 10 cm the day swings ${a.day_swing.mid} K, ${a.day_delay_h.mid} h late` : ""}${b ? `; at 1 m the year swings ${b.year_swing.mid} K, ${b.year_delay_d.mid} d late` : ""}`;
  }
  if (def.tool === "year-cycle" && def.of) return `the day's ${def.of} swings ${f.cycle.swing.value.toFixed(1)} K through the year about ${f.cycle.mean.value.toFixed(1)} K; highest near ${f.peak_day}, lowest near ${f.trough_day}; ${f.readings.toLocaleString("en")} periods`;
  if (def.tool === "year-cycle") return `swings ${n3(f.cycle.swing.value)} about ${n3(f.cycle.mean.value)}; peaks near ${f.peak_day}, lowest near ${f.trough_day}; ${f.readings.toLocaleString("en")} readings`;
  if (def.tool === "day-cycles") return `${f.readings.toLocaleString("en")} periods, ${f.first} to ${f.last}; newest swing ${f.newest.swing} K about ${f.newest.mean} K through ${f.newest.passes} passes`;
  if (def.tool === "season-start") {
    return f.started
      ? `between ${f.low} and ${f.high}${f.provisional ? " (one reading so far)" : ""}; greenness rose ${f.rise} above the season's lowest (${f.lowest})`
      : `not yet, as of the reading of ${f.newest} (${n3(f.newest_value)}); it has to stand above ${f.threshold}; ${f.started_by_now} of ${f.earlier} earlier seasons had started by this day`;
  }
  if (def.tool === "count-since") return `day ${f.low}–${f.high} on ${f.on}; day ${f.today_low}–${f.today_high} today`;
  if (def.tool === "next-pass") return `${f.next.time.slice(0, 19)}Z by ${f.next.platform}, which kept its repeat within ${f.next.kept_within_s} s over ${f.next.gaps_checked} returns; ${f.listed} captures listed`;
  // derived
  if (Array.isArray(f.past)) {
    const span = f.past.length ? `${Math.min(...f.past.map((p) => p.value)).toFixed(3)} – ${Math.max(...f.past.map((p) => p.value)).toFixed(3)}` : "none";
    if (f.of != null) return `${f.count} of ${f.of} earlier years, nearest ${def.with.measure === "total" ? `${f.now.toFixed(1)} mm` : n3(f.now)}; they read ${span}`;
    return `${f.count} earlier years for ${f.target}${f.missing ? ` (${f.missing} had no usable reading)` : ""}; they read ${span}`;
  }
  if (def.tool === "value-at") return `${n3(f.value)}, the reading of ${f.date} (${f.age_days} days old)`;
  if (def.tool === "total-over") return `${f.value.toFixed(1)} mm over ${f.days} days, ${f.from} to ${f.to}`;
  if (def.tool === "latest-event") return f.value ? `${f.value}, ${f.age_days} days before` : `none in ${f.read} monthly layers since ${f.none_since}`;
  return JSON.stringify(f.value);
}

function bindingText(s) {
  if (s.status === "open") return <span className="x-muted">nothing</span>;
  if (s.binding.kind === "stated") return `stated by the ${s.binding.by}`;
  if (s.binding.kind === "dataset") {
    return (
      <>
        {s.binding.datasets ? "datasets " : "dataset "}
        <code>{(s.binding.datasets ?? [s.binding.dataset]).join(", ")}</code>
        <div className="x-muted">chosen by {s.binding.chosen_by}{s.covering?.length > 1 ? ` among ${s.covering.join(", ")}` : ""}</div>
      </>
    );
  }
  return (
    <code>
      {s.binding.entry}.{s.binding.tool}
    </code>
  );
}

function ReadingViews({ r, series, slots, verdict: v, asOf }) {
  const pastSlot = v?.slot ? r.slots.find((s) => s.slot === v.slot)?.takes.past : null;
  const given = pastSlot && slots[pastSlot]?.past ? slots[pastSlot].past : NONE;
  const sameTime = slots.past_same_time?.past ?? NONE;
  const rows = useMemo(() => readingRows(series, { given, sameTime, asOf }), [series, given, sameTime, asOf]);
  const cols = useMemo(() => readingColumns(rows), [rows]);
  const build = useCallback((grid) => readingSpec(rows, { columns: grid }), [rows]);
  return <SpectacularView spec={build} columns={cols} minHeight={260} />;
}

function CheckTab({ r, state, params }) {
  const { checked, verdict: v } = state;
  const labels = useMemo(() => Object.fromEntries(r.slots.filter((s) => s.role === "estimated").map((s) => [s.slot, s.class])), [r]);
  const rows = useMemo(() => (checked ? checkRows(checked, labels) : []), [checked, labels]);
  const cols = useMemo(() => (rows.length ? checkColumns(rows) : null), [rows]);
  const build = useCallback((grid) => checkSpec(rows, { columns: grid }), [rows]);

  if (state.phase !== "done") return <p className="x-muted">The check runs once the readings are in. {state.phase === "failed" ? state.error : "Still working…"}</p>;
  if (!checked || !rows.length) {
    return <Refusal label="not checked" blocker="engine" needs="the decisions engine and enough past readings: the same question is asked of every earlier day and compared with what was then read" />;
  }
  const budget = 1 - params.alpha;
  return (
    <article>
      <h2 className="x-h2">Held to the past</h2>
      {r.kind === "capture" ? (
        <p className="x-method">
          Every capture after the first two years was predicted from the captures before it and then read. The first half of those predictions settled how long a miss
          lasts and whether rain moves greenness; the second half is what is counted here. Each of its bands came from the misses made before it. Captures a few days
          apart share weather, so the rate says how this procedure has done on this ground; it is not a probability with an error bar.
        </p>
      ) : (
        <p className="x-method">
          The same extension was answered as of every earlier day on which the series gained a reading, from what was known that day, and each interval
          was compared with the reading of its target day. Readings were taken to be as late then as they are today. The forecasts overlap, so the rate
          says how this procedure has done on this ground; it is not a probability with an error bar.
        </p>
      )}
      <div className="x-scroll">
        <table className="x-table">
          <thead>
            <tr>
              <th>{r.kind === "capture" ? "what the band was built from" : "past years given"}</th>
              <th className="x-num">checked</th>
              <th className="x-num">held</th>
              <th className="x-num">below</th>
              <th className="x-num">above</th>
              <th className="x-num">rate</th>
              <th className="x-num">median width</th>
              <th>kept its budget ({pct(budget)})</th>
            </tr>
          </thead>
          <tbody>
            {r.goal.among.map((slot) => {
              const c = checked.classes[slot];
              const kept = c?.total >= MIN_CHECKS && c.rate >= budget;
              return (
                <tr key={slot}>
                  <td>
                    {labels[slot]}
                    {v?.slot === slot && <span className="x-tag x-accent" style={{ marginLeft: "0.4rem" }}>the verdict&apos;s</span>}
                    <div className="x-muted x-small">
                      <code>{slot}</code>
                      {c?.first ? `, ${c.first} to ${c.last}` : ""}
                      {c?.declined ? `; ${c.declined} ${r.kind === "capture" ? "captures had too few earlier misses or too few clear cells" : "days had too few earlier years"}` : ""}
                    </div>
                  </td>
                  <td className="x-num">{c?.total ?? 0}</td>
                  <td className="x-num">{c?.within ?? "—"}</td>
                  <td className="x-num">{c?.below ?? "—"}</td>
                  <td className="x-num">{c?.above ?? "—"}</td>
                  <td className="x-num">{c?.total ? pct(c.rate) : "—"}</td>
                  <td className="x-num">{c?.total ? n3(c.median_width) : "—"}</td>
                  <td>{c?.total ? <span className={kept ? "x-yes" : "x-no"}>{String(kept)}</span> : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="x-muted x-small">
        The verdict takes the narrowest class that kept its budget over at least {MIN_CHECKS} past forecasts. &ldquo;Below&rdquo; and &ldquo;above&rdquo; say where the reading
        fell when the interval missed.
      </p>
      <div style={{ marginTop: "1rem" }}>{cols && <SpectacularView spec={build} columns={cols} minHeight={260} />}</div>
    </article>
  );
}

const READING_WORDS = { stage_by_colour: "the colour (greenness)", stage_by_day: "the shape of the day (its swing)" };

/** How each reading of the stage has stood against the count in earlier seasons. */
function StageCheck({ r, state }) {
  const { checked } = state;
  if (state.phase !== "done") return <p className="x-muted">The check runs once the readings are in. {state.phase === "failed" ? state.error : "Still working…"}</p>;
  if (!checked || !checked.rows.length) {
    return <Refusal label="not checked" blocker="engine" needs="the decisions engine and enough earlier seasons with a start: each earlier season is read from the seasons before it" />;
  }
  return (
    <article>
      <h2 className="x-h2">Held to earlier seasons</h2>
      <p className="x-method">
        For every earlier season that had enough seasons before it, each reading of that season was placed by its colour and by the shape of its day, from the seasons
        before it only, and set against that season&apos;s own count. A reading <em>fits</em> when the days it belongs to include the count. The width says how tightly a
        reading places the season by itself: the count&apos;s is the gap between the two readings its start fell between.
      </p>
      <div className="x-scroll">
        <table className="x-table">
          <thead>
            <tr>
              <th>reading</th>
              <th className="x-num">seasons</th>
              <th className="x-num">readings checked</th>
              <th className="x-num">fitted the count</th>
              <th className="x-num">behind</th>
              <th className="x-num">ahead</th>
              <th className="x-num">fitted no day</th>
              <th className="x-num">places the season within (median)</th>
              <th className="x-num">days off when it did not fit (median)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                the count
                <div className="x-muted x-small"><code>{r.goal.count}</code></div>
              </td>
              <td className="x-num">—</td>
              <td className="x-num">—</td>
              <td className="x-num">—</td>
              <td className="x-num">—</td>
              <td className="x-num">—</td>
              <td className="x-num">—</td>
              <td className="x-num">{checked.classes.count?.median_width != null ? `${Math.round(checked.classes.count.median_width)} d` : "—"}</td>
              <td className="x-num">—</td>
            </tr>
            {r.goal.among.map((slot) => {
              const c = checked.classes[slot];
              return (
                <tr key={slot}>
                  <td>
                    {READING_WORDS[slot] ?? slot}
                    <div className="x-muted x-small">
                      <code>{slot}</code>
                      {c?.first ? `, ${c.first} to ${c.last}` : ""}
                    </div>
                  </td>
                  <td className="x-num">{c?.seasons ?? 0}</td>
                  <td className="x-num">{c?.total ?? 0}</td>
                  <td className="x-num">{c?.total ? `${c.fits} (${pct(c.rate)})` : "—"}</td>
                  <td className="x-num">{c?.total ? c.behind : "—"}</td>
                  <td className="x-num">{c?.total ? c.ahead : "—"}</td>
                  <td className="x-num">{c?.total ? c.nowhere : "—"}</td>
                  <td className="x-num">{c?.total ? `${Math.round(c.median_width)} d` : "—"}</td>
                  <td className="x-num">{c?.median_off != null ? `${Math.round(c.median_off)} d` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="x-muted x-small">
        A band that promises four in five fits about that often by construction; what the table adds is how wide the days are that a reading fits, and which way it
        errs when it does not.
      </p>
    </article>
  );
}

function ExtensionTab({ extension }) {
  const text = useMemo(() => (extension ? artText(extension) : ""), [extension]);
  if (!extension) return <p className="x-muted">The extension is assembled once the engines are loaded…</p>;
  const used = new Set(extension.entries);
  return (
    <article>
      <h2 className="x-h2">The extension assembled for this reason</h2>
      <p className="x-method">
        It is generated for this reason, this place and this day from the entries of the exchange&apos;s registry, in the form the extensions declare
        themselves. It is not written anywhere and is gone when you leave; the record of the run is what is kept.
      </p>
      <div className="x-actions">
        <button type="button" className="x-btn" onClick={() => navigator.clipboard?.writeText(text)}>
          Copy
        </button>
      </div>
      <pre className="x-rdf">{text}</pre>

      <h2 className="x-h2" style={{ marginTop: "1.4rem" }}>The registry it was assembled from</h2>
      <div className="x-scroll">
        <table className="x-table">
          <thead>
            <tr>
              <th>entry</th>
              <th>mounted here</th>
              <th>what the exchange takes from it</th>
            </tr>
          </thead>
          <tbody>
            {EXTENSIONS.map((e) => (
              <tr key={e.id}>
                <td>
                  {e.label}
                  {used.has(e.id) && <span className="x-tag x-accent" style={{ marginLeft: "0.4rem" }}>in this extension</span>}
                  <div className="x-muted x-small">
                    <code>{e.id}</code>
                  </div>
                </td>
                <td>{e.mounted ? MOUNTED[e.mounted] : <span className="x-muted">no</span>}</td>
                <td className="x-small">
                  {e.note}
                  {e.tools.length > 0 && (
                    <div className="x-muted">
                      tools: {e.tools.map((t) => t.name).join(", ")}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

const NONE = Object.freeze([]);

const MOUNTED = { page: "in the page", server: "on the server", exchange: "the exchange's own" };

function SourcesTab({ extension, slots }) {
  const text = useMemo(() => catalogueTurtle(), []);
  const bySlot = new Map((extension?.slots ?? []).filter((s) => s.role === "reading").map((s) => [s.binding?.dataset, s]));
  return (
    <article>
      <h2 className="x-h2">The catalogue</h2>
      <p className="x-method">
        Every source of readings the exchange knows, as a dataset record. Which of them fills a slot is decided for each run by the weather
        extension&apos;s <code>covering</code> tool: a dataset is taken when it covers the place, the window and the variable, and something here can read it.
      </p>
      <div className="x-scroll">
        <table className="x-table">
          <thead>
            <tr>
              <th>dataset</th>
              <th>carries</th>
              <th>covers</th>
              <th>read here</th>
              <th>in this run</th>
            </tr>
          </thead>
          <tbody>
            {DATASETS.map((d) => {
              const s = bySlot.get(d.id);
              const f = s && slots ? slots[s.slot] : null;
              const considered = (extension?.slots ?? []).some((x) => x.covering?.includes(d.id));
              return (
                <tr key={d.id}>
                  <td>
                    <a href={d.landing} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>
                      {d.title}
                    </a>
                    <div className="x-muted x-small">
                      <code>{d.id}</code>, {d.publisher}
                    </div>
                    <div className="x-muted x-small">{d.rights}</div>
                  </td>
                  <td className="x-small">
                    {d.provides.map((v) => (
                      <div key={v}>
                        <code>{v}</code> ({d.carries[v].unit}): {d.carries[v].doc}
                      </div>
                    ))}
                  </td>
                  <td className="x-small">
                    {d.spatial.west === -180 && d.spatial.east === 180 ? "the world" : `${d.spatial.south}° to ${d.spatial.north}°, ${d.spatial.west}° to ${d.spatial.east}°`}
                    <br />
                    {d.temporal.start} to {d.temporal.end ?? "now"}
                    {d.resolution_m ? <><br />cells of {d.resolution_m} m</> : null}
                    <br />
                    {d.cadence}
                  </td>
                  <td>{d.reader ? <span className="x-yes">yes</span> : <span className="x-no">not yet</span>}</td>
                  <td className="x-small">
                    {s ? (
                      <>
                        fills <code>{s.slot}</code>
                        {f?.status === "read" && <div className="x-muted">{f.readings.toLocaleString("en")} readings, to {f.last}</div>}
                      </>
                    ) : considered ? (
                      "covers a slot; not the one taken"
                    ) : (
                      <span className="x-muted">not asked for</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h2 className="x-h2" style={{ marginTop: "1.4rem" }}>As GeoDCAT-AP</h2>
      <p className="x-muted x-small">
        In the vocabulary <code>geodcat-ap-plus-consumer</code> reads a catalogue in. A dataset still being added to is written with no end date.
      </p>
      <div className="x-actions">
        <button type="button" className="x-btn" onClick={() => navigator.clipboard?.writeText(text)}>
          Copy
        </button>
        <button type="button" className="x-btn" onClick={() => download("olduvai-sources.ttl", "text/turtle", text)}>
          Download .ttl
        </button>
      </div>
      <pre className="x-rdf">{text}</pre>
    </article>
  );
}
