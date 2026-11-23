// Idle-hardware short, draft 3: full-bleed faceless style.
// Real screenshots (TweakTown headline, Altman's post on x.com, the live Volcore download page),
// code-made product shots, push-ins and punch cuts, big centered word-by-word captions.
// Voice: python -I scripts/make_audio_idle.py   Render: npx remotion render src/index.ts IdleHardwareV3 out/<name>.mp4
import React from "react";
import { AbsoluteFill, Audio, Easing, Img, Sequence, interpolate, random, spring, staticFile, useCurrentFrame } from "remotion";
import * as InterMod from "@remotion/google-fonts/Inter";
import * as TightMod from "@remotion/google-fonts/InterTight";
import timingsJson from "./timings.json";

const { fontFamily: INTER } = InterMod.loadFont("normal", { weights: ["500", "700", "900"], subsets: ["latin"] });
const { fontFamily: TIGHT } = TightMod.loadFont("normal", { weights: ["800", "900"], subsets: ["latin"] });

export const FPS = 30;
const ACCENT = "#E85D3A";
const HI = "#FFD60A"; // caption keyword highlight
const MUTED = "#9A9BA6";

type Word = { text: string; start: number; end: number };
type Line = { duration: number; words: Word[] };
const T = timingsJson as Record<string, Line>;

const ORDER = ["quote", "point", "tweet", "gpu", "worth", "full", "real", "power", "yours", "cta"] as const;
type Name = (typeof ORDER)[number];
const GAP: Record<Name, number> = { quote: 0.3, point: 0.25, tweet: 1.5, gpu: 0.3, worth: 0.35, full: 0.35, real: 0.4, power: 0.35, yours: 0.35, cta: 1.8 };
const LEAD = 0.15;

type Beat = { name: Name; start: number; end: number; words: Word[] };
const BEATS: Beat[] = (() => {
  let t = LEAD;
  return ORDER.map((name) => {
    const line = T[name];
    const start = t;
    t += line.duration + GAP[name];
    return { name, start, end: t, words: line.words.map((w) => ({ ...w, start: w.start + start, end: w.end + start })) };
  });
})();
export const TOTAL_FRAMES_V3 = Math.ceil(BEATS[BEATS.length - 1].end * FPS);
const B = (n: Name) => BEATS.find((b) => b.name === n)!;
const sec = (s: number) => Math.round(s * FPS);
const norm = (s: string) => s.replace(/[.,?!]/g, "").toLowerCase();
const wordAt = (b: Beat, word: string) => {
  const w = b.words.find((x) => norm(x.text) === word.toLowerCase());
  return w ? w.start - b.start : 0;
};
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.bezier(0.16, 1, 0.3, 1);
const count = (f: number, at: number, dur: number, from: number, to: number) =>
  Math.round(interpolate(f, [at, at + dur], [from, to], { ...clamp, easing: Easing.out(Easing.cubic) }));

// ---------- shared looks ----------

const Grain: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ opacity: 0.09, mixBlendMode: "overlay", pointerEvents: "none" }}>
      <svg width="100%" height="100%">
        <filter id="g">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={f % 12} />
        </filter>
        <rect width="100%" height="100%" filter="url(#g)" />
      </svg>
    </AbsoluteFill>
  );
};

const Vignette: React.FC = () => (
  <AbsoluteFill style={{ background: "radial-gradient(ellipse 80% 65% at 50% 42%, transparent 55%, rgba(0,0,0,0.75) 100%)", pointerEvents: "none" }} />
);

// Dark cinematic backdrop with two moving colour rims.
const Glow: React.FC<{ a?: string; b?: string }> = ({ a = "rgba(232,93,58,0.45)", b = "rgba(60,90,255,0.30)" }) => {
  const f = useCurrentFrame();
  const x1 = 25 + Math.sin(f / 40) * 15;
  const x2 = 75 + Math.cos(f / 50) * 15;
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(900px 800px at ${x1}% 20%, ${a}, transparent 70%), radial-gradient(900px 900px at ${x2}% 85%, ${b}, transparent 70%), #07070A`,
      }}
    />
  );
};

