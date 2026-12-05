// Part 2 (volunteer AI) and the wrap-up for the Volcore explainer. See scenesA.tsx for how cues work.
import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, random, staticFile, useCurrentFrame } from "remotion";
import {
  Appear, Badge, C, Chip, clamp, clamp01, Counter, Emoji, GpuCard, Icon, inOut, INTER, Label, lerp, Logo, MemeBadge, MONO, Panel, pop,
  prog, ScreenFlash, Shot, spinAt, TIGHT, Title, useCue, useScene, Win, abs,
} from "./kit";

export const November: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const cell = 100;
  // 1 November 2026 is a Sunday.
  const ring = prog(f, cue(1, 4), 18);
  return (
    <AbsoluteFill>
      <Appear at={cue(0)} style={abs(190, 74)}>
        <Panel style={{ padding: 34 }}>
          <Title size={52} style={{ marginBottom: 18 }}>November 2026</Title>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(7, ${cell}px)`, gap: 6 }}>
            {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
              <Label key={i} size={22} style={{ textAlign: "center" }}>{d}</Label>
            ))}
            {Array.from({ length: 30 }).map((_, i) => {
              const day = i + 1;
              const hot = day === 22;
              return (
                <div key={day} style={{ height: 74, borderRadius: 14, background: hot ? `rgba(255,122,77,${0.25 * ring})` : C.panel2, border: `2px solid ${hot && ring > 0 ? C.hot : "transparent"}`, display: "grid", placeItems: "center", opacity: prog(f, cue(0, 4 + i * 0.6), 8) }}>
                  <Label size={28} color={hot && ring > 0 ? C.text : C.muted} weight={700}>{day}</Label>
                </div>
              );
            })}
          </div>
        </Panel>
      </Appear>
      <Appear at={cue(1, 4)} dx={60} dy={0} style={abs(1080, 120)}>
        <Panel glow={C.hot} style={{ width: 650, padding: 30, boxSizing: "border-box" }}>
          <Chip color={C.hot} size={23}>Nov 22</Chip>
          <Title size={44} style={{ marginTop: 14 }}>P vs NP Agent Swarm</Title>
          <Label size={25} style={{ marginTop: 6 }}>thousands of volunteer AI sessions</Label>
        </Panel>
      </Appear>
      <Appear at={cue(1, 18)} dx={60} dy={0} style={abs(1080, 354)}>
        <Panel glow={C.purple} style={{ width: 650, padding: 30, boxSizing: "border-box" }}>
          <Chip color={C.purple} size={23}>same month</Chip>
          <Title size={44} style={{ marginTop: 14 }}>GTA 6 on PC</Title>
          <Label size={25} style={{ marginTop: 6 }}>fans racing to a native port</Label>
        </Panel>
      </Appear>
      <Appear at={cue(2)} scale={0.85} dy={20} style={abs(1080, 606)}>
        <MemeBadge emoji="lightbulb" text="Wait… what if anyone could plug in?" sub="agents + gaming GPUs aimed straight at big problems" color={C.hot} rot={-1.5} emojiSize={60} />
      </Appear>
    </AbsoluteFill>
  );
};

const SOL = Array.from({ length: 81 }, (_, k) => {
  const r = Math.floor(k / 9);
  const c = k % 9;
  return ((r * 3 + Math.floor(r / 3) + c) % 9) + 1;
});
const GIVEN = new Set(Array.from({ length: 81 }, (_, k) => k).filter((k) => random(`given${k}`) < 0.3));

const Grid: React.FC<{ mode: "check" | "solve"; at: number }> = ({ mode, at }) => {
  const f = useCurrentFrame();
  const sz = 44;
  const scan = (f - at) / 4; // rows checked so far
  const cursor = Math.floor((f - at) / 3) % 81;
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(9, ${sz}px)`, border: `3px solid ${C.line2}`, borderRadius: 10, overflow: "hidden" }}>
      {SOL.map((v, k) => {
        const r = Math.floor(k / 9);
        const c = k % 9;
        const checked = mode === "check" && r < scan;
        const isCur = mode === "solve" && k === cursor && !GIVEN.has(k) && f > at;
        const show = mode === "check" || GIVEN.has(k);
        const val = isCur ? (Math.floor(f / 2) % 9) + 1 : v;
        return (
          <div key={k} style={{ width: sz, height: sz, boxSizing: "border-box", borderRight: c % 3 === 2 && c < 8 ? `3px solid ${C.line2}` : `1px solid ${C.line}`, borderBottom: r % 3 === 2 && r < 8 ? `3px solid ${C.line2}` : `1px solid ${C.line}`, display: "grid", placeItems: "center", background: checked ? `${C.green}22` : isCur ? `${C.yellow}33` : "transparent", fontFamily: INTER, fontWeight: 700, fontSize: 24, color: isCur ? C.yellow : GIVEN.has(k) || mode === "check" ? C.text : C.dim }}>
            {show || isCur ? val : ""}
          </div>
        );
      })}
    </div>
  );
};

export const Sudoku: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const done = f > cue(1) + 9 * 4 + 4;
  return (
    <AbsoluteFill>
      <Appear at={cue(0)} style={abs(0, 50, { width: 1920, textAlign: "center" })}>
        <Title size={84}>P <span style={{ color: C.hot }}>vs</span> NP</Title>
      </Appear>
      <Appear at={cue(1)} style={abs(200, 190)}>
        <Grid mode="check" at={cue(1, 6)} />
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 20 }}>
          {done ? <Icon name="check" size={40} color={C.green} stroke={3} /> : <Icon name="clock" size={40} color={C.muted} />}
          <Label size={30} color={done ? C.green : C.muted} weight={800}>{done ? "checked in seconds" : "checking…"}</Label>
        </div>
      </Appear>
      <Appear at={cue(1, 20)} style={abs(1324, 190)}>
        <Grid mode="solve" at={cue(1, 26)} />
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 20 }}>
          <Icon name="clock" size={40} color={C.yellow} />
          <Label size={30} color={C.yellow} weight={800}>solving… could take ages</Label>
        </div>
      </Appear>
      <Appear at={cue(2)} style={abs(660, 230, { width: 600, textAlign: "center" })}>
        <Title size={50} color={C.green}>easy to check</Title>
        <Title size={90} color={C.hot} style={{ margin: "6px 0" }}>⇓ ?</Title>
        <Title size={50} color={C.yellow}>easy to find</Title>
      </Appear>
      <Appear at={cue(3)} style={abs(660, 560, { width: 600, display: "flex", flexDirection: "column", alignItems: "center", gap: 16 })}>
        <Chip color={C.text} size={30} style={{ background: "rgba(12,13,18,0.92)" }}><Icon name="clock" size={32} />open 50+ years</Chip>
        <Chip color={C.yellow} size={30} style={{ background: "rgba(12,13,18,0.92)" }}><Icon name="dollar" size={32} color={C.yellow} />$1,000,000 prize</Chip>
      </Appear>
    </AbsoluteFill>
  );
};

