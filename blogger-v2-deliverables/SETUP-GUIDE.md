# Blogger Auto V2 — Taglish Setup & User Guide

**Control Center menu:** sidebar item na **`Blogger Auto V2`** (`#/blogger-v2`) — **hindi prototype**, tunay na menu!
**Blog na ginagamitan:** **`acti-passers.com`** (`https://www.acti-passers.com`, Blogger ID **`7849997954804289339`**).
**V2 Google Sheet mo ("ACTI BLOGGER V2"):** **`1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY`**.

---

## 0. Paano gumagana ang bagong sistema (1 minuto basahin)

1. **Control Center ang Front-End (UI sa browser mo):**
   Sa sidebar ng Control Center may bagong menu na **`Blogger Auto V2`** (`#/blogger-v2`). Dito mo makikita ang **10 phase tabs** (Setup, Poster, Phase 2 Pages, QR, Results, Result Emails, Blogger Updates, Blog Dates, Phase 5 Trash, at Cert & ID Lists), mga Preview tables, checkboxes, progress bar, at mga confirmation modal. Ginagamit nito ang `js/blogger-v2.js` at `css/blogger-v2.css`.
   > Ang lumang menu na **`Blogger Automation`** (`#/blogger` at `js/blogger.js`) ay **hindi ginalaw** — buhay pa rin siya at magkahiwalay sila.

2. **Control Center Vercel Serverless Proxy (`/api/blogger-v2` → `api/blogger-v2.js`):**
   Sa halip na ang browser mo mismo ang mag-CORS sa Google, ang browser ay tumatawag lang sa **same-origin relative URL na `/api/blogger-v2`** (kaya walang CORS error!). Ang Vercel server ang nag-i-attach ng secret token (`BLOGGER_V2_GAS_TOKEN`) at nagfo-forward ng `POST` papunta sa Apps Script `doPost` (`fetch` timeout ng proxy ay 52s, `maxDuration` sa `vercel.json` ay `60s`, bagay sa ~25-second work budget ng bawat chunk ng engine). Lahat ng 36 engine actions (+ `bv2_version` handshake) lang ang nasa **action allowlist** ng proxy.

3. **Google Apps Script Web App ang ENGINE (`Code.gs` sa V2 Sheet mo):**
   Ito ang mismong nagsasagawa ng Sheets read/write (V2 workbook lang!), Blogger v3 API calls, **Drive QR PNGs** (600×600), `.html` backups bago mag-trash, `.xlsx` parsing/writing, at **`MailApp` emails**. Bawat chunk ay tumatagal lamang ng ~25 seconds (`WORK_BUDGET_MS`) bago magbalik ng `{ done: false, nextCursor }` — at ang browser ng Control Center ang awtomatikong tumatawag ng sunod-sunod na chunks gamit ang progress bar!

---

## 1. Workbooks, IDs, at mga "Lahat Read-Only Lamang" na Sheets

| Purpose | ID / URL | Ginagawa ng Engine |
| :--- | :--- | :--- |
| **V2 Workbook (ACTI BLOGGER V2)** — sariling workbook mo | **`1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY`** | **Dito lang nagsusulat sa mga Sheets** (`1xaW...` — may `assertOwnTab` guard bago mag-write at hindi ito umaasa sa `getActiveSpreadsheet()` kaya safe kahit anong active spreadsheet nasa script!). |
| **Blogger Blog: `acti-passers.com`** | ID **`7849997954804289339`** (`https://www.acti-passers.com`) | `GET` pages sa preview/read, `POST` insert sa Create Pages, `PUT` sa Updates (`publish=false`) at Dates (`publish=false`), at `useTrash=true` para sa mga inaprobahang Trash actions. |
| **ACTI Registration Intake (`1Yzru0`)** | `1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk` (`SOURCE` tab — 30 cols A–AD; rich-text links sa col O at col Y ay kinokonsidera; mga legend rows ay nini-skip) | **STRICTLY READ-ONLY!** Nililista/nire-read lang sa `openById(...)` + `getDisplayValues()`/`getValues()`. **Walang isang cell na isinusulat dito.** Nire-reflect nito bilang mirror sa V2 `SOURCE` kapag pinindot mo ang `Sync SOURCE`. |
| **Master Program Sheet (`18Rk`)** | `18RkOjQvqMqAcZPD-YRymzCr8DNXgtOkoZqacVIWZ5C0` (`PROGRAM` tab → `GROUPS` col D batches at 7 cols mirror; `FOR BLOGGER` hints) | **STRICTLY READ-ONLY!** Mula dito kinokopya ng `Sync SOURCE` ang `GROUPS` batches para maging V2 `PROGRAM` mirror mo (na pinagmumulan ng `groups` dropdown sa UI!). **Hindi** siya sinusuportahang sinasalak sa V2 `SCHEDULE`. |
| **New Blogger Update Sheet (`16ZF`)** | `16ZFhm3XXFxmmr8VX6P71CfHkBEYRGGtV81yRQ1EvCS8` (`Sheet1`) | **STRICTLY READ-ONLY!** Source lamang ng Blogger Updates (`source = "16ZF"` — grado, cert, photo `DRIVE LINK` sa col C, atbp.). **Hindi kailanman isinusulatan ang `16ZF` col G** o kahit aling column niya! |
| **Drive QR Folder (`QR UPLOADING`)** | Folder ID **`135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5`** | Dito isine-save ang **600×600 PNG** QR codes (at ginagamit muli ang existing `qrFileId` kapag meron na para hindi mag-duplicate!). Kailangan may Editor access ang account mo sa folder na ito. |
| **Auto-created private Drive folders** | `ACTI V2 Page Backups` at `ACTI V2 ID & Cert Lists` | Awtomatikong ginagawa ng engine sa iyong Drive kapag kailangan (para sa HTML backup ng Phase 5A at para sa private backup kopya ng `.xlsx` lists). **Private** sila — hindi ginagawang public share! |

> **Bakit strict sa `V2` lang ang writes?** Para hindi mo magawa nang hindi sinasadya ang main registration (`1Yzru0`), master program (`18Rk`), o `16ZF` sheets mo. Patunay ito ng awtomatikong tests natin (`apps_script_v2/test/final_verify.js` — 114 asserts — na kung saan **0 external spreadsheet writes** ang naitala sa buong Phase 1–6 mock run!).

---

## 2. Step-by-Step Setup (Taglish — sundan nang ayos)

### Step A — Ilagay ang `Code.gs` sa V2 Google Sheet mo

1. Buksan ang V2 workbook mo:
   **`https://docs.google.com/spreadsheets/d/1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY/edit`**
   *(Gawin ito gamit ang Google account na magiging Blog Admin ng `acti-passers.com` at may access sa `QR UPLOADING` Drive folder `135kJ6...`!)*
2. Pumunta sa **`Extensions` → `Apps Script`**.
3. Sa editor sa kaliwa, click ang `Code.gs` (o gumawa ng bago kung kailangan). **Burahin ang default na laman** (hal. `function myFunction() {}`) at **i-paste ang buong laman ng kasamang `Code.gs`** mula dito sa folder na `blogger-v2-deliverables/` (o `apps_script_v2/Code.gs` sa repo).
   - Isang malaking script file na ito (`~7,778 lines`) dahil naka-bundle na sa loob nito ang QR generator (mula sa repo `js/qrcode.js` — MIT license) at ang caption font outlines (`Space Grotesk` — SIL OFL license). Huwag mo i-truncate — siguraduhing nakumpleto ang pagka-paste hanggang dulo.
4. Pindutin ang **Save (`Ctrl+S` / `Cmd+S`)**.

### Step B — Ilagay ang `appsscript.json` (7 OAuth Scopes)

1. Sa Apps Script editor, pumunta sa kaliwâ → **`Project Settings` (gear icon ⚙️)**.
2. Hanapin at **i-tick** ang checkbox na **`Show "appsscript.json" manifest file in editor`**.
3. Bumalik sa `Editor` (`< >` icon). May bagong lalabas na file na **`appsscript.json`** sa listahan sa kaliwa — click iyan.
4. **Palitan** ang laman nito ng eksaktong laman ng **`appsscript.json`** mula sa folder na `blogger-v2-deliverables/`:
   - `timeZone`: `Asia/Manila`
   - `runtimeVersion`: `V8`
   - `oauthScopes`: **7 scopes** (basahin sa ibaba kung para saan ang bawat isa).
5. Pindutin ulit ang **Save**.

**Ang 7 scopes na kasama sa `appsscript.json` at bakit kailangan sila:**

| # | OAuth Scope URL | Para saan ginagamit ng Engine |
| :--- | :--- | :--- |
| 1 | `https://www.googleapis.com/auth/spreadsheets` | Nagbabasa ng external sheets sa pamamagitan ng `openById` (`1Yzru0`, `18Rk`, `16ZF` — read-only!), at nagbabasa/nagsusulat **sa V2 workbook (`1xaW...`) lang** (`SCHEDULE`, `BLOG DATES`, `STUDENTS`, `FOR POSTER`, `maps`, atbp.). |
| 2 | `https://www.googleapis.com/auth/drive` | Nagsu-save ng **600×600 QR PNGs** sa `QR UPLOADING` folder (`135kJ6...`), nagse-save ng **private `.html` backups** sa `ACTI V2 Page Backups` bago mag-trash (Phase 5A), nagse-save ng private backup kopya ng `.xlsx` lists sa `ACTI V2 ID & Cert Lists`, at nagbabasa ng `.xlsx`/`.csv` files mula sa Drive link mo. |
| 3 | `https://www.googleapis.com/auth/blogger` | Access sa Blogger v3 API para sa blog na **`acti-passers.com`** (`7849997954804289339`) — list/get pages, create pages (`DRAFT`/`LIVE`), update content, update dates, at move LIVE pages to Blogger Trash (`useTrash=true`). |
| 4 | `https://www.googleapis.com/auth/script.external_request` | `UrlFetchApp` para sa mga tawag sa Blogger v3 REST API (`https://www.googleapis.com/blogger/v3`) at sa mga Drive upload/fetch na kailangan niya (`muteHttpExceptions: true` para malaman kung 404/400 ang status). |
| 5 | `https://www.googleapis.com/auth/script.send_mail` | **`MailApp`** (`MailApp.sendEmail` para sa result emails at `MailApp.getRemainingDailyQuota` sa Health Check!). Hindi ito Gmail API "send as" — ang gumagana dito ay ang `MailApp` daily quota ng account mo. |
| 6 | `https://www.googleapis.com/auth/script.container.ui` | Para sa pop-up alerts (`SpreadsheetApp.getUi().alert`) at para sa `BLOGGER V2` menu sa loob mismo ng V2 Google Sheet mo. |
| 7 | `https://www.googleapis.com/auth/userinfo.email` | Para malaman ng script ang naka-authorize na Google account email (`currentEmail()`) sa token popup at sa logs. |

---

### Step C — Kunin ang Token sa pamamagitan ng `setupWebToken`

Ang engine ay binabantayan ng isang **secret token** na naka-save sa Apps Script **Script Properties** bilang **`BV2_API_SECRET`**. Walang script code na matatawag nang tama sa labas na walang eksaktong token na ito.

