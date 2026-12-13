/**
 * The sensor-dependency rows the cycle check on the Foreman page uses.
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
        <div key={i} className="flex flex-wrap items-end gap-2">
          <Field className="min-w-[7rem] flex-1" label="Sensor" value={d.sensor} placeholder="buyer-terminal" onChange={(e) => setRows(update(rows, i, { sensor: e.target.value }))} />
          <span className="pb-2 text-muted/50">depends on</span>
          <Field className="min-w-[7rem] flex-1" label="Ancestor" value={d.depends_on} placeholder="buyer-account" onChange={(e) => setRows(update(rows, i, { depends_on: e.target.value }))} />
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
