# Volcore Explainer: Music & Sound Design Integration Plan

## Why the current cut feels light on music
1. **Pure synthesized oscillators (`marketing/remotion/scripts/make_music_explainer.py`)**: All 13 styles in `public/explainer/music.wav` are generated from raw saw/sine/triangle loops and basic drum bursts. Over a 9:40 (`580.9 s`) captions-only video, that sounds thin and repetitive.
2. **Low music level + long dead-air gaps**: `public/explainer/music.wav` sits at `-18.0 dBFS` RMS and is played at `volume={0.54}` (`-23.3 dBFS` in `src/explainer/Explainer.tsx`) against dry SFX. Worse, it drops to complete silence or bare drones during key story beats — including `3.8 s` on `unverified`, `6.8 s` on `quote`, and `13.6 s` of total silence across `insight` (`370.1–383.7 s`). Unlike the reference videos (which have voiceover narration), our explainer is captions-only, so silence over 1.2 s feels empty.
3. **Dry, dense UI SFX (`PLAN` in `Explainer.tsx`)**: ~470 dry synthesized beeps (`blip`, `tick`, `pop`, `tap`, `sad_horn`, `buzzer`, `yay`) fire every few frames without room reverb or breathing space.

## What the two reference videos do right (especially Video 2)
- **Video 1 (`4O0_-1NaWnY`, jdh)**: Uses warm, unpretentious lo-fi/chillhop (`LAKEY INSPIRED - Chill Day`, `GYVUS - Lemon Tea`) so long technical explanations feel relaxed and human.
- **Video 2 (`OU3B3D-52us`, Mythic Legion)**: Treats **music selection + music filtering + sparse punchy SFX** as the emotional narrator:
  1. **Specific track *sections*, never full-song loops**: Jumps straight to `Quiet's Theme` humming (`0:00–0:44`) for misery, `Classique` strings (`0:00–0:08`) for a cheeky pivot, `don't leave me here alone` guitar intro (`0:00–0:20`) for emptiness -> full beat at `0:20`, and clean instrumental drops of `Doctor Momentum` (`0:58–1:44`, `2:40–3:25`) avoiding its vocal shouts (`0:30`, `0:55`, `2:32`, `3:52`).
  2. **Music-as-SFX DSP transitions**: Hard cuts on jokes (`3:21`, `3:46`), vinyl/tape stops on reversals (`3:21`, `6:00`), and **low-pass muffling (~350 Hz)** when hardware/code struggles (`1:44–1:55`) that opens back up on the fix.
  3. **Short dramatic cutouts (0.4–1.2 s) + reverb-tailed hits**: Never 10+ seconds of dead air; uses brief stops before a sub-boom, explosion, or punchline.

---

## Pulled Tracks (`marketing/edit/volcore-explainer/music/`)

All 12 tracks from both descriptions are downloaded as 48 kHz stereo WAVs:

| File | Source Video | Dur | Groove RMS | Est. BPM | Mood / Best Use | License / Risk |
|---|---|---:|---:|---:|---|---|
| `01_lakey_inspired_chill_day.wav` | jdh (`4O0_-1NaWnY`) | 186.0 s | -12.3 dB | ~80 | Warm Rhodes lo-fi, honest, cozy | CC / creator-safe w/ description credit |
| `02_gyvus_lemon_tea.wav` | jdh (`4O0_-1NaWnY`) | 149.3 s | -12.2 dB | ~90 | Jazzy thoughtful Chillhop groove | Chillhop Creators Program (whitelist YT channel + credit; not for paid ads) |
| `03_lakey_inspired_blossom.wav` | Mythic (`OU3B3D-52us`) | 189.9 s | -14.0 dB | ~138* | Nostalgic Rhodes+choir swell (`0:00–0:27`) -> upbeat beat (`0:27+`) | CC / creator-safe w/ description credit |
| `04_lakey_inspired_the_process.wav` | Mythic (`OU3B3D-52us`) | 223.5 s | -12.7 dB | ~87 | Optimistic warm build (`0:00–0:25`) -> sunny brass/keys beat | CC / creator-safe w/ description credit |
| `05_slynk_twelve_speed.wav` | Mythic (`OU3B3D-52us`) | 165.5 s | -8.5 dB | ~174 | Cheerful intro (`0:00–0:22`) -> explosive DnB drop (`0:23+`) | **YouTube Audio Library** (100% free, monetizable) |
| `06_slynk_doctor_momentum.wav` | Mythic (`OU3B3D-52us`) | 297.0 s | -10.2 dB | ~133 | Dial-tone riser (`0:00–0:27`); clean intense beat (`0:58–1:44`, `2:40–3:25`) | **YouTube Audio Library** (100% free, monetizable) |
| `07_dan_henig_arpy.wav` | Mythic (`OU3B3D-52us`) | 115.4 s | -10.2 dB | ~117 | Clean marimba/arp plucks (`0:00–0:22`) -> sleek modern tech house (`0:22+`) | **YouTube Audio Library** (100% free, monetizable) |
| `08_artificial_music_dont_leave_me_here_alone.wav` | Mythic (`OU3B3D-52us`) | 137.1 s | -13.6 dB | ~91 | Lonely acoustic guitar (`0:00–0:20`) -> warm inspiring beat drop (`0:20+`) | **CC BY-SA 3.0** (requires exact Audio Library credit block) |
| `09_francis_preve_classique.wav` | Mythic (`OU3B3D-52us`) | 102.3 s | -14.9 dB | ~122 | Cheeky 8 s pizzicato strings (`0:00–0:08`) -> upbeat house drop (`0:08+`) | **YouTube Audio Library** (100% free, monetizable) |
| `10_rlumr_copycat.wav` | Mythic (`OU3B3D-52us`) | 266.2 s | -11.7 dB | ~111 | Sleek pulsing arps (`0:00–0:26`) -> crisp confident electronic groove (`0:26+`) | **YouTube Audio Library** (100% free, monetizable) |
| `11_jojo_il_vento_doro.wav` | Mythic (`OU3B3D-52us`) | 295.6 s | -12.1 dB | ~135 | Iconic piano (`3:57–4:13`) -> orchestral sax drop (`4:13+`) | **Copyrighted OST (NexTone)** — high Content ID claim risk |
| `12_mgsv_quiets_theme.wav` | Mythic (`OU3B3D-52us`) | 167.8 s | -18.1 dB | ~138* | Slow mournful humming (`0:00–0:44`) before vocals enter | **Copyrighted OST (Konami / Rightsscale)** — high Content ID claim risk |

*\*Half-time feel is ~69 BPM.*

Note on `0:00–0:34` of Mythic Legion's video: that short cinematic trailer swell is uncredited in his description and was not pulled; `12_mgsv_quiets_theme` and `11_jojo_il_vento_doro` are copyrighted OSTs and should be treated as optional meme picks (safe YouTube-cleared alternatives are mapped below).

---

## Scene-by-Scene Integration Map (`580.9 s`, all 38 scenes)

Normalize every track slice to a uniform target (~`-14.5 dBFS` RMS before mix, playing near `0.78–0.85` in `Explainer.tsx`) so `Quiet's Theme` (`-20 dB`) and `Twelve Speed` (`-8.5 dB`) never jump in loudness.

### Intro & Hook (`0.0 – 44.8 s`)
| Scene(s) | Video Time | Track & Source Cue | Sound Design / Transition |
|---|---|---|---|
| `fronts` | `0.0 – 15.2 s` | `Twelve Speed` (`0:18–0:33`) | Starts on cheerful build; **DnB beat slams in at `4.6 s`** right as GTA 6 pauses & P vs NP rises. |
| `idle` | `15.2 – 20.5 s` | Brief stop (`0.5 s` tape-stop) + `Blossom` (`0:00` silent/sparse) | Tape-stop scratch at `15.2 s`, GPU fan spin-down (`fan.wav`), lonely roomtone for 4 s comedic contrast. |
| `idle` (wake) + `intro` | `20.5 – 42.8 s` | `Blossom` (`0:00–0:22.3`) | Warm Rhodes wakes up on `"renting it out"`, choir swell builds across the Volcore title card. |
| `ch1` | `42.8 – 44.8 s` | Stinger bridge | Reverse swell + sub-drop (`drop.wav`) launching straight into `Chill Day`. |

