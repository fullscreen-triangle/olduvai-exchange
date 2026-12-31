import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Refusal } from "@/components/ext/parts";
import { loadCesium } from "@/lib/cesium/load";
import { GROUND_ID, alongLine, boxAround, packetsForPart, parseGpx, partAt, partsNeeded, ringOf, sceneOf, windowOf } from "@/lib/czml/ground";
import { placeParam } from "@/lib/profile/store";
import { pathLength } from "@/lib/regions/helicopter/geodesy";
import { load } from "@/lib/regions/store";

/**
 * Satellites in orbit and something on the ground, in one CZML document on one clock.
 *
 * # ⭐ What the scene shows
 *
 * A globe with a clock. The five satellites that read this ground move along their orbits.
 * On the ground there is the place, the ground window, every region the participant drew,
 * and **one object that moves**. A line joins a satellite to the object for as long as the
 * satellite is above the object's level horizon, worked out from where the object is at
 * that instant (`lib/czml/ground.js`). Beside the globe, read from the document each tick:
 * the clock, how many satellites are above the object's horizon and which, and the nearest
 * one's distance.
 *
 * # ⭐ The object on the ground is one of three things, and the page says which
 *
 * - **Stated**: an object going round the edge of the ground window at 40 km/h. Nothing was
 *   observed there; it is there so that the scene has something to follow.
 * - **Drawn, then stated**: the same, along a line the participant drew on the Regions
 *   page. The line is theirs; the movement along it is arithmetic.
 * - **Recorded**: a GPX file of the participant's. It is read in this browser and is not
 *   sent anywhere; only the stretch of time it covers is sent, to ask for the satellites'
 *   tracks over that time.
 *
 * # ⭐ The document arrives in parts
 *
 * As Cesium's multi-part example does it: the head (who is in the scene, and what does not
 * change) is handed to the globe first, then each six-hour part shortly before the clock
 * reaches it, or at once when the reader moves the clock into it. The list of parts says
 * which are loaded. ⚠️ The parts are made in this browser from tracks already fetched, so
 * "Loading now" lasts an instant; what is true of it is that a part not yet needed has put
 * nothing in the globe.
 *
 * ⚠️ No hole is left between loaded parts. A globe joins the samples it holds whatever lies
 * between them, so a clock moved two parts on is also given the part between
 * (`partsNeeded`). Cesium's example leaves that case open ("this can't predict when a user
 * may fast-forward").
 *
 * # ⚠️ A recording from another day
 *
 * The satellites' tracks are the engine's propagation of **today's** published elements.
 * For a recording outside today's clock the tracks are asked for the recording's own time,
 * and the page says how old the elements are at that time: carried further than about a
 * fortnight, a position is rough, and the table says so satellite by satellite.
 *
 * # ⚠️ The ground window here is a stated box
 *
 * The terrain's own cells are known only after a capture run (`TimeScene` is given them).
 * This page does not run one: it draws a box 3.6 km on a side around the place, about the
 * size of those cells' extent, and says the size is stated.
 *
 * Cesium is fetched from this site when the page opens (`lib/cesium/load.js`), and the
 * globe is made only once the panel has a width and only in the browser.
 */

const IDS = [
  ["sentinel-2a", "sentinel-2b", "sentinel-2c"],
  ["terra", "aqua"],
];
const SPEED_KMH = 40;
const TRACK_STEP_S = 60;
const GROUND_STEP_S = 15;
const PART_HOURS = 6;
const WINDOW_SIDE_M = 3600;
const SPEEDS = [60, 300, 1800];
const OPENS_AT = 60;
const VIEW_HEIGHT_M = 9000000;

const utc = (iso) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
const km = (m) => (m >= 10000 ? (m / 1000).toFixed(0) : (m / 1000).toFixed(1));
const ageOf = (t) => (typeof t.age_days === "number" ? { from: t.age_days, to: t.age_days } : { from: t.age_days?.from ?? null, to: t.age_days?.to ?? null });
const days = (x) => (typeof x === "number" ? `${Math.abs(x).toFixed(1)} d` : "not given");
const STATUS = { no: "Not needed yet", loading: "Loading now", loaded: "Loaded", failed: "Could not be loaded" };

