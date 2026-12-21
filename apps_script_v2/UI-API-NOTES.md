# Blogger Auto V2 — Developer Reference (`UI-API-NOTES.md`)

Technical reference para sa mga magme-maintain ng integration ng **Control Center `Blogger Auto V2` module (`js/blogger-v2.js`)** sa **Apps Script engine (`Code.gs`)** via **`/api/blogger-v2`**.
Para sa human-friendly Taglish setup at end-user guide, basahin ang **`blogger-v2-deliverables/SETUP-GUIDE.md`**.

---

## 1. File & Ownership Map

| File / Folder | Papel nito | Bawal galawin / paalala |
| :--- | :--- | :--- |
| `js/blogger-v2.js` | Single-file IIFE (~2,200 lines). Nagpoprotekto ng `window.ACTIBloggerV2 = { mount, unmount }`. 10 phase panels + persistent `sideToolsHtml`. | Huwag siyang IIFE-reappending muli mula sa mga `/tmp` draft files. Single delegated listeners sa mismong `state.root` (`click`, `input`, `change`). |
| `css/blogger-v2.css` | Estilo ng V2 UI (`bv2-*` class names, progress bar, modal, ticklists). | Loaded sa `dashboard.html` matapos ang `css/blogger.css`. |
| `api/blogger-v2.js` | Vercel serverless function sa `/api/blogger-v2`. Strict POST + same-origin check + `requireAdmin(req, "bloggerv2")` + 36 actions + `bv2_version` allowlist. | Client never sees `BLOGGER_V2_GAS_TOKEN` o `/exec` URL. Browser-supplied `token` stripped mula sa `payload` bago lagyan ng server `BLOGGER_V2_GAS_TOKEN`. |
| `js/app.js` | `MODULES` entry `{ key: "bloggerv2", label: "Blogger Auto V2", hash: "#/blogger-v2", svg: ... }` (**NO `prototype: true`!**), `hasModuleAccess` (`bloggerv2` o `blogger` permission), `titleMap`, `renderModule` dispatch + `window.ACTIBloggerV2.unmount()`, `renderBloggerV2(el)`, `HASH_TO_MODULE` (`#/blogger-v2`), `MODULE_TO_HASH` (`bloggerv2`). | **Huwag galawin ang `window.ACTIBlogger` o `js/blogger.js`!** Ipinapa-unmount din ng `app.js` ang parehong V1 at V2 kapag lumilipat ng menu. |
| `api/_lib.js` | `canAccessModule(user, "bloggerv2")` — tumatanggap ng `permissions.includes("bloggerv2")` o `permissions.includes("blogger")` (`*`/empty `permissions` at superadmins ay granted din; staff role ay hindi!). | Lahat ng layers (`hasModuleAccess` sa UI, `canAccessModule` sa `_lib.js`, `requireAdmin(req, "bloggerv2")` sa proxy) ay magkatugma! |
| `dashboard.html` | May `<link rel="stylesheet" href="css/blogger-v2.css">` at `<script src="js/blogger-v2.js"></script>` (na parehong nasa harap ng `<script type="module" src="js/app.js">`!). | — |
| `apps_script_v2/src/00_*.js` … `13_*.js` | Source modules (14 files) ng Apps Script engine (`Code.gs`). | Hindi pinapataya ng build na mag-edit ng compiled `Code.gs` nang direkta — palagi gamitin ang `build.py`. |
| `apps_script_v2/build.py` | Pinagsasama-sama ang `src/*.js` + embedded QR lib (`js/qrcode.js` MIT header preserved) + font outlines (`api/_qrfont.js` SIL OFL preserved) + `tab_specs.json` (23 tabs), `seeds.json` (136 `SCHOOLS` + 127 `COURSES`), `page_template.json` → `apps_script_v2/Code.gs`. | Copy ang output papunta sa `blogger-v2-deliverables/Code.gs` pag nagbago ang `src/` o deliverable build! |
| `blogger-v2-deliverables/` | Ang tatlong deliverable files para sa user: `Code.gs`, `appsscript.json` (7 scopes), `SETUP-GUIDE.md` (Taglish). | Keep `Code.gs` & `appsscript.json` synced sa `apps_script_v2/` (`cmp` check). |

