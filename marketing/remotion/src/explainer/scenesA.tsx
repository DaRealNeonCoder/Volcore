// Intro and Part 1 (the marketplace) for the Volcore explainer. Each scene reads its caption cues with useCue():
// cue(i) is the scene-local frame where caption line i appears, so pictures land with the words.
import React from "react";
import { AbsoluteFill, Easing, Img, OffthreadVideo, interpolate, random, staticFile, useCurrentFrame } from "remotion";
import {
  Appear, Badge, C, Chip, clamp, clamp01, Counter, Emoji, GpuCard, Icon, inOut, INTER, Label, lerp, Logo,
  MemeBadge, MONO, Panel, pop, prog, ScreenFlash, Shot, spinAt, TempoBars, TIGHT, Title, useCue, useScene, Win, abs,
} from "./kit";

// ---------- Intro ----------

const Dots: React.FC<{ at: number; n: number; targets: { x: number; y: number }[]; from: { x: number; y: number }; color?: (i: number) => string }> = ({ at, n, targets, from, color }) => {
  const f = useCurrentFrame();
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}>
      {Array.from({ length: n }).map((_, i) => {
        const tgt = targets[i % targets.length];
        const t0 = at + i * 0.35;
        const p = prog(f, t0, 30, inOut);
        if (p <= 0) return null;
        const a = random(`da${i}`) * Math.PI * 2 + f / (36 + random(`ds${i}`) * 46);
        const r = 180 + random(`dr${i}`) * 360;
        const tx = tgt.x + Math.cos(a) * r;
        const ty = tgt.y + Math.sin(a) * r * 0.52;
        const sx = from.x + (random(`dx${i}`) - 0.5) * 900;
        const x = lerp(sx, tx, p);
        const y = lerp(from.y, ty, p) - Math.sin(p * Math.PI) * 90;
        return <circle key={i} cx={x} cy={y} r={4 + random(`dz${i}`) * 4.5} fill={color ? color(i) : C.hot} opacity={0.35 + 0.55 * p} />;
      })}
    </svg>
  );
};

// Hook scene: clean full-bleed 30fps native-speed GTA 6 footage (zero corner clutter!),
// then pauses + grays out + blurs in the background while P vs NP rises center-stage.
export const TwoFronts: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const pauseAt = cue(1); // frame 139: exact pause frame matches public/explainer/gta_pause.jpg
  const pnp = prog(f, cue(1, -2), 20, inOut);
  const clipZoom = interpolate(Math.min(f, pauseAt), [0, pauseAt], [1.04, 1.09], clamp);
  const bgScale = clipZoom + pnp * 0.04;
  const bgFilter = pnp > 0.01 ? `grayscale(${(pnp * 90).toFixed(1)}%) blur(${(pnp * 14).toFixed(1)}px) brightness(${(1 - pnp * 0.58).toFixed(2)})` : "none";
  const impacts = [
    ["key", "Crypto", C.yellow],
    ["lock", "Encryption", C.hot],
    ["globe", "Telecommunications", C.purple],
  ] as const;

  return (
    <AbsoluteFill>
      {/* Full-bleed GTA 6 footage: plays smoothly at native 1.0x speed, then cleanly freezes on pauseAt */}
      <AbsoluteFill style={{ overflow: "hidden" }}>
        <div style={{ width: "100%", height: "100%", transform: `scale(${bgScale})`, filter: bgFilter, transformOrigin: "50% 50%" }}>
          {f < pauseAt ? (
            <OffthreadVideo
              src={staticFile("explainer/gta_intro.mp4")}
              playbackRate={1}
              muted
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          ) : (
            <Img
              src={staticFile("explainer/gta_pause.jpg")}
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          )}
        </div>
        <AbsoluteFill style={{ background: `linear-gradient(180deg, rgba(12,13,18,${0.12 + pnp * 0.25}) 0%, rgba(12,13,18,${0.1 + pnp * 0.3}) 55%, rgba(12,13,18,0.88) 100%)` }} />
      </AbsoluteFill>

      {/* P vs NP rises center-stage over the grayed, blurred, paused GTA 6 background */}
      {f >= cue(1, -4) ? (
        <>
          <Dots at={cue(1, -2)} n={90} targets={[{ x: 960, y: 380 }]} from={{ x: 960, y: 980 }} color={(i) => (i % 4 === 0 ? C.purple : C.hot)} />
          <Appear at={cue(1, -2)} len={18} dy={60} scale={0.9} style={abs(480, 56)}>
            <Win title="pequalnp.com · live AI agent fleet" w={960} h={602} glow={C.hot}>
              <Shot src={staticFile("explainer/refs/pequalnp.png")} w={960} h={548} fit="contain" bg="#F4F3EE" zoomFrom={1} zoomTo={1.03} pos="50% 0%" />
            </Win>
          </Appear>
          {/* Line 2: undermines crypto, encryption, telecommunications */}
          <div style={abs(0, 692, { width: 1920, display: "flex", justifyContent: "center", gap: 22 })}>
            {impacts.map(([icon, text, col], i) => (
              <Appear key={text} at={cue(2, i * 14)} scale={0.78} dy={22}>
                <Chip color={col} solid size={26} style={{ boxShadow: `0 12px 34px ${col}44` }}>
                  <Icon name={icon} size={26} color={C.bg} stroke={2.5} />
                  {text}
                </Chip>
              </Appear>
            ))}
          </div>
        </>
      ) : null}
    </AbsoluteFill>
  );
};

// Idle GPU: huge emotional contrast from the hype opener + rich 3D kinetic motion, floating Zzz, cobweb, bored reaction -> wake-up spark.
export const IdleGpu: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const stop = cue(0, 44);
  const wake = prog(f, cue(1, 2), 20, inOut);
  const speed = (n: number) => {
    const down = interpolate(n, [0, stop], [36, 0], { ...clamp, easing: Easing.out(Easing.quad) });
    const up = n >= cue(1, 4) ? interpolate(n, [cue(1, 4), cue(1, 40)], [0, 14], clamp) : 0;
    return down + up;
  };
  const spin = spinAt(f, speed);
  const deadFade = prog(f, cue(0, 10), 28, inOut);
  const life = Math.max(0, 1 - deadFade) + wake * 0.85;
  const drop = (t: number) => clamp01((t - cue(0, 12)) / 24);
  const use = (t: number) => {
    const busy = 0.64 + 0.14 * Math.sin(t / 3.1) + 0.1 * Math.sin(t / 1.5 + 1) + 0.1 * (random(`iu${Math.floor(t)}`) - 0.5);
    const base = lerp(busy, 0.02, drop(t));
    const rev = t >= cue(1, 4) ? lerp(0, 0.55, clamp01((t - cue(1, 4)) / 30)) : 0;
    return Math.min(0.92, base + rev);
  };
  const N = 120;
  const pts = Array.from({ length: N + 1 }, (_, i) => {
    const t = f - (N - i) * 0.8;
    return [460 + (i * 1000) / N, 710 - use(t) * 135] as const;
  });
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const dead = drop(f) > 0.65 && wake < 0.35;
  const col = wake > 0.35 ? C.hot : dead ? C.dim : C.green;
  const pct = Math.round(use(f) * 100);

  // Dynamic 3D entrance & ongoing floating motion (never plain or static!)
  const enter = prog(f, 0, 34, Easing.out(Easing.cubic));
  const rx = lerp(24, 0, enter) + Math.sin(f / 26) * 2.5 - wake * 3;
  const ry = lerp(-18, 0, enter) + Math.cos(f / 32) * 3.5;
  const gpuY = lerp(180, 38, enter) + Math.sin(f / 20) * 8;
  const gpuScale = lerp(0.84, 1.0, enter) + wake * 0.03;
  // Subtle mechanical shudder right when fans stall
  const stallShudder = f >= stop - 4 && f <= stop + 10 ? Math.sin((f - stop) * 2.5) * 4 * Math.exp(-(Math.abs(f - stop)) / 4) : 0;
  const sleepyOpacity = prog(f, stop - 6, 18) * (1 - wake);

  return (
    <AbsoluteFill>
      <ScreenFlash at={0} color="#000000" maxOpacity={0.55} len={8} />

      {/* Warm glow bursts behind the GPU when Line 1 wakes it up */}
      <div
        style={abs(340, 40, {
          width: 1240,
          height: 520,
          borderRadius: "50%",
          background: `radial-gradient(ellipse, ${C.hot}33, ${C.purple}22 50%, transparent 72%)`,
          opacity: wake,
          filter: "blur(30px)",
          pointerEvents: "none",
        })}
      />

      {/* Dynamic 3D-tilted graphics card */}
      <div
        style={abs(450 + stallShudder, gpuY, {
          opacity: prog(f, 0, 14),
          transform: `perspective(1500px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${gpuScale.toFixed(3)})`,
          transformOrigin: "50% 50%",
        })}
      >
        <div style={{ filter: `saturate(${lerp(1, 0.25, deadFade * (1 - wake)).toFixed(2)}) brightness(${lerp(1, 0.72, deadFade * (1 - wake)).toFixed(2)})` }}>
          <GpuCard spin={spin} blur={clamp01(speed(f) / 22)} life={clamp01(life)} width={1020} />
        </div>

        {/* Tiny subtle cobweb in top-left corner while sitting dead */}
        {sleepyOpacity > 0.02 ? (
          <svg width={130} height={130} style={abs(20, 36, { opacity: sleepyOpacity * 0.65, pointerEvents: "none" })}>
            <g stroke="rgba(220,230,255,0.55)" strokeWidth={1.6} fill="none">
              <line x1={0} y1={0} x2={110} y2={15} />
              <line x1={0} y1={0} x2={92} y2={62} />
              <line x1={0} y1={0} x2={52} y2={98} />
              <line x1={0} y1={0} x2={12} y2={112} />
              <path d="M35 5 Q28 24 4 36" />
              <path d="M68 9 Q54 45 8 68" />
              <path d="M98 14 Q76 66 11 98" />
            </g>
          </svg>
        ) : null}

        {/* Floating "Zzz" sleep letters drifting lazily up from the dead fans */}
        {sleepyOpacity > 0.02
          ? [0, 1, 2].map((i) => {
              const cyc = ((f - stop + i * 24) % 72 + 72) % 72;
              const t = cyc / 72;
              return (
                <div
                  key={i}
                  style={abs(830 + i * 38 + Math.sin(t * Math.PI * 2) * 14, 150 - t * 145, {
                    fontFamily: TIGHT,
                    fontWeight: 800,
                    fontSize: 34 + i * 11,
                    color: "#9DB2CE",
                    opacity: sleepyOpacity * Math.sin(t * Math.PI) * 0.9,
                    transform: `rotate(${-10 + i * 8}deg)`,
                  })}
                >
                  Z
                </div>
              );
            })
          : null}
      </div>

      {/* Live GPU usage trace + sleepy reaction emoji */}
      <Appear at={6} len={16} style={abs(0, 0, { width: 1920, height: 1080, pointerEvents: "none" })}>
        <svg width={1920} height={1080} style={{ position: "absolute" }}>
          {[0, 1, 2].map((i) => (
            <line key={i} x1={460} x2={1460} y1={575 + i * 65} y2={575 + i * 65} stroke="rgba(255,255,255,0.06)" strokeWidth={2} />
          ))}
          <path d={`${line} L1460 710 L460 710 Z`} fill={col} opacity={0.14} />
          <path d={line} fill="none" stroke={col} strokeWidth={5} strokeLinejoin="round" />
          <circle cx={pts[N][0]} cy={pts[N][1]} r={9} fill={col} />
        </svg>
        <div style={abs(1490, 560)}>
          <Label size={22}>GPU usage</Label>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 82, color: dead ? C.muted : C.text, fontVariantNumeric: "tabular-nums" }}>{pct}%</div>
            {sleepyOpacity > 0.05 ? (
              <div style={{ opacity: sleepyOpacity, transform: `scale(${0.9 + 0.1 * Math.sin(f / 10)})` }}>
                <Emoji name="sleep" size={68} />
              </div>
            ) : null}
          </div>
        </div>
      </Appear>

      {/* Line 1: two glowing possibilities pop in with energy */}
      <Appear at={cue(1, 6)} scale={0.82} dy={28} style={abs(490, 730)}>
        <Chip color={C.hot} size={28} style={{ background: "rgba(18,16,20,0.9)", boxShadow: `0 10px 30px ${C.hot}33` }}>
          <Icon name="dollar" size={30} color={C.hot} />rent it out
        </Chip>
      </Appear>
      <Appear at={cue(1, 20)} scale={0.82} dy={28} style={abs(1040, 730)}>
        <Chip color={C.purple} size={28} style={{ background: "rgba(18,16,20,0.9)", boxShadow: `0 10px 30px ${C.purple}33` }}>
          <Icon name="bot" size={30} color={C.purple} />or lend it to hard problems
        </Chip>
      </Appear>
    </AbsoluteFill>
  );
};

