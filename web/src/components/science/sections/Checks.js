import Link from "next/link";
import { useMemo, useState } from "react";

import { GroupedBars, XY } from "@/components/charts/cartesian";
import { BoxPlot, Densities, Violin } from "@/components/charts/distribution";
import { Heatmap } from "@/components/charts/matrix";
import { Tree, UpSet } from "@/components/charts/structure";
import { Contents, Group, Heading, Panel, Spectacular, useTable } from "@/components/science/section";
import { SEQUENTIAL } from "@/lib/charts/scale";
import { intersections, nest } from "@/lib/charts/shape";
import { barsBy, cellsBy } from "@/lib/science/derive";
import { qqNormal } from "@/lib/science/stats";

/**
 * Whether the exchange's own answers held, and what they rest on.
 *
 * The first half holds every past forecast of greenness to the reading that then came. The
 * second half follows each reason's answer back to the instruments under it.
 */

const HIT = { within: "#4c9a6a", below: "#6f9bd1", above: "#d0584a" };
const ROLE = { stated: "#5a5a63", reading: "#ececee", derived: "#d9a441", estimated: "#c2703f" };

export default function Checks({ tables }) {
  const check = useTable(tables, "check");
  const slots = useTable(tables, "slots");
  const ancestry = useTable(tables, "ancestry");
  const rests = useTable(tables, "rests");

  return (
    <>
      <Contents items={[["held", "Did the bands hold?"], ["misses", "The misses"], ["rests", "What answers rest on"]]} />
      <Heading id="held" lede={<>The reason “vegetation ahead” gives a band for greenness some days ahead. Here it is asked again for every past reading, with only what was known that day, and each band is held to the greenness that was then read. The reason itself is on the <Link href="/dashboard/reasons" style={{ color: "var(--accent)" }}>Reasons</Link> page. Running it reads every year of its sources, so the first time takes a while.</>}>
        Did the bands hold?
      </Heading>
      <Group table="check" state={check} tables={tables}>
        {(t) => <Held rows={t.rows} />}
      </Group>

      <Heading id="rests" lede="Each reason's answer followed back, slot by slot, to the instruments under it. Two estimates that end in one instrument are one observation read two ways.">
        What answers rest on
      </Heading>
      <Group table="slots" state={slots} tables={tables}>
        {(t) => (
          <>
            <Panel title="Reasons, roles and slots" kind="tree" n={[244]} wide note="Each reason divides into the roles its slots play, and each role into its slots. A dot's size is its count of slots.">
              <Tree id="slots-tree" root={nest(t.rows, ["reason", "role", "slot"])} maxDepth={3} rowHeight={15} />
            </Panel>
            <Panel title="Slots by steps from a source" kind="stacked bars" n={[170]} note="How many slots stand at each number of steps from a source, by role.">
              <GroupedBars id="slots-steps" cells={barsBy(t.rows, "steps", "role")} stacked yLabel="slots" xLabel="steps from a source" colors={ROLE} />
            </Panel>
            <Panel title="Instruments under a slot, by role" kind="box plot" n={[203, 168]} note="How many instruments a slot's value rests on.">
              <BoxPlot id="slots-sensors" rows={t.rows} group="role" value="sensors" order={["stated", "reading", "derived", "estimated"]} yLabel="instruments it rests on" xLabel="role" />
            </Panel>
            <Panel title="Reason by state" kind="heat map of counts" n={[176, 166]} note="Slots the exchange could bind to a source or a tool for this place, and slots left open.">
              <Heatmap id="slots-state" cells={cellsBy(t.rows, "state", "reason")} ramp={SEQUENTIAL} label="slots" cell={70} left={200} print />
            </Panel>
          </>
        )}
      </Group>
      <Group table="ancestry" state={ancestry} tables={tables}>
        {(t) => <Ancestry rows={t.rows} />}
      </Group>
      <Group table="rests" state={rests} tables={tables} facts={false}>
        {(t) => <Graph rows={t.rows} />}
      </Group>
    </>
  );
}

