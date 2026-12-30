import { useEffect, useRef, useState } from "react";

import { centroid, circleRing, closeRing, direct, distance, formatArea, formatLength, measure, rectangleRing, reshape } from "@/lib/regions/helicopter/index.js";

/**
 * A satellite map to draw regions on.
 *
 * # What can be done on it
 *
 * | Tool | How |
 * |---|---|
 * | Select | click a region to select it; drag its white handles to move a vertex, drag a half-way handle to add one, right-click a vertex to remove it; a circle has a centre and an edge handle |
 * | Point | click once |
 * | Line | click each vertex; double-click, press Enter or click the last vertex again to finish |
 * | Polygon | click each vertex; double-click, press Enter or click the first vertex to close it |
 * | Rectangle | click one corner, then the opposite corner |
 * | Circle | click the centre, then a point on the edge |
 *
 * While drawing, Backspace takes back the last vertex and Escape stops. What is being drawn is
 * measured as it is drawn (`onDraft`), on the ellipsoid, by the helicopter regions package.
 *
 * The map draws; it decides nothing about a region. It reports what was drawn (`onCreate`), what
 * was picked (`onSelect`) and what was reshaped (`onReshape`) to the page, which keeps the
 * regions.
 *
 * ⚠️ The imagery is Mapbox's satellite basemap: a mosaic of captures of different dates, chosen
 * for looks. It is for finding one's ground and drawing on it, not for reading change; the
 * Changes and Growth pages read dated Sentinel-2 captures for that.
 *
 * ⚠️ `NEXT_PUBLIC_MAPBOX_TOKEN` is public by construction (see `PositionMap.js`). Without it
 * the map says so and the rest of the page still works with regions read from a file.
 */

const EMPTY = { type: "FeatureCollection", features: [] };
const SNAP_PX = 10;
export const TOOLS = Object.freeze([
  { key: "select", label: "Select", hint: "V" },
  { key: "point", label: "Point", hint: "P" },
  { key: "line", label: "Line", hint: "L" },
  { key: "polygon", label: "Polygon", hint: "G" },
  { key: "rectangle", label: "Rectangle", hint: "R" },
  { key: "circle", label: "Circle", hint: "C" },
]);

/** The handles of a selected region: vertices (`v`), half-way points (`m`), a circle's centre (`c`) and edge (`r`). */
function handlesOf(f) {
  if (!f) return [];
  const g = f.geometry;
  const p = f.properties;
  const pt = (coordinates, props) => ({ type: "Feature", geometry: { type: "Point", coordinates }, properties: props });
  if (p.shape === "circle" && p.centre) return [pt(p.centre, { role: "c" }), pt(direct(p.centre, 90, p.radius_m), { role: "r" })];
  if (g.type === "Point") return [pt(g.coordinates, { role: "v", i: 0 })];
  const verts = g.type === "LineString" ? g.coordinates : g.coordinates[0].slice(0, -1);
  const out = verts.map((c, i) => pt(c, { role: "v", i }));
  const n = g.type === "LineString" ? verts.length - 1 : verts.length;
  for (let i = 0; i < n; i += 1) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    out.push(pt([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], { role: "m", i }));
  }
  return out;
}

/** Vertices of a region as they are edited: a ring without its closing vertex, or a path, or a point. */
function editable(f) {
  const g = f.geometry;
  if (g.type === "Point") return [g.coordinates];
  if (g.type === "LineString") return g.coordinates.map((c) => [...c]);
  return g.coordinates[0].slice(0, -1).map((c) => [...c]);
}

function rebuild(f, verts) {
  if (f.geometry.type === "Point") return reshape(f, verts[0]);
  return reshape(f, verts);
}

