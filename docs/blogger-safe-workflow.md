# Blogger batch workflow and safe first run

These are the rules of the Phase 1–4 dashboard flow in this branch. They are
not a statement that the branch has been deployed or checked against live
Google accounts.

1. **Phase 1:** Save the exact student roster in `FOR POSTER (THIS WEEK)`, confirm
   the batch dates, then prepare draft pages and QR codes if needed. The **Blogger
   Pages** tab also verifies an existing authenticated page and records its exact
   Page ID and URL on that student’s roster row. The Excel page-record template
   and cohort export keep Page ID and batch as text; do not round a 19-digit ID.
2. **Phase 2:** Paste the official results link, choose the exact saved cohort,
   preview PASSED/FAILED and held identities, then save results to that roster.
   Missing students must go back to Phase 1; Phase 2 never imports roster rows.
   The optional held-results review is for identity reconciliation, not another
   workflow. Result email is optional here and requires explicit confirmation.
   **Next: Phase 3** carries the chosen cohort; it does not save or send.
3. **Phase 3:** Choose the same cohort. **Preview** and **Confirm & Update** are
   the only main actions; **Review & Fix** appears for exceptions. The shared
   Page ID workbook is an optional input, not a separate workflow. It can enrich
   only students already saved in Phase 1 with Phase 2 results. Existing page
   updates, missing page + QR creation and verified-current QR-only operations
   follow the same confirmation. FAILED, ambiguous identity and Page ID/URL
   conflicts remain held. No email is sent here.
4. **Phase 4:** Every saved PASSED student in the exact cohort must have
   recorded Phase 3 completion before checking or downloading certificate and
   membership lists. FAILED students do not block the gate. The error names the
   remaining students; a Phase 1 page reference alone is not completion
   evidence. Missing certificate numbers block a download rather than producing
   blank certificates.

### Phase 3: every eligible saved passer

- **Existing page:** an accessible poster is required to change page content.
  The preview verifies the page ID, title, student/program, existing URL and
  fields. An already-current page is not rewritten. If its QR is missing, a
  verified current live page can get only the QR, without a poster or a Blogger
  PUT; the poster on the page must already exist and the page must be current.
- **Missing page:** Phase 3 checks all live and draft Blogger titles and the
  workbook. A unique matching title can be recovered only when authenticated
  student/program identity and the saved certificate (or a recognized pending
  placeholder) agree. When no page is found and the row has no unresolved
  saved URL, duplicate title or prior QR review, a complete eligible passer
  can create a page and QR directly from Phase 3. The page and its actual
  Blogger-returned URL are verified before generating a QR; publishing follows
  the explicit choice made before preview. Preview writes nothing.
- **Missing QR:** Phase 3 checks the complete configured QR batch folder and
  scans matching PNGs for the exact Blogger URL. An existing matching QR is
  preserved and recorded, not overwritten. A missing QR is generated after
  page verification; a failed QR is shown separately as **QR needs review**.
  A previous QR REVIEW/ERROR or a saved target mismatch is not overwritten.
  Ambiguous/incomplete inventory or an uncertain saved QR stays held.
- **Not eligible:** a missing saved PASSED result, valid grade, certificate
  number or membership dates, inaccessible poster for a page-content change
  or creation, or unverifiable identity, page references or template. These
  are named in the preview/Review & Fix; other complete students can proceed.
  A missing or inaccessible poster is recorded in **No poster**; that does not
  prevent QR-only work on a verified current live page. Facebook consent of NO
  alone is not a reason to block Blogger. Failed students remain untouched.
- **Confirm and review:** the Ready pane includes creation and QR-only work;
  the optional pilot can select 2–3 of any ready operations. Confirm & Update
  confirms the selected program/batch and names creation and QR-only counts.
  Normal runs process one operation per request in sequence; an uncertain
  Blogger page error stops the sequence for review rather than retrying it.
  QR-only failures are reported separately and do not prevent the remaining
  ready operations from continuing. Results and history show QR errors and
  verified QR work, and the workbook/Drive/Blogger are not changed by preview.

