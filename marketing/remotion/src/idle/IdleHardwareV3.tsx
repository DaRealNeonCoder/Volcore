// Idle-hardware short, cut 4: full-bleed faceless style, with hits, sparks, arcs and a sound-designed mix.
// Voice and timings: python -I scripts/make_audio_idle.py   Sound effects: python -I scripts/make_audio_idle.py sfx
// Music bed (ducked under the voice): python -I scripts/make_music_idle.py
// Render: npx remotion render src/index.ts IdleHardwareV3 out/idle-hardware-draft4.mp4
//         npx remotion render src/index.ts IdleHardwareV3 out/idle-hardware-draft4-nomusic.mp4 --props='{"music":false}'
import React from "react";
import { AbsoluteFill, Audio, Easing, Img, Sequence, interpolate, random, spring, staticFile, useCurrentFrame } from "remotion";
import * as InterMod from "@remotion/google-fonts/Inter";
import * as TightMod from "@remotion/google-fonts/InterTight";
import timingsJson from "./timings.json";

const { fontFamily: INTER } = InterMod.loadFont("normal", { weights: ["500", "700", "900"], subsets: ["latin"] });
const { fontFamily: TIGHT } = TightMod.loadFont("normal", { weights: ["800", "900"], subsets: ["latin"] });

export const FPS = 30;
const ACCENT = "#E85D3A";
const HI = "#FFD60A"; // caption keyword highlight, and the power colour
const MUTED = "#9A9BA6";
// Music bed level in the mix. The bed is already ducked under the voice inside make_music_idle.py.
const BED = 0.36;

type Word = { text: string; start: number; end: number };
type Line = { duration: number; words: Word[] };
const T = timingsJson as Record<string, Line>;

const ORDER = ["quote", "point", "tweet", "gpu", "worth", "full", "real", "power", "yours", "cta"] as const;
type Name = (typeof ORDER)[number];
// Pause after each line, seconds. The same table lives in scripts/make_music_idle.py.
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
// Seconds into the beat at which a word is spoken.
const wordAt = (b: Beat, word: string) => {
  const w = b.words.find((x) => norm(x.text) === word.toLowerCase());
  return w ? w.start - b.start : 0;
};

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = Easing.bezier(0.16, 1, 0.3, 1);
const count = (f: number, at: number, dur: number, from: number, to: number) =>
  Math.round(interpolate(f, [at, at + dur], [from, to], { ...clamp, easing: Easing.out(Easing.cubic) }));

// Absolute frames of the moments that matter for picture and sound.
const fullAt = sec(B("full").start) + sec(wordAt(B("full"), "$360")) - 22; // the count-up runs into the spoken figure
const landFull = fullAt + 22; // and lands on it
const realAt = sec(B("real").start) + sec(wordAt(B("real"), "$126")) - 22; // the count-down runs into "a hundred and twenty-six"
const landReal = realAt + 22;
const tweetF = sec(B("tweet").start);
const powerF = sec(B("power").start);
const powerLo = powerF + sec(wordAt(B("power"), "$30")) - 4; // the two power figures count up into their words
const powerHi = powerF + sec(wordAt(B("power"), "$100")) - 4;
const ctaF = sec(B("cta").start);
const yoursOn = sec(B("yours").start) + sec(wordAt(B("yours"), "shared")) - 2;
const ctaTap = sec(B("cta").end) - 24;

// Hits shake the frame and flash it. s is the strength.
const HITS = [
  { f: tweetF, s: 0.7 },
  { f: powerF, s: 0.8 },
  { f: landFull, s: 1 },
  { f: landReal, s: 0.6 },
  { f: ctaF, s: 0.9 },
];

