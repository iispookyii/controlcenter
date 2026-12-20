# Control Center — Office Management System

Office management system with **backend API + database** (Vercel serverless functions), teal theme, lamp-login, and full admin controls.

## Access
1. Open the site and choose **Sign in with Google**.
2. Google verifies the identity server-side. Access is granted to an existing active account in **Admins & Permissions**, or to a current active employee on the **Staff List**. Staff get Dashboard, Leave, Overtime, Tasks, and Invoices; manager/supervisor workflows follow the roster role. Admin accounts follow their saved module permissions. Typing an e-mail address is not a login method.
3. Dashboard opens with all modules in the teal sidebar.

Google sign-in requires `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and `CRON_SECRET` (or `CONCERNS_CRON_SECRET`) in the deployment environment. Register the exact callback `https://controlcenter.acti.ph/api/google/callback` in the OAuth web client and set `GOOGLE_OAUTH_REDIRECT_URI` to the same URI. A Preview branch host needs its own callback registered on the same client — see [docs/oauth-preview-callback.md](docs/oauth-preview-callback.md). Keep Vercel Deployment Protection enabled until the deployed OAuth flow has been confirmed end-to-end; then disable Vercel SSO separately.

## Main Admin
- The two allowlisted owners are `actinst.admin@gmail.com` and `dcchamie25@gmail.com` (the latter cannot be blocked or deleted).
- Can add, edit, block/unblock, and delete other admins

## Backend (Vercel Serverless)
| File | Purpose |
|------|---------|
| `api/_store.js` | Database layer: Supabase when configured, `db.json` on localhost, in-memory fallback on serverless |
| `api/_supabase.js` | Zero-dependency Supabase (PostgREST) client |
| `api/auth.js` | Google OAuth start, verified sessions, logout, active-staff checks |
| `api/admins.js` | Admin CRUD + block/unblock + menu permissions |
| `api/data.js` | CRUD for vouchers, cashflow, payroll, blogs, leaves, overtime, tasks, audit — and `/api/bootstrap`, one request for the signed-in user, the admins and every collection. Both live in this file so the project stays at 12 Serverless Functions, the Hobby-plan limit |
| `api/billing.js` | Reads and writes the REFUND AND INVOICE REQUEST sheet (Student Invoices & Refunds) |
| `api/sync.js` | Saves the browser's changes to the database; reports storage status |
| `api/concerns.js` | Student Concerns: dashboard data, KPI, and the staff actions (On-Process, Needs More Proof/Details, Resolve, Resend). One file serves four paths (`/api/concerns`, `/api/concerns/upload`, `/api/concerns/cron`, `/api/concerns/templates*`) to stay inside the 12-function limit |
| `api/_concerns-upload.js` | Public endpoint behind the "send more proof" link in the e-mail (no sign-in, signed link); loaded by `api/concerns.js` for `/api/concerns/upload` |
| `api/_concerns-cron.js` | Scheduled check that turns new form answers into tickets (Vercel Cron → `/api/concerns/cron`); loaded by `api/concerns.js` |
| `api/_concerns-templates.js` | Student Concerns: lists, saves, resets and previews the e-mail templates (`/api/concerns/templates`); loaded by `api/concerns.js` |
| `api/_concerns.js` | Shared helpers for the three endpoints: dates, ticket numbers, the category table (processing time, assigned staff), upload tokens |
| `api/_google.js` | Google client (no dependencies): Sheets and Drive with the service account, Gmail with the OAuth refresh token (legacy: service account) |
| `api/google.js` | OAuth callback for verified login plus the one-time Gmail/Blogger connect flow |
| `api/_mailer.js` | E-mail: MIME builder and the layout of the six notices; their text is data, edited in the E-mail Templates tab of Student Concerns |
| `api/_lock.js` | Short-lived lease, so two requests never create the same ticket twice |
| `api/_lib.js` | Shared helpers (sessions, JSON body, audit log) |
| `js/apiClient.js` | API fetch client with localStorage fallback (works offline) |
| `js/blogger.js`, `css/blogger.css` | Blogger Automation: the eleven tabs of the module |
| `api/blogger.js`, `api/_blogger.js` | Blogger Automation: the route and its helpers (no network in the helpers) |
| `api/_intake.js`, `api/_xlsx.js` | Blogger Automation, New Batch: the uploaded list (CSV or .xlsx, no dependency), the registration sheet lookup and the `FOR POSTER (THIS WEEK)` tab |
| `api/_qr.js` | Blogger Automation, New Batch: the QR picture of a page address as a PNG, with the name and program under the code (no dependency) |
| `api/_email.js` | Blogger Automation, Email Templates: the one PASSED and one FAILED template, the programs, the institutes, and the e-mail a student would get (no network) |
| `js/concernsReport.js` | Student Concerns **Report** tab: KPI per staff (complexity + urgency points), the lists for a date range, and the PDF |
| `student.html`, `css/student.css`, `js/studentDashboard.js` | The student portal at `/student`: claim-code sign-in, the student's own application, the last five history entries, a name-correction request and the PDF download. Static, so it adds no Serverless Function |
| `js/pdf.js` | Minimal PDF writer with no dependencies: headings, paragraphs, summary cards and tables that break across pages |
| `vercel.json` | Routes `/api/*` to serverless functions |

### Tests
`node --test tests/*.test.js` (Node 18+, no dependencies). The suites run the real API code against a local stand-in for Google, so they need no credentials and no network. `tests/` is excluded from the deployment by `.vercelignore`.

## Database (Supabase)
The API stores all records in **Supabase (Postgres)** when the environment variables below are set. Without them it falls back to `db.json` (localhost) or memory (serverless), and the dashboard footer shows **"No database — connect Supabase"**.

