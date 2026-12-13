# Blogger Automation — Phase 12: isolated configuration review

- **Date:** 2026-12-12
- **Code this document reviews:** `dd1801b` (`main`), i.e. the merge of PR #34
  (`arena/440821e7-controlcenter`). The working branch is
  `arena/3a20140f-controlcenter`, branched from that commit.
- **Scope:** *isolated configuration* — what the Blogger automation needs, what
  is proven locally, what is not, and what may **not** be touched without the
  owner's review.
- **Not in scope:** nothing here publishes a page, sends an e-mail, deploys, or
  writes to the real workbook.

> **Why this file is being written now.** The instruction was to *continue* on
> branch `arena/c4999e60-controlcenter` and to *read* this document first.
> Neither exists: the branch is absent from the remote and from every local
> reflog (`git fsck --lost-found` finds no dangling objects), so that work is
> unrecoverable, and this path has never existed in the history of the repo.
> Instead of pretending, this document is authored fresh against the code that
> is actually here, and the branch of this session
> (`arena/3a20140f-controlcenter`) carries the work. **A branch note in this
> session fixes the branch name; a different branch cannot be created for this
> session.**

---

## 1. What "isolated configuration" means here

The automation touches five external things. Only the first is local; the other
four are the school's live property.

| # | Thing | Used by | Isolated stand-in |
|---|-------|---------|-------------------|
| 1 | The route (`api/blogger.js`) | the dashboard | in-process call, no network |
| 2 | The Supabase store (`cc_records`) | sessions, audit, page backups | `config/db.json` in a temp dir |
| 3 | The Google APIs (token, Sheets, Blogger, Drive, Gmail) | everything | local fake HTTP server |
| 4 | The workbook + registration form (Sheets) | lists, results, log | fixture grids in memory |
| 5 | The blog `acti-passers.com` | pages | fixture pages in memory |

Test runs are isolated when **1** runs in-process, **2** points at a temp file,
and **3** points at `127.0.0.1` through the `GOOGLE_*` base-URL overrides. That
is what `tests/blogger-fictional-route.test.js` does. It is the only file of
this phase that exercises code; the other two are documentation.

The base-URL overrides are the load-bearing detail; they are what makes a
"local fake Google" possible without a code change, and they exist on `main`
already:

```
GOOGLE_TOKEN_URL     → /token
GOOGLE_API_BASE      → Blogger + Drive
GOOGLE_SHEETS_BASE   → Sheets
```

---

## 2. Environment the automation needs (live, not exercised here)

Read from `api/blogger.js`, `api/google.js`, `api/_google.js`, `.env.example`:

