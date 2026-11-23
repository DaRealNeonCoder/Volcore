# Idle hardware short: blueprint (v2, for approval)

Replaces the patent-filing cut (`idle-gpu-short-blueprint.md`, v1). Blueprint only. Nothing is recorded or rendered yet.

## The piggyback

**Clip to ride:** Sam Altman's remark on the Cheeky Pint podcast, with John Collison, and the backlash to it. He called it "quite terrible" for the world's limited DRAM supply to sit in home computers. His argument is that idle memory in a home PC is a poor use of scarce supply, and that data centers can pool it across many users.

**Why it works:** it is a debate people are already having, from a famous name, with a claim that is easy to repeat. The idle-hardware argument is the one Volcore makes. The difference is who decides, and what the power bill costs.

**What the record actually says:**
- The phrase is "quite terrible," not "shame." Several outlets report it that way. The video uses the quoted phrase, not a paraphrase.
- The clip circulated without its lead-in. Per one explainer, Altman was arguing against local open-source models as a fix for the memory shortage. The video says this, or it misrepresents him.
- He says his remarks were taken out of context, and that he wants people to have plenty of RAM. Both are in the video, for fairness.
- The "5% of the time" figure is his own estimate, not a measurement. It stays out of the video.
- He did not call for limits on RAM in consumer PCs. The video does not imply that.

**What we borrow:** the debate, the quote, and the idle-hardware question. **What we do not borrow:** any footage, audio or meme from the clip, the backlash, or the Musk post. The video uses text, our own screens and arithmetic.

**Caveats before posting:**
- I have not heard the podcast. Every quote here comes from reports that agree on "quite terrible." Check the episode before posting.
- The clip's view counts are not confirmed. The Musk meme is reported at about 4.6 million views (Cybernews). The Short and TikTok numbers are unknown.
- The story peaked in early November. Post soon, or it reads as old news.

## One line

A 40-second, 9:16 short. It opens on Altman's quote, says what he was arguing and what he said after, then does the power and rental math on screen. It ends on the point of difference: the owner chooses when their GPU is shared. Volcore is in alpha, for Windows and NVIDIA.

**Viewer:** a Windows gamer with an NVIDIA GPU who leaves the PC on while they are out.

## Hook variants

| | Opening | Pattern | Risk |
|---|---|---|---|
| **A (main)** | "Sam Altman called the RAM in your PC 'quite terrible' use of supply. What about the GPU?" | Famous quote, then a question | Quote must be exact |
| **B** | "Altman says idle memory belongs in a data center. Would you rent out your idle GPU instead?" | Question premise | Reads as opinion; keep the source on screen |
| **C** | "Same GPU. Same rate. What changes your monthly number is how often it gets rented." | Curiosity gap | Does not use the news |

Test A first. Run B and C as alternates. All three share one body.

## Beat sheet (hook A)

1080 × 1920, 30 fps, about 40 s. Every line is on screen, because many people watch muted. The voice is an open item.

| Time | On screen | Visual | Sound |
|---|---|---|---|
| 0.0–3.0 | **Sam Altman: home PC memory is "quite terrible" use of supply.** | Dark frame; the quote types on. No footage. | Voice |
| 3.0–6.5 | **His point: idle memory should be pooled in data centers.** | Plain frame; "idle" highlights | Voice |
| 6.5–10.0 | **He says he was taken out of context.** / **He has also said he wants people to have plenty of RAM.** | Two lines, stacked | Voice |
| 10.0–13.5 | **While you're away, your GPU can sit idle too.** | Plain frame | Voice |
| 13.5–17.5 | **450 W, running 24/7, for a month: 324 kWh.** | Calculator builds: 450 W × 24 h × 30 days | Voice |
| 17.5–21.5 | **About $32 at $0.10/kWh. About $97 at $0.30/kWh.** Full draw all month. A ceiling. | Two rows highlight; assumption stays visible | Voice, tick |
| 21.5–25.5 | **$0.50 an hour × 720 hours = $360 at 100% rented.** Gross, before fees and downtime. | Bar at 100% | Voice |
| 25.5–30.0 | **Same card. Same rate.** 15%: $54 · 35%: $126 · 60%: $216 | Three rows; the 35% row holds | Voice, ticks |
| 30.0–33.5 | **You choose when sharing is on, and the resource limits.** | Live-mode screen of the host app's sharing and resource settings (not demo) | Voice |
| 33.5–37.5 | **Depends on utilization and power price. Not a guaranteed income.** Volcore is in alpha. Windows 10 or 11, NVIDIA GPU. | End card | Voice, soft chime |
| 37.5–40.0 | **Download for Windows** | Button, plain end frame | None |

The planned fee line from v1 ("under 5%, planned") is dropped to keep the cut to 40 seconds. It can go back in at 30.0 if you want it.

## Claims we will not make

