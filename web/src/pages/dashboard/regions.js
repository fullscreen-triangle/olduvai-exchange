import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import RegionDesk from "@/components/regions/RegionDesk";
import { Title } from "@/components/ext/parts";
import { ITEMS } from "@/lib/profile/items";

/**
 * Ground a participant draws, and what the records say of it (note 62).
 *
 * # ⭐ Who does what
 *
 * Drawing, naming, measuring on the ellipsoid, masking a raster and laying one region over
 * another are the helicopter regions package's (`lib/regions/helicopter`, vendored with its
 * hashes). What is projected onto a region is the exchange's: its readers fetch the weather and
 * greenness at points inside the region, and its cycles (`lib/cycle`, note 60) take them apart
 * and put them back together (`lib/regions/project.js`).
 *
 * ⚠️ A region is the participant's, kept in their browser. The profile, the exchange's one
 * piece of ground, is not changed by drawing; its place is the ring on the map.
 */
const HREF = "/dashboard/regions";

export default function Page() {
  const item = ITEMS[HREF];
  return (
    <DashboardLayout title={item.label}>
      <main className="x-main" style={{ maxWidth: "1600px" }}>
        <Title badges={[{ text: "your ground", title: "regions you draw; kept in this browser" }, { text: item.band, accent: true }, { text: "drawn, not observed", title: "A drawn region is what was drawn. It is not a survey, and it enters no position log." }]}>
          {item.label}
        </Title>
        <p className="x-question">{item.question}</p>
        <p className="x-method">{item.method}</p>
        <RegionDesk />
        <section style={{ marginTop: "2.5rem", borderTop: "1px solid var(--line)", paddingTop: "1.2rem", maxWidth: "46rem" }}>
          <h2 className="x-h2">Ask about your ground</h2>
          <Assistant placeholder="Ask about your ground" />
        </section>
      </main>
    </DashboardLayout>
  );
}
