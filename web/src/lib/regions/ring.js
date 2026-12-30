/**
 * A region's outline in a URL: `lon,lat;lon,lat;…`, six decimals (about 0.1 m), closed.
 *
 * A comparison inside a drawn region is a GET, so its outline travels in the query. Regions are
 * kept in the participant's browser (`store.js`), and the server is told only the outline of
 * the one being asked about, never its label or note.
 */

/** Most vertices an outline may carry in a URL. A drawn circle has 128. */
export const MAX_VERTICES = 300;

/** The query value for a closed ring. */
export const ringParam = (ring) => ring.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`).join(";");

/** A closed ring from a query value, or `null` when it is not one. */
export function parseRing(text) {
  if (typeof text !== "string" || !text) return null;
  const parts = text.split(";");
  if (parts.length < 3 || parts.length > MAX_VERTICES + 1) return null;
  const ring = [];
  for (const part of parts) {
    const m = /^(-?\d{1,3}(?:\.\d{1,8})?),(-?\d{1,2}(?:\.\d{1,8})?)$/.exec(part);
    if (!m) return null;
    const x = Number(m[1]);
    const y = Number(m[2]);
    if (Math.abs(x) > 180 || Math.abs(y) > 90) return null;
    ring.push([x, y]);
  }
  const [f, l] = [ring[0], ring[ring.length - 1]];
  if (f[0] !== l[0] || f[1] !== l[1]) ring.push([f[0], f[1]]);
  return ring;
}
