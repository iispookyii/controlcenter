# OAuth client migration — execution log

Running record of the move from the unreachable Google Cloud project to
`acti-control-center-516623`. Owner performs every console click; this file
records what was done, in order, so the state is never guessed at.

## Done so far (no effect on production)

| # | Step | Evidence |
|---|---|---|
| 1 | Four APIs enabled in `acti-control-center-516623` | Blogger, Sheets, Drive, Gmail all show **API Enabled** (screenshots 2026-12-13) |
| 2 | Consent screen kept **Internal** | Audience shows Internal; "Make external" was cancelled |
| 3 | Test domain removed from Branding | `controlcenter-owner-identity-test.vercel.app` gone; `acti.ph` + `controlcenter-oauth-test.vercel.app` remain |
| 4 | New OAuth client created | Client id prefix `461208025219-` = `acti-control-center-516623` ✔ and that number appears nowhere in the running production client id (`75475407457-`), so this is a **new** client, not the one Student Concerns uses |
| 5 | Staged in Vercel **Preview only** | New `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` and `CRON_SECRET` entries with target `preview`; the production entries are untouched |

## Still to do

| # | Step | Gate |
|---|---|---|
| 6 | Deploy a preview from `arena/3a20140f-controlcenter` so the preview carries the new values | none — no production effect |
| 6a | Register the branch alias callback in the new client (`...-git-arena-3a20140f-controlcenter-iispookyii.vercel.app/api/google/callback`), because `redirectUri()` derives the host when `GOOGLE_OAUTH_REDIRECT_URI` is unset. Never point that variable at production: the browser would land on the old client and mint a token bound to it | none |
| 7 | Consent at `<preview>/api/google/connect?key=<CRON_SECRET>` as `management@actinst.com`, all four scopes | none |
| 8 | Copy the refresh token from the one-time page | none |
| 9 | Replace **all three** production values in one edit, then **one** redeploy | **owner approval** — this is the only step that changes production |
| 10 | Verify: four green rows + one Student Concerns acknowledgement to self | part of step 9 |

## Why the single redeploy matters

A refresh token is bound to the client that minted it. New client id with the
old token answers `invalid_grant`, and Student Concerns sends through the same
client — so the three values must land together, in one redeploy. Steps 1–8
change nothing in production.
