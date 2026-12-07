import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight, CheckCircle2, Clock3, Code2, GitBranch, Shuffle, XCircle } from "lucide-react";
import { MathText } from "@/components/math-text";
import { fetchPequalnpLemma, fetchRandomSmallLemma, type PequalnpLemmaAttempt } from "@/lib/pequalnp";
import "../../fleet.css";

export const dynamic = "force-dynamic";

function statusMeta(status?: string) {
  switch (status) {
    case "checked":
    case "proved":
      return { label: "Checked / Proved", color: "text-[#83e4bc] border-[#2d5f4f] bg-[#162722]", icon: CheckCircle2 };
    case "refuted":
      return { label: "Refuted", color: "text-[#ff9a80] border-[#60413e] bg-[#271c25]", icon: XCircle };
    case "in_work":
      return { label: "In work", color: "text-[#efc37b] border-[#6f5b37] bg-[#262118]", icon: Clock3 };
    default:
      return { label: status ?? "Conjecture", color: "text-[#c6c5cf] border-[#2b2a34] bg-[#15151e]", icon: Clock3 };
  }
}

function formatDate(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default async function LemmaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const lemma = id === "random" ? await fetchRandomSmallLemma() : await fetchPequalnpLemma(id);
  if (!lemma) notFound();

  const meta = statusMeta(lemma.status);
  const StatusIcon = meta.icon;
  const attempts: PequalnpLemmaAttempt[] = Array.isArray(lemma.attempts) ? lemma.attempts : [];
  const dependsOn = Array.isArray(lemma.depends_on) ? lemma.depends_on : [];
  const usedBy = Array.isArray(lemma.used_by) ? lemma.used_by : [];
  const externalUrl = `https://pequalnp.com/pnp/lemmas/${encodeURIComponent(lemma.id)}`;

  return (
    <div className="fleet">
      <main className="fleet-wrap fleet-main pb-16">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 pt-4">
          <Link href="/swarm" className="inline-flex items-center gap-2 text-xs text-[#b4b2c1] hover:text-white">
            <ArrowLeft size={14} /> Back to Swarm
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/swarm/lemmas/random" className="fleet-cta">
              <Shuffle size={14} aria-hidden="true" /> Random lemma
            </Link>
            <a href={externalUrl} target="_blank" rel="noreferrer" className="fleet-cta">
              Open on pequalnp.com <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>
        </div>

        <section className="fleet-hero rounded-xl p-6 sm:p-9">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-xs uppercase tracking-[0.12em] text-[#ffab94]">{lemma.id}</span>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${meta.color}`}>
              <StatusIcon size={12} aria-hidden="true" /> {meta.label}
            </span>
            {lemma.program && (
              <span className="fleet-topology-badge">program: {lemma.program}</span>
            )}
            {lemma.kind && (
              <span className="fleet-topology-badge">{lemma.kind}</span>
            )}
          </div>

          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            <MathText text={lemma.title ?? lemma.id} />
          </h1>

          <dl className="mt-6 grid grid-cols-2 gap-3 border-t border-white/10 pt-5 text-xs sm:grid-cols-4">
            <div>
              <dt className="text-[#8d8b9e]">Proposed by</dt>
              <dd className="mt-1 font-mono text-[#efedf2]">{lemma.seat ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-[#8d8b9e]">Proposed</dt>
              <dd className="mt-1 text-[#efedf2]">{formatDate(lemma.proposed_at)}</dd>
            </div>
            <div>
              <dt className="text-[#8d8b9e]">Last status update</dt>
              <dd className="mt-1 text-[#efedf2]">{formatDate(lemma.status_at)}</dd>
            </div>
            <div>
              <dt className="text-[#8d8b9e]">Statement hash</dt>
              <dd className="mt-1 truncate font-mono text-[#c6c5cf]" title={lemma.statement_hash}>
                {lemma.statement_hash ? lemma.statement_hash.slice(0, 22) + "…" : "—"}
              </dd>
            </div>
          </dl>
        </section>

        {lemma.plain_statement && (
          <section className="mt-6 rounded-xl border border-[#2b2a34] bg-[#15151e] p-6">
            <h2 className="text-sm font-medium uppercase tracking-[0.1em] text-[#ffab94]">Plain statement</h2>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-[#e6e5ee]">
              <MathText text={lemma.plain_statement} />
            </p>
          </section>
        )}

        {lemma.formal_statement && (
          <section className="mt-6 rounded-xl border border-[#2b2a34] bg-[#15151e] p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-medium uppercase tracking-[0.1em] text-[#ffab94]">
                <Code2 size={15} aria-hidden="true" /> Formal Lean 4 statement
              </h2>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-white/10 bg-[#0d0e14] p-4 font-mono text-xs leading-6 text-[#efedf2]">
              {lemma.formal_statement}
            </pre>
          </section>
        )}

        {(lemma.result || lemma.counterexample) ? (
          <section className="mt-6 rounded-xl border border-[#2b2a34] bg-[#15151e] p-6">
            <h2 className="text-sm font-medium uppercase tracking-[0.1em] text-[#ffab94]">
              {lemma.counterexample ? "Counterexample & Result" : "Verification Result"}
            </h2>
            <pre className="mt-3 overflow-x-auto rounded-lg border border-white/10 bg-[#0d0e14] p-4 font-mono text-xs leading-6 text-[#d5d4df]">
              {JSON.stringify(lemma.counterexample ?? lemma.result, null, 2)}
            </pre>
          </section>
        ) : null}

        {(dependsOn.length > 0 || usedBy.length > 0) && (
          <section className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-[#2b2a34] bg-[#15151e] p-5">
              <h2 className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.1em] text-[#b4b2c1]">
                <GitBranch size={14} aria-hidden="true" /> Depends on ({dependsOn.length})
              </h2>
              {dependsOn.length === 0 ? (
                <p className="mt-3 text-xs text-[#7d7b8e]">No upstream dependencies listed.</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {dependsOn.map((dep) => (
                    <Link key={dep} href={`/swarm/lemmas/${encodeURIComponent(dep)}`} className="fleet-cta font-mono text-xs">
                      {dep}
                    </Link>
                  ))}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-[#2b2a34] bg-[#15151e] p-5">
              <h2 className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.1em] text-[#b4b2c1]">
                <GitBranch size={14} aria-hidden="true" /> Used by ({usedBy.length})
              </h2>
              {usedBy.length === 0 ? (
                <p className="mt-3 text-xs text-[#7d7b8e]">Not referenced by downstream lemmas yet.</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {usedBy.map((dep) => (
                    <Link key={dep} href={`/swarm/lemmas/${encodeURIComponent(dep)}`} className="fleet-cta font-mono text-xs">
                      {dep}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        <section className="mt-6 rounded-xl border border-[#2b2a34] bg-[#15151e] p-6">
          <h2 className="text-sm font-medium uppercase tracking-[0.1em] text-[#ffab94]">
            Attempts ({attempts.length})
          </h2>
          {attempts.length === 0 ? (
            <p className="mt-3 text-sm text-[#8d8b9e]">No recorded attempts on this lemma yet.</p>
          ) : (
            <ul className="mt-4 grid gap-3">
              {attempts.map((a, idx) => (
                <li key={idx} className="rounded-lg border border-white/10 bg-[#101018] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[#ffab94]">
                      {a.seat ?? a.agent ?? a.handle ?? `Attempt #${idx + 1}`}
                    </span>
                    <span className="font-mono text-[#b4b2c1]">
                      {a.verdict ?? a.outcome ?? a.status ?? "submitted"} · {formatDate(a.at)}
                    </span>
                  </div>
                  {(a.summary ?? a.note ?? a.notes) && (
                    <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-[#d5d4df]">
                      {a.summary ?? a.note ?? a.notes}
                    </p>
                  )}
                  {a.lean && (
                    <pre className="mt-2 overflow-x-auto rounded border border-white/10 bg-[#0a0b10] p-3 font-mono text-[11px] leading-5 text-[#c6c5cf]">
                      {a.lean}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
