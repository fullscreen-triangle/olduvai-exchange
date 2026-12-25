/**
 * The finance workbench: every financial aspect of the exchange in one place, laid out like the
 * lineage viewer of raw2dcat.
 *
 * | Part | Holds |
 * |---|---|
 * | title bar | the command centre (Ctrl+P), the theme |
 * | activity bar | the views: lot, places, sale and payment, balances, the operator's money desk, foreman record, receipts, conventions |
 * | side bar (Ctrl+B) | the view's items and its actions |
 * | columns A · B · C | what was entered · what the tool computed · what it wrote |
 * | panel (Ctrl+J) | the derivation of the selection, the problems, the checks |
 * | status bar | the tool's version, the currency, the declared tables, the gateway, the ledger |
 *
 * ⭐ One selection for the whole workbench. Choosing a step marks the figures that concern it;
 * choosing a figure marks its steps and shows how it was reached. The address bar keeps the view
 * and the selection, so a reload returns to them.
 *
 * Every figure, decision, invoice and payment state is `dcat-ap-plus-finance`'s, reached
 * through olduvai-server. Nothing here computes one.
 */
import GateReference from "@/components/GateReference";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { GATES } from "@/lib/navigation";
import { matches, paletteItems, problems as listProblems, related } from "@/lib/finance/workbench";

import { cx, s } from "./kit";
import useAccount from "@/lib/useAccount";

import { AccountsList, AccountsProposals, AccountsSide, AccountsTrades, DeskActs, DeskCommission, DeskSide, DeskTotals, useAccounts, useDesk } from "./AccountsView";
import { Figures, LotOutput, LotSide, LotSource } from "./LotView";
import { ConventionSet, ConventionSide, PlaceAnswers, PlaceOutput, PlaceSource, ReceiptCheck, ReceiptFiles, ReceiptSide } from "./MiscViews";
import { Cycles, ForemanSide, RecordAsLot, RecordSource } from "./ForemanView";
import Panel from "./Panel";
import { Invoice, Payment, SaleSide, SaleSource } from "./SaleView";
import useFinance from "./useFinance";

const VIEWS = [
  { id: "lot", icon: "⎘", label: "Lot: costs and levy" },
  { id: "places", icon: "⌖", label: "Places: region and window" },
  { id: "sale", icon: "¤", label: "Sale and payment" },
  { id: "balances", icon: "⇄", label: "Balances and agreed payments" },
  { id: "desk", icon: "⛁", label: "Operator: money in and out", operator: true },
  { id: "foreman", icon: "✎", label: "Foreman record" },
  { id: "receipts", icon: "⧉", label: "Receipts" },
  { id: "conventions", icon: "⚙", label: "Conventions" },
];

function parseSel(q) {
  const m = String(q ?? "").match(/^(step|figure|payment|receipt|tick):(.+)$/);
  if (!m) return null;
  const id = m[1] === "receipt" || m[1] === "tick" ? Number(m[2]) : m[2];
  return { kind: m[1], id };
}

