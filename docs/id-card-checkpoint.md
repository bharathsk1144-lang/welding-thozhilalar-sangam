# ID card export checkpoint

Branch: `feature/final-client-corrections`. Local commit and deployment were pending when this checkpoint was written. Registration and festival work remains uncommitted and outside this task.

## Completed

- Fixed card export uses a 760 px offscreen layout with 340 × 539.24 CSS px card sides, independent of the mobile preview width and text autosizing.
- Each side fits through normal, compact, then tight spacing and font rules. Exceptionally long details are rejected with the side, field labels, and an authorized administrator correction action. Stored member text is unchanged.
- Export waits for fonts, photos, logo, official flag, QR, badge, and signatures. It preserves the front/back design and three-year dates.
- Member and admin Print actions now use the same fitted layout and reject unsafe overflow. Repeated Print calls share one pending operation.

## Focused verification

- Synthetic long Tamil/English fixture reproduced prior overflow: front 634/537 px and back 621/537 px scroll/client height. It then passed PDF, front PNG, back PNG, and Print preparation; duplicate Print calls invoked one print and restored preview classes.
- PNGs: 638 × 1012 px each. PDF: two equal 153.014 × 242.646 pt pages, equivalent to 53.98 × 85.60 mm.
- Extreme synthetic record: safe rejection named front-side fields and directed an authorized correction; no clipped export.
- `node tests/browser-card-social-export.mjs` passed all four mock API scenarios, 320/390/1440 px browser emulation, content/QR/branding checks, and PDF/PNG dimensions. No MongoDB or production member data was accessed.
- Real Android Chrome and in-app browser verification remains pending; tests used headless Chrome emulation.

## Remaining

- Review and commit only card-related changes. Do not push or deploy in this task.