// Every shot: punch in on the cut, then a slow push.
const Push: React.FC<{ dur: number; from?: number; to?: number; origin?: string; children: React.ReactNode }> = ({ dur, from = 1.0, to = 1.1, origin = "50% 40%", children }) => {
  const f = useCurrentFrame();
  const punch = interpolate(f, [0, 6], [0.07, 0], { ...clamp, easing: ease });
  const s = interpolate(f, [0, dur], [from, to], clamp) + punch;
  return <AbsoluteFill style={{ transform: `scale(${s})`, transformOrigin: origin }}>{children}</AbsoluteFill>;
};

// A screenshot over a blurred, darkened copy of itself (the usual way to fill 9:16).
const Shot: React.FC<{
  src: string; iw: number; ih: number; width?: number; dur: number; focus: [number, number]; zoom?: number;
  marks?: { x: number; y: number; w: number; h: number; at: number }[]; slam?: boolean;
}> = ({ src, iw, ih, width = 1000, dur, focus, zoom = 1.28, marks = [], slam = false }) => {
  const f = useCurrentFrame();
  const k = width / iw;
  const h = ih * k;
  const top = 700 - h / 2;
  const s = slam ? spring({ frame: f, fps: FPS, config: { damping: 13, stiffness: 180 } }) : 1;
  const shake = slam && f < 10 ? (random(`s${f}`) - 0.5) * 18 * (1 - f / 10) : 0;
  const push = interpolate(f, [4, dur], [1, zoom], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const ox = (1080 - width) / 2 + focus[0] * k;
  const oy = top + focus[1] * k;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: "scale(1.35)" }}>
        <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "blur(38px) brightness(0.42) saturate(1.3)" }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ transform: `translate(${shake}px, ${shake * 0.6}px) scale(${push * (slam ? 0.75 + 0.25 * s : 1)})`, transformOrigin: `${ox}px ${oy}px` }}>
        <div style={{ position: "absolute", left: (1080 - width) / 2, top, width, height: h, borderRadius: 26, overflow: "hidden", boxShadow: "0 40px 120px rgba(0,0,0,0.75)" }}>
          <Img src={staticFile(src)} style={{ width, height: h, display: "block" }} />
          {marks.map((m, i) => {
            const p = interpolate(f, [m.at, m.at + 9], [0, 1], { ...clamp, easing: ease });
            return <div key={i} style={{ position: "absolute", left: m.x * k, top: m.y * k, width: m.w * k * p, height: m.h * k, background: "rgba(255,214,10,0.33)", borderRadius: 6 }} />;
          })}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const Big: React.FC<{ children: React.ReactNode; size?: number; color?: string; style?: React.CSSProperties }> = ({ children, size = 300, color = "white", style }) => (
  <div style={{ fontFamily: TIGHT, fontWeight: 900, fontSize: size, lineHeight: 0.92, color, letterSpacing: -size * 0.035, textShadow: "0 20px 60px rgba(0,0,0,0.6)", fontVariantNumeric: "tabular-nums", ...style }}>{children}</div>
);

const Kicker: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = MUTED }) => (
  <div style={{ fontFamily: INTER, fontWeight: 700, fontSize: 38, letterSpacing: 7, textTransform: "uppercase", color }}>{children}</div>
);

const Zone: React.FC<{ children: React.ReactNode; gap?: number }> = ({ children, gap = 30 }) => (
  <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "220px 60px 820px", textAlign: "center", gap }}>{children}</AbsoluteFill>
);

// ---------- scenes ----------

type SceneProps = { b: Beat; dur: number };

const Quote: React.FC<SceneProps> = ({ b, dur }) => (
  // TweakTown headline; 'quite terrible' sits at about x 200-522, y 168-226 in the 784x455 capture.
  <Shot src="idle/news/tweaktown-headline.png" iw={784} ih={455} dur={dur} focus={[400, 194]} zoom={1.14}
    marks={[{ x: 248, y: 166, w: 306, h: 58, at: sec(wordAt(b, "quite")) - 2 }]} />
);

