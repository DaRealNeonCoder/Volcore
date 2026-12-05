# gta-decomp: draft v5

## Session
2026-11-27. GTA 6 decompilation hook short. Keeps Sam Altman variant (IdleHardwareV3) untouched.
2026-11-28. v2: owner found v1 too fast, hard to follow, with a disconnected voice. Re-voiced and retimed.
v3: owner asked for no talk of earning money, more focus on helping the community, and no mention of alpha.
v4: owner asked for no end title card (reads as an ad), no on-screen text competing with the captions, and a
shorter cut.
v5: owner found the GPU visual plain and the code-bar visual odd. The host scene now shows a Hugging Face model page
and a simplified Volcore window; the closing scene scrolls PortWatch (owner's pick).
Earlier renders: `remotion/out/gta-decompilation-short-v1.mp4` to `-v4.mp4`.

## Brief
- Format: cinematic faceless short (IdleHardwareV3 visual style), 1080×1920, 30 fps, about 19 s.
- Brand: Volcore. Accent: orange (#E85D3A). Keyword highlight: neon green (#39FF14) for the decompilation theme.
- Voice: AI TTS (`en-US-AndrewMultilingualNeural`, -4%), **one continuous take** in `public/gta/vo/voice.wav`.
- Sound: voice + music bed ducked to this voice (`gta/music/bed.wav`, no riser or crash) + idle SFX set.
- Captions: one whole phrase at a time; words start grey and light up as spoken, keywords in green.
  No headlines or titles over the pictures. The screenshots and the Volcore window carry only their own small text.

## Storyboard (v5)
| Scene     | Time        | Picture                                                                                  | Voice                                                                                          |
|-----------|-------------|------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------|
| hook      | 0.0–3.7 s   | GTA 6 footage                                                                            | "Your GPU can help decompile GTA 6."                                                           |
| idle      | 3.7–7.0 s   | Graphics card, fans coasting to a stop, light strip going out; usage trace flatlines     | "Right now, it's probably just sitting idle."                                                  |
| host      | 7.0–14.4 s  | Hugging Face page for Qwen3-8B-GGUF; Volcore Host's Local AI page takes the Q4_K_M file, loads it, then shows "Working on a swarm assignment" | "With Volcore, it can run an AI model right on your PC, and join the swarm working on GTA 6." |
| community | 14.4–18.8 s | PortWatch: overall progress, then a scroll down to the race                              | "Every GPU helps. Join us."                                                                    |

## Composition
- File: `src/idle/GtaDecompShort.tsx` (composition id: `GtaDecomp`), registered in `src/Root.tsx`.
- Spoken script and pause lengths: `scripts/make_voice_gta.py`. It writes `src/idle/gta-timings.json`
  from the take's own word times; scenes, captions and picture cues all follow it. Do not edit it by hand.
- Screenshots, captured 2026-11-28 with Playwright in dark mode:
  - `public/gta/hf.jpg`: https://huggingface.co/Qwen/Qwen3-8B-GGUF at 640 px wide, 2x. The title row and the GGUF
    panel, stacked. If it is retaken, the `Q4` box in the composition marks the Q4_K_M row.
  - `public/gta/portwatch.jpg`: https://portwatch-vi.xyz/ at 432 px wide, 2.5x, cropped from "Overall progress" to the
    first entry of the race. It shows live figures (91.3%, leaders, removed builds) as of that day.
- The Volcore window is drawn in the composition from `desktop/src/LocalAI.tsx` and its styles. Its GPU and status
  text is illustrative.

## Decisions
- No earnings, rental or marketplace talk, and no mention of alpha (owner, 2026-11-28).
- No end card, logo or download button, and no titles over the pictures (owner, 2026-11-28).
- Idle comes before the swarm, so the voice goes from problem to what the GPU can do.
- "Join the swarm working on GTA 6" replaces "join the GTA 6 swarm": the two S sounds ran together.
- The closing line is "Join us.": "Come lend a hand" and "Lend a hand" were misheard in transcription checks.
- Neon green accent (#39FF14) replaces the yellow-gold of the idle short, to signal the GTA/terminal theme.
- The Sam Altman hook (IdleHardwareV3) is kept as-is; this is a separate composition.

## Open items (before posting)
- **Footage (cut 2026-11-28)**: `remotion/public/gta/footage.mp4` is an 85-frame highway-crash shot,
  5:43.47–5:46.30 of https://www.youtube.com/watch?v=W3ikbV7U3j0 (Undocumented Behavior).
  It is Xbox Series X gameplay, **not the PC build**; that video states nothing from the leaked build is shown.
  Its on-screen credit is "Xbox Series X capture: MotoGamesTV" (cropped out in 9:16), so credit them in the description.
- **PortWatch**: a third-party site; ask its owner or credit it in the post. Its page names builds GitHub removed and
  Take-Two takedowns.
- **Legal**: the same sources report Take-Two takedown notices (Nov 2026) around the GTA VI PC projects.
  Owner to decide whether a commercial ad should use this footage or invite people into a GTA 6 decompilation swarm.
- **Claim**: the video says a GPU joins a swarm working on GTA 6. That holds only while a GTA 6 task is published on
  the swarm and has `[local]` assignments for Local AI hosts.
- Nothing in the video says it needs Windows and an NVIDIA GPU, or where to get Volcore: put both in the post text.
- The old per-line files in `public/gta/vo/` (all but `voice.wav`) are unused; four of them speak an older script.

## Rebuild
From `marketing/remotion/`:
1. `python -I scripts/make_voice_gta.py`
2. `python -I scripts/make_music_gta.py`
3. `npx remotion render src/index.ts GtaDecomp out/gta-raw.mp4 --concurrency=1 --offthreadvideo-cache-size-in-bytes=134217728`
   (one worker: more ran out of memory on this PC)
4. Master with the it-reelsmaker skill's `master_audio.py out/gta-raw.mp4 -o out/gta-decompilation-short.mp4 --no-denoise`
   (−14 LUFS; denoise off because the "noise floor" it measures is the music bed).
