# Blogger Priority Workboard

Topic: **Blogger pages, QR, workbook sync, scheduler, and the existing result
e-mail with member password — finished as one topic.**

Branch: `arena/3d62e5e2-controlcenter` · base `76b1fc0` (= `origin/main` at
the start of this session) · last updated: 2026-12-12.

## How to read the status

| Status | Meaning |
|---|---|
| **committed** | in the code at the base commit; reviewed this session, not re-tested here |
| **added** | written this session (local, uncommitted); syntax-checked and load-checked **only** |
| **unverified** | code exists but has never been run against the live Google/Blogger side |
| **needs approval** | must not run in production until the change + recovery plan is approved |
| **lost** | existed only as uncommitted work in a previous session and is not in this checkout |

## Honest starting point (this session)

- The branch is **clean** at the base commit. The "many local uncommitted
  changes" of the previous session (branch `arena/c4999e60-controlcenter`) are
  **not in this checkout** — that workspace is gone, and no such branch exists
  on the remote. Everything staged there (secure access, Google connection,
  worker, member privacy review, result-email flow) is **lost** as a diff.
- `docs/blogger-priority-workboard.md`, `docs/production-change-manifest.md`
  and `docs/production-cutover-checklist.md` did not exist either; they were
  recreated this session from the actual repository state.
- Nothing this session ran against Google, Blogger, Vercel or e-mail. No test
  suite was run (per instruction); only `node --check` and module-load checks.

## Finding 2026-12-11 — `concerns_locks` is missing in production (staged fix, approval needed)

A read-only probe of the production Supabase project (`controlcenter`)
showed `cc_records` present with live data, but `to_regclass('public.concerns_locks')
= null`. Every `lock.acquire()` therefore fails in production today — which
means the result-e-mail send would fail **closed** (by design) and the
pre-existing concerns-cron lease step is affected too. Staged fix (not run):
the `create table` in `supabase/schema.sql` / manifest **B7** /
`docs/deploy-first-ops.md` step **M1**, plus an explicit fail-closed
`send_lock_unavailable` error in `api/blogger.js`. Rollback:
`drop table public.concerns_locks;`.

## 1. Blogger pages — committed, restore now implemented (unverified)

| Item | Status | Note |
|---|---|---|
| Preview / create / update / delete pages (`blogger_preview`, `blogger_run`) | committed | drafts by default; `publish` is an explicit choice; confirm required |
| Existing blog only — never creates a blog | committed | `BLOGGER_BLOG_ID` = acti-passers.com; API only calls `/pages` |
| Page template, dates from `BLOG DATES`/`SETTINGS`, poster or 2×2 picture | committed | |
| **Auto-copy before every update and delete** | **added** | best-effort; a failed copy never stops the run (silent by design) |
| **`page_backup` / `page_restore` / `?view=backups`** | **added** | restore = **page write** → needs approval before first production use |
| Restore read-back check | **added** | restore answers `readback: true/false`; the UI warns when it is false |
| Actual restore against the live blog | **unverified** | dummy backup/readback of the old session is gone too; first real restore must be watched |
| Old public pages possibly showing private details | open | see "Member privacy review" below — sweep before any publish |

## 2. QR — committed

| Item | Status | Note |
|---|---|---|
| Titles + QR pictures per batch (`batch_generate`), Drive folder, replace rules | committed | `QR_REPLACE_EXISTING` / `SETTINGS.QR_REPLACE_EXISTING` honoured |
| QR regenerated when a page address changes | committed | in `blogger_run` |
| Poster links (`batch_posters`) | committed | |
| Actually writing QR pictures to Drive | needs approval | Google write — first production run goes through the manifest |

## 3. Workbook sync — committed

| Item | Status | Note |
|---|---|---|
| Read/write the ACTI BLOGGER WORKBOOK as management@actinst.com | committed | 20 s read cache, invalidated after every POST |
| `FOR POSTER (THIS WEEK)` intake, `FOR BLOGGER`, `BLOG UPDATES`, `BLOG DATES`, `SETTINGS`, `LOG` | committed | |
| **New tab `EMAIL LOG` (delivery log)** | **added** | created on first send; nothing else in the workbook changes |
| Writes to the workbook/Drive in production | needs approval | staff-run actions; first runs listed in the manifest |

