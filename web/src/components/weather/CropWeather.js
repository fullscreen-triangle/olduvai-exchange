import { useEffect, useMemo, useState } from "react";

import { geocode } from "@/lib/api/geocode";
import { load, ENGINE_BUILD } from "@/lib/gdw/engine";
import { CROPS, parseRequest, buildProfile, checkProfile, profileTurtle } from "@/lib/gdw/profile";
import { MODELS, fetchEnsemble, ensembleUrl } from "@/lib/gdw/forecast";
import { buildReport } from "@/lib/gdw/report";
import { profileScene } from "@/lib/dendra/scene";
import { distanceM } from "@/lib/silk/geodesy";

import ProfileEditor, { INPUT, BUTTON } from "./ProfileEditor";
import ReportSummary from "./ReportSummary";
import useToWitness from "@/components/witness/useToWitness";
import ProjectionColumns from "./ProjectionColumns";

/**
 * Crop weather: from a sentence to a profile, from a profile and a forecast to a report.
 *
 * # The three steps, and what each one sends where
 *
 *   1. **A sentence** — *"weather for wheat production in Botswana"* — is read for a crop and a place
 *      (`parseRequest`). The place name is sent to Open-Meteo's geocoder and the candidates come back
 *      for the grower to choose from: the first is never taken silently (`lib/api/geocode.js` says
 *      why).
 *   2. **The profile** is built from the crop's template and is editable here. Nothing is sent.
 *   3. **The report**: the place's coordinates go to Open-Meteo's ensemble API; the bands come back;
 *      the weather engine runs in this tab; the report is built in this tab.
 *
 * ⭐ So the exchange's own server sees none of it — not the place, not the crop, not the report.
 * Only the two Open-Meteo calls leave the browser, and each carries what it needs to answer.
 *
 * # ⚠️ A country is a point here
 *
 * "Botswana" geocodes to one coordinate. A report run on it is a report about that coordinate, which
 * may be desert where the farm is irrigated valley. The page says so beside the place, and offers
 * the coordinates for editing — the grower's own field is the right point, and only the grower has
 * it.
 */
