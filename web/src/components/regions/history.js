import { samplePoints } from "@/lib/regions/helicopter/index.js";
import { VARIABLES, dateOf, dayOf, fuseDays, greennessSamples, samplesOf } from "@/lib/regions/project";
import { greennessAt, weatherAt } from "@/lib/regions/read";

/**
 * A region's history of one quantity: read at points inside it and fused into one series.
 *
 * Weather is read once per point for a fixed span (`WEATHER_FROM` to yesterday), so every
 * period a page asks of afterwards is cut from the same answer. Points that the provider puts
 * in one grid cell give one answer, and are counted once.
 */

/** The first year of weather read. 1991 begins the climate normals of 1991 to 2020. */
export const WEATHER_FROM_YEAR = 1991;

/** The provider's grid for weather, and the greenness cells, in metres: the spacing points are laid at. */
export const SPACING_M = Object.freeze({ weather: 7800, greenness: 232 });

/** Most points a region is read at, per source. */
export const MAX_POINTS = 4;

export const yesterday = (now = new Date()) => dateOf(dayOf(now.toISOString()) - 1);

/**
 * `{variable, points, spans, cells, series, samples, failures}`. `series` is `[{day, value, low,
 * high, n}]` for weather (the mean of the points per day, and their lowest and highest) and
 * `[{day, value}]` for greenness (every reading of every point and satellite).
 */
export async function readHistory(feature, variable, { greennessYears = [], greennessPoints = 1, onProgress = () => {} } = {}) {
  const v = VARIABLES[variable];
  const source = v.source;
  // ⚠️ Greenness comes from one slow public service: a satellite's year at a point took 37 to
  // 67 s the first time it was read (30 Dec 2026), then nothing. So it is read at one point
  // unless more are asked for.
  const { points, spans } = samplePoints(feature, SPACING_M[source], source === "greenness" ? Math.min(MAX_POINTS, greennessPoints) : MAX_POINTS);
  if (source === "weather") {
    let done = 0;
    onProgress(`Reading the weather at ${points.length} point${points.length > 1 ? "s" : ""}…`);
    const parts = await Promise.all(
      points.map(async (p) => {
        const got = await weatherAt(p, `${WEATHER_FROM_YEAR}-01-01`, yesterday());
        done += 1;
        onProgress(`Read ${done} of ${points.length} point${points.length > 1 ? "s" : ""}.`);
        return got;
      })
    );
    const byCell = new Map();
    for (const part of parts) {
      const key = part.cell ? `${part.cell.latitude},${part.cell.longitude}` : String(byCell.size);
      if (!byCell.has(key)) byCell.set(key, part);
    }
    const kept = [...byCell.values()];
    const series = fuseDays(kept, v.column);
    return { variable, points, spans, cells: kept.length, cellKeys: [...byCell.keys()], series, samples: samplesOf(variable, series), failures: [] };
  }
  const parts = [];
  const failures = [];
  for (let i = 0; i < points.length; i += 1) {
    const got = await greennessAt(points[i], greennessYears, (d, t) => onProgress(`Point ${i + 1} of ${points.length}: ${d} of ${t} years and satellites read.`));
    parts.push(got);
    failures.push(...got.failures);
  }
  const series = greennessSamples(parts);
  return { variable, points, spans, cells: points.length, cellKeys: points.map((p) => p.join(",")), series, samples: samplesOf(variable, series), failures };
}
