import { Canvas } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";

import { band, num } from "@/components/ext/answers";
import { Controls, Label, Pin, Redraw, useTheme } from "@/components/scene/kit";
import Boxes from "@/components/terrain/Boxes";
import { heightField } from "@/lib/dendra/terrain";
import { BAND_M, groundOf } from "@/lib/gdt/record";
import { GATES } from "@/lib/navigation";
import { LAYERS } from "@/lib/profile/items";
import { placeParam } from "@/lib/profile/store";
import { SCALES, cellRect, heightAt, heightRange, ramp, rampCss, skyDirection, thin, toLocal, triangles, windToward } from "@/lib/scene/geometry";

/**
 * A profile's scene: its ground, and over it the layers its items report.
 *
 * # ⭐ What it is for
 *
 * Each item answers one question about the profile's place in its own page. The scene puts
 * the answers on one piece of ground, so a reader sees them against each other: which weather
 * cell the field stands in, whether the road with the incident is the one down the valley,
 * where in the sky the satellites are from there.
 *
 *   - **Terrain** is the ground itself: a field wide, the terrain extension's cells, one box
 *     each; a district wide, a surface from a height raster.
 *   - **Weather** is the provider's grid cells: a tile coloured by temperature, a column for
 *     rain, an arrow for wind, one of each per cell.
 *   - **Traffic** is the box the provider was asked about and the incidents in it.
 *   - **Satellites** is a dome of directions over the place, one mark per satellite.
 *
 * # ⚠️ What each drawing is, and is not
 *
 * The rules are the pages' own and `lib/scene/geometry.js` states them. In short: the terrain
 * is a surface and has holes where samples are missing; a weather cell is a tile with a gap
 * round it and nothing is drawn between cells; a rain column and a wind arrow are lengths on
 * the screen, not heights or distances on the ground, and the legend gives their scale; the
 * dome shows where to look, and its radius is not a satellite's range.
 *
 * ⚠️ **Heights are drawn to scale unless the reader asks otherwise.** `pages/dashboard/terrain.js`
 * refuses vertical exaggeration because a 29 m holding drawn at 20× is an impression. In three
 * dimensions a flat district at 1× is a sheet, so the factor is offered, starts at 1, and is
 * printed in the caption whenever it is not 1.
 *
 * # Where the data comes from
 *
 * The item's own page hands over what it already fetched (`seed`). Any other layer is asked
 * for when it is switched on, from the same routes the items use, for the same declared place.
 * A field wide, the terrain is the record the terrain extension gives for the place
 * (`/api/sources/copernicus-glo30`, the Terrain item's own route). A district wide, or where
 * that record cannot be had, it is read in the browser (`lib/dendra/terrain.js`): tiles where
 * a map token is configured, the keyless 9×9 samples where not. The caption says which.
 *
 * Props: `profile`; `focus`, the layer of the item the scene was opened from; `seed`,
 * `{ [layer]: data }` already fetched.
 */

const FEEDS = {
  terrain: "/api/sources/copernicus-glo30",
  weather: "/api/feeds/weather",
  traffic: "/api/feeds/traffic",
  satellites: "/api/observe/satellites",
};

/** Scene units a ground of this scale is drawn across. */
const GROUND_UNITS = 10;
/** Scene units of rain column per millimetre, and of wind arrow per metre a second. */
const RAIN_UNITS_PER_MM = 0.3;
const WIND_UNITS_PER_MS = 0.12;
/** The dome's radius, in scene units. A direction's length, not a distance. */
const DOME = 4.6;

