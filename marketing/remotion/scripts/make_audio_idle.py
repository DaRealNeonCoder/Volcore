"""Draft AI voice, word timings and sound effects for the idle-hardware short.

Run from marketing/remotion:
  python -I scripts/make_audio_idle.py [line ...]   voice for the named lines (all if none), then sound effects
  python -I scripts/make_audio_idle.py sfx          sound effects only; voice and timings are kept
Writes public/idle/vo/*.wav, public/idle/sfx/*.wav and src/idle/timings.json.
Blueprint: marketing/idle-hardware-short-blueprint.md.
"""

import asyncio
import json
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
VO = ROOT / "public" / "idle" / "vo"
SFX = ROOT / "public" / "idle" / "sfx"
TIMINGS = ROOT / "src" / "idle" / "timings.json"
VOICE = "en-US-AndrewMultilingualNeural"
RATE = "+10%"
SR = 48000

LINES = {
    "quote": "Sam Altman says the RAM in your PC is a quite terrible use of the world's memory.",
    "point": "His argument? It sits idle most of the time.",
    "tweet": "Then the internet lost it, and he said he actually wants you to have tons of memory.",
    "gpu": "Fine. Keep your RAM. But your graphics card sits idle too.",
    "worth": "So what's it actually worth to rent it out?",
    "full": "At fifty cents an hour, rented all month, that's three hundred and sixty dollars.",
    "real": "Rented thirty-five percent of the time? About a hundred and twenty-six.",
    "power": "Power for a big card running flat out costs thirty to a hundred dollars a month, depending on your rates.",
    "yours": "So it's your hardware, and your call when it's shared.",
    "cta": "Volcore. Now in alpha, for Windows and NVIDIA.",
}
# Spoken word sequences shown differently in the captions.
DISPLAY = {
    ("fifty", "cents"): "50¢",
    ("three", "hundred", "and", "sixty", "dollars"): "$360",
    ("thirty-five", "percent"): "35%",
    ("a", "hundred", "and", "twenty-six"): "$126",
    ("thirty",): "$30",
    ("a", "hundred", "dollars"): "$100",
}


def norm(t):
    return t.strip(".,?!").lower()


def merge_display(words):
    out, i = [], 0
    while i < len(words):
        for seq, shown in sorted(DISPLAY.items(), key=lambda kv: -len(kv[0])):
            n = len(seq)
            got = tuple(norm(w["text"]) for w in words[i:i + n])
            if got == seq:
                tail = words[i + n - 1]["text"]
                punct = tail[len(tail.rstrip(".,?!")):]
                out.append({"text": shown + punct, "start": words[i]["start"], "end": words[i + n - 1]["end"]})
                i += n
                break
        else:
            out.append(words[i])
            i += 1
    return out


async def tts(name, text):
    import edge_tts

    for attempt in range(1, 4):
        try:
            return await tts_once(name, text)
        except edge_tts.exceptions.NoAudioReceived:
            if attempt == 3:
                raise
            await asyncio.sleep(2 * attempt)


async def tts_once(name, text):
    import edge_tts

    words, audio = [], bytearray()
    com = edge_tts.Communicate(text, VOICE, rate=RATE, boundary="WordBoundary")
    async for chunk in com.stream():
        if chunk["type"] == "audio":
            audio.extend(chunk["data"])
        elif chunk["type"] == "WordBoundary":
            start = chunk["offset"] / 1e7
            words.append({"text": chunk["text"], "start": start, "end": start + chunk["duration"] / 1e7})
    mp3 = VO / f"{name}.mp3"
    mp3.write_bytes(bytes(audio))
    wav = VO / f"{name}.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(mp3), "-ar", "48000", "-ac", "2", str(wav)], check=True)
    mp3.unlink()
    # The line ends at its last spoken word, not at the end of the file.
    return {"duration": words[-1]["end"] if words else 0.0, "words": merge_display(words)}