// Sound design: each entry plays a file from public/idle/sfx at an absolute frame.
const SFX: { at: number; src: string; volume: number }[] = [
  ...BEATS.slice(1).map((b) => ({ at: sec(b.start) - 4, src: "whoosh", volume: 0.25 })), // every cut
  { at: sec(B("quote").start + wordAt(B("quote"), "quite")), src: "pop", volume: 0.35 },
  { at: sec(B("point").start + wordAt(B("point"), "idle")), src: "thud", volume: 0.45 },
  { at: tweetF - 2, src: "thud", volume: 0.45 },
  { at: sec(B("tweet").start + wordAt(B("tweet"), "actually")) - 2, src: "pop", volume: 0.35 },
  { at: sec(B("gpu").start), src: "fan", volume: 0.4 },
  { at: sec(B("gpu").start + wordAt(B("gpu"), "graphics")), src: "thud", volume: 0.3 },
  { at: sec(B("worth").start) + 3, src: "glitch", volume: 0.35 },
  { at: landFull - 70, src: "riser", volume: 0.4 },
  { at: landFull, src: "impact", volume: 0.5 },
  { at: landFull, src: "coin", volume: 0.35 },
  ...[0, 4, 7, 11, 15, 18].map((o) => ({ at: fullAt + o, src: "tick", volume: 0.35 })),
  ...[0, 4, 8, 12, 16].map((o) => ({ at: realAt + o, src: "tick", volume: 0.3 })),
  ...[0, 4, 8, 12].map((o) => ({ at: powerLo + o, src: "tick", volume: 0.3 })),
  ...[0, 4, 8, 12].map((o) => ({ at: powerHi + o, src: "tick", volume: 0.3 })),
  { at: landReal, src: "thud", volume: 0.4 },
  { at: landReal, src: "coin", volume: 0.25 },
  { at: powerF, src: "impact", volume: 0.4 },
  { at: powerF + 3, src: "zap", volume: 0.35 },
  { at: powerF + 22, src: "zap", volume: 0.3 },
  { at: powerF + 40, src: "zap", volume: 0.2 },
  { at: yoursOn, src: "clack", volume: 0.7 },
  { at: ctaF + 2, src: "chime", volume: 0.35 },
  { at: ctaTap, src: "tap", volume: 0.6 },
];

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

const Scan: React.FC = () => (
  <AbsoluteFill style={{ background: "repeating-linear-gradient(0deg, rgba(0,0,0,0.5) 0px, rgba(0,0,0,0.5) 2px, transparent 2px, transparent 6px)", opacity: 0.18, pointerEvents: "none" }} />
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

// Big type. With hitFrame set, the number splits into red and cyan for a few frames after that frame.
const Big: React.FC<{ children: React.ReactNode; size?: number; color?: string; style?: React.CSSProperties; hitFrame?: number }> = ({ children, size = 300, color = "white", style, hitFrame }) => {
  const f = useCurrentFrame();
  const k = hitFrame === undefined || f < hitFrame ? 0 : Math.exp(-(f - hitFrame) / 4) * 14;
  const shadow = k > 0.5
    ? `${k}px 0 rgba(255,40,90,0.9), ${-k}px 0 rgba(0,230,255,0.9), 0 20px 60px rgba(0,0,0,0.6)`
    : "0 20px 60px rgba(0,0,0,0.6)";
  return (
    <div style={{ fontFamily: TIGHT, fontWeight: 900, fontSize: size, lineHeight: 0.92, color, letterSpacing: -size * 0.035, textShadow: shadow, fontVariantNumeric: "tabular-nums", ...style }}>{children}</div>
  );
};

const Kicker: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = MUTED }) => (
  <div style={{ fontFamily: INTER, fontWeight: 700, fontSize: 38, letterSpacing: 7, textTransform: "uppercase", color }}>{children}</div>
);

const Zone: React.FC<{ children: React.ReactNode; gap?: number }> = ({ children, gap = 30 }) => (
  <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "220px 60px 820px", textAlign: "center", gap }}>{children}</AbsoluteFill>
);

// Sparks thrown from the centre of the frame when a number lands.
const Sparks: React.FC<{ at: number; color?: string }> = ({ at, color = HI }) => {
  const f = useCurrentFrame();
  const t = f - at;
  if (t < 0 || t > 26) return null;
  return (
    <svg width={1080} height={1920} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}>
      {Array.from({ length: 28 }).map((_, i) => {
        const a = random(`sa${i}`) * Math.PI * 2;
        const v = 240 + random(`sv${i}`) * 560;
        const r = v * (1 - Math.exp(-t / 6));
        const x = 540 + Math.cos(a) * r;
        const y = 860 + Math.sin(a) * r + 0.06 * t * t;
        const size = 4 + random(`ss${i}`) * 7;
        return <circle key={i} cx={x} cy={y} r={size} fill={i % 3 ? color : "white"} opacity={1 - t / 26} />;
      })}
    </svg>
  );
};