---

## 2. IDs at Strict Write Boundaries

| Konstinta sa `CFG` (`src/00_config.js`) | ID | Read / Write policy sa engine |
| :--- | :--- | :--- |
| `V2_SS_ID` | `1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY` | **ONLY spreadsheet written by Sheets API** (`assertOwnTab` guard). Hindi nagde-depend sa `getActiveSpreadsheet()`. |
| `BLOG_ID_DEFAULT` | `7849997954804289339` (`acti-passers.com` / `https://www.acti-passers.com`) | Blogger v3 API (`list`/`get` sa preview; `insert` sa Create Pages; `PUT publish=false` sa Blogger Updates at Dates; `useTrash=true` sa 5A/5B Trash; opted-in permanent DRAFT delete sa 5A). |
| `INTAKE_SOURCE_DEFAULT` | `1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk` | **READ-ONLY (`SOURCE` tab, 30 cols A–AD, rich-text col O/Y links, skip legend rows)**. 0 cell writes sa external sheet na ito! |
| `MASTER_SOURCE_DEFAULT` | `18RkOjQvqMqAcZPD-YRymzCr8DNXgtOkoZqacVIWZ5C0` | **READ-ONLY (`PROGRAM` `GROUPS` col D + 7 cols mirror → V2 `PROGRAM`; `FOR BLOGGER` hints)**. `syncSource` **hindi** nito sinusuportahang hinahalo ang V2 `SCHEDULE`. |
| `UPDATES_SOURCE_DEFAULT` | `16ZFhm3XXFxmmr8VX6P71CfHkBEYRGGtV81yRQ1EvCS8` (`Sheet1`) | **READ-ONLY** (para sa Blogger Updates `source = "16ZF"` — **hindi hinihipo ang `16ZF` col G**!). Hindi ito binabasa ng `syncSource` — `syncSource` ay para sa `1Yzru0` at `18Rk`! |
| `QR_FOLDER_DEFAULT` | `135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5` (`QR UPLOADING` Drive folder) | 600×600 PNG QR uploads dito (`createQr`); reuse ng `qrFileId`. |
| Auto-created folders | `ACTI V2 Page Backups`, `ACTI V2 ID & Cert Lists` | Private folders sa Drive ng deployer — para sa Phase 5A `.html` backups at private `.xlsx` backup copies. |

`CFG.WORK_BUDGET_MS = 25 * 1000` (~25s per chunk → `done: false, nextCursor`).
Proxy timeout sa `postToGas` ay `52,000` ms (`AbortController`); `vercel.json` `functions["api/blogger-v2.js"].maxDuration = 60`.

---

## 3. Transport & `runAction` / `guardedApply` Mechanics

- Lahat ng tawag mula sa browser ay papunta sa **`fetch("/api/blogger-v2", { method: "POST", credentials: "same-origin", body: JSON.stringify({ action, ...params }) })`** (`callGs`).
- `callGs` ay parse ng JSON text. Engine responses (kabilang ang `ok: false` / `needConfirmText` / `needsPreview` / `missingConfig`) ay ibinibigay ng proxy sa **HTTP 200** para i-render ng `resultHtml` sa tamang banner style sa halip na network exception sa UI.
- `runAction(cfg)` cursor auto-chain:
  - Sumusunod kapag **`lastRes.ok === true && lastRes.done === false && lastRes.paused !== true && lastRes.nextCursor != null`** — magpapasa ng `cursor: lastRes.nextCursor` verbatim (`params` ay pareho sa lahat ng chunks at `cursor` lamang ang dinadagdag).
  - Hinto kapag **`!state.active`** (tinatawag ng `unmount()`) o **`state.cancelRun`** (`stopRun` button / `unmount()`), o kapag `done !== false` o `paused === true`!
  - Ipinupuno nito ang `cfg.slot` (`outBox(slot)` element na `#bv2Out_<slot>`) sa pamamagitan ng `storeResult`, pagkatapos ay tinitawag ang `cfg.afterDone(lastRes)`.

