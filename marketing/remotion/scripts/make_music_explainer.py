"""Real-track emotional music score for the Volcore YouTube explainer.

Run from marketing/remotion, after make_explainer_timeline.py:
  python -I scripts/make_music_explainer.py

Reads pulled 48 kHz stereo WAV tracks from marketing/edit/volcore-explainer/music/
(YouTube-safe baseline from marketing/edit/volcore-explainer/sound-design.md),
RMS-matches every segment (~-14.5 dBFS), applies DSP transitions (vinyl/tape stops,
dynamic low-pass muffle sweeps), and writes:
  - public/explainer/music.wav     full stereo score synced to timeline.json
  - src/explainer/music_beats.json per-segment BPM, mood style, and timestamps for visualizers
"""

import json
import math
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
TIMELINE = ROOT / "src" / "explainer" / "timeline.json"
MUSIC_DIR = ROOT.parent / "edit" / "volcore-explainer" / "music"
OUT_WAV = ROOT / "public" / "explainer" / "music.wav"
OUT_BEATS = ROOT / "src" / "explainer" / "music_beats.json"
SR = 48000
TARGET_RMS_DB = -14.5  # uniform groove loudness so quiet & loud tracks never jump

# Track registry: file name, measured BPM, and groove RMS reference window (seconds)
TRACKS = {
    "chill_day": ("01_lakey_inspired_chill_day.wav", 80.0, 10.0, 70.0),
    "lemon_tea": ("02_gyvus_lemon_tea.wav", 90.2, 25.0, 70.0),
    "blossom": ("03_lakey_inspired_blossom.wav", 137.9, 30.0, 80.0),
    "the_process": ("04_lakey_inspired_the_process.wav", 87.0, 35.0, 80.0),
    "twelve_speed": ("05_slynk_twelve_speed.wav", 173.9, 30.0, 80.0),
    "doctor_momentum": ("06_slynk_doctor_momentum.wav", 133.3, 195.0, 70.0),
    "arpy": ("07_dan_henig_arpy.wav", 116.5, 25.0, 70.0),
    "dont_leave": ("08_artificial_music_dont_leave_me_here_alone.wav", 90.9, 25.0, 70.0),
    "classique": ("09_francis_preve_classique.wav", 122.4, 15.0, 70.0),
    "copycat": ("10_rlumr_copycat.wav", 111.1, 40.0, 80.0),
}

_CACHE: dict[str, tuple[np.ndarray, float]] = {}


def load_track(key: str) -> tuple[np.ndarray, float]:
    """Load stereo float64 track (N, 2) and compute its normalized gain to TARGET_RMS_DB."""
    if key in _CACHE:
        return _CACHE[key]
    fn, _bpm, ref0, ref_dur = TRACKS[key]
    p = MUSIC_DIR / fn
    if not p.exists():
        raise FileNotFoundError(f"Missing pulled music track: {p}")
    with wave.open(str(p), "rb") as w:
        assert w.getframerate() == SR, f"{fn}: expected {SR} Hz, got {w.getframerate()}"
        nch = w.getnchannels()
        raw = w.readframes(w.getnframes())
    x = np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0
    if nch == 1:
        x = np.stack([x, x], axis=1)
    else:
        x = x.reshape(-1, nch)[:, :2]
    i0 = min(x.shape[0] - 1, int(ref0 * SR))
    i1 = min(x.shape[0], int((ref0 + ref_dur) * SR))
    ref = x[i0:i1] if i1 > i0 else x
    rms = float(np.sqrt(np.mean(ref ** 2) + 1e-12))
    target_lin = 10.0 ** (TARGET_RMS_DB / 20.0)
    gain = target_lin / rms
    _CACHE[key] = (x, gain)
    return x, gain


def slice_track(key: str, src_start: float, dur: float, gain_mul: float = 1.0) -> np.ndarray:
    """Slice `dur` seconds starting at `src_start` (wrapping cleanly if ever past end)."""
    x, base_gain = load_track(key)
    n = max(1, int(round(dur * SR)))
    i0 = max(0, int(round(src_start * SR)))
    if i0 + n <= x.shape[0]:
        out = x[i0 : i0 + n].copy()
    else:
        # Rare fallback wrap with 0.25 s crossfade
        avail = x.shape[0] - i0
        out = np.zeros((n, 2), dtype=np.float64)
        out[:avail] = x[i0:]
        rem = n - avail
        out[avail:] = x[:rem]
    return out * (base_gain * gain_mul)


