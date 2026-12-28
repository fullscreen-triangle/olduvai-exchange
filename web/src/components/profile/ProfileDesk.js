import { useState } from "react";

import { Refusal } from "@/components/ext/parts";
import { Coordinates, Download, LoadProfile, Status } from "@/components/weather/CropWeather";
import ProfileEditor from "@/components/weather/ProfileEditor";
import { geocode } from "@/lib/api/geocode";
import { profileScene } from "@/lib/dendra/scene";
import { CROPS, buildProfile, checkProfile, parseRequest, profileTurtle } from "@/lib/gdw/profile";
import { hasRequirements, placeProfile, usable } from "@/lib/profile/store";
import { EXAMPLE_PLACE, EXAMPLE_TITLE } from "@/lib/reason/example";
import useProfiles from "@/lib/profile/useProfiles";

import { placeTurtle } from "@/components/ext/ProfileRdf";

/** The crop choice that makes a profile of a place alone. */
const PLACE_ONLY = "none";

/**
 * Where profiles are written, kept, chosen and removed.
 *
 * # ⭐ What moved here
 *
 * Writing a profile was the first two steps of the Crop weather page: a sentence read for a
 * crop and a place, the place looked up, the template edited. The profile then lasted as long
 * as that page stayed open. Now it is kept (`lib/profile/store.js`), and it is what every item
 * is reported for, so writing it has a page of its own and the items read it from the book.
 *
 * # ⚠️ A place is chosen, never taken
 *
 * A name is sent to the geocoder and the candidates are listed for the participant to choose
 * from. The first is not taken silently: "Maun" and "Botswana" each have more than one answer,
 * and a profile written for the wrong one would be reported for, confidently, on every page.
 *
 * ⚠️ A geocoded town or country is one point, not a field. The page says so beside the
 * coordinates and takes the field's own.
 */
