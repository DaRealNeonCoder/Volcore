"""Synthesized music bed for the idle-hardware short (no licence to clear).

Run from marketing/remotion:  python -I scripts/make_music_idle.py [seconds]
Writes public/idle/music/bed.wav: 104 bpm, A minor (Am F C G), pad, pluck arp, sub bass,
kick, clap and hats. The drums come in on bar 2, the arp on bar 3. Fades out at the end.
A trending sound added in the app can replace it (render the no-music version).
"""

import sys
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "idle" / "music" / "bed.wav"
SR = 48000
BPM = 104
BEAT = 60 / BPM
BAR = 4 * BEAT
rng = np.random.default_rng(3)


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


# Am, F, C, G (MIDI notes, around octave 3-4)
CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]
ROOTS = [45, 41, 48, 43]


def onepole_lp(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(x.size):  # short signals only
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


def lp_fast(x, cutoff):
    # Moving-average approximation, fine for long pads.
    n = max(1, int(SR / cutoff / 2))
    return np.convolve(x, np.ones(n) / n, mode="same")


def saw(freq, t, harmonics=10):
    return sum(np.sin(2 * np.pi * freq * k * t) / k for k in range(1, harmonics + 1))


def add(buf, start, sig, gain=1.0):
    i = int(start * SR)
    if i >= buf.shape[0]:
        return
    sig = sig[: buf.shape[0] - i]
    buf[i:i + sig.size] += sig * gain


def main():
    total = float(sys.argv[1]) if len(sys.argv) > 1 else 40.0
    n = int(total * SR)
    L = np.zeros(n)
    R = np.zeros(n)
    bars = int(total / BAR) + 1

    # Pad: detuned saws, soft attack, low-passed, slightly wide.
    pad_t = np.arange(int(BAR * SR)) / SR
    env = np.minimum(1, pad_t / 0.35) * np.minimum(1, (BAR - pad_t) / 0.25)
    for b in range(bars):
        ch = CHORDS[b % 4]
        sl = np.zeros_like(pad_t)
        sr_ = np.zeros_like(pad_t)
        for note in ch:
            f = midi(note)
            sl += saw(f * 0.997, pad_t, 8)
            sr_ += saw(f * 1.003, pad_t, 8)
        add(L, b * BAR, lp_fast(sl, 900) * env, 0.035)
        add(R, b * BAR, lp_fast(sr_, 900) * env, 0.035)

    # Pluck arp: 8th notes over chord tones an octave up, from bar 3.
    pt = np.arange(int(0.45 * SR)) / SR
    for b in range(2, bars):
        ch = CHORDS[b % 4]
        pattern = [ch[0], ch[1], ch[2], ch[1] + 12, ch[2], ch[1], ch[0] + 12, ch[2]]
        for k, note in enumerate(pattern):
            f = midi(note + 12)
            tone = (np.sin(2 * np.pi * f * pt) + 0.3 * np.sin(4 * np.pi * f * pt)) * np.exp(-pt * 9)
            pan = 0.35 if k % 2 else -0.35
            add(L, b * BAR + k * BEAT / 2, tone, 0.045 * (1 - pan))
            add(R, b * BAR + k * BEAT / 2, tone, 0.045 * (1 + pan))

    # Sub bass: root on beat 1 and the "and" of 2.
    bt = np.arange(int(1.2 * BEAT * SR)) / SR
    for b in range(bars):
        f = midi(ROOTS[b % 4])
        tone = np.sin(2 * np.pi * f * bt) * np.minimum(1, bt / 0.01) * np.exp(-bt * 2.2)
        for pos in (0, 1.5, 2.5):
            add(L, b * BAR + pos * BEAT, tone, 0.16)
            add(R, b * BAR + pos * BEAT, tone, 0.16)

    # Drums from bar 2.
    kt = np.arange(int(0.35 * SR)) / SR
    kick = np.sin(2 * np.pi * (45 * kt + 75 / 18 * (1 - np.exp(-kt * 18)))) * np.exp(-kt * 9)
    ct = np.arange(int(0.18 * SR)) / SR
    noise = rng.normal(0, 1, ct.size)
    clap = (noise - lp_fast(noise, 1200)) * np.exp(-ct * 22)
    ht = np.arange(int(0.05 * SR)) / SR
    hn = rng.normal(0, 1, ht.size)
    hat = (hn - lp_fast(hn, 6000)) * np.exp(-ht * 70)
    for b in range(1, bars):
        for beat in range(4):
            t0 = b * BAR + beat * BEAT
            if beat in (0, 2):
                add(L, t0, kick, 0.42)
                add(R, t0, kick, 0.42)
            if beat in (1, 3):
                add(L, t0, clap, 0.10)
                add(R, t0, clap, 0.12)
            for half in (0, 1):
                g = 0.022 if half else 0.012
                add(L, t0 + half * BEAT / 2 + (0.02 if half else 0), hat, g * 0.8)
                add(R, t0 + half * BEAT / 2 + (0.02 if half else 0), hat, g * 1.2)

    t = np.arange(n) / SR
    fade = np.minimum(1, t / 0.8) * np.minimum(1, (total - t) / 2.5)
    st = np.stack([L * fade, R * fade], axis=1)
    st /= np.max(np.abs(st)) / 0.8
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes((st * 32767).astype(np.int16).tobytes())
    print("ok", OUT, round(total, 2), "s")


if __name__ == "__main__":
    main()
