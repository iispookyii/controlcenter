# Blogger Automation — Complete Fix & Polish Plan

**Date:** 2026-12-17 · **Branch:** `arena/2cdf461b-controlcenter` · **Baseline:** blogger suite **467/467 green**
**Owner instruction (this document):** *"tuloy ang polish … ilatag mo lahat ng plan para maayos na natin"*
+ new Email Templates spec — **2 kinds: With Link / With Instruction**, link = `https://membership.acti.ph/`, all templates editable.

---

## A. Email Templates — 2 kinds (owner spec, 2026-12-17) — TOP PRIORITY

### A.1 Current state (verified in code)

| Piece | Today |
|---|---|
| Template rows | **PASSED** and **FAILED** only (`EMAIL TEMPLATE` tab: `RESULT \| SUBJECT \| BODY`) |
| Storage | `blogger_email_template` keyed by result (`email_template_save` → read-back verified) |
| Editable? | ✅ subject + body editable in Email Templates tab; defaults from `EMAIL CONTETNT FAILED-PASSED.docx` |
| Placeholders | `[Name] [Grade] [Program] [Exam Date] [Result] [Forms Link] [Membership Email] [FB Group]` + institute bank fields |
| Send | Phase 2 preview-and-confirm → `EMAIL LOG` delivery log (dedup: *"already sent"*) |
| Per-program wording | via `EMAIL PROGRAMS` / `EMAIL INSTITUTES` tables (unchanged) |

### A.2 Target design — template = **result × kind**

