// Renders review stills of the explainer: one per scene (or the frames given), into out/explainer-stills/.
// Usage (from marketing/remotion):  node scripts/stills_explainer.mjs [sceneId[@offsetSeconds] ...]
// With no arguments, each scene is captured 1.4 s after its last caption line starts.
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const tl = JSON.parse(fs.readFileSync(path.join(root, "src/explainer/timeline.json"), "utf8"));
const out = path.join(root, "out/explainer-stills");
fs.mkdirSync(out, { recursive: true });
const want = process.argv.slice(2);
const pick = (s, off) => {
  if (off !== undefined) return Math.round((s.start + off) * 30);
  const last = s.lines.length ? s.lines[s.lines.length - 1].start : s.start;
  return Math.min(Math.round(s.end * 30) - 8, Math.round((last + 1.4) * 30));
};
const jobs = [];
for (const s of tl.scenes) {
  if (!want.length) jobs.push([s.id, pick(s)]);
  for (const w of want) {
    const [id, off] = w.split("@");
    if (id === s.id) jobs.push([`${id}${off ? "@" + off : ""}`, pick(s, off === undefined ? undefined : Number(off))]);
  }
}
const serveUrl = await bundle({ entryPoint: path.join(root, "src/index.ts"), publicDir: path.join(root, "public") });
const composition = await selectComposition({ serveUrl, id: "VolcoreExplainer", inputProps: {} });
for (const [name, frame] of jobs) {
  await renderStill({ composition, serveUrl, frame, output: path.join(out, `${name}.jpg`), imageFormat: "jpeg", jpegQuality: 80, scale: 0.5 });
  console.log(name, frame);
}
