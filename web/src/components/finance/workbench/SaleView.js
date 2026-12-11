/**
 * A sale of the lot, its invoice, and its payment.
 *
 * Column A is the sale as the parties agreed it. Column B is the invoice `dcat-ap-plus-finance
 * settle` computes from it and the lot: the lines, the total the buyer owes, the seller's levy
 * withheld at the assessed amount, and the remittances. Column C collects the invoice through
 * the payment gateway and lists what the payment ledger holds.
 *
 * ⚠️ **The amount asked of the gateway is never one this page sends.** The server sends the
 * sale and the lot; the tool settles them again and asks for the total it computed. A payment
 * is `paid` only when a status the gateway signed says so, for that amount.
 */
import { useState } from "react";

import { PAYMENT_STATE } from "@/lib/finance/workbench";

import { Button, FieldRow, JsonView, KIND, Note, RowGrid, Select, Status, Tabs, cx } from "./kit";

export function SaleSource({ fin }) {
  const { sale, setSale, form } = fin;
  return (
    <>
      <Tabs label="A · sale" active="sale" onPick={() => {}} tabs={[{ id: "sale", label: `lines ${sale.lines.length}` }]} />
      <div className={cx("paneBody")}>
        <FieldRow label="sale">
          <input value={sale.sale} onChange={(e) => setSale({ ...sale, sale: e.target.value })} aria-label="sale name" />
        </FieldRow>
        <FieldRow label="seller">
          <Select value={sale.seller} options={form.parties.map((p) => [p.id, `${p.label || p.id} (${p.kind})`])} onChange={(v) => setSale({ ...sale, seller: v })} label="seller" />
        </FieldRow>
        <FieldRow label="buyer">
          <input value={sale.buyer} placeholder="who pays" onChange={(e) => setSale({ ...sale, buyer: e.target.value })} aria-label="buyer" />
        </FieldRow>
        <RowGrid
          rows={sale.lines}
          setRows={(lines) => setSale({ ...sale, lines })}
          addLabel="add a line"
          blank={() => ({ item: "", unit: "t", quantityLower: "", quantityUpper: "", unitPrice: "" })}
          columns={[
            { key: "item", label: "item", width: "1fr", placeholder: "maize, grade A" },
            { key: "quantityLower", label: "delivered", width: "80px" },
            { key: "quantityUpper", label: "≤", width: "60px", placeholder: "point" },
            { key: "unit", label: "unit", width: "50px" },
            { key: "unitPrice", label: `price / unit (${fin.setup?.currency?.code ?? ""})`, width: "110px" },
          ]}
        />
        <p className={cx("hint")}>
          The quantity delivered and the price the parties agreed. A line whose quantity is still a band (≥ and ≤ differ) is not invoiced: an invoice needs the quantity delivered, and the tool says so rather than choosing a value inside the band.
        </p>
        <div className={cx("sideActions")}>
          <Button onClick={fin.settle} disabled={!!fin.busy}>
            {fin.busy === "settle" ? "Settling…" : "Settle"}
          </Button>
        </div>
      </div>
    </>
  );
}

