import SectionPage from "@/components/science/SectionPage";
import Wildlife from "@/components/science/sections/Wildlife";

/** The Wildlife section: `lib/science/sections.js` says what it draws; `components/science/sections/Wildlife.js` draws it. */
export default function Page() {
  return <SectionPage id="wildlife" Section={Wildlife} />;
}
