import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import { Tabs, Title } from "@/components/ext/parts";
import ReasonDesk from "@/components/reason/ReasonDesk";
import { PROFILE } from "@/lib/profile/store";
import Link from "next/link";
import { useRouter } from "next/router";

/**
 * What is forecast, what it rests on, and how the last forecast did.
 *
 * # ⭐ Why this page is no longer shut
 *
 * It was gated on one condition (`notes/30` §7 step 4): a prediction shown here has to be
 * recomputable years later by someone who does not have the model that made it. No method
 * met that, so the page showed nothing.
 *
 * The prediction of a satellite capture meets it (note 60). It is a year's cycle fitted to
 * each cell by least squares, plus what is left of the cell's latest miss, with a band read
 * off the misses of earlier predictions. Every input is a public capture, named by its id;
 * nothing is learned that the readings do not hold. And it is checked the only way that
 * counts: each earlier capture was predicted before it was read.
 *
 * The page is one reason, `next-capture`, run for the profile. It is the same desk as the
 * Reasons page, fixed to that reason, so the slots, the assembled extension and the sources
 * are all here too.
 *
 * ⚠️ What it predicts is greenness of the ground from orbit. It forecasts no price, no
 * yield and no animal.
 */

const HREF = "/dashboard/predictions";

export default function Page() {
  const router = useRouter();
  const tabs = [
    { id: "report", label: "Report" },
    { id: "check", label: "Check" },
    { id: "extension", label: "Extension" },
    { id: "sources", label: "Sources" },
  ];
  const tab = tabs.some((t) => t.id === router.query.tab) ? router.query.tab : "report";

  return (
    <DashboardLayout title="Predictions">
      <main className="x-main" style={{ maxWidth: "1500px" }}>
        <Title badges={[{ text: "flora and fauna", title: "extensions assembled per reason" }, { text: "decision", accent: true }, { text: "declared place", title: "The place is the profile's, as declared. It is not an observed position." }]}>
          Predictions
        </Title>
        <p className="x-question">What will the next satellite capture of this ground read, cell by cell, and how did the newest one compare with what was predicted?</p>
        <p className="x-method">
          A satellite on a repeating orbit returns to a place at an instant known ahead, to the second. Before each return the exchange says what every cell of the ground
          will read: the cell&apos;s own year, fitted to every earlier capture, plus what is left of its latest miss. After the return, each cell is inside its band or
          outside it. The band comes from the decisions engine, given the misses of earlier predictions that were each made before their capture was read. Where the
          season stands is a separate reason, on the <Link href="/dashboard/reasons" style={{ color: "var(--accent)" }}>Reasons</Link> page.
        </p>

        <Tabs tabs={tabs} current={tab} hrefFor={(id) => ({ pathname: HREF, query: id === "report" ? {} : { tab: id } })} />

        <ReasonDesk profile={PROFILE} tab={tab} only="next-capture" />

        <section style={{ marginTop: "2.5rem", borderTop: "1px solid var(--line)", paddingTop: "1.2rem", maxWidth: "46rem" }}>
          <h2 className="x-h2">Ask about this prediction</h2>
          <Assistant placeholder="Ask about this prediction" />
        </section>
      </main>
    </DashboardLayout>
  );
}
