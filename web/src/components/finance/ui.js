/**
 * Small pieces the finance pages share: inputs, panels, status words, bands.
 *
 * ⭐ A status is printed as the tool's own word with the sentence that separates it from its
 * neighbours, never as a colour alone. `undecided` and `declined` are not degrees of
 * `solved`: one was computed and not established to the declared precision, the other could
 * not be computed for these inputs. A green/amber/red scale would read them as a score.
 */
import Link from "next/link";

import { formatBand } from "@/lib/finance/shape";

export const STATUS = {
  solved: { tone: "text-emerald-300/90", caption: "established to the declared precision" },
  undecided: { tone: "text-amber-300/90", caption: "computed, but not established to the declared precision" },
  declined: { tone: "text-red-300/90", caption: "not computable for these inputs" },
  corroborated: { tone: "text-emerald-300/90", caption: "the evidence decides it, and it agrees with the claim" },
  assumed: { tone: "text-amber-300/90", caption: "the evidence does not decide it, so the claim is carried and listed as an assumed input" },
  refuted: { tone: "text-red-300/90", caption: "independent evidence rules the claim out" },
};

export function Status({ value }) {
  const s = STATUS[value];
  return <span className={`text-[11px] ${s?.tone ?? "text-muted/60"}`}>{value ?? "unknown"}</span>;
}

export function StatusCaption({ value }) {
  const s = STATUS[value];
  return s ? <p className="mt-0.5 text-[11px] leading-relaxed text-muted/60">{s.caption}</p> : null;
}

export function Band({ cell, unit }) {
  return (
    <span className="tabular-nums text-light/90">
      {formatBand(cell)}
      {unit && cell && cell.lower !== null && <span className="text-muted/60"> {unit}</span>}
    </span>
  );
}

export function Panel({ label, children, className = "" }) {
  return (
    <section className={`rounded-xl border border-border bg-surface/40 p-5 ${className}`}>
      {label && <p className="mb-3 text-[11px] uppercase tracking-widest text-muted/70">{label}</p>}
      {children}
    </section>
  );
}

export function Note({ children }) {
  return <p className="text-[12px] leading-relaxed text-muted/70">{children}</p>;
}

const INPUT =
  "w-full rounded-md border border-border bg-dark/60 px-2 py-1.5 text-[13px] text-light placeholder:text-muted/40 focus:border-muted/60 focus:outline-none";

export function Field({ label, hint, className = "", ...props }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[11px] text-muted/70">{label}</span>
      <input className={INPUT} {...props} />
      {hint && <span className="mt-0.5 block text-[10px] text-muted/50">{hint}</span>}
    </label>
  );
}

export function Select({ label, options, className = "", ...props }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[11px] text-muted/70">{label}</span>
      <select className={INPUT} {...props}>
        {options.map((o) => {
          const [value, text] = Array.isArray(o) ? o : [o, o];
          return (
            <option key={value} value={value}>
              {text}
            </option>
          );
        })}
      </select>
    </label>
  );
}

export function Button({ children, tone = "plain", className = "", ...props }) {
  const look =
    tone === "primary"
      ? "border-primary/60 bg-primary/15 text-light hover:bg-primary/25"
      : tone === "quiet"
        ? "border-transparent text-muted hover:text-light"
        : "border-border bg-surface text-light hover:border-muted/60";
  return (
    <button
      type="button"
      className={`rounded-lg border px-3 py-1.5 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${look} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Problems({ items }) {
  if (!items?.length) return null;
  return (
    <div className="rounded-lg border border-red-400/30 bg-red-400/5 px-4 py-3" role="alert">
      <p className="mb-1 text-[11px] uppercase tracking-widest text-red-300/80">Not sent</p>
      <ul className="list-disc space-y-0.5 pl-4 text-[12px] text-muted">
        {items.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
    </div>
  );
}

/** A failure from the tool or the server, in their own words. */
export function Refused({ failure }) {
  if (!failure) return null;
  return (
    <div className="rounded-lg border border-amber-300/30 bg-amber-300/5 px-4 py-3" role="alert">
      <p className="mb-1 text-[11px] uppercase tracking-widest text-amber-200/80">
        {failure.reason ?? "refused"}
      </p>
      <p className="text-[12px] leading-relaxed text-muted">{failure.detail ?? failure.note}</p>
    </div>
  );
}

/** A receipt line: what can be recomputed, and where. */
export function ReceiptLine({ receipt }) {
  if (!receipt) return null;
  return (
    <p className="text-[11px] leading-relaxed text-muted/60">
      Receipt #{receipt.index} · {receipt.software} · answer{" "}
      <span className="font-mono">{receipt.answer_sha256?.slice(0, 12)}</span>
      {receipt.snapshot_key && (
        <>
          {" "}
          · snapshot <span className="font-mono">{receipt.snapshot_key.slice(0, 12)}</span>
        </>
      )}{" "}
      · <Link className="underline decoration-muted/40 hover:text-light" href="/dashboard/receipts">recompute it</Link>
    </p>
  );
}

/** POST JSON to a finance operation; resolves to `{ ok, data }` or `{ ok: false, failure }`. */
export async function call(op, body) {
  try {
    const r = await fetch(`/api/finance/${op}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await r.json();
    return json.ok ? { ok: true, data: json.data } : { ok: false, failure: json };
  } catch {
    return { ok: false, failure: { reason: "offline", detail: "The application server did not respond." } };
  }
}