// Electric arcs for the power beat, redrawn every other frame.
const Arcs: React.FC<{ until: number }> = ({ until }) => {
  const f = useCurrentFrame();
  if (f < 0 || f > until) return null;
  const seed = Math.floor(f / 2);
  return (
    <svg width={1080} height={1920} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}>
      {[0, 1, 2, 3].map((k) => {
        const ang = random(`arc${seed}-${k}`) * Math.PI * 2;
        const len = 380 + random(`len${seed}-${k}`) * 320;
        const pts = Array.from({ length: 9 }, (_, s) => {
          const u = s / 8;
          const j = s === 0 || s === 8 ? 0 : (random(`j${seed}-${k}-${s}`) - 0.5) * 90;
          const x = 540 + Math.cos(ang) * len * u - Math.sin(ang) * j;
          const y = 480 + Math.sin(ang) * len * u + Math.cos(ang) * j;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        }).join(" ");
        return (
          <polyline
            key={k}
            points={pts}
            fill="none"
            stroke={HI}
            strokeWidth={k === 0 ? 8 : 4}
            strokeLinejoin="round"
            style={{ filter: `drop-shadow(0 0 16px ${HI})`, opacity: random(`op${seed}-${k}`) > 0.25 ? 1 : 0.15 }}
          />
        );
      })}
    </svg>
  );
};

// Shake, flash and cut glitches on the whole frame. Everything here is a function of the frame number.
const Impact: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const f = useCurrentFrame();
  let dx = 0;
  let dy = 0;
  let flash = 0;
  for (const h of HITS) {
    const d = f - h.f;
    if (d < 0 || d > 14) continue;
    const k = Math.exp(-d / 4.5) * h.s;
    dx += (random(`hx${h.f}-${d}`) - 0.5) * 40 * k;
    dy += (random(`hy${h.f}-${d}`) - 0.5) * 40 * k;
    if (d <= 6) flash = Math.max(flash, (1 - d / 7) * 0.4 * h.s);
  }
  let skew = 0;
  for (const b of BEATS.slice(1)) {
    const d = f - sec(b.start);
    if (d < 0 || d > 4) continue;
    skew += (d % 2 ? 1 : -1) * 1.2 * (1 - d / 5);
    dx += (random(`cx${b.name}-${d}`) - 0.5) * 16 * (1 - d / 5);
  }
  return (
    <AbsoluteFill style={{ transform: `translate(${dx}px, ${dy}px) skewX(${skew}deg)` }}>
      {children}
      <AbsoluteFill style={{ background: "#FFFFFF", opacity: flash, pointerEvents: "none" }} />
    </AbsoluteFill>
  );
};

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

const Fan: React.FC<{ cx: number; spin: number; opacity?: number }> = ({ cx, spin, opacity = 1 }) => (
  <g transform={`translate(${cx} 190) rotate(${spin})`} opacity={opacity}>
    <circle r={130} fill="#08080B" stroke="#33343E" strokeWidth={8} />
    {Array.from({ length: 9 }).map((_, i) => (
      <path key={i} d="M0 0 C 40 -40, 95 -48, 120 -22 L 0 0" fill="#24252E" transform={`rotate(${i * 40})`} />
    ))}
    <circle r={34} fill="#2E2F39" />
  </g>
);

const Gpu: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const speed = (n: number) => interpolate(n, [0, 40], [30, 0], { ...clamp, easing: Easing.out(Easing.quad) });
  let spin = 0;
  for (let i = 0; i < f; i++) spin += speed(i);
  const v = speed(f); // degrees per frame: how fast the fans are going now
  const rgb = interpolate(f, [0, 40], [1, 0.08], clamp);
  const g = sec(wordAt(b, "graphics"));
  const fans = [
    { cx: 190, k: 1 },
    { cx: 500, k: 1.07 },
    { cx: 810, k: 0.94 },
  ];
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
              {fans.map((fan) => (
                <g key={fan.cx}>
                  {/* Motion ghost: a faint copy trailing the blades while the fan is fast. */}
                  <Fan cx={fan.cx} spin={spin * fan.k - 3 * v} opacity={clamp01(v / 10) * 0.28} />
                  <Fan cx={fan.cx} spin={spin * fan.k} />
                </g>
              ))}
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
          <Big size={560} hitFrame={0} style={{ transform: `scale(${0.5 + 0.5 * s}) translateX(${jit}px)` }}>
            <span style={{ color: ACCENT }}>$</span>?
          </Big>
        </Zone>
      </Push>
    </AbsoluteFill>
  );
};

const Full: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const at = sec(wordAt(b, "$360")) - 22;
  const land = at + 22;
  return (
    <AbsoluteFill>
      <Glow a="rgba(40,200,120,0.35)" b="rgba(232,93,58,0.25)" />
      <Push dur={dur} from={1} to={1.1}>
        <Zone>
          <Kicker>50¢ an hour × 720 hours</Kicker>
          <Big size={340} hitFrame={land}>${count(f, at, 22, 0, 360)}</Big>
          <Kicker color="white">a month · before fees</Kicker>
        </Zone>
      </Push>
      <Sparks at={land} />
    </AbsoluteFill>
  );
};

