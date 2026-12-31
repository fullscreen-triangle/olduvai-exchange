import SectionPage from "@/components/science/SectionPage";
import Passes from "@/components/science/sections/Passes";

/** The Passes section: `lib/science/sections.js` says what it draws; `components/science/sections/Passes.js` draws it. */
export default function Page() {
  return <SectionPage id="passes" Section={Passes} />;
}