const RamStick: React.FC<{ hue: number }> = ({ hue }) => (
  <svg width={1000} height={330} viewBox="0 0 1000 330">
    <defs>
      <linearGradient id="rgb" x1="0" x2="1">
        <stop offset="0" stopColor={`hsl(${hue},100%,60%)`} />
        <stop offset="0.5" stopColor={`hsl(${hue + 120},100%,60%)`} />
        <stop offset="1" stopColor={`hsl(${hue + 240},100%,60%)`} />
      </linearGradient>
      <linearGradient id="sink" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#2A2B33" />
        <stop offset="1" stopColor="#121318" />
      </linearGradient>
    </defs>
    <rect x={20} y={10} width={960} height={36} rx={10} fill="url(#rgb)" />
    <rect x={20} y={10} width={960} height={36} rx={10} fill="url(#rgb)" style={{ filter: "blur(18px)" }} opacity={0.9} />
    <rect x={0} y={40} width={1000} height={230} rx={14} fill="url(#sink)" stroke="#3A3B46" strokeWidth={3} />
    {Array.from({ length: 12 }).map((_, i) => <rect key={i} x={40 + i * 78} y={80} width={46} height={150} rx={4} fill="#0B0B0F" opacity={0.6} />)}
    <text x={500} y={175} textAnchor="middle" fontFamily={TIGHT} fontWeight={900} fontSize={64} fill="#4A4B57" letterSpacing={6}>DDR5 · 32GB</text>
    <rect x={10} y={270} width={980} height={50} fill="#C9A227" />
    {Array.from({ length: 60 }).map((_, i) => <rect key={i} x={14 + i * 16.3} y={272} width={3} height={46} fill="#9C7B14" />)}
    <rect x={470} y={270} width={24} height={60} fill="#07070A" />
  </svg>
);

const Point: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const idle = sec(wordAt(b, "idle"));
  const fill = interpolate(f, [6, 24], [0, 5], clamp);
  return (
    <AbsoluteFill>
      <Glow a="rgba(140,60,255,0.45)" b="rgba(0,200,255,0.25)" />
      <Push dur={dur} from={1} to={1.12}>
        <Zone gap={50}>
          <div style={{ transform: "perspective(1400px) rotateX(18deg) rotateZ(-6deg)" }}><RamStick hue={(f * 4) % 360} /></div>
          <div style={{ width: 860 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontFamily: INTER, fontWeight: 700, fontSize: 38, color: "white", marginBottom: 14 }}>
              <span>IN USE</span><span style={{ color: HI }}>~5%</span>
            </div>
            <div style={{ height: 30, borderRadius: 15, background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
              <div style={{ width: `${fill}%`, height: "100%", background: HI }} />
            </div>
            <div style={{ fontFamily: INTER, fontSize: 30, color: MUTED, marginTop: 12, textAlign: "right" }}>his estimate</div>
          </div>
          <Big size={200} style={{ opacity: f >= idle ? 1 : 0, transform: `scale(${f >= idle ? 1 + 0.15 * Math.max(0, 1 - (f - idle) / 5) : 1})`, color: "transparent", WebkitTextStroke: "5px white" }}>IDLE</Big>
        </Zone>
      </Push>
    </AbsoluteFill>
  );
};

const Tweet: React.FC<SceneProps> = ({ b, dur }) => {
  // Altman's post on x.com (Nov 4, 2026, x.com/sama/status/2117846298472886419), 786x506 capture.
  // "i actually do want the world to have tons" is line 1 from x 226; "of memory" starts line 2.
  const a = sec(wordAt(b, "actually")) - 2;
  const m = sec(wordAt(b, "memory")) - 3;
  return (
    <Shot src="idle/tweet/sama-tons-of-memory.png" iw={786} ih={506} width={1020} dur={dur} focus={[400, 150]} zoom={1.12} slam
      marks={[{ x: 252, y: 100, w: 530, h: 38, at: a }, { x: 8, y: 140, w: 146, h: 38, at: m }]} />
  );
};

const Fan: React.FC<{ cx: number; spin: number }> = ({ cx, spin }) => (
  <g transform={`translate(${cx} 190) rotate(${spin})`}>
    <circle r={130} fill="#08080B" stroke="#33343E" strokeWidth={8} />
    {Array.from({ length: 9 }).map((_, i) => (
      <path key={i} d="M0 0 C 40 -40, 95 -48, 120 -22 L 0 0" fill="#24252E" transform={`rotate(${i * 40})`} />
    ))}
    <circle r={34} fill="#2E2F39" />
  </g>
);

const Gpu: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  let spin = 0;
  for (let i = 0; i < f; i++) spin += interpolate(i, [0, 40], [30, 0], { extrapolateRight: "clamp", easing: Easing.out(Easing.quad) });
  const rgb = interpolate(f, [0, 40], [1, 0.08], clamp);
  const g = sec(wordAt(b, "graphics"));
  return (
    <AbsoluteFill>
      <Glow a={`rgba(118,185,0,${0.15 + 0.3 * rgb})`} b="rgba(60,90,255,0.25)" />
      <Push dur={dur} from={1} to={1.14} origin="50% 35%">
        <Zone gap={40}>
          <Big size={330} color="transparent" style={{ position: "absolute", top: 230, WebkitTextStroke: "4px rgba(255,255,255,0.18)", opacity: f >= g ? 1 : 0 }}>IDLE</Big>
          <div style={{ transform: "perspective(1600px) rotateY(-16deg) rotateX(6deg)" }}>
            <svg width={1000} height={420} viewBox="0 0 1000 420">
              <rect x={0} y={20} width={1000} height={340} rx={26} fill="#15161C" stroke="#3A3B46" strokeWidth={5} />
              <rect x={30} y={30} width={940} height={14} rx={7} fill={`rgba(118,185,0,${rgb})`} style={{ filter: "blur(2px)" }} />
              <Fan cx={190} spin={spin} />
              <Fan cx={500} spin={spin * 1.07} />
              <Fan cx={810} spin={spin * 0.94} />
              <rect x={150} y={360} width={560} height={36} rx={4} fill="#C9A227" />
            </svg>
          </div>
        </Zone>
      </Push>
    </AbsoluteFill>
  );
};

