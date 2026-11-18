import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { RenterShell } from "@/components/renter-shell";
import { currentAccount } from "@/lib/volcore-server";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const account = await currentAccount();
  if (!account) redirect("/login");

  return (
    <RenterShell current="/dashboard/settings" title="Settings.">
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="account-heading">
          <h2 id="account-heading" className="text-xl font-medium text-white">Account</h2>
          <dl className="mt-5 grid gap-4 text-sm">
            <div>
              <dt className="text-xs text-[#666772]">Name</dt>
              <dd className="mt-1 text-[#e1e1e5]">{account.name || "Not set"}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#666772]">Email</dt>
              <dd className="mt-1 break-all text-[#e1e1e5]">{account.email || "Not shared by Google"}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#666772]">Account ID</dt>
              <dd className="mt-1 break-all font-mono text-xs text-[#b8b8c2]">{account.id}</dd>
              <dd className="mt-1 text-[11px] text-[#666772]">Give this to Volcore support when credits need to be added.</dd>
            </div>
            <div>
              <dt className="text-xs text-[#666772]">Sign-in</dt>
              <dd className="mt-1 text-[#e1e1e5]">Google</dd>
            </div>
          </dl>
          <div className="mt-6">
            <SignOutButton />
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="credits-heading">
          <h2 id="credits-heading" className="text-xl font-medium text-white">Credits and payments</h2>
          <p className="mt-4 text-sm leading-6 text-[#858691]">
            Compute is paid with credits. Credits are added by Volcore operators for now; card payment is not turned on yet, so there is no payment method to manage here.
          </p>
          <p className="mt-3 text-sm leading-6 text-[#858691]">
            Each job holds its maximum cost when a host accepts it. Only the time the job actually used is charged, and the rest is released.
          </p>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8 lg:col-span-2" aria-labelledby="data-heading">
          <h2 id="data-heading" className="text-xl font-medium text-white">Your data</h2>
          <p className="mt-4 text-sm leading-6 text-[#858691]">
            Scripts are not kept once a host has its job. Job results and output files are kept for a day after the job finishes, then removed, so download anything you need before then. Your credit history is kept as long as your account exists.
          </p>
        </section>
      </div>
    </RenterShell>
  );
}
