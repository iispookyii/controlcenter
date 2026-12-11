# Blogger Priority Workboard

Topic: **Blogger pages, QR, workbook sync, scheduler, and the existing result
e-mail with member password — finished as one topic.**

Branch: `arena/440821e7-controlcenter` · base `06de494962871d242fa25e15924ca828475063da`
(= `origin/main`) · last updated: 2026-12-11.

## How to read the status

| Status | Meaning |
|---|---|
| **committed** | in the code at the base commit; reviewed this session, not re-tested here |
| **added** | written this session (local, uncommitted); syntax-checked and load-checked **only** |
| **unverified** | code exists but has never been run against the live Google/Blogger side |
| **needs approval** | must not run in production until the change + recovery plan is approved |
| **lost** | existed only as uncommitted work in a previous session and is not in this checkout |

## Honest starting point (this session)

- The branch is **clean** at the base commit. The "many local uncommitted
  changes" of the previous session (branch `arena/c4999e60-controlcenter`) are
  **not in this checkout** — that workspace is gone, and no such branch exists
  on the remote. Everything staged there (secure access, Google connection,
  worker, member privacy review, result-email flow) is **lost** as a diff.
- `docs/blogger-priority-workboard.md`, `docs/production-change-manifest.md`
  and `docs/production-cutover-checklist.md` did not exist either; they were
  recreated this session from the actual repository state.
- Nothing this session ran against Google, Blogger, Vercel or e-mail. No test
  suite was run (per instruction); only `node --check` and module-load checks.

## Finding 2026-12-11 — `concerns_locks` was missing in production (FIXED, approved, executed)

A read-only probe of the production Supabase project (`controlcenter`)
showed `cc_records` present with live data, but `to_regclass('public.concerns_locks')
= null`. Every `lock.acquire()` therefore fails in production today — which
means the result-e-mail send would fail **closed** (by design) and the
pre-existing concerns-cron lease step is affected too. **Resolved 2026-12-11
(approved "go na"): the `create table` from `supabase/schema.sql` was executed
and verified (`to_regclass` → table, 0 rows, RLS on), plus the explicit
fail-closed `send_lock_unavailable` error in `api/blogger.js` (deployed with
merge `dd1801b`).** Rollback: `drop table public.concerns_locks;`.

## 1. Blogger pages — committed, restore now implemented (unverified)

| Item | Status | Note |
|---|---|---|
| Preview / create / update / delete pages (`blogger_preview`, `blogger_run`) | committed | drafts by default; `publish` is an explicit choice; confirm required |
| Existing blog only — never creates a blog | committed | `BLOGGER_BLOG_ID` = acti-passers.com; API only calls `/pages` |
| Page template, dates from `BLOG DATES`/`SETTINGS`, poster or 2×2 picture | committed | |
| **Auto-copy before every update and delete** | **added** | best-effort; a failed copy never stops the run (silent by design) |
| **`page_backup` / `page_restore` / `?view=backups`** | **added** | restore = **page write** → needs approval before first production use |
| Restore read-back check | **added** | restore answers `readback: true/false`; the UI warns when it is false |
| Actual restore against the live blog | **unverified** | dummy backup/readback of the old session is gone too; first real restore must be watched |
| Old public pages possibly showing private details | open | see "Member privacy review" below — sweep before any publish |

## 2. QR — committed

| Item | Status | Note |
|---|---|---|
| Titles + QR pictures per batch (`batch_generate`), Drive folder, replace rules | committed | `QR_REPLACE_EXISTING` / `SETTINGS.QR_REPLACE_EXISTING` honoured |
| QR regenerated when a page address changes | committed | in `blogger_run` |
| Poster links (`batch_posters`) | committed | |
| Actually writing QR pictures to Drive | needs approval | Google write — first production run goes through the manifest |

## 3. Workbook sync — committed

