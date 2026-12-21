// ======================================================================
// 13. WEB APP `doPost` ROUTER (connection ng Control Center `api/blogger-v2.js`!)
//     AT SEED MENU SETUP TOKEN (`setupWebToken` — isang beses lang i-Run mo para sa token!)
// ======================================================================

// Routing table — lahat ng inaakala ng Control Center front-end na actions.
// Bawat isa ay dito sa Apps Script ang pumapasok — si Control Center ang front-end (`/api/blogger-v2` proxy lang ang Vercel, walang sariling business logic dun!).
var BV2_ACTIONS = {
  options: function (p) { return actionOptions(); },
  setupTabs: function (p) { return actionSetupTabs(); },
  loadRefs: function (p) { return actionLoadRefs(); },
  health: function (p) { return actionHealth(); },
  syncSource: function (p) { return actionSyncSource(); },
  refreshMaps: function (p) { return actionRefreshMaps(p); },

  previewPoster: function (p) { return actionPreviewPoster(p); },
  buildPoster: function (p) { return actionBuildPoster(p); },
  buildThisWeek: function (p) { return actionBuildThisWeek(p); },

  previewForBloggerList: function (p) { p.dryRun = true; return actionForBloggerList(p); },
  applyForBloggerList: function (p) { p.dryRun = false; return actionForBloggerList(p); },
  syncPages: function (p) { return actionSyncPages(p); },
  previewCreatePages: function (p) { return actionPreviewCreatePages(p); },
  createPages: function (p) { return actionCreatePages(p); },

  previewQr: function (p) { return actionPreviewQr(p); },
  createQr: function (p) { return actionCreateQr(p); },

  previewResultsLink: function (p) { p.dryRun = true; return actionImportResultsLink(p); },
  importResultsLink: function (p) { p.dryRun = false; return actionImportResultsLink(p); },
  previewResultsTab: function (p) { p.dryRun = true; return actionImportResultsTab(p); },
  importResultsTab: function (p) { p.dryRun = false; return actionImportResultsTab(p); },

  previewEmails: function (p) { return actionPreviewEmails(p); },
  sendEmails: function (p) { return actionSendEmails(p); },

  previewBloggerUpdates: function (p) { p.dryRun = true; return actionBloggerUpdatesPlan(p); },
  applyBloggerUpdates: function (p) { p.dryRun = false; return actionBloggerUpdatesPlan(p); },

  previewDeleteFailed: function (p) { return actionPreviewDeleteFailed(p); },
  applyDeleteFailed: function (p) { return actionApplyDeleteFailed(p); },

  certCheck: function (p) { return actionCertCheck(p); },
  certExport: function (p) { return actionCertExport(p); },

  previewDates: function (p) { return actionPreviewDates(p); },
  applyDates: function (p) { return actionApplyDates(p); },

  openRunLog: function (p) { return actionOpenRunLog(); },
  pauseQueue: function (p) { return actionTogglePause(true); },
  resumeQueue: function (p) { return actionTogglePause(false); },

  previewGuardedTrash: function (p) { p.dryRun = true; return actionGuardedTrash(p); },
  applyGuardedTrash: function (p) { p.dryRun = false; return actionGuardedTrash(p); },

  readTab: function (p) { return actionReadTabView(p); }
};

