---
trigger: model_decision
description: "User's requirements for the Salad backup in Volcore Host: minimal owner setup, Volcore handles stop/start and GPU checks; live results on this PC"
---

Volcore Host runs the owner's Salad app as a backup while Volcore is connected and no Volcore job needs the GPU. Volcore stops Salad before each job, waits for the GPU to be idle, and restarts Salad afterwards.

**Why:** The user does not want Salad setup to be annoying. The only manual step they accept is creating/signing in to a Salad account with their Google account. Everything else (stop, restart, GPU check, recovery) should be handled by Volcore.

**How to apply:** When changing Salad behaviour, do not add owner setup steps or prompts. Automating installation is still open: it needs Salad's official installer URL and silent-install behaviour verified first, and installing an executable needs the owner's OK.

**Installed state (this PC):** Salad 1.9.29 at C:\Program Files\Salad\Salad.exe (NSIS installer, signed by Salad Technologies, Inc.; `/S` silent install works). The user signed in with Google; Salad then created its WSL distro `salad-enterprise-linux`.

**Live results (desktop/src-tauri/src/salad.rs, test `live_salad_cycle`, run with `--ignored`):**
- Stop for a job took 13.7 s, and the GPU read idle afterwards.
- No Salad app came back during a 20 s job, so the `SaladBowl` service did not relaunch the app.
- Restart after the job took 0.4 s.
- Turning the backup off closed Salad.
- Not yet tested: stopping the distro while a container is running. No container ran during the test.

**Open gap:** `SaladBowl` is a LocalSystem service. Volcore can't stop it without admin rights, and whether it runs container work while the app is closed is unknown. The GPU check is the backstop if it does.

Implementation: desktop/src-tauri/src/salad.rs and desktop/src/services/salad.ts.
