// Idle-hardware short (draft). Blueprint: marketing/idle-hardware-short-blueprint.md
// Voice and timings: python -I scripts/make_audio_idle.py  →  public/idle/*, src/idle/timings.json
// Render: npx remotion render src/index.ts IdleHardware out/idle-hardware-draft1.mp4
import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import * as InterMod from "@remotion/google-fonts/Inter";
import * as TightMod from "@remotion/google-fonts/InterTight";
import timingsJson from "./timings.json";

const { fontFamily: INTER } = InterMod.loadFont("normal", { weights: ["400", "600", "800"], subsets: ["latin"] });
const { fontFamily: TIGHT } = TightMod.loadFont("normal", { weights: ["600", "800"], subsets: ["latin"] });

export const FPS = 30;
const C = { bg: "#0C0D12", panel: "#16171F", line: "#2A2B36", accent: "#E85D3A", light: "#F3F4F7", muted: "#858691" };

type Word = { text: string; start: number; end: number };
type Line = { duration: number; words: Word[] };
const T = timingsJson as Record<string, Line>;

const ORDER = ["quote", "point", "tweet", "gpu", "worth", "full", "real", "power", "yours", "cta"] as const;
type Name = (typeof ORDER)[number];
// Pause after each line, seconds. The tweet holds long enough to read.
const GAP: Record<Name, number> = { quote: 0.35, point: 0.3, tweet: 1.9, gpu: 0.35, worth: 0.45, full: 0.4, real: 0.45, power: 0.4, yours: 0.4, cta: 2.0 };
// Headline above the card, by section.
const HEADLINE: Record<Name, string> = {
  quote: "Sam Altman on the RAM in your PC:",
  point: "Sam Altman on the RAM in your PC:",
  tweet: "Sam Altman on the RAM in your PC:",
  gpu: "OK. What's your idle GPU actually worth?",
  worth: "OK. What's your idle GPU actually worth?",
  full: "OK. What's your idle GPU actually worth?",
  real: "OK. What's your idle GPU actually worth?",
  power: "OK. What's your idle GPU actually worth?",
  yours: "Rent it out, on your terms.",
  cta: "Rent it out, on your terms.",
};
const LEAD = 0.2;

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
export const TOTAL_FRAMES = Math.ceil(BEATS[BEATS.length - 1].end * FPS);
const B = (name: Name) => BEATS.find((b) => b.name === name)!;

const sec = (s: number) => Math.round(s * FPS);
const norm = (s: string) => s.replace(/[.,?!]/g, "").toLowerCase();
// Seconds into the beat at which a word is spoken.
const wordAt = (b: Beat, word: string) => {
  const w = b.words.find((x) => norm(x.text) === word.toLowerCase());
  return w ? w.start - b.start : 0;
};

const ease = Easing.bezier(0.16, 1, 0.3, 1);
const rise = (f: number, at = 0, dur = 12) => interpolate(f, [at, at + dur], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
const count = (f: number, at: number, dur: number, from: number, to: number) =>
  Math.round(interpolate(f, [at, at + dur], [from, to], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) }));

const In: React.FC<{ at?: number; y?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ at = 0, y = 40, children, style }) => {
  const f = useCurrentFrame();
  const p = rise(f, at);
  return <div style={{ opacity: p, transform: `translateY(${(1 - p) * y}px)`, ...style }}>{children}</div>;
};

const Label: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = C.muted }) => (
  <div style={{ fontFamily: INTER, fontWeight: 600, fontSize: 34, letterSpacing: 6, textTransform: "uppercase", color }}>{children}</div>
);

const Stage: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "60px 50px 230px", textAlign: "center", gap: 32 }}>{children}</AbsoluteFill>
);

// ---------- scenes ----------

const Quote: React.FC<{ b: Beat }> = ({ b }) => {
  const f = useCurrentFrame();
  const q = sec(wordAt(b, "quite"));
  const t = sec(wordAt(b, "terrible"));
  const pop = (at: number) => spring({ frame: f - at, fps: FPS, config: { damping: 14, stiffness: 160 } });
  return (
    <Stage>
      <In><Label>Sam Altman · Cheeky Pint podcast</Label></In>
      <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 210, lineHeight: 0.95, color: C.light, letterSpacing: -6 }}>
        <div style={{ opacity: f >= q ? 1 : 0, transform: `scale(${0.85 + 0.15 * pop(q)})` }}>“quite</div>
        <div style={{ opacity: f >= t ? 1 : 0, transform: `scale(${0.85 + 0.15 * pop(t)})`, color: C.accent }}>terrible”</div>
      </div>
      <In at={8}><div style={{ fontFamily: INTER, fontSize: 50, color: C.muted }}>on the RAM in your PC</div></In>
    </Stage>
  );
};

