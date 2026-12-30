import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { bbox, distance, encloses, formatArea, formatLength, fromGeoJSON, measure, region, relabel, toCollection } from "@/lib/regions/helicopter/index.js";
import { COLOURS, changed, load, nextLabel, save, undone } from "@/lib/regions/store";
import { PROFILE } from "@/lib/profile/store";
import ComparePanel from "./ComparePanel";
import ProjectPanel from "./ProjectPanel";
import RegionMap, { TOOLS } from "./RegionMap";

/**
 * The Regions desk: draw ground on a map, name it, and ask the records about it.
 *
 * Three tabs beside the map:
 * - **Regions**: every drawn region, and the selected one's name, note, tags, colour and
 *   measures. From here a region goes to the Changes and Growth pages, which then test only
 *   the blocks inside it.
 * - **Project**: the region's history of one quantity, taken apart into the year's cycle and
 *   put back together for the days ahead.
 * - **Compare**: one region against another, or against itself in another period; and one laid
 *   over the other on the map at the same size.
 */

/** The side of the window the change test reads, in metres, less a margin: a region wider than this cannot be tested. */
const WINDOW_M = 3800;

const SHAPE_WORDS = { point: "point", line: "line", polygon: "polygon", rectangle: "rectangle", circle: "circle" };

function fitsWindow(f) {
  if (!encloses(f)) return false;
  const [w, s, e, n] = bbox(f.geometry);
  return distance([w, s], [e, s]) <= WINDOW_M && distance([w, s], [w, n]) <= WINDOW_M && distance([w, n], [e, n]) <= WINDOW_M;
}

function sizeOf(f) {
  const m = measure(f);
  if (m.area_m2 != null) return formatArea(m.area_m2);
  if (m.length_m != null) return formatLength(m.length_m);
  return "point";
}

