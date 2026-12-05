"use client";

import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";

const TOKEN_RE =
  /(\/\/[^\n]*|`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:const|let|var|await|async|function|return|if|else|export|import|from|true|false|null|undefined)\b|\b\d+(?:\.\d+)?\b)/g;

function highlightLine(line: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;

  while ((match = TOKEN_RE.exec(line)) !== null) {
    if (match.index > last) {
      parts.push(line.slice(last, match.index));
    }
    const token = match[0];
    let cls = "text-[#d6d9f0]";
    if (token.startsWith("//")) cls = "text-[#6b7280] italic";
    else if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) cls = "text-[#86efac]";
    else if (/^\d/.test(token)) cls = "text-[#fbbf24]";
    else if (token === "true" || token === "false" || token === "null" || token === "undefined") cls = "text-[#fbbf24]";
    else cls = "text-[#f472b6]";

    parts.push(
      <span key={match.index} className={cls}>
        {token}
      </span>,
    );
    last = match.index + token.length;
  }

  if (last < line.length) {
    parts.push(line.slice(last));
  }
  return parts;
}

export function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const lines = code.split("\n");

  return (
    <div className="rounded-2xl border border-white/10 bg-[#101117]">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
        <span className="font-mono text-[11px] text-[#858691]">{label ?? "JavaScript (Node 18+)"}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-[#d6d9f0] transition hover:bg-white/10"
        >
          {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="whitespace-pre-wrap break-words p-4 font-mono text-xs leading-6 text-[#d6d9f0]">
        <code>
          {lines.map((line, i) => (
            <span key={i} className="block">
              {line.length > 0 ? highlightLine(line) : "\n"}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
