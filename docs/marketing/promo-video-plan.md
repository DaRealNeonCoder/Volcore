# Volcore promo video: research and plan

Date: 2026-11-18
Topic: renting out your GPU when you are not using it, and why Volcore is cheaper and easier to set up than competitors.

## Recommendation

Make one 30 to 45 second vertical video built on the honest-math angle: **"What is left after power when you rent out your GPU."**

Why this angle:
- The category is full of inflated income claims, and the sources disagree with each other (see below). A video that shows its assumptions on screen stands out.
- It matches the brand standard on the About page: "We will not turn placeholders into claims."
- Utilization, not price, decides the result. That is a true, checkable point.

Do not film the video until the blockers below are answered. Two of the three headline claims in the brief ("cheaper" and "easier") are not yet supported the way the brief implies.

## Blockers (answer before filming)

1. **Payouts are not live.** `IMPLEMENTATION_PLAN.md` says the Stripe Connect payout flow has not been run against a real Stripe account. The video cannot say hosts get paid. Either test a payout end to end first, or film the setup and the math without any payout claim.
2. **"Easier" only holds against Linux-based hosts (Vast.ai, RunPod), not against Salad.** Salad's official setup is: install, log in, click Setup PC, click Chop Now ([Salad setup guide](https://support.salad.com/guides/getting-started/setting-up-the-salad-app/)). Volcore Host needs five onboarding steps, a Stripe onboarding link pasted into a browser (`desktop/src/App.tsx:819`), a link code from the website (`website/components/renter-hosts.tsx:54`), and the sandbox install that imports a WSL2 distro (`desktop/src-tauri/src/lib.rs:184`, `desktop/src-tauri/sandbox-core/src/wsl.rs:147`). Either scope the claim to Vast.ai and RunPod, or shorten the Volcore setup before making it.
3. **"Cheaper" needs a definition and a source.**
   - Vast.ai's hosting page says the rate a host sets is the rate the host receives, with no commission. Its older FAQ says hosts receive 75% and Vast keeps 25%. The two conflict.
   - Salad's 20 to 25% cut comes from one comparison blog ([GPUnex](https://www.gpunex.com/blog/sell-computing-power-best-platforms)) whose own numbers are inconsistent.
   - Volcore's payout code has no platform fee (`server/app.js:175` and `server/app.js:478` pay hours x rate). That is not the same as a published policy. Confirm the fee policy in writing before the video says "you keep 100%".
   - Volcore's default GPU rate is $0.50/hour (`server/app.js:41`). Vast.ai's archived median for an RTX 4090 was $0.39/hour ([Vast pricing](https://vast.ai/oldpricing)). So do not say renters pay less on Volcore.
4. **Demo mode shows sample data.** Film the app in live mode only, or label demo screens clearly. Never show demo earnings as real.
5. **Two website problems to fix before linking anything in the video.**
   - The homepage says "12 machines available now" as hard-coded text (`website/app/page.tsx:89`), not live data.
   - The Earn page still says "A future desktop application" (`website/app/earn/page.tsx`), while the Download page says the host app is available now.
6. **Platform fit.** The host app is Windows 10 or 11, 64-bit (`website/app/download/page.tsx`). GPU detection looks for NVIDIA only (`desktop/src-tauri/src/hardware.rs:61`). Say "Windows and NVIDIA" in the video so the audience knows whether it applies to them.

## What the research found

### Competitors (setup and fees)

| | Vast.ai | Salad | RunPod Community Cloud |
|---|---|---|---|
| Host OS | Ubuntu Linux server ([Vast docs](https://docs.vast.ai/host/hosting-overview)) | Windows 10 or 11, 64-bit ([Salad download page](https://salad.com/download/)) | Unclear |
| GPU vendors | NVIDIA. A third-party guide says AMD is not supported | NVIDIA or AMD | n/a |
| Setup | Separate account, identity verification, hosting agreement, drivers, port configuration. Vast says setup can take about an hour. A community guide says 15 to 30 minutes | Install, log in, Setup PC, first job can take an hour or more ([Salad](https://support.salad.com/guides/getting-started/setting-up-the-salad-app/)) | One secondary source says new Community Cloud hosts are no longer being onboarded. Undated, unconfirmed ([Sacra](https://sacra.com/c/runpod/)) |
| Payout | Accrues per second while rented, no cash-out minimum ([Vast docs](https://docs.vast.ai/host/earning)) | Rewards, gift cards, PayPal. Trustpilot reviews are mixed. No official payout schedule found | Not found |
| Fee | Current hosting page: no commission. Old FAQ: 25% ([Vast FAQ](https://vast.ai/faq)) | 20 to 25% per one blog (unverified) | Not found |

Read this as: Volcore is plausibly easier than Vast.ai and RunPod for a Windows gamer. It is not clearly easier than Salad today.

### Economics

- **Renter prices** for an RTX 4090 range from about $0.19 to $0.65 per hour across sources. Vast's archived median is $0.39 per hour ([Vast pricing](https://vast.ai/oldpricing)).
- **Net income estimates disagree badly.** Examples: about $52 a month net in one worked example ([GPUnex](https://www.gpunex.com/blog/rent-out-your-gpu)), roughly $400 to $900 a month in another ([Quakr](https://quakr-site.pages.dev/blog/cloud-gpu-rental-passive-income-2026)), and a skeptical view that it is closer to a hobby ([GMI Cloud](https://www.gmicloud.ai/en/blog/rent-out-gpu-for-ai-worth-it)). The Quakr article also gives $200 to $300 a month at 40% utilization in the same piece.
- **Power is a small cost next to utilization.** My arithmetic: 450 W running 24 hours a day for 30 days is 324 kWh. That is about $32 at $0.10/kWh and about $97 at $0.30/kWh. This assumes full draw all month, so it overstates the real power cost. Use it only with that assumption on screen.
- **Gross at Volcore's default rate** ($0.50/hour, one GPU, 720 hours): about $360 at 100% utilization, about $126 at 35%. These are upper bounds, before fees, depreciation and downtime.
- **Utilization** is the swing factor. A Chinese-language version of the GPUnex article says new providers often see 30 to 40% utilization in the first month.

### Content landscape

- Searches returned mostly written posts and vendor blogs. No YouTube video reporting a real month-long result came up.
- Search tools do not expose view counts, so I could not check what actually performs on Shorts, Reels or TikTok.
- The gap looks real, but treat it as unverified until someone checks the platforms directly.

## Video ideas, ranked

**1. The honest math (hero).** 30 to 45 seconds. Screen recording of a simple calculator with every assumption visible: wattage, hours, power price, utilization, rate. Ends on "utilization decides it, not the price."
- Payoff: a stranger can check every number on screen.
- Risk: the $360 figure must be labelled as a ceiling, not a typical result.

**2. Setup on Windows, timed.** Real onboarding screens recorded on a clean PC, with a visible timer.
- Blocked until the time is measured on a PC that has no WSL2 installed. Without that test, do not claim "easier".
- Frame it against Linux hosting, not against Salad.

**3. Renters cannot reach your files.** Trust video. Source: `SECURITY.md`. The sandbox is a WSL2 VM with no Windows drives mounted, Windows interop off, no shell, and an egress firewall that blocks the LAN.
- Must include the caveat from `SECURITY.md`: the PC owner has admin rights, and no consumer setup fully stops that. Do not say "100% safe".

**4. Myth-check series.** Take a passive-income claim from a vendor blog and show that its own numbers contradict each other. Paraphrase; do not copy text. Works as a credibility series.
- Naming a competitor needs care. Stick to published numbers.

**5. Build in public (later).** A weekly update from a live host with real earnings. Only after payouts are live and tested.

Not recommended now: a direct "Salad vs Vast vs Volcore" comparison. It needs side-by-side tests we do not have, and every rival claim would need a source.

## Hook options for idea 1

Built on the hook mechanisms (stakes, specificity, contrarian, curiosity gap):
- **Stakes and specificity (recommended for the first test):** "A 450-watt GPU running 24/7 costs $32 to $97 a month in power. Renting it has to beat that first."
- **Contrarian:** "Renting out your GPU is not passive income. One number decides whether it pays."
- **Curiosity gap:** "Same GPU, same price. The only thing that changes your monthly number is how often it gets rented."

The stakes hook is the strongest because every figure in it can be checked on screen.

## Kick-test before production

Test cheap before spending a month on video:
1. **Text post or poll** in a GPU or gaming community you are already active in: "Power costs about $30 to $100 a month for a 4090 running 24/7. Would you rent yours out at 35% utilization?" Read the replies honestly. Do not use fake accounts or astroturfing.
2. **Static carousel** of the math slide.
3. **Video**, only if 1 and 2 show real interest.

The user makes the invest or kill call at each step.

## Production notes (hero video)

- **Format:** 9:16 vertical, 1080 x 1920, 30 to 45 seconds. Burn in captions; assume the viewer is muted.
- **Platforms:** YouTube Shorts, Instagram Reels, TikTok. YouTube's current Shorts limit is 3 minutes per third-party guides ([Blitzcut](https://blitzcutai.com/blog/youtube-shorts-length-limits-2026)). The official help page was not confirmed, so check it before uploading.
- **Shot list:**
  1. Hook on screen: the power numbers.
  2. Calculator screen recording with assumptions visible.
  3. Utilization slider: same card, three rental levels.
  4. Real Volcore Host screen in live mode, showing the GPU limit setting.
  5. Closing card: "Depends on utilization and power price. Not a guaranteed income."
- **Claims rule:** show a range with assumptions, never one best-case number. Do not use the word "passive".
- **Script:** the `postbarrel-scripts` skill interviews you first and writes only from your answers, which suits this.
- **Edit:** the `it-reelsmaker` skill handles vertical edits once footage exists.
- **Publishing:** if you publish through WoopSocial, run `platform-specs-and-validation` before creating the post.

## Inputs needed from you

1. Your electricity price per kWh and your GPU model, so the math slide uses real numbers.
2. Whether a payout has been tested end to end. If not, the video omits payouts.
3. Whether "no platform fee" is the real policy. If yes, we can say it in writing.
4. Which communities or platforms you post to. The kick-test depends on it.
5. Whether you will be on camera.

## Sources

- [Vast.ai hosting overview](https://docs.vast.ai/host/hosting-overview)
- [Vast.ai earnings docs](https://docs.vast.ai/host/earning)
- [Vast.ai hosting page](https://vast.ai/hosting)
- [Vast.ai hosting earnings article](https://vast.ai/article/how-much-money-can-you-earn-renting-out-your-gpu-on-vast-ai)
- [Vast.ai FAQ](https://vast.ai/faq)
- [Vast.ai archived pricing](https://vast.ai/oldpricing)
- [Salad setup guide](https://support.salad.com/guides/getting-started/setting-up-the-salad-app/)
- [Salad download page](https://salad.com/download/)
- [Salad Trustpilot reviews](https://ca.trustpilot.com/review/salad.com?page=3)
- [PC Gamer on Salad's network running adult-content workloads](https://pcgamer.com/hardware/an-ai-company-has-been-generating-porn-with-gamers-idle-gpu-time-in-exchange-for-fortnite-skins-and-roblox-gift-cards)
- [GPUnex: sell computing power](https://www.gpunex.com/blog/sell-computing-power-best-platforms)
- [GPUnex: rent out your GPU](https://www.gpunex.com/blog/rent-out-your-gpu)
- [Quakr: passive income 2026](https://quakr-site.pages.dev/blog/cloud-gpu-rental-passive-income-2026)
- [GMI Cloud: is it worth it](https://www.gmicloud.ai/en/blog/rent-out-gpu-for-ai-worth-it)
- [Sacra: RunPod](https://sacra.com/c/runpod/)
- [Blitzcut: YouTube Shorts limits](https://blitzcutai.com/blog/youtube-shorts-length-limits-2026)

Volcore references (repo paths): `server/app.js`, `desktop/src/App.tsx`, `desktop/src-tauri/src/lib.rs`, `desktop/src-tauri/src/hardware.rs`, `desktop/src-tauri/sandbox-core/src/wsl.rs`, `website/app/page.tsx`, `website/app/earn/page.tsx`, `website/app/download/page.tsx`, `website/components/renter-hosts.tsx`, `SECURITY.md`, `IMPLEMENTATION_PLAN.md`.
