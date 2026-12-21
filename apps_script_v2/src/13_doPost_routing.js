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

// Hindi ginagamit (`doGet`?) — ok maglagay ng maliit na `doGet` health string (`ready: true` kung meron?) — HINDI, mas malinis na puro `doPost`
// (ayon sa pinag-usapan: Web App endpoint ng GS engine, front-end sa Control Center!). Kaya walang `doGet` para walang kalilituhang HTML pages.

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
