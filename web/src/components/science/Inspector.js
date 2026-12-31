import { num } from "@/lib/gdw/units";

/**
 * The record behind a mark, set out in the same eight parts whatever view it came from.
 *
 * `record` is `lib/science/records.js:describe`'s. `onOpen({table, record})` opens one of
 * the record's inputs in its place; `onBack` returns to what was open before.
 *
 * ⚠️ A band is printed as its two ends and its width. No middle is printed for it: a
 * middle would read as the value, and the record has none.
 */
export default function Inspector({ record, onOpen, onBack, trail = 0 }) {
  const p = record.provenance ?? {};
  return (
    <article className="x-panel" data-view="inspector" aria-label="The record behind the selection">
      <div className="x-title" style={{ marginBottom: "0.4rem" }}>
        <h2 className="x-h2" style={{ margin: 0 }}>
          {record.name}
        </h2>
        <span className={`x-badge ${record.basis === "reading" ? "" : "x-accent"}`} title="how the value arose">
          {record.basis}
        </span>
        {trail > 0 && (
          <button type="button" className="x-btn" onClick={onBack}>
            Back
          </button>
        )}
      </div>
      <p style={{ margin: "0 0 0.5rem", fontSize: "1.15rem", fontVariantNumeric: "tabular-nums" }} data-part="value">
        {record.value.text}
        {record.value.kind === "band" && <span className="x-width"> width {num(record.value.width, 4)}</span>}
      </p>
      <p className="x-small x-muted" style={{ margin: "0 0 0.8rem", overflowWrap: "anywhere" }}>
        record <code>{record.id}</code>
      </p>

      <Part title="Quantity">
        <Row name="what it is">{record.definition}</Row>
        <Row name="of">{record.subject}</Row>
        <Row name="basis">{BASIS[record.basis] ?? record.basis}</Row>
      </Part>

      <Part title="Support">
        <Row name="ground">{record.spatial}</Row>
        <Row name="time">{record.temporal}</Row>
        <Row name="reference">{record.reference}</Row>
      </Part>

      <Part title="Resolution and uncertainty">
        <Row name="resolution">{record.resolution}</Row>
        <Row name="uncertainty">{record.uncertainty}</Row>
      </Part>

      {record.derivation && (
        <Part title="Derivation">
          <Row name="by">{record.derivation.by}</Row>
          <Row name="method">{record.derivation.method}</Row>
          {record.derivation.conventions?.length > 0 && <Row name="conventions">{record.derivation.conventions.join(", ")}</Row>}
          {record.derivation.inputs?.length > 0 && (
            <Row name="inputs">
              <ul style={{ margin: 0, paddingLeft: "1.1rem" }}>
                {record.derivation.inputs.map((i) => (
                  <li key={i.name}>
                    {i.open ? (
                      <button type="button" className="x-btn" style={{ padding: "0 0.5rem" }} onClick={() => onOpen(i.open)}>
                        {i.name}
                      </button>
                    ) : (
                      i.name
                    )}{" "}
                    <span className="x-muted">{i.text}</span>
                  </li>
                ))}
              </ul>
            </Row>
          )}
        </Part>
      )}

      <Part title="Evidence">
        {record.evidence?.length ? record.evidence.map((e) => <Row key={e} name="other paths">{e}</Row>) : <Row name="other paths">None is read for this record.</Row>}
      </Part>

      <Part title="Decision">
        <Row name="decided">{record.decision}</Row>
      </Part>

      <Part title="Provenance">
        {p.instruments?.length > 0 && <Row name="instrument">{p.instruments.join("; ")}</Row>}
        {p.dataset && (
          <Row name="dataset">
            {p.title ? `${p.title} (${p.dataset})` : p.dataset}
          </Row>
        )}
        {p.publisher && <Row name="publisher">{p.publisher}</Row>}
        {p.rights && <Row name="rights">{p.rights}</Row>}
        {p.reader && <Row name="read by">{p.reader}</Row>}
        {p.build?.commit && (
          <Row name="engine">
            commit <code>{String(p.build.commit).slice(0, 12)}</code>
          </Row>
        )}
        {p.landing && (
          <Row name="source">
            <a href={p.landing} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>
              {p.landing}
            </a>
          </Row>
        )}
        {!p.dataset && !p.instruments?.length && <Row name="from">the tables of this page</Row>}
      </Part>

      {(record.limits?.length > 0 || record.leads_to?.length > 0) && (
        <Part title="Limits, and what follows from it">
          {record.limits?.map((l) => (
            <Row key={l} name="limit">
              {l}
            </Row>
          ))}
          {record.leads_to?.map((l) => (
            <Row key={l} name="leads to">
              {l}
            </Row>
          ))}
        </Part>
      )}
    </article>
  );
}

const BASIS = {
  reading: "a reading: read from its source as published",
  derived: "derived: worked out from readings by a named method",
  estimated: "estimated: an engine's band for something not yet read",
  stated: "stated: declared, not read",
};

function Part({ title, children }) {
  return (
    <section style={{ borderTop: "1px solid var(--line)", paddingTop: "0.5rem", marginTop: "0.5rem" }}>
      <h3 style={{ margin: "0 0 0.2rem", fontSize: "11px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" }}>{title}</h3>
      <dl className="x-facts" style={{ gridTemplateColumns: "6.5rem 1fr" }}>
        {children}
      </dl>
    </section>
  );
}

function Row({ name, children }) {
  if (children == null || children === "") return null;
  return (
    <>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </>
  );
}