function Editor({ feature, onChange, onDelete, onZoom, onProject }) {
  const [label, setLabel] = useState(feature.properties.label);
  const [note, setNote] = useState(feature.properties.note);
  const [tags, setTags] = useState(feature.properties.tags.join(", "));
  const labelRef = useRef(null);
  useEffect(() => {
    setLabel(feature.properties.label);
    setNote(feature.properties.note);
    setTags(feature.properties.tags.join(", "));
  }, [feature.id, feature.properties.label, feature.properties.note, feature.properties.tags]);
  // A region just drawn is named first.
  useEffect(() => {
    if (Date.now() - Date.parse(feature.properties.created) < 1500) {
      labelRef.current?.focus();
      labelRef.current?.select();
    }
  }, [feature.id, feature.properties.created]);

  const m = measure(feature);
  const commit = (changes) => onChange(relabel(feature, changes));
  const fits = fitsWindow(feature);
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "0.8rem", marginBottom: "0.8rem", background: "rgb(var(--paper-rgb))" }}>
      <label style={{ display: "grid", gap: "0.2rem" }}>
        <span className="x-name">name</span>
        <input
          ref={labelRef}
          className="x-in"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => label.trim() && label !== feature.properties.label && commit({ label: label.trim() })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          aria-label="region name"
        />
      </label>
      <label style={{ display: "grid", gap: "0.2rem", marginTop: "0.5rem" }}>
        <span className="x-name">note</span>
        <textarea className="x-in" rows={2} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== feature.properties.note && commit({ note })} placeholder="what is here, who works it, what was seen" />
      </label>
      <label style={{ display: "grid", gap: "0.2rem", marginTop: "0.5rem" }}>
        <span className="x-name">tags, separated by commas</span>
        <input
          className="x-in"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          onBlur={() => {
            const next = [...new Set(tags.split(",").map((t) => t.trim()).filter(Boolean))];
            if (next.join() !== feature.properties.tags.join()) commit({ tags: next });
          }}
          placeholder="farm, maize, irrigated"
        />
      </label>
      <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.6rem", alignItems: "center" }} role="radiogroup" aria-label="colour">
        <span className="x-name" style={{ marginRight: "0.2rem" }}>colour</span>
        {COLOURS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={feature.properties.colour === c}
            aria-label={c}
            onClick={() => commit({ colour: c })}
            style={{ width: 22, height: 22, borderRadius: 11, background: c, border: feature.properties.colour === c ? "2px solid var(--ink)" : "2px solid transparent", outline: "1px solid #000", cursor: "pointer" }}
          />
        ))}
      </div>
      <table className="x-table" style={{ marginTop: "0.6rem" }}>
        <tbody>
          <tr>
            <th style={{ fontWeight: 400, color: "var(--muted)", textAlign: "left" }}>drawn as</th>
            <td>
              {SHAPE_WORDS[feature.properties.shape]}
              {feature.properties.shape === "circle" ? `, radius ${formatLength(feature.properties.radius_m)}` : ""}
            </td>
          </tr>
          {m.area_m2 != null && (
            <tr>
              <th style={{ fontWeight: 400, color: "var(--muted)", textAlign: "left" }}>area</th>
              <td>
                {formatArea(m.area_m2)} <span className="x-muted">({Math.round(m.area_m2).toLocaleString("en-GB")} m²)</span>
              </td>
            </tr>
          )}
          {m.perimeter_m != null && (
            <tr>
              <th style={{ fontWeight: 400, color: "var(--muted)", textAlign: "left" }}>boundary</th>
              <td>{formatLength(m.perimeter_m)}</td>
            </tr>
          )}
          {m.length_m != null && (
            <tr>
              <th style={{ fontWeight: 400, color: "var(--muted)", textAlign: "left" }}>length</th>
              <td>{formatLength(m.length_m)}</td>
            </tr>
          )}
          <tr>
            <th style={{ fontWeight: 400, color: "var(--muted)", textAlign: "left" }}>{feature.geometry.type === "Point" ? "at" : "centre"}</th>
            <td>
              {m.centroid[1].toFixed(5)}, {m.centroid[0].toFixed(5)}
            </td>
          </tr>
        </tbody>
      </table>
      <p className="x-muted" style={{ fontSize: "0.78rem", margin: "0.3rem 0 0" }}>Measured on the WGS 84 ellipsoid.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.7rem" }}>
        <button type="button" className="x-btn x-primary" onClick={onProject}>
          Project history onto it
        </button>
        <button type="button" className="x-btn" onClick={onZoom}>
          Zoom to it
        </button>
        <button type="button" className="x-btn" onClick={onDelete}>
          Delete
        </button>
      </div>
      <div style={{ marginTop: "0.6rem", fontSize: "0.88rem" }}>
        {fits ? (
          <span>
            Satellite captures inside it:{" "}
            <Link href={`/dashboard/change?region=${encodeURIComponent(feature.id)}`} style={{ color: "var(--accent)" }}>
              Changes
            </Link>{" "}
            ·{" "}
            <Link href={`/dashboard/growth?region=${encodeURIComponent(feature.id)}`} style={{ color: "var(--accent)" }}>
              Growth
            </Link>
          </span>
        ) : (
          <span className="x-muted">{encloses(feature) ? "Wider than the 3.8 km window the change test reads, so Changes and Growth cannot test inside it." : "A point or a line encloses no ground for Changes and Growth to test."}</span>
        )}
      </div>
    </div>
  );
}

