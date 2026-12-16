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
   enlarge it. Choose publishing before preview if needed. Confirm Update
   Blogger only after reviewing the named program and batch.

A student is skipped when a matching and safely linked page, passed result,
valid grade, certificate number, membership dates or an accessible Drive poster
is missing, or when identity or the page template cannot be verified. Facebook
consent of NO alone is not a reason to block a Blogger update.
A missing or inaccessible poster is also recorded in **No poster**. A link
saved there does not close the wait; a confirmed update and read-back does.
Manual assertion without page verification cannot close a No poster wait.
Other complete students can proceed. If the No poster tab cannot be written,
the run warns instead of claiming the record was saved. QR generation first
sets and verifies an in-progress REVIEW marker; a failed or interrupted save
must be inspected before retrying. Existing QR references are retained. The
saved target and Drive metadata are not proof that the QR image scans correctly.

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
apply: a safely linked existing student/program page, complete information,
and an accessible poster. Facebook consent of NO alone does not block Blogger. A missing or ambiguous link is skipped,
not replaced with a newly created page. A roster lock covers the two app paths
that append students, but external edits do not participate. This option is not
a substitute for testing live data or a verified production deployment.

### Phase 2 existing students

Paste the results link first. The UI requests scope detection automatically; the API reads row Program/Batch values first, then the native workbook title or selected result tab (or a linked Drive filename). If more than one cohort is present or a value is missing, it is not silently chosen. Staff can enter an exact fallback after a link is present. Scope conflicts are refused. The separate Existing students tab previews the link against registration; ambiguous identities and conflicting results remain held. **Phase 2 is the authority for the saved result email:** use the held row’s registration-email field, preview again, then save or add newly ready results. The original result email is retained; a correction must match a registration record with the same name and program. Identical registration copies across tabs can be explicitly confirmed in Phase 2 when their timestamp, email, name and program agree; differing duplicates stay held. Ready records can be saved independently after server-side re-preview and count confirmation, with read-back. After fixing source or registration, a new preview can add newly ready students; any changes or removal of already-saved records block the addition. Previously saved results are not overwritten. The Phase 3 compatibility check only compares the roster; it does not create a roster or verify a page/poster. The separate link-only Update Blogger path below handles existing pages without Phase 1 rows.

Individual emails can be previewed and explicitly confirmed. A verified durable claim precedes each send, with SENT or UNCERTAIN recorded. Uncertain attempts are blocked from retry until a staff member attests to positive, recipient-specific non-delivery evidence (such as a hard bounce), acknowledges duplicate risk, and explicitly confirms the retry. This is not automated Gmail verification: absence from Sent is not proof and incorrect evidence can cause a duplicate. The prior attempt and evidence stay in history. A staff member can instead attest that they personally saw a sent message, explicitly labelled as staff attestation. Recipient corrections require an identity check and reason, retain the original identity and correction history, and are allowed before an attempt or after a non-delivery attestation; they cannot bypass uncertain-delivery holds. Prior legacy delivery attempts are checked. Shared storage and locking are required for serverless saving and sending.

The editable PASSED and FAILED templates live in Control Center and apply to **every program including CTP**. Linked template sheets and old program-specific templates are not read; program and institute settings still come from their existing configuration. A deployment starts with code defaults until an administrator saves its own templates; the old sheet is not migrated automatically. Review exact wording and program-specific payment and Facebook details before any send.

**Still incomplete / deferred:** independent automated Gmail verification of non-delivery (the current path relies on staff attestation and duplicate risk remains); editing already-saved results; and isolated live tests. Phase 2.5 membership-link email is **Coming soon / deferred**; it is not the existing Phase 3.5 Review & Fix. Legacy delivery logs/statuses may be incomplete, and shared locks cannot fence manual or external edits. Do not deploy or claim live readiness on the strength of mocked tests. Do not use the older import-to-FOR-POSTER option as a substitute for the independent workflow.

### Phase 1 and Phase 2 safety updates

`batch_generate` now requires a saved page ID and actual URL for every caller, including older clients that omit `requirePage`. After writing its QR-review marker it re-reads the row, then reads the authenticated Blogger page and checks ID, student/program title, URL and LIVE/DRAFT status before any QR upload. A mismatch or read failure is held for review; QR files are not automatically deleted. This does not itself validate an existing QR image or prevent a manual external edit after the check.

