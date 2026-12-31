import { useMemo } from "react";

import { Timeline, XY } from "@/components/charts/cartesian";
import { BoxPlot, Densities, Violin } from "@/components/charts/distribution";
import { Calendar, Heatmap, Raster } from "@/components/charts/matrix";
import { Alluvial, Dendrogram, Parallel, UpSet, Venn } from "@/components/charts/structure";
import { Contents, Group, Heading, Panel, useTable } from "@/components/science/section";
import { DIVERGING, GREENING, SEQUENTIAL } from "@/lib/charts/scale";
import { cluster, flows, intersections, meanAbsolute, quantileOf } from "@/lib/charts/shape";
import { SEASON_NAMES, THIRDS, gridByPlace, seasonThirds, yearCurves, yearSets } from "@/lib/science/derive";
import { ecdf, qqNormal } from "@/lib/science/stats";
import { MONTH_DOMAIN } from "@/lib/science/tables";

/**
 * How green the ground has been: the record of two satellites, the shape of the year, the
 * years set beside one another, what the rain before did, the burns and what followed, and
 * the newest pictures cell by cell.
 */

const SENSOR = { Terra: "#c2703f", Aqua: "#6f9bd1" };
const THIRD_COLORS = { "lowest third": "#8a6f4a", "middle third": "#9aa35a", "highest third": "#4c9a6a" };

