import { useMemo } from "react";

import { GroupedBars, XY } from "@/components/charts/cartesian";
import { Calendar, Heatmap } from "@/components/charts/matrix";
import { Alluvial, Dendrogram, Tree, Treemap, UpSet } from "@/components/charts/structure";
import { Contents, Group, Heading, Panel, useTable } from "@/components/science/section";
import { SEQUENTIAL } from "@/lib/charts/scale";
import { cluster, flows, intersections, meanAbsolute, nest } from "@/lib/charts/shape";
import { barsBy } from "@/lib/science/derive";
import { MONTH_DOMAIN } from "@/lib/science/tables";

/**
 * What has been recorded living here: the plants and animals reported to GBIF in a box of
 * about 20 km around the place.
 *
 * ⚠️ A count of records counts observers as much as organisms. Most records are birds, from
 * two datasets of bird sightings; a class with few records may simply be little looked for.
 * Charts of the whole box use GBIF's own counts. Charts of single records use a sample, and
 * say so.
 */

const KIND = { HUMAN_OBSERVATION: "seen by a person", MATERIAL_SAMPLE: "a sample taken", PRESERVED_SPECIMEN: "a kept specimen", OCCURRENCE: "an occurrence", MACHINE_OBSERVATION: "recorded by a machine", MATERIAL_CITATION: "cited in a paper", OBSERVATION: "an observation" };
const SEASONS = [["Dec–Feb", [12, 1, 2]], ["Mar–May", [3, 4, 5]], ["Jun–Aug", [6, 7, 8]], ["Sep–Nov", [9, 10, 11]]];

export default function Wildlife({ tables }) {
  const occurrences = useTable(tables, "occurrences");
  return (
    <>
      <Contents items={[["what", "What was recorded"], ["when", "When"], ["how", "How it was recorded"]]} />
      <Heading id="what" lede="Records of organisms with a place and a time, as reported to the Global Biodiversity Information Facility.">
        What was recorded
      </Heading>
      <Group table="occurrences" state={occurrences} tables={tables}>
        {(t) => <Life rows={t.rows} ctx={t.ctx} />}
      </Group>
    </>
  );
}

