# Blogger batch workflow and safe first run

These are the rules of the Phase 1–3 dashboard flow in this branch. They are
not a statement that the branch has been deployed or checked against live
Google accounts.

1. **Phase 1:** Check and save the exam list as FOR POSTER, confirm the batch
   dates, then create draft Blogger pages and their QR codes. The page check
   searches live and draft Blogger titles as well as the workbook. An existing
   or ambiguous title is skipped, not duplicated.
2. **Phase 2:** Paste the results link. In **Existing students**, Program and
   Batch are disabled until a link is entered, then detected automatically from
   unique row values or the workbook/tab name. Missing or ambiguous scope stays
   held for manual review; a clear conflict is refused. Preview passers,
   failures, unmatched and ambiguous entries, then save. Preview and explicitly
   confirm result emails. Do not resend until delivery evidence has been checked.
3. **Phase 3:** Load and select the **same program and batch**, check the
   saved results, scan the poster folder and review the faces. The guide's
   named sections are directly selectable; there are no footer Next controls.
   Preview the Blogger changes and scroll through every row; click an image to
   enlarge it. Choose publishing before preview if needed. Confirm **Update
   Blogger** only after reviewing the named program and batch. It includes all
   ready passers: existing page updates, missing page + QR creation, and
   QR-only work for a verified current page. Failed students are never updated
   or generated. The program scope is mandatory: if an email is also used in
   CIAS, it does not hold the CBLP student when CBLP is selected.

### With Phase 1: every eligible saved passer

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
  the optional pilot can select 2–3 of any ready operations. Update Blogger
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

## Existing students / update-only (not yet deployed)

In Phase 2, check the results link and its program and batch, then opt in to
**Import missing students from this results link** before saving. This adds
missing rows to the shared working roster without preparing Blogger pages or QR
codes; existing rows are not recreated. Import requires a valid, unique email in
the source and a unique registration match without a name conflict. Rejected
identities are listed for review and not written through the result matcher.
The option refuses the mode that marks absent students failed. Results are
matched by email only when importing.

The internal roster is still FOR POSTER, and the normal Phase 3 checks still
apply: complete information, a safely verified page identity and an accessible
poster for page creation or content updates. Facebook consent of NO alone does
not block Blogger. Both the normal With Phase 1 workflow and the independent
shared-link path below can create missing pages and QR codes for eligible
verified passers, including those held or absent from the saved Phase 2 snapshot;
ambiguous page references stay held. The independent path does
not insert roster rows or change result emails. A roster lock covers the two
app paths that append students, but external edits do not participate. This
option is not a substitute for testing live data or a verified production
deployment.

### Phase 2 existing students

Paste the results link first. The UI requests scope detection automatically; the API reads row Program/Batch values first, then the native workbook title or selected result tab (or a linked Drive filename). If more than one cohort is present or a value is missing, it is not silently chosen. Staff can enter an exact fallback after a link is present. Scope conflicts are refused. The separate Existing students tab previews the link against registration; ambiguous identities and conflicting results remain held. The saved snapshot is shown separately from the fresh preview; a saved hold can be stale. Phase 3 treats that snapshot as informational, not as a prerequisite: a verified PASSED student can proceed even if held or absent from the saved batch, while genuine identity/result conflicts still stay held. Moodle’s embedded matching middle initial/full middle name and ordinary lost accents are compared as formatting, but genuine spelling differences (including `Nia` versus `Niña`) and conflicting middle names stay held. **Phase 2 is the authority for the saved result email:** use the held row’s registration-email field, preview again, then save or add newly ready results. The original result email is retained; a correction must match a registration record with the same name and program. Identical registration copies across tabs can be explicitly confirmed in Phase 2 when their timestamp, email, name and program agree; differing duplicates stay held. Ready records can be saved independently after server-side re-preview and count confirmation, with read-back. After fixing source or registration, a new preview can add newly ready students; any changes or removal of already-saved records block the addition. Previously saved results are not overwritten. The Phase 3 compatibility check only compares the roster; it does not create a roster or verify a page/poster. The separate link-only Update Blogger path below handles existing pages without Phase 1 rows.

