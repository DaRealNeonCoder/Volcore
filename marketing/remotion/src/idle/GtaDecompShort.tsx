// GTA 6 Decompilation short — Volcore hook reel in the IdleHardwareV3 cinematic style.
// No headlines or titles over the pictures: the captions are the only words added. The two screenshots (Hugging Face,
// PortWatch) and the simplified Volcore window carry their own small text.
// Voice and word timings: scripts/make_voice_gta.py (the spoken script lives there). Music: scripts/make_music_gta.py.
// Footage: public/gta/footage.mp4 is the hook's GTA 6 gameplay shot. Screenshots: public/gta/hf.jpg, public/gta/portwatch.jpg
// (sources and credit in marketing/edit/gta-decomp/project.md).
// SFX: reuse idle/sfx/
// Render: npx remotion render src/index.ts GtaDecomp out/gta-decompilation-short.mp4
//         npx remotion render src/index.ts GtaDecomp out/gta-decompilation-nomusic.mp4 --props='{"music":false}'
import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  random,
  staticFile,
  useCurrentFrame,
} from "remotion";
import * as InterMod from "@remotion/google-fonts/Inter";
import timingsJson from "./gta-timings.json";

const { fontFamily: INTER } = InterMod.loadFont("normal", { weights: ["500", "700", "900"], subsets: ["latin"] });

export const GTA_FPS = 30;
const ACCENT = "#E85D3A";
const HI = "#39FF14";
const BED_VOL = 0.36;

// Scenes, in order:
//  hook      — GTA 6 footage bg
//  idle      — a graphics card's fans and lights winding down, its usage trace flatlining
//  host      — Hugging Face model page + simplified Volcore Host window loading the model and joining the swarm
//  community — PortWatch's GTA VI PC progress page, scrolling from overall progress to the race
type Name = "hook" | "idle" | "host" | "community";
type Word = { text: string; phrase: number; start: number; end: number };
type Beat = { name: Name; start: number; end: number; words: Word[] };
const BEATS = timingsJson.scenes as Beat[];
export const GTA_TOTAL_FRAMES = Math.ceil(timingsJson.duration * GTA_FPS);
const FADE_OUT = 6; // frames a scene takes to leave
const FADE_IN = 8; // frames the next one takes to arrive

const B = (n: Name) => BEATS.find((b) => b.name === n)!;
const sec = (s: number) => Math.round(s * GTA_FPS);
const norm = (s: string) => s.replace(/[.,?!]/g, "").toLowerCase();
const wordAt = (b: Beat, word: string) => {
  const w = b.words.find((x) => norm(x.text) === word.toLowerCase());
  return w ? w.start - b.start : 0;
};

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = Easing.bezier(0.16, 1, 0.3, 1);

const cue = (n: Name, word: string) => sec(B(n).start + wordAt(B(n), word)); // absolute frame of a spoken word
const hookF = cue("hook", "decompile") - 2;

// Screen shake, only on the hook.
const HITS = [{ f: hookF, s: 0.6 }];

const GTA_SFX: { at: number; src: string; volume: number }[] = [
  ...BEATS.slice(1).map((b) => ({ at: sec(b.start) - 2, src: "whoosh", volume: 0.14 })),
  { at: hookF, src: "impact", volume: 0.3 },
  { at: cue("idle", "idle") - 36, src: "fan", volume: 0.35 },
  { at: cue("host", "AI") - 4, src: "pop", volume: 0.22 },
  ...Array.from({ length: 9 }, (_, i) => ({ at: cue("host", "AI") + 5 + i * 2.5, src: "tick", volume: 0.08 })),
  { at: cue("host", "AI") + 30, src: "whoosh", volume: 0.12 },
  { at: cue("host", "PC"), src: "tap", volume: 0.4 },
  { at: cue("host", "join"), src: "chime", volume: 0.22 },
  { at: cue("community", "helps") + 4, src: "whoosh", volume: 0.16 },
];

// ---------- shared visuals ----------

