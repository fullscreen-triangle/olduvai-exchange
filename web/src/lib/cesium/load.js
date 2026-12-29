/**
 * Cesium, fetched when a reader opens a scene and not before.
 *
 * The library is served from this site's own `public/cesium/` (`scripts/copy-cesium.js`),
 * as its built script with the workers and images it asks for by address. It is loaded by
 * a script tag: nothing of it is in the pages' bundles, so a reader who never opens the
 * time scene never downloads it.
 *
 * ⚠️ No Cesium ion token is needed or set by default. Without one the globe uses the
 * low-resolution natural-earth picture shipped with the library and a smooth ellipsoid, and
 * asks no outside service for anything. `NEXT_PUBLIC_CESIUM_ION_TOKEN`, if the operator
 * enters one, adds ion's world terrain (see `components/time/TimeScene.js`).
 */

const BASE = "/cesium/";
let ready = null;

/** Resolve to the `Cesium` namespace; reject when its files are not on this server. */
export function loadCesium() {
  if (typeof window === "undefined") return Promise.reject(new Error("the globe runs in the browser only"));
  if (window.Cesium) return Promise.resolve(window.Cesium);
  if (!ready) {
    ready = new Promise((resolve, reject) => {
      window.CESIUM_BASE_URL = BASE;
      const style = document.createElement("link");
      style.rel = "stylesheet";
      style.href = `${BASE}Widgets/widgets.css`;
      document.head.append(style);
      const script = document.createElement("script");
      script.src = `${BASE}Cesium.js`;
      script.async = true;
      script.onload = () => (window.Cesium ? resolve(window.Cesium) : reject(new Error("the globe's script loaded without defining itself")));
      script.onerror = () => reject(new Error("the globe's files are not on this server"));
      document.head.append(script);
    }).catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
