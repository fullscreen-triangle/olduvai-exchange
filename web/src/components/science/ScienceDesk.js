import Link from "next/link";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Refusal } from "@/components/ext/parts";
import Inspector from "@/components/science/Inspector";
import SpectacularView from "@/components/spectacular/SpectacularView";
import { num } from "@/lib/gdw/units";
import { FAMILIES, REFUSALS, TEMPLATES, tally, template } from "@/lib/science/catalogue";
import { TABLES, makeTables } from "@/lib/science/load";
import { describe, describes, summarise } from "@/lib/science/records";
import { MODES, selectBands } from "@/lib/science/select";
import { withContext } from "@/lib/science/figure";
import { FIGURES, choicesOf, columnsOf, fieldsDeclared, rowsFor, specOf } from "@/lib/science/views";

/**
 * The catalogue of scientific views, and the one that is open.
 *
 * Three things on one page, in this order:
 *
 * 1. **the catalogue**: every template by family, each marked drawn, on another page, or
 *    not drawn. The open template is in the address (`?t=73`), so a view can be linked to.
 * 2. **the figure**: spectacular's linked views over one table of the profile's readings.
 *    A brush in one view filters the others.
 * 3. **the inspector**: what the selection is. One row is set out as a record; many rows
 *    are summarised as what they are (a count and ranges), never as one reading.
 *
 * ⭐ A table is read when a template that needs it is opened, and kept for the tab. Opening
 * the page reads one table (the ground), not thirty.
 *
 * ⚠️ Brushing changes what is drawn. It changes no band, no verdict and no count printed
 * under "what the table says": those are computed from every row.
 */

const HREF = "/dashboard/science";
const FIRST = 2;
const LISTED = 40;
const today = () => new Date().toISOString().slice(0, 10);
const TALLY = tally();

