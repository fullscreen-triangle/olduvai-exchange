/**
 * The panel below the columns: how the selected figure was reached (DERIVATION), everything
 * that stops or qualifies an answer (PROBLEMS), and the checks the workbench can show passed or
 * failed (CHECKS: receipts run again, the payment ledger's chain).
 */
import { PAYMENT_STATE, restsOnText } from "@/lib/finance/workbench";
import { formatBand } from "@/lib/finance/shape";

import { KIND, Status, cx } from "./kit";

const REASON_WORDS = {
  "nothing-observed": "no evidence bears on the claimed place and window",
  contested: "independent sources disagree about the region",
  "below-resolution": "the claimed point is closer to a boundary than any fix resolves",
  "margin-below-threshold": "too few independent sources to rule out every other region",
  "assumed-input": "it rests on an entry marked assumed",
};

export default function Panel({ fin, tab, setTab, selection, select, problems, onClose }) {
  const errors = problems.filter((p) => p.severity === "error").length;
  const verified = Object.values(fin.checks).filter((c) => !c.failure);
  const failed = verified.filter((c) => !c.matches).length + (fin.payments?.chain?.intact === false ? 1 : 0);
  return (
    <div className={cx("panel")} style={{ height: "100%" }}>
      <div className={cx("panelTabs")}>
        {[
          ["derivation", null],
          ["problems", <span key="b" className={cx("badge", errors ? "err" : problems.length ? "warn" : null)}>{problems.length}</span>],
          ["checks", <span key="c" className={cx("badge", failed ? "err" : "ok")}>{verified.length + (fin.payments?.chain ? 1 : 0)}</span>],
        ].map(([t, badge]) => (
          <button key={t} className={cx(tab === t && "on")} onClick={() => setTab(t)}>
            {t}
            {badge}
          </button>
        ))}
        <span className={cx("spacer")} />
        <button onClick={onClose} title="close the panel (Ctrl+J)">
          ×
        </button>
      </div>
      <div className={cx("panelBody")}>
        {tab === "derivation" && <Derivation fin={fin} selection={selection} select={select} />}
        {tab === "problems" && (
          <div>
            {problems.length === 0 && <p className={cx("empty")}>Nothing stops or qualifies the answers shown.</p>}
            {problems.map((p, i) => (
              <div
                key={i}
                className={cx("problem", p.severity)}
                style={{ cursor: p.key ? "pointer" : "default" }}
                onClick={() => p.key && select({ kind: "figure", id: p.key })}
              >
                <span className={cx("sev")}>{p.severity === "error" ? "⊗" : "⚠"}</span>
                <span>{p.message}</span>
                <span className="muted"> · {p.source}</span>
              </div>
            ))}
          </div>
        )}
        {tab === "checks" && (
          <div>
            {fin.payments?.chain && (
              <div className={cx("check")}>
                <span className={cx(fin.payments.chain.intact ? "st-solved" : "st-declined")}>{fin.payments.chain.intact ? "✓" : "✗"}</span>
                <b>payment ledger</b> <span>{fin.payments.chain.entries} entries, each naming the SHA-256 of the one before; {fin.payments.chain.intact ? "the chain is intact" : `broken at entry ${fin.payments.chain.broken_at}`}</span>
              </div>
            )}
            {Object.entries(fin.checks).map(([index, c]) => (
              <div key={index} className={cx("check")}>
                <span className={cx(c.failure ? "st-undecided" : c.matches ? "st-solved" : "st-declined")}>{c.failure ? "?" : c.matches ? "✓" : "✗"}</span>
                <b>receipt #{index}</b> <span>{c.failure ? c.failure.detail ?? c.failure.reason : c.matches ? "ran again; the same answer" : "ran again; a different answer"}</span>
              </div>
            ))}
            {!fin.payments?.chain && Object.keys(fin.checks).length === 0 && <p className={cx("empty")}>No check has run. Run a receipt again from Receipts.</p>}
          </div>
        )}
      </div>
    </div>
  );
}

