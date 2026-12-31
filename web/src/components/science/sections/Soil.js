import Link from "next/link";
import { useMemo, useState } from "react";

import { BandsByCategory, XY } from "@/components/charts/cartesian";
import { Violin } from "@/components/charts/distribution";
import { Heatmap, Raster } from "@/components/charts/matrix";
import { Ternary } from "@/components/charts/structure";
import { Contents, Group, Heading, Panel, Spectacular, useTable } from "@/components/science/section";
import { HEAT, SEQUENTIAL, WETNESS } from "@/lib/charts/scale";
import { wavelet } from "@/lib/charts/shape";
import { gridByPlace } from "@/lib/science/derive";

/**
 * The soil: what two soil products predict of it layer by layer, how its cells differ
 * across the ground, and how a weather model's soil warms, cools, wets and dries through
 * the years and down the profile.
 *
 * ⚠️ Nothing here was measured at the place. The soil products are models trained on soil
 * samples from elsewhere; the daily soil is a weather model's own.
 */

const LAYER = { "0–7 cm": "#ececee", "7–28 cm": "#d9a441", "28–100 cm": "#c2703f", "100–255 cm": "#8a6fc7" };
const LAYERS = Object.keys(LAYER);
const PRODUCT = { SoilGrids: "#c2703f", iSDAsoil: "#6f9bd1" };
const PERIODS = [8, 16, 32, 64, 128, 256, 365, 512, 730];

export default function Soil({ tables }) {
  const bands = useTable(tables, "soilBands");
  const cells = useTable(tables, "soilCells");
  const soil = useTable(tables, "soil");

  return (
    <>
      <Contents items={[["column", "Down the profile"], ["across", "Across the ground"], ["time", "Through time"]]} />
      <Heading id="column" lede="For each property, the band each soil product gives for each layer. SoilGrids gives the 5th to 95th percentile of its prediction; iSDAsoil its mean, two standard deviations either side. Both are models trained on overlapping soil profiles, so their agreeing is not two observations agreeing.">
        Down the profile
      </Heading>
      <Group table="soilBands" state={bands} tables={tables}>
        {(t) => <Column rows={t.rows} />}
      </Group>

      <Heading id="across" lede="iSDAsoil's cells of about 112 m over the ground around the place, at two depths.">
        Across the ground
      </Heading>
      <Group table="soilCells" state={cells} tables={tables}>
        {(t) => <Across rows={t.rows} />}
      </Group>

      <Heading id="time" lede="A weather archive's soil in four layers, daily since 2012: a model's soil, pulled toward observations of the air above it. No probe is in the ground.">
        Through time
      </Heading>
      <Group table="soil" state={soil} tables={tables}>
        {(t) => <Time rows={t.rows} />}
      </Group>
    </>
  );
}

function Picker({ label, options, value, onPick }) {
  return (
    <div className="x-actions" role="group" aria-label={label} style={{ gridColumn: "1 / -1", margin: 0 }}>
      <span className="x-muted x-small">{label}</span>
      <span className="x-seg">
        {options.map((o) => (
          <button key={o} type="button" className={`x-btn ${o === value ? "on" : ""}`} onClick={() => onPick(o)} aria-pressed={o === value}>
            {o}
          </button>
        ))}
      </span>
    </div>
  );
}

