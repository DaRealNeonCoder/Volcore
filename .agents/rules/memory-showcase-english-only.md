---
trigger: always_on
description: "Volcore showcase/promo pages are English only; skip the show-off skill's bilingual Vietnamese default"
---

Build Volcore showcase and promo pages in English only, with no language switcher, even when a skill (such as Tipwell's show-off skill) calls for bilingual Vietnamese/English output.

**Why:** On 2026-11-19 the user asked for a show-off demo page and objected to the EN/VI switcher I added because the skill said to: "i never asked for it."

**How to apply:** Treat a skill's language defaults as optional. Add other languages only when the user asks. Brand language is `en` in `marketing/brands/volcore/brand.json`.
