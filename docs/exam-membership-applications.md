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
- Both staff lists have a search box and a status filter above the table: the search reads name, e-mail, program, batch, eligibility, certificate number, exam date and status, and it is case-insensitive and trimmed. Each module keeps its own filter, so an Exam search never hides a Membership passer. The bar shows how many rows are shown out of the total and offers **Clear** once a filter is set. There is no bulk action yet — see the table below.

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
- Consent covers the **signature only**: it may be used on a Membership ID if the student passes. The 2×2 photo is not part of that sentence and is never published; the record keeps the sentence word for word, with the time and the e-mail.
- Submitted applications become read-only. Admin can reopen only a `Needs correction` application; correction note is shown in the portal and does not send an email in this scope.
- One confirmation email per successful submission is the current email scope. No status, correction, approval or rejection emails are sent by the prototype.
- One PDF per current application submission is shown in the preview. Corrections should retain an auditable revision, while the Sheet should link to the current PDF rather than create confusing duplicate rows/files.

## Membership application

- Membership has its own dashboard and upload/import path.
- Adopted handoff: **Import passers from Blogger Phase 2**. Only official `PASSED` rows are eligible; failed rows are skipped. The prototype starts with the user-provided email preloaded as a fictional Phase 2 passer so the student view is immediately testable; it is not written to production.
- Membership eligibility is locked and not student-editable. Student name corrections may be proposed for staff review; names do not change the verified result.
- Official membership form wording, payment conditions, fees, account display rules and final Membership PDF layout remain unfinalized until the official sample and terms are confirmed.
- Account/title configuration must be program-specific and staff-managed. The membership form now *shows* the account of the institute that awards the program's designation (see below); it never collects, charges or verifies a payment, and no bank detail leaves the office's own pages.
- The form opens with **Where to pay the ₱350** — pay to / bank / account number — read from that institute's row in the same `EMAIL INSTITUTES` table the result letters use, so the member is never sent to a generic ACTI account. The ₱350 covers the certificate, the membership ID and the courier. A program whose institute has no account row shows no block instead of an invented one.

## Name correction (membership)

- The Student view has a **Name correction** form: first, middle and last name plus a short reason. The verified result, program, batch and certificate number stay locked and are shown beside the proposal.
- One request at a time. A request that repeats the name already on file is refused before it reaches staff.
- The staff side is the **Membership queue → Name corrections** table: proposed name, verified result, state, **Approve** / **Reject**. Approving applies the proposed names to the membership record only; the Phase 2 result never changes.
- Prototype behaviour without the API: the request lives in the browser for the length of the visit, and no e-mail is sent (`proposeCorrection()` / `decideCorrection()`).
- With the records API on (`EXAM_MEMBERSHIP_API=on`), the same request is written to the saved record (`PATCH { nameCorrection }`) when a membership record for that address exists, and the staff decision in the saved-records table uses `PATCH { decideCorrection: "approve" | "reject" }`. The saved row then shows **PENDING** with Approve / Reject, and **APPROVED** / **REJECTED** afterwards. The verified result, program, batch and certificate number never change.

## Records API (skeleton, switched off)

