# volcore-explainer: thumbnails

Three 1280×720 thumbnails, drawn in code with the video's own parts: the graphics card from `kit.tsx`, the brand colours and Inter Tight. No image model was used. The code is `marketing/remotion/src/explainer/Thumb.tsx`.

```bash
cd marketing/remotion
node scripts/thumbnails.mjs        # all three; or: node scripts/thumbnails.mjs A
```

| File | What it shows | Best with title |
|---|---|---|
| `thumbnail.jpg` (main) | The video's GPU, fans stopped, "Zz", **GPU usage 2%**, a flat usage graph (the opening scene) | 1. "Your GPU sits idle 16 hours a day. Here's what I'm building." |
| `thumbnail-b.jpg` | The same GPU lit, linked to **P = NP?** inside a swarm of agent dots | 3. "I set out to rent out idle GPUs. Then I saw AI agents attack P vs NP." |
| `thumbnail-c.jpg` | **RENT IT** / **LEND IT** over the lit GPU (the video's closing line) | 1 or 2 |

With title 1, the main thumbnail shows the idle GPU as a number (2%), and the title explains it (16 hours a day). Neither repeats the other.

## What the neighbouring videos showed

I sorted 32 thumbnails by views. They came from searches on renting out a GPU, Vast.ai hosting, Salad, idle-GPU income, P vs NP and AI agents, Folding@home and the GTA 6 port.

- **GPU-rental videos all look alike**: a green-lit card, a dollar figure ($6/day, $150/month, $230), and often a face. The two most viewed (Modern Mining, 475K and 405K) are only a GPU rig and one big number.
- **Volcore can't show a dollar figure.** Payouts aren't live, and the video says so. The number is the idle card's usage instead, 2%, which is the video's opening shot.
- **Brand orange on near-black was the only thumbnail that wasn't green** in a mock feed of those videos, and "2%" stays readable down to 120×68.
- **P vs NP videos that do well lead with curiosity**: "Mathematics: Spectator Sport?" (95K) and Caleb Writes Code's "P vs NP explained" (78K). DATA-UNI's clean scoreboard card got 729 views. The variant uses big "P = NP?" over the swarm.
- Undocumented Behavior's GTA 6 thumbnails (293K to 498K) set two numbers against each other over the game's art. That art is Rockstar's, so nothing here borrows from it.

## Choices

- No logo. The bottom-right corner is where YouTube puts the duration, and the old draft's logo sat there.
- That earlier draft in `Thumb.tsx` ("YOUR GPU IS IDLE. Rent it. Or lend it." plus a subtitle, 11 words) is replaced. It repeated the title and was too wordy for a phone.
- "RENT IT" with a $ icon suggests earning. The video says payouts aren't live yet, and its own closing scene uses the same chip, so C stays honest. Still, it is the variant to drop if that feels like too much of a promise.
- I checked each one in a mock feed at desktop size and at 168×94, and in grayscale. The background is lifted slightly so the edges stay visible in YouTube's dark mode.

## A/B test

In YouTube Studio, use Test & Compare with all three, the main one first. It picks by share of watch time and needs a few thousand impressions. With low traffic it reports "inconclusive" and keeps the first one. Since December 2025 it can also test titles, so title 1 + main against title 3 + B is a fair test.
