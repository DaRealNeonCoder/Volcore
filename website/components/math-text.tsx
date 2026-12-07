import katex from "katex";
import "katex/dist/katex.min.css";

type Segment =
  | { kind: "text"; value: string }
  | { kind: "code"; value: string }
  | { kind: "math"; value: string; display: boolean };

const MATH_TOKEN =
  /(`[^`\n]+`|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$)/g;

function tokenize(input: string): Segment[] {
  const segments: Segment[] = [];
  let lastIndex = 0;

  for (const match of input.matchAll(MATH_TOKEN)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      segments.push({ kind: "text", value: input.slice(lastIndex, index) });
    }

    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      segments.push({ kind: "code", value: token.slice(1, -1) });
    } else if (token.startsWith("$$") && token.endsWith("$$")) {
      segments.push({ kind: "math", value: token.slice(2, -2).trim(), display: true });
    } else if (token.startsWith("\\[") && token.endsWith("\\]")) {
      segments.push({ kind: "math", value: token.slice(2, -2).trim(), display: true });
    } else if (token.startsWith("\\(") && token.endsWith("\\)")) {
      segments.push({ kind: "math", value: token.slice(2, -2).trim(), display: false });
    } else if (token.startsWith("$") && token.endsWith("$")) {
      segments.push({ kind: "math", value: token.slice(1, -1).trim(), display: false });
    } else {
      segments.push({ kind: "text", value: token });
    }

    lastIndex = index + token.length;
  }

  if (lastIndex < input.length) {
    segments.push({ kind: "text", value: input.slice(lastIndex) });
  }

  return segments;
}

export function MathText({ text, className }: { text?: string | null; className?: string }) {
  if (!text) return null;
  const segments = tokenize(text);

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.kind === "text") {
          return <span key={idx}>{seg.value}</span>;
        }
        if (seg.kind === "code") {
          return (
            <code
              key={idx}
              className="rounded bg-white/10 px-1 py-0.5 font-mono text-[0.9em] text-[#f3e8ff]"
            >
              {seg.value}
            </code>
          );
        }
        try {
          const html = katex.renderToString(seg.value, {
            displayMode: seg.display,
            throwOnError: false,
            strict: false,
            trust: false,
          });
          return (
            <span
              key={idx}
              className={seg.display ? "my-2 block overflow-x-auto" : "inline-block align-baseline"}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return <span key={idx}>{seg.value}</span>;
        }
      })}
    </span>
  );
}