export default function ScienceDesk({ profile }) {
  const router = useRouter();
  const asked = template(router.query.t);
  const t = asked ?? template(FIRST);
  const family = FAMILIES.find((f) => f.id === (asked ? t.family : router.query.family)) ?? FAMILIES.find((f) => f.id === t.family);
  const place = profile.place;
  const tables = useMemo(() => makeTables({ place: { latitude: place.latitude, longitude: place.longitude }, today: today() }), [place.latitude, place.longitude]);

  const open = (n) => router.replace({ pathname: HREF, query: { t: n } }, undefined, { shallow: true, scroll: false });
  const pick = (value) => router.replace({ pathname: HREF, query: { t: t.n, for: value } }, undefined, { shallow: true, scroll: false });
  const askedFor = typeof router.query.for === "string" ? router.query.for : null;
  const showFamily = (id) => router.replace({ pathname: HREF, query: { family: id } }, undefined, { shallow: true, scroll: false });
  const inFamily = TEMPLATES.filter((x) => x.family === family.id);
  const counts = TALLY.families[family.id];

  return (
    <>
      <section className="x-panel" data-view="catalogue" aria-label="The catalogue">
        <div className="x-seg" role="group" aria-label="Families of views">
          {FAMILIES.map((f) => (
            <button key={f.id} type="button" className={`x-btn ${f.id === family.id ? "on" : ""}`} onClick={() => showFamily(f.id)} aria-pressed={f.id === family.id}>
              {f.label}{" "}
              <span className="x-muted x-small">
                {TALLY.families[f.id].drawn}/{TALLY.families[f.id].total}
              </span>
            </button>
          ))}
        </div>
        <p className="x-small x-muted" style={{ margin: "0.6rem 0 0.4rem" }}>
          {family.label}: {counts.drawn} drawn here, {counts.page} on another page, {counts.refused} not drawn, of {counts.total}.
        </p>
        <div className="x-scroll" style={{ maxHeight: "12.5rem", overflowY: "auto" }}>
          <table className="x-table">
            <tbody>
              {inFamily.map((x) => (
                <tr key={x.n} style={x.n === t.n && asked ? { background: "var(--accent-wash)" } : undefined}>
                  <td className="x-num x-muted">{x.n}</td>
                  <td>
                    <button type="button" onClick={() => open(x.n)} style={{ font: "inherit", background: "none", border: 0, padding: 0, color: x.state === "refused" ? "var(--muted)" : "var(--ink)", cursor: "pointer", textAlign: "left" }} data-template={x.n}>
                      {x.name}
                    </button>
                  </td>
                  <td className="x-small" style={{ whiteSpace: "nowrap" }}>
                    {x.state === "drawn" ? <span className="x-tag x-accent">{x.sections.length ? `drawn · ${[...new Set(x.sections.map((c) => c.kind))].slice(0, 2).join(", ")}` : "drawn"}</span> : x.state === "page" ? <span className="x-tag">on a page</span> : <span className="x-muted">{REFUSALS[x.refused]}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section data-view="template" data-template={t.n} data-state={t.state} style={{ marginTop: "1.2rem" }}>
        <div className="x-title">
          <h2 className="x-h2" style={{ margin: 0, fontSize: "1.15rem" }}>
            <span className="x-muted">{t.n}</span> {t.name}
          </h2>
          <span className={`x-badge ${t.state === "drawn" ? "x-accent" : ""}`}>{t.state === "drawn" ? "drawn" : t.state === "page" ? "on another page" : "not drawn"}</span>
        </div>
        <p className="x-method" style={{ marginTop: "0.3rem" }}>
          {t.what}
        </p>

        {t.sections.length > 0 && (
          <div className="x-panel" style={{ maxWidth: "62rem" }} data-part="sections">
            <strong>Drawn as its own kind of chart</strong>
            <ul style={{ margin: "0.3rem 0 0", paddingLeft: "1.1rem" }}>
              {t.sections.map((c) => (
                <li key={`${c.section}|${c.title}`}>
                  <Link href={c.href ?? HREF} style={{ color: "var(--accent)" }}>
                    {c.label}
                  </Link>
                  : {c.title} <span className="x-badge">{c.kind}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {t.state === "refused" && (
          <div style={{ maxWidth: "46rem" }}>
            <Refusal label="not drawn" blocker={REFUSALS[t.refused]} needs={t.needs} />
          </div>
        )}
        {t.state === "page" && (
          <p style={{ maxWidth: "46rem" }}>
            Drawn on{" "}
            <Link href={t.page} style={{ color: "var(--accent)" }}>
              {PAGE_NAMES[t.page] ?? t.page}
            </Link>
            : {t.says}.
          </p>
        )}
        {t.figure && <Figure key={t.n} t={t} tables={tables} picked={askedFor} onPick={pick} />}
      </section>
    </>
  );
}

const PAGE_NAMES = {
  "/dashboard/regions": "the Regions page",
  "/dashboard/change": "the Changes page",
  "/dashboard/tracks": "the Tracks page",
  "/dashboard/predictions": "the Predictions page",
};

/** A table being read, read, or not readable: `{phase, rows, ctx, facts, reason}`. */
export function useTable(tables, id) {
  const [state, setState] = useState({ phase: "reading" });
  useEffect(() => {
    let gone = false;
    setState({ phase: "reading" });
    tables
      .table(id)
      .then((got) => {
        if (!gone) setState({ phase: "ready", ...got });
      })
      .catch((err) => {
        if (!gone) setState({ phase: "failed", reason: String(err?.message ?? err) });
      });
    return () => {
      gone = true;
    };
  }, [tables, id]);
  return state;
}

function Figure({ t, tables, picked, onPick }) {
  const figure = FIGURES[t.figure];
  const loaded = useTable(tables, figure.table);
  const all = loaded.phase === "ready" ? loaded.rows : null;
  const choices = useMemo(() => (all ? choicesOf(figure, all) : []), [figure, all]);
  const choice = figure.by ? (choices.includes(picked) ? picked : choices.includes(t.first) ? t.first : choices[0]) : null;
  const rows = useMemo(() => (all ? rowsFor(figure, all, choice) : null), [figure, all, choice]);
  const columns = useMemo(() => (rows && rows.length ? columnsOf(figure, rows) : null), [figure, rows]);
  const title = figure.by && choice ? `${t.name}: ${choice}` : t.name;
  const spec = useCallback((grid) => specOf(t.figure, { title, grid }), [t.figure, title]);

  const [selected, setSelected] = useState(null);
  const [pushed, setPushed] = useState(null);
  const [reset, setReset] = useState(0);
  const [opened, setOpened] = useState([]);
  const [handle, setHandle] = useState(null);
  useEffect(() => {
    setSelected(null);
    setPushed(null);
    setOpened([]);
  }, [choice]);

  const byRecord = useMemo(() => new Map((rows ?? []).map((r) => [String(r.record), r])), [rows]);
  // ⚠️ The rows that pass are read by their place in the table, not by key: the views do not
  // report back a selection equal to one pushed in (so a parent cannot loop), and a range
  // pushed from the band picker would otherwise never be seen here.
  // The views report "nothing filtered" when every row passes. With a range pushed in, that
  // means the range holds every row, which is a selection and is shown as one.
  const chosenRows = useMemo(() => {
    if (!rows) return null;
    if (selected) return [...selected].sort((a, b) => a - b).map((i) => rows[i]).filter(Boolean);
    return pushed ? rows : null;
  }, [selected, pushed, rows]);
  const about = TABLES[figure.table];
  const fields = fieldsDeclared(figure.table);
  const banded = Boolean(fields.low && fields.high);

  const clear = () => {
    setPushed(null);
    setSelected(null);
    setOpened([]);
    setReset((n) => n + 1);
  };

  return (
    <div data-figure={t.figure} data-table={figure.table} data-phase={loaded.phase}>
      {t.limit && (
        <p style={{ maxWidth: "52rem", margin: "0.2rem 0 0.6rem" }} data-part="limit">
          {t.limit}
        </p>
      )}
      <p className="x-small x-muted" style={{ maxWidth: "52rem", margin: "0 0 0.6rem" }}>
        One row is {about.row}. Read from {about.from}.{figure.run ? " The reason is run in this tab, which reads every year of its sources: the first time takes a while." : ""}
      </p>

      {figure.by && choices.length > 0 && (
        <div className="x-actions" role="group" aria-label={`Drawn for one ${figure.by}`}>
          <span className="x-muted x-small">drawn for</span>
          <span className="x-seg">
            {choices.map((c) => (
              <button key={c} type="button" className={`x-btn ${c === choice ? "on" : ""}`} onClick={() => onPick(c)} aria-pressed={c === choice}>
                {c}
              </button>
            ))}
          </span>
        </div>
      )}

      {loaded.phase === "reading" && <p className="x-muted">Reading {about.from}…</p>}
      {loaded.phase === "failed" && (
        <div style={{ maxWidth: "46rem" }}>
          <Refusal label="not read" needs={loaded.reason} />
        </div>
      )}
      {loaded.phase === "ready" && rows.length === 0 && (
        <div style={{ maxWidth: "46rem" }}>
          <Refusal label="no rows" needs="at least one row; the table was read and holds none" />
        </div>
      )}

      {loaded.phase === "ready" && loaded.facts.length > 0 && (
        <ul className="x-small" style={{ maxWidth: "58rem", margin: "0 0 0.6rem", paddingLeft: "1.1rem" }} data-part="facts">
          {loaded.facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}

      {columns && (
        <>
          <SpectacularView spec={spec} columns={columns} onSelect={setSelected} selectKeys={pushed} reset={reset} onHandle={setHandle} minHeight={320} />

          <div className="x-actions" data-part="selection">
            <span data-count={chosenRows ? chosenRows.length : rows.length}>
              {chosenRows ? `${chosenRows.length.toLocaleString("en-GB")} of ${rows.length.toLocaleString("en-GB")} rows selected` : `${rows.length.toLocaleString("en-GB")} rows; nothing is brushed`}
            </span>
            {(chosenRows || pushed) && (
              <button type="button" className="x-btn" onClick={clear}>
                Clear
              </button>
            )}
            {handle && (
              <button type="button" className="x-btn" data-part="save" onClick={() => save(handle, { t, title, about, facts: loaded.facts, rows: rows.length, selected: chosenRows ? chosenRows.length : null })}>
                Save as SVG
              </button>
            )}
          </div>

          {banded && <BandPicker rows={rows} onPick={(keys) => setPushed(keys)} />}

          <Selection
            table={figure.table}
            rows={chosenRows}
            fields={fields}
            ctx={loaded.ctx}
            opened={opened}
            setOpened={setOpened}
            byRecord={byRecord}
            tables={tables}
          />
        </>
      )}
    </div>
  );
}

function save(handle, context) {
  const blob = new Blob([withContext(handle.toSVG(), context)], { type: "image/svg+xml" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${context.t.id}.svg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Select bands by a range, under one of three meanings (`lib/science/select.js`).
 *
 * spectacular's own brush on bands keeps those that overlap the range, which is "possible".
 * This applies any of the three and pushes the selection into the views.
 */
function BandPicker({ rows, onPick }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [mode, setMode] = useState("possible");
  const [counts, setCounts] = useState(null);
  const lo = Number(a);
  const hi = Number(b);
  const ready = a !== "" && b !== "" && Number.isFinite(lo) && Number.isFinite(hi) && lo <= hi;
  const apply = (m) => {
    const got = selectBands(rows, { low: "low", high: "high", key: "record" }, [lo, hi], m);
    setCounts(got.counts);
    onPick(new Set(got.keys));
  };
  return (
    <div className="x-panel" data-part="bands" style={{ maxWidth: "58rem" }}>
      <h3 className="x-h2" style={{ fontSize: "0.95rem" }}>
        Select bands by a range
      </h3>
      <div className="x-pair">
        <input className="x-in" type="number" step="any" value={a} onChange={(e) => setA(e.target.value)} aria-label="from" placeholder="from" />
        <span className="x-dash">to</span>
        <input className="x-in" type="number" step="any" value={b} onChange={(e) => setB(e.target.value)} aria-label="to" placeholder="to" />
        <span className="x-seg" role="group" aria-label="What the range means">
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              className={`x-btn ${m === mode ? "on" : ""}`}
              disabled={!ready}
              aria-pressed={m === mode}
              data-mode={m}
              onClick={() => {
                setMode(m);
                apply(m);
              }}
            >
              {m}
            </button>
          ))}
        </span>
      </div>
      <p className="x-small x-muted" style={{ margin: "0.5rem 0 0" }}>
        Possible: the band shares a value with the range. Certain: the whole band lies in it. Excluded: they share none. These are relations between sets, not confidence levels.
      </p>
      {counts && (
        <p className="x-small" style={{ margin: "0.3rem 0 0" }} data-part="band-counts">
          Wholly inside {counts.certain.toLocaleString("en-GB")}; partly inside {counts.possible.toLocaleString("en-GB")}; outside {counts.excluded.toLocaleString("en-GB")}; with an end not known {counts.unknown.toLocaleString("en-GB")} (in none of the three).
        </p>
      )}
    </div>
  );
}

export function Selection({ table, rows, fields, ctx, opened, setOpened, byRecord, tables }) {
  const top = opened[opened.length - 1] ?? null;
  const single = !top && rows && rows.length === 1 ? { table, record: String(rows[0].record) } : null;
  const target = top ?? single;
  const [resolved, setResolved] = useState(null);

  useEffect(() => {
    if (!target) {
      setResolved(null);
      return undefined;
    }
    let gone = false;
    if (target.table === table && byRecord.has(target.record)) {
      setResolved({ record: describe(table, byRecord.get(target.record), ctx) });
      return undefined;
    }
    setResolved({ reading: true });
    tables
      .table(target.table)
      .then((got) => {
        if (gone) return;
        const row = got.rows.find((r) => String(r.record) === target.record);
        setResolved(row ? { record: describe(target.table, row, got.ctx) } : { missing: `the record ${target.record} is not in the table it names` });
      })
      .catch((err) => {
        if (!gone) setResolved({ missing: String(err?.message ?? err) });
      });
    return () => {
      gone = true;
    };
  }, [target?.table, target?.record, table, byRecord, ctx, tables]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!describes(table)) return null;
  const openRecord = (to) => setOpened((list) => [...list, to]);
  const back = () => setOpened((list) => list.slice(0, -1));

  if (target) {
    if (!resolved || resolved.reading) return <p className="x-muted">Opening the record…</p>;
    if (resolved.missing) {
      return (
        <div style={{ maxWidth: "46rem" }}>
          <Refusal label="not opened" needs={resolved.missing}>
            <button type="button" className="x-btn" onClick={back}>
              Back
            </button>
          </Refusal>
        </div>
      );
    }
    return (
      <div style={{ maxWidth: "58rem" }}>
        <Inspector record={resolved.record} onOpen={openRecord} onBack={back} trail={opened.length} />
      </div>
    );
  }

  if (!rows) {
    return (
      <p className="x-small x-muted" style={{ maxWidth: "52rem" }} data-part="hint">
        Brush a view to select rows. One row opens as a record: what it is, of what ground and time, how it was made, and what it rests on. Many rows are summed up as what they are.
      </p>
    );
  }
  if (rows.length === 0) return <p className="x-muted">No row passes every brush.</p>;

  const summary = summarise(rows, fields);
  return (
    <section className="x-panel" data-view="aggregate" style={{ maxWidth: "58rem" }}>
      <h2 className="x-h2">{rows.length.toLocaleString("en-GB")} records selected</h2>
      <p className="x-small x-muted" style={{ margin: "0 0 0.5rem" }}>
        A selection is not a reading. Below is what the selected records span, each field by its least and greatest; no mean is taken, because a mean of bands or of different days is a new quantity nobody asked for.
      </p>
      <div className="x-scroll">
        <table className="x-table">
          <thead>
            <tr>
              <th>field</th>
              <th>over the selection</th>
            </tr>
          </thead>
          <tbody>
            {summary.map((s) => (
              <tr key={s.field}>
                <td>{s.title}</td>
                <td>
                  {s.kind === "range"
                    ? `${num(s.low, 5)} to ${num(s.high, 5)}${s.missing ? ` (${s.missing.toLocaleString("en-GB")} without a value)` : ""}`
                    : s.counts.map(([value, n]) => `${value}: ${n.toLocaleString("en-GB")}`).join("; ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="x-h2" style={{ fontSize: "0.95rem", marginTop: "0.8rem" }}>
        Open one
      </h3>
      <ul className="x-chips" data-part="records">
        {rows.slice(0, LISTED).map((r) => (
          <li key={r.record} style={{ padding: 0 }}>
            <button type="button" onClick={() => openRecord({ table, record: String(r.record) })} style={{ font: "inherit", background: "none", border: 0, color: "var(--ink)", cursor: "pointer", padding: "0 0.4rem" }}>
              {String(r.record)}
            </button>
          </li>
        ))}
      </ul>
      {rows.length > LISTED && (
        <p className="x-small x-muted">
          The first {LISTED} of {rows.length.toLocaleString("en-GB")}. Brush more narrowly to reach the others.
        </p>
      )}
    </section>
  );
}
