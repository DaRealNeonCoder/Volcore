"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Cpu, ShieldAlert } from "lucide-react";
import { HOST_STATUS_LABEL, formatUsd, hostSpecLine, hostTitle, renterApi, type LinkedHost } from "@/lib/renter-api";

type Notice = { tone: "ok" | "error"; text: string };

/** Link a machine with its code, then manage the machines already linked. */
export function LinkedHosts({ hosts }: { hosts: LinkedHost[] }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [linking, setLinking] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  async function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!code.trim()) return;
    setLinking(true);
    setNotice(null);
    try {
      await renterApi("/api/renter/hosts/claim", { method: "POST", body: JSON.stringify({ code: code.trim() }) });
      setCode("");
      setNotice({ tone: "ok", text: "Machine linked. It now shows below with its status and earnings." });
      router.refresh();
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "The machine could not be linked." });
    } finally {
      setLinking(false);
    }
  }

  async function unlink(host: LinkedHost) {
    if (!window.confirm(`Unlink ${hostTitle(host)}? You can link it again later with a new code from Volcore Host.`)) return;
    setBusyId(host.id);
    setNotice(null);
    try {
      await renterApi(`/api/renter/hosts/${encodeURIComponent(host.id)}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "The machine could not be unlinked." });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="grid gap-6">
      <form onSubmit={link} className="rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="link-heading">
        <h2 id="link-heading" className="text-xl font-medium text-white">Link a machine</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#858691]">
          Open Volcore Host on the machine, go to Settings, and choose <span className="text-[#c7c7d0]">Get link code</span>. Enter the code shown there. Codes last 10 minutes and work once.
        </p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <label className="grid flex-1 gap-1.5 text-xs text-[#858691]">
            Link code
            <input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="XXXXX-XXXXX"
              autoComplete="off"
              spellCheck={false}
              maxLength={16}
              className="rounded-xl border border-white/10 bg-[#0f1016] px-3 py-2.5 font-mono text-sm uppercase tracking-[0.12em] text-white placeholder:normal-case placeholder:tracking-normal placeholder:text-[#4c4d57]"
            />
          </label>
          <button type="submit" disabled={linking || !code.trim()} className="self-end rounded-full bg-[var(--volcano)] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[var(--volcano-bright)] disabled:cursor-not-allowed disabled:opacity-60">
            {linking ? "Linking…" : "Link machine"}
          </button>
        </div>
        {notice ? <p role={notice.tone === "error" ? "alert" : "status"} className={`mt-4 text-xs ${notice.tone === "error" ? "text-rose-300" : "text-emerald-300"}`}>{notice.text}</p> : null}
      </form>

      <section aria-labelledby="linked-heading">
        <h2 id="linked-heading" className="text-xl font-medium text-white">Your machines</h2>
        {hosts.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-white/15 bg-[#15161d] px-6 py-10 text-center text-sm text-[#858691]">
            No machines linked yet. Once one is linked, you can see whether it is online and what it has earned.
          </p>
        ) : (
          <ul className="mt-4 grid gap-3 md:grid-cols-2">
            {hosts.map((host) => (
              <li key={host.id} className="rounded-2xl border border-white/10 bg-[#15161d] p-5">
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--volcano)]/15 text-[var(--volcano-bright)]"><Cpu size={18} aria-hidden /></div>
                  <div className="min-w-0">
                    <p className="truncate text-base font-medium text-white">{hostTitle(host)}</p>
                    <p className="mt-1 text-xs text-[#858691]">{hostSpecLine(host)}</p>
                  </div>
                </div>
                <dl className="mt-5 grid grid-cols-2 gap-3 border-y border-white/10 py-4 text-xs">
                  <div><dt className="text-[#696a75]">Status</dt><dd className="mt-1 text-[#d7d7dd]">{HOST_STATUS_LABEL[host.status]}</dd></div>
                  <div><dt className="text-[#696a75]">Tier</dt><dd className="mt-1 text-[#d7d7dd]">{host.tier === "verified" ? "Verified" : "Community"}</dd></div>
                  <div><dt className="text-[#696a75]">Completed jobs</dt><dd className="mt-1 text-[#d7d7dd]">{host.completedJobs}</dd></div>
                  <div><dt className="text-[#696a75]">Owed to you</dt><dd className="mt-1 text-[#d7d7dd]">{formatUsd(host.earnings.pending)}</dd></div>
                </dl>
                {host.quarantined ? (
                  <p className="mt-4 flex items-start gap-2 rounded-xl border border-amber-300/20 bg-amber-300/5 px-3 py-2 text-xs leading-5 text-amber-100">
                    <ShieldAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
                    Paused by Volcore{host.quarantineReason ? `: ${host.quarantineReason}` : ""}. New jobs are not sent here, and earnings are held until it is reviewed.
                  </p>
                ) : null}
                <div className="mt-4 flex justify-end">
                  <button type="button" onClick={() => void unlink(host)} disabled={busyId === host.id} className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-[#b8b8c2] hover:bg-white/5 hover:text-white disabled:opacity-60">
                    {busyId === host.id ? "Unlinking…" : "Unlink"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
