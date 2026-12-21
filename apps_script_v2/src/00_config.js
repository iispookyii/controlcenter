/* ==========================================================================
 * ACTI BLOGGER AUTO V2 — GOOGLE APPS SCRIPT ENGINE (GS Engine para sa Control Center)
 *
 *  Paano kumonekta (sinabi mo: GS code ang engine, Control Center ang FRONT-END lang):
 *   1. Ang file na ito ay isasalpak sa Google Sheet na **ACTI BLOGGER V2**
 *      (`1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY`) sa `Extensions → Apps Script`
 *      (`Code.gs`). Naka-paste din ang kasamang `appsscript.json`.
 *   2. I-Deploy bilang **Web app** (`Execute as: Me` — dapat Google account na Blog Admin sa
 *      `acti-passers.com` at may Editor sa Drive `QR UPLOADING` folder; at
 *      `Who has access: Anyone` para makapasok ang server ng Control Center nang walang
 *      Google login page — protektado ito ng `BV2_API_SECRET` secret token!).
 *   3. Sa Vercel (Control Center website) ilalagay mo ang 2 env variables:
 *        `BLOGGER_V2_GAS_URL`   = URL ng Apps Script Web App (nagtatapos sa `/exec`)
 *        `BLOGGER_V2_GAS_TOKEN` = ang secret na nasa Script Property na `BV2_API_SECRET`
 *   4. Lahat ng botones sa bagong sidebar tab ng Control Center na **`Blogger Auto V2`**
 *      ay tumatawag sa engine na ito via `/api/blogger-v2`. Si Control Center ang
 *      nagpapakita ng mga Preview tables, checkboxes, buttons, progress bar, at modal —
 *      ITO ang Apps Script ang nagsasagawa ng Blogger / Drive / QR / Sheets / Mail logic.
 *
 *  SAFETY RULES SA ENGINE NA ITO:
 *   - EXTERNAL SPREADSHEETS AY STRICTLY READ-ONLY (`SpreadsheetApp.openById(id)` + `getRange(...).getValues()`
 *     o `getDisplayValues()` lamang — HINDI SUMUSULAT SA KANILA KAHIT ISANG CELL!):
 *       • `1Yzru0` = ACTI REGISTRATION (`SOURCE` tab — 30 cols A–AD — registration details!)
 *       • `18Rk` (o `1jEI`) = `PROGRAM` (`GROUPS` batches) + `FOR BLOGGER` (`PAGE ID` hints) — read-only!
 *       • `16ZF` = `NEW BLOGGER UPDATE` (`Sheet1` — grado, cert, photo link, password) — read-only!
 *     Walang `IMPORTRANGE`. Walang pagsulat sa `1lMW` o sa 41-col tab nito.
 *   - ANG SINUSULATAN LANG NG SCRIPT AY ANG SARILING V2 WORKBOOK (`1xaW06...` — `assertOwnTab` guard bago mag-write!)
 *     at mga specific na ginawa nitong mga outputs sa Drive (QR PNGs sa `QR_FOLDER_ID` (`QR UPLOADING`), HTML backups
 *     sa `ACTI V2 Page Backups`, at `.xlsx` lists sa `ACTI V2 ID & Cert Lists`), Blogger API calls kapag pinili mo ang
 *     Apply actions, at result emails kapag pinili mo ang Send.
 *   - PHONE/DATES RULE: Ang `SINCE`/`DATE OF MEMBERSHIP`/`VALID UNTIL` sa existing pages ay HINDI ginagalaw ng Phase 4.
 *     Sa hiwalay na menu lang (`Additional — Dates Update`). `publish=false` default kaya hindi pinapublish ang drafts.
 *   - Sa Blogger updates, ang `url` field ay HINDI isinasama sa PUT body (`{title, content}` lang) at hinihingi ang
 *     `getPage` verification pagkatapos para ma-verify na hindi nagbago ang URL slug!
 *   - Sa bawat HTTP chunk na tinawag ng Control Center, may ~26 second work budget ang mga maramihang Apply runs
 *     (`WORK_BUDGET_MS`) — bumabalik ito ng `done: false` at `nextCursor` kaya awtomatikong tinutuloy ng browser
 *     ng Control Center ang sunod-sunod na chunks kasama ang progress bar!
 * ========================================================================== */

