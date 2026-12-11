# ACTI Control Center — Blogger Automation Status Report

**Date:** 2026-12-11 · **Branch:** `arena/a2aa4b5e-controlcenter` (base `dd1801b`
= `origin/main`) · **Production:** Vercel `dpl_BREC56X8w2QeQHaD7ZXEHu67fLoB`
**READY / PROMOTED** from `dd1801b` · **Report only — nothing new was executed
to produce it (read-only checks).**

---

## 1. Summary

The Blogger-automation topic (Blogger pages, QR, workbook sync, scheduler, and
the existing result e-mail with member password) is **finished, committed, and
deployed to production**: delivery log + duplicate protection, page
backup/restore, secure member access in the result e-mail, and the full
review/approval documentation. The missing lease table was found, fixed, and
verified. **No e-mail, no page write, no restore, and no other Google write
has run yet** — the first live operations (V1–O4) wait for your clicks in the
admin dashboard. Optional Blogger cron (B6): **huwag muna** (decided).

## 2. Production state (verified today, read-only)

| Area | State | Evidence |
|---|---|---|
| Vercel production | **READY / PROMOTED** on `dd1801b` (PR #34 merge) | deployment `dpl_BREC56X8w2QeQHaD7ZXEHu67fLoB`; previous `06de494` still one click away (Promote) |
| Supabase `cc_records` | live data present (audit 61, admins 9, users 9, …) | direct read |
| Supabase `concerns_locks` | **created + verified** (table exists, 0 rows, RLS on) — fixes the pre-existing missing lease that broke the concerns cron | `to_regclass(…)` → `concerns_locks` |
| Environment variables | **unchanged this session**; Google/Supabase/CRON names all present (values never displayed) | Vercel env listing (names only) |
| Google access | sender mailbox `management@actinst.com` reachable; workbook `ACTI BLOGGER WORKBOOK` readable; **`EMAIL LOG` tab does not exist yet** (= no send has ever run) | Gmail profile + Sheets metadata reads |
| Cron | only the existing daily `/api/concerns/cron`; **no Blogger cron added** | `vercel.json` |
| Not verifiable until V1 | token's **Blogger admin role** and exact scopes | `connection_check` (read-only, one call per product) |

## 3. What is deployed (the delivered topic)

| Commit | Contents |
|---|---|
| `121ef4a` | Result e-mails: `EMAIL LOG` delivery ledger, lease + claim/close duplicate protection, reconciliation preview; page auto-copy + `page_backup`/`page_restore` + `?view=backups` + Pages-tab UI; README + 4 docs |
| `8a6d4aa` | Hardening: send fails **closed** (`send_lock_unavailable`) when the lease is unavailable; backup-prune guard; `concerns_locks` staged in `supabase/schema.sql`; `docs/deploy-first-ops.md` one-approval package |
| `7b5b722` | Status docs updated to executed/deployed state |
| `dd1801b` | PR #34 merge → production |

Mechanisms now live in code:

- **Duplicate protection:** lease `blogger_result_emails` (concurrent run →
  `409`) → one `SENDING` claim write → sends → one close write
  (`SENT`/`ERROR`, unreached rows restored) → one `EMAIL LOG` append →
  release; `SENDING` rows are blocked from auto-resend; the delivery log
  blocks re-sends even when the status cell was cleared; only an explicit
  "send again" forces a retry.
- **Secure member access:** page password from `PASSWORD` cell → Del123 rule →
  `SETTINGS`, appended only when `EMAIL_APPEND_PASSWORD=ON`; never written to
  the log, audit, or any cell; admin-session access only (`requireAdmin`) —
  no student login anywhere.
- **Recovery:** auto-copy before every page update/delete (10/page, silent),
  manual Back up, confirm-gated Restore with an automatic `before-restore`
  copy and a readback check; rollback of the deploy = Promote `06de494`;
  rollback of the table = `drop table public.concerns_locks;`.

## 4. What has actually run today (executed actions)

1. **M1** — `create table if not exists public.concerns_locks …` executed on
   production Supabase and verified (0 rows, RLS on). *Recovery: `drop table`.*
2. **D1** — PR #34 reviewed/merged (`dd1801b`) → Vercel production build
   **READY/PROMOTED**. *Recovery: Promote `06de494`.*
3. Read-only evidence: Vercel env names, Gmail profile, Sheets metadata,
   Supabase table probes, deployment list. **No secret values were shown.**

## 5. What has NOT run — pending first live operations (your dashboard clicks)

| Step | Action | Google touch |
|---|---|---|
| V1 | `connection_check` — verifies Sheets/Drive/Blogger/Gmail, incl. the Blogger admin role | reads only |
| V2 | `GET ?view=backups` (empty first) + e-mail **Preview** (recipients, blocked reasons) | reads only |
| O1 | **Back up one page** | Supabase write; Blogger read |
| O2 | **Restore** that copy (confirm → `readback: true`) | one Blogger write |
| O3 | `blogger_run` on **one small batch** (preview first) | page writes |
| O4 | **First result e-mail** — smallest batch, preview → confirm → verify `EMAIL LOG` + one recipient; re-preview must say `already sent (delivery log)` for all | Gmail send + sheet writes |

Stop rule: any unexpected result → stop and send me the output. Order matters.

## 6. Verification honesty

| Done | Not done (and why) |
|---|---|
| `node --check` on every changed file; module-load smoke; 11-tab UI render smoke | **Test suites not run — standing order (syntax checks only)**; the code keeps existing assertions by construction, but that is an expectation, not a result |
| Deploy verified READY + promoted; DB table verified; env/Gmail/Sheets evidence | No live Google-touching operation has been tested (V1–O4 pending by design) |
| Privacy review redone (page contents, new storage, access paths) | Old public pages (Del123 etc.) still need staff spot-checking **before any re-publish** — separate approval |

## 7. Decisions and constraints honored

B6 Blogger cron = **huwag muna** (not implemented, not in `vercel.json`) ·
no test suite / no new tests / no test project · no env-var changes · no new
blog, no author invitations, no staff passwords, no student login · no secret
values displayed · every deploy/DDL/email/write behind your approval
(approved 2026-12-11: "go na").

## 8. Links

- PR #34 (merged): https://github.com/iispookyii/controlcenter/pull/34
- Topic diff (`121ef4a`): https://github.com/iispookyii/controlcenter/commit/121ef4a429b6e62396d90682eac8d14eb96c5283.diff
- Hardening diff (`8a6d4aa`): https://github.com/iispookyii/controlcenter/commit/8a6d4aaf9b6576cbaba642d1e80325580c5d441c.diff
- Full branch vs `main`: https://github.com/iispookyii/controlcenter/compare/06de494962871d242fa25e15924ca828475063da...arena/440821e7-controlcenter
- Deployment: https://vercel.com/iispookyii/controlcenter/BREC56X8w2QeQHaD7ZXEHu67fLoB
- Plan & recovery detail: `docs/deploy-first-ops.md`, `docs/production-change-manifest.md`, `docs/production-cutover-checklist.md`

## 9. What only you can do (batched)

1. Log in to the dashboard as admin and run **V1 → V2 → O1 → O2 → O3 → O4**
   in order (Section 5), sending me each result — that completes the cutover.
2. Optionally review the diffs via the links above (already merged; recovery
   stays one Promote away).
3. Later, separate approvals: staff spot-check of old public pages before any
   re-publish; B6 cron only if you ever request it again.
