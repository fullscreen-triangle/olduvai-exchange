import { useCallback, useEffect, useRef, useState } from "react";

import { loadCesium } from "@/lib/cesium/load";
import { historyPart, predictionPart } from "@/lib/czml/scene";
import { placeParam } from "@/lib/profile/store";
import { boundsOf } from "@/lib/s2/cells";

/**
 * The satellites and the ground on one clock.
 *
 * # ⭐ What the scene shows
 *
 * A globe with a clock. The satellites that sample this ground move along their orbits: the
 * two Sentinel-2 satellites whose captures the prediction rests on, and Terra and Aqua,
 * whose passes give the day's cycle of the surface. When one takes a capture, a line joins
 * it to the place. Under the globe, at the clock's instant: what was last read of the
 * ground, what had been predicted for that capture, and what is predicted for the next.
 *
 * It is drawn from one CZML document made in two parts (`lib/czml/scene.js`): the history,
 * and the prediction issued ahead, added to the same ground. Orbits are the exchange
 * engine's propagation of current public elements (`/api/orbit/tracks`).
 *
 * # ⚠️ Opened on request
 *
 * Cesium is several megabytes. It is fetched from this site when the reader presses the
 * button, and not before.
 *
 * # ⚠️ What the globe's surface is
 *
 * The natural-earth picture shipped with Cesium, on a smooth ellipsoid, and no outside
 * service. With a map token configured the satellite imagery of that map service is laid
 * over it; with a Cesium ion token, ion's terrain. The terrain that matters to the profile
 * is the cells on the Terrain page; this scene is about time and orbits.
 *
 * `out` is the capture run (`made.prediction`), `place` and `placeName` the profile's.
 */

const HOURS_BACK = 36;
const HOURS_AHEAD = 12;
const IDS = ["sentinel-2b", "sentinel-2c", "terra", "aqua"];
const n3 = (x) => (typeof x === "number" ? x.toFixed(3) : "—");

