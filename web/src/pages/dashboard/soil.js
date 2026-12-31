import SectionPage from "@/components/science/SectionPage";
import Soil from "@/components/science/sections/Soil";

/** The Soil section: `lib/science/sections.js` says what it draws; `components/science/sections/Soil.js` draws it. */
export default function Page() {
  return <SectionPage id="soil" Section={Soil} />;
}