### Setup
1. Create a Supabase project → **SQL Editor** → paste and run [`supabase/schema.sql`](supabase/schema.sql) (creates `public.cc_records`). Running it again on an existing table adds what is new, for example the unique index on the e-mail address of `admins` and `users`. A database that already holds two records of the same e-mail needs those removed first: the `delete … using …` statement in the schema file keeps the oldest record of each address.
2. Vercel → **Project → Settings → Environment Variables** → add for Production, Preview and Development:
   - `SUPABASE_URL` — Project Settings → Data API → Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` — Project Settings → API Keys → `service_role` (server-only; never put it in the frontend)
3. Redeploy. The dashboard footer chip changes to **"Supabase connected"**.

Local runs can use a `.env` file (see `.env.example`).

### How the data flows
- Every change is saved in the browser immediately, then pushed to `POST /api/sync` about a second later; the server replaces only the changed collections in `cc_records`.
- Opening the dashboard reads the records back from Supabase, so the data is shared by every device that signs in.
- Users, admins and sessions are managed by the API only; they are never bulk-replaced from the browser.
- Attachments larger than 200 KB (proof-of-payment images, signatures) and SOA PDFs stay on the device that uploaded them; the rest of the record still syncs.

## Modules
| Module | What it does |
|---|--------|
| **Dashboard** | KPI cards, recent activity, staff tasks, Student Concerns resources |
| **Auto Voucher** | Vouchers with auto-save draft; posts to Cash Flow |
| **Cash Flow** | Money-in / money-out statement |
| **Auto Payroll** | Auto-computes gross/deductions/net for permanent staff |
| **Blogger Automation** | Updates the passer pages of acti-passers.com from the ACTI workbook (see [Blogger Automation](#blogger-automation)). The posts drafted in the browser, with their QR codes, are on its **Drafts** tab |
| **File Leave** | Online filing, requests for approval, and the **staff list** (enroll staff; only a Super Admin edits or removes a staff member and gives a leave balance). Staff Enrollment is no longer a separate menu item: its roster is the "Staff List & Total Leave per Employee" tab, and `#/staff` still opens that tab. The staff list of ACTI is in `STAFF_LIST` (`js/app.js`); each person has a status (Regular / Probationary) and the date they joined. Changing the list in the code is what changes the roster everywhere. Removing someone with **Delete** keeps them removed on every device (the address is stored in the `removedStaff` collection); enrolling the same address again brings them back. The built-in admin accounts are not listed as staff. The remaining leave balance of every staff member **starts at 0**; the 5 days per year is the cap, and a balance is given with the **Balance** button. Only a **Super Admin** (`actinst.admin@gmail.com`, `dcchamie25@gmail.com`) may **edit** or **delete** a staff member: every other account sees the list as view-only, the functions refuse the action, and `/api/data/employees` and `/api/sync` refuse it as well. A Supervisor may still propose a balance and a Manager approve it |
| **Overtime** | OT / offset requests |
| **Student Invoices & Refunds** | Two tabs, **INVOICE** and **REFUND**, read live from the Google Sheet **REFUND AND INVOICE REQUEST**: the requests of the forms and the tracking tabs of the staff. A request can be given a status, encoded into the tracking tab (the REFUND tab computes 5%, convenience fee and refund amount) and edited; every change is written back to the sheet |
| **Tasks** | Staff daily task monitoring — **click each task to cycle Pending → In Progress → Done** |
| **Student Concerns** | In-system dashboard of the student concern tickets: open and resolved concerns (each with Program / Batch, Concern Category and Attachment filters), summary counts, weekly / monthly / yearly / all-time KPI per staff, a **Report** tab (KPI per staff for a chosen date range, downloadable as PDF), and the student form. Staff can mark a ticket On-Process, ask for more proof (the student gets an e-mail with an upload link) or resolve it (the student gets an e-mail, optionally with a picture); each of these e-mails the student. Data is read live from the Google Sheet. |
| **Exam Applications** · prototype | Separate student portal for the exam form. Staff import an exam roster (per program and batch, `.xlsx` or `.csv`, read in the browser only), see the applications and the exam application PDF sample, and switch the same page to a **Student view** without a student login. Eligibility, e-mail, program and batch are locked; only names are editable. Preview only — see [Docs](docs/exam-membership-applications.md) |
| **Membership Applications** · prototype | Separate module for the passers of Blogger Phase 2: only `PASSED` rows are eligible, the result is locked, and the Membership application PDF is a fictional sample for review. Preview only — no fee, payment or bank detail is shown |
| **Make Canva Poster** · Future | Placeholder for the poster workflow (reviewed student data → draft → staff approval → export). No Canva account, design or API is connected |
| **Audit Logs** | Every action recorded |
| **Admins** | Add / edit / block-unblock / delete admin accounts; menu permissions (including Student Concerns). The Add Admin and Edit Permissions windows have a **Select all** / **Deselect all** button above the menu checkboxes. The table shows one row per e-mail address, with Block, Edit Perms and Delete on one line; Delete and Block reach every record of that e-mail |

### Exam and Membership Applications (prototype)
The three menus above are marked **prototype** in the Admin & Permissions matrix. They hold no production data: no student sign-in, no Drive/Sheets/Gmail, no payment, no Canva. Look at them without signing in by opening `/preview/exam-membership.html` on any deployment, or run `python3 preview/server.py` from the repository root and open `http://localhost:8000` (add `?demo=someone@example.invalid` to seed another demo address). The full scope and the open decisions are in [docs/exam-membership-applications.md](docs/exam-membership-applications.md); the review notes are in [docs/exam-membership-review.md](docs/exam-membership-review.md).

### Student Concerns
The dashboard is part of this system and reads the Google Sheet live. Reading needs no Google account: the sheet is read through Google's public visualization endpoint, so the dashboard works while the sheet is shared as "Anyone with the link can view".

With the service account connected (see the next section) staff can also **update a ticket and e-mail the student from the dashboard**. Without it the dashboard stays view-only and says so.

**How a concern flows**