`api/applications.js` is the shape the prototype will use once a student sign-in exists:

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/applications?type=exam\|membership&limit=` | the records of one type, newest first. `limit` defaults to 200 and never exceeds 500; the answer carries `count` (returned) and `total` (all of that type) |
| `GET` | `/api/applications/:id` | one record, with its history |
| `POST` | `/api/applications` | saves one application (type, e-mail, program, batch, names, optional profile fields) |
| `PATCH` | `/api/applications/:id` | one change, with the note and the history kept: `{ status }` (one allowed step), `{ nameCorrection: {firstName, middleName, lastName, reason} }` (ask), `{ decideCorrection: "approve"\|"reject" }` (staff decision), or — from a **student session** — `{ submission: { consent: true, details: {…} } }`. A student may fill in the ten profile and education fields and nothing else; names go through the correction flow, and e-mail, program, batch, eligibility, result and exam date stay with the office. The exact consent sentence is stored with the moment it was given |
| `POST` | `/api/applications/:id/pdf` | stores the PDF of that record in `APPLICATIONS_DRIVE_FOLDER_ID`; `{ pdf: "<base64>", filename }`. `503` when no folder is configured, `400` when it is not a PDF or is over 1 MB |
| `GET` | `/api/applications/:id/pdf` | the stored link and the files kept before it |
| `POST` | `/api/applications/session` | student sign-in: `{ email, code }` → a token that ends after 8 hours. `401` on a wrong code, `429` after 8 wrong tries, `503` while `STUDENT_SESSION_SECRET` is unset |
| `GET` | `/api/applications/me` | the student's own records, read with `Authorization: Bearer <token>` |

- **Switched off by default.** Without `EXAM_MEMBERSHIP_API=on` the route answers `501` and stores nothing, so deploying this branch cannot start collecting student data by accident.
- Permission follows the module: `examapplications` for exam records, `membershipapplications` for membership records. Staff accounts are refused; an Exam-only admin cannot open the Membership records.
- What the browser may not choose: `status` (the workflow sets it), and any field that is not on the list. A second application for the same student, program and batch is refused with `409`.
- Statuses move only along the agreed path: `submitted → needs_correction | approved | rejected`, `needs_correction → reopened`, `reopened → submitted`. `approved` and `rejected` are final.
- Approving a membership with a pending name correction can apply the proposed names (`approveNames: true`); the result stays `PASSED`.
- A correction is refused when the name is the one already on file (`400`), when one is already waiting (`409`), or when the application is `approved`/`rejected` (`400`). Each ask and each decision is written to the record's history with the staff address.
- Still not implemented: the confirmation e-mail (deliberately deferred; the student portal replaces it), file storage until `APPLICATIONS_DRIVE_FOLDER_ID` is set, fees/payment fields, the 2×2 photo, and anything Canva. Data is stored as the `applications` collection, which needs no schema change (`cc_records`).

**How the screens use it.** `js/apiClient.js` has `applications(type)`, `application(id)`, `createApplication(payload)` and `setApplicationStatus(id, status, options)`. When the dashboard opens Exam Applications or Membership Applications, `js/app.js` draws the page first and then reads both types once (`refreshSaved()`). The panel at the bottom of the admin view always says which copy you are looking at:

| Panel says | Meaning |
| --- | --- |
| “the records API is switched off…” | no session on this page (the standalone preview) or the route answered `501` because `EXAM_MEMBERSHIP_API` is unset |
| “No exam record saved yet” | the API is on and reachable, but nothing has been written to it |
| “Saved exam records” with a `N SAVED` pill | the table is the server copy, not the demo rows |
| “Saved records could not be read: …” | any other failure, with the message the server gave |

**What the staff can do from the screens (no student session needed):**

- **Save record** on a roster or passer row: `POST /api/applications` with that row's fields. The button only appears when the panel says the API is reachable; otherwise the cell says “API off”.
- **Move** a saved record along its own path — `Needs correction`, `Approve`, `Reject`, `Reopen`, `Mark resubmitted` — with an optional note per row typed beside it. The server's answer is shown under the table, including “already exists” (409) and “cannot become …” (400).
- **History** opens the saved record as a sheet: the ACTI seal, the applicant, the educational background and the examination (or the membership block), then every change with its note, time and staff address. The sheet is where the decision is made — **Approve**, **Reject** and **Request corrections** sit at the bottom and call the same `PATCH` the list calls, so the record moves without going back to the table. A rejection asks for the note first, and a record that is already `approved` or `rejected` says it is final instead of offering the buttons. The screen keeps the browser's own "Choose file" wording out of the way: the document fields on `/student` draw an **Upload** button.

What the screens still do not do: create a record as a student, attach a PDF, or send any e-mail. The demo rows, the CSV/XLSX import and the PDF samples never leave the browser.

## What is still open (as of this branch)

| Missing | Exam | Membership | Needs |
| --- | --- | --- | --- |
| The student submits the application themselves | **done** — `/student` shows the ten fields, the consent tick and the submit button; they call `PATCH … { submission: { consent, details } }` | same | nothing — the field list is settled |
| Signature is captured | **done** — the student sends it from `/student` as PDF/JPG/PNG up to 1 MB; it lands in the **SIGNATURES** Drive subfolder and only the file record is kept on the application. It is the only document the consent covers | n/a | nothing — a picture or a scan both work |
| 2×2 photo | **done** — same upload, into the **2X2 PHOTOS** subfolder | n/a | nothing |
| Consent / declaration is recorded | **done and approved** — the sentence is *“I agree that the signature I submit may be used on my Membership ID if I pass the exam.”* It covers the signature only (no photo-publication clause), is stored verbatim with `consent.at` and `consent.by`, and a submission without the tick is refused | same wording | nothing |
| Fees, OR number, payment proof | n/a | the student may send a **proof of payment** into the **PROOF OF PAYMENT** subfolder; the ₱350 is stated as covering the certificate/ID and the courier. No amount is calculated or collected | whether the office confirms each payment |
| Official Membership form wording and final field list | n/a | still the sample wording | your copy of the official form |
| Invite is sent | n/a | `invite_ready` is only a status — no e-mail, no link | the deferred e-mail decision, or a printable slip |
| Profile reuse from the Exam record | n/a | **done** — “Reuse exam profile” on a membership record copies the ten student fields (`PATCH … { reuseProfile: true }`); an empty field is filled, a filled one is left alone and reported back | nothing — approved |
| Certificate number | n/a | **read from the Phase 2 results batch** when one covers that program and batch; the body value is used only when no batch exists, and `resultSource` says which | the real certificate format, if it is not `CFMA-2026-0007` |
| Result comes from Phase 2 | roster import only | **done** — a membership record is created only when the saved `blogger_existing_results` batch has that student as `PASSED`; anything else is refused with 409, and a missing batch is recorded as `unverified`; the staff list carries a **result unverified** chip on such a record (the printed sheet says it too) | nothing — approved |
| Bulk actions on the lists | search and status filter exist, and **Save all** saves a whole imported batch; no multi-select, no bulk approve or export | same | whether bulk approve is needed |
| The membership form opens only on a released result | n/a | **done** — the form appears and the submission is accepted only when the record's result came from a saved Phase 2 batch (`resultSource.source === "phase2"`). A record the office never confirmed with a batch stays closed, and the page says so; a passing running grade alone opens nothing | nothing — approved |
| The receipt is stored before the application is filed | n/a | **done** — the page sends the proof of payment first (one document per request, into the **PROOF OF PAYMENT** folder); it then files the application, and the API refuses a submission with no `payment` file on the record, so a Drive failure stops the application instead of losing the receipt | whether the office confirms the payment itself (still a staff decision) |
| Student sign-in | **Google sign-in is the default** (`/api/google/student`, identity scopes only, same registered callback); the claim code stays as the fallback. No application, no sign-in | same | nothing |

## The exam list decides the program and batch

The list the office uploads on the Exam page is the source of truth for what a
student sat. A membership record is made for the program and batch on that
student's **saved exam application**, and the record keeps the exam application
it came from in `batchSource`:

```
batchSource: { source: "exam-list", applicationId: "app_…", program: "CFMA", batch: "CFMA BATCH 42" }
```

- The **program and batch on the exam application win**: they are copied onto the
  membership record, so the two can never drift apart.
- A membership request naming **another program or batch** is refused with
  **409** — *This program and batch are not on the student's exam application* —
  and the answer carries what the list holds (`CFMA · CFMA BATCH 42`). Nothing is
  quietly rewritten: a wrong batch is a wrong certificate.
- A student with **no exam application** is not silently treated as listed. The
  record is still created on the Phase 2 result, and says so:
  `batchSource: { source: "phase2", note: "No exam application for this student…" }`.
- The passer table on the Membership page says which of these applies before
  anything is saved: **batch on the exam list**, **exam list says …** (with the
  batch it holds) or **not on the exam list · batch from Phase 2**. A saved
  record carries the same word as a chip beside its status.

A PASSED result still comes from Blogger Phase 2, as before; the exam list only
decides which program and batch the membership is for.

## The staff tabs

The Membership page is one page with five tabs, in this order:

| Tab | What it holds |
| --- | --- |
| **Applications** | the queue: the postage block, the tracking e-mail editor, the saved records and the name corrections. The page stands on this tab. |
| **Not Yet Applied (Passed)** | the Phase 2 passers who have not made a membership record yet, and the import that brings them in. |
| **Admins** | the people who may open the Control Center, read from `/api/admins`. |
| **Activity log** | every status move, correction and courier detail the saved records carry, newest first. |
| **PDF sample** | the fictional Membership PDF layout. |

**Admins is read-only on purpose.** The list is the same one Admin Controls
keeps — one row per e-mail, blocked admins marked **BLOCKED**, and the menus each
admin may open. Adding, blocking and changing menus stay in Admin Controls, and
the tab carries a **Open Admin Controls** button instead of a second copy of that
form. A page without a staff session, or with the records API switched off, says
**No staff list** instead of showing the demo rows as if they were people; a
server that refuses (`Only an admin may read the admin list`) is quoted as it
answered.

**Activity log is built from the records, not kept twice.** Each saved record
already carries its history (who moved it, from which state, to which, the note
and who typed it); the tab merges the exam and membership records, sorts newest
first and shows up to 200 lines, saying how many more are on the records
themselves. Nothing is written by opening the tab, and with no records it says
**No move recorded yet** rather than drawing an empty table.

The exam page keeps its two tabs (Exam roster, Applications & PDF); this change
is the Membership page only.

## The awarding institute

Every record names the institute that awards its program's designation, and the
page draws that institute's seal beside the program. The table is not written
twice: `api/_awarding.js` reads `DEFAULT_PROGRAMS` / `DEFAULT_INSTITUTES` from
`api/_email.js` — the same rows the result e-mail uses — so the seal on screen
and the institute in the letter cannot disagree. The seals are the office's own
files in `assets/institutes/`: `ncbi.png`, `iat.png`, `acias.png`, `caip.png`,
`ibptp.png`. A program with no institute in that table gets no seal, and nothing
is invented.

| Program | Institute |
| --- | --- |
| NCB, CJB | NCBI — National Certified Bookkeepers Institute, Inc. |
| CFMA, CFRS, CPS, CFAS | IAT — Institute of Accounting Technologists, Inc. |
| CTP, CBLP | IBPTP — Institute of Business Paralegals & Tax Professionals, Inc. |
| CSA, CIAS | ACIAS — Association of Certified Internal Audit Specialists, Inc. |
| CAS | CAIP — Cost Accounting Institute of the Philippines, Inc. |

The Membership page opens with the ACTI seal and a quiet strip of those five
seals, and above the saved table a row of counters — invite ready, submitted,
needs correction, approved, rejected, all saved — read from the records the list
already carries, so nothing is counted twice or guessed. The Exam page wears the
same hero. A program whose institute is not in the table simply has no seal.

## The membership number

The institute that awards the designation issues the card, and its number is
recorded by the office, never generated here. Open an approved or shipped saved
membership record: the postage block carries **Membership no.** beside the
courier and the tracking number, and **Save courier details** writes it
(`PATCH /api/applications/:id { membershipNumber }`).

- Only a membership has one: an exam application is refused with **400**
  (*Only a membership card*).
- Only after approval, or once it is on its way: before that the API answers
  **409** (*no card yet*), because the card does not exist while the form is
  still with the student.
- The number is kept on the record, repeated in its history as
  *membership no. recorded: …*, printed as **Membership no.** on the record
  sheet and in the tracking e-mail, offered as `{{membershipNumber}}` in the
  template, and shown to the student on their own card.
- The office may write it before or after the courier block; each save only
  sends the field that changed.

## The student portal (`/student`)

A student opens **`/student`** (Vercel rewrites it to `student.html`) and sees one screen, not the staff dashboard:

- **Sign in with Google** — the account whose address is on the application. A student whose address is on no record is turned away with the sentence that says to ask the office first. The claim code from the office stays underneath as the fallback (a student without a Google account, or a deployment without the OAuth client). The token lives in `sessionStorage`, so closing the tab ends it.
- **Their application**: program and batch, the status in words, the verified result or exam date marked `LOCKED`, the certificate number for Membership, and **Download my application (PDF)** — the same writer and the same layout the staff side uses.
- **Name correction**: a form while it is still allowed, "waiting for the office" while a request is pending, and a plain "this application is closed" once approved or rejected. The server enforces all three; the page only reflects them.
- **Your details**: the ten fields the student owns (`homeAddress, dateOfBirth, gender, civilStatus, school, schoolAddress, course, yearGraduated, contact, shippingAddress`), filled in from what the office already has, then the **documents** — a signature and a 2×2 photo for an exam, the proof of payment for a membership — and finally the **consent box with the exact sentence that is stored**. One button sends it; the status becomes `submitted` because the student acted, and the office still decides. The page draws the sentence and the field list from the API answer (`consentText`, `studentFields`), so the words on screen and the words on the record can never drift apart.
- **What happened so far**: the last five history entries, newest first.

Open it with **`?sample=1`** to review the layout without the records API: the same page renders two fictional records behind a “Sample data” banner, with the forms and the download turned off.

Three things it deliberately does not do: it never shows another student's record (the API answers `404`), it has no control that could move a status or a result (`403`), and it says at the bottom that it is a prototype, not production enrollment. It is one static page, so it adds **no Serverless Function** — the project is at the Hobby limit of 12.

The file that renders it is `js/studentDashboard.js`; every part is a function that returns a string (`page`, `recordCard`, `detailsForm`, `documentState`, `correctionForm`, `historyList`), which is how `tests/student-dashboard.test.js` reads the screen without a browser. `DETAIL_FIELDS` is checked against the server's `STUDENT_EDITABLE` in that test, so a field cannot be added to one side only.

## Student sign-in

### With Google (the default)

`GET /api/google/student?next=/student.html` sends the student to Google with `scope=openid email profile` and `prompt=select_account` — the identity scopes only, never the Drive/Gmail ones — and the callback is the **same registered URI** the staff sign-in uses, so the Google Cloud client needs no second redirect URI. The signed `state` carries `purpose: "student"` and a nonce that must come back as the `cc_oauth_state` cookie, so a sign-in that was not started in that browser is refused.

On the way back the server asks the office's records, not the student:

| Google says | Records say | What happens |
| --- | --- | --- |
| verified address | that address has an exam or membership application | a student session is issued and handed back in `/student.html#token=…` (the fragment never reaches a server log or another page) |
| verified address | no application at all | `/student.html?auth_error=no_record` — "ask the office to save your application first" |
| address not confirmed by Google | anything | `?auth_error=unverified` |
| the student cancelled | anything | `?auth_error=denied` |