export default function ProfileScene({ profile, focus = null, seed = null }) {
  const place = profile.place;
  const [on, setOn] = useState(() => ({
    terrain: true,
    weather: focus === "weather",
    traffic: focus === "traffic",
    satellites: focus === "satellites",
  }));
  const [show, setShow] = useState({ temperature: true, rain: true, wind: true });
  // The weather grid and the traffic box are districts wide; the finest terrain is a field.
  const [scale, setScale] = useState(focus === "weather" || focus === "traffic" ? "district" : "field");
  const [vx, setVx] = useState(1);
  const theme = useTheme();

  const at = placeParam(place);
  const weather = useFeed(`${FEEDS.weather}?at=${at}`, on.weather, seed?.weather);
  const traffic = useFeed(`${FEEDS.traffic}?at=${at}`, on.traffic, seed?.traffic);
  const sky = useFeed(`${FEEDS.satellites}?at=${at}`, on.satellites, seed?.satellites);
  // The extension's cells cover a field. A district is thinned from a wider raster.
  const cellsFeed = useFeed(`${FEEDS.terrain}?at=${at}`, on.terrain && scale === "field", seed?.terrain);
  const ground = useGround(place, scale, on.terrain, cellsFeed);

  const grid = ground.status === "ready" ? ground.grid : null;
  const half = grid ? Math.max(Math.abs(grid.x[0]), Math.abs(grid.x[grid.cols - 1]), Math.abs(grid.z[0]), Math.abs(grid.z[grid.rows - 1])) : SCALES[scale].halfM ?? 3500;
  const k = GROUND_UNITS / (2 * half);
  const range = grid ? heightRange(grid) : null;
  // Heights are drawn from the ground under the place, so the place is at the origin.
  const h0 = (grid && heightAt(grid, 0, 0)) ?? range?.low ?? place.elevation_m ?? 0;

  const cells = weather.status === "ready" ? weather.data.cells ?? [] : [];
  const temps = band(cells.map((c) => c.temperature_c));
  const incidents = traffic.status === "ready" ? traffic.data.incidents ?? [] : [];
  const passes = sky.status === "ready" ? sky.data.detail?.passes ?? [] : [];

  return (
    <div>
      <div className="x-actions">
        {LAYERS.map((l) => (
          <label key={l.key} className="x-toggle">
            <input type="checkbox" checked={on[l.key]} onChange={(e) => setOn((s) => ({ ...s, [l.key]: e.target.checked }))} />
            {l.label}
          </label>
        ))}
        <span className="x-seg" role="group" aria-label="How much ground is shown">
          {Object.entries(SCALES).map(([key, s]) => (
            <button key={key} type="button" className={`x-btn ${scale === key ? "on" : ""}`} aria-pressed={scale === key} onClick={() => setScale(key)}>
              {s.label}
            </button>
          ))}
        </span>
        <span className="x-seg" role="group" aria-label="How much heights are exaggerated">
          {[1, 5, 20].map((f) => (
            <button key={f} type="button" className={`x-btn ${vx === f ? "on" : ""}`} aria-pressed={vx === f} onClick={() => setVx(f)}>
              {f}×
            </button>
          ))}
        </span>
      </div>
      {on.weather && (
        <div className="x-actions" style={{ marginTop: 0 }}>
          <span className="x-muted x-small">weather shows</span>
          {Object.keys(show).map((key) => (
            <label key={key} className="x-toggle">
              <input type="checkbox" checked={show[key]} onChange={(e) => setShow((s) => ({ ...s, [key]: e.target.checked }))} />
              {key}
            </label>
          ))}
        </div>
      )}

      <div className="x-scene" data-scene={ground.status}>
        <Canvas frameloop="demand" dpr={[1, 2]} camera={{ position: [0, 9.5, 18.5], fov: 38, near: 0.1, far: 300 }} gl={{ antialias: true, preserveDrawingBuffer: true }}>
          <color attach="background" args={[theme.paper]} />
          <ambientLight intensity={0.75} />
          <directionalLight position={[-6, 9, 4]} intensity={1.1} />
          <Controls />
          <Redraw when={[theme, on, show, scale, vx, grid, cells, incidents, passes]} />

          {on.terrain && grid && !grid.top && <Terrain grid={grid} k={k} vx={vx} h0={h0} range={range} theme={theme} />}
          {on.terrain && grid && grid.top && <Cells grid={grid} k={k} vx={vx} h0={h0} range={range} theme={theme} />}
          {!grid && <Plate half={GROUND_UNITS / 2} theme={theme} />}
          <Pin theme={theme} />
          <Label text="N" position={[0, 0.25, -GROUND_UNITS / 2 - 0.35]} color={theme.muted} size={0.5} />

          {on.weather &&
            cells.map((c) => (
              <Cell key={`${c.latitude},${c.longitude}`} cell={c} place={place} k={k} vx={vx} h0={h0} temps={temps} show={show} theme={theme} />
            ))}
          {on.traffic && traffic.status === "ready" && <Traffic data={traffic.data} place={place} k={k} vx={vx} h0={h0} grid={grid} theme={theme} />}
          {on.satellites && sky.status === "ready" && <Dome detail={sky.data.detail} theme={theme} />}
        </Canvas>
        <span className="x-scene-note">drag to turn · scroll or pinch to zoom · N is north</span>
      </div>

      <dl className="x-facts" style={{ marginTop: "0.8rem" }}>
        <dt>Place</dt>
        <dd>
          {place.latitude.toFixed(5)}, {place.longitude.toFixed(5)} <span className="x-muted">— the profile&apos;s, declared; the pin</span>
        </dd>

        {on.terrain && (
          <>
            <dt>Terrain</dt>
            <dd>
              {ground.status === "loading" && <span className="x-muted">reading the ground…</span>}
              {ground.status === "refused" && <span style={{ color: "var(--warn)" }}>No ground: {ground.reason}.</span>}
              {ground.status === "ready" && (
                <>
                  {ground.text}{" "}
                  {ground.why && <span style={{ color: "var(--warn)" }}>{ground.why} </span>}
                  {grid.stride > 1 && <>Drawn from every {ordinal(grid.stride)} sample, skipping the rest and averaging none. </>}
                  {range && (
                    <>
                      Heights {Math.round(range.low)} – {Math.round(range.high)} m over {num((2 * half) / 1000)} km.{" "}
                    </>
                  )}
                  {vx === 1 ? "Heights are to scale." : <strong>Heights are drawn at {vx}× their true scale.</strong>}
                </>
              )}
            </dd>
          </>
        )}

        {on.weather && (
          <>
            <dt>Weather</dt>
            <dd>
              <FeedLine state={weather}>
                {cells.length} of the provider&apos;s grid cells, each a tile of its own ground extent with a gap round
                it; nothing is drawn between cells.{" "}
                {temps && (
                  <span className="x-legend" style={{ display: "inline-flex", margin: 0 }}>
                    <span>
                      <i style={{ background: rampCss(temps.low, temps.low, temps.high) }} />
                      {num(temps.low)} °C
                    </span>
                    <span>
                      <i style={{ background: rampCss(temps.high, temps.low, temps.high) }} />
                      {num(temps.high)} °C
                    </span>
                  </span>
                )}{" "}
                A column is rain, {num(1 / RAIN_UNITS_PER_MM)} mm to the height of one ground unit ({num((2 * half) / GROUND_UNITS / 1000)} km);
                an arrow is the way the wind is going, longer for faster. Neither is a height or a distance on the ground.
                {cells.some((c) => (c.precipitation_mm ?? 0) > 0) ? "" : " No cell reports rain, so there is no column."}
              </FeedLine>
            </dd>
          </>
        )}

        {on.traffic && (
          <>
            <dt>Traffic</dt>
            <dd>
              <FeedLine state={traffic}>
                {incidents.length === 0
                  ? "No incident is reported in the box drawn on the ground."
                  : `${incidents.length} ${incidents.length === 1 ? "incident" : "incidents"} in the box drawn on the ground; ${incidents.filter((i) => Array.isArray(i.path)).length} came with a line and are drawn along it.`}{" "}
                The box is what the provider was asked about, not the extent of the roads.
              </FeedLine>
            </dd>
          </>
        )}

        {on.satellites && (
          <>
            <dt>Satellites</dt>
            <dd>
              <FeedLine state={sky}>
                {passes.length} propagated {passes.length === 1 ? "satellite" : "satellites"} above {sky.data?.detail?.min_elevation_deg ?? 10}°,
                each a mark on the dome in the direction to look from the place. The rings are the horizon, the mask, 30° and
                60°. ⚠️ The dome is a direction, not a distance: a satellite&apos;s range is on its page. A hollow mark was
                propagated from elements past their useful age.
              </FeedLine>
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}

const ordinal = (n) => (n === 2 ? "second" : n === 3 ? "third" : `${n}th`);

/** What a layer says in the caption: asking, the reason it has no answer, or what is drawn. */
function FeedLine({ state, children }) {
  if (state.status === "idle" || state.status === "loading") return <span className="x-muted">asking…</span>;
  if (state.status === "offline") return <span style={{ color: "var(--warn)" }}>The application server did not answer.</span>;
  if (state.status === "blocked") {
    const gate = GATES[state.body?.reason === "unauthenticated" ? "no-session" : state.body?.blockedBy];
    return (
      <span style={{ color: "var(--warn)" }}>
        {gate?.title ?? "No answer"}: {state.body?.note ?? state.body?.detail ?? gate?.detail ?? "this layer returned nothing."}
      </span>
    );
  }
  return children;
}

// ---------------------------------------------------------------------------------- data

/** Ask a route once it is wanted, unless the page already has its answer. */
function useFeed(url, wanted, seeded) {
  const [state, setState] = useState(() => (seeded ? { status: "ready", data: seeded, url } : { status: "idle", url: null }));
  useEffect(() => {
    if (seeded) return setState({ status: "ready", data: seeded, url });
    if (!wanted) return undefined;
    if (state.url === url && state.status !== "idle") return undefined;
    let cancelled = false;
    setState({ status: "loading", url });
    fetch(url)
      .then((r) => r.json())
      .then((body) => {
        if (!cancelled) setState(body.ok ? { status: "ready", data: body.data, url } : { status: "blocked", body, url });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "offline", url });
      });
    return () => {
      cancelled = true;
    };
    // `state` is read, not watched: watching it would ask again after every answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, wanted, seeded]);
  return state;
}

/**
 * The ground under the place at a scale.
 *
 * A field wide it is the terrain extension's record, when `cells` has it: every cell as read,
 * none skipped. Otherwise it is a raster thinned to a mesh, and `why` says what kept the
 * extension's cells from being drawn.
 */
function useGround(place, scale, wanted, cells) {
  const [state, setState] = useState({ status: "idle" });
  const { latitude, longitude } = place;
  const field = scale === "field";
  const waiting = field && (cells.status === "loading" || cells.status === "idle");
  const terrain = field && cells.status === "ready" ? cells.data?.terrain ?? null : null;
  const why = !field || terrain || waiting
    ? null
    : cells.status === "offline"
      ? "The terrain extension's cells could not be asked for; this is the coarser fallback."
      : `The terrain extension gave no record (${cells.body?.note ?? cells.body?.detail ?? "no answer"}); this is the coarser fallback.`;
  useEffect(() => {
    if (!wanted) return undefined;
    if (waiting) return setState({ status: "loading" });
    if (terrain) {
      const grid = groundOf(terrain, { latitude, longitude });
      if (grid) {
        return setState({
          status: "ready",
          grid,
          text: `${(grid.rows * grid.cols).toLocaleString("en")} cells of about ${Math.round(grid.width)} m by ${Math.round(grid.depth)} m, read by the terrain extension from the Copernicus elevation model. A box is one cell: solid up to the lowest height the reading leaves, translucent up to the highest (the stated height give or take ${BAND_M} m). Nothing is drawn between cells.`,
        });
      }
    }
    let cancelled = false;
    setState({ status: "loading" });
    const halfM = SCALES[scale].halfM;
    // A point at the corner of the ground wanted, so the raster is chosen to contain it.
    const cover = halfM
      ? { latitude: latitude + halfM / 111_320, longitude: longitude + halfM / (111_320 * Math.cos((latitude * Math.PI) / 180)) }
      : null;
    heightField({ place: { latitude, longitude }, cover })
      .then((r) => {
        if (cancelled) return;
        if (!r.ok) return setState({ status: "refused", reason: `${r.reason}${r.tried?.length ? ` (${r.tried.map((t) => `${t.source}: ${t.reason}`).join("; ")})` : ""}` });
        const all = thin(r.heightmap, { latitude, longitude }, 160);
        // A coarser raster reaches far past the ground wanted; keep the part that was asked for.
        const grid = halfM ? crop(all, halfM * 1.1) : all;
        setState({ status: "ready", grid, text: r.resolutionText, why });
      })
      .catch((e) => {
        if (!cancelled) setState({ status: "refused", reason: e?.message ?? "the ground could not be read" });
      });
    return () => {
      cancelled = true;
    };
    // `why` is a sentence made of the values listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latitude, longitude, scale, wanted, waiting, terrain]);
  return state;
}

/** The part of a thinned grid within `halfM` of the place, if that leaves a surface. */
function crop(grid, halfM) {
  const keep = (xs) => xs.map((v, n) => (Math.abs(v) <= halfM ? n : -1)).filter((n) => n >= 0);
  const is = keep(grid.x);
  const js = keep(grid.z);
  if (is.length < 2 || js.length < 2 || (is.length === grid.cols && js.length === grid.rows)) return grid;
  const h = new Float32Array(is.length * js.length);
  js.forEach((j, b) => is.forEach((i, a) => (h[b * is.length + a] = grid.h[j * grid.cols + i])));
  return { cols: is.length, rows: js.length, stride: grid.stride, x: is.map((i) => grid.x[i]), z: js.map((j) => grid.z[j]), h };
}

// ---------------------------------------------------------------------------------- drawing

function Terrain({ grid, k, vx, h0, range, theme }) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const n = grid.cols * grid.rows;
    const position = new Float32Array(n * 3);
    const colour = new Float32Array(n * 3);
    const low = new THREE.Color(theme.raise);
    const high = new THREE.Color(theme.muted);
    const span = range && range.high > range.low ? range.high - range.low : 1;
    const c = new THREE.Color();
    for (let j = 0; j < grid.rows; j++) {
      for (let i = 0; i < grid.cols; i++) {
        const at = j * grid.cols + i;
        const v = grid.h[at];
        position[at * 3] = grid.x[i] * k;
        position[at * 3 + 1] = Number.isNaN(v) ? 0 : (v - h0) * k * vx;
        position[at * 3 + 2] = grid.z[j] * k;
        c.copy(low).lerp(high, Number.isNaN(v) || !range ? 0 : (v - range.low) / span);
        colour[at * 3] = c.r;
        colour[at * 3 + 1] = c.g;
        colour[at * 3 + 2] = c.b;
      }
    }
    g.setAttribute("position", new THREE.BufferAttribute(position, 3));
    g.setAttribute("color", new THREE.BufferAttribute(colour, 3));
    g.setIndex(triangles(grid));
    g.computeVertexNormals();
    return g;
  }, [grid, k, vx, h0, range, theme]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial vertexColors side={THREE.DoubleSide} roughness={1} metalness={0} />
    </mesh>
  );
}

/**
 * The terrain extension's cells in the scene's frame: one box for one cell.
 *
 * A box is solid from a base under the lowest cell up to the lowest height its reading leaves,
 * and translucent from there to the highest. Heights are in the scene's own scale (`k`, and
 * the factor `vx` the reader chose), so a box stands as high as the layers over it expect.
 */
function Cells({ grid, k, vx, h0, range, theme }) {
  const { solid, bandBoxes } = useMemo(() => {
    const low = new THREE.Color(theme.raise);
    const high = new THREE.Color(theme.ink);
    const span = range && range.high > range.low ? range.high - range.low : 1;
    const base = ((range?.low ?? h0) - h0) * k * vx - 0.12;
    const [w, d] = [grid.width * k * 0.94, grid.depth * k * 0.94];
    const c = new THREE.Color();
    const solid = [];
    const bandBoxes = [];
    for (let j = 0; j < grid.rows; j++) {
      for (let i = 0; i < grid.cols; i++) {
        const at = j * grid.cols + i;
        const v = grid.h[at];
        if (Number.isNaN(v)) continue;
        const y1 = (v - h0) * k * vx;
        const y2 = (grid.top[at] - h0) * k * vx;
        // Low ground dim, high ground lighter, on the muted half of the page's own greys.
        c.copy(low).lerp(high, 0.15 + 0.45 * (range ? (v - range.low) / span : 0));
        const color = [c.r, c.g, c.b];
        solid.push({ x: grid.x[i] * k, z: grid.z[j] * k, y: (y1 + base) / 2, w, d, h: y1 - base, color, linear: true });
        if (y2 > y1) bandBoxes.push({ x: grid.x[i] * k, z: grid.z[j] * k, y: (y1 + y2) / 2, w, d, h: y2 - y1, color, linear: true });
      }
    }
    return { solid, bandBoxes };
  }, [grid, k, vx, h0, range, theme]);
  return (
    <>
      <Boxes boxes={solid} />
      <Boxes boxes={bandBoxes} opacity={0.28} />
    </>
  );
}

/** A plain plate where there is no ground to draw, so the layers still have a floor. */
function Plate({ half, theme }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
      <planeGeometry args={[half * 2, half * 2]} />
      <meshBasicMaterial color={theme.raise} side={THREE.DoubleSide} />
    </mesh>
  );
}

function Cell({ cell, place, k, vx, h0, temps, show, theme }) {
  const r = cellRect(place, cell);
  const y = ((typeof cell.elevation_m === "number" ? cell.elevation_m : h0) - h0) * k * vx + 0.03;
  const rain = typeof cell.precipitation_mm === "number" && cell.precipitation_mm > 0 ? cell.precipitation_mm * RAIN_UNITS_PER_MM : 0;
  const side = Math.min(r.width, r.depth) * k * 0.2;
  const windy = typeof cell.wind_ms === "number" && cell.wind_ms > 0 && typeof cell.wind_from_deg === "number";
  const arrow = useMemo(() => {
    if (!windy) return null;
    const to = windToward(cell.wind_from_deg);
    const length = Math.max(0.15, cell.wind_ms * WIND_UNITS_PER_MS);
    return new THREE.ArrowHelper(new THREE.Vector3(to.x, 0, to.z), new THREE.Vector3(0, 0.12, 0), length, theme.ink, Math.min(0.14, length * 0.4), 0.08);
  }, [windy, cell.wind_from_deg, cell.wind_ms, theme.ink]);

  return (
    <group position={[r.x * k, y, r.z * k]}>
      {show.temperature && typeof cell.temperature_c === "number" && temps && (
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[r.width * k, r.depth * k]} />
          <meshBasicMaterial color={new THREE.Color(...ramp(cell.temperature_c, temps.low, temps.high))} transparent opacity={0.55} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
      {show.rain && rain > 0 && (
        <mesh position={[0, rain / 2, 0]}>
          <boxGeometry args={[side, rain, side]} />
          <meshBasicMaterial color={theme.accent} transparent opacity={0.7} />
        </mesh>
      )}
      {show.wind && arrow && <primitive object={arrow} />}
    </group>
  );
}

const MAGNITUDE_COLOUR = { major: "warn", moderate: "hold" };

function Traffic({ data, place, k, vx, h0, grid, theme }) {
  const lift = (x, z) => (((grid && heightAt(grid, x, z)) ?? h0) - h0) * k * vx + 0.06;
  const objects = useMemo(() => {
    const out = [];
    const strip = (points, colour, closed) => {
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const material = new THREE.LineBasicMaterial({ color: colour });
      out.push(closed ? new THREE.LineLoop(geometry, material) : new THREE.Line(geometry, material));
    };
    const b = data.box;
    if (b) {
      const corners = [[b.maxLat, b.minLon], [b.maxLat, b.maxLon], [b.minLat, b.maxLon], [b.minLat, b.minLon]].map(([lat, lon]) => {
        const p = toLocal(place, lat, lon);
        return new THREE.Vector3(p.x * k, 0.05, p.z * k);
      });
      strip(corners, theme.muted, true);
    }
    for (const incident of data.incidents ?? []) {
      if (!Array.isArray(incident.path)) continue;
      const colour = theme[MAGNITUDE_COLOUR[incident.magnitude] ?? "ink"];
      const points = incident.path.map(([lat, lon]) => {
        const p = toLocal(place, lat, lon);
        return new THREE.Vector3(p.x * k, lift(p.x, p.z), p.z * k);
      });
      if (points.length > 1) strip(points, colour, false);
      for (const p of [points[0], points[points.length - 1]]) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: colour }));
        dot.position.copy(p);
        out.push(dot);
      }
    }
    return out;
    // `lift` is made of the values listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, place, k, vx, h0, grid, theme]);
  useEffect(
    () => () =>
      objects.forEach((o) => {
        o.geometry.dispose();
        o.material.dispose();
      }),
    [objects]
  );
  return (
    <group>
      {objects.map((o) => (
        <primitive key={o.uuid} object={o} />
      ))}
    </group>
  );
}

