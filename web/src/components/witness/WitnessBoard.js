import { useCallback, useEffect, useMemo, useState } from "react";
import { readGraphs, allStatements } from "@/lib/witness/adapters/index.js";
import { clearShelf, dropFromShelf, readShelf } from "@/lib/witness/handoff.js";
import { validate } from "@/lib/witness/validate.js";

/**
 * Hold a claim against the reports several extensions already wrote.
 *
 * # ⭐ Nothing here runs an engine
 *
 * The participant drops the files kage, tsuchi, the track engine, the weather tools and the
 * finance tools wrote — or pastes them — and states a claim. The board reads the files into
 * statements (`lib/witness/adapters/`) and compares bands (`lib/witness/validate.js`). Every number
 * on the page is one an extension wrote; the board's only contribution is *inside*, *disjoint*
 * or *neither*, and which statements share a sensor.
 *
 * # ⚠️ Nothing leaves the tab
 *
 * Same stance as `lib/gdc/engine.js`: the files are read with `File.text()` in this tab, and no
 * route under `pages/api` sees them. A report of a video of someone's holding carries where that
 * holding is; a track carries where a consignment went. None of it is the exchange's to keep.
 *
 * # Reports handed over from another page
 *
 * Tracks, Crop weather and Finance → Places can hand their own report over
 * (`lib/witness/handoff.js`). It waits in this tab's `sessionStorage`, is read here once the
 * page has mounted, and is listed with the page it came from and a control that forgets it. A
 * handed-over file is read by the same adapters as a dropped one and counts for no more.
 *
 * # ⚠️ The window is UTC, said on the form
 *
 * `datetime-local` has no zone. Reading it as the browser's zone would make the same claim mean
 * different instants for two people looking at one screen, so it is read as UTC and labelled so.
 */

const STATUS_STYLE = {
  witnessed: "border-[#2fa866]/60 text-[#2fa866]",
  corroborated: "border-[#2fa866]/40 text-[#6cc497]",
  "single-sourced": "border-border text-light/80",
  contested: "border-[#c9952a]/60 text-[#c9952a]",
  contradicted: "border-[#d5564c]/60 text-[#d5564c]",
  unsupported: "border-border text-muted",
  "nothing claimed": "border-border text-muted",
};

const STANCE_STYLE = {
  supports: "text-[#2fa866]",
  contradicts: "text-[#d5564c]",
  silent: "text-muted",
  stated: "text-muted/60 italic",
  contested: "text-[#c9952a]",
};

const PHENOMENA = ["precipitation", "rain", "drizzle", "snow", "hail", "thunderstorm", "fog", "sunshine"];

/**
 * Quantities a claim can name, in the K1 slot and unit the weather tools write, with the unit a
 * person types. ⚠️ The conversion is the only arithmetic on the page, and it is exact (an
 * offset or a power of ten), so a band typed in °C is the same band in K.
 */
const QUANTITIES = {
  temperature: { label: "air temperature", unit: "K", shown: "°C", to: (x) => x + 273.15 },
  dew_point: { label: "dew point", unit: "K", shown: "°C", to: (x) => x + 273.15 },
  wet_bulb_temperature: { label: "wet-bulb temperature", unit: "K", shown: "°C", to: (x) => x + 273.15 },
  apparent_temperature: { label: "apparent temperature", unit: "K", shown: "°C", to: (x) => x + 273.15 },
  relative_humidity: { label: "relative humidity", unit: "1", shown: "%", to: (x) => x / 100 },
  pressure: { label: "air pressure", unit: "Pa", shown: "hPa", to: (x) => x * 100 },
  wind_speed: { label: "wind speed", unit: "m/s", shown: "m/s", to: (x) => x },
  precipitation: { label: "precipitation", unit: "mm", shown: "mm", to: (x) => x },
};

const num = (s) => (s === "" || s == null ? NaN : Number(s));
const utc = (s) => (s ? `${s.length === 16 ? `${s}:00` : s}Z` : null);