export function Held({ rows }) {
  const classes = useMemo(() => [...new Set(rows.map((r) => r.class))], [rows]);
  const [picked, setPicked] = useState(null);
  const cls = classes.includes(picked) ? picked : classes[0];
  const made = useMemo(() => {
    const mine = rows.filter((r) => r.class === cls);
    // The share of the last forty bands that held, forecast by forecast.
    const rolling = [];
    let within = 0;
    const window = [];
    for (const r of mine) {
      window.push(r.hit === "within" ? 1 : 0);
      within += window[window.length - 1];
      if (window.length > 40) within -= window.shift();
      if (window.length === 40) rolling.push({ record: `roll|${r.record}`, asked: r.asked, share: within / 40 });
    }
    const bins = mine.filter((r) => r.records != null).map((r) => ({ ...r, years: String(r.records) }));
    return { mine, rolling, bins, order: [...new Set(bins.map((b) => b.years))].sort((a, b) => a - b), qq: qqNormal(mine.map((r) => r.off)).rows.map((r, i) => ({ ...r, record: `q${i}` })) };
  }, [rows, cls]);
  return (
    <>
      <div className="x-actions" role="group" aria-label="past years given" style={{ gridColumn: "1 / -1", margin: 0 }}>
        <span className="x-muted x-small">forecasts made from</span>
        <span className="x-seg">
          {classes.map((c) => (
            <button key={c} type="button" className={`x-btn ${c === cls ? "on" : ""}`} onClick={() => setPicked(c)} aria-pressed={c === cls}>
              {c}
            </button>
          ))}
        </span>
      </div>
      <Panel title="Every forecast band, and what was then read" kind="points over a band" n={[215, 220]} wide note="The band is the forecast, drawn at the time it was asked; a point is the greenness that was then read, green inside its band, blue below, red above. Drag across to select forecasts.">
        <XY id="check-band" rows={made.mine} layers={[{ type: "band", x: "asked", low: "low", high: "high", color: "#8a8a94", opacity: 0.35 }, { type: "points", x: "asked", y: "actual", series: "hit", r: 2.4 }]} xLabel="year asked" yLabel="greenness (NDVI)" colors={HIT} w={1000} h={320} keyTitle="the reading lay" />
      </Panel>
      <Panel title="Share of the last forty bands that held" kind="line" n={[220, 175]} wide note="Forecast by forecast. The dashed line is the share the reason promises (it allows 20% to miss).">
        <XY id="check-rolling" rows={made.rolling} layers={[{ type: "line", x: "asked", y: "share", color: "#4c9a6a", width: 1.8 }]} xLabel="year asked" yLabel="share that held" yDomain={[0, 1]} rules={[{ y: 0.8, label: "promised" }]} w={1000} h={240} />
      </Panel>
      <Panel title="Held, below or above, by way of choosing past years" kind="grouped bars" n={[228, 220]} note="All three ways the reason chooses past years, side by side.">
        <GroupedBars id="check-classes" cells={barsBy(rows, "hit", "class")} yLabel="forecasts" xLabel="the reading lay" />
      </Panel>
      <Panel title="Width of the band, by way of choosing" kind="violin" n={[229, 204]} note="Narrower is better only if the band still holds.">
        <Violin id="check-width" rows={rows} group="class" value="width" yLabel="width of the band" xLabel="" />
      </Panel>

      <div id="misses" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>The misses</h2>
        <p className="x-method" style={{ margin: 0, maxWidth: "60rem" }}>
          A forecast is a band, so its miss is given two ways: the reading less the middle of the band, and how far outside the band it lay (zero inside).
        </p>
      </div>
      <Panel title="Reading less the middle, against the middle" kind="scatter" n={[218]} note="A cloud that tilts or fans out means the band's middle is off for high or low greenness.">
        <XY id="check-fitted" rows={made.mine} layers={[{ type: "points", x: "middle", y: "off", series: "hit", r: 2.2 }]} xLabel="middle of the band" yLabel="reading less the middle" rules={[{ y: 0, dash: "0" }]} colors={HIT} />
      </Panel>
      <Panel title="Reading less the middle, through the year" kind="scatter" n={[216]} note="By the target's day of the year: the misses are not spread evenly through the seasons.">
        <XY id="check-season" rows={made.mine} layers={[{ type: "points", x: "day", y: "off", series: "hit", r: 2.2 }]} xLabel="target day of the year" yLabel="reading less the middle" rules={[{ y: 0, dash: "0" }]} colors={HIT} />
      </Panel>
      <Panel title="How the misses are spread" kind="densities" n={[217, 201]} note="Reading less the middle, for the three ways of choosing past years.">
        <Densities rows={rows} group="class" value="off" xLabel="reading less the middle of the band" />
      </Panel>
      <Panel title="Are the misses normal?" kind="quantile–quantile" n={[206, 217]} note="On the dashed line they would be.">
        <XY id="check-qq" rows={made.qq} layers={[{ type: "points", x: "expected", y: "observed", r: 2 }]} xLabel="a normal's value" yLabel="reading less the middle" rules={[{ diagonal: true }]} />
      </Panel>
      <Panel title="Width of the band against how far the reading lay" kind="scatter" n={[222]} note="If wide bands went with large misses, the band would know when it is unsure.">
        <XY id="check-width-error" rows={made.mine} layers={[{ type: "points", x: "width", y: "off", series: "hit", r: 2.2 }]} xLabel="width of the band" yLabel="reading less the middle" rules={[{ y: 0, dash: "0" }]} colors={HIT} />
      </Panel>
      <Panel title="Width by the past years a forecast had" kind="box plot" n={[226]} note="The more earlier years a forecast is given, the more it has to go on.">
        <BoxPlot id="check-learning" rows={made.bins} group="years" value="width" order={made.order} yLabel="width of the band" xLabel="earlier years given" every={2} />
      </Panel>
    </>
  );
}