1. Sa Apps Script editor (`Code.gs` dapat ang bukas o nakapili), pumunta sa **dropdown ng mga functions** sa itaas (tabi ng `Run` ▶ / `Debug` buttons).
2. Piliin sa listahan ang **`setupWebToken`**.
   *(O kaya i-refresh muna ang V2 Google Sheet tab mo — may bagong menu sa itaas ng Google Sheet na **`BLOGGER V2`** → click **`🔗 Setup Web App Token for Control Center`** — iyon rin ang `setupWebToken`!)*
3. Pindutin ang **`▶ Run`**.
4. **Sa unang beso lang na magru-run:** lalabas ang authorization dialog ng Google:
   - Click **`Review permissions`** (o `Continue`).
   - Dahil sarili mong personal script ito at hindi naka-publish sa Google public store, maaaring lalabas ang **"Google hasn't verified this app"** warning — normal po ito para sa sariling internal script! Click **`Advanced`** → click **`Go to ... (unsafe)`**.
   - Reviewhin ang mga permissions → pindutin ang **`Allow`**.
5. Matapos mag-Allow, lalabas ang pop-up na may title na **"Blogger Auto V2 — Web App Token Ready"** na may laman na:
   > **✅ GINAWA NA ANG SECRET TOKEN PARA SA CONTROL CENTER!**
   - **I-copy ang token value** doon (mahabang string ng letters and numbers — galing kay `setupWebToken`, aprox. 64 characters).
   - *(Kung nasa ibang view ka kaya hindi lumitaw ang pop-up — hal. na-run sa walang UI — tingnan lang ang **`Execution log`** sa ibaba ng editor — may nakalagay doong `BV2_TOKEN: <iyong token>`!)*
6. Awtomatiko na ring na-save niyan sa **`Project Settings` → `Script Properties`** bilang **`BV2_API_SECRET`** (kaya kapag in-check mo ang Script Properties, makikita mo siya roon — huwag palitan nang hindi sinasabi).
7. *(Optional para sa future)* Kung nasa V2 Google Sheet ka mismo, may `BLOGGER V2` menu rin doon para sa:
   - **`1. Setup Tabs & Headers (V2 lamang)`**
   - **`2. Load SCHOOLS (136) & COURSES (127)`**
   *(Parehong non-destructive ito sa external sheets — perro meron ka ring buttons para rito sa Tab 1 ng Control Center UI!)*

---

### Step D — Mag-Deploy bilang Web App (`Execute as: Me`, `Who has access: Anyone`)

> **Importante ito — malamang dito ang #1 pinagkakamali!**
> Ang Vercel server ng Control Center ang tatawag sa Apps Script URL mo (server-to-server HTTP request, walang Google login cookies sa browser!). Kaya dapat **`Who has access` = `Anyone`**, hindi `Only myself`.

1. Sa taas-kanan ng Apps Script editor, click **`Deploy`** → **`New deployment`**.
2. Sa tabi ng `Select type` sa baba ng gear icon ⚙️, piliin ang **`Web app`**.
3. Lagyan ng malinis na settings:
   - **Description:** `Blogger Auto V2 engine` (o kahit anong label mo — listahan mo lang sa sarili mo).
   - **Execute as:** **`Me`** (dapat itong Google account mo na may Blogger Admin access sa `acti-passers.com` at Drive access sa `QR UPLOADING` folder!). Dapat nasa drop-down na ito ang mismong email address mo (hal. `actinst.admin@gmail.com` o kung alin ang Blog Admin).
   - **Who has access:** **`Anyone`**.
     - *Bakit hindi biktima ng random strangers kung `Anyone`?* Dahil lahat ng tawag sa `doPost` ay hinihiling namin ang `token` field sa `POST` body, at **inihahambing ng engine laban sa secret na `BV2_API_SECRET` sa Script Properties mo**! Ang sinumang walang token ay makakatanggap lang ng `ok: false, badSecret: true` at **walang gagalawing kahit ano**.
4. Click **`Deploy`** → magpo-prompt ng isa pang authorization kung kailangan → **`Authorize access`** → **`Allow`**.
5. Makikita mo ang **`Web app URL`** — hal. `https://script.google.com/macros/s/AKfycb.../exec`.
   - **Kopyahin ang buong URL na nagtatapos sa `/exec`**!
   - Huwag kopyahin ang **`Test deployments`** URL na nagtatapos sa **`/dev`** (ang `/dev` ay laging kailangan ng Google login ng editor at hindi tumatanggap ng server-to-server calls!).
   - Huwag kopyahin din ang URL ng mismong Google Sheet (`docs.google.com/...`).

> **⚠️ Bawat beso na baguhin mo ang `Code.gs` o `appsscript.json` pagkatapos mag-deploy:**
> Ang pag-click ng `Save` lamang ay **hindi** sapat para sa `/exec` production URL!
> Para makuha ng live `/exec` ang bagong code, pumunta sa **`Deploy` → `Manage deployments`** → piliin ang arrow na **`✏️ Edit`** → sa `Version` dropdown piliin ang **`New version`** → click **`Deploy`**. (Kadalasang hindi nagbabago ang deployment `/exec` URL mo kapag New version ang ginawa mo sa parehong deployment row — pero i-check pa rin!).

---

### Step E — Ilagay ang 2 Vercel Environment Variables sa `controlcenter` Project

1. Pumunta sa **Vercel Dashboard** → buksan ang project ng Control Center mo (**`controlcenter`**).
2. Pumunta sa **`Settings`** → **`Environment Variables`** (sa kaliwang menu).
3. Dagdagin (o i-update kung meron nang ganitong pangalan) ang dalawang ito:
   - **Key:** `BLOGGER_V2_GAS_URL`
     **Value:** ang Web App URL mo na nagtatapos sa `/exec` (`https://script.google.com/macros/s/.../exec`)
     **Environments:** i-tick ang **`Production`** at **`Preview`** (at kung nagte-test ka gamit ang `vercel dev` sa PC, i-tick din ang `Development`).
   - **Key:** `BLOGGER_V2_GAS_TOKEN`
     **Value:** ang secret token na nakuha mo mula sa `setupWebToken` sa Step C (kaparehong-kapareho ng `BV2_API_SECRET` sa Script Properties ng Apps Script — walang extra space, walang nakadagdag na `"` quote marks!).
     **Environments:** **`Production`** at **`Preview`** (at `Development` kung para sa lokal mo rin).
4. Click **`Save`**.
5. **KAILANGANG mag-Redeploy ang website para makabasa ng bagong env variables ang serverless function!**
   - Pumunta sa **`Deployments`** tab → piliin ang huling production deployment → click ang **`⋯` (tulo-tulog na menu sa kanan)** → piliin ang **`Redeploy`** → confirm.

---

### Step F — Alamin ang `bloggerv2` Permission Key (Sino ang makakapag-open ng Blogger Auto V2?)

May bagong menu item sa sidebar ng Control Center: **`Blogger Auto V2`** (`#/blogger-v2`).
Sa Admin Permissions (`Admins & Permissions`), may **isang checkbox na `Blogger Auto V2`** na may non-prototype permission key na **`bloggerv2`** (hindi siya may "Prototype" tag — permanenteng bahagi ng sidebar!). Awtomatiko niyang nase-save ang string na `"bloggerv2"` sa `permissions` array ng admin account.

**Sino ang makakakita at makakapasok sa `Blogger Auto V2` (pereho sa UI sidebar at sa server `/api/blogger-v2`)?**

1. **Super Admins** (`actinst.admin@gmail.com` at `dcchamie25@gmail.com`).
2. **Admins na may `*` o walang laman na `permissions` array** (may buong full access).
3. **Admins na may `bloggerv2` permission O `blogger` permission:**
   - Kung ang isang admin ay may existing **`Blogger Automation` (`blogger`)** permission na noon pa, **may access na rin siya sa `Blogger Auto V2`** nang hindi mo na kailangang edit-in si Admin ngayong araw!
   - Kung gusto mong ibigay ang **V2 lang** sa isang admin at hindi ang lumang `Blogger Automation`: sa `Admins & Permissions`, **tanggalin ang check niya sa `Blogger Automation`** at **i-tick lang ang `Blogger Auto V2`** — gumagana ito nang malinis sa parehong client (`hasModuleAccess`) at server (`requireAdmin(req, "bloggerv2")` + `canAccessModule`)!
4. **Staff role accounts** (`role: "staff"`): **HINDI makakapasok** sa `Blogger Auto V2` (limitado lang sila sa 5 staff modules nila: `dashboard`, `leave`, `overtime`, `tasks`, `invoice`).

---

## 3. Unang Pagpapatakbo Pagkatapos Mag-Setup ("Day 1 Run Order")

Pagkatapos mong maikabit sa Vercel at makapag-login sa Control Center bilang Admin, pumunta sa sidebar → **`Blogger Auto V2`** (`#/blogger-v2`).

- Kapag **hindi pa naka-configure** ang `BLOGGER_V2_GAS_URL` o `BLOGGER_V2_GAS_TOKEN` sa Vercel (o nakalimutan mo mag-Redeploy), makikita mo sa itaas ng menu ang dilaw na box na **`Connection Setup Needed`** na nagsasabi rin ng 4 step-by-step instructions (`setupWebToken` → token → `Anyone` deployment → Vercel env vars + Redeploy).
- Kapag **connected na** ang engine, lalabas ang berdeng badge na **`Engine Connected ✓`** at makikita mo ang **`Active: CSA · [batch mula sa V2 SETTINGS]`** (`ACTIVE_PROGRAM` at `ACTIVE_BATCH` ng V2 `SETTINGS` tab ang ginagawang default ng mga dropdown sa form — hindi hardcoded!).

**Sundin ang magandang pagkakasunod sa Tab 1 (`Setup & Sync`):**

1. **`Run Health Check` (`health`)**
   - **Read-only sa external sheets** — hindi ito lumilikha o naga-apply ng pages/emails!
   - Nire-read lang nito ang V2 workbook nang direkta via `openById`/`openById` display values, gumagawa ng Blogger `GET` (blog info/1 read), `DriveApp.getFolderById` info sa `QR UPLOADING` folder (`135kJ6...`), tinitingnan ang **`MailApp.getRemainingDailyQuota`** at kung meron bang `BV2_API_SECRET` script property at kung naka-`PAUSED` ba.
   - *(Maliit na detalye para sa transparency: naglo-log ito ng **1 row sa V2 `RUN LOG` tab** ng V2 workbook mo bilang tala ng health run — walang ibang sinusulat!)*
   - Sa result card makikita mo ang **`Health PASS`** o **`Needs Setup`** badge at bawat item na `ok`/warning (`checks` list).
2. **`Setup Tabs` (`setupTabs`) — non-destructive!**
   - Gumagawa **lamang ng mga kulang na V2 tabs**, pinupuno **lang ang mga blankong row-1 headers** (`A1` headers ng walang laman pang header row), nagfa-freeze ng row 1, at naglalagay ng **`@` (plain text) format** sa `PAGE ID`, `CERT NO.`, at `QR FILE ID` columns para hindi maging scientific notation o mawalan ng digits!
   - Nagdadagdag lamang ito ng **kakaibang (missing) `SETTINGS` keys** sa V2 `SETTINGS` — **hindi ito bumubura o nagre-reset ng laman ng V2 `SOURCE`, V2 `PROGRAM`, o ng anumang existing data rows mo!**
