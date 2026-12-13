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

## V4-A — first, the cheap attempt (already half-done)

Enabling the Blogger API on `acti-control-center-516623` **cannot** fix a token
whose client lives in `75475407457`. Skip straight to V4-B unless access to
`75475407457` is recovered.

## V4-B — move the OAuth client to the project you own

**Why this is done in this exact order:** a refresh token is bound to the OAuth
client that minted it. If `GOOGLE_OAUTH_CLIENT_ID` changes while
`GOOGLE_OAUTH_REFRESH_TOKEN` is still the old one, every Google call answers
`invalid_grant` — and **Student Concerns sends its mail through this same
client** (`_mailer.js` → `gmailSend` → `getUserAccessToken`). The old plan put a
redeploy between the two halves and left Concerns broken until the token
arrived. This version never lets production run with a mismatched pair.

### Step 1 — enable four APIs in `acti-control-center-516623` (no effect on prod)

The browser consent asks for *scopes*; the *APIs* are a separate switch it
never touches. All four must be on **before** the client is used:

| API | Needed by | If it is off |
|---|---|---|
| **Blogger API v3** | passer pages | `SERVICE_DISABLED` — the error we started from |
| **Google Sheets API** | the ACTI workbook | workbook red, every list/result fails |
| **Google Drive API** | QR folder, posters, 2×2 pictures | QR folder red |
| **Gmail API** | result e-mails **and Student Concerns** | sending fails even with a correct token |

Check <https://console.cloud.google.com/apis/dashboard?project=acti-control-center-516623>
shows all four **Enabled**.

### Step 2a — consent screen: KEEP IT INTERNAL

`acti-control-center-516623` offers **Internal** as the user type. That option is
only shown for a project inside a **Google Workspace organization**, which means
`management@actinst.com` consents as a member of that same organization — and
that is the best case, not a problem to fix.

| Choice | Verification | Token life | Verdict |
|---|---|---|---|
| **Internal** (keep it) | none | does not expire on a schedule | **use this** |
| External + *Testing* | none | **refresh token dies after 7 days** | breaks the automation weekly |
| External + *Production* | Google review | fine once approved | blocked without full branding |

Why *Production* is the wrong button here: Google requires a **privacy policy
URL** (the institute has none published), and the scope list includes
`auth/drive` — a **restricted** scope. Restricted scopes in external production
normally need Google verification **plus a paid CASA security assessment**, which
takes weeks and costs money. None of that is needed for an Internal app used by
one organization's own account.

So: **Cancel** the "Make external?" dialog. Fill in Branding anyway (it costs
nothing and is required for the client to look right), then leave the user type
on **Internal**.

What Branding must contain, and one thing it must not:

- App name: `ACTI Control Center`
- Support e-mail: `management@actinst.com`
- **Authorized domains:** `acti.ph` only — **remove**
  `controlcenter-owner-identity-test.vercel.app`. That is a leftover test
  project (there is an empty `controlcenter-owner-identity-test` Vercel project
  in the account); it does not belong in a production consent screen.
- Homepage / privacy / terms: fill them if you have pages. For an Internal app
  Google does not block on them.

### Step 2 — create a new OAuth client, and do not touch Vercel yet

`acti-control-center-516623` → **APIs & Services → OAuth consent screen** →
External → fill it in. Add `management@actinst.com` as a **test user** while it
is in *Testing* — **a Testing-mode refresh token expires in 7 days**, so publish
to **Production** before relying on it.

Then **Credentials → Create credentials → OAuth client ID → Web application**.

**Authorised redirect URI — exactly, nothing else:**

```
https://controlcenter.acti.ph/api/google/callback
```

(`redirectUri()` in `api/google.js` builds this from the request host; if
`GOOGLE_OAUTH_REDIRECT_URI` is set in Vercel, that variable wins and must match
Google exactly.)

Copy the new **client id** and **client secret**. **Vercel is still untouched

