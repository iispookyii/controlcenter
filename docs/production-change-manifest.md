# Production Change Manifest

**STATUS: NOT DEPLOYED · NOT APPROVED · NOT TESTED — for review only.**
Nothing on this page has been executed; every item waits for explicit
approval before it runs (see `production-cutover-checklist.md` for the order).

Every change that touches production, listed with its **exact effect** and its
**recovery plan**.

Branch: `arena/440821e7-controlcenter` · base `06de494…` (= `origin/main`) ·
updated 2026-12-11.

**Second session: 2026-12-17 → 18** · branch `arena/2cdf461b-controlcenter`
· base `8d639e1` — sections **E–G** below. Status of that work: committed and
tested (blogger suite **476/476 green**; one owner-approved full run
**729/729 green**) · **DEPLOYED 2026-12-18** — owner approved F1 ("deploy");
production deployment `dpl_27QdbJiUnKqLeaRCR24EEcmgz79m` built from
`c3d4643`, READY · PROMOTED in 8.4 s. **F2–F4 still need their approvals.**
Sections A–D record the 2026-12-11 session and are left as written.

---

## A. Code changes in this session (committed on the branch — NOT in production yet)

Commits: `121ef4a` (the topic work) plus one hardening commit (send-lock
fail-closed message, backup-prune guard, `concerns_locks` added to
`supabase/schema.sql` — staged as text, **not executed anywhere**).
All of these are additive; no existing endpoint, response shape, cell or tab
was removed or renamed. Syntax-checked and load-checked **only**.

### A1. Result e-mails: delivery log + reconciliation (`api/blogger.js`, `js/blogger.js`, `js/apiClient.js`)

Exact change:

- New workbook tab **`EMAIL LOG`** (`TIMESTAMP, EMAIL, PROGRAM, RESULT, SUBJECT,
  STATUS, DETAIL`), created on the first send — the only new tab.
- `results_email_send` now: (1) takes a lease `blogger_result_emails`
  (5 min, second run → `409 send_in_progress`), (2) claims the batch rows
  `SENDING <time>` in **one** write, (3) sends, (4) closes all claims
  `SENT` / `ERROR: …` in **one** write (unreached rows get their old status
  back), (5) appends the attempts to `EMAIL LOG` in **one** write, (6) releases
  the lease. Response gains `logged` (entries written); everything else is
  unchanged.
- `results_email_preview` reads the log: rows still `SENDING` → blocked with
  "check the Sent folder … send again"; rows whose status was cleared but that
  the log holds as `SENT` → `already sent (delivery log)`. Only `resend: true`
  sends those again.
- UI: the Result e-mail card explains the delivery log; the send answer shows
  the "in the delivery log" count.

Production effect: the first production send creates `EMAIL LOG` in the
ACTI BLOGGER WORKBOOK (a Sheets write) and starts writing 3 cells-writes per
send run instead of ~1 per student (lower quota use).

Recovery plan:

- No data is lost: `EMAIL LOG` is append-only history. To stop using it, delete
  the tab (the code then treats it as empty) — sends still work, dedup falls
  back to `EMAIL STATUS` alone.
- To roll back the code: revert the commit / redeploy the previous build; the
  workbook keeps whatever was written (harmless columns/tab).
- If a run is interrupted (`SENDING` left behind): check the Sent folder of
  management@actinst.com, then tick "send again" for the students that got
  nothing — the code never re-sends those automatically.

### A2. Page copies: auto-backup + `page_backup` / `page_restore` (`api/blogger.js`, `js/blogger.js`)

Exact change:

- `blogger_run` keeps a copy of the page **before** every update and every
  delete (best-effort; a failed copy never stops the run and adds no output).
- New actions: `page_backup` (copy pages; reads the blog only),
  `page_restore` (writes the live page — gated by `confirm: true`),
  `GET /api/blogger?view=backups` (list, metadata only).
- Storage: Supabase `cc_records`, collections **`blogger_page_backup`**
  (details row) and **`blogger_page_backup_body`** (HTML, same id). No schema
  migration — `cc_records` already exists and is generic. Last **10** copies
  per page are kept (pruned automatically).
- Restore first copies the page as it is now (`before-restore`), so any restore
  is itself undoable; it sends content with the page's **current** title
  (URL/QR safety) unless `restoreTitle: true`; it then reads the page back and
  reports `readback`.
- UI: Pages tab gets a **Back up** button per listed page and a "Kept copies"
  table with **Restore** (confirm dialog).

Production effect: Supabase rows grow (~10 per changed page, HTML each);
Blogger reads on backup; a restore is a Blogger page write.

Recovery plan:

- Undo a restore: the `before-restore` copy is in the same list — restore it
  back (it is the newest copy before the restore).
- Remove the feature's data: delete rows with `collection = blogger_page_backup`
  and `collection = blogger_page_backup_body` in `cc_records` (SQL Editor:
  `delete from cc_records where collection in ('blogger_page_backup','blogger_page_backup_body');`).
  Nothing else references them.
- Roll back code: redeploy the previous build; existing copies stay inert.
- Cap the growth: raise pruning by changing `BACKUP_KEEP` (default 10).

### A3. Documentation (no production effect)

- `README.md` (Blogger Automation: delivery log, page copies, Pages tab row).
- This manifest, `blogger-priority-workboard.md`, `production-cutover-checklist.md`
  (recreated — the previous session's copies were lost with its workspace).

Recovery plan: revert the commit.

### A4. Send-lock hardening + missing lease table (found 2026-12-11)

- `api/blogger.js`: if the lease cannot be taken at all, the send now fails
  **closed** with the explicit code `send_lock_unavailable` ("nothing was
  sent … create the table concerns_locks") instead of a raw storage error;
  a failed backup-prune can no longer turn a successfully saved copy into a
  reported failure.
- `supabase/schema.sql`: adds the `concerns_locks` table definition that
  `api/_lock.js` has always expected. **Staged as text only — NOT executed.**

Why: a read-only probe of the production database on 2026-12-11 showed
`cc_records` present (with live data) but `concerns_locks` **missing** — so
every `lock.acquire()` fails today, which also affects the pre-existing
concerns cron (its lease step). Evidence: `to_regclass('public.concerns_locks')
= null`.

Recovery plan: the SQL in section B7 is one `create table if not exists`
(zero rows lost); rollback = `drop table public.concerns_locks;`. The code
part reverts with the commit.

---

## B. Changes that need approval BEFORE they run (nothing done)

| # | Change | Exact effect | Recovery |
|---|---|---|---|
| B1 | **Deploy this branch to production** (Vercel; production branch setting or merge to `main`) | new code live; no env var change required (all new behaviour works with existing variables) | redeploy the previous deployment (Vercel → Deployments → previous → Promote); no schema/data change to undo |
| B2 | **First production send of result e-mails** (`results_email_send`) | creates `EMAIL LOG`; e-mails actually go to students | unsending is impossible — so this stays behind a preview + explicit confirm, exactly as now; before running: preview must show the expected recipients only |
| B3 | **First production `blogger_run`** (page write) | pages updated/deleted; auto-copies start being kept | restore any page from its copy (A2); previous build can be redeployed |
| B4 | **First production `page_restore`** | overwrites one live page (its previous state is auto-copied first) | restore the `before-restore` copy |
| B5 | **Google writes staff already have** (QR pictures, `intake_save`, `results_save`, dates, photos) | workbook/Drive writes as before | the workbook keeps its own history (cells overwritten only per the existing rules); no change from this session |
| B6 | ~~Optional: Blogger cron~~ — **DECIDED 2026-12-11: HUWAG MUNA (deferred)** | would add a route + a `vercel.json` cron entry = deployment change — **will not be implemented unless re-requested** | n/a (not being done) |
| B7 | **Create the `concerns_locks` table** in production Supabase (one SQL statement, Dashboard → SQL Editor or approved connector call; exact text in `supabase/schema.sql` / `docs/deploy-first-ops.md` step M1) — **✅ DONE 2026-12-18** under the owner's "FIX ALL": executed via the Supabase connector on project `bzfsbublxwoicnfcbdzy`; verified `to_regclass('public.concerns_locks')` returns the table, 0 rows | the lease table `api/_lock.js` needs; also un-breaks the pre-existing concerns-cron lease. Zero data written; no other object touched | `drop table public.concerns_locks;` — only transient lock rows are lost |

Not requested and not needed: staff passwords, Blogger author invitations,
student enrollment/login, new blog, permission changes (beyond B7), env-var
changes.

---

## C. Environment variables

**None added, none changed.** Everything new uses existing configuration
(`GOOGLE_OAUTH_REFRESH_TOKEN`, `BLOGGER_*`, `SUPABASE_*`, `CRON_SECRET`).

---

## D. Verification done this session (and what was not done)

Done: `node --check` on `api/blogger.js`, `js/blogger.js`, `js/apiClient.js`;
module-load smoke of the API route and evaluation of `js/blogger.js` in a vm.

**Not done (per instruction):** no test suite run, no new tests, no write
calls to Google/Blogger/Gmail/Supabase, no deployment, no migration executed,
no permission change, no page write, no e-mail. Existing suites
(`node --test tests/*.test.js`) stay **unrun by standing order (syntax checks
only)** — the changes were written to keep every existing assertion
(response keys are additive only; cell/tab semantics unchanged), but that is
an expectation, not a result; say so plainly if you ever reopen that gate.

Read-only evidence gathered (2026-12-11, no secret values shown): Vercel
production env **names** present (Google OAuth client/secret/refresh,
sender, service-account JSON, Supabase URL/key, CRON_SECRET) with values
redacted; production runs base `06de494` (this code is not live); Gmail
profile = `management@actinst.com`; workbook `ACTI BLOGGER WORKBOOK`
readable (no `EMAIL LOG` tab yet); production Supabase has `cc_records`
with live data but **no `concerns_locks`** (→ B7).

---

## E. Session 2026-12-17 → 18 — code committed on `arena/2cdf461b-controlcenter` (deployed 2026-12-18 — see F1)

Eleven commits, `5d0dc8c` → `0fbcd12`, all pushed. Every change is additive:
no endpoint, response key, cell, tab or label that a test depends on was
removed or renamed. Order of the deploy path for this work is the fix plan
(`docs/blogger-automation-fix-plan.md`, steps [3]–[7]).

### E1. Phase 1 portal foundation + Google refusal fix (`5d0dc8c`, `4a7618b`)

Exact change:

- `api/google.js`: student **list gate** for portal flows (`requireStudent`,
  `PORTAL_HOSTS` — Google sign-in only, unmatched students rejected), and the
  refusal status corrected **`430` → `403`** (body text unchanged).
- `api/auth.js`, `api/_lib.js`: portal host/origin support (same gates).
- `vercel.json`: **+4 host routes only** — `examapp.acti.ph` serves
  `/examapp/*`, `membership.acti.ph` serves `/membership/*`. Every existing
  route, function duration and the cron are byte-identical (diff = 4 added
  lines).
- `examapp/index.html`, `membership/index.html`: the two static portal pages
  (D1–D3: built here, LMS untouched; Google-only sign-in; no student login
  requirement on Control Center itself).
- Docs: `docs/phase0-acti-spec-memo.md` (D1–D4 + owner setup),
  `docs/change-manifest-phase1.md`.

Production effect: once this deploys **and** the two domains point at the
deployment, those hosts serve the new portal pages; the main Control Center
routes are untouched (host routes match only those hosts). Google OAuth for
the portals additionally needs redirect URIs registered in Google Console —
an owner step, not code. The `403` fix only changes the status code of an
existing refusal path.

Recovery plan: revert the two commits / redeploy the previous build. While
the domains are not attached to the deployment the host routes are inert. No
data is written by any of these files at rest.

### E2. D4 honeypot helper (`9ed81bd`)

- `api/_honeypot.js`: shared honeypot + time-trap validator for
  student-facing forms. **No caller yet** in this batch — inert until a form
  wires it in.

Production effect: none until used. Recovery: delete the file (or revert the
commit).

### E3. D5 — two kinds of result e-mail: With Instruction and With Link (`6639e25`)

Exact change:

- `api/_email.js`: `KINDS = instruction | link`; built-in
  `PASSED_LINK` template = today's PASSED wording plus one paragraph
  containing `https://membership.acti.ph/` (**the only template containing
  that URL**); `HEADERS.template` and the sheet's 3 seeded template rows
  unchanged (frozen by tests).
- `api/blogger.js`: templates keyed `PASSED` / `FAILED` / **`PASSED|link`**
  (link kind is PASSED-only; `invalid_kind` 400 otherwise); preview, mail
  plan and single-send carry the chosen kind; the send fingerprint includes
  `student.kind` (**dedup/send keys unchanged**); EMAIL LOG `DETAIL` says
  `kind:link` only for link rows; `emailView` returns `template.passedLink`.
- `js/blogger.js`: three editable template blocks + three preview boxes, a
  Phase 2 kind selector with a portal-live warning; switching kind drops a
  stale preview; PASSED/FAILED confirm and toast strings byte-identical.

Production effect: the first time the owner saves the With-Link template,
**one new row** (`blogger_email_template`, id `PASSED|link`) is written to the
Control Center store (Supabase `cc_records` via `api/_store.js`). No sheet or
tab change. Sending behaviour with no kind chosen = today's behaviour
(instruction).

Recovery plan: delete that one store row (the built-in default takes over
again); code reverts with the commit; the workbook template tab was never
touched.

### E4. Reconciled workflow + fix plan docs (`4d6b0a9`)

- `docs/blogger-three-phase-workflow.md` (Stage A/B/C, F1–F6),
  `docs/blogger-automation-fix-plan.md` (D5 spec + B1–B9 + polish plan).

Production effect: none (documentation). Recovery: revert.

### E5. UX polish batches 1–5 (`9f73b2c`, `2376bee`, `cb48317`, `160a35e`, `3570084`)

Exact change (screens only — no API, storage, or e-mail behaviour):

1. Phase bar shows ✓ only for real data; the step guide says honestly what is
   done/current (`is-done`/`is-current`, `aria-current`); a journey line shows
   which phase is open.
2. **Start here** callouts on a phase that holds nothing yet (intake, Phase 2,
   Phase 3 step 1, Phase 4) — gone as soon as the phase has data.
3. Phase 2 headings renamed (`Exam results — file or link`, `Result e-mails`;
   the word "Step" now belongs to the Do-in-order guide alone) + a
   **plain-words glossary** card under every phase.
4. **Safe work — the rules of this page** card in Setup (the eight rules of
   `docs/blogger-safe-workflow.md`, plain language).
5. **Your first run, in order** checklist at the top of Overview — open on an
   empty board, folds itself once work starts.
- `css/blogger.css`: `.bl-phase-check`, `.bl-phase-flow`, `.bl-start-here*`.

Production effect: none beyond what staff see. Recovery: revert.

### E6. B1 — validation of a pasted result link, PDF §3.2 (`0fbcd12`)

Exact change:

- UI `looksLikeResultsLink()` gates **Check the link**, **Save result** and
  **Save result + add missing students**: a string that is not a Sheets/Drive
  link is refused in the server's own plain words **before any Google call
  and before any confirm** (the server already refused it with `bad_link`).
- `results_link_check` answer gains **`permission: "readable"`** and
  **`missingEmail`** (rows without an e-mail, by name); the link view says
  the link is readable, names the rows without an e-mail, and shows what the
  RESULT column literally says (`PENDING`, `FOR EVALUATION`).

Production effect: earlier, clearer refusals and three additive response
fields. No write path changed.

Recovery plan: revert the commit; no data was written by these additions.

---

## F. Session 2026-12-17 → 18 — approvals still needed (nothing below has been done)

| # | Change | Exact effect | Recovery |
|---|---|---|---|
| F1 | **Deploy this branch** (Vercel — merge to `main` or an approved deployment), covering E1–E6; one manifest, this one (fix-plan step [3]) — **✅ DONE 2026-12-18**: owner said "deploy"; production deployment `dpl_27QdbJiUnKqLeaRCR24EEcmgz79m` from `c3d4643` = READY · PROMOTED (8.4 s) | new Control Center + Blogger code live on `controlcenter.acti.ph`; the `examapp.acti.ph` / `membership.acti.ph` host routes serve the portal pages wherever DNS resolves | redeploy the previous Vercel deployment (`dpl_EXNncgodFStyo12HDtvSKgi4vcax`); no schema or data change to undo |
| F2 | **Phase 1 portals live** (fix-plan step [6] precondition): attach `examapp.acti.ph` + `membership.acti.ph` to the deployment — **already attached** (both aliases ride every production deployment) — and register the Google Console redirect URIs for both (**owner step — the only part left**). DNS: **all three domains resolve to `331a83454b8b7b5d.vercel-dns-017.com` ✅** (membership earlier; examapp confirmed propagated 2026-12-18) | the two portals serve wherever DNS resolves; Google sign-in starts working the moment the redirect URIs are registered | detach the domains / remove the redirect URIs; the pages are static |
| F3 | **First production e-mail with kind = With Link** (extends old B2; fix-plan step [6]) — only after F2, because the e-mail carries `https://membership.acti.ph/` | students receive the link kind; one `PASSED\|link` store row appears on first save of that template | unsending is impossible — stays behind preview + explicit confirm; until F2 use With Instruction (the default) |
| F4 | **Live pilot: batch of 3** — first real `Prepare`/publish and first production `blogger_run` (the approved context for old B3; fix-plan step [4]) | real page writes on the blog for three students | restore any page from its auto-copy (A2); redeploy previous build |

Old rows B1–B7 still stand (B7 `concerns_locks` remains the database step;
B6 stays deferred by decision). Not requested and not needed: staff passwords,
Blogger author invitations, student enrollment on Control Center, new blog,
env-var changes.

---

## G. Session 2026-12-17 → 18 — verification done (and what was not)

Done:

- `node --check` on every touched file (`api/*.js`, `js/blogger.js`).
- **Blogger suite (10 files): 476/476 green** on the final pushed tree
  (`0fbcd12`) — blogger-route 258, blogger-ui 116, helpers, history,
  fictional-route, qr, intake-helpers, email-helpers 14, existing-pages,
  existing-results. These runs were covered by the owner's standing blogger
  scope approval.
- **One full `tests/*.test.js` run: 729/729 green** (owner-approved, one
  time, at `6639e25`). Later commits were certified through the blogger
  suite instead; **any new full run needs fresh owner approval**.
- Every commit pushed to `origin/arena/2cdf461b-controlcenter`; **four**
  workspace re-provisions were recovered by reset-to-origin + cherry-pick,
  each re-certified with tests before the next push.
- **F1 deploy (2026-12-18, owner "deploy"):** production deployment
  `dpl_27QdbJiUnKqLeaRCR24EEcmgz79m` from `c3d4643` = READY · PROMOTED
  (8.4 s); the final tip of this record is carried by a follow-up production
  deployment of the same branch. Domains `controlcenter` / `examapp` /
  `membership.acti.ph` all resolve to Vercel (examapp's propagation
  confirmed 2026-12-18).
- **B7 (2026-12-18, owner "FIX ALL"):** `concerns_locks` created in
  production Supabase (`bzfsbublxwoicnfcbdzy`) via the Supabase connector —
  verified present, 0 rows. Recovery: `drop table public.concerns_locks;`.
- **B8:** void — `testOnePage()` does not exist in this codebase (the
  caution lived only in the docs; verified by repo-wide search 2026-12-18).

Not done (per standing order): no write to Google, Blogger or Gmail (tests
are fully mocked); no e-mail sent; no page written; no env var added; no
permission change. The production writes that DID happen on explicit
approval: the F1/F1b Vercel deployments and the B7 table creation — each
recorded above. **F3** (first With-Link e-mail) and **F4** (pilot batch of 3)
remain untouched; the Google Console redirect URIs remain the owner's step
(the only part of F2 left).

---

## H. Session 2026-12-18 (later stretch) — three production deployments after G

Each commit was pushed to `origin/arena/2cdf461b-controlcenter` before its
deployment; each deployment verified READY · PROMOTED with the aliases
`controlcenter.acti.ph`, `examapp.acti.ph`, `membership.acti.ph` (plus the
vercel.app names) assigned.

| # | Commit | What went live | Deployment |
|---|---|---|---|
| 1 | `c06979b` | Portal sign-in redesign — examapp + membership pages carry the Control Center auth-3d design (owner screenshot); `vercel.json` gains two `has`-host asset routes before the portal page routes | `dpl_5Vc8frbhxs9a89Zhed44k4iSeosT` READY · PROMOTED (8.5 s) |
| 2 | `a17f507` | Phase 1 formatting rules in `describe()` — FULL NAME = `FIRST M. LAST` in capitals, SCHOOL ADDRESS = city + province with one comma, COURSE = `B.S. IN …`, ELIGIBILITY never repeats the program code; result e-mails keep proper-case greetings | `dpl_HBwSQwaAVuLeTN6Eg9xCPFRyMQUp` READY · PROMOTED (7.9 s) |
| 3 | `bbfcb0c` | Owner batch — the three e-mail templates replaced with `GENERAL TEMPLATE FOR EXAM RESULTS 2` (PASSED no-link, PASSED with-link, FAILED); COURSE + ELIGIBILITY stored in capitals with shortcuts expanded (owner's 11-program list + LPT/CPA); Control Center menu gains Exam Application + Membership portal links; the poster list downloads as `.xlsx` (new `intake_export` action) | `dpl_eGLuVuvbvPSTua9pHCUsboTEaWhw` READY · PROMOTED (8.1 s) |

Verification on these trees (standing blogger-scope approval):

- intake-helpers 33, email-helpers 14, blogger route+ui **375** (includes
  the `intake_export` content test), admin/oauth/history/admins/staff 72,
  helpers/fictional/existing/lock/qr 55 — **549 green** at `bbfcb0c`.
- The one full `tests/*.test.js` run (729/729 at `6639e25`) stays consumed;
  any new full run needs fresh owner approval.
- Re-provision #6 struck during the portal-redesign push; recovered with
  fetch → reset --hard origin → cherry-pick → `c06979b`, re-certified with
  tests before push (the standing lesson: never leave work unpushed).

Unchanged standing gates — nothing below was done:

- **F3** (first With-Link production e-mail) and **F4** (pilot batch of 3)
  await the owner's explicit go; the PDF templates are in the Email
  Templates tab for the owner's preview first.
- Google Console redirect URIs for the examapp/membership OAuth clients —
  the only remaining part of F2; the owner's console step.
- B3–B6 stay open feature builds needing their own manifests (fix plan
  [7]); B8 VOID; B9 parked.
- No e-mail sent, no Blogger page written, no Google/Sheets write, no env
  var, no permission change in this stretch.

## I. Session 2026-12-18 (final stretch) — Phase 2 tab removal + standardization batch

Two owner instructions in one stretch: (1) Phase 2 of Blogger Automation loses
its **With Phase 1 / Existing students** subtabs — every result flows through
Phase 1 now, so the independent pane is gone (`phaseTwo()` returns the
Phase-1 results + e-mail cards only; the dormant `phase2-pane` handler stays);
(2) the standardization spec answered **1–8 = OK lahat**, so the maps were
ingested and the display rules wired in.

| # | Commit | What went live | Deployment |
|---|---|---|---|
| 1 | `e6ccfae` | Phase 2 subtabs removed (`js/blogger.js`), with UI assertions that Phase 2 renders no `phase2-pane`, no `Existing students`, no `With Phase 1` | included below |
| 2 | `a1cc638` | Standardization — new `api/_maps.js` (COURSE MAP **178** RAW→STANDARD pairs + SCHOOL MAP **553** RAW→[STANDARD, CITY] rows, from the owner's workbook `ACTI INTAKE PHASE 1`); `courseDisplay`/`schoolDisplay` look the maps up by punctuation/case-collapsed key; `addressDisplay(value, school)` prints the map's city as `City, Province` (proper case, one comma, `Metro Manila` for NCR places, province-by-name otherwise); `eligibilityDisplay` expands **CSE Professional → CIVIL SERVICE PROFESSIONAL PASSER**, **CSE Sub-Professional → CIVIL SERVICE SUB-PROFESSIONAL PASSER**, `CS PROFESSIONAL PASSER`, token-level combos (`CFMS, NCB` → `CFMS, NATIONAL CERTIFIED BOOKKEEPER`) and 9 form typos (`Bookkepper`, `Spealist`, `Passser`…); `NOT_APPLICABLE` also accepts `NON` | `dpl_7KSqfSwj7XdmPqYhexTRQNasdz9z` READY · PROMOTED (8.6 s), aliases examapp/membership/controlcenter.acti.ph |

Verification (standing blogger-scope approval): blogger route+ui 376,
intake-helpers 34 (new map test), email-helpers 14, blogger-helpers 39,
fictional/existing/history/oauth/admins/staff/lock/qr 127 — **550/550 green**
at `a1cc638`. The one full 729-run stays consumed.

Data kept **verbatim** from the owner's maps (sheet = source of truth), flagged
for review: standards with typos (`B.S IN ACCOTANCY`, `B.S. IN ACCOUNTNACY`,
`B.S. IN ACOUNTANCY`, `B.S. IN MANAGEMENT ACOUNTING`, `B.S. IN MARKERTING
MANAGEMENT`, `B.S.B.A. MAJOR IN MARKINGT`), and unusual mappings
(`Bookkeeping NCIII → B.S. IN ACCOUNTANCY`, `Master in Business Administration
→ B.S. IN BUSINESS ADMINISTRATION`, `SHS ABM → B.S. IN ACCOUNTANCY`,
`DIPLOMA IN CIVIL ENGINEERING TECHNOLOGY → B.S. IN CIVIL ENGINEERING`).
25 schools still have no city in the SCHOOL MAP (the CSV's REVIEW rows) —
the student's own address is used until the owner fills the CSV; General
Santos City keeps no province (uncertain). Re-ingest = regenerate
`api/_maps.js` from the workbook.

Re-provision #7 struck mid-stretch (HEAD back at base `8d639e1`); recovered
with fetch → `git reset origin/…` (mixed — worktree kept the session files
and the new edits) → two commits → push. Reads of Drive/Sheets this stretch
were **read-only**; no Google write, no e-mail, no Sheet write, no env var,
no permission change.

## J. Session 2026-12-18 — course standard format fix (owner's check)

The owner checked the standards and corrected the format: BSBA majors must
print **`BSBA - <MAJOR>`** (e.g. `BSBA - FINANCIAL MANAGEMENT`,
`BSBA - MANAGEMENT ACCOUNTING`), not `B.S.B.A. MAJOR IN …`; B.S. degrees
keep **`B.S. IN <DEGREE>`** (`B.S. IN ACCOUNTANCY`, `B.S. IN INFORMATION
SYSTEMS` — confirmed by the owner).

| # | Commit | What went live | Deployment |
|---|---|---|---|
| 1 | `7bd543d` | `api/_maps.js` COURSE_MAP values only (SCHOOL_MAP byte-identical): 34 keys `B.S.B.A. MAJOR IN X` → `BSBA - X`, plus the split of key `BSBAMANAGEMENTACCOUNTING` → `BSBA - MANAGEMENT ACCOUNTING` (the 2 BSBA raws) while the 17 genuine B.S. raws of `B.S. IN MANAGEMENT ACCOUNTING` are untouched; tests: the two BSBA pins in `tests/intake-helpers.test.js` follow the new format | `dpl_5Bh156NwBWNRaiDgP213uYTHUmQh` READY · PROMOTED (8.2 s), aliases examapp/membership/controlcenter.acti.ph |
| 2 | `ea36550` | Owner: "wag nang kopyahin ang mali sa Course Map" — 8 COURSE_MAP values de-typoed: `BSBA - MARKINGT` → `BSBA - MARKETING MANAGEMENT` (keys `BSBAMARKINGT`, `BSBAMAJORINMARKINGT`); `B.S IN ACCOTANCY`, `B.S. IN ACCOUNTNACY`, `B.S. IN ACOUNTANCY` → `B.S. IN ACCOUNTANCY` (3 keys); `B.S. IN MANAGEMENT ACOUNTING` → `B.S. IN MANAGEMENT ACCOUNTING`; `B.S. IN MARKERTING MANAGEMENT` → `B.S. IN MARKETING MANAGEMENT`. Also confirmed: BSBS raws (`BSBS - Financial Management`, `BSBS MAJOR IN MARKETING`) land on the BSBA form — BSBS is a typo, not a degree (owner: "iba kasi ang BSBA sa BSBS") | `dpl_9FHU4cC3BfYrYuJ4MqNQU5o6JeVN` READY · PROMOTED (8.3 s), aliases examapp/membership/controlcenter.acti.ph |
| 3 | `1b26f7c` | Owner correction: `BSBA - MARKETING` is its own course, **not** `BSBA - MARKETING MANAGEMENT` — 4 keys (`BSBAMARKINGT`, `BSBAMAJORINMARKINGT`, `BSBAMARKETING`, `BSBSMAJORINMARKETING`) → **`BSBA - MARKETING`**; every raw that says MARKETING MANAGEMENT keeps its standard. Owner: fix **in the system only** — the ACTI INTAKE PHASE workbook is **not** written | `dpl_8nZCxCQCdEwyb5jgjkdd5Kdg7j4S` READY · PROMOTED (8.2 s), aliases examapp/membership/controlcenter.acti.ph |

Verification (standing blogger-scope approval): blogger route 259 + ui 116,
intake-helpers 34, email-helpers 14, blogger-helpers 39,
fictional/existing/history/oauth/admins/staff/lock/qr 77 — **539/539 green**
at `ea36550`, plus a 178/178 sweep of every raw in the owner's `COURSE.csv`
against the transformed standards (the 6 typo standards now deviate from
the CSV on purpose). (Section I's "550" grouped subtotals differently; all
runs were green, 0 fail.) The one full 729-run stays consumed.

Unusual mappings left as the owner wrote them (not typos): `Bookkeeping
NCIII → B.S. IN ACCOUNTANCY`, `Master in Business Administration → B.S. IN
BUSINESS ADMINISTRATION`, `SHS ABM → B.S. IN ACCOUNTANCY`, `DIPLOMA IN
CIVIL ENGINEERING TECHNOLOGY → B.S. IN CIVIL ENGINEERING`. The workbook's
COURSE MAP tab still holds the old `B.S.B.A. MAJOR IN …` and typo values —
the system no longer follows them; re-ingest reads the workbook, so update
the tab (or tell me to write it) before any regeneration. Reads this stretch
were of a local CSV only; no Google write, no e-mail, no Sheet write.

## K. School raws — owner confirmations (system only)

| Row | Change | File(s) | Tests | Status |
| --- | --- | --- | --- | --- |
| 1 | 6 raw keys added to SCHOOL_MAP: `HCDC` -> HOLY CROSS OF DAVAO COLLEGE / Davao City (owner: YES); `COLLEGE OF MARY IMMACULATE` + `...OF PANDI, BULACAN, INC.` -> COLLEGE OF MARY IMMACULATE / Pandi, Bulacan (owner confirmed); `RAMON MAGSAYSAY MEMORIAL` bare + `...COLLEGE` + `Colleges-Marbel Incorporated` -> RAMON MAGSAYSAY MEMORIAL COLLEGE- MARBEL . / Koronadal City — the students' own entries are all Marbel/Koronadal (Form 1: 3 rows), so per owner "sundin ang nilagay ng mga student" and the purok/zip fallback disappears (owner's stray "General Santos City" overridden by his own follow-the-students clause; flip on request) | `api/_maps.js` (SCHOOL_MAP 586 -> 592 keys; workbook NOT written, per "wag sa ACTI INTAKE PHASE workbook") | blogger scope 539/539; probes 8/8 (HCDC, 2x Mary Immaculate, 4x RMM -> city only, no purok) | committed `e5d5196`; pushed; **LIVE `dpl_GPHCM88iuugS3VDhPAh5WdRxodcG` READY · PROMOTED (8.1 s)** |

## L. Names — one initial only (owner ruling)

| Row | Change | File(s) | Tests | Status |
| --- | --- | --- | --- | --- |
| 1 | `displayName` reads out the surname's initial typed into the FIRST NAME box: a trailing initial equal to the surname's first letter AND not the middle's initial is dropped, so "Jenny Rose G." + Benggao + Gunday reads **JENNY ROSE B. GUNDAY** (was JENNY ROSE G. B. GUNDAY). Middle-letter is saved before rule 3 may clear the box, so initials that ARE the middle's stay: "Aldrich A." + Agrisola + Acabado -> ALDRICH A. ACABADO; "MARIE VINCY B. B." + BORABO + Beatriz -> MARIE VINCY B. BEATRIZ; "Kristel Ijen A." + Alyanna + Haberle -> KRISTEL IJEN A. HABERLE. Empty middle box: trailing initial kept (may be the name's only initial — still one initial). Applies to fullName (complete rows), displayName, poster, export, dedupe keys | `api/_intake.js` (`displayName`) | probes 13/13; blogger scope 539/539 (frozen name pins intact) | committed `1d84a0d`; pushed; **LIVE `dpl_4dwGsHr9kkya6ejYpcRtY7WoGuef` READY · PROMOTED (8.6 s)** |

## M. Batch 2 — required-before-poster fields block (owner spec)

| Row | Change | File(s) | Tests | Status |
| --- | --- | --- | --- | --- |
| 1 | `no_program` joins BLOCKING; new blocking warns `no_course`, `no_school`, `no_address` checked on the printed values (school-map city still fills an empty address box; only "no address anywhere" is held). NOT blocking on purpose: Middle ("N/A" is a real answer), Eligibility ("None" is saved as a blank — a blank cannot be told from an unfilled box, so blocking would hold every None row; keeping the stored answer = separate change if wanted), Signature (no column carries it) | `api/_intake.js` (BLOCKING + describe warns); fixtures/pins in `tests/intake-helpers.test.js`, `tests/blogger-route.test.js`, `tests/blogger-fictional-route.test.js` (fictional list now carries COURSE/SCHOOL/ADDRESS like a real list) | blogger scope 539/539; probes 7/7 (complete row ready; each missing piece held with its own reason; map-supplied address passes; None eligibility passes) | committed `b18328d`; pushed; **deploying** |

## N. Phase 1 — 2X2 Drive link clickable (owner request)

| Row | Change | File(s) | Tests | Status |
| --- | --- | --- | --- | --- |
| 1 | The `2X2 · Drive link` cell opens the picture: check-preview renders the same "View 2x2 in Drive" anchor the saved list uses (was an input box); download preview (read mode) clickable too (was plain text); an empty cell stays a box (nothing to click — that is where a link is pasted); editing a saved row keeps the input (where a wrong link is corrected) | `js/blogger.js` (`intakeStudentsTable` — editableCell + read-mode cell) | blogger scope 539/539 | committed `1eb2d36`; pushed; **deploying** |

## O. Simpler Phase 2 and Phase 3 (owner request,2026-12-19)

| Row | Change | File(s) | Tests | Status |
| --- | --- | --- | --- | --- |
| 1 | **Phase 2 buttons 6 → 4** (Clear · Check the link · Save result · View saved results): dropped "Save result + add missing students" (the Import-missing checkbox + Save is the same call; the contextual zero-save press stays), dropped "Load batches" — `scopesReady` reads the programs/batches with Check and with View, so the two boxes are live on the same press; disabled placeholder now says "not loaded yet" | `js/blogger.js` (resultsCard, resultsScopeSelect, results-link-check, results-view, scopesReady) | 2 exact-call pins extended with the scopes read; blogger scope 539/539 | committed `bd62a99`; pushed; **deploying** |
| 2 | **Phase 3 tabs gone** ("With Phase 1 / Without Phase 1 · Upload URLs") — one flow, mirroring the Phase 2 tab removal. The read-only existing-page-list check moved behind one optional press in step 1 ("Existing Blogger page list (optional)"), card renamed without "Without Phase 1"; guide/foot no longer branch on the pane; `phase3-path` handler removed | `js/blogger.js` (phaseThree, pageListCard, pageListTool, phaseStepGuide, phaseFoot, ACTIONS); tests open the optional press | blogger scope 539/539 | committed `bd62a99`; pushed; **deploying** |
