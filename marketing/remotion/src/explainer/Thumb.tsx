// YouTube thumbnails for the Volcore explainer (1280×720 stills), drawn in code with the video's own parts.
// Why they look like this (research on neighbouring videos, the A/B plan): ../edit/volcore-explainer/thumbnail.md
// Render all three: node scripts/thumbnails.mjs   (A is the main one; B and C are for YouTube's Test & Compare)
import React from "react";
import { AbsoluteFill, random } from "remotion";
import { C, GpuCard, Icon, INTER, TIGHT } from "./kit";

const glow = (x: number, y: number, rgba: string, size = "55% 60%") => (
  <AbsoluteFill style={{ background: `radial-gradient(ellipse ${size} at ${x}% ${y}%, ${rgba}, transparent 70%)` }} />
);

/** Near-black with the brand's two soft lights, as in the video. */
const Backdrop: React.FC<{ children: React.ReactNode; warm?: [number, number]; cool?: [number, number] }> = ({ children, warm = [32, 72], cool = [90, 10] }) => (
  <AbsoluteFill style={{ background: `linear-gradient(160deg, #1A1826 0%, ${C.bg} 55%, #120F14 100%)`, overflow: "hidden" }}>
    {glow(warm[0], warm[1], "rgba(232,93,58,0.38)")}
    {glow(cool[0], cool[1], "rgba(167,121,255,0.22)", "45% 50%")}
    <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 50%, transparent 60%, rgba(0,0,0,0.3) 100%)" }} />
    {children}
  </AbsoluteFill>
);

const big = (size: number, color: string = C.text): React.CSSProperties => ({
  fontFamily: TIGHT,
  fontWeight: 800,
  fontSize: size,
  color,
  letterSpacing: -size * 0.04,
  lineHeight: 0.9,
});

const orangeText: React.CSSProperties = {
  background: `linear-gradient(180deg, #FF9A6E 0%, ${C.hot} 45%, ${C.accent} 100%)`,
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

// ---------------------------------------------------------------- A (main): the GPU that's doing nothing

/** A flat usage line, the video's idle graph: it never leaves the floor. */
const FlatLine: React.FC<{ x: number; y: number; w: number; h: number }> = ({ x, y, w, h }) => {
  const N = 64;
  const pts = Array.from({ length: N + 1 }, (_, i) => {
    const v = 0.02 + 0.018 * random(`flat${i}`);
    return [(i / N) * w, h - 10 - v * (h - 20)] as const;
  });
  const line = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join(" ");
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: 18, background: "rgba(20,21,28,0.85)", border: `2px solid ${C.line2}`, overflow: "hidden" }}>
      <svg width={w} height={h} style={{ position: "absolute" }}>
        {[0.25, 0.5, 0.75].map((k) => (
          <line key={k} x1={0} x2={w} y1={h * k} y2={h * k} stroke="rgba(255,255,255,0.07)" strokeWidth={2} />
        ))}
        {Array.from({ length: 7 }).map((_, k) => (
          <line key={k} y1={0} y2={h} x1={(w / 7) * (k + 1)} x2={(w / 7) * (k + 1)} stroke="rgba(255,255,255,0.05)" strokeWidth={2} />
        ))}
        <path d={`${line} L${w} ${h} L0 ${h} Z`} fill={C.hot} opacity={0.16} />
        <path d={line} fill="none" stroke={C.hot} strokeWidth={5} strokeLinejoin="round" />
      </svg>
    </div>
  );
};

/** The video's graphics card, lights off and fans still, under "2%" GPU usage. */
export const ExplainerThumb: React.FC = () => (
  <Backdrop warm={[30, 74]}>
    <div style={{ position: "absolute", left: -70, top: 300, transform: "rotate(-8deg)", transformOrigin: "50% 50%", filter: "brightness(1.1) drop-shadow(0 -2px 1px rgba(255,170,130,0.35)) drop-shadow(0 0 36px rgba(232,93,58,0.28))" }}>
      <GpuCard spin={16} blur={0} life={0} width={860} />
    </div>
    <div style={{ position: "absolute", left: 540, top: 150, ...big(58, "rgba(243,244,247,0.62)"), letterSpacing: 4, transform: "rotate(-10deg)" }}>
      <span style={{ fontSize: 44 }}>z</span> <span style={{ fontSize: 60, position: "relative", top: -28 }}>z</span> <span style={{ fontSize: 80, position: "relative", top: -64 }}>Z</span>
    </div>
    <div style={{ position: "absolute", left: 772, top: 54, fontFamily: INTER, fontWeight: 800, fontSize: 30, letterSpacing: "0.16em", color: C.muted }}>GPU USAGE</div>
    <div style={{ position: "absolute", left: 742, top: 78, ...big(330), ...orangeText, filter: "drop-shadow(0 10px 30px rgba(232,93,58,0.35))" }}>2%</div>
    <FlatLine x={782} y={412} w={440} h={128} />
  </Backdrop>
);

