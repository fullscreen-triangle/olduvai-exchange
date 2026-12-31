import Link from "next/link";
import { useMemo } from "react";

import { GroupedBars, Timeline, XY } from "@/components/charts/cartesian";
import { BoxPlot, Densities, Violin } from "@/components/charts/distribution";
import { Heatmap } from "@/components/charts/matrix";
import { SkyPlot } from "@/components/charts/polar";
import { Treemap } from "@/components/charts/structure";
import { Contents, Group, Heading, Panel, Spectacular, useTable } from "@/components/science/section";
import { SEQUENTIAL } from "@/lib/charts/scale";
import { nest } from "@/lib/charts/shape";
import { barsBy, cellsBy } from "@/lib/science/derive";
import { MONTH_DOMAIN } from "@/lib/science/tables";

/**
 * The satellites that read this ground: where they stand in the place's sky, when they are
 * above its horizon, the tracks they draw over the Earth, how far they are, how well they
 * keep their orbits' repeats, and where the sun stood when they took their pictures.
 *
 * Positions are computed from published orbital elements by the exchange's engine. A
 * satellite above the horizon is not a satellite looking: that is not in the elements.
 */

const SAT = { "Sentinel-2A": "#8a8a94", "Sentinel-2B": "#c2703f", "Sentinel-2C": "#6f9bd1", Terra: "#4c9a6a", Aqua: "#d0584a" };
const PLATFORM = { "sentinel-2a": "#8a8a94", "sentinel-2b": "#c2703f", "sentinel-2c": "#6f9bd1" };
const SKY = { "below the level horizon": "#3a3a42", "above the level horizon": "#ececee", "clear of the ground": "#4c9a6a", "behind the ground": "#d0584a", "undecided against the ground": "#d9a441" };

export default function Passes({ tables }) {
  const tracks = useTable(tables, "tracks");
  const passes = useTable(tables, "passes");
  const horizon = useTable(tables, "horizon");
  const captures = useTable(tables, "captures");
  const events = useTable(tables, "events");

  return (
    <>
      <Contents items={[["sky", "In the sky"], ["passes", "Passes"], ["tracks", "Over the Earth"], ["captures", "Captures"], ["coverage", "Coverage"]]} />
      <p style={{ maxWidth: "60rem" }}>
        The same satellites, with objects on the ground, on one clock and a globe:{" "}
        <Link href="/dashboard/orbits" style={{ color: "var(--accent)" }}>
          Orbits and ground
        </Link>
        .
      </p>

      <Heading id="sky" lede="Five satellites through today (UTC), one sample every 30 seconds.">
        In the sky of the place
      </Heading>
      <Group table="tracks" state={tracks} tables={tables}>
        {(t) => <Sky rows={t.rows} horizon={horizon.phase === "ready" ? horizon.rows : null} />}
      </Group>

      <Heading id="passes" lede="Each stretch a satellite stays above the level horizon of the place.">
        Passes
      </Heading>
      <Group table="passes" state={passes} tables={tables}>
        {(t) => (
          <>
            <Panel title="When each satellite is up" kind="timeline" n={[24]} wide note="A bar from rising to setting, in hours from the start of today (UTC). Click a pass to open it.">
              <Timeline id="passes-timeline" rows={t.rows} lane="satellite" start="rise" end="set" xLabel="hours from 00:00 UTC" colors={SAT} />
            </Panel>
            <Panel title="How high each pass rises" kind="scatter" n={[24, 23]} note="The greatest height of each pass against the bearing at which the satellite rose.">
              <XY id="passes-height" rows={t.rows} layers={[{ type: "points", x: "rise_azimuth", y: "highest", series: "satellite", r: 4 }]} xLabel="bearing at rising (°)" yLabel="greatest height (°)" colors={SAT} />
            </Panel>
            <Panel title="Minutes above the horizon" kind="box plot" n={[203, 24]} note="How long the passes of each satellite last.">
              <BoxPlot id="passes-minutes" rows={t.rows} group="satellite" value="minutes" yLabel="minutes above the level horizon" xLabel="satellite" />
            </Panel>
          </>
        )}
      </Group>

      <Heading id="captures" lede="Every Sentinel-2 capture of the place since 2022, as its own record states it.">
        Captures
      </Heading>
      <Group table="captures" state={captures} tables={tables}>
        {(t) => <Captures rows={t.rows} />}
      </Group>

      <Heading id="coverage" lede="Every reading the exchange holds that was made at intervals: what was read, and when. The daily archives are left out.">
        Coverage
      </Heading>
      <Group table="events" state={events} tables={tables}>
        {(t) => (
          <>
            <Panel title="One tick per reading" kind="event raster" n={[250, 37]} wide note="Time across, source down. Gaps are stretches with no reading.">
              <Timeline id="events-raster" rows={t.rows} lane="source" start="year" xLabel="year" left={190} />
            </Panel>
            <Panel title="Readings added in each year" kind="stacked bars" n={[235, 187]} wide note="Counts of readings by year, split by what was read. It shows what there was to read, not what was right.">
              <GroupedBars id="events-years" cells={barsBy(t.rows, "in_year", "source")} stacked yLabel="readings" xLabel="year" w={1000} every={2} />
            </Panel>
            <Panel title="Readings by source and year" kind="treemap" n={[246]} wide note="Each source a rectangle as large as its count of readings, divided by year. Click a rectangle to select its readings.">
              <Treemap id="events-treemap" root={nest(t.rows, ["source", "in_year"])} />
            </Panel>
            <Panel title="Readings by month and year" kind="heat map of counts" n={[249, 236]} note="How many readings fall in each month of each year.">
              <Heatmap id="events-months" cells={cellsBy(t.rows, "month", "in_year")} xs={MONTH_DOMAIN} ramp={SEQUENTIAL} label="readings" cell={22} left={50} />
            </Panel>
          </>
        )}
      </Group>
    </>
  );
}

