/**
 * Small parts every column of the workbench uses: class names, a status mark, tabs, a grid of
 * editable rows, and a text view with line numbers.
 */
import { formatBand } from "@/lib/finance/shape";

import s from "./Workbench.module.css";

/** Class names from the module, by their names in the stylesheet. Falsy entries are skipped. */
export function cx(...names) {
  return names
    .filter(Boolean)
    .map((n) => s[n] ?? n)
    .join(" ");
}

export { s };

/** The colour of each kind of figure, used for the bar beside a row and the dot in a chip. */
export const KIND = {
  embodied: "var(--k-embodied)",
  statement: "var(--k-statement)",
  place: "var(--k-place)",
  levy: "var(--k-levy)",
  invoice: "var(--k-invoice)",
};

const MARK = {
  solved: "✓",
  undecided: "◐",
  declined: "✗",
  paid: "✓",
  pending: "…",
  failed: "✗",
  refused: "✗",
  inconsistent: "≠",
  disputed: "!",
  refunded: "↺",
  corroborated: "✓",
  assumed: "◐",
  refuted: "✗",
};

export function Status({ value, title }) {
  if (!value) return <span className={cx("st", "muted")}>—</span>;
  return (
    <span className={cx("st", `st-${value}`)} title={title ?? value}>
      {MARK[value] ?? "·"} {value}
    </span>
  );
}

export function BandText({ cell, unit }) {
  return (
    <span className={cx("value")}>
      {formatBand(cell)}
      {unit && cell ? <span className="muted"> {unit}</span> : null}
    </span>
  );
}

export function Tabs({ label, tabs, active, onPick, extra }) {
  return (
    <div className={cx("tabs")} role="tablist">
      {label && <span className={cx("groupLabel")}>{label}</span>}
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={active === t.id}
          className={cx("tab", active === t.id && "active")}
          onClick={() => onPick(t.id)}
          title={t.title}
        >
          {t.dot && <span className={cx("tabDot")} />}
          {t.label}
        </button>
      ))}
      {extra}
    </div>
  );
}

/** A labelled input on one line. */
export function FieldRow({ label, children }) {
  return (
    <div className={cx("fieldRow")}>
      <label>{label}</label>
      {children}
    </div>
  );
}

export function Button({ children, tone, ...props }) {
  return (
    <button type="button" className={cx("button", tone)} {...props}>
      {children}
    </button>
  );
}

export function Note({ tone, children }) {
  return <div className={cx("note", tone)}>{children}</div>;
}

/**
 * Editable rows under a sticky header. `columns` is `[{ key, label, width, render? }]`; a
 * column without `render` is a text input bound to `row[key]`.
 */
export function RowGrid({ columns, rows, setRows, mark, onSelect, addLabel, blank }) {
  const template = `${columns.map((c) => c.width ?? "1fr").join(" ")} 20px`;
  return (
    <div className={cx("grid")}>
      <div className={cx("thead")} style={{ gridTemplateColumns: template }}>
        {columns.map((c) => (
          <span key={c.key}>{c.label}</span>
        ))}
        <span />
      </div>
      {rows.map((row, i) => (
        <div
          key={i}
          className={cx("row", mark?.(row, i))}
          style={{ gridTemplateColumns: template }}
          onClick={() => onSelect?.(row, i)}
        >
          {columns.map((c) =>
            c.render ? (
              <span key={c.key}>{c.render(row, i, (patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r))))}</span>
            ) : (
              <input
                key={c.key}
                value={row[c.key] ?? ""}
                placeholder={c.placeholder}
                aria-label={`${c.label} of row ${i + 1}`}
                onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, [c.key]: e.target.value } : r)))}
              />
            ),
          )}
          <button
            className={cx("x")}
            title="remove this row"
            onClick={(e) => {
              e.stopPropagation();
              setRows(rows.filter((_, j) => j !== i));
            }}
          >
            ×
          </button>
        </div>
      ))}
      {blank && (
        <div className={cx("addRow")}>
          <button className={cx("link")} onClick={() => setRows([...rows, blank()])}>
            + {addLabel ?? "add a row"}
          </button>
        </div>
      )}
    </div>
  );
}

export function Select({ value, options, onChange, label }) {
  return (
    <select value={value ?? ""} aria-label={label} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => {
        const [v, t] = Array.isArray(o) ? o : [o, o];
        return (
          <option key={v} value={v}>
            {t}
          </option>
        );
      })}
    </select>
  );
}

/** JSON coloured by token, one line per row, with line numbers. */
export function JsonView({ value, note, highlight }) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? "";
  return <TextView text={text} note={note} highlight={highlight} json />;
}

const TOKEN = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],:])/g;

function tokens(line) {
  const out = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN)) {
    if (m.index > last) out.push(<span key={last}>{line.slice(last, m.index)}</span>);
    const [whole, str, colon, num, punct] = m;
    if (str && colon) {
      out.push(<span key={m.index} className={cx("tkKey")}>{str}</span>, <span key={`${m.index}c`} className={cx("tkPunct")}>{colon}</span>);
    } else if (str) {
      const iri = /^"(urn:|https?:)/.test(str);
      out.push(<span key={m.index} className={cx(iri ? "tkIri" : "tkString")}>{str}</span>);
    } else if (num) out.push(<span key={m.index} className={cx("tkNumber")}>{num}</span>);
    else if (punct) out.push(<span key={m.index} className={cx("tkPunct")}>{punct}</span>);
    last = m.index + whole.length;
  }
  if (last < line.length) out.push(<span key={last}>{line.slice(last)}</span>);
  return out;
}

/** A text document with line numbers; lines matching `highlight` are marked. */
export function TextView({ text, note, highlight, json }) {
  const lines = String(text ?? "").split("\n");
  return (
    <div className={cx("code")}>
      {note && <div className={cx("codeNote")}>{note}</div>}
      {lines.map((l, i) => (
        <div key={i} className={cx("line", highlight && highlight(l) && "hl")}>
          <span className={cx("gutter")}>{i + 1}</span>
          <span>{json ? tokens(l) : l}</span>
        </div>
      ))}
    </div>
  );
}

/** GET (no body) or POST JSON to a finance operation: `{ ok, data }` or `{ ok: false, failure }`. */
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
