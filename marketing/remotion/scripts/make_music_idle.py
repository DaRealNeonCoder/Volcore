"""Music bed for the idle-hardware short (synthesized, no licence to clear).

Run from marketing/remotion:  python -I scripts/make_music_idle.py
Writes public/idle/music/bed.wav, as long as the cut. 104 bpm, A minor (Am F C G): pad, sub bass,
kick, clap, 16th hats, a pluck arp with a dotted-eighth echo, a riser into the call to action and a
crash on it. The pad and arp pump under every kick. The bed is ducked under the voice here and baked
into the file: it sits at SPEECH_GAIN while anyone speaks, using the line timings in
src/idle/timings.json. The riser is ducked with the bed, so it swells in the gaps rather than sitting under the call-to-action narration. The crash is not ducked. The cut length comes from the same
timings and the GAP table below, which must match IdleHardwareV3.tsx.
"""

import json
import math
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "idle" / "music" / "bed.wav"
TIMINGS = ROOT / "src" / "idle" / "timings.json"
SR = 48000
BPM = 104
BEAT = 60 / BPM
BAR = 4 * BEAT
ORDER = ["quote", "point", "tweet", "gpu", "worth", "full", "real", "power", "yours", "cta"]
GAP = {"quote": 0.3, "point": 0.25, "tweet": 1.5, "gpu": 0.3, "worth": 0.35, "full": 0.35,
       "real": 0.4, "power": 0.35, "yours": 0.35, "cta": 1.8}  # from IdleHardwareV3.tsx
CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]  # Am F C G
ROOTS = [45, 41, 48, 43]
SPEECH_GAIN = 0.15  # the bed's level while anyone speaks, as a fraction of its level in the gaps
rng = np.random.default_rng(3)


def cut_length():
    """Length of the cut in seconds (rounded up to a frame), and when the call to action starts."""
    timings = json.loads(TIMINGS.read_text(encoding="utf-8"))
    t = 0.15  # LEAD in IdleHardwareV3.tsx
    for name in ORDER:
        t += timings[name]["duration"] + GAP[name]
    return math.ceil(t * 30) / 30, t - timings["cta"]["duration"] - GAP["cta"]


def speech_windows():
    """(start, end) of each spoken line, in seconds on the same timeline as the cut."""
    timings = json.loads(TIMINGS.read_text(encoding="utf-8"))
    t = 0.15
    windows = []
    for name in ORDER:
        windows.append((t, t + timings[name]["duration"]))
        t += timings[name]["duration"] + GAP[name]
    return windows


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def saw(freq, t, harmonics=8):
    return sum(np.sin(2 * np.pi * freq * k * t) / k for k in range(1, harmonics + 1))


def lp_fast(x, cutoff):
    # Moving-average approximation, fine for long pads.
    n = max(1, int(SR / cutoff / 2))
    return np.convolve(x, np.ones(n) / n, mode="same")


def hp_fast(x, cutoff):
    return x - lp_fast(x, cutoff)


def add(buf, start, sig, gain=1.0):
    i = int(start * SR)
    if i >= buf.shape[0]:
        return
    sig = sig[: buf.shape[0] - i]
    buf[i:i + sig.size] += sig * gain