export function Column({ rows }) {
  const properties = useMemo(() => [...new Set(rows.map((r) => r.property))], [rows]);
  const [picked, setPicked] = useState(null);
  const property = properties.includes(picked) ? picked : properties.includes("clay") ? "clay" : properties[0];
  const mine = rows.filter((r) => r.property === property).sort((a, b) => a.top - b.top || a.bottom - b.bottom);
  const unit = mine[0]?.unit ?? "";
  const shared = properties.filter((p) => new Set(rows.filter((r) => r.property === p).map((r) => r.product)).size === 2);
  return (
    <>
      <Picker label="property" options={properties} value={property} onPick={setPicked} />
      <Panel title={`${property}, layer by layer`} kind="bands by layer" n={[11, 159, 160]} wide note="A bar runs from the lower to the upper end of a product's band for a layer; the ring is the value the product gives. Layers run from the surface down. Click a band to open its record.">
        <BandsByCategory id="soil-column" rows={mine} category="depth" low="low" high="high" mid="mid" series="product" xLabel={`${property}${unit ? ` (${unit})` : ""}`} colors={PRODUCT} w={1000} left={110} rowHeight={30} />
      </Panel>
      <Panel title="Width of the band against depth" kind="lines" n={[162, 20]} note="How wide each product's band is, by the top of the layer.">
        <XY id="soil-width" rows={mine} layers={[{ type: "line", x: "top", y: "width", series: "product", width: 1.8 }, { type: "points", x: "top", y: "width", series: "product", r: 3.4 }]} xLabel="top of the layer (cm)" yLabel={`width of the band${unit ? ` (${unit})` : ""}`} colors={PRODUCT} zero />
      </Panel>
      <Panel title="Every property both products give" kind="bands" n={[161]} note="The top layer of each product, for the properties both carry in the same unit. Each on the axis of its own unit, so read across a row, not down a column.">
        <div style={{ display: "grid", gap: "0.4rem" }}>
          {shared.map((p) => {
            const top = rows.filter((r) => r.property === p && r.top === 0);
            return <BandsByCategory key={p} id={`soil-top-${p}`} rows={top} category="product" low="low" high="high" mid="mid" series="product" showKey={false} xLabel={`${p}${top[0]?.unit ? ` (${top[0].unit})` : ""}, ${top.map((r) => r.depth).join(" and ")}`} colors={PRODUCT} left={70} rowHeight={30} />;
          })}
        </div>
      </Panel>
    </>
  );
}

export function Across({ rows }) {
  const properties = useMemo(() => [...new Set(rows.map((r) => r.property))], [rows]);
  const [picked, setPicked] = useState(null);
  const property = properties.includes(picked) ? picked : properties.find((p) => /^Clay/i.test(p)) ?? properties[0];
  const mine = useMemo(() => rows.filter((r) => r.property === property), [rows, property]);
  // The layers of the property that is open: bedrock depth has one layer of its own, and it is not clay's.
  const depths = useMemo(() => [...new Set(mine.map((r) => r.depth))], [mine]);
  const texture = useMemo(() => {
    const find = (re) => properties.find((p) => re.test(p));
    const names = [find(/^Clay/i), find(/^Sand/i), find(/^Silt/i)];
    if (names.some((n) => !n)) return null;
    const by = (name) => new Map(rows.filter((r) => r.property === name).map((r) => [`${r.depth}|${r.east}|${r.north}`, r]));
    const [clay, sand, silt] = names.map(by);
    const points = [];
    for (const [k, c] of clay) {
      const s = sand.get(k);
      const l = silt.get(k);
      if (s && l) points.push({ a: c.value, b: s.value, c: l.value, record: c.record, color: c.depth === depths[0] ? "#d9a441" : "#c2703f", r: 2.4 });
    }
    return points;
  }, [rows, properties, depths]);
  const domain = [Math.min(...mine.map((r) => r.value)), Math.max(...mine.map((r) => r.value))];
  return (
    <>
      <Picker label="property" options={properties} value={property} onPick={setPicked} />
      {depths.map((d) => {
        const g = gridByPlace(mine.filter((r) => r.depth === d), "value");
        return (
          <Panel key={d} title={`${property}, ${d}`} kind="raster" n={[12, 13]} note="The product's value for each cell. Click nothing here: select cells in the violin to light them.">
            <Raster id={`soil-map-${d}`} values={g.values} rows={g.rows} cols={g.cols} records={g.records} ramp={SEQUENTIAL} domain={domain} label={property} w={420} width_m={g.width_m} height_m={g.height_m} />
          </Panel>
        );
      })}
      <Panel title="Width of each cell's band" kind="raster" n={[94, 20]} note={`How wide the product's band is in each cell, ${depths[0]}: where it is least sure.`}>
        {(() => {
          const g = gridByPlace(mine.filter((r) => r.depth === depths[0]), "width");
          return <Raster id="soil-width-map" values={g.values} rows={g.rows} cols={g.cols} ramp={HEAT} label="width of the band" w={420} />;
        })()}
      </Panel>
      <Panel title="The cells' values at each depth" kind="violin" n={[204]} note="The spread of the cells' values at the two depths. Click a violin to light its cells on the maps.">
        <Violin id="soil-violin" rows={mine} group="depth" value="value" yLabel={property} xLabel="layer" />
      </Panel>
      {texture && (
        <Panel title="Texture of every cell" kind="ternary" n={[236]} note="Each cell's shares of clay, sand and silt as a point in a triangle: clay at the top, sand bottom left, silt bottom right. Yellow is the upper layer, rust the lower.">
          <Ternary id="texture" points={texture} corners={["clay", "sand", "silt"]} />
        </Panel>
      )}
      <Panel title="The cells at their depths" kind="3D scatter" n={[13]} wide note={<>Drag to turn it. The <Link href="/dashboard/terrain" style={{ color: "var(--accent)" }}>Terrain</Link> page draws the soil below the surface.</>}>
        <Spectacular figure="soilVolume" rows={mine} title={property} />
      </Panel>
    </>
  );
}