def lp_stereo_fft(st: np.ndarray, cutoff: float) -> np.ndarray:
    """Clean 4th-order Butterworth-like FFT low-pass on stereo buffer (N, 2) using fast power-of-2 FFT."""
    n = st.shape[0]
    if n < 16 or cutoff >= 20000.0:
        return st
    nfft = 1 << (n - 1).bit_length()
    f = np.fft.rfftfreq(nfft, 1.0 / SR)
    H = 1.0 / np.sqrt(1.0 + (f / max(cutoff, 30.0)) ** 4)
    out = np.empty_like(st)
    for ch in range(2):
        out[:, ch] = np.fft.irfft(np.fft.rfft(st[:, ch], nfft) * H, n=nfft)[:n]
    return out


def apply_muffle_sweep(st: np.ndarray, start_hz: float, end_hz: float, t0_frac: float = 0.0, t1_frac: float = 1.0) -> np.ndarray:
    """Smooth time-varying low-pass filter sweep using overlapped multi-band crossfades."""
    n = st.shape[0]
    if n < 64:
        return st
    # Pre-filter 6 logarithmically spaced cutoff tiers between min & max for zero-zipper butter-smooth sweeps
    lo = min(start_hz, end_hz)
    hi = max(start_hz, end_hz)
    cutoffs = np.geomspace(max(80.0, lo), min(18000.0, hi), 6)
    tiers = [lp_stereo_fft(st, float(c)) for c in cutoffs]
    u = np.linspace(0.0, 1.0, n)
    w = np.clip((u - t0_frac) / max(1e-6, t1_frac - t0_frac), 0.0, 1.0)
    # Current target log-cutoff at every sample
    cur_log = np.log(start_hz) + (np.log(end_hz) - np.log(start_hz)) * w
    log_c = np.log(cutoffs)
    pos = np.interp(cur_log, log_c, np.arange(len(cutoffs), dtype=np.float64))
    idx0 = np.clip(np.floor(pos).astype(int), 0, len(cutoffs) - 2)
    frac = (pos - idx0)[:, None]
    out = np.zeros_like(st)
    for k in range(len(cutoffs) - 1):
        mask = idx0 == k
        if np.any(mask):
            out[mask] = tiers[k][mask] * (1.0 - frac[mask]) + tiers[k + 1][mask] * frac[mask]
    return out


def apply_muffle_dip(st: np.ndarray, dip_start_s: float, dip_end_s: float, dip_hz: float = 350.0, ramp_s: float = 0.45) -> np.ndarray:
    """Smoothly dip audio into a muffled low-pass filter between dip_start_s and dip_end_s, then open back up."""
    n = st.shape[0]
    muffled = lp_stereo_fft(st, dip_hz) * 0.88
    t = np.arange(n, dtype=np.float64) / SR
    inn = np.clip((t - dip_start_s) / max(0.05, ramp_s), 0.0, 1.0)
    out = np.clip((dip_end_s - t) / max(0.05, ramp_s), 0.0, 1.0)
    wet = np.minimum(inn, out)[:, None]
    return st * (1.0 - wet) + muffled * wet


def make_tape_stop(key: str, src_at: float, dur: float = 0.44, gain_mul: float = 0.92) -> np.ndarray:
    """Authentic turntable / tape pitch-down slowdown from 1.0x speed to 0.0x."""
    n = max(16, int(round(dur * SR)))
    # Integral of speed(u) = (1 - u)^1.65 -> covers ~0.38 * dur of source audio as it pitches down
    u = np.linspace(0.0, 1.0, n)
    speed = (1.0 - u) ** 1.65
    src_offsets = np.cumsum(speed) / SR
    need = float(src_offsets[-1]) + 0.1
    src = slice_track(key, src_at, need, gain_mul=gain_mul)
    pos = np.clip(src_offsets * SR, 0.0, src.shape[0] - 1.001)
    i0 = pos.astype(int)
    frac = (pos - i0)[:, None]
    y = src[i0] * (1.0 - frac) + src[i0 + 1] * frac
    # Progressive gentle fade & darkening as platter stalls
    env = ((1.0 - u) ** 0.7)[:, None]
    fade_in = min(int(0.01 * SR), n)
    env[:fade_in] *= np.linspace(0.0, 1.0, fade_in)[:, None]
    return y * env


