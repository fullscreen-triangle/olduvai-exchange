import RailPage from "@/components/RailPage";
import ConventionsTable from "@/components/finance/ConventionsTable";

/** Every constant a person chose for the exchange, with its value, unit and reason. */
export default function Page() {
  return <RailPage>{(data) => <ConventionsTable data={data} />}</RailPage>;
}