export default function CropWeather({ profile: kept = null }) {
  const [request, setRequest] = useState("Weather for maize production near Gaborone");
  const [crop, setCrop] = useState("maize");
  const [candidates, setCandidates] = useState(null);
  const [place, setPlace] = useState(null);
  const [own, setProfile] = useState(null);
  // ⭐ A kept profile (`lib/profile/store.js`) is the one reported for, and it is written on
  // the Profiles page: steps 1 and 2 below are then not shown. Without one this is the
  // three-step page it was.
  const profile = kept ?? own;
  const [model, setModel] = useState("gfs_seamless");
  const [forecast, setForecast] = useState(null);
  const [report, setReport] = useState(null);
  const [engine, setEngine] = useState(null);
  const [status, setStatus] = useState(null); // {kind, text}

  // A different profile, or an edit to this one, makes the report on screen someone else's.
  const keptKey = kept ? JSON.stringify(kept) : null;
  useEffect(() => {
    setReport(null);
    setForecast(null);
    setStatus(null);
  }, [keptKey]);

  useEffect(() => {
    load()
      .then(setEngine)
      .catch((e) => setStatus({ kind: "error", text: `The weather engine did not load: ${e.message}` }));
  }, []);

  const read = async (e) => {
    e?.preventDefault();
    const parsed = parseRequest(request);
    setCandidates(null);
    setPlace(null);
    setProfile(null);
    setReport(null);
    if (parsed.crop) setCrop(parsed.crop);
    if (!parsed.place) {
      setStatus({ kind: "info", text: "Name a place — “… in Botswana”, “… near Maun” — or enter coordinates below." });
      setCandidates([]);
      return;
    }
    setStatus({ kind: "info", text: `Looking up “${parsed.place}”…` });
    const r = await geocode(parsed.place);
    if (!r.ok) return setStatus({ kind: "error", text: `The place could not be looked up: ${r.reason}.` });
    setCandidates(r.results);
    setStatus(
      r.results.length
        ? { kind: "info", text: `Which ${parsed.place}?${parsed.crop ? "" : " No crop was recognised in the sentence; choose one."}` }
        : { kind: "error", text: `Nothing called “${parsed.place}” was found. Enter coordinates instead.` }
    );
  };

  const choose = (p) => {
    setPlace(p);
    const next = buildProfile({ crop, place: p, now: new Date().toISOString() });
    setProfile(next);
    setReport(null);
    setForecast(null);
    setStatus(null);
  };

  const run = async () => {
    if (!engine || !profile) return;
    setStatus({ kind: "info", text: `Asking Open-Meteo for the ${MODELS[model].label} ensemble…` });
    setReport(null);
    const f = await fetchEnsemble({ latitude: profile.place.latitude, longitude: profile.place.longitude, model });
    if (!f.ok) return setStatus({ kind: "error", text: `No forecast: ${f.reason}.` });
    try {
      const started = performance.now();
      const r = buildReport(profile, f.forecast, engine, { now: new Date().toISOString() });
      const ms = Math.round(performance.now() - started);
      setForecast(f.forecast);
      setReport(r);
      setStatus({
        kind: "ok",
        text: `${r.statements.length} statements from ${r.window.hours} hours × ${profile.requirements.length} requirements; the engine answered ${r.runs.reduce((n, x) => n + x.request.records.length, 0)} records in ${ms} ms.`,
      });
    } catch (e) {
      setStatus({ kind: "error", text: `The report could not be built: ${e.message}` });
    }
  };

  const turtle = useMemo(() => (profile ? safe(() => profileTurtle(profile)) : ""), [profile]);
  const scene = useMemo(() => (profile ? safe(() => profileScene(profile)) : ""), [profile]);
  const problems = profile ? checkProfile(profile) : [];
  const gap =
    forecast && profile
      ? distanceM(profile.place, forecast.source)
      : null;

  return (
    <div className="space-y-10">
      {!kept && (
      <Section title="1 · Say what you grow, and where">
        <form onSubmit={read} className="flex flex-wrap gap-2">
          <input
            className={`${INPUT} w-full flex-1 sm:w-auto sm:min-w-[18rem]`}
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            placeholder="Weather for wheat production in Botswana"
          />
          <select className={INPUT} value={crop} onChange={(e) => setCrop(e.target.value)}>
            {Object.entries(CROPS).map(([k, c]) => (
              <option key={k} value={k}>
                {c.label}
              </option>
            ))}
          </select>
          <button type="submit" className={BUTTON}>
            Find the place
          </button>
        </form>
        <p className="mt-2 text-[12px] text-muted/70">
          Templates: {Object.values(CROPS).map((c) => c.label).join(", ")}. The place name goes to Open-Meteo&apos;s
          geocoder; nothing goes to this exchange.
        </p>

        {candidates && (
          <ul className="mt-3 divide-y divide-border/60 rounded-xl border border-border bg-surface/30">
            {candidates.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => choose({ ...c, source: "geocoded" })}
                  className={`flex w-full justify-between gap-4 px-4 py-2 text-left text-sm hover:bg-surfaceHover ${place?.id === c.id ? "bg-surfaceHover" : ""}`}
                >
                  <span className="text-light/90">
                    {c.name}
                    <span className="text-muted"> · {[c.region, c.country].filter(Boolean).join(", ")}</span>
                  </span>
                  <span className="text-[12px] tabular-nums text-muted">
                    {c.latitude.toFixed(3)}, {c.longitude.toFixed(3)}
                  </span>
                </button>
              </li>
            ))}
            <li className="px-4 py-2">
              <Coordinates onUse={(p) => choose(p)} />
            </li>
          </ul>
        )}
        {status && <Status {...status} />}
      </Section>
      )}

      {profile && !kept && (
        <Section title="2 · The profile">
          <p className="mb-4 text-[12px] leading-relaxed text-muted">
            {profile.place.name ?? "Entered point"} at {profile.place.latitude.toFixed(4)},{" "}
            {profile.place.longitude.toFixed(4)} ({profile.place.source}). ⚠️ A geocoded town or country is one
            point, not your field: enter your field&apos;s coordinates for a report about it. Thresholds and stage
            lengths are template defaults — set your own.
          </p>
          <ProfileEditor profile={profile} onChange={(p) => (setProfile(p), setReport(null))} />
          <div className="mt-4 flex flex-wrap gap-2">
            <Download name={`${profile.id}.profile.json`} type="application/json" text={() => JSON.stringify(profile, null, 2)} />
            <Download name={`${profile.id}.profile.ttl`} type="text/turtle" text={() => turtle} />
            <Download name={`${profile.id}.dra`} type="text/plain" text={() => scene} />
            <LoadProfile onLoad={(p) => (setProfile(p), setReport(null))} />
          </div>
        </Section>
      )}

      {profile && (
        <Section title={kept ? "The report" : "3 · The report"}>
          <div className="flex flex-wrap items-center gap-2">
            <select className={INPUT} value={model} onChange={(e) => setModel(e.target.value)}>
              {Object.entries(MODELS).map(([k, m]) => (
                <option key={k} value={k}>
                  {m.label} — {m.days} days
                </option>
              ))}
            </select>
            <button type="button" className={BUTTON} disabled={!engine || problems.length > 0} onClick={run}>
              Get the report
            </button>
            {!engine && <span className="text-[12px] text-muted">loading the engine…</span>}
          </div>
          <p className="mt-2 break-all text-[11px] text-muted/50">
            {ensembleUrl({ latitude: profile.place.latitude, longitude: profile.place.longitude, model })}
          </p>

          {kept && problems.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-[13px] text-warn">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {kept && status && <Status {...status} />}

          {report && (
            <div className="mt-6 space-y-8">
              <ReportSummary report={report} />
              <p className="text-[12px] leading-relaxed text-muted">
                The forecast is for the provider&apos;s grid point at {forecast.source.latitude.toFixed(3)},{" "}
                {forecast.source.longitude.toFixed(3)}
                {forecast.source.elevation_m !== null && <>, {Math.round(forecast.source.elevation_m)} m</>}
                {gap !== null && <> — {(gap / 1000).toFixed(1)} km from the profile&apos;s point</>}. It is what the
                provider asserts ({forecast.source.licence}); the ensemble&apos;s {forecast.source.members} members
                are one model run, so one source.
              </p>
              <ProjectionColumns report={report} forecast={forecast} engine={engine} scene={scene} turtle={turtle} />
              <div className="flex flex-wrap gap-2">
                <Download
                  name={`${profile.id}.report.json`}
                  type="application/json"
                  text={() => JSON.stringify(report, null, 2)}
                />
              </div>
              <ReportToWitness name={`${profile.id}.report.json`} report={report} />
            </div>
          )}
        </Section>
      )}

      <p className="text-[11px] leading-relaxed text-muted/40">
        Weather engine built from {ENGINE_BUILD.repository}@{ENGINE_BUILD.commit.slice(0, 7)}, {ENGINE_BUILD.path}.
        Forecast data: Open-Meteo, CC BY 4.0.
      </p>
    </div>
  );
}