function Derivation({ fin, selection, select }) {
  const base = fin.answer?.base;
  if (!selection) {
    return (
      <p className={cx("empty")}>
        Select a step in the source, a figure, a payment or a receipt: how it was reached appears here.{" "}
        <span className="muted">Ctrl+P finds anything by name; Esc clears the selection.</span>
      </p>
    );
  }
  if (selection.kind === "step") {
    const step = fin.form.steps.find((s) => s.id === selection.id);
    const figs = fin.rows.filter((r) => r.concerns.includes(selection.id));
    return (
      <div>
        <div className={cx("head")}>
          <span>
            step <b>{selection.id}</b>
          </span>
          {step && <span className={cx("chip", "static")}>{step.activity}</span>}
          {step && <span className={cx("chip", "static")}>{step.basis}</span>}
        </div>
        {step && (
          <p className={cx("fact")}>
            party <code>{step.party}</code> · quantity <code>{step.quantityLower || "—"}{step.quantityUpper ? `–${step.quantityUpper}` : ""} {step.unit}</code> · outlay{" "}
            <code>{step.outlayLower || "—"}{step.outlayUpper ? `–${step.outlayUpper}` : ""}</code> · source <code>{step.source || "—"}</code>
          </p>
        )}
        <h4 className="muted small" style={{ margin: "8px 0 4px", textTransform: "uppercase" }}>
          figures that concern it ({figs.length})
        </h4>
        <div className={cx("trail")}>
          {figs.map((r) => (
            <button key={r.key} className={cx("chip")} style={{ marginRight: 4, marginBottom: 4 }} onClick={() => select({ kind: "figure", id: r.key })}>
              <i className={cx("dot")} style={{ background: KIND[r.groupKind] }} />
              {r.group} › {r.label}
            </button>
          ))}
          {!figs.length && <span className="muted">{fin.answer ? "none" : "assess the lot to see them"}</span>}
        </div>
      </div>
    );
  }
  if (selection.kind === "figure") {
    const r = fin.rows.find((x) => x.key === selection.id);
    if (!r) return <p className={cx("empty")}>That figure is not in the current answer.</p>;
    return (
      <div>
        <div className={cx("head")}>
          <span>
            {r.group} › <b>{r.label}</b>
          </span>
          <span className={cx("chip", "static")}>
            <i className={cx("dot")} style={{ background: KIND[r.groupKind] }} />
            {r.groupKind}
          </span>
          <Status value={r.status} />
        </div>
        <p className={cx("fact")}>
          {r.groupKind === "place" ? (
            <>
              region <code>{r.region ?? "undecided"}</code>
            </>
          ) : (
            <>
              value <code>{formatBand(r.value)}</code> {r.unit}
              {r.assessed != null && (
                <>
                  {" "}
                  · assessed <code>{r.assessed}</code>
                </>
              )}
            </>
          )}
          {r.caption && <span className="muted"> · {r.caption}</span>}
        </p>
        {r.reasons.length > 0 && <p className={cx("fact")}>because {r.reasons.map((x) => REASON_WORDS[x] ?? x).join("; ")}</p>}
        <div className={cx("trail")}>
          {r.trail.map((t, i) => (
            <div key={i} className={cx("step")}>
              <div className={cx("stepStage")}>
                {t.stage} {t.what && <span className="muted">{t.what}</span>}
              </div>
              {t.value != null && <code>{t.value}</code>}
            </div>
          ))}
        </div>
        <div className={cx("cols")}>
          <section>
            <h4>rests on</h4>
            {r.restsOn.length ? restsOnText(r.restsOn, base).map((t, i) => <p key={i}>{t}</p>) : <p className="muted">nothing assumed: every input it reached was supplied</p>}
            <h4>steps it concerns</h4>
            <div>
              {r.concerns.map((s) => (
                <button key={s} className={cx("chip")} style={{ marginRight: 4 }} onClick={() => select({ kind: "step", id: s })}>
                  {s}
                </button>
              ))}
            </div>
          </section>
          <section>
            <h4>computed by</h4>
            <p>
              dcat-ap-plus-finance {fin.answer?.result?.software} · snapshot <code>{fin.answer?.result?.snapshot_key?.slice(0, 16)}</code>
            </p>
            <p>
              receipt #{fin.answer?.receipt?.index} <span className="muted">(Receipts runs it again)</span>
            </p>
            {r.detail && (
              <>
                <h4>detail</h4>
                <p className="small">{r.detail}</p>
              </>
            )}
          </section>
        </div>
      </div>
    );
  }
  if (selection.kind === "payment") {
    const p = (fin.payments?.payments ?? []).find((x) => x.reference === selection.id);
    if (!p) return <p className={cx("empty")}>That payment is not in this session&apos;s list.</p>;
    return (
      <div>
        <div className={cx("head")}>
          <span>
            payment <b>{p.reference}</b>
          </span>
          <Status value={p.state} />
          <span className="muted">{PAYMENT_STATE[p.state]}</span>
        </div>
        <p className={cx("fact")}>
          invoice <code>{p.invoice}</code> (<code>{String(p.invoice_sha256).slice(0, 12)}</code>) · <code>{p.amount} {p.currency}</code> · {p.method}
          {p.wallet && <> · wallet {p.wallet}</>}
          {p.paynowreference && <> · gateway reference <code>{p.paynowreference}</code></>}
        </p>
        <div className={cx("trail")}>
          <div className={cx("step")}>
            <div className={cx("stepStage")}>initiated</div>
            <code>{p.initiated}</code>
          </div>
          {p.history.map((h, i) => (
            <div key={i} className={cx("step")}>
              <div className={cx("stepStage")}>
                {h.status} <span className="muted">via {h.via}</span>
              </div>
              <code>{h.at}</code>
            </div>
          ))}
        </div>
        {p.error && <p className={cx("fact")}>the gateway said: {p.error}</p>}
        <div className={cx("cols")}>
          <section>
            <h4>remittances owed</h4>
            {(p.remittances ?? []).map((r) => (
              <p key={r.role}>
                {r.role} <code>{r.amount}</code> <span className="muted">{r.to}</span>
                {(p.remitted ?? []).some((x) => x.role === r.role) ? " · paid" : p.state === "paid" ? " · due" : ""}
              </p>
            ))}
          </section>
          <section>
            <h4>how a status is trusted</h4>
            <p className="small">Only a status whose SHA-512 hash verifies under the integration key is recorded, and a posted status is confirmed by polling the gateway before it counts.</p>
          </section>
        </div>
      </div>
    );
  }
  if (selection.kind === "receipt") {
    const r = fin.receipts.find((x) => x.index === selection.id);
    return r ? (
      <div>
        <div className={cx("head")}>
          receipt <b>#{r.index}</b> <span className={cx("chip", "static")}>{r.operation}</span> <span className="muted">{r.subject}</span>
        </div>
        <div className={cx("trail")}>
          {r.files.map((f) => (
            <div key={f.path} className={cx("step")}>
              <div className={cx("stepStage")}>{f.path}</div>
              <code>{f.sha256.slice(0, 16)}</code>
            </div>
          ))}
          <div className={cx("step")}>
            <div className={cx("stepStage")}>answer</div>
            <code>{r.answer_sha256.slice(0, 16)}</code>
          </div>
        </div>
      </div>
    ) : null;
  }
  if (selection.kind === "tick") {
    const st = (fin.record?.steps ?? []).find((s) => s.tick === selection.id);
    return st ? (
      <div>
        <div className={cx("head")}>
          record step <b>{st.tick}</b> <span className={cx("chip", "static")}>{st.activity}</span> <span className={cx("chip", "static")}>{st.source}</span>
        </div>
        <p className={cx("fact")}>
          {st.quantity ? `${st.quantity.value} ${st.quantity.unit}, ${st.quantity.precision != null ? `±${st.quantity.precision * 100}%` : "tolerance not stated (20% is assumed in the floor)"}` : "no quantity"} · {st.outcome} · {st.phase}
          {st.supersedes != null && ` · corrects step ${st.supersedes}`}
        </p>
        {st.note && <p className={cx("fact")}>note: {st.note}</p>}
      </div>
    ) : null;
  }
  return null;
}
