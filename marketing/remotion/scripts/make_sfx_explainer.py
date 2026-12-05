"""Extra sound effects and the film-grain tile for the Volcore YouTube explainer.

Run from marketing/remotion:  python -I scripts/make_sfx_explainer.py
Writes public/explainer/sfx/*.wav and public/explainer/grain.png. Major impacts
(impact_hall, boom, vine_boom, drop, stamp) include a stereo dark room/hall tail
so hits land cinematically alongside real music tracks; UI ticks/blips are gently
low-passed so they feel tactile instead of harsh.
"""

import sys
import wave
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_audio_idle as base  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SFX_DIR = ROOT / "public" / "explainer" / "sfx"
base.SFX = SFX_DIR
SR = base.SR
rng = np.random.default_rng(29)
t_, noise, lp, hp, log_sweep = base.t_, base.noise, base.lp, base.hp, base.log_sweep


def _save_wav(name: str, x: np.ndarray, peak: float = 0.85):
    """Save mono (N,) or stereo (N, 2) float waveform to 16-bit 48 kHz WAV."""
    arr = np.asarray(x, dtype=np.float64)
    mx = float(np.max(np.abs(arr))) if arr.size else 0.0
    if mx > 0:
        arr = arr * (peak / mx)
    arr = np.clip(arr, -0.999, 0.999)
    nch = 2 if arr.ndim == 2 else 1
    out = SFX_DIR / f"{name}.wav"
    with wave.open(str(out), "wb") as w:
        w.setnchannels(nch)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((arr * 32767.0).astype(np.int16).tobytes())


def _dark_hall_stereo(dry: np.ndarray, tail_sec: float = 1.15, wet: float = 0.42, cutoff: float = 2200.0, seed: int = 101) -> np.ndarray:
    """Convolve a mono impact with a natural stereo dark room/hall impulse response."""
    r = np.random.default_rng(seed)
    ir_len = int(tail_sec * SR)
    t = np.arange(ir_len, dtype=np.float64) / SR
    decay = np.exp(-t * (5.2 / max(0.35, tail_sec)))
    # Decorrelated L/R diffused room tail + early reflections
    irL = r.standard_normal(ir_len) * decay
    irR = r.standard_normal(ir_len) * decay
    for ms, gL, gR in [(11, 0.48, 0.30), (23, 0.30, 0.46), (37, 0.34, 0.24), (58, 0.22, 0.32), (82, 0.18, 0.15)]:
        idx = int(ms * SR / 1000.0)
        if idx < ir_len:
            irL[idx] += gL
            irR[idx] += gR
    irL = lp(irL, cutoff)
    irR = lp(irR, cutoff)
    # Normalize IR energy gently
    ir_rms = np.sqrt(np.mean(irL ** 2 + irR ** 2) * 0.5) + 1e-9
    irL /= ir_rms * 18.0
    irR /= ir_rms * 18.0

    # FFT convolution for speed
    out_n = dry.size + ir_len - 1
    nfft = 1 << int(np.ceil(np.log2(out_n)))
    Fdry = np.fft.rfft(dry, nfft)
    wL = np.fft.irfft(Fdry * np.fft.rfft(irL, nfft), nfft)[:out_n]
    wR = np.fft.irfft(Fdry * np.fft.rfft(irR, nfft), nfft)[:out_n]

    pad = np.zeros(out_n, dtype=np.float64)
    pad[: dry.size] = dry
    L = pad + wet * wL
    R = pad + wet * wR
    # Smooth end fade so tail never clicks
    fn = min(int(0.06 * SR), out_n)
    fade = np.linspace(1.0, 0.0, fn)
    L[-fn:] *= fade
    R[-fn:] *= fade
    return np.stack([L, R], axis=1)


def _type_burst(dur_sec: float, seed: int = 31):
    """Crisp mechanical typing burst that finishes right before dur_sec with a clean final thock."""
    r = np.random.default_rng(seed)
    x = t_(dur_sec)
    y = np.zeros_like(x)
    key = base.sfx_clack()
    pos = 0.015
    stop_at = max(0.2, dur_sec - 0.14)
    while pos < stop_at:
        i = int(pos * SR)
        k = key[: y.size - i] * (0.45 + 0.45 * r.random())
        y[i : i + k.size] += k
        pos += 0.045 + 0.05 * r.random()
    end_i = int(max(0.05, dur_sec - 0.11) * SR)
    thock = base.sfx_thud()[: y.size - end_i] * 0.55 + key[: y.size - end_i] * 0.9
    y[end_i : end_i + thock.size] += thock
    fade_n = min(int(0.02 * SR), y.size)
    y[-fade_n:] *= np.linspace(1.0, 0.0, fade_n)
    return lp(y, 5200)