var CFG = {
  V2_SS_ID: "1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY", // ang "ACTI BLOGGER V2" workbook — sariling data ng V2
  TZ: "Asia/Manila",
  BLOG_ID_DEFAULT: "7849997954804289339",
  BLOG_URL_DEFAULT: "https://www.acti-passers.com",
  INTAKE_SOURCE_DEFAULT: "1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk", // ACTI ONLINE REGISTRATION V2 — SOURCE
  MASTER_SOURCE_DEFAULT: "18RkOjQvqMqAcZPD-YRymzCr8DNXgtOkoZqacVIWZ5C0", // 18Rk — PROGRAM (GROUPS) at FOR BLOGGER hints
  UPDATES_SOURCE_DEFAULT: "16ZFhm3XXFxmmr8VX6P71CfHkBEYRGGtV81yRQ1EvCS8", // 16ZF — NEW BLOGGER UPDATE (Sheet1)
  QR_FOLDER_DEFAULT: "135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5", // Drive folder `QR UPLOADING`
  BLOGGER_API: "https://www.googleapis.com/blogger/v3",
  DRIVE_API: "https://www.googleapis.com/drive/v3",
  DRIVE_UPLOAD: "https://www.googleapis.com/upload/drive/v3",
  XLSX_MIME: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  CC_ACCOUNT: "management@actinst.com", // binibigyan ng private Reader permission sa .xlsx files para ma-download ng CC server!
  WORK_BUDGET_MS: 25 * 1000, // ~25s max work bawat `doPost` call para laging safe sa 60s timeout ng Vercel!
  EMAIL_RE: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
};

var TABS_SPEC = __TAB_SPECS__;
var SEED_SCHOOLS = __SEED_SCHOOLS__;
var SEED_COURSES = __SEED_COURSES__;
var PAGE_TEMPLATE = __PAGE_TEMPLATE__;

var SHARED_EMAILS = { "operations@actinst.com": true, "examresults@acti.ph": true };
var PROGRAM_CODES = ["NCB", "CJB", "CTP", "CBLP", "CAS", "CSA", "CIAS", "CPS", "CFRS", "CFMA", "CFAS", "QB&XA"];
var PROGRAM_NAMES = {
  NCB: "National Certified Bookkeeper",
  CJB: "Certified Junior Bookkeeper",
  CTP: "Chartered Tax Professional",
  CBLP: "Certified Business Law Paralegal",
  CAS: "Cost Accounting Specialist",
  CSA: "Certified Accounting System Auditor",
  CIAS: "Certified Internal Audit Specialist",
  CPS: "Certified Payroll Specialist",
  CFRS: "Certified Financial Reporting Specialist",
  CFMA: "Chartered Financial Management Analyst",
  CFAS: "Certified Fundamental Accounting Specialist",
  "QB&XA": "QuickBooks ProAdvisor and Xero Advisor"
};

// STUDENTS (33 cols A–AG) column indices (0-based):
var ST = {
  email: 0, firstName: 1, middleName: 2, lastName: 3, fullName: 4, program: 5, batch: 6, examDate: 7,
  eligibility: 8, course: 9, school: 10, address: 11, photo: 12, signature: 13, consent: 14, remarks: 15,
  titleName: 16, pageId: 17, pageStatus: 18, liveUrl: 19, qrLink: 20, qrFileId: 21, qrStatus: 22, qrPageUrl: 23,
  result: 24, grade: 25, certNo: 26, resultAt: 27, nameDiff: 28, emailStatus: 29, emailAt: 30, posterLink: 31, updatedAt: 32
};
var ST_TEXT_COLS = [17, 21, 26]; // PAGE ID, QR FILE ID, CERT NO. → plain text `@` laging!

var MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