## 4. Scheduler — partially committed, cron is a proposal

| Item | Status | Note |
|---|---|---|
| In-page continuation: every long action is one request with a cursor/limit (`runLoop`, `detailsRun`) | committed | this is the scheduler that exists today |
| `Update Dates` tab (SINCE / VALID UNTIL / DATE OF MEMBERSHIP per batch) | committed | the date scheduler |
| Vercel Cron for Student Concerns | committed | `/api/concerns/cron`, daily |
| **A cron that continues pending Blogger work by itself** | **proposal only** | would change `vercel.json` = deployment change → not implemented, listed in the manifest for approval |

## 5. Existing result e-mail with member password — committed, hardened (added)

| Item | Status | Note |
|---|---|---|
| PASSED/FAILED templates per program, `EMAIL PROGRAMS` / `EMAIL INSTITUTES` | committed | |
| `EMAIL_APPEND_PASSWORD` puts the page password (Del123 rule or `SETTINGS`) in the e-mail | committed | password comes from `BLOG UPDATES` / rule / `SETTINGS`, in that order |
| Send once per row (`EMAIL STATUS` / `EMAIL AT`), "send again" is separate | committed | |
| **Lease `blogger_result_emails` — one send run at a time** | **added** | second run gets `send_in_progress` (409) |
| **Claim → send → close, three writes per run** | **added** | a crash can no longer leave a row that looks unsent |
| **Delivery log `EMAIL LOG` + reconciliation in the preview** | **added** | survives `Clear the results`; cleared rows stay "already sent (delivery log)" |
| Sending in production | needs approval | every send is an e-mail to students → manifest first |

## 6. The pages before the exam, and the clean-up after — added this session

The owner's model, in his own order: **step 1** is the list, the titles and
the **pages** (made early, because Blogger has a cool time and a ceiling of
300 pages), **step 2** is the results and the e-mail, **step 3** is the
clean-up of pages that already exist. A batch of 300 pages made on the day
the results come out is a batch that misses its deadline.