export function Life({ rows, ctx }) {
  const made = useMemo(() => {
    const named = rows.filter((r) => r.class);
    const classes = (ctx.facets?.class ?? []).filter((c) => c.class);
    const perClass = classes.map((c) => ({ category: c.class, series: "records in the box", value: c.count, records: named.filter((r) => r.class === c.class).map((r) => r.record) }));
    const years = (ctx.facets?.year ?? []).filter((y) => y.year >= 1990).map((y) => ({ record: `year|${y.year}`, year: y.year, count: y.count }));
    // When each class is recorded: the share of the class's own records in each month.
    const monthCells = [];
    const vectors = [];
    for (const c of classes) {
      if (!c.month) continue;
      const total = c.month.reduce((s, m) => s + m.count, 0);
      if (!total) continue;
      const vector = Array.from({ length: 12 }, (_, i) => (c.month.find((m) => m.month === i + 1)?.count ?? 0) / total);
      vectors.push({ name: c.class, vector });
      vector.forEach((v, i) => monthCells.push({ x: MONTH_DOMAIN[i], y: c.class, value: Math.round(v * 1000) / 10 }));
    }
    const kinds = (ctx.facets?.basis ?? []).map((b) => ({ category: KIND[b.basis] ?? b.basis, series: "records in the box", value: b.count, records: rows.filter((r) => r.basis === b.basis).map((r) => r.record) }));
    const sets = Object.fromEntries(SEASONS.map(([name, months]) => [name, rows.filter((r) => r.species && months.includes(r.month)).map((r) => r.species)]));
    const speciesRecords = new Map();
    for (const r of rows) if (r.species) (speciesRecords.get(r.species) ?? speciesRecords.set(r.species, []).get(r.species)).push(r.record);
    const stages = rows.filter((r) => r.kingdom && r.class && r.basis).map((r) => ({ ...r, kind: KIND[r.basis] ?? r.basis }));
    const days = new Map();
    for (const r of rows) if (r.date && r.date >= "2025-01-01") days.set(r.date, (days.get(r.date) ?? 0) + 1);
    return {
      perClass,
      years,
      monthCells,
      tree: vectors.length > 2 ? cluster(vectors, meanAbsolute) : null,
      kinds,
      parts: intersections(sets),
      speciesRecords,
      flows: flows(stages, ["kingdom", "class", "kind"]),
      days: [...days.entries()].map(([date, value]) => ({ date, value })),
      taxonomy: nest(named, ["kingdom", "class", "order", "family"]),
      species: new Set(rows.map((r) => r.species).filter(Boolean)).size,
    };
  }, [rows, ctx]);
  return (
    <>
      <Panel title="Records in the box, by class" kind="bars" n={[233]} wide note="GBIF's own count of every record in the box, for the ten classes with the most. Birds stand far above the rest: two datasets of bird sightings hold most of the box. Click a bar to select the sampled records of that class.">
        <GroupedBars id="classes" cells={made.perClass} yLabel="records in the box" xLabel="class" w={1000} colors={{ "records in the box": "#4c9a6a" }} />
      </Panel>
      <Panel title="The sample, as a tree of life" kind="treemap" n={[246, 244]} wide note={`The ${rows.length.toLocaleString("en-GB")} sampled records (the same number from each of ten classes, so areas here show orders within a class, not classes against each other): kingdom, then class, then order. ${made.species.toLocaleString("en-GB")} species are named in the sample.`}>
        <Treemap id="taxonomy-map" root={{ ...made.taxonomy, children: made.taxonomy.children.flatMap((k) => k.children) }} depth={2} h={420} />
      </Panel>
      <Panel title="Kingdom, class, order" kind="tree" n={[244]} wide note="The same sample as a tree, with orders of at least 25 records. Click a node to select its records.">
        <Tree id="taxonomy-tree" root={made.taxonomy} maxDepth={3} minValue={25} rowHeight={15} />
      </Panel>

      <div id="when" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>When</h2>
        <p className="x-method" style={{ margin: 0, maxWidth: "60rem" }}>
          When a class is recorded is when people looked as much as when it was there.
        </p>
      </div>
      <Panel title="Records in the box, year by year" kind="line" n={[187, 41]} note="GBIF's count for each year since 1990. The rise is more people recording, with phones, not more life.">
        <XY id="years" rows={made.years} layers={[{ type: "area", x: "year", y: "count", color: "#4c9a6a", opacity: 0.4 }, { type: "line", x: "year", y: "count", color: "#4c9a6a", width: 1.8 }]} xLabel="year" yLabel="records in the box" zero />
      </Panel>
      <Panel title="When each class is recorded" kind="heat map" n={[237, 236]} note="Of each class's own records in the box, the share that fall in each month (per cent). A row that is even through the year is recorded all year; a row with a peak has a season.">
        <Heatmap id="class-month" cells={made.monthCells} xs={MONTH_DOMAIN} ramp={SEQUENTIAL} label="share of the class's records (%)" cell={26} left={110} />
      </Panel>
      {made.tree && (
        <Panel title="Classes whose records share a season" kind="dendrogram" n={[245]} note="Classes joined by how alike their twelve monthly shares are (mean difference, average linkage).">
          <Dendrogram root={made.tree} yLabel="mean difference in monthly share" h={300} w={640} />
        </Panel>
      )}
      <Panel title="Species by the seasons they were recorded in" kind="UpSet" n={[248, 247]} wide note="Each species named in the sample is a member of the seasons it was recorded in. A bar counts the species recorded in exactly the seasons its dots mark. The sample leans to recent records, so this shows what the sample holds, not the year's turnover.">
        <UpSet id="species-seasons" data={made.parts} unit="species" recordsOf={(s) => made.speciesRecords.get(s) ?? []} />
      </Panel>
      <Panel title="Sampled records, day by day" kind="calendar" n={[249]} wide note="How many of the sampled records fall on each day since 2025.">
        <Calendar id="records-calendar" days={made.days} ramp={SEQUENTIAL} label="sampled records in the day" />
      </Panel>

      <div id="how" style={{ gridColumn: "1 / -1", scrollMarginTop: "70px" }}>
        <h2 className="x-h2" style={{ fontSize: "1.15rem", margin: "1rem 0 0.2rem" }}>How it was recorded</h2>
      </div>
      <Panel title="Kinds of record in the box" kind="bars" n={[233]} note="GBIF's count by how a record was made.">
        <GroupedBars id="kinds" cells={made.kinds} yLabel="records in the box" xLabel="" colors={{ "records in the box": "#6f9bd1" }} every={1} />
      </Panel>
      <Panel title="Where the sampled records lie" kind="scatter" n={[1]} note="Longitude across, latitude up. Bird-atlas records all sit at the centre of their atlas cell, so they stack on a few points.">
        <XY id="places" rows={rows.filter((r) => Number.isFinite(r.latitude))} layers={[{ type: "points", x: "longitude", y: "latitude", series: "kingdom", r: 2.2, opacity: 0.6 }]} xLabel="longitude (°)" yLabel="latitude (°)" />
      </Panel>
      <Panel title="From kingdom to class to kind of record" kind="alluvial" n={[239, 238]} wide note="The sampled records passing through three stages. It shows which classes are known from sightings and which from samples and specimens.">
        <Alluvial id="record-flows" data={made.flows} labels={["kingdom", "class", "kind of record"]} h={420} />
      </Panel>
      <Panel title="Sampled records by class and kind" kind="stacked bars" n={[235]} wide note="The sample, by class, split by how each record was made.">
        <GroupedBars id="class-kind" cells={barsBy(rows.filter((r) => r.class).map((r) => ({ ...r, kind: KIND[r.basis] ?? r.basis })), "class", "kind")} stacked yLabel="sampled records" xLabel="class" w={1000} />
      </Panel>
    </>
  );
}
