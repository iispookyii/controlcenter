# Production Change Manifest

**STATUS: DEPLOYED 2026-12-11 (merge `dd1801b`, Vercel READY/PROMOTED) ·
APPROVAL GIVEN ("go na") · FIRST LIVE OPS V1–O4 PENDING (admin dashboard
clicks).** Done: B7 (table created + verified), B1 (deployed). Not yet run:
any Google-touching operation (V1–O4 in `deploy-first-ops.md`) — no e-mail,
no page write, no restore has happened yet.

Every change that touches production, listed with its **exact effect** and its
**recovery plan**.

Branch: `arena/440821e7-controlcenter` · base `06de494…` (= `origin/main`) ·
updated 2026-12-11.

---

## A. Code changes in this session (committed on the branch — IN production since 2026-12-11, merge `dd1801b`)

Commits: `121ef4a` (the topic work) plus one hardening commit (send-lock
fail-closed message, backup-prune guard, `concerns_locks` added to
`supabase/schema.sql` — staged as text, **not executed anywhere**).
All of these are additive; no existing endpoint, response shape, cell or tab
was removed or renamed. Syntax-checked and load-checked **only**.

### A1. Result e-mails: delivery log + reconciliation (`api/blogger.js`, `js/blogger.js`, `js/apiClient.js`)

Exact change:

- New workbook tab **`EMAIL LOG`** (`TIMESTAMP, EMAIL, PROGRAM, RESULT, SUBJECT,
  STATUS, DETAIL`), created on the first send — the only new tab.
- `results_email_send` now: (1) takes a lease `blogger_result_emails`
  (5 min, second run → `409 send_in_progress`), (2) claims the batch rows
  `SENDING <time>` in **one** write, (3) sends, (4) closes all claims
  `SENT` / `ERROR: …` in **one** write (unreached rows get their old status
  back), (5) appends the attempts to `EMAIL LOG` in **one** write, (6) releases
  the lease. Response gains `logged` (entries written); everything else is
  unchanged.
- `results_email_preview` reads the log: rows still `SENDING` → blocked with
  "check the Sent folder … send again"; rows whose status was cleared but that
  the log holds as `SENT` → `already sent (delivery log)`. Only `resend: true`
  sends those again.
- UI: the Result e-mail card explains the delivery log; the send answer shows
  the "in the delivery log" count.

Production effect: the first production send creates `EMAIL LOG` in the
ACTI BLOGGER WORKBOOK (a Sheets write) and starts writing 3 cells-writes per
send run instead of ~1 per student (lower quota use).

Recovery plan:

- No data is lost: `EMAIL LOG` is append-only history. To stop using it, delete
  the tab (the code then treats it as empty) — sends still work, dedup falls
  back to `EMAIL STATUS` alone.
- To roll back the code: revert the commit / redeploy the previous build; the
  workbook keeps whatever was written (harmless columns/tab).
- If a run is interrupted (`SENDING` left behind): check the Sent folder of
  management@actinst.com, then tick "send again" for the students that got
  nothing — the code never re-sends those automatically.

### A2. Page copies: auto-backup + `page_backup` / `page_restore` (`api/blogger.js`, `js/blogger.js`)

Exact change:

- `blogger_run` keeps a copy of the page **before** every update and every
  delete (best-effort; a failed copy never stops the run and adds no output).
- New actions: `page_backup` (copy pages; reads the blog only),
  `page_restore` (writes the live page — gated by `confirm: true`),
  `GET /api/blogger?view=backups` (list, metadata only).
- Storage: Supabase `cc_records`, collections **`blogger_page_backup`**
  (details row) and **`blogger_page_backup_body`** (HTML, same id). No schema
  migration — `cc_records` already exists and is generic. Last **10** copies
  per page are kept (pruned automatically).
- Restore first copies the page as it is now (`before-restore`), so any restore
  is itself undoable; it sends content with the page's **current** title
  (URL/QR safety) unless `restoreTitle: true`; it then reads the page back and
  reports `readback`.
- UI: Pages tab gets a **Back up** button per listed page and a "Kept copies"
  table with **Restore** (confirm dialog).

Production effect: Supabase rows grow (~10 per changed page, HTML each);
Blogger reads on backup; a restore is a Blogger page write.

Recovery plan:

- Undo a restore: the `before-restore` copy is in the same list — restore it
  back (it is the newest copy before the restore).
- Remove the feature's data: delete rows with `collection = blogger_page_backup`
  and `collection = blogger_page_backup_body` in `cc_records` (SQL Editor:
  `delete from cc_records where collection in ('blogger_page_backup','blogger_page_backup_body');`).
  Nothing else references them.
- Roll back code: redeploy the previous build; existing copies stay inert.
- Cap the growth: raise pruning by changing `BACKUP_KEEP` (default 10).