Every one of those reasons is a sentence the page shows (`AUTH_ERRORS` in `js/studentDashboard.js`), and the tests pin that each has one. A token from Google and a token from a claim code are the **same token** — the same routes, the same limits, the same `403`/`404` answers.

It needs `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `CRON_SECRET` (the state signature) and `STUDENT_SESSION_SECRET`; without them `/api/google/student` answers a page that says so, and the code form still works. `GET /api/applications/session` tells the page which buttons to draw (`googleSignIn`, `claimCode`).

### With a claim code (the fallback)

1. When staff save a record, the server makes a **claim code** (`ABCD-EFGH`, no letters or digits that are easy to misread) and shows it **once**, in the answer that created the record. The record keeps only a salted hash, and no response ever contains it again.
2. The student opens the Student view, types the e-mail on the application and the code, and gets a signed token that ends after 8 hours. The panel says `PROTOTYPE AUTH` until that moment, then `SIGNED IN`.
3. With the token the student reaches **only their own records** (`GET /api/applications/me`) and can do exactly three things: **submit their own details with consent** (`PATCH { submission }`), **ask for a name correction** (`PATCH { nameCorrection }`) and **send their own documents** (`PATCH { documents }`). One key per request; a status change, a decision, a PDF or a field the office owns answers `403`, and another student's record answers `404` so nothing can be learned by guessing an id.
4. Guesses are counted per e-mail: 8 wrong codes close sign-in for an hour (`429`), and the counter lives outside the record so a wrong e-mail cannot lock a real student out.
5. Staff can issue a fresh code with `PATCH { reissueClaimCode: true }`; the old slip stops working at that moment and the history records the reissue.

The code path stays off until `STUDENT_SESSION_SECRET` (16+ characters) is set: no code is issued and `POST /api/applications/session` answers `503`. There is no password to reset and no e-mail delivery — with Google on, nothing has to be delivered at all.

### Saving a batch, and the 200-record list

- **Save record** saves one row; **Save all N rows** saves the whole imported batch in one click and reports `saved / skipped / failed` per row. A row that already has a record comes back `409` and is counted as skipped, so a second click cannot duplicate anything, and a row the import flagged (`rowError`) is never sent.
- Bulk save is refused unless `GET /api/applications/session` says student Google sign-in is on: a bulk save never prints claim codes (they are shown one at a time), so the fallback path would leave students with no way in.
- `GET /api/applications?type=…` returns **500 records per answer** (the default and the ceiling; `?limit=` asks for fewer) together with `count` (how many this answer carries) and `total` (how many are saved). Nothing is capped on save — the cap is only how many the list carries. The saved-records panel says `500 SAVED OF 812` and "showing 500 of 812" when that happens, so a full list is never mistaken for the whole table. A list row also **leaves out `history`** (keeping `historyCount`) so 500 rows stay a small answer; `GET /api/applications/:id` still returns the whole record, which is what the History sheet reads.

## The PDF of a saved record

- Every saved record in the table has a **PDF** button. The file is written in the browser by `js/pdf.js` (the same dependency-free writer the Concerns report uses) and saved as `ACTI-EXAM-app_…​.pdf` or `ACTI-MEMBERSHIP-app_…​.pdf` — one file per record, named after the record, so two records never overwrite each other.
- Its content: the title, program and batch, three cards (status, verified result or exam date, record id), the applicant table, the name-correction state when there is one, the certification/consent text, the full history, and a footer saying it is a prototype record.
- The certification printed on an exam PDF and the consent sentence on the form say the same thing — the signature may be used on a Membership ID if the student passes the exam — and neither mentions the 2×2 photo.
- The type is Helvetica — a core PDF font — so the file opens anywhere. Poppins is only in the browser screens and the e-mails; embedding Poppins in the file is a later decision, not a bug.
- **Where the file goes.** The **Store PDF** button sends the same bytes to `POST /api/applications/:id/pdf`, which writes them to the Drive folder named by `APPLICATIONS_EXAM_FOLDER_ID` / `APPLICATIONS_MEMBERSHIP_FOLDER_ID` (or `APPLICATIONS_DRIVE_FOLDER_ID` for both) and puts the link on the record (`pdf: {id, name, url, size, uploadedAt, uploadedBy}`). The row then shows **Saved PDF** instead of the button, and the older files stay in `pdfHistory` (the last five), so a record never points at two current files.
- **Without those variables nothing is written anywhere.** The route answers `503 … not configured` and names the variable it needs (for example `APPLICATIONS_MEMBERSHIP_FOLDER_ID`); the browser download still works. A folder nested inside the Control Center folder is fine — the service account already has access to the parent, so it inherits it.
- Only a real PDF is accepted (`%PDF-` header, at most 1 MB), and only an admin with that record's module may store it.
- `buildApplicationPdf(record)` and `downloadApplicationPdf(record)` are the two entry points, and the tests read the produced bytes (header, names, dates, history) rather than trusting the screen.
- Both pages load `js/pdf.js` before `js/applications.js` (dashboard layout and `preview/exam-membership.html`), because the writer is a plain script there and a `require` in the tests.
- Folders used by the ACTI Drive (children of `CONTROL CENTER`): `EXAM APPLICATION FILES` → `APPLICATIONS_EXAM_FOLDER_ID`, `MEMBERSHIP APPLICATION FILES` → `APPLICATIONS_MEMBERSHIP_FOLDER_ID`, `APPLICATIONS DRIVE FOLDER` → `APPLICATIONS_DRIVE_FOLDER_ID` (the fallback for both). Paste the **id only**, never the whole URL, and give the service account access to the parent folder so the children inherit it.
- **The three document subfolders** already exist in Drive, made for this module: `EXAM APPLICATION FILES / SIGNATURES` (`1e6Vdr0e2mr7OeUJIyqkkxWG3hCF7FCAY`), `EXAM APPLICATION FILES / 2X2 PHOTOS` (`1EVAJ__St5bz58Ixlru61JP7rq9rYs_A2`) and `MEMBERSHIP APPLICATION FILES / PROOF OF PAYMENT` (`16JrjqZKfnn3oYTDqQ2REDbJN3UaAvHza`). They are kept in `SUBFOLDERS` in `api/applications.js`; an env var (`APPLICATIONS_SIGNATURE_FOLDER_ID`, `APPLICATIONS_PHOTO_FOLDER_ID`, `APPLICATIONS_PAYMENT_FOLDER_ID`) moves one without a code change.
- **Documents, not PDFs.** `POST /api/applications/:id/pdf` with `{ kind: "signature" | "photo" | "payment", file: <base64> }` stores the file itself; a signed-in student may send their own with `PATCH /api/applications/:id { documents: { signature: <base64> } }`. A PDF, a JPEG or a PNG up to 1 MB is accepted (the first bytes are checked, not the name), an unknown kind is refused, and the record keeps `files.signature / files.photo / files.payment` with the file id, link, size and who sent it. The record PDF stays separate in `pdf`, so a signature never replaces the application's own file.

## Going live

`docs/exam-membership-go-live.md` is the checklist: the Vercel variables and their values, the one-time Google Cloud settings (published consent screen, the registered callback per host), the Drive folders, the first run in order, what the app deliberately does not do, and a troubleshooting table for every answer the API can give.

## Canva

- Direct Canva editing is not connected. A future workflow should generate a draft from approved application data, show a preview, and require staff approval before export/publication.
- Any Canva API/account access and the distinction between a generated image and an editable Canva design must be confirmed before implementation.

## The last mile: courier, tracking, "already given"

An approved membership is not finished — the card still has to reach the member.
`approved` now leads to `shipped`, and nothing else: a shipped record is final,
and only a membership travels (an exam application has no card to post).

**Recording it.** Open a saved membership record. Once it is approved the sheet
carries a postage block: courier (J&T, LBC, Lalamove, 2GO, DHL, Philpost, Pickup,
Other), the tracking number, and a tick for *tracking already given to the
student*. The button reads **Mark shipped** the first time and **Save courier
details** afterwards, so a wrong number is corrected instead of duplicated. The
courier, the number and both dates are kept on the record and repeated in its
history.

**The J&T export.** Membership queue → *Courier export* → **Upload** takes the
file the courier portal (or the "J&T Capture" bookmarklet) hands out, with its
own headings: `Barcode`, `Tracking No`, `Sender`, `Recipient Name`, `Recipient
Phone`, `Recipient Address`.

The file is read by its **content**, not its name, because an export called
`.xls` is almost always an HTML table saved under that name:

| What it is | What happens |
| --- | --- |
| `.xlsx` | read as a workbook |
| `.xls` holding an HTML table, or Excel 2003 XML | the table is read |
| `.csv`, `.tsv`, `.txt`, or text with a `sep=,` line | read as separated values |
| a real binary `.xls` (`D0 CF 11 E0`) | refused, with the fix: *Save As → .xlsx or .csv* |

A title row above the headings is skipped: the header row is the first row that
names a parcel column. Each row is matched to an approved or shipped membership by the
recipient's **whole name** — every token, in any order, so `CRUZ, ANA MARIA`
finds `Ana Maria Cruz` — and the recipient address is shown beside the match so a
wrong parcel is visible before anything is written.

Nothing is written on upload. The page shows *read · matched · left alone*, lists
the rows that matched nobody (or matched more than one record) with the reason,
and only the **Write N tracking number(s)** button writes them, as courier `J&T`
with each tracking number, moving those records to `shipped`. A row that matches
two memberships is refused rather than guessed.

**The wording is the office's.** Membership queue → *Tracking e-mail* holds the
subject and the body, with `{{placeholders}}` (`member`, `tracking`, `courier`,
`link`, `institute`, `designation`, `program`, `address`, `shipped`,
`membershipNumber`, `certificateNumber`). It is stored in the database
(`membership_templates`, id `tracking`), so it survives a deployment, and the
editor shows a preview with a sample member.

The default is the wording the office asked for — the card has been sent, the
number, then the track-and-trace page. The awarding institute and the delivery
address are deliberately **not** in it (the placeholders exist if the office ever
wants them back):

```
Your certificate and membership ID have been sent via {{courier}}.
Tracking number: {{tracking}}
You may track this package here: {{link}}
{{courierHelp}}
```

**The follow-up is the courier's, not the office's.** `{{courierHelp}}` is one
ready sentence naming where the member takes the question: for J&T it says the
parcel can be tracked at the link above or raised with their hotline
`(02) 8911-1888`; LBC, 2GO and DHL get their own tracking page; any other courier
gets "ask them directly". No phone number is printed that the courier does not
publish itself, and the notice never asks the member to reply to the office.

`{{link}}` is the official J&T page with the number in it —
`https://www.jtexpress.ph/trajectoryQuery?orderNum=<number>` — and can be pointed
elsewhere with `JNT_TRACK_URL` (a `{{tracking}}` inside that value is replaced by
the number). Another courier gets no link rather than a guessed one. A line whose
placeholder has no value is dropped, so "You may track this package here:" is
never printed empty.

