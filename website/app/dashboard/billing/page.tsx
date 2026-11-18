import { redirect } from "next/navigation";
import { RenterBilling } from "@/components/renter-billing";
import { RenterShell } from "@/components/renter-shell";
import { currentRenterId } from "@/lib/volcore-server";

export const dynamic = "force-dynamic";

export default async function BillingPage() {
  if (!(await currentRenterId())) redirect("/login");
  return (
    <RenterShell current="/dashboard/billing" title="Billing.">
      <RenterBilling showEntries />
    </RenterShell>
  );
}