/** What is being drawn, as a geometry, with the pointer's position as the next vertex. */
function draftGeometry(d) {
  if (!d) return null;
  const pts = d.cursor ? [...d.coords, d.cursor] : d.coords;
  if (d.shape === "line" && pts.length >= 2) return { type: "LineString", coordinates: pts };
  if (d.shape === "polygon") {
    if (pts.length >= 3) return { type: "Polygon", coordinates: [closeRing(pts)] };
    if (pts.length === 2) return { type: "LineString", coordinates: pts };
  }
  if (d.shape === "rectangle" && d.coords.length === 1 && d.cursor) return { type: "Polygon", coordinates: [rectangleRing(d.coords[0], d.cursor)] };
  if (d.shape === "circle" && d.coords.length === 1 && d.cursor) {
    const r = distance(d.coords[0], d.cursor);
    if (r > 0) return { type: "Polygon", coordinates: [circleRing(d.coords[0], r, 72)] };
  }
  return null;
}

/** A measurement of the draft, in words. */
function draftWords(d) {
  const g = draftGeometry(d);
  const n = d.coords.length;
  const steps = {
    point: "Click where the point is.",
    line: n === 0 ? "Click the first vertex of the line." : "Click the next vertex. Double-click, Enter, or click the last vertex again to finish. Backspace takes one back.",
    polygon: n === 0 ? "Click the first vertex of the boundary." : n < 3 ? "Click the next vertex." : "Click the next vertex, or the first one to close it. Double-click or Enter also closes it.",
    rectangle: n === 0 ? "Click one corner." : "Click the opposite corner.",
    circle: n === 0 ? "Click the centre." : "Click a point on the edge.",
  }[d.shape];
  if (!g) return steps;
  const f = { type: "Feature", geometry: g, properties: {} };
  const m = measure(f);
  const bits = [];
  if (d.shape === "circle") bits.push(`radius ${formatLength(distance(d.coords[0], d.cursor))}`);
  if (m.area_m2 != null) bits.push(formatArea(m.area_m2), `boundary ${formatLength(m.perimeter_m)}`);
  if (m.length_m != null) bits.push(formatLength(m.length_m));
  return `${bits.join(" · ")} — ${steps}`;
}

