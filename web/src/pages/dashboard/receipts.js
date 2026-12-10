import RailPage from "@/components/RailPage";
import ReceiptList from "@/components/finance/ReceiptList";

/** Every finance answer this participant was given, each with the bytes to compute it again. */
export default function Page() {
  return <RailPage>{(data) => <ReceiptList data={data} />}</RailPage>;
}
