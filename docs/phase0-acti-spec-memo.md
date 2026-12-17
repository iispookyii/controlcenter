# Phase 0 — ACTI Master Spec vs. ACTI LMS Inspection Memo

**Date:** 2026-12-17
**Spec:** ACTI_Complete_Master_Development_Specification_Updated.pdf (15 pp., 20 sections)
**Codebase inspected:** `iispookyii/acti-lms` (source snapshot via Google Drive folder `acti-lms-main`)
**Status:** Phase 0 complete. Owner decisions below are binding; Phase 1 foundation started 2026-12-17.

## Owner decisions (2026-12-17 — binding)

- **D1 — Host:** the three modules are built **independently in the `controlcenter` repository** (this repo), NOT in `acti-lms`. The LMS is never modified; if the LMS changes or is replaced, the application system survives on its own.
- **D2 — Copy, don't integrate:** port the LMS exam-application logic (eligibility gates, snapshot fields, review queue, PDF/registers) from the Drive source snapshot into controlcenter as new code. The LMS keeps its own exam application untouched — nothing is removed or changed there.
- **D3 — Sign-in:** **Google sign-in only, no OTP.** Access is gated by the list: a verified Google identity must match an active record — `students` collection for the portals, `admins`/`employees` for the office. Unmatched identities are refused with a "contact ACTI" message, and accounts are never auto-created from an unmatched e-mail (spec §2.1 / §4.2). Students get role `student`, which fails every office-module check server-side (portal-only access).
- **D4 — Honeypot everywhere:** every student-facing form (exam application, membership application, profile completion, and any future form) carries a honeypot field **plus** a page-load time trap. Shared helper: `api/_honeypot.js` (`checkForm`, `honeypotInputs`, `FORM_TS_SCRIPT`). Trips are audit-logged and answered with one generic 400 — never a fake success (spec §16.3). Google sign-in itself needs no honeypot (no credential form; Google's own risk checks + the list gate + signed state cover it).

---

## 1. What the LMS actually is

| Area | Finding |
|---|---|
| Stack | Next.js 16 (App Router), React 19, TypeScript, Tailwind 4, shadcn |
| Database | PostgreSQL on Supabase (`pirlcrhubusrmklneccx`), Prisma 6.19, reviewed migrations + `scripts/db-guard.mjs` guard (refuses remote destructive commands) |
| Auth | Email OTP: students via `/api/auth/send-otp` (Supabase Auth), staff via `/api/admin/send-otp` (`admins` table); signed HTTP-only JWT `__Host-acti-session` (`NEXTAUTH_SECRET`); legacy Supabase sessions + legacy Google OAuth endpoints exist but are unlinked from UI |
| Email | Gmail SMTP (`management@actinst.com`, app password, ~2,000/day) + Resend fallback (`actinst.admin@gmail.com`, 100/day free) — fallback chain already documented for result releases |
| Drive | Private ACTI Drive OAuth (refresh token; root folder `11lZj3EwARf558n5uE0yG55JI8QIHTqVI`, service account `management@actinst.com`) — identity snapshots, proctoring images w/ retention |
| Sheets | Apps Script webhook (`GOOGLE_SHEET_WEBHOOK_URL`) + Drive/Sheets OAuth; `ExternalBackup` model tracks immutable backup revisions; results + Examination Application master register + print-ready sheet + cron backfill already exist |
| Cron | Vercel Cron with `CRON_SECRET` (snapshot retention, failed-backup retry, sheet backfill) |
| Hosting | `learn.acti.ph` on Vercel (or standalone/Caddy) |
| Integrations | `enroll.acti.ph` webhook → `/api/external/enroll` (shared `LMS_API_SECRET`), realtime balance via `ENROLL_ACTI_PH_URL` |

## 2. Existing features that overlap the spec (CRITICAL)

The LMS is **not** a blank slate. Already implemented:

1. **Exam Application (partial):** `ExamApplication` Prisma model — immutable snapshot (program/batch/exam date/location, personal details, balance exactly as reported, signature PNG, declaration), staff approve/reject/**request-resubmission** queue with reasons/reviewer/timestamps, resubmission history, `exam-applications` API routes (+ `[id]`, `queue`), `exam-monitor`, `exam-tracking` routes, Sheets master register + print-ready sheet.
2. **Membership Application (substantial):** `MembershipApplication` model — 5 fixed states (`submitted | approved | shipped | tracking_emailed | rejected`), mailing address, employment, payment proof → private Drive (`proofFileId`), `membershipNumber`, `dateOfRegistration`, J&T courier + tracking, `MembershipStatusLog` append-only history, unique per user+course; student UI at `src/app/membership/apply`; API `membership-applications` (+ `[id]`, `insights`, `jt`, `not-applied`).
3. **Profile data:** `User` (phone, permissions JSON, `membershipNumber`), `StudentAccount` (rich enrollment snapshot from enroll.acti.ph: names incl. middle, DOB, gender, civil status, school + address, mobile, `signatureDataUrl`), `/api/profile`.
4. **Payment/eligibility gates:** fail-closed exact-program/exact-batch financial checks on `Enrollment` (totalDue/totalPaid/balancePaid synced from enroll.acti.ph webhook); staff `examAccessOverride` with audit fields.
5. **PDF/print:** `/api/pdf`, `jspdf`, `pdf-lib`, `pdfjs-dist`; print-ready Sheets.
6. **Audit & RBAC:** `AuditLog` model, role-gated APIs (STUDENT/TEACHER/ADMIN + granular `permissions`), proxy-level JWT verification.
7. **Email/notifications:** `/api/send-email` (staff RBAC), `Notification` model, OTP + templated mail.

## 3. Conflicts & gaps vs. the spec

| # | Conflict / gap | Spec says | LMS reality | Resolution direction |
|---|---|---|---|---|
| C1 | **Portal isolation** | 3 independent portals (`examapp.acti.ph`, `membership.acti.ph`, profile route); must not depend on LMS **UI**; **never** reference `learn.acti.ph` (links, emails, redirects) | Everything lives in the LMS app at `learn.acti.ph` | New portals = separate presentation layer; **reuse LMS backend/API/DB/auth** (spec explicitly allows shared backend services). All new emails/links point only at new portals. |
| C2 | **Exam application duplication** | New exam module: eligibility imports (Registration Sheet `1Yzru0…` + XLSX/CSV), 8 eligibility rules, Submitted/Not-Submitted/All List tabs, Drive `Program/Batch/` PDFs, announcements/reminders | Existing `ExamApplication` + queue + registers, embedded in LMS program page; no eligibility-list import, no Not-Submitted list, no portal PDF→Drive folder tree | **Extend, don't fork:** keep one `ExamApplication` write path; add eligibility tables + portal + monitoring tabs + PDF/Drive pipeline as new layers. LMS queue stays working (spec: don't break existing functionality). |
| C3 | **Membership status model** | Application: Submitted/Under Review/For Correction/Approved/Rejected/Processing/Completed; **Payment:** Pending Verification/Verified/Invalid/Rejected/For Clarification (separate) | 5 states, payment check folded into Approve; no For-Correction/Processing | Spec §19 is authoritative ("confirmed decisions") → migrate to spec's dual-status model with mapping from existing states; keep `MembershipStatusLog` history. |
| C4 | **Membership eligibility gate** | Only after **official result release** + recorded PASSED; admin records release date | `gradesReleased` on Quiz + `membershipNumber` issued from Grades board; no explicit "official result release" record | Add small `OfficialResultRelease` concept (per program/exam, actor+date) — new table/fields via reviewed migration. |
| C5 | **Profile module** | Own portal, statuses Incomplete→…→Verified, admin verification, Sheet sync | Profile data exists (User + StudentAccount) but no completion-status workflow | New status fields + admin review UI; source fields from existing tables. |
| C6 | **Eligibility import (Registration Sheet)** | Button 1 reads Google Sheet `1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk` gid=1357891217 | Not in LMS (controlcenter's `api/_intake.js` reads the same sheet — different repo) | New import route in LMS (its Google OAuth + exceljs/papaparse already exist). |
| C7 | **Email automation §9** | Announcements + 4-step non-submitter reminder schedule, stop-on-submit, monitoring dashboard, Workspace sender verification | Gmail/Resend + cron + send-email exist; **no** reminder scheduler, no per-student send history table, no audience builder | Build on existing mailer + cron; add `EmailCommunication` log/queue tables (spec §2.2 data group) + admin controls. |
| C8 | **Sheets duality** | Reporting sheets with fixed column lists (eligibility, application records, membership records) | Disaster-recovery registers already written (ExternalBackup) | Reconcile: one sync layer serving BOTH spec's reporting columns and existing registers — DB remains source of truth (both agree). |
| C9 | **Audit P0 debt** | — | Dual schema generations (Prisma vs legacy Supabase SQL), localStorage/Prisma split in CourseBuilder/ExamCenter/quiz-taker, prod migration baseline not yet marked applied; Drive OAuth secrets + staging E2E still pending | New tables go through reviewed Prisma migrations only; do not touch the pending baseline release; no `db push`/`migrate reset` on prod (db-guard enforces). |
| C10 | **Session/cookie scope** | §2.1: cookies may be host-only; assess shared-domain SSO | `__Host-acti-session` is host-scoped to `learn.acti.ph` | New portals need either (a) their own login pages hitting shared `/api/auth/*` on a shared auth host, (b) a parent-domain session cookie (`acti.ph`), or (c) token exchange. **Decision needed (see §5).** |
| C11 | **ACTI-CPA exclusion** | Excluded from exam application unless policy changes | No such exclusion in LMS | Add as eligibility rule config. |
| C12 | **No auto "Application Received" email** | Portal confirmation only | LMS sends notifications on events (verify) | Audit new/existing exam/membership mail triggers against §9.4 ban. |

## 4. Architecture — RESOLVED: Option B (owner decision D1, 2026-12-17)

The owner has chosen **Option B**: build the three modules as an independent system **inside the `controlcenter` repository**, copying (not integrating) the LMS's exam-application logic. Option A is retained below only as the rejected alternative, for the record.

**Implemented shape (Phase 1, 2026-12-17):**
- Student portals served from this repo on **`examapp.acti.ph`** and **`membership.acti.ph`** via host-conditioned routes in `vercel.json` (`/examapp/*`, `/membership/*`); `controlcenter.acti.ph` behavior untouched.
- **Google sign-in only (D3):** portal hosts compute their own OAuth callback (`https://<portal>/api/google/callback`, allowlisted in `api/auth.js`), the `cc_sid` session cookie stays host-scoped per portal, and `next` returns the student to the portal they came from.
- **List gate:** `api/google.js` now has a third branch — active admin → active staff → **active student record (`students` collection)** → otherwise 403 "not authorized … contact ACTI". Student `users` records are created only when the list matches (account linking, never auto-provisioning).
- **Role isolation:** new `requireStudent()` in `api/_lib.js`; `canAccessModule` already denies non-admin/staff for every office module, so a student session cannot read office data even with a valid cookie.
- Office monitoring dashboards (spec §5/§17.2) will live in the controlcenter admin UI, where admin sessions already exist — the spec only forbids admin review on `learn.acti.ph`, which is untouched.

### Option A — REJECTED (record only): extend `acti-lms`, separate presentation + deployment
- Three new portal route-roots in the LMS repo (e.g. `src/app/examapp/…`, `src/app/membership-portal/…`, `src/app/profile/…`), **or** a second app folder in the same repo — deployed as **separate Vercel projects/domains** (`examapp.acti.ph`, `membership.acti.ph`) with host-based routing; `learn.acti.ph` behavior untouched.
- Share: Prisma/Supabase DB (new tables alongside existing), `/api/auth/*` OTP endpoints, Drive/Sheets/Gmail integrations, AuditLog, RBAC.
- New portals get their own login pages (no LMS UI dependency). No duplicate DB, no duplicate auth (spec §16.2 compliance).
- **Why:** every reusable asset the spec needs already lives here; Option B (standalone app calling LMS APIs) adds cross-domain session/cookie complexity (C10) and glue code for zero benefit.

**Option B — Standalone app (controlcenter or new repo)** calling LMS backend over `LMS_API_SECRET`-style internal APIs: only if ACTI forbids touching the LMS repo. More moving parts; rejected unless mandated.

**Deployment topology (needs ACTI confirmation):** one Vercel project per portal from one repo vs. single project with host rewrites. Domains must be registered in ACTI's DNS + Google OAuth redirect URIs updated (no `learn.acti.ph` in any new redirect/email).

## 5. Open decisions to send back to ACTI

1. **Complete-Your-Profile URL** (spec says "to be confirmed").
2. **Architecture Option A** (extend acti-lms, new domains) — approve/reject.
3. **Membership status migration** to spec §7.7 dual-status model (mapping existing 5 states) — approve.
4. **Official result release entry:** who records it, on which screen (grades board?).
5. **Field-level edit-permission matrix** for exam/profile forms (spec defers to "define").
6. **Session strategy across subdomains** (shared parent cookie vs per-portal login re-auth) — technical decision with security review.
7. **Reminder timezone + schedule** (defaults: open, +5d, −7d, −3d) and sender verification (Gmail ~2k/day is sufficient for 1–1.5k students/month; Resend free tier is not).
8. **Drive folders:** use the three folder IDs given in the spec (Profile `11X8H…`, Exam `1DGE…`, Membership `15z4…`) under the existing ACTI Drive OAuth — confirm sharing settings stay restricted.
9. **Owner setup required before portal logins work in production:**
   - Add the domains `examapp.acti.ph` and `membership.acti.ph` to the Vercel project (DNS: CNAME/A records to Vercel).
   - Register `https://examapp.acti.ph/api/google/callback` and `https://membership.acti.ph/api/google/callback` as **authorized redirect URIs** on the existing Google OAuth client (Google Cloud Console → Credentials).
   - Confirm every e-mail address on the student list is a Google-account address (D3: a listed student whose address has no Google account cannot sign in).

## 6. Blockers before Phase 1 coding

- [x] ~~GitHub access to `iispookyii/acti-lms`~~ — **moot after D1**: development happens in `controlcenter` (fully accessible from this session). The LMS source remains available as the Drive snapshot (`acti-lms-main`) plus the downloaded `google_drive/schema.prisma` reference for copying logic.
- [ ] Owner setup §5 item 9 (Vercel domains + Google redirect URIs) before production portal logins.
- [ ] ACTI answers to §5 items 1–8 (profile URL, status migration, result-release entry, field-edit matrix, session notes, reminder timezone, Drive confirmations).
- [ ] Confirmation that extending the LMS repo is authorized (spec §16.1 "complete authorized repository" — this IS that repository, per its README/audit).

## 7. Phased plan (post-approval)

| Phase | Deliverable | Notes |
|---|---|---|
| 1 | Foundation: reviewed Prisma migrations (eligibility, profile-completion, official-result-release, email-queue/log, reminder config), portal shell + auth wiring (shared OTP), RBAC roles for Exam/Membership Admin | No changes to existing LMS routes; staging rehearsal per audit P0 first |
| 2 | **Module 1 — Complete Your Profile** (vertical slice: login → prefilled form → submit → admin verify → Sheet sync) | Proves the whole loop end-to-end |
| 3 | **Module 2 — Exam Application portal** (dual import → eligibility engine → form + signature → PDF → Drive `Program/Batch/` → Submitted/Not-Submitted/All List + View All/Print All/export → correction/resubmit) | Extends existing `ExamApplication`; ACTI-CPA exclusion; no "Received" email |
| 4 | **Module 3 — Membership portal** (official-PASSED gate → form → receipt → Drive → dual statuses → payment verification → membership no./certificate/ID/courier) | Extends existing `MembershipApplication` |
| 5 | **Email automation §9** (announcements, reminder scheduler w/ stop-on-submit, status notifications, monitoring dashboard, quota/throttle) | Gmail primary sender; verify SPF/DKIM/DMARC + quotas first |
| 6 | **Acceptance testing §18** + two-domain deployment + runbooks | Each phase ends green (`lint`, `tsc`, `build`, tests) |

**Hard rules carried forward:** no `learn.acti.ph` references in the new project · no duplicate accounts/DB/auth · no auto "Application Received" mail · no fake PDFs for non-submitters · DB is source of truth (Sheets never overwrite) · no production deploy/Google write/email send without an approved change manifest (repo's existing production-change-manifest convention) · ACTI-CPA excluded until policy change.