export function Invoice({ fin }) {
  const inv = fin.invoice?.invoice;
  const template = "1fr 110px 120px";
  return (
    <>
      <Tabs label="B · invoice" active="invoice" onPick={() => {}} tabs={[{ id: "invoice", label: inv ? inv.invoice : "invoice" }]} />
      <div className={cx("paneBody")}>
        {!inv && <p className={cx("hint")}>Settle the sale to see its invoice.</p>}
        {inv && (
          <div className={cx("grid")} style={{ minWidth: 0 }}>
            <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
              <span>line</span>
              <span style={{ textAlign: "right" }}>quantity × price</span>
              <span style={{ textAlign: "right" }}>amount</span>
            </div>
            <Group kind="invoice" name="lines" detail={`${inv.buyer} owes`} />
            {inv.lines.map((l, i) => (
              <div key={i} className={cx("row")} style={{ gridTemplateColumns: template }}>
                <span style={{ paddingLeft: 12 }}>{l.item}</span>
                <span className={cx("value")}>
                  {l.quantity.lower === l.quantity.upper ? l.quantity.lower : `${l.quantity.lower}–${l.quantity.upper}`} {l.unit} × {l.unit_price}
                </span>
                <span className={cx("value")}>{l.amount ?? <Status value="undecided" />}</span>
              </div>
            ))}
            <div className={cx("row")} style={{ gridTemplateColumns: template }}>
              <b style={{ paddingLeft: 12 }}>total</b>
              <span />
              <b className={cx("value")}>{inv.total ? `${inv.total} ${inv.currency_code}` : "not collectable"}</b>
            </div>
            <Group kind="levy" name="withheld from the seller" detail="at the assessed amount" />
            {inv.withholding.length === 0 && <p className={cx("hint")}>Nothing withheld. {inv.notes.join(" ")}</p>}
            {inv.withholding.map((w, i) => (
              <div key={i} className={cx("row")} style={{ gridTemplateColumns: template }} title={(w.reasons ?? []).join(", ")}>
                <span style={{ paddingLeft: 12 }}>
                  levy <Status value={w.status} />
                </span>
                <span className={cx("value")} title="the liability band">
                  {w.liability ? `${w.liability.lower}–${w.liability.upper}` : "—"}
                </span>
                <span className={cx("value")}>{w.amount}</span>
              </div>
            ))}
            <Group kind="statement" name="remittances" detail="owed by the exchange once the invoice is paid" />
            {inv.remittances.map((r) => (
              <div key={r.role} className={cx("row")} style={{ gridTemplateColumns: template }}>
                <span style={{ paddingLeft: 12 }}>
                  {r.role} <span className="muted small">{r.to}</span>
                </span>
                <span />
                <span className={cx("value")}>{r.amount}</span>
              </div>
            ))}
            {inv.reasons.map((r, i) => (
              <Note key={i}>{r}</Note>
            ))}
            <p className={cx("hint")}>
              invoice digest <code>{inv.sha256.slice(0, 16)}</code> · snapshot <code>{inv.snapshot_key?.slice(0, 12)}</code> · receipt #{fin.invoice.receipt?.index}
            </p>
          </div>
        )}
      </div>
    </>
  );
}

function Group({ kind, name, detail }) {
  return (
    <div className={cx("groupHead")}>
      <i className={cx("bar")} style={{ background: KIND[kind] }} />
      <span className={cx("cls")}>{name}</span>
      <span className="muted small">{detail}</span>
    </div>
  );
}

export function Payment({ fin, selection, select }) {
  const [tab, setTab] = useState("pay");
  const [method, setMethod] = useState("web");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const available = fin.payments?.available ?? fin.setup?.payments;
  const inv = fin.invoice?.invoice;
  const last = fin.lastPayment;
  const wallet = method !== "web";
  return (
    <>
      <Tabs
        label="C · payment"
        active={tab}
        onPick={setTab}
        tabs={[
          { id: "pay", label: "collect" },
          { id: "ledger", label: `ledger ${fin.payments?.payments?.length ?? 0}` },
          { id: "json", label: "invoice.json" },
        ]}
      />
      <div className={cx("paneBody")}>
        {tab === "pay" && (
          <>
            {available && !available.ledger && <Note tone="bad">No payment is taken: the server has no durable ledger (OLDUVAI_STATE_DIR is not set), so a payment could not be recorded.</Note>}
            {available && available.ledger && !available.gateway && (
              <Note tone="bad">No payment gateway is configured on the server: {available.missing.join(", ")} unset. The invoice can be settled; it cannot be collected.</Note>
            )}
            <FieldRow label="method">
              <Select
                value={method}
                options={[
                  ["web", "Paynow checkout (card, wallets)"],
                  ["ecocash", "EcoCash"],
                  ["onemoney", "OneMoney"],
                  ["innbucks", "InnBucks"],
                  ["omari", "O'mari"],
                ]}
                onChange={setMethod}
                label="payment method"
              />
            </FieldRow>
            {wallet && (
              <FieldRow label="wallet">
                <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07…" inputMode="tel" aria-label="wallet number" />
              </FieldRow>
            )}
            <FieldRow label="email">
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder={wallet ? "required for a wallet" : "optional"} type="email" aria-label="payer email" />
            </FieldRow>
            <p className={cx("hint")}>
              The wallet number and email go to the gateway only; the ledger keeps the last three digits of the number and no email.
              {available?.currency && ` The gateway collects ${available.currency}.`}
            </p>
            <div className={cx("sideActions")}>
              <Button
                onClick={() => fin.pay({ method, phone, email })}
                disabled={!!fin.busy || !inv?.collectable || !available?.gateway || !available?.ledger}
                title={!inv ? "settle the sale first" : !inv.collectable ? "the invoice is not collectable" : ""}
              >
                {fin.busy === "pay" ? "Asking the gateway…" : inv?.total ? `Collect ${inv.total} ${inv.currency_code}` : "Collect"}
              </Button>
            </div>
            {last && (
              <>
                <Note tone={last.state === "paid" ? "ok" : undefined}>
                  <b>{last.reference}</b> · <Status value={last.state} /> · {PAYMENT_STATE[last.state]}
                </Note>
                {last.browserurl && (
                  <p className={cx("hint")}>
                    Pay at the gateway:{" "}
                    <a className={cx("link")} href={last.browserurl} target="_blank" rel="noreferrer noopener">
                      open the Paynow checkout ↗
                    </a>
                  </p>
                )}
                {last.instructions && <Note>{last.instructions}</Note>}
              </>
            )}
          </>
        )}
        {tab === "ledger" && <PaymentList fin={fin} selection={selection} select={select} />}
        {tab === "json" && (inv ? <JsonView value={inv} note="dcat-ap-plus-finance settle" /> : <p className={cx("hint")}>No invoice yet.</p>)}
      </div>
    </>
  );
}