| Template | Kind | Contains `https://membership.acti.ph/`? | Purpose |
|---|---|---|---|
| **PASSED · With Instruction** | instruction | no | result + password/steps wording (today's mail) |
| **PASSED · With Link** | link | **YES — the only template with the membership link** | passer → go to the membership portal to apply |
| **FAILED · With Instruction** | instruction | no | result wording (today's mail) |
| ~~FAILED · With Link~~ | — | **not planned** (confirm Q1) | a non-passer must not be sent to the membership portal |

**Decisions baked in (from the owner's words):**
- **D5a** — two kinds exist: *With Link* and *With Instruction* (mirrors the source PDF's *"Send with Instruction" / "Send Email with Link"* actions).
- **D5b** — the with-link mail's URL is **`https://membership.acti.ph/`**, and **only one template** carries that link (PASSED · With Link).
- **D5c** — **all templates stay fully editable** (subject + body per cell), same as today.

### A.3 Implementation steps

1. **Storage model** — `blogger_email_template` id becomes `PASSED|instruction`, `PASSED|link`, `FAILED|instruction`. Existing `PASSED`/`FAILED` rows **migrate in place** to `…|instruction` (same wording, no data loss; migration runs on first read — no manual step).
2. **`api/_email.js`** — template headers gain a `KIND` column (`INSTRUCTION` / `LINK`); `RESULTS × KINDS` matrix for defaults; the PASSED·link default body = PASSED wording + the membership line with the URL **written literally in the body** (it is editable text — no hidden constant, satisfies "editable lahat" and the no-hardcoded-details red line stays clean because it is a plain, visible, editable link).
3. **`api/blogger.js`** — `email_template_save` takes `result + kind`; preview/send actions take `kind`; render unchanged (same placeholders).
4. **Send flow (Phase 2 + individual)** — the preview dialog gets the kind choice: **[Send with Instruction] [Send with Link]** (the PDF's two actions). The chosen kind picks the template; the **preview fingerprint includes the kind** (stale-input protection already exists — extend it).
5. **EMAIL LOG** — each row records `kind`; the dedup key becomes **student + batch + result + kind** (a second kind may be sent deliberately; a repeat of the same kind stays blocked by *"already sent"*).
6. **Email Templates tab UI** — a `KIND` column (or two sub-tabs *With Instruction / With Link*); every cell editable; preview button per row; empty state for the not-yet-migrated view.
7. **Tests** — extend the **existing** `email-helpers.test.js` + `blogger-route.test.js` cases (no new test files, per repo rule): matrix defaults, save/read-back per kind, fingerprint rejects a changed kind, dedup per kind, migration of old ids.
8. **Gate ⚠️** — **do not send PASSED · With Link until `membership.acti.ph` is live** (Phase 3 portal deploy; its DNS/Google-URI gates are still open). Until then staff use *With Instruction*. The UI should show this hint on the with-link preview.

### A.4 Effort

~1–2 working turns (model + routes + UI + tests), deploy inside the next manifest batch.

---

## B. Everything else to fix (inventory)

| # | Item | Source | Size | Status |
|---|---|---|---|---|
| B1 | Paste-an-approved-result-link validation (format + recipient + status + permission spot-check) | PDF §3.2 gap | S | **DONE** `0fbcd12` — UI format gate (3 presses), `permission` + `missingEmail` in the answer, RESULT-column words in the view (476/476) |
| B2 | Send-key granularity = student + batch + result + **kind** | PDF §3.2 gap | S | **DONE via D5** — kind is in the fingerprint, dedup/send keys unchanged (`6639e25`) |
| B3 | **Upload URLs → Phase 3**: independent batches without a Phase 1 row actually publish | safe-workflow *"still incomplete"*, tab says *"in progress / mocked only"* | **L** | open — needs live tests |
| B4 | Phase 2.5 Review & Fix: legacy sends + editing already-saved results | safe-workflow | M | open |
| B5 | Gmail non-delivery verification (today: staff attestation only, duplicate risk remains) | safe-workflow | M | open (accept risk or build) |
| B6 | Phase 1 individual/legacy e-mail review path completion | safe-workflow | S–M | open |
| B7 | **Live verification**: first real `Prepare` (batch of **3**), first production e-mail, first production `blogger_run`, first restore | workboard *"what is not true"* | — | gated (Section D) |
| B8 | `testOnePage()` hardcoded page ID — inspect before any production use | source PDF §4.3 | S | **VOID** — the function does not exist in this codebase (docs-only mention; repo-wide search 2026-12-18) |
| B9 | Password rule (Del123) — accepted design; migrate only on owner order | F4 / privacy review | — | **parked (D4 earlier)** |

---

## C. UX polish batches (approved: *"tuloy ang polish!"*)

| Batch | Content | Depends on |
|---|---|---|
| ✅ **#1 (done, `9716103`)** | phase-bar saved marks · honest step progress (Phases 1–2) · journey line | tests green ✓ |
| **#2** | Empty-state **"Start here"** callouts per phase + consistent next-action notices | — |
| **#3** | Terminology pass: *"Step"* used for two things (Phase 2 cards vs guide steps) → unify; glossary of FOR POSTER / REVIEW / lease / No poster | A (template copy) |
| **#4** | **Help panel** in Setup: plain-language safe-workflow rules (what needs preview, what never auto-retries, how to recover a REVIEW row) | — |
| **#5** | **First-run checklist** card for new staff (Overview numbers → what to do first) | #2 |

**Status 2026-12-18: #1–#5 all DONE** — `9f73b2c` · `2376bee` · `cb48317` ·
`160a35e` · `3570084`; blogger suite **476/476** green on tip `0fbcd12`.

Rule for every batch: **edit → `node --test` blogger suite → commit** (467 baseline must stay green; UI tests assert exact structure).

---

## D. Deploy & live-verification path (gates)

```
[1] tests (blogger: ✅ DONE green; other suites need approval — Q4)
[2] build A + B1 + polish #2–#5  → ✅ DONE (476/476 green, tip 0fbcd12)
[3] ONE deploy manifest (production-change-manifest.md convention)
      → ✅ WRITTEN 2026-12-18 (sections E–G) → owner approval → push
      → ✅ DEPLOYED 2026-12-18 (dpl_27QdbJiUnKqLeaRCR24EEcmgz79m = c3d4643,
         READY · PROMOTED; domains examapp/membership/controlcenter.acti.ph
         already attached — Google Console redirect URIs still the owner step)
[4] live pilot: batch of 3 (not 300) — Phase 1 prepare on the real blog
[5] first production e-mail: WITH INSTRUCTION kind only (membership portal not live yet)
[6] membership.acti.ph live (Phase 1 portal gates: Google URIs + DNS) → enable WITH LINK kind
[7] then B3/B4 (bigger integration) with their own manifests
```

**Still parked (Phase 1 portals, not forgotten):** Google redirect URIs · `examapp.acti.ph` DNS refresh · portal deploy.

---

## E. Questions bundled for the owner (answer in one message)

1. **FAILED · With Link** — confirm it is *not* wanted (recommendation: no link for FAILED).
2. **Wording** — I draft PASSED · With Link from the current PASSED wording + one membership line; you review in **preview** before any send? (recommendation: yes)
3. **Both kinds to one student?** — dedup key includes kind, so yes *possible*; default practice = one mail per result (recommendation: send one kind per result unless you deliberately choose otherwise).
4. **Other test suites** — blogger suite is approved & green; run `google-oauth`, `concerns`, `billing`, `admins` suites too? (needed before the deploy manifest anyway; recommendation: yes, one run).
5. Earlier pending: Google redirect URIs + `examapp` DNS ⟳ (owner steps).