const Worth: React.FC<SceneProps> = ({ dur }) => {
  const f = useCurrentFrame();
  const s = spring({ frame: f, fps: FPS, config: { damping: 10, stiffness: 160 } });
  const jit = f % 6 < 1 ? 6 : 0;
  return (
    <AbsoluteFill>
      <Glow />
      <Push dur={dur} from={1} to={1.08}>
        <Zone>
          <Big size={560} style={{ transform: `scale(${0.5 + 0.5 * s}) translateX(${jit}px)` }}>
            <span style={{ color: ACCENT }}>$</span>?
          </Big>
        </Zone>
      </Push>
    </AbsoluteFill>
  );
};

const Full: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const at = sec(wordAt(b, "$360")) - 14;
  return (
    <AbsoluteFill>
      <Glow a="rgba(40,200,120,0.35)" b="rgba(232,93,58,0.25)" />
      <Push dur={dur} from={1} to={1.1}>
        <Zone>
          <Kicker>50¢ an hour × 720 hours</Kicker>
          <Big size={340}>${count(f, at, 22, 0, 360)}</Big>
          <Kicker color="white">a month · before fees</Kicker>
        </Zone>
      </Push>
    </AbsoluteFill>
  );
};

const Real: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const at = sec(wordAt(b, "35%")) - 4;
  const pct = interpolate(f, [at, at + 22], [100, 35], { ...clamp, easing: Easing.out(Easing.cubic) });
  return (
    <AbsoluteFill>
      <Glow a="rgba(40,200,120,0.3)" b="rgba(60,90,255,0.25)" />
      <Push dur={dur} from={1} to={1.1}>
        <Zone gap={40}>
          <Big size={340}>${count(f, at, 22, 360, 126)}</Big>
          <div style={{ width: 900 }}>
            <div style={{ height: 64, borderRadius: 32, background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
              <div style={{ width: `${pct}%`, height: "100%", background: HI, borderRadius: 32 }} />
            </div>
            <div style={{ fontFamily: INTER, fontWeight: 900, fontSize: 52, color: "white", marginTop: 16 }}>{Math.round(pct)}% RENTED</div>
          </div>
        </Zone>
      </Push>
    </AbsoluteFill>
  );
};

const Bolt: React.FC = () => (
  <svg width={220} height={310} viewBox="0 0 24 34" style={{ filter: `drop-shadow(0 0 40px ${HI})` }}><path d="M14 0 L2 19 H11 L8 34 L22 13 H13 Z" fill={HI} /></svg>
);

const Power: React.FC<SceneProps> = ({ dur }) => {
  const f = useCurrentFrame();
  const flash = interpolate(f, [0, 2, 6], [0, 0.55, 0], clamp);
  return (
    <AbsoluteFill>
      <Glow a="rgba(255,214,10,0.30)" b="rgba(232,93,58,0.25)" />
      <Push dur={dur} from={1} to={1.1}>
        <Zone gap={26}>
          <Bolt />
          <Big size={190} style={{ whiteSpace: "nowrap" }}>−${count(f, 0, 20, 5, 32)}–{count(f, 0, 26, 15, 97)}</Big>
          <Kicker color="white">power, every month</Kicker>
          <div style={{ fontFamily: INTER, fontWeight: 500, fontSize: 34, color: MUTED }}>450 W card · flat out 24/7 · $0.10–0.30 per kWh</div>
        </Zone>
      </Push>
      <AbsoluteFill style={{ background: "white", opacity: flash }} />
    </AbsoluteFill>
  );
};

const Yours: React.FC<SceneProps> = ({ dur }) => (
  // Live volcore.vercel.app/download hero, 788x372 capture.
  <Shot src="idle/site/download-hero.png" iw={788} ih={372} width={1040} dur={dur} focus={[300, 200]} zoom={1.15} />
);

const Cta: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const tap = dur - 24;
  const press = f >= tap && f < tap + 6 ? 0.93 : 1;
  const s = spring({ frame: f, fps: FPS, config: { damping: 13, stiffness: 160 } });
  const pill = (at: number) => ({ opacity: interpolate(f, [at, at + 8], [0, 1], clamp), transform: `translateY(${interpolate(f, [at, at + 8], [24, 0], { ...clamp, easing: ease })}px)` });
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: "scale(1.4)" }}>
        <Img src={staticFile("idle/site/download-hero.png")} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "blur(40px) brightness(0.35)" }} />
      </AbsoluteFill>
      <Glow a="rgba(232,93,58,0.35)" b="rgba(60,90,255,0.15)" />
      <Push dur={dur} from={1} to={1.06}>
        <Zone gap={34}>
          <Img src={staticFile("brands/volcore/Square310x310Logo.png")} style={{ width: 250, height: 250, borderRadius: 56, transform: `scale(${0.6 + 0.4 * s})`, boxShadow: `0 0 120px rgba(232,93,58,0.5)` }} />
          <Big size={180}>Volcore</Big>
          <div style={{ display: "flex", gap: 18, fontFamily: INTER, fontWeight: 700, fontSize: 40, ...pill(sec(wordAt(b, "alpha")) - 3) }}>
            <span style={{ border: `3px solid ${ACCENT}`, color: ACCENT, borderRadius: 40, padding: "8px 28px" }}>ALPHA</span>
            <span style={{ border: "3px solid rgba(255,255,255,0.3)", color: "white", borderRadius: 40, padding: "8px 28px" }}>WINDOWS · NVIDIA</span>
          </div>
          <div style={{ marginTop: 16, background: ACCENT, color: "white", fontFamily: INTER, fontWeight: 900, fontSize: 52, borderRadius: 24, padding: "32px 64px", ...pill(sec(wordAt(b, "nvidia")) + 2), scale: String(press) }}>
            Download for Windows
          </div>
        </Zone>
      </Push>
    </AbsoluteFill>
  );
};