### `guardedApply(opts)` (para sa mga `TRASH N`, `UPDATE N`, at `SEND N` typed confirms)
1. Holds `state.busy = true` muna habang nagpo-probe. `baseP = Object.assign({}, opts.baseParams || {})` (`applyDates`/`applyDeleteFailed`/`applyGuardedTrash` ay `baseParams: {}` dahil sa server-side locks kumukuha ang mga ito! Sa `sendEmails` ay `baseParams: { selectedFailedRows: selRows }`).
2. Tawag sa `callGs(opts.action, baseP)` — **walang `typedConfirm`** (0 mutations/0 sends sa engine — refusal muna bago work!).
3. Sinusuri ang `extractPhrase(probe, opts.fallbackPhrase)` (mula sa `probe.expectTextForUi` o `TRASH \d+` / `UPDATE \d+` / `SEND \d+` sa message/error).
4. Kung `probe.ok === false` na hindi `needConfirmText` at walang natagpuang bagong phrase → `storeResult` ng probe error.
5. Kung default `blockZero !== false` at tumugma ang phrase sa `/ (?:0)$/` (`TRASH 0` / `UPDATE 0` / `SEND 0`) → **`putLocalMsg("0 items ...")` — walang confirm modal, walang execution!**
6. Kung maayos → `confirmDialog({ requireText: phrase, ... })` (OK button disabled hanggang exact typed match; `input` event ang nagti-trigger ng check!).
7. Sa OK → `runAction` sa totoong `opts.action` na may `params: { ...baseP, typedConfirm: phrase }` (at cursor auto-chain sa susunod na `apply*` chunks — sa server `if (!p.cursor && typedConfirm !== ...)` check kaya continuations after chunk 1 ay `cursor` na lang ang hawak!).

---

## 4. The 10 Views (`TABS`), Buttons (`btn(label, actKey, slot)` → `data-bv2-run`), `outBox` Slots, at Params

`VIEW_TABS` (nasa viewer `<select>` ng `sideToolsHtml`) ay ang **22 non-`START HERE` tabs** mula sa `tab_specs.json` (23 specs na less `START HERE` — may lowercase `maps`!). Iba iyon sa `TABS` (`10` `{key, label}` phase tab items para sa `.bv2-tabs` strip).

