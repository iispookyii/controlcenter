# Exam & Membership prototype — code review notes

**Review date:** 2026-12-20
**Unang review:** branch `arena/59535664-controlcenter` at `829486e` (read-only)
**Ngayon:** naka-port na ang prototype sa branch ng session (`arena/515fd9af-controlcenter`), may buong stylesheet at bundled Poppins. Wala pa ring production deploy, walang binago sa Google/Vercel settings.

---

## 1. Ano ang nasa code

Ang feature commit `07381e9` ("Add Exam and Membership app test previews") ay 657 lines sa 16 files. Ito ang mga totoong bahagi:

| File | Ano ang laman |
| --- | --- |
| `js/applications.js` (369 lines) | Buong prototype: CSV/XLSX reader sa browser, `mapExamRoster()`, Exam admin + Student view, Membership admin + Student view, `renderCanva()`, dalawang PDF-sample modal, `mountStandalone()` |
| `css/applications.css` (3 lines) | View-switch, portal hero, membership sheet tweaks — **ito lang** |
| `preview/exam-membership.html` (27 lines) | Standalone demo page, may 3 nav buttons (Exam / Membership / Canva · Future) |
| `preview/server.py` (12 lines) | `python3 preview/server.py` → `0.0.0.0:8000`, `/` redirects sa prototype page |
| `tests/applications.test.js` (76 lines) | 5 tests: roster mapping, required columns, CSV parser, Phase 2 passer filter, "may Admin dashboard at Student view" |
| `js/app.js` (+15) | 3 bagong `MODULES` entries (`examapplications`, `membershipapplications`, `makecanvaposter`), titles, render routing, hash maps |
| `dashboard.html` (+2) | `<link>` sa applications.css, `<script>` sa applications.js |
| `api/auth.js` (+1) | Idinagdag ang branch host sa allowed-host set para sa Google callback |
| `assets/fonts/*.woff2` (4 files) + `POPPINS-OFL.txt` | Locally bundled Poppins |
| `docs/exam-membership-applications.md` | Ang agreed scope (basahin hanggang dulo — ito ang source of truth ng intent) |

Wala pang backend: walang table, walang endpoint, walang Drive/Sheets/Gmail call. `js/applications.js` mismo ang nagsasabi nito sa header comment at sa banner ng bawat page ("TEST PROTOTYPE"). Tama ang paghiwalay: dalawang magkaibang permission key, dalawang magkaibang nav entry, at `Make Canva Poster · Future` ay hiwalay na module na "NOT CONNECTED" ang label.

---

## 2. Paano i-preview / i-review

### A. Pinakamabilis — standalone prototype page (walang login)

```
https://controlcenter-git-arena-59535664-controlcenter-iispookyii.vercel.app/preview/exam-membership.html
```

Bakit ito ang una: ang page na ito ay static file, kaya dumadaan sa `vercel.json` rule `/(.*\.(css|js|html|png|jpg|jpeg|svg|ico))` at **hindi** kailangan ng Google sign-in. Samakatuwid, hindi ito naaapektuhan ng `redirect_uri_mismatch` — makikita mo agad ang prototype kahit hindi pa naayos ang OAuth.

Dalawang caveat:

- Kung naka-on ang **Vercel Deployment Protection (SSO)**, hihingi muna ito ng Vercel login bago ang page (hindi Google, hindi Control Center account).
- Public static file ito: kahit sino na may link ay makakabukas. Safe lang dahil puro demo data — huwag itong gawing daan para sa totoong student data.

### B. Loob ng dashboard (kailangan ng Google sign-in)

Branch URL → pumili ng Google account → sidebar:

- **Exam Applications · Prototype** → `#/examapplications`
- **Membership Applications · Prototype** → `#/membershipapplications`
- **Make Canva Poster · Future** → `#/makecanvaposter`

Dito ma-iinspeksyon ang tunay na integration: nav entry, page title, permission gating (`hasModuleAccess`). Pero **ito ang parte na nababara ng `redirect_uri_mismatch`**: ang Preview sign-in ay gumagana lang kapag naka-register sa Google OAuth client ang `https://controlcenter-git-arena-59535664-controlcenter-iispookyii.vercel.app/api/google/callback`. Nakahanay na sa `api/auth.js` ang host na iyon, at branch-scoped ang `GOOGLE_OAUTH_REDIRECT_URI` sa Vercel — ang kulang ay ang registration sa Google Cloud mismo. Wala akong binago doon.