3. **`Load 136 SCHOOLS & 127 COURSES` (`loadRefs`)**
   - Pinupuno ang **V2 `SCHOOLS`** (2 columns, **136 rows** mula sa embedded seeds) at **V2 `COURSES`** (1 column, **127 rows**).
   - **Hindi nito ginagalaw ang V2 `maps` tab** (`refreshMaps` ang gumagawa roon — at ang `loadRefs` mismo ay nagre-replace ng `SCHOOLS` at `COURSES` content ng mga data mula sa seed reference mo).
4. **`Sync SOURCE + PROGRAM (GROUPS) into V2 mirrors` (`syncSource`)**
   - Nirre-reflect/mi-mirror papunta sa **V2 `SOURCE`** ang data mula sa read-only intake `SOURCE` tab (`1Yzru0` — 30 columns A–AD, kasama ang col O / rich-text link handling, nilalaktawan ang mga legend rows) at **papunta sa V2 `PROGRAM`** ang data mula sa read-only `18Rk` `PROGRAM` `GROUPS` (col D batches at 7 columns).
   - **Ginagawa nito ito para hindi mo na kailangang bumasa sa labas sa bawat pag-hanap ng batches at kaya lalabas ang mga batches mo sa `GROUPS` dropdowns** (matapos mag-sync ay nagre-reload din ito ng `options` kaya bagong listahan ng `GROUPS` ang makikita mo agad!).
   - External sheets hindi galawin at V2 `SCHEDULE` hindi hinahalo ng `syncSource`!
5. *(Para sa `SCHEDULE` at `BLOG DATES` — dalawang tabs na **default na BLANK** para walang hula-hulang dates!)*
   - Ang V2 **`SCHEDULE`** ay hindi pinupuno nang kusa mula sa ibang sheets (manu-manong itinitik o pinupuno mo sa V2 `SCHEDULE` tab para sa exam schedules mo!). Dito kumukuha ng `EXAM DATE` ang Poster (`EXTENDED DATE` kung may laman, kundi `EXAM DATE`).
   - Ang V2 **`BLOG DATES`** ay may **blankong data rows by default** — punan mo muna ang `SINCE` (at `VALID UNTIL` kung gusto mo) bago ka mag-apply ng `Blog Dates` kapag hindi ka maglalagay ng `since` sa box!

---

## 4. Ang 10 Tabs sa `Blogger Auto V2` Menu (Gabay at Mga Safety Rules)

Sa itaas ng menu makikita mo ang 10 tabs: `Setup & Sync`, `Poster & This Week`, `Phase 2 — Pages`, `QR Codes`, `Results`, `Result Emails`, `Blogger Updates`, `Blog Dates`, `Phase 5 — Trash`, at `Cert & ID Lists`.

### Tab 1 — `Setup & Sync`
- Buttons: **Run Health Check**, **Setup Tabs**, **Load 136 SCHOOLS & 127 COURSES**, **Sync SOURCE + PROGRAM**, **Refresh `maps` suggestions**.
- **Paano gumagana ang `maps` (schools/courses mismatch suggestions):**
  - Ang `refreshMaps` ay naglalagay lamang ng mga hindi nag-match na school/course entries bilang **suggestions/review rows** sa V2 **`maps`** tab (na naka-lowercase ang pangalan!). May mga `SUGGESTED OFFICIAL` at `SCORE` columns doon — **TULONG LANG IYAN — hindi sila awtomatikong pinapalit sa mismong poster o roster**!
  - **Ang tanging manual mapping na ginagamit ng poster/matching ay ang mga rows sa `maps` na may `STATUS` = `APPROVED` (col E) AT hindi blanko ang `APPROVED VALUE` (col F)!**
  - Para i-approve: ilagay ang tamang official school/course name sa `APPROVED VALUE` tapos palitan ang `STATUS` papunta sa `APPROVED` (gamitin ang **Tab Viewer** sa baba kung gusto mo muna mag-view, o i-edit diretso sa V2 `maps` tab pagkatapos).
  - Ang school na wala sa 136 sa `SCHOOLS` ay **warning lang sa summary, hindi block** sa poster (`schoolNotIn136`).

### Tab 2 — `Poster & This Week`
- **`FOR POSTER` card (`previewPoster` / `buildPoster`):**
  - **`Preview FOR POSTER`**: zero writes sa `FOR POSTER` — nagpapakita ng 17-column preview (`columns` ng V2 `FOR POSTER` spec) at summary (`total`, `noSource`, `missing2x2`, `schoolNotIn136`, `courseNotExactIn127`, `withScheduleExamDate`).
  - **Scope choices:** pinipili mo ang `group` (`GROUPS` batch mula sa V2 `PROGRAM` mirror, o `"ALL"` = lahat ng groups/batches), `program` code (hal. `CSA`), at **`fromSource`** checkbox (`false` = mula sa Program `GROUPS` batches workflow; `true` = mula sa `SOURCE` candidates gamit ang `program` filter). Ang `SOURCE` ay binabasa mula sa V2 `SOURCE` mirror kung populated na (kundi naman ay mula sa read-only live intake `1Yzru0` — ipinapadala ng preview message kung alin!).
  - **`Build / Update FOR POSTER sa V2`**: **merge-safe writer sa V2 `FOR POSTER` (17 columns A–Q)**!
    - Pinipreserba nito ang mga rows ng **ibang batch na wala sa iyong scope** (hindi dine-delete ang ibang batches mo!).
    - Pinapanatili nito ang **existing `RESULT` (column Q)** ng naka-match na estudyante, at **pinipreserba ang manual `REMARKS` flags** — at **laging tanggal ang `SIGNATURE` mula sa poster `REMARKS`** (ang `SIGNATURE` ay nakatabi nang malinis sa `STUDENTS` column `SIGNATURE` para sa ID!).
    - Ang `EXAM DATE` ay hinuhugot mula sa **V2 `SCHEDULE`** (`EXTENDED DATE` kung may laman, kundi `EXAM DATE`).
- **`FOR POSTER (THIS WEEK)` card (`buildThisWeek`):**
  - Sumusulat sa **V2 `FOR POSTER (THIS WEEK)`** tab (laging **16 columns A–P — WALANG `RESULT` column dito**, ibahin sa main `FOR POSTER` na 17 columns!).
  - Kinukuha niya ang window mula sa **V2 `SCHEDULE`** (`EXTENDED DATE` kung meron, kundi `EXAM DATE`) sa loob ng **`days`** araw (**default `10` days**) simula sa **`fromDate`** (kung nilagyan mo; kundi mula sa kasalukuyang date).
  - Nililinis lang ang cells **`A2:P`** ng tab na ito bago isulat ang bagong row sets (hindi ginagalaw ang ibang tabs o external sheets). May confirm modal muna bago mag-write!

### Tab 3 — `Phase 2 — Pages` (FOR BLOGGER List, Sync Pages, at Create Pages)
- **`FOR BLOGGER List` (`previewForBloggerList` → `applyForBloggerList`):**
  - `Preview FOR BLOGGER List` (`group` at `program` dropdowns — default sa V2 `activeBatch`/`activeProgram` ng SETTINGS mo; `group` `"ALL"` = lahat ng groups/batches, kapag blanko ay ang `ACTIVE_BATCH`).
  - `Apply` ay **kailangan ng Preview muna** (`Preview muna` ang makikita mo kung wala pang Preview!) at **gamit nito ang eksaktong `group`/`program` na ipina-Preview mo** (hindi ang mga dropdown na binago mo pagkatapos mag-Preview!).
  - Merges sa **V2 `STUDENTS`** (33 columns) at **V2 `FOR BLOGGER`** (8 columns) — **pinipreserba nito ang `PAGE ID`, `RESULT`, at QR fields** ng mga may laman na! Sa V2 workbook mo lamang ito nagsusulat.
- **`Sync Pages` (`syncPages`)**: kumukuha mula sa Blogger API ng mga existing pages (`get`/`list` sa blog) para mai-link ang mga `PAGE ID` sa **V2 `STUDENTS` at V2 `FOR BLOGGER`** (may `group` filter na `"ALL"` default — ibig sabihin lahat ng groups). Chunked (auto-continue).
- **`Create Pages` (`previewCreatePages` → `createPages`):**
  - **DRAFT default:** naka-select ang **`DRAFT`** radio (`isDraft: true` — hindi lalabas sa publiko agad!). May opsyon para sa **`LIVE`** (`isDraft: false` — lalabas kaagad sa blog! Kapag `LIVE` ang mode, pula/danger ang confirm modal!).
  - Mag-pare Preview muna: tinatawag nito ang `previewCreatePages` na nagre-re-index ng **buong blog (LIVE pati DRAFT pages via Blogger `pages.list`)** at tinitingnan kung sino ang bagong pasok (walang page pa — piniprevent nito ang duplicate creation!) vs kung sino ang **HELD** (kulang sa consent photo/2X2 o `DONT POST`).
  - **Settings na gagamitin ng `Create Pages` button ay ang mga nakuhang mula sa huling Preview** (`mode`, `group`, `program`, `allowConsentOverride`) — hindi siya pinapatayaan ang pinabago mong `DRAFT`/`LIVE` radio pagkatapos mag-Preview!
  - **Teknikal na patunay kung bakit tama ang mga parameters:** sa engine `scopeFilterFn`, kapag `group` = `"ALL"` ay lahat ng batches/groups, pero sa `program` ay walang `"ALL"` literal handling kaya **ang Control Center UI ay awtomatikong nagse-send ng `program: ""`** kapag `ALL` ang pinili mo sa `createProgram` dropdown (pag sinend literal na `"ALL"`, zero students ang makukuhang match ng `programCodeOf`!).
  - **Consent & `DONT POST` rules:**
    - Ang checkbox na **`allowConsentOverride`** ay nag-override **lamang ng blankong consent** (kapag naka-check ito nang sinasadyado mo at naa-confirm mo). **Ang `DONT POST` ay LAGING HELD — hindi kailanman pinipilit i-post nang gamit ang override na ito!**
  - **Logo sa bagong pages:** gumagamit ng default `https://i.imgur.com/5L3LOXc.png` logo (o ang `LOGO_URL` mula sa V2 `SETTINGS` kung nakaset doon).
  - **Blog index safety (`fatal`):** kung nagka-error ang Blog index rebuild (`pages.list` read ng blog para i-check ang existing pages), bumabalik ang engine nang `{ ok: true, done: true, fatal: true, message }` — at **hindi magpapatuloy ang chain nang dire-diretso sa creation**: ipinapakita ng UI sa iyo ang prominent **`fatal` message** sa result box para malaman mo na mag-ingat at mag-retry/refresh muna!

### Tab 4 — `QR Codes` (`previewQr` → `createQr`)
- Pumipili ng **`group`** lamang (`"ALL"` o blanko = lahat ng rows sa **V2 `STUDENTS`** na **may `PAGE ID` at hindi naka-`TRASHED`**). Hindi na kailangan ng `program` filter.
- Ang `Preview QR` ay nagpapakita ng pool summary (ilan ang may PAGE ID, ilan ang may QR na o dapat gawin — zero upload pa!). Ang `createQr` ang tumatakbo at chunked (`done:false` + `nextCursor` auto-continue).
- Ginagawa nito ang **600×600 px PNG** QR images sa mismong engine gamit ang embedded QR matrix library at ikinokonekta nito sa mismong URL ng page.
- Sinusulatan nito ang mga QR fields (tulad ng `QR FILE ID`) sa **V2 `STUDENTS` lamang** at isine-save nito ang PNG files sa **Drive folder `QR UPLOADING` (`135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5`)**.
- **Reuses `qrFileId`:** kapag ang row ay may existing QR file na at magagamit pa (hindi naka-trash), ginagamit muli niya iyon sa halip na lumikha ng isa pang bagong duplicate file sa Drive mo! (`@` text format ang column para sa `QR FILE ID`.)