const Real: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const at = sec(wordAt(b, "$126")) - 22;
  const land = at + 22;
  const pctAt = sec(wordAt(b, "35%")) - 4;
  const pct = interpolate(f, [pctAt, pctAt + 22], [100, 35], { ...clamp, easing: Easing.out(Easing.cubic) });
  return (
    <AbsoluteFill>
      <Glow a="rgba(40,200,120,0.3)" b="rgba(60,90,255,0.25)" />
      <Push dur={dur} from={1} to={1.1}>
        <Zone gap={40}>
          <Big size={340} hitFrame={land}>${count(f, at, 22, 360, 126)}</Big>
          <div style={{ width: 900 }}>
            <div style={{ height: 64, borderRadius: 32, background: "rgba(255,255,255,0.12)", overflow: "hidden" }}>
              <div style={{ width: `${pct}%`, height: "100%", background: HI, borderRadius: 32 }} />
            </div>
            <div style={{ fontFamily: INTER, fontWeight: 900, fontSize: 52, color: "white", marginTop: 16 }}>{Math.round(pct)}% RENTED</div>
          </div>
        </Zone>
      </Push>
      <Sparks at={land} color={HI} />
    </AbsoluteFill>
  );
};

const Bolt: React.FC = () => (
  <svg width={220} height={310} viewBox="0 0 24 34" style={{ filter: `drop-shadow(0 0 40px ${HI})` }}><path d="M14 0 L2 19 H11 L8 34 L22 13 H13 Z" fill={HI} /></svg>
);

const Power: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  // Each figure counts up into the word that says it.
  const lo = sec(wordAt(b, "$30")) - 4;
  const hi = sec(wordAt(b, "$100")) - 4;
  const flash = interpolate(f, [0, 2, 7], [0, 0.6, 0], clamp);
  return (
    <AbsoluteFill>
      <Glow a="rgba(255,214,10,0.30)" b="rgba(232,93,58,0.25)" />
      <Push dur={dur} from={1} to={1.1}>
        <Zone gap={26}>
          <Bolt />
          <Big size={190} hitFrame={0} style={{ whiteSpace: "nowrap", opacity: f >= lo ? 1 : 0 }}>{`−$${count(f, lo, 18, 0, 30)}–${count(f, hi, 18, 0, 100)}`}</Big>
          <Kicker color="white">power, every month</Kicker>
          <div style={{ fontFamily: INTER, fontWeight: 500, fontSize: 34, color: MUTED }}>450 W card · flat out 24/7 · $0.10–0.30 per kWh</div>
        </Zone>
      </Push>
      <Arcs until={36} />
      <AbsoluteFill style={{ background: "white", opacity: flash }} />
    </AbsoluteFill>
  );
};

const Yours: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const on = sec(wordAt(b, "shared")) - 2;
  const p = interpolate(f, [on, on + 6], [0, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill>
      {/* Live volcore.vercel.app/download hero, 788x372 capture. */}
      <Shot src="idle/site/download-hero.png" iw={788} ih={372} width={1040} dur={dur} focus={[300, 200]} zoom={1.15} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 1450, display: "flex", justifyContent: "center", opacity: p, transform: `translateY(${(1 - p) * 30}px)` }}>
        <div style={{ fontFamily: TIGHT, fontWeight: 900, fontSize: 70, color: "#0B0B0F", background: HI, borderRadius: 44, padding: "22px 56px", boxShadow: "0 0 70px rgba(255,214,10,0.6)" }}>YOUR CALL</div>
      </div>
    </AbsoluteFill>
  );
};