| Item | Status | Note |
|---|---|---|
| Read/write the ACTI BLOGGER WORKBOOK as management@actinst.com | committed | 20 s read cache, invalidated after every POST |
| `FOR POSTER (THIS WEEK)` intake, `FOR BLOGGER`, `BLOG UPDATES`, `BLOG DATES`, `SETTINGS`, `LOG` | committed | |
| **New tab `EMAIL LOG` (delivery log)** | **added** | created on first send; nothing else in the workbook changes |
| Writes to the workbook/Drive in production | needs approval | staff-run actions; first runs listed in the manifest |

## 4. Scheduler — partially committed, cron is a proposal

| Item | Status | Note |
|---|---|---|
| In-page continuation: every long action is one request with a cursor/limit (`runLoop`, `detailsRun`) | committed | this is the scheduler that exists today |
| `Update Dates` tab (SINCE / VALID UNTIL / DATE OF MEMBERSHIP per batch) | committed | the date scheduler |
| Vercel Cron for Student Concerns | committed | `/api/concerns/cron`, daily |
| **A cron that continues pending Blogger work by itself** | **proposal only** | would change `vercel.json` = deployment change → not implemented, listed in the manifest for approval |

## 5. Existing result e-mail with member password — committed, hardened (added)

| Item | Status | Note |
|---|---|---|
| PASSED/FAILED templates per program, `EMAIL PROGRAMS` / `EMAIL INSTITUTES` | committed | |
| `EMAIL_APPEND_PASSWORD` puts the page password (Del123 rule or `SETTINGS`) in the e-mail | committed | password comes from `BLOG UPDATES` / rule / `SETTINGS`, in that order |
| Send once per row (`EMAIL STATUS` / `EMAIL AT`), "send again" is separate | committed | |
| **Lease `blogger_result_emails` — one send run at a time** | **added** | second run gets `send_in_progress` (409) |
| **Claim → send → close, three writes per run** | **added** | a crash can no longer leave a row that looks unsent |
| **Delivery log `EMAIL LOG` + reconciliation in the preview** | **added** | survives `Clear the results`; cleared rows stay "already sent (delivery log)" |
| Sending in production | needs approval | every send is an e-mail to students → manifest first |

## Member privacy review (redone this session — previous review was lost)

What a **public passer page** shows by design: full name (in title and URL
slug), program, final grade, membership number (starts as `pending`), the page
password **in the page source** (documented: it only keeps casual visitors
out), the poster/2×2 picture, and the membership dates.

Findings:

1. The page password is derivable and visible (Del123 = first 3 letters of the
   last name + last 3 characters of the membership number, and the membership
   number is printed on the page). This is the existing, accepted design — it
   is not a credential for the Control Center and never was.
2. The Control Center itself needs **no student enrollment and no student
   login**: access is `requireAdmin` (session cookie, admin role), and the only
   student-facing link (concerns upload) is signed and expiring. Nothing in
   this topic changes that.
3. **Old public pages may still expose details that today's template no longer
   shows.** Before any page is (re)published, spot-check pages from
   `?view=pages` / the Pages tab. No publish runs without approval.
4. New storage added this session: page copies in Supabase
   (`blogger_page_backup`, `blogger_page_backup_body`) contain exactly what the
   page shows — reachable only through the admin route, same access as the
   audit trail. The `EMAIL LOG` tab holds e-mail addresses, programs, results
   and subjects — visible to whoever the workbook is shared with
   (management@actinst.com as Editor), no wider.
5. No staff passwords and no Blogger author invitations are requested anywhere
   in this work; the connected account stays management@actinst.com.

## What is NOT claimed

- Not deployed. Not migrated. No permission change made. No page written, no
  e-mail sent, no Google write performed this session.
- Not "tested": the existing suites were not run this session; only syntax
  and load checks were done on the changed files. The changes are designed to
  be additive and to keep every existing response shape, but they are
  **syntax-checked only** until a run of `node --test tests/*.test.js` is
  allowed and green.
- The production deployment branch, environment variables and the exact
  first-run steps are in `production-change-manifest.md`; the run order with
  approval gates is in `production-cutover-checklist.md`.
