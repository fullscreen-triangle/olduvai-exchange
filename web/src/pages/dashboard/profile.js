import DashboardLayout from "@/components/DashboardLayout";
import ProfileRdf from "@/components/ext/ProfileRdf";
import { Tabs, Title } from "@/components/ext/parts";
import ProfileDesk from "@/components/profile/ProfileDesk";
import { PROFILE } from "@/lib/profile/store";
import dynamic from "next/dynamic";
import { useRouter } from "next/router";

const ProfileScene = dynamic(() => import("@/components/scene/ProfileScene"), {
  ssr: false,
  loading: () => <p className="x-muted">Loading the scene…</p>,
});

const HREF = "/dashboard/profile";

/**
 * The profile: the one piece of ground the exchange works toward.
 *
 * ⚠️ This address was where profiles were written and kept, one book per browser (note 54),
 * and before that a gated page about a participant's own entry (the Account page since note
 * 51). There is now one profile, the exchange's (`lib/profile/store.js`, note 58), and this
 * page sets it out: the place, what is reported for it, what is on record for it, its scene
 * and its RDF.
 */
export default function Page() {
  const router = useRouter();
  const tabs = [
    { id: "profile", label: "Profile" },
    { id: "scene", label: "Scene" },
    { id: "rdf", label: "RDF" },
  ];
  const tab = tabs.some((t) => t.id === router.query.tab) ? router.query.tab : "profile";

  return (
    <DashboardLayout title="Profile">
      <main className="x-main">
        <Title
          badges={[
            { text: "one profile", accent: true, title: "Every item, reason and run-time extension is for this profile." },
            { text: "declared place", title: "The place is declared by the exchange. It is not an observation of where you are." },
          ]}
        >
          {PROFILE.title}
        </Title>
        <p className="x-question">What is the exchange reporting on, and what is known about it?</p>
        <p className="x-method">
          A profile is a place and what matters there. The exchange has one, and every item in the list on the left,
          every reason it generates and every extension it assembles at run time is for it. The pages under You are
          the exception: they report where you are, which a declared place cannot stand in for.
        </p>

        <Tabs tabs={tabs} current={tab} hrefFor={(id) => ({ pathname: HREF, query: id === "profile" ? {} : { tab: id } })} />

        {tab === "profile" && <ProfileDesk profile={PROFILE} />}
        {tab === "scene" && <ProfileScene profile={PROFILE} focus={null} seed={null} />}
        {tab === "rdf" && <ProfileRdf profile={PROFILE} />}
      </main>
    </DashboardLayout>
  );
}