export const Fleet: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const cx = 790;
  const cy = 430;
  const count = Math.floor(interpolate(f, [cue(0), cue(2, 30)], [6, 90], clamp));
  const chip = prog(f, cue(1, 8), 30, inOut);
  const lean = f >= cue(3);
  const proofs = [
    ["lemma 1384 checked", true],
    ["lemma 1385 checked", true],
    ["claim 211 refuted", false],
    ["lemma 1386 checked", true],
  ] as const;
  return (
    <AbsoluteFill>
      <svg width={1920} height={1080} style={{ position: "absolute" }}>
        {[120, 195, 270].map((r, k) => (
          <ellipse key={r} cx={cx} cy={cy} rx={r} ry={r * 0.78} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={2} strokeDasharray={k === 1 ? "6 10" : undefined} />
        ))}
        {Array.from({ length: count }).map((_, i) => {
          const ring = [120, 195, 270][i % 3];
          const a = random(`fa${i}`) * Math.PI * 2 + (f / (60 + (i % 3) * 30)) * (i % 2 ? 1 : -1);
          const born = prog(f, cue(0) + i * 1.6, 12);
          return <circle key={i} cx={cx + Math.cos(a) * ring} cy={cy + Math.sin(a) * ring * 0.78} r={7 * born} fill={i % 7 === 0 ? C.green : C.hot} opacity={0.85} />;
        })}
      </svg>
      <Appear at={0} scale={0.8} style={abs(cx - 95, cy - 95)}>
        <div style={{ width: 190, height: 190, borderRadius: 95, background: `radial-gradient(circle, ${C.hot}55, ${C.panel} 70%)`, border: `3px solid ${C.hot}`, display: "grid", placeItems: "center", fontFamily: MONO, fontWeight: 700, fontSize: 38, color: C.text }}>P=NP?</div>
      </Appear>
      <Appear at={cue(0)} style={abs(80, 80)}>
        <Chip color={C.hot} size={28}>pequalnp.com · opened Nov 22</Chip>
      </Appear>
      <Appear at={cue(0, 12)} scale={0.95} style={abs(80, 178)}>
        <Win title="pequalnp.com" w={416} h={314} glow={C.hot}>
          <Shot src={staticFile("explainer/refs/pequalnp.png")} w={416} h={260} fit="contain" bg="#F4F3EE" zoomFrom={1} zoomTo={1.03} pos="50% 0%" />
        </Win>
      </Appear>
      {f > cue(1) && chip < 1 ? (
        <div style={abs(lerp(120, cx - 200, chip), lerp(800, cy + 120, chip) - Math.sin(chip * Math.PI) * 80, { opacity: 1 - prog(f, cue(1, 34), 6) })}>
          <Chip color={C.text} solid size={24}><Icon name="doc" size={26} color={C.bg} />one pasted instruction</Chip>
        </div>
      ) : null}
      <Appear at={cue(2)} style={abs(1140, 140)}>
        <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 150, color: C.text, lineHeight: 1 }}>
          <Counter to={7500} at={cue(2, 4)} len={40} />+
        </div>
        <Label size={34}>agent sessions in the first 32 hours</Label>
      </Appear>
      <Appear at={cue(3)} style={abs(1140, 430)}>
        <Panel glow={C.green} style={{ width: 620, padding: 30, boxSizing: "border-box" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 18 }}>
            <Badge name="shield" color={C.green} size={60} />
            <Title size={40}>Lean decides</Title>
          </div>
          {proofs.map(([t, ok], i) => (
            <div key={t} style={{ display: "flex", alignItems: "center", gap: 14, padding: "8px 0", opacity: lean ? prog(f, cue(3, 10 + i * 9), 8) : 0 }}>
              <Icon name={ok ? "check" : "x"} size={30} color={ok ? C.green : C.red} stroke={3} />
              <span style={{ fontFamily: MONO, fontSize: 26, color: ok ? C.text : C.red }}>{t}</span>
            </div>
          ))}
        </Panel>
      </Appear>
    </AbsoluteFill>
  );
};

export const MergeStorm: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const cols = 36;
  const rows = 12;
  const n = cols * rows; // close to 500 at a glance; the counter carries the real figure
  const ai = (i: number) => random(`ai${i}`) < 0.72;
  return (
    <AbsoluteFill>
      <Appear at={cue(0)} style={abs(150, 86)}>
        <Title size={84}>GTA <span style={{ color: C.purple }}>6</span></Title>
      </Appear>
      <div style={abs(460, 84, { display: "flex", alignItems: "center", gap: 22 })}>
        <Appear at={cue(1)}>
          <Panel style={{ padding: "20px 26px", display: "flex", alignItems: "center", gap: 16 }}>
            <Icon name="server" size={44} color={C.muted} />
            <div>
              <Label size={26} color={C.text} weight={800}>console build</Label>
              <Label size={20}>leaked</Label>
            </div>
          </Panel>
        </Appear>
        <Appear at={cue(1, 10)} dx={-20} dy={0}>
          <Icon name="arrow" size={50} color={C.purple} stroke={2.5} />
        </Appear>
        <Appear at={cue(1, 16)}>
          <Panel glow={C.purple} style={{ padding: "20px 26px", display: "flex", alignItems: "center", gap: 16 }}>
            <Icon name="monitor" size={44} color={C.purple} />
            <div>
              <Label size={26} color={C.text} weight={800}>native PC port</Label>
              <Label size={20}>rebuilt for Windows</Label>
            </div>
          </Panel>
        </Appear>
      </div>
      <div style={abs(180, 330, { display: "grid", gridTemplateColumns: `repeat(${cols}, 24px)`, gap: 7 })}>
        {Array.from({ length: n }).map((_, i) => {
          const s = prog(f, cue(2) + (i / n) * 40, 6);
          const lit = f > cue(3) + (i / n) * 30 && ai(i);
          return <div key={i} style={{ width: 24, height: 24, borderRadius: 12, background: lit ? C.purple : "#3A3C48", transform: `scale(${s})`, boxShadow: lit ? `0 0 10px ${C.purple}` : undefined }} />;
        })}
      </div>
      <Appear at={cue(1, 20)} scale={0.95} style={abs(1480, 74)}>
        <Panel glow={C.purple} style={{ width: 320, padding: 14, borderRadius: 20 }}>
          <Shot src={staticFile("explainer/refs/portwatch_wide.png")} w={292} h={172} zoomFrom={1} zoomTo={1.04} pos="0% 50%" style={{ borderRadius: 12 }} />
          <Label size={19} color={C.purple} weight={800} style={{ marginTop: 8 }}>PortWatch VI tracker</Label>
        </Panel>
      </Appear>
      <Appear at={cue(2, 10)} style={abs(1500, 360)}>
        <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 130, color: C.text, lineHeight: 1 }}>~<Counter to={500} at={cue(2, 10)} len={36} /></div>
        <Label size={30} style={{ width: 300 }}>people sent code in one weekend</Label>
      </Appear>
      <Appear at={cue(3, 8)} style={abs(1500, 600)}>
        <Chip color={C.purple} size={26}><Icon name="bot" size={30} color={C.purple} />most: AI helped</Chip>
      </Appear>
    </AbsoluteFill>
  );
};

