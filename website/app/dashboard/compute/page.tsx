import { redirect } from "next/navigation";
import { RenterCompute } from "@/components/renter-compute";
import { RenterShell } from "@/components/renter-shell";
import { currentRenterId } from "@/lib/volcore-server";

export const dynamic = "force-dynamic";

// Only a plausible provider id is passed on; the server still checks it.
const PROVIDER_ID = /^[A-Za-z0-9_-]{1,64}$/;

export default async function ComputePage({ searchParams }: { searchParams: Promise<{ provider?: string | string[] }> }) {
  if (!(await currentRenterId())) redirect("/login");
  const { provider } = await searchParams;
  const initialProviderId = typeof provider === "string" && PROVIDER_ID.test(provider) ? provider : undefined;
  return (
    <RenterShell current="/dashboard/compute" title="Compute, on demand.">
      <RenterCompute initialProviderId={initialProviderId} />
    </RenterShell>
  );
}
