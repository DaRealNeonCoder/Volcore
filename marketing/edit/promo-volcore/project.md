# promo-volcore: draft v1

## Session
2026-11-18. First draft of the "rent out your GPU when you're not using it" promo. Plan and research: `docs/marketing/promo-video-plan.md`.

## Brief
- Format: "scenes only" promo (no footage), 1080x1920, 30 fps, 20.5 s (17.9 s of scenes + 2.6 s logo sting).
- Brand: `brands/volcore` (colors from `website/app/globals.css`, app icon as the logo, tone `tech`). Style "Brand", scene tone `feature`.
- Voice: AI voice, Windows built-in "Microsoft David Desktop" (local, nothing sent online). "Volcore" is spelled "Vole core" in `vo-tts.txt` so it is pronounced right.
- Sound: voice only. No music, no sound effects.
- Subtitles: none. Every spoken line has a matching scene.

## Storyboard
| Scene | Time | On screen | Voice |
|---|---|---|---|
| hook | 0.0-2.6 | Your GPU **sleeps** when you do. | Your GPU sleeps when you do. |
| slogan | 2.6-6.1 | Rent it out while it **idles**. | Volcore rents it out while you're not using it. |
| contrast | 6.1-10.7 | ~~Linux server setup~~ / One Windows app | No Linux server or port forwarding. Just one app on Windows. |
| stat | 10.7-13.9 | IN ALPHA · <5% · planned platform fee | And a planned platform fee under five percent. |
| cta | 13.9-17.9 | Volcore is in alpha · [Download for Windows] tapped | Volcore. Now in alpha. |
| sting | 17.9-20.5 | logo + "Compute for the work ahead." | (silence) |

## Decisions
- Draft claims are labelled: "planned" on the fee, "alpha" on the CTA (owner, 2026-11-18: fee will be under 5%, setup will get simpler, payouts will be live).
- The CTA ("Download for Windows") was picked by the agent from the website's download button, as a placeholder.
- The voice is compressed before mastering (`vo-proc.wav`); the raw TTS was too peaky to reach -14 LUFS.

## Open items
- To verify: the "Linux server setup" line comes from Vast.ai's hosting docs (agent-sourced).
- Confirm or replace the CTA, and add a link once there is a public URL.
- Swap the robotic Windows voice for a better one before posting (ElevenLabs needs an API key; a local neural voice needs a ~300 MB model download).
- validate warning: the hook is on screen for 1.87 s settled, shorter than the stat scene. Acceptable for the draft.

## Rebuild
From `marketing/`:
1. Voice: run `edit/promo-volcore/tts.ps1` once per line of `vo-tts.txt` into `vo-lines/lineN.wav` (`-PauseMs 0`), then `python edit/promo-volcore/build_vo.py` (line positions in `PLACE`).
2. Compress: `ffmpeg -i vo.wav -af "highpass=f=80,acompressor=threshold=-30dB:ratio=8:attack=1:release=40:makeup=14dB,alimiter=limit=0.2:attack=1:release=20:level=disabled" vo-proc.wav`
3. Scenes: `visual_plan.py validate edit/promo-volcore --sting`, `visual_plan.py export edit/promo-volcore --remotion remotion --props edit/promo-volcore/reelkit-props.json --subtitles none --sting`
4. Render: in `remotion/`, `npx remotion render ReelKit out/promo-volcore.mp4 --props=<absolute path>/edit/promo-volcore/reelkit-props.json`
5. Cover, voice, master: `poster.py pick` / `bake`, mux `vo-proc.wav`, `master_audio.py … --no-denoise`, `poster.py attach`.

Output: `remotion/out/volcore-promo-draft-v1.mp4` (-14.0 LUFS, true peak -4.5 dBFS, 615 frames).
