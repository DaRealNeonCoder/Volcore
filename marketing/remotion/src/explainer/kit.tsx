// Shared look and motion for the Volcore YouTube explainer (1920×1080). Scenes live in scenesA.tsx / scenesB.tsx.
import React, { createContext, useContext } from "react";
import { Easing, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { LOGO_SRC } from "./logoData";
import * as InterMod from "@remotion/google-fonts/Inter";
import * as TightMod from "@remotion/google-fonts/InterTight";
import * as MonoMod from "@remotion/google-fonts/JetBrainsMono";

export const INTER = InterMod.loadFont("normal", { weights: ["400", "500", "600", "700", "800"], subsets: ["latin"] }).fontFamily;
export const TIGHT = TightMod.loadFont("normal", { weights: ["600", "700", "800"], subsets: ["latin"] }).fontFamily;
export const MONO = MonoMod.loadFont("normal", { weights: ["400", "500", "700"], subsets: ["latin"] }).fontFamily;

export const FPS = 30;
export const W = 1920;
export const H = 1080;
export const C = {
  bg: "#0C0D12",
  panel: "#14151C",
  panel2: "#1B1D26",
  line: "rgba(255,255,255,0.09)",
  line2: "rgba(255,255,255,0.17)",
  text: "#F3F4F7",
  muted: "#8A8C98",
  dim: "#555764",
  accent: "#E85D3A",
  hot: "#FF7A4D",
  green: "#54D99A",
  blue: "#6C7CFF",
  red: "#FF5A5F",
  yellow: "#F5C451",
  purple: "#A779FF",
};

export type Line = { text: string; start: number; end: number };
export type SceneData = {
  id: string;
  v: string;
  start: number;
  end: number;
  lines: Line[];
  src?: string;
  chapter?: string;
  dur?: number;
  props?: Record<string, string>;
};

type Ctx = { s: SceneData; dur: number; cues: number[] };
const SceneCtx = createContext<Ctx | null>(null);
export const SceneProvider = SceneCtx.Provider;
export const useScene = () => useContext(SceneCtx)!;
/** Scene-local frame at which caption line i starts (plus an offset). Past the last line: the scene's end. */
export const useCue = () => {
  const { cues, dur } = useScene();
  return (i: number, off = 0) => (cues[i] ?? dur) + off;
};

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const ease = Easing.bezier(0.16, 1, 0.3, 1);
export const inOut = Easing.inOut(Easing.cubic);
export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** 0→1 from frame a over len frames. */
export const prog = (f: number, a: number, len = 14, e: (t: number) => number = ease) =>
  interpolate(f, [a, a + len], [0, 1], { ...clamp, easing: e });
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** A spring-like overshoot, 0→1 from frame a. */
export const pop = (f: number, a: number, len = 16) => {
  const t = clamp01((f - a) / len);
  if (t <= 0) return 0;
  return 1 + Math.sin(t * Math.PI * 1.25) * Math.exp(-t * 4) * 0.35 - Math.exp(-t * 7) * (1 - t);
};

export const abs = (x: number, y: number, extra: React.CSSProperties = {}): React.CSSProperties => ({ position: "absolute", left: x, top: y, ...extra });

/** Fades and lifts children in from frame `at`. */
export const Appear: React.FC<{ at: number; len?: number; dy?: number; dx?: number; scale?: number; out?: number; style?: React.CSSProperties; children: React.ReactNode }> = ({
  at,
  len = 14,
  dy = 26,
  dx = 0,
  scale = 1,
  out,
  style,
  children,
}) => {
  const f = useCurrentFrame();
  const p = prog(f, at, len);
  const o = out === undefined ? 1 : 1 - prog(f, out, 10);
  const s = lerp(scale, 1, p);
  return (
    <div style={{ ...style, opacity: p * o, transform: `${style?.transform ?? ""} translate(${(1 - p) * dx}px, ${(1 - p) * dy}px) scale(${s})` }}>{children}</div>
  );
};

export const Panel: React.FC<{ style?: React.CSSProperties; glow?: string; children?: React.ReactNode }> = ({ style, glow, children }) => (
  <div
    style={{
      background: `linear-gradient(180deg, ${C.panel2}, ${C.panel})`,
      border: `2px solid ${glow ?? C.line}`,
      borderRadius: 28,
      boxShadow: `0 30px 80px rgba(0,0,0,0.55)${glow ? `, 0 0 50px ${glow}55` : ""}`,
      ...style,
    }}
  >
    {children}
  </div>
);

export const Chip: React.FC<{ color?: string; solid?: boolean; size?: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ color = C.muted, solid, size = 26, style, children }) => (
  <div
    style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 10,
      padding: `${size * 0.32}px ${size * 0.7}px`,
      borderRadius: 999,
      fontFamily: INTER,
      fontWeight: 700,
      fontSize: size,
      color: solid ? C.bg : color,
      background: solid ? color : `${color}1F`,
      border: `2px solid ${color}66`,
      whiteSpace: "nowrap",
      ...style,
    }}
  >
    {children}
  </div>
);

