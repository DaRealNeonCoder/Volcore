// Pure helpers for the Local AI picker. The desktop host checks every value again before it runs.

export type Source =
  | { kind: "standard"; model: string; quant: string }
  | { kind: "hub"; repo: string; revision: string; file: string; sha256: string }
  | { kind: "local"; path: string };

export type HubFile = { path: string; bytes: number; sha256: string };

// Same rules as the host: one owner and one name, neither starting with a dot.
const segment = /^(?!\.)[A-Za-z0-9._-]{1,96}$/;

/** Accepts `owner/repo` or a pasted `https://huggingface.co/owner/repo...` URL. */
export function normalizeRepoInput(text: string): string {
  const trimmed = text.trim();
  const match = /^(?:https?:\/\/)?(?:www\.)?huggingface\.co\/([^/?#]+\/[^/?#]+)(?:[/?#].*)?$/i.exec(trimmed);
  return (match ? match[1] : trimmed).replace(/\/+$/, "");
}

export function validRepo(text: string): boolean {
  const parts = normalizeRepoInput(text).split("/");
  return parts.length === 2 && parts.every(part => segment.test(part));
}

// The memory the host reserves: the weights plus 1.5 GiB for the KV cache and compute buffers.
export function requiredMiB(bytes: number): number {
  return Math.ceil(bytes / 1048576) + 1536;
}

export function fits(bytes: number, freeMib: number): boolean {
  return requiredMiB(bytes) <= freeMib;
}

// Hugging Face downloads are stored under their SHA-256, the same name the host uses.
export function hubCacheName(sha256: string): string {
  return `${sha256}.gguf`;
}

// The largest file that fits the GPU. If none fits, the smallest one, so the volunteer sees why.
export function recommendFile(files: HubFile[], freeMib: number): HubFile | undefined {
  const sorted = [...files].sort((a, b) => a.bytes - b.bytes);
  return [...sorted].reverse().find(file => fits(file.bytes, freeMib)) ?? sorted[0];
}
