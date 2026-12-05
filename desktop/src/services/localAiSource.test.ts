import { describe, expect, it } from "vitest";
import { fits, hubCacheName, normalizeRepoInput, recommendFile, requiredMiB, validRepo, type HubFile } from "./localAiSource";

const GB = 1e9;
const file = (name: string, bytes: number): HubFile => ({ path: name, bytes, sha256: name.padEnd(64, "0") });

describe("validRepo", () => {
  it("accepts owner/name repositories and pasted Hugging Face URLs", () => {
    expect(validRepo("Qwen/Qwen3-4B-GGUF")).toBe(true);
    expect(validRepo("owner.name/model_v1.2")).toBe(true);
    expect(validRepo("https://huggingface.co/Qwen/Qwen3-4B-GGUF")).toBe(true);
    expect(normalizeRepoInput("https://huggingface.co/Qwen/Qwen3-4B-GGUF/tree/main")).toBe("Qwen/Qwen3-4B-GGUF");
  });

  it("rejects anything the host would refuse", () => {
    const bad = ["", "Qwen", "a/b/c", "../etc", ".hidden/x", "owner/", "owner/na me", "owner/na?me=1", `o/${"a".repeat(97)}`];
    for (const text of bad) {
      expect(validRepo(text), text).toBe(false);
    }
  });
});

describe("memory fit", () => {
  it("adds 1.5 GiB for the cache and compute buffers", () => {
    expect(requiredMiB(1048576)).toBe(1537);
    expect(requiredMiB(9001752960)).toBe(10121);
  });

  it("compares the requirement with the free GPU memory", () => {
    expect(fits(9001752960, 10121)).toBe(true);
    expect(fits(9001752960, 10120)).toBe(false);
  });
});

describe("recommendFile", () => {
  const files = [file("small.gguf", 1 * GB), file("medium.gguf", 3 * GB), file("large.gguf", 9 * GB)];

  it("picks the largest file that fits", () => {
    expect(recommendFile(files, 6000)?.path).toBe("medium.gguf");
    expect(recommendFile(files, 20000)?.path).toBe("large.gguf");
  });

  it("falls back to the smallest file when nothing fits", () => {
    expect(recommendFile(files, 100)?.path).toBe("small.gguf");
  });

  it("returns nothing for an empty list", () => {
    expect(recommendFile([], 20000)).toBeUndefined();
  });
});

describe("hubCacheName", () => {
  it("names downloads by their SHA-256", () => {
    expect(hubCacheName("a".repeat(64))).toBe(`${"a".repeat(64)}.gguf`);
  });
});
