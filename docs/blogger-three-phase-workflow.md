# ACTI Blogger Automation — Reconciled Three-Phase Workflow

**Date:** 2026-12-17 · **Status:** reconciliation of the owner-supplied PDF
*"ACTI Exam Application — Updated Instructions & System Architecture"* (17 Dec 2026,
prepared from `INTAKE.txt` + `NEW UPDATE BLOGGER.txt` Apps Script files) against what
actually exists in **controlcenter** (code + `blogger-safe-workflow.md` +
`blogger-priority-workboard.md` + `handoff-brief.md`).

**Verdict on the source PDF:** workflow sound, safeguards correct, scope honestly
stated — **but written from the Apps Script files only**; it does not see the
controlcenter implementation. This document applies findings **F1–F6** (review,
2026-12-17).

---

## 0. Naming decision (F2) — kill the phase-number collision

The source PDF's "Phase 2" means *result email*; the controlcenter workboard's
"Phase 2" means *results saving*. New writing uses **Stage A/B/C**:

| This doc | Source PDF | Controlcenter workboard | Meaning |
|---|---|---|---|
| **Stage A — List Processing & Preparation** | Phase 1 | Phase 1 (posters/QR/drafts) + inputs to Phase 2 | Exam list → registration match → poster/exam lists → prepared Blogger data |
| **Stage B — Result Email** | Phase 2 | Phase 2 (results) + §5 *result e-mail* | Approved results → preview → send → EMAIL LOG |
| **Stage C — Page Publishing** | Phase 3 | Phase 3 (Update Blogger) | Prepared list + Drive images + Page IDs → dry runs → publish |
| *(not in PDF)* | — | Phase 4 (Cert & ID lists) | Two downloads from saved results — outside this doc |

---

## 1. Stage A — List Processing & Preparation

**Goal:** one clean, validated dataset that feeds poster output (Stage A), result
email (Stage B), and page publishing (Stage C).

### 1.1 Steps (source PDF §2.1, reconciled)

1. **Upload/import the exam roster** — CSV/XLSX, no dependency — ✅ **exists**:
   controlcenter **New Batch** tab (`api/_intake.js`).
2. **Match ACTI Registration** — normalized **e-mail match first**, first/last-name
   fallback **only when exactly one candidate** — ✅ **exists** in `api/_intake.js`
   (matches the source PDF's rule; confirm the single-candidate guard stays covered
   by tests).
3. **Validate** — duplicates, unmatched, blank e-mails, missing required fields →
   held for review — ✅ **exists** (rejected/held rows are listed, never written
   through; the *Existing students* import refuses ambiguous identities).
4. **Confirm Program · Batch · Exam Date · Week** from schedule data — ✅ exists
   (batch dates are confirmed in Phase 1 and re-checked in every later stage).
5. **Generate poster/exam list outputs** — ✅ **exists** as Phase 1
   (FOR POSTER, titles, QR, draft pages). The PDF's Apps Script functions
   (`diagPoster`, `posterFixAll`, `posterBuildStandalone`, `sheetAWriteAll`,
   `fixAllLists`, `generateAutoDataV2`) are the *original* tools; their
   controlcenter equivalents live under **Setup → Tools** and the New Batch /
   Phase 1 tabs. Run diagnostics first; verify output tabs after each write —
   same rule either way.
