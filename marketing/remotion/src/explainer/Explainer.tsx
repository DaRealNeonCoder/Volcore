// Volcore YouTube explainer: 1920×1080, 30 fps, captions only (no voice), dynamic motion graphics,
// multi-mood emotional music, tempo visualizers, and sound effects.
// Script and caption text: src/explainer/script.json → scripts/make_explainer_timeline.py → timeline.json.
// Music & beats: scripts/make_music_explainer.py → public/explainer/music.wav + src/explainer/music_beats.json.
// Extra SFX + grain: scripts/make_sfx_explainer.py (plus public/idle/sfx).
import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, random, staticFile, useCurrentFrame } from "remotion";
import timeline from "./timeline.json";
import musicBeats from "./music_beats.json";
import { C, clamp, ease, FPS, INTER, prog, SceneData, SceneProvider, TempoBars, TIGHT } from "./kit";
import * as A from "./scenesA";
import * as B from "./scenesB";

export const EXPLAINER_FPS = FPS;
const SCENES = timeline.scenes as SceneData[];
export const EXPLAINER_FRAMES = Math.ceil(timeline.duration * FPS);
const sec = (s: number) => Math.round(s * FPS);

type BeatSeg = { start: number; end: number; style: string; bpm: number; energy: number };
const BEATS = (musicBeats as { segments: BeatSeg[] }).segments;

const VIEWS: Record<string, React.FC> = {
  IdleGpu: A.IdleGpu, TwoFronts: A.TwoFronts, TitleCard: A.TitleCard, SectionStinger: A.SectionStinger, Chapter: A.SectionStinger,
  DayClock: A.DayClock, Demand: A.Demand, TwoDoors: A.TwoDoors, VastWalls: A.VastWalls, Quote: A.Quote, Unverified: A.Unverified,
  SaladSteps: A.SaladSteps, Rates: A.Rates, Tradeoff: A.Tradeoff, HostApp: A.HostApp, Boxes: A.Boxes, Gates: A.Gates,
  SaladHandoff: A.SaladHandoff, Billing: A.Billing, Honest: A.Honest,
  November: B.November, Sudoku: B.Sudoku, Fleet: B.Fleet, MergeStorm: B.MergeStorm, Insight: B.Insight, Clash: B.Clash,
  Queue: B.Queue, Paywall: B.Paywall, ProblemMap: B.ProblemMap, Folding: B.Folding, SecondHalf: B.SecondHalf, Publish: B.Publish,
  Sentence: B.Sentence, Leases: B.Leases, Review: B.Review, LocalAI: B.LocalAI, GpuWake: B.GpuWake, Outro: B.Outro,
  EndCard: B.EndCard,
};

const cuesOf = (s: SceneData) => s.lines.map((l) => sec(l.start - s.start));
const span = (s: SceneData) => [sec(s.start), sec(s.end)] as const;

// ---------- dynamic emotional background + micro tempo strip ----------

