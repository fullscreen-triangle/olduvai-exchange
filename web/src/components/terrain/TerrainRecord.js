import dynamic from "next/dynamic";
import { useMemo } from "react";

import { SoilBelow, soilLayers, useSoil } from "@/components/terrain/Soil";
import { BAND_M, FLOOR, summaryOf } from "@/lib/gdt/record";

// ⚠️ In the browser only: the drawing is WebGL, and three.js reaches for `window` on import.
const TerrainCells = dynamic(() => import("@/components/terrain/TerrainCells"), {
  ssr: false,
  loading: () => <p className="x-muted">Loading the drawing…</p>,
});

/**
 * The Terrain page under its short answer: the drawing, then what it was drawn from.
 *
 * # ⭐ Everything a reader needs to redo it
 *
 * The record is the terrain extension's answer to a script. So the page prints the script,
 * what the engine said to each of its statements, the file it read with its SHA-256, and the
 * build of the engine. Anyone with that file and that engine gets the same cells.
 *
 * # ⚠️ What is the exchange's choice, and is said so
 *
 * Three things in the script are not the extension's: the floor of one count, the band entered
 * for a height, and how the filling mask is read. Each is copied from the extension's own
 * example and stated here, because each changes what the drawing shows. The band most of all:
 * where it is wider than the difference between neighbouring cells, the extension does not
 * decide which way a cell drains, and says so.
 *
 * # Below the surface
 *
 * Terrain is the ground as a body. Under the drawing the page sets out the soil of the same
 * cells from two maps (`Soil.js`), and the drawing can be coloured by any soil property.
 *
 * `data` is the answer of `/api/sources/copernicus-glo30`.
 */
export default function TerrainRecord({ data }) {
  const { terrain, tile, engine, script, notice } = data;
  const s = summaryOf(terrain);
  const geo = terrain.scene.georeference;
  const settled = s.receiver + s.pit;
  const inner = settled + s.undecided;
  const edge = 2 * (s.rows + s.cols) - 4;
  // What lies below the cells: two soil maps, read for the same ground (`Soil.js`).
  const soil = useSoil(data.at);
  const layers = useMemo(() => soilLayers(soil.cells.data), [soil.cells.data]);

  return (
    <div>
      <TerrainCells terrain={terrain} place={data.at} layers={layers} layersLabel="soil" />

      <SoilBelow soil={soil} />

      <h2 className="x-h2" style={{ marginTop: "1.4rem" }}>What the drawing rests on</h2>
      <dl className="x-facts">
        <dt>Read by</dt>
        <dd>
          the terrain extension, <span className="x-mono">geodcat-ap-plus-terrain</span>, started on the server as its own program
          {engine?.recorded ? (
            <> (commit <span className="x-mono">{engine.commit.slice(0, 12)}</span>)</>
          ) : (
            <span style={{ color: "var(--warn)" }}> (⚠️ the installed engine is not the build this exchange records)</span>
          )}
          . The exchange writes the script and draws the answer; every count is the extension&apos;s.
        </dd>

        <dt>From</dt>
        <dd>
          {tile.heights.file}, the tile of one degree that holds the place, and its filling mask.
          {geo && (
            <>
              {" "}Rows {geo.row} to {geo.row + s.rows - 1} and columns {geo.col} to {geo.col + s.cols - 1}; the first cell at {Number(geo.north).toFixed(5)}, {Number(geo.west).toFixed(5)} ({geo.system}).
              A value stands for {geo.pixel_is_point ? "the centre" : "the area"} of its cell.
            </>
          )}
        </dd>

        {geo?.sha256 && (
          <>
            <dt>SHA-256</dt>
            <dd className="x-mono">{geo.sha256}</dd>
          </>
        )}

        <dt>A height</dt>
        <dd>
          the top surface: the ground, or what stands on it. Around a camp in the bush that can be a canopy or a roof,
          not the soil. It is kept as whole counts of {terrain.scene.floor ?? FLOOR}, as an interval: the file&apos;s value give or take{" "}
          {BAND_M} m.
        </dd>

        <dt>The band</dt>
        <dd>
          ⚠️ {BAND_M} m is the exchange&apos;s entry, not a measurement of this ground. The product quotes &quot;below 4 m&quot; for
          nine heights in ten; it is entered as quoted, as the extension&apos;s own example does. By how much a quoted band
          should be widened first is not decided in the extension.
        </dd>

        <dt>Measured</dt>
        <dd>
          {s.measured.toLocaleString("en")} of {s.cells.toLocaleString("en")} cells are the radar&apos;s own height, by the product&apos;s filling mask;{" "}
          {s.computed === 0 ? "none was edited or filled from another model." : `${s.computed.toLocaleString("en")} were edited or filled from another model, and are read as computed.`}
        </dd>

        <dt>Drainage</dt>
        <dd>
          The extension says a cell drains to a neighbour only where the intervals decide which neighbour is lowest. Here
          they decide it for {settled.toLocaleString("en")} of {inner.toLocaleString("en")} inner cells
          {s.pit ? ` (${s.pit} of them pits)` : ""}; the {edge.toLocaleString("en")} cells on the edge are open by rule.
          {settled * 20 < inner && (
            <> ⚠️ That is the band at work: an interval is {2 * BAND_M} m wide, and almost everywhere here the intervals of neighbouring cells overlap. No watercourse can be drawn from this record.</>
          )}
        </dd>

        <dt>Not read</dt>
        <dd>
          the water mask of the tile, which marks rivers and dams, and its height-error mask. The extension has no reader
          for either yet. Roads, buildings and vegetation are not in an elevation model at all.
        </dd>

        {notice && (
          <>
            <dt>Notice</dt>
            <dd className="x-small">{notice}</dd>
          </>
        )}
      </dl>

      <details className="x-details">
        <summary>The script, and what the engine said to each statement</summary>
        <pre className="x-rdf" style={{ maxHeight: "24rem", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{script}</pre>
        <div style={{ overflowX: "auto", marginTop: "0.6rem" }}>
          <table className="x-table">
            <thead>
              <tr>
                <th className="x-num">line</th>
                <th>kind</th>
                <th>the engine said</th>
              </tr>
            </thead>
            <tbody>
              {terrain.said.map((o) => (
                <tr key={o.line}>
                  <td className="x-num">{o.line}</td>
                  <td>{o.kind}</td>
                  <td style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{o.says}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="x-muted x-small">
          The record holds {terrain.record.terms.toLocaleString("en")} terms, {terrain.record.readings.toLocaleString("en")} readings and{" "}
          {terrain.record.rules.toLocaleString("en")} rules, and is {terrain.record.consistent ? "consistent" : "not consistent: readings contradict"}.
          {data.kept ? " It was read earlier and kept." : " It was read for this request."}
        </p>
      </details>
    </div>
  );
}