export default function Vegetation({ tables }) {
  const green = useTable(tables, "greenness");
  const pairs = useTable(tables, "pairs");
  const weather = useTable(tables, "weather");
  const response = useTable(tables, "response");
  const lags = useTable(tables, "lags");
  const recovery = useTable(tables, "recovery");
  const captures = useTable(tables, "captures");
  const indexMap = useTable(tables, "indexMap");
  const quality = useTable(tables, "cellQuality");
  const burns = recovery.phase === "ready" ? [...new Set(recovery.rows.map((r) => r.burn))] : null;

  return (
    <>
      <Contents items={[["record", "The record"], ["years", "Years compared"], ["rain", "Rain before"], ["agreement", "Two satellites"], ["burns", "Burns"], ["cells", "Cell by cell"]]} />

      <Heading id="record" lede="Greenness (NDVI) of the 250 m cell the place falls in, every 16 days, from MODIS on Terra since 2000 and on Aqua since 2002.">
        The record
      </Heading>
      <Group table="greenness" state={green} tables={tables}>
        {(t) => <Record rows={t.rows} />}
      </Group>

      <Heading id="years" lede="Each year as a whole: which years ran alike, how a year passed from season to season, and what was true of each rain year.">
        Years compared
      </Heading>
      {green.phase === "ready" && weather.phase === "ready" && burns ? <Years green={green.rows} weather={weather.rows} burns={burns} /> : <p className="x-muted">Reading greenness, the weather and the burns…</p>}

      <Heading id="rain" lede="Greenness against the rain that fell before it. A relation here is a relation between two columns; it does not show that the rain caused the greenness.">
        The rain before
      </Heading>
      <Group table="response" state={response} tables={tables}>
        {(t) => (
          <>
            {[32, 96].map((days) => (
              <Panel key={days} title={`Greenness against rain in the ${days} days before`} kind="scatter" n={[118, 195]} note="One point per Terra reading. Drag across to select a range of rain.">
                <XY id={`response-${days}`} rows={t.rows} layers={[{ type: "points", x: `rain_${days}`, y: "greenness", color: "#4c9a6a", r: 2.4 }]} xLabel={`rain in the ${days} days before (mm)`} yLabel="greenness (NDVI)" />
              </Panel>
            ))}
          </>
        )}
      </Group>
      <Group table="lags" state={lags} tables={tables}>
        {(t) => (
          <Panel title="Correlation at each lag" kind="correlogram" n={[210, 211]} wide note="A stem per lag of 16 days. Greenness against itself shows the year as a wave; the departure of greenness against the departure of rain shows how many days later greenness follows.">
            <XY id="lags" rows={t.rows} layers={[{ type: "spikes", x: "lag_days", y: "r", series: "pair" }]} xLabel="lag (days)" yLabel="correlation" rules={[{ y: 0, dash: "0" }]} zero w={1000} h={300} />
          </Panel>
        )}
      </Group>

      <Heading id="agreement" lede="Terra and Aqua carry the same design of instrument and read the same cell with periods eight days apart. Their agreeing shows the two read alike; it does not show either is right.">
        Two satellites on one cell
      </Heading>
      <Group table="pairs" state={pairs} tables={tables}>
        {(t) => <Agreement rows={t.rows} />}
      </Group>

      <Heading id="burns" lede="The burnt-area dataset maps, month by month, whether the 463 m cell burnt and on which day.">
        Burns, and what followed
      </Heading>
      <Group table="recovery" state={recovery} tables={tables}>
        {(t) => (
          <>
            <Panel title="Greenness around each burn" kind="lines" n={[122, 120]} wide note="Days since the burn across; one line per burn. Greenness is the reading, not its departure, so the season shows too.">
              <XY id="recovery" rows={t.rows} layers={[{ type: "line", x: "since", y: "greenness", series: "burn", width: 1.6 }, { type: "points", x: "since", y: "greenness", series: "burn", r: 2.2 }]} xLabel="days since the burn" yLabel="greenness (NDVI)" rules={[{ x: 0, label: "burn" }]} w={1000} h={300} keyTitle="burn mapped on" />
            </Panel>
            <Panel title="Departure from the usual, before and after" kind="violin" n={[204, 122]} note="Each reading's greenness less the usual for its time of year, on either side of a burn.">
              <Violin id="recovery-violin" rows={t.rows} group="side" value="anomaly" yLabel="greenness less the usual" xLabel="" />
            </Panel>
            <Panel title="Departure by days since the burn" kind="scatter" n={[122]} note="The same departures, set out by days since the burn.">
              <XY id="recovery-anomaly" rows={t.rows} layers={[{ type: "points", x: "since", y: "anomaly", series: "burn", r: 2.6 }]} xLabel="days since the burn" yLabel="greenness less the usual" rules={[{ y: 0 }, { x: 0, label: "burn" }]} />
            </Panel>
          </>
        )}
      </Group>

      <Heading id="cells" lede="Sentinel-2 captures, summed into 1,024 cells of about 112 m over the ground around the place.">
        Cell by cell
      </Heading>
      <Group table="indexMap" state={indexMap} tables={tables}>
        {(t) => <Maps rows={t.rows} />}
      </Group>
      <Group table="cellQuality" state={quality} tables={tables}>
        {(t) => {
          const clear = gridByPlace(t.rows, "clear_share");
          const spread = gridByPlace(t.rows, "spread");
          return (
            <>
              <Panel title="How often each cell was read clear" kind="raster" n={[94, 87]} note="The share of captures in which the scene classification passed the cell's pixels as clear.">
                <Raster id="clear" {...clear} ramp={SEQUENTIAL} label="share of captures clear" w={420} />
              </Panel>
              <Panel title="How much each cell's greenness varies" kind="raster" n={[94]} note="The spread (standard deviation) of each cell's greenness over every capture read. It holds the season's swing as well as any error.">
                <Raster id="spread" {...spread} ramp={SEQUENTIAL} label="spread of greenness" w={420} />
              </Panel>
            </>
          );
        }}
      </Group>
      <Group table="captures" state={captures} tables={tables}>
        {(t) => (
          <>
            <Panel title="Captures, by satellite" kind="timeline" n={[37, 250]} wide note="A tick per capture, coloured by whether its cells could be read.">
              <Timeline id="captures-timeline" rows={t.rows} lane="platform" start="year" color="read" xLabel="year" colors={{ read: "#4c9a6a", "no clear cell": "#5a5a63", "not fetched": "#d0584a" }} />
            </Panel>
            <Panel title="How clear each capture was" kind="calendar" n={[249, 87]} wide note="The share of the ground's cells read clear on each day a satellite passed; days with no capture are empty.">
              <Calendar id="captures-calendar" days={t.rows.filter((r) => r.clear != null).map((r) => ({ date: r.date, value: r.clear, record: r.record }))} ramp={SEQUENTIAL} domain={[0, 1]} label="share of cells clear" />
            </Panel>
          </>
        )}
      </Group>
    </>
  );
}