const SCENES: Record<Name, React.FC<SceneProps>> = { quote: Quote, point: Point, tweet: Tweet, gpu: Gpu, worth: Worth, full: Full, real: Real, power: Power, yours: Yours, cta: Cta };

// ---------- captions: big, centred, word by word, keywords in yellow ----------

const KEY = new Set(["ram", "terrible", "idle", "memory", "gpu", "graphics", "card", "worth", "50¢", "$360", "35%", "$126", "$30", "$100", "power", "your", "shared", "volcore", "alpha", "windows", "nvidia", "tons"]);
type Chunk = { words: Word[]; start: number; end: number };
const CHUNKS: Chunk[] = BEATS.flatMap((b) => {
  const out: Chunk[] = [];
  let cur: Word[] = [];
  b.words.forEach((w, i) => {
    const prev = b.words[i - 1];
    if (cur.length && (cur.length >= 3 || w.start - prev.end > 0.2)) {
      out.push({ words: cur, start: cur[0].start, end: w.start });
      cur = [];
    }
    cur.push(w);
  });
  if (cur.length) out.push({ words: cur, start: cur[0].start, end: Math.min(b.end, cur[cur.length - 1].end + 0.3) });
  return out;
});

const Captions: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const c = CHUNKS.find((x) => t >= x.start && t < x.end);
  if (!c) return null;
  const since = f - sec(c.start);
  const pop = interpolate(since, [0, 4], [0.82, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "center", paddingTop: 1170 }}>
      <div style={{ transform: `scale(${pop})`, fontFamily: INTER, fontWeight: 900, fontSize: 92, textTransform: "uppercase", textAlign: "center", maxWidth: 980, lineHeight: 1.05, letterSpacing: -1, WebkitTextStroke: "14px black", paintOrder: "stroke fill", filter: "drop-shadow(0 8px 0 rgba(0,0,0,0.9))" }}>
        {c.words.map((w, i) => {
          const on = t >= w.start - 0.03;
          const key = KEY.has(norm(w.text)) || KEY.has(w.text.toLowerCase());
          return (
            <span key={i} style={{ color: key ? HI : "white", opacity: on ? 1 : 0 }}>
              {w.text}{i < c.words.length - 1 ? " " : ""}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ---------- composition ----------

const Fx: React.FC<{ at: number; src: string; volume?: number }> = ({ at, src, volume = 0.5 }) => (
  <Sequence from={Math.max(0, at)} durationInFrames={60} layout="none">
    <Audio src={staticFile(`idle/sfx/${src}.wav`)} volume={volume} />
  </Sequence>
);

export const IdleHardwareV3: React.FC = () => (
  <AbsoluteFill style={{ background: "#07070A" }}>
    {BEATS.map((b, i) => {
      const from = i === 0 ? 0 : sec(b.start) - 2;
      const to = i === BEATS.length - 1 ? TOTAL_FRAMES_V3 : sec(BEATS[i + 1].start) - 2;
      const Scene = SCENES[b.name];
      const offset = sec(b.start) - from;
      return (
        <Sequence key={b.name} from={from} durationInFrames={to - from}>
          <Sequence from={-offset} layout="none">
            <Scene b={b} dur={to - from} />
          </Sequence>
        </Sequence>
      );
    })}
    <Vignette />
    <Grain />
    <Captions />
    <Audio src={staticFile("idle/sfx/roomtone.wav")} />
    {BEATS.map((b) => (
      <Sequence key={`vo-${b.name}`} from={sec(b.start)} layout="none">
        <Audio src={staticFile(`idle/vo/${b.name}.wav`)} />
      </Sequence>
    ))}
    {BEATS.slice(1).map((b) => <Fx key={`w-${b.name}`} at={sec(b.start) - 4} src="whoosh" volume={0.22} />)}
    <Fx at={sec(B("quote").start + wordAt(B("quote"), "quite"))} src="pop" volume={0.35} />
    <Fx at={sec(B("point").start + wordAt(B("point"), "idle"))} src="thud" volume={0.45} />
    <Fx at={sec(B("tweet").start) - 2} src="thud" volume={0.55} />
    <Fx at={sec(B("tweet").start + wordAt(B("tweet"), "actually")) - 2} src="pop" volume={0.35} />
    <Fx at={sec(B("full").start + wordAt(B("full"), "$360")) - 14} src="tick" volume={0.4} />
    <Fx at={sec(B("real").start + wordAt(B("real"), "35%")) - 4} src="tick" volume={0.4} />
    <Fx at={sec(B("power").start) - 2} src="thud" volume={0.4} />
    <Fx at={sec(B("cta").start) + 2} src="chime" volume={0.3} />
    <Fx at={sec(B("cta").end) - 24} src="tap" volume={0.6} />
  </AbsoluteFill>
);