### Tab 5 — `Results` (Link / `.xlsx` Upload at mula sa V2 `RESULTS` Tab)
May dalawang malinaw na paraan para mag-import ng exam results:

**1) Results mula sa Link o File (`previewResults` → `previewResultsLink` / `importResults` → `importResultsLink`):**
- Puwede kang pumili sa radio (`resMethod`) ng:
  - **Google Sheet link o Spreadsheet ID** (o link ng **`.xlsx` o `.csv` file sa Google Drive** — *note: lumang `.xls` format ay hindi tinatanggap — i-save as `.xlsx` o `.csv`! Kung Google Doc ang link, ibabalik ng engine ang malinaw na paalala na Google Sheet dapat ito*). Ang result sheet/tab sa loob niyan ay binabasa ng engine nang read-only.
  - **Upload `.xlsx` / `.csv` file mula sa PC ko**: sa browser may limit na **2.5 MB raw file size** (`MAX_UPLOAD_BYTES = 2.5 * 1024 * 1024`) — ginawa ito para pag gawing `base64` ay hindi lumampas sa ~4 MB proxy limit at ~4.5 MB Vercel hard limit! *Kung mas malaki sa 2.5 MB ang result file mo, i-upload mo muna sa Google Drive bilang Google Sheet at gamitin ang **Link option**, o kopyahin sa V2 **`RESULTS`** tab at gamitin ang ikalawang card sa baba.*
  - Kapag `.xlsx` file ang ginamit (mula PC base64 o mula sa Drive file link), **sa mismong Apps Script memory lang siya dine-decode at pine-parse (`readXlsxTabsGs` — may built-in ZIP/XML reader, walang external library na kailangang i-download)**!
- Parameters sa dalawang paraan:
  - `program` at `batch` (`batch` ay nasa parameter na `batch`, **hindi `group`**; `""` o `"ALL"` = all sa batch filter).
  - `passing` — passing grade threshold (**default `75`**).
  - `addMissing` checkbox — kapag naka-tick lang (`true`), nilalagay ang mga kandidatong wala pa sa V2 `STUDENTS` (opt-in lang!).
  - `CERT NO.` ay sinusulat nang may **`@` (plain text) cell format** para hindi magbago ang format ng `26SA...` codes.
- Dalawang **Mode** (importante!):
  - **`passers` (Safe Default — naka-radio default!):**
    - Ang mga kita lang sa result file ang bibigyan ng `RESULT` / grade / cert no. na tina-match mula sa file (kasama ang grading para sa `PASSED`/`FAILED` ng mga rows sa file!).
    - **Hindi ginagawang `FAILED` ang mga estudyanteng naka-scope sa program/batch ngunit walang row sa file!**
  - **`all` (Full Batch — opt-in lang!):**
    - Ang mga estudyanteng naka-scope sa napiling program/batch na **walang laman na row sa file** ay maa-mark bilang **`FAILED` (`Missing from file`)**!
    - Para maprotektahan ka: bago mag-`importResultsLink` o `importResultsTab` (pero laging `passers` ang tab mode — basahin sa baba), magpop-open ng confirm modal na kailangan mong i-type ang eksaktong **`ALL`**.
  - **Hindi kailanman ginagamit ang `RANK` o `QUIZ` tabs bilang pinagmulan ng failure marking!** Sinisigurado ng rules na yan (na kasama rin sa `Results` notes sa UI at sa 114-assert engine tests) para walang napagkamalang failed dahil ibang ranking table lamang ang kinita.
  - Ginagamit ng Import button ang **`state.lastPrev.rsLink`** (ang eksaktong link/file/parmeters ng iyong huling Preview)! Walang Preview = `Preview muna` lang at walang tawag sa engine.

**2) Mula sa V2 `RESULTS` Tab (`previewResultsTab` / `importResultsTab`):**
- Dito hindi na kailangan ng file upload o link — binabasa direkta nito ang **V2 `RESULTS` tab** (12 column headers mula sa V2 workbook mo).
- `program`, `batch` (`""`/`ALL` = all), at `passing` (default 75) ang parameters — **laging `mode: "passers"` ito sa tab pair** (walang `all` `Missing from file` failure marking sa tab pair para ligtas!).
- `Import from V2 RESULTS tab → STUDENTS` ang magsusulat sa **V2 `STUDENTS` tab** (`1xaW...`) — hindi sinusuportahan ng external `RESULTS` sheet.

---

### Tab 6 — `Result Emails` (MailApp, FAILED HELD Rules, Single-Use `BV2_MAIL_LOCK` at `SEND N`)

Ito ang parteng may pinakamahigpit na proteksyon para **walang estudyante na makatanggap ng email na hindi dapat**.

#### A. Saan kumukuha ng laman ng emails at bakit BLOCKED ang `CFAS` / `QB&XA`?
- Sa V2 `EMAIL TEMPLATE` tab (para sa body/subject template at FB Group block atbp.), V2 **`EMAIL PROGRAMS`** tab (para sa program-specific details), at V2 **`EMAIL INSTITUTES`** tab (para sa institute details)!
- May **program chips** sa itaas ng tab na ito (`CSA`, `CFAS`, `QB&XA`, atbp.) na nagpapakita kung **`readyForEmails`** ang programa na iyon (`readyForEmails: true` o `false` depende kung kumpleto ang details niya sa `EMAIL PROGRAMS`!). Kapag pinindot mo ang chip, siya ang magiging `mailProgram` sa Preview.
- Ang mga estudyante ng mga programang **kulang pa ang details sa `EMAIL PROGRAMS` o `EMAIL INSTITUTES`** ay **`BLOCKED`**! Sila ay **HINDI KASAMA sa `baseReadyCount` o sa mga pwedeng i-send** — hindi mo sila makikita bilang magagalaw na checkbox sa `FAILED` held list, at hindi sila ipapadalhan ng engine kahit anong mangyari hangga't hindi mo pinupunan ang details nila! *(May direct buttons sa card na iyon na nagtutuon sa `EMAIL PROGRAMS` / `EMAIL INSTITUTES` tabs gamit ang Tab Viewer sa ibaba ng pahina para makita mo agad kung ano ang laman nila!)*

#### B. Ano ang ipinapadala ng Preview (walang email na pinapadala sa Preview!)?
Kapag pinindot mo ang **`Preview Result Emails` (`previewEmails`)**:
- **0 email ang nai-send.** Bumubuo lamang ito ng lock sa Apps Script Script Properties na **`BV2_MAIL_LOCK`** at nagbibigay ng:
  - **Sample rendered emails (`mailSamples`)**: makikita mo ang mismong pinunong laman at subject (galing sa template at program details mo — hindi pa nai-send!) para i-check mo muna bago pindutin ang Send.
  - **`baseReadyCount` (`lock.baseReadyRows`)**: bilang ng handang `PASSED` students na may kumpletong details at ready na mailakbay (`ready` emails — hindi sila kailangang i-tick!).
  - **`HELD` list (`mailHeldForUi.held` — mga `FAILED` students lamang, plus mga pinipigilan ng safety rules tulad ng staff/shared email o multi-name email owner guards):**
    - Inilalagay sila sa isang checklist na may `<input type="checkbox">` bawat isa.
    - **Bawat isa sa kanila ay NAKA-UNTICK BY DEFAULT!**
    - **Laging hindi ipapapadalhan ng email ang mga `FAILED` estudyanteng hindi mo naka-tick!**
    - Kung gusto mong ipadala ang result email sa isang partikular na `FAILED` estudyante lamang (hal. row 5 lang — pang personal na pag-notify), **i-tick mo lang ang box ni row 5** — at lalabas din sa `Mail Tick Summary` text sa ilalim ng listahan ang mismong lalabag na kabuuan (`Magse-send ang button ngayon ng: N email(s)`).
    - *(Note sa listahan: pinakita nito hanggang **300 rows** sa `held` display box para hindi mabagalan ang browser mo kung napakarami — kung maramihan ang naka-`HELD`, gumamit ng mas specific na `program` o `batch` para i-narrow ang Preview!)*
- **Single-Scope Lock Check sa UI (`mailFormMatchesLock()`):**
  - Ang **Send button (`#bv2SendMailBtn`) ay naka-DISABLED** bago mag-Preview, at naga-enable lamang kapag may lock mula sa Preview at **ang kasalukuyang napiling `mailProgram` at `mailBatch` sa dropdown ay PAREHO pa rin sa programa/batch na ipina-Preview mo**! Pag nagpalit ka ng Program o Batch pagkatapos ng Preview, magda-disable ulit ang Send button hanggang mag-`Preview` ulit ka!
  - Dahil may `baseReadyCount` pa na dapat > 0 o hindi-man may naka-tick na `FAILED` para mag-open ng magandang send — kapag `baseReadyCount = 0` AT walang naka-tick na `FAILED`, naka-disabled ang Send button! *(Ito ang dahilan kung bakit kapag `CFAS` na kakaunti at lahat ay `BLOCKED` — `baseReadyCount = 0` — naka-disable pa rin ang Send button!)*
  - May `PAUSED = YES` check rin ang engine — kapag naka-pause ang queue sa V2 `SETTINGS`, hihinto ang pagse-send at magbabang gitnang part lang (`paused: true`).

#### C. Paano ang pag-click sa "Send Ready Emails" (`SEND N` at Single-Use Lock)?
1. Pinipindot mo ang **`Send Ready Emails (FAILED = HELD maliban sa naka-tick)`**.
2. **SAFE PROBE (0 emails sent pa ito):** Sinasangayunang ng Control Center sa server ang `sendEmails` gamit ang `selectedFailedRows` (`[5]`, etc. — lamang ang mga `STUDENTS` row numbers na naka-tick mo) **pero WALANG `typedConfirm`**. Bumabalik ang engine na `{ ok: false, needConfirmText: true, expectTextForUi: "SEND " + N }` — doon nakuha ng Control Center ang totoong `N` (hal. `SEND 4` kung may 3 ready PASSED + 1 naka-tick na FAILED!). *Sa step na ito 0 email pa ang nai-send — iyon mismo ang binaybay ng `final_verify.js` engine tests natin!*
3. **Modal:** Magpo-pop up ang confirmation box na nagsasabi `Type eksaktong: SEND N` — **naka-DISABLE ang OK button hanggang eksaktong tugma ang iyong tina-type** (hal. `SEND 4`, hindi `SEND 99`!). At kung **0 items** (`SEND 0`), **ni-bi-block ito ng Control Center UI bago maglagay ng modal** para hindi tumakbo nang walang pakinabang. Pindutin lang ang **`Cancel`** kung nagbago ang isip mo — 0 email pa rin ang nai-send kapag nag-Cancel!
4. **Pag mag-send na talaga (`typedConfirm: "SEND N"`):**
   - Ipapadala ng engine gamit ang **`MailApp`** ang **fixed queue** ng `lock.baseReadyRows` + **intersection ng mga `selectedFailedRows` mo sa mga row numbers na nasa `lock.heldRows` lamang**! *Ibig sabihin hindi mo mapipilit ipadala ang isang row na wala talaga sa held list ng lock mo.*
   - Gumagamit ito ng `cursor` auto-continue para sa malalaking listahan — habang tumatakbo, makikita mo ang progress bar sa itaas. May **Stop after this chunk** button sa itaas kung gusto mong itigil ang pag-auto-continue matapos ang kasalukuyang chunk.
