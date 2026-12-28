import Link from "next/link";

import { Field, PlaceFields } from "@/components/ext/parts";
import { Download } from "@/components/weather/CropWeather";
import { profileScene } from "@/lib/dendra/scene";
import { FAMILIES, ITEMS } from "@/lib/profile/items";
import { EXAMPLE_ABOUT } from "@/lib/reason/example";
import { DATASETS } from "@/lib/registry/catalogue";
import { EXTENSIONS } from "@/lib/registry/extensions";

/**
 * The profile, set out: its place, what is asked of it, and what is on record for it.
 *
 * # ⭐ What this replaced
 *
 * This was where profiles were written, kept, chosen and removed: a sentence read for a crop
 * and a place, a geocoder, a table of everything kept in the browser. The exchange now has one
 * profile (`lib/profile/store.js`, note 58), so there is nothing to write or choose, and the
 * page says what the one is.
 *
 * It lists three things a reader needs to hold the rest of the exchange against:
 *
 * - **The place**, with where its coordinates come from.
 * - **The items** reported for it, by family, each with the kind of answer it gives.
 * - **The records** catalogued for it, and whether the exchange can read each yet. A record
 *   with no reader leaves a slot open (note 57); it is listed so the gap is visible here and
 *   not only inside a reason that needed it.
 */
export default function ProfileDesk({ profile }) {
  const families = FAMILIES.filter((f) => f.profile);
  const mounted = EXTENSIONS.filter((e) => e.mounted);

  return (
    <>
      <div className="x-grid">
        <section className="x-inputs" aria-label="The profile">
          <h2 className="x-h2">The profile</h2>
          <Field name="title" doc="what every item is reported for">
            <span>{profile.title}</span>
          </Field>
          <PlaceFields place={profile.place} />
          {profile.place.elevation_m != null && (
            <Field name="elevation" unit="m" doc="the height of the ground at the place">
              <span className="x-mono">{profile.place.elevation_m}</span>
            </Field>
          )}
          <Field name="requires" doc="what the profile requires of the weather">
            <span>nothing: it is a place alone</span>
          </Field>
          <div className="x-actions" style={{ marginTop: "0.8rem" }}>
            <Download name={`${profile.id}.profile.json`} type="application/json" text={() => JSON.stringify(profile, null, 2)} />
            <Download name={`${profile.id}.dra`} type="text/plain" text={() => scene(profile)} />
          </div>
        </section>

        <section className="x-result" aria-label="Why this place">
          <h2 className="x-h2">Why this place</h2>
          {EXAMPLE_ABOUT.map((text, i) => (
            <p key={text} className={i === 0 ? undefined : "x-muted"} style={{ marginTop: i === 0 ? 0 : "0.6rem" }}>
              {text}
            </p>
          ))}
          <p className="x-muted" style={{ marginTop: "0.6rem" }}>
            Every item, every reason and every extension the exchange assembles is for this profile. It is the same
            for everyone who signs in, and nothing about it is kept in this browser.
          </p>
        </section>
      </div>

      <section className="x-panel">
        <h2 className="x-h2">What is reported for it</h2>
        <div className="x-scroll">
          <table className="x-table">
            <thead>
              <tr>
                <th>Family</th>
                <th>Item</th>
                <th>Answer</th>
                <th>Question</th>
              </tr>
            </thead>
            <tbody>
              {families.flatMap((f) =>
                f.items.map((href) => (
                  <tr key={href}>
                    <td>
                      {f.label}
                      <div className="x-muted x-small">{f.of}</div>
                    </td>
                    <td>
                      <Link href={href} style={{ color: "var(--accent)" }}>
                        {ITEMS[href].label}
                      </Link>
                    </td>
                    <td>
                      <span className={`x-tag ${ITEMS[href].band === "none" ? "" : "x-accent"}`}>{ITEMS[href].band === "none" ? "not connected" : ITEMS[href].band}</span>
                    </td>
                    <td>{ITEMS[href].question}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="x-panel">
        <h2 className="x-h2">What is on record for it ({DATASETS.length})</h2>
        <div className="x-scroll">
          <table className="x-table">
            <thead>
              <tr>
                <th>Record</th>
                <th>Since</th>
                <th>How often</th>
                <th>Read by the exchange</th>
              </tr>
            </thead>
            <tbody>
              {DATASETS.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.title}
                    <div className="x-muted x-small">{d.note}</div>
                  </td>
                  <td className="x-mono" style={{ whiteSpace: "nowrap" }}>{d.temporal?.start ?? "—"}</td>
                  <td>{d.cadence ?? "—"}</td>
                  <td>
                    {d.reader ? (
                      <span className="x-tag x-accent">read</span>
                    ) : (
                      <span className="x-tag" title="Catalogued, with no reader yet. A slot that needs it stays open.">
                        no reader yet
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="x-muted x-small">
          A reason binds each of its slots to one of these at run time, through {mounted.length} mounted extensions of
          the registry. The catalogue itself, as GeoDCAT-AP, is on the{" "}
          <Link href={{ pathname: "/dashboard/reasons", query: { tab: "sources" } }} style={{ color: "var(--accent)" }}>
            Sources tab of Reasons
          </Link>
          .
        </p>
      </section>
    </>
  );
}

function scene(profile) {
  try {
    return profileScene(profile);
  } catch (e) {
    return `# ${e.message}`;
  }
}
