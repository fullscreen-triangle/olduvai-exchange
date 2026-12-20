import Link from "next/link";

import { num } from "./answers";

/**
 * The pieces a page in the extensions' form is made of: the heading with its badges, the tabs
 * under it, a field of the inputs, the rows of an answer, and a refusal.
 *
 * They are the explorer's own pieces (`geodcat-ap-plus-weather/ui/src/app/main.ts`:
 * `toolView`, `fieldView`, `resultView`, `valueView`), written as components. Styles are in
 * `styles/ext.css`.
 */

export function Title({ children, badges = [] }) {
  return (
    <div className="x-title">
      <h1 className="x-h1">{children}</h1>
      {badges.filter(Boolean).map((b) => (
        <span key={b.text} className={`x-badge ${b.accent ? "x-accent" : ""} ${b.dashed ? "x-dashed" : ""}`} title={b.title}>
          {b.text}
        </span>
      ))}
    </div>
  );
}

/** Tabs kept in the address (`?tab=`), so a link reopens the same one. */
export function Tabs({ tabs, current, hrefFor }) {
  return (
    <nav className="x-tabs" aria-label="Views of this item">
      {tabs.map((t) => (
        <Link key={t.id} href={hrefFor(t.id)} scroll={false} shallow className={t.id === current ? "on" : undefined} aria-current={t.id === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** One input: its slot name, its unit, what it is, and its value. */
export function Field({ name, unit, doc, children, typical }) {
  return (
    <div className="x-field">
      <div className="x-label">
        <span className="x-name">{name}</span>
        {unit && <span className="x-unit">{unit}</span>}
        {doc && <span className="x-doc">{doc}</span>}
      </div>
      {children}
      {typical && <div className="x-typical">{typical}</div>}
    </div>
  );
}

/** The rows of an answer (`answers.js`), as the explorer prints its outputs. */
export function Values({ rows }) {
  return (
    <dl className="x-values">
      {rows.map((r) => (
        <Value key={r.slot} row={r} />
      ))}
    </dl>
  );
}

function Value({ row }) {
  const dt = (
    <dt>
      {row.slot}
      {row.doc && <span className="x-doc">{row.doc}</span>}
    </dt>
  );
  if (typeof row.yes === "boolean") {
    return (
      <>
        {dt}
        <dd>
          <span className={row.yes ? "x-yes" : "x-no"}>{String(row.yes)}</span>
        </dd>
      </>
    );
  }
  if (typeof row.low === "number") {
    const point = row.low === row.high;
    return (
      <>
        {dt}
        <dd>
          <span className="x-band">
            {point ? num(row.low) : `${num(row.low)} – ${num(row.high)}`} {row.unit}
          </span>
          {!point && <span className="x-width">width {num(row.high - row.low)}</span>}
          {row.over && <span className="x-width">{row.over}</span>}
        </dd>
      </>
    );
  }
  return (
    <>
      {dt}
      <dd>{row.text}</dd>
    </>
  );
}

/**
 * Why there is no answer: a label, what blocks it, and what it needs.
 *
 * The extensions refuse in one sentence, `label: blocker; needs remedy`. A gate of the exchange
 * (`lib/navigation.js:GATES`) has the same three parts under other names: its title, its key,
 * and its detail.
 */
export function Refusal({ label, blocker, needs, sentence, children }) {
  return (
    <div className="x-refusal" role="status">
      <div>
        {label && <span className="x-chip">{label}</span>}
        {blocker && <span className="x-chip x-blocker">{blocker}</span>}
      </div>
      {needs && (
        <p>
          <strong>needs </strong>
          {needs}
        </p>
      )}
      {children}
      {sentence && <code className="x-sentence">{sentence}</code>}
    </div>
  );
}

/** A latitude and a longitude as the two read-only inputs every item of a profile reads. */
export function PlaceFields({ place, declared = true }) {
  return (
    <>
      <Field name="latitude" unit="°" doc={declared ? "the profile's place, as declared" : "the folded position"}>
        <input className="x-in" style={{ width: "9.5rem" }} readOnly value={place.latitude.toFixed(5)} aria-label="latitude" />
      </Field>
      <Field name="longitude" unit="°" doc={place.name ? `${[place.name, place.country].filter(Boolean).join(", ")} (${place.source ?? "entered"})` : place.source ?? "entered"}>
        <input className="x-in" style={{ width: "9.5rem" }} readOnly value={place.longitude.toFixed(5)} aria-label="longitude" />
      </Field>
    </>
  );
}
