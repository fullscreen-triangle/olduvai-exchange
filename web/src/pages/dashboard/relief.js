import SectionPage from "@/components/science/SectionPage";
import Relief from "@/components/science/sections/Relief";

/** The Relief section: `lib/science/sections.js` says what it draws; `components/science/sections/Relief.js` draws it. */
export default function Page() {
  return <SectionPage id="relief" Section={Relief} />;
}
