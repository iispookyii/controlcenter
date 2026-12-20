# Exam & Membership — go-live checklist

What has to be true before the office hands the Exam and Membership applications
to real students, in the order it has to happen. Everything in the **code**
column is already in this repository; everything in the **office** column has to
be done in Vercel, Google Cloud, Drive or Blogger by a person.

## 1. What must be set in Vercel (Production)

| Variable | Why | State |
| --- | --- | --- |
| `EXAM_MEMBERSHIP_API` | `on` switches the records API on; without it every route answers `501` and nothing is stored | set in Production |
| `STUDENT_SESSION_SECRET` | 16+ characters; signs the student session. Shorter than 16 is treated as unset and student sign-in answers `503` | set in Production — check the length |
| `CRON_SECRET` | signs the Google `state` for student sign-in; without it `/api/google/student` says it is not configured | set in Production and Preview |
| `GOOGLE_OAUTH_CLIENT_ID` / `_SECRET` | the existing **ACTI Control Center Web** client; no new client is needed | set, project-wide |
| `APPLICATIONS_EXAM_FOLDER_ID` | `1DGE_HEUrnCxrYXLb4NnPQaIkTDFTPM79` — Exam application files | set in Production |
| `APPLICATIONS_MEMBERSHIP_FOLDER_ID` | `15z4SKxNKsjmLXcKVKBfgaX1td3H3JaK6` — Membership application files | set in Production |
| `APPLICATIONS_DRIVE_FOLDER_ID` | `1jv_rezmv0rGoCMW8scErK1Wq5kXUkEY3` — fallback for both | set in Production |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | the records table. **Preview and Production share one database**, so a preview save is a real row | set |

An environment variable only reaches a deployment that is built **after** it was
saved — a merge or a redeploy, not a page reload.

## 2. Google Cloud (one-time, office)

1. **APIs & Services → OAuth consent screen** — the app must be **In production**
   (not *Testing*). `openid email profile` are non-sensitive scopes, so no Google
   verification is required, but a *Testing* app only admits its listed test users.
2. **Credentials → the ACTI Control Center Web client → Authorized redirect URIs**
   needs exactly one URI for the real domains:

   - `https://controlcenter.acti.ph/api/google/callback`
   - plus the preview URL of the branch, only if staff sign in on a Preview host

3. **One callback serves every ACTI address** (since 2026-12-20). `examapp.acti.ph`
   and `membership.acti.ph` send Google this same callback and share the sign-in
   cookie on the domain `.acti.ph`; the signed state hands the visitor back to the
   address they started from. They no longer need their own entries, and a new
   `*.acti.ph` name needs no Google Cloud change at all. A missing URI still shows
   up as `redirect_uri_mismatch`. See `docs/oauth-preview-callback.md` §3.

4. **The consent screen must be published.** While the app is in *Testing*, only
   the listed test users can sign in — everyone else is refused on Google's side
   before the app is ever reached. A change to an environment variable only
   reaches the running site after a **redeploy**.

## 3. Drive (one-time, office)

The folders exist and are used by id; the service account in
`GOOGLE_SERVICE_ACCOUNT_JSON` (or the OAuth refresh token) must be able to write
to the **parent** `EXAM APPLICATION FILES` and `MEMBERSHIP APPLICATION FILES`
folders so the children inherit the right:

- `EXAM APPLICATION FILES / SIGNATURES` — `1e6Vdr0e2mr7OeUJIyqkkxWG3hCF7FCAY`
- `EXAM APPLICATION FILES / 2X2 PHOTOS` — `1EVAJ__St5bz58Ixlru61JP7rq9rYs_A2`
- `MEMBERSHIP APPLICATION FILES / PROOF OF PAYMENT` — `16JrjqZKfnn3oYTDqQ2REDbJN3UaAvHza`

The service account is **`control-center@automatic-vent-516723-r1.iam.gserviceaccount.com`**
(shown in Blogger Automation → Setup → Service account). On 2026-12-20 it was granted
**Editor** on `EXAM APPLICATION FILES`, `MEMBERSHIP APPLICATION FILES` and
`APPLICATIONS DRIVE FOLDER`, so the three subfolders inherit write access. Drive and
Sheets calls always authenticate as this service account (`getAccessToken` signs a
JWT bearer assertion); the OAuth refresh token is not used for Drive.

An upload that cannot write answers `502 … The file could not be stored` and
nothing is lost: the details and the status still save.

## 4. First run, in order

1. **Phase 2 results** — Blogger → *Results link* + program + batch → Preview →
   **Save results**. That batch becomes the only source of a `PASSED` result and a
   certificate number.
2. **Exam roster** — Exam Applications → *Choose Excel / CSV* → the rows appear →
   **Save all N roster row(s)**. Already-saved rows are skipped, a row the import
   flagged is never sent.
3. **Membership passers** — Membership → *Import Phase 2 passers* → **Save all N
   passer(s)**. A membership record is only created for a `PASSED` row in the
   saved batch; anything else is refused, and a program/batch with no saved batch
   is marked `unverified` instead of pretending.
4. **The student** opens `/student`, presses **Sign in with Google** with the
   address on the application (no application → refused with a sentence that says
   to ask the office), then fills the ten fields, attaches the signature and the
   2×2 photo (exam) or the proof of payment (membership), ticks the consent and
   submits. Status becomes `submitted`; the office still decides.
5. **The office** reviews in *Saved records*: approve / needs correction / reject,
   ask or decide a name correction, reuse the exam profile into a membership
   record, store the PDF, read the history.
6. **The PDF** — *PDF* writes the file in the browser; *Store PDF* keeps a copy in
   the Drive folder and puts the link on the record.

The consent sentence, stored word for word with the time and the e-mail:

> I agree that the signature I submit may be used on my Membership ID if I pass the exam.

## 5. What the app deliberately does not do

- **No e-mail** is sent by this module: no invite, no status notice. Result e-mails
  live in the Blogger module; nothing here sends a claim code because a student
  signs in with Google.
- **No payment** is collected or checked. The ₱350 is stated as covering the
  certificate/ID and the courier; the proof of payment is stored, nothing decides
  whether it is enough.
- **No expiry / renewal** for membership.
- **No bulk approve, no export, no delete.** A wrong record is moved along its
  status path, not removed; removing a row is done in Supabase.
- **No public page**: every staff route needs the staff session and the module
  permission (`examapplications` / `membershipapplications`, separate on purpose).

## 6. Troubleshooting

| What you see | What it means |
| --- | --- |
| `501 … switched off` | `EXAM_MEMBERSHIP_API` is not `on` in **that** environment, or the deployment predates the variable |
| `503` on student sign-in | `STUDENT_SESSION_SECRET` missing or shorter than 16 characters |
| “Google sign-in is not configured” page | the OAuth client id/secret, `CRON_SECRET` or the session secret is missing |
| `redirect_uri_mismatch` on Google's page | the host you opened is not in *Authorized redirect URIs* |
| “That Google account has no Exam or Membership application yet” | the address on the Google account is not exactly the address on the application |
| `403` on one module | the signed-in account has only the other module permission |
| 409 on *Save record* | that student, program and batch already has a record — expected, and bulk save counts it as skipped |
| `Showing 500 of N` | one list answer carries 500 rows; narrow it with the search box |