### C. Lokal (para sa mabilis na iteration)

```bash
python3 preview/server.py      # mula sa repo root
# buksan: http://localhost:8000
```

Puro static lang: walang API, walang auth, walang data. Ito ang tamang paraan kung CSS/layout ang babaguhin.

### D. PDF samples

Sa loob ng prototype, ang **"View sample exam PDF"** / **"View sample Membership PDF"** / **"Open sample PDF preview"** buttons ay nagbubukas ng modal; may **Print / Save as PDF** button (`window.print()` — hintayin ang `document.fonts.ready`). Ito ang dapat i-check kung tama ang itsura ng form bago magdesisyon sa final layout.

### Review checklist per screen

**Exam admin** — roster table, "Download CSV template", "Choose Excel / CSV" (browser-only parse, may message na "no data was sent or saved"), stats cards, tabs (Exam roster / Applications & PDF), status pills, PDF sample.

**Exam student view** — hero (demo email, ELIGIBLE · CFMA), summary cards, prefilled form na names lang ang editable, signature attach, consent checkbox, "Preview submission" → PDF modal. Tama ang lock behavior: email/program/batch/eligibility at ang natitirang profile fields ay `disabled`.

**Membership admin** — Passers from Phase 2 (PASSED lang, failed excluded), Membership queue, PDF sample, "Profile reuse proposal" callout. Tama na walang fee / bank / payment wording na inimbento.

**Membership student view** — hero (PASSED · PHASE 2), summary, PDF sample, "Student preview only" callout (malinaw na hindi totoong sign-in).

**Canva** — 3-step future flow, "NOT CONNECTED". Wala itong connection; mock/future lang talaga.

---

## 3. Findings

### 3.0 Ano ang nagbago sa branch na ito

| File | Pagbabago |
| --- | --- |
| `css/applications.css` | Mula 3 linya → buong stylesheet: page frame, banner, heading, stats, panels, tabs, tables, pills, alerts, callouts, student form, Canva grid, PDF paper, responsive breakpoints, print rules. May `@font-face` para sa bundled Poppins (400/500/600/700). |
| `js/applications.js` | `@font-face` na tugma ang ginagamit; ang stats, application list, student view at PDF samples ay galing na sa imported roster (`activeRoster()`), may `appx-row-error` badge kada row, Excel date serial → ISO (`excelSerialToIso`), `Intl` na petsa sa PDF, `mountAppxModal()` (Escape / click-outside / `body.appx-modal-open` para malinis ang print), `setExamRoster()` para sa file input at tests. |
| `tests/applications.test.js` | +3 tests: Excel date conversion, imported roster drives stats at student view, at CSS/font guard (bumabagsak ang test kapag may class na walang rule o nawawalang `@font-face`). |
| `preview/exam-membership.html`, `preview/server.py`, `assets/fonts/*` | Dinala kasama; walang binago sa behavior. |


### 3.0h C7 · Hiwalay na Drive folder kada module

| Item | Ano ang nangyari |
| --- | --- |
| Bago | Isang folder lang (`APPLICATIONS_DRIVE_FOLDER_ID`) para sa lahat. |
| Ngayon | `APPLICATIONS_EXAM_FOLDER_ID` at `APPLICATIONS_MEMBERSHIP_FOLDER_ID`; fallback ang `APPLICATIONS_DRIVE_FOLDER_ID`. Ang `503` ay **pinangalanan** na ang kulang na variable. |
| Bakit | May hiwalay nang folder sa Drive ang ACTI: “EXAM APPLICATION FILES” at ang membership folder. Hindi na kailangang paghalo-haluin. |
| Tests | Bagong test sa `applications-api.test.js`: per-type folder, fallback, at ang `503` na may tamang pangalan. |

### 3.0g C6 · Student portal sa `/student` (kapalit ng email confirmation)