| Item | Status | Note |
|---|---|---|
| **`Prepare the pages (draft)`** — a draft page for every student of the batch, with no result needed | **added** | `blogger_run` with `prepare: true`; never publishes, whatever the tick says |
| `MEMBERSHIP NUMBER: FOR UPDATE` on a prepared page | **added** | the number is never guessed; a prepared page shows no grade (it keeps the template's `Updating…(%)`) |
| **Preparing is resumable** — a page that is already there is left alone | **added** | a run that stops halfway continues where it stopped |
| **`Creating - review if interrupted`** written before each POST | **added** | the row says a page is being made before it is asked for |
| **`Review - uncertain POST result; check Blogger`** when the answer is lost | **added** | 2 s between pages (`BLOGGER_PAGE_DELAY_MS`), never a blind retry; a refused POST (400/401/403/429) clears the mark and is tried again |
| A row marked Creating/Review is not touched by a machine | **added** | the preview says "look at the blog, then clear the remark" |
| **`Publish the drafts`** — its own button and its own question | **added** | a page that still waits for its certificate number is **not** published |
| **Fill in a prepared page** when the result arrives | **added** | cert. no. + grade + password from `CERT. NO.` of the results file / `FOR BLOGGER`; the page stays a draft until the publish step |
| **Delete the page of a failed student** | added (existing) | its own tick, counted separately in the preview and in the confirm |
| **Update Dates** | added (existing) | Preview → Change, per row, with `STATUS` in the `BLOG DATES` tab |
| **`Find the posters in Drive`** — program + batch + the link of the Drive folder | **added** | `posters_scan` / `posters_save`; the folder is the list, not a file of links |
| Posters matched by the **name on the file** | added (existing rule, now in step 3) | `CASTRO.png`, `MABELLE.png`, `CASTRO MABELLE.png` all find Mabelle Princess Castro; a short name is never a match (`LINY.jpg` does not land on `YSITA LINY O`) |
| **A poster uploaded again is the newer file of that name** | **added** | `modifiedTime` in the Drive listing; the older copy is reported under "replaced by a newer upload", never offered twice. Two *different* names that both fit stay a question for the staff |
| **The newest copy wins across the batch folders of one program** | **added** (2026-12-13) | The scan of a program folder walks the batch folders inside it, so the copy an older batch kept (CBLP BATCH 09, Oct 22) used to answer for a student whose newer poster sat in BATCH 10 (Dec 4) — and, when both names matched exactly, it won silently. The copies of one student are folded first, newest first, whatever folder they are in |
| **A newer export that spells one middle initial less is the same student** | **added** (2026-12-13) | `ABO, KHATRISSE JOY U..jpg` and `ABO, KHATRISSE JOY.jpg` are one person re-uploaded, not two people: `sameNameButInitial`. A name that differs by a whole word (`ABO KHATRISSE` vs `ABO KHATRISSE JOY`) is still a question for the staff, and a surname on its own (`ABO.jpg`) is never folded |
| **The middle initial is printed once** | **added** (2026-12-13) | 19 pages of CBLP 10 read "KHATRISSE JOY U. U. ABO" because FIRST NAME already ended in the initial (`Khatrisse Joy U.`) and MIDDLE NAME carried the whole name (`Untalan`). `displayName` keeps the initial that is already in the first name, drops a surname typed into the wrong box (`MA. SANTINA MALAYAS` + `Malayas` → `MA. SANTINA M. ABRAHAM`), and a page whose title still carries the doubled initial is still found by `findExistingPage` instead of being made a second time |
| **`no poster` is a warning, not a wall** | **added** | `blogger_preview` returns `missingPosters`; the scan lists who has none; the page uses the 2x2 and the run goes on (owner's choice) |
| A poster is only looked for among the **passers** | **added** | a student whose result is not saved yet is not a passer yet: this step waits for step 2 |
| **The staff approves each poster, one student at a time** | **added** | `poster_decide`; **Use this** approves, **Not this student** refuses. The decision is kept in `blogger_poster_decisions` (row + file id + who + when) |
| **A refused file is never used** | **added** | the student is listed under "waiting for a new poster" and her page keeps the 2x2. A re-upload is a **new file id**, so it is a new question and is asked |
| **Phase 1–4 is three slides, not a pile of cards** | **done** (2026-12-13) | Phase 3 was six cards, each with its own read button: the values of the pages were read twice, the list of the batch was printed a third time, and three presses all led to the pages. Now each phase is a few cards whose heads **slide**: the head carries the count (`2 still without a poster`), the press opens it, and a fold is remembered. Nothing starts folded — a press nobody can see is a press nobody makes |
| **A middle initial is printed once, wherever it was typed twice** | **fixed** (2026-12-13) | `displayName()` already dropped the initial when the *middle* name began with the letter the first name ended in, but two boxes it never looked at still printed a doubled initial: the first-name box itself (`"Norjanah B. B."` + `Bangote`), and a middle box holding only a dash or a dot (`"."`, `"-."` → `KATRINA .. SALUDARES`, `ERIKA KAYE -. BARDINAS`). Both are one initial / no middle name now. Proven on the live pages: `norjanah-b-alimoding-cblp` (one initial in the address) carried `NORJANAH B. B. ALIMODING` until the run at 12:54 wrote it right |
| **What the page said before a run leaves the screen with it** | **fixed** (2026-12-13) | Every field line carries the page's own value (`now: NORJANAH B. B. ALIMODING`), read by the Preview. The run wrote the right name, but the line beside it went on showing the old one, and the Preview stayed "fresh" — so a page that was already fixed still looked broken, and pressing **Update Blogger** again would have written the same thing again. A run now drops the values card and marks the Preview stale, so the next look reads the pages as they are |
| **One copy of the results** | **done** (2026-12-13) | The two tables of a batch were printed in Phase 2 (under the press that had just written them), in Phase 3 and in Phase 4. Phase 2 answered with what it wrote and printed the tables again; Phase 3 printed them above the work. Now they are read in Phase 3, from the values the pages are made from, and in Phase 4, where the certificates are; Phase 2 names what it saved and nothing more |
| **A link pasted in the No poster box saves, or says why** | **fixed** (2026-12-13) | The press did nothing visible when Drive would not open the file: the save was refused and the screen looked the same. Now the address is cleaned out of whatever was pasted (`<a href>`, spaces, `&amp;`), a bare id is refused with the reason (it is not a link), and a file Drive will not open is a **question**: the same button reads **Save anyway**, writes it marked `CHECK LINK`, and the wait on the list stays open until a file Drive can open is saved |
| **A line leaves the waiting list when the poster reaches the page** | **fixed** (2026-12-13) | The line was settled by the save that wrote the link, so a poster pasted in the list (the `Posters` card of Phase 1) and only later written onto the page left a line waiting for a picture that was already there. A run now settles the lines of the students it left **with** the poster (`blanks.settled`), and the message says how many left |
| **The poster of a waiting student is pasted on the `NO POSTER` tab itself** | **added** (2026-12-13) | Every waiting line has a box and a **Save**: the Drive link is pasted there, and `posters_link` writes the four facts a scan would write (file id, name, folder, `READY`) to the student's row of `FOR POSTER` and settles that line. It sends the **line of the tab**, never the `ROW` column — the column is the student's row in `FOR POSTER` (`ROW` = 2 for a student on line 6), so the line is now kept apart from it in `row.line`, and `FOUND AT` goes to the line of the tab. A link Drive cannot read (`trashed`, not found) is refused with the link left in the box |
| **A line of the tab is not the student's row** | **fixed** (2026-12-13) | `ensureBlankTab` built `row = { row: i + 1 }` and then filled it from the headers; `headerKeyOf("ROW") === "row"` overwrote the tab line with the student's row. With the two lines of the demo adjacent nothing showed; with a blank line between them `settleBlanks` wrote `H20:J20` for a line on row 3 and `nextRow` appended far below. The tab line is `line`, the column is `row` |
| **The picture a phone can show sharp, in the shape of its own file** | **fixed** (2026-12-13) | Two faults, one symptom. The file was asked for at `=w400` and then put in a box fixed at `1200×630`: the tab on a phone is 440px and a retina screen asks for 880 device pixels, so a 400px file was stretched 2.2× — and a poster is 1080×1350, so `object-fit: contain` inside a television shape showed it 185px wide with 128px of white on either side. `DEFAULT_PHOTO_WIDTH` is 1200 now and the picture follows its own shape (`aspect-ratio`/`object-fit`/`height` are taken off the tag, not only overridden, so a page written before this rule is healed too) |
| **A page whose picture is at the old width is written again, once** | **fixed** (2026-12-13) | The page check compared the two links with the normalizer, which calls `=w400` and `=w1200` the same file — so raising the width alone would have healed **no existing page**. `photoWidthOf()` reads the `=w` of the link and `pageFieldsOf` compares it: the same face at the old size is one write, and the run after it says NO CHANGE |
| **The title is worked out from the name, not read from the stale cell of the tab** | **fixed** (2026-12-13) | `FOR POSTER (THIS WEEK)` keeps `TITLE NAME` and `bloggerPlan` preferred it (`row.titleName \|\| titleNameOf(row)`), so the cell written by the first run became the authority. A page whose title was wrong stayed wrong: the tab still says `KHATRISSE JOY U. U. ABO, CBLP` long after the doubled initial was fixed. The title is computed every time now; the run heals the page and the cell, and the **address is not moved** (a QR is printed with it) |
| **The name in the list is the truth; the tab is a cache** | **by design** | The three names that still read wrong on 199 rows (`MARK ANGELO CBLP BATCH 09 …`, `JERRYMEE CPS 38 …`, `JOHANA SAME ACCESS …`) are in the **register** (FIRST NAME holds the batch), not in `displayName`. Fixing the cell of `FOR POSTER` and running Update Blogger is enough — no code, and the address does not change when only the initial is dropped |
| **The name on a certificate carries the middle initial once; the ID has it in the middle-name column** | **fixed** (2026-12-13) | The exam list may put `U.` at the end of FIRST NAME while MIDDLE NAME is `Untalan`. Phase 4 used to print `Khatrisse Joy U. U. Abo`; now the certificate is `Khatrisse Joy U. Abo`, and the ID first-name column is `KHATRISSE JOY` with `UNTALAN` in its own column. Repeated initials in FIRST NAME (`Norjanah B. B.`) and a whole middle word repeated at its end (`Ma. Santina Malayas` / `Malayas`) are normalized too |
| **Phase 4 downloads say which program and batch they contain** | **fixed** (2026-12-13) | `cert_CBLP_10.xlsx` and `memb_ID_CBLP_10.xlsx` instead of a date-only name. If the chosen download includes multiple scopes, each unspecified scope is named `ALL` |
| **Saving a poster link does not write the blog** | **by design** | `posters_save` returns `pageNeedsUpdate`; the page is written by the **Update Blogger** run, which previews first. A change to a live public page still passes the approval gate (§5) |

What the staff see, in the owner's own words:

| Phase | Name | What it makes |
|---|---|---|
| 1 | **Blogger and QR** | the list, the titles, the QR pictures and the posters — and the **draft pages**, early, because Blogger has a cool time |
| 2 | **Results** | the results of the exam, from a file or a link (no e-mail) |
| 3 | **Update Blogger** | the pages filled in, the posters from Drive, the failed pages deleted, the dates, **Publish** |
| 4 | **Cert and ID list** | the two lists downloaded from the saved results |

The row of tabs above them is only **Batch · Email Templates · Setup**; every
older screen (Overview, Update Details, Passwords, Update Dates, Pictures,
Pages, Activity, Drafts) is under **Setup → Tools**, unchanged.

### What is still not true

- **`Prepare` has never been run against the real blog.** The tests prove the
  shape of the run (drafts, `FOR UPDATE`, no publish, a second run leaves the
  pages alone, a lost answer says Review) against a fake Google; the first
  real run is a person watching a batch of 3, not 300.
- The 300-page ceiling and the cool time of Blogger are the owner's
  experience, not something this code measures. The run makes at most
  `BLOG_RUN` (12) pages per call and the screen repeats the call; a batch of
  300 is 25 presses, or `limit` raised when the pacing has been watched once.
- A prepared page's QR keeps the draft address until the page is live; it is
  remade once at that moment (the QR is never pointed at a draft on purpose).

## Member privacy review (redone this session — previous review was lost)

What a **public passer page** shows by design: full name (in title and URL
slug), program, final grade, membership number (starts as `pending`), the page
password **in the page source** (documented: it only keeps casual visitors
out), the poster/2×2 picture, and the membership dates.

Findings:

1. The page password is derivable and visible (Del123 = first 3 letters of the
   last name + last 3 characters of the membership number, and the membership
   number is printed on the page). This is the existing, accepted design — it
   is not a credential for the Control Center and never was.
2. The Control Center itself needs **no student enrollment and no student
   login**: access is `requireAdmin` (session cookie, admin role), and the only
   student-facing link (concerns upload) is signed and expiring. Nothing in
   this topic changes that.
3. **Old public pages may still expose details that today's template no longer
   shows.** Before any page is (re)published, spot-check pages from
   `?view=pages` / the Pages tab. No publish runs without approval.
4. New storage added this session: page copies in Supabase
   (`blogger_page_backup`, `blogger_page_backup_body`) contain exactly what the
   page shows — reachable only through the admin route, same access as the
   audit trail. The `EMAIL LOG` tab holds e-mail addresses, programs, results
   and subjects — visible to whoever the workbook is shared with
   (management@actinst.com as Editor), no wider.
5. No staff passwords and no Blogger author invitations are requested anywhere
   in this work; the connected account stays management@actinst.com.

## What is NOT claimed

- Not deployed. Not migrated. No permission change made. No page written, no
  e-mail sent, no Google write performed this session.
- Not "tested": the existing suites were not run this session; only syntax
  and load checks were done on the changed files. The changes are designed to
  be additive and to keep every existing response shape, but they are
  **syntax-checked only** until a run of `node --test tests/*.test.js` is
  allowed and green.
- The production deployment branch, environment variables and the exact
  first-run steps are in `production-change-manifest.md`; the run order with
  approval gates is in `production-cutover-checklist.md`.