/** The five tracks over a stretch of time, in two requests: `{tracks, failed, sentences}`. */
async function askTracks(from, to, place) {
  const tracks = [];
  const failed = [];
  const sentences = [];
  for (const ids of IDS) {
    let body = null;
    let status = null;
    try {
      const r = await fetch(`/api/orbit/tracks?ids=${ids.join(",")}&from=${from}&to=${to}&step=${TRACK_STEP_S}&at=${placeParam(place)}`);
      status = r.status;
      body = await r.json();
    } catch (e) {
      body = { ok: false, note: status == null ? `the request did not come back (${String(e?.message ?? e)})` : `the server answered ${status} with something that is not an answer of this exchange` };
    }
    if (body?.ok) {
      tracks.push(...body.data.tracks);
      failed.push(...body.data.failed);
    } else {
      const why = body?.note ?? body?.detail ?? body?.reason ?? `the server answered ${status}`;
      sentences.push(why);
      failed.push(...ids.map((id) => ({ id, reason: why })));
    }
  }
  return { tracks, failed, sentences };
}

export default function OrbitScene({ place, placeName }) {
  const root = useRef(null);
  const holder = useRef(null);
  const viewerRef = useRef(null);
  const cesiumRef = useRef(null);
  const sourceRef = useRef(null);
  const stopTick = useRef(null);
  const run = useRef(0);
  const opened = useRef(Date.now());
  const fetched = useRef(new Map());

  // What the participant drew on the Regions page, as this browser keeps it.
  const [regions] = useState(() => load());
  const lines = regions.features.filter((f) => f.geometry?.type === "LineString" && f.geometry.coordinates.length >= 2);

  const [wide, setWide] = useState(false);
  const [choice, setChoice] = useState({ kind: "window" });
  const [gpx, setGpx] = useState(null);
  const [gpxNote, setGpxNote] = useState(null);
  const [state, setState] = useState({ phase: "loading", what: "the panel" });
  const [parts, setParts] = useState([]);
  const [hud, setHud] = useState(null);
  const [follow, setFollow] = useState("free");
  const [speed, setSpeed] = useState(OPENS_AT);
  const [attempt, setAttempt] = useState(0);

  // The globe sizes itself when it is made; in a panel with no width yet it would be made at nothing.
  useLayoutEffect(() => {
    const o = new ResizeObserver(([e]) => {
      if (e.contentRect.width > 0) setWide(true);
    });
    o.observe(root.current);
    return () => o.disconnect();
  }, []);

  useEffect(
    () => () => {
      run.current += 1;
      stopTick.current?.();
      stopTick.current = null;
      if (viewerRef.current && !viewerRef.current.isDestroyed()) viewerRef.current.destroy();
      viewerRef.current = null;
      sourceRef.current = null;
    },
    []
  );

  useEffect(() => {
    if (!wide) return undefined;
    run.current += 1;
    const mine = run.current;
    const live = () => mine === run.current;

    (async () => {
      setState({ phase: "loading", what: "the satellites' tracks" });
      setParts([]);
      setHud(null);
      try {
        // 1. The clock: today's, or a recording's own when it falls outside today's.
        const win = windowOf({ now: opened.current, points: choice.kind === "gpx" ? choice.points : null });
        const key = `${win.from}|${win.to}`;
        // Asked once for a stretch of time and kept, so changing the object on the ground does not ask again.
        let asking = fetched.current.get(key);
        if (!asking) {
          asking = askTracks(win.from, win.to, place);
          fetched.current.set(key, asking);
        }
        const got = await asking;
        if (!got.tracks.length) fetched.current.delete(key);
        if (!live()) return;
        if (!got.tracks.length) {
          setState({ phase: "failed", kind: "tracks", sentences: got.sentences, failed: got.failed });
          return;
        }

        // 2. The object on the ground, and everything worked out from it.
        const bounds = boxAround(place, WINDOW_SIDE_M);
        const a = Date.parse(win.from);
        const b = Date.parse(win.to);
        let object;
        if (choice.kind === "gpx") {
          const points = choice.points.filter((p) => Date.parse(p.time) >= a && Date.parse(p.time) <= b);
          // The whole of what it has travelled stays drawn behind a recording.
          object = { name: `${choice.name} (recorded)`, points, trail_s: (b - a) / 1000 };
        } else {
          const line = choice.kind === "region" ? regions.features.find((f) => f.id === choice.id) : null;
          if (choice.kind === "region" && !line) throw new Error("that line is no longer among the regions kept in this browser");
          const coords = line ? line.geometry.coordinates : ringOf(bounds);
          const points = alongLine(coords, { start: win.from, speed_kmh: SPEED_KMH, step_s: GROUND_STEP_S, until: win.to });
          object = { name: line ? `Stated object on "${line.properties.label}"` : "Stated object, 40 km/h", points, length_m: pathLength(coords) };
        }
        // A recording opens at its first point, wherever today's clock stands; a stated path opens at now.
        const now = choice.kind === "gpx" ? Date.parse(object.points[0]?.time ?? win.from) : opened.current;
        const scene = sceneOf({ name: `${placeName}: orbits and ground`, place, placeName, bounds, from: win.from, to: win.to, now, tracks: got.tracks, regions: regions.features, object, hours: PART_HOURS, multiplier: OPENS_AT });

        // 3. The globe, made once and kept while the object on the ground is changed.
        setState({ phase: "loading", what: "the globe" });
        const Cesium = await loadCesium();
        if (!live()) return;
        cesiumRef.current = Cesium;
        const ion = process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN;
        const mapbox = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
        let viewer = viewerRef.current;
        if (!viewer || viewer.isDestroyed()) {
          if (ion) Cesium.Ion.defaultAccessToken = ion;
          viewer = new Cesium.Viewer(holder.current, {
            animation: true,
            timeline: true,
            baseLayerPicker: false,
            geocoder: false,
            homeButton: false,
            sceneModePicker: false,
            navigationHelpButton: false,
            fullscreenButton: false,
            infoBox: false,
            selectionIndicator: false,
            shouldAnimate: true,
            // The picture shipped with the library: no outside service is asked for the surface.
            baseLayer: Cesium.ImageryLayer.fromProviderAsync(Cesium.TileMapServiceImageryProvider.fromUrl(Cesium.buildModuleUrl("Assets/Textures/NaturalEarthII"))),
          });
          viewerRef.current = viewer;
          if (mapbox) viewer.imageryLayers.addImageryProvider(new Cesium.MapboxStyleImageryProvider({ styleId: "satellite-v9", accessToken: mapbox }));
          if (ion) viewer.scene.setTerrain(Cesium.Terrain.fromWorldTerrain());
          // The globe lets a reader follow a thing by double-clicking it; the buttons then say what is followed.
          viewer.trackedEntityChanged.addEventListener((entity) => setFollow(entity ? entity.id : "free"));
          // Straight down on the place, from far enough out to see the orbits pass over the continent.
          viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(place.longitude, place.latitude, VIEW_HEIGHT_M) });
        }
        stopTick.current?.();
        stopTick.current = null;
        viewer.trackedEntity = undefined;
        if (sourceRef.current) viewer.dataSources.remove(sourceRef.current, true);
        const source = new Cesium.CzmlDataSource("orbits and ground");
        sourceRef.current = source;
        await viewer.dataSources.add(source);

        // 4. The head first, then the part the clock opens in. The rest come as the clock nears them.
        await source.process(scene.head);
        if (!live()) return;
        const status = scene.parts.map(() => "no");
        const tell = () => {
          if (live()) setParts(scene.parts.map((p, i) => ({ ...p, status: status[i] })));
        };
        const loadOne = (i) => {
          if (status[i] !== "no") return Promise.resolve();
          status[i] = "loading";
          tell();
          return source.process(packetsForPart(scene.parts[i], scene)).then(
            () => {
              status[i] = "loaded";
              tell();
            },
            () => {
              status[i] = "failed";
              tell();
            }
          );
        };
        // The part asked for, and any between it and what the globe already holds.
        const loadPart = (i) => Promise.all(partsNeeded(status.flatMap((s, k) => (s === "no" ? [] : [k])), i).map(loadOne));
        tell();
        await loadPart(partAt(scene.parts, scene.opens));
        if (!live()) return;

        const ground = source.entities.getById(GROUND_ID);
        const read = (name, time) => ground?.properties?.[name]?.getValue(time);
        const edges = scene.parts.map((p) => [Date.parse(p.from), Date.parse(p.to)]);
        let last = "";
        let told = 0;
        let seenSpeed = null;
        stopTick.current = viewer.clock.onTick.addEventListener((clock) => {
          const at = Cesium.JulianDate.toDate(clock.currentTime);
          const t = at.getTime();
          // A part is asked for about ten of the reader's seconds before the clock gets to it, whichever way it runs,
          // and at once when the clock is already inside it.
          const lead = Math.max(300, Math.abs(clock.multiplier) * 10) * 1000;
          edges.forEach(([from, to], i) => {
            if (status[i] !== "no") return;
            if (clock.multiplier >= 0 ? t >= from - lead && t <= to : t <= to + lead && t >= from) loadPart(i);
          });
          if (clock.multiplier !== seenSpeed) {
            seenSpeed = clock.multiplier;
            setSpeed(clock.multiplier);
          }
          // Read from the document, as it stands at the clock's instant.
          const next = {
            at: at.toISOString(),
            there: ground ? ground.isAvailable(clock.currentTime) : false,
            count: read("satellites_in_view", clock.currentTime),
            names: read("in_view", clock.currentTime),
            nearest: read("nearest", clock.currentTime),
            nearest_km: read("nearest_km", clock.currentTime),
          };
          // The clock ticks every frame; the page is told when something it shows has changed, five times a second at most.
          const key = `${next.at.slice(0, 16)}|${next.there}|${next.count}|${next.names}|${next.nearest}|${typeof next.nearest_km === "number" ? Math.round(next.nearest_km) : ""}`;
          const wall = Date.now();
          if (key !== last && wall - told >= 200) {
            last = key;
            told = wall;
            setHud(next);
          }
        });

        const ages = got.tracks.flatMap((t) => [ageOf(t).from, ageOf(t).to]).filter((x) => typeof x === "number").map(Math.abs);
        setState({
          phase: "ready",
          from: scene.from,
          to: scene.to,
          own: win.own,
          cut: win.cut,
          failed: got.failed,
          oldest: ages.length ? Math.max(...ages) : null,
          tracks: got.tracks.map((t) => {
            const up = scene.seen[t.id].filter((s) => typeof s[1] === "number");
            const best = up.reduce((m, s) => (m == null || s[1] > m[1] ? s : m), null);
            return { id: t.id, label: t.label, period: t.period_minutes, fetched: t.elements?.fetched_at ?? null, source: t.elements?.source ?? null, age: ageOf(t), fresh: t.fresh, passes: scene.visible[t.id].length, best };
          }),
          object: { name: object.name, count: object.points.length, first: object.points[0].time, last: object.points[object.points.length - 1].time, length_m: object.length_m ?? null },
          regions: regions.features.length - scene.regions_left_out,
          regions_left_out: scene.regions_left_out,
          ion: !!ion,
          mapbox: !!mapbox,
        });
      } catch (e) {
        if (live()) setState({ phase: "failed", kind: "scene", why: String(e?.message ?? e) });
      }
    })();

    return () => {
      run.current += 1;
    };
  }, [wide, choice, place, placeName, regions, attempt]);

  const onFile = useCallback(async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const got = parseGpx(await file.text());
      // So that choosing the same file again, after it was changed, reads it again.
      input.value = "";
      const left = [got.dropped ? `${got.dropped} without a time` : null, got.unplaced ? `${got.unplaced} without a position on the Earth` : null, got.repeated ? `${got.repeated} at an instant another point already has` : null].filter(Boolean);
      if (got.points.length < 2) {
        setGpxNote(`${file.name} holds ${got.points.length} track point${got.points.length === 1 ? "" : "s"} with a time${left.length ? ` (left out: ${left.join(", ")})` : ""}. A path on a clock needs at least two, so nothing was changed.`);
        return;
      }
      const read = { kind: "gpx", name: file.name, points: got.points, left };
      setGpxNote(null);
      setGpx(read);
      setChoice(read);
    } catch (err) {
      setGpxNote(`${file.name} could not be read (${String(err?.message ?? err)}).`);
    }
  }, []);

  const followEntity = useCallback((id) => {
    const viewer = viewerRef.current;
    const entity = sourceRef.current?.entities.getById(id);
    if (!viewer || viewer.isDestroyed() || !entity) return;
    viewer.trackedEntity = entity;
  }, []);

  const freeCamera = useCallback(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || viewer.isDestroyed() || !Cesium) return;
    viewer.trackedEntity = undefined;
    viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(place.longitude, place.latitude, VIEW_HEIGHT_M), duration: 1 });
  }, [place]);

  const toStart = useCallback(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    viewer.clock.currentTime = viewer.clock.startTime.clone();
  }, []);

  const setRate = useCallback((s) => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    viewer.clock.multiplier = s;
    viewer.clock.shouldAnimate = true;
  }, []);

  const ready = state.phase === "ready";
  const loaded = parts.filter((p) => p.status === "loaded").length;
  const drawnOf = ready ? state.tracks.length : 0;
  const nearestUp = hud?.nearest && typeof hud.names === "string" && hud.names.split(", ").includes(hud.nearest);
  // Whether the part of the document that holds the clock's instant has been handed to the globe.
  const partNow = hud && parts.length ? parts[partAt(parts, hud.at)] : null;

  return (
    <section ref={root} style={{ marginTop: "1rem" }} data-view="orbit-scene" data-phase={state.phase} data-parts-loaded={loaded} data-ground={choice.kind}>
      <div className="x-panel">
        <h2 className="x-h2">The object on the ground</h2>
        <div className="x-actions">
          <span className="x-seg" role="group" aria-label="The object on the ground">
            <button type="button" className={`x-btn ${choice.kind === "window" ? "on" : ""}`} aria-pressed={choice.kind === "window"} onClick={() => setChoice({ kind: "window" })}>
              The edge of the ground window, at {SPEED_KMH} km/h
            </button>
            {lines.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`x-btn ${choice.kind === "region" && choice.id === f.id ? "on" : ""}`}
                aria-pressed={choice.kind === "region" && choice.id === f.id}
                onClick={() => setChoice({ kind: "region", id: f.id })}
                title={`${km(pathLength(f.geometry.coordinates))} km, drawn on the Regions page`}
              >
                Along “{f.properties.label}”, at {SPEED_KMH} km/h
              </button>
            ))}
            {!lines.length && (
              <button type="button" className="x-btn" disabled>
                A line drawn on the Regions page
              </button>
            )}
            <button type="button" className={`x-btn ${choice.kind === "gpx" ? "on" : ""}`} aria-pressed={choice.kind === "gpx"} disabled={!gpx} onClick={() => gpx && setChoice(gpx)}>
              {gpx ? `The recording ${gpx.name}` : "A GPX file"}
            </button>
          </span>
          <label className="x-small x-muted">
            GPX file <input type="file" className="x-in" accept=".gpx,application/gpx+xml,application/xml,text/xml" onChange={onFile} data-orbit="gpx" />
          </label>
        </div>
        {!lines.length && (
          <p className="x-muted x-small">
            No line is drawn on the <Link href="/dashboard/regions" style={{ color: "var(--accent)" }}>Regions</Link> page in this browser, so there is none to move an object along. Draw one there
            with the Line tool and it is offered here.
          </p>
        )}
        {gpxNote && <p className="x-muted x-small" role="status">{gpxNote}</p>}
        <p className="x-muted x-small" data-orbit="ground-is">
          {choice.kind === "window" && (
            <>
              <strong>Stated by this page, not recorded.</strong> An object going round the edge of the ground window at {SPEED_KMH} km/h, again and again until the clock ends. Nothing was
              observed moving there. The ground window is drawn as a box {WINDOW_SIDE_M / 1000} km on a side around the place; that size is stated too, since the terrain&apos;s own cells are not
              asked for on this page.
            </>
          )}
          {choice.kind === "region" && (
            <>
              <strong>The line is drawn; the movement is stated, not recorded.</strong> An object going along the participant&apos;s line at {SPEED_KMH} km/h, there and back (round and round,
              if the line ends where it began) until the clock ends. Nothing was observed moving there.
            </>
          )}
          {choice.kind === "gpx" && (
            <>
              <strong>Recorded.</strong> {choice.name}: {choice.points.length} track points with a time, from {utc(choice.points[0].time)} to {utc(choice.points[choice.points.length - 1].time)}.
              The file was read in this browser and is not sent anywhere; only the stretch of time it covers is sent, to ask for the satellites&apos; tracks.
              {choice.left.length ? ` Left out: ${choice.left.join(", ")}.` : ""} Between two recorded points the object is drawn on a straight line.
            </>
          )}
        </p>
      </div>

      {state.phase === "loading" && <p className="x-muted" aria-live="polite">Fetching {state.what}…</p>}
      {state.phase === "failed" && state.kind === "tracks" && (
        <Refusal label="no track" blocker="satellites" needs="at least one satellite's track over the scene's clock; without one there is no orbit to put beside the ground" sentence={state.sentences.join(" ")}>
          <p className="x-small">Asked for and not had: {state.failed.map((f) => f.id).join(", ")}.</p>
          <button type="button" className="x-btn" onClick={() => setAttempt((n) => n + 1)}>
            Ask again
          </button>
        </Refusal>
      )}
      {state.phase === "failed" && state.kind !== "tracks" && (
        <Refusal label="no scene" blocker="not drawn" needs="another object on the ground, or the globe's files on this server" sentence={state.why} />
      )}

      <div ref={holder} className="x-globe" style={{ display: state.phase === "failed" ? "none" : "block" }} />

      {ready && (
        <>
          <div className="x-actions" data-orbit="camera">
            <span className="x-seg" role="group" aria-label="What the camera follows">
              <button type="button" className={`x-btn ${follow === GROUND_ID ? "on" : ""}`} aria-pressed={follow === GROUND_ID} onClick={() => followEntity(GROUND_ID)}>
                Follow the ground object
              </button>
              {state.tracks.map((t) => (
                <button key={t.id} type="button" className={`x-btn ${follow === t.id ? "on" : ""}`} aria-pressed={follow === t.id} onClick={() => followEntity(t.id)}>
                  Follow {t.label}
                </button>
              ))}
              <button type="button" className={`x-btn ${follow === "free" ? "on" : ""}`} aria-pressed={follow === "free"} onClick={freeCamera} title="Lets go of what is followed and returns to the view the scene opened with">
                Free camera
              </button>
            </span>
            <button type="button" className="x-btn" onClick={toStart}>
              Back to the start
            </button>
            <span className="x-seg" role="group" aria-label="How fast the clock runs">
              {SPEEDS.map((s) => (
                <button key={s} type="button" className={`x-btn ${speed === s ? "on" : ""}`} aria-pressed={speed === s} onClick={() => setRate(s)} title={`One second of yours is ${s >= 3600 ? `${s / 3600} hours` : `${s / 60} minutes`} of the scene's`}>
                  ×{s}
                </button>
              ))}
            </span>
          </div>

          <dl className="x-facts" data-orbit="hud" aria-live="off">
            <dt>clock</dt>
            <dd>{hud ? `${hud.at.slice(0, 10)} ${hud.at.slice(11, 19)} UTC` : "—"}</dd>
            <dt>above the object&apos;s horizon</dt>
            <dd data-orbit="in-view" data-count={typeof hud?.count === "number" ? hud.count : ""}>
              {!hud
                ? "—"
                : !hud.there
                ? "the object has no position at this instant, so nothing is counted"
                : typeof hud.count !== "number"
                ? partNow?.status === "loaded"
                  ? "not counted at this instant: it lies between the object's first or last position and the satellites' nearest sample"
                  : "not yet read: the part of the document for this instant is not loaded yet"
                : hud.count === 0
                ? `none of the ${drawnOf} satellites drawn`
                : `${hud.count} of the ${drawnOf} drawn: ${hud.names}`}
            </dd>
            <dt>nearest satellite</dt>
            <dd data-orbit="nearest">
              {hud && typeof hud.nearest_km === "number" && hud.nearest
                ? `${hud.nearest}, ${Math.round(hud.nearest_km).toLocaleString("en")} km in a straight line${nearestUp ? "" : "; it is below the horizon, so that line passes through the Earth"}`
                : "—"}
            </dd>
          </dl>

          <div className="x-scroll">
            <table className="x-table" data-orbit="parts">
              <thead>
                <tr>
                  <th>part of the document</th>
                  <th>what it holds</th>
                  <th>status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>head</td>
                  <td>the clock, the place, the ground window, {state.regions} drawn region{state.regions === 1 ? "" : "s"}, and the name of every satellite, the object and each line</td>
                  <td>Loaded</td>
                </tr>
                {parts.map((p) => (
                  <tr key={p.index} data-part={p.index} data-status={p.status}>
                    <td>part {p.index + 1}</td>
                    <td>
                      positions, counts and lines from {utc(p.from)} to {utc(p.to)}
                    </td>
                    <td>{STATUS[p.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="x-muted x-small">
            A part is handed to the globe about ten seconds of yours before the clock reaches it, and at once when you move the clock into it, together with any part between it and those already
            loaded. The parts are made in this browser from the tracks already fetched, so loading one takes an instant; a part that is not needed yet has put nothing in the globe.
          </p>

          <div className="x-scroll">
            <table className="x-table" data-orbit="tracks">
              <thead>
                <tr>
                  <th>satellite</th>
                  <th className="x-num">orbit</th>
                  <th>elements fetched</th>
                  <th className="x-num">age of the elements over this clock</th>
                  <th>within their useful age</th>
                  <th className="x-num">times above the object&apos;s horizon</th>
                  <th className="x-num">highest above the object</th>
                </tr>
              </thead>
              <tbody>
                {state.tracks.map((t) => (
                  <tr key={t.id}>
                    <td>{t.label}</td>
                    <td className="x-num">{typeof t.period === "number" ? `${t.period.toFixed(1)} min` : "not given"}</td>
                    <td>{t.fetched ? `${t.fetched.slice(0, 16).replace("T", " ")} UTC${t.source ? `, from ${t.source}` : ""}` : "not given"}</td>
                    <td className="x-num">
                      {days(t.age.from)} at the start, {days(t.age.to)} at the end
                    </td>
                    <td>
                      <span className={t.fresh ? "x-yes" : "x-no"}>{String(t.fresh)}</span>
                    </td>
                    <td className="x-num">{t.passes}</td>
                    <td className="x-num">{t.best ? `${t.best[1].toFixed(0)}° at ${utc(new Date(t.best[0] * 1000).toISOString())}` : "the object has no position on this clock"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {state.failed.length > 0 && (
            <p className="x-small" data-orbit="failed">
              <span className="x-no">Not drawn:</span> {state.failed.map((f) => `${f.id} (${f.reason})`).join("; ")}.
            </p>
          )}
          {state.own && (
            <p className="x-small" data-orbit="own-clock">
              <span className="x-no">The clock is the recording&apos;s own</span>, {utc(state.from)} to {utc(state.to)}, since the recording falls outside today&apos;s.
              {state.cut ? " The recording runs on past two days; only its first two are shown, since a track is not asked for more." : ""} The satellites&apos; positions then are carried
              from elements published now{state.oldest != null ? `, up to ${state.oldest.toFixed(1)} days from that time` : ""}. Elements are good for about a fortnight: where the table says
              they are not within their useful age, the positions are rough, and so are the instants a satellite is shown above the horizon.
            </p>
          )}
          <p className="x-muted x-small">
            The clock runs from {utc(state.from)} to {utc(state.to)}
            {state.own ? "" : ", six hours before this page was opened to eighteen after"}. Orbits are computed by the exchange&apos;s engine from each satellite&apos;s public elements, one
            sample a minute; the globe joins the samples with a curve. The object on the ground is {state.object.count.toLocaleString("en")} positions
            {state.object.length_m != null ? ` along ${km(state.object.length_m)} km` : ""}, joined by straight lines and drawn on the ellipsoid. A line to a satellite is drawn while the satellite
            is at or above the level horizon of where the object is at that instant; the instants it rises and sets are found between two samples a minute apart, so they are good to a few
            seconds. Hills are not asked, and a line does not say the satellite&apos;s sensor is looking.
            {state.regions_left_out ? ` ${state.regions_left_out} drawn region${state.regions_left_out === 1 ? " is" : "s are"} of a shape this scene does not draw.` : ""} The surface is{" "}
            {state.mapbox ? "the map service's satellite imagery over " : ""}the natural-earth picture shipped with Cesium{state.ion ? ", on Cesium ion's terrain" : ", on a smooth ellipsoid"}.
          </p>
        </>
      )}
    </section>
  );
}