function Dome({ detail, theme }) {
  const mask = detail?.min_elevation_deg ?? 10;
  const rings = useMemo(() => {
    const ring = (elevation, colour) => {
      const points = [];
      for (let a = 0; a < 360; a += 5) {
        const d = skyDirection(a, elevation);
        points.push(new THREE.Vector3(d.x * DOME, d.y * DOME, d.z * DOME));
      }
      return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: colour }));
    };
    return [ring(0, theme.muted), ring(mask, theme.hold), ring(30, theme.line), ring(60, theme.line)];
  }, [mask, theme]);
  const rays = useMemo(
    () =>
      (detail?.passes ?? []).map((p) => {
        const d = skyDirection(p.azimuth_deg, p.elevation_deg);
        const end = new THREE.Vector3(d.x * DOME, d.y * DOME, d.z * DOME);
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.62, 0), end]), new THREE.LineBasicMaterial({ color: theme.line }));
        return { key: p.catalog_number, end, line, fresh: p.elements_fresh !== false };
      }),
    [detail, theme]
  );
  useEffect(
    () => () =>
      [...rings, ...rays.map((r) => r.line)].forEach((o) => {
        o.geometry.dispose();
        o.material.dispose();
      }),
    [rings, rays]
  );
  return (
    <group>
      {rings.map((r) => (
        <primitive key={r.uuid} object={r} />
      ))}
      {rays.map((r) => (
        <group key={r.key}>
          <primitive object={r.line} />
          <mesh position={r.end}>
            <sphereGeometry args={[0.09, 14, 10]} />
            <meshBasicMaterial color={theme.accent} wireframe={!r.fresh} />
          </mesh>
          <Label text={String(r.key)} position={[r.end.x, r.end.y + 0.22, r.end.z]} color={theme.ink} size={0.34} />
        </group>
      ))}
    </group>
  );
}