1. A student submits the Google Form. The answer lands in the sheet's `Form Responses` tab.
2. The system gives it a ticket number (`TKT-YYYY-NNNN`), sets the status to **Pending**, computes the processing time and target date from the concern category, and e-mails the student: "Student Concern Received". The staff assigned to the concerns are told about the new ticket as well (see **Staff notices** below).
3. Staff open the ticket in the dashboard and choose:
   - **On-Process** — the ticket is being handled. The student gets an "On-Process" e-mail, with an optional message (for example which concerns are still in progress).
   - **Needs More Proof** — staff write what is needed; the student gets an e-mail with that message and a private link (`upload.html`) where they can upload a photo, video, PDF or Office document (up to 25 MB), paste a link, and write a message for the staff. The upload goes to the Drive proofs folder and shows on the ticket. What the student writes is kept on the ticket (column `Message from Student`, with the time), shows in the Open Concerns list as "Student message" and in the Manage window. A message without a file does not end the wait for the proof. The target date pauses while the system waits; when the proof arrives the ticket goes back to On-Process and the target date is counted from that day, with the business days that were left. The e-mail says so: "Processing time will start after the additional uploads." Every time a student sends something from that page (a file, a link or a message), the office is e-mailed at once at `management@actinst.com` (`CONCERNS_STAFF_EMAIL` changes it) with the ticket number, the student, what was sent and the message itself; a notice that cannot be sent is only logged, the student's answer stays saved. 
   - **Resolve** — staff pick everyone who helped (up to 10 names; the KPI points of the ticket are divided equally between them) and the complexity (Low / Medium / High). The student gets a "Resolved" e-mail, optionally with a file attached or shared as a link. Files can also be uploaded to a ticket, replaced and removed from the Manage window (column `Staff Attachments`).
   - Each of the three buttons first asks **"Are you sure?" Yes / No**. "Yes" opens the form for that status, "No" closes it again; nothing is sent until the form's own button is clicked.
   - There is no "Resend e-mail" button in the Manage window. (The server still answers `action: "resend"`, which sends the notice for the ticket's current status again.)
   - After the form's button is clicked, a message pops up at the top of the page: "… E-mail sent to the student.", or in red why the e-mail failed. The same text stays as a note above the list.
   - **View** on an attachment (the student's upload, the additional proof) shows the file inside the ticket window, through Drive's preview or as the picture itself. "Open in a new tab" is always next to it.
4. New answers are picked up whenever the dashboard is opened or refreshed, and by a daily cron job (`/api/concerns/cron`). A lease makes sure the same answer never becomes two tickets.

**Repeated concerns and spam.** A student may send as many concerns as they need; nothing is ever refused or held back. Two kinds of ticket are only *marked*, in the sheet column `Duplicate Check`, in the Open and Resolved lists, and in the Manage window (under the ticket number), and counted by the **Flagged** card:

- **Possible duplicate of `TKT-…`** — the same e-mail address sent the same concern (same category, same items and answers, same description) and the earlier ticket is still open. A ticket whose earlier ticket was resolved is not a duplicate, and a concern that differs in any answer is a different concern.
- **Possible spam: N tickets in the last hour / in 24 hours** — one e-mail address sent more than 4 tickets within the hour (`SPAM_PER_HOUR` in `api/_concerns.js`) or more than 7 within 24 hours (`SPAM_PER_DAY`). The new ticket counts, so the 5th in an hour and the 8th in a day are the first ones marked.

A marked ticket is still a ticket: it can be opened, worked on and resolved like any other. The office is not e-mailed a second time about a marked ticket. A student who is flagged for spam gets no receipt e-mail (and no overdue warning), so a flood cannot use the office inbox as a relay; every other e-mail still goes out. Each mark is recorded in the audit log (`concern_duplicate_flagged` / `concern_spam_flagged`).

**Overdue concerns.** A concern whose target date has passed while it is still open is reported by e-mail: "Ticket #… – Overdue by N days", with the student, the concern, the target date and who can handle it. It goes to the office (`CONCERNS_STAFF_EMAIL`, default `management@actinst.com`) and to the handlers of the concern when the Staff tab holds their e-mail address. The check runs with the daily cron (8 AM) and whenever the dashboard is opened (at most every 5 minutes per server), so a warning is not lost. Each ticket is reported once: the column `Overdue Notified At` remembers it and the Manage window shows it as "Overdue Notice Sent". A warning that could not be sent is tried again on the next run.

**E-mail** is sent through the Gmail API as `management@actinst.com` with the display name "ACTI Student Support Team" (`CONCERNS_FROM_NAME` changes it). The footer asks the student to reply with the ticket number; replies go to the sender unless `CONCERNS_REPLY_TO` is set.

The layout is the ACTI letterhead: the seal, "ACTI, INC.", the institute name and a teal rule, then the greeting, the heading, the ticket number, the status, the staff message, a table of the ticket's concerns with their processing times, the ticket details and the sign-off, in Poppins. The seal is loaded from `<CONCERNS_PUBLIC_URL>/assets/acti-logo.png` (`CONCERNS_LOGO_URL` overrides it; with no public address the header is text only). Mail apps that do not load web fonts (Gmail, Outlook) show their own sans-serif instead of Poppins.

**Reading the form's answers.** The questions of the form are found by their header text, never by their position, so a question that is renamed, repeated in several sections or added later is picked up without a code change. The current form asks for one concern per ticket and repeats its description question ("Please explain your concern clearly and concisely…") and its sub-category question ("Please select all concerns that apply…") in every section; each copy is its own column in the sheet.

- **Description** — the first description column that is filled is the ticket's description.
- **Sub-category** — what the student ticked under the category ("Cannot access quiz"). It is listed under the category in the dashboard and in every notice, and it is part of the staff notice's subject.
- **Other answers** — every other question that was answered (LMS username, quiz / module / video, contact details, Facebook link, invoice or refund details, level of urgency, enrollment status, and any question added later) is shown as "label: answer" in the dashboard and in the staff notice, and repeated to the student in the first e-mail ("Details you submitted"). Long instructions in a header are shortened to a label ("For Refund, please provide the ff. …" becomes "Refund").

**The category table.** Every notice lists each concern of the ticket with its processing time (students) and, in the staff notice, the assigned admins. The built-in table is the approved one (Enrollment — within 24 hours — Abi / Sarah / Eds / Sir Jun; Payments and Account Balances — 2-3 days — Sir Jun / Abi / Sarah / Eds; Group Chat Access and Concerns — within 24 hours — Ten / Mon / Eds; Learning Management System (LMS) — within 24 hours — Ten / Sarah / Eds / Sir Jun; Google Meet (GMeet)- related — within 24 hours — Ten / Abi / Sarah; Classes and Examinations — within 48 hours — Ten / Mon / Sarah; Certificate Requests and Concerns — 3-6 weeks — Mon / Eds / Abi; Student ID Requests and Concerns — 3-6 weeks — Isa / Mon / Sarah; Renewal — 3-6 weeks — Mon / Eds / Abi; Tracking No. and Courier Concerns — within 48 hours — Sarah / Abi / Mon / Isa; Other Concerns — within 48 hours — Anj / Pat / Ma'am Cham). When the sheet's `Concern Categories` tab lists a processing time or an "Assigned admin" for a category, that value is used instead, so the sheet stays the live source. A time written as "24 hours" is shown as "within 24 hours".

**Staff notices.** A new ticket is e-mailed to the staff assigned to its concerns when the sheet's `Staff` tab has an **Email** column next to the staff name (an e-mail address written directly in the "Assigned admin" column is used as it is). Without addresses nothing is sent to staff, and the dashboard says "New-ticket notices to assigned staff: off". The notice has a link that opens the ticket's row in the Google Sheet.

**The upload link** needs no sign-in. It carries a signature of the ticket number and an expiry date (30 days), so nobody can guess a link for another ticket, and it stops working after it expires.

- **Data source:** the Google Sheet, read by `api/concerns.js` (server-side, so the sheet link is never exposed to the browser). The newest `Form Responses N` tab that has a `Concern Category` column is used.
- **Shown:** total / pending / needs-proof / on-process / resolved / overdue counts, the open concerns queue, the resolved list, a detail view per ticket with the staff actions, and KPI per staff (resolved, Low / Medium / High, complexity points, on time, average days) for this week, this month, this year and all time. Both lists can be narrowed by **Program / Batch**, **Concern Category** and **Attachment**; the attachment links say "View" and the button of a row says "Manage".

**Report tab.** Pick a date range (this month by default) and press **Download PDF**. The PDF holds the summary counts, the KPI per staff and the lists of resolved, on-process, needs-more-proof and pending concerns with their admins. The **KPI indicator** of a staff member is the total of the complexity points and the urgency points of the tickets they resolved in the period (Low = 1, Medium = 2, High = 3); **Demands** is the number of tickets they resolved. A resolved concern belongs to the period when it was resolved, an open concern when it was submitted; open concerns submitted outside the period are listed at the end, so nothing is hidden. The admin of an open concern is the category's "Can be handled by"; the admin of a resolved concern is who resolved it. **Urgency is decided by the system, not by staff.** Words in what the student wrote (the sub-categories ticked, the description, the other answers) decide first: "urgent", "asap", "exam", "quiz", "refund", "cannot access", "locked", "kailangan ko ngayon", … make it High, and "not urgent", "no rush", "inquiry", "feedback", "hindi naman urgent", … make it Low. Without such a word, the processing time of the category decides: within 24 hours = High, within 48 hours or 2-3 days = Medium, 3-6 weeks = Low. A concern with neither counts as Medium, and the PDF says so. The level and its reason are shown in the ticket window ("Urgency (system)") and in the Report tab. The report is made in the browser by `js/concernsReport.js` and `js/pdf.js`; no file is sent anywhere.
- **Student form:** the **Submit a Concern** tab shows the Google Form inside the system as soon as the form answers without a Google sign-in (Google refuses to show its sign-in page inside a frame). Until then the tab explains what to change in Google Forms and links to the form. Answers always land in the sheet's `Form Responses` tab.
- **Sharing:** when the sheet is shared as **"Anyone with the link can view"**, the dashboard reads it through the public link (no Google credentials needed). When the sheet is **restricted**, the service account reads it instead, so the sheet can stay private as long as the service account is an **Editor** on it. Without either, the dashboard shows "The Google Sheet is not shared".
- **Access:** super admins, or admins whose menu permissions include Student Concerns.
- **Optional settings:** `CONCERNS_SHEET_ID`, `CONCERNS_RESPONSE_SHEET`, `CONCERNS_RESPONSE_GID`, `CONCERNS_TIMEZONE`, `CONCERNS_STAFF`, `CONCERNS_FORM_ID` (see `.env.example`).

### Student Invoices & Refunds

- **Data source:** the Google Sheet **REFUND AND INVOICE REQUEST**, read and written by `api/billing.js` (server-side, so the sheet link is never exposed to the browser). `api/_billing.js` holds the parsing and the write helpers; `tests/billing.test.js` runs them against a local stand-in for Google.
- **Tabs:** `INVOICE REQUESTS` and `REFUND REQUESTS` (the form answers), `INVOICE` (NO., date, payee, company, address, TIN, line of business, program, amount, status) and `REFUND` (name, program, amount, 5%, convenience fee, refund amount, status, remarks).
- **Sharing:** the sheet has to be shared with the service account `control-center@automatic-vent-516723-r1.iam.gserviceaccount.com` as **Editor**. Until then the module shows a note with the address to add.
- **Writes:** setting a status, encoding a request into a tracking tab and editing a record are written to the sheet at once. The 5% and the refund amount of the REFUND tab stay formulas, and a TIN that starts with 0 is written as text so the 0 is kept.
- **Optional setting:** `BILLING_SHEET_ID` (see `.env.example`).

### Email templates
The words of the six automatic e-mails are edited in the **E-mail Templates** tab of Student Concerns: **Received**, **Pending**, **Needs more info**, **On-Process**, **Resolved** (to the student) and **Staff notice** (to the assigned staff). The preview is rendered by the server, so it is the e-mail that would be sent. **Save** applies to every e-mail sent from then on; **Reset to default** brings the original text back.

- **Text only.** The layout (letterhead, ticket number, status, category table, ticket details, footer) stays in `api/_mailer.js`. Typed text is escaped, so it can never break an e-mail or inject HTML.
- **One concern per ticket.** The default wording is written for the form as it is now ("Please expect an update based on the processing time below"). A ticket that still lists several concerns gets the plural wording instead, for as long as the text is left at a default; words typed in the editor are always used as they are.
- **Placeholders** such as `{{student}}`, `{{first_name}}`, `{{ticket_id}}`, `{{concern}}`, `{{program}}` and `{{message}}` are replaced per ticket; the page lists them and inserts them on click. A placeholder that is not recognised stays visible, so a typo shows in the preview.
- **Storage:** one record per template in the database collection `concerns_templates` (`cc_records` in Supabase). It is not part of the browser's cloud sync, so the dashboard's own save cannot overwrite it. If the database cannot be reached, the default text is sent.
- **Access:** the tab is part of Student Concerns, so it is shown to the same people (super admins, or admins whose menu permissions include Student Concerns). Every save and reset is written to the audit log.
- **Endpoints:** `GET`, `PUT` and `DELETE /api/concerns/templates`, `POST /api/concerns/templates/preview`.

### Student Concerns: e-mail and status updates

One-time setup so the system can write tickets to the sheet, upload proofs to Drive and send e-mail as `management@actinst.com`.

**1. Google Cloud**
1. Open [console.cloud.google.com](https://console.cloud.google.com) and create a project (or pick one).
2. **APIs & Services → Library** → enable **Google Sheets API**, **Google Drive API** and **Gmail API**. All three are needed: without the Drive API the proof uploads fail with "The file could not be uploaded (Google Drive API has not been used in project … or it is disabled)".
3. **IAM & Admin → Service Accounts → Create service account** (for example `control-center`), then **Keys → Add key → Create new key → JSON**. Keep the downloaded file private. Note its `client_email` and its **Client ID** (a long number, under *Advanced settings* / *Domain-wide delegation*).

**2. Share the sheet and the proofs folder**
- Sheet → **Share** → add the service account's `client_email` as **Editor**.
- Drive proofs folder → **Share** → add the same address as **Editor**.

**3. Allow sending as management@actinst.com (Gmail OAuth)**

The e-mail is sent by `management@actinst.com` itself through a user OAuth refresh token, so no Workspace super admin is needed. The service account from step 1 keeps writing to the Sheet and Drive.

1. Google Cloud → **APIs & Services → OAuth consent screen** (Google Auth Platform):
   - App name `ACTI Control Center`, audience **External**, authorized domain `acti.ph`, and the home page, privacy policy and terms links (required before publishing).
   - **Data Access**: add the four scopes `gmail.send`, `blogger`, `drive` and `spreadsheets` (gmail.send sends the Student Concerns e-mails; the other three are for [Blogger Automation](#blogger-automation)).
   - **Audience → Publish app**, so the status is **In production**. In *Testing* the refresh token expires after 7 days. Verification is not required for internal use; the consent screen shows "Google hasn't verified this app" and the 100-user cap applies.
2. **Clients → Create client → Web application** → name `controlcenter-web` → Authorized redirect URI `https://controlcenter.acti.ph/api/google/callback` → **Create**. Copy the **Client ID** and **Client secret**.
3. Vercel → Environment Variables (Production, Preview, Development): `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` and `CRON_SECRET`, then redeploy.
4. Open `https://controlcenter.acti.ph/api/google/connect?key=<CRON_SECRET>` while signed in to Google as **management@actinst.com**. On the warning screen choose **Advanced → Go to ACTI Control Center (unsafe) → Continue**.
5. The page shows the refresh token **once**. Copy it into Vercel as `GOOGLE_OAUTH_REFRESH_TOKEN` (all three environments) and redeploy.

If sending later fails with "Google access has expired or was revoked" (for example after a password change), repeat steps 4–5.

If sending fails with **"Client is unauthorized to retrieve access tokens using this method, or client not authorized for any of the scopes requested"**, Google does not let the OAuth client get a token at all. Check that `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` are the **Web application** client created in step 2 (same Google Cloud project, redirect URI exactly `https://controlcenter.acti.ph/api/google/callback`), set them for Production as well, then repeat steps 4–5. When the service account is configured too, the system then tries it (domain-wide delegation) and, if Google refuses that as well, the message names both.

<details>
<summary>Legacy alternative: service account + domain-wide delegation (rollback)</summary>

When `GOOGLE_OAUTH_REFRESH_TOKEN` is not set, the system sends through the service account as before:

1. In the service account's **Advanced settings**, turn on **Domain-wide delegation**.
2. A Google Workspace super admin for `actinst.com` opens [admin.google.com](https://admin.google.com) → **Security → Access and data control → API controls → Domain-wide delegation → Manage domain-wide delegation → Add new**.
3. Client ID: the service account's client ID. OAuth scope: `https://www.googleapis.com/auth/gmail.send`.

If Google answers `unauthorized_client` here, the service account's Client ID with that scope is not (or no longer) listed under Domain-wide delegation; the status is still saved in the sheet and the message says what to add.

</details>

**4. Vercel environment variables** (Project → Settings → Environment Variables, then redeploy)

| Variable | Value |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_JSON` | the whole key file as one line (or `GOOGLE_SERVICE_ACCOUNT_EMAIL` + `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`) — Sheet and Drive |
| `GOOGLE_SENDER_EMAIL` | `management@actinst.com` |
| `GOOGLE_OAUTH_CLIENT_ID` | Client ID of the OAuth web client — e-mail |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Client secret of the OAuth web client — e-mail |
| `GOOGLE_OAUTH_REFRESH_TOKEN` | from `/api/google/connect?key=<CRON_SECRET>` (step 3.5) — e-mail, Blogger pages, Sheets, Drive |
| `BLOGGER_SHEET_ID`, `BLOGGER_BLOG_ID`, `BLOGGER_PHOTO_FOLDER_ID`, `BLOGGER_PHOTO_WIDTH`, `BLOGGER_LOGO_URL`, `BLOGGER_ALLOW_OTHER_PHOTOS`, `BLOGGER_REGISTRATION_SHEET_ID`, `BLOGGER_QR_FOLDER_ID`, `BLOGGER_QR_SIZE`, `BLOGGER_QR_REPLACE`, `BLOGGER_TEMPLATE_PAGE_ID`, `BLOGGER_EMAIL_FROM_NAME`, `BLOGGER_EMAIL_REPLY_TO` | optional; see [Blogger Automation](#blogger-automation) |
| `GOOGLE_OAUTH_REDIRECT_URI` | optional; defaults to `<this site>/api/google/callback` |
| `CONCERNS_PUBLIC_URL` | the public address of this system, e.g. `https://controlcenter-kappa.vercel.app` — used for the upload links |
| `CONCERNS_DRIVE_FOLDER_ID` | optional; the proofs folder (defaults to the ACTI folder) |
| `CONCERNS_LINK_SECRET` | optional; a random string that signs the upload links |
| `CONCERNS_STAFF_EMAIL` | optional; where the "a student replied" notice and the overdue warning go (default `management@actinst.com`) |
| `CRON_SECRET` | protects `/api/concerns/cron` (Vercel sends it automatically) and `/api/google/connect` (required for the connect flow) |

**5. Turn off the Apps Script triggers** that used to create and e-mail tickets, so nothing is done twice: open the sheet → **Extensions → Apps Script → Triggers** (clock icon) → delete the triggers. The script's code can stay.

**6. Make the form public** so students can answer without signing in: Google Forms → **Settings → Responses** → set it to *Anyone with the link can respond*, turn off *Limit to 1 response*, and if the form collects **verified** e-mail addresses, change it to *Input by respondent* (a normal e-mail question) — otherwise Google still asks for a sign-in. The student then types their own e-mail address, which is the address the system writes to.

**Check:** submit the form once, open the dashboard (or press Refresh) — the ticket appears as Pending and the student receives the e-mail from `management@actinst.com`.

The cron job in `vercel.json` runs once a day (`0 0 * * *`), which every Vercel plan allows. On a Pro plan the schedule can be made more frequent, for example every 10 minutes (`*/10 * * * *`).

**What the system adds to the sheet:** the columns it manages (`Ticket ID`, `Status`, `Processing Time`, `Target Date`, `Message to Student`, `Status Updated`, `Last Email Sent`, `Last Notified Status`, `Resolved By`, `Resolved At`, `Complexity`, `Additional Proof`, `Proof Received`, `Resolution Attachment`, `SLA Paused At`, `Message from Student`, `Overdue Notified At`, `Staff Attachments`, `Duplicate Check`). Missing columns are added automatically. Existing tickets are adopted on the first run and are never e-mailed.

| Resource | Link |
|---|---|
| Student Submission Form | https://docs.google.com/forms/d/1W_gKHyRmAcZQ54inas9FFoKKANw-1bxQ_QzfqWPWfi4/edit?usp=drive_web&ouid=114329096568660795376 |
| Responses Sheet (update tickets here) | https://docs.google.com/spreadsheets/d/1yMDupmNXt94IUvJ6NpC2YFSZVEbs0roVvXqcna7QM7M/edit?gid=1256401490#gid=1256401490 |
| Uploaded Proofs (Drive) | https://drive.google.com/drive/folders/1HMXd725essjQhkb0EIH1sgpcQkrddnnx3mF5ym2D7yUMOH15RbwZA186gVjCFZdmRbTyDDE6?usp=sharing |

### Blogger Automation

`api/blogger.js` (the route) + `api/_blogger.js`, `api/_intake.js` and `api/_email.js` (the helpers) + `js/blogger.js` (the page). Admins only. The page has eleven tabs, and nothing is written to a page or to the workbook without a preview or a confirmation first.

The record is the workbook **"ACTI BLOGGER WORKBOOK"** (https://docs.google.com/spreadsheets/d/1lMWQWq1TUuvTmde0LSH9CYRScnOMbiJ7UFnNIA3pPsw/edit): a copy of "ACTI INTAKE PHASE 1" that management@actinst.com owns, with the same tabs (`BLOG UPDATES`, `BLOG DATES`, `FOR BLOGGER`, `PROGRAM`, `SETTINGS`, `LOG`). Google does not allow an ownership transfer from a Gmail account to a Workspace account, so the copy takes its place. The form or script that adds students to `BLOG UPDATES` must write to the copy; the original stays as it was.

| Tab | What it does |
|---|---|
| Overview | What is connected, how many rows are waiting, how many are incomplete |
| New Batch | A new batch in three steps: **1 List and details** (upload the list, look every student up in the registration sheet, make the titles and the QR pictures, save the poster links), **2 Results and e-mail** (upload the results, preview and send the result e-mails), **3 Blogger** (preview, then create and update the pages). Moving from one step to the next sends nothing and writes nothing |
| Email Templates | One PASSED and one FAILED e-mail for every program, the programs and the institutes they differ in, and a preview of the e-mail a student would get. Nothing is sent from here |
| Update Details | Pushes the picture, membership number, final grade and password of the `BLOG UPDATES` rows to their pages (at most 40 rows per request; the page continues by itself) |
| Passwords | Fills `PASSWORD` with the Del123 rule: the first three letters of the last name + the last three characters of the membership number (`DELA CRUZ` + `ABC123` → `Del123`) |
| Update Dates | `SINCE`, `VALID UNTIL` and `DATE OF MEMBERSHIP` of the pages of one batch of `BLOG DATES`; `VALID UNTIL` defaults to `SINCE` + 2 years |
| Pictures (Drive) | Pairs the files of a Drive folder and of every folder inside it with the students by file name and writes the link `lh3.googleusercontent.com/d/<id>=w400` into the `IMGUR LINK` column; makes the paired files visible to "anyone with the link" (one file, or all of them in runs of 100) |
| Pages | Searches `FOR BLOGGER` and refreshes the title, status and link of its rows from the blog; keeps copies of the pages (**Back up**) and puts one back (**Restore**) |
| Activity | The `LOG` tab of the workbook |
| Drafts | The posts drafted in the browser, with their QR codes |
| Setup | The settings and how to connect Google |

- **Google access.** Everything runs as the connected account (`GOOGLE_OAUTH_REFRESH_TOKEN`): the pages are edited with it, and the workbook and the picture folder are read and written with it, so both must be shared with management@actinst.com as Editor. The service account is not used unless `BLOGGER_ALLOW_SERVICE_ACCOUNT=1` is set. The connected account must be an **Admin** of the blog (Blogger → Settings → Permissions → Blog admins and authors). An Author — called "contributor" in some screens — may only edit the posts it created itself, and the passer pages were created by another account. The token needs four scopes — `gmail.send`, `blogger`, `drive`, `spreadsheets`. A token issued for `gmail.send` alone cannot edit pages: the module then says that Blogger is not connected, and the Student Concerns e-mails keep working. Run `/api/google/connect?key=<CRON_SECRET>` again to get a token with all four.
- **New Batch (the list of students).** The file has one student per row and the columns `SOURCE EMAIL, FIRST NAME, MIDDLE NAME, LAST NAME, FULL NAME, ELIGIBILITY, COURSE, SCHOOL, ADDRESS, 2X2, CONSENT, REMARKS, PROGRAM, BATCH` (and `EXAM DATE`, `WEEK` when the list has them); the header is found by its names, so a title row above it is fine, and a list that has only the e-mail column works. Every student is looked up in the registration sheet ("ACTI ONLINE REGISTRATION V2 (Mga Tugon)", shared with management@actinst.com) by e-mail address; the legend row under the header there is not a student, and an e-mail that is listed twice takes the later registration. What the list leaves blank is taken from the registration sheet. The picture is the Google Drive link in `2X2`; when the list has none, the picture the student uploaded in the registration form is used and the row says so. A student is listed as **needs fixing** when there is no e-mail, no registration, no name, no picture, no consent to post, or the remarks say not to post. "Check list" writes nothing; "Save the list" writes to the `FOR POSTER (THIS WEEK)` tab — the list the posters of the passers are made from after the exam — and skips a student whose e-mail, program and batch are already there. That tab already has the 14 columns with `EXAM DATE` and `WEEK` after them: the columns the system needs (`ADDED AT`, `ADDED BY`, `TITLE NAME`, `PAGE ID`, …) are appended after them the first time a list is saved, and nothing that is in the tab is moved.
- **New Batch, step 1 (titles, QR pictures, posters).** "Make the titles and QR pictures" gives every student of the tab the title of their page (`FIRST M. LAST, PROGRAM`) and the QR picture of its address — round dots, rounded finder squares and the name and program under the code, the way the 2x2 QR badge tool draws it — saved in Drive under `QR UPLOADING / PROGRAM BATCH N / SURNAME.png`, and writes `TITLE NAME`, `QR LINK`, `QR FILE ID`, `QR STATUS` and `QR PAGE URL` to the tab; nothing is downloaded and uploaded by hand. A student who already has both is left alone, and "Make them again" writes the pictures again. A picture that is already in the batch folder under the student's name is written over in place — it keeps its id, so every link to it shows the new picture, and Drive keeps the old bytes in the file's history; a picture that says it belongs to another page, or that another student's row points to, is never touched and the new picture is saved under the next free name (`SURNAME_F.png`, `SURNAME_2.png`). `QR_REPLACE_EXISTING` `OFF` in `SETTINGS` keeps the old pictures and saves the new ones beside them. A student without a name, a program or the consent to post is left out and listed. The poster of a student is saved from a file with an e-mail column and a `POSTER LINK` column, or by pasting the Google Drive link next to the student: `POSTER STATUS` is `READY` when the file can be opened and `CHECK LINK` when it cannot.
- **New Batch, step 2 (results and e-mails).** The results are read from a **link** — a Google Sheet, or an .xlsx/CSV in Drive — and no file is uploaded in this step: the list of a new batch is step 1 and is not repeated here. The sheet behind the link has an e-mail column (`EMAIL` or `SOURCE EMAIL`) and any of `RESULT`, `GRADE`, `EXAM DATE`; a student is found by e-mail, then by full name. A student passes with the word `PASSED`, or with a grade of 75 or more. A workbook is read from its `PASSED` and `FAILED` tabs (never from its first tab, which is `QUIZ 1`), the two halves joined by header name. **"Check the link"** writes nothing and shows the `PASSED` and the `FAILED` of the batch **by name** — program, batch, grade, `CERT. NO.` — so the list can be looked at before it is saved. **"Save result"** writes `RESULT`, `GRADE`, `RESULT AT` (and `CERT. NO.`) to the tab — the passers and the failures, or everyone with "all students" — and keeps the link in the tab **`RESULT LINKS`** of the workbook (`PROGRAM, BATCH, LINK, SAVED AT, SAVED BY, STUDENTS, PASSED, FAILED`, one row per program and batch), so the later steps never ask for the link again. On a tab that has no students yet the same press writes the names of the link first and then the results onto them, so step 2 works without the detour of step 1. **The same two tables are shown read-only** after the save, in step 3 and in step 4 (`results_view`): who passed and who failed, with the link they came from and when they were saved. Nothing is shared with a link: the record is a tab of the workbook management@actinst.com owns. "Preview the e-mails" shows who would get which e-mail and who cannot be sent one (no address, no template, a placeholder without a value); "Send the e-mails" asks first, sends each student once (`EMAIL STATUS`, `EMAIL AT`), and "send again" is a separate choice. The subject and the body come from the tab `EMAIL TEMPLATE` when it exists, otherwise from the `EMAIL TEMPLATES` tab of the workbook (one row per program and result). See **the delivery log** below for how a send is remembered and how a duplicate is avoided.
- **New Batch, step 3 (Blogger).** "Preview" says for every student of the tab what would be done — create, update, delete or skip — and writes nothing. "Update Blogger" asks first, then creates the pages of the passers who have none (drafts, unless "publish the new pages right away" is chosen), updates the pages that are already there, and with "delete the page of a student who failed" deletes the page of a failed student, with the QR picture in the trash. A new page gets the title of the tab, the name, the program, the final grade, `pending` as membership number, the password of `SETTINGS`, and the dates of `BLOG DATES` for its batch (those of `SETTINGS` when the batch has no row); the picture of the page is **the poster** when its Google Drive file can be opened — it is then opened to "anyone with the link", so that every visitor sees it — and the 2x2 picture otherwise. A page that is already there keeps its membership number and password, and gets the picture, name, program, grade and dates. The address of the page the blog answers with is written to the tab, and the QR picture is made again when it differs from the one the tab had. The step also has "Check the Google connection": one read each of Sheets, Drive, Blogger and Gmail, and nothing is written.
- **The delivery log (no duplicate e-mails).** Every run of "Send the e-mails" first claims its rows in one write (`SENDING`), sends, then closes every claim in one write (`SENT` or `ERROR: …`) and appends the attempts to the tab **`EMAIL LOG`** of the workbook (created the first time: `TIMESTAMP, EMAIL, PROGRAM, RESULT, SUBJECT, STATUS, DETAIL`) — three writes per run, which also keeps the Sheets write quota in view. A lease (`blogger_result_emails`) stops two runs from sending at the same time. The preview reads the log as well: a student whose `EMAIL STATUS` was cleared by "Clear the results" is still counted as **already sent (delivery log)**, and only "send again" sends that e-mail a second time. A row that still says `SENDING` means a run was interrupted: check the Sent folder of management@actinst.com, then tick "send again" for the students that really got nothing — nothing is ever sent again automatically.
- **Page copies (backup and restore).** A copy of a page is kept in the Control Center database before the page is changed or deleted by "Update Blogger", and by hand with **Back up** in the Pages tab (also `page_backup`, and `?view=backups` lists them). Two collections hold the copy — `blogger_page_backup` (one small row of details: page id, title, address, size, why, who, when) and `blogger_page_backup_body` (the HTML under the same id) — nothing else is put in the database; the last **10** copies of each page are kept. **Restore** (`page_restore`, confirm required) puts a copy back: it first keeps the page as it is right now (so the restore itself can be undone), sends the copy's content together with the page's current title — the address of a page follows its title and the QR pictures point at that address, so the title is only restored when `restoreTitle: true` is given — and then reads the page back and says whether the content is the one that was put in. A restore is a page write: it asks for confirmation on the page and needs `confirm: true` in the API.
- **Email Templates (the exam-result e-mails).** One PASSED template and one FAILED template are used for every program. What differs is written in square brackets in the template and filled from two tabs: `EMAIL PROGRAMS` (one row per program: program name, exam name, designation, institute, forms link, membership e-mail, application subject, Facebook group) and `EMAIL INSTITUTES` (one row per institute: its name and its bank account, shared by the programs of that institute — CFMA and CFAS, for example). The student's `[Name]`, `[Grade]` and `[Exam Date]` come from the result file. A line that uses `[FB Group]`, and the lines after it up to the next blank line, are left out for a program that has no Facebook group. The words are those of "EMAIL CONTETNT FAILED-PASSED.docx"; the tab `EMAIL TEMPLATES` of the workbook, which holds a row per program and result, is left as it is. The three tabs are created with the standard text by "Create the e-mail tabs" (a tab that already exists is never overwritten), and nothing is sent from this tab: the result step will send the same text.
- **Page password.** It is written in the script of the page itself, so anyone can read it with "View page source". It keeps casual visitors out; it does not protect the membership number.
- **Pictures.** A picture that is not shared with "anyone with the link" does not show on the public page. A file that could belong to two students, and a student that matches two files, are never guessed: the tab lists them for a choice. A file whose name says not to post it (`… - DONT POST.jpg`) is never paired. The folder that is scanned and every folder inside it are read, because the posters are kept as program folder → batch folder → picture. On the page the picture sits in a 1200×630 box that follows the width of the tab, the way the old Apps Script showed it.
- **Certification logo.** The logo is never replaced with the student's picture. A logo that already shows the student's picture (left behind by an older run) loses the picture's `width`, `height` and size styles, and gets `BLOGGER_LOGO_URL` back when that variable is set.
- **Function budget.** `/api/blogger` is the twelfth serverless function of the project; the Hobby plan allows twelve.

| Variable | Default |
|---|---|
| `BLOGGER_SHEET_ID` | `1lMWQWq1TUuvTmde0LSH9CYRScnOMbiJ7UFnNIA3pPsw` ("ACTI BLOGGER WORKBOOK") |
| `BLOGGER_BLOG_ID` | `7849997954804289339` |
| `BLOGGER_PHOTO_FOLDER_ID` | `1trMQEVH7ceOpOwj4r69hFFh-IVfAghu6` — "POSTER PASSERS PER PROGRAM" in the Drive of management@actinst.com |
| `BLOGGER_PHOTO_WIDTH` | `1200` (the source default; a deployment environment value overrides it) |
| `BLOGGER_REGISTRATION_SHEET_ID` | `1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk` — "ACTI ONLINE REGISTRATION V2 (Mga Tugon)" |
| `BLOGGER_LOGO_URL` | not set — the logo that is already on the page is kept; set it to put the right logo back on a page whose logo shows the student's picture |
| `BLOGGER_ALLOW_OTHER_PHOTOS` | not set — a picture that is not in Drive is not pushed to the page |
| `BLOGGER_ALLOW_SERVICE_ACCOUNT` | not set — the service account never reads the workbook or Drive; `1` allows it as a fallback when the connected account cannot |
| `BLOGGER_QR_FOLDER_ID` | `135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5` ("QR UPLOADING"), or `QR_FOLDER_ID` of `SETTINGS` when that is an id |
| `BLOGGER_QR_SIZE` | `600`, or `QR_SIZE` of `SETTINGS`; from 200 to 2000 pixels |
| `BLOGGER_QR_REPLACE` | not set — a picture that is already in the batch folder under the student's name is written over; `OFF` keeps it and saves the new picture beside it. `QR_REPLACE_EXISTING` of `SETTINGS` does the same when this is not set |
| `BLOGGER_TEMPLATE_PAGE_ID` | not set — a new page starts from the built-in template; set it to the id of a page of the blog to start from that page |
| `BLOGGER_EMAIL_FROM_NAME`, `BLOGGER_EMAIL_REPLY_TO` | not set — `EMAIL_SENDER_NAME` and `EMAIL_REPLY_TO` of `SETTINGS` are used |

## Design
- Teal color scheme (`#0097a7`, `#003b3f`)
- Login: lamp hero first, Google-only sign-in, reCAPTCHA checkbox + honeypot bot protection
- Responsive sidebar

## Deploy to Vercel
1. [vercel.com](https://vercel.com) → **Add New → Project**
2. Import GitHub repo `iispookyii/controlcenter`
3. **Important:** set the production branch to the branch you want live (for example `arena/712f8f4e-controlcenter`, or `main` once merged)
4. Root Directory: `./` | Application Preset: `Other`
5. Add the Supabase environment variables (see above)
6. Deploy

The app works offline (localStorage) and syncs to the database when online.
