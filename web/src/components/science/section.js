import Link from "next/link";
import { useMemo, useState } from "react";

import { Linked, useLink } from "@/components/charts/base";
import { Refusal } from "@/components/ext/parts";
import { Selection, useTable } from "@/components/science/ScienceDesk";
import SpectacularView from "@/components/spectacular/SpectacularView";
import { template } from "@/lib/science/catalogue";
import { TABLES, makeTables } from "@/lib/science/load";
import { columnsOf, fieldsDeclared, FIGURES, specOf } from "@/lib/science/views";

/**
 * The parts a section page is made of.
 *
 * A **section** is a page under one family of the rail (Weather, Ground, Flora and fauna,
 * Change, Sky) that draws that family's readings as many charts of many kinds, all on the
 * page at once. Its pieces:
 *
 * - `useTables(place)`: the tables of the profile's place, read once per tab;
 * - `<Group>`: the charts of one table. They share a selection: clicking a mark in one
 *   lights the same readings in the others, and the selection opens below as records;
 * - `<Panel>`: one chart, with its title, the numbers of the catalogue's templates it
 *   draws, and a sentence saying what it is and where it falls short.
 *
 * ⚠️ A group waits for its own table and says what it is reading, or why it could not, so
 * one source that does not answer leaves the rest of the page drawn.
 */

const today = () => new Date().toISOString().slice(0, 10);

export function useTables(place) {
  return useMemo(() => makeTables({ place: { latitude: place.latitude, longitude: place.longitude }, today: today() }), [place.latitude, place.longitude]);
}

export { useTable };

/** A heading inside a section, with an anchor. */
export function Heading({ id, children, lede }) {
  return (
    <div id={id} style={{ margin: "2rem 0 0.6rem", scrollMarginTop: "70px" }}>
      <h2 className="x-h2" style={{ fontSize: "1.15rem", marginBottom: "0.2rem" }}>
        {children}
      </h2>
      {lede && (
        <p className="x-method" style={{ margin: 0, maxWidth: "60rem" }}>
          {lede}
        </p>
      )}
    </div>
  );
}

/** Links to the headings of a section. */
export function Contents({ items }) {
  return (
    <nav className="x-tabs" aria-label="Parts of this section" style={{ flexWrap: "wrap" }}>
      {items.map(([id, label]) => (
        <a key={id} href={`#${id}`}>
          {label}
        </a>
      ))}
    </nav>
  );
}

/** The grid panels sit in: two across where there is room, one on a phone. */
export function Grid({ children }) {
  return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 27rem), 1fr))", gap: "1rem", alignItems: "start" }}>{children}</div>;
}

/**
 * One chart. `n` are the numbers of the catalogue's templates it draws; `kind` names the
 * kind of chart; `note` says what it is and where it falls short.
 */
export function Panel({ title, n = [], kind, note, wide = false, children }) {
  return (
    <figure className="x-panel" data-panel={title} data-kind={kind} style={{ margin: 0, minWidth: 0, ...(wide ? { gridColumn: "1 / -1" } : {}) }}>
      <figcaption style={{ marginBottom: "0.5rem" }}>
        <div className="x-title" style={{ gap: "0.4rem" }}>
          <strong>{title}</strong>
          {kind && <span className="x-badge">{kind}</span>}
          {n.map((k) => (
            <Link key={k} href={{ pathname: "/dashboard/science", query: { t: k } }} className="x-badge x-accent" title={template(k)?.name ?? ""} style={{ textDecoration: "none" }}>
              {k}
            </Link>
          ))}
        </div>
        {note && (
          <p className="x-small x-muted" style={{ margin: "0.25rem 0 0", maxWidth: "62rem" }}>
            {note}
          </p>
        )}
      </figcaption>
      {children}
    </figure>
  );
}

/** What stands in for a table that is being read, or was not. */
export function Waiting({ state, table }) {
  const about = TABLES[table];
  if (state.phase === "reading") return <p className="x-muted" data-wait={table}>Reading {about?.from ?? table}…</p>;
  if (state.phase === "failed") {
    return (
      <div style={{ maxWidth: "46rem" }} data-failed={table}>
        <Refusal label="not read" needs={state.reason} />
      </div>
    );
  }
  return null;
}

/**
 * The charts of one table, sharing a selection.
 *
 * `state` is `useTable`'s. `children(table)` returns the panels once the table is read.
 * Under them: the sentences computed from the table, how many rows are selected, and the
 * selection opened as records.
 */
export function Group({ table, state, tables, children, facts = true }) {
  const [picked, setPicked] = useState(null);
  const [opened, setOpened] = useState([]);
  const rows = state.phase === "ready" ? state.rows : null;
  const byRecord = useMemo(() => new Map((rows ?? []).map((r) => [String(r.record), r])), [rows]);
  const chosen = useMemo(() => (picked && rows ? rows.filter((r) => picked.has(String(r.record))) : null), [picked, rows]);
  if (state.phase !== "ready") return <Waiting state={state} table={table} />;
  const about = TABLES[table];
  return (
    <Linked onChange={(s) => { setPicked(s); setOpened([]); }}>
      <div data-group={table} data-rows={rows.length}>
        {facts && state.facts.length > 0 && (
          <ul className="x-small" style={{ maxWidth: "62rem", margin: "0 0 0.6rem", paddingLeft: "1.1rem" }}>
            {state.facts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        )}
        <Grid>{children(state)}</Grid>
        <Picked table={table} about={about} rows={rows} chosen={chosen} ctx={state.ctx} opened={opened} setOpened={setOpened} byRecord={byRecord} tables={tables} />
      </div>
    </Linked>
  );
}

function Picked({ table, about, rows, chosen, ctx, opened, setOpened, byRecord, tables }) {
  const link = useLink("selection-bar");
  return (
    <div style={{ marginTop: "0.6rem" }}>
      <div className="x-actions" data-part="selection">
        <span className="x-small x-muted" data-count={chosen ? chosen.length : rows.length}>
          One row is {about?.row ?? "a record"}. {chosen ? `${chosen.length.toLocaleString("en-GB")} of ${rows.length.toLocaleString("en-GB")} selected.` : `${rows.length.toLocaleString("en-GB")} rows; click a mark, or drag across a line chart, to select.`}
        </span>
        {chosen && (
          <button type="button" className="x-btn" onClick={() => link.clear?.()}>
            Clear
          </button>
        )}
      </div>
      {chosen && <Selection table={table} rows={chosen} fields={fieldsDeclared(table) ?? {}} ctx={ctx} opened={opened} setOpened={setOpened} byRecord={byRecord} tables={tables} />}
    </div>
  );
}

/** A figure of spectacular's linked views, as one panel of a section (3D views, graphs of edges). */
export function Spectacular({ figure, rows, title }) {
  const def = FIGURES[figure];
  const columns = useMemo(() => (rows.length ? columnsOf(def, rows) : null), [def, rows]);
  const spec = useMemo(() => (grid) => specOf(figure, { title, grid }), [figure, title]);
  if (!columns) return <p className="x-small x-muted">No rows to draw.</p>;
  return <SpectacularView spec={spec} columns={columns} minHeight={300} />;
}