export function Record({ rows }) {
  const made = useMemo(() => {
    const terra = rows.filter((r) => r.sensor === "Terra");
    const last = terra[terra.length - 1]?.in_year;
    // The usual year as a band: the 10th to the 90th percentile of each period over the years.
    const byPeriod = new Map();
    for (const r of terra) {
      if (!Number.isFinite(r.greenness)) continue;
      const k = r.date.slice(5);
      if (!byPeriod.has(k)) byPeriod.set(k, { day: r.day, values: [] });
      byPeriod.get(k).values.push(r.greenness);
    }
    const usual = [...byPeriod.values()]
      .map((p) => {
        const s = [...p.values].sort((a, b) => a - b);
        return { record: `usual|${p.day}`, day: p.day, low: quantileOf(s, 0.1), high: quantileOf(s, 0.9), median: quantileOf(s, 0.5) };
      })
      .sort((a, b) => a.day - b.day);
    const anomalies = terra.filter((r) => r.anomaly != null).map((r) => ({ x: r.date.slice(5), y: r.in_year, value: r.anomaly, records: [r.record] }));
    const periods = [...new Set(terra.map((r) => r.date.slice(5)))].sort();
    return { terra, last, usual, anomalies, periods, ecdf: ecdf(terra.map((r) => r.greenness)).rows.map((r, i) => ({ ...r, record: `e${i}` })) };
  }, [rows]);
  return (
    <>
      <Panel title="Greenness across the record" kind="lines" n={[73]} wide note="Every reading of both satellites. A line is broken where a reading is missing: a composite flagged as cloud is left out, not joined across. Drag across to select a stretch.">
        <XY id="green-series" rows={rows} layers={[{ type: "line", x: "year", y: "greenness", series: "sensor", gap: 0.1, width: 1.1 }]} xLabel="year" yLabel="greenness (NDVI)" colors={SENSOR} w={1000} h={280} />
      </Panel>
      <Panel title="The shape of the year" kind="lines over a band" n={[117]} wide note={`The band holds the middle 80% of Terra's readings for each period of the year; the white line is their median; the faint lines are single years, and ${made.last} is in colour.`}>
        <XY
          id="green-year"
          rows={made.terra}
          layers={[
            { type: "band", x: "day", low: "low", high: "high", rows: made.usual, color: "#4c9a6a", opacity: 0.3 },
            { type: "line", x: "day", y: "greenness", series: "in_year", color: "#5a5a63", width: 0.6, opacity: 0.55, gap: 40 },
            { type: "line", x: "day", y: "median", rows: made.usual, color: "#ececee", width: 1.8 },
            { type: "line", x: "day", y: "greenness", rows: made.terra.filter((r) => r.in_year === made.last), color: "#c2703f", width: 2 },
          ]}
          xLabel="day of the year"
          yLabel="greenness (NDVI)"
          w={1000}
          h={320}
          showKey={false}
        />
      </Panel>
      <Panel title="Greenness by month" kind="box plot" n={[203, 117]} note="Both satellites' readings, by the month their period began in.">
        <BoxPlot id="green-box" rows={rows} group="month" value="greenness" order={MONTH_DOMAIN} yLabel="greenness (NDVI)" xLabel="month" color="#4c9a6a" />
      </Panel>
      <Panel title="Greenness, by satellite" kind="densities" n={[201]} note="The spread of each satellite's readings as a smoothed curve: two humps, the dry season and the wet.">
        <Densities rows={rows} group="sensor" value="greenness" xLabel="greenness (NDVI)" colors={SENSOR} />
      </Panel>
      <Panel title="Each reading's departure from the usual" kind="heat map" n={[65, 76]} wide note="Terra's readings: a column per period of the year, a row per year. Brown-red is greener than usual for that time of year, blue less green. Click a cell to open its reading.">
        <Heatmap id="green-anomaly" cells={made.anomalies} xs={made.periods} ramp={DIVERGING} domain={[-0.25, 0.25]} label="greenness less the usual" cell={24} left={50} w={1000} xEvery={2} />
      </Panel>
      <Panel title="Share of readings at or below a greenness" kind="step curve" n={[202]} note="Terra's readings in order.">
        <XY id="green-ecdf" rows={made.ecdf} layers={[{ type: "step", x: "value", y: "share", color: "#4c9a6a" }]} xLabel="greenness (NDVI)" yLabel="share at or below" />
      </Panel>
      <Panel title="Greenness by month, as violins" kind="violin" n={[204]} note="Terra's readings.">
        <Violin id="green-violin" rows={made.terra} group="month" value="greenness" order={MONTH_DOMAIN} yLabel="greenness (NDVI)" xLabel="month" color="#4c9a6a" />
      </Panel>
    </>
  );
}

