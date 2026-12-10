/**
 * Row editors shared by the Costs and Places pages: place claims, evidence, and the sensor
 * dependencies a participant may add.
 *
 * ⚠️ A dependency row can only *merge* sources upstream. The editor says so beside the rows,
 * because the natural misreading of a "sensors" table is that listing more sensors buys more
 * independence, and it is the opposite.
 */
import { Button, Field, Select } from "./ui";

/** The value of the first option, whether options are strings or `[value, text]` pairs. */
function first(options) {
  const o = options?.[0];
  return Array.isArray(o) ? o[0] : o ?? "";
}

export function update(rows, i, patch) {
  return rows.map((r, j) => (j === i ? { ...r, ...patch } : r));
}

export function remove(rows, i) {
  return rows.filter((_, j) => j !== i);
}

function RowShell({ children, onRemove }) {
  return (
    <div className="relative rounded-lg border border-border/70 bg-dark/30 p-3">
      {children}
      <button
        type="button"
        onClick={onRemove}
        className="absolute right-2 top-1.5 text-[11px] text-muted/50 hover:text-red-300"
        aria-label="Remove row"
      >
        remove
      </button>
    </div>
  );
}

export function ClaimRows({ rows, setRows, steps, stepLabel = "Step" }) {
  return (
    <div className="space-y-2">
      {rows.map((c, i) => (
        <RowShell key={i} onRemove={() => setRows(remove(rows, i))}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {steps ? (
              <Select label={stepLabel} value={c.step} options={steps} onChange={(e) => setRows(update(rows, i, { step: e.target.value }))} />
            ) : (
              <Field label={stepLabel} value={c.step} placeholder="delivery" onChange={(e) => setRows(update(rows, i, { step: e.target.value }))} />
            )}
            <Field label="Longitude °" value={c.lon} inputMode="decimal" onChange={(e) => setRows(update(rows, i, { lon: e.target.value }))} />
            <Field label="Latitude °" value={c.lat} inputMode="decimal" onChange={(e) => setRows(update(rows, i, { lat: e.target.value }))} />
            <Field label="Radius m" value={c.radius} inputMode="decimal" onChange={(e) => setRows(update(rows, i, { radius: e.target.value }))} />
            <Field label="From (UTC)" type="datetime-local" value={c.start} onChange={(e) => setRows(update(rows, i, { start: e.target.value }))} />
            <Field label="To (UTC)" type="datetime-local" value={c.end} onChange={(e) => setRows(update(rows, i, { end: e.target.value }))} />
            <Field className="col-span-2" label="Claimed by" value={c.source ?? ""} placeholder="delivery note" onChange={(e) => setRows(update(rows, i, { source: e.target.value }))} />
          </div>
        </RowShell>
      ))}
      <Button
        onClick={() =>
          setRows([...rows, { step: first(steps), lon: "", lat: "", radius: "100", start: "", end: "", source: "" }])
        }
      >
        Add a claim
      </Button>
    </div>
  );
}

export function EvidenceRows({ rows, setRows, steps, stepLabel = "Step" }) {
  return (
    <div className="space-y-2">
      {rows.map((e, i) => (
        <RowShell key={i} onRemove={() => setRows(remove(rows, i))}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {steps ? (
              <Select label={stepLabel} value={e.step} options={steps} onChange={(ev) => setRows(update(rows, i, { step: ev.target.value }))} />
            ) : (
              <Field label={stepLabel} value={e.step} onChange={(ev) => setRows(update(rows, i, { step: ev.target.value }))} />
            )}
            <Field label="Id" value={e.id} placeholder="fix-1" onChange={(ev) => setRows(update(rows, i, { id: ev.target.value }))} />
            <Select
              label="Kind"
              value={e.kind}
              options={[["position", "position fix"], ["shadow", "shadow bearing"]]}
              onChange={(ev) => setRows(update(rows, i, { kind: ev.target.value }))}
            />
            <Field label="Sensors" value={e.sensors} placeholder="gps" hint="space-separated" onChange={(ev) => setRows(update(rows, i, { sensors: ev.target.value }))} />
            <Field label="Taken (UTC)" type="datetime-local" step="1" value={e.time ?? ""} onChange={(ev) => setRows(update(rows, i, { time: ev.target.value }))} />
            {e.kind === "position" ? (
              <>
                <Field label="Longitude °" value={e.lon ?? ""} inputMode="decimal" onChange={(ev) => setRows(update(rows, i, { lon: ev.target.value }))} />
                <Field label="Latitude °" value={e.lat ?? ""} inputMode="decimal" onChange={(ev) => setRows(update(rows, i, { lat: ev.target.value }))} />
                <Field label="Accuracy m" value={e.accuracy ?? ""} inputMode="decimal" onChange={(ev) => setRows(update(rows, i, { accuracy: ev.target.value }))} />
              </>
            ) : (
              <>
                <Field label="Shadow bearing from °" value={e.bearingLower ?? ""} inputMode="decimal" hint="clockwise from north" onChange={(ev) => setRows(update(rows, i, { bearingLower: ev.target.value }))} />
                <Field label="Shadow bearing to °" value={e.bearingUpper ?? ""} inputMode="decimal" onChange={(ev) => setRows(update(rows, i, { bearingUpper: ev.target.value }))} />
              </>
            )}
          </div>
        </RowShell>
      ))}
      <div className="flex gap-2">
        <Button onClick={() => setRows([...rows, { step: first(steps), id: "", kind: "position", sensors: "", time: "", lon: "", lat: "", accuracy: "" }])}>
          Add a position fix
        </Button>
        <Button onClick={() => setRows([...rows, { step: first(steps), id: "", kind: "shadow", sensors: "", time: "", bearingLower: "", bearingUpper: "" }])}>
          Add a shadow bearing
        </Button>
      </div>
    </div>
  );
}

export function SensorRows({ rows, setRows, declared }) {
  return (
    <div className="space-y-2">
      {declared?.length > 0 && (
        <p className="text-[12px] text-muted/70">
          Declared by the exchange:{" "}
          {declared.map((d) => `${d.sensor} → ${d.depends_on}`).join(", ")}.
        </p>
      )}
      {rows.map((d, i) => (
        <div key={i} className="flex items-end gap-2">
          <Field className="flex-1" label="Sensor" value={d.sensor} placeholder="buyer-terminal" onChange={(e) => setRows(update(rows, i, { sensor: e.target.value }))} />
          <span className="pb-2 text-muted/50">depends on</span>
          <Field className="flex-1" label="Ancestor" value={d.depends_on} placeholder="buyer-account" onChange={(e) => setRows(update(rows, i, { depends_on: e.target.value }))} />
          <Button tone="quiet" onClick={() => setRows(remove(rows, i))}>remove</Button>
        </div>
      ))}
      <Button onClick={() => setRows([...rows, { sensor: "", depends_on: "" }])}>Add a dependency</Button>
      <p className="text-[11px] leading-relaxed text-muted/50">
        ⚠️ A dependency can only merge sources: two readings whose sensors share an ancestor
        count as one witness. Nothing listed here can make two sensors independent.
      </p>
    </div>
  );
}