function safe(fn) {
  try {
    return fn();
  } catch (e) {
    return `# ${e.message}`;
  }
}

export function Coordinates({ onUse }) {
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const ok = Number.isFinite(Number(lat)) && Number.isFinite(Number(lon)) && lat !== "" && lon !== "" &&
    Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180;
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
      <span>Or your field:</span>
      <input className={`${INPUT} w-28`} placeholder="latitude" value={lat} onChange={(e) => setLat(e.target.value)} />
      <input className={`${INPUT} w-28`} placeholder="longitude" value={lon} onChange={(e) => setLon(e.target.value)} />
      <button
        type="button"
        className={BUTTON}
        disabled={!ok}
        onClick={() => onUse({ name: "My field", latitude: Number(lat), longitude: Number(lon), source: "entered" })}
      >
        Use these
      </button>
    </div>
  );
}

export function LoadProfile({ onLoad }) {
  const [error, setError] = useState(null);
  return (
    <label className={`${BUTTON} cursor-pointer`}>
      Open a profile…
      <input
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            const p = JSON.parse(await f.text());
            const problems = checkProfile(p);
            if (problems.length && !p.requirements) throw new Error(problems.join("; "));
            setError(null);
            onLoad(p);
          } catch (err) {
            setError(err.message);
          }
        }}
      />
      {error && <span className="ml-2 text-[#d0604a]">{error}</span>}
    </label>
  );
}

/**
 * Hand the report to the Witness page, where a claim is checked against it beside whatever a
 * track, a recording or a place decision says.
 *
 * ⚠️ There the whole report is one source however many hours it covers: its statements all rest
 * on one model run, and the Witness page groups them by that run.
 */
function ReportToWitness({ name, report }) {
  const { send, note } = useToWitness("Crop weather");
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={BUTTON} onClick={() => send([{ name, json: report }])}>
        Check a claim against this report
      </button>
      <p className="text-[12px] leading-relaxed text-muted/60">
        {note ?? "Hands the report to the Witness page inside this tab. It counts there as one source: one model run."}
      </p>
    </div>
  );
}

export function Download({ name, type, text }) {
  return (
    <button
      type="button"
      className={BUTTON}
      onClick={() => {
        const url = URL.createObjectURL(new Blob([text()], { type }));
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}
    >
      {name}
    </button>
  );
}

function Section({ title, children }) {
  return (
    <section>
      <h2 className="mb-4 text-[11px] uppercase tracking-widest text-muted/70">{title}</h2>
      {children}
    </section>
  );
}

export function Status({ kind, text }) {
  const colour = kind === "error" ? "text-[#d0604a]" : kind === "ok" ? "text-[#6ea87a]" : "text-muted";
  return <p className={`mt-3 text-[13px] ${colour}`}>{text}</p>;
}