export default function Workbench() {
  const router = useRouter();
  const fin = useFinance();
  const acc = useAccounts();
  const { account } = useAccount();
  const isOperator = account?.role === "operator";
  const desk = useDesk(isOperator);
  const views = useMemo(() => VIEWS.filter((v) => !v.operator || isOperator), [isOperator]);
  const [view, setView] = useState("lot");
  const [selection, setSelection] = useState(null);
  const [sidebar, setSidebar] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  const [panelTab, setPanelTab] = useState("derivation");
  const [panelHeight, setPanelHeight] = useState(220);
  const [theme, setTheme] = useState("dark");
  const [palette, setPalette] = useState(false);
  const root = useRef(null);

  // The address bar keeps the view and the selection.
  useEffect(() => {
    if (!router.isReady) return;
    if (VIEWS.some((v) => v.id === router.query.view)) setView(router.query.view);
    setSelection(parseSel(router.query.sel));
    const t = window.localStorage.getItem("olduvai:finance:theme");
    if (t === "light" || t === "dark") setTheme(t);
    // Only on arrival; afterwards the state writes the address, not the reverse.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady]);

  useEffect(() => {
    if (!router.isReady) return;
    const query = { view };
    if (selection) query.sel = `${selection.kind}:${selection.id}`;
    router.replace({ pathname: router.pathname, query }, undefined, { shallow: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, selection, router.isReady]);

  const select = useCallback((sel) => {
    setSelection(sel);
    setPanelOpen(true);
    setPanelTab("derivation");
  }, []);

  const go = useCallback((v) => setView(v), []);

  // Which rows of the other columns belong to the selection.
  const relatedSteps = useMemo(() => {
    if (selection?.kind !== "figure") return new Set();
    return new Set(fin.rows.find((r) => r.key === selection.id)?.concerns ?? []);
  }, [selection, fin.rows]);
  const relatedFigures = useMemo(
    () => new Set(selection?.kind === "step" ? related(fin.rows, [selection.id]) : []),
    [selection, fin.rows],
  );
  const rowsByStep = useMemo(() => {
    const m = new Map();
    for (const r of fin.rows) for (const st of r.concerns) m.set(st, [...(m.get(st) ?? []), r]);
    return m;
  }, [fin.rows]);
  const highlight = useMemo(() => {
    if (selection?.kind === "step") return (line) => line.includes(`/step/${selection.id}"`) || line.includes(`"${selection.id}"`);
    if (selection?.kind === "figure") {
      const iri = selection.id.split("|")[1];
      return iri ? (line) => line.includes(iri) : null;
    }
    return null;
  }, [selection]);

  const problems = useMemo(
    () =>
      listProblems({
        errors: fin.errors,
        failure: fin.failure && !fin.failure.blockedBy ? fin.failure : null,
        rows: fin.rows,
        invoice: fin.invoice?.invoice,
        setup: fin.setup,
        chain: fin.payments?.chain,
      }),
    [fin.errors, fin.failure, fin.rows, fin.invoice, fin.setup, fin.payments],
  );

  // Errors from a form or a refusal open the problems tab, where they are listed in full.
  useEffect(() => {
    if (fin.errors.length || (fin.failure && !fin.failure.blockedBy)) {
      setPanelOpen(true);
      setPanelTab("problems");
    }
  }, [fin.errors, fin.failure]);

  const primary = useCallback(() => {
    if (view === "lot") fin.assess();
    else if (view === "sale") fin.settle();
    else if (view === "places") fin.checkPlaces("jurisdiction");
  }, [view, fin]);

  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setPalette(true);
      } else if (mod && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebar((x) => !x);
      } else if (mod && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setPanelOpen((x) => !x);
      } else if (mod && e.key === "Enter") {
        e.preventDefault();
        primary();
      } else if (e.key === "Escape") {
        if (palette) setPalette(false);
        else setSelection(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [palette, primary]);

  const items = useMemo(
    () =>
      paletteItems({
        steps: fin.form.steps,
        rows: fin.rows,
        payments: fin.payments?.payments ?? [],
        receipts: fin.receipts,
        views,
      }),
    [fin.form.steps, fin.rows, fin.payments, fin.receipts, views],
  );
  const choose = (item) => {
    setPalette(false);
    if (item.kind === "view") return setView(item.id);
    if (item.kind === "step" || item.kind === "figure") setView("lot");
    if (item.kind === "payment") setView("sale");
    if (item.kind === "receipt") setView("receipts");
    select({ kind: item.kind, id: item.id });
  };

  const startDrag = (e) => {
    const y0 = e.clientY;
    const h0 = panelHeight;
    const move = (ev) => setPanelHeight(Math.max(90, Math.min(window.innerHeight - 200, h0 - (ev.clientY - y0))));
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const props = { fin, acc, desk, selection, select, go };
  const [side, columns] = layout(view, props, { relatedSteps, relatedFigures, rowsByStep, highlight });
  const gate = fin.gate ? GATES[fin.gate.blockedBy] : null;
  const pay = fin.payments?.available ?? fin.setup?.payments;

  return (
    <div ref={root} className={s.wb} data-theme={theme}>
      <div className={cx("titlebar")}>
        <span className={cx("logo")}>◆</span>
        <span>Olduvai · finance</span>
        <button className={cx("commandCenter")} onClick={() => setPalette(true)}>
          ⌕ Go to a step, figure, payment or receipt (Ctrl+P)
        </button>
        <button
          className={cx("titleButton")}
          onClick={() => {
            const t = theme === "dark" ? "light" : "dark";
            setTheme(t);
            window.localStorage.setItem("olduvai:finance:theme", t);
          }}
          title="switch between dark and light"
        >
          {theme === "dark" ? "☀" : "☾"}
        </button>
      </div>

      <div className={cx("main")}>
        <nav className={cx("activitybar")} aria-label="views">
          {views.map((v) => (
            <button key={v.id} className={cx(view === v.id && "on")} title={v.label} aria-label={v.label} onClick={() => (view === v.id ? setSidebar((x) => !x) : setView(v.id))}>
              {v.icon}
              <span className={cx("activityLabel")}>{v.label.split(":")[0]}</span>
              {v.id === "sale" && (fin.payments?.payments?.length ?? 0) > 0 && <span className={cx("activityBadge")}>{fin.payments.payments.length}</span>}
              {v.id === "receipts" && fin.receipts.length > 0 && <span className={cx("activityBadge")}>{fin.receipts.length}</span>}
            </button>
          ))}
        </nav>
        {sidebar && <aside className={cx("sidebar")}>{side}</aside>}

        <div className={cx("workbench")}>
          {gate ? (
            <div className={cx("welcome")}>
              <h1>{gate.title}</h1>
              <p>{gate.detail}</p>
              {fin.gate.note && <p className="muted">{fin.gate.note}</p>}
              <GateReference gate={gate} className="muted small" />
            </div>
          ) : (
            <div className={cx("editors")}>
              {columns.map((c, i) => (
                <section key={i} className={cx("pane", c.wide && "wide")}>
                  {c.content}
                </section>
              ))}
            </div>
          )}
          {panelOpen && (
            <>
              <div className={cx("hsplitter")} onMouseDown={startDrag} role="separator" aria-orientation="horizontal" />
              <div style={{ height: panelHeight, flex: "none" }}>
                <Panel fin={fin} tab={panelTab} setTab={setPanelTab} selection={selection} select={select} problems={problems} onClose={() => setPanelOpen(false)} />
              </div>
            </>
          )}
        </div>
      </div>

      <footer className={cx("statusbar")}>
        <span>{fin.setup?.software ?? "dcat-ap-plus-finance"}</span>
        <span>{fin.setup?.currency?.code ?? "—"}</span>
        {fin.setup?.illustrative?.length > 0 && (
          <button className={cx("warn")} onClick={() => (setPanelOpen(true), setPanelTab("problems"))} title={`${fin.setup.illustrative.join(", ")}: no levy shown is owed`}>
            ⚠ declared tables illustrative
          </button>
        )}
        <span>receipts {fin.receipts.length}</span>
        <span className={pay?.gateway ? null : cx("warn")} title={pay?.missing?.join(", ")}>
          gateway {pay ? (pay.gateway ? `configured${pay.currency ? ` · ${pay.currency}` : ""}` : "not configured") : "—"}
        </span>
        <span className={pay?.ledger ? null : cx("warn")}>ledger {pay ? (pay.ledger ? (fin.payments?.chain?.intact === false ? "BROKEN" : "durable") : "none") : "—"}</span>
        {problems.length > 0 && (
          <button onClick={() => (setPanelOpen(true), setPanelTab("problems"))}>
            ⊗ {problems.filter((p) => p.severity === "error").length} ⚠ {problems.filter((p) => p.severity === "warning").length}
          </button>
        )}
        <span className={cx("spacer")} />
        {fin.busy && <span>⟳ {fin.busy}…</span>}
        {selection && (
          <span>
            {selection.kind} {String(selection.id).split("|").slice(0, 2).join(" ").replace(/urn:x-olduvai:lot\/[^/]+\//, "")}
          </span>
        )}
      </footer>

      {palette && <Palette items={items} onChoose={choose} onClose={() => setPalette(false)} />}
    </div>
  );
}

function layout(view, props, links) {
  const { fin } = props;
  switch (view) {
    case "places":
      return [
        <LotSide key="s" {...props} rowsByStep={links.rowsByStep} />,
        [{ content: <PlaceSource {...props} />, wide: true }, { content: <PlaceAnswers {...props} /> }, { content: <PlaceOutput {...props} /> }],
      ];
    case "desk":
      return [<DeskSide key="s" />, [{ content: <DeskTotals desk={props.desk} /> }, { content: <DeskActs desk={props.desk} />, wide: true }, { content: <DeskCommission desk={props.desk} /> }]];
    case "balances":
      return [
        <AccountsSide key="s" acc={props.acc} />,
        [{ content: <AccountsList acc={props.acc} /> }, { content: <AccountsProposals acc={props.acc} />, wide: true }, { content: <AccountsTrades acc={props.acc} /> }],
      ];
    case "sale":
      return [<SaleSide key="s" {...props} />, [{ content: <SaleSource {...props} /> }, { content: <Invoice {...props} /> }, { content: <Payment {...props} /> }]];
    case "foreman":
      return [<ForemanSide key="s" {...props} />, [{ content: <RecordSource {...props} />, wide: true }, { content: <Cycles {...props} /> }, { content: <RecordAsLot {...props} /> }]];
    case "receipts":
      return [<ReceiptSide key="s" {...props} />, [{ content: <ReceiptFiles {...props} />, wide: true }, { content: <ReceiptCheck {...props} /> }]];
    case "conventions":
      return [
        <ConventionSide key="s" {...props} />,
        [
          { content: <ConventionSet set={fin.conventions?.sets?.[0]} label="A · olduvai-core" /> },
          { content: <ConventionSet set={fin.conventions?.sets?.[1]} label="B · dcat-ap-plus-finance" /> },
        ],
      ];
    default:
      return [
        <LotSide key="s" {...props} rowsByStep={links.rowsByStep} />,
        [
          { content: <LotSource {...props} related={links.relatedSteps} />, wide: true },
          { content: <Figures {...props} relatedFigures={links.relatedFigures} /> },
          { content: <LotOutput {...props} highlight={links.highlight} /> },
        ],
      ];
  }
}

function Palette({ items, onChoose, onClose }) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const shown = items.filter((i) => matches(i, q)).slice(0, 80);
  return (
    <div className={cx("paletteBackdrop")} onMouseDown={onClose}>
      <div className={cx("palette")} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="go to">
        <input
          autoFocus
          value={q}
          placeholder="a step, a figure, a payment, a receipt, a view"
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setAt((a) => Math.min(a + 1, shown.length - 1));
            else if (e.key === "ArrowUp") setAt((a) => Math.max(a - 1, 0));
            else if (e.key === "Enter" && shown[at]) onChoose(shown[at]);
            else if (e.key === "Escape") onClose();
          }}
        />
        <div className={cx("paletteList")}>
          {shown.map((item, i) => (
            <div key={`${item.kind}-${item.id}`} className={cx("paletteItem", i === at && "on")} onMouseEnter={() => setAt(i)} onClick={() => onChoose(item)}>
              <span className={cx("paletteKind")}>{item.kind}</span>
              <span>{item.label}</span>
            </div>
          ))}
          {!shown.length && <div className={cx("paletteItem")}>nothing matches</div>}
        </div>
      </div>
    </div>
  );
}
