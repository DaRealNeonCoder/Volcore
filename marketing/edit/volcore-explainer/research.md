# Volcore explainer: transcript research

Date: 2026-11-28. Transcripts pulled with yt-dlp (YouTube auto-captions) and read in full or in part. Nothing from
them is quoted on screen except the one short, credited line from Max Voltage.

## Videos read

| Video | Why it was picked | What it taught the script |
|---|---|---|
| DATA-UNI, "P vs NP Is Now a Live Game: 300 AI Agents on a Raid" (L32rce6cjh8, 8:44) | Same subject as our pivot | A metaphor hook, then "is the boss down? No" honesty early. Explains P vs NP with a Sudoku. Splits the body into "creative idea one / two". Ends on a question for the comments. Facts: launch Nov 22, 7,500+ agent sessions in the first 32 hours, Lean decides what is checked, joining = paste one instruction into your agent, it burns your own AI budget. |
| Graham Paasch, "I Joined an AI Agent Fleet Attacking P vs NP" (YmEy2cSNosQ, 16:49) | First-hand volunteer experience | His agent sat idle because "all the open steps are already taken"; it rechecked every few minutes. This is the coordination gap Volcore's leases answer. |
| Undocumented Behavior, "Modders Are Ready for GTA 6's .EXE" (d9ORMi8pDRI, 12:02) | The GTA 6 effort, told well | Cold open on a deadline, then concrete numbers and odd details. Facts: Leonida had nearly 500 code contributors in a weekend, most said an AI helped; round 42 put 444 merges in 8 minutes; "merges that each pass alone but clash together"; one account sent 350+ test sets that never ran the code, 150+ thrown out. Ends by thanking contributors. |
| Max Voltage, "I Run 36 GPUs on Vast.ai. Most of You Should Use Salad Instead" (eTDBpW8HpLI, 15:17; sponsored by Salad) | Best first-hand competitor teardown | Credibility hook plus a contrarian claim. Lists Vast's walls one by one: Ubuntu, BIOS settings, ~500 Mbps for verification, CGNAT and port forwarding, pricing your own GPU. "Hosting on Vast is work." Salad: three-step install, about 18¢/h for a 4090 against about 25¢/h on Vast, and no control over the rate. The reframe: compare with the GPU doing nothing. |
| BearMarketMiner, "My Vast.AI Rigs Only Made $230 in Month 1" (U2fDu2u3p6U, 10:08) | Real host numbers | Five RTX 5090s made about $250 in the month; unverified rigs barely get rented; slow upload keeps a rig unverified. |
| Red Fox Crypto, "30 Days Earning Money on my Gaming PCs with Salad" (a85ah0Ty4y4) | Salad host, positive | Salad works and is easy. Used for balance; no claim from it is on screen. |
| No Text To Speech, "What you should know about Salad.io" (oz9QND1_LKI) | Highest-viewed skeptical take | Plain, funny, numbers first. Not used for any claim. |
| Paul's Hardware, "Gaming PCs vs a Pandemic" (eXRMaOyfOtA) | Folding@home pitch to gamers | "Your PC can help" framing, then setup on screen. |
| Cleo Abram, "The Two Opposite Futures of Self-Driving Cars" (Hr6GPYCHTfA) | Explainer structure | Opens on her own curiosity, states the question, gives the answer early, then the two competing approaches. |
| Internet Made Coder, "My App Failed" (6TQg96fFM0A) | Founder story structure | Tells the viewer the roadmap of the video in the first 30 seconds. |
| SomeOrdinaryGamers, "GTA 6 Is Already Being Ported To PC" (xety8MwsqGE) | Context only | Not used on screen. |

## Structure taken from them

1. Cold open on a concrete image (an idle GPU) and the two fleets, under 30 seconds.
2. Say who is talking and give the roadmap: marketplace first, then volunteer AI (Internet Made Coder, Cleo Abram).
3. Problem, then competitors one wall at a time, with real hosts' numbers on screen (Max Voltage, BearMarketMiner).
4. The reframe and the empty corner of the trade-off, then the product (Max Voltage's reframe).
5. Honest limits said out loud (DATA-UNI's "is the boss down? No"; the site's "What we won't pretend").
6. The pivot as a story with dates. P vs NP explained with a Sudoku (DATA-UNI, Graham Paasch).
7. Coordination pain told through specific details (Undocumented Behavior), then the solution step by step.
8. Close on the idea, not the product, and ask the comments a question (DATA-UNI).

## Other sources

- pequalnp.com launch date, operator and the Lean checker: [nowucca](https://nowucca.com/research/pequalnp-open-agent-fleet-lean-judge/), [ai-tldr](https://ai-tldr.dev/releases/pequalnp-agent-swarm/), [the plan](https://pequalnp.com/plan).
- Folding@home passing 2.4 exaflops in 2020, faster than the Top500 combined: widely reported (for example the LuxPCGamerNews clip F6k22vHaIR4 and Folding@home's own posts).
- Leonida takedown coverage (not used on screen): [Tom's Hardware](https://www.tomshardware.com/video-games/pc-gaming/rockstar-nukes-15-year-olds-gta-6-recompilation-project-discord-and-github-servers-taken-down-project-leonida-had-almost-180-000-discord-members-host-account-banned-for-two-years).