const RamStick: React.FC = () => (
  <svg width={820} height={230} viewBox="0 0 820 230">
    <rect x={0} y={0} width={820} height={190} rx={10} fill="#1F5C3A" />
    {Array.from({ length: 8 }).map((_, i) => (
      <rect key={i} x={30 + i * 97} y={40} width={78} height={100} rx={4} fill="#111" />
    ))}
    <rect x={0} y={190} width={820} height={40} fill="#C9A227" />
    <rect x={392} y={190} width={18} height={40} fill={C.bg} />
  </svg>
);

const Point: React.FC<{ b: Beat }> = ({ b }) => {
  const f = useCurrentFrame();
  const idle = sec(wordAt(b, "idle"));
  const fill = interpolate(f, [4, 20], [0, 5], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <Stage>
      <In><RamStick /></In>
      <In at={4} style={{ width: 820 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontFamily: INTER, fontSize: 34, color: C.muted, marginBottom: 14 }}>
          <span>in use</span><span>his estimate: ~5%</span>
        </div>
        <div style={{ height: 34, borderRadius: 17, background: C.line, overflow: "hidden" }}>
          <div style={{ width: `${fill}%`, height: "100%", background: C.accent }} />
        </div>
      </In>
      <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 170, color: C.light, opacity: f >= idle ? 1 : 0, transform: `scale(${f >= idle ? 1 + 0.12 * Math.max(0, 1 - (f - idle) / 6) : 1})` }}>
        IDLE
      </div>
    </Stage>
  );
};

const Fan: React.FC<{ cx: number; spin: number }> = ({ cx, spin }) => (
  <g transform={`translate(${cx} 150) rotate(${spin})`}>
    <circle r={105} fill="#0B0B10" stroke="#3A3B46" strokeWidth={6} />
    {Array.from({ length: 7 }).map((_, i) => (
      <path key={i} d="M0 0 C 30 -30, 70 -40, 95 -20 L 0 0" fill="#2C2D38" transform={`rotate(${i * (360 / 7)})`} />
    ))}
    <circle r={26} fill="#3A3B46" />
  </g>
);

const Gpu: React.FC<{ b: Beat }> = ({ b }) => {
  const f = useCurrentFrame();
  // Fans spin down to a stop.
  const speed = interpolate(f, [0, 30], [24, 0], { extrapolateRight: "clamp", easing: Easing.out(Easing.quad) });
  let spin = 0;
  for (let i = 0; i < f; i++) spin += interpolate(i, [0, 30], [24, 0], { extrapolateRight: "clamp", easing: Easing.out(Easing.quad) });
  void speed;
  const z = (i: number) => {
    const p = ((f + i * 14) % 42) / 42;
    return { opacity: f > 18 ? Math.sin(p * Math.PI) : 0, transform: `translate(${p * 60}px, ${-p * 120}px)` };
  };
  return (
    <Stage>
      <div style={{ position: "relative" }}>
        <In>
          <svg width={880} height={330} viewBox="0 0 880 330">
            <rect x={0} y={20} width={880} height={260} rx={22} fill="#1A1B23" stroke="#3A3B46" strokeWidth={4} />
            <Fan cx={190} spin={spin} />
            <Fan cx={440} spin={spin * 1.1} />
            <Fan cx={690} spin={spin * 0.95} />
            <rect x={120} y={280} width={520} height={30} rx={4} fill="#C9A227" />
          </svg>
        </In>
        <div style={{ position: "absolute", right: 170, top: 10, fontFamily: TIGHT, fontWeight: 800, color: C.muted }}>
          <span style={{ position: "absolute", fontSize: 70, ...z(0) }}>z</span>
          <span style={{ position: "absolute", fontSize: 54, left: 50, ...z(1) }}>z</span>
          <span style={{ position: "absolute", fontSize: 40, left: 90, ...z(2) }}>z</span>
        </div>
      </div>
      <In at={sec(wordAt(b, "graphics")) - 4}><div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 120, color: C.light }}>your GPU, too</div></In>
    </Stage>
  );
};

