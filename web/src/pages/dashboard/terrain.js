import RailPage from "@/components/RailPage";
import { terrainAnswer } from "@/components/ext/answers";
import TerrainRecord from "@/components/terrain/TerrainRecord";

/**
 * The ground at the profile's place, as the terrain extension reads it.
 *
 * # What this page was, and why it changed
 *
 * It drew 81 samples of a provider's 90 m model as a flat grid, and argued against a mesh:
 * 29 m of relief drawn at 20× "is a number chosen to produce an impression". The argument was
 * about a drawing that hides its scale and fills in between samples.
 *
 * ⭐ `geodcat-ap-plus-terrain` answers both objections in its own rules, so the page now uses
 * it (notes/59). It reads the Copernicus elevation model cell by cell, 16,384 cells of about
 * 30 m around Skukuza where there were 81 samples. A cell is a box and nothing is drawn
 * between cells. What is not known of a height is drawn, as the translucent top of its box.
 * And the factor by which the relief is drawn taller than true is computed and printed.
 *
 * The answer is drawn by a render-prop child, called by `RailPage` only when the route
 * answered, and below the declaration: a reader is told what the heights are and where they
 * come from before looking at them.
 */
export default function Page() {
  return <RailPage answer={terrainAnswer}>{(data) => <TerrainRecord data={data} />}</RailPage>;
}
