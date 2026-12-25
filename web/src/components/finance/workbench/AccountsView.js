/**
 * The accounts view of the workbench.
 *
 * Column A: this participant's accounts, and a form to open one. Column B: the payments
 * proposed to or by this participant that can still close, and a form to propose one.
 * Column C: the trades, which no entry of the ledger states: each is derived from this
 * participant's balances before and after an agreement.
 *
 * ⚠️ Shaping only. The ledger, the rule that two accounts change only when both owners named
 * the same payment, and every figure here are `dcat-ap-plus-finance`'s. Nothing is computed
 * in the browser, and this participant is never shown what another holds.
 */
import { useCallback, useEffect, useState } from "react";

import { Button, FieldRow, Note, Tabs, call, cx } from "./kit";

/** The accounts as the server gives them to this participant, and the acts on them. */
export function useAccounts() {
  const [state, setState] = useState(null);
  const [failure, setFailure] = useState(null);
  const [said, setSaid] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await call("accounts");
    if (r.ok) setState(r.data);
    setFailure(r.ok ? null : r.failure);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const act = useCallback(
    async (op, body, words) => {
      setBusy(true);
      setSaid(null);
      const r = await call(op, body);
      setBusy(false);
      if (r.ok) setSaid({ tone: "ok", text: words(r.data) });
      else setSaid({ tone: "bad", text: r.failure?.detail ?? r.failure?.note ?? "The request was refused." });
      await load();
      return r.ok;
    },
    [load],
  );

  const open = (currency, label) =>
    act("accounts", label ? { currency, label } : { currency }, (d) => `Opened ${d.account} in ${d.currency}.`);
  const pay = (from, to, amount) =>
    act("accounts/pay", { from, to, amount }, (d) =>
      d.agreed
        ? "Both of you named this payment, so the two accounts have changed."
        : d.differs
          ? "The other owner named a different payment, so nothing has changed."
          : "Proposed. Nothing changes until the other owner names the same payment.",
    );

  return { state, failure, said, busy, load, open, pay };
}

export function AccountsSide({ acc }) {
  const accounts = acc.state?.accounts ?? [];
  return (
    <>
      <div className={cx("sidebarTitle")}>Accounts</div>
      {accounts.map((a) => (
        <div key={a.account} className={cx("item")}>
          <span className={cx("iconL")}>¤</span>
          <span className={cx("name")}>{a.label}</span>
          <span className={cx("badge")}>
            {a.balance} {a.currency}
          </span>
        </div>
      ))}
      <p className={cx("hint")}>
        Two accounts change together or not at all. One owner names a payment and nothing moves. When the other owner names the same payment, each account takes its part. Nothing is lent, and
        an account is in one agreement at a time.
      </p>
      <p className={cx("hint")}>Money comes in and goes out only through whoever operates the exchange. No balance shown here is yours to spend elsewhere until it is paid out.</p>
    </>
  );
}

export function AccountsList({ acc }) {
  const [currency, setCurrency] = useState("USD");
  const [label, setLabel] = useState("");
  const accounts = acc.state?.accounts ?? [];
  const template = "1.6fr 90px 50px 60px";
  return (
    <>
      <Tabs label="A · accounts" active="a" onPick={() => {}} tabs={[{ id: "a", label: `mine ${accounts.length}` }]} />
      <div className={cx("crumbs")}>{acc.state ? <>you are <code>{acc.state.owner}</code> · ledger {acc.state.chain?.intact === false ? "BROKEN" : "intact"}</> : "—"}</div>
      <div className={cx("paneBody")}>
        {acc.failure && <Note tone="bad">{acc.failure.note ?? acc.failure.detail ?? "The accounts could not be read."}</Note>}
        <div className={cx("grid")} style={{ minWidth: 0 }}>
          <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
            <span>account</span>
            <span style={{ textAlign: "right" }}>balance</span>
            <span>in</span>
            <span title="rises with every change; a payment proposed before a change is stale">counter</span>
          </div>
          {accounts.map((a) => (
            <div key={a.account} className={cx("row")} style={{ gridTemplateColumns: template }}>
              <code title="give this to whoever is to pay you">{a.account}</code>
              <span className={cx("value")}>{a.balance}</span>
              <span className="muted small">{a.currency}</span>
              <span className="muted small">{a.counter}</span>
            </div>
          ))}
        </div>
        {acc.state && accounts.length === 0 && <p className={cx("hint")}>You have no account yet.</p>}
        <FieldRow label="currency">
          <input value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} aria-label="currency" />
        </FieldRow>
        <FieldRow label="label">
          <input value={label} placeholder="main" onChange={(e) => setLabel(e.target.value)} aria-label="label" />
        </FieldRow>
        <div className={cx("fieldRow")}>
          <Button disabled={acc.busy || currency.length !== 3} onClick={() => acc.open(currency, label.trim())}>
            Open an account
          </Button>
        </div>
        <p className={cx("hint")}>A further label is a further unit of your cash, so that you can deal with several buyers at once. A unit needs no float.</p>
      </div>
    </>
  );
}