export default function ProfileDesk() {
  const { ready, profiles, selected, select, add, replace, remove, dropped } = useProfiles();
  const [request, setRequest] = useState("Weather for maize production near Gaborone");
  const [crop, setCrop] = useState("maize");
  const [candidates, setCandidates] = useState(null);
  const [status, setStatus] = useState(null);

  const find = async (e) => {
    e?.preventDefault();
    const parsed = parseRequest(request);
    setCandidates(null);
    if (parsed.crop && crop !== PLACE_ONLY) setCrop(parsed.crop);
    // A sentence with no "in …" or "near …" is taken whole as the place's name.
    const name = parsed.place ?? request.trim();
    if (!name) {
      setStatus({ kind: "info", text: "Name a place — “… in Botswana”, “… near Maun” — or enter coordinates below." });
      setCandidates([]);
      return;
    }
    setStatus({ kind: "info", text: `Looking up “${name}”…` });
    const r = await geocode(name);
    if (!r.ok) return setStatus({ kind: "error", text: `The place could not be looked up: ${r.reason}.` });
    setCandidates(r.results);
    setStatus(
      r.results.length
        ? { kind: "info", text: `Which ${name}?` }
        : { kind: "error", text: `Nothing called “${name}” was found. Enter coordinates instead.` }
    );
  };

  const make = (place) => {
    try {
      const p = crop === PLACE_ONLY ? placeProfile({ place }) : buildProfile({ crop, place, now: new Date().toISOString() });
      add(p);
      setCandidates(null);
      setStatus({ kind: "ok", text: `“${p.title}” is kept and selected. Every item is now reported for it.` });
    } catch (err) {
      setStatus({ kind: "error", text: err.message });
    }
  };

  // The example terrain (`lib/reason/example.js`): a place only, whatever the crop select says.
  const example = () => {
    try {
      const p = placeProfile({ place: { ...EXAMPLE_PLACE }, title: EXAMPLE_TITLE });
      add(p);
      setCandidates(null);
      setStatus({ kind: "ok", text: `“${p.title}” is kept and selected. Its record of vegetation, fire and rain goes back to 2000; see Reasons.` });
    } catch (err) {
      setStatus({ kind: "error", text: err.message });
    }
  };

  const open = (p) => {
    if (!usable(p)) return setStatus({ kind: "error", text: "That file is not a profile these pages read: it needs an id, a place and the profile version." });
    add(p);
    setStatus({ kind: "ok", text: `“${p.title}” was opened, kept and selected.` });
  };

  if (!ready) return <p className="x-muted">Reading the profiles kept in this browser…</p>;

  const problems = selected && hasRequirements(selected) ? checkProfile(selected) : [];

  return (
    <>
      <section className="x-panel">
        <h2 className="x-h2">New profile</h2>
        <form onSubmit={find} className="x-actions">
          <input
            className="x-in"
            style={{ flex: "1 1 18rem" }}
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            placeholder="Weather for wheat production in Botswana"
            aria-label="What you grow and where, or the name of a place"
          />
          <select className="x-in" value={crop} onChange={(e) => setCrop(e.target.value)} aria-label="Crop template">
            {Object.entries(CROPS).map(([k, c]) => (
              <option key={k} value={k}>
                {c.label}
              </option>
            ))}
            <option value={PLACE_ONLY}>No crop: a place only</option>
          </select>
          <button type="submit" className="x-btn x-primary">
            Find the place
          </button>
          <LoadProfile onLoad={open} />
          <button type="button" className="x-btn" onClick={example} title="A place in Africa with a long open record: vegetation, fire and rain since 2000">
            Add the example: Skukuza
          </button>
        </form>
        <p className="x-muted x-small">
          A crop gives the profile that crop&apos;s template of stages and requirements, which you then set to your
          own. A place only is for a depot, a market or a route end: its ground, sky, roads and conditions are
          reported, and nothing is required of its weather. The place name goes to Open-Meteo&apos;s geocoder; the
          profile stays in this browser.
        </p>

        {candidates && (
          <div className="x-scroll" style={{ marginTop: "0.6rem" }}>
            <table className="x-table">
              <tbody>
                {candidates.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.name}
                      <span className="x-muted"> · {[c.region, c.country].filter(Boolean).join(", ")}</span>
                    </td>
                    <td className="x-num">
                      {c.latitude.toFixed(3)}, {c.longitude.toFixed(3)}
                    </td>
                    <td>
                      <button type="button" className="x-btn" onClick={() => make({ ...c, source: "geocoded" })}>
                        Use this place
                      </button>
                    </td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={3}>
                    <Coordinates onUse={make} />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {status && <Status {...status} />}
      </section>

      <section className="x-panel">
        <h2 className="x-h2">Kept in this browser ({profiles.length})</h2>
        {dropped > 0 && (
          <p className="x-small" style={{ color: "var(--warn)" }}>
            {dropped} stored {dropped === 1 ? "entry was" : "entries were"} not a readable profile and {dropped === 1 ? "is" : "are"} not listed.
          </p>
        )}
        {profiles.length === 0 ? (
          <Refusal label="absent" blocker="profile" needs="a first profile, from the form above. Until there is one, the items of the list have no place to report for." />
        ) : (
          <div className="x-scroll">
            <table className="x-table">
              <thead>
                <tr>
                  <th>Profile</th>
                  <th>Place</th>
                  <th>Crop</th>
                  <th className="x-num">Requirements</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {profiles.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.title}
                      {p.id === selected?.id && <span className="x-tag x-accent" style={{ marginLeft: "0.4rem" }}>reported for</span>}
                      <div className="x-muted x-small x-mono">{p.id}</div>
                    </td>
                    <td className="x-num">
                      {p.place.latitude.toFixed(4)}, {p.place.longitude.toFixed(4)}
                      <div className="x-muted x-small">{p.place.source}</div>
                    </td>
                    <td>{p.crop?.label ?? "—"}</td>
                    <td className="x-num">{p.requirements?.length ?? 0}</td>
                    <td>
                      <div className="x-actions" style={{ margin: 0 }}>
                        <button type="button" className={`x-btn ${p.id === selected?.id ? "on" : ""}`} onClick={() => select(p.id)}>
                          {p.id === selected?.id ? "Selected" : "Report for this"}
                        </button>
                        <button
                          type="button"
                          className="x-btn"
                          onClick={() => {
                            if (window.confirm(`Remove “${p.title}” from this browser? Download it first if you want to keep it.`)) remove(p.id);
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <section className="x-panel">
          <h2 className="x-h2">{selected.title}</h2>
          <p className="x-muted x-small">
            ⚠️ A geocoded town or country is one point, not your field: set your field&apos;s coordinates for
            reports about it.{" "}
            {hasRequirements(selected) && "Thresholds and stage lengths are template defaults, not cited values: set your own."}
          </p>
          <PlaceEditor profile={selected} onChange={(p) => replace(selected.id, p)} />
          {hasRequirements(selected) ? (
            <div style={{ marginTop: "1rem" }}>
              <ProfileEditor profile={selected} onChange={(p) => replace(selected.id, p)} />
            </div>
          ) : (
            <p className="x-muted" style={{ marginTop: "0.8rem" }}>
              This profile is a place only. It requires nothing of the weather, so it has no stages or thresholds to
              set.
            </p>
          )}
          {problems.length > 0 && (
            <ul className="x-errors">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className="x-actions" style={{ marginTop: "1rem" }}>
            <Download name={`${selected.id}.profile.json`} type="application/json" text={() => JSON.stringify(selected, null, 2)} />
            <Download name={`${selected.id}.profile.ttl`} type="text/turtle" text={() => safe(() => (hasRequirements(selected) ? profileTurtle(selected) : placeTurtle(selected)))} />
            <Download name={`${selected.id}.dra`} type="text/plain" text={() => safe(() => profileScene(selected))} />
          </div>
        </section>
      )}
    </>
  );
}

function safe(fn) {
  try {
    return fn();
  } catch (e) {
    return `# ${e.message}`;
  }
}

/**
 * The profile's title and point.
 *
 * ⚠️ A coordinate is applied only when it is a place on the Earth. A half-typed number is kept
 * in the box and not written to the profile: a profile at latitude `-2` because someone was on
 * their way to `-24.65` would be fetched for, on every page, between two keystrokes.
 */
function PlaceEditor({ profile, onChange }) {
  const [lat, setLat] = useState(String(profile.place.latitude));
  const [lon, setLon] = useState(String(profile.place.longitude));
  const [id, setId] = useState(profile.id);
  if (id !== profile.id) {
    setId(profile.id);
    setLat(String(profile.place.latitude));
    setLon(String(profile.place.longitude));
  }
  const ok = lat.trim() !== "" && lon.trim() !== "" && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon)) && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180;
  const changed = ok && (Number(lat) !== profile.place.latitude || Number(lon) !== profile.place.longitude);
  return (
    <div className="x-actions">
      {!hasRequirements(profile) && (
        <label className="x-toggle">
          title
          <input className="x-in" value={profile.title} onChange={(e) => onChange({ ...profile, title: e.target.value })} />
        </label>
      )}
      <label className="x-toggle">
        latitude
        <input className="x-in" style={{ width: "8.5rem" }} inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} />
      </label>
      <label className="x-toggle">
        longitude
        <input className="x-in" style={{ width: "8.5rem" }} inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} />
      </label>
      <button
        type="button"
        className="x-btn"
        disabled={!changed}
        onClick={() => onChange({ ...profile, place: { ...profile.place, latitude: Number(lat), longitude: Number(lon), source: "entered" } })}
      >
        Set the place
      </button>
      {!ok && <span className="x-small" style={{ color: "var(--warn)" }}>not a latitude and a longitude</span>}
    </div>
  );
}