| Item | Ano ang nangyari |
| --- | --- |
| Desisyon | Sa halip na email confirmation, **dashboard ng estudyante** — walang ipapadalang email, walang bagong external config, at nagagamit ang claim-code sign-in na naipatupad na. |
| Page | `student.html` + `css/student.css` + `js/studentDashboard.js`. Hiwalay na page (walang staff sidebar), reuses ang `css/applications.css` at ang PDF writer. |
| Ginagawa | Sign in (e-mail + claim code), sariling application, status sa salita, `LOCKED` na resulta, history, PDF download, name-correction form na may tamang estado (open / waiting / closed). |
| Hindi ginagawa | Walang record ng ibang estudyante, walang status/result control, walang submission, walang email. |
| Function | **Static lang** — walang bagong Serverless Function, kaya nananatiling 12. |
| Tests | `tests/student-dashboard.test.js` — 13: sign-in page, signed-in page, correction states, membership card, escaping, wording, failure messages, session expiry, endpoints, page wiring, PDF, `?sample=1`. |
| Review | `student.html?sample=1` — fictional records, walang form o download, may “Sample data” banner. |

### 3.0f C5 · Ang 13th function (hadlang sa deployment, natuklasan sa inspeksyon)

| Item | Ano ang nangyari |
| --- | --- |
| Sintomas | Ang Preview deployment ng branch (`dpl_qzdUrJsNuGpaWFrvF3YUL8suEJs4`, commit `293923f`) ay `ERROR`, pero "Build Completed" — walang code error. |
| Dahilan | `errorCode: exceeded_serverless_functions_per_deployment` — **Hobby plan: 12 lang** ang Serverless Functions kada deployment, at 13 na (`api/applications.js` ang pang-13). |
| Ayos | Inilipat ang `/api/bootstrap` sa `api/data.js` (parehong store at helpers, walang binagong logic); `vercel.json` `/api/bootstrap` → `/api/data.js`; tinanggal ang `api/bootstrap.js`. **12 na.** |
| Bunga | Walang production deploy na ginawa; ang susunod na push sa branch ang magpapatakbo ng bagong Preview, at iyon din ang kailangan para masubukan ang D. |

### 3.0e C4 · Student sign-in (item 1 ng backlog)

| Item | Ano ang nangyari |
| --- | --- |
| Claim code | `api/_student.js`: 8-character code (walang I/L/O/0/1), salt + SHA-256 lang ang naka-save; ipinapakita **isang beses** sa sagot na gumawa ng record; `reissueClaimCode` para sa bagong slip. |
| Session | `POST /api/applications/session` → HMAC token (8 oras), `Authorization: Bearer`; 8 maling code kada e-mail → `429` ng isang oras; `503` habang walang `STUDENT_SESSION_SECRET`. |
| Ano ang kaya | `GET /api/applications/me` (sariling record lang) at `PATCH` na `nameCorrection` lang. Status, decision, PDF at record ng iba → `403`; record ng iba → `404`. |
| UI | **Student sign-in** panel sa Student view ng dalawang module: e-mail + code, `SIGNED IN` + listahan ng sariling record, inline na name-correction form, `Sign out` (sessionStorage). Nakalagay pa rin ang `PROTOTYPE AUTH`/demo notes. |
| Claim internals | `publicRecord()`: walang `claimCodeHash`/`claimSalt` sa kahit anong sagot. |
| Tests | 2: API (sign-in, /me, sarili lang, 403/404/429, reissue, hash lang ang naka-save) at module (panel, sign-in, ask, sign-out, maling code). |

### 3.0d C3 · Storage ng PDF (Drive, opt-in)

| Item | Ano ang nangyari |
| --- | --- |
| Endpoints | `POST /api/applications/:id/pdf` (base64 → Drive) at `GET …/pdf` (link + `pdfHistory`). `503` kapag walang `APPLICATIONS_DRIVE_FOLDER_ID` — walang isinusulat; `400` kapag hindi `%PDF-` o lampas 1 MB; module permission kada record type. |
| UI | **Store PDF** button sa saved row; kapag may file na, **Saved PDF** link ang lumalabas; ang lumang file ay napupunta sa `pdfHistory` (max 5) at may history entry ang record. |
| Client | `uploadApplicationPdf()`, `applicationPdf()`, `pdfBase64()`, `storeRecordPdf()`. |
| Tests | 3: API (stubbed Drive, walang totoong request) at module (`pdfBase64` chunking, storage off/not configured, link sa row). |

### 3.0c C2 · PDF ng isang record (bagong gawain pagkatapos ng A–D)

