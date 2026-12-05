"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

/*
 * Home page: follows one rented job from a sleeping home GPU, through the five checks,
 * into the sandbox, past the Salad handoff, to the bill. Figures come from SECURITY.md,
 * server/app.js (rates) and sandbox/tests/e2e.py (egress probes).
 */

type Scenario = "honest" | "forged" | "unpinned" | "big" | "replay" | "tamper";
type RigState = "idle" | "offer" | "running" | "done";

const COPY = {
  rig: { idle: "Idle · owner asleep", offer: "Signed offer received", running: "Job running in sandbox", done: "Done · scratch wiped" } as Record<RigState, string>,
  pass: [
    "signature ok · Ed25519 over volcore-job-v1",
    "manifest ok · image pinned @sha256 · offer 41 s old",
    "fits host limits · 1 GPU · 8 GB of 16 GB RAM allowed",
    "job id never seen here · recorded",
    "VM integrity ok · every hash matches this build",
  ],
  fail: {
    forged: "signature matches no built-in key · declined",
    unpinned: 'image "pytorch:latest" has no @sha256 digest · declined',
    big: "asks for 32 GB RAM, owner allows 16 GB · declined, not squeezed",
    replay: "job id already ran on this machine · declined",
    tamper: "VM file hash differs from the app build · blocked, host quarantined for review",
  } as Record<Exclude<Scenario, "honest">, string>,
  launch: "all five gates passed · launching in the Volcore VM, no shell",
  incoming: "offer arrived over WSS · ",
  layers: [
    { t: "Your Windows PC", i: ["Your files, programs and LAN stay out of reach", "The job can only use what you shared", "Nothing needs admin rights"] },
    { t: "Volcore VM · WSL2", i: ["No Windows drives mounted", "Interop off: a job cannot launch .exe files", "Hashes checked before every job", "Opening a shell in it stops jobs and reports tampering"] },
    { t: "Podman container", i: ["All capabilities dropped, no new privileges", "Read-only root filesystem", "Container root is an unprivileged user", "Memory, CPU, PID and wall-clock limits"] },
    { t: "RAM scratch · /work + /out", i: ["Renter files never touch your disk", "Wiped the moment the job ends", "Output: plain files only, 50 files, 2 MiB max"] },
  ],
  probes: [
    ["1.1.1.1:443", "public internet", "allow"],
    ["host-pc:445", "your PC (SMB)", "block"],
    ["192.168.0.1:80", "your router", "block"],
    ["10.213.0.1:22", "private range", "block"],
    ["169.254.169.254:80", "cloud metadata", "block"],
    ["aspmx.l.google.com:25", "SMTP", "block"],
    ["smtp.gmail.com:587", "SMTP", "block"],
  ] as const,
};

const SCENARIOS: { id: Scenario; key: string; label: string }[] = [
  { id: "honest", key: "✓", label: "Honest job" },
  { id: "forged", key: "1", label: "Forged signature" },
  { id: "unpinned", key: "2", label: "Unpinned image" },
  { id: "big", key: "3", label: "Too big for this PC" },
  { id: "replay", key: "4", label: "Replayed job" },
  { id: "tamper", key: "5", label: "Tampered VM" },
];

const GATES = [
  ["Signature", "Ed25519, checked against keys built into the app."],
  ["Manifest", "Allowed runtimes only, digest-pinned image, offer under 10 min old."],
  ["Host limits", "Your CPU, RAM, GPU, and network caps. If a job asks for more, it's declined."],
  ["Replay", "Each job ID runs once. Old offers are rejected."],
  ["VM integrity", "SHA-256 of every security file must match this build."],
];

const FAIL_AT: Record<Scenario, number> = { honest: -1, forged: 0, unpinned: 1, big: 2, replay: 3, tamper: 4 };
const RATE = { gpu: 0.5, cpu: 0.1 };

function Logo({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#13141b" />
      <circle cx="32" cy="16" r="6.5" fill="#d0614a" />
      <path d="M25 24 H39 L52 50 H12 Z" fill="#e85d3a" />
      <path d="M25 24 H39 L37 28 L34.5 25.5 L32 29 L29.5 25.5 L27 28 Z" fill="#f0704e" />
    </svg>
  );
}

