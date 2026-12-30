/**
 * Regions to and from a GeoJSON file.
 *
 * A file written here is a FeatureCollection that QGIS, geojson.io or any GIS opens. A file
 * read here may come from any of them: a bare Feature, a bare geometry, or a collection.
 * Features keep their own `properties`; a missing label is taken from `name` or `title`, and a
 * missing shape from the geometry. Geometries that are not a Point, a LineString, a Polygon or
 * a MultiPolygon are left out, and each one left out is said.
 */

import { newId, problems } from "./shapes.js";

const KINDS = { Point: "point", LineString: "line", Polygon: "polygon", MultiPolygon: "polygon" };

/** A FeatureCollection of `features`. */
export const toCollection = (features) => ({ type: "FeatureCollection", features });

/**
 * Regions from parsed GeoJSON (or its text). Returns `{features, skipped}`; `skipped` holds a
 * sentence for each feature that was not taken, with its position in the file.
 */
export function fromGeoJSON(input, { now = new Date().toISOString(), colour = "#f2c14e" } = {}) {
  const json = typeof input === "string" ? JSON.parse(input) : input;
  const list =
    json?.type === "FeatureCollection" ? json.features ?? [] : json?.type === "Feature" ? [json] : json?.type && json.coordinates ? [{ type: "Feature", geometry: json, properties: {} }] : null;
  if (!list) throw new Error("this is not GeoJSON: it has no FeatureCollection, Feature or geometry at the top");
  const features = [];
  const skipped = [];
  list.forEach((f, i) => {
    const kind = KINDS[f?.geometry?.type];
    if (!kind) {
      skipped.push(`feature ${i + 1}: a ${f?.geometry?.type ?? "missing"} geometry is not read`);
      return;
    }
    const p = f.properties ?? {};
    const feature = {
      type: "Feature",
      id: typeof f.id === "string" || typeof f.id === "number" ? String(f.id) : newId(),
      geometry: f.geometry,
      properties: {
        ...p,
        label: String(p.label ?? p.name ?? p.title ?? `Region ${i + 1}`).trim() || `Region ${i + 1}`,
        note: String(p.note ?? p.description ?? ""),
        tags: Array.isArray(p.tags) ? p.tags.map(String) : [],
        colour: typeof p.colour === "string" ? p.colour : typeof p.color === "string" ? p.color : colour,
        shape: ["point", "line", "polygon", "rectangle", "circle"].includes(p.shape) ? p.shape : kind,
        created: p.created ?? now,
        modified: p.modified ?? now,
      },
    };
    const wrong = problems(feature);
    if (wrong.length) {
      skipped.push(`feature ${i + 1} ("${feature.properties.label}"): ${wrong.join("; ")}`);
      return;
    }
    features.push(feature);
  });
  // Two features with one id would be one region to a map; the later is given a new id.
  const seen = new Set();
  for (const f of features) {
    if (seen.has(f.id)) f.id = newId();
    seen.add(f.id);
  }
  return { features, skipped };
}