export default function RegionDesk() {
  const place = PROFILE.place;
  const [state, setState] = useState({ features: [], history: [] });
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [tool, setTool] = useState("select");
  const [draft, setDraft] = useState(null);
  const [focus, setFocus] = useState(null);
  const [ghost, setGhost] = useState(null);
  const [tab, setTab] = useState("regions");
  const fileRef = useRef(null);

  const features = state.features;
  const selected = features.find((f) => f.id === selectedId) ?? null;

  useEffect(() => {
    const got = load();
    setState({ features: got.features, history: [] });
    if (got.skipped.length) setNotice(`Some kept regions could not be read: ${got.skipped.join("; ")}.`);
    setLoaded(true);
    if (got.features.length) setFocus({ bbox: unionBox(got.features), key: Date.now() });
  }, []);

  useEffect(() => {
    if (!loaded) return;
    if (!save(features)) setNotice("This browser did not let the page keep the regions; write them to a file before leaving.");
  }, [features, loaded]);

  const update = useCallback((next) => setState((s) => changed(s, next)), []);

  // The newest regions, for handlers made once.
  const featuresRef = useRef(features);
  featuresRef.current = features;

  const onCreate = useCallback((shape, coords) => {
    const now = featuresRef.current;
    const f = region({ shape, coords, label: nextLabel(now), colour: COLOURS[now.length % COLOURS.length] });
    setState((s) => changed(s, [...s.features, f]));
    setSelectedId(f.id);
    setTool("select");
    setTab("regions");
  }, []);
  const onReshape = useCallback((id, feature) => setState((s) => changed(s, s.features.map((f) => (f.id === id ? feature : f)))), []);
  const onSelect = useCallback((id) => setSelectedId(id), []);
  // A region laid over another is brought into view with the region it was laid on.
  const onGhost = useCallback((g) => {
    setGhost(g);
    if (g) setFocus({ bbox: bbox(g.geometry), key: Date.now() });
  }, []);

  const remove = useCallback(
    (id) => {
      setState((s) => changed(s, s.features.filter((f) => f.id !== id)));
      setSelectedId(null);
    },
    []
  );

  // Keys: a letter picks a tool, Delete removes the selected region, Ctrl+Z undoes.
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        setState((s) => undone(s));
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (draft && e.key !== "Escape") return;
      const hit = TOOLS.find((x) => x.hint.toLowerCase() === e.key.toLowerCase());
      if (hit) {
        setTool(hit.key);
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId && tool === "select") {
        e.preventDefault();
        remove(selectedId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft, selectedId, tool, remove]);

  const download = () => {
    const blob = new Blob([JSON.stringify(toCollection(features), null, 1)], { type: "application/geo+json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `regions-${new Date().toISOString().slice(0, 10)}.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const readFile = async (file) => {
    try {
      const got = fromGeoJSON(await file.text(), { colour: COLOURS[features.length % COLOURS.length] });
      const ids = new Set(features.map((f) => f.id));
      const fresh = got.features.map((f) => (ids.has(f.id) ? { ...f, id: `${f.id}-${Date.now().toString(36)}` } : f));
      update([...features, ...fresh]);
      setNotice(`${fresh.length} region${fresh.length === 1 ? "" : "s"} read from ${file.name}.${got.skipped.length ? ` Not read: ${got.skipped.join("; ")}.` : ""}`);
      if (fresh.length) setFocus({ bbox: unionBox(fresh), key: Date.now() });
    } catch (e) {
      setNotice(`${file.name} could not be read: ${e.message}`);
    }
  };

  const status = draft ?? (tool === "select" ? (features.length ? "Click a region to select it; drag its white handles to reshape it. Pick a tool to draw." : "Pick a tool and draw your ground: the boundary of a farm, a field, a dam, a road.") : TOOLS.find((x) => x.key === tool)?.label);

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", alignItems: "center", marginBottom: "0.5rem" }} role="toolbar" aria-label="Drawing tools">
        <span className="x-seg">
          {TOOLS.map((x) => (
            <button key={x.key} type="button" className={`x-btn ${tool === x.key ? "on" : ""}`} onClick={() => setTool(x.key)} title={`${x.label} (${x.hint})`} aria-pressed={tool === x.key}>
              {x.label}
            </button>
          ))}
        </span>
        <button type="button" className="x-btn" onClick={() => setState((s) => undone(s))} disabled={!state.history.length} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button type="button" className="x-btn" onClick={() => features.length && setFocus({ bbox: unionBox(features), key: Date.now() })} disabled={!features.length}>
          Show all
        </button>
        <button type="button" className="x-btn" onClick={() => fileRef.current?.click()}>
          Read a file
        </button>
        <button type="button" className="x-btn" onClick={download} disabled={!features.length}>
          Write a file
        </button>
        <input ref={fileRef} type="file" accept=".geojson,.json,application/geo+json,application/json" hidden onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0]).finally(() => (e.target.value = ""))} />
      </div>
      <p className="x-muted" style={{ margin: "0 0 0.5rem", minHeight: "1.3em", fontSize: "0.88rem" }} aria-live="polite">
        {status}
      </p>
      {notice && (
        <p style={{ margin: "0 0 0.5rem", fontSize: "0.88rem" }}>
          {notice}{" "}
          <button type="button" className="x-btn" onClick={() => setNotice(null)} style={{ padding: "0 0.4rem" }}>
            ok
          </button>
        </p>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 560px", minWidth: 0 }}>
          <RegionMap features={features} selectedId={selectedId} tool={tool} ghost={ghost} focus={focus} place={place} onCreate={onCreate} onSelect={onSelect} onReshape={onReshape} onDraft={setDraft} />
          <p className="x-muted" style={{ fontSize: "0.78rem", marginTop: "0.4rem" }}>
            The ring marks the profile&apos;s place, {PROFILE.title}. The imagery is Mapbox&apos;s satellite basemap, a mosaic of captures of different dates, for finding and drawing ground. Regions are kept in this browser only; write them to a file to keep them elsewhere.
          </p>
        </div>
        <div style={{ flex: "1 1 380px", minWidth: 0 }}>
          <div className="x-tabs" role="tablist" style={{ display: "flex", gap: "0.3rem", marginBottom: "0.7rem" }}>
            {[
              ["regions", `Regions (${features.length})`],
              ["project", "Project"],
              ["compare", "Compare"],
            ].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={`x-btn ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </div>

          {tab === "regions" && (
            <div>
              {selected && (
                <Editor
                  feature={selected}
                  onChange={(f) => update(features.map((x) => (x.id === f.id ? f : x)))}
                  onDelete={() => remove(selected.id)}
                  onZoom={() => setFocus({ bbox: bbox(selected.geometry), key: Date.now() })}
                  onProject={() => setTab("project")}
                />
              )}
              {!features.length && (
                <div className="x-muted" style={{ fontSize: "0.9rem" }}>
                  <p style={{ marginTop: 0 }}>Nothing is drawn yet.</p>
                  <ol style={{ paddingLeft: "1.2rem", margin: 0, display: "grid", gap: "0.3rem" }}>
                    <li>Pick Polygon (G) and click around the boundary of your ground; click the first vertex to close it.</li>
                    <li>Name it, and note what is there.</li>
                    <li>Project its weather or greenness history onto it, compare it with another region or with itself in another period, or test satellite captures inside it.</li>
                  </ol>
                </div>
              )}
              {features.length > 0 && (
                <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.25rem" }} aria-label="Regions">
                  {features.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(f.id);
                          setFocus({ bbox: bbox(f.geometry), key: Date.now() });
                        }}
                        aria-current={f.id === selectedId}
                        style={{
                          width: "100%",
                          display: "flex",
                          gap: "0.5rem",
                          alignItems: "center",
                          textAlign: "left",
                          padding: "0.4rem 0.5rem",
                          borderRadius: 6,
                          border: `1px solid ${f.id === selectedId ? "var(--ink)" : "var(--line)"}`,
                          background: f.id === selectedId ? "rgb(var(--raise-rgb))" : "transparent",
                          color: "var(--ink)",
                          cursor: "pointer",
                        }}
                      >
                        <span aria-hidden style={{ width: 12, height: 12, borderRadius: f.geometry.type === "Point" ? 6 : 3, background: f.properties.colour, flex: "none", outline: "1px solid #000" }} />
                        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.properties.label}</span>
                        {f.properties.tags.length > 0 && <span className="x-muted" style={{ fontSize: "0.78rem" }}>{f.properties.tags.slice(0, 2).join(", ")}</span>}
                        <span className="x-muted" style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>{sizeOf(f)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {tab === "project" && <ProjectPanel feature={selected} />}
          {tab === "compare" && <ComparePanel features={features} selectedId={selectedId} onGhost={onGhost} />}
        </div>
      </div>
    </div>
  );
}

function unionBox(features) {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const f of features) {
    const [a, b, c, d] = bbox(f.geometry);
    w = Math.min(w, a);
    s = Math.min(s, b);
    e = Math.max(e, c);
    n = Math.max(n, d);
  }
  return [w, s, e, n];
}