### Part 1: Marketplace Problem & Competitor Teardown (`44.8 – 167.3 s`)
| Scene(s) | Video Time | Track & Source Cue | Sound Design / Transition |
|---|---|---|---|
| `day` + `demand` (lines 0–1) | `44.8 – 65.6 s` | `Chill Day` (`0:00–0:20.8`) | Cozy Rhodes + hip-hop drums ("16 hours idle... feels like it should be easy"). |
| `demand` (line 2) | `65.6 – 69.3 s` | **0.4 s cut -> muffled tail** | Vinyl scratch + sub-boom on `"it wasn't"` (`Not so fast.`). |
| `doors` | `69.3 – 80.7 s` | `Lemon Tea` (`0:20–0:31.5`) *(or `The Process` `0:30–0:41.5` if skipping Chillhop)* | Curious jazzy groove introducing the two doors. |
| `vast` | `80.7 – 106.7 s` | `Copycat` (`0:35–1:01`) + **dynamic LPF** | Beat starts clean, then **low-pass filter sweeps down `8 kHz -> 380 Hz`** as Setup Sanity drops `100% -> 0%`. |
| `quote` + `unverified` | `106.7 – 127.8 s` | `type_quote` SFX (`106.7–113.5 s`), then `don't leave me here alone` (`0:00–0:14.3`) *(or `Quiet's Theme` `0:00–0:04` for `$10k` meme)* | Focused mechanical typing on quote; stripped sad guitar on `$250` -> deep reverb sub-boom on `$10,000`. |
| `salad` (lines 0–1) | `127.8 – 136.3 s` | `Classique` (`0:08–0:16.5`) | Instant bright euphoric mood flip ("install, sign in, start... easy, right?"). |
| `salad` (line 2) + `rates` + `tradeoff` (lines 0–2) | `136.3 – 161.8 s` | **0.45 s scratch stop**, then `Lemon Tea` (`0:21–0:46`) | Hard scratch + stamp on `"WRONG. You lose control."`; cheeky groove for 25¢ vs 18¢. |
| `tradeoff` (line 3) | `161.8 – 167.3 s` | `1.0 s` riser (`161.8–162.8 s`) -> **`Arpy` (`0:22–0:26.5`)** | Clean beat drop right as Volcore lands in the empty corner (`162.8 s`). |

### Part 1 Solution: Volcore Marketplace (`167.3 – 289.0 s`)
| Scene(s) | Video Time | Track & Source Cue | Sound Design / Transition |
|---|---|---|---|
| `host` | `167.3 – 188.6 s` | `Arpy` (`0:26.5–0:47.8`) | Sleek modern groove across Volcore Host UI, resource caps, and fullscreen pause. |
| `boxes` (lines 0–2) | `188.6 – 208.0 s` | `Copycat` (`0:00–0:19.4` pulsing intro + **LPF dip** at `193.3 s`) | Tense synth pulse while `"malicious code"` shakes, muffled briefly at `350 Hz`. |
| `boxes` (lines 3–4) + `gates` | `208.0 – 233.9 s` | `Copycat` (`0:26–0:51.9` full beat drop) | Filter opens onto crisp beat as Linux VM + 5 security gates lock in cleanly. |
| `saladok` + `billing` | `233.9 – 260.2 s` | `The Process` (`0:25–0:51.3`) | Warm, smooth, positive groove for Salad handoff and per-minute billing refund. |
| `honest` | `260.2 – 289.0 s` | `Chill Day` (`0:00–0:28.8`) | Genuine, grounded Rhodes ("Straight Talk", 1.0 launch, ~1% cut). |

### Part 2: Volunteer AI & Coordination (`289.0 – 443.2 s`)
| Scene(s) | Video Time | Track & Source Cue | Sound Design / Transition |
|---|---|---|---|
| `ch2` | `289.0 – 291.0 s` | Stinger bridge | Reverse swell + sub-drop (`PLOT TWIST`). |
| `november` | `291.0 – 307.7 s` | `Classique` (`0:00–0:16.7`) | Iconic 8 s classical strings pivot ("until November threw a wrench in it") -> happy beat drop! |
| `pnp` | `307.7 – 329.7 s` | `Arpy` (`0:00–0:22.0`) | Curious plucked synth intro matching the Sudoku check-vs-solve visualization. |
| `fleet` + `gta` | `329.7 – 370.1 s` | `Twelve Speed` (`0:21–1:01.4`) *(or `il vento d'oro` `3:57–4:37`)* | High-adrenaline 174 BPM DnB surge for 7,500+ P vs NP sessions & 500 GTA 6 contributors. |
| `insight` | `370.1 – 383.7 s` | **No more 13.6 s dead air!** `don't leave me here alone` (`0:00–0:08` bare guitar) -> `1.0 s` riser -> sub-boom | Dramatic breath -> `Coordination.` slams onto grid with deep reverb tail (`379.0 s`). |
| `clash` + `queue` | `383.7 – 413.9 s` | `Doctor Momentum` (`0:58–1:28.2`) | Relentless, intense driving pulse (zero vocal screams) for 444 merges & stuck queue loops. |
| `paywall` + `folding` | `413.9 – 443.2 s` | `don't leave me here alone` (`0:05–0:34.3`) | **One continuous emotional arc**: sad stripped guitar (`0:05–0:20`) on `paywall` -> **beat blooms in right at `424.2 s`** as Folding@home outruns Top500! |

