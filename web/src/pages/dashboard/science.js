import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import { Title } from "@/components/ext/parts";
import ScienceDesk from "@/components/science/ScienceDesk";
import { PROFILE } from "@/lib/profile/store";
import { REFUSALS, tally } from "@/lib/science/catalogue";

/**
 * Scientific views: the catalogue of 250 templates over the one profile's readings.
 *
 * The catalogue is `notes/scientific/03-scientific-visualisations.md`. Each template is drawn
 * by spectacular over a table of what the exchange reads for the place, or is drawn on
 * another page, or is not drawn with the reason. The counts in the method are computed from
 * the catalogue (`lib/science/catalogue.js:tally`), not typed.
 */
const T = tally();

export default function Page() {
  return (
    <DashboardLayout title="Scientific views">
      <main className="x-main" style={{ maxWidth: "1500px" }}>
        <Title badges={[{ text: "spectacular", title: "drawn by spectacular's linked views" }, { text: "asserted", accent: true }, { text: "declared place", title: "The place is the profile's, as declared. It is not an observed position." }]}>
          Scientific views
        </Title>
        <p className="x-question">What do the readings of this ground show, drawn every way a scientist would draw them, and what is each mark made of?</p>
        <p className="x-method">
          A catalogue of {T.total} kinds of scientific view. {T.drawn} are drawn from what the exchange reads for the profile&apos;s place, {T.in_sections} of them on the section pages as {T.charts} charts of {T.kinds} kinds (a box plot as a box plot, a wind rose as a rose); {T.page} are drawn on another page;{" "}
          {T.refused} are not drawn, each with what it would need ({Object.entries(T.why)
            .sort((a, b) => b[1] - a[1])
            .map(([code, n]) => `${n}: ${REFUSALS[code]}`)
            .join("; ")}
          ). The views of a figure are linked: a brush in one filters the others. Select one mark to see the record behind it.
        </p>

        <ScienceDesk profile={PROFILE} />

        <section style={{ marginTop: "2.5rem", borderTop: "1px solid var(--line)", paddingTop: "1.2rem", maxWidth: "46rem" }}>
          <h2 className="x-h2">Ask about these views</h2>
          <Assistant placeholder="Ask about these views" />
        </section>
      </main>
    </DashboardLayout>
  );
}