export function AccountsProposals({ acc }) {
  const accounts = acc.state?.accounts ?? [];
  const mine = new Set(accounts.map((a) => a.account));
  const proposals = acc.state?.proposals ?? [];
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const template = "70px 1fr 1fr 80px 90px";
  return (
    <>
      <Tabs label="B · payments proposed" active="p" onPick={() => {}} tabs={[{ id: "p", label: `open ${proposals.length}` }]} />
      <div className={cx("crumbs")}>nothing here has moved</div>
      <div className={cx("paneBody")}>
        <div className={cx("grid")} style={{ minWidth: 0 }}>
          <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
            <span>by</span>
            <span>from</span>
            <span>to</span>
            <span style={{ textAlign: "right" }}>amount</span>
            <span />
          </div>
          {proposals.map((p) => {
            const own = p.by === acc.state.owner;
            return (
              <div key={p.entry} className={cx("row")} style={{ gridTemplateColumns: template }}>
                <span className="muted small">{own ? "you" : "them"}</span>
                <code>{p.from}</code>
                <code>{p.to}</code>
                <span className={cx("value")}>{p.amount}</span>
                {own ? (
                  <span className="muted small">waiting</span>
                ) : (
                  <Button disabled={acc.busy} onClick={() => acc.pay(p.from, p.to, p.amount)} title="name the same payment, which closes it">
                    Agree
                  </Button>
                )}
              </div>
            );
          })}
        </div>
        {proposals.length === 0 && <p className={cx("hint")}>No payment is proposed to you or by you.</p>}
        <FieldRow label="from">
          <input value={from} placeholder={accounts[0]?.account ?? "the account that pays"} onChange={(e) => setFrom(e.target.value.trim())} aria-label="from" />
        </FieldRow>
        <FieldRow label="to">
          <input value={to} placeholder="the account that receives" onChange={(e) => setTo(e.target.value.trim())} aria-label="to" />
        </FieldRow>
        <FieldRow label="amount">
          <input value={amount} placeholder="50.00" inputMode="decimal" onChange={(e) => setAmount(e.target.value.trim())} aria-label="amount" />
        </FieldRow>
        <div className={cx("fieldRow")}>
          <Button disabled={acc.busy || !from || !to || !amount || (!mine.has(from) && !mine.has(to))} onClick={() => acc.pay(from, to, amount)}>
            Propose the payment
          </Button>
        </div>
        {acc.said && <Note tone={acc.said.tone}>{acc.said.text}</Note>}
        <p className={cx("hint")}>One of the two accounts is yours. To move cash between two of your own accounts, name both: it needs your proposal only.</p>
      </div>
    </>
  );
}

export function AccountsTrades({ acc }) {
  const trades = acc.state?.trades ?? [];
  const mine = new Set((acc.state?.accounts ?? []).map((a) => a.account));
  const template = "110px 60px 1fr 80px 1fr";
  return (
    <>
      <Tabs label="C · trades, derived" active="t" onPick={() => {}} tabs={[{ id: "t", label: `${trades.length}` }]} />
      <div className={cx("crumbs")}>no entry of the ledger states a trade</div>
      <div className={cx("paneBody")}>
        <div className={cx("grid")} style={{ minWidth: 0 }}>
          <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
            <span>when</span>
            <span />
            <span>with</span>
            <span style={{ textAlign: "right" }}>amount</span>
            <span>your balance</span>
          </div>
          {trades.map((t) => {
            const received = mine.has(t.to);
            const own = received ? t.to : t.from;
            return (
              <div key={t.derived_from.agreement} className={cx("row")} style={{ gridTemplateColumns: template }}>
                <span className="muted small">{String(t.at).slice(0, 16).replace("T", " ")}</span>
                <span className="small">{received ? "received" : "paid"}</span>
                <code>{received ? t.from : t.to}</code>
                <span className={cx("value")}>
                  {t.amount} <span className="muted">{t.currency}</span>
                </span>
                <span className="muted small">
                  {t.derived_from.before[own]} → {t.derived_from.after[own]}
                </span>
              </div>
            );
          })}
        </div>
        {trades.length === 0 && <p className={cx("hint")}>No agreement with another owner has changed an account of yours.</p>}
        <p className={cx("hint")}>Each line is read from your balance before and after an agreement. With two accounts and a kept sum, the amount follows exactly.</p>
      </div>
    </>
  );
}