const Worth: React.FC = () => {
  const f = useCurrentFrame();
  const s = spring({ frame: f, fps: FPS, config: { damping: 11, stiffness: 140 } });
  return (
    <Stage>
      <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 380, lineHeight: 1, color: C.light, transform: `scale(${0.6 + 0.4 * s})` }}>
        <span style={{ color: C.accent }}>$</span>?
      </div>
      <In at={6}><div style={{ fontFamily: INTER, fontSize: 56, color: C.muted }}>renting it out</div></In>
    </Stage>
  );
};

const Money: React.FC<{ value: number; color?: string }> = ({ value, color = C.light }) => (
  <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 280, lineHeight: 1, color, fontVariantNumeric: "tabular-nums", letterSpacing: -8 }}>${value}</div>
);

const Full: React.FC<{ b: Beat }> = ({ b }) => {
  const f = useCurrentFrame();
  const at = sec(wordAt(b, "$360")) - 14;
  return (
    <Stage>
      <In><Label>$0.50 / hr × 720 hrs</Label></In>
      <Money value={count(f, at, 22, 0, 360)} />
      <In at={at}><div style={{ fontFamily: INTER, fontSize: 46, color: C.muted }}>rented 100% of the month · before fees</div></In>
    </Stage>
  );
};

const Real: React.FC<{ b: Beat }> = ({ b }) => {
  const f = useCurrentFrame();
  const at = sec(wordAt(b, "35%")) - 4;
  const pct = interpolate(f, [at, at + 22], [100, 35], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  return (
    <Stage>
      <Money value={count(f, at, 22, 360, 126)} />
      <div style={{ width: 860 }}>
        <div style={{ height: 70, borderRadius: 14, background: C.line, overflow: "hidden" }}>
          <div style={{ width: `${pct}%`, height: "100%", background: C.accent }} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18, fontFamily: INTER, fontSize: 40, color: C.muted }}>
          <span style={{ color: C.light, fontWeight: 600 }}>{Math.round(pct)}% rented</span>
          <span>per month, before fees</span>
        </div>
      </div>
    </Stage>
  );
};

const Bolt: React.FC = () => (
  <svg width={150} height={210} viewBox="0 0 24 34"><path d="M14 0 L2 19 H11 L8 34 L22 13 H13 Z" fill={C.accent} /></svg>
);

const Power: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <Stage>
      <In><Bolt /></In>
      <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 200, lineHeight: 1, color: C.light, letterSpacing: -6 }}>
        −${count(f, 0, 20, 5, 32)}–{count(f, 0, 26, 15, 97)}
      </div>
      <In at={8}><Label>power per month</Label></In>
      <In at={14}><div style={{ fontFamily: INTER, fontSize: 40, color: C.muted }}>450 W card · flat out 24/7 · $0.10–0.30 per kWh</div></In>
    </Stage>
  );
};

const Toggle: React.FC<{ on: number }> = ({ on }) => (
  <div style={{ width: 150, height: 84, borderRadius: 42, background: on > 0.5 ? C.accent : C.line, position: "relative" }}>
    <div style={{ position: "absolute", top: 8, left: 8 + on * 66, width: 68, height: 68, borderRadius: 34, background: C.light }} />
  </div>
);

const Yours: React.FC<{ b: Beat }> = ({ b }) => {
  const f = useCurrentFrame();
  const at = sec(wordAt(b, "shared")) - 2;
  const on = interpolate(f, [at, at + 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  const row: React.CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "34px 40px", borderTop: `2px solid ${C.line}` };
  return (
    <Stage>
      <In>
        <div style={{ width: 860, background: C.panel, borderRadius: 32, border: `2px solid ${C.line}`, textAlign: "left", fontFamily: INTER, color: C.light }}>
          <div style={{ padding: "34px 40px", display: "flex", alignItems: "center", gap: 20 }}>
            <Img src={staticFile("brands/volcore/Square310x310Logo.png")} style={{ width: 64, height: 64, borderRadius: 14 }} />
            <span style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 48 }}>Volcore Host</span>
          </div>
          <div style={row}>
            <span style={{ fontSize: 46, fontWeight: 600 }}>Sharing</span>
            <Toggle on={on} />
          </div>
          <div style={{ ...row, flexDirection: "column", alignItems: "stretch", gap: 22 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 46, fontWeight: 600 }}>
              <span>GPU limit</span><span style={{ color: C.muted }}>70%</span>
            </div>
            <div style={{ height: 14, borderRadius: 7, background: C.line }}>
              <div style={{ width: "70%", height: "100%", borderRadius: 7, background: C.accent }} />
            </div>
          </div>
        </div>
      </In>
      <In at={6}><div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 96, color: C.light }}>your call</div></In>
    </Stage>
  );
};

