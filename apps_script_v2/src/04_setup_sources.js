// ======================================================================
// 04. SETUP & HEALTH (3 items), Sync SOURCE / PROGRAM mirrors, MAPS suggestions,
//     reference loaders at `SCHEDULE` / `BLOG DATES` helpers
// ======================================================================

var SETTINGS_DEFAULTS = [
  ["BLOG_ID", CFG.BLOG_ID_DEFAULT, "Blog ID of acti-passers.com (text @)"],
  ["BLOG_URL", CFG.BLOG_URL_DEFAULT, "Public base URL of the blog"],
  ["INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT, "ACTI REGISTRATION (1Yzru0) — SOURCE tab READ-ONLY for registration details"],
  ["INTAKE_TAB", "SOURCE", "Tab in INTAKE_SOURCE_ID (30 cols; row 2 legend skipped because non-email)"],
  ["INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT, "18Rk (READ-ONLY) — PROGRAM `GROUPS` batch mirror, FOR BLOGGER PAGE ID hints (1Yzru0 has no PROGRAM tab!); you can change to the 1jEI ID"],
  ["UPDATES_SOURCE_ID", CFG.UPDATES_SOURCE_DEFAULT, "16ZF NEW BLOGGER UPDATE — READ-ONLY for the Phase 4 Blogger Updates pull"],
  ["UPDATES_SOURCE_TAB", "Sheet1", "Tab in 16ZF"],
  ["QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT, "Google Drive folder where ALL generated QR PNGs are saved (QR UPLOADING)"],
  ["QR_SIZE", "600", "QR PNG size in pixels (200–2000)"],
  ["QR_SUBFOLDER_BY_BATCH", "YES", "YES = per-batch subfolder inside QR_FOLDER_ID (e.g. QR UPLOADING / CSA BATCH 18). NO = directly in root"],
  ["QR_REPLACE_EXISTING", "OFF", "OFF = existing QR is not touched when `QR PAGE URL` still matches the current page URL on Blogger"],
  ["MEMBERSHIP_START", "October 15, 2026", "Initial SINCE for NEW pages only when there is no match in BLOG DATES (not used in Phase 4 Blogger Updates)"],
  ["MEMBERSHIP_END", "October 15, 2028", "Initial VALID UNTIL for NEW pages only (or SINCE + 2 years)"],
  ["MEMBERSHIP_PASSWORD", "123123", "Initial password for NEW pages only when the student has no CERT NO. yet"],
  ["POSTER_WINDOW_DAYS", "10", "Window in days for FOR POSTER (THIS WEEK)"],
  ["EMAIL_SENDER_NAME", "ACTI Board of Examination", "Sender display name on result emails"],
  ["EMAIL_REPLY_TO", "examresults@acti.ph", "Reply-To address on result emails"],
  ["EMAIL_APPEND_PASSWORD", "OFF", "OFF by default (the email template itself already explains the password formula)"],
  ["LOGO_URL", "", "LEAVE BLANK = existing page logos are NEVER replaced (CSA logo 5L3LOXc.png stays as is)!"],
  ["PASSWORD_MODE", "PRESERVE", "PRESERVE (default): non-blank sheet PASSWORDD/PASSWORD is used; blank -> do not touch page password. DEL_RULE = build from surname + last 3 of cert no. NEVER = never change password."],
  ["ACTIVE_PROGRAM", "CSA", "Default program code shown in the UI"],
  ["ACTIVE_BATCH", "CSA BATCH 18", "Default GROUPS / batch shown in the UI"],
  ["PAUSED", "NO", "YES = immediately stop all queue / batch apply loops at the next chunk"],
  ["SCHEDULE_SOURCE_ID", "", "Optional external SCHEDULE spreadsheet ID (read-only). Your V2 SCHEDULE tab is always prioritized and never cleared!"],
  ["TEMPLATE_PAGE_ID", "", "Optional Blogger template page ID for Create Pages. Leave blank to use the built-in ACTI template"],
  ["NEW_PAGE_LOGO_URL", "https://i.imgur.com/5L3LOXc.png", "Logo for NEW pages only (existing pages do not use this)"],
  ["PHOTO_WIDTH", "1200", "Width parameter of lh3 Drive image link on .student-image (`=w1200`)"],
  ["PASSING_GRADE", "75", "Passing grade (75) used only as fallback on GRADE when RESULT is blank/unreadable"]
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
  logRow("setup", "SETUP TABS & HEADERS", "Created " + created.length + " tabs; filled blank headers on " + hdrFixed.length + "; added " + keysAdded.length + " missing SETTINGS keys (no existing values were deleted).");
  flushLogs();
  return {
    ok: true, mode: "done", title: "Setup Tabs & Headers — DONE",
    summary: { createdTabs: created.length, headersFilled: hdrFixed.length, settingsKeysAdded: keysAdded.length },
    message: "All V2 tabs and headers are complete (nothing existing was damaged — only missing pieces were added). The `SOURCE` and `PROGRAM` mirrors are refreshed only when you click `Sync SOURCE & PROGRAM`.",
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
  logRow("setup", "LOAD SCHOOLS/COURSES REF", "Loaded " + sRows.length + " SCHOOLS and " + cRows.length + " COURSES into V2 reference tabs (embedded verified seeds).");
  flushLogs();
  return {
    ok: true, mode: "done", title: "Load SCHOOLS & COURSES — DONE",
    summary: { schools: sRows.length, courses: cRows.length },
    message: sRows.length + " SCHOOLS (with location address in column B such as `Manila, Metro Manila`) and " + cRows.length + " COURSES are loaded inside V2! These are used as the canonical school/course reference lists, and `maps` suggestions are generated only for names that do not match them yet.",
    links: [{ label: "Open V2 SCHOOLS", url: sUrl }, { label: "Open V2 COURSES", url: cUrl }]
  };
}

// Action 3: `health` — READ-ONLY sa lahat ng sheets, Blogger (`GET` lang), Drive (info lang), at Gmail quota.
function actionHealth() {
  var m = settingsMap(), checks = [];
  function add(name, ok, detail, warnOnly) { checks.push({ label: name, ok: !!ok, warnOnly: !!warnOnly, detail: detail || "" }); }
  add("V2 Workbook lock (`" + CFG.V2_SS_ID + "`)", CFG.V2_SS_ID === "1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY",
    "All writes made by this script go ONLY to this V2 workbook (`assertOwnTab` guard). The engine never calls `getActiveSpreadsheet()` so it works cleanly in Web App `doPost` requests!");

  var ss = v2Book(), missT = [];
  TABS_SPEC.forEach(function (sp) { if (!ss.getSheetByName(sp.name)) missT.push(sp.name); });
  var wkSh = ss.getSheetByName("FOR POSTER (THIS WEEK)"), wkCols = 0;
  if (wkSh) { var wkHdr = wkSh.getRange(1, 1, 1, Math.max(17, wkSh.getLastColumn())).getDisplayValues()[0]; for (var c = 0; c < wkHdr.length; c++) if (normHead(wkHdr[c]) === normHead(specForTab("FOR POSTER (THIS WEEK)").headers[c] || "___")) wkCols++; }
  add("23 V2 tabs + `FOR POSTER (THIS WEEK)` = 16 cols (A–P)", missT.length === 0 && wkCols === 16,
    missT.length ? ("Missing tabs: " + missT.join(", ") + " — click Setup Tabs.") : (wkCols !== 16 ? "`FOR POSTER (THIS WEEK)` does not have 16 columns — click Setup Tabs." : "All 23 tabs are present; `FOR POSTER (THIS WEEK)` has 16 columns A–P."));

  var srcId = sVal(m, "INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT), tabSrc = sVal(m, "INTAKE_TAB", "SOURCE") || "SOURCE";
  try {
    var es = SpreadsheetApp.openById(srcId); // READ-ONLY `openById`!
    var hasT = !!es.getSheetByName(tabSrc);
    add("ACTI REGISTRATION (`1Yzru0` SOURCE — READ-ONLY)", hasT, "Opened read-only: `" + es.getName() + "` (`" + srcId + "`), tab `" + tabSrc + "`: " + (hasT ? "found ✓" : "MISSING ✗"), true);
  } catch (e) { add("ACTI REGISTRATION (`1Yzru0` — read-only)", false, "Could not open via `openById`: " + e.message + " — share this spreadsheet as **Viewer** with the Google account running Apps Script (read-only access is all it needs!).", true); }

  var mId = sVal(m, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT);
  try {
    var em = SpreadsheetApp.openById(mId); // READ-ONLY
    add("INTAKE_MASTER (`" + mId.slice(0, 6) + "…` — `PROGRAM` GROUPS, read-only)", !!em.getSheetByName("PROGRAM"),
      "`" + em.getName() + "` — tab `PROGRAM` (`GROUPS` batch labels): " + (em.getSheetByName("PROGRAM") ? "found ✓" : "missing ✗") + ". (Note: `1Yzru0` has no `PROGRAM` tab, so batches come from `18Rk` or `1jEI`.)", true);
  } catch (e2) { add("INTAKE_MASTER (`PROGRAM` `GROUPS` source — read-only)", false, e2.message, true); }

  var uId = sVal(m, "UPDATES_SOURCE_ID", CFG.UPDATES_SOURCE_DEFAULT), uTab = sVal(m, "UPDATES_SOURCE_TAB", "Sheet1") || "Sheet1";
  try {
    var eu = SpreadsheetApp.openById(uId); // READ-ONLY
    add("16ZF (`UPDATES_SOURCE_ID` — READ-ONLY)", !!eu.getSheetByName(uTab), "`" + eu.getName() + "` tab `" + uTab + "`: " + (eu.getSheetByName(uTab) ? "found ✓" : "missing ✗"), true);
  } catch (e3) { add("16ZF (`UPDATES_SOURCE_ID` — read-only)", false, e3.message + " — share `16ZF` as Viewer with the script account for the 16ZF source option.", true); }

  // Blogger checks via `GET` lang (`UrlFetchApp` na may `blogger` scope):
  try {
    var bid = blogIdString(m), gb = bGetBlog(m), adm = bGetAdminProbe(m);
    var bDetail = (gb.ok && gb.data ? "Blog: `" + text(gb.data.name) + "` (" + text(gb.data.url) + ") ID " + bid + ". " : ("getBlog failed HTTP " + gb.status + ": " + gb.message + ". ")) +
      (adm.ok ? "Admin `pages.list` (`view=ADMIN`, LIVE + DRAFT) is OK ✓ — this account has Blog Admin access!" : "Admin `pages.list` failed (HTTP " + adm.status + "): " + adm.message + (adm.disabled ? " (Blogger API v3 must be ENABLED in the Google Cloud project of this Apps Script — see the enable link above!)" : " — the script account must be a Blog Admin."));
    add("Blogger API v3 at Blog Admin access", gb.ok && adm.ok, bDetail);
  } catch (eB) { add("Blogger API check", false, String(eB.message || eB)); }

  // Drive QR folder check (`DriveApp.getFolderById` — READ-ONLY, hindi gumagawa ng file):
  var qrId = sVal(m, "QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT);
  try {
    var qf = DriveApp.getFolderById(qrId);
      add("Drive QR destination folder (`QR UPLOADING`)", true, "Opened: `" + qf.getName() + "` (`" + qrId + "`) — all generated QR PNGs will be saved here! (`QR_SUBFOLDER_BY_BATCH` = `" + up(sVal(m, "QR_SUBFOLDER_BY_BATCH", "YES")) + "`: " + (up(sVal(m, "QR_SUBFOLDER_BY_BATCH", "YES")) !== "NO" ? "organized into per-batch subfolders inside it" : "all saved directly in the root of this folder") + ".) The script account needs Editor permission on it.", true);
  } catch (eQ) { add("Drive QR destination folder (`QR UPLOADING`)", false, "Could not open the Drive folder: " + eQ.message + " — share it as Editor with the script account or change `QR_FOLDER_ID` in SETTINGS.", true); }

  var qMail = -1;
  try { qMail = MailApp.getRemainingDailyQuota(); } catch (eMail) {}
  add("Email daily sending quota (`MailApp`)", true, qMail >= 0 ? ("Remaining recipients today: **" + qMail + "** (checked via `MailApp.getRemainingDailyQuota()` — no email was sent).") : "Could not read quota — make sure `appsscript.json` includes the `script.send_mail` scope.", true);

  var apiSecretSet = !!PropertiesService.getScriptProperties().getProperty("BV2_API_SECRET");
  add("Apps Script Web App `doPost` API secret (`BV2_API_SECRET`)", true,
    apiSecretSet ? "Secret is set in Script Properties — make sure the same value is saved as `BLOGGER_V2_GAS_TOKEN` in Vercel!" : "Reminder: Set `BV2_API_SECRET` in Apps Script Script Properties (by running `setupWebToken`) and set `BLOGGER_V2_GAS_TOKEN` in Vercel so Control Center can connect!", true);

  add("Queue `PAUSED` switch in V2 `SETTINGS`", true,
    "`PAUSED` = **" + (isPaused() ? "YES (queues are paused — apply loops will stop!)" : "NO (queues are running)") + "`. Logo policy (`LOGO_URL`): " + (sVal(m, "LOGO_URL", "") || "BLANK (existing page logos are never replaced — `5L3LOXc.png` stays!)") + ". Password mode: `" + up(sVal(m, "PASSWORD_MODE", "PRESERVE")) + "`.", true);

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
  logRow("sync", "SYNC SOURCE (read-only ACTI REGISTRATION)", "Mirrored " + mirror.length + " SOURCE rows into V2 from " + srcId + " (`" + tabName + "`). Skipped " + skipped + " non-email/legend rows.");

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
  } catch (eP) { noteP = "Could not mirror `PROGRAM` from `INTAKE_MASTER_ID` (" + eP.message + "). If you are using `1jEI` or `18Rk`, check `INTAKE_MASTER_ID` in V2 `SETTINGS` and make sure the script account has Viewer access to it!"; }

  // External SCHEDULE info (read-only lang — para malaman ng user na 0 rows ito ngayon):
  var schedInfo = "";
  try {
    var sId = sVal(m, "SCHEDULE_SOURCE_ID", "") || masterId;
    var sExt = readExtValues(sId, "SCHEDULE", 9);
    var validS = sExt.rows.filter(function (r) { return text(r[0]) || text(r[5]) || text(r[6]); }).length;
    schedInfo = "External `SCHEDULE` (" + sId.slice(0, 6) + "…) has **" + validS + "** valid rows." + (validS === 0 ? " It currently has headers only — enter real exam dates on the **`SCHEDULE` tab of your V2 workbook** (9 columns: `PROGRAM CODE, PROGRAM, BATCH, REGISTRATION UNTIL, REVIEW PERIOD, EXAM DATE, EXTENDED DATE, NOTE, EXTENDED BY`). Sync never clears V2 `SCHEDULE`, and V2 `SCHEDULE` is always prioritized!" : "");
  } catch (eS) { schedInfo = "External `SCHEDULE` could not be read (" + eS.message + ") — you can type exam dates directly into the V2 `SCHEDULE` tab!"; }

  flushLogs();
  return {
    ok: true, mode: "done", title: "Sync SOURCE from ACTI Registration — DONE",
    summary: { sourceRowsMirrored: mirror.length, skippedNonEmail: skipped, programRowsMirrored: pCount, groupsCount: Object.keys(gCounts).length },
    message: "The `SOURCE` mirror in V2 comes from ACTI REGISTRATION (`" + srcId + "` tab `SOURCE` — READ-ONLY). `PROGRAM` (`GROUPS` batches and `MANUAL 2X2`/`MANUAL SIGNATURE`) comes from `INTAKE_MASTER_ID` (`" + masterId.slice(0, 6) + "…` — also READ-ONLY, because `1Yzru0` has no `PROGRAM` tab!). Your V2 `SCHEDULE` tab was not changed!" + (noteP ? "\n\nNote: " + noteP : "") + "\n\n" + schedInfo,
    groupCounts: gCounts,
    links: [
      { label: "Open V2 SOURCE mirror", url: sUrl }, { label: "Open V2 PROGRAM mirror (`GROUPS`)", url: pUrl },
      { label: "Open V2 SCHEDULE (enter exam dates here!)", url: v2TabUrl("SCHEDULE") }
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
  logRow(p && p.by || "sync", "REFRESH MAPS", rows.length + " review rows in `maps` (suggestions only — only `APPROVED` rows are used on posters).");
  flushLogs();
  var sample = rows.slice(0, 80);
  return {
    ok: true, mode: "done", title: "Refresh MAPS Suggestions — DONE",
    summary: { reviewRows: rows.length, courseMatched: st.cMatch, schoolMatched: st.sMatch, approvedKept: st.approvedKept },
    message: "This tab `maps` in V2 lists raw school/course names that did not match the 136 SCHOOLS / 127 COURSES reference lists. `SUGGESTED OFFICIAL` and `SCORE` are **suggestions only** — they are never automatically applied to `FOR POSTER`! To use one: type or confirm the official name in column F (`APPROVED VALUE`) and set `STATUS` (col E) to `APPROVED`. Schools not in the 136 list are NOT blocked on posters!",
    columns: ["Kind", "Raw value in SOURCE", "Suggested (hint only)", "Score %", "Status", "Approved value"],
    rows: sample,
    links: [{ label: "Open V2 `maps` tab", url: v2TabUrl("maps") }, { label: "Open V2 SCHOOLS list", url: v2TabUrl("SCHOOLS") }, { label: "Open V2 COURSES list", url: v2TabUrl("COURSES") }]
  };
}