const MOOD_PALETTE: Record<string, { g1: string; g2: string; base: string; gridOp: number; bar1: string; bar2: string }> = {
  hype_cyber: { g1: "rgba(167,121,255,0.24)", g2: "rgba(255,122,77,0.22)", base: "#0B0B14", gridOp: 0.85, bar1: C.purple, bar2: C.hot },
  deadpan_idle: { g1: "rgba(100,118,145,0.10)", g2: "rgba(65,75,95,0.08)", base: "#090B10", gridOp: 0.35, bar1: "#7B8BA6", bar2: "#556075" },
  campfire_lofi: { g1: "rgba(232,120,66,0.20)", g2: "rgba(245,196,81,0.12)", base: "#0E0C10", gridOp: 0.55, bar1: C.hot, bar2: C.yellow },
  bouncy_groove: { g1: "rgba(232,93,58,0.18)", g2: "rgba(108,124,255,0.16)", base: "#0C0D13", gridOp: 0.65, bar1: C.accent, bar2: C.blue },
  tension_pulse: { g1: "rgba(255,90,95,0.22)", g2: "rgba(245,196,81,0.15)", base: "#110B0E", gridOp: 0.75, bar1: C.red, bar2: C.yellow },
  curious_pluck: { g1: "rgba(108,124,255,0.20)", g2: "rgba(84,217,154,0.14)", base: "#0B0D14", gridOp: 0.65, bar1: C.blue, bar2: C.green },
  vast_grind: { g1: "rgba(255,62,70,0.28)", g2: "rgba(130,36,52,0.22)", base: "#12090C", gridOp: 0.9, bar1: C.red, bar2: C.accent },
  bleak_drone: { g1: "rgba(140,42,50,0.14)", g2: "rgba(50,54,70,0.10)", base: "#0A0A0E", gridOp: 0.35, bar1: C.red, bar2: C.muted },
  bleak_deflated: { g1: "rgba(160,55,65,0.18)", g2: "rgba(70,60,90,0.12)", base: "#0B0A10", gridOp: 0.4, bar1: C.red, bar2: C.blue },
  salad_cheer: { g1: "rgba(84,217,154,0.30)", g2: "rgba(140,255,200,0.16)", base: "#091311", gridOp: 0.75, bar1: C.green, bar2: "#9BFFD0" },
  skeptic_funk: { g1: "rgba(245,196,81,0.20)", g2: "rgba(232,93,58,0.15)", base: "#100E0C", gridOp: 0.65, bar1: C.yellow, bar2: C.hot },
  volcore_hero: { g1: "rgba(232,93,58,0.22)", g2: "rgba(84,217,154,0.15)", base: "#0C0D12", gridOp: 0.75, bar1: C.accent, bar2: C.green },
  chaos_swarm: { g1: "rgba(167,121,255,0.26)", g2: "rgba(255,90,95,0.24)", base: "#100A14", gridOp: 0.95, bar1: C.purple, bar2: C.red },
  cinematic_swell: { g1: "rgba(84,217,154,0.22)", g2: "rgba(108,124,255,0.22)", base: "#0A0E14", gridOp: 0.65, bar1: C.green, bar2: C.blue },
  silence: { g1: "rgba(255,122,77,0.06)", g2: "rgba(90,106,242,0.05)", base: "#07080B", gridOp: 0.2, bar1: C.muted, bar2: C.dim },
};

const activeBeatAt = (t: number): BeatSeg => {
  for (let i = BEATS.length - 1; i >= 0; i--) {
    if (t >= BEATS[i].start - 0.001) return BEATS[i];
  }
  return BEATS[0] ?? { start: 0, end: 10, style: "volcore_hero", bpm: 116, energy: 0.8 };
};

