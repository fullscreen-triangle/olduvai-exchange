import SectionPage from "@/components/science/SectionPage";
import Atmosphere from "@/components/science/sections/Atmosphere";

/** The Atmosphere section: `lib/science/sections.js` says what it draws; `components/science/sections/Atmosphere.js` draws it. */
export default function Page() {
  return <SectionPage id="atmosphere" Section={Atmosphere} />;
}