export function PaymentList({ fin, selection, select }) {
  const list = fin.payments?.payments ?? [];
  const template = "1fr 90px 100px 60px";
  if (fin.payments?.failure) return <Note tone="bad">{fin.payments.failure.note ?? fin.payments.failure.detail ?? fin.payments.failure.reason}</Note>;
  return (
    <div className={cx("grid")} style={{ minWidth: 0 }}>
      <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
        <span>reference</span>
        <span style={{ textAlign: "right" }}>amount</span>
        <span style={{ textAlign: "center" }}>state</span>
        <span />
      </div>
      {list.length === 0 && <p className={cx("hint")}>No payment initiated in this session.</p>}
      {list.map((p) => (
        <div
          key={p.reference}
          className={cx("row", selection?.kind === "payment" && selection.id === p.reference && "primary")}
          style={{ gridTemplateColumns: template, cursor: "pointer" }}
          onClick={() => select({ kind: "payment", id: p.reference })}
        >
          <span>
            {p.reference} <span className="muted small">{p.method}</span>
          </span>
          <span className={cx("value")}>
            {p.amount} {p.currency}
          </span>
          <Status value={p.state} title={PAYMENT_STATE[p.state]} />
          <button
            className={cx("link")}
            disabled={p.state === "refused" || !!fin.busy}
            onClick={(e) => {
              e.stopPropagation();
              fin.poll(p.reference);
            }}
            title="ask the gateway for its status"
          >
            poll
          </button>
        </div>
      ))}
      {fin.payments?.chain && (
        <p className={cx("hint")}>
          ledger {fin.payments.chain.intact ? "chain intact" : `chain broken at entry ${fin.payments.chain.broken_at}`} · {fin.payments.chain.entries} entries · head <code>{String(fin.payments.chain.head).slice(0, 12)}</code>
        </p>
      )}
    </div>
  );
}

export function SaleSide({ fin, selection, select }) {
  const inv = fin.invoice?.invoice;
  return (
    <>
      <div className={cx("sidebarTitle")}>Sale and payment</div>
      <div className={cx("sideActions")}>
        <Button onClick={fin.settle} disabled={!!fin.busy}>
          Settle
        </Button>
        <Button tone="secondary" onClick={fin.loadPayments}>
          Refresh payments
        </Button>
      </div>
      <div className={cx("sectionHead")}>Invoice</div>
      {inv ? (
        <div className={cx("item")}>
          <span className={cx("iconL")}>¤</span>
          <span className={cx("name")}>{inv.invoice}</span>
          <span className={cx("badge", inv.collectable ? "ok" : "warn")}>{inv.total ?? "—"}</span>
        </div>
      ) : (
        <p className={cx("hint")}>not settled</p>
      )}
      <div className={cx("sectionHead")}>Payments</div>
      {(fin.payments?.payments ?? []).map((p) => (
        <button key={p.reference} className={cx("item", selection?.kind === "payment" && selection.id === p.reference && "active")} onClick={() => select({ kind: "payment", id: p.reference })}>
          <span className={cx("iconL")}>›</span>
          <span className={cx("name")}>{p.reference}</span>
          <Status value={p.state} />
        </button>
      ))}
      <p className={cx("hint")}>
        Payments are listed for this session. The ledger itself is the exchange&apos;s, kept on the server and chained by SHA-256.
      </p>
    </>
  );
}