def sfx_type():
    return _type_burst(1.2, seed=29)


def sfx_type_quote():
    # Exact 1.10 s (33 frames) to match "Hosting on Vast is work." typing finish
    return _type_burst(1.10, seed=41)


def sfx_type_sentence():
    # Exact 1.72 s (52 frames) to match the one-sentence prompt typing finish
    return _type_burst(1.72, seed=53)


def sfx_error():
    x = t_(0.42)
    y = np.zeros_like(x)
    for off, f in [(0.0, 330), (0.17, 247)]:
        d = np.clip(x - off, 0, None)
        tone = np.tanh(3 * np.sin(2 * np.pi * f * d)) * np.exp(-d * 9) * (x >= off)
        y += tone
    return lp(y, 2200)


def sfx_buzzer():
    x = t_(0.48)
    env = np.minimum(1.0, x / 0.008) * np.minimum(1.0, (x[-1] - x) / 0.06)
    s1 = np.tanh(4.5 * np.sin(2 * np.pi * 116 * x))
    s2 = np.tanh(4.5 * np.sin(2 * np.pi * 123.5 * x))
    s3 = np.tanh(3.5 * np.sin(2 * np.pi * 233 * x)) * 0.55
    s4 = np.tanh(3.0 * np.sin(2 * np.pi * 349 * x)) * 0.35
    grit = hp(lp(noise(x.size), 2600), 600) * 0.12
    return _dark_hall_stereo(lp((s1 + s2 + s3 + s4 + grit) * env, 2300), tail_sec=0.55, wet=0.28, cutoff=1900.0, seed=71)


def sfx_scratch():
    x = t_(0.36)
    u = x / x[-1]
    freq = np.where(u < 0.72, 1450 * np.exp(-u * 6.2) + 120, 260 + 900 * (np.maximum(0.0, (u - 0.72) / 0.28) ** 1.4))
    phase = 2 * np.pi * np.cumsum(freq) / SR
    tone = np.tanh(3.2 * np.sin(phase) + 1.4 * np.sin(2.02 * phase))
    vinyl = hp(lp(noise(x.size), 5200), 900) * (0.45 + 0.55 * np.sin(np.pi * u))
    env = np.minimum(1.0, x / 0.008) * np.minimum(1.0, (x[-1] - x) / 0.04)
    return lp((tone * 0.75 + vinyl * 0.55) * env, 4600)


def sfx_yay():
    x = t_(0.78)
    y = np.zeros_like(x)
    bend = 1.0 + 0.06 * (1.0 - np.exp(-x * 16)) - 0.02 * np.clip(x - 0.35, 0, None)
    for f0, amp, off in [(523.25, 0.35, 0.0), (659.25, 0.32, 0.03), (783.99, 0.30, 0.06), (1046.5, 0.26, 0.09), (1318.5, 0.16, 0.13)]:
        d = np.clip(x - off, 0, None)
        ph = 2 * np.pi * np.cumsum(f0 * bend) / SR
        horn = (np.sin(ph) + 0.55 * np.sin(2 * ph) + 0.3 * np.sin(3 * ph)) * np.exp(-d * 3.8) * np.minimum(1.0, d / 0.02)
        y += horn * amp * (x >= off)
    crowd_env = np.minimum(1.0, x / 0.05) * np.exp(-x * 3.2)
    crowd = hp(lp(noise(x.size), 3400), 750) * crowd_env * 0.42
    for k, f in enumerate([1568, 2093, 2637]):
        off = 0.06 + k * 0.055
        d = np.clip(x - off, 0, None)
        y += np.sin(2 * np.pi * f * d) * np.exp(-d * 9.0) * 0.18 * (x >= off)
    return lp(y + crowd, 5800)