export const TitleCard: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const pcIn = prog(f, cue(1), 18, inOut);
  const ideaIn = prog(f, cue(2), 16, inOut);
  const priceIn = prog(f, cue(3), 16, inOut);
  const pulse = 0.5 + 0.5 * Math.sin(f / 14);
  const floatY = Math.sin(f / 20) * 6;
  const priceTags = [
    ["RTX 4080", "$1,000+", C.yellow],
    ["RTX 4090", "$1,600+", C.hot],
    ["RTX 5090", "$2,000+", C.red],
  ] as const;

  return (
    <AbsoluteFill>
      {/* Subtle spiral rabbit-hole rings gently pulsing in the background */}
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const cyc = ((f * 0.012 + i / 6) % 1);
          const r = 120 + (1 - cyc) * 780;
          const op = Math.sin(cyc * Math.PI) * 0.16 * prog(f, 0, 20);
          return (
            <ellipse
              key={i}
              cx={960}
              cy={420}
              rx={r}
              ry={r * 0.56}
              fill="none"
              stroke={i % 2 === 0 ? C.hot : C.purple}
              strokeWidth={2.5}
              strokeDasharray="12 16"
              opacity={op}
            />
          );
        })}
      </svg>

      {/* Line 0: Down the rabbit hole header */}
      <Appear at={cue(0)} dy={26} style={abs(0, lerp(250, 56, pcIn), { width: 1920, display: "flex", flexDirection: "column", alignItems: "center" })}>
        <Chip color={C.hot} size={26} style={{ background: "rgba(18,16,22,0.92)", boxShadow: `0 12px 34px ${C.hot}33` }}>
          <Emoji name="rabbit" size={34} />DOWN THE RABBIT HOLE
        </Chip>
        <Title size={lerp(108, 62, pcIn)} style={{ marginTop: 18, textAlign: "center" }}>
          Why let a gaming PC <span style={{ color: C.hot }}>sit idle?</span>
        </Title>
      </Appear>

      {/* Line 1: My gaming PC tower sitting idle most of the day */}
      <Appear at={cue(1)} dx={-44} dy={0} scale={0.94} style={abs(170, 232 + floatY)}>
        <Panel glow={priceIn > 0.2 ? C.red : C.line2} style={{ width: 690, height: 520, padding: "34px 38px", boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <Badge name="monitor" color={C.blue} size={64} />
              <div>
                <Title size={40}>My Gaming PC</Title>
                <Label size={22}>sitting under my desk all day</Label>
              </div>
            </div>
            <Chip color={C.muted} size={22}>
              <Emoji name="sleep" size={28} />IDLE · 2%
            </Chip>
          </div>

          {/* Minimalist stylized PC tower window with sleepy stopped fans */}
          <div style={{ display: "flex", alignItems: "center", gap: 28, padding: "22px 26px", borderRadius: 20, background: "#0B0D14", border: `2px solid ${C.line}` }}>
            <div style={{ width: 150, height: 220, borderRadius: 16, background: "#141722", border: `2px solid ${C.line2}`, padding: 14, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ width: "100%", height: 6, borderRadius: 3, background: C.dim, opacity: 0.4 + 0.25 * pulse }} />
              {[0, 1].map((k) => (
                <div key={k} style={{ width: 66, height: 66, borderRadius: 33, border: `3px solid ${C.dim}`, background: "#090B10", display: "grid", placeItems: "center" }}>
                  <div style={{ width: 18, height: 18, borderRadius: 9, background: "#2A2E3B" }} />
                </div>
              ))}
              <Label size={15} color={C.dim} weight={700}>0 RPM</Label>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <Label size={22} color={C.muted}>Work &amp; sleep</Label>
                <Label size={28} color={C.text} weight={800}>~16 hrs / day</Label>
              </div>
              <div style={{ height: 14, borderRadius: 7, background: "rgba(255,255,255,0.07)", overflow: "hidden" }}>
                <div style={{ width: `${lerp(0, 68, pcIn)}%`, height: "100%", background: C.dim, borderRadius: 7 }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
                <Label size={21} color={C.muted}>GPU load</Label>
                <Label size={26} color={C.muted} weight={800}>doing nothing</Label>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <Label size={22} color={C.muted}>Paid full price for it</Label>
            <Label size={22} color={C.hot} weight={700}>barely used most of the day</Label>
          </div>
        </Panel>
      </Appear>

      {/* Line 2: Wanted it to be doing something */}
      <Appear at={cue(2)} dx={44} dy={0} style={abs(920, 232)}>
        <Panel glow={ideaIn > 0.3 ? C.hot : undefined} style={{ width: 830, padding: "28px 34px", boxSizing: "border-box" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <Emoji name="thinking" size={64} />
            <div>
              <Title size={42}>Could it be doing <span style={{ color: C.hot }}>something?</span></Title>
              <Label size={24} style={{ marginTop: 6 }}>Earning a bit back — or helping on big problems</Label>
            </div>
          </div>
        </Panel>
      </Appear>

      {/* Line 3: Especially since GPUs are so expensive */}
      <Appear at={cue(3)} dy={26} style={abs(920, 424)}>
        <Panel glow={C.red} style={{ width: 830, padding: "28px 34px", boxSizing: "border-box" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <Emoji name="moneywings" size={52} />
              <Title size={38}>GPUs are <span style={{ color: C.red }}>so expensive</span></Title>
            </div>
            <Emoji name="skull" size={44} />
          </div>
          <div style={{ display: "flex", gap: 16 }}>
            {priceTags.map(([gpu, price, col], i) => (
              <Appear key={gpu} at={cue(3, 5 + i * 7)} scale={0.85} dy={16} style={{ flex: 1 }}>
                <div style={{ padding: "18px 20px", borderRadius: 18, background: `${col}14`, border: `2px solid ${col}66`, textAlign: "center" }}>
                  <Label size={20} color={C.muted} weight={700}>{gpu}</Label>
                  <Title size={40} color={col} style={{ marginTop: 6 }}>{price}</Title>
                </div>
              </Appear>
            ))}
          </div>
        </Panel>
      </Appear>
    </AbsoluteFill>
  );
};

// Kinetic audiovisual beat-drop transition with tempo equalizer bars (replaces dull static Chapter cards!).
export const SectionStinger: React.FC = () => {
  const f = useCurrentFrame();
  const { s, dur } = useScene();
  const p = s.props ?? {};
  const isPurple = p.mood === "purple";
  const accent = isPurple ? C.purple : C.accent;
  const accent2 = isPurple ? C.hot : C.yellow;
  const bpm = isPurple ? 116 : 108;
  const dropAt = 14;
  const pre = prog(f, 0, dropAt, inOut);
  const hit = f >= dropAt;
  const slam = hit ? pop(f, dropAt, 16) : 0;
  const out = prog(f, dur - 9, 9);
  const slashX = lerp(-600, 2100, prog(f, dropAt - 3, 18, Easing.out(Easing.cubic)));
  const shake = hit ? Math.exp(-(f - dropAt) / 3.5) * 14 : 0;
  const sx = (random(`stx${f}`) - 0.5) * shake;
  const sy = (random(`sty${f}`) - 0.5) * shake;

  return (
    <AbsoluteFill style={{ opacity: 1 - out, transform: `translate(${sx}px, ${sy}px)` }}>
      {/* Diagonal speed-slash wipe on the beat drop */}
      <div
        style={{
          position: "absolute",
          left: slashX,
          top: -200,
          width: 420,
          height: 1500,
          background: `linear-gradient(90deg, transparent, ${accent}66, ${accent2}88, transparent)`,
          transform: "skewX(-22deg)",
          filter: "blur(18px)",
          pointerEvents: "none",
        }}
      />
      <ScreenFlash at={dropAt} color={accent} maxOpacity={0.28} len={10} />

      {/* Horizontal kinetic energy rails */}
      <div style={abs(0, 250, { width: 1920 * pre, height: 3, background: `linear-gradient(90deg, transparent, ${accent}, transparent)`, opacity: 0.6 })} />
      <div style={abs(1920 * (1 - pre), 790, { width: 1920 * pre, height: 3, background: `linear-gradient(90deg, transparent, ${accent2}, transparent)`, opacity: 0.6 })} />

      {/* Center kinetic slam typography */}
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <Appear at={2} dy={20} style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <Chip color={accent} solid size={24}>{p.kicker ?? `PART ${p.n}`}</Chip>
          {isPurple ? <Emoji name="mindblown" size={50} /> : <Emoji name="fire" size={46} />}
        </Appear>

        <div style={{ marginTop: 22, transform: `scale(${hit ? slam : 0.72 + 0.12 * pre})`, opacity: hit ? 1 : pre * 0.45 }}>
          <Title size={136} style={{ textAlign: "center", textShadow: hit ? `0 0 60px ${accent}77` : "none" }}>{p.title}</Title>
        </div>

        <Appear at={dropAt + 3} dy={16} style={{ marginTop: 14 }}>
          <Label size={40} color={C.muted} weight={700}>{p.sub}</Label>
        </Appear>

        {/* Live beat-synced tempo visualizer bars! */}
        <div style={{ marginTop: 46, opacity: hit ? prog(f, dropAt, 8) : pre * 0.45 }}>
          <TempoBars bpm={bpm} bars={36} color={accent} color2={accent2} width={860} height={86} intensity={hit ? 1.0 : 0.25} />
        </div>
      </div>
    </AbsoluteFill>
  );
};

// Keep Chapter alias pointing to SectionStinger so any legacy reference works cleanly.
export const Chapter = SectionStinger;

// ---------- Part 1 ----------

const arc = (cx: number, cy: number, r: number, a0: number, a1: number) => {
  const p = (a: number) => [cx + r * Math.sin((a / 24) * Math.PI * 2), cy - r * Math.cos((a / 24) * Math.PI * 2)];
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  return `M${x0} ${y0} A${r} ${r} 0 ${a1 - a0 > 12 ? 1 : 0} 1 ${x1} ${y1}`;
};

export const DayClock: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const reveal = 24 * prog(f, 6, 50, inOut);
  const segs: [number, number, boolean, string, string][] = [
    [0, 7, false, "moon", "Sleep"],
    [7, 8, true, "", ""],
    [8, 17, false, "brief", "Work / school"],
    [17, 24, true, "pad", "Gaming"],
  ];
  const cx = 620;
  const cy = 430;
  const r = 250;
  return (
    <AbsoluteFill>
      <svg width={1920} height={1080} style={{ position: "absolute" }}>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={64} />
        {segs.map(([a, b, on], i) => {
          const e = Math.min(b, reveal);
          if (e <= a + 0.01) return null;
          return <path key={i} d={arc(cx, cy, r, a + 0.08, e - 0.08)} fill="none" stroke={on ? C.accent : "#3A3C48"} strokeWidth={60} strokeLinecap="butt" />;
        })}
        {Array.from({ length: 24 }).map((_, h) => {
          const a = (h / 24) * Math.PI * 2;
          return <line key={h} x1={cx + (r - 48) * Math.sin(a)} y1={cy - (r - 48) * Math.cos(a)} x2={cx + (r - (h % 6 ? 40 : 30)) * Math.sin(a)} y2={cy - (r - (h % 6 ? 40 : 30)) * Math.cos(a)} stroke="rgba(255,255,255,0.25)" strokeWidth={h % 6 ? 2 : 4} />;
        })}
        {[0, 6, 12, 18].map((h) => {
          const a = (h / 24) * Math.PI * 2;
          return (
            <text key={h} x={cx + (r - 80) * Math.sin(a)} y={cy - (r - 80) * Math.cos(a) + 9} textAnchor="middle" fill={C.muted} style={{ fontFamily: INTER, fontWeight: 700, fontSize: 24 }}>
              {String(h).padStart(2, "0")}:00
            </text>
          );
        })}
      </svg>
      {segs.filter((s) => s[3]).map(([a, b, on, icon, name], i) => {
        const m = ((a + b) / 2 / 24) * Math.PI * 2;
        const x = cx + (r + 115) * Math.sin(m);
        const y = cy - (r + 82) * Math.cos(m);
        return (
          <Appear key={name} at={cue(1, i * 8)} scale={0.8} style={abs(x - 115, y - 30, { width: 230, display: "flex", justifyContent: "center" })}>
            <Chip color={on ? C.hot : C.muted} size={24}><Icon name={icon} size={26} color={on ? C.hot : C.muted} />{name}</Chip>
          </Appear>
        );
      })}
      <div style={abs(1090, 240)}>
        <Appear at={cue(0, 6)}>
          <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 250, lineHeight: 0.9, color: C.text, letterSpacing: -8 }}>
            <Counter to={16} at={cue(0, 10)} len={40} /> <span style={{ fontSize: 115, color: C.muted }}>h</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 18 }}>
            <Label size={40}>idle, every day</Label>
            <Emoji name="yawn" size={52} />
          </div>
        </Appear>
        <Appear at={cue(1, 20)} style={{ marginTop: 38 }}>
          <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
            <div style={{ width: 22, height: 22, borderRadius: 4, background: "#3A3C48" }} />
            <Label size={26}>idle</Label>
            <div style={{ width: 22, height: 22, borderRadius: 4, background: C.accent, marginLeft: 22 }} />
            <Label size={26}>in use</Label>
          </div>
        </Appear>
      </div>
    </AbsoluteFill>
  );
};

