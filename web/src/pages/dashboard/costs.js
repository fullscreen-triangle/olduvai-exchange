import RailPage from "@/components/RailPage";
import LotWorkbench from "@/components/finance/LotWorkbench";

/**
 * What a lot embodies along its record, what each party bears, and the levy.
 *
 * ⭐ The rail entry's endpoint is `/api/finance/setup`, so the page first learns which regions,
 * rates and currency the computation will use, or that the tool is not installed — and only
 * then offers a form whose submissions could succeed.
 */
export default function Page() {
  return <RailPage>{(setup) => <LotWorkbench setup={setup} />}</RailPage>;
}
