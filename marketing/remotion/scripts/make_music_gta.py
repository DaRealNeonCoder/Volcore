"""Music bed for the GTA decompilation short: the idle short's synth, cut and ducked to this voice.

Run from marketing/remotion, after make_voice_gta.py:  python -I scripts/make_music_gta.py
Writes public/gta/music/bed.wav.
"""

import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_music_idle as synth  # noqa: E402

timings = json.loads((synth.ROOT / "src" / "idle" / "gta-timings.json").read_text(encoding="utf-8"))
scenes = timings["scenes"]

synth.OUT = synth.ROOT / "public" / "gta" / "music" / "bed.wav"
length = math.ceil(timings["duration"] * 30) / 30
# The second value is where the synth puts its riser and crash. Past the end, so there is neither: this cut has no
# call to action to announce.
synth.cut_length = lambda: (length, length + 10)
# One window per scene, so the bed rises only in the pauses between scenes, not between words.
synth.speech_windows = lambda: [(s["words"][0]["start"], s["words"][-1]["end"]) for s in scenes]
synth.main()