// GPU shortage & inflation demand cards (index 1 is the specific target "Need RTX 4090 · 24 h")
const SHORTAGE_CARDS: { text: string; tag?: string; col: string; target?: boolean }[] = [
  { text: "GPU prices: +80% MSRP", tag: "INFLATION", col: C.red },
  { text: "Need RTX 4090 · 24 h", tag: "OPEN JOB", col: C.green, target: true },
  { text: "RTX 5090 · SOLD OUT", tag: "SHORTAGE", col: C.red },
  { text: "Need 48 GB VRAM", col: C.hot },
  { text: "Cloud GPUs · waitlisted", col: C.yellow },
  { text: "Need any GPU · ASAP", col: C.hot },
];

export const Demand: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const arrow = prog(f, cue(1, 6), 24, inOut);
  const broke = f >= cue(2);
  const shake = broke ? Math.exp(-(f - cue(2)) / 4) * 16 : 0;
  const sx = (random(`sh${f}`) - 0.5) * shake;

  // Exact geometry so the dotted connector lands DIRECTLY on the "Need RTX 4090 · 24 h" card!
  // Card grid: col 0 at x=120, col 1 at x=575, width=410, height=96; rows at y=220, 385, 550.
  // Target card (i=1): x=575..985, y=220..316 -> exact right-center edge = (985, 268).
  // Your PC badge centered at x=1500, y=380 (size=170, radius=85) -> exact left edge = (1415, 380).
  const x1 = 1412;
  const y1 = 380;
  const x2 = 992;
  const y2 = 268;
  const lineCol = broke ? C.red : C.green;

  return (
    <AbsoluteFill style={{ transform: `translateX(${sx}px)` }}>
      <ScreenFlash at={cue(2)} color={C.red} maxOpacity={0.22} len={8} />

      {/* Shortage / price-inflation header banner */}
      <Appear at={cue(0)} style={abs(120, 74, { display: "flex", alignItems: "center", gap: 20 })}>
        <Chip color={C.red} solid size={24}>GPU SHORTAGE · PRICES SKYROCKETING</Chip>
        <Emoji name="fire" size={44} />
        <Emoji name="moneywings" size={44} />
      </Appear>

      {/* Cleanly arranged shortage + job cards */}
      {SHORTAGE_CARDS.map((item, i) => {
        const colIdx = i % 2;
        const rowIdx = Math.floor(i / 2);
        const x = 120 + colIdx * 455;
        const y = 220 + rowIdx * 165;
        const s = pop(f, cue(0, i * 5), 14);
        const isTgt = !!item.target;
        const lit = isTgt && f >= cue(1, 6);
        return (
          <div key={item.text} style={abs(x, y, { transform: `scale(${s})` })}>
            <Panel
              glow={lit ? (broke ? C.red : C.green) : undefined}
              style={{
                width: 410,
                height: 96,
                padding: "0 26px",
                boxSizing: "border-box",
                borderRadius: 20,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                border: `2px solid ${lit ? (broke ? C.red : C.green) : C.line2}`,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <Icon name="cpu" size={32} color={lit ? lineCol : item.col} />
                <Label size={26} color={C.text} weight={800}>{item.text}</Label>
              </div>
            </Panel>
          </div>
        );
      })}

      {/* Your PC node */}
      <Appear at={cue(1)} style={abs(1415, 295)}>
        <div style={{ display: "grid", placeItems: "center", gap: 14, width: 170 }}>
          <Badge name="monitor" color={broke ? C.red : C.blue} size={170} />
          <Label size={30} color={C.text} weight={800}>your PC</Label>
        </div>
      </Appear>

      {/* Exact curved dotted connector from your PC directly into "Need RTX 4090 · 24 h" — colored red when blocked (no ugly X overlay!) */}
      <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}>
        <path
          d={`M${x1} ${y1} C ${x1 - 150} ${y1}, ${x2 + 160} ${y2}, ${x2} ${y2}`}
          fill="none"
          stroke={lineCol}
          strokeWidth={6}
          strokeDasharray="16 12"
          opacity={arrow}
          strokeDashoffset={broke ? 0 : -f * 2.5}
          strokeLinecap="round"
        />
        <circle cx={x2} cy={y2} r={9} fill={lineCol} opacity={arrow} />
        <circle cx={x1} cy={y1} r={8} fill={lineCol} opacity={arrow} />
      </svg>

      {/* Status chip cleanly positioned ABOVE the curve (never colliding with the line!) */}
      {broke ? (
        <div style={abs(1130, 128, { transform: `scale(${pop(f, cue(2), 14)})` })}>
          <MemeBadge emoji="flushed" text="Not so fast." sub="way harder than it looks" color={C.red} rot={-3} emojiSize={56} />
        </div>
      ) : (
        <Appear at={cue(1, 14)} style={abs(1165, 190)}>
          <Chip color={C.green} size={26}>easy money?</Chip>
        </Appear>
      )}
    </AbsoluteFill>
  );
};