const Cta: React.FC<{ b: Beat }> = ({ b }) => {
  const f = useCurrentFrame();
  const tap = sec(b.end - b.start) - 26;
  const press = f >= tap && f < tap + 6 ? 0.94 : 1;
  const s = spring({ frame: f, fps: FPS, config: { damping: 14, stiffness: 150 } });
  return (
    <Stage>
      <Img src={staticFile("brands/volcore/Square310x310Logo.png")} style={{ width: 230, height: 230, borderRadius: 48, transform: `scale(${0.7 + 0.3 * s})` }} />
      <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 150, color: C.light, letterSpacing: -4, lineHeight: 1 }}>Volcore</div>
      <In at={sec(wordAt(b, "alpha")) - 3}>
        <div style={{ fontFamily: INTER, fontSize: 44, color: C.light, display: "flex", gap: 20, alignItems: "center", justifyContent: "center" }}>
          <span style={{ border: `2px solid ${C.accent}`, color: C.accent, borderRadius: 40, padding: "8px 26px", fontWeight: 600 }}>alpha</span>
          <span style={{ color: C.muted }}>Windows · NVIDIA</span>
        </div>
      </In>
      <In at={sec(wordAt(b, "nvidia")) + 4}>
        <div style={{ marginTop: 20, background: C.accent, color: C.bg, fontFamily: INTER, fontWeight: 800, fontSize: 50, borderRadius: 22, padding: "30px 60px", transform: `scale(${press})` }}>
          Download for Windows
        </div>
      </In>
    </Stage>
  );
};

// Altman's real reply on X, Nov 3, 2026 (x.com/sama/status/2117795243068133756), captured from X's embed.
const Tweet: React.FC = () => {
  const f = useCurrentFrame();
  const p = spring({ frame: f, fps: FPS, config: { damping: 16, stiffness: 150 } });
  const drift = interpolate(f, [0, 120], [1, 1.05], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: "40px 40px 200px" }}>
      <Img
        src={staticFile("idle/tweet/sama-so-much-ram.png")}
        style={{ width: 960, borderRadius: 28, boxShadow: "0 30px 80px rgba(0,0,0,0.6)", opacity: p, transform: `translateY(${(1 - p) * 80}px) scale(${drift})` }}
      />
    </AbsoluteFill>
  );
};

const SCENES: Record<Name, React.FC<{ b: Beat }>> = { quote: Quote, point: Point, tweet: Tweet, gpu: Gpu, worth: Worth, full: Full, real: Real, power: Power, yours: Yours, cta: Cta };

// ---------- captions ----------

type Chunk = { text: Word[]; start: number; end: number };
const CHUNKS: Chunk[] = BEATS.flatMap((b) => {
  const out: Chunk[] = [];
  let cur: Word[] = [];
  b.words.forEach((w, i) => {
    const prev = b.words[i - 1];
    if (cur.length && (cur.length >= 3 || w.start - prev.end > 0.22)) {
      out.push({ text: cur, start: cur[0].start, end: w.start });
      cur = [];
    }
    cur.push(w);
  });
  if (cur.length) out.push({ text: cur, start: cur[0].start, end: Math.min(b.end, cur[cur.length - 1].end + 0.35) });
  return out;
});

