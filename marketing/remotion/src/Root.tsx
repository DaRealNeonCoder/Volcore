import { Composition } from "remotion";
import { KIT_FPS, ReelCover, ReelKit, reelCoverDefaults, reelKitDefaults, reelKitMetadata } from "./ReelKit";
import { GEN } from "./gen/registry";
import { FPS as IDLE_FPS, IdleHardware, TOTAL_FRAMES as IDLE_FRAMES } from "./idle/IdleHardware";
import { IdleHardwareV3, TOTAL_FRAMES_V3 as IDLE_V3_FRAMES } from "./idle/IdleHardwareV3";
import { GtaDecomp, GTA_TOTAL_FRAMES, GTA_FPS } from "./idle/GtaDecompShort";
import { Explainer, EXPLAINER_FPS, EXPLAINER_FRAMES } from "./explainer/Explainer";
import { ExplainerThumb, ExplainerThumbChoice, ExplainerThumbSwarm } from "./explainer/Thumb";

// Created by kit.py new. The kit (src/ReelKit.tsx, src/kit/) is updated by kit.py update; this file is yours.
export const RemotionRoot: React.FC = () => {
  return (
    <>
      {/* The template for any brand: the data comes as props (visual_plan.py export --props):
          npx remotion render ReelKit out/<name>.mp4 --props=edit/<id>/reelkit-props.json */}
      <Composition
        id="ReelKit"
        component={ReelKit}
        durationInFrames={90}
        fps={KIT_FPS}
        width={1080}
        height={1920}
        defaultProps={reelKitDefaults}
        calculateMetadata={reelKitMetadata}
      />
      {/* The cover (a still): a video frame + the hook, same props as ReelKit:
          npx remotion still ReelCover edit/<id>/cover.png --props=edit/<id>/reelkit-props.json */}
      <Composition id="ReelCover" component={ReelCover} durationInFrames={1} fps={KIT_FPS} width={1080} height={1920}
        defaultProps={reelCoverDefaults} />
      {/* Idle-hardware short (marketing/idle-hardware-short-blueprint.md) */}
      <Composition id="IdleHardware" component={IdleHardware} durationInFrames={IDLE_FRAMES} fps={IDLE_FPS} width={1080} height={1920} />
      <Composition id="IdleHardwareV3" component={IdleHardwareV3} durationInFrames={IDLE_V3_FRAMES} fps={IDLE_FPS} width={1080} height={1920} defaultProps={{ music: true }} />
      {/* GTA 6 decompilation hook short (marketing/edit/gta-decomp/project.md) */}
      <Composition id="GtaDecomp" component={GtaDecomp} durationInFrames={GTA_TOTAL_FRAMES} fps={GTA_FPS} width={1080} height={1920} defaultProps={{ music: true }} />
      {/* Volcore YouTube explainer, 16:9, captions only (marketing/edit/volcore-explainer/project.md) */}
      <Composition id="VolcoreExplainer" component={Explainer} durationInFrames={EXPLAINER_FRAMES} fps={EXPLAINER_FPS} width={1920} height={1080} defaultProps={{ music: true, sfx: true }} />
      {/* Its YouTube thumbnails (stills): node scripts/thumbnails.mjs. The first is the main one; B and C are for YouTube's Test & Compare. */}
      <Composition id="VolcoreExplainerThumb" component={ExplainerThumb} durationInFrames={1} fps={30} width={1280} height={720} />
      <Composition id="VolcoreExplainerThumbB" component={ExplainerThumbSwarm} durationInFrames={1} fps={30} width={1280} height={720} />
      <Composition id="VolcoreExplainerThumbC" component={ExplainerThumbChoice} durationInFrames={1} fps={30} width={1280} height={720} />
      {/* Code scenes for B-roll (codescene.py scaffold / render) */}
      {GEN.map((g) => (
        <Composition key={g.id} id={g.id} component={g.component} durationInFrames={g.durationInFrames} fps={30} width={1080} height={1920} />
      ))}
    </>
  );
};
