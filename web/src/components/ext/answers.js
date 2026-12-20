/**
 * The short answer of each item: the few figures that go in the Answer panel, above the drawing.
 *
 * ⭐ Pure, and beside the components so a test can hold them to the rule the extensions follow:
 * **a quantity is a band**. A feed returns many readings; what is printed is the lowest and the
 * highest of them and what they range over, never their mean. A mean of twenty-one grid cells
 * is a number no provider reported for any place.
 *
 * ⚠️ These bands are a spread **across space** (cells, samples), not an uncertainty about one
 * value. Each row says what it ranges over (`over`), so it is not read as "between 21 and 24 °C
 * at the field".
 *
 * A row is `{ slot, doc, low, high, unit, over }`, or `{ slot, doc, text }` for a count or a
 * word, or `{ slot, doc, yes }` for a yes or no.
 */

const finite = (xs) => xs.filter((x) => typeof x === "number" && Number.isFinite(x));

/** The lowest and highest of the finite values, or `null` when there are none. */
export function band(values) {
  const xs = finite(values);
  if (!xs.length) return null;
  return { low: Math.min(...xs), high: Math.max(...xs), n: xs.length };
}

function quantity(slot, doc, values, unit, over) {
  const b = band(values);
  if (!b) return { slot, doc, text: "not reported" };
  return { slot, doc, low: b.low, high: b.high, unit, over: `${over(b.n)}` };
}

const cellsWord = (n) => `across ${n} ${n === 1 ? "cell" : "cells"}`;

/** Conditions: the provider's grid cells around the place (`/api/feeds/weather`). */
export function conditionsAnswer(data) {
  const cells = Array.isArray(data?.cells) ? data.cells : [];
  return [
    { slot: "cells", doc: "grid cells the provider answered for", text: String(cells.length) },
    quantity("temperature", "air temperature at 2 m", cells.map((c) => c.temperature_c), "°C", cellsWord),
    quantity("relative_humidity", "relative humidity at 2 m", cells.map((c) => c.humidity_pct), "%", cellsWord),
    quantity("precipitation", "rain in the provider's current interval", cells.map((c) => c.precipitation_mm), "mm", cellsWord),
    quantity("wind_speed", "wind at 10 m", cells.map((c) => c.wind_ms), "m/s", cellsWord),
    quantity("cell_elevation", "ground height the provider gives each cell", cells.map((c) => c.elevation_m), "m", cellsWord),
  ];
}

/** Terrain: the elevation samples around the place (`/api/feeds/terrain`). */
export function terrainAnswer(data) {
  const points = Array.isArray(data?.points) ? data.points : [];
  const over = (n) => `across ${n} ${n === 1 ? "sample" : "samples"}`;
  const rows = [
    { slot: "samples", doc: "elevation samples read", text: String(points.length) },
    quantity("elevation", "ground height on the provider's model", points.map((p) => p.elevation_m), "m", over),
  ];
  if (typeof data?.relief_m === "number") {
    rows.push({ slot: "relief", doc: "highest sample minus lowest", low: data.relief_m, high: data.relief_m, unit: "m", over: "" });
  }
  if (typeof data?.distinct === "number") {
    rows.push({ slot: "distinct_heights", doc: "different heights among the samples", text: String(data.distinct) });
  }
  return rows;
}

/** Traffic: the incidents in the box around the place (`/api/feeds/traffic`). */
export function trafficAnswer(data) {
  const incidents = Array.isArray(data?.incidents) ? data.incidents : [];
  const over = (n) => `across ${n} ${n === 1 ? "incident" : "incidents"}`;
  const rows = [
    { slot: "clear", doc: "no incident reported in the box", yes: incidents.length === 0 },
    { slot: "incidents", doc: "incidents the provider reports", text: String(incidents.length) },
  ];
  if (incidents.length) {
    rows.push(quantity("delay", "delay an incident adds", incidents.map((i) => i.delay_s), "s", over));
    rows.push(quantity("length", "road an incident covers", incidents.map((i) => i.length_m), "m", over));
    rows.push({ slot: "located", doc: "incidents the provider gave a line for", text: String(incidents.filter((i) => Array.isArray(i.path)).length) });
  }
  return rows;
}

/** Satellites: what is above the place now (`/api/observe/satellites`). */
export function satellitesAnswer(data) {
  const detail = data?.detail;
  if (!detail) return [{ slot: "listed", doc: "satellites above the mask", text: "not computed" }];
  const passes = Array.isArray(detail.passes) ? detail.passes : [];
  const sky = detail.sky ?? {};
  const over = (n) => `across ${n} ${n === 1 ? "satellite" : "satellites"}`;
  const rows = [
    { slot: "above_mask", doc: `propagated satellites above ${detail.min_elevation_deg ?? "the mask"}°`, text: String(passes.length) },
    { slot: "above_horizon", doc: "propagated satellites above the horizon", text: String(sky.above_horizon ?? "not reported") },
    quantity("elevation", "angle above the horizon", passes.map((p) => p.elevation_deg), "°", over),
    quantity("range", "distance to the satellite", passes.map((p) => p.range_km), "km", over),
    { slot: "ranging", doc: "the listed satellites broadcast a ranging signal", yes: sky.ranging === true },
  ];
  if (sky.dop && typeof sky.dop.gdop === "number") {
    rows.push({ slot: "gdop", doc: "how the listed satellites are spread (a ratio, not metres; not a receiver's)", low: sky.dop.gdop, high: sky.dop.gdop, unit: "", over: "" });
  } else {
    rows.push({ slot: "gdop", doc: "how the listed satellites are spread", text: "no geometry: fewer than four above the mask, or a degenerate arrangement" });
  }
  if (typeof sky.stale_elements === "number" && sky.stale_elements > 0) {
    rows.push({ slot: "stale_elements", doc: `listed satellites propagated from elements older than ${sky.max_useful_age_days} days`, text: String(sky.stale_elements) });
  }
  return rows;
}

/** A number as the extensions print one: up to four significant figures, no trailing zeros. */
export function num(x) {
  if (!Number.isFinite(x)) return "—";
  if (x === 0) return "0";
  const a = Math.abs(x);
  if (a >= 10000 || a < 0.001) return x.toExponential(2);
  return String(Number(x.toPrecision(4)));
}
