import DashboardLayout from "@/components/DashboardLayout";
import Workbench from "@/components/finance/workbench/Workbench";

/**
 * Every financial aspect of the exchange: the costs a lot embodies and the levy, where its steps
 * took place, the invoice of a sale and its payment, the foreman record a lot is built from, the
 * receipts, and the published constants. See `components/finance/workbench/Workbench.js`.
 *
 * ⚠️ Not a `RailPage`: the workbench fills the screen and fetches its own operations, each of
 * which names its own gate when it is blocked.
 */
export default function Page() {
  return (
    <DashboardLayout title="Finance" wide>
      <Workbench />
    </DashboardLayout>
  );
}
