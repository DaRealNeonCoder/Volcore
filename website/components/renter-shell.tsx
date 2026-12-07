import Link from "next/link";

// One navigation for everything a signed-in person can open: renting compute,
// running machines of their own, and their account.
const navGroups = [
  {
    label: "Renting",
    items: [
      { label: "Overview", href: "/dashboard" },
      { label: "Compute", href: "/dashboard/compute" },
      { label: "Favorites", href: "/dashboard/favorites" },
      { label: "Billing", href: "/dashboard/billing" },
      { label: "Usage", href: "/dashboard/usage" },
    ],
  },
  {
    label: "Hosting",
    items: [
      { label: "Machines", href: "/provider/devices" },
      { label: "Earnings", href: "/provider/earnings" },
      { label: "Host settings", href: "/provider/settings" },
    ],
  },
  {
    label: "Account",
    items: [{ label: "Settings", href: "/dashboard/settings" }],
  },
] as const;

export function RenterShell({ current, title, children }: { current: string; title: string; children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-[#0c0d12] px-6 pb-20 pt-32 sm:px-10 lg:px-12">
      <div className="mx-auto max-w-[1240px]">
        <div className="border-b border-white/10 pb-8">
          <p className="text-xs uppercase tracking-[0.18em] text-[var(--volcano-bright)]">Your workspace</p>
          <h1 className="display-font mt-3 text-4xl font-medium sm:text-5xl text-white">{title}</h1>
        </div>
        <div className="mt-8 grid gap-6 lg:grid-cols-[210px_1fr]">
          <nav aria-label="Workspace" className="h-fit rounded-2xl border border-white/10 bg-[#15161d] p-2">
            {navGroups.map((group) => (
              <div key={group.label} className="mb-2 last:mb-0">
                <p className="px-3 pb-1 pt-2 text-xs uppercase tracking-[0.16em] text-[#5f606b]">{group.label}</p>
                {group.items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={item.href === current ? "page" : undefined}
                    className={`block rounded-xl px-3 py-2.5 text-sm ${item.href === current ? "bg-[var(--volcano)]/15 text-white" : "text-[#858691] hover:bg-white/5 hover:text-white"}`}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <section className="min-w-0">{children}</section>
        </div>
      </div>
    </main>
  );
}

/** A single figure on a workspace page. A dash means the figure could not be loaded. */
export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#15161d] p-5">
      <p className="text-xs text-[#777984]">{label}</p>
      <p className="mt-3 text-3xl font-medium text-white">{value}</p>
      {hint ? <p className="mt-1 text-xs text-[#666772]">{hint}</p> : null}
    </div>
  );
}

/** A notice for a section that could not load. Keeps the page usable around it. */
export function WorkspaceNotice({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-3 text-xs leading-5 text-amber-100">
      {children}
    </p>
  );
}
