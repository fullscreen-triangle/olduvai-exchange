import RailPage from "@/components/RailPage";
import PlaceWorkbench from "@/components/finance/PlaceWorkbench";

/**
 * Which declared region a step took place in, and whether shadows refute its claimed window.
 * Answered by `dcat-ap-plus-finance tool jurisdiction|window`; see `PlaceWorkbench`.
 */
export default function Page() {
  return <RailPage>{(setup) => <PlaceWorkbench setup={setup} />}</RailPage>;
}