Individual emails can be previewed and explicitly confirmed. A verified durable claim precedes each send, with SENT or UNCERTAIN recorded. Uncertain attempts are blocked from retry until a staff member attests to positive, recipient-specific non-delivery evidence (such as a hard bounce), acknowledges duplicate risk, and explicitly confirms the retry. This is not automated Gmail verification: absence from Sent is not proof and incorrect evidence can cause a duplicate. The prior attempt and evidence stay in history. A staff member can instead attest that they personally saw a sent message, explicitly labelled as staff attestation. Recipient corrections require an identity check and reason, retain the original identity and correction history, and are allowed before an attempt or after a non-delivery attestation; they cannot bypass uncertain-delivery holds. Prior legacy delivery attempts are checked. Shared storage and locking are required for serverless saving and sending.

The editable PASSED and FAILED templates live in Control Center and apply to **every program including CTP**. Linked template sheets and old program-specific templates are not read; program and institute settings still come from their existing configuration. A deployment starts with code defaults until an administrator saves its own templates; the old sheet is not migrated automatically. Review exact wording and program-specific payment and Facebook details before any send.

**Still incomplete / deferred:** independent automated Gmail verification of non-delivery (the current path relies on staff attestation and duplicate risk remains); editing already-saved results; and isolated live tests. Phase 2.5 membership-link email is **Coming soon / deferred**; it is not the existing Phase 3.5 Review & Fix. Legacy delivery logs/statuses may be incomplete, and shared locks cannot fence manual or external edits. Do not deploy or claim live readiness on the strength of mocked tests. Do not use the older import-to-FOR-POSTER option as a substitute for the independent workflow.

### Phase 1 and Phase 2 safety updates

`batch_generate` now requires a saved page ID and actual URL for every caller, including older clients that omit `requirePage`. After writing its QR-review marker it re-reads the row, then reads the authenticated Blogger page and checks ID, student/program title, URL and LIVE/DRAFT status before any QR upload. A mismatch or read failure is held for review; QR files are not automatically deleted. This does not itself validate an existing QR image or prevent a manual external edit after the check.

For Phase 1-linked result emails, the UI supports preview and explicit confirmation for an individual student. Batch send requests must also supply per-student preview fingerprints, including direct API clients; the server re-plans and rejects missing or changed ready messages. Fingerprints detect stale inputs, not authorization. The server re-reads SENDING markers and message inputs before invoking Gmail. Bulk resend is disabled to avoid repeated sends across chunks; uncertain/error attempts stay held. The Phase 1 legacy Review & Fix/correction path remains incomplete.

### Existing Blogger page list and missing page / QR generation (Phase 3)

The separate **Without Phase 1 · Shared link** tab accepts only a shared Google Sheets or Drive workbook link in the **Page ID link** field; there is no file upload. Paste the workbook containing the Page IDs, not an individual Blogger page URL. Its numbered guide opens the shared-link fields, the check, and the preview. The Phase 2 link and detected scope are carried over by default when not overridden; replace the prefilled Page ID link if the page list is a different workbook. The separate **Official results link** is optional when a saved Phase 2 source or one exact `RESULT LINKS` record is available. It must contain result rows with `GRADE` or `CERT. NO.`; a Page ID list `RESULT` label alone never proves a pass. The list must contain exactly one sheet with all eight headers: `TITLE NAME`, `FULL NAME`, `PAGE STATUS`, `PAGE ID`, `LIVE URL`, `EMAIL`, `PROGRAM`, `RESULT`. Additional columns are ignored; batch is selected on screen. A blank linked RESULT uses verified saved or official results; a nonblank unrecognized or conflicting value is held. Repeating an email in another program (for example CIAS and CBLP) is not a duplicate-email hold; exact Page ID/URL duplicates are still global. Keep `PAGE ID` as text to avoid spreadsheet numeric rounding; rounded/scientific values are never expanded. An unusable ID can be recovered only from unique exact workbook evidence or the authenticated Blogger title/URL; if those disagree, a unique authenticated title/URL is authoritative, and multiple matches stay held. The workbook must be shared with the connected Google account. Individual Blogger page URLs are values in the list, not a replacement for the list. The read-only check compares the linked list to saved and official results and retrieves candidate pages only through the authenticated Blogger API, checking live status, ID, exact URL, title, name, program and certificate. Duplicate or ambiguous identities and mismatches are held. Verified passers absent from the list are also checked; failed students are never generated or updated.

