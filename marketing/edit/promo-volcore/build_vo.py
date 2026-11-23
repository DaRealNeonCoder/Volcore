"""Place the voiceover lines (vo-lines/lineN.wav from Windows TTS) on the video timeline.

Writes vo.wav (48 kHz mono) and vo-timeline.json (each word's start on the output timeline).
Edit PLACE to move a line; its speech onset lands on that second.
"""
import json
import struct
import wave
from pathlib import Path

HERE = Path(__file__).parent
PLACE = [0.10, 2.75, 6.25, 8.30, 10.85, 14.05]  # speech onset of each line, seconds
TOTAL = 17.9  # length of the scene cut (the sting adds 2.6 s after it)
RATE = 48000
SAPI_SCALE = 16000 / 48000  # SAPI reports word positions in 16 kHz units for a 48 kHz file


def read(path):
    with wave.open(str(path), "rb") as w:
        assert w.getframerate() == RATE and w.getnchannels() == 1 and w.getsampwidth() == 2
        data = w.readframes(w.getnframes())
    return list(struct.unpack(f"<{len(data) // 2}h", data))


def onset(samples, thresh=500, win=480):
    """First 10 ms window whose peak passes the threshold (about -36 dBFS)."""
    for i in range(0, len(samples), win):
        if max(abs(s) for s in samples[i:i + win]) >= thresh:
            return i
    return 0


def last_sound(samples, thresh=500, win=480):
    for i in range(len(samples) - win, 0, -win):
        if max(abs(s) for s in samples[i:i + win]) >= thresh:
            return i + win
    return len(samples)


out = [0] * int(TOTAL * RATE)
timeline = []
for n, at in enumerate(PLACE, start=1):
    s = read(HERE / "vo-lines" / f"line{n}.wav")
    a, b = onset(s), last_sound(s)
    clip = s[a:b]
    pos = int(at * RATE)
    if pos + len(clip) > len(out):
        raise SystemExit(f"line {n} runs past {TOTAL}s")
    for k, v in enumerate(clip):
        out[pos + k] = v
    words = json.loads((HERE / "vo-lines" / f"line{n}.json").read_text(encoding="utf-8-sig"))
    if isinstance(words, dict):
        words = [words]
    shift = at - a / RATE
    for w in words:
        timeline.append({"line": n, "text": w["text"], "start": round(w["start"] + shift, 3)})
    print(f"line {n}: {at:.2f}-{at + len(clip) / RATE:.2f} s")

with wave.open(str(HERE / "vo.wav"), "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(RATE)
    w.writeframes(struct.pack(f"<{len(out)}h", *out))
(HERE / "vo-timeline.json").write_text(json.dumps(timeline, indent=1), encoding="utf-8")
print(" ".join(f"{w['text']}@{w['start']}" for w in timeline))