export const Title: React.FC<{ size?: number; color?: string; style?: React.CSSProperties; children: React.ReactNode }> = ({ size = 72, color = C.text, style, children }) => (
  <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: size, color, letterSpacing: -size * 0.025, lineHeight: 1.05, ...style }}>{children}</div>
);

export const Label: React.FC<{ size?: number; color?: string; weight?: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ size = 26, color = C.muted, weight = 600, style, children }) => (
  <div style={{ fontFamily: INTER, fontWeight: weight, fontSize: size, color, lineHeight: 1.25, ...style }}>{children}</div>
);

/** Tweens a number from `from` to `to` starting at frame `at`. */
export const Counter: React.FC<{ from?: number; to: number; at: number; len?: number; fmt?: (n: number) => string; style?: React.CSSProperties }> = ({ from = 0, to, at, len = 30, fmt, style }) => {
  const f = useCurrentFrame();
  const v = lerp(from, to, prog(f, at, len, Easing.out(Easing.cubic)));
  return <span style={{ fontVariantNumeric: "tabular-nums", ...style }}>{fmt ? fmt(v) : Math.round(v).toLocaleString("en-US")}</span>;
};

export const Logo: React.FC<{ size: number; style?: React.CSSProperties }> = ({ size, style }) => (
  <Img src={LOGO_SRC} style={{ width: size, height: size, borderRadius: size * 0.22, ...style }} />
);

/** A simple window: traffic lights, a title, then content. */
export const Win: React.FC<{ title: string; w: number; h?: number; style?: React.CSSProperties; glow?: string; logo?: boolean; children?: React.ReactNode }> = ({ title, w, h, style, glow, logo, children }) => (
  <div
    style={{
      width: w,
      height: h,
      borderRadius: 24,
      overflow: "hidden",
      border: `2px solid ${glow ?? C.line2}`,
      background: "#10131A",
      boxShadow: `0 40px 100px rgba(0,0,0,0.6)${glow ? `, 0 0 60px ${glow}44` : ""}`,
      ...style,
    }}
  >
    <div style={{ height: 54, display: "flex", alignItems: "center", gap: 12, padding: "0 20px", background: "#0A0C11", borderBottom: `1px solid ${C.line}` }}>
      {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
        <div key={c} style={{ width: 14, height: 14, borderRadius: 7, background: c, opacity: 0.85 }} />
      ))}
      {logo ? <Logo size={28} style={{ marginLeft: 10 }} /> : null}
      <div style={{ marginLeft: logo ? 2 : 12, fontFamily: INTER, fontWeight: 700, fontSize: 21, color: C.muted }}>{title}</div>
    </div>
    {children}
  </div>
);

