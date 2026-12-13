import { MEASURES, OPS, checkProfile } from "@/lib/gdw/profile";

/**
 * The profile, editable: sowing date, crop settings, stages and requirements.
 *
 * ⭐ The profile JSON **is** the state. Every control here edits a field of it and hands the new
 * object up; the report reads nothing else. So what the page downloads as `profile.json` is
 * exactly what the report was run against — there is no second, hidden copy of a threshold.
 *
 * ⚠️ Problems are listed, not prevented. A threshold typed with its ends swapped shows a problem
 * and disables "Get report"; the field keeps what was typed. Clamping it would be the page deciding
 * what the grower meant.
 */
export default function ProfileEditor({ profile, onChange }) {
  const problems = checkProfile(profile);
  const set = (fn) => {
    const next = structuredClone(profile);
    fn(next);
    onChange(next);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Title">
          <input
            className={`${INPUT} w-full`}
            value={profile.title}
            onChange={(e) => set((p) => (p.title = e.target.value))}
          />
        </Field>
        <Field label="Sown on">
          <input
            type="date"
            className={`${INPUT} w-full`}
            value={profile.season.sowing}
            onChange={(e) => set((p) => (p.season.sowing = e.target.value))}
          />
        </Field>
        <Field label="Crop height (m) — the height wind is brought down to">
          <input
            type="number"
            step="0.1"
            min="0.1"
            className={`${INPUT} w-full`}
            value={profile.settings.crop_height_m}
            onChange={(e) => set((p) => (p.settings.crop_height_m = Number(e.target.value)))}
          />
        </Field>
        <Field label="Roughness length of the field (m), low – high">
          <div className="flex gap-2">
            {[0, 1].map((k) => (
              <input
                key={k}
                type="number"
                step="0.01"
                min="0.001"
                className={`${INPUT} w-full`}
                value={profile.settings.roughness_length_m[k]}
                onChange={(e) => set((p) => (p.settings.roughness_length_m[k] = Number(e.target.value)))}
              />
            ))}
          </div>
        </Field>
      </div>

      <div>
        <h3 className={H3}>Stages, in days after sowing</h3>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-[13px]">
            <thead className="text-left text-[11px] uppercase tracking-wider text-muted/70">
              <tr>
                <th className="px-3 py-2 font-normal">Stage</th>
                <th className="px-3 py-2 font-normal">From day</th>
                <th className="px-3 py-2 font-normal">To day</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {profile.stages.map((s, i) => (
                <tr key={s.key}>
                  <td className="px-3 py-1.5 text-light/90">{s.label}</td>
                  {["start_day", "end_day"].map((f) => (
                    <td key={f} className="px-3 py-1.5">
                      <input
                        type="number"
                        className={`${INPUT} w-24`}
                        value={s[f]}
                        onChange={(e) => set((p) => (p.stages[i][f] = Number(e.target.value)))}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className={H3}>Requirements</h3>
        <ul className="space-y-3">
          {profile.requirements.map((r, i) => (
            <Requirement
              key={`${r.id}-${i}`}
              r={r}
              stages={profile.stages}
              onEdit={(fn) => set((p) => fn(p.requirements[i]))}
              onRemove={() => set((p) => p.requirements.splice(i, 1))}
            />
          ))}
        </ul>
        <button
          type="button"
          className={`${BUTTON} mt-3`}
          onClick={() =>
            set((p) =>
              p.requirements.push({
                id: `requirement-${p.requirements.length + 1}`,
                label: "New requirement",
                measure: "temperature",
                stages: "any",
                op: "at-most",
                threshold: { hi: 35, unit: "°C" },
                why: "Written by the grower.",
                basis: "asserted: set by the grower",
              })
            )
          }
        >
          Add a requirement
        </button>
      </div>

      {problems.length > 0 && (
        <div className="rounded-xl border border-[#d0604a]/50 bg-[#d0604a]/10 px-4 py-3 text-[13px] text-light/90">
          <p className="mb-1 text-[11px] uppercase tracking-wider text-[#d0604a]">
            The profile cannot be run yet
          </p>
          <ul className="list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Requirement({ r, stages, onEdit, onRemove }) {
  const m = MEASURES[r.measure];
  const needsLo = r.op === "at-least" || r.op === "between";
  const needsHi = r.op === "at-most" || r.op === "between";
  return (
    <li className="rounded-xl border border-border bg-surface/30 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={`${INPUT} w-full flex-1 sm:w-auto sm:min-w-[14rem]`}
          value={r.label}
          onChange={(e) => onEdit((x) => (x.label = e.target.value))}
        />
        <button type="button" onClick={onRemove} className="text-[12px] text-muted hover:text-light">
          Remove
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
        <select
          className={`${INPUT} w-full sm:w-auto`}
          value={r.measure}
          onChange={(e) =>
            onEdit((x) => {
              x.measure = e.target.value;
              x.threshold.unit = MEASURES[e.target.value].units[0];
            })
          }
        >
          {Object.entries(MEASURES).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
              {v.tool ? ` (engine: ${v.tool})` : ""}
            </option>
          ))}
        </select>
        <select className={INPUT} value={r.op} onChange={(e) => onEdit((x) => (x.op = e.target.value))}>
          {Object.entries(OPS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {needsLo && (
          <input
            type="number"
            step="any"
            className={`${INPUT} w-24`}
            value={r.threshold.lo ?? ""}
            onChange={(e) => onEdit((x) => (x.threshold.lo = e.target.value === "" ? undefined : Number(e.target.value)))}
          />
        )}
        {r.op === "between" && <span className="text-muted">and</span>}
        {needsHi && (
          <input
            type="number"
            step="any"
            className={`${INPUT} w-24`}
            value={r.threshold.hi ?? ""}
            onChange={(e) => onEdit((x) => (x.threshold.hi = e.target.value === "" ? undefined : Number(e.target.value)))}
          />
        )}
        <select
          className={INPUT}
          value={r.threshold.unit}
          onChange={(e) => onEdit((x) => (x.threshold.unit = e.target.value))}
        >
          {(m?.units ?? [r.threshold.unit]).map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={r.stages === "any"}
            onChange={(e) => onEdit((x) => (x.stages = e.target.checked ? "any" : []))}
          />
          every stage
        </label>
        {r.stages !== "any" &&
          stages.map((s) => (
            <label key={s.key} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={r.stages.includes(s.key)}
                onChange={(e) =>
                  onEdit((x) => {
                    x.stages = e.target.checked
                      ? [...x.stages, s.key]
                      : x.stages.filter((k) => k !== s.key);
                  })
                }
              />
              {s.label}
            </label>
          ))}
      </div>
      {r.why && <p className="mt-2 text-[12px] leading-relaxed text-muted/80">{r.why}</p>}
      <p className="mt-1 text-[11px] text-muted/50">{r.basis}</p>
    </li>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] uppercase tracking-wider text-muted/70">{label}</span>
      {children}
    </label>
  );
}

export const INPUT =
  "min-w-0 max-w-full rounded-lg border border-border bg-dark px-2.5 py-1.5 text-[13px] text-light outline-none focus:border-primary/70";
export const BUTTON =
  "rounded-lg border border-border px-3 py-1.5 text-[12px] text-light transition-colors hover:bg-surfaceHover disabled:opacity-40";
const H3 = "mb-2 text-[11px] uppercase tracking-widest text-muted/70";
