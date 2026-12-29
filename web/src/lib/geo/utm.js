/**
 * Universal Transverse Mercator on WGS 84, both ways.
 *
 * Satellite scenes come on a metre grid of one UTM zone; the terrain's cells are on a grid of
 * degrees. To say which cell a scene's pixel falls in, the pixel's metres have to become
 * degrees. This is that arithmetic and nothing else: Krüger's series to the third order of
 * the flattening, which is good to well under a millimetre inside a zone.
 *
 * A zone is given by its EPSG code: 326xx north of the equator, 327xx south (`zoneOf`).
 */

const A = 6378137;
const F = 1 / 298.257223563;
const K0 = 0.9996;
const E0 = 500000;
const N = F / (2 - F);
const RADIUS = (A / (1 + N)) * (1 + (N * N) / 4 + N ** 4 / 64);
const ALPHA = [N / 2 - (2 * N * N) / 3 + (5 * N ** 3) / 16, (13 * N * N) / 48 - (3 * N ** 3) / 5, (61 * N ** 3) / 240];
const BETA = [N / 2 - (2 * N * N) / 3 + (37 * N ** 3) / 96, (N * N) / 48 + N ** 3 / 15, (17 * N ** 3) / 480];
const DELTA = [2 * N - (2 * N * N) / 3 - 2 * N ** 3, (7 * N * N) / 3 - (8 * N ** 3) / 5, (56 * N ** 3) / 15];
const RAD = Math.PI / 180;

/** `{zone, south}` of an EPSG code such as 32736, or `null` when it is not a WGS 84 UTM zone. */
export function zoneOf(epsg) {
  const code = Number(epsg);
  if (code >= 32601 && code <= 32660) return { zone: code - 32600, south: false };
  if (code >= 32701 && code <= 32760) return { zone: code - 32700, south: true };
  return null;
}

const meridian = (zone) => (zone * 6 - 183) * RAD;

/** Degrees to metres: `{easting, northing}` in the given zone. */
export function toUtm(latitude, longitude, { zone, south }) {
  const phi = latitude * RAD;
  const lam = longitude * RAD - meridian(zone);
  const c = (2 * Math.sqrt(N)) / (1 + N);
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - c * Math.atanh(c * Math.sin(phi)));
  const xi = Math.atan2(t, Math.cos(lam));
  const eta = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let x = eta;
  let y = xi;
  for (let j = 1; j <= 3; j += 1) {
    x += ALPHA[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    y += ALPHA[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
  }
  return { easting: E0 + K0 * RADIUS * x, northing: (south ? 10000000 : 0) + K0 * RADIUS * y };
}

/** Metres to degrees: `{latitude, longitude}`. */
export function fromUtm(easting, northing, { zone, south }) {
  const xi = (northing - (south ? 10000000 : 0)) / (K0 * RADIUS);
  const eta = (easting - E0) / (K0 * RADIUS);
  let xi1 = xi;
  let eta1 = eta;
  for (let j = 1; j <= 3; j += 1) {
    xi1 -= BETA[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    eta1 -= BETA[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  let phi = chi;
  for (let j = 1; j <= 3; j += 1) phi += DELTA[j - 1] * Math.sin(2 * j * chi);
  return { latitude: phi / RAD, longitude: (meridian(zone) + Math.atan2(Math.sinh(eta1), Math.cos(xi1))) / RAD };
}
