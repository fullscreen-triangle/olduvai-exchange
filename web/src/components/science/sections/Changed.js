import Link from "next/link";
import { useMemo } from "react";

import { BandsByCategory, GroupedBars, XY } from "@/components/charts/cartesian";
import { Densities, Violin } from "@/components/charts/distribution";
import { Raster } from "@/components/charts/matrix";
import { Parallel, Treemap, UpSet } from "@/components/charts/structure";
import { Contents, Group, Heading, Panel, useTable } from "@/components/science/section";
import { ramp } from "@/lib/charts/scale";
import { intersections, nest } from "@/lib/charts/shape";
import { changeCodes } from "@/lib/science/tables";

/**
 * What the change test certified between two captures, as charts: at which block sizes, in
 * which bands, where on the ground, and how far outside what the earlier capture allows.
 *
 * The pictures of the two captures, and the choice of another pair, are on the Changes
 * page; this section draws the same answer's numbers.
 */

const TWO = ramp([[38, 38, 43], [208, 88, 74]]);
const BAND = { blue: "#6f9bd1", green: "#4c9a6a", red: "#d0584a", nir: "#d9a441" };

export default function Changed({ tables }) {
  const change = useTable(tables, "change");
  return (
    <>
      <Contents items={[["sizes", "By block size"], ["bands", "By band"], ["blocks", "The strongest blocks"]]} />
      <p style={{ maxWidth: "60rem" }}>
        The two captures side by side, and another pair to choose:{" "}
        <Link href="/dashboard/change" style={{ color: "var(--accent)" }}>
          Changes
        </Link>
        . The same test asked of greenness:{" "}
        <Link href="/dashboard/growth" style={{ color: "var(--accent)" }}>
          Growth
        </Link>
        .
      </p>
      <Heading id="sizes" lede="The test is asked of blocks from 10 m to 640 m on a side. A large block averages away noise, so a faint change over much ground is certified where no single pixel would be.">
        By block size
      </Heading>
      <Group table="change" state={change} tables={tables}>
        {(t) => <Blocks rows={t.rows} ctx={t.ctx} />}
      </Group>
    </>
  );
}

