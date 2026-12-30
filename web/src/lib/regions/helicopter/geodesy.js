/**
 * Distances, directions and areas on the WGS 84 ellipsoid.
 *
 * Everything a drawn region is measured by comes from here, so that a field's area and a
 * boundary's length are the ellipsoid's and not a flat map's.
 *
 * - Lengths and directions are Vincenty's inverse and direct solutions of the geodesic
 *   problem. They converge everywhere except for nearly antipodal points, which no drawn
 *   region has; `inverse` reports `null` there rather than a wrong number.
 * - Areas are taken in the cylindrical equal-area projection of the authalic sphere: the
 *   point (λ, φ) goes to (R_q λ, R_q sin β), where β is the authalic latitude. That projection
 *   preserves area exactly, so a polygon's area is the shoelace sum of its projected vertices.
 *   ⚠️ An edge is taken as straight in that projection, not as a geodesic. For a meridian or a
 *   parallel the two agree; for a diagonal edge of a few kilometres they differ by less than
 *   the vertices can be placed on a screen.
 *
 * Coordinates are `[longitude, latitude]` in degrees, the order GeoJSON uses. A region that
 * crosses the antimeridian or holds a pole is not handled.
 */

export const A = 6378137;
export const F = 1 / 298.257223563;
export const B = A * (1 - F);
export const E2 = F * (2 - F);
const E = Math.sqrt(E2);

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** q(φ) of the authalic latitude: sin β = q(φ) / q(90°). */
function q(phi) {
  const s = Math.sin(phi);
  return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * Math.log((1 - E * s) / (1 + E * s)));
}

const QP = q(Math.PI / 2);

/** Radius of the sphere with the ellipsoid's area. */
export const RQ = A * Math.sqrt(QP / 2);

/** sin β for a latitude in degrees. */
export const sinAuthalic = (latDeg) => q(latDeg * RAD) / QP;

/** The latitude in degrees whose authalic latitude has sine `s` (Snyder's series, error below 1e-9 degrees). */
export function latitudeOfSinAuthalic(s) {
  const beta = Math.asin(Math.max(-1, Math.min(1, s)));
  const e4 = E2 * E2;
  const e6 = e4 * E2;
  const phi =
    beta +
    (E2 / 3 + (31 * e4) / 180 + (517 * e6) / 5040) * Math.sin(2 * beta) +
    ((23 * e4) / 360 + (251 * e6) / 3780) * Math.sin(4 * beta) +
    ((761 * e6) / 45360) * Math.sin(6 * beta);
  return phi * DEG;
}