| Item | Ano ang nangyari |
| --- | --- |
| PDF | `buildApplicationPdf()` / `downloadApplicationPdf()` / `pdfFileName()` sa `js/applications.js`, gamit ang `js/pdf.js` (walang bagong dependency). Nasa saved-records table ang **PDF** button; `ACTI-<TYPE>-<id>.pdf` ang pangalan; may applicant table, name-correction state, certification text, history at footer. Walang upload — browser lang. 2 tests. |

### 3.0b Susunod na batch (A–D)

| Item | Ano ang nangyari |
| --- | --- |
| A · Records API | Bagong `api/applications.js`: `GET` list (+`limit`, `total`), `GET :id`, `POST`, `PATCH`; naka-off hangga't walang `EXAM_MEMBERSHIP_API=on` (501 kung off), hiwalay ang permission ng exam at membership, may validation, 409 sa doble, at status transitions na hindi pwedeng lundagin. Nakakabit na sa admin screens: `js/apiClient.js` + `refreshSaved()` + panel na nagsasabi kung “switched off”, “walang saved record”, o “saved records”. Nakakabit na: `js/apiClient.js` (4 methods), `mountWithRecords()` sa dashboard, at panel na nagsasabi ng totoo (switched off / wala pang saved / saved). May **write path** na rin mula sa screens: “Save record” sa roster/passer row (POST) at Needs correction / Approve / Reject / Reopen / Mark resubmitted (PATCH, may note kada row), at History sheet mula sa `GET :id`. 9 tests sa `tests/applications-api.test.js`, 7 sa `tests/applications.test.js`. |
| B · Membership name correction | May "Name correction" form sa Student view at "Name corrections" table sa queue na may Approve/Reject; `proposeCorrection()` / `decideCorrection()` ang offline na lohika. **Tapos na ang backend:** `PATCH { nameCorrection }` at `PATCH { decideCorrection }` sa `api/applications.js`, nakasulat sa history, at lumalabas sa saved-records table bilang PENDING → APPROVED/REJECTED. Locked pa rin ang result; walang email. 5 tests sa dalawang file. |
| C · Draft PR | Buksan sa `main` bilang **draft** — walang merge. |
| D · Preview OAuth callback | Naidagdag ang branch host sa `api/auth.js` allowlist + test; ang manual na Google Cloud at Vercel na hakbang ay nasa `docs/oauth-preview-callback.md`. Walang binago sa Google project, client, o production env. |

### P1 — Ang prototype ay halos walang CSS — **NAAYOS**

`js/applications.js` ay gumagamit ng **53** `appx-*` / helper classes, pero **41** sa kanila ay walang kahit isang rule saanman sa repo. `css/applications.css` ay 3 linya lang at 12 classes lang ang sakop (view-switch, portal hero, summary, membership sheet tweaks). Wala ring `<style>` na ini-inject ang JS.

Mga klaseng walang style: `appx-page`, `appx-heading`, `appx-stats`, `appx-panel`, `appx-table`, `appx-table-wrap`, `appx-tabs`, `appx-btn`, `appx-pill`, `appx-status`, `appx-alert`, `appx-note`, `appx-import-footer`, `appx-form-grid`, `appx-modal`, `appx-modal-backdrop`, `appx-pdf-sheet`, `appx-pdf-grid`, `appx-pdf-brand`, `appx-pdf-watermark`, `appx-pdf-consent`, `appx-signature-*`, `lock-tag`, …

Dahil dito:

- Ang **standalone page** ay nag-link lang ng `css/applications.css` — walang `css/style.css` — kaya default browser look (serif text, plain buttons, walang layout, walang grid).
- Ang **PDF sample modal** ay `position: fixed` backdrop na walang rule → lalabas na parang normal na block ng text sa ilalim ng page, hindi parang PDF sheet. Sa puntong ito, **hindi pa rin makatarungang hukuman ang layout ng PDF samples** — ang nilalaman/fields ang ma-review, hindi ang itsura.
- Sa dashboard naman, may `css/style.css` (may basic table/button styles) kaya mas maayos ng kaunti — pero wala pa ring page/heading/stats/modal structure.

### P1 — Hindi gumagana ang Poppins sa prototype — **NAAYOS**

May bundled na `assets/fonts/poppins-latin-{400,500,600,700}.woff2` + OFL license, pero **walang `@font-face`** kahit saan, at ang standalone page ay hindi naglo-load ng Google Fonts. Resulta: fallback font ang lumalabas. Kontra ito sa naunang napagkasunduan (**Poppins ang font**) at sa claim ng `docs/exam-membership-applications.md` na "styled in Poppins using locally bundled font files".

