import DashboardLayout from "@/components/DashboardLayout";
import MachinesWorkbench from "@/components/machines/MachinesWorkbench";

/**
 * The machines a participant keeps, and what each needs now.
 *
 * Like Finance, the page is the workbench and nothing else: it fills the layout, so it carries
 * no heading or assistant of its own. Like Tracks, it has no route behind it: the engine runs in
 * this tab (`lib/phm/engine.js`) and the manifest entry carries `api: null`.
 */
export default function Page() {
  return (
    <DashboardLayout title="Machines" wide>
      <MachinesWorkbench />
    </DashboardLayout>
  );
}
