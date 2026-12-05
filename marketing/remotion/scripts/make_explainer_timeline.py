"""Timeline for the Volcore YouTube explainer (captions only, no voice).

Run from marketing/remotion:  python -I scripts/make_explainer_timeline.py
Reads src/explainer/script.json and writes src/explainer/timeline.json: when every caption line and scene starts and
ends, in seconds. Each line stays up long enough to read (READ_CPS characters a second, with a floor). Also prints the
YouTube chapter list.
"""

import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src" / "explainer" / "script.json"
OUT = ROOT / "src" / "explainer" / "timeline.json"
FPS = 30
READ_CPS = 17.0  # close to the 17 cps subtitle norm; the picture carries part of each line
MIN_LINE = 1.7
BASE = 0.42  # time to notice a new line
GAP = 0.12  # between lines in a scene
LEAD = 0.3  # before a scene's first line
TAIL = 0.45  # after a scene's last line


def plain(t):
    return t.replace("*", "")


def line_time(t, hold):
    chars = len(plain(t))
    words = len(plain(t).split())
    # Numbers and names read slower than prose.
    dense = len(re.findall(r"[\d$¢%]", t)) * 0.03
    return max(MIN_LINE, BASE + chars / READ_CPS + dense) + hold + (0.15 if words <= 3 else 0)


def main():
    script = json.loads(SRC.read_text(encoding="utf-8"))
    t = 0.0
    scenes, chapters = [], []
    for s in script["scenes"]:
        start = t
        lines = []
        if s.get("lines"):
            cur = start + LEAD
            for raw in s["lines"]:
                text, hold = (raw, 0.0) if isinstance(raw, str) else (raw["t"], raw.get("hold", 0.0))
                d = line_time(text, hold)
                lines.append({"text": text, "start": round(cur, 3), "end": round(cur + d, 3)})
                cur += d + GAP
            end = cur - GAP + TAIL
        else:
            end = start + s.get("dur", 3.0)
        end = math.ceil(end * FPS) / FPS
        if s.get("chapter"):
            chapters.append((start, s["chapter"]))
        scenes.append({k: v for k, v in s.items() if k != "lines"} | {"start": round(start, 3), "end": round(end, 3), "lines": lines})
        t = end
    OUT.write_text(json.dumps({"fps": FPS, "duration": round(t, 3), "scenes": scenes}, indent=1, ensure_ascii=False), encoding="utf-8")
    words = sum(len(plain(l["text"]).split()) for s in scenes for l in s["lines"])
    print(f"ok {OUT.name}: {len(scenes)} scenes, {words} words, {t:.1f} s ({int(t // 60)}:{int(t % 60):02d})")
    for st, name in chapters:
        print(f"  {int(st // 60)}:{int(st % 60):02d} {name}")


if __name__ == "__main__":
    main()
