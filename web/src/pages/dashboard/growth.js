import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import ChangeDesk from "@/components/change/ChangeDesk";
import { Title } from "@/components/ext/parts";
import { ITEMS } from "@/lib/profile/items";
import Link from "next/link";

/**
 * Where the vegetation on the profile's ground grew or died back between two captures (note 61).
 *
 * # ⭐ The Changes page's test, read as greenness
 *
 * The red and near-infrared bands each get the interval and the noise the change test gives
 * them; the vegetation index of the later capture is then held to the least and greatest index
 * that box allows. Above it is certified growth, below it certified loss. Nothing is fitted:
 * where the Reasons page reads the season from a cycle, this page reads two captures and says
 * only what they certify.
 *
 * ⚠️ The gain matters more here than on Changes. Held at one, a window that greened as a whole
 * after rain is growth everywhere; taken from the window, only growth beyond the window's own
 * is, and the window's own is reported beside it as a number that certifies nothing.
 */
const HREF = "/dashboard/growth";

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
          {item.method} Where the season stands, read from a cycle fitted to years of captures, is on the <Link href="/dashboard/reasons" style={{ color: "var(--accent)" }}>Reasons</Link> page.
        </p>
        <ChangeDesk mode="growth" />
        <section style={{ marginTop: "2.5rem", borderTop: "1px solid var(--line)", paddingTop: "1.2rem", maxWidth: "46rem" }}>
          <h2 className="x-h2">Ask about growth</h2>
          <Assistant placeholder="Ask about growth" />
        </section>
      </main>
    </DashboardLayout>
  );
}
