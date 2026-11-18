import { redirect } from "next/navigation";
import { LinkedHosts } from "@/components/renter-hosts";
import { RenterShell, WorkspaceNotice } from "@/components/renter-shell";
import type { LinkedHost } from "@/lib/renter-api";
import { currentRenterId, loadRenter } from "@/lib/volcore-server";

export const dynamic = "force-dynamic";

export default async function MachinesPage() {
  const renterId = await currentRenterId();
  if (!renterId) redirect("/login");

  const { data, error } = await loadRenter<LinkedHost[]>(renterId, "/hosts");
  return (
    <RenterShell current="/provider/devices" title="Machines.">
      {error ? <div className="mb-4"><WorkspaceNotice>{error}</WorkspaceNotice></div> : null}
      <LinkedHosts hosts={data ?? []} />
    </RenterShell>
  );
}