const Captions: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const c = CHUNKS.find((x) => t >= x.start && t < x.end);
  if (!c) return null;
  return (
    <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "center", paddingTop: CARD.h - 210 }}>
      <div style={{ fontFamily: INTER, fontWeight: 800, fontSize: 66, color: "white", textAlign: "center", maxWidth: 900, lineHeight: 1.15, WebkitTextStroke: "10px black", paintOrder: "stroke fill" }}>
        {c.text.map((w, i) => (
          <span key={i} style={{ opacity: t >= w.start - 0.03 ? 1 : 0 }}>
            {w.text}{i < c.text.length - 1 ? " " : ""}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// ---------- composition ----------

// News-post layout, as used by the top Shorts on this story: black frame, account row and
// headline on top, the media as a rounded card, captions on the card.
const CARD = { x: 40, y: 500, w: 1000, h: 1060 };

// Inside the card: drifting warm and cool glows over a faint grid.
const CardBackdrop: React.FC = () => {
  const f = useCurrentFrame();
  const a = 30 + Math.sin(f / 70) * 18;
  const b = 70 + Math.cos(f / 85) * 18;
  return (
    <AbsoluteFill
      style={{
        background: [
          `radial-gradient(620px 520px at ${a}% 22%, rgba(232,93,58,0.32), transparent 70%)`,
          `radial-gradient(640px 560px at ${b}% 82%, rgba(70,90,255,0.22), transparent 70%)`,
          "linear-gradient(rgba(255,255,255,0.045) 2px, transparent 2px) 0 0 / 100% 64px",
          "linear-gradient(90deg, rgba(255,255,255,0.045) 2px, transparent 2px) 0 0 / 64px 100%",
          "#101117",
        ].join(", "),
      }}
    />
  );
};

const Header: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const i = Math.max(0, BEATS.findIndex((b, k) => t < (BEATS[k + 1]?.start ?? Infinity) - 0.1));
  const text = HEADLINE[BEATS[i].name];
  const changedAt = BEATS.findIndex((b) => HEADLINE[b.name] === text);
  const since = f - (changedAt === 0 ? 0 : sec(BEATS[changedAt].start) - 3);
  const p = rise(since, 0, 10);
  return (
    <AbsoluteFill style={{ padding: "150px 60px 0", fontFamily: INTER }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        <Img src={staticFile("brands/volcore/Square310x310Logo.png")} style={{ width: 72, height: 72, borderRadius: 36 }} />
        <div style={{ fontSize: 38, fontWeight: 800, color: "white" }}>Volcore</div>
        <div style={{ fontSize: 34, color: C.muted }}>· GPU news</div>
      </div>
      <div style={{ marginTop: 30, fontSize: 64, fontWeight: 800, lineHeight: 1.12, color: "white", opacity: p, transform: `translateY(${(1 - p) * 20}px)` }}>{text}</div>
    </AbsoluteFill>
  );
};

const Fx: React.FC<{ at: number; src: string; volume?: number }> = ({ at, src, volume = 0.5 }) => (
  <Sequence from={Math.max(0, at)} durationInFrames={60} layout="none">
    <Audio src={staticFile(`idle/sfx/${src}.wav`)} volume={volume} />
  </Sequence>
);

export const IdleHardware: React.FC = () => {
  const { durationInFrames } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Header />
      <div style={{ position: "absolute", left: CARD.x, top: CARD.y, width: CARD.w, height: CARD.h, borderRadius: 36, overflow: "hidden", border: "2px solid #22232c" }}>
        <CardBackdrop />
        {BEATS.map((b, i) => {
        const from = i === 0 ? 0 : sec(b.start) - 3;
        const to = i === BEATS.length - 1 ? durationInFrames : sec(BEATS[i + 1].start) - 3;
        const Scene = SCENES[b.name];
        const offset = sec(b.start) - from; // keep scene frames aligned to the line start
        return (
          <Sequence key={b.name} from={from} durationInFrames={to - from}>
            <Sequence from={-offset} layout="none">
              <Scene b={b} />
            </Sequence>
          </Sequence>
        );
        })}
        <Captions />
      </div>
      <Audio src={staticFile("idle/sfx/roomtone.wav")} volume={1} />
      {BEATS.map((b) => (
        <Sequence key={`vo-${b.name}`} from={sec(b.start)} layout="none">
          <Audio src={staticFile(`idle/vo/${b.name}.wav`)} />
        </Sequence>
      ))}
      {BEATS.slice(1).map((b) => (
        <Fx key={`w-${b.name}`} at={sec(b.start) - 5} src="whoosh" volume={0.18} />
      ))}
      <Fx at={sec(B("quote").start + wordAt(B("quote"), "terrible"))} src="thud" volume={0.5} />
      <Fx at={sec(B("point").start + wordAt(B("point"), "idle"))} src="pop" volume={0.4} />
      <Fx at={sec(B("tweet").start + wordAt(B("tweet"), "this"))} src="pop" volume={0.45} />
      <Fx at={sec(B("full").start + wordAt(B("full"), "$360")) - 14} src="tick" volume={0.4} />
      <Fx at={sec(B("real").start + wordAt(B("real"), "35%")) - 4} src="tick" volume={0.4} />
      <Fx at={sec(B("yours").start + wordAt(B("yours"), "shared")) - 2} src="tap" volume={0.6} />
      <Fx at={sec(B("cta").start) + 2} src="chime" volume={0.35} />
      <Fx at={sec(B("cta").end) - 26} src="tap" volume={0.6} />
    </AbsoluteFill>
  );
};
