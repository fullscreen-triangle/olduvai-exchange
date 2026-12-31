import SectionPage from "@/components/science/SectionPage";
import Vegetation from "@/components/science/sections/Vegetation";

/** The Vegetation section: `lib/science/sections.js` says what it draws; `components/science/sections/Vegetation.js` draws it. */
export default function Page() {
  return <SectionPage id="vegetation" Section={Vegetation} />;
}