export default function RegionMap({ features, selectedId, tool, ghost, focus, place, onCreate, onSelect, onReshape, onDraft, height = "68vh" }) {
  const box = useRef(null);
  const mapRef = useRef(null);
  const ready = useRef(false);
  const st = useRef({ tool, features, selectedId, draft: null, drag: null, onCreate, onSelect, onReshape, onDraft });
  const [status, setStatus] = useState({ kind: "loading" });

  // The handlers read the newest props through this ref, so the map is made once.
  st.current.tool = tool;
  st.current.features = features;
  st.current.selectedId = selectedId;
  st.current.onCreate = onCreate;
  st.current.onSelect = onSelect;
  st.current.onReshape = onReshape;
  st.current.onDraft = onDraft;

  const selected = () => st.current.features.find((f) => f.id === st.current.selectedId) ?? null;

  function paintRegions(override = null) {
    const map = mapRef.current;
    if (!map || !ready.current) return;
    const list = st.current.features.map((f) => (override && f.id === override.id ? override : f));
    const tagged = list.map((f) => ({ ...f, properties: { ...f.properties, sel: f.id === st.current.selectedId ? 1 : 0, rid: f.id } }));
    map.getSource("regions").setData({ type: "FeatureCollection", features: tagged });
    map.getSource("labels").setData({
      type: "FeatureCollection",
      features: list.map((f) => ({ type: "Feature", geometry: { type: "Point", coordinates: f.geometry.type === "LineString" ? f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)] : centroid(f.geometry) }, properties: { label: f.properties.label, rid: f.id } })),
    });
    const sel = override && override.id === st.current.selectedId ? override : selected();
    map.getSource("handles").setData({ type: "FeatureCollection", features: st.current.tool === "select" ? handlesOf(sel) : [] });
  }

  function paintDraft() {
    const map = mapRef.current;
    if (!map || !ready.current) return;
    const d = st.current.draft;
    const g = draftGeometry(d);
    const feats = [];
    if (g) feats.push({ type: "Feature", geometry: g, properties: {} });
    for (const c of d?.coords ?? []) feats.push({ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: { vertex: 1 } });
    map.getSource("draft").setData({ type: "FeatureCollection", features: feats });
    st.current.onDraft?.(d ? draftWords(d) : null);
  }

  function finish() {
    const d = st.current.draft;
    if (!d) return;
    const coords = d.coords;
    st.current.draft = null;
    paintDraft();
    if (d.shape === "line" && coords.length >= 2) st.current.onCreate("line", coords);
    else if (d.shape === "polygon" && coords.length >= 3) st.current.onCreate("polygon", coords);
  }

  function cancel() {
    st.current.draft = null;
    paintDraft();
  }

  // The map, made once.
  useEffect(() => {
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
    if (!token) {
      setStatus({ kind: "no-token" });
      return undefined;
    }
    let map;
    let cancelled = false;
    (async () => {
      let mapboxgl;
      try {
        mapboxgl = (await import("mapbox-gl")).default;
        await import("mapbox-gl/dist/mapbox-gl.css");
      } catch {
        if (!cancelled) setStatus({ kind: "failed", why: "the map library could not be loaded" });
        return;
      }
      if (cancelled) return;
      if (mapboxgl.supported && !mapboxgl.supported()) {
        setStatus({ kind: "failed", why: "this browser cannot draw the map (WebGL is off or missing)" });
        return;
      }
      mapboxgl.accessToken = token;
      map = new mapboxgl.Map({
        container: box.current,
        style: "mapbox://styles/mapbox/satellite-streets-v12",
        center: [place.longitude, place.latitude],
        zoom: 13,
        attributionControl: true,
      });
      mapRef.current = map;
      map.addControl(new mapboxgl.NavigationControl({ visualizePitch: false }), "top-right");
      map.addControl(new mapboxgl.ScaleControl({ unit: "metric" }), "bottom-left");

      map.on("load", () => {
        if (cancelled) return;
        map.addSource("regions", { type: "geojson", data: EMPTY });
        map.addSource("labels", { type: "geojson", data: EMPTY });
        map.addSource("handles", { type: "geojson", data: EMPTY });
        map.addSource("draft", { type: "geojson", data: EMPTY });
        map.addSource("ghost", { type: "geojson", data: EMPTY });
        map.addSource("place", { type: "geojson", data: { type: "Feature", geometry: { type: "Point", coordinates: [place.longitude, place.latitude] }, properties: {} } });
        const poly = ["==", ["geometry-type"], "Polygon"];
        map.addLayer({ id: "regions-fill", type: "fill", source: "regions", filter: poly, paint: { "fill-color": ["get", "colour"], "fill-opacity": ["case", ["==", ["get", "sel"], 1], 0.34, 0.16] } });
        map.addLayer({ id: "regions-halo", type: "line", source: "regions", filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": "#000000", "line-width": ["case", ["==", ["get", "sel"], 1], 6, 4], "line-opacity": 0.45 } });
        map.addLayer({ id: "regions-line", type: "line", source: "regions", filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": ["get", "colour"], "line-width": ["case", ["==", ["get", "sel"], 1], 3.5, 2] } });
        map.addLayer({ id: "regions-point", type: "circle", source: "regions", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": ["get", "colour"], "circle-radius": ["case", ["==", ["get", "sel"], 1], 8, 6], "circle-stroke-color": "#000000", "circle-stroke-width": 2 } });
        map.addLayer({ id: "ghost-line", type: "line", source: "ghost", paint: { "line-color": "#ffffff", "line-width": 2, "line-dasharray": [2, 1.5] } });
        map.addLayer({ id: "draft-fill", type: "fill", source: "draft", filter: poly, paint: { "fill-color": "#ffffff", "fill-opacity": 0.14 } });
        map.addLayer({ id: "draft-line", type: "line", source: "draft", filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": "#ffffff", "line-width": 2, "line-dasharray": [2, 1] } });
        map.addLayer({ id: "draft-vertex", type: "circle", source: "draft", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": "#ffffff", "circle-radius": 4, "circle-stroke-color": "#000000", "circle-stroke-width": 1.5 } });
        map.addLayer({ id: "place", type: "circle", source: "place", paint: { "circle-color": "rgba(0,0,0,0)", "circle-radius": 7, "circle-stroke-color": "#c2703f", "circle-stroke-width": 2 } });
        map.addLayer({
          id: "handles",
          type: "circle",
          source: "handles",
          paint: {
            "circle-color": ["case", ["==", ["get", "role"], "m"], "rgba(255,255,255,0.55)", "#ffffff"],
            "circle-radius": ["case", ["==", ["get", "role"], "m"], 4, 6],
            "circle-stroke-color": "#000000",
            "circle-stroke-width": 1.5,
          },
        });
        map.addLayer({
          id: "labels",
          type: "symbol",
          source: "labels",
          layout: { "text-field": ["get", "label"], "text-size": 13, "text-offset": [0, 0], "text-allow-overlap": false, "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"] },
          paint: { "text-color": "#ffffff", "text-halo-color": "#000000", "text-halo-width": 1.6 },
        });
        ready.current = true;
        paintRegions();
        setStatus({ kind: "ready" });
      });

      const hitRegion = (point) => {
        const hits = map.queryRenderedFeatures(point, { layers: ["regions-point", "regions-line", "regions-fill", "labels"] });
        return hits.length ? hits[0].properties.rid : null;
      };

      map.on("click", (e) => {
        const s = st.current;
        const p = [e.lngLat.lng, e.lngLat.lat];
        if (s.tool === "select") {
          if (s.drag) return;
          s.onSelect(hitRegion(e.point));
          return;
        }
        if (s.tool === "point") {
          s.onCreate("point", p);
          return;
        }
        const d = s.draft ?? { shape: s.tool, coords: [], cursor: null };
        s.draft = d;
        const px = (c) => map.project(c);
        const near = (c) => {
          const a = px(c);
          return Math.hypot(a.x - e.point.x, a.y - e.point.y) <= SNAP_PX;
        };
        if (d.shape === "rectangle" || d.shape === "circle") {
          if (!d.coords.length) {
            d.coords.push(p);
            paintDraft();
            return;
          }
          const a = d.coords[0];
          s.draft = null;
          paintDraft();
          if (d.shape === "rectangle") {
            if (!near(a)) s.onCreate("rectangle", [a, p]);
          } else {
            const r = distance(a, p);
            if (r > 0.5) s.onCreate("circle", { centre: a, radius_m: r });
          }
          return;
        }
        // Line and polygon: a click on the first vertex closes a polygon, a click on the last
        // vertex again finishes; a click where the last vertex is (the first half of a
        // double-click) adds nothing.
        if (d.coords.length) {
          if (d.shape === "polygon" && d.coords.length >= 3 && near(d.coords[0])) return finish();
          if (near(d.coords[d.coords.length - 1])) {
            if (d.shape === "line" && d.coords.length >= 2 && e.originalEvent.detail < 2) return finish();
            return;
          }
        }
        d.coords.push(p);
        paintDraft();
      });

      map.on("dblclick", (e) => {
        if (st.current.draft) {
          e.preventDefault();
          finish();
        }
      });

      map.on("mousemove", (e) => {
        const s = st.current;
        if (s.drag) {
          dragTo([e.lngLat.lng, e.lngLat.lat]);
          return;
        }
        if (s.draft) {
          s.draft.cursor = [e.lngLat.lng, e.lngLat.lat];
          paintDraft();
          return;
        }
        if (s.tool === "select" && ready.current) {
          const onHandle = map.queryRenderedFeatures(e.point, { layers: ["handles"] }).length > 0;
          map.getCanvas().style.cursor = onHandle ? "grab" : hitRegion(e.point) ? "pointer" : "";
        }
      });

      const startDrag = (e) => {
        const s = st.current;
        if (s.tool !== "select") return;
        const h = e.features?.[0]?.properties;
        const f = selected();
        if (!h || !f) return;
        e.preventDefault();
        let verts = editable(f);
        let index = h.i;
        if (h.role === "m") {
          verts = [...verts.slice(0, h.i + 1), [e.lngLat.lng, e.lngLat.lat], ...verts.slice(h.i + 1)];
          index = h.i + 1;
        }
        s.drag = { id: f.id, role: h.role, index, verts, feature: f, moved: false };
        map.dragPan.disable();
        map.getCanvas().style.cursor = "grabbing";
      };

      function dragTo(p) {
        const s = st.current;
        const d = s.drag;
        d.moved = true;
        const f = d.feature;
        if (d.role === "c") d.preview = reshape(f, { centre: p, radius_m: f.properties.radius_m });
        else if (d.role === "r") d.preview = reshape(f, { centre: f.properties.centre, radius_m: Math.max(0.5, distance(f.properties.centre, p)) });
        else {
          d.verts[d.index] = p;
          d.preview = rebuild(f, d.verts);
        }
        paintRegions(d.preview);
      }

      const endDrag = () => {
        const s = st.current;
        const d = s.drag;
        if (!d) return;
        map.dragPan.enable();
        map.getCanvas().style.cursor = "";
        // The click that follows a drag must not select something else.
        setTimeout(() => {
          s.drag = null;
        }, 0);
        if (d.moved && d.preview) s.onReshape(d.id, d.preview);
        else paintRegions();
      };

      map.on("mousedown", "handles", startDrag);
      map.on("touchstart", "handles", (e) => {
        if (e.points?.length === 1) startDrag(e);
      });
      map.on("touchmove", (e) => {
        if (st.current.drag) {
          e.preventDefault();
          dragTo([e.lngLat.lng, e.lngLat.lat]);
        }
      });
      map.on("mouseup", endDrag);
      map.on("touchend", endDrag);

      map.on("contextmenu", "handles", (e) => {
        const h = e.features?.[0]?.properties;
        const f = selected();
        if (!h || !f || h.role !== "v") return;
        e.preventDefault();
        const verts = editable(f);
        const least = f.geometry.type === "Polygon" ? 3 : 2;
        if (f.geometry.type === "Point" || verts.length <= least) return;
        verts.splice(h.i, 1);
        st.current.onReshape(f.id, rebuild(f, verts));
      });
    })();
    return () => {
      cancelled = true;
      ready.current = false;
      map?.remove();
      mapRef.current = null;
    };
    // The map is made once; `place` is the profile's and does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Regions and the selection, redrawn when they change.
  useEffect(() => {
    paintRegions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [features, selectedId, tool]);

  // A new tool stops what was being drawn, and the cursor says what the tool does.
  useEffect(() => {
    st.current.draft = null;
    paintDraft();
    const map = mapRef.current;
    if (map) {
      map.getCanvas().style.cursor = tool === "select" ? "" : "crosshair";
      if (tool === "select") map.doubleClickZoom.enable();
      else map.doubleClickZoom.disable();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  // The region laid over another.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready.current) return;
    map.getSource("ghost").setData(ghost ? { type: "FeatureCollection", features: [ghost] } : EMPTY);
  }, [ghost, status.kind]);

  // Fit the map to what the page asks.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    const [w, s, e, n] = focus.bbox;
    if (w === e && s === n) map.flyTo({ center: [w, s], zoom: Math.max(map.getZoom(), 15) });
    else map.fitBounds([[w, s], [e, n]], { padding: 60, maxZoom: 17, duration: 600 });
  }, [focus, status.kind]);

  // Keys while drawing: Enter finishes, Escape stops, Backspace takes a vertex back.
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const d = st.current.draft;
      if (!d) return;
      if (e.key === "Enter") {
        e.preventDefault();
        finish();
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        d.coords.pop();
        if (!d.coords.length) st.current.draft = null;
        paintDraft();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (status.kind === "no-token") {
    return (
      <div className="x-muted" style={{ height, display: "grid", placeItems: "center", border: "1px solid var(--line)", borderRadius: 8, padding: "1rem", textAlign: "center" }}>
        This deployment has no map token (NEXT_PUBLIC_MAPBOX_TOKEN), so the map cannot be drawn. Regions can still be read from a GeoJSON file and projected.
      </div>
    );
  }
  return (
    <div style={{ position: "relative" }}>
      <div ref={box} style={{ height, width: "100%", borderRadius: 8, overflow: "hidden", border: "1px solid var(--line)" }} aria-label="Map to draw regions on" />
      {status.kind === "loading" && <p className="x-muted" style={{ position: "absolute", top: 8, left: 12, margin: 0 }}>Loading the map…</p>}
      {status.kind === "failed" && (
        <p className="x-muted" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", margin: 0 }}>
          The map could not be drawn: {status.why}.
        </p>
      )}
    </div>
  );
}
