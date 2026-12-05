"""Caption file and chapter list for the Volcore YouTube explainer.

Run from marketing/remotion, after make_explainer_timeline.py:  python -I scripts/export_explainer_text.py
Writes marketing/edit/volcore-explainer/captions.srt (upload as the subtitle track) and chapters.txt (paste into the
YouTube description). Chapter starts come from the scenes named in CHAPTERS.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TL = json.loads((ROOT / "src" / "explainer" / "timeline.json").read_text(encoding="utf-8"))
OUT = ROOT.parent / "edit" / "volcore-explainer"
CHAPTERS = [
    ("fronts", "GTA 6, P vs NP, and your idle GPU"),
    ("ch1", "The marketplace: the original idea"),
    ("vast", "Why renting out a GPU is hard today"),
    ("tradeoff", "The trade-off nobody fixes"),
    ("host", "How the Volcore marketplace works"),
    ("ch2", "Volunteer AI: P vs NP and GTA 6"),
    ("insight", "The real problem: coordination"),
    ("second", "How volunteering on Volcore works"),
    ("localai", "Volunteer a GPU with Local AI"),
    ("wake", "Wrap-up"),
]


def stamp(t):
    ms = int(round(t * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    lines = [l for s in TL["scenes"] for l in s["lines"]]
    srt = []
    for i, l in enumerate(lines, 1):
        srt.append(f"{i}\n{stamp(l['start'])} --> {stamp(l['end'])}\n{l['text'].replace('*', '')}\n")
    (OUT / "captions.srt").write_text("\n".join(srt), encoding="utf-8")
    starts = {s["id"]: s["start"] for s in TL["scenes"]}
    ch = []
    for sid, name in CHAPTERS:
        t = 0 if sid == CHAPTERS[0][0] else starts[sid]
        ch.append(f"{int(t // 60)}:{int(t % 60):02d} {name}")
    (OUT / "chapters.txt").write_text("\n".join(ch) + "\n", encoding="utf-8")
    print(f"ok: {len(lines)} captions, {len(ch)} chapters")
    print("\n".join(ch))


if __name__ == "__main__":
    main()
