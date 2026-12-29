import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import { Tabs, Title } from "@/components/ext/parts";
import ReasonDesk from "@/components/reason/ReasonDesk";
import { ITEMS, familyOf } from "@/lib/profile/items";
import { PROFILE } from "@/lib/profile/store";
import { useRouter } from "next/router";

/**
 * What the exchange sets out to find for the profile, and how it found it.
 *
 * # ⭐ The page is not about a source
 *
 * Every other item of a profile reports one provider's readings: the conditions, the ground,
 * the sky. This one starts from the other end. The exchange generates a **reason** from the
 * participant's situation, writes it as slots, and assembles an extension for it out of the
 * registered ones (note 57). The page shows the four things that produces:
 *
 * - **Report**: the verdict, the slots and what filled each, and the readings behind it.
 * - **Check**: the same answer asked of every past day, and how often it held.
 * - **Extension**: what was assembled, as a declaration, and the registry it came from.
 * - **Sources**: the catalogue, and which dataset `covering` took for each reading.
 *
 * ⚠️ The tab and the reason are both in the address, so a change of tab keeps the reason and
 * a link reopens exactly what was shown.
 */

const HREF = "/dashboard/reasons";

export default function Page() {
  const router = useRouter();
  const item = ITEMS[HREF];
  const family = familyOf(HREF);
  const profile = PROFILE;
  const tabs = [
    { id: "report", label: "Report" },
    { id: "check", label: "Check" },
    { id: "extension", label: "Extension" },
    { id: "sources", label: "Sources" },
  ];
  const tab = tabs.some((t) => t.id === router.query.tab) ? router.query.tab : "report";
  // The reason shown is in the address, so a tab or a link keeps it.
  const reason = typeof router.query.reason === "string" ? router.query.reason : null;
  const query = (id, chosen) => ({ ...(chosen ? { reason: chosen } : {}), ...(id === "report" ? {} : { tab: id }) });

  return (
    <DashboardLayout title={item.label}>
      <main className="x-main" style={{ maxWidth: "1500px" }}>
        <Title badges={[{ text: family.label.toLowerCase(), title: family.of }, { text: item.band, accent: true }, { text: "declared place", title: "The place is the profile's, as declared. It is not an observed position." }]}>
          {item.label}
        </Title>
        <p className="x-question">{item.question}</p>
        <p className="x-method">{item.method}</p>

        <Tabs tabs={tabs} current={tab} hrefFor={(id) => ({ pathname: HREF, query: query(id, reason) })} />

        <ReasonDesk profile={profile} tab={tab} chosen={reason} onChoose={(id) => router.replace({ pathname: HREF, query: query(tab, id) }, undefined, { shallow: true })} />

        <section style={{ marginTop: "2.5rem", borderTop: "1px solid var(--line)", paddingTop: "1.2rem", maxWidth: "46rem" }}>
          <h2 className="x-h2">Ask about this reason</h2>
          <Assistant placeholder="Ask about this reason" />
        </section>
      </main>
    </DashboardLayout>
  );
}