| View `key` | Panel label | `outBox` slots sa panel (`sideToolsHtml` slots `tlPause`, `tlResume`, `tlRunLog`, `tlTab` ay laging andiyan) | UI `data-bv2-run` keys → GAS Engine Action | Special param mapping notes |
| :--- | :--- | :--- | :--- | :--- |
| `setup` | Setup & Sync | `sHealth`, `sTabs`, `sRefs`, `sSync`, `sMaps` | `health` → `health`; `setupTabs` → `setupTabs`; `loadRefs` → `loadRefs`; `syncSource` → `syncSource`; `refreshMaps` → `refreshMaps` | Lahat ng 5 ay `{}` params. `health` = read-only checks + 1 row sa V2 `RUN LOG`, returns `{ pass: boolean, checks: [...] }` (UI renders `Health PASS` / `Needs Setup` badge!). `setupTabs` = non-destructive (missing tabs lang, blank row 1 headers lang, `@` text formats, missing SETTINGS keys lang). `loadRefs` = V2 `SCHOOLS` (2 cols, 136 seeds) & V2 `COURSES` (1 col, 127 seeds) only — hindi `maps`! |
| `poster` | Poster & This Week | `pPrev`, `pBuild`, `pTw` | `previewPoster` → `previewPoster`; `buildPoster` → `buildPoster`; `buildThisWeek` → `buildThisWeek` | Poster: `{ group, program, fromSource }` (`group: "ALL"` = lahat ng V2 `PROGRAM` `GROUPS` when `fromSource:false`; `fromSource:true` uses `program` scope on source records). `buildPoster` merges V2 `FOR POSTER` (17 cols A–Q, keeps existing `RESULT` Q at manual remarks — `SIGNATURE` removed from remarks!). `buildThisWeek`: `{ days (def 10), fromDate? }` → writes V2 `FOR POSTER (THIS WEEK)` 16 cols A–P (no `RESULT`!) from V2 `SCHEDULE` (`EXTENDED DATE` else `EXAM DATE`, clears A2:P only). Confirm dialog muna. |
| `phase2` | Phase 2 — Pages | `stPrev`, `stApply`, `stSync`, `crPrev`, `crApply` | `previewForBloggerList` → `previewForBloggerList`; `applyForBloggerList` → `applyForBloggerList`; `syncPages` → `syncPages`; `previewCreatePages` → `previewCreatePages`; `createPages` → `createPages` | FB List Apply uses **`state.lastPrev.fb`** (blocked if no Preview!). Params `{ group, program, fromSource }` (`group` blank → `ACTIVE_BATCH`, `"ALL"` = all groups). Merges V2 `STUDENTS` (33 cols) & V2 `FOR BLOGGER` (8 cols) preserving `PAGE ID`/`RESULT`/QR. `syncPages` `{ group ("ALL" default), program? }`. `createPagesParams` converts `program:"ALL"` → **`program:""`** (kasi `scopeFilterFn` ay `programCodeOf` filter — literal `"ALL"` ay 0 results!). `createPages` locks `state.lastPrev.cr` (incl. `mode: "DRAFT"` default / `"LIVE"`), `allowConsentOverride` overrides blank consent only (`DONT POST` laging held!). Uses `BV2_BLOG_IDX_CREATE` (LIVE+DRAFT index); surfaces `res.fatal`! Logo default `https://i.imgur.com/5L3LOXc.png`. |
| `qr` | QR Codes | `qrPrev`, `qrRun` | `previewQr` → `previewQr`; `createQr` → `createQr` | Params `{ group }` lang (`"ALL"`/`""` = all sa V2 `STUDENTS` na may `PAGE ID` at hindi `TRASHED`). 600×600 PNGs sa Drive `QR UPLOADING` (`135kJ6...`), updates V2 `STUDENTS` QR fields, reuses `qrFileId`! |
| `results` | Results | `rsPrev`, `rsImport`, `rtPrev`, `rtImport` | `previewResults` (UI key) → `previewResultsLink`; `importResults` (UI key) → `importResultsLink`; `previewResultsTab` → `previewResultsTab`; `importResultsTab` → `importResultsTab` | `resultsLinkParams`: `link` (when `resMethod === "link"`) OR `fileBase64`+`fileName` (nonblank base64 wins sa engine — decoded in GAS memory!). `MAX_UPLOAD_BYTES` sa browser picker = **2.5 MB raw** (~3.4 MB base64 < 4 MB proxy `readJson` cap). Scope fields: **`program`, `batch`** (NOT `group`! `""`/`"ALL"` = all batch), `passing` (75), `mode` (`"passers"` default; `"all"` marks in-scope absent-from-file as `FAILED` — Apply requires `ALL` typed confirm sa CC modal at nagdadala ng **`confirmAllText: "ALL"`**!), `addMissing` opt-in. Import link replays `state.lastPrev.rsLink` (Preview required!). Tab pair (`resultsTabParams`) reads V2 `RESULTS` (12 headers) at laging `mode: "passers"` (`resultsTabParams()` passes `"passers"`!). `RANK`/`QUIZ` tabs never used as failure source; `CERT NO.` formatted `@`. |
| `emails` | Result Emails | `emPrev`, `emSend` | `previewEmails` → `previewEmails`; special button `#bv2SendMailBtn` (`data-bv2-special="sendEmails"`) → `guardedApply` sa `sendEmails` | `previewEmails` `{ program, batch }` (`"ALL"`/`""` safe sa batch dito). Returns `mailHeldForUi: { p, b, counts, held: [...≤300], baseReadyCount }` at `mailSamples`, saves single-use `BV2_MAIL_LOCK`. FAILED = **HELD (checkboxes unticked by default, `state.mailTicks[row]`)** — unticked never sent; staff/shared/multi-name held; `BLOCKED` (kulang sa `EMAIL PROGRAMS`/`EMAIL INSTITUTES` details gaya ng `CFAS`/`QB&XA` habang `readyForEmails: false`) NEVER sent! Button enabled lang kung `!state.busy && state.mailHeld && mailFormMatchesLock()` (`form.mailProgram + "|" + form.mailBatch === state.mailLockFormKey`) at `(baseReadyCount + mailTickCount) > 0`. `sendEmails` probe → `SEND N` (`selectedFailedRows` intersect sa `lock.heldRows` + `lock.baseReadyRows`) → `MailApp` send via `cursor` chain (`typedConfirm` sa unang chunk lang!). On `done: true`, server `spDel("BV2_MAIL_LOCK")` AND UI clears `state.mailHeld`/`mailTicks` para mag-disable ang button until fresh Preview! |
| `bu` | Blogger Updates | `buPrev`, `buRun` | `previewBloggerUpdates` → `previewBloggerUpdates` (`dryRun` handled by engine per action — GAS router calls `actionBloggerUpdatesPlan` `p.dryRun`), `applyBloggerUpdates` → `applyBloggerUpdates` | Sources: `16ZF` (`wantProg = programCodeOf(p.program || ACTIVE_PROGRAM || "CSA")` — **walang `program:"ALL"` o `"ACTIVE"` na ipinapadala**! `buProgram` dropdown choices = `"ACTIVE"` or `ALL_PROGRAMS` codes only; sa `buParams` kapag `ACTIVE` ay hindi nagpapadala ng `program` key! `batch` unused for `16ZF`). `STUDENTS` (`wB = text(p.batch)` — walang `"ALL"` check kaya sa UI `batch` `"ALL"` ay pinipinalitan ng **`batch: ""`**! `program` when `"ACTIVE"` → `""`; optional `allWithCert` flag; `FAILED` sa V2 `STUDENTS` skipped!). `BLOG UPDATES` (`mode: "pending"` default skips col K `STATUS = UPDATED`; `program` filter unused dito!). Options: `nameSource` (omitted/`""`/`"reg"` = clean reg default; `"16ZF"` opt-in only), `cleanInnerName` (default `true`), `cleanTitle` (`true`), `syncStudents` (`true` — V2 `STUDENTS` cols 11–12 lang, never `16ZF`!), `allowStuPhotoFallback` (**`false` default!** `photoStu2x2` V2 STUDENTS photo fallback skipped unless ticked; `photoFolderUrl` folder matching skips `DONT POST` files at ambiguous matches reported only!), `photoFolderUrl` (optional). Apply replays `state.lastPrev.bu` (`BV2_BU_LOCK` & matching `source` sa server!). `PUT` `{title, content}` `publish=false` (keeps slug, publish status, `5L3LOXc` logo, at SINCE/VALID UNTIL/DATE OF MEMBERSHIP!). `UPDATES IMPORT` tab = reference view only, hindi engine source. |
| `dates` | Blog Dates | `dPrev`, `dRun` | `previewDates` → `previewDates`; `applyDates` → `applyDates` (via `guardedApply`) | `datesParams()` `{ program?, batch?, since?, validUntil?, pageIdsText? }`. `datesProgram` dropdown choices = `""` (`ACTIVE_PROGRAM`) o specific codes (walang `"ALL"` option — `planDatesTargets` walang `"ALL"` handling sa `program`!). `datesBatch` allows `"ALL"` (guarded sa `planDatesTargets`!). Kapag `since` naka-set: kung `validUntil` blanko → auto `addYears(since, 2)` leap-clamped; `validUntil` is sent lang kung may `since` sa form! Kapag `since` blanko → lookup sa V2 `BLOG DATES` row (default data rows ay **BLANK** → `ok:false` + tab link!). Params name is **`validUntil`** (not `until`). Manual `pageIdsText` bypasses program/batch scope for target pages (dates still from `since` o `BLOG DATES`!). `previewDates` saves `BV2_DATE_LOCK` & `summary.pagesInExactLockedScope` → lock `{ count, phrase: "UPDATE " + count }` → apply `typedConfirm = "UPDATE " + N` (blocks `UPDATE 0`). `replaceDatesOnly` + `publish=false` + post-verify same URL! |
| `phase5` | Phase 5 — Trash | `fPrev`, `fRun`, `gPrev`, `gRun` | `previewDeleteFailed` → `previewDeleteFailed`; `applyDeleteFailed` → `applyDeleteFailed` (via `guardedApply`); `previewGuardedTrash` → `previewGuardedTrash`; `applyGuardedTrash` → `applyGuardedTrash` (via `guardedApply`) | **5A (`fPrev`/`fRun`)**: V2 `STUDENTS` `RESULT === "FAILED"` with grade `< passing` (default 75; missing grade excluded unless `allowMissingGrade`). Params `delFailParams` `{ group, program: "" when "ALL", allowDrafts: false default, allowMissingGrade: false default }`. Not `TRASHED`, `DRAFT` skipped unless `allowDrafts`. Preview `getPage` verifies; saves `BV2_DEL_LOCK` & `lockCountForUi`/`typedPhraseForUi` (`state.delFailLock`). Apply backups full HTML to private Drive `ACTI V2 Page Backups` FIRST (backup fail = skip delete!) → inner `NAME:` match verify → LIVE `useTrash=true` (opted-in DRAFT permanent delete) → trashes unused `qrIds` → `TRASH N` (`TRASH 0` blocked sa UI!). **5B (`gPrev`/`gRun`)**: numeric `pageIdsText` (`guardIdsText` required nonblank locally — split `/[\s,;]+/` on engine, numeric digits via `cleanIdDigits`), **LIVE only** (`previewGuardedTrash` saves `BV2_GUARD_TRASH` `ids`, returns `lockCountForUi: okList.length` & `typedPhraseForUi: "TRASH " + okList.length`), **skips `DRAFT` & not-found**, **NO `.html` Drive backup at NO QR trashing** — LIVE `useTrash=true` (`TRASH N` typed confirm; `TRASH 0` din ay blocked ng UI)! Deletes `BV2_GUARD_TRASH` lock on completion. |
| `phase6` | Cert & ID Lists | `cPrev`, `cExport` | `certCheck` → `certCheck`; `certExport` → `certExport` | `certParamsFromForm()` → `{ program: "" when "ALL", batch: "" when "ALL" }` (**NO `group` sent!** Kasi `computeCertPlan` may fallback na `(p.group && ...)` at wala siyang `"ALL"` string guard!). Passers: `RESULT === "PASSED"` o (not `PASSED`/`FAILED` & grade ≥ `PASSING_GRADE` SETTINGS default 75). `FAILED` excluded! `hasMissing` = blanko `CERT NO.` o contains `FOR UPDATE`. Checklist `data-bv2-certrow` (`state.certTicks[p.row] = !p.hasMissing` — set before `resultHtml` renders!). `certExport` `{ kind: "certificate" | "membership", program: state.certUi.scope.program, batch: state.certUi.scope.batch, excludeRows (from `!certTicks`), confirmNameDiff: state.form.certConfirmDiff === true (never auto!), fillForIdList }`. Requires `confirmNameDiff: true` kapag may kasamang `hasDiff` (`confirmDiffRequired` error); engine refuses included rows na `missingCertNumbers`! Returns `{ ok:true, isDownload:true, fileName, base64, sheetName ("Certificate" widths `36,18` / "Membership" widths `26,26,26,18`), ... }` → **`downloadBlob(base64, fileName, mimeType)` sa browser `<a download>`** (HINDI nagbubukas ng Google Sheet tab!). Private `.xlsx` backup copy din sa Drive folder `ACTI V2 ID & Cert Lists`. `fillForIdList` fills V2 `FOR ID LIST` (12 cols). |