For Phase 1-linked result emails, the UI supports preview and explicit confirmation for an individual student. Batch send requests must also supply per-student preview fingerprints, including direct API clients; the server re-plans and rejects missing or changed ready messages. Fingerprints detect stale inputs, not authorization. The server re-reads SENDING markers and message inputs before invoking Gmail. Bulk resend is disabled to avoid repeated sends across chunks; uncertain/error attempts stay held. The Phase 1 legacy Review & Fix/correction path remains incomplete.

### Existing Blogger page list (Phase 3, link only)

The separate **Without Phase 1 · Shared link** tab accepts only a shared Google Sheets or Drive workbook link in the **Page ID link** field; there is no file upload. Paste the workbook containing the Page IDs, not an individual Blogger page URL. Its numbered guide opens the shared-link fields, the check, and the preview. The Phase 2 link and detected scope are carried over by default when not overridden; replace the prefilled link if the page list is a different workbook. The list must contain exactly one sheet with all eight headers: `TITLE NAME`, `FULL NAME`, `PAGE STATUS`, `PAGE ID`, `LIVE URL`, `EMAIL`, `PROGRAM`, `RESULT`. Additional columns are ignored; batch is selected on screen. A blank RESULT cell uses the saved Phase 2 result; a nonblank unrecognized or conflicting value is held. A row for the same email in another program does not satisfy the missing-student check. Keep `PAGE ID` as text to avoid spreadsheet numeric rounding; rounded/scientific values are never expanded. An unusable ID can be recovered only from unique exact workbook evidence or the authenticated Blogger title/URL; if those disagree, a unique authenticated title/URL is authoritative, and multiple matches stay held. The workbook must be shared with the connected Google account. Individual Blogger page URLs are values in the list, not a replacement for the list. The read-only check compares the linked list to independently saved results and retrieves candidate pages only through the authenticated Blogger API, checking live status, ID, exact URL, title, name, program and saved certificate. Duplicate or ambiguous identities and mismatches are held. Students not present in the linked list are listed separately.

Use **Check shared page list (read-only)** first. Rows for the selected program are shown by default; **Show other programs** is optional. Press **Next: Phase 3.5 — Review & Fix** to open the ready list; if none are ready it opens Not updated. **Phase 3 does not accept email corrections.** If the linked email is wrong or blank, it automatically uses the email of exactly one saved ready Phase 2 student with the same first/last name and program; the linked email must not already identify another saved/held student, and a held same-name Phase 2 identity blocks the match. Older Blogger titles and page names can omit a middle name or initial; when both sides provide a conflicting middle name/initial, the row stays held. Ambiguous names, duplicate linked emails and held Phase 2 identities stay held; the Page ID identifies the page and does not itself contain an email. Fix a held result/registration or correct its email in Phase 2, then check Phase 3 again. The shared workbook and Phase 2 results are not edited by Phase 3. A previously verified page link is shown as history only when its exact row, source email, Page ID and URL still match; it does not bypass Phase 2.

A poster Drive folder is optional for the read-only page check and required for an update. The preview can match posters and show ambiguous candidates or missing posters; a truncated listing cannot establish a unique match or absence. A page marked `Page verified — poster not checked` is **not ready to update**. The preview uses a small thumbnail but opens a 1600-pixel preview when available and links to the original Drive file; public Blogger updates request at least 1200 pixels and preserve a higher existing width for the same poster. The source file’s actual resolution is not inferred or upscaled. For a ready page, press **Update this page** and confirm that individual student, exact Page ID, URL and saved email, or press **Update all** to confirm all ready rows once. Bulk updates are sequential, each with its own preview fingerprint, durable backup, read-back and history; a failure does not stop the remaining ready rows. After the run, Phase 3.5 shows each not-updated row, its reason and live-page link; failures can be reviewed individually and are not automatically retried. The server preserves the URL and does not create a page, QR or roster or send email. An already-current page can use **Save verified link** without a Blogger PUT. **View history** shows saved links; uncertain outcomes remain REVIEW until **Inspect page** and explicit reconciliation. Live Blogger writes are not performed by this implementation or its mocked tests; staff must explicitly confirm an update in the dashboard.

The Phase 1 individual email preview also shows its workbook status and matching legacy delivery-log entries. Legacy entries have no batch identifier and absence of an entry is not proof of non-delivery. The branch supports a separate staff-attested reconciliation for recipient-specific evidence and an explicit retry for positive non-delivery evidence; it is not automated Gmail verification. Bulk resend stays disabled.

## Application dashboards

Exam Application and Membership Application now have separate, permissioned menu entries and placeholder dashboards. The live application response sheets have not been verified; a blank Exam sheet and a Membership template were not treated as live data. The placeholders show no records or counts and make no external requests. See `docs/application-dashboards.md` for the proposed integration boundaries.
