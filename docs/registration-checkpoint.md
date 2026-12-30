# Registration checkpoint

Branch: `feature/final-client-corrections`. Registration changes are verified in an isolated environment and ready for a local commit. The ID card fix remains in `f114996a23a275c7a9ffbf0267fcaa84347e2428`. Festival changes remain uncommitted and outside this checkpoint.

## Confirmed causes and fixes

- Public registration required a district WhatsApp joined claim even when the district link was a placeholder. The form disabled that claim, blocking submission. A missing or invalid link now offers an explicit office follow-up acknowledgment. The API checks the district link and acknowledgment, records follow-up for admin review, and still enforces OTP, consent, and approval.
- Admin assisted registration sent empty optional Gender and Occupation fields. Their non-nullable DTO properties caused automatic model-state 400 responses before the controller ran. Both fields are nullable; the authorized offline verification path retains its consent, reason, actor, and audit requirements.
- OTP was consumed before photo storage, so upload failure prevented a safe retry. The API now checks the token before upload and consumes it only after a successful upload, deleting the upload if expiry occurs meanwhile.
- Client forms now show bilingual field and request errors, focus the first invalid field, preserve entered values after recoverable errors, restore Submit, and guard duplicate clicks. Duplicate mobile and rate-limit responses remain actionable. Server duplicate-mobile protection remains in force.

## Verification

- `node --test client/src/api/districtWhatsApp.test.js` passed.
- `dotnet run --project tests/SecurityRegression/SecurityRegression.csproj --no-launch-profile -- --admin-edit-browser` passed all 409 API/security checks against a temporary database, then removed that database. It covers missing link, configured link, OTP, consent, duplicate mobile, failed upload, permissions, and audit behavior.
- Browser UI passed public OTP registration with missing group link and office follow-up, then admin approval and PDF download. Browser UI also passed admin assisted submission with offline verification, approval, and PDF download. The browser test exercised 429 recovery without relaxing the rate limit.
- No production member records were created or modified. Real mobile device verification and production authenticated submission remain pending.

## Next

Commit only registration changes locally. Then complete festival UI, final build/regression, integration, and release. Do not rerun the completed ID card investigation.