function iso(t) {
  return Number.isFinite(t) ? new Date(t * 1000).toISOString().replace(".000Z", "Z") : "—";
}

/** A statement's band in words, per facet. */
export function bandText(s) {
  const b = s.band;
  if (!b) return "—";
  switch (s.facet) {
    case "place":
      return b.kind === "abs-latitude"
        ? `|lat| ${b.lo.toFixed(2)}–${b.hi.toFixed(2)}°`
        : `${b.latitude.toFixed(5)}, ${b.longitude.toFixed(5)} ±${Math.round(b.radius_m)} m`;
    case "time":
      return `${b.excludes ? "not in " : ""}${iso(b.start)}${b.end !== b.start ? ` – ${iso(b.end)}` : ""}`;
    case "phenomenon":
      return `${b.phenomenon} ${b.occurred ? "yes" : "no"} · ${Math.round(b.disc.radius_m)} m · ${iso(b.window.start)} – ${iso(b.window.end)}`;
    case "area":
      return `${b.area} (${b.status})`;
    case "quantity":
      return `[${b.lo}, ${b.hi}] ${b.unit}`;
    default:
      return `[${b.lo}, ${b.hi}]`;
  }
}

function Section({ title, children }) {
  return (
    <section>
      <h2 className="mb-3 text-[11px] uppercase tracking-widest text-muted/70">{title}</h2>
      {children}
    </section>
  );
}

function Fold({ title, children }) {
  return (
    <details className="group rounded-xl border border-border/70">
      <summary className="cursor-pointer px-4 py-3 text-[11px] uppercase tracking-widest text-muted/70">{title}</summary>
      <div className="border-t border-border/60 p-4">{children}</div>
    </details>
  );
}

function Field({ label, children, hint }) {
  return (
    <label className="block text-[12px] text-muted">
      <span className="mb-1 block">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-muted/60">{hint}</span>}
    </label>
  );
}

const input =
  "w-full rounded-lg border border-border bg-dark px-3 py-1.5 text-sm text-light placeholder:text-muted/40 focus:border-primary/60 focus:outline-none";

/** The page a graph's files were handed over from, or `null` when they were dropped or pasted. */
function handedFrom(graphName, files) {
  const parts = graphName.split(" + ");
  return files.find((f) => f.from && parts.includes(f.name))?.from ?? null;
}