Ang production mails at `css/style.css` ay may Poppins (Google Fonts import), kaya hindi ito problema sa ibang modules — prototype lang.

### P2 — Ang demo identity ay totoong super-admin email — **may solusyon na, desisyon pa rin**

`DEMO_STUDENT = { email: "actinst.admin@gmail.com", ... }` — iyon ang isa sa dalawang allowlisted production owners (README, "Main Admin"). Lumalabas ito sa Student view, sa PDF samples, at sa tests. Delikado sa review setting: puwedeng mapagkamalang totoong account, at kumakalat ang totoong address sa demo artifacts/screenshots. Mas malinis ang neutral demo address (hal. `demo.student@example.invalid`) — may `example.invalid` na gamit sa ibang demo rows.

**Ngayon:** hindi na kailangang mag-edit ng code para magpalit — `preview/exam-membership.html?demo=someone@example.invalid` (o `setDemoEmail()`), at may test ito. Default pa rin ang email na hiningi mo noon; sabihin lang kung gawing neutral ang default.

### P2 — Hindi sinusundan ng stats ang imported roster — **NAAYOS**

Sa `renderExam()`:

```js
const rows = importedExamRows.length ? importedExamRows : demoRoster;
const applicants = demoRoster.filter(row => row.status !== "No application");
```

Kaya pagkatapos mag-import ng bagong roster: tama ang bilang sa "Roster entries" at sa roster table, pero ang **Pending review** / **Needs correction** stats at ang buong **Applications & PDF** tab ay galing pa rin sa 3 demo rows. Sa isang review, magmumukhang "hindi nagbago ang import".

### P2 — Hindi lumalabas ang `rowError` sa table — **NAAYOS**

`mapExamRoster()` ay naglalagay ng `rowError` ("Invalid email", "Duplicate email/program/batch"), at sinasabi ng banner na "N row(s) need review" — pero **wala kahit saan sa table** na nagpapakita ng error sa mismong row. Ang tanging senyales ay ang kabuuang bilang. Dapat may row highlight/badge.

### P2 — Hard-coded sample values kahit may import

`CFMA`, `CFMA BATCH 42`, `15 February 2027`, `Certified Management Accountant`, `19 December 2026`, `"Demo · 2026-12-18"` — naka-hard-code sa Student view at PDF modal, hindi galing sa roster. Kaya kung CPS/NCB ang ini-import, CFMA pa rin ang nasa PDF. Para sa layout review OK, pero dapat malinaw ito sa reviewer (o ikuha na sa unang row ng roster).

### P2/P3 — XLSX import: Excel date cells — **NAAYOS** (may natitira pang detalye)

`parseXlsx()` ay kumukuha lang ng `v` value. Ang `2027-02-15` na naka-date format sa Excel ay naka-store bilang serial number (`46373`), kaya `46373` ang lalabas sa "Exam date" column. Wala ring:
- `t="str"` (formula result) support,
- iba pang worksheet (unang sheet lang — tama para sa roster, pero dapat sabihin sa hint),
- `.xls` (tama na tanggihan, malinaw ang error).
- **Naayos:** tinatanggap na ang `t="b"` (TRUE/FALSE) at `t="e"` (error cell); ang tinatanggap na tab ay ang may roster headings (`pickRosterSheet`), kaya hindi nababara ng cover tab; may tests para sa `sheetPathFor()`, `firstSheetWithData()`, `rosterSheetScore()` at `pickRosterSheet()`.

CSV path ay maayos: quoted commas, escaped quotes, embedded newlines — may test.

### P3 — Bakit nakalusot ang CSS/font gap — **NAAYOS**

Ang 5 tests ay logic-level: `mapExamRoster`, `parseCsv`, `sampleMembershipPreview`, at regex sa `innerHTML` string. Walang test na nagsasabing (a) may base stylesheet ang standalone page, (b) may `@font-face` ang bundled fonts, o (c) may rule ang bawat ginagamit na class. Isang maliit na test (hal. bawat `appx-` class sa JS ay may rule sa CSS, at `exam-membership.html` ay may `<link>` sa `style.css`) ay sasalo nito.

### P3 — Permission separation: OK, may isang detalye