6. **Generate the Blogger Membership List (Sheet B)** — ✅ **exists in concept**:
   the prepared dataset = saved Phase 2 results + roster + the
   **Without Phase 1 · Upload URLs** list. Preparing it does **not** publish
   anything (PDF's own warning ✓).
7. **Review Blogger-preparation fields** (name/title, certificate no., grade,
   template fields) — ✅ part of Phase 2 review + Phase 3 preview.
8. **Save outputs; mark unresolved records** — ✅ held/unmatched lists + REVIEW
   markers.

### 1.2 Workbook tabs (source PDF §2.2 → controlcenter)

| PDF tab | Controlcenter equivalent |
|---|---|
| SOURCE | ACTI Registration sheet (live lookup; Registration Sheet import button) |
| PROGRAM | Exam roster input (uploaded batch list) |
| SCHEDULE | Batch dates confirmed in Phase 1 (schedule import under Setup) |
| RESULTS | Phase 2 results source (file or link) |
| FOR POSTER | FOR POSTER (THIS WEEK) roster — the shared internal roster |
| Sheet A / List for Poster | Poster/QR outputs (Phase 1) |
| Sheet B / List for Blogger | Saved results + prepared Blogger dataset (feeds Stage C) |
| COURSE MAP / SCHOOL MAP | Normalization inside `_intake.js` matching |

---

## 2. Stage B — Result Email (F1: NOT greenfield — reuse what exists)

**Source PDF:** *"Phase 2 email sending is a proposed feature"* — true **only for
the Apps Script files**. In controlcenter the result e-mail system is **already
implemented and hardened** (workboard §5, handoff EMAIL LOG). Do **not** rebuild;
extend.

### 2.1 Existing mechanisms (verified in code)

| Capability | Where |
|---|---|
| PASSED/FAILED templates, editable in Control Center, apply to **every program incl. CTP** | `EMAIL PROGRAMS` / `EMAIL INSTITUTES` settings; `api/_email.js` |
| Result e-mail **with member password** (opt-in `EMAIL_APPEND_PASSWORD`, Del123 wording example) | `api/blogger.js` §3292+ |
| **Delivery log = EMAIL LOG** — duplicate protection: *"already sent (delivery log)"* blocks; explicit **"send again"** required | `api/blogger.js` §3250, §3402 |
| Claim → SENT / UNCERTAIN / ERROR states; uncertain attempts held until **staff attests** recipient-specific non-delivery (e.g. hard bounce) or personally saw the send | safe-workflow §*Existing students* |
| **Preview + explicit confirmation** per student; batch sends require **per-student preview fingerprints** (server re-plans, rejects stale inputs) | Phase 1/2 email paths |
| **Lease renewed immediately before each Gmail request**; lost lease stops the run and leaves REVIEW markers | safe-workflow |
| Send log with timestamp, recipient, template, status, error | EMAIL LOG |

### 2.2 Gaps from the source PDF → to add (small, additive)

1. **Two send actions** — *"Send with Instruction"* vs *"Send Email with Link"*:
   confirm whether current templates already cover both shapes; if not, add as a
   template variant choice in the preview dialog (same delivery-log guard).
2. **Paste-an-approved-result-link validation** (URL format + recipient + result
   status + link-permission spot-check) — extend the existing link checks.
3. **Unique send key (student + exam + template/version)** — the delivery log is
   the dedup mechanism; confirm its key granularity includes template/version
   before enabling template edits in production.

### 2.3 Safety rules for Stage B (unchanged, merged)

- Never send without recipient + approved result + valid link (PDF §3.2 ✓).
- One generic rule: **no send without preview-and-confirm**; no bulk resend.
- Authorized sender + approved wording; respect send limits/quota (spec §9).
- Send-log every attempt; retries only through the controlled path above.
- This e-mail **is the official result release** — it is what unlocks membership
  (spec §7.1). Running/unofficial grades never unlock anything.

---

## 3. Stage C — Page Publishing (F3 + F4)

### 3.1 Data contract (F3) — canonical columns = controlcenter

The PDF lists the *Apps Script updater* columns A–H. The **enforced** contract in
controlcenter is the **Without Phase 1 · Upload URLs** header set:

| Controlcenter header (exact, required) | PDF column |
|---|---|
| `TITLE NAME` | A NAME (+B fallback) |
| `FULL NAME` | B NAME + title |
| `PAGE STATUS` | H remarks/status |
| `PAGE ID` | G PAGE ID |
| `LIVE URL` | *(PDF omits — required here)* |
| `EMAIL` | *(PDF omits — required here)* |
| `PROGRAM` | *(PDF omits — required here)* |
| `RESULT` | E GRADE (saved Phase 2 result; blank uses saved) |

Extra columns ignored; `PAGE ID` exported as **text**; one sheet only; blank
RESULT uses the saved Phase 2 result, conflicting values are held. **The
controlcenter header set is canonical** — the PDF table is historical.

### 3.2 Safe publishing sequence (PDF §4.2 ↔ existing safe-workflow) — aligned ✓

1. Confirm workbook, source sheet, Drive folder, target blog (connected account
   stays **management@actinst.com**) — ✓ existing rule.
2. Inspect source headers — ✓ Upload URL validation.
3. Preview Source Sheet Sync (Dry Run) — ✓ preview-before-write; preview is
   **tied to selected page + inputs**; a changed selection invalidates it.
4. Preview Drive Match (Dry Run), blank-only fills — ✓ poster scan shows
   matched/ambiguous/missing; *No poster* waits are never closed manually.
5. Preview Page ID Auto-Match (Dry Run) — ✓ read-only check via authenticated
   Blogger API only; duplicates/ambiguities held.
6. Dry Run Blogger (Column G) — ✓ `batch_generate` requires saved page ID +
   actual URL, re-reads row, verifies the authenticated page before QR upload.
7. **After review and backup** → approved update action — ✓ page backup in
   Supabase (`blogger_page_backup*`) before writes; bulk publish is approval-gated.
8. Verify Column H status + sample live pages — ✓ read-back verification;
   a public page alone is not proof of complete authenticated contents.

**Cautions kept from the PDF:** `runFullAutomation()` order (sync → images →
Page IDs → publish) with previews first; `testOnePage()`'s hardcoded page ID
must be inspected before any production use; **do not delete live pages**
without separate confirmation + verified backup + scoped failed-page review.

### 3.3 Passwords (F4) — owner decision, nothing changes silently

- PDF: *lastname + last 3 of certificate no.* — flagged weak by the PDF itself.
- controlcenter: **Del123 rule** = first 3 letters of last name + last 3 of
  membership number; the number **and the password are printed on the public
  page by design** (privacy review: it only keeps casual visitors out; it is
  **not** a Control Center credential and never was).
- **Decision needed (owner):** keep as accepted design (backward compatible with
  existing member pages) **or** plan a migration to random + forced reset.
  Until then: **no change.** Spec red line: never invent payment/member data.

---

## 4. Stage B/C boundary checks (spec + red lines)

- ✅ No `learn.acti.ph` anywhere in this workflow.
- ✅ Database (Control Center / Supabase) is the source of truth; Sheets are
  inputs/outputs, never the master.
- ✅ No auto "Application Received"-style mail — Stage B sends only **approved
  results** after preview-and-confirm.
- ✅ No page write, e-mail send, or deploy without an approved change + recovery
  plan (manifest gates below).
- ✅ Facebook consent = NO does **not** block a Blogger update (safe-workflow).

---

## 5. Current status (verified 2026-12-17, branch `arena/2cdf461b-controlcenter`)

**✅ Committed & present in code:** New Batch intake + registration match ·
Phase 1 (list/QR/draft pages, `BLOG_RUN`=12 per call) · Phase 2 results +
Existing-students import · result e-mails + editable templates + EMAIL LOG
delivery log · Upload URLs tab (validation + read-only check + poster scan) ·
page backup/restore · QR safety (`batch_generate` page verification) ·
fingerprints + lease renewal · scheduler + workbook sync (workboard items 1–5).

**❌ Still not true (from safe-workflow/workboard — honest list):**
- `Prepare` has **never** run against the real blog (first run = a watched batch
  of **3, not 300**).
- Upload URLs path = **mocked-test coverage only** — "Do not deploy until the
  remaining work and live tests are complete."
- Phase 3 update for independent batches **without a Phase 1 row** incomplete.
- Phase 2.5 Review & Fix for legacy sends + editing already-saved results incomplete.
- Gmail non-delivery verification = **staff attestation only** (duplicate risk remains).
- Live-unverified: first restore, first production e-mail send, first production
  `blogger_run`.

**🚧 Approval gates before any live action** (per `production-change-manifest.md`
+ `production-cutover-checklist.md` + handoff A/B gates):
1. Owner approval to run `node --test tests/*.test.js` (existing suites).
2. Deploy approval for the branch containing this work + manifest A1–A6.
3. Explicit approval per live action: first e-mail send (B1–B6), first page
   write, first restore — each with its recovery plan.

---

## 6. Source-PDF checklist → owner status

| PDF §6 checklist item | Status |
|---|---|
| Exam-list format + input columns | ✅ defined (Upload URLs 8 headers; New Batch input) |
| Registration headers + field mapping | ✅ `_intake.js` (email-first, single-candidate fallback) |
| Matching keys; duplicates/unmatched review | ✅ held-lists design |
| Program/Batch/Exam Date/Week rules | ✅ confirmed per batch in Phase 1 |
| Generate + approve poster list | ⏳ live pilot pending approval |
| Generate + approve Blogger Membership List | ⏳ = saved results + prepared dataset (Stage A step 6) |
| Approve both result templates + send/log module | ⚠️ templates + log exist; **owner wording approval** pending |
| Blogger source sheet, Drive folder, IDs, permissions | ⏳ verify at pilot |
| All previews/dry runs + sample approval | ✅ enforced by design; run at pilot |
| Document backup, rollback, responsibilities | ✅ backup/restore committed; manifest/cutover docs hold the gates |