function Fan({ cx, id }: { cx: number; id: string }) {
  const cy = 163;
  return (
    <g className="fan" id={id}>
      {Array.from({ length: 9 }, (_, i) => (
        <path key={i} className="blade" d={`M${cx} ${cy} q 22 -30 6 -64 q -26 18 -6 64 z`} transform={`rotate(${i * 40} ${cx} ${cy})`} />
      ))}
    </g>
  );
}

export function JobJourney() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = root) => r.querySelector(s) as T;
    const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = root) => Array.from(r.querySelectorAll(s)) as T[];
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timers = new Set<number>();
    const observers: IntersectionObserver[] = [];
    const cleanups: (() => void)[] = [];
    let alive = true;
    let raf = 0;
    const later = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => { timers.delete(id); if (alive) fn(); }, ms);
      timers.add(id);
    };
    const sleep = (ms: number) => new Promise<void>((r) => later(r, ms));
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement | Window, ev: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      el.addEventListener(ev, fn as EventListener);
      cleanups.push(() => el.removeEventListener(ev, fn as EventListener));
    };
    const onView = (el: Element, fn: () => void, threshold = 0.35) => {
      const o = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { o.disconnect(); fn(); } }), { threshold });
      o.observe(el);
      observers.push(o);
    };

    /* reveal */
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.12 });
    observers.push(io);
    $$(".reveal").forEach((el) => (reduced ? el.classList.add("in") : io.observe(el)));

    /* hero rig */
    const rig = $("#rig");
    const order: RigState[] = ["idle", "offer", "running", "done"];
    const fans = $$(".fan", rig);
    const fanSpeeds: Record<RigState, number> = {
      idle: 360 / 7,
      offer: 360 / 2.4,
      running: 360 / 0.55,
      done: 360 / 3.2,
    };
    let fanAngle = 0;
    let fanSpeed = fanSpeeds.idle;
    let targetFanSpeed = fanSpeeds.idle;
    let fanLastTime = performance.now();
    if (!reduced) {
      const tickFan = (now: number) => {
        if (!alive) return;
        const dt = Math.min((now - fanLastTime) / 1000, 0.1);
        fanLastTime = now;
        fanSpeed += (targetFanSpeed - fanSpeed) * (1 - Math.exp(-4.5 * dt));
        fanAngle = (fanAngle + fanSpeed * dt) % 360;
        const t = `rotate(${fanAngle}deg)`;
        fans.forEach((f) => { f.style.transform = t; });
        requestAnimationFrame(tickFan);
      };
      const fanRaf = requestAnimationFrame(tickFan);
      cleanups.push(() => cancelAnimationFrame(fanRaf));
    }
    let rigI = 0;
    const setRig = (s: RigState) => {
      rig.dataset.state = s;
      $("#rigStatus").textContent = COPY.rig[s];
      targetFanSpeed = fanSpeeds[s];
      $$(".steps span", rig).forEach((sp, i) => sp.classList.toggle("on", i <= order.indexOf(s)));
    };
    if (reduced) setRig("running");
    else {
      setRig("idle");
      const dwell: Record<RigState, number> = { idle: 2600, offer: 1700, running: 3600, done: 1700 };
      const loop = () => later(() => { rigI = (rigI + 1) % 4; setRig(order[rigI]); loop(); }, dwell[order[rigI]]);
      loop();
    }

    /* gates */
    const track = $("#track"), packet = $("#packet"), rail = $("#rail"), railFill = $("#railFill"), con = $("#console");
    const gates = $$(".gate", track);
    const dots = gates.map((g) => $(".dot", g));
    let runId = 0, vertical = false, lastPos = -1;
    const centers = () => {
      const tr = track.getBoundingClientRect();
      return dots.map((d) => { const r = d.getBoundingClientRect(); return { x: r.left - tr.left + r.width / 2, y: r.top - tr.top + r.height / 2 }; });
    };
    const placePacket = (i: number, instant = false) => {
      lastPos = i;
      const c = centers(), w = packet.offsetWidth;
      const x = i < 0 ? (vertical ? c[0].x : c[0].x - 70) : c[i].x;
      const y = i < 0 ? (vertical ? c[0].y - 40 : c[0].y) : c[i].y;
      if (instant) packet.style.transition = "none";
      packet.style.transform = `translate(${x - w / 2}px,${y - w / 2}px) rotate(45deg)`;
      if (instant) { void packet.offsetWidth; packet.style.transition = ""; }
      const frac = i <= 0 ? 0 : i / 5;
      railFill.style.transform = vertical ? `scaleY(${frac})` : `scaleX(${frac})`;
    };
    const layoutRail = () => {
      const c = centers();
      vertical = Math.abs(c[5].y - c[0].y) > Math.abs(c[5].x - c[0].x);
      rail.classList.toggle("vertical", vertical);
      rail.style.cssText = vertical
        ? `left:${c[0].x - 1.5}px;top:${c[0].y}px;height:${c[5].y - c[0].y}px;width:3px`
        : `left:${c[0].x}px;top:${c[0].y - 1.5}px;width:${c[5].x - c[0].x}px;height:3px`;
      placePacket(lastPos, true);
    };
    const log = (cls: string, text: string, n: number) => {
      const row = document.createElement("div");
      const t = document.createElement("span"); t.className = "t"; t.textContent = `+${(0.18 * n).toFixed(2)}s`;
      const m = document.createElement("span"); m.className = cls; m.textContent = text;
      row.append(t, m);
      con.appendChild(row);
      while (con.children.length > 7) con.removeChild(con.firstChild as Node);
    };
    const hex = (n: number) => Math.random().toString(16).slice(2, 2 + n);
    const run = async (s: Scenario, instant = false) => {
      const my = ++runId;
      gates.forEach((g) => g.classList.remove("pass", "fail", "check", "live"));
      packet.classList.remove("dead");
      con.textContent = "";
      $$("#scenarios .chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.s === s)));
      const failAt = FAIL_AT[s];
      const id = s === "replay" ? "job_7f3a…c21" : `job_${hex(4)}…${hex(3)}`;
      packet.style.opacity = "1";
      placePacket(-1, true);
      log("t", COPY.incoming + id, 0);
      if (!instant) await sleep(450);
      for (let i = 0; i < 5; i++) {
        if (my !== runId) return;
        placePacket(i, instant);
        gates[i].classList.add("check");
        if (!instant) await sleep(620);
        if (my !== runId) return;
        gates[i].classList.remove("check");
        if (i === failAt) {
          gates[i].classList.add("fail");
          packet.classList.add("dead");
          log("bad", COPY.fail[s as Exclude<Scenario, "honest">], i + 1);
          return;
        }
        gates[i].classList.add("pass");
        log("ok", COPY.pass[i], i + 1);
      }
      placePacket(5, instant);
      if (!instant) await sleep(450);
      if (my !== runId) return;
      gates[5].classList.add("live");
      log("go", COPY.launch, 6);
    };
    $$("#scenarios .chip").forEach((c) => on(c, "click", () => { void run(c.dataset.s as Scenario); }));
    on(window, "resize", layoutRail);
    const ro = new ResizeObserver(() => layoutRail());
    ro.observe(track);
    observers.push(ro as unknown as IntersectionObserver);
    cleanups.push(() => ro.disconnect());
    layoutRail();
    document.fonts?.ready.then(() => { if (alive) layoutRail(); });
    let gatesStarted = false;
    $$("#scenarios .chip").forEach((c) => on(c, "click", () => { gatesStarted = true; }));
    if (reduced) void run("honest", true);
    else onView($("#gates"), () => { if (!gatesStarted) void run("honest"); });

    /* sandbox layers */
    const layers = $$(".layer");
    let active = 2, userHover = false;
    const showLayer = (i: number) => {
      active = i;
      layers.forEach((l) => l.classList.toggle("on", Number(l.dataset.l) === i));
      const L = COPY.layers[i], info = $("#layerInfo");
      $("h3", info).textContent = L.t;
      const ul = $("ul", info);
      ul.textContent = "";
      L.i.forEach((t) => { const li = document.createElement("li"); li.textContent = t; ul.appendChild(li); });
    };
    layers.forEach((l) => {
      const pick = (e: Event) => { e.stopPropagation(); userHover = true; showLayer(Number(l.dataset.l)); };
      on(l, "mouseover", pick);
      on(l, "click", pick);
    });
    on($("#layers"), "mouseleave", () => { userHover = false; });
    showLayer(2);
    if (!reduced) {
      const cycle = () => later(() => { if (!userHover) showLayer((active + 1) % 4); cycle(); }, 3200);
      cycle();
    }
    const term = $("#term");
    const probeRow = (p: readonly string[]) => {
      const row = document.createElement("div");
      row.className = "term-row";
      const left = document.createElement("span");
      const a = document.createElement("span"); a.textContent = `connect ${p[0]}`;
      const who = document.createElement("span"); who.className = "who"; who.textContent = `· ${p[1]}`;
      left.append(a, who);
      const v = document.createElement("span"); v.className = `v ${p[2]}`; v.textContent = p[2] === "allow" ? "ALLOW" : "BLOCKED";
      row.append(left, v);
      term.appendChild(row);
    };
    if (reduced) COPY.probes.forEach(probeRow);
    else onView($("#cage"), () => {
      let probeI = 0;
      const tick = () => {
        if (probeI === 0) term.textContent = "";
        probeRow(COPY.probes[probeI]);
        probeI = (probeI + 1) % COPY.probes.length;
        later(tick, probeI === 0 ? 3200 : 520);
      };
      tick();
    }, 0.25);

    /* Salad handoff */
    const clip = $<SVGRectElement>("#clipRect"), ph = $<SVGGElement>("#playhead"), stages = $$(".stage", $("#stages"));
    const BOUNDS = [0, 250, 290, 350, 400, 790, 1000];
    const drawHandoff = (x: number) => {
      clip.setAttribute("width", String(x));
      ph.setAttribute("transform", `translate(${x},0)`);
      stages.forEach((s, i) => s.classList.toggle("on", x >= BOUNDS[i] && x < BOUNDS[i + 1] + (i === 5 ? 1 : 0)));
    };
    if (reduced) { drawHandoff(1000); ph.style.display = "none"; stages.forEach((s) => s.classList.add("on")); }
    else {
      drawHandoff(0);
      onView($("#handoff"), () => {
        const t0 = performance.now(), D_MS = 9000, HOLD = 1800;
        const frame = (now: number) => {
          if (!alive) return;
          const t = (now - t0) % (D_MS + HOLD);
          drawHandoff(Math.min(1000, (t / D_MS) * 1000));
          raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
      }, 0.3);
    }

    /* billing */
    let hw: keyof typeof RATE = "gpu";
    const limitEl = $<HTMLInputElement>("#limit"), runEl = $<HTMLInputElement>("#run");
    const cents = (v: number) => Math.floor(v * 100 + 1e-9) / 100;
    const money = (v: number) => `$${cents(v).toFixed(2)}`;
    const hm = (h: number) => {
      const m = Math.round(h * 60), H = Math.floor(m / 60), M = m % 60;
      return [H ? `${H} h` : "", M || !H ? `${M} m` : ""].filter(Boolean).join(" ");
    };
    const calc = () => {
      const rate = RATE[hw], limit = Number(limitEl.value), used = limit * (Number(runEl.value) / 100);
      const held = limit * rate, charged = Math.min(held, used * rate);
      $("#rateOut").textContent = `${money(rate)}/h`;
      $("#limitOut").textContent = hm(limit);
      $("#runOut").textContent = hm(used);
      $("#amtHeld").textContent = money(held);
      $("#amtCharged").textContent = money(charged);
      $("#amtReleased").textContent = money(held - cents(charged));
      $("#barHeld").style.width = "100%";
      $("#barCharged").style.width = `${held ? (charged / held) * 100 : 0}%`;
      $("#barReleased").style.width = `${held ? ((held - charged) / held) * 100 : 0}%`;
      limitEl.style.setProperty("--p", `${((limit - 0.5) / 7.5) * 100}%`);
      runEl.style.setProperty("--p", `${runEl.value}%`);
    };
    on(limitEl, "input", calc);
    on(runEl, "input", calc);
    $$("[data-hw]").forEach((b) => on(b, "click", () => {
      hw = b.dataset.hw as keyof typeof RATE;
      $$("[data-hw]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      calc();
    }));
    calc();

    return () => {
      alive = false;
      runId++;
      timers.forEach((id) => window.clearTimeout(id));
      observers.forEach((o) => o.disconnect());
      cleanups.forEach((fn) => fn());
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className="jj" ref={rootRef}>
      {/* ================= HERO ================= */}
      <section className="panel" id="hero">
        <div className="split">
          <div className="hero-copy reveal">
            <p className="kicker">Volcore · compute marketplace</p>
            <h1>Your GPU <mark>sleeps</mark> when you do.</h1>
            <p className="lede">
              Rent it out while you&apos;re away. Every job is <strong>signed</strong>, checked at <strong>five gates</strong>, and wiped from RAM as soon as it finishes.
            </p>
            <div className="hero-actions">
              <a className="btn" href="#gates">Follow one job <span className="arrow">↓</span></a>
              <Link className="btn ghost" href="/marketplace">Explore the marketplace</Link>
            </div>
            <div className="stats">
              <div className="stat"><b>$0.50</b><span>GPU rate per hour</span></div>
              <div className="stat"><b>5</b><span>checks before launch</span></div>
              <div className="stat"><b>0</b><span>Windows drives a job can see</span></div>
            </div>
          </div>
          <div className="rig reveal" id="rig" data-state="idle">
            <svg viewBox="0 0 560 330" role="img" aria-label="Illustrated graphics card">
              <ellipse className="core" cx="280" cy="170" rx="210" ry="90" />
              <rect className="packet-in" x="268" y="8" width="24" height="24" rx="6" />
              <g className="zz"><text x="470" y="70" fontSize="34">z</text><text x="490" y="52" fontSize="26">z</text><text x="506" y="38" fontSize="20">z</text></g>
              <rect className="pcb" x="20" y="58" width="520" height="210" rx="20" />
              <rect className="shroud" x="36" y="72" width="488" height="182" rx="14" />
              <rect className="ledbar" x="52" y="58" width="456" height="6" rx="3" />
              <g className="fingers">
                {[140, 160, 180, 200, 220, 240, 260, 290, 310, 330, 350, 370].map((x) => <rect key={x} x={x} y="268" width="14" height="22" rx="2" />)}
              </g>
              <circle className="fan-ring" cx="168" cy="163" r="74" />
              <Fan cx={168} id="fanA" />
              <circle className="hub" cx="168" cy="163" r="16" />
              <circle className="fan-ring" cx="392" cy="163" r="74" />
              <Fan cx={392} id="fanB" />
              <circle className="hub" cx="392" cy="163" r="16" />
            </svg>
            <div className="status"><i /><span id="rigStatus">{COPY.rig.idle}</span></div>
            <div className="steps" aria-hidden="true"><span /><span /><span /><span /></div>
          </div>
        </div>
        <div className="pageno">00 / 05</div>
      </section>

      {/* ================= GATES ================= */}
      <section className="panel" id="gates">
        <div className="head reveal">
          <p className="kicker">01 · The gates</p>
          <h2>Five gates before anything runs.</h2>
          <p className="lede">A job has to pass all five checks in order before it can run. Pick one to test:</p>
        </div>
        <div className="chips reveal" id="scenarios" role="group" aria-label="Job to send">
          {SCENARIOS.map((s) => (
            <button key={s.id} type="button" className="chip" data-s={s.id} aria-pressed={s.id === "honest"}>
              <span className="k">{s.key}</span>{s.label}
            </button>
          ))}
        </div>
        <div className="track reveal" id="track">
          <div className="rail" id="rail"><div className="rail-fill" id="railFill" /></div>
          {GATES.map(([name, detail], i) => (
            <div className="gate" key={name}><div className="dot">{i + 1}</div><h3>{name}</h3><p>{detail}</p></div>
          ))}
          <div className="gate vm"><div className="dot">▶</div><h3>Sandbox</h3><p>Runs with no shell in between. Commands stream in via tar.</p></div>
          <div className="packet" id="packet" />
        </div>
        <div className="console reveal" id="console" aria-live="polite" />
        <div className="pageno">01 / 05</div>
      </section>

      {/* ================= SANDBOX ================= */}
      <section className="panel" id="cage">
        <div className="head reveal">
          <p className="kicker">02 · The sandbox</p>
          <h2>Four layers between a job and your PC.</h2>
        </div>
        <div className="split">
          <div className="layers reveal" id="layers">
            <div className="layer l1" data-l="0"><div className="tag"><b>Your Windows PC</b><span>host</span></div>
              <div className="layer l2" data-l="1"><div className="tag"><b>Volcore VM</b><span>WSL2 · Debian</span></div>
                <div className="layer l3" data-l="2"><div className="tag"><b>Container</b><span>podman · crun</span></div>
                  <div className="layer l4" data-l="3"><div className="tag"><b>Scratch</b><span>RAM only</span></div>
                    <div className="ram-chip"><span>/work</span><span>/out</span><span>job.py</span></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="cage-side reveal">
            <div className="layer-info" id="layerInfo" aria-live="polite"><h3 /><ul /></div>
            <div className="term">
              <div className="term-bar"><i /><i /><i /><span>egress probe · real targets from the e2e suite</span></div>
              <div className="term-body" id="term" />
            </div>
            <p className="term-note">Network is off by default. Even with egress enabled, jobs can only reach the public internet, never your PC or local network.</p>
          </div>
        </div>
        <div className="pageno">02 / 05</div>
      </section>

      {/* ================= SALAD HANDOFF ================= */}
      <section className="panel" id="handoff">
        <div className="head reveal">
          <p className="kicker">03 · Salad backup · optional</p>
          <h2>No Volcore job? Salad fills the gap.</h2>
          <p className="lede">When Volcore has no job for your GPU, it starts your Salad app so the card keeps earning. When a Volcore job arrives, it stops Salad, waits for the GPU to clear, runs the job, then starts Salad again.</p>
        </div>
        <div className="split">
          <div className="chart-wrap reveal">
            <svg viewBox="0 0 1000 380" role="img" aria-label="GPU memory over time during a Salad to Volcore handoff">
              <defs><clipPath id="jjReveal"><rect id="clipRect" x="0" y="0" width="1000" height="380" /></clipPath></defs>
              <text x="0" y="18">GPU memory</text>
              <line className="axis" x1="0" y1="330" x2="1000" y2="330" />
              <line className="thresh" x1="0" y1="290" x2="1000" y2="290" />
              <text x="1000" y="282" textAnchor="end">1 GiB</text>
              <g className="ev">
                <line x1="250" y1="40" x2="250" y2="330" />
                <line x1="760" y1="40" x2="760" y2="330" />
              </g>
              <g clipPath="url(#jjReveal)">
                <path className="salad-fill" d="M0 330 L0 96 C60 88 120 104 180 92 C215 86 240 95 250 94 L270 94 C300 130 320 250 350 312 L350 330 Z" />
                <path className="salad" d="M0 96 C60 88 120 104 180 92 C215 86 240 95 250 94 L270 94 C300 130 320 250 350 312 L370 316" />
                <path className="vol-fill" d="M370 330 L370 316 C390 300 400 140 430 130 C520 118 600 138 700 124 C730 120 745 128 760 130 C775 200 785 300 800 316 L800 330 Z" />
                <path className="vol" d="M370 316 C390 300 400 140 430 130 C520 118 600 138 700 124 C730 120 745 128 760 130 C775 200 785 300 800 316" />
                <path className="salad" d="M800 316 L830 316 C860 280 880 120 910 98 C940 90 970 100 1000 94" />
              </g>
              <g id="playhead"><line className="ph" x1="0" y1="34" x2="0" y2="330" /><circle className="ph-dot" cx="0" cy="34" r="6" /></g>
              <text x="250" y="364" textAnchor="middle">offer</text>
              <text x="370" y="364" textAnchor="middle">&lt;1 GiB</text>
              <text x="760" y="364" textAnchor="middle">job ends</text>
            </svg>
            <div className="stage-row" id="stages">
              <div className="stage">Salad earning</div>
              <div className="stage">Job offer</div>
              <div className="stage">Salad closed</div>
              <div className="stage v">GPU under 1 GiB</div>
              <div className="stage v">Volcore job</div>
              <div className="stage">Salad back</div>
            </div>
          </div>
          <div className="facts reveal">
            <div className="fact hot"><b>90<small>s</small></b><span>to clear the GPU, or the job is declined. Safe, just less earned.</span></div>
            <div className="fact"><b>13.7<small>s</small></b><span>to stop Salad in a live test on the dev PC.</span></div>
            <div className="fact"><b>0.4<small>s</small></b><span>to start it again after the job.</span></div>
            <div className="fact"><b>0</b><span>admin prompts. No Windows service is touched.</span></div>
          </div>
        </div>
        <div className="pageno">03 / 05</div>
      </section>

      {/* ================= BILLING ================= */}
      <section className="panel" id="ledger">
        <div className="head reveal">
          <p className="kicker">04 · Billing</p>
          <h2>Pay only for the time a job runs.</h2>
          <p className="lede">We hold the max job cost when a host accepts, then settle for the actual runtime and release the rest.</p>
        </div>
        <div className="split">
          <div className="calc reveal">
            <div className="ctrl">
              <div className="ctrl-top"><span className="lbl">Hardware</span><output id="rateOut">$0.50/h</output></div>
              <div className="chips" role="group" aria-label="Hardware">
                <button type="button" className="chip" data-hw="gpu" aria-pressed="true">GPU</button>
                <button type="button" className="chip" data-hw="cpu" aria-pressed="false">CPU</button>
              </div>
            </div>
            <div className="ctrl">
              <div className="ctrl-top"><label htmlFor="limit">Time limit</label><output id="limitOut">4 h</output></div>
              <input type="range" id="limit" min="0.5" max="8" step="0.5" defaultValue="4" />
            </div>
            <div className="ctrl">
              <div className="ctrl-top"><label htmlFor="run">Actual runtime</label><output id="runOut">1 h 30 m</output></div>
              <input type="range" id="run" min="0" max="100" step="0.5" defaultValue="37.5" />
            </div>
            <div className="bars">
              <div className="bar-row"><span className="name">Held</span><div className="bar held"><i id="barHeld" /></div><span className="amt" id="amtHeld">$2.00</span></div>
              <div className="bar-row"><span className="name">Charged</span><div className="bar charged"><i id="barCharged" /></div><span className="amt" id="amtCharged">$0.75</span></div>
              <div className="bar-row"><span className="name">Released</span><div className="bar released"><i id="barReleased" /></div><span className="amt" id="amtReleased">$1.25</span></div>
            </div>
          </div>
          <div className="zero reveal">
            <h3>You&apos;re charged <span>$0</span> when</h3>
            <ul>
              <li>the host declines, or lets the offer expire</li>
              <li>the host never reports a result</li>
              <li>the host gets quarantined</li>
              <li>you cancel before the job starts</li>
            </ul>
            <p className="fine">Server rates: GPU $0.50/h, CPU $0.10/h. Alpha credits are granted by an operator. Cancelling a running job bills the time already used.</p>
          </div>
        </div>
        <div className="pageno">04 / 05</div>
      </section>

      {/* ================= FINE PRINT ================= */}
      <section className="panel" id="honest">
        <div className="split">
          <div className="head reveal" style={{ gap: "clamp(14px, 2.6vmin, 34px)" }}>
            <p className="kicker">05 · Current limits</p>
            <h2>What&apos;s not ready yet.</h2>
            <div className="limits">
              <div className="limit"><span className="n">01</span><h3>Community hosts can see a running job.</h3><p>The PC&apos;s owner controls the hypervisor. Volcore blocks casual snooping, not a determined owner. Keep secrets and private data off community hosts, or use verified hosts.</p></div>
              <div className="limit"><span className="n">02</span><h3>Payouts are built, not live yet.</h3><p>Stripe transfer code is tested against a mock, not a live Stripe account.</p></div>
              <div className="limit"><span className="n">03</span><h3>Credits come from an operator.</h3><p>Card top-ups aren&apos;t wired up yet.</p></div>
            </div>
          </div>
          <div className="signoff reveal">
            <Logo className="big" />
            <span className="badge"><i />Now in alpha · Windows</span>
            <p className="tagline">Idle GPUs, put to work.</p>
            <div className="hero-actions">
              <Link className="btn" href="/download">Download for Windows</Link>
              <Link className="btn ghost" href="/marketplace">Explore the marketplace</Link>
            </div>
            <p className="sources">Numbers from Volcore&apos;s security model, server code, and sandbox tests (Nov 2026).</p>
          </div>
        </div>
        <div className="pageno">05 / 05</div>
      </section>
    </div>
  );
}