/** Crisp rounded frame for real website or app screenshots with subtle motion. */
export const Shot: React.FC<{ src: string; w: number; h: number; zoomFrom?: number; zoomTo?: number; pos?: string; fit?: "cover" | "contain"; bg?: string; style?: React.CSSProperties }> = ({
  src,
  w,
  h,
  zoomFrom = 1,
  zoomTo = 1.03,
  pos = "50% 0%",
  fit = "cover",
  bg = "#0B0D13",
  style,
}) => {
  const f = useCurrentFrame();
  const { dur } = useScene();
  const s = interpolate(f, [0, dur], [zoomFrom, zoomTo], clamp);
  return (
    <div style={{ width: w, height: h, overflow: "hidden", position: "relative", background: bg, ...style }}>
      <Img src={src} style={{ width: "100%", height: "100%", objectFit: fit, objectPosition: pos, transform: `scale(${s})`, transformOrigin: pos, display: "block" }} />
    </div>
  );
};

// ---------- icons (24×24 strokes) ----------

const PATHS: Record<string, string> = {
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6L6 18",
  lock: "M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z",
  clock: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 3",
  globe: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18",
  router: "M4 14h16v6H4zM8 17h.01M12 17h.01M7 14l-2-6M17 14l2-6M9 9a4 4 0 016 0M7 6.5a7 7 0 0110 0",
  drive: "M4 14l2.5-8h11L20 14M4 14h16v5H4zM16 16.5h.01",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  doc: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  code: "M8 8l-5 4 5 4M16 8l5 4-5 4M14 5l-4 14",
  moon: "M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z",
  brief: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  pad: "M7 9h10a4 4 0 014 4v1a3 3 0 01-5.4 1.8L14.5 14h-5l-1.1 1.8A3 3 0 013 14v-1a4 4 0 014-4zM8 11v3M6.5 12.5h3M16 12h.01M18 13.5h.01",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  bot: "M6 9h12v10H6zM12 5v4M9.5 13h.01M14.5 13h.01M9 16.5h6M3 13v3M21 13v3",
  bolt: "M13 3L5 14h6l-1 7 8-11h-6z",
  warn: "M12 4l9 16H3zM12 10v4M12 17h.01",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  git: "M6 4v10M6 14a2 2 0 100 4 2 2 0 000-4zM6 4a2 2 0 100 .01M18 8a2 2 0 100-4 2 2 0 000 4zM18 8c0 5-6 4-12 6",
  server: "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01",
  play: "M8 5l11 7-11 7z",
  pause: "M8 5v14M16 5v14",
  dollar: "M12 3v18M16.5 7.5C16 6 14.3 5 12 5 9.5 5 7.5 6.3 7.5 8.3c0 4.7 9 2.6 9 7.4 0 2-2 3.3-4.5 3.3-2.4 0-4.3-1-4.8-2.7",
  cpu: "M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4",
  arrow: "M4 12h15M13 6l6 6-6 6",
  cloud: "M7 18a4 4 0 01-.5-8A6 6 0 0118 9a4.5 4.5 0 01-.5 9z",
  monitor: "M3 4h18v12H3zM8 20h8M12 16v4",
  chat: "M4 5h16v11H9l-5 4z",
  thermo: "M10 14V5a2 2 0 014 0v9a4 4 0 11-4 0z",
  key: "M14 10a4 4 0 10-3.5 4L4 20.5V22h3v-2h2v-2h2l1.5-1.5A4 4 0 0014 10z",
};

