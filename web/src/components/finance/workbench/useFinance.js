/**
 * The workbench's state, and every call it makes. Each call goes to `/api/finance/*`, which
 * forwards it to `olduvai-server`, which runs `dcat-ap-plus-finance`; nothing is computed here.
 *
 * The lot and the sale being edited are kept in the browser's local storage, so a reload does
 * not lose them. Answers are not: they are recomputed by asking again.
 */
import { useCallback, useEffect, useMemo, useState } from "react";

import { exampleLot, lotRequest, placeRequest } from "@/lib/finance/shape";
import { figures, lotFromRecord, saleRequest } from "@/lib/finance/workbench";

import { call } from "./kit";

const KEY = "olduvai:finance:workbench";

function blankSale(form) {
  const seller = form.parties.find((p) => p.kind !== "public")?.id ?? "";
  return {
    sale: "s-1",
    seller,
    buyer: "",
    lines: [{ item: "", unit: "t", quantityLower: "", quantityUpper: "", unitPrice: "" }],
  };
}

export default function useFinance() {
  const [setup, setSetup] = useState(null);
  const [gate, setGate] = useState(null);
  const [form, setFormState] = useState(() => exampleLot());
  const [sale, setSale] = useState(() => blankSale(exampleLot()));
  const [loaded, setLoaded] = useState(false);
  const [answer, setAnswer] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [places, setPlaces] = useState({});
  // What each place tool was last asked, kept beside its answer and not inside it: column C
  // shows the answer as the tool gave it, and a request folded into it would no longer be that.
  const [placeAsked, setPlaceAsked] = useState({});
  const [payments, setPayments] = useState(null);
  const [receipts, setReceipts] = useState([]);
  const [checks, setChecks] = useState({});
  const [record, setRecord] = useState(null);
  const [conventions, setConventions] = useState(null);
  const [errors, setErrors] = useState([]);
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(null);
  const [lastPayment, setLastPayment] = useState(null);

  // Restore what was being edited.
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
      if (saved?.form?.steps) setFormState(saved.form);
      if (saved?.sale?.lines) setSale(saved.sale);
    } catch {
      /* a corrupt entry is ignored, not repaired */
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) window.localStorage.setItem(KEY, JSON.stringify({ form, sale }));
  }, [form, sale, loaded]);

  const setForm = useCallback((next) => {
    setFormState(next);
    setAnswer(null);
    setInvoice(null);
  }, []);

  const run = useCallback(async (label, fn) => {
    setBusy(label);
    setFailure(null);
    try {
      return await fn();
    } finally {
      setBusy(null);
    }
  }, []);

  const fail = useCallback((f) => {
    if (f?.blockedBy) setGate(f);
    setFailure(f);
  }, []);

  const loadSetup = useCallback(async () => {
    const r = await call("setup");
    if (r.ok) {
      setSetup(r.data);
      setGate(null);
    } else fail(r.failure);
  }, [fail]);

  const loadReceipts = useCallback(async () => {
    const r = await call("receipts");
    if (r.ok) setReceipts(r.data.receipts ?? []);
  }, []);

  const loadPayments = useCallback(async () => {
    const r = await call("payments");
    setPayments(r.ok ? r.data : { failure: r.failure, payments: [] });
  }, []);

  const loadRecord = useCallback(async () => {
    const r = await call("foreman");
    if (r.ok) setRecord(r.data);
    else setRecord({ failure: r.failure });
  }, []);

  const loadConventions = useCallback(async () => {
    const r = await call("conventions");
    if (r.ok) setConventions(r.data);
  }, []);

  useEffect(() => {
    loadSetup();
    loadReceipts();
    loadPayments();
    loadRecord();
    loadConventions();
  }, [loadSetup, loadReceipts, loadPayments, loadRecord, loadConventions]);

  const lot = useMemo(() => lotRequest(form), [form]);
  const rows = useMemo(() => figures(answer, form.steps), [answer, form.steps]);

  const assess = () =>
    run("assess", async () => {
      if (lot.errors) return setErrors(lot.errors);
      setErrors([]);
      const r = await call("assess", lot.lot);
      if (r.ok) {
        setAnswer(r.data);
        loadReceipts();
      } else fail(r.failure);
    });

  const saleBody = () => {
    if (lot.errors) {
      setErrors(lot.errors);
      return null;
    }
    const s = saleRequest(sale, form.parties);
    if (s.errors) {
      setErrors(s.errors);
      return null;
    }
    setErrors([]);
    return { lot: lot.lot, sale: s.sale };
  };

  const settle = () =>
    run("settle", async () => {
      const body = saleBody();
      if (!body) return;
      const r = await call("settle", body);
      if (r.ok) {
        setInvoice(r.data);
        loadReceipts();
      } else fail(r.failure);
    });

  const pay = ({ method, phone, email }) =>
    run("pay", async () => {
      const body = saleBody();
      if (!body) return;
      const r = await call("payments", { ...body, method, phone: phone || null, email: email || null });
      if (r.ok) {
        setLastPayment(r.data.payment);
        if (r.data.invoice) setInvoice((prev) => ({ ...(prev ?? {}), invoice: r.data.invoice }));
      } else fail(r.failure);
      loadPayments();
      return r;
    });

  const poll = (reference) =>
    run(`poll ${reference}`, async () => {
      const r = await call(`payments/${reference}/poll`, {});
      if (!r.ok) fail(r.failure);
      loadPayments();
    });

  const checkPlaces = (tool) =>
    run(tool, async () => {
      const claims = form.places.map((c) => ({ ...c, step: c.step }));
      const req = placeRequest({ claims, evidence: form.evidence, sensors: form.sensors });
      if (req.errors) return setErrors(req.errors);
      setErrors([]);
      // The records are named by the IRIs the assessment mints, so a decision reads back as
      // the step it is about.
      const base = `urn:x-olduvai:lot/${form.lot}/step/`;
      const request = {
        ...req.request,
        records: req.request.records.map((r) => ({ ...r, record: `${base}${r.record}` })),
      };
      const r = await call(tool, request);
      if (r.ok) {
        setPlaces((p) => ({ ...p, [tool]: r.data }));
        setPlaceAsked((p) => ({ ...p, [tool]: request }));
        loadReceipts();
      } else fail(r.failure);
    });

  const verify = (index) =>
    run(`verify ${index}`, async () => {
      const r = await call(`receipts/${index}/verify`, {});
      setChecks((c) => ({ ...c, [index]: r.ok ? r.data : { failure: r.failure } }));
    });

  const appendStep = (step) =>
    run("record", async () => {
      const r = await call("foreman/steps", step);
      if (r.ok) setRecord(r.data);
      else fail(r.failure);
      return r;
    });

  const fromRecord = () => {
    const next = lotFromRecord(record, { lot: form.lot || "my-lot" });
    setForm(next);
    setSale(blankSale(next));
  };

  const example = () => {
    const next = exampleLot();
    setForm(next);
    setSale(blankSale(next));
  };

  return {
    setup,
    gate,
    form,
    setForm,
    sale,
    setSale,
    lot,
    answer,
    rows,
    invoice,
    places,
    placeAsked,
    payments,
    receipts,
    checks,
    record,
    conventions,
    errors,
    failure,
    busy,
    lastPayment,
    assess,
    settle,
    pay,
    poll,
    checkPlaces,
    verify,
    appendStep,
    fromRecord,
    example,
    loadPayments,
    loadRecord,
    loadSetup,
  };
}