const Grain: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ opacity: 0.09, mixBlendMode: "overlay", pointerEvents: "none" }}>
      <svg width="100%" height="100%">
        <filter id="gta-grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={f % 12} />
        </filter>
        <rect width="100%" height="100%" filter="url(#gta-grain)" />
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

const Glow: React.FC<{ a?: string; b?: string }> = ({ a = "rgba(232,93,58,0.45)", b = "rgba(60,90,255,0.30)" }) => {
  const f = useCurrentFrame();
  const x1 = 25 + Math.sin(f / 40) * 15;
  const x2 = 75 + Math.cos(f / 50) * 15;
  return (
    <AbsoluteFill
      style={{ background: `radial-gradient(900px 800px at ${x1}% 20%, ${a}, transparent 70%), radial-gradient(900px 900px at ${x2}% 85%, ${b}, transparent 70%), #07070A` }}
    />
  );
};

const Push: React.FC<{ dur: number; from?: number; to?: number; origin?: string; children: React.ReactNode }> = ({ dur, from = 1.0, to = 1.1, origin = "50% 40%", children }) => {
  const f = useCurrentFrame();
  const s = interpolate(f, [0, dur], [from, to], clamp);
  return <AbsoluteFill style={{ transform: `scale(${s})`, transformOrigin: origin }}>{children}</AbsoluteFill>;
};

const Impact: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const f = useCurrentFrame();
  let dx = 0;
  let dy = 0;
  for (const h of HITS) {
    const d = f - h.f;
    if (d < 0 || d > 10) continue;
    const k = Math.exp(-d / 3.5) * h.s;
    dx += (random(`ghx${h.f}-${d}`) - 0.5) * 28 * k;
    dy += (random(`ghy${h.f}-${d}`) - 0.5) * 28 * k;
  }
  return <AbsoluteFill style={{ transform: `translate(${dx}px, ${dy}px)` }}>{children}</AbsoluteFill>;
};

const Fade: React.FC<{ dur: number; first: boolean; last: boolean; children: React.ReactNode }> = ({ dur, first, last, children }) => {
  const f = useCurrentFrame();
  const arrive = first ? 1 : interpolate(f, [0, FADE_IN], [0, 1], clamp);
  const leave = last ? 1 : interpolate(f, [dur - FADE_OUT, dur], [1, 0], clamp);
  return <AbsoluteFill style={{ opacity: Math.min(arrive, leave) }}>{children}</AbsoluteFill>;
};

// ---------- scenes ----------

type SceneProps = { b: Beat; dur: number };

// Hook: full-screen GTA 6 gameplay from the first frame.
const HookScene: React.FC<SceneProps> = ({ dur }) => (
  <AbsoluteFill>
    {/* Keep the video in its own AbsoluteFill: unpositioned, it paints under every positioned layer. */}
    <AbsoluteFill>
      {/* Slow the 85-frame shot so it covers the whole scene. */}
      <OffthreadVideo
        src={staticFile("gta/footage.mp4")}
        playbackRate={Math.min(1, 84 / dur)}
        muted
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    </AbsoluteFill>
    <AbsoluteFill style={{ background: "rgba(0,0,0,0.12)" }} />
  </AbsoluteFill>
);

// Idle: a graphics card with its fans coasting to a stop and its lights going out, over a usage trace that flatlines.
const FAN_XS = [205, 500, 795];

const Fan: React.FC<{ cx: number; spin: number; blur: number; life: number; id: string }> = ({ cx, spin, blur, life, id }) => (
  <g transform={`translate(${cx} 215)`}>
    <circle r={128} fill="#050507" />
    <circle r={128} fill={`url(#${id}-fins)`} opacity={0.55} />
    <g transform={`rotate(${spin})`}>
      {Array.from({ length: 11 }).map((_, i) => (
        <path key={i} d="M0 0 C 30 -46, 92 -60, 118 -30 C 96 -24, 60 -10, 0 0" fill={`url(#${id}-blade)`} transform={`rotate(${i * (360 / 11)})`} />
      ))}
    </g>
    {blur > 0.05 && <circle r={116} fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth={70} opacity={blur} />}
    <circle r={128} fill="none" stroke={`url(#${id}-rim)`} strokeWidth={10} />
    <circle r={36} fill="#1C1E26" stroke="#3B3E4A" strokeWidth={3} />
    <circle r={24} fill="none" stroke={ACCENT} strokeWidth={3} opacity={0.15 + 0.85 * life} />
  </g>
);

