import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import ChangeDesk from "@/components/change/ChangeDesk";
import { Title } from "@/components/ext/parts";
import { ITEMS } from "@/lib/profile/items";
import Link from "next/link";

/**
 * Two satellite captures of the profile's ground, compared block by block (note 61).
 *
 * # ⭐ What "changed" means on this page
 *
 * Not "differs": two captures always differ. A block is certified as changed when its later
 * reading lies outside what the earlier one allows once a shift of a pixel, the gain between the
 * captures and the sensor's noise are declared, by more than a threshold that keeps the
 * expected number of blocks certified by noise alone at one over the whole comparison. So the
 * page prints what was declared beside the answer: a change is always "beyond these".
 *
 * The test is kage's (`lib/change`), checked against kage's own code on a recorded case.
 * The desk is shared with the Growth page, which asks the same question of greenness.
 */
const HREF = "/dashboard/change";

export default function Page() {
  const item = ITEMS[HREF];
  return (
    <DashboardLayout title={item.label}>
      <main className="x-main" style={{ maxWidth: "1500px" }}>
        <Title badges={[{ text: "change", title: "the change test, on Sentinel-2 captures" }, { text: item.band, accent: true }, { text: "declared place", title: "The place is the profile's, as declared. It is not an observed position." }]}>
          {item.label}
        </Title>
        <p className="x-question">{item.question}</p>
        <p className="x-method">
          {item.method} The same test asked of greenness is on the <Link href="/dashboard/growth" style={{ color: "var(--accent)" }}>Growth</Link> page.
        </p>
        <ChangeDesk mode="bands" />
        <section style={{ marginTop: "2.5rem", borderTop: "1px solid var(--line)", paddingTop: "1.2rem", maxWidth: "46rem" }}>
          <h2 className="x-h2">Ask about changes</h2>
          <Assistant placeholder="Ask about changes" />
        </section>
      </main>
    </DashboardLayout>
  );
}
