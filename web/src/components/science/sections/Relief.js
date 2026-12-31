import Link from "next/link";
import { useMemo } from "react";

import { XY } from "@/components/charts/cartesian";
import { BoxPlot, Densities } from "@/components/charts/distribution";
import { Raster, Vectors } from "@/components/charts/matrix";
import { BearingPlot, Rose } from "@/components/charts/polar";
import { Contents, Group, Heading, Panel, Spectacular, useTable } from "@/components/science/section";
import { HEAT, RELIEF, ramp } from "@/lib/charts/scale";
import { coarser, downhill, gridOf, levelsOf, roseOf } from "@/lib/science/derive";
import { ecdf } from "@/lib/science/stats";

/**
 * The shape of the ground: heights with lines of equal height, shading, slope as a band,
 * the way cells face, the way the ground falls, profiles across it, the horizon from the
 * place, and how alike heights are by distance.
 */

const GREY = ramp([[20, 20, 24], [90, 90, 96], [235, 235, 238]]);
const FACES = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west", "undecided"];

export default function Relief({ tables, place }) {
  const terrain = useTable(tables, "terrain");
  const horizon = useTable(tables, "horizon");
  const variogram = useTable(tables, "variogram");

  return (
    <>
      <Contents items={[["heights", "Heights"], ["slope", "Slope and facing"], ["profiles", "Profiles"], ["horizon", "Horizon"], ["distance", "By distance"]]} />

      <Heading id="heights" lede="Each cell's height is a band, 4 m either side of what the elevation model states. Maps are coloured by the middle of the band; the band itself is in the record that opens when a cell is selected.">
        Heights
      </Heading>
      <Group table="terrain" state={terrain} tables={tables}>
        {(t) => <Heights t={t} place={place} />}
      </Group>

      <Heading id="horizon" lede="The greatest angle the ground rises to along each bearing, seen from two metres above the place. Only the ground inside the window is looked at, and each height is a band, so the horizon is a band too.">
        Horizon from the place
      </Heading>
      <Group table="horizon" state={horizon} tables={tables}>
        {(t) => (
          <>
            <Panel title="The horizon round the compass" kind="polar band" n={[15]} note="The shaded ring runs from the lower to the upper end of the horizon's height at each bearing.">
              <BearingPlot series={[{ name: "horizon's height", points: t.rows.map((b) => ({ bearing: b.bearing, low: Math.max(0, b.low ?? 0), high: b.high, value: b.high })) }]} unit="°" label="the horizon round the compass" />
            </Panel>
            <Panel title="The same, unrolled" kind="band" n={[15]} note="Bearing across, height of the horizon up: the band between its two ends.">
              <XY id="horizon-band" rows={t.rows} layers={[{ type: "band", x: "bearing", low: "low", high: "high" }, { type: "line", x: "bearing", y: "high" }, { type: "line", x: "bearing", y: "low", color: "#6f9bd1" }]} xLabel="bearing (° clockwise from north)" yLabel="height above level (°)" rules={[{ y: 0 }]} />
            </Panel>
          </>
        )}
      </Group>

      <Heading id="distance" lede="How unlike two cells' heights are, by how far apart they lie. A curve that keeps rising means the ground has no scale within the window at which it levels off.">
        Heights by distance
      </Heading>
      <Group table="variogram" state={variogram} tables={tables}>
        {(t) => (
          <Panel title="Variogram of the heights" kind="lines" n={[212]} wide note="Half the mean squared difference of the middle heights, along rows and along columns.">
            <XY id="variogram" rows={t.rows} layers={[{ type: "line", x: "distance", y: "half_squared", series: "direction", width: 2 }, { type: "points", x: "distance", y: "half_squared", series: "direction", r: 2.6 }]} xLabel="distance apart (m)" yLabel="half the mean squared difference (m²)" w={1000} h={300} zero />
          </Panel>
        )}
      </Group>
    </>
  );
}