A link saved in **No poster** does not close the wait; a confirmed page update
and read-back does. Manual assertion without page verification cannot close a
No poster wait. If the No poster tab cannot be written, the run warns instead
of claiming the record was saved. QR generation first sets and verifies an
in-progress REVIEW marker; a failed or interrupted save must be inspected
before retrying. Existing QR references are retained. The saved target and
Drive metadata are not proof that the QR image scans correctly.

The preview is tied to the selected page and inputs. If either changes before
the write, that student is skipped until a fresh preview. An already correct
page is not rewritten. Concurrent runs use a lease; a write whose outcome is
uncertain leaves the row in **REVIEW** and is not automatically retried. In
Review and Fix, select an interrupted row and inspect its authenticated Blogger
page using its URL. The read-only check requires a unique matching student,
program and certificate; it compares current fields without showing the password.
A match does not prove which request changed the page, and inspection does not
clear REVIEW or finish the historical run. For an interrupted Blogger update
only, when all required checks match, staff may explicitly confirm clearing
REVIEW. The app rechecks the page and identity under the shared lock, records
the decision and verifies the roster and page again; QR and the historical run
are not changed. If a check differs, keep REVIEW and investigate. A read-back
error may leave the outcome uncertain: check the workbook and Blogger before
retrying. The main batch page create/update path and both result-email send paths renew their lease immediately before each Blogger or Gmail request. A lost or unverifiable lease stops the operation and leaves markers for review; some earlier requests or Drive sharing may already have occurred. Renewal is not a fencing token, is not wired to every older administrative writer, and cannot prevent a delayed request or external edit from racing.

## Before CBLP Batch 10

- Verify which commit is deployed and validate it through the normal release
  process; local changes are not live just because tests passed. Confirm Google
  permissions, workbook backup, and the shared Supabase lease configuration.
  When Supabase is not configured, the local in-memory lease does **not** protect
  separate server instances. The lease does not fence external or manual edits,
  so avoid editing the same pages outside the app during a run.
- Confirm CBLP / Batch 10 is selected in both results and Blogger. Ensure the
  source link is the intended batch and all Drive posters are approved and
  accessible. Drive sharing may make a poster available to anyone with its link.
- After the scoped pilot changes are deployed, select exactly two or three ready
  rows in Review and Fix, inspect each full Phase 3 preview, and confirm the
  pilot. Compare the preview, the published/draft page, the visible image in a
  separate browser, and the saved status. Resolve skipped or REVIEW rows before
  continuing. A public page alone does not verify its complete authenticated
  contents or prove an interrupted update finished.
- Use this batch workflow for the run. Older administrative tools are separate
  actions and do not all enforce this Phase 3 preview/validation policy. Do not
  delete live pages without a separate confirmation, a verified backup and the
  scoped failed-page review.

## Phase 2 held results and optional email

The optional **Review held results** panel uses the same saved Phase 1 cohort and the Phase 2 results link. Ambiguous identities and conflicting results stay held; a historical snapshot is separate from a fresh preview and does not replace saving results to the roster. A staff-entered email correction must match a registration record for the same name and program; the original email is retained. Identical registration copies across tabs can be explicitly confirmed when timestamp, email, name and program agree. Moodle’s embedded matching middle initial/full middle name and ordinary lost accents may be formatting, but genuine spelling differences and conflicting middle names stay held. The optional panel does not add roster students; save their missing roster entries in Phase 1 first.

Individual result emails can be previewed and explicitly confirmed. A verified durable claim precedes each send, with SENT or UNCERTAIN recorded. Uncertain attempts remain blocked from retry until a staff member attests to positive, recipient-specific non-delivery evidence (such as a hard bounce), acknowledges duplicate risk and explicitly confirms retry. Absence from Sent is not proof and incorrect evidence can cause a duplicate. The prior attempt and evidence remain in history. Recipient corrections require an identity check and reason. Prior legacy delivery attempts are checked. Shared storage and locking are required for serverless saving and sending; bulk resend is disabled.

The editable PASSED and FAILED templates apply to every program, including CTP. Linked template sheets and old program-specific templates are not read; program and institute settings still come from their existing configuration. The deployment starts with code defaults until an administrator saves templates. Review exact wording and program-specific payment/Facebook details before sending. Automated Gmail verification of non-delivery and membership-link email are deferred; do not claim live readiness from mocked tests or external edits that do not participate in shared locks.

