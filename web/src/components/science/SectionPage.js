import Assistant from "@/components/Assistant";
import DashboardLayout from "@/components/DashboardLayout";
import { Title } from "@/components/ext/parts";
import { useTables } from "@/components/science/section";
import { PROFILE } from "@/lib/profile/store";
import { section } from "@/lib/science/sections";

/**
 * The frame of a section page: its title, its question, what it draws and from what, and
 * the section's charts under them. `Section` is the component of
 * `components/science/sections/`; it is given the tables of the profile's place.
 */
export default function SectionPage({ id, Section }) {
  const s = section(id);
  const tables = useTables(PROFILE.place);
  return (
    <DashboardLayout title={s.label}>
      <main className="x-main" style={{ maxWidth: "1500px" }} data-section={s.id}>
        <Title badges={[{ text: s.badge }, { text: "asserted", accent: true }, { text: "declared place", title: "The place is the profile's, as declared. It is not an observed position." }]}>{s.label}</Title>
        <p className="x-question">{s.question}</p>
        <p className="x-method">{s.method}</p>
        <Section tables={tables} place={PROFILE.place} />
        <section style={{ marginTop: "2.5rem", borderTop: "1px solid var(--line)", paddingTop: "1.2rem", maxWidth: "46rem" }}>
          <h2 className="x-h2">Ask about this section</h2>
          <Assistant placeholder="Ask about this section" />
        </section>
      </main>
    </DashboardLayout>
  );
}