def sfx_vine_boom():
    x = t_(1.05)
    freq = 33 + 115 * np.exp(-x * 18)
    sub = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-x * 2.4)
    punch = np.tanh(2.4 * np.sin(2 * np.pi * (88 * x) * np.exp(-x * 4))) * np.exp(-x * 7.5) * 0.65
    click = lp(noise(x.size), 1600) * np.exp(-x * 160) * 0.9
    room = lp(noise(x.size), 420) * np.exp(-x * 3.8) * 0.35
    dry = np.tanh((sub * 1.15 + punch + click + room) * 1.3)
    return _dark_hall_stereo(dry, tail_sec=1.25, wet=0.45, cutoff=1400.0, seed=103)


def sfx_impact_hall():
    # Cinematic punchy sub-hit + warm stereo dark-hall decay (for Coordination., title slams, etc.)
    x = t_(1.15)
    freq = 36 + 130 * np.exp(-x * 16)
    sub = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-x * 2.6)
    body = np.tanh(2.2 * np.sin(2 * np.pi * (110 * x) * np.exp(-x * 6))) * np.exp(-x * 9.5) * 0.7
    transient = lp(noise(x.size), 2800) * np.exp(-x * 95) * 0.95
    dry = np.tanh((sub * 1.2 + body + transient) * 1.2)
    return _dark_hall_stereo(dry, tail_sec=1.35, wet=0.50, cutoff=1800.0, seed=107)


def sfx_sad_horn():
    x = t_(1.15)
    y = np.zeros_like(x)
    notes = [
        (0.00, 0.25, 293.66, 286.0),
        (0.28, 0.25, 277.18, 268.0),
        (0.56, 0.56, 261.63, 232.0),
    ]
    for st, dur, f0, f1 in notes:
        mask = (x >= st) & (x < st + dur)
        d = np.clip(x - st, 0, dur)
        u = d / dur
        vib = 1.0 + (0.018 * np.sin(2 * np.pi * 6.5 * d) if dur > 0.4 else 0.0)
        f = (f0 + (f1 - f0) * (u ** 1.3)) * vib
        ph = 2 * np.pi * np.cumsum(f * mask) / SR
        brass = (np.sin(ph) + 0.65 * np.sin(2 * ph) + 0.4 * np.sin(3 * ph) + 0.22 * np.sin(4 * ph))
        env = np.minimum(1.0, d / 0.03) * np.minimum(1.0, (dur - d) / 0.08)
        y += np.where(mask, brass * env, 0.0)
    return lp(np.tanh(y * 1.2), 1350)


def sfx_riser_1s():
    x = t_(1.0)
    u = x / x[-1]
    air = lp(noise(x.size), log_sweep(350, 10500, x.size, 1.8)) * (u ** 2.0)
    sweep = np.sin(2 * np.pi * np.cumsum(220 + 880 * (u ** 2.2)) / SR) * (u ** 2.6) * 0.55
    return (air + sweep) * np.minimum(1.0, (1.0 - u) / 0.015)


def sfx_whip():
    x = t_(0.26)
    u = x / x[-1]
    return lp(noise(x.size), log_sweep(450, 8500, x.size, 1.3)) * (np.sin(np.pi * u) ** 2.2)


def sfx_drop():
    x = t_(1.35)
    sub = np.sin(2 * np.pi * np.cumsum(34 + 135 * np.exp(-x * 11)) / SR) * np.exp(-x * 2.2)
    snap = hp(noise(x.size), 2200) * np.exp(-x * 45) * 0.85
    crash = hp(noise(x.size), 4500) * np.exp(-x * 3.2) * 0.38
    chord = (np.sin(2 * np.pi * 220 * x) + np.sin(2 * np.pi * 330 * x)) * np.exp(-x * 5.0) * 0.25
    dry = np.tanh((sub * 1.1 + snap + crash + chord) * 1.22)
    return _dark_hall_stereo(dry, tail_sec=1.10, wet=0.40, cutoff=2400.0, seed=109)


def sfx_success():
    x = t_(0.7)
    y = np.zeros_like(x)
    for off, f in [(0.0, 784), (0.11, 1175)]:
        d = np.clip(x - off, 0, None)
        y += (np.sin(2 * np.pi * f * d) + 0.22 * np.sin(2 * np.pi * 2 * f * d)) * np.exp(-d * 6.5) * (x >= off)
    return lp(y, 4200)


