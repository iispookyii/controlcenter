# Control Center — Office Management System

Office management system with **backend API + database** (Vercel serverless functions), teal theme, lamp-login, and full admin controls.

## Access
1. Open `index.html` — **Lamp Login** (lamp shown first, then login card).
2. Sign in with Google: **dcchamie25@gmail.com** (only the main admin can access).
3. Dashboard opens with all modules in the teal sidebar.

## Main Admin
- Email: `dcchamie25@gmail.com` (owner — cannot be blocked or deleted)
- Can add, edit, block/unblock, and delete other admins

## Backend (Vercel Serverless)
| File | Purpose |
|------|---------|
| `api/store.js` | Database layer: Supabase when configured, `db.json` on localhost, in-memory fallback on serverless |
| `api/supabase.js` | Zero-dependency Supabase (PostgREST) client |
| `api/auth.js` | Google-only login / session / logout (main admin restricted) |
| `api/admins.js` | Admin CRUD + block/unblock + menu permissions |
| `api/data.js` | CRUD for vouchers, cashflow, payroll, blogs, invoices, leaves, overtime, tasks, audit |
| `api/sync.js` | Saves the browser's changes to the database; reports storage status |
| `api/concerns.js` | Student Concerns dashboard: reads the Google Sheet (read-only) and computes the KPI |
| `api/_lib.js` | Shared helpers (sessions, JSON body, audit log) |
| `js/apiClient.js` | API fetch client with localStorage fallback (works offline) |
| `vercel.json` | Routes `/api/*` to serverless functions |

## Database (Supabase)
The API stores all records in **Supabase (Postgres)** when the environment variables below are set. Without them it falls back to `db.json` (localhost) or memory (serverless), and the dashboard footer shows **"No database — connect Supabase"**.

### Setup
1. Create a Supabase project → **SQL Editor** → paste and run [`supabase/schema.sql`](supabase/schema.sql) (creates `public.cc_records`).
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
| **Blogger** | Create/update/view posts + QR code per post |
| **Leave** | Online filing + leave balance (permanent); contractual file-only; admin approve/reject |
| **Overtime** | OT / offset requests |
| **Invoices** | Create/track client invoices |
| **Tasks** | Staff daily task monitoring — **click each task to cycle Pending → In Progress → Done** |
| **Student Concerns** | In-system dashboard of the student concern tickets: open and resolved concerns, summary counts, weekly / monthly / yearly / all-time KPI per staff, the live Google Sheet, the Drive proofs folder and the student form. Data is read live from the Google Sheet. |
| **Audit Logs** | Every action recorded |
| **Admins** | Add / edit / block-unblock / delete admin accounts; menu permissions (including Student Concerns) |

### Student Concerns
The dashboard is part of this system and is **view-only**. Tickets are still created, e-mailed and updated by the Google Apps Script that is bound to the sheet — nothing in this app changes a ticket.

- **Data source:** the Google Sheet, read by `api/concerns.js` (server-side, so the sheet link is never exposed to the browser). The newest `Form Responses N` tab that has a `Concern Category` column is used.
- **Shown:** total / pending / needs-proof / on-process / resolved / overdue counts, the open concerns queue, the resolved list, a detail view per ticket, and KPI per staff (resolved, Low / Medium / High, points, on time, average days) for this week, this month, this year and all time.
- **Google Sheet and Drive inside the module:** the **Google Sheet** tab shows the live sheet and the **Proofs (Drive)** tab shows the upload folder; both also have a button to open the real Google page in a new tab.
- **Student form:** the **Submit a Concern** tab shows the Google Form inside the system as soon as the form answers without a Google sign-in (Google refuses to show its sign-in page inside a frame). Until then the tab explains what to change in Google Forms and links to the form. Answers always land in the sheet's `Form Responses` tab.
- **Sharing:** the sheet must be shared as **"Anyone with the link can view"**, otherwise the dashboard shows "The Google Sheet is not shared". Anyone who has the link can read the sheet, so treat the link as confidential.
- **Access:** super admins, or admins whose menu permissions include Student Concerns.
- **Optional settings:** `CONCERNS_SHEET_ID`, `CONCERNS_RESPONSE_SHEET`, `CONCERNS_RESPONSE_GID`, `CONCERNS_TIMEZONE`, `CONCERNS_STAFF`, `CONCERNS_FORM_ID` (see `.env.example`).

| Resource | Link |
|---|---|
| Student Submission Form | https://docs.google.com/forms/d/1W_gKHyRmAcZQ54inas9FFoKKANw-1bxQ_QzfqWPWfi4/edit?usp=drive_web&ouid=114329096568660795376 |
| Responses Sheet (update tickets here) | https://docs.google.com/spreadsheets/d/1yMDupmNXt94IUvJ6NpC2YFSZVEbs0roVvXqcna7QM7M/edit?gid=1256401490#gid=1256401490 |
| Uploaded Proofs (Drive) | https://drive.google.com/drive/folders/1HMXd725essjQhkb0EIH1sgpcQkrddnnx3mF5ym2D7yUMOH15RbwZA186gVjCFZdmRbTyDDE6?usp=sharing |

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