// ---------------------------------------------------------------- B: your GPU vs P = NP?

/** A swarm of agents (dots) around a point, like the video's P vs NP fleet. */
const Swarm: React.FC<{ cx: number; cy: number; rx: number; ry: number; n: number }> = ({ cx, cy, rx, ry, n }) => (
  <svg width={1280} height={720} style={{ position: "absolute", left: 0, top: 0 }}>
    {[0.72, 1, 1.28].map((k) => (
      <ellipse key={k} cx={cx} cy={cy} rx={rx * k} ry={ry * k} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={2} strokeDasharray={k === 1 ? "6 10" : undefined} />
    ))}
    {Array.from({ length: n }).map((_, i) => {
      const a = random(`sa${i}`) * Math.PI * 2;
      const k = [0.72, 1, 1.28][i % 3] + (random(`sk${i}`) - 0.5) * 0.16;
      const col = i % 9 === 0 ? C.text : i % 7 === 0 ? C.green : C.hot;
      return <circle key={i} cx={cx + Math.cos(a) * rx * k} cy={cy + Math.sin(a) * ry * k} r={3 + random(`sr${i}`) * 5} fill={col} opacity={0.45 + 0.5 * random(`so${i}`)} />;
    })}
  </svg>
);

export const ExplainerThumbSwarm: React.FC = () => (
  <Backdrop warm={[20, 84]} cool={[72, 26]}>
    {glow(72, 30, "rgba(232,93,58,0.16)", "35% 40%")}
    <Swarm cx={905} cy={196} rx={350} ry={150} n={170} />
    <svg width={1280} height={720} style={{ position: "absolute", left: 0, top: 0, filter: `drop-shadow(0 0 10px ${C.hot})` }}>
      <path d="M600 380 C 650 340, 690 310, 740 290" fill="none" stroke={C.hot} strokeWidth={6} strokeDasharray="14 12" strokeLinecap="round" />
    </svg>
    <div style={{ position: "absolute", left: -80, top: 372, transform: "rotate(-8deg)", filter: "drop-shadow(0 0 40px rgba(232,93,58,0.3))" }}>
      <GpuCard spin={22} blur={0.6} life={1} width={760} />
    </div>
    <div style={{ position: "absolute", left: 560, top: 100, ...big(196), whiteSpace: "nowrap", textShadow: "0 12px 40px rgba(0,0,0,0.7)" }}>
      P = NP<span style={{ color: C.hot }}>?</span>
    </div>
  </Backdrop>
);

// ---------------------------------------------------------------- C: rent it, or lend it

const Choice: React.FC<{ x: number; y: number; color: string; icon: string; children: React.ReactNode }> = ({ x, y, color, icon, children }) => (
  <div style={{ position: "absolute", left: x, top: y, display: "flex", alignItems: "center", gap: 18, padding: "18px 40px 22px 30px", borderRadius: 999, background: `${color}2E`, border: `5px solid ${color}`, boxShadow: `0 0 60px ${color}55`, ...big(100), whiteSpace: "nowrap" }}>
    <Icon name={icon} size={88} color={color} stroke={2.6} />
    {children}
  </div>
);

export const ExplainerThumbChoice: React.FC = () => (
  <Backdrop warm={[50, 70]} cool={[50, 10]}>
    <svg width={1280} height={720} style={{ position: "absolute", left: 0, top: 0 }}>
      <path d="M470 350 C 430 290, 360 260, 300 220" fill="none" stroke={C.hot} strokeWidth={6} strokeDasharray="12 12" strokeLinecap="round" />
      <path d="M810 350 C 850 290, 920 260, 980 220" fill="none" stroke={C.purple} strokeWidth={6} strokeDasharray="12 12" strokeLinecap="round" />
    </svg>
    <div style={{ position: "absolute", left: 240, top: 318 }}>
      <GpuCard spin={22} blur={0.6} life={1} width={800} />
    </div>
    <Choice x={36} y={70} color={C.hot} icon="dollar">RENT IT</Choice>
    <Choice x={668} y={70} color={C.purple} icon="bot">LEND IT</Choice>
  </Backdrop>
);