# ---------- sound effects ----------
# Each one is synthesized here, so there is no licence to clear. The composition places them
# (src/idle/IdleHardwareV3.tsx, SFX list) and sets their level.

rng = np.random.default_rng(11)


def write_wav(name, samples):
    samples = np.clip(samples, -1, 1)
    data = (np.stack([samples, samples], axis=1) * 32767).astype(np.int16)
    with wave.open(str(SFX / f"{name}.wav"), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes(data.tobytes())


def save(name, y, peak=0.85):
    write_wav(name, y / np.max(np.abs(y)) * peak)


def t_(sec):
    return np.arange(int(SR * sec)) / SR


def noise(n):
    return rng.normal(0, 1, n)


def lp(x, fc):
    """One-pole low-pass. fc is a frequency in Hz, or one value per sample."""
    fc = np.broadcast_to(np.asarray(fc, dtype=float), x.shape)
    a = np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(x.size):
        acc = (1 - a[i]) * x[i] + a[i] * acc
        y[i] = acc
    return y


def hp(x, fc):
    return x - lp(x, fc)


def log_sweep(lo, hi, n, power=1.0):
    k = np.linspace(0, 1, n) ** power
    return lo * (hi / lo) ** k


def sfx_whoosh():
    x = t_(0.6)
    u = x / x[-1]
    return lp(noise(x.size), log_sweep(300, 7000, x.size, 1.5)) * np.sin(np.pi * u) ** 2 * (0.35 + 0.65 * u)


def sfx_riser():
    x = t_(2.4)
    u = x / x[-1]
    air = lp(noise(x.size), log_sweep(250, 12000, x.size, 2.0)) * u ** 2.2
    sweep = np.sin(2 * np.pi * np.cumsum(180 + 720 * u ** 2) / SR) * u ** 3 * 0.5
    return air + sweep


def sfx_impact():
    x = t_(1.6)
    body = np.sin(2 * np.pi * np.cumsum(36 + 160 * np.exp(-x * 9)) / SR) * np.exp(-x * 3.2)
    thump = np.sin(2 * np.pi * 110 * x) * np.exp(-x * 14) * 0.5
    click = lp(noise(x.size), 2500) * np.exp(-x * 350) * 1.5
    return body + thump + click


def sfx_thud():
    x = t_(0.4)
    body = np.sin(2 * np.pi * np.cumsum(42 + 70 * np.exp(-x * 25)) / SR) * np.exp(-x * 11)
    click = lp(noise(x.size), 1800) * np.exp(-x * 300) * 0.6
    return body + click


def sfx_pop():
    x = t_(0.12)
    return np.sin(2 * np.pi * (500 * x + 3000 * x * x)) * np.exp(-x * 38)


def sfx_tick():
    x = t_(0.05)
    return np.sin(2 * np.pi * 2200 * x) * np.exp(-x * 120) + hp(noise(x.size), 3000) * np.exp(-x * 400) * 0.4


def sfx_tap():
    x = t_(0.06)
    return (np.sin(2 * np.pi * 1400 * x) + noise(x.size) * 0.2) * np.exp(-x * 90)


def sfx_clack():
    # A switch: a hard crack, then a plastic thock as it bottoms out.
    x = t_(0.14)
    crack = hp(noise(x.size), 1800) * np.exp(-x * 260)
    thock = np.sin(2 * np.pi * np.cumsum(190 - 70 * np.clip(x / 0.06, 0, 1)) / SR) * np.exp(-x * 40) * 0.6
    return crack * 1.2 + thock


def sfx_coin():
    # A till: two inharmonic bell strikes.
    x = t_(1.0)
    y = np.zeros_like(x)
    for off, amp in [(0.0, 1.0), (0.085, 0.6)]:
        d = np.clip(x - off, 0, None)
        bell = sum(a * np.sin(2 * np.pi * f * d) * np.exp(-d * k) for f, a, k in [(1568, 0.5, 4.0), (2349, 0.35, 4.5), (3136, 0.25, 6.0), (4699, 0.12, 9.0)])
        y += bell * amp * (x >= off)
    return y


def sfx_zap():
    # Electric crackle over a mains-style buzz.
    x = t_(0.7)
    spark = noise(x.size) * (rng.random(x.size) < 0.03)
    crackle = hp(lp(spark, 5000), 900) * np.exp(-x * 6) * 2.0
    buzz = sum(np.sin(2 * np.pi * 90 * k * x) / k for k in range(1, 8)) * (0.5 + 0.5 * np.sin(2 * np.pi * 37 * x)) * np.exp(-x * 3.5) * 0.35
    return crackle + buzz


def sfx_fan():
    # Fans spinning down: the blade-pass tone falls to zero as the air noise fades.
    x = t_(1.6)
    dur = x[-1]
    phase = 2 * np.pi * (150 * dur / 3) * (1 - (1 - x / dur) ** 3)
    env = (1 - x / dur) ** 1.3
    body = lp(noise(x.size), 900) * 1.5 * (0.5 + 0.5 * np.sin(phase))
    return (body + 0.25 * np.sin(phase)) * env


def sfx_glitch():
    x = t_(0.25)
    steps = np.repeat(noise(x.size // 12 + 2), 12)[: x.size]
    crushed = np.round(steps * 3) / 3
    return lp(crushed, 6000) * np.exp(-x * 14)


def sfx_chime():
    x = t_(1.1)
    return sum(a * np.sin(2 * np.pi * f * x) * np.exp(-x * d) for f, a, d in [(1046.5, 0.4, 3.2), (1318.5, 0.3, 3.6), (2093, 0.12, 6), (2637, 0.08, 7)])


def roomtone():
    # Very quiet room tone so gaps are never digital silence.
    x = t_(45)
    white = noise(x.size)
    brown = np.zeros_like(white)
    for i in range(1, white.size):
        brown[i] = 0.995 * brown[i - 1] + white[i]
    brown -= np.convolve(brown, np.ones(2400) / 2400, mode="same")
    brown = np.convolve(brown, np.ones(8) / 8, mode="same")
    brown *= 10 ** (-52 / 20) / np.sqrt(np.mean(brown**2))
    return brown * np.minimum(1, np.minimum(x, x[-1] - x) / 0.5)


def sfx():
    for name, make, peak in [
        ("whoosh", sfx_whoosh, 0.8),
        ("riser", sfx_riser, 0.85),
        ("impact", sfx_impact, 0.95),
        ("thud", sfx_thud, 0.9),
        ("pop", sfx_pop, 0.6),
        ("tick", sfx_tick, 0.6),
        ("tap", sfx_tap, 0.6),
        ("clack", sfx_clack, 0.85),
        ("coin", sfx_coin, 0.8),
        ("zap", sfx_zap, 0.8),
        ("fan", sfx_fan, 0.7),
        ("glitch", sfx_glitch, 0.8),
        ("chime", sfx_chime, 0.7),
    ]:
        save(name, make(), peak)
    # The room tone is kept unless it is missing, so re-running sfx does not change the bed under the cut.
    if not (SFX / "roomtone.wav").exists():
        write_wav("roomtone", roomtone())


async def main():
    for d in (VO, SFX, TIMINGS.parent):
        d.mkdir(parents=True, exist_ok=True)
    if sys.argv[1:] == ["sfx"]:
        sfx()
        print("ok: sound effects")
        return
    only = set(sys.argv[1:])
    kept = json.loads(TIMINGS.read_text(encoding="utf-8")) if only and TIMINGS.exists() else {}
    timings = {}
    for name, text in LINES.items():
        if only and name not in only and name in kept:
            timings[name] = kept[name]
        else:
            timings[name] = await tts(name, text)
        print(name, round(timings[name]["duration"], 2), " ".join(w["text"] for w in timings[name]["words"]))
    sfx()
    TIMINGS.write_text(json.dumps(timings, indent=1), encoding="utf-8")
    print("ok")


if __name__ == "__main__":
    asyncio.run(main())
