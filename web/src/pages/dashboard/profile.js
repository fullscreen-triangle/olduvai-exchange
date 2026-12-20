import DashboardLayout from "@/components/DashboardLayout";
import { Title } from "@/components/ext/parts";
import ProfileDesk from "@/components/profile/ProfileDesk";

/**
 * Profiles: where they are written and kept, and where the one the items report for is chosen.
 *
 * ⚠️ This address was a gated page, "your entry, address and per-field provenance", waiting on
 * participant identity. Accounts answered that (note 51): the entry is the Account page. The
 * word *profile* has meant something else here since note 48, a schema of a place and what
 * matters there, and this page is now that.
 */
export default function Page() {
  return (
    <DashboardLayout title="Profiles">
      <main className="x-main">
        <Title badges={[{ text: "kept in this browser", title: "The exchange's server does not hold your profiles." }]}>Profiles</Title>
        <p className="x-question">What do you want reported, and for where?</p>
        <p className="x-method">
          A profile is a schema: a place and, for a crop, a season in stages with what the crop needs of the weather
          in each. Every item in the list on the left is reported for the selected profile&apos;s place, and the
          requirements are checked hour by hour against a forecast for it. The place is declared by you; it is not
          an observation of where you are.
        </p>
        <ProfileDesk />
      </main>
    </DashboardLayout>
  );
}
