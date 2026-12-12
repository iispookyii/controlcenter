# Blogger Automation — First Live Run (V1–V6)

- **Date written:** 2026-12-12
- **Code in production:** `dd1801b` (`dpl_BREC56X8w2QeQHaD7ZXEHu67fLoB`, READY/PROMOTED,
  `controlcenter.acti.ph`)
- **Branch carrying the docs + the phase-12 test:**
  `arena/3a20140f-controlcenter` (pushed; not merged, and it needs no merge to run
  this book — nothing in it is deployed).
- **Purpose:** the exact order of the first steps that touch the live side, what
  each one proves, and where to stop.

> **Every gate below stops the list.** A gate is not "approved" because the
> previous one passed. V1–V3 change nothing live. V4 changes one Vercel
> variable and redeploys. V5 and V6 **write** to the blog / send mail.

---

## Before V1 — set up the account that runs it

The dashboard actions need a signed-in admin whose e-mail is in
`SUPER_ADMINS` (`actinst.admin@gmail.com`, `dcchamie25@gmail.com`).
**The Google account that the automation *acts as* must stay
`management@actinst.com`** — that is the account that must be an **Admin** of
the blog, and it is the only account whose refresh token belongs in
`GOOGLE_OAUTH_REFRESH_TOKEN`. Never overwrite it with `actinst.admin`'s token:
seeding the dashboard with the wrong Google account is the one mistake here
that costs a re-consent and a redeploy to undo.

## V1 — `connection_check` (read-only, requires the fix below)

**What it proves:** each of the four Google faces (Sheets, Drive, Blogger,
Gmail) answers for the identity that will be used.

**Do it:** dashboard → Blogger → New Batch/Setup → *Connection check*.

**What the answer means, face by face:**
- `Sheets: ok` / `Drive: ok` — the **workbook** and the **QR folder** were
  readable by *someone*. Read `via` in the answer: `user` means
  management@actinst.com did it; `service-account` means the fallback did, and
  the workbook/folder must therefore be **shared with the service account**.
- `Blogger: ok` — the refresh token carries the `blogger` scope. **This is the
  one reading that settles the whole "gmail.send only" question.** If it does
  not answer `ok`, V4 is mandatory before any page work.
- `Gmail: ok` — the token can send. This can be true while Blogger is false;
  that combination is exactly what V4 fixes.
- `not_configured` with "Google is not connected as management@actinst.com" —
  the OAuth client/secret/refresh token triple is incomplete.

**Stop and report** the raw answer (dates, `via`, and any error code) before V2.
Do not "fix" anything to make it green.

## V2 — `GET ?view=backups` (read-only)

Dashboard → Blogger → Pages → backups. **Nothing should exist yet** if this
automation has never written a page. An `ok:true` with an empty list is a pass;
it proves the route, the session, and the page-copy storage (`cc_records`)
are reachable. **A `500` here is not "no backups"** — it is a real fault, stop.

## V3 — `blogger_preview` (dry-run, writes nothing)

Dashboard → Blogger → the preview button. It reads the workbook and answers
`counts` + per-student `action`.

**Read the list before believing the count.** A preview of, say,
`{create: 40, update: 12}` means 40 draft pages and 12 edits are queued — that
is far past "a small test". If you want a small one, use the row selector
(the preview accepts a chosen set) rather than running everything.

**The only acceptable next step after V3 is V4 or V5 for *the rows you read
here*.** No run happens on a preview nobody read.

## V4 — give the token its missing scopes (needs the owner's browser)

This is the step I cannot do for you, and I will not ask for your password.

1. Open `https://controlcenter.acti.ph/api/google/connect?key=<CRON_SECRET>`.
2. Sign in as **management@actinst.com**. The consent screen asks for
   `gmail.send`, `blogger`, `drive`, `spreadsheets` — all four.
3. Finish; the page shows the refresh token **once**.
4. Vercel → project `controlcenter` → Settings → Environment Variables →
   edit `GOOGLE_OAUTH_REFRESH_TOKEN` → paste → **Redeploy production**.
5. Re-run **V1**. `Blogger: ok` is the whole point of this gate.

**The callback's own answer helps:** `/api/google/callback` reports
`missingScopes` against the four it asked for. If it lists `blogger`, the
consent screen was not followed through, or a different Google project is in
use — stop and report, do not retry blindly.

## V5 — one `page_backup`, then one `page_restore` (first page write)

1. Pages tab → pick **one** page whose copy does not exist → *Back up*.
2. Restore that same page with `readback: true`.
3. **Pass = `readback: true` and the live page unchanged.** The restore also
   keeps the live title unless `restoreTitle:true`, and it auto-copies the page
   as `before-restore` first — so a second restore exists if this one looks
   wrong.

If `readback` is `false`, **stop**. That is the signal the write did not stick
and the code says to warn on it.

## V6 — a small `blogger_run`, then the first result e-mail

**Page:** choose **one** student from V3's list, `publish: false` (draft).
Verify in the blog's Drafts that the page has the right name, program, grade,
dates, picture and password, then confirm it in the workbook (`PAGE ID`,
`Draft`, live URL).

**E-mail:** preview → confirm **one** recipient → send. Then check:
1. `EMAIL LOG` tab now exists, with one row (`TIMESTAMP/EMAIL/PROGRAM/RESULT/
   SUBJECT/STATUS/DETAIL`);
2. a second send of the same preview answers `processed: 0` (already sent);
3. the message arrived and the password inside it opens the page.

Only after that does a batch-wide run make sense.

---

## The two decisions this book needs from the owner

| Decision | Effect |
|---|---|
| **Keep `BLOGGER_ALLOW_SERVICE_ACCOUNT=1`?** | On (today): Sheets/Drive may run as the service account *when the connected account is refused* — so the workbook and the QR folder must be shared with that service account's address, or those faces fail in a way that only V1's `via` shows. Off: everything must run as management@actinst.com, which is the cleaner end state once the token has all four scopes (V4), and makes V1's readings unambiguous. **Recommendation: keep it on until V4 succeeds, then turn it off** — one variable change, same redeploy shape, and it removes the silent-identity problem permanently. |
| **Which rows does V6 cover?** | The run takes a chosen set; nothing here should run "everybody". |

## What I could not do from here (and why)

- **V1–V3** need an admin session cookie in a browser; the route requires
  `requireAdmin`. I have no session and will not ask for one.
- **V4** needs your Google sign-in; then a Vercel env change + redeploy, which
  is a production change and stays behind your approval.
- **V5/V6** write to the blog and the workbook and send mail — approval first,
  by standing order.
- Reading the live workbook directly was refused for a good reason: the
  connected Sheets account is not `management@actinst.com`, and the workbook
  is not shared with it. That is the intended privacy boundary, not a fault.

## State of the branch, right now

- `arena/3a20140f-controlcenter` is **pushed** (`origin` tracks it).
- It contains **three new files only** — this runbook, the phase-12 review,
  and `tests/blogger-fictional-route.test.js` — and **no production file
  changed**.
- Nothing from this branch is deployed, and nothing needs to be: V1–V6 run on
  the code already live (`dd1801b`).