// Standard JSON response ng Web App. (`ContentService` sa GAS ay nagre-return ng 200 + redirect sa `googleusercontent.com`,
// kung saan nakapaloob ang JSON ng `doPost`.)
function respondJson(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  LOG_Q = [];
  var out;
  try {
    var raw = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : "{}";
    var body = {};
    try { body = raw.trim() ? JSON.parse(raw) : {}; } catch (jErr) { return respondJson({ ok: false, error: "Invalid JSON body on `doPost` request: " + String(jErr.message || jErr) }); }

    // 1) AUTH GATE: Secret token mula sa `BLOGGER_V2_GAS_TOKEN` sa Vercel vs `BV2_API_SECRET` sa Script Properties ng Apps Script!
    var props = PropertiesService.getScriptProperties(), expected = text(props.getProperty("BV2_API_SECRET"));
    var given = text(body.token || (e && e.parameter && e.parameter.token) || "");
    if (!expected) {
      return respondJson({
        ok: false, needsSecretSetup: true,
        error: "The Apps Script engine is already pasted in your workbook, BUT `BV2_API_SECRET` is not set in Script Properties yet! To connect Control Center: in the Apps Script editor, select the function **`setupWebToken`** in the dropdown at the top and click **`Run`** (`▶`). A popup will show your secret token — copy it and add it to Vercel Environment Variables as `BLOGGER_V2_GAS_TOKEN` (and put your Web App `/exec` URL as `BLOGGER_V2_GAS_URL`), then Redeploy on Vercel."
      });
    }
    if (!given || given !== expected) {
      return respondJson({ ok: false, badSecret: true, error: "The `BLOGGER_V2_GAS_TOKEN` in Vercel does not match `BV2_API_SECRET` in Apps Script! Make sure they are identical values in Vercel Environment Variables (Production and Preview), then Redeploy." });
    }

    var act = text(body.action || "options");
    if (act === "bv2_version") return respondJson({ ok: true, engine: "ACTI BLOGGER AUTO V2 — Apps Script GS Engine", version: "2.0.0", spreadsheetId: CFG.V2_SS_ID });

    var fn = BV2_ACTIONS[act];
    if (!fn) return respondJson({ ok: false, error: "The Apps Script engine does not recognize the action `" + act + "`. Your `Code.gs` in V2 Apps Script may be an older version! Supported actions here: " + Object.keys(BV2_ACTIONS).join(", ") });

    out = fn(body) || { ok: true, title: act, message: "Done." };
    // External spreadsheet safety reminder sa summary:
    if (!out.message && out.title) out.message = out.title;
    flushLogs();
    out.v2WorkbookUrl = "https://docs.google.com/spreadsheets/d/" + CFG.V2_SS_ID + "/edit";
    return respondJson(out);
  } catch (err) {
    var stack = (err && err.stack) ? String(err.stack).split("\n").slice(0, 4).join("\n") : "";
    try { logRow("engine", "ERROR", String(err && err.message || err) + "\n" + stack); flushLogs(); } catch (eL) {}
    return respondJson({
      ok: false,
      error: String(err && err.message ? err.message : err),
      detail: stack,
      message: "Apps Script engine error: " + String(err && err.message ? err.message : err)
    });
  }
}

// Read-only status ping for `GET` requests on `/exec`. Runs NO actions and NEVER writes to
// Sheets, Blogger, or Drive — only lets you (or a health probe) confirm in a browser tab that
// the Web App is deployed publicly (`Anyone`) and running the expected build instead of showing
// a Google Sign-in page. Actual work still runs ONLY through token-authenticated `doPost`.
var BV2_BUILD_TAG = "2026-12-21-bridge-setup1";
function doGet() {
  return respondJson({
    ok: true,
    bridgeReady: true,
    service: "ACTI Blogger Auto V2 Bridge",
    version: "2.0.0",
    buildTag: BV2_BUILD_TAG,
    spreadsheetId: CFG.V2_SS_ID,
    note: "Web App endpoint is live and reachable. Control Center calls doPost (POST) with the bridge token. No actions run on GET."
  });
}