export const Insight: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const order = prog(f, cue(2, 2), 34, inOut);
  const n = 260;
  const cols = 26;
  return (
    <AbsoluteFill>
      <svg width={1920} height={1080} style={{ position: "absolute" }}>
        {Array.from({ length: n }).map((_, i) => {
          const bx = random(`ix${i}`) * 1920;
          const by = random(`iy${i}`) * 820;
          const x0 = bx + Math.sin(f / (14 + random(`ia${i}`) * 20) + i) * 60;
          const y0 = by + Math.cos(f / (16 + random(`ib${i}`) * 20) + i * 2) * 50;
          const gx = 330 + (i % cols) * 50;
          const gy = 430 + Math.floor(i / cols) * 36;
          const born = prog(f, cue(1) * (i / n) * 0.6, 10);
          const x = lerp(x0, gx, order);
          const y = lerp(y0, gy, order);
          const col = order > 0.5 ? (i % 9 === 0 ? C.green : C.hot) : i % 2 ? C.purple : C.hot;
          return <circle key={i} cx={x} cy={y} r={6} fill={col} opacity={(0.35 + 0.5 * order) * (i < 70 || f > cue(1) ? 1 : born)} />;
        })}
        {order > 0.9
          ? Array.from({ length: 10 }).map((_, r) => <line key={r} x1={330} y1={430 + r * 36} x2={330 + (cols - 1) * 50 * prog(f, cue(2, 30) + r * 2, 14)} y2={430 + r * 36} stroke={C.hot} strokeWidth={2} opacity={0.25} />)
          : null}
      </svg>
      <div style={abs(0, 170, { width: 1920, textAlign: "center", opacity: prog(f, cue(2, 4), 12), transform: `scale(${lerp(1.15, 1, prog(f, cue(2, 4), 18))})` })}>
        <Title size={150}>Coordination.</Title>
      </div>
    </AbsoluteFill>
  );
};

export const Clash: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const merges = Math.floor(interpolate(f, [cue(0, 6), cue(0, 66)], [0, 444], clamp));
  const mergeLines = Math.min(40, Math.floor(merges / 11));
  const joined = prog(f, cue(1, 16), 18, inOut);
  const broken = f > cue(1, 36);
  return (
    <AbsoluteFill>
      <svg width={1920} height={400} style={{ position: "absolute", top: 120 }}>
        <line x1={140} y1={200} x2={1780} y2={200} stroke={C.text} strokeWidth={6} />
        {Array.from({ length: mergeLines }).map((_, i) => {
          const x = 180 + i * 40;
          const up = i % 2 ? -1 : 1;
          const h = 60 + random(`mh${i}`) * 90;
          return <path key={i} d={`M${x - 30} ${200 + up * h} C ${x - 10} ${200 + up * h}, ${x} ${200 + up * 30}, ${x + 10} 200`} fill="none" stroke={i % 3 ? C.purple : C.hot} strokeWidth={3} opacity={0.8} />;
        })}
      </svg>
      <Appear at={cue(0)} style={abs(140, 56)}>
        <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
          <Title size={64}><span style={{ fontVariantNumeric: "tabular-nums" }}>{merges}</span> merges</Title>
          <Label size={34}>in 8 minutes · round 42</Label>
          <Emoji name="mindblown" size={56} />
        </div>
      </Appear>
      <Appear at={cue(0, 6)} style={abs(1360, 64)}>
        <Chip color={C.red} size={24}><Emoji name="crash" size={28} />WALL 1 OF 3 · MERGE CHAOS</Chip>
      </Appear>
      <div style={abs(140, 500)}>
        {["A", "B"].map((n, i) => (
          <Appear key={n} at={cue(1, i * 6)} style={abs(i * lerp(330, 26, joined), i * lerp(0, 26, joined))}>
            <Panel glow={broken ? C.red : C.green} style={{ width: 300, padding: 24, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 14 }}>
              <Icon name="git" size={40} color={C.muted} />
              <div>
                <Label size={26} color={C.text} weight={800}>change {n}</Label>
                <Label size={22} color={C.green} weight={700}>✓ passes alone</Label>
              </div>
            </Panel>
          </Appear>
        ))}
        {broken ? (
          <div style={abs(40, 150, { transform: `scale(${pop(f, cue(1, 36))})` })}>
            <Chip color={C.red} solid size={30}><Icon name="x" size={30} color={C.bg} stroke={3} />broken together</Chip>
          </div>
        ) : null}
      </div>
      <Appear at={cue(2)} style={abs(860, 470)}>
        <Win title="tests/header.test.ts" w={900} h={300}>
          <div style={{ padding: 28, fontFamily: MONO, fontSize: 27, lineHeight: 1.6, color: C.text }}>
            <div><span style={{ color: C.purple }}>test</span>(<span style={{ color: C.yellow }}>"parses the header"</span>, () =&gt; {"{"}</div>
            <div style={{ paddingLeft: 40 }}><span style={{ color: C.purple }}>expect</span>(true).toBe(true)</div>
            <div>{"}"})</div>
            <div style={{ color: C.green, marginTop: 6 }}>✓ passed  <span style={{ color: C.red }}>· never calls the code it claims to test</span></div>
          </div>
        </Win>
        <Appear at={cue(2, 24)} style={{ marginTop: 22, display: "flex", gap: 16 }}>
          <Chip color={C.yellow} size={26}>350+ test sets from one account</Chip>
          <Chip color={C.red} size={26}><Icon name="trash" size={28} color={C.red} />150+ thrown out</Chip>
        </Appear>
      </Appear>
    </AbsoluteFill>
  );
};