/** The shortest signed difference b − a of two longitudes, in degrees. */
export function lonDiff(a, b) {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/**
 * A plane in which area is the ellipsoid's: `[x, y]` in metres with `x = R_q (λ − λ0)` and
 * `y = R_q sin β`. `toPlane` and `fromPlane` are inverses.
 */
export function equalAreaPlane(lon0) {
  return {
    lon0,
    toPlane: ([lon, lat]) => [RQ * lonDiff(lon0, lon) * RAD, RQ * sinAuthalic(lat)],
    fromPlane: ([x, y]) => [lon0 + (x / RQ) * DEG, latitudeOfSinAuthalic(y / RQ)],
  };
}

/** Signed area of a closed ring in the equal-area plane, in m² (positive when anticlockwise). */
export function ringArea(ring) {
  if (ring.length < 3) return 0;
  let s = 0;
  let px = 0;
  let py = sinAuthalic(ring[0][1]);
  let lonPrev = ring[0][0];
  let x = 0;
  for (let i = 1; i <= ring.length; i += 1) {
    const p = ring[i % ring.length];
    x += lonDiff(lonPrev, p[0]);
    lonPrev = p[0];
    const cx = x * RAD;
    const cy = sinAuthalic(p[1]);
    s += px * cy - cx * py;
    px = cx;
    py = cy;
  }
  return (s / 2) * RQ * RQ;
}

/** Area of a polygon (outer ring less its holes), in m². */
export function polygonArea(rings) {
  if (!rings.length) return 0;
  let a = Math.abs(ringArea(rings[0]));
  for (let i = 1; i < rings.length; i += 1) a -= Math.abs(ringArea(rings[i]));
  return Math.max(0, a);
}

/**
 * Vincenty's inverse solution: the geodesic from `p` to `q`.
 * Returns `{distance, azimuth1, azimuth2}` (metres, degrees clockwise from north), or `null`
 * when the iteration does not converge (nearly antipodal points).
 */
export function inverse(p, qq) {
  const L = lonDiff(p[0], qq[0]) * RAD;
  const U1 = Math.atan((1 - F) * Math.tan(p[1] * RAD));
  const U2 = Math.atan((1 - F) * Math.tan(qq[1] * RAD));
  const sinU1 = Math.sin(U1);
  const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2);
  const cosU2 = Math.cos(U2);
  let lambda = L;
  let sinSigma = 0;
  let cosSigma = 1;
  let sigma = 0;
  let cos2Alpha = 1;
  let cos2SigmaM = 0;
  let sinLambda = 0;
  let cosLambda = 1;
  for (let iter = 0; iter < 200; iter += 1) {
    sinLambda = Math.sin(lambda);
    cosLambda = Math.cos(lambda);
    const t1 = cosU2 * sinLambda;
    const t2 = cosU1 * sinU2 - sinU1 * cosU2 * cosLambda;
    sinSigma = Math.sqrt(t1 * t1 + t2 * t2);
    if (sinSigma === 0) return { distance: 0, azimuth1: 0, azimuth2: 0 };
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cos2Alpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cos2Alpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cos2Alpha : 0;
    const C = (F / 16) * cos2Alpha * (4 + F * (4 - 3 * cos2Alpha));
    const prev = lambda;
    lambda = L + (1 - C) * F * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
    if (Math.abs(lambda - prev) < 1e-12) {
      const u2 = (cos2Alpha * (A * A - B * B)) / (B * B);
      const AA = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
      const BB = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
      const dSigma =
        BB *
        sinSigma *
        (cos2SigmaM +
          (BB / 4) * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) - (BB / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
      const distance = B * AA * (sigma - dSigma);
      const az1 = Math.atan2(cosU2 * sinLambda, cosU1 * sinU2 - sinU1 * cosU2 * cosLambda) * DEG;
      const az2 = Math.atan2(cosU1 * sinLambda, -sinU1 * cosU2 + cosU1 * sinU2 * cosLambda) * DEG;
      return { distance, azimuth1: (az1 + 360) % 360, azimuth2: (az2 + 360) % 360 };
    }
  }
  return null;
}

/** Geodesic distance in metres, or `NaN` where `inverse` does not converge. */
export const distance = (p, qq) => inverse(p, qq)?.distance ?? NaN;

/** Vincenty's direct solution: the point `s` metres from `p` along azimuth `azimuthDeg`. */
export function direct(p, azimuthDeg, s) {
  const alpha1 = azimuthDeg * RAD;
  const sinAlpha1 = Math.sin(alpha1);
  const cosAlpha1 = Math.cos(alpha1);
  const tanU1 = (1 - F) * Math.tan(p[1] * RAD);
  const cosU1 = 1 / Math.sqrt(1 + tanU1 * tanU1);
  const sinU1 = tanU1 * cosU1;
  const sigma1 = Math.atan2(tanU1, cosAlpha1);
  const sinAlpha = cosU1 * sinAlpha1;
  const cos2Alpha = 1 - sinAlpha * sinAlpha;
  const u2 = (cos2Alpha * (A * A - B * B)) / (B * B);
  const AA = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const BB = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  let sigma = s / (B * AA);
  let cos2SigmaM = 0;
  let sinSigma = 0;
  let cosSigma = 1;
  for (let iter = 0; iter < 200; iter += 1) {
    cos2SigmaM = Math.cos(2 * sigma1 + sigma);
    sinSigma = Math.sin(sigma);
    cosSigma = Math.cos(sigma);
    const dSigma =
      BB *
      sinSigma *
      (cos2SigmaM +
        (BB / 4) * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) - (BB / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
    const prev = sigma;
    sigma = s / (B * AA) + dSigma;
    if (Math.abs(sigma - prev) < 1e-12) break;
  }
  cos2SigmaM = Math.cos(2 * sigma1 + sigma);
  sinSigma = Math.sin(sigma);
  cosSigma = Math.cos(sigma);
  const tmp = sinU1 * sinSigma - cosU1 * cosSigma * cosAlpha1;
  const lat = Math.atan2(sinU1 * cosSigma + cosU1 * sinSigma * cosAlpha1, (1 - F) * Math.sqrt(sinAlpha * sinAlpha + tmp * tmp));
  const lambda = Math.atan2(sinSigma * sinAlpha1, cosU1 * cosSigma - sinU1 * sinSigma * cosAlpha1);
  const C = (F / 16) * cos2Alpha * (4 + F * (4 - 3 * cos2Alpha));
  const L = lambda - (1 - C) * F * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
  let lon = p[0] + L * DEG;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  return [lon, lat * DEG];
}

/** Length of a path of vertices along geodesics, in metres. */
export function pathLength(coords) {
  let s = 0;
  for (let i = 1; i < coords.length; i += 1) s += distance(coords[i - 1], coords[i]);
  return s;
}

/**
 * Metres per degree of longitude and of latitude at a latitude: the radii of curvature of the
 * parallel and the meridian. For laying a local grid in metres; not for measuring.
 */
export function metresPerDegree(latDeg) {
  const phi = latDeg * RAD;
  const w = Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
  const N = A / w;
  const M = (A * (1 - E2)) / (w * w * w);
  return { lon: N * Math.cos(phi) * RAD, lat: M * RAD };
}