- **Any quote not in the coverage.** The word "shame" is not in the reports, so it is not on screen.
- **The 5% figure as fact.** It is his estimate, unmeasured.
- **That Altman wants to limit RAM or take anyone's hardware.** Coverage says he did not call for that.
- **Any payout, or that hosts get paid.** Stripe payouts are not tested against a real account (`IMPLEMENTATION_PLAN.md`, Phase 2.2 and Phase 3).
- **"Easier" or "cheaper" than anyone.** Not in this cut.
- **"Passive income."** The plan bans the phrase.
- **A net monthly number.** Gross and power sit side by side. Net needs measured idle wattage, which we do not have.
- **Demo earnings.** Film live mode only, or label demo screens clearly.
- **Mocking Altman.** The video quotes him, gives his reply, and makes the math the point.

## The math on screen

- **Power:** 450 W × 24 h × 30 days = 324 kWh. At $0.10/kWh that is $32.40. At $0.30/kWh it is $97.20. This assumes full draw all month, so it overstates the cost. Replace the placeholder rates with the owner's real rate before filming.
- **Rental (gross):** $0.50/h × 720 h = $360 at 100%. At 15%, $54. At 35%, $126. At 60%, $216.
- **Net:** not shown. The viewer does the subtraction, and the card says why.

## Sources

Based on search summaries and reports, not the podcast or the filing. Verify both before posting.

| On screen | Source |
|---|---|
| "quite terrible" use of the world's limited DRAM supply; the remark is from the Cheeky Pint podcast | [TweakTown](https://www.tweaktown.com/news/114419/sam-altman-says-your-pcs-ram-is-a-quite-terrible-use-of-the-worlds-limited-dram-supply/index.html), [AI Weekly](https://aiweekly.co/alerts/altman-calls-pc-dram-a-quite-terrible-use-of-supply). PhoneArena reports "terrible." |
| Argument: idle home memory should be pooled in data centers | [PC Gamer](https://www.pcgamer.com/software/ai/sam-altman-argues-that-its-bad-you-want-dram-in-your-computer-and-not-a-data-center-actually/), [Notebookcheck](https://www.notebookcheck.net/Quite-terrible-Sam-Altman-says-PCs-waste-the-world-s-limited-DRAM-supply.1438393.0.html) |
| Clip circulated without its lead-in; he argued against local models as the fix | [MindStudio explainer](https://www.mindstudio.ai/blog/sam-altman-ram-comment-controversy). One explainer, with stray page text. Check against the episode. |
| Taken out of context; wants people to have plenty of RAM | [80.lv](https://80.lv/articles/openai-ceo-sam-altman-responds-to-backlash-over-his-comments-on-pc-ram), [IBTimes UK](https://www.ibtimes.co.uk/sam-altman-ram-backlash-ai-cloud-pcs-1830461) |
| Episode about 29 minutes in; aired Oct 29 (one report) | Secondary coverage only |
| Musk meme about 4.6 million views | [Cybernews](https://cybernews.com/tech/altman-musk-dram-data-center-reddit/). Not used on screen. |
| $0.50/hour default rate | `server/app.js:41` |
| Windows 10 or 11, 64-bit; NVIDIA GPU only | `website/app/download/page.tsx`; `desktop/src-tauri/src/hardware.rs:61` |
| Sharing on and off, resource limits | `desktop/src/App.tsx` (`setSharingState`) and `ResourceConfig` in `desktop/src/types.ts` |
| "Download for Windows" | `website/app/download/page.tsx` (GitHub releases link) |
| 35% utilization | Assumption. A GPUnex post (Chinese-language version) says new providers often see 30 to 40% in month one. Secondhand, unverified. |

## Open items (before recording)

1. **Check the quote** against the podcast. Every source here is secondary.
2. **Electricity rate and GPU model** from the owner. The power lines use placeholder rates until then.
3. **Live-mode recording** of the sharing and resource settings. The screen is blank until then.
4. **Voice.** Record two or three takes of each line, or use a better local voice.
5. **Link.** The button can point to the GitHub releases page or the website download page.
6. **Payouts stay out** until one is tested end to end.

## Decisions I need from you

1. **Approve hook A** as the main cut, with B and C as tests?
2. **Text only, no footage or audio from the clip?** I recommend text only. A licence or credit would be needed to use it.
3. **Keep the fairness lines** ("taken out of context," "plenty of RAM")? I recommend keeping them. Without them, the video cuts the quote from its context.
4. **Style:** native creator (white captions with a black outline) or the Volcore brand's "Marker" default (dark text on the orange bar)? I recommend native creator, since a reaction to a news debate reads as an ad with the orange bar.
5. **On camera, or voice-over?**

## How it gets built

- **Scenes:** a new composition in `marketing/remotion`, built from the promo-volcore scene data (`edit/promo-volcore/reel.json`).
- **Screens:** live mode only, at phone size.
- **Output:** one 9:16 MP4, plus caption text and a pinned comment that quotes Altman accurately and links to the podcast.
- **Posting:** upload natively to TikTok, Reels and Shorts. Post hook A everywhere, and run B and C as Instagram Trial Reels.