**Exact redirect URI — no trailing slash, no `http://`, no `www`:**
`https://controlcenter.acti.ph/api/google/callback` — anything else yields
`redirect_uri_mismatch` at the consent screen (harmless, but costs a round).

**One risk specific to an Internal app:** because the project lives inside a
Workspace organization, an admin policy can refuse a scope even when the
consent screen shows it. If the consent fails with `admin_policy_enforced` or
`access_denied`, that is the cause — not a mistake in the steps above, and not
something a redeploy fixes. Nothing has been changed at that point, so the
safe move is to stop and read the exact error.
'' —
production keeps working.**

### Step 3 — mint the new token WITHOUT redeploying

`connect()` takes the client id from the environment, so production would use
the *old* client. Use the dry run instead and read the URL it builds:

```
https://controlcenter.acti.ph/api/google/connect?key=<CRON_SECRET>&dry=1
```

It answers JSON with `authUrl` and changes nothing. Then replace the
`client_id` inside that `authUrl` with the **new** client id, open the edited
URL, sign in as `management@actinst.com`, and tick **all four** scopes.

The callback page prints the new refresh token **once**. Copy it.

> Simpler alternative if you prefer: do steps 2–3 in a **Preview**
> environment that carries the new client id/secret, mint the token there, then
> copy it to Production. Either way, production is never half-configured.

### The Vercel environment picker (UI changed 2026-12)

Add Environment Variable → the **Environments** field is a dropdown with two
submenus, not a row of checkboxes:

- **Environments** → Production / Preview / Development
- **Preview Branches** → one named branch

Use **Environments → Preview** and leave Production unticked. Note that
**"Edit" on the existing `GOOGLE_OAUTH_CLIENT_ID` changes Production too** — a
new variable is the only safe way to stage the new client.

### Step 4 — one redeploy, three values together

Vercel → `controlcenter` → Settings → Environment Variables → Production:

| Variable | New value |
|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` | the new client id |
| `GOOGLE_OAUTH_CLIENT_SECRET` | the new client secret |
| `GOOGLE_OAUTH_REFRESH_TOKEN` | the token from step 3 |

Change all three, then **redeploy once**. The three must land together: new
client with an old token is `invalid_grant`, old client with a new token is
`invalid_grant` too.

### Step 5 — verify

Press *Check the Google connection*. All four rows must be green:

| Row | Expected |
|---|---|
| Workbook | *read as the connected account*, 37 rows |
| QR folder | *read as the connected account*, 11 files |
| Blog | **`ACTI Passers, N page(s)`** |
| E-mail | *sending works (gmail.send)* |

Then send one Student Concerns acknowledgement to yourself to confirm the
shared client still sends. **This check is part of the change, not an extra.**

### Timing, and the one nightly window that matters

`/api/concerns/cron` runs daily at **00:00 UTC** (08:00 Manila). It creates
tickets, sends acknowledgements and warns staff about overdue concerns. Do the
redeploy **outside that minute**, and prefer a moment when you can watch the
dashboard for a few minutes.

### Risks, stated plainly

- **Student Concerns shares this client.** Steps 1–3 have no effect on it; only
  step 4 changes anything, and only once, inside one redeploy.
- A wrong redirect URI produces `redirect_uri_mismatch` at the consent screen —
  harmless, fix the URI and retry. It never reaches production.
- **No page, sheet or Drive file is touched.** Only which Cloud project governs
  the calls changes.
- The workbook and QR folder already work under the old client, so if the new
  one surprises you, nothing about the data is at risk.
- **Rollback:** Vercel → Deployments → the previous one → **Promote**. Client
  id, secret and refresh token roll back together, so Concerns and Blogger keep
  working exactly as they did before.

### What must NOT change

- `management@actinst.com` stays the account that acts, and stays a **Blog
  Admin** on acti-passers.com (Blogger → Settings → Permissions). That role is
  on the blog, not in Cloud; moving projects does not grant it.
- The **service account** (`control-center@automatic-vent-516723-r1…`) is a
  different, older project and is not affected.
- **No new code is deployed for this** — but see the correction below. The same
  `dd1801b` build picks up the new values from the environment.

### CORRECTION 2 (2026-12-13): do NOT edit GOOGLE_OAUTH_* — Blogger gets its own

The instruction to replace `GOOGLE_OAUTH_CLIENT_ID`, `_SECRET` and
`_REFRESH_TOKEN` in Production is **withdrawn**. Student Concerns sends through
those three values; changing them moves Concerns to the new project, and
`invalid_grant` is the one failure that does not fall back to the service
account. Mail would stop, and the retry is the next night.

Instead, **add** three new variables and leave the shared ones untouched:

| New variable | Value |
|---|---|
| `BLOGGER_OAUTH_CLIENT_ID` | `461208025219-…apps.googleusercontent.com` |
| `BLOGGER_OAUTH_CLIENT_SECRET` | `GOCSPX-…` |
| `BLOGGER_OAUTH_REFRESH_TOKEN` | the token from step 3 |

Then redeploy once. Result:

| | OAuth client | Env vars |
|---|---|---|
| Student Concerns | the old one, unchanged | `GOOGLE_OAUTH_*` |
| Blogger Automation | the new one | `BLOGGER_OAUTH_*` |

Rollback is deleting those three variables — Concerns was never touched.

The consent link must then be run with the BLOGGER_* client in place, because
`/api/google/connect` uses `BLOGGER_OAUTH_CLIENT_ID` when it exists; a token
minted by the old client cannot be used by the new one.

### CORRECTION (2026-12-13): dd1801b cannot show four green rows

Redeploying `dd1801b` with the new four-scope token produces **three green rows
and one red one**. This was checked against the old build's source, not assumed:

    git show dd1801b:api/blogger.js | grep -c gmailState      -> 0
    git show dd1801b:api/blogger.js | sed -n '2918,2932p'
      const profile = await rawRequest(..., "/gmail/v1/users/me/profile", ...)
      out.gmail = { ok: true, email: ... }        // no scope reasoning at all

The old build asks Gmail's `users.getProfile` whether e-mail works.
`users.getProfile` accepts only `mail.google.com`, `gmail.modify`,
`gmail.compose`, `gmail.readonly` or `gmail.metadata`. **`gmail.send` is not
among them** — and `gmail.send` is exactly what this project asks for. The new
token carries `gmail.send, blogger, drive, spreadsheets`: four scopes, none of
which can read a mailbox. So the call answers 403, the old build paints the
E-mail row red and tells the operator to redo a consent that is already correct.

Sending is unaffected: `users.messages.send` needs `gmail.send`, which the token
has. `concern_email_sent` in the audit trail is the proof.

`b78c0b4` fixes it by asking whether a Gmail *read* scope is present instead of
probing the mailbox. So the production step is now one of these two:

| | What lands in production | E-mail row |
|---|---|---|
| **A** — Redeploy `dd1801b` with the three values | old code, new credentials | **red**, sending still works |
| **B** — Redeploy `b78c0b4` with the three values | the branch (also tested, 419 tests) | **green** |

Choose A only if the smallest possible change matters more than the diagnosis
being right. B is the same three-value swap, plus the code that was already
staged on this branch, and it is the only way the "four green rows" check can
mean anything.

## V4-C — give the token its missing scopes (the original plan)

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

---

## RESULTS OF V1 — 2026-12-12, from the real dashboard

This section replaces the predictions above with what the live check actually
answered. **Two of the four rows are green, and the two red ones are not the
same kind of problem.**

| Row | Badge | What it really means |
|---|---|---|
| **Workbook** | green — *37 rows of SETTINGS, read as the connected account* | **The token is NOT gmail.send-only.** It carries the `spreadsheets` scope and `management@actinst.com` used it. The "gmail.send only" line in `api/google.js` is **stale**. |
| **QR folder** | green — *11 file(s), read as the connected account* | The `drive` scope is granted too, and the same account read the folder. |
| **Blog** | red | `Blogger API has not been used in project 75475407457 before or it is disabled.` |
| **E-mail** | red — *"The token has no gmail.send scope"* | **A false alarm. `gmail.send` works.** `concern_email_sent` succeeded 3× on 2026-12-05 on this same token. |

### What the two red rows actually are

**1. The Blog row is a Google Cloud setting, not our code or the blog.**

The message is `accessNotConfigured` / `SERVICE_DISABLED`: the **Blogger API v3
is not enabled on Google Cloud project `75475407457`**. A disabled API is
refused *before* any permission check, and it is refused for every identity —
so it explains the `blogger` scope question too (we never got far enough to
find out). Fix it in the console, one click:

```
https://console.developers.google.com/apis/api/blogger.googleapis.com/overview?project=75475407457
→ Enable
→ wait a few minutes
```

Then press *Check the Google connection* again. **This needs your Google Cloud
access** — I cannot enable an API on your project.

Two things worth knowing while you are there:
- If project `75475407457` is **not** the project that owns
  `GOOGLE_OAUTH_CLIENT_ID` in Vercel, enabling it there changes nothing. Check
  which project the OAuth client belongs to first.
- This also means the earlier worry ("the token cannot write pages") was
  **never tested**. The scope may well be fine; the API was simply off.

### UPDATE 2026-12-12: project `75475407457` is on an account the owner cannot open

The owner enabled the Blogger API on **`acti-control-center-516623` (number
461208025219)** — but the error names **`75475407457`**. Those are different
projects, so enabling it there could not have helped, and the error did not
move. The owner then reported that `75475407457` **is not visible in their
Google Cloud console at all**.

That changes the conclusion. It is **not** "configured wrongly"; it is:

> **The OAuth client that production signs in with belongs to a Google Cloud
> project under a different account.**

The API re-check cannot be done on this side. Enabling Blogger on
`acti-control-center-516623` is **correct but insufficient** — it only helps if
the client is moved there (§V4-B below).

**Do not read this as "the token is broken."** Workbook and QR folder are still
green and are read by that same token. Only Blogger is blocked, and it is
blocked by the *owning project's* API state.

**Suspected owner (to be confirmed):** the owner believes `75475407457` belongs
to the Google account **`actiinc2021@gmail.com`**. If that is right the fix is a
single enable click and **no redeploy** — API enablement is project-level and
takes effect in a few minutes; neither the OAuth client nor the refresh token
changes.

**Why the project picker is not enough.** The picker shows project **IDs**
(`acti-control-center-516623`), while Google's error names a project
**number** (`75475407457`). Those are different fields, so scanning a picker
cannot confirm or rule out the number. The screenshot taken 2026-12-12 shows
six projects under the account — `acti-control-center`,
`blogger-updater-496004`, `blogger-page-manager`, `dateupdater`,
`delete-blogger`, `lms-acti` — and **none of them is the number we need**;
one of them merely might be. It also shows the selected project as
`acti-control-center`, **not** `acti-control-center-516623` from the earlier
screenshot, so either this is a different account or a second, similarly named
project. Both possibilities must stay open until a number is read.

### CONFIRMED 2026-12-13: the number is not on that account

Every project number visible under the suspected account was read from the
console:

| Project | Number |
|---|---|
| Blogger Page Manager | `1094098925264` |
| Blogger Updater | `323917913044` |
| ACTI CONTROL CENTER | `942606003087` |
| Delete blogger | `772833294004` |
| DateUpdater | `502118565725` |
| acti-control-center-516623 | `461208025219` |

**None is `75475407457`.** The client's project is therefore on some account
that has not been opened, `actiinc2021@gmail.com` is ruled out, and no project
on that account may be enabled "by name" — `blogger-updater-496004` and
`blogger-page-manager` both *look* right and are both wrong.

### The definitive read: the client id carries the project number

Google's client ids are `NNNNNNNNNN-xxxxxxxx.apps.googleusercontent.com`, where
the leading digits are the **project number** that owns the client. So the
owner's project can be read straight from the live configuration, with no
console guessing:

```
https://controlcenter.acti.ph/api/google/connect?key=<CRON_SECRET>&dry=1
```

`dry=1` answers JSON instead of redirecting (`connect()` in `api/google.js`),
so nothing is consented to and nothing changes — it only echoes the
`authUrl`, whose `client_id` parameter begins with the project number.

- prefix is `75475407457-…` → confirms the project; the search moves to which
  account holds it.
- prefix is something else → **the error message is quoting a different
  project than the client's**, which would mean looking somewhere other than
  the OAuth client entirely before changing anything.

**The one screen that settles it — it has a Number column:**

```
https://console.cloud.google.com/cloud-resource-manager
```

(IAM & Admin → **Manage Resources**.) Find the row whose **Number** is
`75475407457`.

- **Found** → that row's project is the owner. Open its Blogger API page and
  enable it. No redeploy.
- **Not found** → the client belongs to a third account that has not been
  opened yet, and V4-B (move the client) becomes the only path.

**How to confirm, without guessing** (do this in an Incognito window, or a
different browser profile — a signed-in Google session in the normal window
will shadow the answer):

1. Open <https://console.cloud.google.com> and sign in as
   `actiinc2021@gmail.com`.
2. Open the project selector at the top. **`75475407457` should be listed**
   (project id may differ from the number; the selector shows both).
3. Or go straight to
   `https://console.cloud.google.com/apis/api/blogger.googleapis.com/overview?project=75475407457`
   — if the page opens with a project name, that account can administer it; if
   it offers to *create* a project, it cannot.
