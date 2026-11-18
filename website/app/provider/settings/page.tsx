import Link from "next/link";
import { redirect } from "next/navigation";
import { RenterShell } from "@/components/renter-shell";
import { currentAccount } from "@/lib/volcore-server";

export const dynamic = "force-dynamic";

export default async function HostSettingsPage() {
  const account = await currentAccount();
  if (!account) redirect("/login");

  return (
    <RenterShell current="/provider/settings" title="Host settings.">
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="payout-heading">
          <h2 id="payout-heading" className="text-xl font-medium text-white">Payout account</h2>
          <p className="mt-4 text-sm leading-6 text-[#858691]">
            Payouts go to a payout account for each machine. You set that account up in Volcore Host, under Earnings, because it is tied to the machine rather than to this website account.
          </p>
          <p className="mt-3 text-sm leading-6 text-[#858691]">
            Earnings are sent in batches once at least $1 is owed. Until payment processing is turned on, payouts are only recorded.
          </p>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="link-note">
          <h2 id="link-note" className="text-xl font-medium text-white">Linking and unlinking</h2>
          <p className="mt-4 text-sm leading-6 text-[#858691]">
            A machine belongs to the account that linked it. To hand a machine to another account, unlink it on the <Link href="/provider/devices" className="text-[var(--volcano-bright)] hover:underline">Machines</Link> page, then link it from the other account with a new code.
          </p>
          <p className="mt-3 text-sm leading-6 text-[#858691]">Signed in as {account.email || account.name || "this account"}.</p>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8 lg:col-span-2" aria-labelledby="host-app">
          <h2 id="host-app" className="text-xl font-medium text-white">Volcore Host</h2>
          <p className="mt-4 text-sm leading-6 text-[#858691]">
            The Volcore Host app runs on the machine that shares its hardware. It only accepts jobs the Volcore server has signed, and it is the place to set resource limits and pause sharing.
          </p>
          <Link href="/download" className="mt-5 inline-flex rounded-full border border-white/15 px-4 py-2 text-xs text-[#d7d7dd] hover:bg-white/5 hover:text-white">Get Volcore Host</Link>
        </section>
      </div>
    </RenterShell>
  );
}
