// ======================================================================
// 04. SETUP & HEALTH (3 items), Sync SOURCE / PROGRAM mirrors, MAPS suggestions,
//     reference loaders at `SCHEDULE` / `BLOG DATES` helpers
// ======================================================================

var SETTINGS_DEFAULTS = [
  ["BLOG_ID", CFG.BLOG_ID_DEFAULT, "Blog ID ng acti-passers.com (text @)"],
  ["BLOG_URL", CFG.BLOG_URL_DEFAULT, "Public base URL ng blog"],
  ["INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT, "ACTI REGISTRATION (1Yzru0) — SOURCE tab READ-ONLY para sa registration details"],
  ["INTAKE_TAB", "SOURCE", "Tab sa INTAKE_SOURCE_ID (30 cols; row 2 legend inii-skip dahil non-email)"],
  ["INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT, "18Rk (READ-ONLY) — PROGRAM `GROUPS` batch mirror, FOR BLOGGER PAGE ID hints (walang PROGRAM tab sa 1Yzru0!); pwede palitan ng 1jEI ID"],
  ["UPDATES_SOURCE_ID", CFG.UPDATES_SOURCE_DEFAULT, "16ZF NEW BLOGGER UPDATE — READ-ONLY para sa Phase 4 Blogger Updates pull"],
  ["UPDATES_SOURCE_TAB", "Sheet1", "Tab sa 16ZF"],
  ["QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT, "Drive folder kung saan LAHAT ise-save ang ginawang QR PNG (QR UPLOADING)"],
  ["QR_SIZE", "600", "Laki ng QR PNG pixels (200–2000)"],
  ["QR_SUBFOLDER_BY_BATCH", "YES", "YES = subfolder bawat batch sa loob ng QR_FOLDER_ID (hal. QR UPLOADING / CSA BATCH 18). NO = diretso sa root"],
  ["QR_REPLACE_EXISTING", "OFF", "OFF = hindi ginagalaw ang QR kapag `QR PAGE URL` pareho pa rin sa current URL ng page sa Blogger"],
  ["MEMBERSHIP_START", "October 15, 2026", "Initial SINCE para sa mga BAGONG pages lang kapag walang match sa BLOG DATES (hindi sa Phase 4!)"],
  ["MEMBERSHIP_END", "October 15, 2028", "Initial VALID UNTIL para sa mga BAGONG pages lang (o SINCE + 2 yrs)"],
  ["MEMBERSHIP_PASSWORD", "123123", "Initial password sa mga BAGONG pages kung walang CERT NO. pa"],
  ["POSTER_WINDOW_DAYS", "10", "Window days para sa FOR POSTER (THIS WEEK)"],
  ["EMAIL_SENDER_NAME", "ACTI Board of Examination", "Sender name sa result emails"],
  ["EMAIL_REPLY_TO", "examresults@acti.ph", "Reply-To sa result emails"],
  ["EMAIL_APPEND_PASSWORD", "OFF", "OFF default (ang template mismo ang nagpapaliwanag ng password formula)"],
  ["LOGO_URL", "", "BLANGKO = HINDI papalitan ang logo ng mga existing pages (mananatiling 5L3LOXc.png sa CSA)!"],
  ["PASSWORD_MODE", "PRESERVE", "PRESERVE (default): non-blank sheet PASSWORDD/PASSWORD ginagamit; blanko → huwag galawin ang password ng page. DEL_RULE = gumawa mula surname + last 3 cert. NEVER = hindi kailanman galawin."],
  ["ACTIVE_PROGRAM", "CSA", "Default program code sa UI"],
  ["ACTIVE_BATCH", "CSA BATCH 18", "Default GROUPS / batch sa UI"],
  ["PAUSED", "NO", "YES = huminto agad ang lahat ng queue / batch apply runs"],
  ["SCHEDULE_SOURCE_ID", "", "Opsyonal external SCHEDULE spreadsheet ID (read-only). V2 SCHEDULE tab mo ay laging piniprioritize at hindi binubura!"],
  ["TEMPLATE_PAGE_ID", "", "Opsyonal Blogger template page ID para sa Create Pages. Blangko = built-in ACTI template"],
  ["NEW_PAGE_LOGO_URL", "https://i.imgur.com/5L3LOXc.png", "Logo sa BAGONG pages lang (existing pages hindi ginagamitan nito)"],
  ["PHOTO_WIDTH", "1200", "Width param ng lh3 Drive image link sa .student-image (`=w1200`)"],
  ["PASSING_GRADE", "75", "Passing grade (75) kung magfa-fallback sa GRADE kapag blangko/unreadable ang RESULT"]
];

// Action 1: `setupTabs` — missing tabs/headers/SETTINGS keys lang, HINDI binubura ang laman!
function actionSetupTabs() {
  var ss = v2Book(), created = [], hdrFixed = [], keysAdded = [];
  TABS_SPEC.forEach(function (sp) {
    var sh = ss.getSheetByName(sp.name);
    if (!sh) {
      sh = ss.insertSheet(sp.name);
      sh.getRange(1, 1, 1, sp.headers.length).setValues([sp.headers.slice()]).setFontWeight("bold");
      sh.setFrozenRows(1);
      created.push(sp.name);
    } else {
      assertOwnTab(sh);
      var lastC = Math.max(sh.getLastColumn(), sp.headers.length, 1);
      var r1 = sh.getRange(1, 1, 1, lastC).getDisplayValues()[0];
      var anyH = r1.some(function (c) { return text(c) !== ""; });
      if (!anyH) {
        sh.getRange(1, 1, 1, sp.headers.length).setValues([sp.headers.slice()]).setFontWeight("bold");
        hdrFixed.push(sp.name);
      }
      if (sh.getFrozenRows() === 0 && sp.name !== "START HERE") sh.setFrozenRows(1);
    }
    // `@` formats sa V2 ID/CERT columns:
    var lc2 = Math.max(sp.headers.length, sh.getLastColumn());
    var hs = sh.getRange(1, 1, 1, lc2).getDisplayValues()[0];
    for (var c = 0; c < hs.length; c++) {
      var hu = normHead(hs[c]);
      if (hu === "PAGE ID" || hu === "CERT NO." || hu === "CERT. NO." || hu === "CERT NUMBER" || hu === "QR FILE ID") {
        sh.getRange(2, c + 1, Math.min(Math.max(sh.getMaxRows(), 1000), 3000) - 1, 1).setNumberFormat("@");
      }
    }
  });
  // SETTINGS defaults missing keys lang:
  var sSh = v2Sheet("SETTINGS", true);
  var kVals = sSh.getRange(1, 1, Math.max(1, sSh.getLastRow()), 1).getDisplayValues(), have = {};
  for (var i = 1; i < kVals.length; i++) { var k = up(kVals[i][0]); if (k) have[k] = true; }
  var nextR = sSh.getLastRow() + 1;
  SETTINGS_DEFAULTS.forEach(function (d) {
    if (!have[d[0]]) {
      sSh.getRange(nextR, 1, 1, 3).setValues([[d[0], d[1], d[2]]]);
      nextR++; keysAdded.push(d[0]);
    }
  });
  // Make sure BLOG_ID value cell is text (`@`):
  var sv = sSh.getRange(1, 1, Math.max(2, sSh.getLastRow()), 2).getDisplayValues();
  for (var j = 1; j < sv.length; j++) if (up(sv[j][0]) === "BLOG_ID") sSh.getRange(j + 1, 2).setNumberFormat("@").setValue(text(sv[j][1]));
  SpreadsheetApp.flush();
  logRow("setup", "SETUP TABS & HEADERS", "Created " + created.length + " tabs; filled blank headers on " + hdrFixed.length + "; added " + keysAdded.length + " missing SETTINGS keys (walang laman na binura).");
  flushLogs();
  return {
    ok: true, mode: "done", title: "Setup Tabs & Headers — DONE",
    summary: { createdTabs: created.length, headersFilled: hdrFixed.length, settingsKeysAdded: keysAdded.length },
    message: "Lahat ng V2 tabs/headers ay kumpleto (sinira wala, idinagdag lang kung kulang). Ang `SOURCE` at `PROGRAM` mirrors ay pinapalitan lang kapag pinindot mo ang `Sync SOURCE from ACTI Registration`.",
    details: { createdTabs: created, headersFilled: hdrFixed, addedSettingsKeys: keysAdded },
    links: [{ label: "Open ACTI BLOGGER V2 workbook", url: "https://docs.google.com/spreadsheets/d/" + CFG.V2_SS_ID + "/edit" }, { label: "Open V2 SETTINGS", url: v2TabUrl("SETTINGS") }]
  };
}

// Action 2: `loadRefs` — 136 SCHOOLS (+ clean address) at 127 COURSES mula sa embedded verified seeds (`17th5`).
function actionLoadRefs() {
  var sRows = SEED_SCHOOLS.map(function (p) { return [text(p[0]), text(p[1])]; });
  var cRows = SEED_COURSES.map(function (c) { return [text(c)]; });
  var sUrl = writeV2Full("SCHOOLS", ["SCHOOL", "ADDRESS"], sRows, { clearWidth: 2, minClearRows: 150 });
  var cUrl = writeV2Full("COURSES", ["COURSE"], cRows, { clearWidth: 1, minClearRows: 140 });
  logRow("setup", "LOAD SCHOOLS/COURSES REF", "Loaded " + sRows.length + " SCHOOLS at " + cRows.length + " COURSES sa V2 reference tabs (embedded verified seeds).");
  flushLogs();
  return {
    ok: true, mode: "done", title: "Load SCHOOLS & COURSES — DONE",
    summary: { schools: sRows.length, courses: cRows.length },
    message: sRows.length + " SCHOOLS (may location address sa col B tulad ng `Manila, Metro Manila`) at " + cRows.length + " COURSES ay naka-load sa loob ng V2! Gamit ito bilang canonical school/course list — at `maps` suggestions lang ang hindi match.",
    links: [{ label: "Open V2 SCHOOLS", url: sUrl }, { label: "Open V2 COURSES", url: cUrl }]
  };
}

// Action 3: `health` — READ-ONLY sa lahat ng sheets, Blogger (`GET` lang), Drive (info lang), at Gmail quota.
function actionHealth() {
  var m = settingsMap(), checks = [];
  function add(name, ok, detail, warnOnly) { checks.push({ label: name, ok: !!ok, warnOnly: !!warnOnly, detail: detail || "" }); }
  add("V2 Workbook lock (`" + CFG.V2_SS_ID + "`)", CFG.V2_SS_ID === "1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY",
    "Lahat ng writes ng script ay sa V2 workbook na ito lamang (`assertOwnTab` guard). Hindi gumagamit ng `getActiveSpreadsheet()` sa engine kaya gumagana sa Web App `doPost`!");

  var ss = v2Book(), missT = [];
  TABS_SPEC.forEach(function (sp) { if (!ss.getSheetByName(sp.name)) missT.push(sp.name); });
  var wkSh = ss.getSheetByName("FOR POSTER (THIS WEEK)"), wkCols = 0;
  if (wkSh) { var wkHdr = wkSh.getRange(1, 1, 1, Math.max(17, wkSh.getLastColumn())).getDisplayValues()[0]; for (var c = 0; c < wkHdr.length; c++) if (normHead(wkHdr[c]) === normHead(specForTab("FOR POSTER (THIS WEEK)").headers[c] || "___")) wkCols++; }
  add("23 tabs ng V2 + `FOR POSTER (THIS WEEK)` = 16 cols (A–P)", missT.length === 0 && wkCols === 16,
    missT.length ? ("Kulang na tabs: " + missT.join(", ") + " — pindutin ang Setup Tabs & Headers.") : (wkCols !== 16 ? "Ang `FOR POSTER (THIS WEEK)` ay hindi 16-col — pindutin ang Setup." : "Lahat ng 23 tabs present; `FOR POSTER (THIS WEEK)` ay 16 cols A–P."));

  var srcId = sVal(m, "INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT), tabSrc = sVal(m, "INTAKE_TAB", "SOURCE") || "SOURCE";
  try {
    var es = SpreadsheetApp.openById(srcId); // READ-ONLY `openById`!
    var hasT = !!es.getSheetByName(tabSrc);
    add("ACTI REGISTRATION (`1Yzru0` SOURCE — READ-ONLY)", hasT, "Nabuksan read-only: `" + es.getName() + "` (`" + srcId + "`), tab `" + tabSrc + "`: " + (hasT ? "mayroon ✓" : "WALA ✗"), true);
  } catch (e) { add("ACTI REGISTRATION (`1Yzru0` — read-only)", false, "Hindi ma-open ng `openById`: " + e.message + " — i-share sa account na nagsagawa ng script bilang **Viewer** (read-only lang kailangan!).", true); }

  var mId = sVal(m, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT);
  try {
    var em = SpreadsheetApp.openById(mId); // READ-ONLY
    add("INTAKE_MASTER (`" + mId.slice(0, 6) + "…` — `PROGRAM` GROUPS, read-only)", !!em.getSheetByName("PROGRAM"),
      "`" + em.getName() + "` — tab `PROGRAM` (may `GROUPS` batch labels): " + (em.getSheetByName("PROGRAM") ? "mayroon ✓" : "wala ✗") + ". (Sa `1Yzru0` wala talagang `PROGRAM` tab, kaya `18Rk`/`1jEI` ang pinagmumulan ng batches.)", true);
  } catch (e2) { add("INTAKE_MASTER (`PROGRAM` `GROUPS` source — read-only)", false, e2.message, true); }

  var uId = sVal(m, "UPDATES_SOURCE_ID", CFG.UPDATES_SOURCE_DEFAULT), uTab = sVal(m, "UPDATES_SOURCE_TAB", "Sheet1") || "Sheet1";
  try {
    var eu = SpreadsheetApp.openById(uId); // READ-ONLY
    add("16ZF (`UPDATES_SOURCE_ID` — READ-ONLY)", !!eu.getSheetByName(uTab), "`" + eu.getName() + "` tab `" + uTab + "`: " + (eu.getSheetByName(uTab) ? "mayroon ✓" : "wala ✗"), true);
  } catch (e3) { add("16ZF (`UPDATES_SOURCE_ID` — read-only)", false, e3.message + " — i-share bilang Viewer para sa 16ZF pull option.", true); }

  // Blogger checks via `GET` lang (`UrlFetchApp` na may `blogger` scope):
  try {
    var bid = blogIdString(m), gb = bGetBlog(m), adm = bGetAdminProbe(m);
    var bDetail = (gb.ok && gb.data ? "Blog: `" + text(gb.data.name) + "` (" + text(gb.data.url) + ") ID " + bid + ". " : ("getBlog failed HTTP " + gb.status + ": " + gb.message + ". ")) +
      (adm.ok ? "Admin `pages.list` (`view=ADMIN`, LIVE+DRAFT) ay OK ✓ — may Blog Admin access ang account!" : "Admin `pages.list` failed (HTTP " + adm.status + "): " + adm.message + (adm.disabled ? " (Blogger API v3 ay kailangang i-ENABLE sa Google Cloud project ng script — tinutukoy namin ang link!)" : " — dapat Blog Admin ang account."));
    add("Blogger API v3 at Blog Admin access", gb.ok && adm.ok, bDetail);
  } catch (eB) { add("Blogger API check", false, String(eB.message || eB)); }

  // Drive QR folder check (`DriveApp.getFolderById` — READ-ONLY, hindi gumagawa ng file):
  var qrId = sVal(m, "QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT);
  try {
    var qf = DriveApp.getFolderById(qrId);
    add("Drive QR destination folder (`QR UPLOADING`)", true, "Nabuksan: `" + qf.getName() + "` (`" + qrId + "`) — LAHAT ng QR PNG nito ay dito maii-save! (`QR_SUBFOLDER_BY_BATCH` = `" + up(sVal(m, "QR_SUBFOLDER_BY_BATCH", "YES")) + "`: " + (up(sVal(m, "QR_SUBFOLDER_BY_BATCH", "YES")) !== "NO" ? "may subfolder per batch sa loob nito (gaya ng ibang batches sa `QR UPLOADING`)" : "diretso lahat sa root ng folder na ito") + ".) Dapat may Editor permission ang account.", true);
  } catch (eQ) { add("Drive QR destination folder (`QR UPLOADING`)", false, "Hindi mabuksan ang folder: " + eQ.message + " — i-share bilang Editor o palitan ang `QR_FOLDER_ID` sa `SETTINGS`.", true); }

  var qMail = -1;
  try { qMail = MailApp.getRemainingDailyQuota(); } catch (eMail) {}
  add("Gmail result-email daily quota (`MailApp`)", true, qMail >= 0 ? ("Natitirang recipients ngayong araw: **" + qMail + "** (binabasa ng `MailApp.getRemainingDailyQuota()` — hindi nagsesend).") : "Hindi nakuha ang quota — siguraduhing naka-paste ang `appsscript.json` na may `script.send_mail` scope.", true);

  var apiSecretSet = !!PropertiesService.getScriptProperties().getProperty("BV2_API_SECRET");
  add("Apps Script Web App `doPost` API secret (`BV2_API_SECRET`)", true,
    apiSecretSet ? "Naka-set ang secret sa Script Properties — i-set din sa Vercel bilang `BLOGGER_V2_GAS_TOKEN` ang katumbas na value!" : "Paalala: Naka-set ba ang `BV2_API_SECRET` sa Script Properties at `BLOGGER_V2_GAS_TOKEN` sa Vercel? Kung hindi mo pa na-setup sa `script.google.com` deployment, check mo ang gabay!", true);

  add("Queue `PAUSED` switch sa V2 `SETTINGS`", true,
    "`PAUSED` = **" + (isPaused() ? "YES (nakaka-pause — mga apply loops ay hihinto!)" : "NO (hindi naka-pause)") + "` · Logo policy (`LOGO_URL`): " + (sVal(m, "LOGO_URL", "") || "BLANK (existing page logos hindi ginagalaw — `5L3LOXc.png` mananatili!)") + " · Password mode: `" + up(sVal(m, "PASSWORD_MODE", "PRESERVE")) + "`.", true);

  var allMustOk = true;
  checks.forEach(function (c) { if (!c.warnOnly && !c.ok) allMustOk = false; });
  logRow("health", "HEALTH CHECK", "Pass=" + allMustOk + " (V2-only writes, external read-only)");
  flushLogs();
  return { ok: true, mode: "done", pass: allMustOk, title: "Health Check — " + (allMustOk ? "PASS" : "Needs Setup"), checks: checks, links: [{ label: "Open ACTI BLOGGER V2 sheet", url: v2TabUrl("SETTINGS") }] };
}

// Action 4: `syncSource` — sariling V2 `SOURCE` (mula ACTI REGISTRATION `1Yzru0`) at V2 `PROGRAM` (mula `INTAKE_MASTER_ID` `18Rk` — `GROUPS` dito!).
// Lahat ng external ay READ-ONLY (`readExtValues` ay puro `getDisplayValues()`/`getValues()` — walang writes sa kanila!).
// V2 `SCHEDULE` manual tab ay HINDI tinatamaan nito kailanman!
function actionSyncSource() {
  var m = settingsMap();
  var srcId = sVal(m, "INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT), tabName = sVal(m, "INTAKE_TAB", "SOURCE") || "SOURCE";
  var src = readExtValues(srcId, tabName, 30, [14, 24]); // col O (14) 2X2 at col Y (24) signature — parehong richText-safe!
  var h30 = specForTab("SOURCE").headers;
  // Kuha mula sa source headers ang 30 kung kumpleto naman:
  var useH = (src.headers && src.headers.length >= 30) ? src.headers.slice(0, 30).map(function (x) { return String(x).replace(/[\r\n]+/g, "\n"); }) : h30;
  // Hanapin ang Email column (`Email Address` sa col B index 1):
  var emIdx = 1;
  for (var i = 0; i < src.headers.length; i++) { var hk = hkey(src.headers[i]); if (hk === "EMAILADDRESS" || hk === "EMAIL") { emIdx = i; break; } }
  var mirror = [], skipped = 0;
  for (var r = 0; r < src.rows.length; r++) {
    var row = src.rows[r].slice(0, 30);
    while (row.length < 30) row.push("");
    var em = normEmail(row[emIdx]);
    if (!isEmail(em)) { skipped++; continue; } // skips row 2 legend ("Means Need to Text")!
    row[emIdx] = em;
    mirror.push(row);
  }
  var sUrl = writeV2Full("SOURCE", useH.length === 30 ? useH : h30, mirror, { clearWidth: 30 });
  logRow("sync", "SYNC SOURCE (read-only ACTI REGISTRATION)", "Mirrored " + mirror.length + " SOURCE rows sa V2 mula sa " + srcId + " (`" + tabName + "`). Skipped " + skipped + " non-email/legend rows.");

  var masterId = sVal(m, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT);
  var pCount = 0, gCounts = {}, pUrl = v2TabUrl("PROGRAM"), noteP = "";
  try {
    var pm = readExtValues(masterId, "PROGRAM", 7, [5, 6]); // PROGRAM 7 cols, MANUAL 2X2 col 5, MANUAL SIGNATURE col 6
    var pRows = [], pH = specForTab("PROGRAM").headers;
    pm.rows.forEach(function (r) {
      var pr = [cleanOneLine(r[0]), cleanOneLine(r[1]), normEmail(r[2]), cleanOneLine(r[3]), cleanOneLine(r[4]), cleanOneLine(r[5]), cleanOneLine(r[6])];
      if (!pr[0] && !pr[1] && !pr[2] && !pr[3]) return;
      pRows.push(pr);
      var g = pr[3] || "(NO GROUP)";
      gCounts[g] = (gCounts[g] || 0) + 1;
    });
    pCount = pRows.length;
    pUrl = writeV2Full("PROGRAM", pH, pRows, { clearWidth: 7, textCols: [4] }); // CERT NUMBER col E `@`
  } catch (eP) { noteP = "Hindi na-mirror ang `PROGRAM` mula sa `INTAKE_MASTER_ID` (" + eP.message + "). Kung gamit mo ang `1jEI` o `18Rk`, palitan ang `INTAKE_MASTER_ID` sa V2 `SETTINGS` at siguraduhing Viewer ang account doon!"; }

  // External SCHEDULE info (read-only lang — para malaman ng user na 0 rows ito ngayon):
  var schedInfo = "";
  try {
    var sId = sVal(m, "SCHEDULE_SOURCE_ID", "") || masterId;
    var sExt = readExtValues(sId, "SCHEDULE", 9);
    var validS = sExt.rows.filter(function (r) { return text(r[0]) || text(r[5]) || text(r[6]); }).length;
    schedInfo = "External `SCHEDULE` (" + sId.slice(0, 6) + "…) ay may **" + validS + "** rows." + (validS === 0 ? " HEADER LANG IYAN ngayon — mag-type ng totoong exam dates sa tab na **`SCHEDULE` ng V2 workbook** (9 cols: `PROGRAM CODE, PROGRAM, BATCH, REGISTRATION UNTIL, REVIEW PERIOD, EXAM DATE, EXTENDED DATE, NOTE, EXTENDED BY`) — hindi ito binubura ng Sync at ito ang piniprioritize ng V2!" : "");
  } catch (eS) { schedInfo = "External `SCHEDULE` ay hindi nakuha (" + eS.message + ") — pwede kang mag-type ng exam dates sa V2 `SCHEDULE` tab!"; }

  flushLogs();
  return {
    ok: true, mode: "done", title: "Sync SOURCE from ACTI Registration — DONE",
    summary: { sourceRowsMirrored: mirror.length, skippedNonEmail: skipped, programRowsMirrored: pCount, groupsCount: Object.keys(gCounts).length },
    message: "Ang `SOURCE` mirror sa V2 ay galing sa ACTI REGISTRATION (`" + srcId + "` tab `SOURCE` — READ-ONLY). Ang `PROGRAM` (`GROUPS` batches at `MANUAL 2X2`/`MANUAL SIGNATURE`) ay galing sa `INTAKE_MASTER_ID` (`" + masterId.slice(0, 6) + "…` — READ-ONLY rin, dahil `1Yzru0` ay walang `PROGRAM` tab!). Ang `V2 SCHEDULE` tab mo ay hindi ginalaw!" + (noteP ? "\n\nNote: " + noteP : "") + "\n\n" + schedInfo,
    groupCounts: gCounts,
    links: [
      { label: "Open V2 SOURCE mirror", url: sUrl }, { label: "Open V2 PROGRAM mirror (`GROUPS`)", url: pUrl },
      { label: "Open V2 SCHEDULE (mag-lagay ng exam dates dito!)", url: v2TabUrl("SCHEDULE") }
    ]
  };
}

// Reference data para sa poster & roster: SCHOOLS (136 sa V2 tab + seeds fallback), COURSES (127), at `APPROVED` mula sa `maps` tab.
function getRefData() {
  var schG = readV2Table("SCHOOLS", 2, []), byS = {}, ordS = [];
  SEED_SCHOOLS.forEach(function (p) { var k = lettersKey(p[0]); if (!byS[k]) { byS[k] = { name: p[0], addr: p[1] }; ordS.push(k); } });
  schG.rows.forEach(function (r) {
    var nm = text(r[0]), ad = cleanOneLine(r[1]); if (!nm) return;
    var k = lettersKey(nm);
    if (!byS[k]) { byS[k] = { name: nm, addr: ad }; ordS.push(k); } else if (ad) byS[k].addr = ad;
  });
  var sPairs = ordS.map(function (k) { return [byS[k].name, byS[k].addr]; });

  var cG = readV2Table("COURSES", 1, []), cSeen = {}, cList = [];
  SEED_COURSES.forEach(function (c) { var k = courseKey(c); if (k && !(k in cSeen)) { cSeen[k] = true; cList.push(text(c)); } });
  cG.rows.forEach(function (r) { var c = text(r[0]); var k = courseKey(c); if (k && !(k in cSeen)) { cSeen[k] = true; cList.push(c); } });

  // Approved manual mappings sa V2 `maps` tab (`STATUS = APPROVED` at `APPROVED VALUE` non-blank):
  var mG = readV2Table("maps", 6, []), appS = {}, appC = {};
  mG.rows.forEach(function (r) {
    if (up(r[4]) !== "APPROVED") return;
    var kind = up(r[0]), raw = text(r[1]), ap = text(r[5]);
    if (!raw || !ap) return;
    if (kind === "SCHOOL") appS[lettersKey(raw)] = ap;
    else if (kind === "COURSE") appC[lettersKey(raw)] = ap;
  });
  return {
    schoolPairs: sPairs, schoolLookup: buildSchoolLookup(sPairs), schoolNames: sPairs.map(function (p) { return p[0]; }),
    courseList: cList, courseLookup: buildCourseLookup(cList), appSchool: appS, appCourse: appC
  };
}

function applyRefToRaw(schoolRaw, courseRaw, schoolAddrRaw, ref) {
  var sRaw = cleanOneLine(schoolRaw), cRaw = cleanOneLine(courseRaw), sKey = lettersKey(sRaw), cKey = lettersKey(cRaw);
  var offSch = "", schAddr = cleanOneLine(schoolAddrRaw);
  if (ref.appSchool[sKey]) {
    offSch = up(ref.appSchool[sKey]);
    if (ref.schoolLookup[lettersKey(offSch)] && ref.schoolLookup[lettersKey(offSch)].addr) schAddr = ref.schoolLookup[lettersKey(offSch)].addr;
  } else if (ref.schoolLookup[sKey]) {
    offSch = ref.schoolLookup[sKey].name;
    if (ref.schoolLookup[sKey].addr) schAddr = ref.schoolLookup[sKey].addr;
  }
  var offCourse = "";
  if (ref.appCourse[cKey]) offCourse = up(ref.appCourse[cKey]);
  else if (ref.courseLookup[courseKey(cRaw)]) offCourse = ref.courseLookup[courseKey(cRaw)];
  return {
    school: offSch || up(sRaw), address: schAddr || "", course: offCourse || up(cRaw),
    schoolOfficial: !!(offSch), courseOfficial: !!(offCourse)
  };
}

// Action 5: `refreshMaps` — lalagyan lang ng SUGGESTIONS ang mga school/course mula sa SOURCE na HINDI exact/normalized match sa 136/127!
// Hindi kailanman ina-apply nang kusa ang `SUGGESTED OFFICIAL` — dapat `STATUS` = `APPROVED` mula sa iyo!
function actionRefreshMaps(p) {
  var srcWrap = getWorkingSourceRecords(settingsMap()), srcRecs = srcWrap.records, ref = getRefData();
  var shM = v2Sheet("maps", true), lastR = Math.max(2, shM.getLastRow());
  var oldM = shM.getRange(1, 1, lastR, 6).getDisplayValues(), prev = {};
  for (var i = 1; i < oldM.length; i++) prev[up(oldM[i][0]) + "|" + lettersKey(oldM[i][1])] = { st: up(oldM[i][4]) || "REVIEW", ap: text(oldM[i][5]) };

  var cRaw = {}, sRaw = {};
  srcRecs.forEach(function (r) {
    var cv = cleanOneLine(r.courseRaw), sv = cleanOneLine(r.schoolRaw);
    if (cv && !cRaw[lettersKey(cv)]) cRaw[lettersKey(cv)] = cv;
    if (sv && !sRaw[lettersKey(sv)]) sRaw[lettersKey(sv)] = sv;
  });
  var rows = [], st = { cMatch: 0, cRev: 0, sMatch: 0, sRev: 0, approvedKept: 0 };
  Object.keys(cRaw).sort(function (a, b) { return cRaw[a].localeCompare(cRaw[b]); }).forEach(function (k) {
    var raw = cRaw[k], matched = ref.courseLookup[courseKey(raw)], pr = prev["COURSE|" + k];
    if (matched && (!pr || pr.st !== "APPROVED")) { st.cMatch++; return; }
    var sg = matched ? { name: matched, score: 100 } : bestSuggestion(raw, ref.courseList);
    rows.push(["COURSE", raw, sg.name, sg.score, pr ? pr.st : "REVIEW", pr ? pr.ap : ""]);
    if (pr && pr.st === "APPROVED") st.approvedKept++;
    st.cRev++;
  });
  Object.keys(sRaw).sort(function (a, b) { return sRaw[a].localeCompare(sRaw[b]); }).forEach(function (k) {
    var raw = sRaw[k], matched = ref.schoolLookup[k], pr = prev["SCHOOL|" + k];
    if (matched && (!pr || pr.st !== "APPROVED")) { st.sMatch++; return; }
    var sg = matched ? { name: matched.name, score: 100 } : bestSuggestion(raw, ref.schoolNames);
    rows.push(["SCHOOL", raw, sg.name, sg.score, pr ? pr.st : "REVIEW", pr ? pr.ap : ""]);
    if (pr && pr.st === "APPROVED") st.approvedKept++;
    st.sRev++;
  });
  writeV2Full("maps", specForTab("maps").headers, rows, { clearWidth: 6 });
  logRow(p && p.by || "sync", "REFRESH MAPS", rows.length + " review rows sa `maps` (suggestions only — `APPROVED` lang ang ginagamit sa poster).");
  flushLogs();
  var sample = rows.slice(0, 80);
  return {
    ok: true, mode: "done", title: "Refresh MAPS Suggestions — DONE",
    summary: { reviewRows: rows.length, courseMatched: st.cMatch, schoolMatched: st.sMatch, approvedKept: st.approvedKept },
    message: "Sa tab na `maps` ng V2 lang nandito ang mga HINDI match sa 136 SCHOOLS / 127 COURSES. Ang `SUGGESTED OFFICIAL` at `SCORE` ay TULONG LANG — hindi sila awtomatikong ipinalalagay sa `FOR POSTER`! Para gamitin: ilagay ang gusto mong official name sa column F (`APPROVED VALUE`) at gawing `APPROVED` ang `STATUS` (col E). Hindi bino-block ang school na wala sa 136 sa poster!",
    columns: ["Kind", "Raw value in SOURCE", "Suggested (hint only)", "Score %", "Status", "Approved value"],
    rows: sample,
    links: [{ label: "Open V2 `maps` tab", url: v2TabUrl("maps") }, { label: "Open V2 SCHOOLS list", url: v2TabUrl("SCHOOLS") }, { label: "Open V2 COURSES list", url: v2TabUrl("COURSES") }]
  };
}