export function Sky({ rows, horizon }) {
  const made = useMemo(() => {
    const up = rows.filter((r) => r.elevation >= 0);
    return {
      up,
      points: up.map((r) => ({ bearing: r.azimuth, elevation: r.elevation, series: r.satellite, record: r.record, t: r.unix })),
      upRows: up.map((r) => ({ ...r, pass: r.satellite })),
      every: rows.filter((_, i) => i % 2 === 0),
    };
  }, [rows]);
  return (
    <>
      <Panel title="The sky from the place" kind="sky plot" n={[23, 25]} note="Straight overhead at the centre, the level horizon at the rim, north up. The grey ring at the rim is the ground's horizon: its upper end shaded, its lower end dashed. A satellite inside the shaded ring may be behind the ground.">
        <SkyPlot id="skyplot" points={made.points} horizon={horizon} join={90} colors={SAT} />
      </Panel>
      <Panel title="Height above the horizon through the day" kind="lines" n={[24, 28]} note="Every sample; below zero the satellite is under the level horizon.">
        <XY id="elevation" rows={made.every} layers={[{ type: "line", x: "hours", y: "elevation", series: "satellite", width: 0.9 }]} xLabel="hours from 00:00 UTC" yLabel="height above the level horizon (°)" rules={[{ y: 0, dash: "0" }]} colors={SAT} />
      </Panel>
      <Panel title="Against the ground's horizon" kind="scatter over a band" n={[25]} wide note="Samples above the level horizon: bearing across, height up, coloured by whether the ground is in the way. The band is the ground's horizon.">
        <XY
          id="obstructed"
          rows={made.up}
          layers={[...(horizon ? [{ type: "band", x: "bearing", low: "low", high: "high", rows: horizon, color: "#8a8a94", opacity: 0.35 }] : []), { type: "points", x: "azimuth", y: "elevation", series: "sky", r: 2.2 }]}
          xLabel="bearing (° clockwise from north)"
          yLabel="height above the level horizon (°)"
          colors={SKY}
          w={1000}
          h={300}
        />
      </Panel>
      <Panel title="Distance while above the horizon" kind="lines" n={[28]} note="The straight-line distance from the place, during passes. A line is broken between passes.">
        <XY id="range" rows={made.up} layers={[{ type: "line", x: "hours", y: "range", series: "satellite", gap: 0.05, width: 1.6 }]} xLabel="hours from 00:00 UTC" yLabel="distance (km)" colors={SAT} />
      </Panel>
      <Panel title="Rate of change of the distance" kind="lines" n={[28, 29]} note="Negative while a satellite comes closer, positive as it leaves, zero at its nearest. A received signal's frequency would shift by this rate over the speed of light; no signal is received here.">
        <XY id="range-rate" rows={made.up} layers={[{ type: "line", x: "hours", y: "range_rate", series: "satellite", gap: 0.05, width: 1.6 }]} xLabel="hours from 00:00 UTC" yLabel="km per second" rules={[{ y: 0, dash: "0" }]} colors={SAT} />
      </Panel>

      <div id="tracks" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>Over the Earth</h2>
      </div>
      <Panel title="The point under each satellite" kind="ground track" n={[22]} wide note="Longitude across, latitude up, one line per satellite in the order of time; a line is broken where it crosses the date line.">
        <XY id="ground-track" rows={made.every} layers={[{ type: "line", x: "longitude", y: "latitude", series: "satellite", by: "unix", gap: 90, width: 0.9 }]} xLabel="longitude (°)" yLabel="latitude (°)" xDomain={[-180, 180]} yDomain={[-90, 90]} colors={SAT} w={1000} h={420} />
      </Panel>
      <Panel title="Height of each satellite" kind="violin" n={[204, 21]} note="The heights above the ellipsoid through the day: an orbit is not a circle about a sphere.">
        <Violin id="altitude" rows={made.every} group="satellite" value="altitude" yLabel="height (km)" xLabel="satellite" />
      </Panel>
      <Panel title="The engine's height against the page's" kind="scatter with a diagonal" n={[231]} note="A satellite's height above the horizon, by the exchange's engine and by the page from the point under it. Two computations of one thing; their agreeing is not a second observation.">
        <XY id="equivalence" rows={made.every.filter((_, i) => i % 3 === 0)} layers={[{ type: "points", x: "elevation", y: "elevation_here", color: "#c2703f", r: 1.6 }]} xLabel="the engine's (°)" yLabel="the page's (°)" rules={[{ diagonal: true }]} />
      </Panel>
      <Panel title="The orbits in space" kind="3D scatter" n={[21, 40]} wide note="Positions in the Earth-fixed frame, in kilometres. Drag to turn it.">
        <Spectacular figure="orbit3d" rows={made.every} title="Orbits" />
      </Panel>
    </>
  );
}