| Variable | Purpose | Present in production? |
|---|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` / `_SECRET` / `_REFRESH_TOKEN` | the account that acts for the school | yes — **but the live refresh token carries `gmail.send` only** |
| `GOOGLE_SENDER_EMAIL` | From: of the result e-mails | yes — `management@actinst.com` |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | fallback when the token lacks Sheets/Drive scope | yes, fallback **off** by default (`BLOGGER_ALLOW_SERVICE_ACCOUNT`) |
| `BLOGGER_SHEET_ID` | the workbook | yes |
| `BLOGGER_BLOG_ID` | `acti-passers.com` | yes |
| `BLOGGER_REGISTRATION_SHEET_ID` | the Google Form answers | yes (default id in `api/_intake.js`) |
| `BLOGGER_QR_FOLDER_ID` | `QR UPLOADING` in Drive | yes |
| `SUPABASE_URL` / `_SERVICE_ROLE_KEY` | store, audit, page backups, leases | yes |

**The one live configuration gap**, stated in `api/google.js` itself: the
refresh token now in Vercel predates the scope change, so it can send mail but
cannot write pages. Nothing in this phase changes that. Re-running
`/api/google/connect?key=<CRON_SECRET>` and pasting the new token into Vercel is
an **owner action with a redeploy**, and it is deliberately *not* done.

---

## 3. What is proven — and by which kind of test

Three kinds of proof exist, and they are not interchangeable:

1. **Pure helpers** — `tests/blogger-helpers.test.js`. Dates, grades, names,
   slugs, page fields. No network at all.
2. **Route behaviour** — `tests/blogger-route.test.js`, 69 tests on the
   embedded fake Google. Lists, results, titles/QR, posters, e-mails, pages,
   backups, errors, permissions.
3. **UI** — `tests/blogger-ui.test.js`, the dashboard with a fake `__api`.

Phase 12 adds **one** end-to-end test, and only because a single fictional
student walking *page → QR → result* in one run was not covered by 1–3 (the
route tests cover each stage, but with different students and without the
"no e-mail at all" claim being asserted).

### The phase-12 test, in one line

> One fictional student (`fictional.sample@example.invalid`, `FICTIONAL SAMPLE`,
> `NCB BATCH 153`) is put on the list, gets a title and a QR picture of the
> address of their page, gets a result of 88, is previewed as *one page to
> create*, and is then created as exactly one **draft** page — while Gmail is
> never called, no `EMAIL LOG` tab is ever created, and no e-mail action runs.

File: `tests/blogger-fictional-route.test.js`. Run alone with
`node --test tests/blogger-fictional-route.test.js` (≈0.7 s).

It asserts 66 properties; the ones that carry the acceptance criteria are:

| Claim | Assertion |
|---|---|
| no e-mail | `gmailCalls === 0`; no `EMAIL LOG` tab; no `blogger_email_*` in the audit |
| one page | `blog.size === 1`, `postedPages.length === 1`, `summary.created === 1` |
| the page is a draft | `page.status === "DRAFT"` |
| the QR really is the page address | the PNG is read back with a real QR decoder and equals `…/p/fictional-sample-ncb.html` |
| the result reached the page | `finalGrade "88.00%"`, `since/until` from the `BLOG DATES` row |
| the tab agrees with the blog | `PAGE ID`, `Draft`, live URL written into `FOR POSTER (THIS WEEK)` |
| nothing is repeated | the second run is not needed: the QR is not re-uploaded (address unchanged) |

The test was validated by mutation: changing the expected grade, the expected
QR payload, or the "Gmail was never called" assertion each makes it fail.

---

## 4. What this does **not** prove

Said plainly, because a green local test is not a live result:

- **The live OAuth token.** The fake server accepts any token. That the current
  Vercel token can write Blogger pages is **not** shown here; the code itself
  says it cannot until it is re-issued.
- **The real workbook.** Header drift, a renamed tab, a missing `BLOG DATES`
  row, a registration form with different questions — all are covered by route
  tests against fixtures, not by the live sheet.
- **The real blog.** No page was created on `acti-passers.com`.
- **The real QR reader.** The fixture decoder reads the pixels the generator
  produced; a phone may still find the print too small or the contrast poor.
- **Gmail delivery.** No message exists, so delivery, bounces, spam placement
  and the `EMAIL LOG` ledger are untested live. (`EMAIL LOG` is absent in
  production, which independently confirms no result e-mail has ever been sent.)

---

## 5. Production-change boundaries (what needs review first)

Unchanged and still in force from `docs/handoff-brief.md`:

1. No document is published to the blog without an approved change and a
   recovery plan. `blogger_run` writes **drafts** by default; `publish: true`
   is a separate, deliberate choice.
2. No result e-mail is sent without a preview shown and confirmed. The plan
   refuses an address that is not in the list, a program without a template, an
   unfilled required placeholder, a row already `SENDING`, or a row already in
   `EMAIL LOG`.
3. No deployment from this phase. The tests are excluded from the deployment
   (`.vercelignore` contains `tests`), so pushing them changes nothing live.
4. No new blog. `acti-passers.com` only.
5. No staff password is requested, no author invitation is sent.

The only production actions still pending are the five recorded in the
2026-12-11 status report (connection check; backups view; a page backup; a
restore readback; a small `blogger_run` and the first result e-mail) — that
report lives on the remote branch `arena/a2aa4b5e-controlcenter`, not on this
one — and **none of them is performed by this phase.**

---

## 6. Two inconsistencies found while writing this, to fix before live work

| Where | Says | Reality |
|---|---|---|
| `supabase/schema.sql` (comment on `concerns_locks`) | the table "does NOT exist yet" | it **does** exist, with RLS and 0 rows (status report 2026-12-11) |
| `api/blogger.js`, fail-closed message for `send_lock_unavailable` | "create `concerns_locks`" | the table is created; the message is stale and would mislead an operator |

Neither is changed here: both are production files, and this phase was
explicitly limited to the isolated test. They are one-line fixes for an
approved change.

---

## 7. Verdict

- The Blogger automation on `dd1801b` is **ready for the isolated
  page → QR → result run**: one fictional student completes the whole chain
  locally, with no e-mail, no publish and no live Google call.
- It is **not yet proven against the live blog**, for one identifiable reason
  (the gmail.send-only refresh token), which needs the owner to re-run the
  connect flow and redeploy.
- Nothing in this phase went to production, and nothing was re-run that had
  already passed.

---

## 8. Live configuration, read back on 2026-12-12 (read-only, no writes)

Gathered through the connected Vercel and Supabase apps. **Nothing was
changed**; this is a read.

| What | Found |
|---|---|
| Production deployment | `dpl_BREC56X8w2QeQHaD7ZXEHu67fLoB`, READY / PROMOTED, built from `main` @ `dd1801b` — so PR #34 **is** the live code |
| Aliases | `controlcenter.acti.ph` (+ the usual vercel.app ones) |
| Vercel crons | only `/api/concerns/cron`, daily `0 0 * * *` — the deferred Blogger cron (B6) is correctly absent |
| Env names present | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_SENDER_EMAIL`, `GOOGLE_OAUTH_CLIENT_ID/_SECRET/_REFRESH_TOKEN`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `CONCERNS_PUBLIC_URL`, `CONCERNS_LINK_SECRET`, `CRON_SECRET` |
| Blogger env names set | **only `BLOGGER_ALLOW_SERVICE_ACCOUNT = 1`** |
| Blogger env names **not** set | `BLOGGER_BLOG_ID`, `BLOGGER_SHEET_ID`, `BLOGGER_QR_FOLDER_ID`, `BLOGGER_REGISTRATION_SHEET_ID` — the code falls back to `DEFAULT_BLOG_ID` `7849997954804289339`, `DEFAULT_SHEET_ID` `1lMWQW…`, `DEFAULT_PHOTO_FOLDER_ID`, `DEFAULT_REGISTRATION_SHEET_ID` |
| Supabase tables | `cc_records` (146 rows), `concerns_locks` (0 rows, RLS on), **`cc_blogger_jobs` and `cc_blogger_job_items` (0 rows each, RLS on)** |
| Gmail | sender `management@actinst.com` (unchanged) |

