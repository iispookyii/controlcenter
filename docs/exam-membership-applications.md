# Exam and Membership Applications — agreed prototype scope

**Status:** test prototype only. No production database, student sign-in, Google Drive/Sheets, Gmail, payment processing, or Canva connection is active in this prototype.

## Separation

- Control Center is the staff/admin workspace; this work is separate from the LMS.
- Exam Applications and Membership Applications are separate modules with distinct admin permissions and dashboards.
- `Make Canva Poster` is shown as a future-project menu, not an active Canva integration.
- Each Exam/Membership admin page has an Admin dashboard / Student view switch. The Student view is an admin-side visual preview seeded with the user-provided email; it is not a student authentication flow or a production enrollment.
- The demo sandbox is `preview/exam-membership.html`; one user-provided email is seeded as a fictional preview account/passer only, and the browser does not save uploaded data. Both PDF samples are styled in Poppins using locally bundled font files under `assets/fonts/`.

## How to look at the prototype

- **Fastest, no sign-in:** open `/preview/exam-membership.html` on the deployment (it is a static file, so the Google callback does not matter), or run `python3 preview/server.py` from the repository root and open `http://localhost:8000`. Add `?demo=someone@example.invalid` to seed the Student view with another address; nothing leaves the browser.
- **Inside the dashboard:** sign in, then `#/examapplications`, `#/membershipapplications` and `#/makecanvaposter`. This is the part that needs Google sign-in to work on a Preview host.
- **PDF samples:** the "View sample exam PDF" / "View sample Membership PDF" buttons open the paper; Escape, a click outside, or "Close preview" closes it; "Print / Save as PDF" prints the paper only (the backdrop and buttons are hidden by the print stylesheet).

## What the prototype now covers visually

- `css/applications.css` carries the whole look: page frame, prototype banner, heading, stats, panels, tabs, tables, status pills, alerts, callouts, the student form, the Canva future grid and the PDF paper (watermark, grid, declaration, consent, signature line, footer). No rule is missing for a class the JavaScript uses — `tests/applications.test.js` fails if one is added without styling.
- Poppins is declared with `@font-face` from the four bundled weights (400/500/600/700), so the preview keeps the ACTI typeface with no network, in the dashboard and on the standalone page.
- The roster import converts Excel date serial numbers back to dates, shows the problem under the student name of a row the import could not accept, and the stats, application list, student view and PDF samples all read from the imported roster (the demo rows only stand in when nothing has been imported).
- The workbook is read from the tab that carries the roster headings, so a cover or instructions tab in front does not break the import; `TRUE`/`FALSE` cells and error cells are handled, and a browser that cannot decompress the workbook is told to save the tab as CSV instead.
- The three prototype menus carry a `prototype` tag in the Admin & Permissions matrix, so nobody mistakes them for a finished module while permissions are being set.

## PDF review notes

- Reviewed the user-designated ACTI Exam Application PDF in Drive. Its form covers program and exam date; applicant name and professional title/eligibility; home address, date of birth, gender, civil status, personal email and mobile; university/college and school address; course and year graduated; applicant signature; date accomplished; and a truth-and-correctness declaration. The exam preview now reflects these fields rather than adding a separate duplicate data-entry layer.
- Reviewed the Membership Application PDF found in Drive. It is a completed applicant record, not a blank approved template. Its extractable text includes personal/contact/address and education details already repeated in the Exam application. Do not treat its content as an official blank form, infer membership fees/payment terms from it, or duplicate those fields without confirming the actual intended membership workflow.
- The separate Membership ID Application PDF appears to be a distinct ID-card workflow and does not establish the new Membership application form or fees. A fictional Membership PDF layout sample is now available for visual review; it uses only the personal/education fields seen in the completed sample, with no fee, payment, bank-account, or unsupported official wording.
- No Word file was created. The PDF sample preview is a browser-rendered demo, not a copy of the official form.

## Exam application

- Admin uploads an eligibility roster per program and batch.
- Roster fields supported by the prototype template: email, certification program, first/middle/last name, eligibility/title, home address, date of birth, gender, civil status, school and address, course, graduation year, contact number, shipping address, exam batch and exam date. No 2×2 photo field is included.
- Eligibility, email, program and batch are system-controlled and not student-editable.
- Applicant names are the only editable profile fields in the student preview.
- No 2x2 photo is requested by the exam application. The submitted signature is a separate field.
- Consent to reuse the signature on a Membership ID if the student passes is shown on the PDF preview and recorded only in the eventual application record. Photo-publication consent remains a separate decision.
- Submitted applications become read-only. Admin can reopen only a `Needs correction` application; correction note is shown in the portal and does not send an email in this scope.
- One confirmation email per successful submission is the current email scope. No status, correction, approval or rejection emails are sent by the prototype.
- One PDF per current application submission is shown in the preview. Corrections should retain an auditable revision, while the Sheet should link to the current PDF rather than create confusing duplicate rows/files.

## Membership application

- Membership has its own dashboard and upload/import path.
- Adopted handoff: **Import passers from Blogger Phase 2**. Only official `PASSED` rows are eligible; failed rows are skipped. The prototype starts with the user-provided email preloaded as a fictional Phase 2 passer so the student view is immediately testable; it is not written to production.
- Membership eligibility is locked and not student-editable. Student name corrections may be proposed for staff review; names do not change the verified result.
- Official membership form wording, payment conditions, fees, account display rules and final Membership PDF layout remain unfinalized until the official sample and terms are confirmed.
- Account/title configuration must be program-specific and staff-managed. The prototype does not display or transmit bank details.

## Canva

- Direct Canva editing is not connected. A future workflow should generate a draft from approved application data, show a preview, and require staff approval before export/publication.
- Any Canva API/account access and the distinction between a generated image and an editable Canva design must be confirmed before implementation.
