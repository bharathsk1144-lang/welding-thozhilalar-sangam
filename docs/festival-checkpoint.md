# Festival campaign checkpoint

Branch: `feature/final-client-corrections`. The registration fix is committed as `275030827cbeda5f93dad27a2cf7333482f06dc0`; the ID card fix is committed as `f114996a23a275c7a9ffbf0267fcaa84347e2428`.

## Completed

- A responsive maroon and metallic gold welcome dialog uses a locally generated 148 KB WebP scene with realistic Pongal harvest and welding imagery. All greetings remain HTML text. The official repository logo and complete double flag are used; the supplied design image is a visual reference only.
- The public home route shows the dialog once per browser session and a compact banner. Member ID card and admin dashboards show compact dismissible banners. Admin work is never blocked by a festival popup.
- Campaign configuration includes an ID, enable switch, Asia/Kolkata date phases (December 29–31, January 1–10, January 11–17), locations and session dismissal. UI automatically hides January 18, 2027 IST, without a redeploy.
- Dialog has focus management, Escape and Close/Continue actions; animations honor reduced motion. Festival CSS is hidden in print and festival components are outside card export nodes.

## Verification and screenshots

- `node --test client/src/config/FestivalCampaignConfig.test.js` passed phase boundaries and expiry.
- `node tests/browser-festival.mjs` passed desktop, 390 px and 320 px Chrome emulation, no horizontal overflow, reachable controls, session dismissal, official images, and home/member/admin banners.
- A live mobile smoke check revealed that the existing homepage contact email widened the document. The contact grid now wraps within 390 px; the focused browser test covers the actual homepage after dismissal.
- Screenshots: `artifacts/festival-desktop.png`, `artifacts/festival-mobile.png`, `artifacts/festival-mobile-bottom.png`, `artifacts/festival-admin-banner.png`. These are local browser emulation, not real Android screenshots.

## Next

Commit the festival files locally, then perform final integration, one build per affected service, latest-main integration, push/deploy and non-destructive production verification. Real device and authenticated production admin checks remain pending.