export const Icon: React.FC<{ name: keyof typeof PATHS | string; size?: number; color?: string; stroke?: number; style?: React.CSSProperties }> = ({ name, size = 40, color = C.text, stroke = 2, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{ display: "block", flexShrink: 0, ...style }}>
    <path d={PATHS[name] ?? ""} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** A round badge with an icon in it. */
export const Badge: React.FC<{ name: string; color: string; size?: number; style?: React.CSSProperties }> = ({ name, color, size = 72, style }) => (
  <div style={{ width: size, height: size, borderRadius: size / 2, background: `${color}22`, border: `2px solid ${color}88`, display: "grid", placeItems: "center", ...style }}>
    <Icon name={name} size={size * 0.55} color={color} stroke={2.2} />
  </div>
);

// ---------- the graphics card (shared by the idle opening and the wake-up near the end) ----------

const FAN_XS = [205, 500, 795];

const Fan: React.FC<{ cx: number; spin: number; blur: number; life: number }> = ({ cx, spin, blur, life }) => (
  <g transform={`translate(${cx} 215)`}>
    <circle r={128} fill="#050507" />
    <circle r={128} fill="url(#xp-fins)" opacity={0.55} />
    <g transform={`rotate(${spin})`}>
      {Array.from({ length: 11 }).map((_, i) => (
        <path key={i} d="M0 0 C 30 -46, 92 -60, 118 -30 C 96 -24, 60 -10, 0 0" fill="url(#xp-blade)" transform={`rotate(${i * (360 / 11)})`} />
      ))}
    </g>
    {blur > 0.05 && <circle r={116} fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth={70} opacity={blur} />}
    <circle r={128} fill="none" stroke="url(#xp-rim)" strokeWidth={10} />
    <circle r={36} fill="#1C1E26" stroke="#3B3E4A" strokeWidth={3} />
    <circle r={24} fill="none" stroke={C.accent} strokeWidth={3} opacity={0.15 + 0.85 * life} />
  </g>
);

/** spin: blade angle in degrees. blur: 0..1 motion blur. life: 0..1 lights. */
export const GpuCard: React.FC<{ spin: number; blur: number; life: number; width?: number }> = ({ spin, blur, life, width = 1000 }) => {
  const f = useCurrentFrame();
  const shift = (f * 4) % 1000;
  return (
    <svg width={width} height={width * 0.5} viewBox="0 0 1040 520" style={{ display: "block", overflow: "visible" }}>
      <defs>
        <linearGradient id="xp-shroud" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3A3D48" />
          <stop offset="0.45" stopColor="#1D1F27" />
          <stop offset="1" stopColor="#111217" />
        </linearGradient>
        <linearGradient id="xp-blade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#2B2D36" />
          <stop offset="1" stopColor="#4A4D59" />
        </linearGradient>
        <linearGradient id="xp-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6A6E7C" />
          <stop offset="1" stopColor="#24262E" />
        </linearGradient>
        <linearGradient id="xp-rgb" x1="0" y1="0" x2="1000" y2="0" gradientUnits="userSpaceOnUse" gradientTransform={`translate(${shift} 0)`} spreadMethod="repeat">
          <stop offset="0" stopColor={C.accent} />
          <stop offset="0.33" stopColor={C.yellow} />
          <stop offset="0.66" stopColor={C.blue} />
          <stop offset="1" stopColor={C.accent} />
        </linearGradient>
        <pattern id="xp-fins" width={9} height={9} patternUnits="userSpaceOnUse">
          <rect width={3} height={9} fill="#6A6E7C" />
        </pattern>
        <radialGradient id="xp-shadow">
          <stop offset="0" stopColor="black" stopOpacity={0.7} />
          <stop offset="1" stopColor="black" stopOpacity={0} />
        </radialGradient>
      </defs>
      <g transform="translate(20 20)">
        <ellipse cx={500} cy={470} rx={520} ry={50} fill="url(#xp-shadow)" />
        <rect x={18} y={36} width={1000} height={380} rx={34} fill="#0A0B0E" />
        <rect x={0} y={20} width={1000} height={390} rx={34} fill="url(#xp-shroud)" stroke="#4A4D59" strokeWidth={3} />
        <path d="M40 30 L330 30 L300 70 L40 70 Z" fill="#2A2C35" opacity={0.8} />
        <path d="M960 400 L670 400 L700 362 L960 362 Z" fill="#2A2C35" opacity={0.8} />
        {FAN_XS.map((cx) => (
          <Fan key={cx} cx={cx} spin={spin} blur={blur} life={life} />
        ))}
        <rect x={60} y={6} width={880} height={24} rx={12} fill="url(#xp-rgb)" opacity={0.35 * life} />
        <rect x={60} y={14} width={880} height={8} rx={4} fill="url(#xp-rgb)" opacity={0.1 + 0.9 * life} />
        <rect x={160} y={410} width={560} height={30} rx={4} fill="#C9A227" />
        {Array.from({ length: 28 }).map((_, i) => (
          <rect key={i} x={172 + i * 19.5} y={414} width={10} height={22} fill="#E6C14A" opacity={0.6} />
        ))}
      </g>
    </svg>
  );
};

/** Integrates a speed curve so fans spin smoothly as their speed changes. */
export const spinAt = (f: number, speed: (n: number) => number) => {
  let a = 0;
  for (let i = 0; i < f; i++) a += speed(i);
  return a;
};

// ---------- expressive creator accents (emojis, tempo visualizer, flashes) ----------

/** Crisp Apple iOS emoji PNG from public/explainer/emojis/. */
export const Emoji: React.FC<{ name: string; size?: number; style?: React.CSSProperties }> = ({ name, size = 76, style }) => (
  <Img src={staticFile(`explainer/emojis/${name}.png`)} style={{ width: size, height: size, objectFit: "contain", display: "block", flexShrink: 0, ...style }} />
);

/** Beat-synced animated audio/tempo visualizer bars. */
export const TempoBars: React.FC<{
  bpm?: number;
  bars?: number;
  color?: string;
  color2?: string;
  width?: number;
  height?: number;
  intensity?: number;
  style?: React.CSSProperties;
}> = ({ bpm = 116, bars = 24, color = C.accent, color2 = C.purple, width = 620, height = 80, intensity = 1, style }) => {
  const f = useCurrentFrame();
  const beatPos = bpm > 0 ? (f / FPS) * (bpm / 60) : 0;
  const kick = bpm > 0 ? Math.exp(-((beatPos % 1) * 5.2)) : 0;
  const gap = Math.max(4, Math.floor((width / bars) * 0.28));
  const bw = Math.max(4, (width - gap * (bars - 1)) / bars);
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap, width, height, ...style }}>
      {Array.from({ length: bars }).map((_, i) => {
        const u = i / Math.max(1, bars - 1);
        const bell = Math.sin(u * Math.PI);
        const wave = 0.5 + 0.5 * Math.sin(beatPos * Math.PI * (2 + (i % 3)) + i * 0.85);
        const raw = (0.14 + 0.42 * wave * (0.45 + 0.55 * bell) + 0.44 * kick * (0.5 + 0.5 * bell)) * intensity;
        const h = Math.max(5, Math.min(height, height * raw));
        return (
          <div
            key={i}
            style={{
              width: bw,
              height: h,
              borderRadius: bw / 2,
              background: `linear-gradient(180deg, ${i % 2 === 0 ? color : color2}, ${color}66)`,
              opacity: 0.7 + 0.3 * kick,
            }}
          />
        );
      })}
    </div>
  );
};