export function Time({ rows }) {
  const made = useMemo(() => {
    const monthly = new Map();
    const usual = new Map();
    for (const r of rows) {
      const k = `${r.date.slice(0, 7)}|${r.layer}`;
      if (!monthly.has(k)) monthly.set(k, { x: r.date.slice(0, 7), y: r.layer, m: 0, t: 0, n: 0 });
      const c = monthly.get(k);
      if (Number.isFinite(r.moisture) && Number.isFinite(r.temperature)) {
        c.m += r.moisture;
        c.t += r.temperature;
        c.n += 1;
      }
      const u = `${r.day}|${r.layer}`;
      if (!usual.has(u)) usual.set(u, { record: `usual|${u}`, day: r.day, layer: r.layer, t: 0, m: 0, n: 0 });
      const q = usual.get(u);
      if (Number.isFinite(r.temperature) && Number.isFinite(r.moisture)) {
        q.t += r.temperature;
        q.m += r.moisture;
        q.n += 1;
      }
    }
    const cells = [...monthly.values()].filter((c) => c.n);
    const months = [...new Set(cells.map((c) => c.x))].sort();
    const last = rows[rows.length - 1]?.date.slice(0, 4);
    const top = rows.filter((r) => r.top === 0);
    let scalogram = null;
    if (top.length && top.every((r) => Number.isFinite(r.moisture))) {
      const w = wavelet(top.map((r) => r.moisture), { periods: PERIODS, steps: 110 });
      const sc = [];
      w.power.forEach((line, p) => line.forEach((v, i) => sc.push({ x: top[w.times[i]].date.slice(0, 7), y: `${PERIODS[p]} d`, value: Math.round(Math.log10(v + 1e-12) * 100) / 100 })));
      scalogram = { cells: sc, ys: [...PERIODS].reverse().map((p) => `${p} d`) };
    }
    return {
      months,
      moisture: cells.map((c) => ({ x: c.x, y: c.y, value: Math.round((c.m / c.n) * 1000) / 1000 })),
      temperature: cells.map((c) => ({ x: c.x, y: c.y, value: Math.round((c.t / c.n) * 10) / 10 })),
      usual: [...usual.values()].filter((u) => u.n).map((u) => ({ ...u, temperature: u.t / u.n, moisture: u.m / u.n })),
      recent: rows.filter((r) => r.date >= `${Number(last) - 2}-01-01`),
      top: top.filter((_, i) => i % 2 === 0),
      scalogram,
    };
  }, [rows]);
  return (
    <>
      <Panel title="Water content, depth by time" kind="depth–time section" n={[107, 106]} wide note="A column per month, a row per layer from the surface down, coloured by the month's mean water content. Rain wets the top first; the deep layer follows late and little.">
        <Heatmap id="soil-moisture-section" cells={made.moisture} xs={made.months} ys={LAYERS} ramp={WETNESS} label="water content (m³ per m³)" cell={5} rowHeight={30} left={84} xEvery={12} w={1000} />
      </Panel>
      <Panel title="Temperature, depth by time" kind="depth–time section" n={[109, 108]} wide note="The same, coloured by the month's mean temperature.">
        <Heatmap id="soil-temperature-section" cells={made.temperature} xs={made.months} ys={LAYERS} ramp={HEAT} label="temperature (°C)" cell={5} rowHeight={30} left={84} xEvery={12} w={1000} />
      </Panel>
      <Panel title="The year's wave in each layer" kind="lines" n={[109]} note="The usual temperature of each day of the year, per layer. The deeper the layer, the smaller the wave and the later its peak.">
        <XY id="soil-wave" rows={made.usual} layers={[{ type: "line", x: "day", y: "temperature", series: "layer", width: 1.8 }]} xLabel="day of the year" yLabel="usual temperature (°C)" colors={LAYER} />
      </Panel>
      <Panel title="The year's water in each layer" kind="lines" n={[106]} note="The usual water content of each day of the year, per layer.">
        <XY id="soil-water-year" rows={made.usual} layers={[{ type: "line", x: "day", y: "moisture", series: "layer", width: 1.8 }]} xLabel="day of the year" yLabel="usual water content (m³ per m³)" colors={LAYER} />
      </Panel>
      <Panel title="Water content, the last three years" kind="lines" n={[106]} wide note="Day by day. The top layer jumps with each rain and dries in days; the layers below smooth it. Drag across to select days.">
        <XY id="soil-recent" rows={made.recent} layers={[{ type: "line", x: "year", y: "moisture", series: "layer", width: 1.2 }]} xLabel="year" yLabel="water content (m³ per m³)" colors={LAYER} w={1000} h={280} />
      </Panel>
      <Panel title="Wetting and drying of the top layer" kind="phase portrait" n={[151]} note="The top layer's water content against its change since the day before. Rain lifts it in a step (the points high up); it then dries slowly along the bottom.">
        <XY id="soil-phase" rows={made.top} layers={[{ type: "points", x: "moisture", y: "moisture_change", color: "#6f9bd1", r: 1.6, opacity: 0.6 }]} xLabel="water content (m³ per m³)" yLabel="change in a day" rules={[{ y: 0 }]} />
      </Panel>
      <Panel title="Temperature and water together" kind="state space" n={[152]} note="The usual year of each layer as a loop: temperature across, water content up. The year runs round the loop.">
        <XY id="soil-state" rows={made.usual} layers={[{ type: "line", x: "temperature", y: "moisture", series: "layer", by: "day", width: 1.6 }]} xLabel="usual temperature (°C)" yLabel="usual water content (m³ per m³)" colors={LAYER} />
      </Panel>
      <Panel title="Water content by layer" kind="violin" n={[204]} note="The spread of every day's water content in each layer.">
        <Violin id="soil-layer-violin" rows={rows.filter((_, i) => i % 3 === 0)} group="layer" value="moisture" order={LAYERS} yLabel="water content (m³ per m³)" xLabel="layer" color="#6f9bd1" />
      </Panel>
      {made.scalogram && (
        <Panel title="When the top layer's water swung at each period" kind="scalogram" n={[214]} wide note="A wavelet transform of the top layer's daily water content: time across, period up, colour the strength of the swing (log scale).">
          <Heatmap id="soil-scalogram" cells={made.scalogram.cells} ys={made.scalogram.ys} ramp={HEAT} label="log₁₀ of wavelet power" cell={8.3} rowHeight={20} left={60} xEvery={12} w={1000} />
        </Panel>
      )}
    </>
  );
}