5. **Single-use (`BV2_MAIL_LOCK` is deleted after send!):**
   - Pag natapos ang send sa kabuuan (`done: true`), **binubura na ng Apps Script ang `BV2_MAIL_LOCK`** (`spDel("BV2_MAIL_LOCK")` — "isang beses lang magagamit ang bawat Preview lock")!
   - **At ang Control Center UI ay awtomatikong nagla-clear rin ng lokal na lock state at nagda-disable ulit ng Send button mo!**
   - Kaya para sa susunod na pag-send (hal. bagong set ng pasok o bagong batch) — **kailangang mag-Preview ulit muna** bago gumana ulit ang Send! Hindi mo mapapadaan nang accidental double-click na doble-dobling ipadelibaho ang parehong batch, at may `EMAIL LOG` / `SENT` tracking pa para iwas duplicates!

---

### Tab 7 — `Blogger Updates` (Phase 4 Content Updates — `publish=false`, SLUG at DATES ay hindi GINALAW!)

#### Sources (Piliin mo sa `source` dropdown):
1. **`16ZF`** (`Sheet1` ng external sheet `16ZFhm3XX...` — **laging read-only**, **hindi hinahawakan ang `16ZF` col G**!):
   - `program` dropdown dito ay **`ACTIVE` (`ACTIVE_PROGRAM` ng SETTINGS, default `CSA`)** o isang **specific program code** (`CSA`, `CFAS`, atbp.) — walang `"ALL"` option sa dropdown para hindi magsama-sama ng iba't ibang programs! Dahil `16ZF` ay per-program ang scope niya, sa `"ACTIVE"` hindi nagpapadala ng `program: "ALL"` — kaya malinis sa `wantProg = programCodeOf(p.program || ACTIVE_PROGRAM || "CSA")` ng engine! (Hindi rin ginagamit ang `batch` dropdown sa `16ZF` source.)
2. **`STUDENTS`** (mula sa **V2 `STUDENTS`** rows — kumukuha ng mga `RESULT = PASSED` o may `CERT NO.` at hindi `RESULT = FAILED` na may `PAGE ID`!):
   - May `program` filter (`ACTIVE` = blank/no program filter o specific code).
   - `batch` dropdown: `ALL` ay awtomatikong ipinapadala ng UI sa engine bilang **`batch: ""`** (`wB = text(p.batch)` sa engine ay `""` para sa lahat ng batches — literal `"ALL"` kasi ay walang ka-tugma sa `normBatch` ng mga batches!). Specific batch labels gaya ng `CSA BATCH 18` ay ipinapadala nang direkta.
   - Optional checkbox (`allWithCert`): kung gusto mo lamang ang mga rows na **may `CERT NO.`** (`allWithCert = true`); default naka-untick (regular passers rule: `PASSED` o may `CERT NO.` na hindi `FAILED`).
3. **`BLOG UPDATES`** (mula sa V2 **`BLOG UPDATES`** tab — V2 mo mismo iyan!):
   - Basahin ang non-blank rows ng tab na ito (12 columns: `EMAIL`, `PROGRAM`, `FULL NAME`, `LAST NAME`, `IMGUR LINK` photo sa col E, `MEMBERSHIP NO` sa col F, grade sa col G, password sa col H, `PAGE ID` sa col I, at `STATUS` sa col K — **hindi ginagamit ang `program` dropdown filter para sa source na ito** — ang laman ng tab na iyon ang nagsisilbing batch/source mo!).
   - Default ON ang checkbox na `mode: "pending"` — ibig sabihin **nini-skip nito ang mga rows na `UPDATED` na ang `STATUS` sa col K**! Kung gustong ulit i-check lahat kahit `UPDATED`, i-untick mo iyon bago mag-Preview.
- *Note tungkol sa V2 `UPDATES IMPORT` tab:* Iyan ay **reference tab lang para ma-view sa Tab Viewer** — **hindi siya direct source ng Blogger Updates engine** (kaya may link button siya na nagbubukas sa Tab Viewer para makita mo, pero hindi siya pinipili sa `source` dropdown).

#### Ano ang pinipilit at hindi pinipilit sa Page HTML?
- **`cleanInnerName` (ON by default):** nililinis ang inner **`NAME:`** cell/text sa page HTML kung mali ang naka-sulat doon — hal. ang case ni Mary Joy kung saan yung mismong page ay `mary-joy-escala-csa.html` (`PAGE ID` `7503347554170772155`) pero may nakasulat na ibang pangalan (`MAXENE FLOR O. ABOBO`) sa loob ng inner `NAME:` niya. Kapag ON ito, nililinis niya papunta sa napiling tamang pangalan!
- **`cleanTitle` (ON by default):** ginagawang malinis na `FULL NAME, CODE` ang page title (`Mary Joy ... , CSA`).
- **`syncStudents` (ON by default):** kung pinilit o nagbago ng photo/links/details — sinu-sync pabalik niya **sa V2 `STUDENTS` cols 11–12 lang**! **Hindi kailanman nagsusulat sa `16ZF`!**
- **Walang pagbabago sa dates:** sa Blogger Updates ay **hindi hinihipo** ang `SINCE`, `VALID UNTIL`, o `DATE OF MEMBERSHIP` sa page HTML! Ang petang binabago lang ay sa Tab 8 (`Blog Dates`).

#### Pangalan (Mary Joy / `nameSource`) at Photo Priority (`allowStuPhotoFallback` — OFF by default!)
- **Pangalan (`nameSource` radio):**
  - **Default (`reg` — "Clean Registration / STUDENTS name")**: gumagamit ng malinis na registration/`STUDENTS` pangalan — hal. **`MARY JOY TABARNILLA`** (ang `lastName` ng student sa `STUDENTS` ang ginagamit rin sa password helper)! May partikular na `maryJoySpecial` note pa ang preview para makita mo ang kumpara sa lumang `16ZF` name (`MARY JOY ESCALA`).
  - **Opt-in `nameSource: "16ZF"`** (pangalawang radio lang!): doon lamang gagamitin ang literal na `16ZF` col A name (hal. `MARY JOY ESCALA`) kung sinadya mo talaga!
- **Photo Priority (`photoIn` at `photoStu2x2`):**
  - Una niyang hinahanap ang **`photoRaw`** — ang mismong photo link mula sa source row (`16ZF` col C `DRIVE LINK` o `STUDENTS` photo)!
  - Kung walang usable `photoRaw` (o non-Drive-ID string) at binigyan mo siya ng **`photoFolderUrl`** (Google Drive folder link ng mga 2X2 ID photos mo — tinitingnan din ang subfolders niya), hanapin niya ang matching file doon sa pamamagitan ng **cleaned name matching**! Mahalagang rules dito:
    - **Ang mga filenames na may `DONT POST` ay laging hindi pinipili.**
    - Kung **ambiguous** o **maramihang nag-match na ibang tao/file** — **hindi niya pipilitin** — ilalagay niya lang iyan sa `notes` ng preview para ikaw mismo ang magdecide!
  - **Registration photo fallback (`allowStuPhotoFallback` — OFF by default!):**
    - Ang checkbox na **`allowStuPhotoFallback`** ay **naka-UNCHECK (OFF) by default**!
    - Para sa `16ZF` source: kapag blanko ang `16ZF` col C `DRIVE LINK` ni estudyante (hal. kay Mary Joy na blanko sa `16ZF` — walang photo sa `photoRaw` niya), **ang `photoStu2x2` (photo mula sa V2 `STUDENTS` — ang registration 2X2 `1KUb...` photo) ay HINDI AWTOMATIKONG ISINASALPAK sa page maliban kung naka-tick mo itong opt-in checkbox na ito**!
    - *(Para sa `STUDENTS` source naman ay ang `STUDENTS` photo na mismo ang default `photoRaw` niya.)*
    - Sa page HTML ay may student photo styling na may `height: auto !important` para hindi magstretch nang pahaba o mag-iba ang aspect ratio nang malala.

#### Apply Safety (`BV2_BU_LOCK` at `PUT {title, content}` `publish=false`)
- Bago ma-apply: kailangan mong mag-`Preview Blogger Updates` muna (`previewBloggerUpdates` — zero `PUT` calls sa blog!). Nagla-lock ito ng `BV2_BU_LOCK` sa server.
- Ang **`Apply Blogger Updates`** button sa CC ay **gumagamit ng exact params ng huling Preview mo (`state.lastPrev.bu`)** at naka-check rin sa engine ang `source` ng lock (`BV2_BU_LOCK` `src` match)! Kaya hindi mo mapapaltan nang aksidente ang scope niya habang pinipilit mo siya!
- Ang pag-write sa Blogger ay isang **`PUT` sa `?publish=false`** na ang **body ay `{title, content}` lang**:
  - **Walang `url` sa PUT body** → **hindi nagbabago ang URL slug** ng page! At may post-verify `getPage` check pa para ma-verify!
  - **`publish=false`** → **hindi nagbabago ang publish status ng page** (hindi magiging LIVE ang mga `DRAFT` pages, at LIVE pa rin ang mga `Published`!).
  - **Logo safety:** **hindi pinapalitan ang logo `5L3LOXc.png`** (at kapag blanko ang `LOGO_URL` sa V2 `SETTINGS`, pinananatili ang existing logo URL sa page!).

---

### Tab 8 — `Blog Dates` (Ang nag-iisang phase na nagpapalit ng `SINCE` / `VALID UNTIL` sa Blogger pages!)

- **Method sa engine:** `replaceDatesOnly` sa HTML body ng page + Blogger `PUT` **`?publish=false`**!
  - Pinapalitan nito lamang ang laman ng `SINCE` o `DATE OF MEMBERSHIP` at `VALID UNTIL` sa page — **hindi** nagbabago ang logo, photo, inner `NAME:`, grade, password, o publish status, at **hindi nagbabago ang URL slug** (may post-verify `getPage` pa na tumitingin kung `oldUrl` pa rin ang `url` ng page!).

- **Saan kukuha ng petsa ang engine (`planDatesTargets`)?**
  1. **May `since` sa `datesSince` box mo:**
     - Ang `SINCE` mo iyon (formatted as nice date gaya ng `December 1, 2026`).
     - Kapag **blanko ang `datesValidUntil` box**: **awtomatikong `SINCE + 2 years`** ang gagawing `VALID UNTIL` — **leap-year clamped** (`addYears` — hal. Feb 29 + 2 yrs → Feb 28!). Puwede mo namang maglagay ng custom `validUntil` date kung gusto mo ng ibang `VALID UNTIL`.
     - *(Detalye ng form: ginagamit ng UI ang `validUntil` field lamang kapag may laman ang `since` box — para malinis at hindi magka-mismatch sa date formula ng engine!)*
  2. **Blanko ang `since` box:**
     - Maghahanap ang engine ng tugmang row sa **V2 `BLOG DATES`** tab (`PROGRAM`, `BATCH`, `SINCE (DATE OF MEMBERSHIP)`, `VALID UNTIL`) gamit ang `batch` filter mo sa paghanap!
     - **Bago ang lahat:** ang data rows ng V2 `BLOG DATES` tab ay **blanko by default** (sadya para walang ibang petsang malagay na hindi mo pinilian!). Kaya kapag hindi pa sila pinupunan at blanko din ang `since` box mo, ibabalik ng engine ang `ok: false` na may malinaw na Taglish na paalala at **direct link papunta sa V2 `BLOG DATES` tab**! Punan mo doon ang `SINCE` (o lagyan ng `since` sa box ng CC) pagkatapos ay i-Preview ulit!

