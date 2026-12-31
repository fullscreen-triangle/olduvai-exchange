import SectionPage from "@/components/science/SectionPage";
import Checks from "@/components/science/sections/Checks";

/** The Checks section: `lib/science/sections.js` says what it draws; `components/science/sections/Checks.js` draws it. */
export default function Page() {
  return <SectionPage id="checks" Section={Checks} />;
}