const Cta: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const tap = dur - 24;
  const press = f >= tap && f < tap + 6 ? 0.93 : 1;
  const s = spring({ frame: f, fps: FPS, config: { damping: 13, stiffness: 160 } });
  const pill = (at: number) => ({ opacity: interpolate(f, [at, at + 8], [0, 1], clamp), transform: `translateY(${interpolate(f, [at, at + 8], [24, 0], { ...clamp, easing: ease })}px)` });
  const btn = sec(wordAt(b, "nvidia")) + 2;
  const shine = interpolate(f, [btn, btn + 34], [-260, 1100], clamp);
  const pulse = 0.5 + 0.5 * Math.sin(f / 6);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: "scale(1.4)" }}>
        <Img src={staticFile("idle/site/download-hero.png")} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "blur(40px) brightness(0.35)" }} />
      </AbsoluteFill>
      <Glow a="rgba(232,93,58,0.35)" b="rgba(60,90,255,0.15)" />
      <Push dur={dur} from={1} to={1.06}>
        <Zone gap={34}>
          <Img src={staticFile("brands/volcore/Square310x310Logo.png")} style={{ width: 250, height: 250, borderRadius: 56, transform: `scale(${0.6 + 0.4 * s})`, boxShadow: `0 0 ${100 + 60 * pulse}px rgba(232,93,58,0.5)` }} />
          <Big size={180}>Volcore</Big>
          <div style={{ display: "flex", gap: 18, fontFamily: INTER, fontWeight: 700, fontSize: 40, ...pill(sec(wordAt(b, "alpha")) - 3) }}>
            <span style={{ border: `3px solid ${ACCENT}`, color: ACCENT, borderRadius: 40, padding: "8px 28px" }}>ALPHA</span>
            <span style={{ border: "3px solid rgba(255,255,255,0.3)", color: "white", borderRadius: 40, padding: "8px 28px" }}>WINDOWS · NVIDIA</span>
          </div>
          <div style={{ position: "relative", overflow: "hidden", marginTop: 16, background: ACCENT, color: "white", fontFamily: INTER, fontWeight: 900, fontSize: 52, borderRadius: 24, padding: "32px 64px", ...pill(btn), scale: String(press), boxShadow: `0 0 ${40 + 30 * pulse}px rgba(232,93,58,0.6)` }}>
            Download for Windows
            <div style={{ position: "absolute", top: 0, bottom: 0, left: shine, width: 160, background: "linear-gradient(100deg, transparent, rgba(255,255,255,0.5), transparent)", transform: "skewX(-18deg)" }} />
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
  const pop = interpolate(f - sec(c.start), [0, 4], [0.82, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "center", paddingTop: 1170 }}>
      <div style={{ transform: `scale(${pop})`, fontFamily: INTER, fontWeight: 900, fontSize: 92, textTransform: "uppercase", textAlign: "center", maxWidth: 980, lineHeight: 1.05, letterSpacing: -1, WebkitTextStroke: "14px black", paintOrder: "stroke fill", filter: "drop-shadow(0 8px 0 rgba(0,0,0,0.9))" }}>
        {c.words.map((w, i) => {
          const on = t >= w.start - 0.03;
          const key = KEY.has(norm(w.text)) || KEY.has(w.text.toLowerCase());
          const k = ease(clamp01((t - w.start) / 0.12));
          return (
            <React.Fragment key={i}>
              <span style={{ color: key ? HI : "white", opacity: on ? 1 : 0, display: "inline-block", transform: `scale(${1.03 - 0.03 * k})` }}>{w.text}</span>
              {i < c.words.length - 1 ? " " : ""}
            </React.Fragment>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ---------- sound on the timeline ----------

const Fx: React.FC<{ at: number; src: string; volume: number }> = ({ at, src, volume }) => (
  <Sequence from={Math.max(0, Math.round(at))} durationInFrames={120} layout="none">
    <Audio src={staticFile(`idle/sfx/${src}.wav`)} volume={volume} />
  </Sequence>
);

// ---------- composition ----------

export const IdleHardwareV3: React.FC<{ music?: boolean }> = ({ music = true }) => (
  <AbsoluteFill style={{ background: "#07070A" }}>
    <Impact>
      {BEATS.map((b, i) => {
        const from = sec(b.start);
        const to = i === BEATS.length - 1 ? TOTAL_FRAMES_V3 : sec(BEATS[i + 1].start);
        const Scene = SCENES[b.name];
        return (
          <Sequence key={b.name} from={from} durationInFrames={to - from}>
            <Scene b={b} dur={to - from} />
          </Sequence>
        );
      })}
      <Vignette />
      <Scan />
      <Grain />
      <Captions />
    </Impact>
    {music ? <Audio src={staticFile("idle/music/bed.wav")} volume={BED} /> : null}
    <Audio src={staticFile("idle/sfx/roomtone.wav")} />
    {BEATS.map((b) => (
      <Sequence key={`vo-${b.name}`} from={sec(b.start)} layout="none">
        <Audio src={staticFile(`idle/vo/${b.name}.wav`)} />
      </Sequence>
    ))}
    {SFX.map((s, i) => (
      <Fx key={i} at={s.at} src={s.src} volume={s.volume} />
    ))}
  </AbsoluteFill>
);