4. Also check <https://console.cloud.google.com/cloud-resource-manager> for the
   full project list of that account.

### Governance note, recorded deliberately

If the OAuth client really is owned by a **personal** Gmail account, then every
Blogger write, every workbook read and every student e-mail the Control Center
sends is governed by that account: if it is locked, closed or its password is
lost, the automation stops and cannot be repaired from
`acti-control-center-516623`. Enabling the API there is the right *immediate*
fix; moving the client to an account the institute controls (V4-B) is the
durable one. This is a decision for the owner, not a defect to fix silently.

**2. The E-mail row was a bug in the check, and it is fixed here.**

`connection_check` called `/gmail/v1/users/me/profile` to prove Gmail works.
But that endpoint needs to *read* the mailbox, and a token minted for
`gmail.send` alone is refused there — by design. The check then printed
"You have no gmail.send scope", which is the opposite of the truth: it is
exactly the token that *can* send and *cannot* read.

Fixed in this branch:
- the token's **granted scopes** are now kept from the token exchange
  (`api/_google.js`);
- the Gmail row is decided on those scopes, not on a refusal
  (`api/blogger.js`, `gmailState`);
- a send-only token reports `ok: true` with *"sending works (gmail.send); the
  mailbox itself cannot be read"* (`js/blogger.js`);
- a token **without** `gmail.send` still fails, even when the profile call
  happens to answer — the tests cover both halves.

### Where this leaves the plan

**V4 changes shape.** It was "re-consent to add the missing scopes". We now
know three of the four are already granted, so the honest order is:

1. **Enable the Blogger API** (your one click, above). *This is the only
   blocker on the Blog row.*
2. Press *Check the Google connection* again.
   - Blog green → **the token was fine all along**; skip V4 entirely.
   - Blog red with `insufficientPermissions` / "no Blogger scope" → *now* V4 is
     a real re-consent, and only for `blogger`.
3. Do **not** re-run the consent flow before step 2: it would mint a new token
   for no reason, and a new token is a redeploy.

Everything else (V2 backups, V3 preview, V5 backup/restore, V6 first page and
first e-mail) is unchanged and still behind its gate.

### One correction to the earlier review

`docs/blogger-phase12-isolated-configuration-review.md` §8 says *"the token is
gmail.send-only"* and treats it as the one live gap. **The workbook and QR
folder rows disprove that**: a gmail.send-only token cannot read Sheets. That
line came from a code comment, not a measurement; it is corrected here.