export function Heights({ t, place }) {
  const rows = t.rows;
  const cell = t.ctx.cell;
  const grids = useMemo(() => {
    const height = gridOf(rows, "height");
    const R = height.rows;
    const C = height.cols;
    const here = rows.find((r) => r.row === Math.floor(R / 2) && r.col === Math.floor(C / 2));
    return {
      height,
      shade: gridOf(rows, "shade"),
      slope: gridOf(rows, "slope"),
      slopeHigh: gridOf(rows, "slope_high"),
      rugged: gridOf(rows, "rugged"),
      down: downhill(height.values, R, C, cell.east_m, cell.north_m),
      width_m: C * cell.east_m,
      height_m: R * cell.north_m,
      mark: here ? { row: here.row, col: here.col } : null,
      across: rows.filter((r) => r.row === Math.floor(R / 2)),
      up: rows.filter((r) => r.col === Math.floor(C / 2)),
    };
  }, [rows, cell]);
  const rose = useMemo(() => roseOf(rows.filter((r) => r.aspect != null), "aspect", (r) => (r.slope_low >= 2 ? "least slope 2° or more" : "least slope under 2°")), [rows]);
  const hypsometry = useMemo(() => ecdf(rows.map((r) => r.height)).rows.filter((_, i) => i % 16 === 0).map((r, i) => ({ ...r, record: `h${i}` })), [rows]);
  const levels = useMemo(() => [1, 2, 4].map((by) => ({ by, ...coarser(grids.height.values, grids.height.rows, grids.height.cols, by) })), [grids]);
  const dims = { width_m: grids.width_m, height_m: grids.height_m };
  void place;

  return (
    <>
      <Panel title="Heights, with lines every 5 m" kind="raster with contours" n={[2, 4]} note="The ring marks the cell the place falls in. Lines join cells of equal middle height.">
        <Raster id="map-height" {...grids.height} ramp={RELIEF} levels={levelsOf(grids.height.values, 5)} label="middle of the height band (m)" mark={grids.mark} {...dims} />
      </Panel>
      <Panel title="Shaded relief" kind="raster" n={[5]} note="Lit from the north-west, half way up the sky, on the middle heights. It shows shape; it is not a reading.">
        <Raster id="map-shade" {...grids.shade} ramp={GREY} domain={[0.45, 0.95]} label="brightness" mark={grids.mark} {...dims} />
      </Panel>
      <Panel title="The way the ground falls" kind="vector field" n={[96]} note="An arrow points downhill and is as long as the fall, from the middle heights. The terrain extension's own decision on drainage is in each cell's record: it decides only where neighbours' bands do not overlap.">
        <Vectors east={grids.down.east} north={grids.down.north} rows={grids.height.rows} cols={grids.height.cols} step={5} under={grids.height.values} ramp={RELIEF} label="downhill direction" />
      </Panel>
      <Panel title="Ruggedness" kind="raster" n={[9]} note="Riley's index: how much a cell's middle height differs from its eight neighbours'.">
        <Raster id="map-rugged" {...grids.rugged} ramp={HEAT} label="ruggedness (m)" {...dims} />
      </Panel>

      <div id="slope" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>Slope and facing</h2>
        <p className="x-method" style={{ margin: 0, maxWidth: "60rem" }}>
          A slope is a difference of heights, so it is a band. With heights known to 4 m either side and cells of about 30 m, a flat cell&apos;s slope lies anywhere up to about 8°, and which way most cells face is not decided.
        </p>
      </div>
      <Panel title="Slope of the middle heights" kind="raster" n={[6]} note="One admissible slope per cell, not the answer: the two ends of each cell's slope are beside it.">
        <Raster id="map-slope" {...grids.slope} ramp={HEAT} label="slope (°)" {...dims} />
      </Panel>
      <Panel title="Greatest slope the bands allow" kind="raster" n={[6, 20]} note="The upper end of each cell's slope band.">
        <Raster id="map-slope-high" {...grids.slopeHigh} ramp={HEAT} label="greatest slope (°)" {...dims} />
      </Panel>
      <Panel title="Which way cells face" kind="rose" n={[7]} note={`Only the ${rows.filter((r) => r.aspect != null).length.toLocaleString("en-GB")} cells whose bands rule out a level cell. A wedge's area is its count.`}>
        <Rose id="rose-faces" sectors={rose.sectors} width={rose.width} label="cells by the bearing they face" />
      </Panel>
      <Panel title="Greatest slope the bands allow, by facing" kind="box plot" n={[203, 7]} note="For each facing, the upper end of the cells' slope bands. “Undecided” holds the cells that may be level.">
        <BoxPlot id="box-faces" rows={rows.filter((r) => r.faces !== "edge")} group="faces" value="slope_high" order={FACES} yLabel="greatest slope the bands allow (°)" xLabel="faces" />
      </Panel>

      <div id="profiles" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>Profiles and distributions</h2>
      </div>
      <Panel title="West to east through the place" kind="line with band" n={[10]} wide note="Heights along the row of cells through the place: the band of each height, and its middle.">
        <XY id="transect-east" rows={grids.across} layers={[{ type: "band", x: "east", low: "low", high: "high" }, { type: "line", x: "east", y: "height", color: "#ececee" }]} xLabel="metres east of the window's west edge" yLabel="height (m)" w={1000} h={240} />
      </Panel>
      <Panel title="South to north through the place" kind="line with band" n={[10]} wide note="Heights along the column of cells through the place.">
        <XY id="transect-north" rows={grids.up} layers={[{ type: "band", x: "north", low: "low", high: "high" }, { type: "line", x: "north", y: "height", color: "#ececee" }]} xLabel="metres north of the window's south edge" yLabel="height (m)" w={1000} h={240} />
      </Panel>
      <Panel title="How much ground lies below each height" kind="step curve" n={[202]} note="The share of cells whose middle height is at or below a height.">
        <XY id="hypsometry" rows={hypsometry} layers={[{ type: "step", x: "value", y: "share" }]} xLabel="height (m)" yLabel="share of cells at or below" />
      </Panel>
      <Panel title="Heights, smoothed" kind="density" n={[201]} note="The spread of the middle heights as a smoothed curve; the kernel's width is Silverman's rule of thumb.">
        <Densities rows={rows} value="height" xLabel="height (m)" />
      </Panel>
      {levels.map((l) => (
        <Panel key={l.by} title={`The same ground in cells of ${l.by} × ${l.by}`} kind="raster" n={[19, 185]} note={`Means of blocks of ${l.by * l.by} cell${l.by > 1 ? "s" : ""}, about ${Math.round(cell.east_m * l.by)} m across.`}>
          <Raster id={`level-${l.by}`} values={l.values} rows={l.rows} cols={l.cols} ramp={RELIEF} domain={[Math.min(...grids.height.values.filter(Number.isFinite)), Math.max(...grids.height.values.filter(Number.isFinite))]} label="mean height (m)" {...dims} w={l.by === 1 ? 480 : 480} />
        </Panel>
      ))}
      <Panel title="The ground as points in space" kind="3D scatter" n={[3]} wide note={<>Drag to turn it. The <Link href="/dashboard/terrain" style={{ color: "var(--accent)" }}>Terrain</Link> page draws the same ground as a surface, with the soil below it.</>}>
        <Spectacular figure="terrain3d" rows={rows} title="The ground" />
      </Panel>
    </>
  );
}
