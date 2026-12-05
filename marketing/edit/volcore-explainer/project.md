# volcore-explainer: draft v1

## Session
2026-11-28. First cut of a long-form YouTube video about Volcore: captions only (no voice), motion graphics, synthesized
music and sound effects. Problem, why competitors fall short, and the solution, first for the marketplace (the original
idea), then for volunteer AI (added after the P vs NP agent fleet and the GTA 6 PC port efforts in November 2026).
Research behind the structure and the claims: `research.md`.

## Brief
- Format: 16:9, 1920×1080, 30 fps, 7:37. Composition id `VolcoreExplainer`.
- Voice: none. The captions carry the story at about 17 characters a second (the subtitle norm), one line at a time,
  key words in orange.
- Brand: Volcore dark (#0C0D12), accent orange (#E85D3A / #FF7A4D), Inter Tight + Inter, JetBrains Mono for code.
- Sound: synthesized bed that follows the story (sparse on problems, full on solutions, silent on "Coordination"),
  about 470 synthesized sound effects, room tone. Nothing to license.

## Structure
| Time | Chapter | Scenes |
|---|---|---|
| 0:00 | Intro | Idle GPU winds down · the two fronts (P vs NP, GTA 6) · Volcore title and the two halves |
| 0:32 | Part 1: The marketplace | 16 idle hours a day · AI demand · two kinds of option · Vast.ai's five walls · "Hosting on Vast is work." · unverified rigs · Salad's three steps and the catch · 25¢ vs 18¢ · the trade-off and the empty corner · Volcore Host · box in a box · five gates · Salad hand-off · renter billing · what we won't pretend |
| 3:26 | Part 2: Volunteer AI | November 2026 · P vs NP with a Sudoku · the pequalnp.com fleet · GTA 6 and Leonida · "Coordination." · merges that clash, tests that test nothing · every step taken · the paywall · Folding@home · the second half · publish · one sentence · leases · review · Local AI |
| 7:00 | Wrap-up | The GPU wakes up: rent it out or lend it · outro and comment question · end card |

## Files
- Script and caption text: `marketing/remotion/src/explainer/script.json`. Edit lines here.
- Timing: `scripts/make_explainer_timeline.py` writes `src/explainer/timeline.json`. Do not edit the JSON by hand.
- Scenes: `src/explainer/scenesA.tsx` (intro, Part 1), `scenesB.tsx` (Part 2, wrap-up), shared parts in `kit.tsx`,
  captions, tags and the sound-effect cue sheet in `Explainer.tsx`.
- Music: `scripts/make_music_explainer.py` → `public/explainer/music.wav` (scene → level and mood table at the top).
- Extra SFX and grain: `scripts/make_sfx_explainer.py` → `public/explainer/`. The idle short's set in
  `public/idle/sfx/` is reused.
- Review stills: `node scripts/stills_explainer.mjs [sceneId[@seconds] ...]` → `out/explainer-stills/`.
- YouTube text: `captions.srt`, `chapters.txt` (from `scripts/export_explainer_text.py`) and `description.md`.
- Thumbnails: `src/explainer/Thumb.tsx`, rendered by `node scripts/thumbnails.mjs` into `thumbnail.jpg` (main),
  `thumbnail-b.jpg` and `thumbnail-c.jpg`. Research and the A/B plan: `thumbnail.md`.

## Rebuild
From `marketing/remotion/`:
1. `python -I scripts/make_explainer_timeline.py`
2. `python -I scripts/make_music_explainer.py` (after any timing change)
3. `python -I scripts/export_explainer_text.py`
4. `node scripts/render_explainer.mjs` (add `--fresh` after changing anything on screen). It renders the picture in
   2,000-frame chunks into `out/explainer-chunks/`, renders the sound once, joins them and masters to −14 LUFS
   (two-pass loudnorm) into `out/volcore-explainer.mp4`. A chunk that exists is reused, so a crash resumes where it
   stopped. It uses two workers: one long render with three ran this 7 GB PC out of memory, and a single
   `npx remotion render` of the whole cut lost everything when one image failed to load at frame 11,920.
5. Thumbnail: `npx remotion still src/index.ts VolcoreExplainerThumb ../edit/volcore-explainer/thumbnail.jpg`

## Delivered (2026-11-29)
- `marketing/remotion/out/volcore-explainer.mp4`: 7:37.5, 1920×1080, 30 fps, H.264 CRF 18, AAC 256 kb/s,
  −14.0 LUFS integrated, −0.7 dBFS peak, 249 MB. `out/` is gitignored.
- `thumbnail.jpg` (1280×720), `captions.srt`, `chapters.txt`, `description.md` in this folder.

## Claims and where they come from
Every figure on screen is either from Volcore's own code and docs or credited on screen to a named source.
- 16 idle hours a day: Max Voltage's typical estimate, labelled as such. Not a measurement.
- Vast.ai setup (Ubuntu, BIOS, ~500 Mbps, CGNAT, pricing) and "Hosting on Vast is work.": Max Voltage, who runs 36 GPUs
  on Vast. His video is sponsored by Salad; the source tag says so.
- 25¢ vs 18¢ an hour for an RTX 4090: the same video, his own figures under normal demand.
- Five RTX 5090s, about $250 in the first month: BearMarketMiner (his title says $230; he says about $250 in the video).
- pequalnp.com opened Nov 22; 7,500+ sessions in 32 hours; Lean checks every step: DATA-UNI's video and the site.
- Every open step taken, volunteers rechecking: Graham Paasch's video.
- Leonida: ~500 code contributors in a weekend, most AI-assisted; 444 merges in 8 minutes; 350+ test sets that never
  ran the code, 150+ thrown out: Undocumented Behavior's video.
- Folding@home 2.4 exaflops, April 2020, faster than the Top500 combined: widely reported; the bar for the Top500 is drawn
  shorter but carries no number.
- Volcore: one Windows app, outbound connection (`desktop/src/services/providerClient.ts`), resource limits and
  fullscreen pause (`desktop/src/App.tsx`), WSL2 VM + hardened container, zero Windows drives, network off by default
  (`SECURITY.md`), five gates (`website/components/job-journey.tsx`), Salad hand-off (`desktop/src-tauri/src/salad.rs`),
  $0.50/h GPU rate and the hold (`server/app.js`), payouts not live (`IMPLEMENTATION_PLAN.md`), swarm protocol, leases
  and review (`website/public/join.txt`, `server/lib/swarm.js`), Local AI models, sizes and SHA-256 pinning (`README.md`).
- Illustrative, not real data: the Volcore Host values (12/16 GB, 50%, 80°C), the renter example (43 minutes, $0.36),
  the publish form's goal and repo, the review cards, the SHA-256 string and revision in the Local AI scene, the GPU
  usage trace, the request cards in the demand scene.

## Decisions
- Captions only, as asked. No logos or footage from Vast.ai, Salad, pequalnp.com or GTA 6: names in text only.
- Competitors are criticised only with their own hosts' words and numbers, with the source on screen. Salad gets credit
  for being easy, and Volcore works alongside it (the hand-off scene).
- The marketplace section says outright that Volcore is in alpha and payouts are not live, in line with the website's
  "What we won't pretend". The video never says hosts earn money today.
- "For now there's one public task at a time, and I review the work": matches the current owner-only publishing.
- No claim that Volcore hosts a GTA 6 task. GTA 6 appears only as one of the two efforts that led to the swarm.
- The first swarm commit (Nov 23, 2026, the day after pequalnp.com opened) is shown as a small tag in "the second half".

## Open items (before posting)
- Watch it once with sound on. The music and effects were checked by loudness only, not by ear.
- The description links the sources. Check the YouTube links still work and that you are happy naming Vast.ai and
  Salad.
- The GTA 6 effort faces takedowns (Take-Two DMCA notices, Nov 2026). The video only reports what its contributors did,
  but decide whether you want the topic in a company video.
- The end card is 6 s. YouTube end screens need 5–20 s; add the subscribe and video elements in YouTube Studio.