### Part 2 Solution & Finale (`443.2 – 580.9 s`)
| Scene(s) | Video Time | Track & Source Cue | Sound Design / Transition |
|---|---|---|---|
| `second` + `publish` + `sentence` | `443.2 – 485.8 s` | `Copycat` (`0:26–1:08.6`) | Confident modern groove as tasks split, commits pin, and `/join.txt` executes. |
| `lease` + `review` | `485.8 – 517.0 s` | `The Process` (`0:52–1:23.2`) | Smooth forward momentum as timed leases recover and evidence stamps `ACCEPTED`. |
| `localai` + `wake` | `517.0 – 560.1 s` | `Doctor Momentum` (`1:00–1:43.1` or `2:42–3:25.1`) | Euphoric instrumental synthwave climax (avoiding the `0:55`, `2:32`, and `3:52` vocal shouts) lifting SHA-256 verification into GPU fan spin-up! |
| `outro` + `end` | `560.1 – 580.9 s` | `Chill Day` (`2:25–2:46` or `0:00–0:20.8`, 2.8 s fade-out) | Warm, memorable full-circle sign-off ("Until next time."). |

---

## SFX & Mix Overhaul (Matching Video 2's Polish)
1. **Cut the dry micro-blip fatigue**: Thin out the 3-frame `blip`/`tick` loops in `Explainer.tsx` (`TwoFronts`, `DayClock`, `Fleet`, `MergeStorm`, `Clash`, `LocalAI`) so ticks play softer, low-passed (`~3 kHz`), and only on meaningful visual beats.
2. **Add natural stereo space to impacts (`make_sfx_explainer.py`)**: Convolve `impact`, `boom`, `vine_boom`, `drop`, and `stamp` with a short stereo dark room/hall tail (~0.8–1.4 s decay) so hits land like Video 2's cinematic booms instead of dry synth thuds.
3. **Add `tape_stop` and `muffle` processors to `make_music_explainer.py`**:
   - Read source WAV slices from `marketing/edit/volcore-explainer/music/`, RMS-match per segment, and write `public/explainer/music.wav` + true measured BPMs to `src/explainer/music_beats.json` (keeping `TempoBars` and `Background` pulse in sync).
   - Lift `Explainer.tsx` music `<Audio>` gain from `0.54` to ~`0.80` (with subtle 3–4 dB ducking only under major SFX impacts).

---

## Mandatory Attribution (if using CC / Chillhop tracks)
Add to `marketing/edit/volcore-explainer/description.md` before publishing:
- **LAKEY INSPIRED** (`Chill Day`, `Blossom`, `The Process`): credit artist + SoundCloud (`https://soundcloud.com/lakeyinspired`) + Creative Commons (`CC BY-SA 3.0` / `CC BY-NC 3.0`).
- **Artificial.Music** (`don't leave me here alone`): include the exact Audio Library `CC BY-SA 3.0` credit block (`https://soundcloud.com/artificial-music`).
- **GYVUS - Lemon Tea**: register/whitelist the YouTube channel in Chillhop Creators (`https://chillhop.com`) and include Chillhop attribution (or swap `doors`/`rates` to `The Process` / `Arpy` if publishing as a commercial ad).
- **YouTube Audio Library** (`Twelve Speed`, `Doctor Momentum`, `Arpy`, `Classique`, `Copycat`): cleared for monetized YouTube videos with no attribution required (still nice to credit).
- **Copyrighted OSTs** (`il vento d'oro`, `Quiet's Theme`): omitted in the safe baseline above; only include if you accept likely Content ID claims.