### Special buttons & non-`data-bv2-run` handlers (`onRootClick`)
- `data-bv2-special="sendEmails"` → `#bv2SendMailBtn` (gated by `mailFormMatchesLock()` + `!spBtn.disabled`).
- `data-bv2-special="reloadOptions"` → `loadOptions(false)` (Refresh status button).
- `data-bv2-special="stopRun"` → `state.cancelRun = true` (Stop after this chunk).
- `data-bv2-special="scrollRunLog"` → scrolls to tools/RUN LOG result box at nag-lo-load ng run log kung wala pang laman (`tlRunLog` cached sa `state.results`).
- `data-bv2-open-tab="<TAB_NAME>"` → ginagawang selected tab sa Tab Viewer (`viewerTab`), nagre-reset ng `viewerSearch` & `viewerPage = 0`, tinatawag ang `readTab` at nagso-scroll sa `#bv2ToolsArea`! (Iyan ang ginagamit ng mga shortcut buttons gaya ng "Open V2 `BLOG DATES` tab ↓" — **hindi ito nagbubukas ng bagong browser tab**!).
- `data-bv2-pick-mailprog="<CODE>"` → pinipili ang `mailProgram` sa form + marks `formTouched.mailProgram = true` + repaints mail chips!
- `data-bv2` generic controls sa `resultHtml`:
  - `data-bv2="certTickAllReady"` → sets `certTicks[p.row] = !p.hasMissing` para sa lahat + updates checkboxes.
  - `data-bv2="certTickNone"` → unticks all cert checkboxes & `certTicks = {}`.
  - `data-bv2="tabPrev"` / `data-bv2="tabNext"` → page ±1 (clamped `Math.max(0, ...)` on prev) then `HANDLERS.readTab()`.
  - `data-bv2="redownload"` (`data-slot="..."`) → re-downloads `state.results[slot].data.base64` via `downloadBlob` (walang bagong server call!).