/** Brief high-impact color flash on hard comedic/emotional hits. */
export const ScreenFlash: React.FC<{ at: number; color?: string; maxOpacity?: number; len?: number }> = ({ at, color = "#FFFFFF", maxOpacity = 0.28, len = 9 }) => {
  const f = useCurrentFrame();
  if (f < at || f > at + len) return null;
  const o = maxOpacity * (1 - clamp01((f - at) / len)) ** 1.6;
  return <div style={{ position: "absolute", inset: 0, background: color, opacity: o, pointerEvents: "none" }} />;
};

/** Playful creator reaction badge (emoji + bold punchy label). */
export const MemeBadge: React.FC<{
  emoji: string;
  text: string;
  sub?: string;
  color?: string;
  rot?: number;
  emojiSize?: number;
  style?: React.CSSProperties;
}> = ({ emoji, text, sub, color = C.red, rot = -3, emojiSize = 72, style }) => (
  <div
    style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 18,
      padding: "16px 26px",
      borderRadius: 24,
      background: "rgba(14,15,22,0.92)",
      border: `3px solid ${color}`,
      boxShadow: `0 22px 60px rgba(0,0,0,0.65), 0 0 36px ${color}44`,
      transform: `rotate(${rot}deg)`,
      ...style,
    }}
  >
    <Emoji name={emoji} size={emojiSize} />
    <div>
      <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 34, color: C.text, lineHeight: 1.08 }}>{text}</div>
      {sub ? <div style={{ fontFamily: INTER, fontWeight: 700, fontSize: 21, color, marginTop: 4 }}>{sub}</div> : null}
    </div>
  </div>
);