**The e-mail.** When a tracking number is written to a membership that is on its
way, the member is told once, at the address on the record: the institute that
awarded the designation, the courier, the tracking number, the delivery address
and what to do if nothing arrives (`api/_tracking-mail.js` builds the words,
`api/_mailer.js` sends them through the office's Gmail).

- **Once.** A record that already carries `emailedAt` is never mailed again. The
  J&T upload mails every parcel it writes, and reports how many went out.
- **Never at the cost of the record.** The courier and the number are saved
  first; a send that fails leaves `shipping.emailError` on the record, shows the
  reason in the sheet, and offers *Send the tracking e-mail* again.
- **Nothing is guessed.** A record with no tracking number is refused
  (`no_tracking`), and an address that is not a valid e-mail is refused before
  the mailer is even called (`no_address`). An exam record is never mailed.
- **A number the courier has not issued is not invented.** A card can be marked
  shipped with the courier alone; the sheet then says *No tracking number yet —
  only the courier issues one*, the send is not offered, and the moment the number
  is written the member is e-mailed. The J&T upload now shows such a parcel
  instead of dropping it silently: *no number in the export*, counted in the
  summary and never written.

The counters above the saved table now read *invite ready · submitted · needs
correction · approved, print & ship · shipped · tracking emailed · rejected · all
saved*.

**Demo records for trying this out.** Three membership rows carry `demo: true`
in Supabase (`cc_records`, collection `applications`): `app_demo_mgmt_exam`,
`app_demo_mgmt_membership` (invite ready, form open),
`app_demo_mgmt_postage` (already approved, for the J&T upload and the tracking
e-mail). All three are labelled *DEMO ENROLLMENT* in their note. Remove them with
`delete from cc_records where collection='applications' and id like 'app_demo_%'`
