"""Draft AI voice, word timings and sound effects for the idle-hardware short.

Run from marketing/remotion:  python -I scripts/make_audio_idle.py [line ...]
Writes public/idle/vo/*.wav, public/idle/sfx/*.wav and src/idle/timings.json.
Name lines to regenerate only those; the others keep their current audio and timing.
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


def write_wav(name, samples):
    samples = np.clip(samples, -1, 1)
    data = (np.stack([samples, samples], axis=1) * 32767).astype(np.int16)
    with wave.open(str(SFX / f"{name}.wav"), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(48000)
        f.writeframes(data.tobytes())


def sfx():
    sr = 48000
    rng = np.random.default_rng(11)

    def t(sec):
        return np.arange(int(sr * sec)) / sr

    x = t(0.12)
    write_wav("pop", np.sin(2 * np.pi * (500 * x + 3000 * x * x)) * np.exp(-x * 38) * 0.5)
    x = t(0.05)
    write_wav("tick", np.sin(2 * np.pi * 2200 * x) * np.exp(-x * 120) * 0.3)
    x = t(0.06)
    write_wav("tap", (np.sin(2 * np.pi * 1400 * x) + rng.normal(0, 0.2, x.size)) * np.exp(-x * 90) * 0.3)
    x = t(0.45)
    noise = np.convolve(rng.normal(0, 1, x.size), np.ones(24) / 24, mode="same")
    write_wav("whoosh", noise * np.sin(np.pi * x / x[-1]) ** 2 * 0.7)
    x = t(0.4)
    thud = np.sin(2 * np.pi * (90 * x - 60 * x * x)) * np.exp(-x * 9) * 0.8
    write_wav("thud", thud)
    x = t(1.1)
    bell = sum(a * np.sin(2 * np.pi * f * x) * np.exp(-x * d) for f, a, d in [(1046.5, 0.4, 3.2), (1318.5, 0.3, 3.6), (2093, 0.12, 6)])
    write_wav("chime", bell * 0.7)
    # Very quiet room tone so gaps are never digital silence.
    x = t(45)
    white = rng.normal(0, 1, x.size)
    brown = np.zeros_like(white)
    for i in range(1, white.size):
        brown[i] = 0.995 * brown[i - 1] + white[i]
    brown -= np.convolve(brown, np.ones(2400) / 2400, mode="same")
    brown = np.convolve(brown, np.ones(8) / 8, mode="same")
    brown *= 10 ** (-52 / 20) / np.sqrt(np.mean(brown**2))
    write_wav("roomtone", brown * np.minimum(1, np.minimum(x, x[-1] - x) / 0.5))


async def main():
    for d in (VO, SFX, TIMINGS.parent):
        d.mkdir(parents=True, exist_ok=True)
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