// TwoDoors: distinct pause between Door 1 ("built for pros" on cue 1) and Door 2 ("built for everyone else" on cue 2)!
export const TwoDoors: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const card = (i: number, appearAt: number, icon: string, color: string, title: string, a: string, b: string, name: string, shot: string) => (
    <Appear at={appearAt} dx={i ? 90 : -90} dy={0} scale={0.92} style={abs(i ? 1010 : 270, 96)}>
      <Panel glow={f >= appearAt + 6 ? color : undefined} style={{ width: 640, height: 620, padding: 38, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <Badge name={icon} color={color} size={86} />
            <div>
              <Title size={54}>{title}</Title>
              <Label size={28} color={C.text} style={{ marginTop: 4, opacity: prog(f, appearAt + 8, 12) }}>e.g. <b style={{ color }}>{name}</b></Label>
            </div>
          </div>
          <div style={{ display: "flex", gap: 12, marginTop: 22, flexWrap: "wrap" }}>
            <Chip color={C.green} size={23}>{a}</Chip>
            <Chip color={C.red} size={23}>{b}</Chip>
          </div>
        </div>
        <Appear at={appearAt + 10} dy={18} style={{ borderRadius: 18, overflow: "hidden", border: `2px solid ${color}55` }}>
          <Shot src={staticFile(shot)} w={560} h={286} zoomFrom={1} zoomTo={1.04} pos="50% 0%" />
        </Appear>
      </Panel>
    </Appear>
  );
  return (
    <AbsoluteFill>
      {card(0, cue(1), "server", C.blue, "Built for pros", "more control", "more setup", "Vast.ai", "explainer/refs/vast_hosting.png")}
      {card(1, cue(2), "monitor", C.green, "Built for everyone", "less setup", "less control", "Salad", "explainer/refs/salad.png")}
    </AbsoluteFill>
  );
};

// Vast.ai: the setup walls, now with VISCERAL escalating frustration (sanity meter, emojis, color shift, micro-shakes)!
const WALLS = [
  ["Install Ubuntu Linux", "a server OS, not Windows"],
  ["Change BIOS settings", "IOMMU · Above 4G · Resizable BAR"],
  ["~500 Mbps to verify", "for reliable verification"],
  ["Open ports", "CGNAT or a locked router blocks you"],
  ["Price it yourself", "and keep adjusting"],
];
const VAST_EMOJIS = ["grin", "raised_brow", "sweat", "weary", "angry", "skull"];
const VAST_SANITY = [100, 78, 56, 36, 14, 0];

const Term: React.FC<{ at: number }> = ({ at }) => {
  const f = useCurrentFrame();
  const lines = ["$ sudo apt update", "$ sudo apt install nvidia-driver", "$ sudo ./host-setup.sh", "  configuring docker runtime…", "  reboot required"];
  const shown = Math.max(0, Math.floor((f - at) / 5));
  let budget = shown;
  return (
    <div style={{ padding: 34, fontFamily: MONO, fontSize: 30, lineHeight: 1.7, color: C.green }}>
      {lines.map((l, i) => {
        const n = Math.max(0, Math.min(l.length, budget));
        budget -= l.length;
        if (n <= 0) return null;
        return <div key={i} style={{ color: l.startsWith("$") ? C.green : C.muted }}>{l.slice(0, n)}</div>;
      })}
    </div>
  );
};

const Bios: React.FC<{ at: number }> = ({ at }) => {
  const f = useCurrentFrame();
  const rows = ["IOMMU", "Above 4G Decoding", "Resizable BAR", "SVM Mode"];
  return (
    <div style={{ background: "#1B2A6B", height: "100%", padding: 34, boxSizing: "border-box", fontFamily: MONO, color: "#DDE3FF" }}>
      <div style={{ fontSize: 26, color: "#9FB0FF", marginBottom: 24 }}>ADVANCED · CPU CONFIGURATION</div>
      {rows.map((r, i) => {
        const on = f > at + 10 + i * 9;
        return (
          <div key={r} style={{ display: "flex", justifyContent: "space-between", fontSize: 30, padding: "12px 0", borderBottom: "1px solid rgba(255,255,255,0.12)" }}>
            <span>{r}</span>
            <span style={{ color: on ? "#FFE36E" : "#DDE3FF", background: on ? "rgba(255,227,110,0.15)" : "transparent", padding: "0 10px" }}>[{on ? "Enabled" : "Disabled"}]</span>
          </div>
        );
      })}
    </div>
  );
};

const Gauge: React.FC<{ at: number }> = ({ at }) => {
  const f = useCurrentFrame();
  const v = prog(f, at, 34, Easing.out(Easing.cubic)) * (0.28 + 0.03 * Math.sin(f / 4));
  const ang = (x: number) => Math.PI * (1 - x);
  const cx = 380;
  const cy = 330;
  const r = 230;
  const pt = (x: number, rr: number) => [cx + rr * Math.cos(ang(x)), cy - rr * Math.sin(ang(x))];
  const [nx, ny] = pt(v, r - 30);
  const [mx, my] = pt(0.5, r + 10);
  const [mx2, my2] = pt(0.5, r - 50);
  return (
    <svg width={760} height={440}>
      <path d={`M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={34} />
      <path d={`M${pt(0.5, r)[0]} ${pt(0.5, r)[1]} A${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke={`${C.green}55`} strokeWidth={34} />
      <line x1={mx} y1={my} x2={mx2} y2={my2} stroke={C.red} strokeWidth={6} />
      <text x={mx} y={my - 18} textAnchor="middle" fill={C.red} style={{ fontFamily: INTER, fontWeight: 800, fontSize: 28 }}>500 Mbps</text>
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={C.text} strokeWidth={8} strokeLinecap="round" />
      <circle cx={cx} cy={cy} r={16} fill={C.text} />
      <text x={cx} y={cy + 70} textAnchor="middle" fill={C.muted} style={{ fontFamily: INTER, fontWeight: 700, fontSize: 28 }}>your home connection</text>
    </svg>
  );
};

const RouterBlock: React.FC<{ at: number }> = ({ at }) => {
  const f = useCurrentFrame();
  const x = prog(f, at + 6, 26, inOut);
  const blocked = f > at + 30;
  return (
    <div style={{ position: "relative", width: 760, height: 440 }}>
      <div style={abs(40, 160)}><Badge name="globe" color={C.blue} size={120} /><Label size={24} style={{ textAlign: "center", marginTop: 8 }}>renter</Label></div>
      <div style={abs(320, 160)}><Badge name="router" color={blocked ? C.red : C.muted} size={120} /><Label size={24} style={{ textAlign: "center", marginTop: 8 }}>your router</Label></div>
      <div style={abs(600, 160)}><Badge name="monitor" color={C.muted} size={120} /><Label size={24} style={{ textAlign: "center", marginTop: 8 }}>your PC</Label></div>
      <div style={abs(170 + x * 140, 205, { width: 26, height: 26, borderRadius: 13, background: C.blue, opacity: blocked ? 0 : 1 })} />
      {blocked ? <div style={abs(245, 42, { transform: `scale(${pop(f, at + 30)})` })}><Chip color={C.red} solid size={26}>CGNAT · NO WAY IN</Chip></div> : null}
    </div>
  );
};

const PriceSlider: React.FC<{ at: number }> = ({ at }) => {
  const f = useCurrentFrame();
  const k = 0.5 + 0.42 * Math.sin((f - at) / 8);
  const left = k < 0.3;
  const right = k > 0.7;
  return (
    <div style={{ position: "relative", width: 760, height: 440 }}>
      <div style={abs(60, 200, { width: 640, height: 16, borderRadius: 8, background: `linear-gradient(90deg, ${C.red}, ${C.green} 45%, ${C.green} 55%, ${C.red})`, opacity: 0.6 })} />
      <div style={abs(60 + k * 640 - 26, 182, { width: 52, height: 52, borderRadius: 26, background: C.text, boxShadow: "0 6px 20px rgba(0,0,0,0.5)" })} />
      <div style={abs(60 + k * 640 - 70, 110, { width: 140, textAlign: "center", fontFamily: TIGHT, fontWeight: 800, fontSize: 40, color: C.text })}>${(0.15 + k * 0.6).toFixed(2)}</div>
      <Label size={26} color={left ? C.red : C.muted} style={abs(40, 270, { width: 300 })}>too low:<br />you lose money</Label>
      <Label size={26} color={right ? C.red : C.muted} style={abs(470, 270, { width: 270, textAlign: "right" })}>too high:<br />it sits idle</Label>
    </div>
  );
};

export const VastWalls: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const active = [1, 2, 3, 4, 5].filter((i) => f >= cue(i)).length; // 0..5
  const views = [Term, Bios, Gauge, RouterBlock, PriceSlider];
  const stressCol = active >= 4 ? C.red : active >= 2 ? C.yellow : C.blue;
  const lastHitAt = active > 0 ? cue(active) : -99;
  const shake = active > 0 ? Math.exp(-(f - lastHitAt) / 3.2) * (5 + active * 2.2) : 0;
  const sx = (random(`vsx${f}`) - 0.5) * shake;
  const sy = (random(`vsy${f}`) - 0.5) * shake;
  const sanity = VAST_SANITY[active];

  return (
    <AbsoluteFill style={{ transform: `translate(${sx}px, ${sy}px)` }}>
      {/* Subtle rising red frustration vignette as the 5 walls stack up */}
      {active >= 2 ? (
        <AbsoluteFill
          style={{
            background: `radial-gradient(ellipse at 50% 50%, transparent 45%, rgba(255,60,65,${(active - 1) * 0.06}) 100%)`,
            pointerEvents: "none",
          }}
        />
      ) : null}

      <Appear at={cue(0)} style={abs(150, 62)}>
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <Badge name="server" color={stressCol} size={82} />
          <Title size={72}>Vast.ai</Title>
          <Chip color={C.green} size={23}>you set the price</Chip>
        </div>
      </Appear>

      {/* Playful escalating Sanity Meter + Fluent 3D Reaction Emoji! */}
      <Appear at={cue(0, 8)} style={abs(1210, 56)}>
        <Panel glow={active >= 4 ? C.red : undefined} style={{ width: 550, padding: "14px 24px", borderRadius: 20, display: "flex", alignItems: "center", gap: 20, boxSizing: "border-box" }}>
          <div key={active} style={{ transform: `scale(${active > 0 ? pop(f, lastHitAt, 12) : 1})` }}>
            <Emoji name={VAST_EMOJIS[active]} size={64} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <Label size={21} color={C.muted} weight={800}>SETUP SANITY</Label>
              <Label size={24} color={stressCol} weight={800}>{sanity}%</Label>
            </div>
            <div style={{ height: 14, borderRadius: 7, background: "rgba(255,255,255,0.08)", marginTop: 8, overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${Math.max(3, sanity)}%`, background: stressCol, borderRadius: 7 }} />
            </div>
          </div>
        </Panel>
      </Appear>

      <div style={abs(150, 198)}>
        {WALLS.map(([t, d], i) => {
          const at = cue(i + 1);
          const now = active === i + 1;
          const wallCol = i >= 3 ? C.red : i >= 1 ? C.yellow : C.blue;
          return (
            <Appear key={t} at={at} dx={-44} dy={0} style={{ marginBottom: 18 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 20, width: 730, padding: "14px 22px", borderRadius: 18, background: now ? `${wallCol}1D` : "transparent", border: `2px solid ${now ? `${wallCol}AA` : "transparent"}` }}>
                <div style={{ width: 48, height: 48, borderRadius: 12, background: now ? wallCol : C.panel2, display: "grid", placeItems: "center", fontFamily: INTER, fontWeight: 800, fontSize: 24, color: now ? C.bg : C.muted }}>{i + 1}</div>
                <div>
                  <Label size={31} color={C.text} weight={700}>{t}</Label>
                  <Label size={21}>{d}</Label>
                </div>
              </div>
            </Appear>
          );
        })}
      </div>

      {f < cue(1) + 8 ? (
        <div style={abs(550, 196, { opacity: prog(f, cue(0), 12) * (1 - prog(f, cue(1), 8)), transform: `translateY(${(1 - prog(f, cue(0), 14)) * 28}px)` })}>
          <Win title="vast.ai/hosting" w={840} h={555} glow={C.blue}>
            <Shot src={staticFile("explainer/refs/vast_hosting.png")} w={840} h={501} fit="contain" bg="#080A12" zoomFrom={1} zoomTo={1.03} pos="50% 0%" />
          </Win>
        </div>
      ) : null}

      {views.map((V, i) => {
        const at = cue(i + 1);
        if (f < at - 2 || (i < 4 && f > cue(i + 2) + 8)) return null;
        const o = prog(f, at, 10) * (i < 4 ? 1 - prog(f, cue(i + 2), 8) : 1);
        const wCol = i >= 3 ? C.red : i >= 1 ? C.yellow : C.blue;
        return (
          <div key={i} style={abs(980, 210, { opacity: o, transform: `translateY(${(1 - prog(f, at, 14)) * 26}px)` })}>
            <Win title={["Terminal", "BIOS Setup", "Speed test", "Network", "Your listing"][i]} w={780} h={500} glow={wCol}>
              <div style={{ height: 446, display: "grid", placeItems: i === 0 || i === 1 ? "stretch" : "center" }}>
                <V at={at} />
              </div>
            </Win>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// Quote: exact 33-frame typing duration matched 1:1 with public/explainer/sfx/type_quote.wav!
export const Quote: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const { s } = useScene();
  const q = s.props?.q ?? "";
  const typeDur = 33; // exact 1.10s matching type_quote.wav!
  const typed = Math.round(interpolate(f, [cue(1), cue(1) + typeDur], [0, q.length], clamp));
  const dim = prog(f, cue(1), 16);
  return (
    <AbsoluteFill>
      <div style={abs(200, 190, { display: "grid", gridTemplateColumns: "repeat(6, 92px)", gap: 14, opacity: 1 - 0.65 * dim })}>
        {Array.from({ length: 36 }).map((_, i) => (
          <div key={i} style={{ width: 92, height: 56, borderRadius: 10, background: C.panel2, border: `2px solid ${C.blue}66`, transform: `scale(${pop(f, cue(0, 6 + i * 0.9), 12)})`, display: "flex", alignItems: "center", justifyContent: "space-evenly" }}>
            {[0, 1].map((k) => <div key={k} style={{ width: 26, height: 26, borderRadius: 13, border: `3px solid ${C.blue}AA` }} />)}
          </div>
        ))}
      </div>
      <Appear at={cue(0, 10)} style={abs(200, 640)}>
        <Label size={36} color={C.text} weight={800}><Counter to={36} at={cue(0, 6)} len={36} /> GPUs on Vast.ai</Label>
      </Appear>
      <div style={abs(980, 240, { width: 800 })}>
        <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 108, lineHeight: 1.05, color: C.text, letterSpacing: -2, minHeight: 240 }}>
          <span style={{ color: C.accent }}>{typed > 0 ? "“" : ""}</span>
          {q.slice(0, typed)}
          {typed >= q.length ? <span style={{ color: C.accent }}>”</span> : typed > 0 && f % 12 < 6 ? <span style={{ color: C.accent }}>|</span> : null}
        </div>
        <Appear at={cue(1, typeDur + 5)} style={{ marginTop: 30, display: "flex", alignItems: "center", gap: 18 }}>
          <Emoji name="weary" size={62} />
          <div>
            <Label size={32} color={C.text} weight={700}>{s.props?.who}</Label>
            <Label size={26}>{s.props?.role} · on YouTube</Label>
          </div>
        </Appear>
      </div>
    </AbsoluteFill>
  );
};

// Unverified: adds the hilarious "$10,000" + mortified Fluent 3D emoji punchline on Line 2!
export const Unverified: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const rented = [0.04, 0, 0.07];
  const shock = f >= cue(2);
  const punch = shock ? lerp(1.06, 1.0, prog(f, cue(2), 14)) : 1;
  const shake = shock ? Math.exp(-(f - cue(2)) / 5) * 18 : 0;
  const sx = (random(`uvx${f}`) - 0.5) * shake;

  return (
    <AbsoluteFill style={{ transform: `scale(${punch}) translateX(${sx}px)` }}>
      <ScreenFlash at={cue(2)} color={C.red} maxOpacity={0.25} len={9} />

      <div style={{ opacity: shock ? 0.25 : 1 }}>
        {rented.map((r, i) => (
          <Appear key={i} at={cue(0, i * 7)} scale={0.9} style={abs(230 + i * 520, 96)}>
            <Panel style={{ width: 440, height: 276, padding: 32, boxSizing: "border-box" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Label size={30} color={C.text} weight={800}>Rig {i + 1}</Label>
                <Chip color={C.red} size={22}>unverified</Chip>
              </div>
              <Label size={24} style={{ marginTop: 34 }}>rented today</Label>
              <div style={{ height: 22, borderRadius: 11, background: "rgba(255,255,255,0.07)", marginTop: 12, overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${Math.max(1.5, r * 100 * prog(f, cue(0, 14 + i * 7), 20))}%`, background: C.red }} />
              </div>
              <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 54, color: C.muted, marginTop: 12 }}>{Math.round(r * 100)}%</div>
            </Panel>
          </Appear>
        ))}
      </div>

      <div style={abs(230, 440, { display: "flex", alignItems: "center", gap: 54, opacity: shock ? 0.35 : 1 })}>
        <div style={{ display: "flex", gap: 14 }}>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} style={{ transform: `scale(${pop(f, cue(1, i * 4), 12)})` }}>
              <Panel style={{ width: 150, height: 196, borderRadius: 18, display: "grid", placeItems: "center", padding: 10, boxSizing: "border-box" }}>
                <Icon name="cpu" size={62} color={C.blue} />
                <Label size={22} color={C.text} weight={800}>RTX 5090</Label>
              </Panel>
            </div>
          ))}
        </div>
        <Appear at={cue(1, 14)}>
          <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 146, color: C.text, lineHeight: 1 }}>
            ~$<Counter to={250} at={cue(1, 16)} len={36} />
          </div>
          <Label size={30}>first month, all five cards</Label>
        </Appear>
      </div>

      {/* Line 2 comedic gut-punch: $10,000 + giant mortified emoji! */}
      {shock ? (
        <div style={abs(0, 210, { width: 1920, display: "flex", justifyContent: "center" })}>
          <div style={{ transform: `scale(${pop(f, cue(2), 14)}) rotate(${Math.sin((f - cue(2)) * 0.9) * Math.exp(-(f - cue(2)) / 10) * 4}deg)` }}>
            <Panel glow={C.red} style={{ padding: "36px 54px", borderRadius: 32, background: "rgba(14,12,18,0.96)", display: "flex", alignItems: "center", gap: 38 }}>
              <Emoji name="mortified" size={160} />
              <div>
                <Label size={26} color={C.muted} weight={800}>5× RTX 5090 HARDWARE COST</Label>
                <div style={{ fontFamily: TIGHT, fontWeight: 800, fontSize: 112, color: C.red, lineHeight: 1.02 }}>~$10,000</div>
                <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 12 }}>
                  <Chip color={C.red} solid size={24}>Month 1 return: ~$250</Chip>
                  <Emoji name="skull" size={44} />
                </div>
              </div>
            </Panel>
          </div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

