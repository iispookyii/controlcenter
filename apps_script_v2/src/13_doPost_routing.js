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
    try { body = raw.trim() ? JSON.parse(raw) : {}; } catch (jErr) { return respondJson({ ok: false, error: "Invalid JSON body sa `doPost` request: " + String(jErr.message || jErr) }); }

    // 1) AUTH GATE: Secret token mula sa `BLOGGER_V2_GAS_TOKEN` sa Vercel vs `BV2_API_SECRET` sa Script Properties ng Apps Script!
    var props = PropertiesService.getScriptProperties(), expected = text(props.getProperty("BV2_API_SECRET"));
    var given = text(body.token || (e && e.parameter && e.parameter.token) || "");
    if (!expected) {
      return respondJson({
        ok: false, needsSecretSetup: true,
        error: "Apps Script engine ay naka-paste na sa workbook mo, PERO walang `BV2_API_SECRET` pa sa Script Properties! Para ma-konekta sa Control Center: sa Apps Script editor, piliin ang function **`setupWebToken`** sa dropdown sa itaas at pindutin ang **`Run`** (`▶`). Lalabas ang pop-up na may secret token — kopyahin mo iyan at ilagay sa Vercel Env Variables bilang `BLOGGER_V2_GAS_TOKEN` (at ang Web App `/exec` URL bilang `BLOGGER_V2_GAS_URL`), tapos Redeploy ang Vercel."
      });
    }
    if (!given || given !== expected) {
      return respondJson({ ok: false, badSecret: true, error: "Hindi tumugma ang `BLOGGER_V2_GAS_TOKEN` sa Vercel sa `BV2_API_SECRET` ng Apps Script! Siguraduhing parehong eksakto ang values nila sa Vercel Environment Variables (Production at Preview), tapos Redeploy." });
    }

    var act = text(body.action || "options");
    if (act === "bv2_version") return respondJson({ ok: true, engine: "ACTI BLOGGER AUTO V2 — Apps Script GS Engine", version: "2.0.0", spreadsheetId: CFG.V2_SS_ID });

    var fn = BV2_ACTIONS[act];
    if (!fn) return respondJson({ ok: false, error: "Hindi kilala ng Apps Script engine ang action na `" + act + "`. Dapat updated ang `Code.gs` mo sa V2 Apps Script! Bukas ang aking supported actions: " + Object.keys(BV2_ACTIONS).join(", ") });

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
      message: "May error sa Apps Script engine: " + String(err && err.message ? err.message : err)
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
  var msg = "✅ GINAWA NA ANG SECRET TOKEN PARA SA CONTROL CENTER!\n\n" +
    "Ito ang ilalagay mo sa **Vercel → Project `controlcenter` → Settings → Environment Variables**:\n\n" +
    "1) Name: `BLOGGER_V2_GAS_TOKEN` (sa Production at Preview)\n   Value: **`" + fresh + "`**\n\n" +
    "2) Name: `BLOGGER_V2_GAS_URL` — ilagay ang **Web App URL (`/exec`)** mo mula sa `Deploy → Manage deployments` (hal. `https://script.google.com/macros/s/.../exec`)!\n\n" +
    "⚠️ IMPORTANTE SA DEPLOYMENT MO:\n" +
    "• `Deploy as` / Type = **Web app**\n" +
    "• `Execute as` = **Me** (`" + currentEmail() + "` — dapat ang account na ito ay Blog Admin ng `acti-passers.com`!)\n" +
    "• `Who has access` = **Anyone** (para makapasok ang Vercel server ng Control Center — **protektado pa rin ng token na ito**, walang token ay hindi makakapasok!).\n\n" +
    "Makikita mo rin itong log entry sa **Execution log** ngayong pag-click mo (`BV2_TOKEN:`).";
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
      .addItem("1. Setup Tabs & Headers (V2 lamang)", "bv2SheetSetupTabs")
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