const IdleScene: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const idleAt = sec(wordAt(b, "idle"));
  const speed = (n: number) => interpolate(n, [0, idleAt + 6], [34, 0], { ...clamp, easing: Easing.out(Easing.quad) });
  let spin = 0;
  for (let i = 0; i < f; i++) spin += speed(i);
  const blur = clamp01(speed(f) / 22);
  const life = 1 - clamp01((f - (idleAt - 18)) / 24); // the card's lights fade out as the voice reaches "idle"
  const id = "gpu";
  const shift = (f * 4) % 1000;

  // Usage trace: busy and jittery, then it drops to a flat line on "idle".
  const N = 110;
  const TW = 900;
  const TH = 200;
  const use = (t: number) => {
    const busy = 0.62 + 0.16 * Math.sin(t / 3.1) + 0.1 * Math.sin(t / 1.7 + 1) + 0.12 * (random(`gu${Math.floor(t)}`) - 0.5);
    const k = clamp01((t - (idleAt - 10)) / 12);
    return busy * (1 - k) + 0.035 * k;
  };
  const pts = Array.from({ length: N + 1 }, (_, i) => {
    const t = f - (N - i) * 0.7;
    return [90 + (i * TW) / N, 1040 - use(t) * TH] as const;
  });
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const flat = clamp01((f - idleAt) / 10);
  const traceColor = flat > 0.5 ? "#8C8D96" : HI;
  return (
    <AbsoluteFill>
      <Glow a={`rgba(118,185,0,${0.06 + 0.14 * life})`} b="rgba(60,90,255,0.22)" />
      <Push dur={dur} from={1} to={1.08} origin="50% 30%">
        <svg width={1080} height={1920} style={{ position: "absolute", left: 0, top: 0 }}>
          <defs>
            <linearGradient id={`${id}-shroud`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#3A3D48" />
              <stop offset="0.45" stopColor="#1D1F27" />
              <stop offset="1" stopColor="#111217" />
            </linearGradient>
            <linearGradient id={`${id}-blade`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#2B2D36" />
              <stop offset="1" stopColor="#4A4D59" />
            </linearGradient>
            <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#6A6E7C" />
              <stop offset="1" stopColor="#24262E" />
            </linearGradient>
            <linearGradient id={`${id}-rgb`} x1="0" y1="0" x2="1000" y2="0" gradientUnits="userSpaceOnUse" gradientTransform={`translate(${shift} 0)`} spreadMethod="repeat">
              <stop offset="0" stopColor={ACCENT} />
              <stop offset="0.33" stopColor={HI} />
              <stop offset="0.66" stopColor="#4FB4FF" />
              <stop offset="1" stopColor={ACCENT} />
            </linearGradient>
            <pattern id={`${id}-fins`} width={9} height={9} patternUnits="userSpaceOnUse">
              <rect width={3} height={9} fill="#6A6E7C" />
            </pattern>
            <linearGradient id={`${id}-trace`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={traceColor} stopOpacity={0.35} />
              <stop offset="1" stopColor={traceColor} stopOpacity={0} />
            </linearGradient>
            <filter id={`${id}-soft`} x="-20%" y="-200%" width="140%" height="500%">
              <feGaussianBlur stdDeviation={14} />
            </filter>
          </defs>

          {/* The card, tilted toward the camera. */}
          <g transform="translate(40 240)">
            <g style={{ transform: "perspective(1800px) rotateY(-14deg) rotateX(8deg)", transformOrigin: "500px 215px" }}>
              <ellipse cx={500} cy={470} rx={470} ry={40} fill="black" opacity={0.6} filter={`url(#${id}-soft)`} />
              <rect x={18} y={36} width={1000} height={380} rx={34} fill="#0A0B0E" />
              <rect x={0} y={20} width={1000} height={390} rx={34} fill={`url(#${id}-shroud)`} stroke="#4A4D59" strokeWidth={3} />
              <path d="M40 30 L330 30 L300 70 L40 70 Z" fill="#2A2C35" opacity={0.8} />
              <path d="M960 400 L670 400 L700 362 L960 362 Z" fill="#2A2C35" opacity={0.8} />
              {FAN_XS.map((cx) => <Fan key={cx} cx={cx} spin={spin} blur={blur} life={life} id={id} />)}
              {/* Light strip along the top edge, and its glow. */}
              <rect x={60} y={10} width={880} height={16} rx={8} fill={`url(#${id}-rgb)`} opacity={life} filter={`url(#${id}-soft)`} />
              <rect x={60} y={14} width={880} height={8} rx={4} fill={`url(#${id}-rgb)`} opacity={0.12 + 0.88 * life} />
              <rect x={160} y={410} width={560} height={30} rx={4} fill="#C9A227" />
              {Array.from({ length: 28 }).map((_, i) => (
                <rect key={i} x={172 + i * 19.5} y={414} width={10} height={22} fill="#E6C14A" opacity={0.6} />
              ))}
            </g>
          </g>

          {/* GPU usage trace. */}
          {[0, 1, 2, 3].map((i) => (
            <line key={i} x1={90} x2={990} y1={840 + i * 66.7} y2={840 + i * 66.7} stroke="rgba(255,255,255,0.07)" strokeWidth={2} />
          ))}
          <path d={`${line} L990 1040 L90 1040 Z`} fill={`url(#${id}-trace)`} />
          <path d={line} fill="none" stroke={traceColor} strokeWidth={5} strokeLinejoin="round" />
          <circle cx={pts[N][0]} cy={pts[N][1]} r={10} fill={traceColor} />
        </svg>
      </Push>
    </AbsoluteFill>
  );
};

// Host: a Hugging Face model page, and a simplified Volcore Host window (its Local AI page) that picks a file from it,
// loads it onto the GPU, then starts working for the swarm.
const V = { bg: "#10141c", soft: "#141923", line: "rgba(255,255,255,0.08)", strong: "rgba(255,255,255,0.14)", text: "#f3f5f9", muted: "#8f98a8", green: "#54d99a", blue: "#596af2" };
const REPO = "Qwen/Qwen3-8B-GGUF";
const HF = { x: 60, y: 80, w: 960, img: 440 }; // the screenshot (title row + GGUF panel at 640 px wide), 1280×586 shown 960 wide
const Q4 = { x: 774, y: 222, w: 122, h: 30 }; // its "Q4_K_M · 5.03 GB" row, in screenshot pixels as shown

const HostScene: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const aiAt = sec(wordAt(b, "AI"));
  const pcAt = sec(wordAt(b, "PC"));
  const joinAt = sec(wordAt(b, "join"));
  const win = interpolate(f, [0, 14], [0, 1], { ...clamp, easing: ease });
  const hf = interpolate(f, [aiAt - 6, aiAt + 10], [0, 1], { ...clamp, easing: ease });
  const winY = interpolate(hf, [0, 1], [330, 592]);
  const typed = Math.round(interpolate(f, [aiAt - 2, aiAt + 16], [0, REPO.length], clamp));
  const pick = aiAt + 20;
  const picked = interpolate(f, [pick + 14, pick + 22], [0, 1], clamp);
  const fly = interpolate(f, [pick, pick + 18], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const press = f >= pcAt && f < pcAt + 5 ? 0.95 : 1;
  const load = interpolate(f, [pcAt + 2, joinAt - 4], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const live = f >= joinAt;
  const pulse = 0.5 + 0.5 * Math.sin(f / 5);
  const ring = clamp01(interpolate(f, [pick - 8, pick, pick + 26, pick + 34], [0, 1, 1, 0], clamp));
  // The picked file travels from the Hugging Face row to the window's file field.
  const from = { x: HF.x + Q4.x + Q4.w / 2, y: HF.y + 44 + Q4.y + Q4.h / 2 };
  const to = { x: 120, y: winY + 330 };
  const chip = { x: from.x + (to.x - from.x) * fly, y: from.y + (to.y - from.y) * fly - Math.sin(fly * Math.PI) * 90 };
  const label: React.CSSProperties = { fontSize: 22, color: V.muted, marginBottom: 8 };
  const field: React.CSSProperties = { height: 58, borderRadius: 12, border: `2px solid ${V.strong}`, background: V.soft, display: "flex", alignItems: "center", padding: "0 18px", fontSize: 26, color: V.text };
  return (
    <AbsoluteFill>
      <Glow a="rgba(255,200,60,0.16)" b="rgba(90,106,242,0.28)" />
      <Push dur={dur} from={1} to={1.04} origin="50% 35%">
        {/* Hugging Face, in a browser window. */}
        <div style={{ position: "absolute", left: HF.x, top: HF.y, width: HF.w, opacity: hf, transform: `translateY(${(1 - hf) * -40}px)`, borderRadius: 22, overflow: "hidden", border: "2px solid rgba(255,255,255,0.12)", boxShadow: "0 30px 80px rgba(0,0,0,0.6)", background: "#0B0F19" }}>
          <div style={{ height: 44, display: "flex", alignItems: "center", gap: 10, padding: "0 18px", background: "#161B26", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
            {["#ff5f57", "#febc2e", "#28c840"].map((c) => <div key={c} style={{ width: 14, height: 14, borderRadius: 7, background: c }} />)}
            <div style={{ marginLeft: 14, flex: 1, height: 28, borderRadius: 14, background: "rgba(255,255,255,0.07)", fontFamily: INTER, fontWeight: 500, fontSize: 18, color: "#9AA3B2", display: "flex", alignItems: "center", padding: "0 16px" }}>
              huggingface.co/{REPO}
            </div>
          </div>
          <Img src={staticFile("gta/hf.jpg")} style={{ display: "block", width: HF.w, height: HF.img }} />
          <div style={{ position: "absolute", left: Q4.x - 8, top: 44 + Q4.y - 8, width: Q4.w + 16, height: Q4.h + 16, borderRadius: 10, border: `4px solid ${HI}`, opacity: ring, boxShadow: `0 0 24px ${HI}` }} />
        </div>

        {/* Volcore Host, Local AI page (simplified from desktop/src/LocalAI.tsx). */}
        <div style={{ position: "absolute", left: 60, top: winY, width: 960, opacity: win, transform: `scale(${0.96 + 0.04 * win})`, borderRadius: 24, overflow: "hidden", border: `2px solid ${live ? "rgba(84,217,154,0.6)" : "rgba(255,255,255,0.12)"}`, boxShadow: `0 30px 90px rgba(0,0,0,0.7)${live ? `, 0 0 ${30 + 30 * pulse}px rgba(84,217,154,0.35)` : ""}`, background: V.bg, fontFamily: INTER, fontWeight: 500, color: V.text }}>
          <div style={{ height: 58, display: "flex", alignItems: "center", gap: 14, padding: "0 22px", background: "#0b0e14", borderBottom: `1px solid ${V.line}` }}>
            <Img src={staticFile("brands/volcore/Square310x310Logo.png")} style={{ width: 32, height: 32, borderRadius: 8 }} />
            <span style={{ fontWeight: 700, fontSize: 22 }}>Volcore Host</span>
          </div>
          <div style={{ padding: "22px 30px 28px", display: "grid", gap: 18 }}>
            <div style={{ fontWeight: 700, fontSize: 38, letterSpacing: -0.5 }}>Local AI</div>
            <div style={{ display: "flex", gap: 8 }}>
              {["Standard", "Hugging Face", "File on this PC"].map((t) => (
                <div key={t} style={{ padding: "8px 16px", borderRadius: 10, fontSize: 21, color: t === "Hugging Face" ? V.text : V.muted, background: t === "Hugging Face" ? "rgba(255,255,255,0.09)" : "transparent" }}>{t}</div>
              ))}
            </div>
            <div>
              <div style={label}>Hugging Face repository</div>
              <div style={field}>
                <span>{REPO.slice(0, typed)}</span>
                {typed < REPO.length && f > aiAt && <span style={{ width: 3, height: 30, background: V.text, marginLeft: 2, opacity: f % 16 < 8 ? 1 : 0 }} />}
              </div>
            </div>
            <div>
              <div style={label}>GGUF file</div>
              <div style={{ ...field, color: picked > 0.5 ? V.text : V.muted }}>{picked > 0.5 ? "Qwen3-8B-Q4_K_M.gguf · 5.03 GB" : "—"}</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
              <div style={{ padding: "14px 26px", borderRadius: 12, background: live ? "rgba(84,217,154,0.14)" : V.blue, border: `2px solid ${live ? "rgba(84,217,154,0.5)" : "#7482ff"}`, fontWeight: 700, fontSize: 24, color: live ? V.green : "white", scale: String(press), whiteSpace: "nowrap" }}>
                {live ? "Volunteering" : "Download and volunteer"}
              </div>
              <div style={{ flex: 1, display: "grid", gap: 8 }}>
                <div style={{ height: 12, borderRadius: 6, background: V.soft, overflow: "hidden" }}>
                  <div style={{ width: `${load * 100}%`, height: "100%", background: live ? V.green : V.blue }} />
                </div>
                <div style={{ fontSize: 20, color: live ? V.green : V.muted, display: "flex", alignItems: "center", gap: 10, opacity: f >= pcAt ? 1 : 0 }}>
                  {live && <span style={{ width: 12, height: 12, borderRadius: 6, background: V.green, opacity: 0.4 + 0.6 * pulse }} />}
                  {live ? "Working on a swarm assignment" : "Loading onto your GPU"}
                </div>
              </div>
            </div>
          </div>
        </div>

        {fly > 0 && fly < 1 && (
          <div style={{ position: "absolute", left: chip.x, top: chip.y, padding: "8px 16px", borderRadius: 10, background: HI, color: "#06140A", fontFamily: INTER, fontWeight: 900, fontSize: 22, boxShadow: `0 0 30px ${HI}`, transform: "translate(-50%, -50%)" }}>
            Q4_K_M
          </div>
        )}
      </Push>
    </AbsoluteFill>
  );
};

// Closing: PortWatch (portwatch-vi.xyz), the community tracker of GTA VI PC efforts. Its overall progress, then a
// scroll down to the race between projects. Screenshot: public/gta/portwatch.jpg, phone width, dark mode.
const PW = { x: 60, y: 110, w: 960, h: 1000, src: 1080 };
const PortWatchScene: React.FC<SceneProps> = ({ b, dur }) => {
  const f = useCurrentFrame();
  const k = PW.w / PW.src;
  const s0 = sec(wordAt(b, "helps")) + 4;
  const top = interpolate(f, [s0, s0 + 50], [50, 2940], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const arrive = interpolate(f, [0, 14], [0, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill>
      <Glow a="rgba(170,80,255,0.30)" b="rgba(232,93,58,0.22)" />
      <Push dur={dur} from={1} to={1.03} origin="50% 30%">
        <div style={{ position: "absolute", left: PW.x, top: PW.y, width: PW.w, height: PW.h, borderRadius: 40, overflow: "hidden", opacity: arrive, transform: `scale(${0.95 + 0.05 * arrive})`, border: "2px solid rgba(255,255,255,0.14)", boxShadow: "0 40px 100px rgba(0,0,0,0.7), 0 0 80px rgba(170,80,255,0.25)", background: "#0B0A12" }}>
          <Img src={staticFile("gta/portwatch.jpg")} style={{ position: "absolute", left: 0, top: -top * k, width: PW.w }} />
        </div>
      </Push>
    </AbsoluteFill>
  );
};

const SCENES: Record<Name, React.FC<SceneProps>> = {
  hook: HookScene,
  idle: IdleScene,
  host: HostScene,
  community: PortWatchScene,
};

// ---------- captions ----------

const KEY = new Set(["decompile", "gta", "6", "ai", "model", "swarm", "idle", "volcore", "every", "gpu", "helps", "join"]);

type Chunk = { words: Word[]; start: number; end: number };
const CHUNKS: Chunk[] = BEATS.flatMap((b, n) => {
  const phrases = [...new Set(b.words.map((w) => w.phrase))].map((p) => b.words.filter((w) => w.phrase === p));
  return phrases.map((words, i) => {
    const said = words[words.length - 1].end;
    // Stays up until the next phrase replaces it. A scene's last one lingers into the pause, and the video's last one
    // stays to the end.
    const last = n === BEATS.length - 1 ? b.end : Math.min(b.end, said + 0.6);
    return { words, start: words[0].start - 0.12, end: i < phrases.length - 1 ? phrases[i + 1][0].start - 0.12 : last };
  });
});

const GtaCaptions: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / GTA_FPS;
  const c = CHUNKS.find((x) => t >= x.start && t < x.end);
  if (!c) return null;
  const into = interpolate(f - sec(c.start), [0, 5], [0, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "center", paddingTop: 1170 }}>
      <div style={{ opacity: into, transform: `translateY(${(1 - into) * 14}px)`, fontFamily: INTER, fontWeight: 900, fontSize: 82, textTransform: "uppercase", textAlign: "center", maxWidth: 940, lineHeight: 1.12, letterSpacing: -1, textWrap: "balance", WebkitTextStroke: "14px black", paintOrder: "stroke fill", filter: "drop-shadow(0 8px 0 rgba(0,0,0,0.9))" }}>
        {c.words.map((w, i) => {
          const said = t >= w.start - 0.05;
          const color = !said ? "#8C8D96" : KEY.has(norm(w.text)) ? HI : "white";
          return (
            <React.Fragment key={i}>
              <span style={{ color }}>{w.text}</span>
              {i < c.words.length - 1 ? " " : ""}
            </React.Fragment>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// ---------- sound ----------

const Fx: React.FC<{ at: number; src: string; volume: number }> = ({ at, src, volume }) => (
  <Sequence from={Math.max(0, Math.round(at))} durationInFrames={120} layout="none">
    <Audio src={staticFile(`idle/sfx/${src}.wav`)} volume={volume} />
  </Sequence>
);

// ---------- composition ----------

export const GtaDecomp: React.FC<{ music?: boolean }> = ({ music = true }) => (
  <AbsoluteFill style={{ background: "#07070A" }}>
    <Impact>
      {BEATS.map((b, i) => {
        const from = sec(b.start);
        const to = i === BEATS.length - 1 ? GTA_TOTAL_FRAMES : sec(BEATS[i + 1].start);
        const Scene = SCENES[b.name];
        return (
          <Sequence key={b.name} from={from} durationInFrames={to - from}>
            <Fade dur={to - from} first={i === 0} last={i === BEATS.length - 1}>
              <Scene b={b} dur={to - from} />
            </Fade>
          </Sequence>
        );
      })}
      <Vignette />
      <Scan />
      <Grain />
      <GtaCaptions />
    </Impact>
    {music ? <Audio src={staticFile("gta/music/bed.wav")} volume={BED_VOL} /> : null}
    <Audio src={staticFile("idle/sfx/roomtone.wav")} />
    <Audio src={staticFile("gta/vo/voice.wav")} />
    {GTA_SFX.map((s, i) => (
      <Fx key={i} at={s.at} src={s.src} volume={s.volume} />
    ))}
  </AbsoluteFill>
);