export default function TimeScene({ out, place, placeName }) {
  const holder = useRef(null);
  const viewerRef = useRef(null);
  const [state, setState] = useState({ phase: "idle" });
  const [hud, setHud] = useState(null);

  useEffect(
    () => () => {
      if (viewerRef.current && !viewerRef.current.isDestroyed()) viewerRef.current.destroy();
      viewerRef.current = null;
    },
    []
  );

  const open = useCallback(async () => {
    setState({ phase: "loading", what: "the satellites' tracks" });
    try {
      const now = Date.now();
      const from = new Date(Math.floor((now - HOURS_BACK * 3600000) / 60000) * 60000);
      const to = new Date(Math.ceil((now + HOURS_AHEAD * 3600000) / 60000) * 60000);
      const r = await fetch(`/api/orbit/tracks?ids=${IDS.join(",")}&from=${from.toISOString()}&to=${to.toISOString()}&step=60&at=${placeParam(place)}`);
      const body = await r.json();
      if (!body.ok) throw new Error(body.note ?? body.detail ?? body.reason ?? `the server answered ${r.status}`);
      const { tracks, failed } = body.data;

      setState({ phase: "loading", what: "the globe" });
      const Cesium = await loadCesium();
      const ion = process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN;
      if (ion) Cesium.Ion.defaultAccessToken = ion;

      const viewer = new Cesium.Viewer(holder.current, {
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
      const mapbox = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
      if (mapbox) {
        viewer.imageryLayers.addImageryProvider(new Cesium.MapboxStyleImageryProvider({ styleId: "satellite-v9", accessToken: mapbox }));
      }
      if (ion) viewer.scene.setTerrain(Cesium.Terrain.fromWorldTerrain());

      // The document, in two parts: what has happened, then what is predicted ahead.
      const captures = [out.newest, out.happened].filter(Boolean).map((c) => ({ time: c.time, platform: c.platform }));
      const source = new Cesium.CzmlDataSource("the ground and its satellites");
      await viewer.dataSources.add(source);
      await source.process(
        historyPart({ name: `${placeName}: satellites and the ground`, place, placeName, bounds: boundsOf(out.grid), from, to, now, tracks, rows: out.rows, captures })
      );
      const ahead = predictionPart({ issued: now, next: out.next, to, hasTrack: tracks.some((t) => t.id === out.next?.platform) });
      if (ahead.length) await source.process(ahead);

      const ground = source.entities.getById("ground");
      const read = (name, time) => {
        const p = ground?.properties?.[name];
        return p ? p.getValue(time) : undefined;
      };
      let last = "";
      viewer.clock.onTick.addEventListener((clock) => {
        const at = Cesium.JulianDate.toDate(clock.currentTime);
        const next = {
          at: at.toISOString(),
          read: read("read", clock.currentTime),
          predicted: read("predicted", clock.currentTime),
          low: read("band_low", clock.currentTime),
          high: read("band_high", clock.currentTime),
          next_low: read("next_low", clock.currentTime),
          next_high: read("next_high", clock.currentTime),
          next_predicted: read("next_predicted", clock.currentTime),
          next_due: read("next_due", clock.currentTime),
        };
        // The clock ticks every frame; the page is told once a simulated minute.
        const key = `${next.at.slice(0, 16)}|${next.read}|${next.next_predicted}`;
        if (key !== last) {
          last = key;
          setHud(next);
        }
      });

      viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(place.longitude, place.latitude - 14, 6500000),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-62), roll: 0 },
      });
      setState({ phase: "ready", tracks, failed, from: from.toISOString(), to: to.toISOString(), ion: !!ion, mapbox: !!mapbox, parts: ahead.length ? 2 : 1 });
    } catch (e) {
      if (viewerRef.current && !viewerRef.current.isDestroyed()) viewerRef.current.destroy();
      viewerRef.current = null;
      setState({ phase: "failed", why: String(e?.message ?? e) });
    }
  }, [out, place, placeName]);

  return (
    <section style={{ marginTop: "1.2rem" }} data-view="time-scene" data-phase={state.phase}>
      <h2 className="x-h2">In time: the satellites and the ground on one clock</h2>
      <p className="x-muted x-small">
        A globe with a clock, from {HOURS_BACK} hours ago to {HOURS_AHEAD} hours ahead. The satellites that sample this ground move on their orbits; a line joins one to the
        place while it takes a capture. Beneath: what the ground last read, what had been predicted for that, and what is predicted for the next capture.
      </p>
      {state.phase === "idle" && (
        <div className="x-actions">
          <button type="button" className="x-btn x-primary" onClick={open}>
            Open the time scene
          </button>
          <span className="x-muted x-small">The globe is several megabytes, fetched from this site when you open it.</span>
        </div>
      )}
      {state.phase === "loading" && <p className="x-muted" aria-live="polite">Fetching {state.what}…</p>}
      {state.phase === "failed" && (
        <p className="x-muted" aria-live="polite">
          The scene could not be opened: {state.why}.{" "}
          <button type="button" className="x-btn" onClick={open}>
            Try again
          </button>
        </p>
      )}
      <div ref={holder} className="x-globe" style={{ display: state.phase === "ready" || state.phase === "loading" ? "block" : "none" }} />
      {state.phase === "ready" && (
        <>
          <dl className="x-facts" data-time="hud" aria-live="off">
            <dt>clock</dt>
            <dd>{hud ? `${hud.at.slice(0, 10)} ${hud.at.slice(11, 16)} UTC` : "—"}</dd>
            <dt>last read</dt>
            <dd>
              {hud?.read != null ? `${n3(hud.read)} greenness over the ground` : "no capture yet inside this scene's clock"}
              {hud?.low != null ? `; predicted for that capture beforehand: ${n3(hud.low)} to ${n3(hud.high)}` : ""}
            </dd>
            <dt>next capture</dt>
            <dd>
              {hud?.next_predicted != null
                ? `due ${String(hud.next_due).slice(0, 10)} at ${String(hud.next_due).slice(11, 19)} UTC; predicted ${hud.next_low != null ? `${n3(hud.next_low)} to ${n3(hud.next_high)}` : n3(hud.next_predicted)}`
                : "no prediction stands at this instant"}
            </dd>
          </dl>
          <div className="x-scroll">
            <table className="x-table" data-time="tracks">
              <thead>
                <tr>
                  <th>satellite</th>
                  <th className="x-num">orbit</th>
                  <th>elements fetched</th>
                  <th className="x-num">age of the elements</th>
                  <th>within their useful age</th>
                  <th className="x-num">highest above the place</th>
                </tr>
              </thead>
              <tbody>
                {state.tracks.map((t) => {
                  const best = t.samples.reduce((m, s) => (s[4] > m[4] ? s : m), t.samples[0]);
                  return (
                    <tr key={t.id}>
                      <td>{t.label}</td>
                      <td className="x-num">{t.period_minutes.toFixed(1)} min</td>
                      <td>
                        {t.elements.fetched_at.slice(0, 16).replace("T", " ")} UTC, from {t.elements.source}
                      </td>
                      <td className="x-num">{Math.abs(t.age_days.to).toFixed(1)} d at the end</td>
                      <td><span className={t.fresh ? "x-yes" : "x-no"}>{String(t.fresh)}</span></td>
                      <td className="x-num">
                        {best[4].toFixed(0)}° at {new Date(best[0] * 1000).toISOString().slice(5, 16).replace("T", " ")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="x-muted x-small">
            Orbits are computed by the exchange&apos;s engine from each satellite&apos;s public elements; the two lines are kept with every track, so a
            position can be redone. The drawing joins one sample a minute with a curve; the samples are the computation. The surface is{" "}
            {state.mapbox ? "the map service's satellite imagery over " : ""}the natural-earth picture shipped with Cesium{state.ion ? ", on Cesium ion's terrain" : ", on a smooth ellipsoid"}.
            {state.failed.length ? ` Not drawn: ${state.failed.map((f) => `${f.id} (${f.reason})`).join("; ")}.` : ""}
          </p>
        </>
      )}
    </section>
  );
}
