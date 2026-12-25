/**
 * The balances view of the workbench, and the operator's money desk.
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
    const r = await call("balances");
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
    act("balances", label ? { currency, label } : { currency }, (d) => `Opened ${d.account} in ${d.currency}.`);
  const pay = (from, to, amount) =>
    act("balances/pay", { from, to, amount }, (d) =>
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
      <div className={cx("sidebarTitle")}>Balances</div>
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

// --- the operator's money desk --------------------------------------------------------------

/** What the exchange holds, and the acts only an operator records. */
export function useDesk(enabled) {
  const [desk, setDesk] = useState(null);
  const [failure, setFailure] = useState(null);
  const [said, setSaid] = useState(null);
  const [statement, setStatement] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!enabled) return;
    const r = await call("balances/desk");
    if (r.ok) setDesk(r.data);
    setFailure(r.ok ? null : r.failure);
  }, [enabled]);
  useEffect(() => {
    load();
  }, [load]);

  const act = useCallback(
    async (op, body, words) => {
      setBusy(true);
      setSaid(null);
      const r = await call(op, body);
      setBusy(false);
      setSaid(r.ok ? { tone: "ok", text: words(r.data) } : { tone: "bad", text: r.failure?.detail ?? r.failure?.note ?? "The request was refused." });
      await load();
      return r;
    },
    [load],
  );

  const deposit = (account, amount, payment, note) =>
    act("balances/deposit", { account, amount, ...(payment ? { payment } : {}), ...(note ? { note } : {}) }, (d) =>
      d.basis === "attested" ? `Recorded ${d.amount} for ${d.account}, attested by the payment.` : `Recorded ${d.amount} for ${d.account}, stated by you. No payment backs it.`,
    );
  const withdraw = (account, amount, transfer) => act("balances/withdraw", { account, amount, transfer }, (d) => `Recorded ${d.amount} paid out of ${d.account} by ${d.transfer}.`);
  const commission = async (rate, from, to) => {
    const r = await act("balances/commission", { rate, ...(from ? { from } : {}), ...(to ? { to } : {}) }, () => "Computed. Nothing was charged or moved.");
    setStatement(r.ok ? r.data : null);
  };

  return { desk, failure, said, statement, busy, deposit, withdraw, commission };
}

export function DeskSide() {
  return (
    <>
      <div className={cx("sidebarTitle")}>Money in and out</div>
      <p className={cx("hint")}>You record what came in for an account and what you paid out of one. You are shown totals, and nobody&apos;s balance.</p>
      <p className={cx("hint")}>
        A deposit that names a payment is checked against the payment ledger: the gateway must have signed it as paid, and it backs no more than it brought in. Any other deposit rests on your
        word, and the totals show it apart.
      </p>
      <p className={cx("hint")}>Recording a balance is saying that the exchange holds that money for that person. Whether it may is a question of the law where it operates.</p>
    </>
  );
}

export function DeskTotals({ desk }) {
  const totals = desk.desk?.totals ?? [];
  const template = "50px 1fr 1fr 1fr 1fr 70px";
  return (
    <>
      <Tabs label="A · held" active="h" onPick={() => {}} tabs={[{ id: "h", label: `accounts ${desk.desk?.accounts ?? "—"}` }]} />
      <div className={cx("crumbs")}>ledger {desk.desk ? (desk.desk.chain?.intact === false ? "BROKEN" : "intact") : "—"}</div>
      <div className={cx("paneBody")}>
        {desk.failure && <Note tone="bad">{desk.failure.note ?? desk.failure.detail ?? "The desk could not be read."}</Note>}
        <div className={cx("grid")} style={{ minWidth: 0 }}>
          <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
            <span>in</span>
            <span style={{ textAlign: "right" }}>held</span>
            <span style={{ textAlign: "right" }} title="deposits a paid payment backs">attested</span>
            <span style={{ textAlign: "right" }} title="deposits on an operator's word">stated</span>
            <span style={{ textAlign: "right" }}>paid out</span>
            <span title="held = attested + stated − paid out">kept</span>
          </div>
          {totals.map((t) => (
            <div key={t.currency} className={cx("row")} style={{ gridTemplateColumns: template }}>
              <span className="muted small">{t.currency}</span>
              <span className={cx("value")}>{t.held}</span>
              <span className={cx("value")}>{t.attested}</span>
              <span className={cx("value")}>{t.stated}</span>
              <span className={cx("value")}>{t.withdrawn}</span>
              <span className="small">{t.kept ? "yes" : "NO"}</span>
            </div>
          ))}
        </div>
        {desk.desk && totals.length === 0 && <p className={cx("hint")}>Nothing has come in yet.</p>}
        <p className={cx("hint")}>What is held must be money the exchange actually has. The part under &quot;stated&quot; is backed by nothing this ledger can check.</p>
      </div>
    </>
  );
}