export default function WitnessBoard() {
  const [files, setFiles] = useState([]);
  const [pasteName, setPasteName] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [form, setForm] = useState({
    lat: "",
    lon: "",
    radius: "500",
    start: "",
    end: "",
    recording: false,
    phenomenon: "",
    occurred: "yes",
    quantity: "",
    qlo: "",
    qhi: "",
    grid: "",
    area: "",
    plo: "",
    phi: "",
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const addFiles = useCallback(async (list) => {
    const read = await Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() })));
    setFiles((old) => [...old.filter((o) => !read.some((r) => r.name === o.name)), ...read]);
  }, []);

  // ⭐ What other pages handed over, read after mount: `sessionStorage` does not exist during
  // the server render, and reading it in the initial state would make the first client render
  // differ from the server's. A file dropped here under the same name is the newer one and
  // stays.
  const [unreadable, setUnreadable] = useState(0);
  useEffect(() => {
    const shelf = readShelf(window.sessionStorage);
    setUnreadable(shelf.dropped);
    if (shelf.files.length === 0) return;
    setFiles((old) => [...shelf.files.filter((h) => !old.some((o) => o.name === h.name)), ...old]);
  }, []);

  const handed = files.filter((f) => f.from);
  const removeFiles = useCallback((names) => {
    dropFromShelf(window.sessionStorage, names);
    setFiles((old) => old.filter((o) => !names.includes(o.name)));
  }, []);
  const forgetHanded = useCallback(() => {
    clearShelf(window.sessionStorage);
    setUnreadable(0);
    setFiles((old) => old.filter((o) => !o.from));
  }, []);

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      addFiles(e.dataTransfer.files);
    },
    [addFiles]
  );

  const graphs = useMemo(() => readGraphs(files), [files]);
  const statements = useMemo(() => allStatements(graphs), [graphs]);

  const claim = useMemo(() => {
    const c = {};
    const lat = num(form.lat);
    const lon = num(form.lon);
    const radius = num(form.radius);
    if ([lat, lon, radius].every(Number.isFinite)) c.place = { latitude: lat, longitude: lon, radius_m: radius };
    if (form.start && form.end) c.window = { start: utc(form.start), end: utc(form.end) };
    if (form.phenomenon) c.phenomenon = { name: form.phenomenon, occurred: form.occurred === "yes" };
    const q = QUANTITIES[form.quantity];
    if (q) c.quantity = { subject: form.quantity, lo: q.to(num(form.qlo)), hi: q.to(num(form.qhi)), unit: q.unit };
    if (Number.isFinite(num(form.grid))) c.grid_hz = num(form.grid);
    if (form.area.trim()) c.area = form.area.trim();
    if (Number.isFinite(num(form.plo)) && Number.isFinite(num(form.phi))) c.playback = { lo: num(form.plo), hi: num(form.phi) };
    c.recording = form.recording;
    return c;
  }, [form]);

  const result = useMemo(() => validate(claim, statements), [claim, statements]);

  return (
    <div className="space-y-10">
      <Section title="The graphs">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
          className="rounded-xl border border-dashed border-border bg-surface/30 px-5 py-6 text-center"
        >
          <p className="text-sm text-light/90">Drop the reports other extensions wrote</p>
          <p className="mt-1 text-[12px] text-muted/70">
            kage and tsuchi JSON, a track container or geocoding submission, a crop-weather report, or a K1 request with
            its answer. Read in this tab; nothing is uploaded.
          </p>
          <input
            type="file"
            multiple
            accept=".json,application/json"
            onChange={(e) => addFiles(e.target.files)}
            className="block w-full max-w-full mt-3 text-[12px] text-muted file:mr-3 file:rounded-lg file:border file:border-border file:bg-dark file:px-3 file:py-1 file:text-light"
          />
        </div>

        {(handed.length > 0 || unreadable > 0) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface/30 px-4 py-2.5">
            <p className="text-[12px] leading-relaxed text-muted">
              {handed.length > 0 && (
                <>
                  Handed over in this tab: {handed.length} file{handed.length === 1 ? "" : "s"} from{" "}
                  {[...new Set(handed.map((f) => f.from))].join(", ")}. Kept in this tab only, until it closes or you
                  forget them.
                </>
              )}
              {unreadable > 0 && (
                <span className="text-[#c9952a]">
                  {" "}
                  {unreadable} thing{unreadable === 1 ? "" : "s"} left for this page could not be read as a report and{" "}
                  {unreadable === 1 ? "is" : "are"} not shown.
                </span>
              )}
            </p>
            <button
              type="button"
              onClick={forgetHanded}
              className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-[12px] text-light transition-colors hover:bg-surfaceHover"
            >
              Forget them
            </button>
          </div>
        )}

        <Fold title="Or paste one">
          <div className="space-y-2">
            <input className={input} placeholder="name, e.g. clip.kage.json" value={pasteName} onChange={(e) => setPasteName(e.target.value)} />
            <textarea
              className={`${input} h-32 font-mono text-[12px]`}
              placeholder="{ … }"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
            <button
              type="button"
              disabled={!pasteText.trim()}
              onClick={() => {
                const name = pasteName.trim() || `pasted-${files.length + 1}.json`;
                setFiles((old) => [...old.filter((o) => o.name !== name), { name, text: pasteText }]);
                setPasteText("");
                setPasteName("");
              }}
              className="rounded-lg border border-border px-3 py-1.5 text-[12px] text-light transition-colors hover:bg-surfaceHover disabled:opacity-40"
            >
              Add
            </button>
          </div>
        </Fold>

        {graphs.length > 0 && (
          <ul className="mt-4 divide-y divide-border/60 rounded-xl border border-border bg-surface/30">
            {graphs.map((g) => (
              <li key={g.name} className="px-4 py-3 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-light/90">
                    {g.name}
                    {handedFrom(g.name, files) && (
                      <span className="ml-2 text-[11px] text-muted/60">handed over from {handedFrom(g.name, files)}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-[12px] text-muted/70">
                    {g.error ? "not read" : `${g.kind} · ${g.holder?.engine ?? ""} · ${g.statements.length} statement(s)`}
                  </span>
                </div>
                {g.error && <p className="mt-1 text-[12px] text-[#d5564c]/90">{g.error}</p>}
                {g.notes?.length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-[11px] text-muted/60">{g.notes.length} note(s): read, and bearing on no claim facet</summary>
                    <ul className="mt-1 space-y-0.5 text-[11px] text-muted/70">
                      {g.notes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </details>
                )}
                <button
                  type="button"
                  onClick={() => removeFiles(g.name.split(" + "))}
                  className="mt-1 text-[11px] text-muted/60 hover:text-light"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="The claim">
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-border bg-surface/30 p-5 md:grid-cols-3">
          <Field label="Latitude">
            <input className={input} value={form.lat} onChange={set("lat")} placeholder="-25.0197" inputMode="decimal" />
          </Field>
          <Field label="Longitude">
            <input className={input} value={form.lon} onChange={set("lon")} placeholder="31.4969" inputMode="decimal" />
          </Field>
          <Field label="Radius (m)">
            <input className={input} value={form.radius} onChange={set("radius")} inputMode="decimal" />
          </Field>
          <Field label="From (UTC)">
            <input type="datetime-local" className={input} value={form.start} onChange={set("start")} />
          </Field>
          <Field label="To (UTC)">
            <input type="datetime-local" className={input} value={form.end} onChange={set("end")} />
          </Field>
          <label className="flex items-end gap-2 pb-2 text-[12px] text-muted">
            <input type="checkbox" checked={form.recording} onChange={set("recording")} />
            a recording was made there, then
          </label>

          <Field label="Phenomenon">
            <select className={input} value={form.phenomenon} onChange={set("phenomenon")}>
              <option value="">—</option>
              {PHENOMENA.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
          <Field label="It">
            <select className={input} value={form.occurred} onChange={set("occurred")} disabled={!form.phenomenon}>
              <option value="yes">occurred</option>
              <option value="no">did not occur</option>
            </select>
          </Field>
          <div />

          <Field label="Quantity, throughout the window">
            <select className={input} value={form.quantity} onChange={set("quantity")}>
              <option value="">—</option>
              {Object.entries(QUANTITIES).map(([k, q]) => (
                <option key={k} value={k}>
                  {q.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label={`At least${QUANTITIES[form.quantity] ? ` (${QUANTITIES[form.quantity].shown})` : ""}`}>
            <input className={input} value={form.qlo} onChange={set("qlo")} disabled={!form.quantity} inputMode="decimal" />
          </Field>
          <Field label={`At most${QUANTITIES[form.quantity] ? ` (${QUANTITIES[form.quantity].shown})` : ""}`}>
            <input className={input} value={form.qhi} onChange={set("qhi")} disabled={!form.quantity} inputMode="decimal" />
          </Field>

          <Field label="Mains grid (Hz)" hint="your area's, e.g. 50 in South Africa">
            <select className={input} value={form.grid} onChange={set("grid")}>
              <option value="">—</option>
              <option value="50">50</option>
              <option value="60">60</option>
            </select>
          </Field>
          <Field label="Region" hint="a name, or a levy table's region IRI">
            <input className={input} value={form.area} onChange={set("area")} />
          </Field>
          <Field label="Plays at (× real time)" hint="from – to, e.g. 0.95 – 1.05">
            <div className="flex gap-2">
              <input className={input} value={form.plo} onChange={set("plo")} inputMode="decimal" />
              <input className={input} value={form.phi} onChange={set("phi")} inputMode="decimal" />
            </div>
          </Field>
        </div>
      </Section>

      <Section title="What the graphs say">
        <Verdict result={result} />
      </Section>
    </div>
  );
}

export function Verdict({ result }) {
  if (!result.facets.length) {
    return <p className="text-sm text-muted">State a place, a window, a phenomenon, a quantity, a grid, a region or a playback rate.</p>;
  }
  return (
    <div className="space-y-6">
      <div className={`inline-block rounded-lg border px-3 py-1.5 text-sm ${STATUS_STYLE[result.status]}`}>The claim is {result.status}</div>
      <p className="text-[12px] leading-relaxed text-muted/70">
        Witnessed takes three independent sources and no contradiction. Statements that share a sensor or a part of a
        recording chain count once. A band straddling the claim&apos;s edge is silent, not half a vote.
      </p>
      {result.facets.map((f) => (
        <div key={f.facet} className="rounded-xl border border-border bg-surface/30">
          <div className="flex items-baseline justify-between gap-4 border-b border-border/60 px-4 py-3">
            <span className="text-sm text-light/90">
              {f.facet} <span className="text-muted/70">— {f.label}</span>
            </span>
            <span className={`rounded-md border px-2 py-0.5 text-[12px] ${STATUS_STYLE[f.status]}`}>{f.status}</span>
          </div>
          <p className="px-4 pt-2 text-[11px] text-muted/70">{f.summary}</p>

          {f.sources.length > 0 && (
            <ul className="space-y-1 px-4 pt-3 text-[12px]">
              {f.sources.map((s) => (
                <li key={s.id} className="flex flex-wrap items-baseline gap-x-3">
                  <span className="text-light/80">{s.id}</span>
                  <span className={STANCE_STYLE[s.stance === "contested" ? "contested" : s.stance]}>{s.stance}</span>
                  <span className="text-muted/70">{s.holders.join(", ")}</span>
                  <span className="truncate font-mono text-[11px] text-muted/50" title={s.sensors.join("\n")}>
                    {s.members.length} statement(s) · {s.sensors.length} sensor(s)
                  </span>
                </li>
              ))}
            </ul>
          )}

          {f.rows.length > 0 ? (
            <div className="overflow-x-auto px-4 pb-4 pt-3">
              <table className="w-full text-left text-[12px]">
                <thead className="text-[11px] uppercase tracking-wider text-muted/60">
                  <tr>
                    <th className="py-1 pr-3 font-normal">Graph</th>
                    <th className="py-1 pr-3 font-normal">About</th>
                    <th className="py-1 pr-3 font-normal">Band</th>
                    <th className="py-1 pr-3 font-normal">Stance</th>
                    <th className="py-1 font-normal">Why</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40">
                  {f.rows.map(({ statement: s, stance, reason }) => (
                    <tr key={s.id} className="align-top">
                      <td className="py-1.5 pr-3 text-muted/80">
                        {s.holder.extension}
                        <span className="block text-[11px] text-muted/50">{s.graph}</span>
                      </td>
                      <td className="py-1.5 pr-3 text-light/80">{s.subject}</td>
                      <td className="py-1.5 pr-3 font-mono text-[11px] text-light/70">{bandText(s)}</td>
                      <td className={`py-1.5 pr-3 ${STANCE_STYLE[stance]}`}>{stance}</td>
                      <td className="py-1.5 text-muted/80">
                        {reason}
                        {s.text && <span className="block text-[11px] text-muted/50">{s.text}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-4 pb-4 pt-3 text-[12px] text-muted/70">No graph read so far says anything about this.</p>
          )}
        </div>
      ))}
    </div>
  );
}