export function Ancestry({ rows }) {
  const made = useMemo(() => {
    const sets = {};
    for (const r of rows) (sets[r.sensor] ??= []).push(`${r.reason}: ${r.slot}`);
    return { parts: intersections(sets), cells: cellsBy(rows, "sensor", "slot") };
  }, [rows]);
  return (
    <>
      <Panel title="Which instruments each slot rests on" kind="UpSet" n={[248, 173, 174]} wide note="Each slot is a member of the set of every instrument under it. A bar counts the slots that rest on exactly the instruments its dots mark; hover for which slots.">
        <UpSet data={made.parts} unit="slots" />
      </Panel>
      <Panel title="Slot by instrument" kind="heat map of counts" n={[168, 169]} wide note="A filled cell: the slot's value, followed back, comes from that instrument.">
        <Heatmap id="ancestry-map" cells={made.cells} ramp={SEQUENTIAL} label="reasons in which it does" cell={20} left={330} w={1000} xEvery={1} />
      </Panel>
    </>
  );
}

export function Graph({ rows }) {
  const reasons = useMemo(() => [...new Set(rows.map((r) => r.reason))], [rows]);
  const [picked, setPicked] = useState(null);
  const reason = reasons.includes(picked) ? picked : reasons[0];
  const mine = useMemo(() => rows.filter((r) => r.reason === reason), [rows, reason]);
  return (
    <Panel title="From instruments to the answer" kind="layered graph" n={[171, 240, 242]} wide note="One reason's extension as it is assembled for the place: instruments, datasets, readings, derived slots, estimates, left to right.">
      <div className="x-actions" role="group" aria-label="reason">
        <span className="x-seg">
          {reasons.map((r) => (
            <button key={r} type="button" className={`x-btn ${r === reason ? "on" : ""}`} onClick={() => setPicked(r)} aria-pressed={r === reason}>
              {r}
            </button>
          ))}
        </span>
      </div>
      <Spectacular key={reason} figure="derivation" rows={mine} title={reason} />
    </Panel>
  );
}