- **Scope rules (`program` at `batch` — tandaan!):**
  - Sa `datesProgram` dropdown: ang unang option ay **`ACTIVE_PROGRAM mula sa SETTINGS`** (`value = ""` — walang `"ALL"` literal na option sa dropdown — kaya **never nagpapadala ng `program: "ALL"`** sa engine na wala namang `"ALL"` handling sa `planDatesTargets`!). Parehas din sa `buProgram` — makakapili ka ng blank/ACTIVE o specific program code (`CSA`, `CBLP`, etc.).
  - `datesBatch` dropdown: puwedeng specific batch label (hal. `CSA BATCH 18` — gumagamit ng strict `normBatch` / `sameBatch` matching kaya hindi pinagkakamalang pareho ang `BATCH` na walang numero at ang `BATCH 09`!), o **`ALL batches` (`batch: "ALL"`)** — **sa `batch` ay suportado ng engine ang `"ALL"`** (`up(pBatch) !== "ALL"` guard!). Default nito sa dropdown ay ang `activeBatch` mo.
  - **Manual `pageIdsText`:** kapag maglalagay ka ng specific numeric `PAGE IDs` sa box na iyon (hiwalay sa comma, space, o newline), **ang manual IDs na iyan LAMANG ang magiging target pages** — ni-bi-bypass nito ang program/batch filter ng target pages, *pero* ang `SINCE` at `VALID UNTIL` ay kukunin pa rin mula sa `since` box o sa tugmang row ng `BLOG DATES`!

- **Lock & Typed Confirm Flow (`UPDATE N`):**
  - `Preview Dates` (`previewDates`) ay gumagamit lamang ng `getPage` reads sa Blogger — **zero PUT / zero page changes!** Sine-save nito ang **`BV2_DATE_LOCK`** na may eksaktong listahan ng `PAGE IDs` na naka-target at isinasaad sa result box ang `summary.pagesInExactLockedScope` (`N`), kasama ang `sinceTarget` at `validUntilTarget` dates!
  - Kapag pinindot mo ang `Apply Dates to Locked Pages`: unang nagpo-probe ang UI (`applyDates` **walang `typedConfirm`** — ang engine mismo ang sumasagot nang may `needConfirmText` at exact `UPDATE N` **bago gumawa ng kahit anong page update**!).
  - Ipapa-type sa iyo ang **`UPDATE N`** (`N` = `pagesInExactLockedScope`). Kung `UPDATE 0` ang scope — **ni-bi-block din naman ng UI (`0 items` notice) para walang sayang na run!**
  - Pagsangayon ng `UPDATE N` → saka niya lang ipu-`PUT` ang mga naka-lock na exact `PAGE IDs` (`?publish=false` at chunked cursor chain), at kinukuha rin nito ang `UPDATED AT` / `PAGES UPDATED` metadata sa **V2 `BLOG DATES`** matching row (V2 lamang, hindi external)!

---

### Tab 9 — `Phase 5 — Trash` (Dalawang Magkaibang Process — Malinis na Pinaghihiwalay)

Dalawang hiwalay na card ang nasa tab na `Phase 5 — Trash`. **Magkaiba sila ng source ng listahan, rules, at backup behavior — basahin mo ito nang maigi bago mag-Apply!**

#### 5A. Delete Failed Pages (`previewDeleteFailed` / `applyDeleteFailed` — Card 1 sa tab na ito)

**Ano ang kina-candidates (Ano ang kasama at hindi kasama)?**
- Kumukuha mula sa **V2 `STUDENTS`** lamang ng mga estudyanteng:
  - `RESULT` ay **`FAILED`**;
  - At ang kanilang grade ay **mas mababa sa passing grade (default `75`)**!
  - **Missing / blanko grade:** ang mga `FAILED` na **walang grade / blanko ang grade** ay **hindi kasama by default** — malalagay lang sila kapag sinadya mo at na-tick mo ang checkbox na **`allowMissingGrade`** (`delFailAllowMissingGrade`)!
  - Scope filters: **`group` (`delFailGroup` — specific batch o `"ALL"` = lahat ng batches)** at **`program` (`delFailProgram` — program code o `"ALL"`/`""` para walang program filter — ang UI ay nagse-send ng `program: ""` kapag `ALL` ang pinili mo!)**.
  - Hindi kasama ang mga may `PAGE STATUS` na `TRASHED` na!
  - **`DRAFT` pages ay SKIPPED by default!** Ang `allowDrafts` (`delFailAllowDrafts`) ay **OFF / unchecked by default** — kasama lamang ang isang DRAFT page kung eksplisito mong naka-tick itong checkbox na ito!
- Gumagamit ang Preview ng **Blogger `getPage`** para ma-verify kung ano talaga ang status ng page ngayon (`LIVE` vs `DRAFT`) bago i-lock (`fPrev` result box).

**Ano ang ginagawa niya pag in-Apply mo na (`TRASH N` + HTML backup first)?**
1. **Lock check:** Kailangan may nakuha kang valid lock mula sa `previewDeleteFailed` (`BV2_DEL_LOCK` sa server — `state.delFailLock` sa UI). Kumuha siya muna ng safe probe sa server (walang `typedConfirm` → 0 deletions!) para makuha ang eksaktong **`TRASH N`** phrase (`lockCount`).
2. **`TRASH 0` Protection:** Kapag `0` ang `willTrashToTrashBin` / locked count, **ni-bi-block namin ito sa UI** — **hindi magpop-open ng `TRASH 0` modal at walang ipapadala pang `applyDeleteFailed` call para mag-delete!** Tingnan mo muna ang Preview summary para malaman kung bakit 0 (baka kulang sa grade, lahat ay DRAFTs at `allowDrafts` ay OFF, o `TRASHED` na sila lahat)!
3. **Pagkatapos mag-type ng exact `TRASH N` — sa mismong bawat page bago ito tanggalin:**
   - **Double-verification bago i-delete:** Tinitingnan muli niya via `getPage` kung kukunin pa rin ang page (kapag hindi makuha via `getPage` ay **ni-skip** at hindi diniretsong dine-delete!), tinitingnan kung `DRAFT` ba siya at pinayagan mo ba (`allowDrafts` — kapag `DRAFT` at hindi pinayagan, **skipped!**), at **kinu-check niya ang inner `NAME:` sa page HTML** — kapag may inner `NAME:` doon na **hindi nagtu-tugma sa pangalan ng estudyante na iyon (`namesMatchCleanly`)**, **NI-SKIP NIYA PARA SA IYONG PROTEKSYON!**
   - **Private `.html` backup muna sa Drive:** Ise-save muna niya ang buong HTML ng page (`BACKUP_<pageId>_<name>_<timestamp>.html`) sa **private Drive folder `ACTI V2 Page Backups`**!
     > **Backup fail = NO DELETE!** Kapag nag-error o nag-fail ang pag-save ng `.html` backup niyon page na iyon sa Drive, **HINDI siya dedelehin (skip at may error note)**! Isang malinaw na crash-safe intent ito.
   - **Sa V2 `STUDENTS` lamang** pinipindutan niya ang `PAGE STATUS` (hal. `"TRASHING (...)"`) para malaman mo ang ginagawa (V2 lamang, hindi `16ZF`).
   - **Ano ang mangyayari sa page mismo sa Blogger:**
     - **`LIVE` pages → Blogger Trash (`useTrash=true`)** → recoverable sa Blogger dashboard → `Pages` → `Trash` (nasa ~30 araw sila naka-keep doon bago permanenteng linisin ng Blogger)!
     - **`DRAFT` pages (lamang kung sadyang naka-ON sa iyo ang `allowDrafts`):** permanent delete sila sa Blogger (`DRAFT` pages kasi sa Blogger ay hindi pumupunta sa Trash folder — kaya sinadya naming naka-OFF default ang `allowDrafts`!).
   - Nagtiti-trash din siya ng mga naiwang hindi na ginagamit na **Drive `qrIds`** (QR files sa Drive Trash) ng rows na tinanggal!

#### 5B. Guarded Trash by Page IDs (`previewGuardedTrash` / `applyGuardedTrash` — Card 2 sa tab na ito)

**Para saan ito at ano ang pinagkaiba niya sa 5A?**
- Ito ay para **ikaw mismo ang magturo ng specific Blogger `PAGE IDs`** — **HINDI siya kumukuha mula sa `RESULT = FAILED` listahan ng V2 `STUDENTS`**!
- **Ano ang ilalagay sa `guardIdsText` box?** **Numeric Blogger `PAGE IDs` lang** (mga 18–19 digits na numero ng Blog page IDs mo — hiwalay sa space, comma, o newline, hal. `7503347554170772155 5312806388103000852`).
  - *Hindi URL o Blog ID ang hinihiling dito — numeric Page IDs mula sa Blogger Page URLs/ID ng mga pages mo mismo!*
  - (Blanko ang box = hindi tumatakbo ang preview — maglalagay ng paalala sa UI!)
- **Ano ang rules niya sa pages?**
  - **LIVE pages lang** ang nila-lock sa Preview (`lockedLiveTargets`)! Kada ID ay dine-double check via `getPage`:
    - **Makikita ang `LIVE` → ALLOWED** (bubuuin bilang locked target).
    - **`DRAFT` → SKIPPED** (`SKIPPED — DRAFT pages ay hindi ginagalaw dito` — walang DRAFT na pwedeng masama rito! Ang DRAFTs lang pwede sa 5A kapag naka-tick ang `allowDrafts`).
    - **Not-found sa blog → SKIPPED** (`NOT FOUND` — hindi galawin!).
- **Trash via Blogger Trash (`useTrash=true`), walang HTML backup sa Drive rito:**
  - Sa Apply niya (`applyGuardedTrash` → `actionGuardedTrash` na `dryRun` ay off nang naka-lock), lahat ng naka-lock na LIVE page IDs ay dide-double verify ulit via `getPage` kung `LIVE` pa rin sila (`up(gp.data.status) !== "LIVE"` → skip!) bago gamitan ng **Blogger Trash (`useTrash=true`)**!
  - **Recoverable sa Blogger Trash** (mga ~30 araw).
  - **Hindi siya gumagawa ng `.html` backup files sa Drive sa folder na `ACTI V2 Page Backups` (iyon ang feature ng 5A!) at hindi rin siya naga-trash ng extra Drive QR files!** (Kasi sa 5B ay ikaw mismo ang pumipili ng manual list ng `PAGE IDs` — wala siyang `stuRow` na hinahanap mula sa `STUDENTS`.)
- **Apply lock (`TRASH N`):**
  - Kailangan ng Preview muna (`BV2_GUARD_TRASH` lock sa server).
  - Sa Preview, maaaring mag-return ito ng `lockCountForUi = 0` (hal. lahat ng IDs na ibinigay mo ay `DRAFT` o `NOT FOUND` lang) — **at tulad din ng 5A, ni-bi-block ng Control Center UI ang `TRASH 0`** para hindi magpatakbo nang walang laman!
  - Kung `N > 0`: probe muna (`0` changes), ipapa-type ang eksaktong **`TRASH N`**, at sa katapusan ay binubura rin ng engine ang `BV2_GUARD_TRASH` lock sa Script Properties (`spDel`) at nagsusulat ng isang row sa V2 `RUN LOG` (`GUARDED TRASH PAGES`)!