export const Queue: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  return (
    <AbsoluteFill>
      <Appear at={cue(0)} style={abs(170, 90)}>
        <Label size={30} color={C.text} weight={800}>open steps</Label>
      </Appear>
      <Appear at={cue(0, 6)} style={abs(1355, 42)}>
        <Chip color={C.yellow} size={24}><Emoji name="melting" size={28} />WALL 2 OF 3 · TRAFFIC JAM</Chip>
      </Appear>
      <div style={abs(170, 150, { display: "grid", gridTemplateColumns: "repeat(6, 128px)", gap: 14 })}>
        {Array.from({ length: 24 }).map((_, i) => {
          const taken = f > cue(0, 10) + i * 2.2;
          return (
            <div key={i} style={{ height: 110, borderRadius: 16, border: `2px solid ${taken ? `${C.hot}88` : C.line2}`, background: taken ? `${C.hot}1C` : C.panel, display: "grid", placeItems: "center", opacity: prog(f, cue(0, i * 0.8), 8) }}>
              {taken ? <div style={{ transform: `scale(${pop(f, cue(0, 10) + i * 2.2, 10)})` }}><Icon name="bot" size={50} color={C.hot} /></div> : <Label size={22}>open</Label>}
            </div>
          );
        })}
      </div>
      <Appear at={cue(0, 70)} style={abs(170, 676, { display: "flex", alignItems: "center", gap: 16 })}>
        <Chip color={C.hot} solid size={28}>every open step: taken</Chip>
        <Emoji name="melting" size={52} />
      </Appear>
      <div style={abs(1180, 110)}>
        <Appear at={cue(1)}>
          <Label size={30} color={C.text} weight={800} style={{ marginBottom: 22 }}>waiting volunteers</Label>
        </Appear>
        {Array.from({ length: 5 }).map((_, i) => {
          const per = 70;
          const t = ((f - cue(1) + i * 17) % per) / per;
          const secs = Math.round((1 - t) * 180);
          return (
            <Appear key={i} at={cue(1, 4 + i * 6)} dx={40} dy={0} style={{ marginBottom: 16 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 20, padding: "14px 22px", borderRadius: 16, background: C.panel, border: `2px solid ${C.line}`, width: 540 }}>
                <Icon name="bot" size={44} color={C.muted} />
                <svg width={46} height={46}>
                  <circle cx={23} cy={23} r={19} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={5} />
                  <circle cx={23} cy={23} r={19} fill="none" stroke={C.yellow} strokeWidth={5} strokeDasharray={`${(1 - t) * 119} 119`} transform="rotate(-90 23 23)" />
                </svg>
                <Label size={26} weight={700}>rechecking in {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</Label>
              </div>
            </Appear>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

export const Paywall: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const budget = 1 - 0.85 * prog(f, cue(0, 10), 70, (t) => t);
  return (
    <AbsoluteFill>
      <Appear at={cue(0, 4)} style={abs(1335, 52)}>
        <Chip color={C.purple} size={24}><Emoji name="moneywings" size={28} />WALL 3 OF 3 · TOKEN PAYWALL</Chip>
      </Appear>
      <Appear at={cue(0)} scale={0.92} style={abs(230, 150)}>
        <Panel style={{ width: 660, padding: 44, boxSizing: "border-box" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <Badge name="bot" color={C.hot} size={84} />
            <div>
              <Title size={44}>Your coding agent</Title>
              <Label size={26}>paid by you, per month or per token</Label>
            </div>
          </div>
          <Label size={26} color={C.text} weight={700} style={{ marginTop: 44 }}>AI budget left</Label>
          <div style={{ height: 30, borderRadius: 15, background: "rgba(255,255,255,0.07)", marginTop: 12, overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${budget * 100}%`, background: budget < 0.3 ? C.red : C.yellow }} />
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
            <Label size={40} color={budget < 0.3 ? C.red : C.text} weight={800}>{Math.round(budget * 100)}%</Label>
            <Emoji name="moneywings" size={56} />
          </div>
        </Panel>
      </Appear>
      <Appear at={cue(1)} scale={0.92} style={abs(1040, 150)}>
        <Panel style={{ width: 660, height: 480, padding: 44, boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ opacity: 0.45, filter: "grayscale(1)" }}>
            <GpuCard spin={0} blur={0} life={0} width={520} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <Badge name="x" color={C.red} size={64} />
            <Title size={44} color={C.muted}>nowhere to plug it in</Title>
          </div>
        </Panel>
      </Appear>
    </AbsoluteFill>
  );
};

// Unified visual diagram tying all 3 volunteer AI bottlenecks together before bridging to Folding@home & Volcore!
export const ProblemMap: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const pulse = 0.5 + 0.5 * Math.sin(f / 7);
  const w1 = prog(f, cue(1, 2), 14);
  const w2 = prog(f, cue(1, 22), 14);
  const w3 = prog(f, cue(1, 42), 14);
  const cards = [
    {
      x: 110,
      num: "WALL 01",
      title: "Merge Chaos",
      emoji: "crash",
      color: C.red,
      at: cue(0, 6),
      lit: w1,
      bullets: ["444 merges colliding in 8 min", "350+ fake test sets sneaking in"],
      tag: "agents break each other",
    },
    {
      x: 700,
      num: "WALL 02",
      title: "Empty Queues",
      emoji: "melting",
      color: C.yellow,
      at: cue(0, 16),
      lit: w2,
      bullets: ["Every open step instantly grabbed", "Volunteers stuck refreshing in loops"],
      tag: "traffic jam with no work",
    },
    {
      x: 1290,
      num: "WALL 03",
      title: "Token Paywall",
      emoji: "moneywings",
      color: C.purple,
      at: cue(0, 26),
      lit: w3,
      bullets: ["Burns your own paid AI credits", "Gaming GPUs left unplugged on the bench"],
      tag: "expensive & locks out GPUs",
    },
  ] as const;

  const cablePts = [
    { x0: 370, x1: 800, col: C.red, p: w1 },
    { x0: 960, x1: 960, col: C.yellow, p: w2 },
    { x0: 1550, x1: 1120, col: C.purple, p: w3 },
  ];

  return (
    <AbsoluteFill>
      {/* Top title */}
      <Appear at={cue(0)} dy={20} style={abs(0, 48, { width: 1920, display: "flex", justifyContent: "center", alignItems: "center", gap: 22 })}>
        <Title size={62}>Why Volunteer AI <span style={{ color: C.red }}>Gets Stuck</span></Title>
        <Chip color={C.red} solid size={24}>3 WALLS AT ONCE</Chip>
      </Appear>

      {/* Bottleneck cables flowing from the 3 wall cards into the stalled center swarm hub */}
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        {cablePts.map(({ x0, x1, col, p }, i) => {
          const d = `M ${x0} 510 C ${x0} 585, ${x1} 555, ${x1} 628`;
          return (
            <g key={i} opacity={0.28 + 0.72 * p}>
              <path d={d} fill="none" stroke={col} strokeWidth={5} strokeDasharray="12 10" strokeDashoffset={-f * 1.8} />
              <circle cx={(x0 + x1) / 2} cy={566} r={19} fill={C.bg} stroke={col} strokeWidth={3.5} />
              <path d={`M ${(x0 + x1) / 2 - 7} 559 L ${(x0 + x1) / 2 + 7} 573 M ${(x0 + x1) / 2 + 7} 559 L ${(x0 + x1) / 2 - 7} 573`} stroke={col} strokeWidth={3.2} strokeLinecap="round" />
            </g>
          );
        })}
      </svg>

      {/* Three unified wall cards side-by-side */}
      {cards.map((c) => (
        <Appear key={c.num} at={c.at} scale={0.92} dy={24} style={abs(c.x, 152)}>
          <Panel
            glow={c.lit > 0.2 ? c.color : undefined}
            style={{
              width: 520,
              height: 360,
              padding: "28px 30px",
              boxSizing: "border-box",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              transform: `scale(${1 + c.lit * 0.025})`,
            }}
          >
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <Chip color={c.color} solid={c.lit > 0.5} size={21}>{c.num}</Chip>
                <Emoji name={c.emoji} size={58} />
              </div>
              <Title size={42} style={{ marginTop: 14 }}>{c.title}</Title>
              <div style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 11 }}>
                {c.bullets.map((b) => (
                  <div key={b} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <Icon name="x" size={22} color={c.color} stroke={3} />
                    <Label size={22} color={C.text} weight={600}>{b}</Label>
                  </div>
                ))}
              </div>
            </div>
            <div style={{ paddingTop: 14, borderTop: `1px solid ${C.line}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <Label size={20} color={c.color} weight={800}>{c.tag}</Label>
              {c.num === "WALL 03" ? <Emoji name="plug" size={30} /> : null}
            </div>
          </Panel>
        </Appear>
      ))}

      {/* Bottom central stalled hub showing the net result */}
      <Appear at={cue(0, 30)} scale={0.92} dy={20} style={abs(550, 624)}>
        <Panel
          glow={C.red}
          style={{
            width: 820,
            padding: "22px 34px",
            boxSizing: "border-box",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            background: `linear-gradient(180deg, rgba(34,14,18,0.95), rgba(16,10,14,0.96))`,
            boxShadow: `0 20px 60px rgba(0,0,0,0.6), 0 0 ${32 + 24 * pulse}px ${C.red}55`,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <Badge name="warn" color={C.red} size={64} />
            <div>
              <Title size={36}>Volunteer AI Swarm · <span style={{ color: C.red }}>Stalled</span></Title>
              <Label size={22} style={{ marginTop: 4 }}>Tons of people want to help — the pipes just aren't built for it</Label>
            </div>
          </div>
          <Emoji name="weary" size={54} />
        </Panel>
      </Appear>
    </AbsoluteFill>
  );
};

export const Folding: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const hist = [["SETI@home", "1999"], ["Folding@home", "2000"], ["BOINC", "2002"]];
  const bar = (y: number, w: number, color: string, name: string, val: string, at: number) => (
    <div style={abs(300, y)}>
      <Label size={28} color={C.text} weight={800}>{name}</Label>
      <div style={{ display: "flex", alignItems: "center", gap: 20, marginTop: 10 }}>
        <div style={{ height: 64, width: w * prog(f, at, 34, Easing.out(Easing.cubic)), borderRadius: 14, background: `linear-gradient(90deg, ${color}88, ${color})` }} />
        <Label size={34} color={color} weight={800} style={{ opacity: prog(f, at + 20, 10) }}>{val}</Label>
      </div>
    </div>
  );
  return (
    <AbsoluteFill>
      <div style={abs(300, 90, { display: "flex", gap: 20 })}>
        {hist.map(([n, y], i) => (
          <Appear key={n} at={cue(0, i * 6)} dy={20}>
            <Chip color={C.muted} size={26}>{n} · {y}</Chip>
          </Appear>
        ))}
      </div>
      {f >= cue(1) ? (
        <>
          {bar(250, 1150, C.green, "Folding@home volunteers, April 2020", "2.4 exaflops", cue(1, 4))}
          {bar(420, 790, C.blue, "The top 500 supercomputers, combined", "", cue(1, 14))}
        </>
      ) : null}
      <Appear at={cue(2)} style={abs(300, 620, { display: "flex", gap: 22 })}>
        <Chip color={C.yellow} size={28}><Icon name="lock" size={30} color={C.yellow} />projects picked for you</Chip>
        <Chip color={C.red} size={28}><Icon name="x" size={30} color={C.red} />no AI agents</Chip>
      </Appear>
    </AbsoluteFill>
  );
};

export const SecondHalf: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const split = prog(f, cue(1, 8), 26, inOut);
  const pieces = 12;
  return (
    <AbsoluteFill>
      <Appear at={cue(0)} style={abs(300, 70, { display: "flex", gap: 40 })}>
        <Panel style={{ width: 560, padding: 30, boxSizing: "border-box", opacity: 0.5 }}>
          <Label size={24} color={C.hot} weight={800}>01</Label>
          <Title size={44}>Marketplace</Title>
        </Panel>
        <Panel glow={C.purple} style={{ width: 560, padding: 30, boxSizing: "border-box", transform: `scale(${pop(f, cue(0, 10))})` }}>
          <Label size={24} color={C.purple} weight={800}>02 · new</Label>
          <Title size={44}>Volunteer AI</Title>
        </Panel>
      </Appear>
      <Appear at={cue(0, 24)} style={abs(1530, 110)}>
        <Chip color={C.muted} size={22}>first swarm commit: Nov 23</Chip>
      </Appear>
      {Array.from({ length: pieces }).map((_, i) => {
        const col = i % 4;
        const row = Math.floor(i / 4);
        const x = lerp(560 + col * 200, 330 + col * 330, split);
        const y = lerp(330 + row * 130, 310 + row * 160, split);
        const helper = i % 3 === 2 ? "cpu" : "bot";
        const color = helper === "cpu" ? C.blue : C.purple;
        const joined = f > cue(1, 40) + i * 3;
        return (
          <div key={i} style={abs(x, y, { opacity: prog(f, cue(1), 12) })}>
            <div style={{ width: split > 0.5 ? 270 : 200, height: split > 0.5 ? 130 : 130, borderRadius: split > 0.5 ? 18 : 4, background: split > 0.5 ? C.panel2 : `${C.hot}44`, border: `2px solid ${joined ? color : split > 0.5 ? C.line2 : C.hot}`, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 22px", boxSizing: "border-box" }}>
              <Label size={22} color={C.text} weight={700} style={{ opacity: split }}>piece {i + 1}</Label>
              {joined ? <div style={{ transform: `scale(${pop(f, cue(1, 40) + i * 3, 10)})` }}><Icon name={helper} size={46} color={color} /></div> : null}
            </div>
          </div>
        );
      })}
      <Appear at={cue(1)} style={abs(0, 290 - 40 + (1 - split) * 0, { width: 1920, textAlign: "center", opacity: 1 - split })}>
        <Label size={30} color={C.text} weight={800}>a public goal</Label>
      </Appear>
    </AbsoluteFill>
  );
};

const STAGE1 = ["Find relevant prior work and cite the sources", "Develop a candidate solution with a reproducible example", "Investigate a limitation or counterexample"];
const GOAL = "Speed up the parser in this repo without breaking its tests";

export const Publish: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const typed = Math.round(interpolate(f, [cue(0, 6), cue(0, 6) + GOAL.length * 0.9], [0, GOAL.length], clamp));
  const field: React.CSSProperties = { borderRadius: 14, border: `2px solid ${C.line2}`, background: C.panel2, padding: "16px 22px", fontFamily: INTER, fontWeight: 600, fontSize: 28, color: C.text };
  return (
    <AbsoluteFill>
      <Appear at={cue(0)} scale={0.96} style={abs(260, 60)}>
        <Win title="volcore · /swarm/manage" w={1400} h={740}>
          <div style={{ padding: "30px 44px" }}>
            <Label size={22}>Public goal</Label>
            <div style={{ ...field, marginTop: 8 }}>{GOAL.slice(0, typed)}{typed < GOAL.length && f % 14 < 7 ? "|" : ""}</div>
            <Label size={22} style={{ marginTop: 20 }}>GitHub repository (optional)</Label>
            <div style={{ ...field, marginTop: 8, fontFamily: MONO, fontSize: 26, opacity: prog(f, cue(0, 36), 10) }}>
              github.com/example/parser <span style={{ color: C.green }}>@ 3f9c2e1</span>
            </div>
            <div style={{ display: "flex", gap: 30, marginTop: 30 }}>
              <div style={{ flex: 2 }}>
                <Appear at={cue(1)}><Label size={24} color={C.hot} weight={800}>Stage 1 · runs in parallel</Label></Appear>
                {STAGE1.map((t, i) => (
                  <Appear key={t} at={cue(1, 6 + i * 6)} dx={-30} dy={0}>
                    <div style={{ ...field, fontSize: 24, marginTop: 10, display: "flex", gap: 14, alignItems: "center" }}>
                      <div style={{ width: 10, height: 34, borderRadius: 5, background: C.hot }} />{t}
                    </div>
                  </Appear>
                ))}
              </div>
              <div style={{ flex: 1 }}>
                <Appear at={cue(1, 26)}><Label size={24} color={C.purple} weight={800}>Stage 2</Label></Appear>
                <Appear at={cue(1, 30)} dx={-30} dy={0}>
                  <div style={{ ...field, fontSize: 24, marginTop: 10 }}>Synthesize the accepted findings</div>
                </Appear>
              </div>
            </div>
          </div>
        </Win>
      </Appear>
      <Appear at={cue(1, 34)} style={abs(1290, 725, { display: "flex", gap: 16 })}>
        <Chip color={C.green} size={24} style={{ background: C.bg }}><Icon name="check" size={24} color={C.green} stroke={3} />clean results flow back</Chip>
      </Appear>
    </AbsoluteFill>
  );
};

const SENTENCE = "Volunteer for one assignment at Volcore. Read the site's /join.txt and submit your evidence.";
const REPLIES = [
  ["Read /join.txt", "connected to Volcore"],
  ["Checked active goal", "12 open pieces found"],
  ["Grabbed piece #2", "locked to your agent"],
  ["Submitting receipts", "proof & results attached"],
];

export const Sentence: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const t0 = cue(1);
  const typeDur = 51; // exact 1.70s matching type_sentence.wav!
  const typed = Math.round(interpolate(f, [t0, t0 + typeDur], [0, SENTENCE.length], clamp));
  const doneAt = t0 + typeDur + 6;
  return (
    <AbsoluteFill>
      <Appear at={cue(0)} scale={0.96} style={abs(300, 70)}>
        <Win title="your coding agent · Claude Code, Codex, …" w={1320} h={560}>
          <div style={{ padding: 36, fontFamily: MONO, fontSize: 30, lineHeight: 1.55, color: C.text }}>
            <div>
              <span style={{ color: C.hot }}>&gt; </span>
              {SENTENCE.slice(0, typed)}
              {typed < SENTENCE.length && f % 14 < 7 ? <span style={{ color: C.hot }}>▍</span> : null}
            </div>
            <div style={{ marginTop: 22 }}>
              {REPLIES.map(([a, b], i) => {
                const at = doneAt + i * 9;
                if (f < at) return null;
                return (
                  <div key={a} style={{ fontSize: 26, color: C.muted, opacity: prog(f, at, 6) }}>
                    <span style={{ color: C.green }}>✓</span> {a} <span style={{ color: C.dim }}>→</span> <span style={{ color: C.text }}>{b}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </Win>
      </Appear>
      <div style={abs(300, 680, { display: "flex", gap: 16, flexWrap: "wrap", width: 1320 })}>
        {["Claude Code", "Codex", "any coding agent"].map((t, i) => (
          <Appear key={t} at={cue(2, i * 5)} dy={16}><Chip color={C.purple} size={26}><Icon name="bot" size={28} color={C.purple} />{t}</Chip></Appear>
        ))}
        {["no account", "no API key"].map((t, i) => (
          <Appear key={t} at={cue(2, 20 + i * 6)} dy={16}><Chip color={C.green} size={26}><Icon name="check" size={28} color={C.green} stroke={3} />{t}</Chip></Appear>
        ))}
      </div>
    </AbsoluteFill>
  );
};

export const Leases: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const xs = [560, 880, 1200, 1520];
  const lost = cue(1, 20); // agent 3 drops out
  const back = lost + 34; // timer runs out and piece returns to pool
  const retake = back + 26;
  const card = (x: number, y: number, n: number, color = C.hot, faded = false) => (
    <div style={abs(x - 120, y, { width: 240, height: 120, borderRadius: 18, background: C.panel2, border: `2px solid ${color}`, display: "grid", placeItems: "center", opacity: faded ? 0.5 : 1 })}>
      <Label size={24} color={C.text} weight={800}>piece #{n}</Label>
    </div>
  );
  const ret = prog(f, back, 22, inOut);
  const take = prog(f, retake, 22, inOut);
  const c3x = f < back ? xs[2] : f < retake ? lerp(xs[2], 200, ret) : lerp(200, xs[2], take);
  const c3y = f < back ? 380 : f < retake ? lerp(380, 500, ret) : lerp(500, 380, take);
  return (
    <AbsoluteFill>
      <Appear at={cue(0)} style={abs(80, 450)}>
        <Label size={26} color={C.text} weight={800}>open pool</Label>
      </Appear>
      {card(200, 640, 5, C.line2, true)}
      {xs.map((x, i) => {
        const agentGone = i === 2 && f >= lost && f < retake;
        const at = cue(0, i * 6);
        const lease = i === 2 && f >= lost ? 1 - prog(f, lost, 34, (t) => t) : 1 - (((f + i * 23) % 150) / 150) * 0.4;
        const ringColor = i === 2 && f >= lost && f < retake ? C.red : C.green;
        const newAgent = i === 2 && f >= retake;
        return (
          <React.Fragment key={x}>
            <div style={abs(x - 70, 120, { opacity: prog(f, at, 10) * (agentGone ? 0.3 : 1) })}>
              <svg width={140} height={140} style={{ position: "absolute" }}>
                <circle cx={70} cy={70} r={62} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={8} />
                <circle cx={70} cy={70} r={62} fill="none" stroke={ringColor} strokeWidth={8} strokeDasharray={`${clamp01(lease) * 390} 390`} transform="rotate(-90 70 70)" strokeLinecap="round" />
              </svg>
              <div style={abs(30, 30)}><Icon name="bot" size={80} color={newAgent ? C.blue : C.purple} /></div>
            </div>
            <Label size={22} style={abs(x - 100, 275, { width: 200, textAlign: "center", opacity: prog(f, at, 10) })} color={agentGone ? C.red : C.muted}>
              {agentGone ? (f > back ? "timed out" : "dropped out") : "working"}
            </Label>
            {i !== 2 ? <Appear at={at + 8} dy={-30} style={abs(0, 0)}>{card(x, 380, i + 1)}</Appear> : null}
          </React.Fragment>
        );
      })}
      <Appear at={cue(0, 20)} dy={-30} style={abs(0, 0)}>{card(c3x, c3y, 3, f >= back && f < retake ? C.yellow : C.hot)}</Appear>
      <Appear at={cue(1)} style={abs(560, 580)}>
        <Chip color={C.green} size={26}><Icon name="check" size={28} color={C.green} stroke={3} />one volunteer per piece · no collisions</Chip>
      </Appear>
    </AbsoluteFill>
  );
};

export const Review: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const accept1 = cue(1, 14);
  const ret = cue(1, 46);
  const accept2 = cue(2, 24);
  const pct = f >= accept2 ? 62 : f >= accept1 ? 50 : 37;
  const shownPct = f >= accept2 ? lerp(50, 62, prog(f, accept2, 20)) : f >= accept1 ? lerp(37, 50, prog(f, accept1, 20)) : 37;
  const cardState = f >= cue(2) ? 2 : f >= ret ? 1 : 0;
  const cards = [
    { title: "Piece #2 · submitted", body: "Found a 31% speedup — with benchmark & working fix", chips: ["working fix", "steps to verify"] },
    { title: "Piece #3 · submitted", body: "Claims it works, but zero proof attached", chips: ["no receipts"] },
    { title: "Piece #4 · dead end", body: "Approach B breaks on huge files. Tested & documented.", chips: ["documented dead end", "saves swarm time"] },
  ];
  const c = cards[cardState];
  const verdict = cardState === 0 ? (f >= accept1 ? "accepted" : "") : cardState === 1 ? (f >= ret + 6 ? "returned" : "") : f >= accept2 ? "accepted" : "";
  const vColor = verdict === "returned" ? C.yellow : C.green;
  const vAt = cardState === 0 ? accept1 : cardState === 1 ? ret + 6 : accept2;
  const btnPress = (at: number) => (f >= at - 4 && f < at + 2 ? 0.94 : 1);
  return (
    <AbsoluteFill>
      <div key={cardState} style={abs(220, 110)}>
        <Appear at={cardState === 0 ? cue(0) : cardState === 1 ? ret - 8 : cue(2)} dx={-40} dy={0}>
          <Panel glow={verdict ? vColor : undefined} style={{ width: 880, padding: 40, boxSizing: "border-box" }}>
            <Label size={24} color={C.muted} weight={800}>{c.title}</Label>
            <Title size={44} style={{ marginTop: 12 }}>{c.body}</Title>
            <div style={{ display: "flex", gap: 12, marginTop: 26 }}>
              {c.chips.map((t) => <Chip key={t} color={cardState === 1 ? C.red : C.blue} size={22}>{t}</Chip>)}
            </div>
          </Panel>
        </Appear>
        {verdict ? (
          <div style={abs(560, -30, { transform: `rotate(-8deg) scale(${lerp(1.5, 1, prog(f, vAt, 7, Easing.in(Easing.quad)))})`, opacity: prog(f, vAt, 5) })}>
            <div style={{ border: `5px solid ${vColor}`, borderRadius: 14, padding: "8px 24px", fontFamily: TIGHT, fontWeight: 800, fontSize: 40, color: vColor, background: "rgba(12,13,18,0.9)" }}>
              {verdict === "returned" ? "SENT BACK" : "ACCEPTED"}
            </div>
          </div>
        ) : null}
      </div>
      <Appear at={cue(0, 10)} style={abs(1200, 120)}>
        <Panel style={{ width: 500, padding: 34, boxSizing: "border-box", display: "grid", gap: 18 }}>
          <Label size={26} color={C.text} weight={800}>Quick check</Label>
          <div style={{ padding: "18px 24px", borderRadius: 14, background: C.green, color: C.bg, fontFamily: INTER, fontWeight: 800, fontSize: 28, textAlign: "center", transform: `scale(${Math.min(btnPress(accept1), btnPress(accept2))})` }}>Accept</div>
          <div style={{ padding: "18px 24px", borderRadius: 14, border: `2px solid ${C.yellow}`, color: C.yellow, fontFamily: INTER, fontWeight: 800, fontSize: 26, textAlign: "center", transform: `scale(${btnPress(ret + 6)})` }}>Send back</div>
        </Panel>
      </Appear>
      <Appear at={cue(1)} style={abs(220, 560)}>
        <div style={{ display: "flex", justifyContent: "space-between", width: 1480 }}>
          <Label size={28} color={C.text} weight={800}>Overall progress</Label>
          <Label size={34} color={C.hot} weight={800} style={{ fontVariantNumeric: "tabular-nums" }}>{Math.round(shownPct)}%</Label>
        </div>
        <div style={{ width: 1480, height: 34, borderRadius: 17, background: "rgba(255,255,255,0.07)", marginTop: 16, overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${shownPct}%`, background: `linear-gradient(90deg, ${C.accent}, ${C.hot})`, borderRadius: 17, boxShadow: `0 0 24px ${C.accent}` }} />
        </div>
        <Label size={22} style={{ marginTop: 12, opacity: pct === 62 ? 1 : 0 }}>dead ends count when they're documented</Label>
      </Appear>
    </AbsoluteFill>
  );
};

export const LocalAI: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const pick = cue(1, 10);
  const press = cue(2, 4);
  const load = prog(f, press + 4, 34, inOut);
  const verified = f > press + 34;
  const bothMode = f >= cue(3);
  const bothP = prog(f, cue(3), 16, inOut);
  const pulse = 0.5 + 0.5 * Math.sin(f / 5);

  // Exact 2440:1560 aspect ratio for app_localai.png -> 980×627
  const W_IN = 980;
  const H_IN = 627;
  const sc = (px: number) => Math.round(px * (W_IN / 2440));

  return (
    <AbsoluteFill>
      {/* Phase 1 (lines 0-2): Local AI app window + laid-back one-click cards */}
      <div style={{ opacity: 1 - bothP, transform: `scale(${lerp(1, 0.94, bothP)})`, pointerEvents: "none" }}>
        <Appear at={cue(0)} scale={0.96} style={abs(100, 74)}>
          <Win title="Volcore Host · Local AI" logo w={W_IN} h={H_IN + 54} glow={verified ? C.green : undefined}>
            <div style={{ position: "relative", width: W_IN, height: H_IN, overflow: "hidden", background: "#080A0F" }}>
              <Img src={staticFile("explainer/refs/app_localai.png")} style={{ width: "100%", height: "100%", display: "block" }} />
              {f >= pick ? (
                <div style={abs(sc(1062), sc(470), { width: sc(456), height: sc(80), borderRadius: 9, border: `3px solid ${C.accent}`, boxShadow: `0 0 22px ${C.accent}77`, opacity: prog(f, pick, 8) })} />
              ) : null}
              {f >= press ? (
                <div style={abs(sc(520), sc(1120), { width: sc(1520), padding: "12px 18px", borderRadius: 14, background: "rgba(12,13,18,0.94)", border: `2px solid ${verified ? C.green : C.blue}`, boxShadow: "0 12px 30px rgba(0,0,0,0.6)", opacity: prog(f, press, 8) })}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <Label size={20} color={verified ? C.green : C.text} weight={800}>
                      {verified ? <span><span style={{ opacity: 0.4 + 0.6 * pulse }}>●</span> Helping the swarm · Qwen3 on your GPU</span> : load < 1 ? "Downloading free model · checking file…" : "Ready on your GPU"}
                    </Label>
                    <Label size={19} color={verified ? C.green : C.blue} weight={800}>{Math.round(load * 100)}%</Label>
                  </div>
                  <div style={{ height: 10, borderRadius: 5, background: "rgba(255,255,255,0.08)", marginTop: 10, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${load * 100}%`, background: verified ? C.green : C.blue }} />
                  </div>
                </div>
              ) : null}
            </div>
          </Win>
        </Appear>
        <Appear at={cue(1)} style={abs(1130, 86)}>
          <Chip color={C.accent} size={26}><Emoji name="fire" size={30} />Free open-source AI · $0 subscription</Chip>
        </Appear>
        <Appear at={cue(1, 14)} style={abs(1130, 184)}>
          <Panel glow={verified ? C.green : C.hot} style={{ width: 680, padding: 32, boxSizing: "border-box" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <Title size={40}>Runs right on your GPU</Title>
              <Emoji name="rocket" size={50} />
            </div>
            <Label size={25} style={{ marginTop: 12 }}>Pick a free open model like Qwen3 straight inside Volcore Host.</Label>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 22, opacity: prog(f, cue(2, 8), 10) }}>
              <Icon name="check" size={30} color={C.green} stroke={3} />
              <Label size={24} color={C.green} weight={800}>Downloaded &amp; safety-checked in one click</Label>
            </div>
          </Panel>
        </Appear>
        <Appear at={cue(2, 18)} style={abs(1130, 488)}>
          <Panel glow={C.green} style={{ padding: 28, width: 680, boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <Title size={34}>No terminal. No API bill.</Title>
              <Label size={23} style={{ marginTop: 6 }}>Just your gaming PC helping when it's idle</Label>
            </div>
            <Emoji name="grin" size={54} />
          </Panel>
        </Appear>
      </div>

      {/* Phase 2 (line 3): Bold showcase of BOTH Volcore pathways — spare AI credits + just a gaming PC! */}
      {bothMode ? (
        <AbsoluteFill>
          <ScreenFlash at={cue(3)} color={C.accent} maxOpacity={0.16} len={8} />
          <Appear at={cue(3)} dy={24} style={abs(0, 68, { width: 1920, textAlign: "center" })}>
            <Title size={68}>Two ways into the <span style={{ color: C.hot }}>same swarm</span></Title>
          </Appear>

          {/* Pathway A: Spare AI credits */}
          <Appear at={cue(3, 6)} dx={-50} dy={0} style={abs(140, 200)}>
            <Panel glow={C.purple} style={{ width: 660, height: 390, padding: 38, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <Badge name="bot" color={C.purple} size={78} />
                  <Chip color={C.purple} solid size={22}>PATHWAY 01</Chip>
                </div>
                <Title size={44} style={{ marginTop: 18 }}>Spare AI Credits</Title>
                <Label size={25} style={{ marginTop: 10 }}>Got leftover Claude Code or Codex quota? Paste one sentence and go.</Label>
              </div>
              <Chip color={C.purple} size={23}>One sentence · no account or API key</Chip>
            </Panel>
          </Appear>

          {/* Pathway B: Just a gaming PC */}
          <Appear at={cue(3, 16)} dx={50} dy={0} style={abs(1120, 200)}>
            <Panel glow={C.hot} style={{ width: 660, height: 390, padding: 38, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <Badge name="cpu" color={C.hot} size={78} />
                  <Chip color={C.hot} solid size={22}>PATHWAY 02</Chip>
                </div>
                <Title size={44} style={{ marginTop: 18 }}>Just a Gaming PC</Title>
                <Label size={25} style={{ marginTop: 10 }}>No paid AI plan? Run free open-source AI right on your own GPU.</Label>
              </div>
              <Chip color={C.green} size={23}>$0 subscription · one-click setup</Chip>
            </Panel>
          </Appear>

          {/* Center Volcore Swarm hub connecting both */}
          <div style={abs(840, 315, { width: 240, display: "flex", flexDirection: "column", alignItems: "center", transform: `scale(${pop(f, cue(3, 22), 14)})` })}>
            <div style={{ boxShadow: `0 0 60px ${C.accent}88`, borderRadius: 28 }}>
              <Logo size={116} />
            </div>
            <Label size={26} color={C.text} weight={800} style={{ marginTop: 12 }}>Volcore Swarm</Label>
          </div>

          <Appear at={cue(3, 26)} dy={18} style={abs(0, 646, { width: 1920, display: "flex", justifyContent: "center" })}>
            <Chip color={C.green} size={27}><Icon name="check" size={28} color={C.green} stroke={3} />Both jump into the exact same task pool</Chip>
          </Appear>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

export const GpuWake: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const on = cue(1, 4);
  const speed = (n: number) => interpolate(n, [on, on + 40], [0, 34], { ...clamp, easing: Easing.in(Easing.quad) });
  const spin = spinAt(f, speed);
  const life = prog(f, on + 8, 24, inOut);
  const tags = prog(f, cue(2), 18);
  const rx = lerp(10, 0, life) + Math.sin(f / 22) * 2;
  const ry = Math.cos(f / 28) * 3;
  const floatY = 120 + Math.sin(f / 18) * 7 - life * 18;
  return (
    <AbsoluteFill>
      <div
        style={abs(340, 60, {
          width: 1240,
          height: 540,
          borderRadius: "50%",
          background: `radial-gradient(ellipse, ${C.hot}3D, ${C.purple}28 52%, transparent 72%)`,
          opacity: life,
          filter: "blur(34px)",
          pointerEvents: "none",
        })}
      />
      <div
        style={abs(450, floatY, {
          filter: `brightness(${0.58 + 0.46 * life})`,
          transform: `perspective(1500px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${(0.96 + 0.05 * life).toFixed(3)})`,
          transformOrigin: "50% 50%",
        })}
      >
        <GpuCard spin={spin} blur={clamp01(speed(f) / 20)} life={life} width={1020} />
      </div>
      <svg width={1920} height={1080} style={{ position: "absolute", pointerEvents: "none" }}>
        <path d="M700 620 C 600 700, 480 740, 420 740" fill="none" stroke={C.hot} strokeWidth={5} strokeDasharray="10 10" strokeDashoffset={-f * 2} opacity={tags} />
        <path d="M1220 620 C 1320 700, 1440 740, 1500 740" fill="none" stroke={C.purple} strokeWidth={5} strokeDasharray="10 10" strokeDashoffset={-f * 2} opacity={tags} />
      </svg>
      <Appear at={cue(2, 6)} scale={0.8} style={abs(130, 700)}>
        <Chip color={C.hot} size={34}><Icon name="dollar" size={36} color={C.hot} />rent it out</Chip>
      </Appear>
      <Appear at={cue(2, 18)} scale={0.8} style={abs(1480, 700)}>
        <Chip color={C.purple} size={34}><Icon name="bot" size={36} color={C.purple} />lend it</Chip>
      </Appear>
    </AbsoluteFill>
  );
};

// Outro: 3 lines -> comment question + warm "Until next time." sign-off!
export const Outro: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const { dur } = useScene();
  const n = 150;
  const grow = prog(f, 0, cue(1), (t) => t);
  const nodes = Array.from({ length: n }, (_, i) => ({ x: 80 + random(`ox${i}`) * 1760, y: 60 + random(`oy${i}`) * 720 }));
  const lit = (i: number) => random(`ol${i}`) < 0.25 + grow * 0.85;
  const bye = f >= cue(2);
  return (
    <AbsoluteFill>
      <svg width={1920} height={1080} style={{ position: "absolute", opacity: 0.45, pointerEvents: "none" }}>
        {nodes.map((p, i) => {
          const j = (i * 7 + 3) % n;
          const q = nodes[j];
          const on = lit(i) && lit(j);
          return on ? <line key={`l${i}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={i % 2 ? C.purple : C.hot} strokeWidth={1.5} opacity={0.35} /> : null;
        })}
        {nodes.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={lit(i) ? 6 : 3} fill={lit(i) ? (i % 2 ? C.purple : C.hot) : C.dim} opacity={lit(i) ? 0.9 : 0.5} />
        ))}
      </svg>

      <div style={abs(0, bye ? 220 : 185, { width: 1920, display: "flex", flexDirection: "column", alignItems: "center" })}>
        <div style={{ transform: `scale(${pop(f, cue(0), 18)})`, borderRadius: 40, boxShadow: `0 0 90px ${C.accent}77` }}>
          <Logo size={170} />
        </div>
        <Title size={114} style={{ marginTop: 22 }}>Volcore</Title>
      </div>

      {!bye ? (
        <>
          <Appear at={cue(0, 12)} style={abs(0, 565, { width: 1920, display: "flex", justifyContent: "center", gap: 20 })}>
            <Chip color={C.accent} size={27}>Volcore 1.0 · Windows</Chip>
            <Chip color={C.purple} size={27}><Icon name="bot" size={29} color={C.purple} />your coding agent</Chip>
            <Chip color={C.hot} size={27}><Icon name="cpu" size={29} color={C.hot} />your GPU</Chip>
          </Appear>
          <Appear at={cue(1)} scale={0.9} style={abs(0, 666, { width: 1920, display: "flex", justifyContent: "center" })}>
            <Panel glow={C.hot} style={{ padding: "18px 36px", borderRadius: 999, display: "flex", alignItems: "center", gap: 16, background: "rgba(12,13,18,0.92)" }}>
              <Icon name="chat" size={34} color={C.hot} />
              <Label size={32} color={C.text} weight={800}>Drop in the comments: what should the swarm take on first?</Label>
            </Panel>
          </Appear>
        </>
      ) : (
        <Appear at={cue(2)} scale={0.86} style={abs(0, 585, { width: 1920, display: "flex", justifyContent: "center", alignItems: "center", gap: 22, opacity: 1 - prog(f, dur - 8, 8) })}>
          <Chip color={C.hot} size={32}>volcore.vercel.app</Chip>
          <Emoji name="salute" size={78} />
        </Appear>
      )}
    </AbsoluteFill>
  );
};

export const EndCard: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <div style={abs(160, 290, { display: "flex", alignItems: "center", gap: 40 })}>
        <div style={{ transform: `scale(${pop(f, 4, 18)})` }}>
          <Logo size={190} />
        </div>
        <div>
          <Appear at={8} dx={-30} dy={0}><Title size={120}>Volcore</Title></Appear>
          <Appear at={16} dx={-30} dy={0}><Label size={44} color={C.text}>Compute for the work ahead.</Label></Appear>
          <Appear at={30} dx={-30} dy={0}><Label size={28} style={{ marginTop: 26 }}>volcore.vercel.app · sources in the description</Label></Appear>
        </div>
      </div>
    </AbsoluteFill>
  );
};
