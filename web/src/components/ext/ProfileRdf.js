import { useMemo } from "react";

import { WX, WXP, profileTurtle } from "@/lib/gdw/profile";
import { hasRequirements } from "@/lib/profile/store";

/**
 * The profile the items are reported for, as RDF.
 *
 * The explorer's third tab is the RDF of the current evaluation. Here what every item of the
 * page shares is the profile, so that is what is written: a `prof:Profile` of the weather
 * extension, with one SHACL shape per requirement (`lib/gdw/profile.js:profileTurtle`).
 *
 * ⚠️ A profile of a place alone states no requirement, so there is no shape to write. It is
 * written as the profile and its place and nothing more; shapes are not invented to fill the
 * file. The report of a run (the bands, the verdicts, the engine's requests) is on the
 * Requirements item, which is where a run happens.
 */
export default function ProfileRdf({ profile }) {
  const { text, note } = useMemo(() => {
    if (hasRequirements(profile)) {
      try {
        return { text: profileTurtle(profile), note: `A prof:Profile of ${WX}, with ${profile.requirements.length} SHACL shapes, one per requirement, in the engine's SI units.` };
      } catch (e) {
        return { text: placeTurtle(profile), note: `The requirements could not be written (${e.message}); this is the profile and its place.` };
      }
    }
    return { text: placeTurtle(profile), note: "This profile names a place and requires nothing of the weather, so it is written without shapes." };
  }, [profile]);

  const download = (name, type, body) => {
    const url = URL.createObjectURL(new Blob([body], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <article>
      <h2 className="x-h2">RDF of the profile</h2>
      <p className="x-muted">{note}</p>
      <div className="x-actions">
        <button type="button" className="x-btn" onClick={() => navigator.clipboard?.writeText(text)}>
          Copy
        </button>
        <button type="button" className="x-btn" onClick={() => download(`${profile.id}.profile.ttl`, "text/turtle", text)}>
          Download .ttl
        </button>
        <button type="button" className="x-btn" onClick={() => download(`${profile.id}.profile.json`, "application/json", JSON.stringify(profile, null, 2))}>
          Download .json
        </button>
      </div>
      <pre className="x-rdf">{text}</pre>
    </article>
  );
}

const literal = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;

/** A profile of a place alone: what it is a profile of, its title and its point. */
export function placeTurtle(profile) {
  const { latitude, longitude } = profile.place;
  return [
    "@prefix prof: <http://www.w3.org/ns/dx/prof/> .",
    "@prefix dcterms: <http://purl.org/dc/terms/> .",
    "@prefix geo: <http://www.opengis.net/ont/geosparql#> .",
    "",
    // The same terms `profileTurtle` writes a crop profile's heading with.
    `<${WXP}${profile.id}> a prof:Profile ;`,
    `    dcterms:title ${literal(profile.title)}@en ;`,
    `    prof:isProfileOf <${WX}> ;`,
    `    dcterms:spatial [ a dcterms:Location ; geo:asWKT "POINT(${longitude} ${latitude})"^^geo:wktLiteral ] .`,
    "",
  ].join("\n");
}