export function Captures({ rows }) {
  const made = useMemo(() => {
    const sun = rows.filter((r) => Number.isFinite(r.sun_elevation) && Number.isFinite(r.sun_azimuth)).map((r) => ({ bearing: r.sun_azimuth, elevation: r.sun_elevation, series: `${["Jan–Mar", "Apr–Jun", "Jul–Sep", "Oct–Dec"][Math.floor((Number(r.date.slice(5, 7)) - 1) / 3)]}`, record: r.record, t: 0 }));
    return { sun, gaps: rows.filter((r) => r.gap != null), repeats: rows.filter((r) => r.repeat_off != null) };
  }, [rows]);
  return (
    <>
      <Panel title="Where the sun stood at each capture" kind="sky plot" n={[60]} note="The sun's bearing and height as each capture's own record gives them, at about 08:07 UTC. Through the year the sun climbs and swings from north-east to east.">
        <SkyPlot id="sun" points={made.sun} label="the sun at each capture" />
      </Panel>
      <Panel title="Seconds off the orbit's repeat" kind="scatter" n={[36]} note="Each capture against the instant a whole number of the orbit's ten-day repeats after the same satellite's capture before. The satellites keep it to seconds.">
        <XY id="repeat" rows={made.repeats} layers={[{ type: "points", x: "year", y: "repeat_off", series: "platform", r: 2.4 }]} xLabel="year" yLabel="seconds off the repeat" rules={[{ y: 0, dash: "0" }]} colors={PLATFORM} />
      </Panel>
      <Panel title="Days between one capture and the next" kind="densities" n={[27, 201]} note="By the satellite that took the later one.">
        <Densities rows={made.gaps} group="platform" value="gap" xLabel="days since the capture before" colors={PLATFORM} />
      </Panel>
      <Panel title="Seconds off the repeat, by satellite" kind="violin" n={[204, 36]} note="The spread of each satellite's misses.">
        <Violin id="repeat-violin" rows={made.repeats} group="platform" value="repeat_off" yLabel="seconds off the repeat" xLabel="satellite" />
      </Panel>
      <Panel title="Cloud over the tile, by month" kind="box plot" n={[87, 203]} note="Cloud over the whole tile as the catalogue of captures states it.">
        <BoxPlot id="cloud-box" rows={rows} group="month" value="cloud" order={MONTH_DOMAIN} yLabel="cloud over the tile (%)" xLabel="month" color="#6f9bd1" />
      </Panel>
      <Panel title="Captures by year and satellite" kind="grouped bars" n={[234, 233]} note="Bars side by side, one per satellite.">
        <GroupedBars id="captures-bars" cells={barsBy(rows, "in_year", "platform")} yLabel="captures" xLabel="year" colors={PLATFORM} />
      </Panel>
    </>
  );
}