// ==================== ONE-CLICK CONNECT HELPER (run ONCE in Apps Script editor) ====================
// Isang beses i-Run ang `setupBridge` mula sa Apps Script dropdown (o sa `BLOGGER V2` menu ng sheet):
//   1) Gumagawa (o kinukuhang muli kung meron na para hindi mag-iba ang token!) ng `BV2_API_SECRET`.
//   2) Nagti-`Setup Tabs`, tinutulungan ang `SCHOOLS`/`COURSES` kung kulang (laging non-destructive).
//   3) Nagti-`Sync SOURCE & PROGRAM` sa V2 workbook (external `1Yzru0` at `18Rk` ay READ-ONLY pa rin!)
//      at `Refresh MAPS` (suggestions lang sa V2 `maps` tab) para pagpasok mo sa Control Center ay
//      may laman na agad ang V2 mirrors, batches dropdowns, at tab viewer!
//   4) Tumatatakbo ng `Health Check` (kasama ang Blogger Admin check).
//   5) Isinusulat ang token sa `SETTINGS!F2` at ang summary sa `SETTINGS!F4:F5`. Hindi mo na kailangang
//      mag-copy ng token! Ikaw na lang ang magpa-paste ng `/exec` Web App URL sa dilaw na cell na `SETTINGS!F3`.
function setupBridge() {
  var props = PropertiesService.getScriptProperties();
  var token = text(props.getProperty("BV2_API_SECRET"));
  if (!token) {
    token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
    props.setProperty("BV2_API_SECRET", token);
  }

  var m = settingsMap();
  var sSh = v2Sheet("SETTINGS", true);
  var notes = [], syncSummary = "", healthPass = false, bloggerDetail = "", mapSummary = "";

  function paintHandoff(statusText) {
    sSh.getRange("E1").setValue("CONTROL CENTER BRIDGE (AUTO)").setFontWeight("bold").setBackground("#1a73e8").setFontColor("#ffffff");
    sSh.getRange("F1").setValue("Handled by setupBridge — helper cells only (engine reads columns A–B only)").setBackground("#e8f0fe");
    sSh.getRange("E2").setValue("BV2_TOKEN (auto)").setFontWeight("bold");
    sSh.getRange("F2").setValue(String(token)).setNumberFormat("@").setBackground("#e6f4ea");
    sSh.getRange("E3").setValue("Web App /exec URL → paste in F3").setFontWeight("bold");
    sSh.getRange("F3").setNumberFormat("@").setBackground("#fff9c4").setFontWeight("bold");
    sSh.getRange("E4").setValue("setupBridge status").setFontWeight("bold");
    sSh.getRange("F4").setValue(statusText || "Running...");
    sSh.getRange("E5").setValue("Blogger API / Blog Admin status").setFontWeight("bold");
    SpreadsheetApp.flush();
  }
  paintHandoff("Running setupBridge... please keep this tab open (about 30–90 seconds for initial SOURCE mirror).");

  try { actionSetupTabs(); notes.push("tabs OK"); } catch (eT) { notes.push("setupTabs note: " + String(eT && eT.message || eT)); }

  try {
    var sCnt = Math.max(0, (v2Sheet("SCHOOLS", true).getLastRow() || 1) - 1);
    var cCnt = Math.max(0, (v2Sheet("COURSES", true).getLastRow() || 1) - 1);
    if (sCnt < SEED_SCHOOLS.length || cCnt < SEED_COURSES.length) {
      actionLoadRefs(); notes.push("seeded 136 SCHOOLS & 127 COURSES");
    } else {
      notes.push("SCHOOLS=" + sCnt + ", COURSES=" + cCnt + " already present");
    }
  } catch (eL) { notes.push("loadRefs note: " + String(eL && eL.message || eL)); }

  try {
    var sRes = actionSyncSource();
    var sm = (sRes && sRes.summary) || {};
    syncSummary = (sm.sourceRowsMirrored || 0) + " SOURCE rows & " + (sm.programRowsMirrored || 0) + " PROGRAM rows mirrored into V2 (" + (sm.groupsCount || 0) + " batches)";
  } catch (eS) { syncSummary = "Mirror sync note: " + String(eS && eS.message || eS) + " (you can click Sync SOURCE & PROGRAM in Control Center once linked)."; }

  try {
    var mRes = actionRefreshMaps({ by: "setupBridge" });
    var mm = (mRes && mRes.summary) || {};
    mapSummary = (mm.reviewRows || 0) + " review row(s) in V2 `maps` (suggestions only)";
  } catch (eM) { mapSummary = "Maps refresh note: " + String(eM && eM.message || eM); }

  try {
    var hRes = actionHealth();
    healthPass = !!(hRes && hRes.pass);
    var list = (hRes && hRes.checks) || [];
    for (var i = 0; i < list.length; i++) {
      if (/Blogger API/i.test(list[i].label || "")) { bloggerDetail = String(list[i].detail || "") + (list[i].ok ? " [OK]" : " [NEEDS ACTION]"); break; }
    }
  } catch (eH) { bloggerDetail = "Health check note: " + String(eH && eH.message || eH); }

  var who = "";
  try { who = Session.getEffectiveUser().getEmail() || currentEmail(); } catch (eW) { who = currentEmail(); }
  var acctNote = (who === "management@actinst.com") ? "" :
    ("⚠️ WRONG ACCOUNT WARNING: setupBridge ran as " + who + ", but the engine must be deployed as management@actinst.com " +
     "(the owner of V2, 16ZF, and QR folder, with Blogger Admin access). Please switch to management@actinst.com in your browser, " +
     "re-open Extensions > Apps Script from the V2 sheet, re-run setupBridge, and Deploy with Execute as = Me (management@actinst.com).");
  var summaryText = "DONE (" + notes.join("; ") + ") — " + (syncSummary || "sync checked") + " — " + (mapSummary || "maps checked");
  paintHandoff(summaryText);
  sSh.getRange("F5").setValue(bloggerDetail || "Not checked").setBackground(bloggerDetail && bloggerDetail.indexOf("[OK]") >= 0 ? "#e6f4ea" : "#fce8b2");
  try { SpreadsheetApp.flush(); } catch (eF) {}

  try { logRow("setup", "ONE-CLICK BRIDGE SETUP (setupBridge)", "Run by " + who + ". " + summaryText); flushLogs(); } catch (eLog) {}

  var msg = "✅ SETUP BRIDGE DONE! Running account: " + who + "\n\n" +
    (acctNote ? acctNote + "\n\n" : "") +
    "• Secret token saved in Script Properties AND auto-filled in `SETTINGS!F2` (you never have to copy it!).\n" +
    "• " + syncSummary + "\n\n" +
    (bloggerDetail ? "BLOGGER CHECK: " + bloggerDetail + "\n\n" : "") +
    "LAST TWO STEPS TO CONNECT CONTROL CENTER:\n" +
    "1) Click `Deploy` (top right) → `New deployment` → click the gear icon and choose `Web app`:\n" +
    "   • `Execute as` = **Me** (must be this account: `" + who + "`)\n" +
    "   • `Who has access` = **Anyone**\n" +
    "   Click `Deploy` and `Authorize access` if asked.\n\n" +
    "2) Copy the **Web App URL** (`https://script.google.com/macros/s/.../exec`) and **paste it into cell `SETTINGS!F3`** (the yellow box on the `SETTINGS` tab of this sheet).\n\n" +
    "That's all — your assistant reads `F2` and `F3` from the sheet and links Vercel + Control Center for you automatically! Just reply 'done' here after pasting it into F3.";

  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert("Blogger Auto V2 — Bridge Setup Done", msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (eUi) {}
  return { ok: true, tokenSaved: true, summary: summaryText, blogger: bloggerDetail };
}

// ---------------- Paano ma-setup ang Secret token (madali para sa user!) ----------------

// I-Run mo ito ONCE mula sa Apps Script editor dropdown (`setupWebToken` → `▶ Run`) — hindi ito nagsesend sa labas ng kaklase mo!
function setupWebToken() {
  var props = PropertiesService.getScriptProperties(), current = text(props.getProperty("BV2_API_SECRET"));
  var fresh = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
  props.setProperty("BV2_API_SECRET", fresh);
  var msg = "✅ SECRET TOKEN FOR CONTROL CENTER GENERATED!\n\n" +
    "Put these two values in **Vercel → Project `controlcenter` → Settings → Environment Variables**:\n\n" +
    "1) Name: `BLOGGER_V2_GAS_TOKEN` (for Production and Preview)\n   Value: **`" + fresh + "`**\n\n" +
    "2) Name: `BLOGGER_V2_GAS_URL` — paste your **Web App URL (`/exec`)** from `Deploy → Manage deployments` (e.g. `https://script.google.com/macros/s/.../exec`)!\n\n" +
    "⚠️ IMPORTANT FOR YOUR WEB APP DEPLOYMENT:\n" +
    "• `Deploy as` / Type = **Web app**\n" +
    "• `Execute as` = **Me** (`" + currentEmail() + "` — this account must be Blog Admin on `acti-passers.com`!)\n" +
    "• `Who has access` = **Anyone** (so the Vercel server of Control Center can reach it — **it stays protected by this secret token**; requests without a valid token are refused!).\n\n" +
    "This token is also printed in the **Execution log** below (`BV2_TOKEN:`).";
  Logger.log("BV2_TOKEN: " + fresh);
  try { SpreadsheetApp.getUi().alert("Blogger Auto V2 — Web App Token Ready", msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return fresh;
}

// Optional helper para mag-reset ng token kung naka-share na nang hindi sinasadya:
function resetWebToken() { return setupWebToken(); }

// Munting menu sa mismong `ACTI BLOGGER V2` sheet (`onOpen` lang — para sa 2 basic non-Blogger tools kung nasa Google Sheet ka):
function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu("BLOGGER V2")
      .addItem("1. Setup Tabs & Headers (V2 only)", "bv2SheetSetupTabs")
      .addItem("2. Load SCHOOLS (136) & COURSES (127)", "bv2SheetLoadRefs")
      .addSeparator()
      .addItem("⭐ Connect Control Center (One-Click Setup)", "setupBridge")
      .addSeparator()
      .addItem("🔗 Setup Web App Token for Control Center", "setupWebToken")
      .addToUi();
  } catch (e) {}
}
function bv2SheetSetupTabs() {
  var r = actionSetupTabs();
  try { SpreadsheetApp.getUi().alert(r.title, r.message, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return r;
}
function bv2SheetLoadRefs() {
  var r = actionLoadRefs();
  try { SpreadsheetApp.getUi().alert(r.title, r.message, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) {}
  return r;
}