export function Blocks({ rows, ctx }) {
  const made = useMemo(() => {
    const levels = ctx.levels.map((l) => ({ ...l, size: `${l.metres} m`, share: l.tested ? (100 * l.certified) / l.tested : null }));
    const bars = levels.flatMap((l) => [{ category: l.size, series: "certified", value: l.certified, records: rows.filter((r) => r.side === l.metres).map((r) => r.record) }]);
    const shares = levels.map((l) => ({ record: `level|${l.metres}`, metres: l.metres, share: l.share, step: Math.log2(l.metres / 10) }));
    const sets = {};
    for (const r of rows) for (const b of r.band_list) (sets[b] ??= []).push(r.record);
    const strongest = [...rows].sort((a, b) => b.z - a.z).slice(0, 24).map((r, i) => ({ ...r, name: `${i + 1}. ${r.size}, ${r.band}` }));
    return { levels, bars, shares, parts: intersections(sets), strongest, maps: ctx.levels.filter((l) => l.metres >= 40).map((l) => ({ metres: l.metres, certified: l.certified, tested: l.tested, ...changeCodes(l) })) };
  }, [rows, ctx]);
  const span = ctx.side * ctx.pixel_m;
  return (
    <>
      <Panel title="Blocks certified at each size" kind="bars" n={[144, 185, 90]} note="How many blocks the test certified at each block size. Click a bar to select the listed blocks of that size.">
        <GroupedBars id="change-levels" cells={made.bars} yLabel="blocks certified" xLabel="side of a block" colors={{ certified: "#d0584a" }} />
      </Panel>
      <Panel title="Share certified, by size" kind="line" n={[185, 225]} note="Of the blocks tested at each size, the per cent certified. Each step to the right doubles the side of a block.">
        <XY id="change-share" rows={made.shares} layers={[{ type: "line", x: "step", y: "share", color: "#d0584a", width: 2 }, { type: "points", x: "step", y: "share", color: "#d0584a", r: 3.6 }]} xLabel="doublings of the side from 10 m" yLabel="per cent of tested blocks certified" zero />
      </Panel>
      {made.maps.map((m) => (
        <Panel key={m.metres} title={`Certified blocks of ${m.metres} m`} kind="raster" n={[90, 144]} note={`${m.certified.toLocaleString("en-GB")} of ${m.tested.toLocaleString("en-GB")} blocks tested at this size. Red is certified; dark was tested and not certified; empty was not tested (cloud, or no clear pixels).`}>
          <Raster id={`change-map-${m.metres}`} values={m.values} rows={m.rows} cols={m.cols} ramp={TWO} domain={[0, 1]} label="0 not certified, 1 certified" w={420} width_m={span} height_m={span} />
        </Panel>
      ))}

      <div id="bands" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>By band</h2>
        <p className="x-method" style={{ margin: 0, maxWidth: "60rem" }}>
          Four bands are tested: blue, green, red and near-infrared. Vegetation that greens darkens the red and brightens the near-infrared; bare ground that wets darkens all four.
        </p>
      </div>
      <Panel title="Which bands the listed blocks changed in" kind="UpSet" n={[248, 69]} wide note="Each listed block is a member of the set of every band it was certified in. A bar counts the blocks certified in exactly the bands its dots mark. Click a bar to select them.">
        <UpSet id="change-bands" data={made.parts} unit="blocks" recordsOf={(record) => [record]} />
      </Panel>
      <Panel title="How far out, by the band it lay furthest in" kind="violin" n={[204, 90]} note="Standard deviations beyond the interval, for the listed blocks.">
        <Violin id="change-z" rows={rows} group="band" value="z" yLabel="standard deviations beyond the interval" xLabel="band" />
      </Panel>
      <Panel title="Brighter or darker than allowed" kind="densities" n={[201]} note="The later reading of the listed blocks, by whether it lay above or below the interval.">
        <Densities rows={rows} group="way" value="after" xLabel="the later reading (reflectance)" />
      </Panel>
      <Panel title="Listed blocks by size and band" kind="treemap" n={[246]} wide note="Each block size a rectangle as large as its count of listed blocks, divided by the band it lay furthest out in.">
        <Treemap id="change-treemap" root={nest(rows, ["size", "band"])} h={300} />
      </Panel>

      <div id="blocks" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>The strongest blocks</h2>
      </div>
      <Panel title="What the earlier capture allows, and what was read" kind="bands with a reading" n={[159, 161, 90]} wide note="The 24 blocks furthest outside their interval. The bar is the interval the earlier capture allows for the block's band; the ring is what the later capture read. A ring off the end of its bar is the change. Click one to open it.">
        <BandsByCategory id="change-strongest" rows={made.strongest} category="name" low="lo" high="hi" mid="after" series="band" xLabel="reflectance" colors={BAND} w={1000} left={170} rowHeight={20} />
      </Panel>
      <Panel title="Where the listed blocks lie" kind="scatter" n={[90, 1]} note="Each listed block at its centre, coloured by the band it lay furthest out in.">
        <XY id="change-places" rows={rows} layers={[{ type: "points", x: "east", y: "north", series: "band", r: 2.6 }]} xLabel="metres east" yLabel="metres north" colors={BAND} xDomain={[0, span]} yDomain={[0, span]} h={420} />
      </Panel>
      <Panel title="The listed blocks on parallel axes" kind="parallel coordinates" n={[198]} note="Side of the block, how far out, the later reading, and how many bands it changed in. Drag along an axis to select.">
        <Parallel id="change-parallel" rows={rows} fields={[{ name: "side", label: "side m" }, { name: "z", label: "sd beyond" }, { name: "after", label: "reading" }, { name: "in_bands", label: "bands" }]} color="band" colors={BAND} w={640} h={300} />
      </Panel>
    </>
  );
}
