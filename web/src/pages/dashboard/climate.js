import SectionPage from "@/components/science/SectionPage";
import Climate from "@/components/science/sections/Climate";

/** The Climate section: `lib/science/sections.js` says what it draws; `components/science/sections/Climate.js` draws it. */
export default function Page() {
  return <SectionPage id="climate" Section={Climate} />;
}
