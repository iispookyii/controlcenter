# Production Cutover Checklist — Blogger Automation topic

Order of operations. **Each gate stops the list until approval is given.**
Nothing before gate 1 has been executed.

Branch: `arena/440821e7-controlcenter` · base `06de494…` · updated 2026-12-11.

---

## Gate 0 — done in this session (no production effect)

- [x] Repository and branch read; branch `arena/440821e7-controlcenter` confirmed
      at base `06de494`, working tree was clean (previous session's uncommitted
      changes are **not** in this checkout and were not recoverable).
- [x] Workboard, manifest and this checklist written from the real repo state.
- [x] Code written and syntax/load-checked: delivery log + lease + claim/close
      for result e-mails; page auto-copy, `page_backup`, `page_restore`,
      `?view=backups`; Pages-tab UI; README.
- [x] Privacy review redone (page contents, new storage, access paths).

## Gate 1 — your approval of the change + recovery plan

- [ ] Read `docs/production-change-manifest.md` (sections A and B).
- [ ] Approve A1/A2 as the exact change, with the stated recovery plans.
- [x] Decide whether B6 (Blogger cron) is wanted at all — **DECIDED 2026-12-11:
      huwag muna (deferred). Will not be implemented unless re-requested.**

## Gate 2 — verification allowed (ask once, then run)

- [ ] Run the existing suites once: `node --test tests/*.test.js`
      (no new tests are added; this only checks the existing ones still pass
      with the new code). If anything fails → fix before any deploy.
- [ ] Optional local read-only smoke: `GET /api/blogger?view=backups` and
      `results_email_preview` against the real workbook (reads only).

## Gate 3 — deployment (needs approval: production deployment)

- [ ] Merge/push the branch and set the Vercel production branch, or point the
      production deployment at this branch (existing procedure in README).
- [ ] **No environment-variable changes are required** (manifest C).
- [ ] Recovery if wrong: Vercel → Deployments → previous deployment →
      Promote. No schema, no data migration exists to undo.

## Gate 4 — first Google-touching runs (each needs its own approval)

Run in this order; each is preview-first by design:

- [ ] **Connection check** (read-only): step 3 of New Batch →
      `connection_check` — Sheets/Drive/Blogger/Gmail each answer.
- [ ] **Preview only**: `results_email_preview` and `blogger_preview` —
      confirm the recipient list and the page actions are what you expect.
- [ ] **A `blogger_run` on one batch** (page write): auto-copies are kept
      first; verify one changed page and its copy in the Pages tab.
- [ ] **One real restore test** (page write, the previously unverified step):
      pick a page you just backed up, restore it, confirm `readback: true` in
      the answer and that the live page is unchanged. Recovery: restore the
      `before-restore` copy it made.
- [ ] **Result e-mails** (e-mail to students): only after the preview shows
      the right people; one batch first; check `EMAIL LOG` got its rows and a
      second run sends nothing (`processed: 0`).
- [ ] Then the full runs (QR/intake/dates as staff already do).

## Gate 5 — steady state

- [ ] Old public pages spot-checked for private details before any re-publish
      (privacy review item; no publish without separate approval).
- [ ] `EMAIL LOG` and the page-copy collections watched for growth (caps:
      10 copies/page; log is append-only).

---

## Consolidated: what only you can do

1. Approve Gate 1 (the manifest is the exact change + recovery plan).
2. Say whether the existing suites may be run once (Gate 2) — they were not
   run this session, by instruction.
3. Approve the deployment (Gate 3) and each first Google-touching run
   (Gate 4), one by one or all at once.
4. ~~Decide on the optional Blogger cron (B6)~~ — **decided 2026-12-11: huwag muna.**
5. Nothing else: no staff passwords, no author invitations, no student login,
   no new blog, no new test project, no environment variables.