export function Years({ green, weather, burns }) {
  const made = useMemo(() => {
    const terra = green.filter((r) => r.sensor === "Terra");
    const curves = yearCurves(terra, "greenness");
    const sets = yearSets(weather, terra, burns);
    const thirds = seasonThirds(terra, "greenness");
    return { tree: cluster(curves.items, meanAbsolute), left_out: curves.left_out, sets, parts: intersections(sets.sets), thirds, flows: flows(thirds, SEASON_NAMES) };
  }, [green, weather, burns]);
  const three = intersections({ "wettest third": made.sets.sets["wettest third"], "greenest third at its peak": made.sets.sets["greenest third at its peak"], "a burn was mapped": made.sets.sets["a burn was mapped"] });
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 27rem), 1fr))", gap: "1rem", alignItems: "start" }} data-group="years">
      <Panel title="Which years ran alike" kind="dendrogram" n={[245]} wide note={`Years joined by how close their greenness curves ran (the mean difference over the year's 23 periods, average linkage). The higher two years join, the less alike they were.${made.left_out.length ? ` Left out for too few readings: ${made.left_out.join(", ")}.` : ""}`}>
        <Dendrogram root={made.tree} yLabel="mean difference in greenness" />
      </Panel>
      <Panel title="A year's passage through the seasons" kind="alluvial" n={[239, 91]} wide note="For each season, the years are cut into thirds by their mean greenness. A band follows the years that pass from one third to another; a year that stays in its third runs straight.">
        <Alluvial id="thirds" data={made.flows} order={THIRDS} colors={THIRD_COLORS} />
      </Panel>
      <Panel title="What was true of each rain year" kind="UpSet" n={[248]} wide note="Each rain year (July to June) is a member of the sets that were true of it. A bar counts the years in exactly the sets its dots mark; hover for which years.">
        <UpSet data={made.parts} unit="rain years" />
      </Panel>
      <Panel title="Three of those sets" kind="Venn" n={[247]} note="The count of rain years in each part. The areas are not to scale; the numbers are the content.">
        <Venn data={three} />
      </Panel>
      <Panel title="Rain years on parallel axes" kind="parallel coordinates" n={[198]} note="One line per rain year: when it started, its rain, its mean temperature and its greenest reading.">
        <Parallel rows={made.sets.years.filter((y) => y.peak != null)} fields={[{ name: "starts", label: "starts" }, { name: "rain", label: "rain mm" }, { name: "temperature", label: "mean °C" }, { name: "peak", label: "peak NDVI" }]} color="burnt" colors={{ burnt: "#d0584a", "not burnt": "#6f9bd1" }} w={640} h={280} most={200} />
      </Panel>
    </div>
  );
}

export function Agreement({ rows }) {
  const made = useMemo(() => {
    const d = rows.map((r) => r.difference).filter(Number.isFinite);
    const bias = d.reduce((s, v) => s + v, 0) / d.length;
    const sd = Math.sqrt(d.reduce((s, v) => s + (v - bias) ** 2, 0) / (d.length - 1));
    return { bias, low: bias - 1.96 * sd, high: bias + 1.96 * sd, qq: qqNormal(d).rows.map((r, i) => ({ ...r, record: `q${i}` })) };
  }, [rows]);
  return (
    <>
      <Panel title="Difference against mean" kind="Bland–Altman" n={[219]} note="Terra less Aqua against the mean of the two. The middle line is the mean difference; the outer two hold about 95 of 100 differences if they are normal.">
        <XY id="bland" rows={rows} layers={[{ type: "points", x: "mean", y: "difference", r: 2.3 }]} xLabel="mean of the two (NDVI)" yLabel="Terra less Aqua" rules={[{ y: made.bias, label: "mean difference", dash: "0" }, { y: made.low, label: "−1.96 sd" }, { y: made.high, label: "+1.96 sd" }]} />
      </Panel>
      <Panel title="Terra against Aqua" kind="scatter with a diagonal" n={[160, 215]} note="On the dashed line the two read the same.">
        <XY id="terra-aqua" rows={rows} layers={[{ type: "points", x: "aqua", y: "terra", r: 2.3 }]} xLabel="Aqua (NDVI)" yLabel="Terra (NDVI)" rules={[{ diagonal: true }]} />
      </Panel>
      <Panel title="Are the differences normal?" kind="quantile–quantile" n={[206]} note="Each difference against the value a normal of the same mean and spread gives for its rank. On a normal they lie on the dashed line; tails that bend away are heavier than a normal's.">
        <XY id="qq" rows={made.qq} layers={[{ type: "points", x: "expected", y: "observed", r: 2 }]} xLabel="a normal's value" yLabel="difference read" rules={[{ diagonal: true }]} />
      </Panel>
      <Panel title="The difference through the record" kind="line" n={[216]} note="Terra less Aqua, pair by pair. A drift here would be one instrument ageing against the other.">
        <XY id="difference-time" rows={rows} layers={[{ type: "line", x: "year", y: "difference", width: 0.9 }]} xLabel="year" yLabel="Terra less Aqua" rules={[{ y: 0, dash: "0" }]} />
      </Panel>
    </>
  );
}

export function Maps({ rows }) {
  const captures = useMemo(() => [...new Set(rows.map((r) => r.capture))], [rows]);
  const grids = useMemo(() => captures.map((c) => ({ capture: c, ...gridByPlace(rows.filter((r) => r.capture === c), "greenness") })), [rows, captures]);
  return (
    <>
      {grids.map((g) => (
        <Panel key={g.capture} title={g.capture} kind="raster" n={[72]} note="NDVI from Sentinel-2's bands 8 and 4. A cell with no clear pixel is empty.">
          <Raster id={`map-${g.capture}`} values={g.values} rows={g.rows} cols={g.cols} records={g.records} ramp={GREENING} domain={[0.1, 0.8]} label="greenness (NDVI)" w={420} />
        </Panel>
      ))}
    </>
  );
}
