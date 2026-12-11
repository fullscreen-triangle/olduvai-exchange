import { band, bytes, colour, fixed, iso, sensorKind, short, systemLabel } from "@/lib/gdc/format";

/**
 * What went in, and what was declared about it: recordings, clock offsets, systems.
 *
 * ⭐ These three tables are the part of the page a reader checks when a number above looks
 * wrong. Each admitted value names the systems that produced it; each system here names its
 * equation, its parameters with their bands, and a digest of the declaration — so "why is the
 * odometer declined in every window" has somewhere to go that is not the engine's source.
 *
 * ⚠️ Every parameter shows its **basis**: `stated` by the device, `supplied` by configuration,
 * or `derived` from the data. A supplied parameter is an authored number, and the column is
 * there so it cannot pass for a measured one.
 */

export function Recordings({ container, session }) {
  const byId = new Map((container.recordings ?? []).map((r) => [r.id, r]));
  const inputs = container.inputs ?? [];

  return (
    <div className="space-y-4">
      {(session.recordings ?? []).map((rid) => {
        const r = byId.get(rid);
        if (!r) return null;
        const files = inputs.filter((f) => f.recording === rid);
        return (
          <div key={rid} className="rounded-xl border border-border bg-surface/30 p-4">
            <p className="text-sm text-light/90">
              {r.vendor}
              {r.product ? ` (${r.product})` : ""}
              {rid === session.reference && (
                <span className="ml-2 rounded border border-primary/50 px-1.5 py-0.5 text-[10px] uppercase tracking-widest text-primary">
                  reference clock
                </span>
              )}
            </p>
            <p className="mt-1 text-[12px] tabular-nums text-muted/70">
              {iso(r.start)} – {iso(r.end)} · {fixed(r.end - r.start, 0)} s · {r.fixes} fixes
            </p>

            <ul className="mt-2 space-y-0.5 text-[12px] text-muted">
              {files.map((f) => (
                <li key={f.name} className="flex flex-wrap justify-between gap-x-4">
                  <span>
                    {f.name}
                    <span className="text-muted/50">
                      {" "}
                      · {f.format}
                      {f.name === r.primary_encoding ? " · primary" : ""} · {bytes(f.bytes)}
                    </span>
                  </span>
                  <code className="text-muted/50" title={`sha256 ${f.sha256}`}>
                    {short(f.sha256)}
                  </code>
                </li>
              ))}
            </ul>

            <p className="mt-3 flex flex-wrap gap-1.5">
              {(r.sensors ?? []).map((s) => (
                <span
                  key={s.id}
                  className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted"
                >
                  {s.kind} · {s.source}
                </span>
              ))}
            </p>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="text-[10px] uppercase tracking-widest text-muted/60">
                  <tr className="border-b border-border/60">
                    <th className="py-1.5 pr-3 font-normal">Channel</th>
                    <th className="py-1.5 pr-3 font-normal">Unit</th>
                    <th className="py-1.5 pr-3 text-right font-normal">Samples</th>
                    <th className="py-1.5 pr-3 text-right font-normal">Depth</th>
                    <th className="py-1.5 pr-3 font-normal">Sensors</th>
                    <th className="py-1.5 font-normal">Basis</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40 tabular-nums text-muted">
                  {(r.channels ?? []).map((ch) => (
                    <tr key={ch.quantity}>
                      <td className="py-1.5 pr-3 text-light/80">{ch.quantity}</td>
                      <td className="py-1.5 pr-3">{ch.unit}</td>
                      <td className="py-1.5 pr-3 text-right">{ch.samples}</td>
                      <td className="py-1.5 pr-3 text-right">{ch.depth}</td>
                      <td className="py-1.5 pr-3">{ch.sensors.map(sensorKind).join(" ∪ ")}</td>
                      <td className="py-1.5">{ch.basis}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Clock offsets between recordings.
 *
 * ⚠️ Two devices on one vehicle do not share a clock, and the offset between them is itself a
 * solved node with a band — not a constant subtracted before the analysis starts. `ρ max` is
 * the peak of the correlation the offset was found at; a low one means the two recordings did
 * not resemble each other enough to align confidently, and the status says what the engine
 * concluded from that.
 */
export function ClockOffsets({ session }) {
  const offsets = session.clock_offsets ?? [];
  if (!offsets.length) {
    return (
      <p className="text-sm leading-relaxed text-muted">
        A single recording, so there is no second clock to reconcile. ⚠️ That is also why nothing
        in a one-recording session can be corroborated by a disjoint sensor set from another
        device — only by a second sensor inside the same one.
      </p>
    );
  }
  return (
    <div>
      <p className="mb-2 text-[13px] leading-relaxed text-muted/80">
        Reference clock: {session.reference}. An offset <em>o</em> satisfies t<sub>ref</sub> = t
        <sub>rec</sub> + <em>o</em>.
      </p>
      <div className="overflow-x-auto rounded-xl border border-border bg-surface/30">
        <table className="w-full text-left text-[13px]">
          <thead className="text-[11px] uppercase tracking-widest text-muted/60">
            <tr className="border-b border-border/60">
              <th className="px-4 py-2 font-normal">Recording</th>
              <th className="px-4 py-2 font-normal">Aligned on</th>
              <th className="px-4 py-2 font-normal">Band (s)</th>
              <th className="px-4 py-2 text-right font-normal">ρ max</th>
              <th className="px-4 py-2 font-normal">Status</th>
              <th className="px-4 py-2 font-normal">Basis</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60 tabular-nums text-muted">
            {offsets.map((o) => (
              <tr key={o.id}>
                <td className="px-4 py-2 text-light/90">{o.recording}</td>
                <td className="px-4 py-2">
                  {o.quantity === "position"
                    ? "along-track speed of the fixes"
                    : o.quantity ?? "timestamp resolution only"}
                </td>
                <td className="px-4 py-2">{band(o.band, 2)}</td>
                <td className="px-4 py-2 text-right">{fixed(o.rho_max, 3)}</td>
                <td className="px-4 py-2">{o.status}</td>
                <td className="px-4 py-2">{o.basis}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Systems({ session }) {
  const systems = session.systems ?? [];
  if (!systems.length) return <p className="text-sm text-muted">No systems were declared.</p>;
  return (
    <ul className="space-y-3">
      {systems.map((d) => (
        <li key={d.id} className="rounded-xl border border-border bg-surface/30 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <p className="text-sm text-light/90">
              <span
                className="mr-2 inline-block h-2 w-2 rounded-full align-middle"
                style={{ background: colour(d.id) }}
              />
              {systemLabel(d.id)}
              <span className="ml-2 text-[11px] text-muted/60">
                {d.kind} · depth {d.depth}
              </span>
            </p>
            <code className="text-[11px] text-muted/50" title={`declaration digest ${d.digest}`}>
              {short(d.digest)}
            </code>
          </div>
          <p className="mt-1 text-[11px] text-muted/60">
            sensors: {d.sensors.map(sensorKind).join(" ∪ ") || "none — a model, not an observation"}
          </p>
          <code className="mt-2 block whitespace-pre-wrap break-words text-[12px] leading-relaxed text-muted">
            {d.equation}
          </code>
          {d.parameters.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] tabular-nums text-muted/80">
              {d.parameters.map((p) => (
                <li key={p.name}>
                  {p.name} = {p.band[0] === p.band[1] ? p.band[0] : band(p.band, 3)} {p.unit}
                  <span className="text-muted/50"> ({p.basis})</span>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}
