# Production Change Manifest

**STATUS: NOT DEPLOYED · NOT APPROVED · NOT TESTED — for review only.**
Nothing on this page has been executed; every item waits for explicit
approval before it runs (see `production-cutover-checklist.md` for the order).

Every change that touches production, listed with its **exact effect** and its
**recovery plan**.

Branch: `arena/440821e7-controlcenter` · base `06de494…` (= `origin/main`) ·
updated 2026-12-11.

---

## A. Code changes in this session (local, uncommitted — NOT in production yet)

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

---

## B. Changes that need approval BEFORE they run (nothing done)

| # | Change | Exact effect | Recovery |
|---|---|---|---|
| B1 | **Deploy this branch to production** (Vercel; production branch setting or merge to `main`) | new code live; no env var change required (all new behaviour works with existing variables) | redeploy the previous deployment (Vercel → Deployments → previous → Promote); no schema/data change to undo |
| B2 | **First production send of result e-mails** (`results_email_send`) | creates `EMAIL LOG`; e-mails actually go to students | unsending is impossible — so this stays behind a preview + explicit confirm, exactly as now; before running: preview must show the expected recipients only |
| B3 | **First production `blogger_run`** (page write) | pages updated/deleted; auto-copies start being kept | restore any page from its copy (A2); previous build can be redeployed |
| B4 | **First production `page_restore`** | overwrites one live page (its previous state is auto-copied first) | restore the `before-restore` copy |
| B5 | **Google writes staff already have** (QR pictures, `intake_save`, `results_save`, dates, photos) | workbook/Drive writes as before | the workbook keeps its own history (cells overwritten only per the existing rules); no change from this session |
| B6 | ~~Optional: Blogger cron~~ — **DECIDED 2026-12-11: HUWAG MUNA (deferred)** | would add a route + a `vercel.json` cron entry = deployment change — **will not be implemented unless re-requested** | n/a (not being done) |

Not requested and not needed: staff passwords, Blogger author invitations,
student enrollment/login, new blog, permission changes, DB migrations.

---

## C. Environment variables

**None added, none changed.** Everything new uses existing configuration
(`GOOGLE_OAUTH_REFRESH_TOKEN`, `BLOGGER_*`, `SUPABASE_*`, `CRON_SECRET`).

---

## D. Verification done this session (and what was not done)

Done: `node --check` on `api/blogger.js`, `js/blogger.js`, `js/apiClient.js`;
module-load smoke of the API route and evaluation of `js/blogger.js` in a vm.

**Not done (per instruction):** no test suite run, no new tests, no network
calls to Google/Blogger/Gmail, no deployment, no migration, no permission
change, no page write, no e-mail. Existing suites (`node --test tests/*.test.js`)
should be run once before B1 — the changes were written to keep every existing
assertion (response keys are additive only; cell/tab semantics unchanged), but
that is an expectation, not a result.