export function DeskActs({ desk }) {
  const [account, setAccount] = useState("");
  const [amount, setAmount] = useState("");
  const [payment, setPayment] = useState("");
  const [note, setNote] = useState("");
  const [transfer, setTransfer] = useState("");
  const ready = account && amount;
  return (
    <>
      <Tabs label="B · record" active="r" onPick={() => {}} tabs={[{ id: "r", label: "money in, money out" }]} />
      <div className={cx("crumbs")}>the account is the name its owner gives you</div>
      <div className={cx("paneBody")}>
        <FieldRow label="account">
          <input value={account} placeholder="…/main" onChange={(e) => setAccount(e.target.value.trim())} aria-label="account" />
        </FieldRow>
        <FieldRow label="amount">
          <input value={amount} placeholder="50.00" inputMode="decimal" onChange={(e) => setAmount(e.target.value.trim())} aria-label="amount" />
        </FieldRow>
        <FieldRow label="payment">
          <input value={payment} placeholder="reference of the payment that brought it in, if any" onChange={(e) => setPayment(e.target.value.trim())} aria-label="payment reference" />
        </FieldRow>
        <FieldRow label="note">
          <input value={note} onChange={(e) => setNote(e.target.value)} aria-label="note" />
        </FieldRow>
        <div className={cx("fieldRow")}>
          <Button disabled={desk.busy || !ready} onClick={() => desk.deposit(account, amount, payment, note.trim())}>
            Record money in
          </Button>
        </div>
        <FieldRow label="transfer">
          <input value={transfer} placeholder="reference of the transfer that paid it out" onChange={(e) => setTransfer(e.target.value.trim())} aria-label="transfer reference" />
        </FieldRow>
        <div className={cx("fieldRow")}>
          <Button tone="secondary" disabled={desk.busy || !ready || !transfer} onClick={() => desk.withdraw(account, amount, transfer)}>
            Record money paid out
          </Button>
        </div>
        {desk.said && <Note tone={desk.said.tone}>{desk.said.text}</Note>}
        <p className={cx("hint")}>Pay the person first, then record it here with the transfer&apos;s reference. No more can be recorded as paid out than the account holds.</p>
      </div>
    </>
  );
}

export function DeskCommission({ desk }) {
  const [rate, setRate] = useState("0.001");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const lines = desk.statement?.lines ?? [];
  const template = "1fr 50px 90px 90px";
  return (
    <>
      <Tabs label="C · commission" active="c" onPick={() => {}} tabs={[{ id: "c", label: "a statement" }]} />
      <div className={cx("crumbs")}>nothing is charged or moved</div>
      <div className={cx("paneBody")}>
        <FieldRow label="rate">
          <input value={rate} inputMode="decimal" onChange={(e) => setRate(e.target.value.trim())} aria-label="rate" />
        </FieldRow>
        <FieldRow label="from">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="first day" />
        </FieldRow>
        <FieldRow label="to">
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="last day" />
        </FieldRow>
        <div className={cx("fieldRow")}>
          <Button disabled={desk.busy || !rate} onClick={() => desk.commission(rate, from, to)}>
            Compute
          </Button>
        </div>
        {desk.statement && (
          <div className={cx("grid")} style={{ minWidth: 0 }}>
            <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
              <span>owner</span>
              <span>in</span>
              <span style={{ textAlign: "right" }}>received</span>
              <span style={{ textAlign: "right" }}>commission</span>
            </div>
            {lines.map((l) => (
              <div key={`${l.owner}-${l.currency}`} className={cx("row")} style={{ gridTemplateColumns: template }}>
                <code>{l.owner}</code>
                <span className="muted small">{l.currency}</span>
                <span className={cx("value")}>{l.received}</span>
                <span className={cx("value")}>{l.commission}</span>
              </div>
            ))}
          </div>
        )}
        {desk.statement && lines.length === 0 && <p className={cx("hint")}>Nobody received anything through an agreement in that period.</p>}
        <p className={cx("hint")}>A share of what each owner received from others, rounded down to the cent. This one view names what an owner received; the desk shows no balance.</p>
      </div>
    </>
  );
}
