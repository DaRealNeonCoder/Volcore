import { notFound, redirect } from "next/navigation";
import { ownerAccess, ownerRequest } from "@/lib/swarm-server";
import { OwnerConsole } from "./owner-console";
import type { OwnerView } from "@/lib/swarm-types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Manage task · Volcore", robots: { index: false } };

export default async function ManagePage({ searchParams }: { searchParams: Promise<{ task?: string | string[] }> }) {
  const access = await ownerAccess();
  if (access === "anonymous") redirect("/login?next=/swarm/manage");
  if (access !== "owner") notFound();
  const { task } = await searchParams;
  if (task !== undefined && (typeof task !== "string" || !/^[a-f0-9-]{36}$/.test(task))) notFound();
  let view: OwnerView;
  try { view = await ownerRequest<OwnerView>(task); }
  catch { return <p className="mx-auto max-w-2xl p-12">Could not load the task. Check the coordinator connection and service key, then refresh.</p>; }
  return <OwnerConsole view={view} />;
}