### A3. Documentation (no production effect)

- `README.md` (Blogger Automation: delivery log, page copies, Pages tab row).
- This manifest, `blogger-priority-workboard.md`, `production-cutover-checklist.md`
  (recreated — the previous session's copies were lost with its workspace).

Recovery plan: revert the commit.

### A4. Send-lock hardening + missing lease table (found 2026-12-11)

- `api/blogger.js`: if the lease cannot be taken at all, the send now fails
  **closed** with the explicit code `send_lock_unavailable` ("nothing was
  sent … create the table concerns_locks") instead of a raw storage error;
  a failed backup-prune can no longer turn a successfully saved copy into a
  reported failure.
- `supabase/schema.sql`: adds the `concerns_locks` table definition that
  `api/_lock.js` has always expected. **Staged as text only — NOT executed.**

Why: a read-only probe of the production database on 2026-12-11 showed
`cc_records` present (with live data) but `concerns_locks` **missing** — so
every `lock.acquire()` fails today, which also affects the pre-existing
concerns cron (its lease step). Evidence: `to_regclass('public.concerns_locks')
= null`.

Recovery plan: the SQL in section B7 is one `create table if not exists`
(zero rows lost); rollback = `drop table public.concerns_locks;`. The code
part reverts with the commit.

---

## B. Changes that need approval BEFORE they run (nothing done)

| # | Change | Exact effect | Recovery |
|---|---|---|---|
| B1 | ~~**Deploy this branch to production**~~ — **DONE 2026-12-11**: PR #34 merged (`dd1801b`), Vercel `dpl_BREC56X8w2QeQHaD7ZXEHu67fLoB` READY/PROMOTED | new code live; no env var change was required | redeploy the previous deployment (Vercel → Deployments → `06de494` → Promote); no schema/data change to undo |
| B2 | **First production send of result e-mails** (`results_email_send`) | creates `EMAIL LOG`; e-mails actually go to students | unsending is impossible — so this stays behind a preview + explicit confirm, exactly as now; before running: preview must show the expected recipients only |
| B3 | **First production `blogger_run`** (page write) | pages updated/deleted; auto-copies start being kept | restore any page from its copy (A2); previous build can be redeployed |
| B4 | **First production `page_restore`** | overwrites one live page (its previous state is auto-copied first) | restore the `before-restore` copy |
| B5 | **Google writes staff already have** (QR pictures, `intake_save`, `results_save`, dates, photos) | workbook/Drive writes as before | the workbook keeps its own history (cells overwritten only per the existing rules); no change from this session |
| B6 | ~~Optional: Blogger cron~~ — **DECIDED 2026-12-11: HUWAG MUNA (deferred)** | would add a route + a `vercel.json` cron entry = deployment change — **will not be implemented unless re-requested** | n/a (not being done) |
| B7 | ~~**Create the `concerns_locks` table**~~ — **DONE 2026-12-11**: executed and verified (`to_regclass` returns the table, 0 rows, RLS on) | the lease table `api/_lock.js` needs; also un-breaks the pre-existing concerns-cron lease. Zero data written; no other object touched | `drop table public.concerns_locks;` — only transient lock rows are lost |

Not requested and not needed: staff passwords, Blogger author invitations,
student enrollment/login, new blog, permission changes (beyond B7), env-var
changes.

---

## C. Environment variables

**None added, none changed.** Everything new uses existing configuration
(`GOOGLE_OAUTH_REFRESH_TOKEN`, `BLOGGER_*`, `SUPABASE_*`, `CRON_SECRET`).

---

## D. Verification done this session (and what was not done)

Done: `node --check` on `api/blogger.js`, `js/blogger.js`, `js/apiClient.js`;
module-load smoke of the API route and evaluation of `js/blogger.js` in a vm.

**Not done (per instruction):** no test suite run, no new tests, no write
calls to Google/Blogger/Gmail/Supabase, no deployment, no migration executed,
no permission change, no page write, no e-mail. Existing suites
(`node --test tests/*.test.js`) stay **unrun by standing order (syntax checks
only)** — the changes were written to keep every existing assertion
(response keys are additive only; cell/tab semantics unchanged), but that is
an expectation, not a result; say so plainly if you ever reopen that gate.

Read-only evidence gathered (2026-12-11, no secret values shown): Vercel
production env **names** present (Google OAuth client/secret/refresh,
sender, service-account JSON, Supabase URL/key, CRON_SECRET) with values
redacted; production runs base `06de494` (this code is not live); Gmail
profile = `management@actinst.com`; workbook `ACTI BLOGGER WORKBOOK`
readable (no `EMAIL LOG` tab yet); production Supabase has `cc_records`
with live data but **no `concerns_locks`** (→ B7).