// SaladSteps: HUGE joyful emerald flip + celebratory "YAY!" on "It really is that easy... right?" -> RECORD SCRATCH + BUZZER + WRONG! -> you lose control!
export const SaladSteps: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const steps = ["Install", "Sign in", "Start"];
  const yayAt = cue(1);
  const wrongAt = cue(2);
  const isWrong = f >= wrongAt;
  const dim = prog(f, wrongAt, 10);
  const shake = isWrong ? Math.exp(-(f - wrongAt) / 3.8) * 22 : 0;
  const sx = (random(`slx${f}`) - 0.5) * shake;
  const sy = (random(`sly${f}`) - 0.5) * shake;

  return (
    <AbsoluteFill style={{ transform: `translate(${sx}px, ${sy}px)` }}>
      <ScreenFlash at={0} color={C.green} maxOpacity={0.25} len={9} />
      <ScreenFlash at={wrongAt} color={C.red} maxOpacity={0.38} len={10} />

      <div style={{ filter: isWrong ? `grayscale(${(dim * 85).toFixed(0)}%) brightness(${(1 - dim * 0.65).toFixed(2)})` : "none" }}>
        <Appear at={cue(0)} style={abs(150, 64, { display: "flex", alignItems: "center", gap: 24 })}>
          <Badge name="monitor" color={C.green} size={80} />
          <Title size={70}>Salad</Title>
          <Chip color={C.green} size={24}>3-step setup</Chip>
          {f >= yayAt && !isWrong ? (
            <div style={{ display: "flex", alignItems: "center", gap: 12, transform: `scale(${pop(f, yayAt, 12)})` }}>
              <Emoji name="party" size={62} />
              <Emoji name="grin" size={62} />
            </div>
          ) : null}
        </Appear>

        {/* Actual Salad site screenshot on the left */}
        <Appear at={cue(0, 4)} scale={0.96} style={abs(150, 178)}>
          <Win title="salad.com" w={860} h={520} glow={C.green}>
            <Shot src={staticFile("explainer/refs/salad.png")} w={860} h={466} zoomFrom={1} zoomTo={1.04} pos="50% 8%" />
          </Win>
        </Appear>

        {/* The 3 quick steps stacked on the right */}
        <div style={abs(1060, 178, { display: "grid", gap: 20 })}>
          {steps.map((t, i) => {
            const done = f > cue(0, 14 + i * 14);
            return (
              <Appear key={t} at={cue(0, 6 + i * 6)} dx={40} dy={0}>
                <Panel glow={done ? C.green : undefined} style={{ width: 700, height: 158, padding: "0 36px", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
                    <div style={{ width: 52, height: 52, borderRadius: 14, background: done ? C.green : C.panel2, display: "grid", placeItems: "center", fontFamily: INTER, fontWeight: 800, fontSize: 26, color: done ? C.bg : C.muted }}>{i + 1}</div>
                    <Title size={48}>{t}</Title>
                  </div>
                  <div style={{ transform: `scale(${done ? pop(f, cue(0, 14 + i * 14), 12) : 0})` }}>
                    <Badge name="check" color={C.green} size={74} />
                  </div>
                </Panel>
              </Appear>
            );
          })}
        </div>

        {/* Celebratory confetti sparkles on Line 1 ("It really is that easy... right?") */}
        {f >= yayAt && !isWrong ? (
          <svg width={1920} height={820} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}>
            {Array.from({ length: 28 }).map((_, i) => {
              const t = clamp01((f - yayAt) / 36);
              const x0 = 960 + (random(`cx${i}`) - 0.5) * 1400;
              const y0 = 120 + random(`cy${i}`) * 500;
              const col = [C.green, C.yellow, C.hot, C.blue][i % 4];
              return <circle key={i} cx={x0 + Math.sin(t * 6 + i) * 30} cy={y0 - t * 60 + t * t * 140} r={6 + (i % 4) * 2} fill={col} opacity={(1 - t) * 0.9} />;
            })}
          </svg>
        ) : null}
      </div>

      {/* Line 2 HARD SLAM: WRONG. -> YOU LOSE CONTROL */}
      {isWrong ? (
        <div style={abs(0, 175, { width: 1920, display: "flex", flexDirection: "column", alignItems: "center", gap: 28 })}>
          <div style={{ transform: `scale(${pop(f, wrongAt, 10)}) rotate(-4deg)` }}>
            <div style={{ padding: "14px 52px", borderRadius: 20, background: C.red, color: "#FFFFFF", fontFamily: TIGHT, fontWeight: 800, fontSize: 104, letterSpacing: 3, boxShadow: `0 24px 80px ${C.red}88` }}>
              WRONG.
            </div>
          </div>
          <Appear at={wrongAt + 10} scale={0.78} dy={24}>
            <Panel glow={C.yellow} style={{ padding: "28px 48px", display: "flex", alignItems: "center", gap: 26, background: "rgba(12,13,18,0.96)" }}>
              <Badge name="lock" color={C.yellow} size={96} />
              <Title size={76} color={C.yellow}>you lose control</Title>
              <Emoji name="flushed" size={86} />
            </Panel>
          </Appear>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

export const Rates: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const bar = (i: number, cents: number, color: string, name: string, at: number, note: string, icon: string, noteColor: string) => {
    const h = 390 * (cents / 25) * prog(f, at, 30, Easing.out(Easing.cubic));
    const x = i ? 1060 : 600;
    return (
      <React.Fragment key={name}>
        <div style={abs(x, 665 - h, { width: 260, height: h, borderRadius: "18px 18px 0 0", background: `linear-gradient(180deg, ${color}, ${color}88)` })} />
        <div style={abs(x - 40, 665 - h - 98, { width: 340, textAlign: "center", opacity: prog(f, at + 10, 10), fontFamily: TIGHT, fontWeight: 800, fontSize: 76, color: C.text })}>
          ~<Counter to={cents} at={at} len={30} />¢<span style={{ fontSize: 34, color: C.muted }}>/h</span>
        </div>
        <Label size={34} color={C.text} weight={800} style={abs(x, 684, { width: 260, textAlign: "center", opacity: prog(f, at, 10) })}>{name}</Label>
        <Appear at={cue(2, i * 10)} style={abs(x - 60, 740, { width: 380, display: "flex", justifyContent: "center" })}>
          <Chip color={noteColor} size={24}><Icon name={icon} size={26} color={noteColor} />{note}</Chip>
        </Appear>
      </React.Fragment>
    );
  };
  return (
    <AbsoluteFill>
      <Appear at={0} style={abs(0, 74, { width: 1920, textAlign: "center" })}>
        <Label size={34} color={C.text} weight={700}>Same RTX 4090 · one host's numbers</Label>
      </Appear>
      <div style={abs(520, 665, { width: 980, height: 3, background: C.line2 })} />
      {bar(0, 25, C.blue, "Vast.ai", cue(0, 6), "you set the rate", "check", C.green)}
      {bar(1, 18, C.green, "Salad", cue(1, 2), "Salad sets the rate", "lock", C.yellow)}
      <Appear at={cue(2, 16)} scale={0.8} style={abs(1360, 390)}>
        <MemeBadge emoji="moneywings" text="−28% less" sub="Salad keeps a bigger slice" color={C.yellow} rot={4} emojiSize={56} />
      </Appear>
    </AbsoluteFill>
  );
};

// Tradeoff: clean 4-line choreography! Empty corner highlights on cue(2), 1s riser peaks on cue(3), Volcore lands right on cue(3)!
export const Tradeoff: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const X0 = 480;
  const Y0 = 86;
  const WW = 960;
  const HH = 610;
  const pt = (x: number, y: number) => ({ left: X0 + x * WW, top: Y0 + (1 - y) * HH });
  const dot = (x: number, y: number, color: string, name: string, at: number) => {
    const p = pt(x, y);
    return (
      <div style={abs(p.left - 28, p.top - 28, { transform: `scale(${pop(f, at)})` })}>
        <div style={{ width: 56, height: 56, borderRadius: 28, background: color, boxShadow: `0 0 30px ${color}` }} />
        <Label size={32} color={C.text} weight={800} style={{ position: "absolute", left: 72, top: 8, whiteSpace: "nowrap" }}>{name}</Label>
      </div>
    );
  };
  const corner = prog(f, cue(2), 18, inOut);
  const landed = f >= cue(3);
  const drop = landed ? pop(f, cue(3), 16) : 0;
  const v = pt(0.76, 0.78);
  const pulse = 0.5 + 0.5 * Math.sin(f / 4);

  return (
    <AbsoluteFill>
      <ScreenFlash at={cue(3)} color={C.accent} maxOpacity={0.26} len={10} />

      {/* Top-Right "empty corner" quadrant highlight box */}
      <div
        style={abs(X0 + WW / 2 + 10, Y0 + 6, {
          width: WW / 2 - 14,
          height: HH / 2 - 14,
          background: landed ? `radial-gradient(circle at 50% 50%, ${C.accent}55, ${C.accent}14 70%)` : `radial-gradient(circle at 50% 50%, ${C.accent}30, transparent 72%)`,
          border: `3px ${landed ? "solid" : "dashed"} ${C.accent}`,
          opacity: corner,
          borderRadius: 24,
          boxShadow: landed ? `0 0 50px ${C.accent}44` : "none",
        })}
      />

      <svg width={1920} height={1080} style={{ position: "absolute", pointerEvents: "none" }}>
        <line x1={X0} y1={Y0 + HH} x2={X0 + WW} y2={Y0 + HH} stroke={C.line2} strokeWidth={4} />
        <line x1={X0} y1={Y0 + HH} x2={X0} y2={Y0} stroke={C.line2} strokeWidth={4} />
        <line x1={X0 + WW / 2} y1={Y0} x2={X0 + WW / 2} y2={Y0 + HH} stroke={C.line} strokeWidth={2} strokeDasharray="8 10" />
        <line x1={X0} y1={Y0 + HH / 2} x2={X0 + WW} y2={Y0 + HH / 2} stroke={C.line} strokeWidth={2} strokeDasharray="8 10" />
      </svg>

      <Label size={30} color={C.muted} weight={700} style={abs(X0 + WW - 360, Y0 + HH + 18, { width: 360, textAlign: "right" })}>easy to set up →</Label>
      <Label size={30} color={C.muted} weight={700} style={abs(X0 - 330, Y0 + 180, { width: 300, textAlign: "right" })}>you're in<br />control ↑</Label>

      {dot(0.16, 0.78, C.blue, "Vast.ai", cue(0, 6))}
      {dot(0.68, 0.22, C.green, "Salad", cue(0, 26))}

      {/* Warning chip neatly inside bottom-left quadrant — ZERO collision with Salad! */}
      <Appear at={cue(1)} style={abs(X0 + 26, Y0 + HH / 2 + 95, { width: 430 })}>
        <Panel glow={C.yellow} style={{ padding: "16px 22px", borderRadius: 18, display: "flex", alignItems: "center", gap: 14 }}>
          <Icon name="warn" size={32} color={C.yellow} />
          <Label size={22} color={C.yellow} weight={700}>both run a stranger's code on your daily PC</Label>
        </Panel>
      </Appear>

      {/* Center of Top-Right quadrant: pulsing "?" on cue(2) -> Volcore logo slam on cue(3)! */}
      <div style={abs(v.left - 150, v.top - 96, { width: 300, display: "flex", flexDirection: "column", alignItems: "center", opacity: corner })}>
        {landed ? (
          <>
            {[0, 1].map((k) => {
              const rr = prog(f, cue(3, k * 6), 28);
              return (
                <div
                  key={k}
                  style={abs(150 - 140 * rr, 46 - 140 * rr, {
                    width: 280 * rr,
                    height: 280 * rr,
                    borderRadius: "50%",
                    border: `4px solid ${C.accent}`,
                    opacity: 1 - rr,
                    pointerEvents: "none",
                  })}
                />
              );
            })}
            <div style={{ transform: `scale(${drop})`, boxShadow: `0 0 40px ${C.accent}88`, borderRadius: 22 }}>
              <Logo size={92} />
            </div>
            <Title size={44} style={{ marginTop: 12 }}>Volcore</Title>
            <Appear at={cue(3, 6)} dy={10} style={{ marginTop: 8 }}>
              <Chip color={C.green} size={20}>easy app + full control</Chip>
            </Appear>
          </>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 18 }}>
            <Title size={108} color={C.accent} style={{ transform: `scale(${0.95 + 0.1 * pulse})` }}>?</Title>
            <Chip color={C.accent} size={20} style={{ marginTop: 8 }}>THE EMPTY CORNER</Chip>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

// HostApp: ONE BIG CENTERED WINDOW! NO redundant "Your hard caps" side box, NO overlapping 2nd box,
// pixel-perfect highlight rects derived directly from the 2440×1560 screenshots!
export const HostApp: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const resBlend = prog(f, cue(2), 12);
  const setBlend = prog(f, cue(3), 12);
  const paused = f >= cue(3, 22);
  const outFade = (a: number, b: number) => prog(f, a, 10) * (1 - prog(f, b, 8));

  // Inner image box is 1140×729 (exact 2440:1560 aspect ratio -> ZERO cropping -> pixel-perfect overlays!).
  // Scale factor s = 1140 / 2440 = 0.467213.
  const W_IN = 1140;
  const H_IN = 729;
  const sc = (px: number) => Math.round(px * (W_IN / 2440));

  return (
    <AbsoluteFill>
      {/* ONE BIG CENTERED Volcore Host window */}
      <Appear at={cue(0)} scale={0.95} style={abs((1920 - W_IN) / 2, 36)}>
        <Win title="Volcore Host · Windows" logo w={W_IN} h={H_IN + 54} glow={paused ? C.yellow : C.accent}>
          <div style={{ position: "relative", width: W_IN, height: H_IN, background: "#080A0F", overflow: "hidden" }}>
            <Img src={staticFile("explainer/refs/app_overview.png")} style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", display: "block", opacity: 1 - resBlend }} />
            <Img src={staticFile("explainer/refs/app_resources.png")} style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", display: "block", opacity: resBlend * (1 - setBlend) }} />
            <Img src={staticFile("explainer/refs/app_settings.png")} style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", display: "block", opacity: setBlend }} />

            {/* Line 1: lighthearted non-overlapping pills tucked cleanly into the blank bottom area of Overview */}
            {f >= cue(1) && f < cue(2) + 8 ? (
              <div style={abs(sc(520), sc(1320), { width: sc(1840), display: "flex", justifyContent: "space-between", alignItems: "center", opacity: outFade(cue(1), cue(2)) })}>
                {["Keep Windows", "No router wrestling", "Connects itself"].map((txt, i) => (
                  <Appear key={txt} at={cue(1, 6 + i * 8)} scale={0.85} dy={14}>
                    <Chip color={C.green} size={22} style={{ background: "rgba(10,14,20,0.94)", boxShadow: `0 8px 24px rgba(0,0,0,0.5)` }}>
                      <Icon name="check" size={24} color={C.green} stroke={3} />
                      {txt}
                    </Chip>
                  </Appear>
                ))}
              </div>
            ) : null}

            {/* Line 2: EXACT pixel-locked highlight borders over the real CPU, Memory, and GPU cards in app_resources.png */}
            {f >= cue(2) && f < cue(3) + 8 ? (
              <div style={{ opacity: outFade(cue(2), cue(3)) }}>
                {/* CPU card: 520..1424, 266..636 */}
                <div style={abs(sc(520), sc(266), { width: sc(904), height: sc(370), borderRadius: 14, border: `3px solid ${C.accent}`, boxShadow: `0 0 28px ${C.accent}66`, transform: `scale(${pop(f, cue(2, 4), 12)})` })} />
                {/* Memory card: 1456..2360, 266..636 */}
                <div style={abs(sc(1456), sc(266), { width: sc(904), height: sc(370), borderRadius: 14, border: `3px solid ${C.blue}`, boxShadow: `0 0 28px ${C.blue}66`, transform: `scale(${pop(f, cue(2, 14), 12)})` })} />
                {/* GPU & Temp limit card: 520..1424, 666..1018 */}
                <div style={abs(sc(520), sc(666), { width: sc(904), height: sc(352), borderRadius: 14, border: `3px solid ${C.yellow}`, boxShadow: `0 0 28px ${C.yellow}66`, transform: `scale(${pop(f, cue(2, 24), 12)})` })} />
              </div>
            ) : null}

            {/* Line 3: EXACT highlight on "Pause during fullscreen apps" in app_settings.png + clean game-paused toast */}
            {f >= cue(3) ? (
              <>
                <div
                  style={abs(sc(548), sc(392), {
                    width: sc(848),
                    height: sc(114),
                    borderRadius: 12,
                    border: `3px solid ${paused ? C.yellow : C.green}`,
                    boxShadow: `0 0 32px ${paused ? C.yellow : C.green}88`,
                    opacity: prog(f, cue(3, 6), 10),
                  })}
                />
                {paused ? (
                  <div style={abs(sc(1456), sc(1062), { transform: `scale(${pop(f, cue(3, 22), 12)})` })}>
                    <Panel glow={C.yellow} style={{ padding: "12px 22px", borderRadius: 16, background: "rgba(12,13,18,0.96)", display: "flex", alignItems: "center", gap: 14 }}>
                      <Icon name="pad" size={32} color={C.yellow} />
                      <div>
                        <Label size={19} color={C.yellow} weight={800}>FULLSCREEN GAME DETECTED</Label>
                        <Label size={17} color={C.text} weight={700}>Sharing paused automatically</Label>
                      </div>
                    </Panel>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </Win>
      </Appear>
    </AbsoluteFill>
  );
};

// Boxes: 5 campfire-story security lines!
export const Boxes: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const box = (x: number, y: number, w: number, h: number, at: number, color: string, label: string, sub?: string) => {
    const p = prog(f, at, 18);
    return (
      <div style={abs(x, y, { width: w, height: h, borderRadius: 30, border: `3px solid ${color}`, background: `${color}10`, opacity: p, transform: `scale(${lerp(1.08, 1, p)})`, boxSizing: "border-box", padding: "18px 26px" })}>
        <Label size={28} color={color} weight={800}>{label}</Label>
        {sub ? <Label size={22}>{sub}</Label> : null}
      </div>
    );
  };
  const drives = ["C:", "D:", "E:"];
  const threat = f >= cue(1);
  const isolated = f >= cue(2);
  const blockD = f >= cue(3, 10);
  const jobColor = isolated ? C.accent : C.red;
  const menaceShake = threat && !isolated ? Math.sin(f * 1.4) * 5 : 0;

  return (
    <AbsoluteFill>
      {box(170, 68, 1410, 720, cue(0), C.muted, "Your Windows PC")}
      {box(490, 168, 920, 560, cue(2), C.blue, "Volcore VM", "WSL2 · separate Linux")}
      {box(690, 298, 520, 330, cue(3), C.accent, "Locked-down container", "no shell, RAM-only scratch")}

      <div style={abs(845 + menaceShake, 456, { transform: `scale(${pop(f, cue(1), 12)})` })}>
        <div style={{ width: 210, height: 96, borderRadius: 20, background: jobColor, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, boxShadow: `0 0 ${32 + 16 * Math.sin(f / 6)}px ${jobColor}` }}>
          {!isolated ? <Emoji name="skull" size={44} /> : <Icon name="lock" size={32} color={C.bg} stroke={2.5} />}
          <Label size={26} color={C.bg} weight={800}>{isolated ? "sandboxed" : "sketchy code"}</Label>
        </div>
      </div>

      {drives.map((d, i) => (
        <Appear key={d} at={cue(0, 12 + i * 5)} dx={-20} dy={0} style={abs(220, 255 + i * 140)}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <Badge name="drive" color={blockD ? C.red : C.muted} size={84} />
            <Label size={30} color={C.text} weight={800}>{d}</Label>
          </div>
        </Appear>
      ))}

      <svg width={1920} height={1080} style={{ position: "absolute", pointerEvents: "none" }}>
        {drives.map((d, i) => (
          <line key={d} x1={370} y1={297 + i * 140} x2={490} y2={297 + i * 140} stroke={C.red} strokeWidth={4} strokeDasharray="8 8" opacity={prog(f, cue(3, 6 + i * 4), 8)} />
        ))}
        <line x1={1210} y1={358} x2={1615} y2={160} stroke={C.dim} strokeWidth={4} strokeDasharray="8 10" opacity={prog(f, cue(4), 12)} />
        <line x1={1210} y1={568} x2={1615} y2={670} stroke={C.red} strokeWidth={4} strokeDasharray="8 10" opacity={prog(f, cue(4, 14), 12)} />
      </svg>

      <Appear at={cue(3, 14)} style={abs(220, 686)}>
        <Chip color={C.red} solid size={28}>Windows drives a job can see: 0</Chip>
      </Appear>
      <Appear at={cue(4)} style={abs(1615, 118)}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Badge name="globe" color={C.muted} size={68} />
          <Label size={22} style={{ width: 175 }}>internet: off by default</Label>
        </div>
      </Appear>
      <Appear at={cue(4, 14)} style={abs(1615, 628)}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Badge name="router" color={C.red} size={68} />
          <Label size={22} color={C.red} style={{ width: 175 }}>home network: blocked</Label>
        </div>
      </Appear>
    </AbsoluteFill>
  );
};

const GATES = [
  ["Signature", "Ed25519, keys built into the app"],
  ["Manifest", "pinned image, offer < 10 min old"],
  ["Host limits", "too big is declined"],
  ["Replay", "each job ID runs once"],
  ["VM integrity", "security files match the build"],
];

export const Gates: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const start = cue(1);
  const per = 22;
  const x0 = 140;
  const gx = (i: number) => 330 + i * 300;
  const tokenX = (() => {
    if (f < start) return x0;
    const k = (f - start) / per;
    const i = Math.floor(k);
    const t = k - i;
    const from = i === 0 ? x0 : gx(i - 1) + 60;
    const to = i < 5 ? gx(i) + 60 : 1780;
    return lerp(from, to, inOut(clamp01(t * 1.6)));
  })();
  const passed = (i: number) => f >= start + (i + 1) * per - 4;
  return (
    <AbsoluteFill>
      {GATES.map(([n, d], i) => {
        const ok = passed(i);
        return (
          <Appear key={n} at={cue(0, i * 5)} dy={40} style={abs(gx(i) - 60, 220)}>
            <div style={{ width: 240, height: 420, borderRadius: 26, border: `3px solid ${ok ? C.green : C.line2}`, background: ok ? `${C.green}14` : C.panel, boxSizing: "border-box", padding: 22, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
              <div>
                <Label size={22} color={ok ? C.green : C.muted} weight={800}>GATE {i + 1}</Label>
                <Title size={36} style={{ marginTop: 8 }}>{n}</Title>
              </div>
              <div style={{ alignSelf: "center", transform: `scale(${ok ? pop(f, start + (i + 1) * per - 4, 12) : 1})` }}>
                <Badge name={ok ? "check" : "lock"} color={ok ? C.green : C.dim} size={84} />
              </div>
              <Label size={20}>{d}</Label>
            </div>
          </Appear>
        );
      })}
      <div style={abs(tokenX - 50, 690, { opacity: prog(f, cue(0, 20), 10) })}>
        <div style={{ width: 100, height: 56, borderRadius: 14, background: C.accent, display: "grid", placeItems: "center", boxShadow: `0 0 26px ${C.accent}` }}>
          <Label size={24} color={C.bg} weight={800}>job</Label>
        </div>
      </div>
      <div style={abs(140, 718, { width: 1640, height: 3, background: C.line, zIndex: -1 })} />
      <Appear at={start + 5 * per} style={abs(1530, 110)}>
        <Chip color={C.green} solid size={28}>launch in the sandbox</Chip>
      </Appear>
    </AbsoluteFill>
  );
};

// SaladHandoff: reframed around solving early supply > demand idle gaps!
export const SaladHandoff: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const { dur } = useScene();
  const t0 = cue(1, 4);
  const len = Math.max(40, dur - t0 - 24);
  const ph = prog(f, t0, len, (t) => t);
  const X0 = 360;
  const WW = 1300;
  const seg = (y: number, a: number, b: number, color: string, label: string) => {
    const e = Math.min(b, ph);
    if (e <= a) return null;
    return (
      <div style={abs(X0 + a * WW, y, { width: (e - a) * WW, height: 80, borderRadius: 16, background: `${color}33`, border: `3px solid ${color}`, boxSizing: "border-box", display: "flex", alignItems: "center", paddingLeft: 20, overflow: "hidden" })}>
        <Label size={25} color={color} weight={800} style={{ whiteSpace: "nowrap" }}>{label}</Label>
      </div>
    );
  };
  const mark = (x: number, text: string, color: string) => (
    <Appear at={t0 + x * len} style={abs(X0 + x * WW - 130, 580, { width: 260, textAlign: "center" })}>
      <div style={{ width: 3, height: 38, background: color, margin: "0 auto 10px" }} />
      <Label size={22} color={color} weight={800}>{text}</Label>
    </Appear>
  );
  return (
    <AbsoluteFill>
      <Appear at={cue(0)} style={abs(0, 86, { width: 1920, textAlign: "center" })}>
        <Title size={60}>More supply than demand early on?</Title>
        <Label size={28} color={C.green} weight={700} style={{ marginTop: 10 }}>Built-in Salad backup keeps your GPU earning between Volcore jobs</Label>
      </Appear>
      <Label size={30} color={C.text} weight={800} style={abs(130, 305)}>Salad</Label>
      <Label size={30} color={C.text} weight={800} style={abs(130, 455)}>Volcore</Label>
      <div style={abs(X0, 285, { width: WW, height: 2, background: C.line })} />
      <div style={abs(X0, 435, { width: WW, height: 2, background: C.line })} />
      {seg(290, 0, 0.34, C.green, "Salad fills the idle gap")}
      {seg(440, 0.37, 0.66, C.accent, "Volcore job lands!")}
      {seg(290, 0.69, 1, C.green, "Salad resumes automatically")}
      {mark(0.35, "Salad paused", C.yellow)}
      {mark(0.67, "Salad back on", C.green)}
      <div style={abs(X0 + ph * WW, 255, { width: 4, height: 300, background: C.text, opacity: ph > 0 && ph < 1 ? 0.8 : 0 })} />
    </AbsoluteFill>
  );
};

export const Billing: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const hold = prog(f, cue(0, 8), 24, inOut);
  const use = prog(f, cue(1, 6), 30, inOut);
  const back = prog(f, cue(1, 40), 26, inOut);
  const used = 0.18;
  return (
    <AbsoluteFill>
      <Appear at={cue(0)} style={abs(300, 110)}>
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <Badge name="user" color={C.blue} size={84} />
          <Title size={60}>A renter runs a GPU job</Title>
        </div>
        <Label size={28} style={{ marginTop: 14 }}>GPU rate on the server today: $0.50 an hour · time limit 4 hours</Label>
      </Appear>
      <div style={abs(300, 350, { width: 1320 })}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <Label size={30} color={C.text} weight={800}>Held when a host accepts</Label>
          <Label size={30} color={C.yellow} weight={800}>$2.00</Label>
        </div>
        <div style={{ position: "relative", height: 70, borderRadius: 18, background: "rgba(255,255,255,0.06)", marginTop: 16, overflow: "hidden" }}>
          <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${hold * (1 - back * (1 - used)) * 100}%`, background: `${C.yellow}55`, borderRight: `3px solid ${C.yellow}` }} />
          <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${use * used * 100}%`, background: C.accent }} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 30 }}>
          <Appear at={cue(1, 6)}>
            <Label size={30} color={C.text} weight={800}>Ran 43 minutes → charged <span style={{ color: C.hot }}>$0.36</span></Label>
          </Appear>
          <Appear at={cue(1, 40)}>
            <Chip color={C.green} size={28}><Icon name="arrow" size={28} color={C.green} style={{ transform: "rotate(180deg)" }} />$1.64 back to the renter</Chip>
          </Appear>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// Honest: 1.0 launch transparency + smaller ~1% cut vs Salad + effortless 3-step setup vs Vast.ai!
export const Honest: React.FC = () => {
  const f = useCurrentFrame();
  const cue = useCue();
  const cutAnim = prog(f, cue(3, 6), 28, Easing.out(Easing.cubic));
  return (
    <AbsoluteFill>
      {/* Top launch banner */}
      <Appear at={cue(0)} style={abs(160, 62, { width: 1600, display: "flex", justifyContent: "space-between", alignItems: "center" })}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <Logo size={76} />
          <div>
            <Title size={58}>Volcore 1.0 · Straight Talk</Title>
            <Label size={24} color={C.muted}>No fake income claims — here's where things actually stand</Label>
          </div>
        </div>
        <Appear at={cue(1, 4)} scale={0.85}>
          <Chip color={C.accent} solid size={24}>BETA → 1.0 LAUNCH</Chip>
        </Appear>
      </Appear>

      {/* Line 1: payouts going live soon */}
      <Appear at={cue(1)} dy={18} style={abs(160, 188, { display: "flex", gap: 18 })}>
        <Chip color={C.yellow} size={23}><Icon name="clock" size={24} color={C.yellow} />Payouts going live soon</Chip>
        <Chip color={C.muted} size={23}><Icon name="warn" size={24} color={C.muted} />Full real-world earnings data coming as 1.0 launches</Chip>
      </Appear>

      {/* Left card (Line 2-3): Tiny ~1% platform cut vs Salad */}
      <Appear at={cue(2)} scale={0.94} style={abs(160, 276)}>
        <Panel glow={f >= cue(3) ? C.green : undefined} style={{ width: 760, height: 470, padding: 38, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <Label size={22} color={C.green} weight={800}>VS SALAD · PLATFORM CUT</Label>
              <Chip color={C.green} size={21}>way smaller cut</Chip>
            </div>
            <Title size={44} style={{ marginTop: 10 }}>Keep almost everything</Title>
          </div>

          <div style={{ display: "grid", gap: 26 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
                <Label size={24} color={C.muted} weight={700}>Salad</Label>
                <Label size={24} color={C.yellow} weight={800}>bigger platform cut</Label>
              </div>
              <div style={{ height: 34, borderRadius: 12, background: "rgba(255,255,255,0.07)", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${28 * cutAnim}%`, background: C.yellow, borderRadius: 12 }} />
              </div>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
                <Label size={26} color={C.text} weight={800}>Volcore (target)</Label>
                <Label size={32} color={C.green} weight={800}>~1% cut</Label>
              </div>
              <div style={{ height: 34, borderRadius: 12, background: "rgba(255,255,255,0.07)", overflow: "hidden", display: "flex" }}>
                <div style={{ height: "100%", width: `${Math.max(2, 3.5 * cutAnim)}%`, background: C.accent }} />
                <div style={{ height: "100%", width: `${96.5 * cutAnim}%`, background: `${C.green}44`, display: "flex", alignItems: "center", paddingLeft: 16 }}>
                  <Label size={20} color={C.green} weight={800}>~99% stays with you</Label>
                </div>
              </div>
            </div>
          </div>

          <Label size={21} color={C.muted}>Target fee (~1%, finalizing for 1.0 payouts)</Label>
        </Panel>
      </Appear>

      {/* Right card (Line 4): Effortless 3-step setup vs Vast.ai */}
      <Appear at={cue(4)} scale={0.94} style={abs(980, 276)}>
        <Panel glow={C.accent} style={{ width: 780, height: 470, padding: 38, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <Label size={22} color={C.hot} weight={800}>VS VAST.AI · SETUP</Label>
              <Emoji name="salute" size={48} />
            </div>
            <Title size={44} style={{ marginTop: 4 }}>Zero setup headache</Title>
          </div>

          <div style={{ display: "grid", gap: 16 }}>
            {["Download Volcore Host", "Sign in on Windows", "Click Start"].map((step, i) => (
              <Appear key={step} at={cue(4, 6 + i * 9)} dx={-24} dy={0}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 22px", borderRadius: 16, background: `${C.green}14`, border: `2px solid ${C.green}55` }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                    <div style={{ width: 38, height: 38, borderRadius: 10, background: C.green, color: C.bg, fontFamily: INTER, fontWeight: 800, fontSize: 22, display: "grid", placeItems: "center" }}>{i + 1}</div>
                    <Label size={26} color={C.text} weight={800}>{step}</Label>
                  </div>
                  <Icon name="check" size={30} color={C.green} stroke={3} />
                </div>
              </Appear>
            ))}
          </div>

          <Label size={21} color={C.muted}>No Ubuntu · No BIOS diving · No port forwarding</Label>
        </Panel>
      </Appear>
    </AbsoluteFill>
  );
};