def sfx_swish():
    x = t_(0.38)
    u = x / x[-1]
    return lp(noise(x.size), log_sweep(700, 7500, x.size, 1.2)) * np.sin(np.pi * u) ** 3


def sfx_boom():
    x = t_(1.8)
    sub = np.sin(2 * np.pi * np.cumsum(30 + 90 * np.exp(-x * 6)) / SR) * np.exp(-x * 1.9)
    air = lp(noise(x.size), 900) * np.exp(-x * 4) * 0.35
    click = lp(noise(x.size), 2600) * np.exp(-x * 260)
    return _dark_hall_stereo(sub + air + click, tail_sec=1.30, wet=0.46, cutoff=1500.0, seed=113)


def sfx_reverse():
    x = t_(1.2)
    cym = hp(noise(x.size), 3800) * np.exp(-x * 2.8) + hp(noise(x.size), 7500) * np.exp(-x * 4.5) * 0.45
    return lp(cym[::-1], 9500)


def sfx_blip():
    # Warm, organic marimba-like tick (low-passed ~2.8 kHz so it never fatigues ears)
    x = t_(0.09)
    tone = (np.sin(2 * np.pi * 920 * x) + 0.3 * np.sin(2 * np.pi * 1840 * x)) * np.exp(-x * 48)
    return lp(tone, 2800)


def sfx_click():
    # Soft tactile wooden/mechanical UI click (low-passed ~3 kHz)
    x = t_(0.055)
    body = (hp(noise(x.size), 1400) * 0.35 + np.sin(2 * np.pi * 760 * x)) * np.exp(-x * 135)
    return lp(body, 3000)


def sfx_stamp():
    x = t_(0.35)
    body = np.sin(2 * np.pi * np.cumsum(86 + 125 * np.exp(-x * 40)) / SR) * np.exp(-x * 22)
    slap = lp(noise(x.size), 3200) * np.exp(-x * 85) * 0.78
    return _dark_hall_stereo(body + slap, tail_sec=0.80, wet=0.38, cutoff=2100.0, seed=127)


def sfx_spinup():
    x = t_(1.8)
    dur = x[-1]
    phase = 2 * np.pi * (160 * dur / 3) * (x / dur) ** 3
    env = (x / dur) ** 1.2 * np.minimum(1, (dur - x) / 0.25)
    body = lp(noise(x.size), 900) * 1.5 * (0.5 + 0.5 * np.sin(phase))
    return (body + 0.25 * np.sin(phase)) * env


def grain():
    import cv2

    out = ROOT / "public" / "explainer" / "grain.png"
    g = rng.normal(128, 38, (512, 512)).clip(0, 255).astype(np.uint8)
    cv2.imwrite(str(out), g)


def main():
    SFX_DIR.mkdir(parents=True, exist_ok=True)
    for name, make, peak in [
        ("type", sfx_type, 0.70),
        ("type_quote", sfx_type_quote, 0.74),
        ("type_sentence", sfx_type_sentence, 0.72),
        ("error", sfx_error, 0.62),
        ("buzzer", sfx_buzzer, 0.84),
        ("scratch", sfx_scratch, 0.84),
        ("yay", sfx_yay, 0.78),
        ("vine_boom", sfx_vine_boom, 0.92),
        ("impact_hall", sfx_impact_hall, 0.92),
        ("sad_horn", sfx_sad_horn, 0.72),
        ("riser_1s", sfx_riser_1s, 0.80),
        ("whip", sfx_whip, 0.68),
        ("drop", sfx_drop, 0.92),
        ("success", sfx_success, 0.64),
        ("swish", sfx_swish, 0.62),
        ("boom", sfx_boom, 0.92),
        ("reverse", sfx_reverse, 0.64),
        ("blip", sfx_blip, 0.46),
        ("click", sfx_click, 0.54),
        ("stamp", sfx_stamp, 0.88),
        ("spinup", sfx_spinup, 0.74),
    ]:
        _save_wav(name, make(), peak)
    grain()
    print("ok: explainer sound effects (stereo hall impacts + warm ticks) and grain (21 sfx)")


if __name__ == "__main__":
    main()