### Three things this read changed

1. **`BLOGGER_ALLOW_SERVICE_ACCOUNT = 1` is set in production.** The route
   test `"by default everything runs as the connected account: no service
   account, no silent fallback"` describes the *intended* default, and the
   workboard says the fallback is "off by default". Production has it **on**.
   Consequence: while the live refresh token is gmail.send-only, every Sheets
   and Drive call **silently runs as the service account**, and Blogger (which
   the service account cannot act for) is the call that then fails. This one
   flag explains most of "it says connected but the pages do not work", and it
   is a decision for the owner, not a silent fix.
2. **`cc_blogger_jobs` / `cc_blogger_job_items` exist in production but appear
   nowhere in this repository** — not in `api/`, not in `js/`, not in
   `supabase/schema.sql`, not in `docs/`. Both are empty. They are presumably
   the residue of a session that no longer exists (the lost
   `c4999e60` work, or a sibling app). **Do not drop them** on the strength of
   this note; they are recorded so the finding is not lost again.
3. **The token-scope warning is the code's own statement, not a measurement.**
   **[CORRECTED 2026-12-12, after V1]** The live `connection_check` read the
   workbook (37 rows of SETTINGS) **as the connected account**, which a
   gmail.send-only token cannot do. The token therefore carries at least
   `spreadsheets` and `drive`. The "gmail.send only" claim in
   `api/google.js` is stale. See
   `docs/blogger-first-live-run-v1-v6.md` → "RESULTS OF V1".
   `api/google.js` says the stored refresh token predates the scope change and
   carries `gmail.send` only. Nothing read today contradicts or confirms that
   (a token's scopes cannot be read back safely from here). Treat it as the
   working assumption; `connection_check` is what settles it.

### What this read does not change

Production still has **no `EMAIL LOG` tab** in the workbook, i.e. no result
e-mail has ever been sent, and no page has been written by this automation.
Everything from §5 (production-change boundaries) stands.
