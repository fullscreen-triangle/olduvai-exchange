import { useEffect, useMemo, useState } from "react";

import { load, families, parseRefusal, ENGINE_BUILD } from "@/lib/gdw/engine";
import { formFor, inputsOf } from "@/lib/gdw/form";
import { symbol, num } from "@/lib/gdw/units";
import { INPUT, BUTTON } from "./ProfileEditor";

/**
 * Every tool of the weather engine, with a form built from its manifest.
 *
 * Ported from the extension's own explorer (`ui/src/app/main.ts`, TypeScript, Vite) to this app's
 * React. ⭐ It is the engine's whole surface, not the part a crop profile uses: a participant asking
 * "what is the density altitude of my airstrip today" or "how much water does this sounding hold"
 * gets the same banded answer, with the same refusal sentence when the engine cannot give one.
 *
 * ⚠️ Inputs are in the slot's SI unit — kelvin, pascal, fractions — as the manifest declares them,
 * not converted. A form that converted would need a display unit per slot for 45 tools, and a
 * mistaken one would put a wrong number into the engine under a right-looking label. The unit is
 * printed beside every field instead.
 */
export default function WeatherTools() {
  const [engine, setEngine] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState("dew-point");
  const [fields, setFields] = useState(null);
  const [outcome, setOutcome] = useState(null);

  useEffect(() => {
    load().then(setEngine).catch((e) => setError(e.message));
  }, []);

  const manifest = engine?.describe();
  const tool = useMemo(() => manifest?.tools.find((t) => t.name === name), [manifest, name]);

  useEffect(() => {
    if (tool) {
      setFields(formFor(tool));
      setOutcome(null);
    }
  }, [tool]);

  if (error) return <p className="text-[13px] text-[#d0604a]">The weather engine did not load: {error}</p>;
  if (!manifest || !tool || !fields) return <p className="text-[13px] text-muted">Loading the weather engine…</p>;

  const evaluate = () => {
    const { inputs, errors } = inputsOf(fields);
    const out = engine.evaluate(tool.name, inputs);
    setOutcome({ ...out, errors });
  };
  const edit = (i, patch) => setFields((fs) => fs.map((f, k) => (k === i ? { ...f, ...patch } : f)));
  const refusal = outcome?.refused ? parseRefusal(outcome.refused) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className={INPUT} value={name} onChange={(e) => setName(e.target.value)}>
          {[...families(manifest)].map(([family, tools]) => (
            <optgroup key={family} label={family}>
              {tools.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <span className="text-[12px] text-muted">
          {manifest.tools.length} tools · {manifest.package} {manifest.version}
        </span>
      </div>

      <div>
        <p className="text-sm text-light/90">{tool.question}</p>
        <p className="mt-1 text-[12px] leading-relaxed text-muted/80">{tool.method}</p>
      </div>

      <div className="space-y-2">
        {fields.map((f, i) => (
          <div key={f.slot.slot} className="grid grid-cols-1 items-center gap-2 text-[13px] sm:grid-cols-[12rem_1fr]">
            <span className="text-muted" title={f.slot.doc}>
              {f.slot.slot}
              {f.slot.unit && <span className="text-muted/60"> [{symbol(f.slot.unit)}]</span>}
            </span>
            {f.kind === "quantity" && (
              <span className="flex flex-wrap items-center gap-2">
                <input type="number" step="any" className={`${INPUT} w-32`} value={f.low} onChange={(e) => edit(i, { low: e.target.value })} />
                {!f.point && (
                  <>
                    <span className="text-muted">to</span>
                    <input type="number" step="any" className={`${INPUT} w-32`} value={f.high} onChange={(e) => edit(i, { high: e.target.value })} />
                  </>
                )}
                <label className="flex items-center gap-1 text-[12px] text-muted">
                  <input type="checkbox" checked={f.point} onChange={(e) => edit(i, { point: e.target.checked })} /> point
                </label>
              </span>
            )}
            {f.kind === "point" && (
              <input type="number" step="any" className={`${INPUT} w-32`} value={f.value} onChange={(e) => edit(i, { value: e.target.value })} />
            )}
            {f.kind === "boolean" && (
              <input type="checkbox" checked={f.value} onChange={(e) => edit(i, { value: e.target.checked })} />
            )}
            {f.kind === "term" && (
              <select className={INPUT} value={f.value} onChange={(e) => edit(i, { value: e.target.value })}>
                {f.slot.terms.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            )}
            {f.kind === "json" && (
              <textarea
                className={`${INPUT} h-24 font-mono text-[12px]`}
                placeholder={f.slot.shape}
                value={f.text}
                onChange={(e) => edit(i, { text: e.target.value })}
              />
            )}
          </div>
        ))}
      </div>

      <button type="button" className={BUTTON} onClick={evaluate}>
        Evaluate
      </button>

      {outcome?.errors?.length > 0 && (
        <p className="text-[12px] text-[#d0604a]">Left out, as not JSON: {outcome.errors.join("; ")}</p>
      )}
      {outcome?.values && (
        <ul className="divide-y divide-border/60 rounded-xl border border-border bg-surface/30 text-[13px]">
          {tool.outputs.map((o) => {
            const lo = outcome.values[o.k1[0]];
            const hi = outcome.values[o.k1[1]];
            return (
              <li key={o.slot} className="flex justify-between gap-4 px-4 py-2">
                <span className="text-muted" title={o.doc}>
                  {o.slot}
                </span>
                <span className="tabular-nums text-light/90">
                  {o.kind === "quantity"
                    ? `${num(lo)}${hi !== lo ? ` – ${num(hi)}` : ""} ${symbol(o.unit)}`
                    : JSON.stringify(outcome.values[o.k1[0]])}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {outcome?.refused && (
        <div className="rounded-xl border border-border bg-surface/30 px-4 py-3 text-[13px]">
          <p className="text-light/90">{outcome.refused}</p>
          {refusal && (
            <p className="mt-1 text-[12px] text-muted">
              {refusal.label} · blocked by the {refusal.blocker} · needs {refusal.needs}
            </p>
          )}
        </div>
      )}
      <p className="text-[11px] text-muted/40">
        {ENGINE_BUILD.repository}@{ENGINE_BUILD.commit.slice(0, 7)}. Runs in this tab.
      </p>
    </div>
  );
}