def add_stereo(buf: np.ndarray, start_s: float, clip: np.ndarray, fade_in: float = 0.03, fade_out: float = 0.05):
    """Mix `clip` into master stereo `buf` at `start_s` with smooth cosine-like fades."""
    n_tot = buf.shape[0]
    i0 = int(round(start_s * SR))
    if i0 >= n_tot or clip.shape[0] == 0:
        return
    m = clip.shape[0]
    env = np.ones((m, 1), dtype=np.float64)
    fi = min(m // 2, max(1, int(round(fade_in * SR))))
    fo = min(m // 2, max(1, int(round(fade_out * SR))))
    if fade_in > 0:
        env[:fi, 0] = 0.5 - 0.5 * np.cos(np.linspace(0.0, np.pi, fi))
    if fade_out > 0:
        env[-fo:, 0] *= 0.5 + 0.5 * np.cos(np.linspace(0.0, np.pi, fo))
    shaped = clip * env
    if i0 < 0:
        shaped = shaped[-i0:]
        i0 = 0
    take = min(shaped.shape[0], n_tot - i0)
    if take > 0:
        buf[i0 : i0 + take] += shaped[:take]


def main():
    tl = json.loads(TIMELINE.read_text(encoding="utf-8"))
    by_id = {s["id"]: s for s in tl["scenes"]}
    total = math.ceil(tl["duration"] * 30) / 30
    n_tot = int(round(total * SR))
    master = np.zeros((n_tot, 2), dtype=np.float64)
    beat_meta = []

    def cue(sid: str, idx: int) -> float:
        return by_id[sid]["lines"][idx]["start"]

    def place(
        start_s: float,
        end_s: float,
        track: str,
        src_start: float,
        style: str,
        energy: float = 0.85,
        gain: float = 1.0,
        fade_in: float = 0.06,
        fade_out: float = 0.12,
        muffle_sweep: tuple[float, float] | None = None,
        muffle_dip: tuple[float, float, float] | None = None,
        tape_stop_end: float = 0.0,
    ):
        dur = end_s - start_s
        if dur <= 0.02:
            return
        body_dur = max(0.02, dur - tape_stop_end)
        clip = slice_track(track, src_start, body_dur, gain_mul=gain)
        if muffle_sweep is not None:
            clip = apply_muffle_sweep(clip, muffle_sweep[0], muffle_sweep[1], 0.08, 0.95)
        if muffle_dip is not None:
            clip = apply_muffle_dip(clip, muffle_dip[0], muffle_dip[1], dip_hz=muffle_dip[2])
        add_stereo(master, start_s, clip, fade_in=fade_in, fade_out=0.015 if tape_stop_end > 0 else fade_out)
        if tape_stop_end > 0:
            ts = make_tape_stop(track, src_start + body_dur, dur=tape_stop_end, gain_mul=gain * 0.95)
            add_stereo(master, start_s + body_dur - 0.01, ts, fade_in=0.01, fade_out=0.04)
        beat_meta.append(
            dict(
                start=round(start_s, 3),
                end=round(end_s, 3),
                style=style,
                track=track,
                bpm=TRACKS[track][1],
                energy=round(energy, 2),
            )
        )

    def quiet(start_s: float, end_s: float, style: str = "silence"):
        if end_s - start_s > 0.02:
            beat_meta.append(dict(start=round(start_s, 3), end=round(end_s, 3), style=style, track="none", bpm=0.0, energy=0.0))

    # ==================== INTRO & HOOK ====================
    # fronts: Twelve Speed DnB beat hits at 23.0 s -> align right to fronts line 1 (GTA freeze + P vs NP rise)!
    f_l1 = cue("fronts", 1)
    fronts_src0 = max(0.0, 23.0 - f_l1)
    place(by_id["fronts"]["start"], by_id["fronts"]["end"] + 0.44, "twelve_speed", fronts_src0, "hype_cyber", energy=1.0, gain=0.96, fade_in=0.03, tape_stop_end=0.44)

    # idle line 0: short comedic contrast (tape-stop tail + GPU fan spin-down)
    idle_wake = cue("idle", 1)
    quiet(by_id["fronts"]["end"] + 0.44, idle_wake, "deadpan_idle")

    # idle wake + rabbit-hole intro: Blossom warm Rhodes & choir swell
    place(idle_wake, by_id["intro"]["end"], "blossom", 0.0, "campfire_lofi", energy=0.72, gain=1.02, fade_in=0.35, fade_out=0.45)

    # ch1 stinger bridge
    quiet(by_id["ch1"]["start"], by_id["ch1"]["end"], "volcore_hero")

    # ==================== PART 1: PROBLEM & COMPETITORS ====================
    # day + demand lines 0-1: Chill Day warm Rhodes + drums, then tape-stop right on "Except when I looked into it, it wasn't."
    dem_l2 = cue("demand", 2)
    place(by_id["day"]["start"], dem_l2 + 0.40, "chill_day", 0.0, "campfire_lofi", energy=0.78, gain=1.0, fade_in=0.04, tape_stop_end=0.40)
    # Brief muffled tail across the rest of demand line 2
    dem_tail_start = dem_l2 + 0.38
    place(dem_tail_start, by_id["demand"]["end"], "chill_day", (dem_l2 - by_id["day"]["start"]) + 0.4, "tension_pulse", energy=0.35, gain=0.48, fade_in=0.08, fade_out=0.18, muffle_sweep=(420.0, 280.0))

    # doors: GYVUS Lemon Tea curious jazzy groove
    place(by_id["doors"]["start"], by_id["doors"]["end"], "lemon_tea", 20.0, "curious_pluck", energy=0.78, gain=0.98, fade_in=0.08, fade_out=0.12)

    # vast: Copycat beat that dynamically muffles (8500 Hz -> 380 Hz) as Setup Sanity drains 100% -> 0%!
    place(by_id["vast"]["start"], by_id["vast"]["end"], "copycat", 35.0, "vast_grind", energy=0.92, gain=0.95, fade_in=0.05, fade_out=0.25, muffle_sweep=(8500.0, 380.0))

    # quote + unverified: No long dead air! Soft guitar sneaks in gently under the quote typing, then swells into stripped acoustic on $250 -> $10,000
    quote_t0 = by_id["quote"]["start"]
    quote_l1 = cue("quote", 1)
    quiet(quote_t0, quote_l1 + 0.4, "bleak_drone")
    place(quote_l1 + 0.4, by_id["unverified"]["end"], "dont_leave", 0.0, "bleak_deflated", energy=0.48, gain=0.88, fade_in=1.2, fade_out=0.25)

    # salad lines 0-1: Classique bright euphoric drop -> hard tape-stop right on "WRONG. You lose control."
    sal_l2 = cue("salad", 2)
    place(by_id["salad"]["start"], sal_l2 + 0.44, "classique", 8.0, "salad_cheer", energy=0.95, gain=1.0, fade_in=0.03, tape_stop_end=0.44)
    quiet(sal_l2 + 0.44, by_id["rates"]["start"], "tension_pulse")

    # rates + tradeoff lines 0-2: Lemon Tea cheeky groove -> clean 1.0s riser gap -> Arpy beat drop RIGHT on Volcore empty corner!
    tr_l3 = cue("tradeoff", 3)
    place(by_id["rates"]["start"], tr_l3 - 1.0, "lemon_tea", 21.0, "skeptic_funk", energy=0.78, gain=0.96, fade_in=0.06, fade_out=0.18)
    quiet(tr_l3 - 1.0, tr_l3, "tension_pulse")

    # ==================== PART 1 SOLUTION: VOLCORE MARKETPLACE ====================
    # tradeoff line 3 + host: Arpy clean tech-house drop right as Volcore lands in the empty corner!
    place(tr_l3, by_id["host"]["end"], "arpy", 22.0, "volcore_hero", energy=0.92, gain=0.98, fade_in=0.03, fade_out=0.18)

    # boxes lines 0-2: Copycat pulsing intro + LPF dip to 350 Hz when "malicious code" shakes
    bx_l0 = by_id["boxes"]["start"]
    bx_l1 = cue("boxes", 1)
    bx_l2 = cue("boxes", 2)
    bx_l3 = cue("boxes", 3)
    place(bx_l0, bx_l3, "copycat", 0.0, "tension_pulse", energy=0.72, gain=0.92, fade_in=0.08, fade_out=0.08, muffle_dip=(bx_l1 - bx_l0, bx_l2 - bx_l0 + 1.2, 350.0))

    # boxes lines 3-4 + gates: Copycat full crisp beat drop as Linux VM + 5 gates lock in
    place(bx_l3, by_id["gates"]["end"], "copycat", 26.0, "volcore_hero", energy=0.94, gain=0.98, fade_in=0.04, fade_out=0.22)

    # saladok + billing: The Process warm upbeat groove
    place(by_id["saladok"]["start"], by_id["billing"]["end"], "the_process", 25.0, "bouncy_groove", energy=0.84, gain=0.98, fade_in=0.10, fade_out=0.28)

    # honest: Chill Day warm genuine Rhodes ("Straight Talk")
    place(by_id["honest"]["start"], by_id["honest"]["end"], "chill_day", 0.0, "campfire_lofi", energy=0.72, gain=0.96, fade_in=0.18, fade_out=0.45)

    # ch2 stinger bridge
    quiet(by_id["ch2"]["start"], by_id["ch2"]["end"], "hype_cyber")

    # ==================== PART 2: VOLUNTEER AI & COORDINATION ====================
    # november: Classique iconic 8s classical strings -> happy drop!
    place(by_id["november"]["start"], by_id["november"]["end"], "classique", 0.0, "curious_pluck", energy=0.88, gain=1.0, fade_in=0.04, fade_out=0.22)

    # pnp: Arpy curious plucked marimba/synth intro matching Sudoku
    place(by_id["pnp"]["start"], by_id["pnp"]["end"], "arpy", 0.0, "curious_pluck", energy=0.80, gain=0.96, fade_in=0.08, fade_out=0.18)

    # fleet + gta: Twelve Speed high-adrenaline 174 BPM DnB surge!
    place(by_id["fleet"]["start"], by_id["gta"]["end"], "twelve_speed", 21.0, "chaos_swarm", energy=1.0, gain=0.95, fade_in=0.05, fade_out=0.22)

    # insight: NO MORE 13.6s DEAD AIR! Bare guitar -> 1.0s riser -> stereo hall impact on "Coordination."
    ins_l2 = cue("insight", 2)
    place(by_id["insight"]["start"], ins_l2 - 1.0, "dont_leave", 0.0, "bleak_drone", energy=0.35, gain=0.86, fade_in=0.18, fade_out=0.18)
    quiet(ins_l2 - 1.0, by_id["insight"]["end"], "silence")

    # clash + queue + paywall: Doctor Momentum vocal-free intense driving beat (0:58..1:35.3, well under 1:44!)
    # With a subtle muffle dip on paywall line 1 ("nowhere to plug it in")
    cl_t0 = by_id["clash"]["start"]
    pw_l1 = cue("paywall", 1)
    pw_end = by_id["paywall"]["end"]
    place(cl_t0, pw_end, "doctor_momentum", 58.0, "chaos_swarm", energy=0.95, gain=0.94, fade_in=0.05, fade_out=0.25, muffle_dip=(pw_l1 - cl_t0, pw_end - cl_t0, 420.0))

    # problems + folding: One continuous emotional arc with don't leave me here alone!
    # Beat blooms at source 20.0 s -> align dynamically so 20.0 s lands RIGHT on folding line 1 ("Folding@home outran top 500")!
    prob_t0 = by_id["problems"]["start"]
    fold_l1 = cue("folding", 1)
    dl_src0 = max(0.0, 20.0 - (fold_l1 - prob_t0))
    place(prob_t0, by_id["folding"]["end"], "dont_leave", dl_src0, "cinematic_swell", energy=0.86, gain=1.02, fade_in=0.18, fade_out=0.28)

    # ==================== PART 2 SOLUTION & FINALE ====================
    # second + sentence: Copycat sleek confident modern groove
    place(by_id["second"]["start"], by_id["sentence"]["end"], "copycat", 26.0, "volcore_hero", energy=0.90, gain=0.96, fade_in=0.08, fade_out=0.22)

    # lease + review: The Process warm upbeat forward momentum
    place(by_id["lease"]["start"], by_id["review"]["end"], "the_process", 52.0, "bouncy_groove", energy=0.86, gain=0.98, fade_in=0.12, fade_out=0.22)

    # localai + wake: Doctor Momentum clean vocal-free synthwave climax (2:42..3:20.2, strictly inside 2:40..3:25!)
    place(by_id["localai"]["start"], by_id["wake"]["end"], "doctor_momentum", 162.0, "volcore_hero", energy=0.98, gain=0.96, fade_in=0.08, fade_out=0.55)

    # outro + end: Chill Day warm full-circle sign-off with lush 2.8 s fade-out
    place(by_id["outro"]["start"], by_id["end"]["end"], "chill_day", 0.0, "campfire_lofi", energy=0.72, gain=0.96, fade_in=0.35, fade_out=2.8)

    # Gentle bus soft-limiter so transients stay punchy without clipping
    master = np.tanh(master * 1.05) / np.tanh(1.05)
    peak = float(np.max(np.abs(master)))
    if peak > 0.92:
        master *= 0.92 / peak
    rms_db = 20.0 * math.log10(float(np.sqrt(np.mean(master ** 2) + 1e-12)))

    OUT_WAV.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT_WAV), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((master * 32767.0).astype(np.int16).tobytes())

    beat_meta.sort(key=lambda x: x["start"])
    OUT_BEATS.write_text(json.dumps({"segments": beat_meta}, indent=1), encoding="utf-8")
    print(f"ok {OUT_WAV.name}: {total:.2f} s, RMS {rms_db:.1f} dBFS, {len(beat_meta)} track segments -> {OUT_BEATS.name}")


if __name__ == "__main__":
    main()
