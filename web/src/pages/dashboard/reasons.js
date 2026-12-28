import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import { Refusal, Tabs, Title } from "@/components/ext/parts";
import ReasonDesk from "@/components/reason/ReasonDesk";
import { ITEMS, PROFILES_HREF, familyOf } from "@/lib/profile/items";
import useProfiles from "@/lib/profile/useProfiles";
import Link from "next/link";
import { useRouter } from "next/router";

/**
 * What the exchange sets out to find for the selected profile, and how it found it.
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
 * ⚠️ `ReasonDesk` stays mounted across the tabs, so changing tab does not run the reason
 * again; the tab is in the address so a link reopens it.
 */

const HREF = "/dashboard/reasons";

export default function Page() {
  const router = useRouter();
  const item = ITEMS[HREF];
  const family = familyOf(HREF);
  const { ready, selected: profile } = useProfiles();
  const tabs = [
    { id: "report", label: "Report" },
    { id: "check", label: "Check" },
    { id: "extension", label: "Extension" },
    { id: "sources", label: "Sources" },
  ];
  const tab = tabs.some((t) => t.id === router.query.tab) ? router.query.tab : "report";

  return (
    <DashboardLayout title={item.label}>
      <main className="x-main" style={{ maxWidth: "1500px" }}>
        <Title badges={[{ text: family.label.toLowerCase(), title: family.of }, { text: item.band, accent: true }, profile && { text: "declared place", title: "The place is the profile's, as declared. It is not an observed position." }]}>
          {item.label}
        </Title>
        <p className="x-question">{item.question}</p>
        <p className="x-method">{item.method}</p>

        <Tabs tabs={tabs} current={tab} hrefFor={(id) => ({ pathname: HREF, query: id === "report" ? {} : { tab: id } })} />

        {!ready && <p className="x-muted">Reading the profiles kept in this browser…</p>}

        {ready && !profile && (
          <Refusal label="absent" blocker="profile" needs="a profile: a place, and what matters there. A reason is generated for a profile. Write one, or add the example, on the Profiles page.">
            <p>
              <Link href={PROFILES_HREF} className="x-btn x-primary">
                New profile…
              </Link>
            </p>
          </Refusal>
        )}

        {profile && <ReasonDesk key={profile.id} profile={profile} tab={tab} />}

        <section style={{ marginTop: "2.5rem", borderTop: "1px solid var(--line)", paddingTop: "1.2rem", maxWidth: "46rem" }}>
          <h2 className="x-h2">Ask about this reason</h2>
          <Assistant placeholder="Ask about this reason" />
        </section>
      </main>
    </DashboardLayout>
  );
}
