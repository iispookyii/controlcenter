# Change Manifest — Phase 1: ACTI Applications Foundation (portals + student Google sign-in)

**Date:** 2026-12-17 · **Branch:** `arena/2cdf461b-controlcenter` · **Repo:** `iispookyii/controlcenter`
**Approval gates:** this manifest + one test-suite run (per `docs/production-change-manifest.md` convention) before any production deploy.

## 1. What this change is

Foundation for the three ACTI application modules (spec: *ACTI Complete Master Development Specification*) hosted **independently in Control Center** per owner decisions D1–D3 (see `docs/phase0-acti-spec-memo.md`):

- **D1** — new system lives in this repo; the LMS (`acti-lms`) is never modified.
- **D2** — LMS exam-application logic will be ported (copied), not integrated.
- **D3** — **Google sign-in only, no OTP**; access gated by the list (admins/employees/students); unmatched identities refused with "contact ACTI"; no auto-created accounts.

## 2. Files changed

| File | Change | Risk |
|---|---|---|
| `api/_lib.js` | Added `PORTAL_HOSTS`, `requireStudent()` (student-only gate), exports. No existing function altered. | Low — additive |
| `api/auth.js` | `googleCallbackUri()`: portal hosts (`examapp.acti.ph`, `membership.acti.ph`) now resolve **their own** registered callback before the env pin (portal-only branch; controlcenter/preview behavior unchanged). `safeNext()`: accepts absolute URLs on the two portal hosts in addition to `/dashboard.html`. | Low — new branch first; existing hosts keep old path |
| `api/google.js` | Login decision restructured: active admin → active staff → **active `students` record** → 403 "not authorized — contact ACTI". Student `users` records are created **only** when the list matches (linking, never provisioning). Students are redirected to their portal, never `/dashboard.html`. Staff/admin paths preserve prior conditions and messages' test regex ("not authorized"). | Medium — touches the shared login; covered by existing `tests/google-oauth.test.js` assertions (run gate below) |
| `vercel.json` | 4 host-conditioned routes inserted **after** all `/api/*` routes and **before** the static/catch-all rules: portal hosts serve `/examapp/*` and `/membership/*`; `controlcenter.acti.ph` routing byte-for-byte unchanged. | Low — `has` conditions only match the two new hosts |
| `examapp/index.html`, `membership/index.html` | New portal landing pages (Sign in with Google → `/api/auth/google/start?next=<portal>`; session display; sign-out). **Zero** `learn.acti.ph` references (spec red line). | None — new static files |
| `docs/phase0-acti-spec-memo.md` | Phase 0 inspection memo + owner decisions D1–D3. | Doc only |

**Not touched:** existing office pages, concerns/blogger/billing APIs, `cc_records` schema, env vars, crons, any LMS code.

## 3. Preconditions already completed (owner)

- [x] Vercel: `examapp.acti.ph` + `membership.acti.ph` added to this project (Production).
- [x] DNS: CNAMEs `examapp` / `membership` → `331a83454b8b7b5d.vercel-dns-017.com` saved (propagation: membership resolving ✅; examapp pending).
- [ ] Google Cloud Console: add `https://examapp.acti.ph/api/google/callback` and `https://membership.acti.ph/api/google/callback` to the OAuth client's authorized redirect URIs — **required before any portal sign-in can complete.**
- [ ] One approved run of `node --test tests/*.test.js` (owner gate).

## 4. Verification plan (after deploy)

1. `controlcenter.acti.ph` — Google sign-in for admin/staff unchanged; dashboard modules load (regression).
2. `examapp.acti.ph` / `membership.acti.ph` — portal page renders over HTTPS; "Sign in with Google" starts OAuth with the portal's own callback URI.
3. Unlisted Google identity → 403 "not authorized … contact ACTI", no session, no `users` row created.
4. Listed student (insert test row in `students`) → session with `accountRole: student`; `/api/auth/session` OK; office APIs (`/api/bootstrap`, `/api/data/*`) return 401/403 for that cookie; portal never redirects to `/dashboard.html`.
5. `node --test tests/*.test.js` green (OAuth suite asserts prior admin/staff/denial behaviors).

## 5. Rollback

- **Code:** revert the commit and redeploy — previous Vercel deployment remains as instant rollback (no DB migration, no env change, no data written by this change).
- **DNS (only if needed):** delete the two CNAME records; domains return to unassigned.
- **OAuth (only if needed):** remove the two redirect URIs from the Google client.
- No schema, permission, or data changes → no migration rollback required.

## 6. Deploy steps (on approval)

1. Approve test run → `node --test tests/*.test.js`.
2. Commit + push branch → open PR / or direct deploy per repo convention.
3. Vercel production deploy; verify §4 items1–4.
4. Portal sign-in verified only after the Google redirect URIs are in place (owner step).
