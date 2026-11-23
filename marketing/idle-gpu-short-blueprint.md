# Idle GPU short: blueprint (v1, for approval)

Blueprint only. Nothing is recorded or rendered yet.

This follows the show-off method: content first, one outline, then the video. The show-off skill itself makes HTML pages and screenshots, so it does not make video. The video would be built the way the Tipwell short was (scene code, a voice, a master pass) on the same kit as [promo-volcore](edit/promo-volcore/project.md).

## The piggyback

**Clip to ride:** the early-November 2026 news that Microsoft filed a patent application to pay gamers for idle GPUs. The reaction is already out there: a YouTube Short titled "Microsoft Wants to PAY You for Your Idle GPU!" ([youtube.com/shorts/BTMknr-fUAU](https://www.youtube.com/shorts/BTMknr-fUAU)), and posts calling the idea "cook my GPU for pennies? Nah."

**What we borrow:** the news as the hook, then the question people are already asking, answered with numbers they can check on screen.

**What we do not borrow:** footage from those clips, or any framing that suggests Microsoft is involved with Volcore. The video uses text, our own screens and arithmetic.

**Caveats before posting:**
- I have not watched the Short and have no view count for it. Check its views on the platform before calling it popular.
- It is a patent application, not a product. Some posts say "patented" or "Microsoft will pay you." The video says "filed a patent application" and "not a product."
- The news ages. Post while it is still news.

## One line

A 40-second, 9:16 short. It opens on Microsoft's filing, does the power math on screen, shows the rental math as a range, and ends on the thing that decides it: how often the GPU gets rented. Volcore is the Windows and NVIDIA option, in alpha.

**Viewer:** a Windows gamer with an NVIDIA GPU who already leaves the PC on.

## Hook variants

| | Opening | Pattern | Risk |
|---|---|---|---|
| **A (main)** | "Microsoft filed a patent application to pay gamers for idle GPUs. Before you say yes, do the power math." | News, then stakes | Depends on the news still being fresh |
| **B** | "Would you rent your GPU to a stranger at $0.50 an hour? Here's what's left after power." | Question premise, from the skeptics | "What's left" needs the power math shown before anything is netted |
| **C** | "Same GPU. Same rate. What changes your monthly number is how often it gets rented." | Curiosity gap | Does not use the news |

Test A first. Run B and C as alternates. All three share one body.

## Beat sheet (hook A)

1080 × 1920, 30 fps, about 40 s. Every line is on screen, because many people watch muted. The voice is an open item (see below).

| Time | On screen | Visual | Sound |
|---|---|---|---|
| 0.0–3.0 | **Microsoft filed a patent application to pay gamers for idle GPUs.** Paid in credits, AI access or cash. A filing, not a product. | Dark frame, headline types on. No footage. | Voice |
| 3.0–6.5 | **Before you say yes, do the power math.** | Calculator screen builds: 450 W × 24 h × 30 days = 324 kWh | Voice |
| 6.5–10.5 | **About $32 at $0.10/kWh. About $97 at $0.30/kWh.** Full draw all month. A ceiling, not a forecast. | Two rows highlight; the assumption line stays visible | Voice, tick |
| 10.5–15.0 | **Volcore's default rate: $0.50 an hour.** 720 hours. Gross, before fees and downtime. | Bar at 100% rented: $360 | Voice |
| 15.0–20.0 | **Same card. Same rate. Only the rented hours change.** | Three rows: 15% → $54 · 35% → $126 · 60% → $216 | Voice, ticks |
| 20.0–25.0 | **Utilization decides it, not the price.** | The 35% row holds; the others dim | Voice |
| 25.0–29.0 | **Vast.ai's host setup starts with an Ubuntu server.** Volcore Host is a Windows app. Windows 10 or 11, 64-bit, NVIDIA GPU. | Live-mode screen of the host app's GPU limit setting (not demo) | Voice |
| 29.0–33.0 | **Planned platform fee: under 5%.** | "Planned" stays on screen the whole time | Voice |
| 33.0–38.0 | **Depends on utilization and power price. Not a guaranteed income.** Volcore is in alpha. | End card with the download button | Voice, soft chime |
| 38.0–40.0 | Volcore · alpha | Plain end frame | None |

## Claims we will not make

- **Any payout, or that hosts get paid.** The Stripe payout flow has not run against a real account (`IMPLEMENTATION_PLAN.md`, Phase 2.2 and Phase 3).
- **"Easier" than Salad.** Any setup comparison is scoped to Vast.ai and RunPod.
- **"Cheaper" for renters.** Volcore's $0.50 default is above Vast.ai's archived median for an RTX 4090 ($0.39 an hour).
- **"Passive income."** The plan bans the phrase.
- **A net monthly number.** The video shows gross and power separately. A net figure needs the card's idle wattage, which is not measured yet.
- **"Just one app."** The sandbox install imports a WSL2 distro (`desktop/src-tauri/src/lib.rs:184`), so setup is more than one step. The draft v1 line "Just one app on Windows" is dropped.
- **"No port forwarding."** Plausible, since the job channel is a WebSocket relay, but not verified. It is left out until a clean-PC test confirms it.
- **Demo earnings.** Film live mode only, or label demo screens clearly.
- **Microsoft's logo, name in a headline style, or footage.** Its name appears only as the news source.

## The math on screen

Every number is arithmetic, and each one shows its input.

- **Power:** 450 W × 24 h × 30 days = 324 kWh. At $0.10/kWh that is $32.40. At $0.30/kWh it is $97.20. This assumes full draw all month, so it overstates the cost. Swap in the owner's real electricity rate before filming.
- **Rental (gross):** $0.50/h × 720 h = $360 at 100%. At 15% that is $54, at 35% $126, at 60% $216.
- **Net:** not shown. Gross and power sit side by side, and the viewer does the subtraction.

## Sources

I read search summaries and reports, not the filing itself. Verify the filing before posting.

| On screen | Source |
|---|---|
| Microsoft filed a patent application to pay gamers for idle GPUs; paid in credits, AI access or cash; opt-in | Reports on the application: [Insider Gaming](https://insider-gaming.com/microsoft-ai-use-your-gpu/), [IBTimes UK](https://www.ibtimes.co.uk/microsoft-patent-idle-gpus-ai-training-gamers-1831300), [Cybernews](https://cybernews.com/tech/microsoft-patent-lending-gpu-ai/) |
| Application number US 2026/0349820 A1 | Cited by Insider Gaming as "US-20260349820-A1". Check it on the USPTO site. |
| No payout figures, no rollout date | IBTimes and Cybernews summaries |
| $0.50/hour default rate | `server/app.js:41` |
| Windows 10 or 11, 64-bit | `website/app/download/page.tsx` |
| NVIDIA GPU only | `desktop/src-tauri/src/hardware.rs:61` (detects via `nvidia-smi`) |
| "Download for Windows" button | `website/app/download/page.tsx` (`WINDOWS_RELEASES_URL`, the GitHub releases page) |
| 35% utilization | Assumption. A GPUnex post (Chinese-language version) says new providers often see 30 to 40% in month one. Secondhand, unverified. |
| Planned platform fee under 5% | Owner, 2026-11-18 (promo-volcore draft v1) |
| Vast.ai host setup starts with Ubuntu | [Vast.ai hosting overview](https://docs.vast.ai/host/hosting-overview) (via [promo plan](../docs/marketing/promo-video-plan.md)) |
| Archived Vast.ai median, $0.39/h for RTX 4090 | [Vast.ai archived pricing](https://vast.ai/oldpricing) (via promo plan) |

## Open items (before recording)

1. **Check the filing** (number, title, date) and the Short's view count. The Short is the piggyback target, so its views decide whether "popular" is accurate.
2. **Electricity rate and GPU model** from the owner. The power lines use placeholder rates until then.
3. **Fee policy in writing.** The "under 5%" line stays labelled "planned" until then (promo plan, blocker 3).
4. **Payouts stay out of the video** until one is tested end to end (blocker 1).
5. **Live-mode screen recording** of the GPU limit setting.
6. **Voice.** Draft v1 used the built-in Windows voice. Record two or three takes of each line, or use a better local voice.
7. **Link.** The button can point to the GitHub releases page or the website download page. Pick one.
8. **Music.** None, voice and sound effects only, as in draft v1, unless the owner wants a track.

## Decisions I need from you

1. **Approve hook A** as the main cut, with B and C as tests?
2. **Piggyback on the news, text only, no footage?** Or do you want the Short's footage? That needs a licence or credit.
3. **Style:** native creator (white captions with a black outline, as in Tipwell's later cuts), or the Volcore brand's "Marker" default (dark text on the orange bar)? I recommend native creator. The orange bar makes a news reaction read as an ad.
4. **Electricity rate and GPU model.**
5. **On camera, or voice-over?**

## How it gets built

- **Scenes:** a new composition in `marketing/remotion`, built from the promo-volcore scene data (`edit/promo-volcore/reel.json`).
- **Screens:** live mode only, at phone size.
- **Output:** one 9:16 MP4, plus caption text and a pinned comment. The pinned comment says the filing is a patent application and not a product.
- **Posting:** upload natively to TikTok, Reels and Shorts. Post hook A everywhere, and run B and C as Instagram Trial Reels.