### Slot-to-Panel Invariant (hinuhulugan nito ng aming script check!)
- Bawat `slot` na tinatarget ng `HANDLERS` (`runAction({ slot })`, `putLocalMsg(slot)`, `guardedApply({ slot })`) ay nare-render sa **`outBox("<slot>")`** ng tamang view panel (o ng `sideToolsHtml` para sa `tl*` slots)!
- 0 duplicate `outBox` slots sa loob ng iisang view (`phase2` ay meron `stPrev` at `crPrev` — iba-iba silang `id` (`bv2Out_stPrev` vs `bv2Out_crPrev`)).
- `restoreMainSlots()` (tinatawag matapos mag-switch ng view o mag-load ng `options` defaults) ay muling nag-e-render ng naka-save na result data sa kasalukuyang `outBox` kung meron — kaya hindi mawawala ang Preview tables kapag nag-navigate ang user sa ibang phase tab at bumalik!

---

## 5. Build, Test, Deliverables Sync Checklist

Pag nagbago ka ng engine (`apps_script_v2/src/*`) o kaya ay tina-tag ang source data (`seeds.json`, `tab_specs.json`, `page_template.json`):

1. `python3 apps_script_v2/build.py` → bumubuo ng `apps_script_v2/Code.gs`.
2. `cp apps_script_v2/Code.gs blogger-v2-deliverables/Code.gs` (`appsscript.json` din kapag nagbago scopes!).
3. Run checks:
   ```bash
   cp blogger-v2-deliverables/Code.gs /tmp/bv2_code_syntax.js && node --check /tmp/bv2_code_syntax.js   # huwag direktang `node --check file.gs`
   node apps_script_v2/test/final_verify.js     # 114 end-to-end assertions, 0 external sheet writes!
   node --test tests/blogger-v2-ui.test.js tests/blogger-v2-route.test.js tests/admin-permissions-ui.test.js
   node --test tests/*.test.js                  # full CC regression suite (863+ tests)
   ```
4. Siguraduhing `Code.gs` at `appsscript.json` sa `blogger-v2-deliverables/` ay identical sa `apps_script_v2/` (`cmp` check).
