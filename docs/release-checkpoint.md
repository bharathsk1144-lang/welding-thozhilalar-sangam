# WTS 2027 release checkpoint

Updated 2026-12-30. Branch: `feature/final-client-corrections`.

## Completed and committed locally

- ID card export: `f114996a23a275c7a9ffbf0267fcaa84347e2428`; see `docs/id-card-checkpoint.md`.
- Public and admin assisted registration: `275030827cbeda5f93dad27a2cf7333482f06dc0`; see `docs/registration-checkpoint.md`. The isolated API suite passed all 409 checks and both browser registration-to-approval-to-PDF flows.
- Festival UI: `c8bc8fcdcb912925cacb58cacad3c87a867fc481`; see `docs/festival-checkpoint.md`. Schedule and desktop/mobile emulation tests passed; screenshots are in `artifacts/festival-*.png`.
- Final synthetic card regression passed all four scenarios. Both PNG sides are 638 × 1012 px and PDF pages are 53.98 × 85.60 mm. Newly added bulk ZIP check passed with one approved synthetic member, both CR80 PDF pages, and no festival content.
- Final API build passed with zero warnings/errors. Final frontend Vite build passed.
- Production mobile smoke testing found a homepage contact link that widened the viewport to 453 px at a 390 px device width. A targeted responsive wrapping fix and actual-homepage browser regression passed locally; its frontend build and push are pending.

## Pending release actions

- Commit the bulk ZIP regression test and this checkpoint.
- Fetch latest GitHub main, integrate safely, push without force, and confirm the resulting SHA.
- Rebuild and push the mobile layout correction, then confirm Vercel production deployment. The Render API is suspended by workspace billing (`x-render-routing: suspend-by-user` at the public edge; Render connector identifies `suspenders: [billing]`). Its latest deploy remains `d5e837c`; Render refused `resume_service` because only user suspension can be resumed through that action. The workspace owner must resolve billing before a new backend deployment can go live.
- Verify production API health, live public desktop/mobile festival UI and official double flag. Authenticated production admin banner, actual Android Chrome/in-app browser behavior, and end-to-end production submission remain manual checks; no production test members should be created.