- Dalawang magkaibang key (`examapplications`, `membershipapplications`) — magkahiwalay ang permission, kaya puwedeng bigyan ng Exam-only ang isang admin. ✔
- Staff na walang admin record: `hasModuleAccess()` returns false → hindi lumalabas sa sidebar at "You do not have permission…" kung direktang pumasok sa hash. ✔
- Detalye: automatic na lumalabas ang 3 bagong menu sa permission matrix ng lahat ng admins (galing sa `MODULES`). **Naayos:** may `prototype: true` na flag na naglalagay ng maliit na **prototype** tag sa tabi ng label sa dalawang matrix (Add Admin at Edit Permissions), at may test.
- Walang server-side allowlist ng permission keys sa `api/admins.js` — kaya ang isang typo ay "tahimik" lang na walang epekto (hindi ito bug ng feature na ito, pero alam dapat).

### P3 — Ilang maliliit na bagay

- `preview/server.py` ay bind sa `0.0.0.0:8000` — **naidagdag na sa `.vercelignore`** (ang `preview/exam-membership.html` ay nananatiling deployed para mabuksan ng reviewer).
- `api/auth.js` ay may hard-coded na host per branch. Functional, pero kada bagong preview branch ay may dagdag na linya sa `api/auth.js` — pansamantala itong listahan; dapat may plano para linisin.
- `renderExam()`/`renderMembership()` ay nagre-render buong `innerHTML` kada click — OK para sa prototype; sa production, kailangan ng state na hindi nawawala (hal. ang `formDraft` ay module-level, kaya nananatili — mabuti).
- `showPdfPreview()` ay naglalagay ng signature data URL sa `<img src>`; `<img>` ay hindi nagpapatakbo ng script, kaya walang XSS path doon. Ang `esc()` ay ginagamit sa lahat ng interpolated values na tiningnan ko. ✔

---

## 4. Ano ang kailangan bago maging tunay na feature

1. **Decision list para sa Membership**: official form wording, field list, fees/payment conditions, bank-account display rule, final PDF layout, at kung ang "Membership ID" ay hiwalay na workflow (ayon sa docs, mukhang oo).
2. **Backend**: table/endpoint para sa application record (isang record kada student+program+batch), PDF storage link, at audit ng corrections. Draft-behavior na nasa docs: submitted = read-only, reopen lang kapag `Needs correction`, isang confirmation email kada submission.
3. **Import hardening**: Excel date conversion, `t="str"`, duplicate detection na hindi lang email+program+batch, at server-side validation (huwag umasa sa browser parse).
4. **Permission UI**: itago pa ang prototype modules sa production permission matrix hangga't hindi approve.
5. **CSS + Poppins** bago ang susunod na visual review — kung hindi, ang lahat ng susunod na feedback ay tungkol sa layout na hindi pa naman talaga ginawa.

---

## 5. Ebidensiya

Bago ang pagbabago (branch `arena/59535664-controlcenter`):

```
node --test tests/applications.test.js   →  5 tests, 5 pass, 0 fail
node --test tests/*.test.js              →  733 tests, 733 pass, 0 fail  (53.6 s)
```

Pagkatapos ng trabaho sa branch ng session:

```
node --test tests/applications.test.js      →  27 tests, 27 pass, 0 fail
node --test tests/applications-api.test.js  →  14 tests, 14 pass, 0 fail
node --test tests/student-dashboard.test.js →  13 tests, 13 pass, 0 fail
node --test tests/concerns-routes.test.js   →   3 tests,  3 pass, 0 fail
node --test tests/*.test.js                 →  786 tests, 786 pass, 0 fail
```

Class coverage — bago (`arena/59535664-controlcenter`):

```
classes used in HTML: 53
classes styled in css/applications.css: 12
missing style rules: 41
```

Class coverage — ngayon (branch ng session):

```
classes used in HTML: 54
classes styled in css/applications.css: 58
missing style rules: 0
@font-face blocks: 4   (400 / 500 / 600 / 700, bundled woff2)
```

Live preview habang tumatakbo ang `python3 preview/server.py`:

```
/                                     200 text/html
/preview/exam-membership.html         200 text/html
/css/applications.css                 200 text/css   22,130 bytes
/js/applications.js                   200 text/javascript
/assets/fonts/poppins-latin-400.woff2 200 font/woff2
```