Use **Check shared page list (read-only)** first. Rows for the selected program are shown by default; **Show other programs** is optional. Press **Next: Phase 3.5 — Review & Fix** to open the ready list; if none are ready it opens Not updated. **Phase 3 does not accept email corrections or send email.** If the linked email is wrong or blank, it automatically uses the email of exactly one verified saved or official result with the same first/last name and program; the linked email must not already identify another student. Phase 2 held/absent status is informational, not a blocker: official result evidence can verify a PASSED student independently, but FAILED, unrecognized/conflicting results, ambiguous identities, and conflicting Page ID/URL stay held. Older Blogger titles and page names can omit a middle name or initial; when both sides provide a conflicting middle name/initial, the row stays held. The Page ID identifies the page and does not itself contain an email. Phase 2 remains the owner of saved result-email corrections; Phase 3 does not edit the shared workbook or Phase 2 results. A previously verified page link is shown as history only when its exact row, source email, Page ID and URL still match; it does not bypass identity or official-result checks.

A poster Drive folder is optional for the read-only page check and required for page creation or a page-content update; a QR-only operation on a verified live page does not require a poster. The preview can match posters and show ambiguous candidates or missing posters; a truncated listing cannot establish a unique match or absence. A page marked `Page verified — poster not checked` is **not ready to update**, but its missing QR can still be generated separately. The preview uses a small thumbnail but opens a 1600-pixel preview when available and links to the original Drive file; public Blogger updates request at least 1200 pixels and preserve a higher existing width for the same poster. The source file’s actual resolution is not inferred or upscaled. For a ready linked page press **Update this page** and confirm that individual student, exact Page ID, URL and saved email. For an absent or unlinked verified passer (including one held or absent from the saved Phase 2 snapshot), Phase 3 checks the complete authenticated Blogger title listing and exact workbook/history references before offering **Create page + QR**, **Update discovered page**, **Save verified page link**, or **Generate QR**. A missing QR is checked against the complete configured Drive folder and scanned when a matching image exists; existing files are preserved and ambiguous evidence stays held. Press **Update all** to confirm all ready operations once; creation counts are named in the confirmation. Operations are sequential, each with its own preview fingerprint, durable history and read-back; existing page-content updates require a verified backup, and a failure does not stop remaining ready operations. After the run, Phase 3.5 shows each not-updated row, its reason and live-page link; failures can be reviewed individually and are not automatically retried. Existing URLs are preserved; no roster or email is changed or sent. An already-current linked page can use **Save verified link** without a Blogger PUT. **View history** shows saved links; uncertain page/QR outcomes remain REVIEW until **Inspect page** and explicit reconciliation. Live writes are not performed by this implementation or its mocked tests; staff must explicitly confirm in the dashboard.

The Phase 1 individual email preview also shows its workbook status and matching legacy delivery-log entries. Legacy entries have no batch identifier and absence of an entry is not proof of non-delivery. The branch supports a separate staff-attested reconciliation for recipient-specific evidence and an explicit retry for positive non-delivery evidence; it is not automated Gmail verification. Bulk resend stays disabled.

## Application dashboards

Exam Application and Membership Application now have separate, permissioned menu entries and placeholder dashboards. The live application response sheets have not been verified; a blank Exam sheet and a Membership template were not treated as live data. The placeholders show no records or counts and make no external requests. See `docs/application-dashboards.md` for the proposed integration boundaries.
