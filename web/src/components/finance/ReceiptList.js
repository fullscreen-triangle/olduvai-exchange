/**
 * Every finance answer this participant was given, each one recomputable.
 *
 * ⭐ "Recompute" runs the tool again from the receipt's own bytes and compares digests. A
 * mismatch is shown as a mismatch, with both versions of the tool: it means the computation
 * changed since the answer was given, and that is exactly what someone relying on the old
 * answer needs to know. "Download" gives the whole receipt — every input file, the request,
 * the answer's digest — so the check can be repeated somewhere this server is not trusted.
 */
import { useState } from "react";

import { Button, Panel, Refused, call } from "./ui";

export default function ReceiptList({ data }) {
  const receipts = data.receipts ?? [];
  const [checks, setChecks] = useState({});
  const [failure, setFailure] = useState(null);

  if (!receipts.length) {
    return (
      <Panel label="No receipts yet">
        <p className="text-[13px] leading-relaxed text-muted">
          A receipt is kept for every answer from the Costs and Places pages. They are held in
          memory until the ledger exists, so a server restart clears them.
        </p>
      </Panel>
    );
  }

  async function verify(i) {
    setChecks((c) => ({ ...c, [i]: { busy: true } }));
    const r = await call(`receipts/${i}/verify`, {});
    if (r.ok) setChecks((c) => ({ ...c, [i]: r.data }));
    else {
      setChecks((c) => ({ ...c, [i]: null }));
      setFailure(r.failure);
    }
  }

  async function download(i) {
    const r = await call(`receipts/${i}`);
    if (!r.ok) return setFailure(r.failure);
    const blob = new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `olduvai-receipt-${i}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-3">
      <Refused failure={failure} />
      {[...receipts].reverse().map((r) => {
        const check = checks[r.index];
        return (
          <Panel key={r.index} label={`#${r.index} · ${r.operation}`}>
            <p className="text-[13px] text-light/90">{r.subject}</p>
            <p className="mt-1 text-[11px] text-muted/60">
              {r.software} · answer <span className="font-mono">{r.answer_sha256.slice(0, 16)}</span>
              {r.snapshot_key && (
                <>
                  {" "}· snapshot <span className="font-mono">{r.snapshot_key.slice(0, 16)}</span>
                </>
              )}
            </p>
            <p className="mt-1 text-[11px] text-muted/50">
              read {r.files.map((f) => `${f.path} (${f.sha256.slice(0, 8)})`).join(", ")}
            </p>
            <div className="mt-3 flex items-center gap-3">
              <Button onClick={() => verify(r.index)} disabled={check?.busy}>
                {check?.busy ? "Recomputing…" : "Recompute"}
              </Button>
              <Button tone="quiet" onClick={() => download(r.index)}>Download</Button>
              {check && !check.busy && (
                <span className={`text-[12px] ${check.matches ? "text-emerald-300/90" : "text-red-300/90"}`}>
                  {check.matches
                    ? "same bytes — the answer stands as given"
                    : `different bytes — computed by ${check.software_then}, now ${check.software_now}`}
                </span>
              )}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
