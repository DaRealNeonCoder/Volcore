"""AI voice and word timings for the GTA decompilation short.

Run from marketing/remotion:  python -I scripts/make_voice_gta.py
Then rebuild the music, which ducks under these timings:  python -I scripts/make_music_gta.py
Writes public/gta/vo/voice.wav and src/idle/gta-timings.json.

The whole script is spoken in ONE take, so the tone carries from line to line. The take is then
opened up at the pauses between scenes (PAUSE) to give each picture time to land. Captions and
picture cues come from the word times of that same take, so they cannot drift from the voice.
"""

import asyncio
import json
import subprocess
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "gta" / "vo" / "voice.wav"
TIMINGS = ROOT / "src" / "idle" / "gta-timings.json"
VOICE = "en-US-AndrewMultilingualNeural"
RATE = "-4%"
SR = 48000

# Scene name -> the caption phrases spoken in it. Each phrase is one caption on screen.
SCRIPT = [
    ("hook", ["Your GPU can help", "decompile GTA 6."]),
    ("idle", ["Right now,", "it's probably just sitting idle."]),
    ("host", ["With Volcore,", "it can run an AI model", "right on your PC,", "and join the swarm working on GTA 6."]),
    ("community", ["Every GPU helps.", "Join us."]),
]
# Silence before each scene's first word, in seconds (never shorter than the take's own pause).
PAUSE = {"idle": 0.80, "host": 1.15, "community": 0.90}
LEAD = 0.30  # silence before the first word
CUT = 0.40  # the picture changes this long before a scene's first word
TAIL = 1.50  # the last picture holds this long after the last word


async def speak(text):
    import edge_tts

    for attempt in range(1, 13):
        words, audio = [], bytearray()
        com = edge_tts.Communicate(text, VOICE, rate=RATE, boundary="WordBoundary")
        try:
            async for chunk in com.stream():
                if chunk["type"] == "audio":
                    audio.extend(chunk["data"])
                elif chunk["type"] == "WordBoundary":
                    start = chunk["offset"] / 1e7
                    words.append({"text": chunk["text"], "start": start, "end": start + chunk["duration"] / 1e7})
            return bytes(audio), words
        except edge_tts.exceptions.NoAudioReceived:
            if attempt == 12:
                raise
            await asyncio.sleep(min(5 * attempt, 30))


def decode(mp3):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", "pipe:0", "-f", "s16le", "-ac", "1", "-ar", str(SR), "pipe:1"],
        input=mp3, capture_output=True, check=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.int16).copy()


def bare(t):
    return "".join(c for c in t.lower() if c.isalnum())


def align(spoken):
    """Pair the script's tokens (with their punctuation) with the spoken word times, scene by scene."""
    i, scenes = 0, []
    for name, phrases in SCRIPT:
        words = []
        for p, phrase in enumerate(phrases):
            for token in phrase.split():
                want, got, first = bare(token), "", i
                while len(got) < len(want) and i < len(spoken):
                    got += bare(spoken[i]["text"])
                    i += 1
                if got != want:
                    raise SystemExit(f"voice and script disagree at '{token}' (heard '{got}')")
                words.append({"text": token, "phrase": p, "start": spoken[first]["start"], "end": spoken[i - 1]["end"]})
        scenes.append({"name": name, "words": words})
    if i != len(spoken):
        raise SystemExit("the voice said more words than the script holds")
    return scenes


async def main():
    mp3, spoken = await speak(" ".join(" ".join(p) for _, p in SCRIPT))
    take = decode(mp3)
    scenes = align(spoken)

    pieces, length, read, shift = [], 0, 0, 0.0

    def put(samples):
        nonlocal length
        pieces.append(samples)
        length += samples.size

    # Trim the take's leading silence to LEAD.
    shift = LEAD - scenes[0]["words"][0]["start"]
    if shift >= 0:
        put(np.zeros(int(round(shift * SR)), np.int16))
    else:
        read = int(round(-shift * SR))

    prev_end = None
    for scene in scenes:
        first = scene["words"][0]["start"]
        if prev_end is not None:
            extra = max(0.0, PAUSE[scene["name"]] - (first - prev_end))
            if extra:
                # Open the pause at its middle, where the take is silent.
                at = int(round((prev_end + first) / 2 * SR))
                put(take[read:at])
                put(np.zeros(int(round(extra * SR)), np.int16))
                read = at
                shift += extra
        prev_end = scene["words"][-1]["end"]
        for w in scene["words"]:
            w["start"] = round(w["start"] + shift, 3)
            w["end"] = round(w["end"] + shift, 3)

    end = scenes[-1]["words"][-1]["end"]
    total = end + TAIL
    put(take[read:])
    track = np.concatenate(pieces)[: int(round(total * SR))]
    track = np.pad(track, (0, int(round(total * SR)) - track.size))

    for k, scene in enumerate(scenes):
        scene["start"] = 0.0 if k == 0 else round(scene["words"][0]["start"] - CUT, 3)
    for k, scene in enumerate(scenes):
        scene["end"] = round(scenes[k + 1]["start"] if k + 1 < len(scenes) else total, 3)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes(track.tobytes())
    TIMINGS.write_text(json.dumps({"duration": round(total, 3), "scenes": scenes}, indent=1), encoding="utf-8")
    for s in scenes:
        print(f"{s['name']:5} {s['start']:6.2f}-{s['end']:6.2f}  speech {s['words'][0]['start']:.2f}-{s['words'][-1]['end']:.2f}  "
              + " ".join(w["text"] for w in s["words"]))
    print("ok", round(total, 2), "s")


if __name__ == "__main__":
    asyncio.run(main())