---

### Tab 10 — `Cert & ID Lists` (Phase 6 — `certCheck` at Direktang `.xlsx` Browser Download!)

#### Paano hini-compute ang Passers (`certCheck` / `computeCertPlan` sa V2 `STUDENTS`):
- Basahin nito ang **V2 `STUDENTS`** gamit ang napiling `program` at `batch` sa `Cert Check` card:
  - *Teknikal na note para sa developer/curious:* `program` at `batch` dito sa `computeCertPlan` ay walang literal `"ALL"` string handler, kaya **ang Control Center UI ay nagse-send ng `""` (empty string) kapag `ALL` ang napili mo** sa `certProgram` o `certBatch` dropdown! (At **hindi siya nagpapadala ng `group` param** para walang fallback confusion!). Para sa `certExport`, ginagamit niya ang **`state.certUi.scope`** — ang exact `program`/`batch` ng huling Cert Check mo (hindi nagbabago kahit magpalit ka pa ng dropdown pagkatapos mag-Cert Check)!
- **Sino ang itinuturing na Passers?**
  - May **`RESULT === "PASSED"`**, **o** (kapag hindi siya `FAILED`) ay **grade na pasok sa `PASSING_GRADE` threshold sa V2 `SETTINGS` (`PASSING_GRADE`, default `75`)**!
  - **Ang `RESULT === "FAILED"` ay laging hindi kasama — never considered passers dito!**
- **Ano ang ibig sabihin ng "missing cert" (`hasMissing`)?**
  - Kapag ang `CERT NO.` sa V2 `STUDENTS` ay **blanko** o **naglalaman ng `FOR UPDATE`** (`missingCertNumbers` check sa engine)!

#### Interactive Checklist sa Cert Check Result (`cPrev`):
- Makikita mo ang listahan ng passers sa scope na may `<input type="checkbox" data-bv2-certrow="...">` bawat isa, kasama ang `CERT NO.` badge (o `Walang CERT NO.` red badge) at `May NAME DIFF` warning badge kung may pinagkaiba ang pangalan!
- **Defaults ng Ticks:**
  - Mga passers na **may valid na `CERT NO.`** → **naka-TICK (`checked`) by default**!
  - Mga passers na **walang `CERT NO.` o may `FOR UPDATE` (`hasMissing = true`)** → **naka-UNTICK by default**!
  - *(Itong sync na ito sa `state.certTicks` at sa mismong HTML `checked` ng checkbox ay verified ng UI tests natin para siguraduhing ang nakikita mo sa screen ay 100% pareho sa ipapadala!)*

#### Ano ang ipapadala kapag pinindot mo ang `Download .xlsx Now` (`certExport`)?
- **Mga `excludeRows`:** Ang mga **naka-untick na passers** (`state.certTicks[row] === false`) ay pinapadala bilang array ng row numbers sa **`excludeRows`**! *Kaya pinapayagan kang mag-export kahit ilan pa ang passers sa batch na walang `CERT NO.` pa — basta naka-untick sila!*
- **Mga laging nagpo-protekta sa iyo (engine-level refusals — niri-return bilang `ok: false` at hindi na magda-download!):**
  1. **Walang naka-tick:** Kapag lahat ng passers ay naka-untick (`included === 0`), hindi tumatawag ang UI sa engine — maglalabas lang ito ng friendly notice (`Walang naka-tick na passers para i-export`)!
  2. **Missing `CERT NO.` sa mga NAKA-TICK:** Kung nag-tick ka mismo ng row na **walang `CERT NO.` o `FOR UPDATE` pa** sa V2 `STUDENTS` niya, **tanggi ang engine (`missingCertNumbers`)** at sasabihin niya: punan muna ang `CERT NO.` sa **V2 `STUDENTS` col `AA`** o i-untick sila! *(Walang 0-cert rows na nakakalusot sa `.xlsx`!)*.
  3. **`NAME DIFFERENCE` check (`confirmNameDiff`):** Kung may kasama sa naka-tick na passers ang may **`hasDiff: true`** (`NAME DIFFERENCE` badge), **kailangan naka-tick ang checkbox na `Confirm name difference`** (`certConfirmDiff` sa UI → `confirmNameDiff: true` sa engine)! Kapag naka-untick ang checkbox na iyon habang naka-tick ang isang may name diff, ibabalik ng engine ang **`confirmDiffRequired`** error message (`confirmNameDiff` never auto-checked sa UI!) at **hindi magda-download hanggang ma-confirm mo o i-untick mo iyon**!
- **Dalawang `.xlsx` Format na mai-download (`kind` radio buttons sa card):**
  1. **`Certificate List`** (`kind: "certificate"` — default!):
     - Sheet name sa `.xlsx`: **`Certificate`**
     - Columns: **`NAME`** (column width **36**) at **`CERT. NO.`** (column width **18**) — verified sa test harness natin!
  2. **`Membership List`** (`kind: "membership"`):
     - Sheet name sa `.xlsx`: **`Membership`**
     - Columns: **`FIRST NAME`**, **`MIDDLE NAME`**, **`LAST NAME`** (all caps, column widths **26, 26, 26**) at **`CERT. NO.`** (column width **18**)!

#### Ano ang mangyayari pag may `.xlsx` na? (Direct Browser Download — HINDI magbubukas ng Google Sheet Tab!)
1. Ang Apps Script ang magbu-build ng **totoong OOXML `.xlsx` file bytes** (`PK` ZIP header + valid Excel worksheets XML — verified sa end-to-end Python `zipfile`/`xml` verifier natin!), ipapack niya sa `base64` at ibabalik sa result na `{ ok: true, isDownload: true, fileName: ..., base64: ... }`.
2. Sa browser mo, gamit ang `downloadBlob` (Blob object URL + `<a download="...">` link click), **ang `.xlsx` file ay direktong nais-sa-save sa iyong computer bilang `.xlsx` file!**
   - **Hindi ito magbubukas ng bagong Google Sheet tab sa browser mo at hindi ito ipinipilit na i-convert sa Google Sheet para ma-download mo!**
3. May lumalabas ding **`Download ulit`** button sa ilalim ng result card pagkatapos ng success — pinipindot mo lang iyon kung gusto mong i-download ulit ang file mula sa memory ng browser mo nang hindi na kailangang mag-tawag ulit sa server!
4. **Drive backup kopya (para sa iyong rekord lamang — private!):** Bilang side-backup sa server, ang engine din ay nagsi-save ng backup copy ng `.xlsx` file sa isang **private Google Drive folder na `ACTI V2 ID & Cert Lists`** sa iyong Google Drive. *(Ibig sabihin: magda-download ka sa browser mo at meron pa ring backup copy sa iyong Drive kung sakaling malimutan mo kung saan mo na-save ang download mo!)*.
5. **Optional na `FOR ID LIST` fill (`fillForIdList` / checkbox `certFillForIdList`):**
   - Kung naka-tick mo ang checkbox na iyon bago mag-Export, pinupunan din ng engine ang **V2 `FOR ID LIST`** tab sa mismong V2 Google Sheet mo (**12 columns** — ginagamit para sa ID printing!) mula sa mga passers na kasama sa export mo! (`excludeRows` rin ang sinusunod nito!) Ang tab na `FOR ID LIST` ay makikita mo rin sa Tab Viewer.

---

## 5. Mga Lumalabas sa Bawat Screen sa BABA ng Lahat ng Tabs ("Persistent Tools")

Sa ilalim ng `bv2MainArea` — hindi nawawala kahit sa alin ka pa sa 10 phase tabs (`sideToolsHtml`) — may tatlong fixed na tool card para sa ikaw na mamamahala:

### 1. RUN LOG (`openRunLog`)
- Kumukuha ng laman ng **V2 `RUN LOG`** tab (kada action ng engine ay nagsusulat ng log entry sa `RUN LOG` ng V2 mo!).
- Awtomatiko itong nila-load (silent background load, hindi naka-block ang mga buttons mo) kapag binubuksan mo ang menu at pwede mo i-click ulit ang **`Load / Refresh RUN LOG`** anumang oras.

### 2. Pause Queue (`PAUSED = YES`) at Resume Queue (`PAUSED = NO`) (`pauseQueue` / `resumeQueue`)
- Kaya tinatawag na "Queue" pause — pumapasok ito sa `PAUSED` value sa **V2 `SETTINGS`** tab mo!
- Kapag pinindot mo ang **Pause Queue**, nagiging `PAUSED = YES` ang queue — tumitigil/humihinto ang mga queues at nagpapakita ang top bar ng **pulang badge na `PAUSED = YES — tumititigil ang queues`**. Dahil background engine tasks (`PAUSED` setting) ito, hindi ito pumapatay ng buhay nang browser connection mo (at ang button na **Stop after this chunk** sa progress bar naman ang naghihinto ng pag-auto-continue ng isang specific run mo sa browser).
- Pinindutin ang **Resume Queue** para ibalik sa `PAUSED = NO` at gumana ulit ang mga chunks sa sunod na pagsagot! Sa bawat tawag nito, nagre-reload rin ng `options` para updated ang status banner.

### 3. Tab Viewer (`readTab` — mag-view ng mga V2 tabs dito mismo sa Control Center!)
- May **`<select>` dropdown ng 22 viewable V2 tabs**:
  - **22 tabs ang kasama** sa viewer: `SETTINGS`, `SOURCE`, `PROGRAM`, `SCHEDULE`, `FOR POSTER`, `FOR POSTER (THIS WEEK)`, `STUDENTS`, `FOR BLOGGER`, `UPDATES IMPORT`, `BLOG UPDATES`, `RESULTS`, `RESULT LINKS`, `BLOG DATES`, `EMAIL TEMPLATE`, `EMAIL PROGRAMS`, `EMAIL INSTITUTES`, `EMAIL LOG`, `SCHOOLS`, `COURSES`, **`maps`** (lowercase na pangalan niya sa workbook — sinuportado nang totoo!), `FOR ID LIST`, at `RUN LOG`!
  - **`START HERE` lang ang hindi kasama sa listahan** (dahil instruction/start tab iyon — laging tanggi ng engine ang pag-`readTab` sa `START HERE` para walang magbasa nang nagaalala). At `VIEW_TABS` ay kumukuha sa eksaktong `tab_specs.json` list na `tab_specs.json` ng 23 tabs minus `START HERE`!
- **Search (`viewerSearch` / `search` param):** Ilagay ang text na hinahanap mo (hal. apelyido ng estudyante, `BATCH 18`, o status gaya ng `PASSED`) — hinahanap siya ng engine **sa buong row** (`search` param), kaya pwede kang mag-filter ng mga `ISAT` rows sa `maps` o `dela Cruz` sa `STUDENTS`! *(Ang text box na ito ay may empty starting value `""` — ang "Hal. apelyido..." ay placeholder lang, hindi value!)*
- **30 rows bawat page (`page` — 0-based sa engine, `Page 1` sa screen mo!):**
  - Ang `readTab` ay nagpapadala ng `{ tab, search, page }` (`page: 0` para sa unang page, `page: 1` pag-click ng **Next →**, `page` bumabalik pababa pag **← Prev**).
  - Makikita mo sa ilalim ng table ang `Page 1 — showing 1–30 of N matching (M total non-blank rows sa '<TAB>')`.
  - Automatic na nagsi-skip ang buttons ng `← Prev` kapag page 0 ka na, at `Next →` kapag wala ng susunod na rows (`hasNext = false`).
