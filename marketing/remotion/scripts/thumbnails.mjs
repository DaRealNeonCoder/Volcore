// Renders the explainer's YouTube thumbnails (1280×720 JPEGs) with one bundle, into ../edit/volcore-explainer/.
// Usage (from marketing/remotion): node scripts/thumbnails.mjs [A|B|C ...]   (all three if none given)
// OUT_DIR overrides where they go.
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.resolve(process.env.OUT_DIR ?? path.join(root, "../edit/volcore-explainer"));
const THUMBS = {
  A: ["VolcoreExplainerThumb", "thumbnail.jpg"],
  B: ["VolcoreExplainerThumbB", "thumbnail-b.jpg"],
  C: ["VolcoreExplainerThumbC", "thumbnail-c.jpg"],
};
const picks = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(THUMBS);
const serveUrl = await bundle({ entryPoint: path.join(root, "src/index.ts"), publicDir: path.join(root, "public") });
for (const key of picks) {
  const [id, file] = THUMBS[key.toUpperCase()] ?? [];
  if (!id) throw new Error(`No thumbnail "${key}". Use A, B or C.`);
  const composition = await selectComposition({ serveUrl, id, inputProps: {} });
  const output = path.join(OUT_DIR, file);
  await renderStill({ composition, serveUrl, output, imageFormat: "jpeg", jpegQuality: 95 });
  console.log("wrote", output);
}