const Background: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const seg = activeBeatAt(t);
  const pal = MOOD_PALETTE[seg.style] ?? MOOD_PALETTE.volcore_hero;
  const beatPos = seg.bpm > 0 ? (t - seg.start) * (seg.bpm / 60) : 0;
  const pulse = seg.bpm > 0 ? Math.exp(-((beatPos % 1) * 5.5)) * seg.energy : 0;
  const speed = seg.bpm > 115 ? 0.55 : seg.bpm > 0 ? 0.3 : 0.08;
  const x1 = 22 + Math.sin(f / 85) * 14;
  const y1 = 25 + Math.cos(f / 105) * 10;
  const x2 = 78 + Math.cos(f / 95) * 14;
  const y2 = 75 + Math.sin(f / 115) * 10;
  const rad1 = 1050 + pulse * 140;
  const rad2 = 1050 + pulse * 120;

  return (
    <AbsoluteFill style={{ background: pal.base }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(${rad1.toFixed(0)}px 820px at ${x1}% ${y1}%, ${pal.g1}, transparent 70%), radial-gradient(${rad2.toFixed(0)}px 900px at ${x2}% ${y2}%, ${pal.g2}, transparent 70%)`,
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: "radial-gradient(rgba(255,255,255,0.065) 1.5px, transparent 1.5px)",
          backgroundSize: "48px 48px",
          backgroundPosition: `${(f * speed) % 48}px 0px`,
          opacity: pal.gridOp * (0.85 + 0.25 * pulse),
        }}
      />
    </AbsoluteFill>
  );
};

// Subtle micro tempo pulse tucked unobtrusively into the bottom-right corner whenever music is playing.
const TempoAccent: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const seg = activeBeatAt(t);
  const scene = SCENES.find((s) => f >= sec(s.start) && f < sec(s.end));
  if (!seg || seg.bpm <= 0 || scene?.v === "SectionStinger" || scene?.v === "EndCard") return null;
  const pal = MOOD_PALETTE[seg.style] ?? MOOD_PALETTE.volcore_hero;
  return (
    <div style={{ position: "absolute", right: 36, bottom: 16, opacity: 0.34, pointerEvents: "none" }}>
      <TempoBars bpm={seg.bpm} bars={14} color={pal.bar1} color2={pal.bar2} width={112} height={20} intensity={seg.energy} />
    </div>
  );
};

const Finish: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 85% 75% at 50% 45%, transparent 60%, rgba(0,0,0,0.6) 100%)", pointerEvents: "none" }} />
      <AbsoluteFill
        style={{
          backgroundImage: `url(${staticFile("explainer/grain.png")})`,
          backgroundSize: "512px 512px",
          backgroundPosition: `${Math.floor(random(`gx${f}`) * 512)}px ${Math.floor(random(`gy${f}`) * 512)}px`,
          opacity: 0.045,
          mixBlendMode: "overlay",
          pointerEvents: "none",
        }}
      />
    </>
  );
};

// Varied kinetic transitions between scenes (no monotonous slideshow fade!)
type TransKind = "cut" | "whipL" | "whipR" | "slam" | "lift";
const TRANS: Record<string, TransKind> = {
  idle: "cut",
  intro: "slam",
  ch1: "slam",
  day: "whipL",
  demand: "whipL",
  doors: "lift",
  vast: "whipL",
  quote: "cut",
  unverified: "whipL",
  salad: "cut",
  rates: "whipR",
  tradeoff: "whipL",
  host: "slam",
  boxes: "whipL",
  gates: "whipL",
  saladok: "whipR",
  billing: "lift",
  honest: "lift",
  ch2: "slam",
  november: "whipL",
  pnp: "whipL",
  fleet: "slam",
  gta: "whipL",
  insight: "cut",
  clash: "whipL",
  queue: "whipR",
  paywall: "whipL",
  problems: "slam",
  folding: "lift",
  second: "slam",
  sentence: "whipL",
  lease: "whipL",
  review: "whipL",
  localai: "whipL",
  wake: "slam",
  outro: "lift",
  end: "lift",
};

const SceneTransition: React.FC<{ id: string; dur: number; first: boolean; children: React.ReactNode }> = ({ id, dur, first, children }) => {
  const f = useCurrentFrame();
  if (first) {
    const out = interpolate(f, [dur - 5, dur], [1, 0], clamp);
    return <AbsoluteFill style={{ opacity: out }}>{children}</AbsoluteFill>;
  }
  const kind = TRANS[id] ?? "lift";
  const out = interpolate(f, [dur - 6, dur], [1, 0], clamp);

  if (kind === "cut") {
    const punch = interpolate(f, [0, 5], [1.035, 1], { ...clamp, easing: ease });
    return <AbsoluteFill style={{ opacity: out, transform: `scale(${punch})` }}>{children}</AbsoluteFill>;
  }
  if (kind === "whipL" || kind === "whipR") {
    const dir = kind === "whipL" ? 1 : -1;
    const p = interpolate(f, [0, 9], [0, 1], { ...clamp, easing: ease });
    const dx = (1 - p) * 140 * dir;
    const skew = (1 - p) * 3.5 * dir;
    return <AbsoluteFill style={{ opacity: Math.min(prog(f, 0, 5), out), transform: `translateX(${dx.toFixed(1)}px) skewX(${skew.toFixed(2)}deg)` }}>{children}</AbsoluteFill>;
  }
  if (kind === "slam") {
    const p = interpolate(f, [0, 8], [0, 1], { ...clamp, easing: ease });
    const s = 0.94 + 0.06 * p;
    return <AbsoluteFill style={{ opacity: Math.min(prog(f, 0, 5), out), transform: `scale(${s.toFixed(4)})` }}>{children}</AbsoluteFill>;
  }
  const inn = interpolate(f, [0, 9], [0, 1], { ...clamp, easing: ease });
  const lift = (1 - inn) * 18;
  return <AbsoluteFill style={{ opacity: Math.min(inn, out), transform: `translateY(${lift.toFixed(1)}px)` }}>{children}</AbsoluteFill>;
};

// Source credit moved to BOTTOM-LEFT (no persistent top-left chapter text!).
const SourceCredit: React.FC = () => {
  const f = useCurrentFrame();
  const s = SCENES.find((x) => f >= sec(x.start) && f < sec(x.end));
  if (!s || !s.src) return null;
  const local = f - sec(s.start);
  const dur = sec(s.end) - sec(s.start);
  const srcO = prog(local, 10, 10) * interpolate(local, [dur - 8, dur], [1, 0], clamp);
  return (
    <div
      style={{
        position: "absolute",
        left: 36,
        bottom: 14,
        maxWidth: 920,
        textAlign: "left",
        fontFamily: INTER,
        fontWeight: 500,
        fontSize: 16,
        color: C.muted,
        opacity: srcO * 0.82,
        lineHeight: 1.25,
        textShadow: "0 2px 8px rgba(0,0,0,0.9)",
        pointerEvents: "none",
      }}
    >
      Source: {s.src}
    </div>
  );
};

// ---------- captions ----------

type Word = { text: string; hi: boolean };
const words = (t: string): Word[] => {
  const out: Word[] = [];
  let hi = false;
  let cur = "";
  let curHi = false;
  for (const ch of t) {
    if (ch === "*") {
      hi = !hi;
      if (hi) curHi = true;
      continue;
    }
    if (ch === " ") {
      if (cur) out.push({ text: cur, hi: curHi });
      cur = "";
      curHi = hi;
      continue;
    }
    if (hi) curHi = true;
    cur += ch;
  }
  if (cur) out.push({ text: cur, hi: curHi });
  return out;
};

const LINES = SCENES.flatMap((s) => s.lines.map((l) => ({ ...l, w: words(l.text) })));

const Captions: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const l = LINES.find((x) => t >= x.start && t < x.end + 0.1);
  return (
    <>
      <AbsoluteFill style={{ background: "linear-gradient(180deg, transparent 70%, rgba(6,7,10,0.80) 86%, rgba(6,7,10,0.94) 100%)", pointerEvents: "none" }} />
      {l ? (
        <div style={{ position: "absolute", left: 0, right: 0, top: 842, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
          <div
            style={{
              maxWidth: 1560,
              textAlign: "center",
              fontFamily: INTER,
              fontWeight: 700,
              fontSize: 52,
              lineHeight: 1.2,
              letterSpacing: -0.5,
              color: C.text,
              textWrap: "balance",
              opacity: interpolate(f, [sec(l.end) - 5, sec(l.end) + 3], [1, 0], clamp),
              textShadow: "0 4px 18px rgba(0,0,0,0.9)",
            }}
          >
            {l.w.map((w, i) => {
              const p = prog(f, sec(l.start) + i * 1.05, 8);
              return (
                <React.Fragment key={i}>
                  <span style={{ display: "inline-block", opacity: p, transform: `translateY(${(1 - p) * 14}px)`, color: w.hi ? C.hot : C.text, fontFamily: w.hi ? TIGHT : INTER, fontWeight: w.hi ? 800 : 700 }}>{w.text}</span>
                  {i < l.w.length - 1 ? " " : ""}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ) : null}
    </>
  );
};

// ---------- sound ----------

type Fx = { at: number; src: string; vol: number };
const I = (n: string) => `idle/sfx/${n}.wav`;
const X = (n: string) => `explainer/sfx/${n}.wav`;
const range = (a: number, b: number, step: number) => {
  const out: number[] = [];
  for (let x = a; x < b; x += step) out.push(x);
  return out;
};

// Per-scene cues, in scene-local frames. c(i, off) is caption line i's start plus off.
const PLAN: Record<string, (c: (i: number, off?: number) => number, dur: number) => [number, string, number][]> = {
  TwoFronts: (c) => [
    [2, X("impact_hall"), 0.42],
    [c(1, -2), X("whip"), 0.34],
    [c(1), X("drop"), 0.44],
    [c(2), I("pop"), 0.22],
    [c(2, 14), I("pop"), 0.22],
    [c(2, 28), I("pop"), 0.22],
  ],
  IdleGpu: (c) => [
    [0, X("scratch"), 0.42],
    [c(0, 8), I("fan"), 0.42],
    [c(0, 44), I("thud"), 0.16],
    [c(0, 50), X("sad_horn"), 0.20],
    [c(1, -2), X("swish"), 0.24],
    [c(1, 6), I("pop"), 0.20],
    [c(1, 20), I("pop"), 0.20],
  ],
  TitleCard: (c) => [
    [c(0), X("swish"), 0.22],
    [c(1), I("pop"), 0.22],
    [c(2), I("chime"), 0.20],
    [c(3), X("stamp"), 0.36],
    [c(3, 5), I("pop"), 0.18],
    [c(3, 12), I("pop"), 0.18],
    [c(3, 19), I("pop"), 0.18],
  ],
  SectionStinger: () => [
    [-22, X("reverse"), 0.36],
    [14, X("drop"), 0.56],
    [16, X("whip"), 0.20],
  ],
  DayClock: (c) => [
    [6, I("whoosh"), 0.14],
    ...[0, 1, 2, 3].map((k) => [c(0, 12 + k * 11), X("blip"), 0.08] as [number, string, number]),
    [c(1), I("pop"), 0.16],
    [c(1, 8), I("pop"), 0.16],
    [c(1, 16), I("pop"), 0.16],
  ],
  Demand: (c) => [
    ...range(0, 6, 1).map((i) => [c(0, i * 6), I("pop"), 0.13] as [number, string, number]),
    [c(1), X("swish"), 0.18],
    [c(2, -1), X("scratch"), 0.38],
    [c(2, 3), X("error"), 0.28],
    [c(2, 4), X("impact_hall"), 0.36],
  ],
  TwoDoors: (c) => [
    [c(0), X("swish"), 0.16],
    [c(1), X("whip"), 0.24],
    [c(1, 4), I("pop"), 0.22],
    [c(2), X("whip"), 0.24],
    [c(2, 4), I("pop"), 0.22],
  ],
  VastWalls: (c) => [
    [c(0), I("pop"), 0.18],
    ...[1, 2, 3, 4, 5].map((i) => [c(i), I("clack"), 0.30] as [number, string, number]),
    ...[3, 4, 5].map((i) => [c(i, 2), I("thud"), 0.24] as [number, string, number]),
    [c(1, 4), X("type"), 0.18],
    ...[0, 1, 2, 3].map((k) => [c(2, 10 + k * 9), X("click"), 0.22] as [number, string, number]),
    [c(3), I("whoosh"), 0.16],
    [c(4, 30), X("error"), 0.26],
    [c(5, 4), I("glitch"), 0.20],
  ],
  // EXACT typing duration: type_quote.wav is 1.10s (33 frames), ending right on the final period!
  Quote: (c) => [
    [c(0, 6), X("swish"), 0.14],
    [c(1), X("type_quote"), 0.38],
  ],
  Unverified: (c) => [
    [c(0), I("pop"), 0.14],
    [c(0, 10), I("pop"), 0.14],
    [c(0, 24), X("error"), 0.14],
    ...range(0, 5, 1).map((i) => [c(1, i * 4), I("tap"), 0.22] as [number, string, number]),
    [c(1, 16), I("coin"), 0.18],
    [c(2), X("vine_boom"), 0.60],
    [c(2, 22), X("sad_horn"), 0.24],
  ],
  SaladSteps: (c) => [
    [0, X("drop"), 0.36],
    ...[0, 1, 2].map((i) => [c(0, 14 + i * 14), X("success"), 0.22] as [number, string, number]),
    [c(1, 2), X("yay"), 0.42],
    [c(2, -1), X("scratch"), 0.44],
    [c(2, 2), X("buzzer"), 0.46],
    [c(2, 10), X("stamp"), 0.40],
  ],
  Rates: (c) => [
    [c(0, 6), I("whoosh"), 0.14],
    [c(0, 30), X("blip"), 0.14],
    [c(1, 2), I("whoosh"), 0.14],
    [c(1, 26), X("blip"), 0.14],
    [c(2), X("click"), 0.18],
    [c(2, 16), I("pop"), 0.20],
  ],
  // EXACT 30-frame (1.00s) riser peaks RIGHT at cue(3) when Volcore lands in the empty corner!
  Tradeoff: (c) => [
    [c(0, 6), I("pop"), 0.20],
    [c(0, 26), I("pop"), 0.20],
    [c(1), I("glitch"), 0.18],
    [c(2), X("click"), 0.20],
    [c(3) - 30, X("riser_1s"), 0.40],
    [c(3), X("drop"), 0.52],
    [c(3, 2), I("chime"), 0.24],
  ],
  HostApp: (c) => [
    [c(0), X("swish"), 0.16],
    ...[0, 1, 2].map((i) => [c(1, 6 + i * 8), I("pop"), 0.18] as [number, string, number]),
    ...[0, 1, 2].map((i) => [c(2, 4 + i * 10), X("click"), 0.22] as [number, string, number]),
    [c(3, 6), X("click"), 0.26],
    [c(3, 22), I("chime"), 0.22],
  ],
  Boxes: (c) => [
    [c(0), I("thud"), 0.22],
    [c(1), X("error"), 0.24],
    [c(2), X("impact_hall"), 0.36],
    [c(3), I("thud"), 0.24],
    [c(3, 14), X("stamp"), 0.28],
    [c(4, 14), I("zap"), 0.14],
  ],
  Gates: (c) => [
    [c(0), I("whoosh"), 0.14],
    ...[0, 1, 2, 3, 4].map((i) => [c(1) + (i + 1) * 22 - 4, X("success"), 0.18] as [number, string, number]),
    [c(1) + 110, I("chime"), 0.22],
  ],
  SaladHandoff: (c, d) => {
    const t0 = c(1, 4);
    const len = Math.max(40, d - t0 - 24);
    return [
      [c(0), I("pop"), 0.16],
      [t0 + 0.35 * len, X("click"), 0.28],
      [t0 + 0.67 * len, X("success"), 0.20],
    ];
  },
  Billing: (c) => [
    [c(0, 8), I("coin"), 0.16],
    [c(1, 6), X("click"), 0.18],
    [c(1, 40), X("success"), 0.18],
  ],
  Honest: (c) => [
    [c(0), X("swish"), 0.14],
    [c(1, 4), I("pop"), 0.18],
    [c(2), X("click"), 0.16],
    [c(3, 6), I("whoosh"), 0.16],
    [c(3, 28), X("success"), 0.20],
    ...[0, 1, 2].map((i) => [c(4, 6 + i * 9), X("success"), 0.18] as [number, string, number]),
  ],
  November: (c) => [
    [c(0, 4), X("swish"), 0.16],
    [c(1, 4), I("pop"), 0.20],
    [c(1, 18), I("pop"), 0.20],
    [c(2), I("chime"), 0.24],
  ],
  Sudoku: (c) => [
    [c(0), I("pop"), 0.20],
    ...[0, 2, 4, 6, 8].map((i) => [c(1, 6 + i * 4), X("blip"), 0.08] as [number, string, number]),
    [c(1, 44), X("success"), 0.16],
    [c(2), X("swish"), 0.16],
    [c(3), I("coin"), 0.16],
  ],
  Fleet: (c) => [
    [c(0), I("pop"), 0.18],
    [c(1, 8), X("swish"), 0.18],
    [c(2, 4), I("whoosh"), 0.16],
    ...[0, 1, 2, 3].map((i) => [c(3, 10 + i * 9), i === 2 ? X("error") : X("click"), i === 2 ? 0.16 : 0.16] as [number, string, number]),
  ],
  MergeStorm: (c) => [
    [c(0), I("pop"), 0.20],
    [c(1), I("tap"), 0.20],
    [c(1, 16), I("pop"), 0.16],
    [c(2, 4), I("whoosh"), 0.18],
    [c(3), I("glitch"), 0.16],
  ],
  Insight: (c) => [
    [c(2) - 30, X("riser_1s"), 0.38],
    [c(2, 2), X("impact_hall"), 0.64],
  ],
  Clash: (c) => [
    ...[0, 1, 2, 3].map((k) => [c(0, 8 + k * 16), X("blip"), 0.08] as [number, string, number]),
    [c(1), I("pop"), 0.16],
    [c(1, 16), X("swish"), 0.16],
    [c(1, 36), X("error"), 0.30],
    [c(2), X("type"), 0.16],
    [c(2, 24), I("thud"), 0.26],
  ],
  Queue: (c) => [
    ...[0, 1, 2, 3, 4].map((i) => [c(0, 10 + i * 11), I("tap"), 0.12] as [number, string, number]),
    [c(0, 70), X("stamp"), 0.28],
    [c(1), X("click"), 0.16],
  ],
  Paywall: (c) => [
    [c(0), I("pop"), 0.16],
    [c(0, 50), X("error"), 0.14],
    [c(1), I("thud"), 0.26],
    [c(1, 4), X("error"), 0.20],
  ],
  ProblemMap: (c) => [
    [c(0, 6), I("pop"), 0.22],
    [c(0, 16), I("pop"), 0.22],
    [c(0, 26), I("pop"), 0.22],
    [c(0, 30), X("stamp"), 0.34],
    [c(1, 2), X("click"), 0.18],
    [c(1, 22), X("click"), 0.18],
    [c(1, 42), X("error"), 0.20],
  ],
  Folding: (c) => [
    [c(0), I("pop"), 0.14],
    [c(0, 8), I("pop"), 0.14],
    [c(1, 4), X("drop"), 0.34],
    [c(1, 14), I("whoosh"), 0.16],
    [c(2), I("clack"), 0.24],
  ],
  SecondHalf: (c) => [
    [c(0, 8), X("drop"), 0.38],
    [c(1, 8), X("swish"), 0.18],
    ...[0, 1, 2, 3].map((i) => [c(1, 40) + i * 9, I("pop"), 0.13] as [number, string, number]),
  ],
  // EXACT typing duration: type_sentence.wav is 1.72s (52 frames) matching typeDur=51!
  Sentence: (c) => [
    [c(0), X("swish"), 0.14],
    [c(1), X("type_sentence"), 0.30],
    ...[0, 1, 2, 3].map((i) => [c(1) + 57 + i * 9, X("blip"), 0.12] as [number, string, number]),
    ...[0, 1, 2].map((i) => [c(2, i * 6), I("pop"), 0.14] as [number, string, number]),
  ],
  Leases: (c) => [
    ...[0, 1, 2, 3].map((i) => [c(0, 8 + i * 6), X("click"), 0.18] as [number, string, number]),
    [c(1, 20), X("error"), 0.20],
    [c(1, 54), X("swish"), 0.16],
    [c(1, 80), X("click"), 0.22],
    [c(1, 100), X("success"), 0.18],
  ],
  Review: (c) => [
    [c(0), X("swish"), 0.14],
    [c(1, 10), X("click"), 0.26],
    [c(1, 14), X("stamp"), 0.40],
    [c(1, 16), X("success"), 0.16],
    [c(1, 50), X("click"), 0.26],
    [c(1, 52), X("stamp"), 0.32],
    [c(2, 20), X("click"), 0.26],
    [c(2, 24), X("stamp"), 0.40],
    [c(2, 26), X("success"), 0.16],
  ],
  LocalAI: (c) => [
    [c(0), X("swish"), 0.14],
    [c(1, 10), X("click"), 0.26],
    [c(2, 4), X("click"), 0.28],
    [c(2, 34), X("success"), 0.22],
    [c(3), X("whip"), 0.26],
    [c(3, 6), I("pop"), 0.22],
    [c(3, 16), I("pop"), 0.22],
    [c(3, 22), I("chime"), 0.24],
  ],
  GpuWake: (c) => [
    [c(1, 4), X("spinup"), 0.48],
    [c(2, 6), I("pop"), 0.22],
    [c(2, 18), I("pop"), 0.22],
  ],
  Outro: (c) => [
    [c(0), I("chime"), 0.22],
    [c(1), I("pop"), 0.18],
    [c(2), I("chime"), 0.26],
  ],
  EndCard: () => [[4, I("chime"), 0.20]],
};

const SFX: Fx[] = SCENES.flatMap((s, i) => {
  const [a, b] = span(s);
  const cues = cuesOf(s);
  const c = (k: number, off = 0) => (cues[k] ?? b - a) + off;
  const own = (PLAN[s.v]?.(c, b - a) ?? []).map(([at, src, vol]) => ({ at: a + at, src, vol }));
  const kind = TRANS[s.id] ?? "lift";
  const enter =
    i > 0 && s.v !== "SectionStinger" && SCENES[i - 1].v !== "SectionStinger" && kind !== "cut"
      ? [{ at: a - 3, src: kind === "whipL" || kind === "whipR" ? X("whip") : I("whoosh"), vol: kind === "whipL" || kind === "whipR" ? 0.16 : 0.07 }]
      : [];
  return [...enter, ...own];
}).filter((x) => x.at >= 0 && x.at < EXPLAINER_FRAMES);

const FxAt: React.FC<{ fx: Fx }> = ({ fx }) => (
  <Sequence from={Math.round(fx.at)} durationInFrames={90} layout="none">
    <Audio src={staticFile(fx.src)} volume={fx.vol} />
  </Sequence>
);

// ---------- composition ----------

export const Explainer: React.FC<{ music?: boolean; sfx?: boolean }> = ({ music = true, sfx = true }) => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Background />
    {SCENES.map((s, i) => {
      const [a, b] = span(s);
      const View = VIEWS[s.v];
      if (!View) return null;
      return (
        <Sequence key={s.id} from={a} durationInFrames={b - a} name={`${s.id} · ${s.v}`}>
          <SceneProvider value={{ s, dur: b - a, cues: cuesOf(s) }}>
            <SceneTransition id={s.id} dur={b - a} first={i === 0}>
              <View />
            </SceneTransition>
          </SceneProvider>
        </Sequence>
      );
    })}
    <Captions />
    <SourceCredit />
    <TempoAccent />
    <Finish />
    {music ? <Audio src={staticFile("explainer/music.wav")} volume={0.82} /> : null}
    <Audio src={staticFile("idle/sfx/roomtone.wav")} loop volume={0.20} />
    {sfx ? SFX.map((fx, i) => <FxAt key={i} fx={fx} />) : null}
  </AbsoluteFill>
);