## Optional shared Page ID workbook (Phase 3)

Paste a shared Google Sheets or Drive workbook link into **Shared Page ID link (optional)**, not an individual Blogger page URL. The page list must contain exactly one sheet with `TITLE NAME`, `FULL NAME`, `PAGE STATUS`, `PAGE ID`, `LIVE URL`, `EMAIL`, `PROGRAM`, `RESULT`. The selected program, batch and official results link come from Phase 2; they are not entered separately in Phase 3. Only saved Phase 1 students with Phase 2 results can be processed. The linked list cannot add roster students; a linked PASSED label alone never proves a pass. Keep Page ID as text, including the full 19-digit value; rounded/scientific values are never expanded. An unusable ID can be recovered only from unique exact workbook evidence or authenticated Blogger title/URL; multiple matches stay held. Duplicate Page ID/URL references are global; a repeated email in another program is not itself a duplicate.

The main **Preview** checks linked rows against saved and official results and authenticated Blogger pages: ID, exact URL, live status, title, name, program and certificate. Verified passers absent from the linked list can still be checked against Blogger; failed students are never generated or updated. The linked email is never edited here and no email is sent. It can use the canonical roster email only where a single verified identity agrees; if the linked email already identifies another student, the row stays held. Phase 2 owns email corrections. A saved Phase 1 Page ID/URL conflicts with different linked values rather than being silently replaced. A historical verified link is shown as evidence only when exact identity and page references still match.

A poster Drive folder is optional for a read-only check and required for page creation/content changes; a QR-only operation on a verified current live page does not require a poster. A missing/ambiguous poster or incomplete listing stays held. The preview uses a small thumbnail and can open a 1600-pixel preview when available; public Blogger updates request at least 1200 pixels and preserve a higher existing width for the same poster. The source resolution is not inferred or upscaled. A linked page’s recognized `MEMBERSHIP NUMBER` placeholder (`pending`, `FOR UPDATE`, `updating`, `N/A`, `none`, `—`, `-`) or truly blank field can be filled from the verified expected certificate; a missing field, wrapped value or concrete conflict stays held. QR-only is deferred while a linked page still shows a placeholder.

**Confirm & Update** processes ready operations sequentially after a single confirmation. Existing page-content updates need a verified backup; each operation is rechecked and recorded with durable history/read-back. Existing URLs and QR files are preserved; ambiguous QR inventory stays held. Failed operations are shown individually and not automatically retried. **Review & Fix** shows not-updated rows and reasons when there are exceptions; no separate Phase 3.5 is shown. Uncertain page/QR outcomes remain REVIEW until authenticated inspection and explicit reconciliation.

## Phase 1 records and Phase 4 exports

`intake_export` supports a blank Page Records template and an exact cohort export. The workbook includes `Page Records` and `Guide`; batch and Page ID are text; live URL and QR link are hyperlinks. `intake_page_lookup` is authenticated read-only discovery/verification and returns a fingerprint. `intake_page_record` requires confirmation and that fingerprint, writes only roster references and verifies read-back. It does not edit Blogger, Drive or email.

`certificates_check` and `certificates_export` use only exact Phase 1 cohort passers with saved Phase 2 results and require recorded Phase 3 completion for **every** saved PASSED student in that cohort. The error lists incomplete students and directs staff back to Phase 3; FAILED students and other cohorts do not block it. A Phase 1 page reference alone does not qualify. Explicit QR failures, review states and target conflicts do not qualify; a QR-only operation must be verified. The export is `cert_PROGRAM_BATCH.xlsx` or `memb_ID_PROGRAM_BATCH.xlsx`; missing certificate numbers block export rather than leaving blanks. A name discrepancy remains visible and is not silently corrected.

## Application dashboards

Exam Application and Membership Application now have separate, permissioned menu entries and placeholder dashboards. The live application response sheets have not been verified; a blank Exam sheet and a Membership template were not treated as live data. The placeholders show no records or counts and make no external requests. See `docs/application-dashboards.md` for the proposed integration boundaries.