- **Links are click-only:** May clickable link sa result na **"Open V2 `<tab>` sa Google Sheets ↗"** (`v2TabUrl`) — bumubukas lamang ito **sa bagong browser tab kung ikaw mismo ang pipindot** (`target="_blank" rel="noopener noreferrer"`), **walang awtomatikong nagbubukas ng bagong tab** sa background!

---

## 6. Common Issues & Paano Ayusin (Troubleshooting sa Taglish)

| Nararanasan / Nakikitang Message | Dahilan | Paano Ayusin (Hakbang-hakbang) |
| :--- | :--- | :--- |
| **"Connection Setup Needed"** / `missingConfig: true` — nakalagay na "Hindi pa naka-set ang `BLOGGER_V2_GAS_URL` o `BLOGGER_V2_GAS_TOKEN` sa Vercel..." | Hindi pa nilalagay sa Vercel ang dalawang env variables, o nalagay pero hindi pa ni-Redeploy ang website! | 1) Pumunta sa Vercel → Settings → Environment Variables → idagdag ang `BLOGGER_V2_GAS_URL` (`/exec` URL) at `BLOGGER_V2_GAS_TOKEN` para sa **Production at Preview**. 2) Siguraduhing naka-run ang `setupWebToken` sa Apps Script (para laman na ang `BV2_API_SECRET`!). 3) Pumunta sa Vercel → Deployments → `⋯` → **Redeploy**! |
| **`ok:false` / `badSecret: true`** — "Hindi tumugma ang `BLOGGER_V2_GAS_TOKEN` sa Vercel sa `BV2_API_SECRET` ng Apps Script!" | Magkaiba ang token na nakalagay sa Vercel sa naka-save sa Script Properties ng Apps Script (o merong napag-iba na kapag ni-re-run mo ang `setupWebToken`!). | Pumunta sa Apps Script → **Project Settings → Script Properties** → tingnan ang kasalukuyang value ng **`BV2_API_SECRET`** → kopyahin iyon nang eksakto (walang spaces!) at ilagay sa **Vercel `BLOGGER_V2_GAS_TOKEN`** (Prod at Preview) → **Redeploy** sa Vercel! (Kapag pinindot mo ulit ang `setupWebToken` o `resetWebToken`, binibigyan niyan ng bagong fresh token — kaya huwag pindutin iyon nang hindi inu-update ang Vercel env! Kung naka-share nang hindi sinasadya ang token mo, pindutin mo iyon para magpalit nang bagong token.) |
| **"nagpapakita ng Google sign-in / login page"** / `looksHtml: true` (`engineUnreachable: true`) | Naka-set sa `Only myself` (o `Anyone with Google account`) ang Web App deployment mo, o `/dev` URL ang nilagay mo sa `BLOGGER_V2_GAS_URL`! | Pumunta sa Apps Script → **`Deploy` → `Manage deployments`** → click **`✏️ Edit`** → siguraduhing: **Deployment type:** `Web app`, **Execute as:** `Me`, **Who has access:** **`Anyone`**, **Version:** `New version` → click **`Deploy`**! I-check din sa Vercel `BLOGGER_V2_GAS_URL` na ang naka-paste ay eksaktong `/exec` URL (`script.google.com/macros/s/.../exec`), hindi `/dev` at hindi Google Sheet link! |
| `ok:false, needsSecretSetup:true` ("Apps Script engine ay naka-paste... PERO walang `BV2_API_SECRET` pa sa Script Properties!") | Naka-paste mo na ang code pero hindi mo pa nina-run ang `setupWebToken`. | Sa Apps Script dropdown sa itaas, piliin ang **`setupWebToken`** → **`Run`** → i-Allow permissions → kopyahin ang token → ilagay sa Vercel `BLOGGER_V2_GAS_TOKEN` → Redeploy! |
| Sinimulan ko ang Preview/Apply ngunit nag-time out sa proxy (`timedOut: true` — 52 seconds lumipas) | Ang isang mabigat na chunk (hal. madaming pages nire-read via `getPage`) ay hindi natapos sa loob ng 52s HTTP round-trip bago kami sumuko sa client connection (posible pa rin siyang tumatakbo o nakatapos sa loob ng GAS!). | 1) Huwag ma-stress — bumalik ka lang sa **Preview** o buksan ang V2 `RUN LOG` tab o gamitin ang **Run Log** tool sa ibaba ng menu para makita kung natapos ba siya! 2) Ang mga malalaking operations sa engine ay **~25s budget per chunk** (`WORK_BUDGET_MS`) na automatic nang binabalik sa `nextCursor`, pero kung marami ang blogs API retries, maaaring maabot pa. 3) Naka-lock sa duplicate protection: Create Pages ay nagre-re-index ng buong blog LIVE+DRAFT (`BV2_BLOG_IDX_CREATE`), at emails ay may `EMAIL LOG`/`SENT` guard. 4) Puwede ring gamitin ang **Pause Queue (`PAUSED = YES`)** para ipahinto ang magagamit na queues! |
| `BLOG DATES` error kapag nag-Preview Dates na walang `since` sa box | Ang `BLOG DATES` tab ng V2 mo ay may **blankong data rows by default** (walang hula-hulang dates na pinipili ng engine para sa iyo!). | Maglagay muna ng laman sa V2 **`BLOG DATES`** tab (`PROGRAM`, `BATCH`, `SINCE`, `VALID UNTIL`), *o* mag-type ng date sa **`since`** box ng `Blog Dates` card (hal. `2026-12-01` — automatic na magiging `SINCE + 2 years` ang `validUntil` kapag iyon naman ay blanko!). |
| May di ko napalit na School o Course sa Poster mula sa `maps` tab | Sa `maps` tab, hindi sapat na nandoon ang `SUGGESTED OFFICIAL` — hindi ginagamit nang automatic ang suggestions! | Sa V2 **`maps`** tab: punan mo ang column F (**`APPROVED VALUE`**) ng official name na gusto mo at palitan ang column E (**`STATUS`**) papunta sa **`APPROVED`**! |
| `applyBloggerUpdates` nagrereply `Preview Blogger Updates muna!` o ng `BV2_BU_LOCK` mismatch | Gumagamit ang Blogger Updates ng Preview lock (`BV2_BU_LOCK`) at kasalukuyang lock `source` (`16ZF` vs `STUDENTS` vs `BLOG UPDATES`) — kung pinalitan mo ang `source` pagkatapos ng Preview, hindi tugma ang lock! | Pindutin ulit ang **`Preview Blogger Updates`** sa mismong `source` na gustong i-apply, pagkatapos ay i-`Apply` agad (gamit din ang exact settings ng huling Preview mo!). |
| `certExport` nagbabalik ng `NAME DIFFERENCE` error (`confirmDiffRequired`) o `missingCertNumbers` | Naka-tick ang passers na walang `CERT NO.` (`FOR UPDATE`) o may mga naka-tick na may `hasDiff` pangalan pero hindi pa naka-check ang `Confirm name difference` checkbox! | Sa result card ng **Cert Check**: i-untick ang mga passers na `Walang CERT NO.` pa (o i-fill ang `CERT NO.` sa **V2 `STUDENTS` col AA** at mag-Cert Check ulit), at **i-tick lang ang checkbox na `Confirm name difference`** kung pinili mo nang sadyado ang mga may `NAME DIFF`! |
| Upload ng result `.xlsx` ay tinanggihan bilang masyadong malaki (`2.5 MB` limit sa browser box) | Malaki ang `.xlsx` para i-encode nang base64 sa loob ng Vercel serverless HTTP payload (~4.5 MB limit). | I-upload mo muna ang `.xlsx` file mo sa **Google Drive mo bilang Google Sheet** (`New` → `File upload` → i-convert to Google Sheets), kopyahin ang **Google Sheet link**, at gamitin ang **Google Sheet link option** sa `Results` tab! O kaya i-copy-paste ang results table sa V2 **`RESULTS`** tab at gamitin ang ikalawang card (**From V2 `RESULTS` tab**)! |
| Losing track habang nagta-trash: ano ang mas OK sa 5A vs 5B? | Gusto mo lang ng failed pages na may backup muna vs specific manual IDs mo na LIVE lang? | - Kung ayaw mong mag-isip sa mga ID pero mga **`FAILED` sa V2 `STUDENTS` na < passing (75)** lang ang target mo at gusto mo ng **automatic `.html` Drive backup sa `ACTI V2 Page Backups` muna bago mag-trash** (at `TRASHED`/`DRAFT` by default skipped) → gamitin ang **5A Card 1**.<br>- Kung may listahan ka ng specific **`PAGE IDs`** na dapat ilipat at **LIVE lang at Blogger Trash (`useTrash=true`)** ang gusto mo nang diretso (`DRAFT` ni-skip, walang HTML backup dito) → gamitin ang **5B Card 2 (Guarded Trash)**! Lahat ng LIVE trash mo dito ay **recoverable sa Blogger Trash** (~30 araw)! |

---

## 7. Para sa Iyo Mismo (Developer Check — kung gusto mo mag-verify gamit ang tests sa repo)

Lahat ng binuo sa `Blogger Auto V2` ay may kasamang automated tests sa repo (hindi kailangan ng internet para patakbuhin sila — mock Sheets/Drive/Blogger/MailApp at local fake HTTP server ang ginagamit nila!):

1. **Rebuild ng `Code.gs` at `appsscript.json` mula sa source files** (`apps_script_v2/src/*.js` — 14 modules):
   ```bash
   python3 apps_script_v2/build.py
   ```
   *(Binubuo nito ang `apps_script_v2/Code.gs` — kapag mag-edit ka ng `src/`, patakbuhin ito at kopyahin ang `apps_script_v2/Code.gs` papunta sa `blogger-v2-deliverables/Code.gs`!)*

2. **End-to-end 114-assert engine verification** (naghihingi lang ito ng `python3` standard library para sa PNG/XLSX byte verification — **0 external spreadsheet writes** naa-assert sa bawat hakbang!):
   ```bash
   python3 apps_script_v2/build.py && node apps_script_v2/test/final_verify.js
   ```

3. **Control Center UI tests (`js/blogger-v2.js` sa VM minimal DOM)** + **Proxy route tests (`/api/blogger-v2` + `bloggerv2` permission)** + **full repo regression suite**:
   ```bash
   node --test tests/blogger-v2-ui.test.js tests/blogger-v2-route.test.js tests/admin-permissions-ui.test.js
   node --test tests/*.test.js
   ```

**Mga kasalukuyang naka-pasa na halaga:**
- **114/114** GS engine mock assertions (may strict zero-writes sa external sheets guard!)
- **17/17** `js/blogger-v2.js` UI behavior tests (10 tabs, locks, typed confirms, email holds, Mary Joy defaults, `certExport` `.xlsx` browser download, tab viewer, clean unmount)
- **8/8** `/api/blogger-v2` proxy & `bloggerv2` permission tests
- **863/863** buong repo `tests/*.test.js` regression suite!