def main():
    total, cta_t = cut_length()
    n = int(round(total * SR))
    t = np.arange(n) / SR
    bars = int(total / BAR) + 2

    # Pumping: the kick on beats 1 and 3 ducks the pad and arp by half for about 0.12 s.
    kicks = [b * BAR + beat * BEAT for b in range(1, bars) for beat in (0, 2) if b * BAR + beat * BEAT < total]
    duck = np.ones(n)
    shape = np.exp(-np.arange(int(0.4 * SR)) / SR / 0.12)
    for k in kicks:
        i = int(k * SR)
        m = min(shape.size, n - i)
        duck[i:i + m] = np.minimum(duck[i:i + m], 1 - 0.5 * shape[:m])

    # Pad: detuned saws, a slow swell, one chord per bar.
    pad_l, pad_r = np.zeros(n), np.zeros(n)
    pt = np.arange(int(BAR * SR)) / SR
    env = np.minimum(1, pt / 0.35) * np.minimum(1, (BAR - pt) / 0.25)
    for b in range(bars):
        ch = CHORDS[b % 4]
        sl = sum(saw(midi(note) * 0.997, pt) for note in ch)
        sr_ = sum(saw(midi(note) * 1.003, pt) for note in ch)
        add(pad_l, b * BAR, lp_fast(sl, 1100) * env, 0.04)
        add(pad_r, b * BAR, lp_fast(sr_, 1100) * env, 0.04)

    # Pluck arp: 8th notes over the chord tones an octave up, from bar 3, then a dotted-eighth echo.
    arp_l, arp_r = np.zeros(n), np.zeros(n)
    at = np.arange(int(0.45 * SR)) / SR
    for b in range(2, bars):
        ch = CHORDS[b % 4]
        pattern = [ch[0], ch[1], ch[2], ch[1] + 12, ch[2], ch[1], ch[0] + 12, ch[2]]
        for k, note in enumerate(pattern):
            f = midi(note + 12)
            tone = (np.sin(2 * np.pi * f * at) + 0.3 * np.sin(4 * np.pi * f * at)) * np.exp(-at * 9)
            pan = 0.35 if k % 2 else -0.35
            add(arp_l, b * BAR + k * BEAT / 2, tone, 0.045 * (1 - pan))
            add(arp_r, b * BAR + k * BEAT / 2, tone, 0.045 * (1 + pan))
    dry_l, dry_r = arp_l.copy(), arp_r.copy()
    echo = int(BEAT * 0.75 * SR)
    for rep in range(1, 4):
        i = echo * rep
        arp_l[i:] += dry_l[: n - i] * 0.42 ** rep
        arp_r[i:] += dry_r[: n - i] * 0.42 ** rep

    # Sub bass: root on beat 1 and the 'and' of 2 and 3, soft-clipped so it reads on small speakers.
    bass = np.zeros(n)
    bt = np.arange(int(1.2 * BEAT * SR)) / SR
    for b in range(bars):
        tone = np.sin(2 * np.pi * midi(ROOTS[b % 4]) * bt) * np.minimum(1, bt / 0.01) * np.exp(-bt * 2.2)
        for pos in (0, 1.5, 2.5):
            add(bass, b * BAR + pos * BEAT, tone, 0.2)
    bass = np.tanh(bass * 2.5) / 2.5

    # Drums from bar 2: kick and clap, 16th hats with the off-beats swung.
    drum_l, drum_r = np.zeros(n), np.zeros(n)
    kt = np.arange(int(0.35 * SR)) / SR
    kick = np.sin(2 * np.pi * (45 * kt + 75 / 18 * (1 - np.exp(-kt * 18)))) * np.exp(-kt * 9)
    ct = np.arange(int(0.18 * SR)) / SR
    clap = hp_fast(rng.normal(0, 1, ct.size), 1200) * np.exp(-ct * 22)
    ht = np.arange(int(0.05 * SR)) / SR
    hat = hp_fast(rng.normal(0, 1, ht.size), 6000) * np.exp(-ht * 70)
    sixteenth = [0.010, 0.005, 0.014, 0.006]
    for b in range(1, bars):
        for beat in range(4):
            t0 = b * BAR + beat * BEAT
            if beat in (0, 2):
                add(drum_l, t0, kick, 0.42)
                add(drum_r, t0, kick, 0.42)
            if beat in (1, 3):
                add(drum_l, t0, clap, 0.10)
                add(drum_r, t0, clap, 0.12)
            for q in range(4):
                g = sixteenth[q] * (1 + 0.2 * (q % 2))
                pos = t0 + q * BEAT / 4 + (0.012 if q % 2 else 0)
                add(drum_l, pos, hat, g)
                add(drum_r, pos, hat, g * 1.2)

    # Riser into the call to action (ducked with the bed) and a crash on its first frame (not ducked).
    riser_l, riser_r = np.zeros(n), np.zeros(n)
    fx_l, fx_r = np.zeros(n), np.zeros(n)
    rt = np.arange(int(4.0 * SR)) / SR
    u = rt / rt[-1]
    sweep = np.sin(2 * np.pi * np.cumsum(200 + 1000 * u ** 2) / SR)
    riser = (0.35 * sweep + 0.45 * hp_fast(rng.normal(0, 1, rt.size), 800)) * u ** 2 * 0.5
    add(riser_l, cta_t - 4.0, riser)
    add(riser_r, cta_t - 4.0, riser)
    xt = np.arange(int(3.0 * SR)) / SR
    crash = hp_fast(rng.normal(0, 1, xt.size), 3000) * np.exp(-xt * 2.2) * 0.5 + np.sin(2 * np.pi * 52 * xt) * np.exp(-xt * 2.8) * 0.8
    add(fx_l, cta_t, crash, 0.7)
    add(fx_r, cta_t, crash, 0.7)

    # Mix. The pump hits the pad and arp only; the bass and drums stay steady.
    pad_l *= duck
    pad_r *= duck
    arp_l *= duck
    arp_r *= duck
    # Ducking under the voice: the bed (riser included, crash excluded) drops to SPEECH_GAIN while anyone
    # speaks, with a short attack before each line and a release after it.
    speech = np.zeros(n)
    for s, e in speech_windows():
        attack = np.clip((t - s + 0.12) / 0.12, 0, 1)
        release = np.clip((e + 0.35 - t) / 0.35, 0, 1)
        speech = np.maximum(speech, np.minimum(attack, release))
    gain = 1 - (1 - SPEECH_GAIN) * speech
    left = (pad_l + arp_l + bass + drum_l + riser_l) * gain + fx_l
    right = (pad_r + arp_r + bass + drum_r + riser_r) * gain + fx_r
    fade = np.minimum(1, t / 0.4) * np.minimum(1, (total - t) / 2.5)
    st = np.stack([left * fade, right * fade], axis=1)
    st = np.tanh(st * 1.6) / np.tanh(1.6)
    st *= 0.8 / np.max(np.abs(st))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT), "wb") as wav:
        wav.setnchannels(2)
        wav.setsampwidth(2)
        wav.setframerate(SR)
        wav.writeframes((st * 32767).astype(np.int16).tobytes())
    print("ok", OUT, round(total, 3), "s, call to action at", round(cta_t, 3), "s")


if __name__ == "__main__":
    main()
