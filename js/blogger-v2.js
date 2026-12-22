/* ==========================================================================
   CONTROL CENTER — Blogger Auto V2 (menu `#/blogger-v2`, module key `bloggerv2`)
   ----------------------------------------------------------------------------
   • Control Center is FRONT-END UI only (tables, buttons, checkboxes,
     progress bar, confirmation modals). The engine itself is Google Apps
     Script `doPost` in the `ACTI BLOGGER V2` workbook (`1xaW06...`).
   • Every UI call here goes to the relative endpoint `/api/blogger-v2`
     (the Control Center serverless proxy — the secret token never travels
     to the browser, and the browser never connects directly to another host).
   • The 10 sub-panel forms are built once on `mount(el, deps)` (and refreshed on tab switch);
     while the user operates Preview/Apply buttons, results are placed only
     into the specific `<div id="bv2Out_...">` box under each card
     so typed inputs and checked boxes are NEVER lost!
   ========================================================================== */

(function (global) {
  "use strict";

  var DEFAULT_V2_URL = "https://docs.google.com/spreadsheets/d/1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY/edit";
  var DEFAULT_QR_URL = "https://drive.google.com/drive/folders/135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5";
  var MAX_UPLOAD_BYTES = 2.5 * 1024 * 1024; // 2.5 MB raw -> ~3.4 MB base64 (< 4 MB proxy readJson cap, < 4.5 MB Vercel HTTP cap)

  var ALL_PROGRAMS = [
    { code: "NCB", name: "National Certified Bookkeeper" },
    { code: "CJB", name: "Certified Junior Bookkeeper" },
    { code: "CTP", name: "Chartered Tax Professional" },
    { code: "CBLP", name: "Certified Business Law Paralegal" },
    { code: "CAS", name: "Cost Accounting Specialist" },
    { code: "CSA", name: "Certified Accounting System Auditor" },
    { code: "CIAS", name: "Certified Internal Audit Specialist" },
    { code: "CPS", name: "Certified Payroll Specialist" },
    { code: "CFRS", name: "Certified Financial Reporting Specialist" },
    { code: "CFMA", name: "Chartered Financial Management Analyst" },
    { code: "CFAS", name: "Certified Fundamental Accounting Specialist" },
    { code: "QB&XA", name: "QuickBooks ProAdvisor and Xero Advisor" }
  ];

  // 22 tabs sa V2 na pwede i-view on-screen via `readTab` (lahat maliban sa `START HERE` guide tab — iyon ay nasa workbook link).
  var TABS = [
    { key: "setup", label: "Setup & Sync" },
    { key: "poster", label: "Poster & This Week" },
    { key: "phase2", label: "Phase 2 Pages" },
    { key: "qr", label: "QR Codes" },
    { key: "results", label: "Results" },
    { key: "emails", label: "Result Emails" },
    { key: "bu", label: "Blogger Updates" },
    { key: "dates", label: "Blog Dates" },
    { key: "phase5", label: "Phase 5 Trash" },
    { key: "phase6", label: "Cert & ID Lists" }
  ];
  var VIEW_TABS = ["SETTINGS", "SOURCE", "PROGRAM", "SCHEDULE", "FOR POSTER", "FOR POSTER (THIS WEEK)", "STUDENTS", "FOR BLOGGER", "UPDATES IMPORT", "BLOG UPDATES", "RESULTS", "RESULT LINKS", "BLOG DATES", "EMAIL TEMPLATE", "EMAIL PROGRAMS", "EMAIL INSTITUTES", "EMAIL LOG", "SCHOOLS", "COURSES", "maps", "FOR ID LIST", "RUN LOG"];

  var SUMMARY_LABELS = {
    sourceRowsMirrored: "SOURCE rows mirrored", skippedNonEmail: "Non-email rows skipped", programRowsMirrored: "PROGRAM rows mirrored", groupsCount: "Groups found",
    scopeUpdated: "Scope rows updated", totalOnForPoster: "Total on FOR POSTER", oldRowsPreservedWhenOutOfScope: "Out-of-scope rows kept",
    willCreate: "Will create (new pages)", studentsInScope: "Students in scope", alreadyHavePageSkip: "Already have page (skipped)",
    newlyCreatedPages: "Newly created pages", skippedAlreadyHadPage: "Skipped (already had page)", skippedForUpdateOrOther: "Skipped (FOR UPDATE / other)", failed: "Failed",
    studentsWithPageIdInPool: "Students with PAGE ID in pool", likelyToMakeOrVerify: "Likely to make/verify", alreadyHaveSavedQRRow: "Already have saved QR",
    withoutPageIdSkipped: "Without PAGE ID (skipped)", targetSizePx: "Target size (px)", savedToFolderId: "Saved to Folder ID",
    studentsWithPageInPool: "Students with page in pool", withSavedQRAfterRun: "With saved QR after run", createdOrRebuiltThisRun: "Created/rebuilt this run",
    keptExistingUnchanged: "Kept existing unchanged", errors: "Errors", qrFolderUsed: "QR Folder ID used",
    studentsSaved: "Students saved (or to save)", passersFromFile: "Passers from file", failuresFromFile: "Failures from file",
    missingFromFileUnchangedOrMarked: "Not in file (unchanged / marked)", certsWrittenOrFound: "Cert numbers written/found",
    withNameDifference: "With NAME DIFFERENCE", unmatchedRows: "Unmatched rows", ambiguousRows: "Ambiguous rows", addedFromMissing: "Added new rows (missing)",
    readyToSendNow: "Ready to send now", failedHeldPerStudentOnly: "FAILED held (per-student only)", blockedKulangSaDetails: "BLOCKED (missing details)",
    alreadySent: "Already sent", uncertainPriorSendingError: "Uncertain (prior SENDING/ERROR)", totalWithResultsInScope: "Total with results in scope",
    willUpdate: "Will update", unchanged: "Already OK / unchanged", skippedNoPage: "Skipped (no PAGE ID)", errorsInPreview: "Errors in preview",
    updated: "Updated", skipped: "Skipped", remaining: "Remaining", remainingToCheck: "Remaining to check", checkedSoFar: "Checked so far",
    pagesInExactLockedScope: "Pages in locked scope", alreadyMatching: "Already matching", willChange: "Will change", validUntilTarget: "VALID UNTIL target", sinceTarget: "SINCE target",
    updatedPages: "Updated pages", alreadyMatchingUnchanged: "Already matching (unchanged)", lockedPageIds: "Locked PAGE IDs",
    willTrashToTrashBin: "Pages → Blogger Trash", draftsSkippedInThisPreview: "DRAFTs skipped", skippedByInnerNameOrOtherGuard: "Skipped by safety guards",
    qrFilesToTrash: "QR files → Drive Trash", htmlBackupsSavedFirst: "HTML backups saved first", movedToBloggerTrash: "Moved to Blogger Trash", qrFilesMovedToDriveTrash: "QRs in Drive Trash",
    passersInScope: "Passers in scope", withCertNumber: "With CERT. NO.", missingOrForUpdateCert: "Missing / FOR UPDATE cert", withNameDiffNotes: "With name diff notes",
    rowsExported: "Rows exported", passers: "Passers", missing: "Missing cert", discrepancies: "Name discrepancies",
    checkedCount: "Checked", matchedPages: "Matched pages", linkedToStudents: "Linked to STUDENTS",
    totalRows: "Examinees in file", matchedInRegistration: "Matched in registration (SOURCE)", notInRegistration: "Not matched in SOURCE",
    missing2x2: "Missing 2X2 photo", missingConsent: "Missing consent", willAddStudents: "New to STUDENTS", willUpdateStudents: "Already in STUDENTS (update)",
    newProgramMirrorRows: "Add to PROGRAM (GROUPS)", updatedProgramGroupLabels: "Update PROGRAM GROUPS label", batchesFound: "Batches (GROUPS) in file",
    totalSaved: "Examinees saved", studentsAdded: "Added to STUDENTS", studentsUpdated: "Updated in STUDENTS", programGroupRowsAdded: "Added to PROGRAM GROUPS",
    programGroupRowsUpdated: "PROGRAM GROUPS labels updated", forPosterAdded: "Added to FOR POSTER", forPosterUpdated: "Updated on FOR POSTER",
    scheduleRowsAdded: "SCHEDULE rows added", scheduleRowsUpdated: "SCHEDULE dates updated", reappliedCount: "Uploaded examinees checked",
    addedToProgramGroups: "Added back to PROGRAM GROUPS", updatedGroupLabels: "PROGRAM GROUPS labels updated"
  };

  var FALLBACK_PLACEHOLDERS = [
    { name: "Name", token: "[Name]" }, { name: "First Name", token: "[First Name]" },
    { name: "Grade", token: "[Grade]" }, { name: "Exam Date", token: "[Exam Date]" },
    { name: "Result", token: "[Result]" }, { name: "Program", token: "[Program]" },
    { name: "Program Name", token: "[Program Name]" }, { name: "Exam Name", token: "[Exam Name]" },
    { name: "Designation", token: "[Designation]" }, { name: "Forms Link", token: "[Forms Link]" },
    { name: "Membership Email", token: "[Membership Email]" }, { name: "Application Subject", token: "[Application Subject]" },
    { name: "FB Group", token: "[FB Group]" }, { name: "Institute", token: "[Institute]" },
    { name: "Institute Name", token: "[Institute Name]" }, { name: "Bank Name", token: "[Bank Name]" },
    { name: "Account Name", token: "[Account Name]" }, { name: "Account Number", token: "[Account Number]" }
  ];
  var EP_UI_FIELDS = [
    { k: "program", label: "PROGRAM", f: "epProgram", ph: "Program code e.g. CFAS or QB&XA" },
    { k: "programName", label: "PROGRAM NAME", f: "epProgramName", ph: "Official program name — fill in yourself (never auto-invented)" },
    { k: "examName", label: "EXAM NAME", f: "epExamName", ph: "Exact exam title printed in the email" },
    { k: "designation", label: "DESIGNATION", f: "epDesignation", ph: "Title / designation earned" },
    { k: "institute", label: "INSTITUTE", f: "epInstitute", ph: "Institute code (links to EMAIL INSTITUTES tab)" },
    { k: "formsLink", label: "FORMS LINK", f: "epFormsLink", ph: "https://..." },
    { k: "membershipEmail", label: "MEMBERSHIP EMAIL", f: "epMembershipEmail", ph: "email@example.com" },
    { k: "applicationSubject", label: "APPLICATION SUBJECT", f: "epApplicationSubject", ph: "Email subject for membership application" },
    { k: "fbGroupLink", label: "FB GROUP LINK (optional)", f: "epFbGroupLink", ph: "https://www.facebook.com/groups/... (optional [FB Group])" }
  ];
  var EI_UI_FIELDS = [
    { k: "institute", label: "INSTITUTE (CODE)", f: "eiInstitute", ph: "Institute code — e.g. short uppercase code" },
    { k: "instituteName", label: "INSTITUTE NAME", f: "eiInstituteName", ph: "Full official name of the institute" },
    { k: "bankName", label: "BANK NAME", f: "eiBankName", ph: "Bank name" },
    { k: "accountName", label: "ACCOUNT NAME", f: "eiAccountName", ph: "Bank account name" },
    { k: "accountNumber", label: "ACCOUNT NUMBER", f: "eiAccountNumber", ph: "Account number (saved as plain text)" }
  ];

  // Guided walkthrough (`▶ Start Here` button — OFF by default on mount so idle screen stays button-first):
  var GUIDE_STEPS = [
    { view: "setup", title: "Sync Students & Batches", text: 'Click "Sync SOURCE & PROGRAM" to pull the latest student registrations and batch groups, then press Next →.', targets: ["syncSource"] },
    { view: "setup", title: "Check Exam Dates (optional)", text: 'Exam dates come from the V2 SCHEDULE tab. Click "SCHEDULE ↓" to view them below, or just press Next →.', targets: [{ openTab: "SCHEDULE" }] },
    { view: "poster", title: "Build the Poster List", text: 'Pick your batch above, then click "Preview Poster" and "Build FOR POSTER". Press Next when finished (or to skip).', targets: ["previewPoster", "buildPoster"] },
    { view: "poster", title: "This Week Poster List (optional)", text: 'For Canva posters due soon: click "Build THIS WEEK". Otherwise just press Next → to go to Blogger pages.', targets: ["buildThisWeek"] },
    { view: "phase2", title: "Build STUDENTS & FOR BLOGGER", text: 'Choose your batch above, click "Preview List", then "Build STUDENTS" to fill V2 STUDENTS and FOR BLOGGER.', targets: ["previewForBloggerList", "applyForBloggerList"] },
    { view: "phase2", title: "Link Existing Pages First", text: 'Click "Sync Pages" so pages already on the blog get linked to students (so no duplicates are made).', targets: ["syncPages"] },
    { view: "phase2", title: "Create New Blogger Pages", text: 'Click "Preview Create", then "Create Pages". DRAFT is selected by default so pages stay private until you publish.', targets: ["previewCreatePages", "createPages"] },
    { view: "qr", title: "Create QR Codes", text: 'Click "Preview QR", then "Create QRs". This saves 600×600 QR images in your Drive QR folder.', targets: ["previewQr", "createQr"] },
    { view: "results", title: "Import Exam Results", text: 'After the exam, paste your results Sheet link above. Click "Preview Results", then "Import Results".', targets: ["previewResults", "importResults"] },
    { view: "emails", title: "Preview Result Emails", text: 'Click "Preview Emails" to check who is ready. Missing program details = BLOCKED, and FAILED stays HELD by default.', targets: ["previewEmails"] },
    { view: "emails", title: "Send Result Emails", text: 'After checking the preview above (click Preview Emails again after changes), click "Send Emails" and type SEND N.', targets: [{ special: "sendEmails" }] },
    { view: "phase6", title: "Certificate & ID Lists (.xlsx)", text: 'Click "Run Cert Check (read-only preview)" to check passers, then "Download .xlsx" for your list.', targets: ["certCheck", "certExport"] }
  ];

  var state = {
    active: false,
    root: null,
    deps: {},
    view: "setup",
    guideOn: false,
    guideIdx: 0,
    opts: null,
    optsError: "",
    optsMissingConfig: false,
    optsLoading: false,
    busy: false,
    busyLabel: "",
    progressText: "",
    cancelRun: false,
    form: {},
    results: {},
    resFile: null,
    mailHeld: null,          // `mailHeldForUi` mula sa pinakahuling `previewEmails`
    mailTicks: {},           // STUDENTS row -> true kung naka-tick ang FAILED student
    mailLockKey: "",         // `program|batch` ng huling `previewEmails` lock
    certUi: null,            // `{ scope: {program, batch}, passers: [...] }` mula sa huling `certCheck`
    certTicks: {},           // STUDENTS row -> true kung kasama sa export
    delFailLock: null,       // `{ count, phrase, scope }`
    datesLock: null,         // `{ count, phrase, since, until }`
    guardLock: null,         // `{ count, phrase }`
    tabView: { tab: "STUDENTS", search: "", page: 0 },
    examFile: null,          // `{ filename, base64, size }` — Step 1 pre-exam examinee upload
    examSheets: [],          // workbook tab names from last `previewExamList`
    emailTpl: { open: false, tab: "templates", loading: false, loaded: false, loadError: "", placeholders: [], programs: [], institutes: [], readiness: [], instituteReady: {} }
  };

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function mdLite(s) {
    var safe = esc(s);
    safe = safe.replace(/`([^`\n]+)`/g, '<span class="bv2-code">$1</span>');
    safe = safe.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    return safe.replace(/\n/g, "<br>");
  }

  function summaryLabel(k) {
    if (SUMMARY_LABELS[k]) return SUMMARY_LABELS[k];
    var s = String(k).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function formatCell(val) {
    var s = val === null || val === undefined ? "" : String(val);
    if (!s) return "";
    // Pure http(s) URL strings -> clickable link sa bagong tab (user choice lang pumindot; walang auto-open!).
    if (/^https?:\/\/\S+$/i.test(s) && s.length < 900) {
      var label = s.length > 58 ? s.slice(0, 26) + "…" + s.slice(-24) : s;
      return '<a class="bl-link" href="' + esc(s) + '" target="_blank" rel="noopener noreferrer" style="color:var(--teal-dark);text-decoration:underline;">' + esc(label) + "</a>";
    }
    return esc(s).replace(/\n/g, "<br>");
  }

  function tableHtml(cols, rows, maxH) {
    cols = Array.isArray(cols) ? cols : [];
    rows = Array.isArray(rows) ? rows : [];
    if (!cols.length) return "";
    var h = '<div class="bv2-tablewrap"' + (maxH ? ' style="max-height:' + maxH + ';overflow-y:auto;"' : "") + '><table class="bv2-table"><thead><tr>';
    cols.forEach(function (c) { h += "<th>" + esc(c) + "</th>"; });
    h += "</tr></thead><tbody>";
    if (!rows.length) {
      h += '<tr><td colspan="' + cols.length + '" style="text-align:center;color:#64748b;padding:16px;">No matching rows for this scope.</td></tr>';
    } else {
      rows.forEach(function (r) {
        r = Array.isArray(r) ? r : [r];
        h += "<tr>";
        for (var i = 0; i < cols.length; i++) h += "<td>" + formatCell(r[i]) + "</td>";
        h += "</tr>";
      });
    }
    h += "</tbody></table></div>";
    return h;
  }

  function statsHtml(summary) {
    if (!summary || typeof summary !== "object") return "";
    var keys = Object.keys(summary).filter(function (k) {
      return typeof summary[k] === "number" || typeof summary[k] === "boolean";
    });
    if (!keys.length) return "";
    var h = '<div class="bv2-stats">';
    keys.forEach(function (k) {
      var v = summary[k];
      var disp = typeof v === "boolean" ? (v ? "YES" : "NO") : String(v);
      h += '<div class="bv2-stat" title="' + esc(k) + '"><div class="bv2-stat-val">' + esc(disp) + '</div><div class="bv2-stat-key">' + esc(summaryLabel(k)) + "</div></div>";
    });
    return h + "</div>";
  }

  function healthHtml(checks) {
    if (!Array.isArray(checks) || !checks.length) return "";
    var h = '<div class="bv2-hchecks">';
    checks.forEach(function (c) {
      var cls = c.ok ? "ok" : (c.warnOnly ? "warn" : "fail");
      var icon = c.ok ? "✅" : (c.warnOnly ? "⚠️" : "❌");
      h += '<div class="bv2-hcheck ' + cls + '"><div class="bv2-hcheck-title">' + icon + " " + esc(c.label || "Check") + '</div><div class="bv2-hcheck-det">' + mdLite(c.detail || "") + "</div></div>";
    });
    return h + "</div>";
  }

  function linksHtml(links) {
    if (!Array.isArray(links) || !links.length) return "";
    var h = '<div class="bv2-linkbar" style="margin-top:10px;">';
    links.forEach(function (l) {
      if (!l || !l.url) return;
      h += '<a class="bv2-a-link" href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label || l.url) + " ↗</a>";
    });
    return h + "</div>";
  }

  function downloadBlob(base64, filename, mimeType) {
    if (typeof document === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) return "";
    try {
      var clean = String(base64 || "").replace(/^data:[^,]*,/, "");
      var bin = global.atob(clean);
      var u8 = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      var blob = new Blob([u8], { type: mimeType || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename || "download.xlsx";
      (document.body || document.documentElement).appendChild(a);
      a.click();
      setTimeout(function () {
        try { a.remove(); URL.revokeObjectURL(url); } catch (_) {}
      }, 5000);
      return url;
    } catch (_) { return ""; }
  }

  function resultHtml(res, meta) {
    meta = meta || {};
    if (!res) return "";
    var bClass = "bv2-banner-info", chip = '<span class="bv2-badge bv2-badge-muted">Info</span>';
    if (res.isDownload && res.base64) {
      bClass = "bv2-banner-ok";
      chip = '<span class="bv2-badge bv2-badge-ok">✓ Ready to Download</span>';
    } else if (res.ok === false) {
      bClass = (res.needsPreview || res.needConfirmText || res.missingConfig || res.missingCertNumbers || res.confirmDiffRequired) ? "bv2-banner-warn" : "bv2-banner-danger";
      chip = '<span class="bv2-badge bv2-badge-bad">' + (res.needsPreview ? "Needs Preview" : (res.needConfirmText ? "Needs Typed Confirm" : "Stopped / Error")) + "</span>";
    } else if (res.paused || (meta.stoppedByUser)) {
      bClass = "bv2-banner-warn";
      chip = '<span class="bv2-badge bv2-badge-warn">Paused</span>';
    } else if (res.mode === "preview" || meta.isPreview) {
      bClass = "bv2-banner-info";
      chip = '<span class="bv2-badge bv2-badge-ok" style="background:#e0f2fe;color:#075985;">Preview (zero writes)</span>';
    } else if (typeof res.pass === "boolean") {
      bClass = res.pass ? "bv2-banner-ok" : "bv2-banner-warn";
      chip = res.pass ? '<span class="bv2-badge bv2-badge-ok">Health PASS</span>' : '<span class="bv2-badge bv2-badge-warn">Needs Setup</span>';
    } else if (res.mode === "done" || meta.isApply) {
      bClass = "bv2-banner-ok";
      chip = '<span class="bv2-badge bv2-badge-ok">Done</span>';
    }

    var h = '<div style="margin-top:12px;">';
    if (meta.stoppedByUser) h += '<div class="bv2-banner bv2-banner-warn">🛑 You stopped auto-continue after the last chunk finished. You can click the button again to Preview again (for Apply loops, run a fresh Preview to create a fresh lock).</div>';
    h += '<div class="bv2-banner ' + bClass + '">';
    h += '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:4px;"><div class="bv2-res-head" style="margin:0;">' + esc(res.title || (meta.title || "Result")) + "</div>" + chip + "</div>";
    if (res.message) h += "<div>" + mdLite(res.message) + "</div>";
    else if (res.error) h += "<div>" + mdLite(res.error) + "</div>";
    if (res.message && res.error && res.message !== res.error) h += '<div style="margin-top:4px;font-weight:500;">' + mdLite(res.error) + "</div>";
    h += "</div>";

    if (res.isDownload && res.base64) {
      h += '<div class="bv2-actions" style="margin:6px 0 10px 0;"><button type="button" class="btn-bv2-main" data-bv2="redownload" data-slot="' + esc(meta.slot || "") + '">Download again: ' + esc(res.fileName || "list.xlsx") + '</button></div>';
      h += '<div class="bv2-muted" style="margin-bottom:6px;">Direct <strong>.xlsx</strong> download to your computer — <strong>does not open a Google Sheet tab</strong>. Sheet: <strong>' + esc(res.sheetName || "") + "</strong> · columns: " + esc(res.columnsInfo || "") + (res.widthsInfo ? " · column widths: " + esc(res.widthsInfo) : "") + "</div>";
    }

    h += statsHtml(res.summary);
    if (res.groupCounts && typeof res.groupCounts === "object" && Object.keys(res.groupCounts).length) {
      var gcKeys = Object.keys(res.groupCounts);
      h += '<div style="font-size:0.73rem;font-weight:600;margin:8px 0 3px;color:#334155;">Breakdown per group/batch:</div><div class="bv2-pchips">';
      gcKeys.forEach(function (gk) { h += '<span class="bv2-badge bv2-badge-muted" style="font-size:0.68rem;padding:4px 9px;">' + esc(gk) + ": <strong>" + esc(res.groupCounts[gk]) + "</strong></span>"; });
      h += "</div>";
    }

    if (Array.isArray(res.checks) && res.checks.length) h += healthHtml(res.checks);

    // certCheck interactive checklist
    if (res.certPlanUi && Array.isArray(res.certPlanUi.passers)) {
      var cu = res.certPlanUi;
      h += '<div class="bv2-tickbox"><div style="font-weight:600;font-size:0.78rem;margin-bottom:4px;">Choose which passers are included in the `.xlsx` download (unticked rows go into `excludeRows`):</div>';
      h += '<div class="bv2-muted">Passers with a <strong>missing `CERT NO.` or `FOR UPDATE`</strong> are unticked by default so they do not block downloading the ready ones! If you want to include them, fill in their `CERT NO.` in V2 `STUDENTS` column AA first (the engine refuses to export when an included passer has no cert number). Included passers with `NAME DIFFERENCE` require ticking the Confirm checkbox below before exporting.</div>';
      h += '<div class="bv2-actions" style="margin:6px 0 2px 0;"><button type="button" class="btn-bv2-sec" data-bv2="certTickAllReady">Tick all with CERT NO.</button><button type="button" class="btn-bv2-sec" data-bv2="certTickNone">Untick all</button></div>';
      if (cu.passers.length) {
        h += '<div class="bv2-ticklist" id="bv2CertTicksBox">';
        cu.passers.forEach(function (p) {
          var checked = state.certTicks[p.row] ? " checked" : "";
          var badge = p.hasMissing
            ? '<span class="bv2-badge bv2-badge-bad" style="margin-left:4px;">Missing CERT NO.</span>'
            : '<span class="bv2-badge bv2-badge-ok" style="margin-left:4px;">' + esc(p.certNumber || "Has CERT") + "</span>";
          var db = p.hasDiff ? '<span class="bv2-badge bv2-badge-warn" style="margin-left:4px;">NAME DIFF note</span>' : "";
          h += '<label class="bv2-tickrow"><input type="checkbox" data-bv2-certrow="' + Number(p.row) + '"' + checked + "><span><strong>" + esc(p.name) + "</strong> " + badge + db + "</span></label>";
        });
        h += "</div>";
      } else {
        h += '<div class="bv2-note" style="margin-top:6px;">0 passers in the selected scope.</div>';
      }
      h += '<div class="bv2-muted" id="bv2CertCountNote" style="margin-top:6px;font-weight:600;">' + certCountText() + "</div></div>";
      if (Array.isArray(cu.missing) && cu.missing.length) {
        var missRows = cu.missing.slice(0, 30).map(function (m) { return [m.name || m.fullName || m, m.reason || m.detail || "No cert no."]; });
        h += '<div class="bv2-banner bv2-banner-warn" style="margin-top:8px;">' + cu.missing.length + " passer(s) in scope are missing `CERT NO.` / `FOR UPDATE`:</div>" + tableHtml(["Student", "Reason"], missRows);
      }
    }

    // previewEmails: samples + per-student FAILED tick boxes
    if (Array.isArray(res.mailSamples) && res.mailSamples.length) {
      h += '<div style="font-weight:600;font-size:0.78rem;margin:10px 0 6px 0;">📧 Sample email previews (rendered directly from the engine template — no email was sent):</div>';
      res.mailSamples.forEach(function (m) {
        h += '<div class="bv2-mail-sample"><div class="bv2-mail-subj">' + esc(m.label || "Sample") + '</div><div class="bv2-mail-body">' + esc(m.body || "") + "</div></div>";
      });
    }
    if (res.mailHeldForUi && Array.isArray(res.mailHeldForUi.held)) {
      var held = res.mailHeldForUi.held;
      h += '<div class="bv2-tickbox"><div style="font-weight:600;font-size:0.78rem;margin-bottom:4px;">⚠️ `FAILED` emails are HELD by default — only individually ticked students can be sent!</div>';
      h += '<div class="bv2-muted">`PASSED` students that are ready to send do NOT need a tick. Only <strong>`FAILED` students</strong> are listed below (`BLOCKED` students missing `EMAIL PROGRAMS` details are not included — they will never be sent even if ticked). Tick ONLY the specific students you want to email personally.</div>';
      if (held.length) {
        h += '<div class="bv2-ticklist">';
        held.forEach(function (x) {
          var ck = state.mailTicks[x.row] ? " checked" : "";
          h += '<label class="bv2-tickrow"><input type="checkbox" data-bv2-mailrow="' + Number(x.row) + '"' + ck + '><span><strong>' + esc(x.name) + "</strong> · " + esc(x.email) + " · Grade: " + esc(x.grade || "—") + '<div class="bv2-muted">' + esc(x.reason || "") + "</div></span></label>";
        });
        h += "</div>";
      } else {
        h += '<div class="bv2-muted" style="margin-top:6px;">No `HELD` FAILED students in this scope.</div>';
      }
      h += '<div id="bv2MailTickSummary" class="bv2-muted" style="margin-top:8px;font-weight:600;color:var(--teal-dark);">' + mailTickSummaryText() + "</div></div>";
    }

    if (Array.isArray(res.columns) && res.columns.length) h += tableHtml(res.columns, res.rows, "560px");
    if (Array.isArray(res.extraColumns) && res.extraColumns.length && Array.isArray(res.extraRows) && res.extraRows.length) {
      h += '<div style="font-weight:600;font-size:0.76rem;margin:12px 0 2px 0;color:#475569;">Additional details / skipped or blocked rows:</div>';
      h += tableHtml(res.extraColumns, res.extraRows, "420px");
    }

    // `readTab` pagination info (`tab`, `totalMatching`, `totalRows`, `page`, `pageSize`, `hasPrev`, `hasNext`, `v2TabUrl`)
    if (typeof res.totalMatching === "number" && typeof res.totalRows === "number") {
      var pg = Number(res.page || 0), ps = Number(res.pageSize || 30);
      var fromN = res.totalMatching ? (pg * ps + 1) : 0, toN = Math.min(res.totalMatching, (pg + 1) * ps);
      h += '<div class="bv2-actions" style="margin-top:10px;"><span class="bv2-muted">Page ' + (pg + 1) + " — showing " + fromN + "–" + toN + " of <strong>" + res.totalMatching + "</strong> matching (" + res.totalRows + " total non-blank rows in `" + esc(res.tab || "") + "`)</span>";
      h += '<button type="button" class="btn-bv2-sec" data-bv2="tabPrev"' + (res.hasPrev ? "" : " disabled") + ">← Prev</button>";
      h += '<button type="button" class="btn-bv2-sec" data-bv2="tabNext"' + (res.hasNext ? "" : " disabled") + ">Next →</button></div>";
    }

    if (res.v2TabUrl) {
      h += '<div class="bv2-linkbar"><a class="bv2-a-link" href="' + esc(res.v2TabUrl) + '" target="_blank" rel="noopener noreferrer">Open V2 `' + esc(res.tab || "tab") + "` in Google Sheets ↗</a></div>";
    }
    h += linksHtml(res.links);
    h += "</div>";
    return h;
  }

  function mailTickCount() {
    var n = 0;
    Object.keys(state.mailTicks).forEach(function (k) { if (state.mailTicks[k]) n++; });
    return n;
  }
  function mailTickSummaryText() {
    if (!state.mailHeld) return "";
    var b = Number(state.mailHeld.baseReadyCount || 0), t = mailTickCount();
    return "Send button will now send: " + (b + t) + " email(s) (`SEND " + (b + t) + "` — " + b + " ready PASSED" + (t ? (" + " + t + " ticked FAILED") : " + 0 ticked FAILED") + "). Unticked FAILED students are never sent.";
  }
  function certCountText() {
    if (!state.certUi || !Array.isArray(state.certUi.passers)) return "";
    var inN = 0, outMissing = 0;
    state.certUi.passers.forEach(function (p) {
      if (state.certTicks[p.row]) inN++; else if (p.hasMissing) outMissing++;
    });
    return "Currently included in `.xlsx` export: " + inN + " passer(s) (unticked / excluded: " + (state.certUi.passers.length - inN) + ", including " + outMissing + " without CERT NO.).";
  }

  // ---------- API caller & universal cursor-chunk chain runner ----------
  function callGs(action, params) {
    var payload = {};
    Object.keys(params || {}).forEach(function (k) { if (params[k] !== undefined) payload[k] = params[k]; });
    payload.action = action;
    if (typeof global.fetch !== "function") {
      return Promise.resolve({ ok: false, error: "This browser does not support `fetch`." });
    }
    return global.fetch("/api/blogger-v2", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.text().then(function (txt) {
        try { return JSON.parse(txt); }
        catch (_) {
          return { ok: false, error: "Server proxy HTTP " + r.status + " — response was not JSON (" + txt.slice(0, 180).replace(/\s+/g, " ") + ")." };
        }
      });
    }).catch(function (e) {
      return { ok: false, networkError: true, error: "Network error reaching `/api/blogger-v2`: " + String(e && e.message || e), message: "Could not connect to `/api/blogger-v2`. Make sure you are logged in to Control Center and online." };
    });
  }

  function byId(id) {
    return (state.root && state.root.querySelector("#" + id)) || null;
  }

  function paintProgress() {
    var box = byId("bv2Progress");
    if (!box) return;
    if (!state.busy) { box.className = "bv2-progress"; return; }
    box.className = "bv2-progress on";
    var lbl = byId("bv2ProgressLbl"), sub = byId("bv2ProgressSub");
    if (lbl) lbl.innerHTML = '<span class="bv2-spin"></span><strong>' + esc(state.busyLabel || "Running") + "</strong>";
    if (sub) sub.textContent = state.progressText || "";
  }

  function storeResult(slot, res, meta, extraErr) {
    if (!state.results[slot]) state.results[slot] = {};
    var m = meta || {};
    m.slot = slot;
    state.results[slot] = { data: res, meta: m };

    // 1) I-update muna ang lock/tick state hooks BAGO i-render ang HTML para naka-sync ang mga checkbox sa screen!
    if (slot === "fPrev") {
      state.delFailLock = (res && res.ok && typeof res.lockCountForUi === "number")
        ? { count: res.lockCountForUi, phrase: res.typedPhraseForUi || ("TRASH " + res.lockCountForUi) } : null;
    }
    if (slot === "dPrev") {
      state.datesLock = (res && res.ok && res.summary && typeof res.summary.pagesInExactLockedScope === "number")
        ? { count: res.summary.pagesInExactLockedScope, phrase: "UPDATE " + res.summary.pagesInExactLockedScope, since: res.summary.sinceTarget || "", until: res.summary.validUntilTarget || "" }
        : null;
    }
    if (slot === "gPrev") {
      state.guardLock = (res && res.ok && typeof res.lockCountForUi === "number")
        ? { count: res.lockCountForUi, phrase: res.typedPhraseForUi || ("TRASH " + res.lockCountForUi) } : null;
    }
    if (slot === "emPrev" && res) {
      state.mailHeld = (res.ok !== false && res.mailHeldForUi) ? res.mailHeldForUi : null;
      state.mailTicks = {}; // bawat bagong preview, ang mga FAILED ay HELD ulit (walang default tick!)
      state.mailLockKey = (state.mailHeld ? String(state.mailHeld.p || "") + "|" + String(state.mailHeld.b || "") : "");
    }
    // Kapag natapos nang todo ang `sendEmails` (`done: true`), nabura na ang `BV2_MAIL_LOCK` sa server (`spDel` sa `09_email.js`):
    // kaya i-disable ulit ang Send button dito at hingan ng bagong Preview bago gumawa ng susunod na batch!
    if (slot === "emSend" && res && res.ok !== false && (res.done === true || res.mode === "done")) {
      state.mailHeld = null;
      state.mailTicks = {};
      state.mailLockFormKey = "";
    }
    if (slot === "cPrev" && res && res.ok !== false) {
      var cs = (m.lastCertScope || meta && meta.lastCertScope) || { program: state.form.certProgram || "", batch: state.form.certBatch || "" };
      state.certUi = {
        scope: cs,
        passers: (res.certPlanUi && res.certPlanUi.passers) || []
      };
      state.certTicks = {};
      state.certUi.passers.forEach(function (p) { state.certTicks[p.row] = !p.hasMissing; });
    }

    // 2) Ngayon saka i-render ang result box sa DOM gamit ang bagong-sync na state:
    var out = byId("bv2Out_" + slot);
    if (out) { out.innerHTML = resultHtml(res, m); out.style.display = out.innerHTML ? "block" : "none"; }
    updateActionButtonsState();
    updateDynamicTexts();
  }

  // Universal runner: awtomatikong sumusunod sa `{done: false, nextCursor}` protocol ng Apps Script engine!
  function runAction(cfg) {
    if (state.busy) return Promise.resolve(null);
    state.busy = true;
    state.cancelRun = false;
    state.busyLabel = cfg.label || cfg.action;
    state.progressText = "Starting...";
    paintProgress();
    updateActionButtonsState();

    var params = {};
    Object.keys(cfg.params || {}).forEach(function (k) { if (cfg.params[k] !== undefined) params[k] = cfg.params[k]; });
    var cursor = null, chunks = 0, lastRes = null, firstRes = null, stopped = false, slot = cfg.slot;

    function step() {
      if (!state.active) return Promise.resolve();
      if (state.cancelRun && cursor !== null) { stopped = true; return Promise.resolve(); }
      var callParams = Object.assign({}, params);
      if (cursor !== null) callParams.cursor = cursor;
      if (chunks > 0) {
        state.progressText = "Auto-continuing chunk #" + (chunks + 1) + "... (" + (lastRes && lastRes.summary ? formatSummaryInline(lastRes.summary) : "processing") + ")";
        paintProgress();
      }
      return callGs(cfg.action, callParams).then(function (res) {
        if (!state.active) return;
        chunks++;
        lastRes = res || { ok: false, error: "No response from the server." };
        if (!firstRes) firstRes = lastRes;
        if (slot === "preview" || cfg.keepLastProgressInSlot) {
          // Habang nag-chu-chunk sa Preview, ipakita agad ang interim status sa slot niya para may makita ang user:
          if (cfg.showInterim && lastRes && lastRes.mode === "progress") {
            // No full repaint para hindi mag-flicker — progress bar lang sumasabi niyan
          }
        }
        // Auto-chain lang kapag ang engine mismo ang nagsabing `done: false` + `nextCursor` at hindi naka-pause:
        if (lastRes && lastRes.ok === true && lastRes.done === false && lastRes.paused !== true && lastRes.nextCursor !== undefined && lastRes.nextCursor !== null) {
          cursor = lastRes.nextCursor;
          return step();
        }
      });
    }

    return step().catch(function (e) {
      lastRes = { ok: false, error: "Unexpected client runner error: " + String(e && e.message || e) };
    }).then(function () {
      if (!state.active) return null;
      state.busy = false;
      state.cancelRun = false;
      paintProgress();
      updateActionButtonsState();

      if (lastRes) {
        if (cfg.customStore) {
          cfg.customStore(lastRes, firstRes, chunks);
        } else if (slot) {
          storeResult(slot, lastRes, Object.assign({ isPreview: cfg.isPreview !== false && !!cfg.isPreview, isApply: !!cfg.isApply, lastCertScope: cfg.lastCertScope }, cfg.resultMeta || {}), chunks);
        }
        if (lastRes.missingConfig && cfg.missingConfigHandled) {
          state.optsMissingConfig = true;
        }
      }
      if (cfg.afterDone) cfg.afterDone(lastRes);
      return lastRes;
    });
  }

  function formatSummaryInline(sm) {
    if (!sm || typeof sm !== "object") return "";
    var parts = [];
    Object.keys(sm).slice(0, 4).forEach(function (k) {
      if (typeof sm[k] === "number") parts.push(summaryLabel(k) + ": " + sm[k]);
    });
    return parts.join(" · ");
  }

  function loadOptions(silent) {
    if (state.optsLoading) return Promise.resolve(state.opts);
    state.optsLoading = true;
    return callGs("options", {}).then(function (res) {
      state.optsLoading = false;
      if (!state.active) return null;
      if (res && res.ok !== false) {
        state.opts = res;
        state.optsError = "";
        state.optsMissingConfig = false;
        applyOptionsDefaults();
        syncSelectOptions();
        paintTopInfo();
        updateProgramChips();
        updateActionButtonsState();
      } else {
        state.optsError = (res && (res.error || res.message)) || "Could not load `options` from the Apps Script engine.";
        state.optsMissingConfig = !!(res && res.missingConfig);
        paintTopInfo();
      }
      return res;
    });
  }

  // Simple confirmation modal (`requireText` optional kung kailangang mag-type ng eksaktong phrase):
  function confirmDialog(opts) {
    if (typeof document === "undefined" || !document.body) return Promise.resolve(true);
    return new Promise(function (resolve) {
      var wrap = document.createElement("div");
      wrap.className = "bv2-modal-overlay";
      var needTxt = opts.requireText ? String(opts.requireText) : "";
      wrap.innerHTML =
        '<div class="bv2-modal" role="dialog" aria-modal="true">' +
          "<h3>" + esc(opts.title || "Confirm") + "</h3>" +
          '<div class="bv2-modal-body">' + (opts.html || mdLite(opts.message || "")) +
            (needTxt
              ? '<div class="bv2-banner bv2-banner-warn" style="margin-top:10px;margin-bottom:8px;">Type exactly: <strong style="font-size:0.95rem;font-family:monospace;">' + esc(needTxt) + "</strong></div>" +
                '<input type="text" class="bv2-input" id="bv2ModalType" placeholder="' + esc(needTxt) + '" autocomplete="off">'
              : "") +
          "</div>" +
          '<div class="bv2-modal-foot">' +
            (opts.infoOnly ? "" : '<button type="button" class="btn-bv2-sec" id="bv2ModalCancel">Cancel</button>') +
            '<button type="button" class="' + (opts.danger ? "btn-bv2-danger" : "btn-bv2-main") + '" id="bv2ModalOk"' + (needTxt ? " disabled" : "") + ">" + esc(opts.okLabel || (opts.infoOnly ? "Close" : "Continue")) + "</button>" +
          "</div>" +
        "</div>";
      document.body.appendChild(wrap);
      var inpM = wrap.querySelector("#bv2ModalType"), btnOk = wrap.querySelector("#bv2ModalOk");
      function cleanup(val) {
        try { wrap.remove(); } catch (_) {}
        resolve(val);
      }
      var btnC = wrap.querySelector("#bv2ModalCancel");
      if (btnC) btnC.addEventListener("click", function () { cleanup(false); });
      btnOk.addEventListener("click", function () {
        if (needTxt) {
          var val = inpM ? String(inpM.value || "").trim() : "";
          if (val !== needTxt) return;
          cleanup(true);
          return;
        }
        cleanup(true);
      });
      if (inpM) {
        inpM.addEventListener("input", function () {
          btnOk.disabled = String(inpM.value || "").trim() !== needTxt;
        });
        setTimeout(function () { try { inpM.focus(); } catch (_) {} }, 40);
      }
      wrap.addEventListener("click", function (e) { if (e.target === wrap) cleanup(false); });
    });
  }

  function notify(msg, kind) {
    var box = byId("bv2Flash");
    if (!box) return;
    var cls = kind === "warn" ? "bv2-banner-warn" : (kind === "err" ? "bv2-banner-danger" : "bv2-banner-info");
    box.innerHTML = '<div class="bv2-banner ' + cls + '" style="margin-bottom:8px;">' + mdLite(msg) + "</div>";
  }

  // ---------- Form helpers (single source of truth = `state.form[f]`) ----------
  function shortLabel(raw) {
    var s = String(raw || "").replace(/\*\*/g, "").replace(/`/g, "").replace(/\s+/g, " ").trim();
    var cut = -1;
    [": ", " — ", " (", "):"].forEach(function (sep) {
      var i = s.indexOf(sep);
      if (i > 0 && (cut < 0 || i < cut)) cut = i;
    });
    if (cut > 0) s = s.slice(0, cut);
    s = s.replace(/[\s:—\-()]+$/, "").trim();
    if (!s) s = String(raw || "").slice(0, 24).trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function inp(f, label, placeholder, type, extraAttr) {
    var val = state.form[f];
    val = val === undefined || val === null ? "" : val;
    return '<div class="bv2-field" title="' + esc(String(label).replace(/`/g, "")) + '"><label>' + esc(shortLabel(label)) + '</label><input class="bv2-input" type="' + esc(type || "text") + '" data-bv2-f="' + esc(f) + '" value="' + esc(val) + '" placeholder="' + esc(placeholder || "") + '"' + (extraAttr || "") + "></div>";
  }

  function optHtml(f, label, arr, includeCustom) {
    var cur = String(state.form[f] === undefined || state.form[f] === null ? "" : state.form[f]);
    var vals = [];
    arr.forEach(function (it) {
      var val = (it && typeof it === "object") ? it.value : it;
      var lab = (it && typeof it === "object") ? it.label : it;
      if (!vals.some(function (v) { return String(v.value) === String(val); })) vals.push({ value: String(val), label: String(lab) });
    });
    if (cur !== "" && !vals.some(function (v) { return String(v.value) === cur; }) && includeCustom !== false) {
      vals.push({ value: cur, label: cur });
    }
    var h = '<div class="bv2-field" title="' + esc(String(label).replace(/`/g, "")) + '"><label>' + esc(shortLabel(label)) + '</label><select class="bv2-select" data-bv2-f="' + esc(f) + '" data-bv2-selectkind="' + esc(f) + '">';
    vals.forEach(function (o) {
      h += '<option value="' + esc(o.value) + '"' + (String(o.value) === cur ? " selected" : "") + ">" + esc(o.label) + "</option>";
    });
    return h + "</select></div>";
  }

  function chk(f, label) {
    var on = state.form[f] === true ? " checked" : "";
    return '<label class="bv2-check" title="' + esc(String(label).replace(/`/g, "")) + '"><input type="checkbox" data-bv2-f="' + esc(f) + '"' + on + "><span>" + esc(shortLabel(label)) + "</span></label>";
  }

  function progOptions(withAll, allLabel) {
    var list = ALL_PROGRAMS.map(function (p) { return { value: p.code, label: p.code + " — " + p.name }; });
    if (withAll) list.unshift({ value: withAll, label: allLabel || "All programs" });
    return list;
  }

  function groupOptions(withAll, includeBlank) {
    var vals = [];
    if (includeBlank) vals.push("");
    if (withAll) vals.push("ALL");
    if (state.opts) {
      if (state.opts.activeBatch) vals.push(state.opts.activeBatch);
      (state.opts.groups || []).forEach(function (g) { vals.push(String(g)); });
      Object.keys(state.opts.scopesOnStudents || {}).forEach(function (b) { vals.push(String(b)); });
    } else {
      vals.push("CSA BATCH 18");
    }
    vals = vals.filter(function (v, i, a) { return a.indexOf(v) === i; });
    return vals.map(function (g) {
      var label = g === "ALL" ? "ALL batches in V2 STUDENTS" : (g === "" ? "(all batches / no specific batch)" : String(g));
      return { value: g, label: label };
    });
  }

  function groupOptionsFor(f, withAll) {
    return optHtml(f, f === "group" ? "Group / Batch" : "Group / Batch (from V2 `PROGRAM` GROUPS mirror)", groupOptions(withAll, false), true);
  }

  var CARD_HELP = [];
  function outBox(slot) {
    return '<div id="bv2Out_' + slot + '" class="bv2-out" style="display:none"></div>';
  }


  // ========================================================================
  // PART 2 — HTML builders ng 10 sub-panels. Sinisiguro namin na bawat param at
  // description dito ay tugma 100% sa mismong engine code sa `apps_script_v2/src`!
  // Ang inputs ay ginagawa isang beses kada view switch (at ang values ay naka-save
  // lagi sa `state.form`), habang ang results ay sa mga `bv2Out_<slot>` lang!
  // ========================================================================
  state.lastPrev = {};

  function cardOpen(title, desc, tag) {
    var idx = CARD_HELP.length;
    CARD_HELP.push({ title: String(title || ""), desc: String(desc || "") });
    var helpBtn = desc ? ('<button type="button" class="bv2-help-btn" data-bv2-help-card="' + idx + '" title="Details &amp; rules" aria-label="Details">ⓘ</button>') : "";
    return '<div class="bv2-card"><div class="bv2-card-head"><h3>' + esc(title) + '</h3>' +
      '<div class="bv2-card-head-right">' + (tag ? '<span class="bv2-badge bv2-badge-muted">' + esc(tag) + "</span>" : "") + helpBtn + '</div></div><div class="bv2-card-body">';
  }
  function cardEnd(slot) { return (slot ? outBox(slot) : "") + "</div></div>"; }

  function btn(label, actKey, slot, cls, extraAttr) {
    return '<button type="button" class="' + (cls || "btn-bv2-sec") + '" data-bv2-run="' + esc(actKey) + '"' + (slot ? ' data-bv2-slot="' + esc(slot) + '"' : "") + (extraAttr || "") + ">" + esc(label) + "</button>";
  }

  function optHtmlPlain(f, label, list) {
    // `list` = array of strings OR `{value, label}` items
    var cur = state.form[f] === undefined || state.form[f] === null ? "" : String(state.form[f]);
    var norm = list.map(function (it) {
      return (it && typeof it === "object") ? { value: String(it.value), label: String(it.label) } : { value: String(it), label: String(it) };
    });
    if (!norm.some(function (x) { return x.value === cur; })) norm.push({ value: cur, label: cur + " (custom)" });
    var h = '<div class="bv2-field" title="' + esc(String(label).replace(/`/g, "")) + '"><label>' + esc(shortLabel(label)) + '</label><select class="bv2-select" data-bv2-f="' + esc(f) + '">';
    norm.forEach(function (o) {
      h += '<option value="' + esc(o.value) + '"' + (o.value === cur ? " selected" : "") + ">" + esc(o.label) + "</option>";
    });
    return h + "</select></div>";
  }

  function specProgSelect(f, label, allLabel, allValue) {
    var arr = progOptions(allValue !== undefined ? allValue : "ALL", allLabel || "ALL programs");
    if (allLabel === null) arr = progOptions(false, "");
    return optHtmlPlain(f, label, arr);
  }

  function batchSelect(f, label, optsCfg) {
    // Ang lahat ng batches ay mga string labels galing sa V2 `PROGRAM` mirror `GROUPS` col D (+ STUDENTS batches)
    var cfg = optsCfg || {};
    var vals = [];
    if (cfg.withAll !== false) vals.push({ value: "ALL", label: "ALL batches" });
    if (state.opts && state.opts.activeBatch) vals.push({ value: state.opts.activeBatch, label: state.opts.activeBatch });
    if (state.opts) {
      (state.opts.groups || []).forEach(function (g) { vals.push({ value: String(g), label: String(g) }); });
      Object.keys(state.opts.scopesOnStudents || {}).forEach(function (b) { vals.push({ value: String(b), label: String(b) + " (V2 STUDENTS)" }); });
    }
    if (!vals.length) vals.push({ value: "CSA BATCH 18", label: "CSA BATCH 18" });
    var uniq = [];
    vals.forEach(function (v) { if (!uniq.some(function (x) { return x.value === v.value; })) uniq.push(v); });
    return optHtmlPlain(f, label, uniq);
  }

  function groupOptionsDesc() {
    if (!state.opts) return "";
    return state.opts.groupsSourceNote ? ("Batch groups list: *" + state.opts.groupsSourceNote + "*") : "";
  }

  // Shared `FOR POSTER (.xlsx)` direct download block (`fpDlBatch` + slot `fpDlOut`).
  // Rendered in `Setup & Sync` (Step 1 card) OR `Poster & This Week` (`FOR POSTER` card) — one view at a time.
  function fpDlBatchSelectHtml() {
    if (state.form.fpDlBatch === undefined || state.form.fpDlBatch === null || String(state.form.fpDlBatch).trim() === "") {
      state.form.fpDlBatch = "ALL";
    }
    var opts = [{ value: "ALL", label: "ALL batches — lahat ng laman ng FOR POSTER" }];
    var seen = { ALL: true };
    function addG(g) {
      var v = String(g === undefined || g === null ? "" : g).trim();
      if (!v || seen[v]) return;
      seen[v] = true;
      opts.push({ value: v, label: v });
    }
    if (state.opts) {
      (state.opts.groups || []).forEach(addG);
      if (state.opts.activeBatch) addG(state.opts.activeBatch);
      Object.keys(state.opts.scopesOnStudents || {}).forEach(addG);
    }
    return optHtmlPlain("fpDlBatch", "Batch to download (ALL batches or one batch lang)", opts);
  }

  function forPosterDownloadBlockHtml() {
    var h = '<div style="margin-top:14px;padding-top:12px;border-top:1px solid #cbd5e1;">';
    h += '<div style="font-size:0.82rem;font-weight:700;margin-bottom:4px;">Download FOR POSTER (.xlsx) — after Upload EXAM LIST</div>';
    h += '<div class="bv2-muted" style="margin-bottom:8px;">Pagkatapos mag-<strong>Save Examinee List to V2</strong> (Step 1), automatic nang may laman ang <code>FOR POSTER</code>. Piliin ang <strong>ALL batches</strong> o <strong>isang batch lang</strong> sa dropdown, tapos i-click ang Download — <strong><code>FOR POSTER</code> lang</strong> ang laman ng malinis na <strong>.xlsx</strong> file na direktang bumababa sa Downloads folder ng PC mo. Hindi magbubukas ng Google Sheet tabs, at <strong>read-only</strong> lang.</div>';
    h += '<div class="bv2-grid">' + fpDlBatchSelectHtml() + '</div>';
    h += '<div class="bv2-actions">' +
      btn("Download FOR POSTER (.xlsx)", "downloadForPoster", "fpDlOut", "btn-bv2-main", ' title="Download only V2 FOR POSTER as a direct .xlsx file to your computer — read-only, 17 columns preserved"') +
      "</div>" + outBox("fpDlOut") + "</div>";
    return h;
  }

  // ---------------- Panel 1 · Setup & Sync ----------------
  function panel_setup() {
    var h = '';

    h += cardOpen("Upload Examinee List (Step 1 — Before Exam)",
      "Upload the **pre-exam examinee list** (`-EXAMLIST` `.xlsx` or `.csv`) here BEFORE the exam — like Phase 1 of the old flow.\n\n• **Expected headers:** `FIRST NAME` (can include middle initial like `MAXENE FLOR O.`), `LAST NAME`, `EMAIL ADDRESS`, and `GROUPS` (like `NCB BATCH 155`, `CFAS BATCH 02`, or `CAS BATCH`). Files with `Full Name` / `Name` (`Last, First M.`) or `Middle Name` / `PROGRAM` / `EXAM DATE` columns work too!\n• **Where data comes from:** For every examinee, non-blank columns in your file win; anything missing is pulled automatically from **ACTI Registration (`SOURCE`)** — `2X2` photo, `Course`, `School`, `School Address`, `Title / Eligibility`, `Consent`, and `Signature` (signature goes ONLY to `STUDENTS` col N — never into poster `REMARKS`).\n• **Which V2 tabs get written (ONLY in your `Blogger Auto V2` workbook — external sheets like `1Yzru0`, `18Rk`, `16ZF` are strictly read-only):**\n   1. **`STUDENTS`** — adds or updates examinees cleanly so Pages, QR, Results, and Result Emails all see them. Existing `PAGE ID`, `LIVE URL`, `RESULT`, `GRADE`, `CERT NO.` and QR columns on existing rows are **never overwritten**.\n   2. **`PROGRAM` mirror (`GROUPS` in col D)** — puts the batch label (`CFAS BATCH 02`, `CAS BATCH`, etc.) into `GROUPS` so every `Group / Batch` dropdown in Poster, Pages, QR, Results, and Emails lists it right away, and `Preview Poster` / `Build FOR POSTER` (`fromSource` unchecked) and `Preview FOR BLOGGER List` work with it. Existing `CERT NUMBER` and manual columns E–G on `PROGRAM` rows are never overwritten.\n   3. **`FOR POSTER`** — merged safely by `Program + Batch + Name` (keeps existing `RESULT` in col Q and manual notes).\n   4. **`SCHEDULE`** — only if you enter an **Exam Date** above (or your file has an `EXAM DATE` column). Existing `EXTENDED DATE` (col G) is never overwritten.\n• **Batch survives future `Sync SOURCE & PROGRAM`:** uploaded rows are also recorded on a small V2-only tab `EXAM LIST UPLOADS` (created automatically on first save). Whenever `Sync SOURCE & PROGRAM` runs, Blogger Auto V2 automatically re-checks `PROGRAM` (`GROUPS` col D) and re-adds your uploaded `GROUPS` rows if the master `PROGRAM` mirror replaced them (`STUDENTS` and `FOR POSTER` are never wiped by Sync anyway).\n• **Multi-tab workbooks (`-EXAMLIST` vs `PASSED`/`QUIZ` tabs):** `-EXAMLIST` tabs are auto-preferred and `PASSED`/`FAILED`/`RANK`/`QUIZ` result grids are never auto-picked as an examinee list. After clicking Preview once, you can also pick a specific tab from the **Workbook Tab** dropdown.\n• **Preview locks Save:** Preview makes **zero sheet writes**. If you change the file, tab, Program, Batch, or Exam Date after Preview, you must Preview again before Save is allowed. Max file size: 2.5 MB.");
    h += '<div style="margin-bottom:10px;">' +
      '<label for="bv2ExamFileInput" style="display:block;font-size:0.68rem;font-weight:600;text-transform:uppercase;color:var(--ink-dim);margin-bottom:5px;">Examinee List File (.xlsx or .csv)</label>' +
      '<input type="file" id="bv2ExamFileInput" class="bv2-input" accept=".xlsx,.csv">' +
      (state.examFile
        ? '<div id="bv2ExamFileBadge" style="margin-top:6px;">' + examFileBadgeText() + '</div>'
        : '<div id="bv2ExamFileBadge" style="display:none;margin-top:6px;"></div>') +
      "</div>";
    h += '<div class="bv2-grid">' +
      optHtml("examUpProgram", "Fallback Program Code (only for rows with no GROUPS / PROGRAM in file)", [{ value: "", label: "Auto (from GROUPS or PROGRAM column in the file)" }].concat(progOptions(false)), false) +
      inp("examUpBatch", "Batch / GROUPS Fill or Override (optional)", "e.g. NCB BATCH 155 or CFAS BATCH 02 (optional — file GROUPS wins unless typed)") +
      inp("examUpDate", "Exam Date (optional — writes to V2 SCHEDULE)", "YYYY-MM-DD (optional)", "text") +
      optHtml("examUpSheet", "Workbook Tab (optional)", [{ value: "", label: "Auto — pick -EXAMLIST / examinee name tab (never PASSED or QUIZ grids)" }].concat((state.examSheets || []).map(function (sn) { return { value: String(sn), label: String(sn) }; })), true) +
      "</div>";
    h += '<div class="bv2-actions">' +
      btn("Preview Examinee List", "previewExamList", "exPrev", "btn-bv2-main") +
      btn("Save Examinee List to V2", "applyExamList", "exApply", "btn-bv2-main") +
      btn("Reapply Uploaded GROUPS", "reapplyExamList", "exReapply", "btn-bv2-sec", ' title="Re-add uploaded batches into V2 PROGRAM col D GROUPS if Sync SOURCE overwrote them"') +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="STUDENTS" title="View V2 STUDENTS below">STUDENTS ↓</button>' +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="PROGRAM" title="View V2 PROGRAM (GROUPS) below">PROGRAM ↓</button>' +
      "</div>" + outBox("exPrev") + outBox("exApply") + forPosterDownloadBlockHtml() + outBox("exReapply") + "</div></div>";

    h += cardOpen("Health & Setup",
      "**Run Health Check** calls the Apps Script `health` action — a read-only check (`openById` / `getDisplayValues`, Blogger `GET` only, Drive folder info, and `MailApp` daily quota). It **does not upload anything, update any page, or send any email**. It checks access to the V2 workbook, the three external sources (`SOURCE` in `1Yzru0`, master `PROGRAM` in `18Rk`, and `16ZF`), the Blogger blog, and the QR Drive folder (it only appends 1 line to the V2 `RUN LOG` tab, like other actions).\n\n• The top status bar refreshes automatically afterwards. If reference lists are missing or incomplete, click **Load 136 SCHOOLS & 127 COURSES** — this refreshes the V2 `SCHOOLS` and `COURSES` tabs from built-in verified reference lists (it does **not** change `maps`).");
    h += '<div class="bv2-actions">' +
      btn("Run Health Check", "health", "sHealth", "btn-bv2-main") +
      btn("Setup Tabs", "setupTabs", "sTabs", "btn-bv2-sec", ' title="Creates missing tabs and blank headers only (non-destructive)"') +
      btn("Load SCHOOLS & COURSES", "loadRefs", "sRefs", "btn-bv2-main", ' title="Loads 136 SCHOOLS and 127 COURSES reference lists into V2"') +
      "</div>" +
      outBox("sHealth") + outBox("sTabs") + outBox("sRefs") + "</div></div>";

    h += cardOpen("Sync SOURCE & PROGRAM",
      "Run this before starting on a new batch!\n\n• **External source spreadsheets are never written to — they stay strictly read-only:**\n   - **V2 `SOURCE` tab (30 columns)** is mirrored from the **Intake `SOURCE` tab (`1Yzru0...` — ACTI Registration)**. If column O (`2X2` photo) or column Y (`SIGNATURE`) holds rich-text links, the engine reads their target URLs so links are not lost. It automatically skips legend rows (like row 2) or rows without a valid email.\n   - **V2 `PROGRAM` tab (7 columns, with `GROUPS` in column D)** is mirrored from **Master sheet `18Rk...` tab `PROGRAM` (column D `GROUPS`)** — `1Yzru0` does not have a `PROGRAM` tab. Group dropdowns read batch labels (such as `CSA BATCH 18`) from V2 `PROGRAM` column D.\n• **`Sync` never modifies the V2 `SCHEDULE` tab.** If `SCHEDULE` is still empty, type the real exam dates in V2 `SCHEDULE` (`PROGRAM CODE` like `CSA`, `BATCH` like `CSA BATCH 18`, and `EXAM DATE` / `EXTENDED DATE`) — Poster & This Week uses those dates!");
    h += '<div class="bv2-actions">' +
      btn("Sync SOURCE & PROGRAM", "syncSource", "sSync", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="SCHEDULE" title="View V2 SCHEDULE tab below">SCHEDULE ↓</button>' +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="BLOG DATES" title="View V2 BLOG DATES tab below">BLOG DATES ↓</button>' +
      "</div>" + outBox("sSync") + "</div></div>";

    h += cardOpen("Maps Suggestions",
      "This is the lowercase **`maps`** tab in your V2 workbook, with 6 columns: `KIND` (`SCHOOL` or `COURSE`), `RAW VALUE`, `SUGGESTED OFFICIAL`, `SCORE`, `STATUS` (`REVIEW` or `APPROVED`), and `APPROVED VALUE`.\n\n• Clicking **Refresh Maps Suggestions** lets the engine collect raw school/course names from the working source that do not yet match the 136 `SCHOOLS` / 127 `COURSES`, then fills in `SUGGESTED OFFICIAL` and `SCORE` (school/course names only — no student emails or personal info).\n• **Your existing `APPROVED` rows are kept!** To use a mapping on Posters/Students, edit the row in the V2 `maps` tab in Google Sheets (use the link below) and set **`STATUS` = `APPROVED`** with the right `APPROVED VALUE`.");
    h += '<div class="bv2-actions">' +
      btn("Refresh Maps", "refreshMaps", "sMaps", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="maps" title="Open V2 maps tab in the table below">maps ↓</button>' +
      "</div>" + outBox("sMaps") + "</div></div>";

    return h;
  }

  // ---------------- Panel 2 · Phase 1 Poster ----------------
  function panel_poster() {
    var h = '';

    h += cardOpen("FOR POSTER",
      "Two build modes are available (controlled by the `fromSource` checkbox below):\n\n1. **From the V2 `PROGRAM` `GROUPS` mirror (`fromSource` unchecked — recommended for batch-by-batch work):** looks at students in V2 `PROGRAM` (`GROUPS` column D from master `PROGRAM`) who belong to the selected Group (`" + esc(state.form.posterGroup || (state.opts && state.opts.activeBatch) || "CSA BATCH 18") + "` or `ALL` for all groups) and pulls their registration details from `SOURCE` (`2X2` photo, consent, eligibility, course, school). Each row's program code is taken from the group label (e.g., `CSA` from `CSA BATCH 18`).\n2. **Direct from `SOURCE` by Program code (`fromSource` checked):** pulls **one specific program code** chosen in the Program dropdown below (for example `CSA` — not `ALL` here) from `SOURCE` records (V2 `SOURCE` mirror if available, otherwise the live read-only intake `SOURCE`), with the batch label matched from V2 `PROGRAM`.\n\n**Safety rules:** Exam date comes from V2 `SCHEDULE` (`EXTENDED DATE` if set, otherwise `EXAM DATE`) for `EXAM DATE` (col O) and `WEEK` (col P), with `RESULT` in col Q, `BATCH` in col N, and `PROGRAM` in col M. `REMARKS` (col L) contains only clean flags such as `MISSING: 2X2, CONSENT` or consent notes — **never any signature URL or signature text**. A school not in the 136 list is a warning count only (`schoolNotIn136`), not a blocker.");
    h += '<div class="bv2-grid">' +
      batchSelect("posterGroup", "Batch / Group label (`group` — used in GROUPS mode; ignored when `fromSource` is checked)", { withAll: true }) +
      specProgSelect("posterProgram", "Program code (`program` — used when Build from SOURCE is checked)", null) +
      "</div>";
    h += '<label class="bv2-check" title="Checked: pull one Program code from SOURCE. Unchecked: use V2 PROGRAM GROUPS batch list."><input type="checkbox" data-bv2-f="posterFromSource"' + (state.form.posterFromSource === true ? " checked" : "") + '><span>From SOURCE</span></label>';
    h += '<div class="bv2-actions">' +
      btn("Preview Poster", "previewPoster", "pPrev", "btn-bv2-main") +
      btn("Build FOR POSTER", "buildPoster", "pBuild", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="FOR POSTER" title="View FOR POSTER in table below">FOR POSTER ↓</button>' +
      "</div>";
    h += outBox("pPrev") + outBox("pBuild") + forPosterDownloadBlockHtml() + "</div></div>";

    h += cardOpen("THIS WEEK",
      "Writes to the V2 **`FOR POSTER (THIS WEEK)`** tab (16 columns A–P — no `RESULT` column for that Canva template). It selects students whose `SCHEDULE` exam date (`EXTENDED DATE` if set, otherwise `EXAM DATE`) falls in the window from your start date through `days` days after it.\n\n**Reminder:** This overwrites data rows **A2:P only** on V2 `FOR POSTER (THIS WEEK)` (headers A1:P1 stay in place). Because it relies on `SCHEDULE` dates, if V2 `SCHEDULE` has no exam dates yet you will get **0** rows here — add exam dates in V2 `SCHEDULE` first (use the View button below or the Tab Viewer at the bottom)!");
    h += '<div class="bv2-grid">' +
      inp("twDays", "Window size in days (`days` — default 10)", "10", "number") +
      inp("twFromDate", "Start date (`fromDate` — `YYYY-MM-DD` or leave blank for today Manila date)", "", "text") +
      "</div>";
    h += '<div class="bv2-actions">' +
      btn("Build THIS WEEK", "buildThisWeek", "pTw", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="FOR POSTER (THIS WEEK)" title="View FOR POSTER (THIS WEEK) in table below">THIS WEEK ↓</button>' +
      "</div>" + outBox("pTw") + "</div></div>";

    return h;
  }

  // ---------------- Panel 3 · Phase 2A Students & Pages ----------------
  function panel_phase2() {
    var h = '';

    h += cardOpen("Students & FOR BLOGGER",
      "Writes candidate rows into **V2 `STUDENTS`** and **V2 `FOR BLOGGER`** (`TITLE NAME`, `FULL NAME`, `PAGE STATUS`, `PAGE ID`, `LIVE URL`, `EMAIL`, etc.) — **no external sheet is written to!**\n\n• **`fromSource` unchecked (default):** uses V2 `PROGRAM` `GROUPS` rows for the selected Group (batch labels from V2 `PROGRAM` mirror). With `group = ALL`, all batches are included.\n• **`fromSource` checked:** pulls from `SOURCE` rows for the specific Program code selected (for example `CSA`).\n• **Your existing data is protected:** when merging into `STUDENTS`, the engine keeps each existing row's saved `PAGE ID`, `LIVE URL`, `QR`, `RESULT`, `GRADE`, `CERT NO.`, and `SIGNATURE`. Older `STUDENTS` rows outside the new batch are not deleted.");
    h += '<div class="bv2-grid">' +
      batchSelect("stGroup", "Group / Batch (`group` — defaults to your ACTIVE_BATCH; ALL = all groups in the mirror)", { withAll: true }) +
      specProgSelect("stProgram", "Program code (`program` — used as filter when `fromSource` is checked)", null) +
      "</div>";
    h += '<label class="bv2-check" title="Pull directly from SOURCE for the selected program code instead of V2 PROGRAM GROUPS"><input type="checkbox" data-bv2-f="stFromSource"' + (state.form.stFromSource === true ? " checked" : "") + '><span>From SOURCE</span></label>';
    h += '<div class="bv2-actions">' +
      btn("Preview List", "previewForBloggerList", "stPrev", "btn-bv2-main") +
      btn("Build STUDENTS", "applyForBloggerList", "stApply", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="STUDENTS" title="View V2 STUDENTS below">STUDENTS ↓</button>' +
      "</div>" + outBox("stPrev") + outBox("stApply") + "</div></div>";

    h += cardOpen("Sync Pages",
      "Links existing pages on your blog into **V2 `STUDENTS`** and **V2 `FOR BLOGGER`**.\n\n• **How it works:** reads hints from V2 `FOR BLOGGER` and looks up pages on Blogger via `GET` (`pages.list` / `getPage` — **never creates or edits any page in this step**), finds each student's matching `PAGE ID` (with an anti-ambiguity check — students with 2 or more matching pages are not guessed), and writes `PAGE ID`, `PAGE STATUS` (`Published` / `Draft`), and `LIVE URL` into V2 `STUDENTS` plus `PAGE ID` in V2 `FOR BLOGGER`.\n• Runs in **cursor chunks** — the UI auto-continues until `done: true` (use the **Stop after this chunk** button on the progress bar at the top to pause cleanly after the current chunk).");
    h += '<div class="bv2-grid">' +
      batchSelect("syncGroup", "Group / Batch scope (`group` — default ALL to sync pages across STUDENTS)", { withAll: true }) +
      specProgSelect("syncProgram", "Program filter (`program` — optional; ALL = all programs)", "ALL programs (no program filter)", "ALL") +
      "</div>";
    h += '<div class="bv2-actions">' +
      btn("Sync Pages", "syncPages", "stSync", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="FOR BLOGGER" title="View V2 FOR BLOGGER (PAGE IDs) below">FOR BLOGGER ↓</button>' +
      "</div>" + outBox("stSync") + "</div></div>";

    h += cardOpen("Create Pages",
      "Creates new Blogger pages for `STUDENTS` in the selected `group` and optional `program` who **do not have a page yet**.\n\n• **Anti-duplicate guarantee:** Before creating anything, the engine builds a cached index of the entire blog from Blogger `pages.list` (both `LIVE` and `DRAFT` pages, saved in Script Properties in chunks). Any student who already has a matching page goes into `alreadyHavePageSkip` (and gets linked back to V2 `STUDENTS` if `PAGE ID` was missing there) — **no duplicate page is made**.\n• **DRAFT mode (`isDraft: true` — default):** saves pages as Drafts on Blogger; not visible on the public blog yet. **`LIVE` mode (`isDraft: false`):** publishes immediately on the public blog, and skips rows tagged `FOR UPDATE`.\n• **Logo on NEW pages:** uses `NEW_PAGE_LOGO_URL` from V2 `SETTINGS` (default **`https://i.imgur.com/5L3LOXc.png`**). The `LOGO_URL` never-change rule belongs to Phase 4 Blogger Updates.\n• **Consent & DONT POST holds:** Students with missing consent (`YES`) or missing source details show up as `HELD` in the Preview with their reasons, unless you check `allowConsentOverride` below — **but `DONT POST` is ALWAYS HELD even if you tick it**.\n• New `PAGE ID`s are written only to V2 `STUDENTS` and V2 `FOR BLOGGER` — **`16ZF` column G and all other external sheets are never written to!**");
    h += '<div class="bv2-grid">' +
      batchSelect("createGroup", "Target Group / Batch (`group` in V2 STUDENTS — ALL or a specific batch label)", { withAll: true }) +
      specProgSelect("createProgram", "Program filter (`program` — ALL for all programs in that group)", "ALL programs (no program filter)", "ALL") +
      "</div>";
    h += '<div class="bv2-radio-box">' +
      '<label class="bv2-radio' + (state.form.createMode !== "LIVE" ? " active" : "") + '" title="Save as private Draft on Blogger (default)"><input type="radio" name="bv2_createMode" value="DRAFT" data-bv2-f="createMode"' + (state.form.createMode !== "LIVE" ? " checked" : "") + '><span><strong>DRAFT</strong></span></label>' +
      '<label class="bv2-radio bv2-radio-live' + (state.form.createMode === "LIVE" ? " active" : "") + '" title="Publish publicly right away on Blogger"><input type="radio" name="bv2_createMode" value="LIVE" data-bv2-f="createMode"' + (state.form.createMode === "LIVE" ? " checked" : "") + '><span><strong>LIVE</strong></span></label>' +
      "</div>";
    h += chk("allowConsentOverride", "Allow missing consent (DONT POST always held)");
    h += '<div class="bv2-actions">' +
      btn("Preview Create", "previewCreatePages", "crPrev", "btn-bv2-main") +
      btn("Create Pages", "createPages", "crApply", "btn-bv2-main") +
      "</div>";
    h += '<div id="bv2CreateModeHint" style="display:none;margin:6px 0;"></div>';
    h += outBox("crPrev") + outBox("crApply") + "</div></div>";

    return h;
  }

  // ---------------- Panel 4 · Phase 3 QR ----------------
  function panel_qr() {
    var h = '';

    h += cardOpen("QR Codes",
      "V2 QR images are **600×600 pixel PNGs** (`QR_SIZE` in V2 `SETTINGS`, default **600**) generated inside the Apps Script engine using its built-in QR library — no third-party QR web service is needed.\n\n• **Who is included:** every student in V2 `STUDENTS` inside the selected `group` who **already has a `PAGE ID`** and whose `PAGE STATUS` is not `TRASHED` (**all students with pages, not just passers**). Students without a `PAGE ID` are counted and skipped.\n• **Where files are saved:** in **Drive folder `135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5`** (`QR UPLOADING`), or in **per-batch subfolders** inside it if `QR_SUBFOLDER_BY_BATCH` is `YES` in V2 `SETTINGS` (default `YES`). Each PNG encodes **that student's real Blogger page URL** (read via `getPage` from Blogger).\n• **Where results are recorded:** QR link and `QR FILE ID` / status are written to **V2 `STUDENTS` only** — never to `16ZF` or any external sheet.\n• **Reuses existing QRs:** students who already have a saved `qrFileId` (status `SAVED`) keep or update their existing file in place instead of piling up duplicate files in your folder.");
    h += '<div class="bv2-grid">' + batchSelect("qrGroup", "Group / Batch (`group` in STUDENTS — ALL for all batches with a PAGE ID)", { withAll: true }) + "</div>";
    h += '<div class="bv2-actions">' +
      btn("Preview QR", "previewQr", "qrPrev", "btn-bv2-main") +
      btn("Create QRs", "createQr", "qrRun", "btn-bv2-main") +
      '<a class="bv2-a-link" id="bv2QrFolderOpenLink" href="' + esc(DEFAULT_QR_URL) + '" target="_blank" rel="noopener noreferrer" title="Open Drive QR UPLOADING folder">QR Folder ↗</a>' +
      "</div>" + outBox("qrPrev") + outBox("qrRun") + "</div></div>";

    return h;
  }

  // ---------------- Helpers dagdag para sa Part 2B ----------------
  function ta(f, label, placeholder) {
    var v = state.form[f] === undefined || state.form[f] === null ? "" : String(state.form[f]);
    return '<div class="bv2-field bv2-ta-field" title="' + esc(String(label).replace(/`/g, "")) + '"><label>' + esc(shortLabel(label)) + '</label><textarea class="bv2-textarea" data-bv2-f="' + esc(f) + '" rows="2" placeholder="' + esc(placeholder || "") + '">' + esc(v) + "</textarea></div>";
  }

  // ---------------- Panel 5 · Phase 4 Results Import ----------------
  function panel_results() {
    var h = '<div style="margin-bottom:14px;"><p style="margin:0 0 8px 0;line-height:1.45;">Upload on this tab is for <strong>post-exam grades / PASSED–FAILED / CERT NO.</strong> only. The pre-exam examinee list belongs in <strong>Setup Step 1</strong>.</p>' +
      '<div class="bv2-actions" style="margin-bottom:0;"><button type="button" class="btn-bv2-sec" data-bv2-special="goExamUpload">Go to Setup Step 1 — Upload Examinee List →</button></div></div>';

    var modeRadios = '<div class="bv2-radio-box">' +
      '<label class="bv2-radio' + (state.form.resMode !== "all" ? " active" : "") + '" title="Safe default: students missing from the file are NOT marked FAILED"><input type="radio" name="bv2_resMode" value="passers" data-bv2-f="resMode"' + (state.form.resMode !== "all" ? " checked" : "") + '><span>Passers only</span></label>' +
      '<label class="bv2-radio' + (state.form.resMode === "all" ? " active" : "") + '" title="Full batch: students in scope missing from the file are marked FAILED (requires typing ALL)"><input type="radio" name="bv2_resMode" value="all"' + (state.form.resMode === "all" ? " checked" : "") + ' data-bv2-f="resMode"><span>All (mark missing FAILED)</span></label>' +
      "</div>";

    h += cardOpen("Results Import",
      "Choose your source below (link or file):\n\n• **Link mode:** paste a Google Sheet URL (`https://docs.google.com/spreadsheets/d/...`), a Spreadsheet ID, or a Drive link to an `.xlsx` / `.csv` file. The Apps Script reads it **read-only** (old `.xls` files must be saved as `.xlsx` or `.csv` first).\n• **PC file upload mode (`.xlsx` or `.csv`):** pick a file on your computer (max **2.5 MB** raw size so base64 stays under the Vercel payload cap). The Apps Script decodes and parses it in memory — it does **not** drop stray `.xlsx` copies into your Drive.\n• **RANK / QUIZ tabs are never used to mark anyone FAILED:** `RANK`, `RANKING`, `QUIZ`, and quiz-only tabs are excluded as failure sources.\n• **Plain-text `CERT NO.`:** `CERT NO.` is written to V2 `STUDENTS` col AA as plain text (`@`) so codes like `26SA18D0310` never turn into scientific notation.\n• **Preview first:** the preview table shows `passersFromFile`, `failuresFromFile`, `missingFromFileUnchangedOrMarked`, `certsWrittenOrFound`, `withNameDifference`, `unmatchedRows`, and `ambiguousRows` (ambiguous names are never matched automatically).");
    h += '<div class="bv2-radio-box">' +
      '<label class="bv2-radio' + (state.form.resMethod !== "file" ? " active" : "") + '"><input type="radio" name="bv2_resMethod" value="link" data-bv2-f="resMethod"' + (state.form.resMethod !== "file" ? " checked" : "") + '><span>Sheet link</span></label>' +
      '<label class="bv2-radio' + (state.form.resMethod === "file" ? " active" : "") + '"><input type="radio" name="bv2_resMethod" value="file" data-bv2-f="resMethod"' + (state.form.resMethod === "file" ? " checked" : "") + '><span>Upload file</span></label>' +
      "</div>";
    h += '<div id="bv2ResLinkRow" style="' + (state.form.resMethod === "file" ? "display:none;" : "") + '">' +
      inp("resLink", "Google Sheet link or Spreadsheet ID (`link`)", "https://docs.google.com/spreadsheets/d/.../edit", "text") +
      "</div>";
    h += '<div id="bv2ResFileRow" style="margin-bottom:10px;' + (state.form.resMethod === "file" ? "" : "display:none;") + '">' +
      '<label style="display:block;font-size:0.66rem;font-weight:600;text-transform:uppercase;color:var(--ink-dim);margin-bottom:5px;" title="Max 2.5 MB — read in memory only, never saved to Drive">File (.xlsx / .csv)</label>' +
      '<input type="file" id="bv2ResFileInput" class="bv2-input" accept=".xlsx,.csv" style="padding:7px;">' +
      '<div id="bv2ResFileNote" style="margin-top:6px;display:none;"></div></div>';
    h += '<div class="bv2-grid">' +
      specProgSelect("resProgram", "Program scope (`program` — ALL = all programs)", "ALL programs (no program filter)", "ALL") +
      batchSelect("resBatch", "Batch scope (`batch` parameter — ALL = all batches)", { withAll: true }) +
      inp("resPassing", "Passing grade (`passing` — default 75)", "75", "number") +
      "</div>";
    h += modeRadios;
    h += chk("resAddMissing", "**Add missing passers (`addMissing`):** add passers found in the result file who are not yet in V2 `STUDENTS` as new rows (existing rows of other students are not overwritten).");
    h += '<div class="bv2-actions">' +
      btn("Preview Results", "previewResults", "rsPrev", "btn-bv2-main") +
      btn("Import Results", "importResults", "rsImport", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="RESULT LINKS" title="View V2 RESULT LINKS below">RESULT LINKS ↓</button>' +
      "</div>" + outBox("rsPrev") + outBox("rsImport") + "</div></div>";

    h += cardOpen("V2 RESULTS Tab",
      "Prefer pasting the results table directly into your own V2 workbook on tab **`RESULTS`** (12 columns in header row 1)? Preview and import it from there into V2 `STUDENTS`. The `RESULTS` tab itself is read-only — only grade, result, cert no., and name-difference fields on V2 `STUDENTS` are updated. Always runs in `passers` mode here.");
    h += '<div class="bv2-grid">' +
      specProgSelect("resTabProgram", "Program scope (`program`)", "ALL programs", "ALL") +
      batchSelect("resTabBatch", "Batch scope (`batch`)", { withAll: true }) +
      inp("resTabPassing", "Passing grade (`passing` — default 75)", "75", "number") +
      "</div>";
    h += chk("resTabAddMissing", "Add missing passers");
    h += '<div class="bv2-actions">' +
      btn("Preview Tab", "previewResultsTab", "rtPrev", "btn-bv2-main") +
      btn("Import from Tab", "importResultsTab", "rtImport", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="RESULTS" title="View V2 RESULTS tab below">RESULTS ↓</button>' +
      "</div>" + outBox("rtPrev") + outBox("rtImport") + "</div></div>";

    return h;
  }

  function resFileNoteText() {
    if (state.resFile) {
      var kb = Math.round(state.resFile.b64.length * 0.75 / 1024);
      return '<span class="bv2-badge bv2-badge-ok">' + esc(state.resFile.name) + " (~" + kb + " KB)</span>";
    }
    return "";
  }

  function setMiniNote(id, html) {
    var el = byId(id);
    if (!el) return;
    el.innerHTML = html || "";
    el.style.display = (html && el.innerHTML) ? "block" : "none";
  }

  // ---------------- Panel 6 · Phase 4 Result Emails ----------------
  function panel_emails() {
    var h = '';

    h += cardOpen("Result Emails",
      "This is the safest flow in the system (`apps_script_v2/src/09_email.js`):\n\n1. **`PASSED` priority, `FAILED` HELD by default:** ready `PASSED` students in your Preview scope are included in the lock (`baseReadyRows`). All **`FAILED` students are HELD** — you must **tick each student's specific checkbox yourself** in the list below the Preview before any FAILED email can go out (`selectedFailedRows`, re-verified by the engine against `lock.heldRows`!).\n2. **Missing program details = BLOCKED:** if `EMAIL PROGRAMS` in V2 is missing fields like `EXAM NAME`, `DESIGNATION`, `FORMS LINK`, membership email, or application subject (check the status chips below — for example `CFAS` and `QB&XA` if not yet set up!), students in that program are **`BLOCKED`** and are **never sent**, even if you try to confirm. Fill V2 `EMAIL PROGRAMS` and `EMAIL INSTITUTES`, then run Preview again.\n3. **`SEND N` typed confirmation + crash-safe queue:** clicking Send first runs a zero-send probe so the server tells you the exact `N` to type (`SEND <count>`). While sending, each student's status is marked `SENDING` in V2 `STUDENTS` before `MailApp.sendEmail` (crash-safe dedupe) and logged to V2 `EMAIL LOG`. Once a send finishes, **`BV2_MAIL_LOCK` is deleted (single-use)** — you must click **Preview** again before sending another batch!\n4. **Sender:** `MailApp` from the Google account that deployed the Apps Script Web App (`replyTo` from `EMAIL_REPLY_TO`, default `examresults@acti.ph`) — **no Gmail inbox read scope needed**.");
    h += '<div class="bv2-grid">' +
      specProgSelect("mailProgram", "Program (`program` — choose one code or ALL programs)", "ALL programs (all programs with results)", "ALL") +
      batchSelect("mailBatch", "Batch (`batch` — ALL for all batches of the program, or a specific batch)", { withAll: true }) +
      "</div>";
    h += '<div class="bv2-pchips" id="bv2MailChips" title="Email setup per program — click a chip to select that program" style="' + (mailChipsHtml() ? "" : "display:none;") + '">' + mailChipsHtml() + "</div>";
    h += '<div class="bv2-actions">' +
      btn("Preview Emails", "previewEmails", "emPrev", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-main" id="bv2SendMailBtn" data-bv2-special="sendEmails" title="Send emails from last Preview (FAILED held unless ticked)" disabled>Send Emails</button>' +
      '<button type="button" class="btn-bv2-sec" data-bv2-special="openEmailTpl">Edit / Save Email Templates</button>' +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="EMAIL PROGRAMS" title="View EMAIL PROGRAMS below">PROGRAMS ↓</button>' +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="EMAIL INSTITUTES" title="View EMAIL INSTITUTES below">INSTITUTES ↓</button>' +
      "</div>";
    h += '<div id="bv2MailSendHint" style="display:none;margin:4px 0;"></div>';
    h += outBox("emPrev") + outBox("emSend") + "</div></div>";

    h += '<div id="bv2EmailTplArea">' + emailTplAreaHtml() + "</div>";
    return h;
  }

  // ---------------- Email Setup Editor (writes ONLY to V2 `EMAIL TEMPLATE`, `EMAIL PROGRAMS`, `EMAIL INSTITUTES`) ----------------
  function emailTplAreaHtml() {
    if (!state.emailTpl.open) return outBox("emTpl") + outBox("emProg") + outBox("emInst");
    var t = state.emailTpl.tab || "templates";
    var subBtn = function (key, label) {
      return '<button type="button" class="bv2-tab' + (t === key ? " active" : "") + '" data-email-tpl-tab="' + key + '">' + esc(label) + "</button>";
    };
    var body = "";
    if (t === "templates") {
      body += '<div style="font-size:0.8rem;font-weight:600;margin-bottom:5px;">18 valid placeholders — click a chip to insert it</div>' +
        '<div class="bv2-pchips" style="margin-bottom:12px;">' + emailTplChipsHtml() + "</div>" +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:12px;">' +
          '<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;">' +
            '<div style="font-weight:700;font-size:0.84rem;margin-bottom:8px;color:var(--teal-dark);">PASSED Template</div>' +
            emailTextInputHtml("etPasSubj", "PASSED Subject", "Subject line — e.g. Result Update: Congratulations [Name]", "text") +
            emailTextAreaHtml("etPasBody", "PASSED Body", "Body of PASSED email — use chips above like [Name], [Program], [Grade]...") +
          "</div>" +
          '<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;">' +
            '<div style="font-weight:700;font-size:0.84rem;margin-bottom:8px;color:#b91c1c;">FAILED Template</div>' +
            emailTextInputHtml("etFailSubj", "FAILED Subject", "Subject line for FAILED emails", "text") +
            emailTextAreaHtml("etFailBody", "FAILED Body", "Body of FAILED email — write peso fees directly like P350 (no [Fee Amount] token)") +
          "</div>" +
        "</div>" +
        '<div class="bv2-actions" style="margin-top:12px;">' +
          '<button type="button" class="btn-bv2-main" data-bv2-special="saveEmailTpl">Save Email Templates</button>' +
          '<button type="button" class="btn-bv2-sec" data-bv2-special="reloadEmailTpl">Reload from V2</button>' +
        "</div>" + outBox("emTpl");
    } else if (t === "programs") {
      var rMap = {};
      (state.emailTpl.readiness || []).forEach(function (r) { if (r && r.program) rMap[String(r.program).toUpperCase()] = r; });
      var focusBadges = ["CFAS", "QB&XA"].map(function (code) {
        var r = rMap[code];
        if (!r) return '<span class="bv2-badge bv2-badge-muted">' + code + " — not loaded yet</span>";
        var ok = !!r.readyForEmails;
        var tip = ok ? "Ready for emails — no missing template/program/institute details" : ("Missing / unresolved: " + ((r.missingTokens || r.missingFields || []).join(", ") || "program details"));
        return '<span class="bv2-badge ' + (ok ? "bv2-badge-ok" : "bv2-badge-bad") + '" title="' + esc(tip) + '">' + esc(code) + (ok ? " ✓ Ready" : " ✖ Missing details") + "</span>";
      }).join("");
      var otherBadges = Object.keys(rMap).filter(function (c) { return c !== "CFAS" && c !== "QB&XA"; }).map(function (c) {
        var r = rMap[c], ok = !!r.readyForEmails;
        return '<span class="bv2-badge ' + (ok ? "bv2-badge-ok" : "bv2-badge-muted") + '">' + esc(c) + (ok ? " ✓" : " (" + Number(r.missingCount || 0) + ")") + "</span>";
      }).join(" ");
      var pCodes = emailProgramCodeOptions();
      var curP = String(state.form.etProgPick || pCodes[0] || "CFAS");
      body += '<div style="margin-bottom:10px;"><div style="font-size:0.78rem;font-weight:600;margin-bottom:6px;">Program email readiness badges (blank fields stay blank — fill in your real details):</div><div class="bv2-pchips">' + focusBadges + "</div>" +
        (otherBadges ? '<div class="bv2-pchips" style="margin-top:6px;">' + otherBadges + "</div>" : "") + "</div>" +
        '<div class="bv2-field" style="max-width:340px;margin-bottom:10px;"><label>Program to Edit (`EMAIL PROGRAMS`)</label><select class="bv2-select" data-bv2-f="etProgPick" id="bv2EtProgPick">';
      pCodes.forEach(function (c) { body += '<option value="' + esc(c) + '"' + (c === curP ? " selected" : "") + ">" + esc(c) + "</option>"; });
      body += "</select></div><div class=\"bv2-grid\">";
      EP_UI_FIELDS.forEach(function (f) {
        body += emailProgFieldHtml(f, state.form[f], curP);
      });
      body += "</div>" +
        '<div class="bv2-actions">' +
          '<button type="button" class="btn-bv2-main" data-bv2-special="saveEmailProgram">Save Program Details</button>' +
          '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="EMAIL PROGRAMS">EMAIL PROGRAMS ↓</button>' +
        "</div>" + outBox("emProg");
    } else {
      var iCodes = [], instSeen = {};
      (state.emailTpl.institutes || []).forEach(function (row) {
        var code = String((row && row.institute) || "").trim().toUpperCase();
        if (code && !instSeen[code]) { instSeen[code] = 1; iCodes.push(code); }
      });
      var curI = String(state.form.etInstPick || (iCodes[0] || "__new__"));
      var iOpts = iCodes.map(function (c) { return '<option value="' + esc(c) + '"' + (c === curI ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") +
        '<option value="__new__"' + (curI === "__new__" ? " selected" : "") + ">Add new</option>";
      body += '<div class="bv2-field" style="max-width:340px;margin-bottom:10px;"><label>Institute (`EMAIL INSTITUTES`)</label><select class="bv2-select" data-bv2-f="etInstPick" id="bv2EtInstPick">' + iOpts + "</select></div>" +
        '<div class="bv2-grid">';
      EI_UI_FIELDS.forEach(function (f) { body += emailInstFieldHtml(f, state.form[f]); });
      body += "</div>" +
        '<div class="bv2-actions">' +
          '<button type="button" class="btn-bv2-main" data-bv2-special="saveEmailInstitute">Save Institute Details</button>' +
          '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="EMAIL INSTITUTES">EMAIL INSTITUTES ↓</button>' +
        "</div>" + outBox("emInst");
    }

    var statusHtml = "";
    if (state.emailTpl.loading) statusHtml = '<div class="bv2-banner bv2-banner-info" style="margin-bottom:10px;">Loading current templates, programs, and institutes directly from V2 (`EMAIL TEMPLATE`, `EMAIL PROGRAMS`, `EMAIL INSTITUTES`)...</div>';
    else if (state.emailTpl.loadError) statusHtml = '<div class="bv2-banner bv2-banner-danger" style="margin-bottom:10px;">' + mdLite(state.emailTpl.loadError) + "</div>";

    return '<div class="bv2-card" id="bv2EmailTplBox">' +
      '<div class="bv2-card-head"><h3>Email Setup Editor (Saves Directly to V2 Sheets)</h3>' +
        '<div class="bv2-card-head-right"><button type="button" class="btn-bv2-sec" data-bv2-special="closeEmailTpl" style="padding:4px 10px;font-size:0.75rem;">Close ✕</button></div></div>' +
      '<div class="bv2-card-body">' +
        statusHtml +
        '<div class="bv2-tabs" style="margin-bottom:12px;">' +
          subBtn("templates", "Templates (PASSED & FAILED)") + subBtn("programs", "Programs (EMAIL PROGRAMS)") + subBtn("institutes", "Institutes (EMAIL INSTITUTES)") +
        "</div>" +
        body +
      "</div></div>";
  }

  function emailTplChipsHtml() {
    var list = (state.emailTpl.placeholders && state.emailTpl.placeholders.length) ? state.emailTpl.placeholders : FALLBACK_PLACEHOLDERS;
    return list.map(function (p) {
      var tok = p.token || ("[" + p.name + "]");
      return '<button type="button" class="btn-bv2-sec" data-bv2-email-chip="' + esc(tok) + '" title="Insert ' + esc(tok) + '" style="padding:4px 10px;font-size:0.74rem;">' + esc(tok) + "</button>";
    }).join("");
  }

  function emailTextInputHtml(f, label, ph, type) {
    var v = state.form[f] === undefined || state.form[f] === null ? "" : String(state.form[f]);
    return '<div class="bv2-field" style="margin-bottom:8px;"><label>' + esc(label) + '</label><input class="bv2-input" type="' + esc(type || "text") + '" data-bv2-f="' + esc(f) + '" value="' + esc(v) + '" placeholder="' + esc(ph || "") + '"></div>';
  }
  function emailTextAreaHtml(f, label, ph) {
    var v = state.form[f] === undefined || state.form[f] === null ? "" : String(state.form[f]);
    return '<div class="bv2-field bv2-ta-field" style="margin-bottom:0;"><label>' + esc(label) + '</label><textarea class="bv2-textarea" data-bv2-f="' + esc(f) + '" rows="12" style="min-height:260px;" placeholder="' + esc(ph || "") + '">' + esc(v) + "</textarea></div>";
  }

  function emailProgramCodeOptions() {
    var seen = {}, codes = [];
    ALL_PROGRAMS.forEach(function (p) { if (!seen[p.code]) { seen[p.code] = 1; codes.push(p.code); } });
    (state.emailTpl.programs || []).forEach(function (o) {
      var c = String((o && o.program) || "").trim().toUpperCase();
      if (c && !seen[c]) { seen[c] = 1; codes.push(c); }
    });
    return codes;
  }

  function emailProgFieldHtml(fMeta, val, curCode) {
    var v = val === undefined || val === null ? "" : String(val);
    var extraAttr = fMeta.k === "program" ? ' style="background:#f8fafc;"' : "";
    return '<div class="bv2-field">' +
      '<label>' + esc(fMeta.label) + "</label>" +
      '<input class="bv2-input" type="text" data-bv2-f="' + esc(fMeta.f) + '" value="' + esc(v) + '" placeholder="' + esc(fMeta.ph) + '"' + extraAttr + ">" +
      "</div>";
  }
  function emailInstFieldHtml(fMeta, val) {
    var v = val === undefined || val === null ? "" : String(val);
    return '<div class="bv2-field">' +
      '<label>' + esc(fMeta.label) + "</label>" +
      '<input class="bv2-input" type="text" data-bv2-f="' + esc(fMeta.f) + '" value="' + esc(v) + '" placeholder="' + esc(fMeta.ph) + '">' +
      "</div>";
  }

  function populateEmailFormFromSetup(res) {
    res = res || {};
    state.emailTpl.programs = Array.isArray(res.programs) ? res.programs : [];
    state.emailTpl.institutes = Array.isArray(res.institutes) ? res.institutes : [];
    state.emailTpl.readiness = Array.isArray(res.programReadiness) ? res.programReadiness : [];
    state.emailTpl.placeholders = Array.isArray(res.placeholders) && res.placeholders.length ? res.placeholders : FALLBACK_PLACEHOLDERS;
    var tp = (res.templates && res.templates.PASSED) || {};
    var tf = (res.templates && res.templates.FAILED) || {};
    state.form.etPasSubj = tp.subject || "";
    state.form.etPasBody = tp.body || "";
    state.form.etFailSubj = tf.subject || "";
    state.form.etFailBody = tf.body || "";

    var pCodes = emailProgramCodeOptions();
    var curP = String(state.form.etProgPick || "");
    if (!curP || pCodes.indexOf(curP) < 0) curP = pCodes.indexOf("CFAS") >= 0 ? "CFAS" : (pCodes[0] || "CFAS");
    state.form.etProgPick = curP;
    loadProgramFieldsToForm(curP);

    var iCodes = state.emailTpl.institutes.map(function (o) { return String(o.institute || "").trim().toUpperCase(); }).filter(Boolean);
    var curI = String(state.form.etInstPick || "");
    if (curI !== "__new__" && iCodes.indexOf(curI) < 0) curI = iCodes[0] || "__new__";
    state.form.etInstPick = curI;
    loadInstituteFieldsToForm(curI);
  }

  function loadProgramFieldsToForm(code) {
    code = String(code || "").trim().toUpperCase();
    var found = null;
    (state.emailTpl.programs || []).forEach(function (o) {
      if (!found && String(o.program || "").trim().toUpperCase() === code) found = o;
    });
    EP_UI_FIELDS.forEach(function (fm) {
      state.form[fm.f] = found ? (found[fm.k] === undefined || found[fm.k] === null ? "" : String(found[fm.k])) : "";
    });
    state.form.epProgram = code;
  }

  function loadInstituteFieldsToForm(codeOrNew) {
    var key = String(codeOrNew || "");
    var found = null;
    if (key !== "__new__") {
      (state.emailTpl.institutes || []).forEach(function (o) {
        if (!found && String(o.institute || "").trim().toUpperCase() === key.trim().toUpperCase()) found = o;
      });
    }
    EI_UI_FIELDS.forEach(function (fm) {
      state.form[fm.f] = found ? (found[fm.k] === undefined || found[fm.k] === null ? "" : String(found[fm.k])) : "";
    });
  }

  function paintEmailTplArea(skipSync) {
    if (!skipSync && state.root && state.emailTpl.open) syncFormFromRoot();
    var area = byId("bv2EmailTplArea");
    if (area) {
      area.innerHTML = emailTplAreaHtml();
      restoreMainSlots();
    }
    updateActionButtonsState();
  }

  function loadEmailSetupIntoEditor() {
    state.emailTpl.loading = true;
    state.emailTpl.loadError = "";
    paintEmailTplArea(true);
    return callGs("emailSetupRead", {}).then(function (res) {
      if (!state.active) return res;
      state.emailTpl.loading = false;
      state.emailTpl.loaded = !!(res && res.ok !== false);
      if (res && res.ok !== false) {
        state.emailTpl.loadError = "";
        populateEmailFormFromSetup(res);
      } else {
        state.emailTpl.loadError = "Could not load V2 email setup tabs (" + String((res && (res.error || res.message)) || "unknown error") + "). Nothing was changed.";
      }
      paintEmailTplArea(true);
      return res;
    });
  }

  function knownPlaceholderKeyMap() {
    var map = {};
    FALLBACK_PLACEHOLDERS.forEach(function (p) { map[p.name.toUpperCase()] = p.token; });
    (state.emailTpl.placeholders || []).forEach(function (p) { if (p && p.name) map[String(p.name).toUpperCase()] = p.token || ("[" + p.name + "]"); });
    return map;
  }

  function findBadTemplateTokens(textStr, knownMap) {
    var bad = [], seen = {}, re = /\[([^\[\]\r\n]{1,60})\]/g, m;
    while ((m = re.exec(String(textStr || ""))) !== null) {
      var whole = m[0], inner = m[1];
      if (!/^[A-Za-z]/.test(inner)) continue;
      var k = inner.toUpperCase().replace(/\s+/g, " ").trim();
      if (knownMap[k]) continue;
      if (!seen[k]) { seen[k] = true; bad.push({ whole: whole, k: k }); }
    }
    return bad;
  }

  function localTemplateTokenWarnings(pasS, pasB, failS, failB) {
    var knownMap = knownPlaceholderKeyMap();
    var probs = [];
    [["PASSED subject", pasS], ["PASSED body", pasB], ["FAILED subject", failS], ["FAILED body", failB]].forEach(function (pair) {
      findBadTemplateTokens(pair[1], knownMap).forEach(function (b) {
        if (b.k === "STUDENT NAME" || b.k === "FULL NAME" || b.k === "STUDENT FULL NAME") probs.push("Field `" + pair[0] + "` used **`" + b.whole + "`** — V2 does NOT have that token! Use **`[Name]`** instead.");
        else if (/FEE|PAYMENT|AMOUNT|RATE|PRICE|TUITION|COST/i.test(b.k)) probs.push("Field `" + pair[0] + "` used **`" + b.whole + "`** — there is **NO `[Fee Amount]` token** in V2! Type the exact peso amount directly in the text (for example **`P350`** or **`P1,000`**).");
        else probs.push("Field `" + pair[0] + "` used **`" + b.whole + "`** — not one of the 18 supported placeholders! Click a real placeholder chip above (like `[Name]`, `[First Name]`, `[Program]`, `[Grade]`, `[Exam Date]`, `[Forms Link]`) to insert exact spelling.");
      });
    });
    return probs;
  }

  function mailChipsHtml() {
    if (!state.opts || !Array.isArray(state.opts.emailProgramsSummary) || !state.opts.emailProgramsSummary.length) {
      return "";
    }
    var cur = String(state.form.mailProgram || "");
    return state.opts.emailProgramsSummary.map(function (p) {
      var okP = !!p.readyForEmails && !(p.missingCount > 0);
      var bg = okP ? "#dcfce7" : "#fee2e2", col = okP ? "#166534" : "#991b1b";
      var border = cur === p.code ? "border:2px solid var(--teal-dark);font-weight:700;" : "";
      var lab = p.code + (okP ? " ✓" : " ✖");
      var tTip = (p.name ? p.name + " — " : "") + (okP ? "Email setup ready" : (p.missingCount + " field(s) missing in EMAIL PROGRAMS — click to select")) + (p.missingFields ? (" (" + p.missingFields.join(", ") + ")") : "");
      return '<button type="button" class="bv2-pchip" data-bv2-pick-mailprog="' + esc(p.code) + '" style="background:' + bg + ';color:' + col + ";" + border + ' cursor:pointer;border-radius:999px;padding:5px 11px;border:1px solid transparent;" title="' + esc(tTip) + '">' + esc(lab) + "</button>";
    }).join("");
  }

  function mailSendHintText() {
    if (!state.mailHeld) return "";
    var b = Number(state.mailHeld.baseReadyCount || 0), t = mailTickCount();
    return '<span class="bv2-badge bv2-badge-info">Ready: ' + (b + t) + " (" + b + " PASSED" + (t ? " + " + t + " FAILED" : "") + ")</span>";
  }

  // ---------------- Panel 7 · Phase 4 Blogger Updates ----------------
  function panel_bu() {
    var h = '';

    h += cardOpen("Blogger Updates",
      "Updates page content on Blogger with `PUT` sending only `{title, content}` at `?publish=false`.\n\n**What this guarantees (verified by tests):**\n• **URL slug never changes:** no `url` field is sent in the PUT body, and post-update verification checks that the page URL is unchanged. `publish=false` also means **DRAFT pages stay DRAFT and LIVE pages stay LIVE**.\n• **No dates changed here:** `SINCE`, `VALID UNTIL`, and `DATE OF MEMBERSHIP` are untouched — only the **Blog Dates** tab changes dates.\n• **Logo safety:** the existing logo **`5L3LOXc.png`** is never replaced (when `LOGO_URL` in `SETTINGS` is blank, the logo already on the page is kept).\n• **Inner `NAME:` cleanup:** when `cleanInnerName` is on, an incorrect inner `NAME:` inside the page body (like the Mary Joy Escala page that had another student's name written in inner `NAME:`) is replaced with the clean student name.\n• **Mary Joy name rule (`nameSource`):** default (`reg`) uses the clean registration/`STUDENTS` name (`MARY JOY TABARNILLA` and the `STUDENTS` `lastName` for the password helper), and the Preview highlights the `MARY JOY ESCALA` note for review. Only choosing `16ZF` (`nameSource: \"16ZF\"`) uses `16ZF` column A (`MARY JOY ESCALA`).\n• **Photo priority (Mary Joy rule!):** first uses the photo link on the source row (`16ZF` col C `DRIVE LINK` or `STUDENTS` photo), then a matching file in your optional `photoFolderUrl` Drive folder (`DONT POST` filenames are **always skipped**, and ambiguous multiple matches are reported only — never guessed!). Student photos on the page get `height: auto !important` so they do not stretch tall. The V2 `STUDENTS` photo fallback (`photoStu2x2` — e.g., the registration 2X2 `1KUb...` when `16ZF` col C is blank) is **NOT added automatically** — it is **opt-in only** via the `allowStuPhotoFallback` checkbox below!");
    h += '<div class="bv2-grid">' +
      optHtmlPlain("buSource", "Student source (`source` parameter)", [
        { value: "16ZF", label: "16ZF Sheet1" },
        { value: "STUDENTS", label: "V2 STUDENTS" },
        { value: "BLOG UPDATES", label: "BLOG UPDATES" }
      ]) +
      optHtmlPlain("buProgram", "Program (`program` — for `16ZF` scope or `STUDENTS` program filter)", [{ value: "ACTIVE", label: "Use ACTIVE_PROGRAM from SETTINGS (default: CSA)" }].concat(progOptions(false, ""))) +
      batchSelect("buBatch", "Batch filter (`batch` — used for STUDENTS source only; ALL = all batches)", { withAll: true }) +
      "</div>";
    h += '<div class="bv2-radio-box">' +
      '<label class="bv2-radio' + (state.form.buNameSource !== "16ZF" ? " active" : "") + '" title="Default: use registration / STUDENTS name (e.g. MARY JOY TABARNILLA)"><input type="radio" name="bv2_buNameSource" value="reg" data-bv2-f="buNameSource"' + (state.form.buNameSource !== "16ZF" ? " checked" : "") + '><span>STUDENTS name</span></label>' +
      '<label class="bv2-radio' + (state.form.buNameSource === "16ZF" ? " active" : "") + '" title="Opt-in: use 16ZF col A name instead (e.g. MARY JOY ESCALA)"><input type="radio" name="bv2_buNameSource" value="16ZF" data-bv2-f="buNameSource"' + (state.form.buNameSource === "16ZF" ? " checked" : "") + '><span>16ZF name</span></label>' +
      "</div>";
    h += chk("buCleanInnerName", "Clean inner NAME (ON by default)");
    h += chk("buCleanTitle", "Clean title (ON by default)");
    h += chk("buSyncStudents", "Sync STUDENTS (cols 11–12)");
    h += chk("buModePending", "Skip UPDATED rows");
    h += chk("buAllWithCert", "All with CERT NO.");
    h += chk("buAllowStuPhotoFallback", "Allow photo fallback");
    h += inp("buPhotoFolderUrl", "Optional Photo Folder URL (`photoFolderUrl` — Google Drive folder of 2X2 ID photos; subfolders are checked too)", "https://drive.google.com/drive/folders/...", "text");
    h += '<div class="bv2-actions">' +
      btn("Preview Updates", "previewBloggerUpdates", "buPrev", "btn-bv2-main") +
      btn("Apply Updates", "applyBloggerUpdates", "buRun", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="BLOG UPDATES" title="View V2 BLOG UPDATES tab below">BLOG UPDATES ↓</button>' +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="UPDATES IMPORT" title="View V2 UPDATES IMPORT tab below">UPDATES IMPORT ↓</button>' +
      "</div>";
    h += outBox("buPrev") + outBox("buRun") + "</div></div>";

    return h;
  }

  function buSourceNoteText() {
    var s = state.form.buSource || "16ZF";
    if (s === "STUDENTS") return "You chose **`STUDENTS`**: uses V2 `STUDENTS` rows that have a `PAGE ID` and are passers (`RESULT = PASSED` or have a `CERT NO.`, as long as they are not `FAILED`; when `allWithCert` is ticked, it also searches rows that have a `CERT NO.`). The `program` and `batch` filters apply here (`ALL` batch = no batch filter).";
    if (s === "BLOG UPDATES") return "You chose **`BLOG UPDATES`**: uses rows from the V2 `BLOG UPDATES` tab (12 columns: `EMAIL`, `PROGRAM`, `FULL NAME`, `LAST NAME`, `IMGUR LINK` (photo link col E), `MEMBERSHIP NO` (col F), grade (col G), password (col H), `PAGE ID` (col I), and `STATUS` (col K)). In the engine (`parseFromBlogUpdatesV2`), the `BLOG UPDATES` source reads non-blank rows of this tab (the `program` dropdown filter is not used for this tab — what is in the tab IS the scope!), and when `mode = \"pending\"` rows already marked `UPDATED` in col K are skipped.";
    return "You chose **`16ZF`** (default): reads **`16ZF`** spreadsheet (`UPDATES_SOURCE_ID`) tab **`Sheet1`** (`UPDATES_SOURCE_TAB` in SETTINGS) in **STRICTLY READ-ONLY** mode. It looks for `PAGE ID` in `16ZF` column G (and if missing there, looks it up from linked V2 `STUDENTS` — **it never writes back to `16ZF`**!). Its program filter is the `program` code you select (or `ACTIVE_PROGRAM` when `ACTIVE`).";
  }

  // ---------------- Panel 8 · Dates Update ----------------
  function panel_dates() {
    var h = '';

    h += cardOpen("Blog Dates",
      "This is the **only** phase that edits `SINCE` (or `DATE OF MEMBERSHIP`) and `VALID UNTIL` inside Blogger page HTML using `replaceDatesOnly` — **logo, photo, inner `NAME:`, grade, and URL slug are left alone**, and updates run with `?publish=false` plus a post-verify that the page `url` did not change.\n\n**Where target dates come from:**\n• **When the `since` box has a date:** that `since` is used. If `validUntil` is left **blank**, it automatically becomes **`SINCE + 2 years`** (leap-year safe — for example Feb 29 → Feb 28). You can also type a custom `validUntil`.\n• **When the `since` box is blank:** the engine looks up the matching row in the V2 **`BLOG DATES`** tab (`PROGRAM`, `BATCH`, `SINCE (DATE OF MEMBERSHIP)`, `VALID UNTIL`). Because V2 `BLOG DATES` data rows are **blank by default** (so no guessed dates get applied!), you will get a clear message and a link to V2 `BLOG DATES` if they are still empty — fill them first!\n• **Batch matching safety:** strict batch matching (`normBatch` / `sameBatch`) ensures a plain `BATCH` label never matches `BATCH 09`. Pick **`ALL` batches** in the dropdown when you want all batches in that program scope.\n• **Manual Page IDs:** pasting specific numeric `PAGE IDs` makes **those exact IDs only** the targets (bypassing the program/batch filter on target students, while still getting `SINCE` / `VALID UNTIL` from the `since` box or matching `BLOG DATES` row).");
    h += '<div class="bv2-grid">' +
      optHtmlPlain("datesProgram", "Program (`program`)", [{ value: "", label: "ACTIVE_PROGRAM (CSA)" }].concat(progOptions(false, ""))) +
      batchSelect("datesBatch", "Batch scope (`batch` — defaults to your ACTIVE_BATCH; ALL = all batches)", { withAll: true }) +
      inp("datesSince", "`since` (`SINCE` date — e.g. `2026-11-30` or `November 30, 2026`; blank = look up V2 `BLOG DATES`)", "", "text") +
      inp("datesValidUntil", "`validUntil` (optional — blank = automatic `SINCE + 2 years`)", "", "text") +
      "</div>" +
      ta("datesManualIds", "Optional manual Blogger `PAGE IDs` (`pageIdsText` — numeric page IDs separated by comma, space, or newline; not the Blog ID)", "Example: 7503347554170772155, 5312806388103000852");
    h += '<div class="bv2-actions">' +
      btn("Preview Dates", "previewDates", "dPrev", "btn-bv2-main") +
      btn("Apply Dates", "applyDates", "dRun", "btn-bv2-main", ' title="Updates locked dates after typing UPDATE N (publish=false)"') +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="BLOG DATES" title="View V2 BLOG DATES tab below">BLOG DATES ↓</button>' +
      "</div>" + outBox("dPrev") + outBox("dRun") + "</div></div>";

    return h;
  }

  // ---------------- Panel 9 · Phase 5 Delete Failed & Guarded Trash ----------------
  function panel_phase5() {
    var h = '';

    h += cardOpen("Trash FAILED",
      "Built to prevent accidental deletes:\n\n• **Who can qualify:** V2 `STUDENTS` rows with `RESULT` = `FAILED` in the selected Group (`ALL` allowed) and optional Program filter — and whose grade is **below passing grade (`75` default)**. Students with grade ≥ passing, `RESULT` not `FAILED`, blank/non-numeric grade (unless `allowMissingGrade` is on), already `TRASHED` pages, or no page are excluded.\n• **Extra safety guards:** rows sharing one `PAGE ID` with other students, pages with a blank inner `NAME:`, or pages whose inner `NAME:` does not match the student's name are **skipped and listed in Preview with the reason**. `DRAFT` pages are skipped unless you opt in with `allowDrafts`.\n• **Backup first — always:** during Apply, **the full page HTML is saved as a `.html` file in your private Google Drive folder `ACTI V2 Page Backups` BEFORE trashing**. If saving the backup fails for a page, **that page is NOT deleted**. LIVE pages go to **Blogger Trash (`useTrash=true` — recoverable)**. Locked unused QR files in Drive are also moved to Drive Trash.\n• **About DRAFTs (opt-in `allowDrafts` — OFF by default):** DRAFTs do not go into Blogger Trash — when you explicitly tick `allowDrafts`, locked DRAFT pages are permanently deleted (`bDeletePermanentDraft`) **only after their `.html` backup has been saved in Drive**. Keep it unchecked unless you really mean to delete drafts.");
    h += '<div class="bv2-grid">' +
      batchSelect("delFailGroup", "Group / Batch of FAILED rows (`group` in V2 STUDENTS)", { withAll: true }) +
      specProgSelect("delFailProgram", "Program filter (optional — ALL = all programs in that group)", "ALL programs", "ALL") +
      "</div>";
    h += chk("delFailAllowDrafts", "**Include DRAFT pages (`allowDrafts` — OFF by default):** locked DRAFT pages are permanently deleted on Blogger **only after** their `.html` backup is saved to Drive");
    h += chk("delFailAllowMissingGrade", "**Allow missing grade (`allowMissingGrade` — OFF by default):** also include `FAILED` students whose `GRADE` cell in STUDENTS is blank or not numeric");
    h += '<div class="bv2-actions">' +
      btn("Preview Trash", "previewDeleteFailed", "fPrev", "btn-bv2-main") +
      btn("Trash FAILED", "applyDeleteFailed", "fRun", "btn-bv2-danger", ' title="Backs up HTML to Drive first, then moves to Blogger Trash (type TRASH N)"') +
      "</div>" + outBox("fPrev") + outBox("fRun") + "</div></div>";

    h += cardOpen("Trash by Page ID",
      "Use this card when you have specific Blogger **`PAGE ID`s** you want moved straight to **Blogger Trash**:\n\n• Paste numeric Page IDs in the box below (`pageIdsText` — numbers only, not the Blog ID).\n• In Preview, the engine fetches each ID via `getPage`. **Only `LIVE` pages** are locked (`lockedLiveTargets`); **`DRAFT` pages and `NOT FOUND` / non-LIVE IDs are skipped** with the reason shown (`skippedDraftsOrNotFound`). Duplicate IDs you paste are deduplicated automatically.\n• During Apply, you confirm with **`TRASH N`** and only pages re-verified as `LIVE` right before trashing are moved to **Blogger Trash (`useTrash=true` — recoverable in Blogger Trash for about 30 days, no permanent deletes)**.\n• **Difference from 5A above:** 5B does **not** save `.html` backups to Drive and **does not touch Drive QR files** (if you want automatic `.html` backups to Drive first, back up manually or use 5A).");
    h += ta("guardIdsText", "Blogger Page IDs to preview for Guarded Trash (`pageIdsText` — deduplicated automatically)", "7503347554170772155\n5312806388103000852");
    h += '<div class="bv2-actions">' +
      btn("Preview IDs", "previewGuardedTrash", "gPrev", "btn-bv2-main") +
      btn("Trash LIVE IDs", "applyGuardedTrash", "gRun", "btn-bv2-danger", ' title="Moves locked LIVE pages to Blogger Trash — recoverable ~30 days (type TRASH N)"') +
      "</div>" + outBox("gPrev") + outBox("gRun") + "</div></div>";

    return h;
  }

  // ---------------- Panel 10 · Phase 6 Cert & ID Lists ----------------
  function panel_phase6() {
    var h = '';

    h += cardOpen("Cert & ID Lists",
      "**Step 1 — Click Run Cert Check:** checks passers in V2 `STUDENTS` (`RESULT` is `PASSED`, or grade ≥ passing grade and not marked `FAILED`) in your chosen Program/Batch. You see who they are, their certificate name (clean proper case), their `CERT NO.`, and who has a **missing `CERT NO.` / `FOR UPDATE`** (col AA) or a `NAME DIFFERENCE` note (col AC).\n\n**Step 2 — Pick who to include and download:**\n• Passers who already have a `CERT NO.` are **ticked automatically**; passers with missing `CERT NO.` or `FOR UPDATE` start **unticked** so they do not block your file! Unticked rows are sent as `excludeRows`.\n• If a ticked row still has no `CERT NO.` (`FOR UPDATE` or blank), **the engine refuses the export (`missingCertNumbers`)** so no certificate goes out with a blank/for-update number — fill V2 `STUDENTS` col AA or leave them unticked.\n• Names printed on the list use the **student's registration name** (not altered by result-file spelling). If included passers have `NAME DIFFERENCE` notes, you must tick **`Confirm name differences`** below.\n\n**Exact .xlsx formats:**\n• **Certificate list (`kind: \"certificate\"` — default):** sheet name `Certificate`, columns `NAME` (width 36) and `CERT. NO.` (width 18, plain text).\n• **Membership list (`kind: \"membership\"`):** sheet name `Membership`, columns `FIRST NAME`, `MIDDLE NAME`, `LAST NAME` (CAPS, width 26 each) and `CERT. NO.` (width 18).\n• **How it arrives:** the Apps Script returns the `.xlsx` file bytes (base64) and **your browser downloads it directly as `.xlsx` — it never opens a Google Sheet**. A private backup copy is also kept in your Drive folder `ACTI V2 ID & Cert Lists` (a link appears below for you to click only if you want it).");
    h += '<div class="bv2-grid">' +
      specProgSelect("certProgram", "Program filter (`program` — specific code or ALL programs)", "ALL programs (no program filter)", "ALL") +
      batchSelect("certBatch", "Batch filter (`batch` — ALL batches or a specific batch label)", { withAll: true }) +
      "</div>";
    h += '<div class="bv2-actions">' + btn("Run Cert Check (read-only preview)", "certCheck", "cPrev", "btn-bv2-main") + "</div>" + outBox("cPrev");
    h += '<hr style="border:none;border-top:1px solid #eef2f7;margin:12px 0 10px 0;">';
    h += '<div class="bv2-radio-box">' +
      '<label class="bv2-radio' + (state.form.certKind !== "membership" ? " active" : "") + '" title="Columns: NAME + CERT. NO."><input type="radio" name="bv2_certKind" value="certificate" data-bv2-f="certKind"' + (state.form.certKind !== "membership" ? " checked" : "") + '><span>Certificate .xlsx</span></label>' +
      '<label class="bv2-radio' + (state.form.certKind === "membership" ? " active" : "") + '" title="Columns: FIRST NAME, MIDDLE NAME, LAST NAME, CERT. NO."><input type="radio" name="bv2_certKind" value="membership" data-bv2-f="certKind"' + (state.form.certKind === "membership" ? " checked" : "") + '><span>Membership .xlsx</span></label>' +
      "</div>";
    h += chk("certConfirmDiff", "Confirm name differences");
    h += chk("certFillForIdList", "Fill FOR ID LIST tab");
    h += '<div class="bv2-actions">' +
      btn("Download .xlsx", "certExport", "cExport", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="FOR ID LIST" title="View V2 FOR ID LIST below">FOR ID LIST ↓</button>' +
      "</div>" + outBox("cExport") + "</div></div>";

    return h;
  }

  // ---------------- Persistent bottom tools: Run Log + Pause/Resume + Tab Viewer ----------------
  function sideToolsHtml() {
    var h = cardOpen("Run Log & Queue",
      "Engine actions write an audit trail to V2 `RUN LOG` (V2 workbook only). **Pause Queue / Resume Queue** sets `PAUSED` in V2 `SETTINGS` — pauses loop queues (`Create Pages`, `QR`, `Sync Pages`, `Blogger Updates`, `sendEmails`) at a safe chunk boundary. Run Log loads ONLY when you click a button.");
    h += '<div class="bv2-actions">' +
      btn("Run Log", "openRunLog", "tlRunLog", "btn-bv2-main") +
      btn("Pause", "pauseQueue", "tlPause", "btn-bv2-sec") +
      btn("Resume", "resumeQueue", "tlResume", "btn-bv2-main") +
      "</div>" + outBox("tlPause") + outBox("tlResume") + outBox("tlRunLog") + "</div></div>";

    var tabList = VIEW_TABS.map(function (t) { return { value: t, label: t }; });
    h += cardOpen("Tab Viewer",
      "Read any of the 22 data tabs in V2 (all except `START HERE`) right here without opening extra Google Sheets tabs. Read-only (`30` rows per page, search and Prev/Next built in). To edit cells (`SCHEDULE`, `BLOG DATES`, `maps` `APPROVED`, `EMAIL PROGRAMS`, etc.), click a V2 sheet link.");
    h += '<div class="bv2-grid">' +
      optHtmlPlain("viewerTab", "V2 tab (`tab`)", tabList) +
      inp("viewerSearch", "Search (`search`)", "", "text") +
      "</div>";
    h += '<div class="bv2-actions">' +
      btn("View Tab", "readTab", "tlTab", "btn-bv2-main") +
      "</div>" + outBox("tlTab") + "</div></div>";

    return h;
  }

  function tabContentHtml(key) {
    if (key === "setup") return panel_setup();
    if (key === "poster") return panel_poster();
    if (key === "phase2") return panel_phase2();
    if (key === "qr") return panel_qr();
    if (key === "results") return panel_results();
    if (key === "emails") return panel_emails();
    if (key === "bu") return panel_bu();
    if (key === "dates") return panel_dates();
    if (key === "phase5") return panel_phase5();
    if (key === "phase6") return panel_phase6();
    return panel_setup();
  }

  function shellHtml() {
    var tabsBtns = TABS.map(function (t) {
      return '<button type="button" class="bv2-tab' + (state.view === t.key ? " active" : "") + '" data-bv2-view="' + esc(t.key) + '">' + esc(t.label) + "</button>";
    }).join("");

    return '<div class="bv2-root" id="bv2Root">' +
      '<div class="bv2-topcard">' +
        '<div class="bv2-topbar">' +
          '<div class="bv2-head-left">' +
            '<div class="bv2-linkbar" style="margin-top:0;">' +
              '<a class="bv2-a-link" href="' + esc(DEFAULT_V2_URL) + '" target="_blank" rel="noopener noreferrer" title="Open ACTI BLOGGER V2 workbook">V2 Sheet ↗</a>' +
              '<a class="bv2-a-link" href="' + esc(DEFAULT_QR_URL) + '" target="_blank" rel="noopener noreferrer" title="Open Drive QR Folder">QR Folder ↗</a>' +
              '<a class="bv2-a-link" href="https://www.blogger.com/blog/posts/7849997954804289339" target="_blank" rel="noopener noreferrer" title="Open Blogger Admin">Blogger ↗</a>' +
            "</div>" +
          "</div>" +
          '<div class="bv2-topbtns">' +
            '<button type="button" class="btn-bv2-main" id="bv2StartGuideBtn" data-bv2-special="startGuide" title="Guide me from step 1 to finish, one step at a time" aria-expanded="false">▶ Start Here</button>' +
            '<button type="button" class="btn-bv2-sec" data-bv2-special="reloadOptions" id="bv2ReloadOptsBtn" title="Refresh connection and group options">⟳</button>' +
            '<button type="button" class="btn-bv2-sec" data-bv2-special="scrollRunLog" title="Open RUN LOG">Run Log</button>' +
          "</div>" +
        "</div>" +
        '<div id="bv2TopStatus" style="margin-top:8px;"></div>' +
      "</div>" +

      '<div id="bv2Flash"></div>' +

      '<div class="bv2-progress" id="bv2Progress">' +
        '<div style="font-size:0.77rem;" id="bv2ProgressLbl"></div>' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<span class="bv2-muted" id="bv2ProgressSub"></span>' +
          '<button type="button" class="btn-bv2-sec" data-bv2-special="stopRun" style="padding:4px 10px;font-size:0.7rem;">Stop after this chunk</button>' +
        "</div>" +
      "</div>" +

      '<div id="bv2GuideBar" class="bv2-guidebar" style="display:none"></div>' +
      '<div class="bv2-tabs">' + tabsBtns + "</div>" +
      '<div id="bv2MainArea">' + tabContentHtml(state.view) + "</div>" +

      '<div id="bv2ToolsArea" style="margin-top:6px;">' + sideToolsHtml() + "</div>" +
    "</div>";
  }

  // ========================================================================
  // PART 3 — Lifecycle, state defaults, exact param builders per button,
  // safe preview-locks, safe dry-probe -> typed confirm dialogs, events, mount/unmount.
  // ========================================================================
  function walkNodes(node, fn) {
    if (!node) return;
    fn(node);
    var ch = node.children || node.childNodes;
    if (ch && ch.length) {
      // Snapshot in case DOM changes during traversal
      for (var i = 0; i < ch.length; i++) walkNodes(ch[i], fn);
    }
  }

  function applyOptionsDefaults(optsReady) {
    var o = state.opts || {};
    var ab = o.activeBatch || "CSA BATCH 18";
    var ap = o.activeProgram || "CSA";
    var defaults = {
      posterGroup: ab, posterProgram: ap, posterFromSource: false, twDays: 10, twFromDate: "",
      stGroup: ab, stProgram: ap, stFromSource: false,
      syncGroup: "ALL", syncProgram: "ALL",
      createGroup: ab, createProgram: "ALL", createMode: "DRAFT", allowConsentOverride: false,
      qrGroup: ab,
      resMethod: "link", resLink: "", resProgram: ap, resBatch: ab, resPassing: 75, resMode: "passers", resAddMissing: false,
      resTabProgram: ap, resTabBatch: ab, resTabPassing: 75, resTabAddMissing: false,
      mailProgram: ap, mailBatch: "ALL",
      buSource: "16ZF", buProgram: "ACTIVE", buBatch: "ALL", buNameSource: "reg",
      buCleanInnerName: true, buCleanTitle: true, buSyncStudents: true, buModePending: true, buAllWithCert: false, buAllowStuPhotoFallback: false, buPhotoFolderUrl: "",
      datesProgram: "", datesBatch: ab, datesSince: "", datesValidUntil: "", datesManualIds: "",
      delFailGroup: ab, delFailProgram: "ALL", delFailAllowDrafts: false, delFailAllowMissingGrade: false,
      guardIdsText: "",
      certProgram: ap, certBatch: ab, certKind: "certificate", certConfirmDiff: false, certFillForIdList: false,
      examUpProgram: "", examUpBatch: "", examUpDate: "", examUpSheet: "", fpDlBatch: "ALL",
      viewerTab: "STUDENTS", viewerSearch: "", viewerPage: 0
    };
    Object.keys(defaults).forEach(function (k) {
      var untouched = !(state.formTouched && state.formTouched[k]);
      if (state.form[k] === undefined || state.form[k] === null || (optsReady && untouched)) {
        state.form[k] = defaults[k];
      }
    });
  }

  function paintTopInfo() {
    var box = byId("bv2TopStatus");
    if (!box) return;
    if (state.optsMissingConfig) {
      box.innerHTML = '<div class="bv2-banner bv2-banner-warn">' +
        "<strong>Connection Setup Needed — the Apps Script Engine is not linked to Vercel yet (</strong><code>/api/blogger-v2</code><strong>)</strong><br>" +
        mdLite("Missing `BLOGGER_V2_GAS_URL` or `BLOGGER_V2_GAS_TOKEN` in Vercel environment variables (server-only).") +
        '<div style="margin-top:6px;">Sign in to Google as <strong>management@actinst.com</strong> (owner of the V2 workbook, the <code>16ZF</code> results sheet, <code>1Yzru0</code> intake access, and the QR folder). You only do the 3 browser steps below — your assistant sets <code>BLOGGER_V2_GAS_URL</code>, <code>BLOGGER_V2_GAS_TOKEN</code>, and the Vercel redeploy for you automatically once your <code>/exec</code> URL is in <strong>SETTINGS!F3</strong>.</div>' +
        '<div style="margin-top:8px;font-weight:600;">3 quick steps in Google (also on the START HERE tab of your V2 sheet):</div>' +
        '<ol style="margin:6px 0 0 20px;line-height:1.75;">' +
          "<li><strong>Paste the engine into Apps Script:</strong> Open your <a href=\"" + esc(DEFAULT_V2_URL) + "\" target=\"_blank\" rel=\"noopener noreferrer\"><strong>ACTI BLOGGER V2 workbook</strong></a> (as <code>management@actinst.com</code>) → <code>Extensions</code> → <code>Apps Script</code>. Delete everything inside <code>Code.gs</code> and paste in all of this file: <a href=\"https://drive.google.com/file/d/10eAODqChpA7-BNfSm_evFghCcQyiYR6H/view\" target=\"_blank\" rel=\"noopener noreferrer\"><strong>Code.gs.txt (plain text — Ctrl+A, Ctrl+C)</strong></a> (<a href=\"https://raw.githubusercontent.com/iispookyii/controlcenter/main/blogger-v2-deliverables/Code.gs\" target=\"_blank\" rel=\"noopener noreferrer\">GitHub raw link</a>). Do NOT copy from a Google Doc (curly quotes break JS!). Then go to <code>Project Settings (⚙️)</code> → tick <code>Show appsscript.json manifest file</code> → paste <a href=\"https://drive.google.com/file/d/1OYqB0qKcg9B3LKcW1is0FuwrSDN-B8Ro/view\" target=\"_blank\" rel=\"noopener noreferrer\"><strong>appsscript.json.txt</strong></a> (<a href=\"https://raw.githubusercontent.com/iispookyii/controlcenter/main/blogger-v2-deliverables/appsscript.json\" target=\"_blank\" rel=\"noopener noreferrer\">raw</a>) into it → click <strong>Save</strong> (💾).</li>" +
          "<li><strong>Run one function — <code>setupBridge</code>:</strong> Pick <code>setupBridge</code> in the function dropdown at the top of Apps Script and click <strong>Run (▶)</strong>. Click <em>Review permissions → Advanced → Go to … (unsafe) → Allow</em> so it can use V2 Sheets, read-only external sheets, Drive QR folder, Blogger API, and Mail quota. It saves the secret token automatically (sets <code>BV2_API_SECRET</code>, the same token <code>setupWebToken</code> creates) and mirrors <code>SOURCE</code> and <code>PROGRAM</code> into V2 (takes ~30–90s — wait for the Done popup).</li>" +
          "<li><strong>Deploy the Web App and paste one URL in V2:</strong> Click <strong>Deploy → New deployment</strong> → gear icon → <strong>Web app</strong> → <strong>Execute as: Me</strong>, <strong>Who has access: Anyone</strong> → <strong>Deploy</strong>. Copy the <code>/exec</code> URL (<code>https://script.google.com/macros/s/…/exec</code>) and paste it into cell <strong>SETTINGS!F3</strong> (the yellow box on the <code>SETTINGS</code> tab). Then tell your assistant <strong>done</strong> — it reads <code>SETTINGS!F2</code> and <code>SETTINGS!F3</code>, puts both in Vercel for you, and links this page!</li>" +
        "</ol></div>";
      return;
    }
    if (state.optsError) {
      box.innerHTML = '<div class="bv2-banner bv2-banner-danger" style="margin-bottom:0;">' + mdLite(state.optsError) + "</div>";
      return;
    }
    if (state.opts) {
      var o = state.opts;
      var groupsN = (o.groups || []).length;
      var paused = !!o.paused;
      box.innerHTML = '<div class="bv2-topchips">' +
        '<span class="bv2-badge bv2-badge-ok">Connected ✓</span>' +
        '<span class="bv2-badge bv2-badge-muted">' + esc(o.activeProgram || "CSA") + " · " + esc(o.activeBatch || "—") + "</span>" +
        '<span class="bv2-badge ' + (groupsN ? "bv2-badge-muted" : "bv2-badge-warn") + '">' + groupsN + " batches</span>" +
        (paused ? '<span class="bv2-badge bv2-badge-bad">Paused</span>' : "") +
        "</div>";
      return;
    }
    box.innerHTML = '<span class="bv2-spin" style="margin-right:0;"></span>';
  }

  function syncSelectOptions() {
    paintMailChips();
    updateDynamicTexts();
  }
  function paintMailChips() {
    var c = byId("bv2MailChips");
    if (c) { c.innerHTML = mailChipsHtml(); if (c.style) c.style.display = c.innerHTML ? "" : "none"; }
  }
  function updateProgramChips() { paintMailChips(); }

  function updateDynamicTexts() {
    updateActionButtonsState();
  }

  function mailFormMatchesLock() {
    if (!state.mailHeld || !state.mailLockFormKey) return false;
    var cur = String(state.form.mailProgram || "") + "|" + String(state.form.mailBatch || "");
    return cur === state.mailLockFormKey;
  }

  function updateActionButtonsState() {
    var allBtns = [];
    if (state.root) walkNodes(state.root, function (n) {
      if (n && n.tagName && String(n.tagName).toLowerCase() === "button") allBtns.push(n);
    });
    var mailBtn = byId("bv2SendMailBtn");
    if (mailBtn) {
      var allowed = !state.busy && !!state.mailHeld && mailFormMatchesLock();
      var b = state.mailHeld ? Number(state.mailHeld.baseReadyCount || 0) : 0;
      if (allowed && b + mailTickCount() <= 0) allowed = false;
      mailBtn.disabled = !allowed;
    }
    // Disable run buttons while a foreground task is running (except Stop button):
    allBtns.forEach(function (bEl) {
      if (bEl.getAttribute("data-bv2-special") === "stopRun") return;
      if (bEl.id === "bv2SendMailBtn") return; // handled above
      if (bEl.getAttribute("data-bv2-run") || bEl.getAttribute("data-bv2-special")) {
        if (state.busy) bEl.disabled = true;
        else if (bEl.getAttribute("data-prev-disabled") === "1") bEl.disabled = true;
        else bEl.disabled = false;
      }
    });

    if (typeof state.form.mailProgram !== "undefined") {
      if (state.mailHeld && !mailFormMatchesLock()) setMiniNote("bv2MailSendHint", '<span class="bv2-badge bv2-badge-warn">Preview again</span>');
      else setMiniNote("bv2MailSendHint", mailSendHintText());
    }
    paintCreateModeHint();
  }

  function paintCreateModeHint() {
    var cr = state.lastPrev.cr;
    if (!cr) { setMiniNote("bv2CreateModeHint", ""); return; }
    setMiniNote("bv2CreateModeHint", '<span class="bv2-badge bv2-badge-muted">' + esc(cr.group || "ALL") + " · " + esc(cr.program || "ALL") + " · " + esc(cr.mode || "DRAFT") + "</span>");
  }

  function renderGuardStatusTexts() {}
  function restoreMainSlots() {
    if (!state.root) return;
    Object.keys(state.results).forEach(function (slot) {
      var box = byId("bv2Out_" + slot);
      if (box) {
        var saved = state.results[slot];
        box.innerHTML = resultHtml(saved.data, Object.assign({}, saved.meta || {}, { slot: slot }));
        box.style.display = box.innerHTML ? "block" : "none";
      }
    });
    updateActionButtonsState();
  }

  function putLocalMsg(slot, title, message, kind) {
    var res = { ok: false, title: title || "Notice", error: message || "", message: message || "" };
    state.results[slot] = { data: res, meta: { isLocalNotice: true } };
    var box = byId("bv2Out_" + slot);
    if (box) { box.innerHTML = resultHtml(res, { title: title, isPreview: false }); box.style.display = "block"; }
  }

  // Extract exact typed-confirm phrase mula sa server response o lock fallback:
  function extractPhrase(probe, fallbackPhrase) {
    if (probe && probe.expectTextForUi && typeof probe.expectTextForUi === "string") return probe.expectTextForUi;
    if (probe && probe.message) {
      var m1 = String(probe.message).match(/`([A-Z]+\s+\d+)`/);
      if (m1) return m1[1];
    }
    if (probe && probe.error) {
      var m2 = String(probe.error).match(/`([A-Z]+\s+\d+)`/);
      if (m2) return m2[1];
      var m3 = String(probe.error).match(/(TRASH\s+\d+|UPDATE\s+\d+|SEND\s+\d+)/);
      if (m3) return m3[1];
    }
    return fallbackPhrase || "";
  }

  // Generic flow para sa mga Apply na nangangailangan ng exact typed confirm (`SEND N`, `TRASH N`, `UPDATE N`):
  // 1) Magpapadala ng safe probe na WALANG `typedConfirm` → sinisiguro ng engine mismo na 0 mutations ( refusal always comes before work sa engine! ).
  // 2) Ipapa-type kay user ang exact phrase (`requireText` sa modal — disabled ang OK button hanggang exact match!).
  // 3) I-re-run ang action gamit ang `typedConfirm` at cursor auto-continue.
  // Generic flow for Apply actions requiring an exact typed confirm (`SEND N`, `TRASH N`, `UPDATE N`):
  // 1) Send a safe zero-mutation probe WITHOUT `typedConfirm` (with `dryRun: true` so even `dryRun`-driven
  //    handlers such as `actionGuardedTrash` treat the probe strictly as a preview!).
  // 2) Ask the user to type that exact phrase (`requireText` disables OK until exact match).
  // 3) Re-run the Apply action with `typedConfirm` (and explicit `dryRun: false`) + cursor auto-continue.
  function guardedApply(opts) {
    if (state.busy) return;
    syncFormFromRoot();
    var baseP = Object.assign({}, opts.baseParams || {});
    state.busy = true; // hold run buttons during probe:
    state.busyLabel = opts.label || "Checking confirmation";
    state.progressText = "Fetching the exact confirmation phrase from the server (zero writes / zero sends right now)...";
    paintProgress();
    updateActionButtonsState();

    // Probe = exact same baseParams (e.g. `selectedFailedRows`) BUT without `typedConfirm` and with `dryRun: true`:
    var probeP = Object.assign({}, baseP, { dryRun: true });
    callGs(opts.action, probeP).then(function (probe) {
      if (!state.active) { state.busy = false; return; }
      state.busy = false;
      paintProgress();
      updateActionButtonsState();

      var phrase = extractPhrase(probe, opts.fallbackPhrase || "");
      if (probe && probe.ok === false && !probe.needConfirmText && !(phrase && phrase !== opts.fallbackPhrase)) {
        storeResult(opts.slot, probe, { title: opts.title || "Cannot Apply Yet" });
        return;
      }
      if (!phrase) {
        putLocalMsg(opts.slot, opts.title || "Confirm needed", (probe && (probe.error || probe.message)) || "Could not get the confirmation phrase from the server.");
        return;
      }
      if (opts.blockZero !== false && / (?:0)$/.test(phrase)) {
        putLocalMsg(opts.slot, "0 items in the locked queue", opts.zeroMessage || ("The server computed **`" + phrase + "`** — which means **0** items would be processed right now (missing drafts/students are skipped or none are in the `ready` queue). Review the Preview above rather than running `" + phrase + "`!"));
        return;
      }
      confirmDialog({
        title: opts.title || "Confirm Action",
        requireText: phrase,
        okLabel: opts.okLabel || "Confirm & Run",
        danger: !!opts.danger,
        message: opts.message || (probe && (probe.error || probe.message)) || ("To continue, type exactly `" + phrase + "` in the box below.")
      }).then(function (okGo) {
        if (!okGo || !state.active) return;
        runAction({
          action: opts.action,
          slot: opts.slot,
          isPreview: false,
          isApply: true,
          label: opts.label || opts.action,
          params: Object.assign({}, baseP, { typedConfirm: phrase, dryRun: false })
        });
      });
    });
  }

  // ---------- Param builders galing sa `state.form` (100% based sa engine source!) ----------

  function buildPosterParams() {
    return {
      group: String(state.form.posterGroup || "ALL"),
      program: String(state.form.posterProgram || "CSA"),
      fromSource: state.form.posterFromSource === true
    };
  }
  function fbListParams() {
    return {
      group: String(state.form.stGroup || (state.opts && state.opts.activeBatch) || "CSA BATCH 18"),
      program: String(state.form.stProgram || (state.opts && state.opts.activeProgram) || "CSA"),
      fromSource: state.form.stFromSource === true
    };
  }
  function createPagesParams() {
    var pProg = String(state.form.createProgram || "ALL");
    return {
      group: String(state.form.createGroup || "ALL"),
      // `scopeFilterFn` (`07_create_qr.js` L45) ay gumagamit ng `programCodeOf(p.program)||up(p.program)`:
      // kaya kailangan I-CONVERT ang `"ALL"` papunta sa `""` (empty = no program filter), hindi literal `"ALL"`!
      program: (pProg && pProg !== "ALL") ? pProg : "",
      allowConsentOverride: state.form.allowConsentOverride === true,
      mode: state.form.createMode === "LIVE" ? "LIVE" : "DRAFT"
    };
  }
  function resultsCommonExtra(prefix, formMode, formAddMissing, formPassing) {
    return {
      program: state.form[prefix + "Program"] || "ALL",
      batch: state.form[prefix + "Batch"] || "ALL",
      passing: Number(state.form[formPassing]) || 75,
      mode: formMode === "all" ? "all" : "passers",
      addMissing: state.form[formAddMissing] === true
    };
  }
  function resultsLinkParams() {
    var base = resultsCommonExtra("res", state.form.resMode, "resAddMissing", "resPassing");
    if (state.form.resMethod === "file") {
      if (state.resFile) {
        base.fileBase64 = state.resFile.b64;
        base.fileName = state.resFile.name;
      }
    } else {
      base.link = String(state.form.resLink || "").trim();
    }
    return base;
  }
  function resultsTabParams() {
    return resultsCommonExtra("resTab", "passers", "resTabAddMissing", "resTabPassing");
  }
  function mailPreviewParams() {
    return {
      program: String(state.form.mailProgram || "CSA"),
      batch: String(state.form.mailBatch || "ALL")
    };
  }
  function buParams() {
    var src = String(state.form.buSource || "16ZF");
    var params = { source: src };
    var pProg = String(state.form.buProgram || "ACTIVE");
    var bVal = String(state.form.buBatch || "ALL");

    if (src === "16ZF") {
      if (pProg !== "ACTIVE") params.program = pProg;
      // Sa 16ZF source ay hindi ginagamit ng `parseFrom16zf` ang `batch` (program-based ang scope niya).
    } else if (src === "STUDENTS") {
      params.program = (pProg !== "ACTIVE") ? pProg : "";
      params.batch = (bVal && bVal !== "ALL") ? bVal : ""; // `parseFromStudentsPassers` `wB = text(p.batch)` → `""` = all batches!
      if (state.form.buAllWithCert === true) params.allWithCert = true;
    } else if (src === "BLOG UPDATES") {
      if (state.form.buModePending !== false) params.mode = "pending";
    }
    if (state.form.buNameSource === "16ZF") params.nameSource = "16ZF";
    params.cleanInnerName = state.form.buCleanInnerName !== false;
    params.cleanTitle = state.form.buCleanTitle !== false;
    params.syncStudents = state.form.buSyncStudents !== false;
    params.allowStuPhotoFallback = state.form.buAllowStuPhotoFallback === true;
    if (state.form.buPhotoFolderUrl && String(state.form.buPhotoFolderUrl).trim()) params.photoFolderUrl = String(state.form.buPhotoFolderUrl).trim();
    return params;
  }
  function datesParams() {
    var p = {};
    if (state.form.datesProgram && String(state.form.datesProgram).trim()) p.program = String(state.form.datesProgram).trim();
    if (state.form.datesBatch) p.batch = String(state.form.datesBatch); // explicit label o `"ALL"` (both supported by `planDatesTargets`)
    if (state.form.datesSince && String(state.form.datesSince).trim()) {
      p.since = String(state.form.datesSince).trim();
      if (state.form.datesValidUntil && String(state.form.datesValidUntil).trim()) p.validUntil = String(state.form.datesValidUntil).trim();
    }
    if (state.form.datesManualIds && String(state.form.datesManualIds).trim()) p.pageIdsText = String(state.form.datesManualIds).trim();
    return p;
  }
  function delFailParams() {
    var pp = String(state.form.delFailProgram || "ALL");
    return {
      group: String(state.form.delFailGroup || "ALL"),
      program: (pp && pp !== "ALL") ? pp : "", // `planDeleteFailed` uses `wantProg = p.program ? programCodeOf(p.program) : ""`
      allowDrafts: state.form.delFailAllowDrafts === true,
      allowMissingGrade: state.form.delFailAllowMissingGrade === true
    };
  }
  function certParamsFromForm() {
    var cp = String(state.form.certProgram || "ALL");
    var cb = String(state.form.certBatch || "ALL");
    // `computeCertPlan` (`12_phase6_misc.js` L11–12): `p.program` at `p.batch` ang binabasa (hindi `group` kapag meron `batch`) at HINDI tinatratong all ang `"ALL"` string!
    // Kaya kapag ALL → ipinapadala natin ay `""` (empty string) para malinis na `wP = ""` at `wB = ""`!
    return {
      program: (cp && cp !== "ALL") ? cp : "",
      batch: (cb && cb !== "ALL") ? cb : ""
    };
  }

  // ---------- Action dispatcher para sa bawat `data-bv2-run` button ----------
  var HANDLERS = {
    health: function () {
      runAction({
        action: "health", params: {}, slot: "sHealth", label: "Health Check", isPreview: true,
        afterDone: function (res) { if (res) loadOptions(true); }
      });
    },
    setupTabs: function () { runAction({ action: "setupTabs", params: {}, slot: "sTabs", label: "Setup V2 tabs" }); },
    loadRefs: function () { runAction({ action: "loadRefs", params: {}, slot: "sRefs", label: "Load 136 SCHOOLS & 127 COURSES" }); },
    syncSource: function () {
      runAction({
        action: "syncSource", params: {}, slot: "sSync", label: "Sync SOURCE & PROGRAM mirrors",
        afterDone: function (res) {
          if (res && res.ok !== false) {
            // Step 1 uploaded batches persist on V2 `EXAM LIST UPLOADS` — after `Sync` refreshes
            // V2 `PROGRAM` mirror from `18Rk`, put uploaded GROUPS rows back so the batch never disappears.
            callGs("reapplyExamList", {}).then(function () { loadOptions(true); });
          }
        }
      });
    },

    previewExamList: function () {
      if (!state.examFile || !state.examFile.base64) {
        putLocalMsg("exPrev", "Choose Examinee List File First", "Pick your pre-exam examinee list (`.xlsx` or `.csv`, e.g. `-EXAMLIST` with `FIRST NAME`, `LAST NAME`, `EMAIL ADDRESS`, `GROUPS`) in the file box above first, then click **Preview Examinee List**.");
        return;
      }
      state.lastPrev.exam = null;
      var params = examListCommonParams();
      runAction({
        action: "previewExamList", params: params, slot: "exPrev", label: "Previewing Examinee List (zero writes)", isPreview: true,
        afterDone: function (res) {
          if (res && res.ok !== false && res.previewHash) {
            state.lastPrev.exam = {
              previewHash: res.previewHash,
              inputKey: examInputKeyNow(),
              sheetName: res.sheetName || "",
              summary: res.summary || null
            };
            if (Array.isArray(res.sheets)) state.examSheets = res.sheets.slice();
            refreshExamSheetDropdownOnly();
            refreshExamBadgeNote("Previewed `" + (res.sheetName || "") + "` — ready to review and click Save Examinee List to V2.");
          } else {
            refreshExamBadgeNote("");
          }
        }
      });
    },

    applyExamList: function () {
      if (!state.examFile || !state.examFile.base64) {
        putLocalMsg("exApply", "No Examinee File Selected", "Pick your `.xlsx` or `.csv` examinee file above and click **Preview Examinee List** first.");
        return;
      }
      var lock = state.lastPrev.exam;
      if (!lock || !lock.previewHash) {
        putLocalMsg("exApply", "Preview First Before Saving", "Click **Preview Examinee List** above first — this lets you verify names, batches (`GROUPS`), program codes, and `SOURCE` registration matches (2X2, school, consent) before anything is written to V2.");
        return;
      }
      if (lock.inputKey !== examInputKeyNow()) {
        putLocalMsg("exApply", "Preview Again — Inputs Changed", "You changed the file, workbook tab, fallback program, batch/GROUPS, or exam date after your last Preview. Please click **Preview Examinee List** again so Save matches your exact reviewed list.");
        return;
      }
      var sm = lock.summary || {};
      var msg = "Save **" + (sm.totalRows || "these") + "** examinee(s) from tab **`" + (lock.sheetName || "") + "`** into **V2 `Blogger Auto V2` only** (" + (lock.summary ? (sm.batchesFound + " batch(es)") : "") + "):" +
        "\n\n• **`STUDENTS`** — add/update roster details; existing `PAGE ID`, `RESULT`, `GRADE`, `CERT NO.` kept." +
        "\n• **`PROGRAM` `GROUPS` (col D)** — puts this batch in every Group/Batch dropdown." +
        "\n• **`FOR POSTER`** — merged cleanly; existing `RESULT` (col Q) kept." +
        "\n• No external sheet is written to. Continue?";
      confirmDialog({ title: "Save Examinee List to V2 (Step 1)?", okLabel: "Save Examinee List to V2", message: msg }).then(function (yes) {
        if (!yes || !state.active) return;
        var params = examListCommonParams();
        params.previewHash = lock.previewHash;
        runAction({
          action: "applyExamList", params: params, slot: "exApply", label: "Saving examinee list to V2 (STUDENTS, PROGRAM GROUPS, FOR POSTER)", isPreview: false, isApply: true,
          afterDone: function (res) {
            if (res && res.ok !== false) loadOptions(true);
          }
        });
      });
    },

    reapplyExamList: function () {
      runAction({ action: "reapplyExamList", params: {}, slot: "exReapply", label: "Reapplying uploaded examinee GROUPS to V2 PROGRAM" });
    },
    downloadForPoster: function () {
      var b = String(state.form.fpDlBatch === undefined || state.form.fpDlBatch === null ? "ALL" : state.form.fpDlBatch).trim() || "ALL";
      runAction({
        action: "downloadForPoster", params: { batch: b }, slot: "fpDlOut",
        label: "Downloading FOR POSTER `.xlsx` from V2 (read-only, no sheet writes)", isPreview: false,
        afterDone: function (res) {
          if (res && res.ok !== false && res.isDownload && res.base64) {
            downloadBlob(res.base64, res.fileName, res.mimeType);
          }
        }
      });
    },
    refreshMaps: function () {
      runAction({ action: "refreshMaps", params: {}, slot: "sMaps", label: "Refresh V2 `maps` suggestions" });
    },

    previewPoster: function () {
      runAction({ action: "previewPoster", params: buildPosterParams(), slot: "pPrev", label: "Preview FOR POSTER", isPreview: true });
    },
    buildPoster: function () {
      var p = buildPosterParams();
      runAction({
        action: "buildPoster", params: p, slot: "pBuild", label: "Build FOR POSTER → V2", isPreview: false, isApply: true,
        resultMeta: { title: "Build FOR POSTER in V2" }
      });
    },
    buildThisWeek: function () {
      confirmDialog({
        title: "Build FOR POSTER (THIS WEEK)",
        message: "This writes to the **V2 `FOR POSTER (THIS WEEK)`** tab (cells A2:P will hold the students whose exam dates from V2 `SCHEDULE` fall in your date window — **16 columns A–P, no `RESULT` column**). External spreadsheets are not touched. Continue?"
      }).then(function (yes) {
        if (!yes) return;
        var pr = { days: Number(state.form.twDays) || 10 };
        if (state.form.twFromDate && String(state.form.twFromDate).trim()) pr.fromDate = String(state.form.twFromDate).trim();
        runAction({ action: "buildThisWeek", params: pr, slot: "pTw", label: "Build THIS WEEK poster → V2" });
      });
    },

    previewForBloggerList: function () {
      var p = fbListParams();
      runAction({
        action: "previewForBloggerList", params: p, slot: "stPrev", label: "Preview FOR BLOGGER list", isPreview: true,
        afterDone: function (res) {
          if (res && res.ok !== false) {
            state.lastPrev.fb = (res.scope && typeof res.scope === "object") ? Object.assign({}, res.scope) : Object.assign({}, p);
          }
        }
      });
    },
    applyForBloggerList: function () {
      var p = state.lastPrev.fb;
      if (!p) {
        putLocalMsg("stApply", "Preview first before Apply", "Click **Preview FOR BLOGGER List** first for the group/batch you want — Apply uses the exact settings from your Preview to write to V2 `STUDENTS` and V2 `FOR BLOGGER`.");
        return;
      }
      runAction({ action: "applyForBloggerList", params: Object.assign({}, p), slot: "stApply", label: "Writing FOR BLOGGER / STUDENTS to V2", isPreview: false, isApply: true });
    },
    syncPages: function () {
      var p = { group: String(state.form.syncGroup || "ALL") };
      if (state.form.syncProgram && state.form.syncProgram !== "ALL") p.program = String(state.form.syncProgram);
      runAction({ action: "syncPages", params: p, slot: "stSync", label: "Sync Pages from Blogger → V2" });
    },
    previewCreatePages: function () {
      var p = createPagesParams();
      runAction({
        action: "previewCreatePages", params: p, slot: "crPrev", label: "Preview Create Pages", isPreview: true,
        afterDone: function (res) {
          if (res && res.ok !== false) {
            state.lastPrev.cr = { group: p.group, program: p.program || "", allowConsentOverride: p.allowConsentOverride === true, mode: p.mode || "DRAFT" };
            paintCreateModeHint();
          }
        }
      });
    },
    createPages: function () {
      var cr = state.lastPrev.cr;
      if (!cr) {
        putLocalMsg("crApply", "Run Preview Create Pages first!", "Before creating any page on your blog, click **Preview Create Pages** above first to see the exact list (`willCreate`, students who already have pages and are skipped, and `HELD` students with missing consent / `DONT POST` flags!) and lock in the `mode` (`DRAFT` or `LIVE`) shown in that Preview.");
        return;
      }
      var p = Object.assign({}, cr);
      confirmDialog({
        title: "Confirm Create Blogger Pages (`" + (cr.mode || "DRAFT") + "`)",
        message: "The engine will create new Blogger pages only for the **new students** in your Preview scope: Group **`" + esc(cr.group) + "`**, Program **`" + esc(cr.program || "ALL") + "`**, mode **`" + esc(cr.mode) + "`** (`isDraft: " + (cr.mode === "LIVE" ? "false" : "true") + "`).\n\n- Students who already have a page (checked against all LIVE and DRAFT pages on the blog) will NOT get duplicates.\n- `HELD` and `DONT POST` students are not created.\n- New `PAGE ID`s are saved only to V2 `STUDENTS` and V2 `FOR BLOGGER` (never to `16ZF`!).",
        danger: cr.mode === "LIVE",
        okLabel: cr.mode === "LIVE" ? "Yes, Create LIVE Pages" : "Yes, Create DRAFT Pages"
      }).then(function (okGo) {
        if (!okGo || !state.active) return;
        runAction({ action: "createPages", params: p, slot: "crApply", label: "Creating " + cr.mode + " pages on Blogger", isPreview: false, isApply: true });
      });
    },

    previewQr: function () {
      runAction({ action: "previewQr", params: { group: String(state.form.qrGroup || "ALL") }, slot: "qrPrev", label: "Preview QR pool", isPreview: true });
    },
    createQr: function () {
      runAction({ action: "createQr", params: { group: String(state.form.qrGroup || "ALL") }, slot: "qrRun", label: "Generating & uploading 600×600 QRs to Drive", isPreview: false, isApply: true });
    },

    previewResults: function () {
      var p = resultsLinkParams();
      if (state.form.resMethod === "file" && !p.fileBase64) {
        putLocalMsg("rsPrev", "No file selected yet", "You chose **`.xlsx` / `.csv` file upload** mode — pick a file in the file picker box above first, or switch to **Google Sheet link** mode!");
        return;
      }
      if (state.form.resMethod !== "file" && !p.link) {
        putLocalMsg("rsPrev", "No link entered yet", "Paste the Google Sheet link or Spreadsheet ID of your results file into the text box (or switch to `.xlsx` file upload).");
        return;
      }
      runAction({
        action: "previewResultsLink", params: p, slot: "rsPrev", label: "Preview Results (link/file — memory only)", isPreview: true,
        afterDone: function (res) {
          if (res && res.ok !== false) state.lastPrev.rsLink = p; // Store exact previewed payload (incl. base64 in memory lang!)
        }
      });
    },
    importResults: function () {
      var p = state.lastPrev.rsLink ? Object.assign({}, state.lastPrev.rsLink) : null;
      if (!p) {
        putLocalMsg("rsImport", "Preview Results first", "Click **Preview Results** above first so you can see how many `PASSED`, `FAILED`, and cert numbers are in your file/link before saving them to V2 `STUDENTS`!");
        return;
      }
      if (p.mode === "all") {
        confirmDialog({
          title: "Confirm `all` Mode — type `ALL`",
          requireText: "ALL",
          danger: true,
          okLabel: "Save Results (`mode: all`)",
          message: "You selected **`mode: all`** — students in the selected program/batch scope who are **NOT in the result file** will be marked **`FAILED`** in V2 `STUDENTS` (`RANK` / `QUIZ` tabs are never used for failures!). To confirm you really want this, type **`ALL`**."
        }).then(function (yesAll) {
          if (!yesAll || !state.active) return;
          runAction({ action: "importResultsLink", params: Object.assign({}, p, { confirmAllText: "ALL" }), slot: "rsImport", label: "Importing results to V2 STUDENTS", isPreview: false, isApply: true });
        });
      } else {
        runAction({ action: "importResultsLink", params: p, slot: "rsImport", label: "Importing passers/results to V2 STUDENTS", isPreview: false, isApply: true });
      }
    },

    previewResultsTab: function () {
      var p = resultsTabParams();
      runAction({
        action: "previewResultsTab", params: p, slot: "rtPrev", label: "Preview from V2 RESULTS tab", isPreview: true,
        afterDone: function (res) { if (res && res.ok !== false) state.lastPrev.rsTab = Object.assign({}, p); }
      });
    },
    importResultsTab: function () {
      var p = state.lastPrev.rsTab || resultsTabParams();
      runAction({ action: "importResultsTab", params: p, slot: "rtImport", label: "Importing V2 RESULTS tab → STUDENTS", isPreview: false, isApply: true });
    },

    previewEmails: function () {
      var p = mailPreviewParams();
      runAction({
        action: "previewEmails", params: p, slot: "emPrev", label: "Preview Result Emails", isPreview: true,
        afterDone: function (res) {
          state.mailLockFormKey = (res && res.ok !== false && res.mailHeldForUi) ? (p.program + "|" + p.batch) : "";
          loadOptions(true);
          updateDynamicTexts();
        }
      });
    },

    previewBloggerUpdates: function () {
      var p = buParams();
      runAction({
        action: "previewBloggerUpdates", params: p, slot: "buPrev", label: "Preview Blogger Updates", isPreview: true,
        afterDone: function (res) {
          if (res && res.ok !== false) state.lastPrev.bu = Object.assign({}, p);
        }
      });
    },
    applyBloggerUpdates: function () {
      var p = state.lastPrev.bu;
      if (!p) {
        putLocalMsg("buRun", "Preview Blogger Updates first!", "The Apps Script needs an active `BV2_BU_LOCK` from `previewBloggerUpdates` (so Apply uses your exact Preview settings, not any dropdown changes made afterwards).");
        return;
      }
      confirmDialog({
        title: "Apply Blogger Updates (`publish=false`)",
        message: "Applies the updates from your last Preview to Blogger (`source`: **`" + esc(p.source || "16ZF") + "`**).\n\n• PUT body is only `{title, content}` with `publish=false` — URL slug and publish status never change.\n• `SINCE` / `VALID UNTIL` / `DATE OF MEMBERSHIP` are not touched.\n• Logo `5L3LOXc.png` is never replaced.\n• Student 2X2 photo fallback (`allowStuPhotoFallback`): **" + (p.allowStuPhotoFallback ? "ON (you ticked this in Preview)" : "OFF (default — not added if no other photo is found)") + "**.",
        okLabel: "Yes, Apply Blogger Updates"
      }).then(function (yesB) {
        if (!yesB || !state.active) return;
        runAction({ action: "applyBloggerUpdates", params: Object.assign({}, p), slot: "buRun", label: "Applying Blogger Updates to blog", isPreview: false, isApply: true });
      });
    },

    previewDates: function () {
      var p = datesParams();
      runAction({ action: "previewDates", params: p, slot: "dPrev", label: "Preview Dates (`getPage` read-only)", isPreview: true });
    },
    applyDates: function () {
      if (!state.datesLock) {
        putLocalMsg("dRun", "Preview Dates first", "Run `previewDates` first so Apps Script saves the exact locked `PAGE IDs` and target `SINCE` / `VALID UNTIL`. If Preview gave an error about `BLOG DATES`, type a `since` date in the box above or fill in the V2 `BLOG DATES` tab.");
        return;
      }
      guardedApply({
        action: "applyDates", slot: "dRun", title: "Confirm Dates Update on Locked Pages",
        fallbackPhrase: state.datesLock.phrase, label: "Applying locked SINCE / VALID UNTIL", okLabel: "Update Dates",
        message: "Applies locked `SINCE = " + (state.datesLock.since || "") + "` and `VALID UNTIL = " + (state.datesLock.until || "") + "` to the **" + state.datesLock.count + "** exact `PAGE ID`s from your last Dates Preview (using `?publish=false` — URL slug and all other page parts stay unchanged!)."
      });
    },

    previewDeleteFailed: function () {
      var p = delFailParams();
      runAction({ action: "previewDeleteFailed", params: p, slot: "fPrev", label: "Preview Phase 5 (`getPage` verification)", isPreview: true });
    },
    applyDeleteFailed: function () {
      if (!state.delFailLock) {
        putLocalMsg("fRun", "Preview Phase 5 first", "Run `previewDeleteFailed` above first to create a valid Phase 5 Preview lock before applying.");
        return;
      }
      guardedApply({
        action: "applyDeleteFailed", slot: "fRun", title: "Trash Locked FAILED Pages (HTML backup first)",
        fallbackPhrase: state.delFailLock.phrase, label: "Backing up HTML → Blogger Trash", okLabel: "Backup & Trash", danger: true,
        message: "What the engine does before trashing: **it saves the full `.html` backup of every page to your Google Drive folder `ACTI V2 Page Backups` first**. If backup for a page fails, that page is NOT deleted. LIVE pages are moved to **Blogger Trash (`useTrash=true`)**!" +
          (state.delFailLock.count === 0 ? "\n\n⚠️ Note: **0** pages are locked in your Preview — review the Preview summary above to see why no pages qualified." : "")
      });
    },

    previewGuardedTrash: function () {
      var ids = String(state.form.guardIdsText || "").trim();
      if (!ids) { putLocalMsg("gPrev", "No Page IDs entered", "Paste numeric Blogger Page IDs (18–19 digits — e.g. `7503347554170772155`), separated by newline, comma, or space."); return; }
      runAction({ action: "previewGuardedTrash", params: { pageIdsText: ids }, slot: "gPrev", label: "Verifying Page IDs (`getPage`)", isPreview: true });
    },
    applyGuardedTrash: function () {
      if (!state.guardLock) {
        putLocalMsg("gRun", "Preview Guarded Trash first", "Run `previewGuardedTrash` first so there is a locked target list before applying.");
        return;
      }
      guardedApply({
        action: "applyGuardedTrash", slot: "gRun", title: "Trash Locked LIVE Pages (`useTrash=true`)",
        fallbackPhrase: state.guardLock.phrase, label: "Moving LIVE pages to Blogger Trash", okLabel: "Move LIVE Pages to Trash", danger: true,
        message: "Moves **" + state.guardLock.count + "** locked **LIVE** page IDs from your Preview to **Blogger Trash (`useTrash=true`)** (DRAFTs and not-found IDs were already skipped by Preview and are never touched; this step does not save HTML backups to Drive — that is the `applyDeleteFailed` card above). Recoverable in Blogger Dashboard → Pages → Trash."
      });
    },

    certCheck: function () {
      var p = certParamsFromForm();
      runAction({
        action: "certCheck", params: p, slot: "cPrev", label: "Checking CERT NO. on V2 STUDENTS", isPreview: true,
        resultMeta: { lastCertScope: { program: p.program, batch: p.batch } }
      });
    },
    certExport: function () {
      if (!state.certUi || !Array.isArray(state.certUi.passers)) {
        putLocalMsg("cExport", "Run Cert Check first", "Click **Run Cert Check** above first so the list of passers with checkboxes appears — choose who goes into the `.xlsx` file there.");
        return;
      }
      var excluded = [], included = 0;
      state.certUi.passers.forEach(function (p) {
        if (state.certTicks[p.row]) included++; else excluded.push(Number(p.row));
      });
      if (!included) {
        putLocalMsg("cExport", "No passers ticked for export", "All passers in your list are currently unticked (this happens by default when rows are `FOR UPDATE` or missing `CERT NO.`). Fill in `CERT NO.` in V2 `STUDENTS` column AA or tick the specific passers you want to include, then click Download again!");
        return;
      }
      var p = {
        program: state.certUi.scope.program || "",
        batch: state.certUi.scope.batch || "",
        kind: state.form.certKind === "membership" ? "membership" : "certificate",
        excludeRows: excluded,
        confirmNameDiff: state.form.certConfirmDiff === true,
        fillForIdList: state.form.certFillForIdList === true
      };
      runAction({
        action: "certExport", params: p, slot: "cExport", label: "Building `.xlsx` file on Apps Script", isPreview: false,
        afterDone: function (res) {
          if (res && res.isDownload && res.base64) {
            downloadBlob(res.base64, res.fileName, res.mimeType);
          }
        }
      });
    },

    openRunLog: function () { runAction({ action: "openRunLog", params: {}, slot: "tlRunLog", label: "Loading RUN LOG" }); },
    pauseQueue: function () {
      runAction({
        action: "pauseQueue", params: {}, slot: "tlPause", label: "Pausing queue",
        afterDone: function (res) {
          if (state.opts && res && typeof res.paused === "boolean") state.opts.paused = res.paused;
          paintTopInfo();
          loadOptions(true);
        }
      });
    },
    resumeQueue: function () {
      runAction({
        action: "resumeQueue", params: {}, slot: "tlResume", label: "Resuming queue",
        afterDone: function (res) {
          if (state.opts && res && typeof res.paused === "boolean") state.opts.paused = res.paused;
          paintTopInfo();
          loadOptions(true);
        }
      });
    },
    readTab: function () {
      var p = {
        tab: String(state.form.viewerTab || "STUDENTS"),
        search: String(state.form.viewerSearch || ""),
        page: Math.max(0, Number(state.form.viewerPage) || 0)
      };
      runAction({ action: "readTab", params: p, slot: "tlTab", label: "Reading V2 tab `" + p.tab + "`" });
    }
  };

  // Background one-shot loaders on mount (hindi gumagamit ng `state.busy` para walang lock sa user buttons):
  function loadRunLogSilent() {
    return callGs("openRunLog", {}).then(function (res) {
      if (!state.active || !res) return;
      state.results.tlRunLog = { data: res, meta: { isPreview: true } };
      var box = byId("bv2Out_tlRunLog");
      if (box && !state.busy) { box.innerHTML = resultHtml(res, { slot: "tlRunLog", isPreview: true }); box.style.display = "block"; }
    });
  }

  // ---------- DOM event handling (naka-root delegation lang sa `state.root`, walang inline `onclick`!) ----------

  function closestByAttr(target, attr, boundary) {
    var cur = target;
    while (cur) {
      if (cur.getAttribute && cur.getAttribute(attr) !== null && cur.getAttribute(attr) !== undefined) return cur;
      if (cur === boundary) break;
      cur = cur.parentNode;
    }
    return null;
  }

  function syncFormFromRoot() {
    if (!state.root) return;
    walkNodes(state.root, function (n) {
      if (n && n.getAttribute) {
        var f = n.getAttribute("data-bv2-f");
        if (f) syncField(n, false);
      }
    });
  }

  function syncField(el, afterChange) {
    var f = el.getAttribute && el.getAttribute("data-bv2-f");
    if (!f) return;
    if (afterChange) { if (!state.formTouched) state.formTouched = {}; state.formTouched[f] = true; }
    var t = String(el.type || el.tagName || "").toLowerCase();
    if (t === "checkbox") state.form[f] = !!el.checked;
    else if (t === "radio") { if (el.checked) state.form[f] = el.value; }
    else state.form[f] = el.value;

    if (afterChange) {
      if (f === "etPasSubj" || f === "etPasBody" || f === "etFailSubj" || f === "etFailBody") state.emailTpl.lastField = f;
      if (f === "etProgPick") { loadProgramFieldsToForm(state.form.etProgPick); paintEmailTplArea(true); return; }
      if (f === "etInstPick") { loadInstituteFieldsToForm(state.form.etInstPick); paintEmailTplArea(true); return; }
    }

    if (afterChange) {
      // Update radio button wrapper `.active` class in its parent `.bv2-radio-box`:
      if (t === "radio" && el.parentNode && el.parentNode.parentNode) {
        var box = el.parentNode.parentNode, kids = box.children || [];
        for (var i = 0; i < kids.length; i++) {
          var isMine = (kids[i] === el.parentNode);
          var cn = String(kids[i].className || "").replace(/\s*\bactive\b/g, "").replace(/\s+/g, " ").trim();
          kids[i].className = isMine ? (cn ? cn + " active" : "active") : cn;
        }
      }
      if (f === "resMethod") {
        var lr = byId("bv2ResLinkRow"), fr = byId("bv2ResFileRow");
        var isFile = state.form.resMethod === "file";
        if (lr && lr.style) lr.style.display = isFile ? "none" : "";
        if (fr && fr.style) fr.style.display = isFile ? "" : "none";
      }
      if (f === "mailProgram" || f === "mailBatch") {
        paintMailChips();
      }
      updateActionButtonsState();
    }
  }

  function handleMailRowTick(el) {
    var rn = Number(el.getAttribute("data-bv2-mailrow"));
    if (!isFinite(rn)) return;
    state.mailTicks[rn] = !!el.checked;
    var sm = byId("bv2MailTickSummary");
    if (sm) sm.textContent = mailTickSummaryText();
    updateActionButtonsState();
  }
  function handleCertRowTick(el) {
    var rn = Number(el.getAttribute("data-bv2-certrow"));
    if (!isFinite(rn)) return;
    state.certTicks[rn] = !!el.checked;
    var cn = byId("bv2CertCountNote");
    if (cn) cn.textContent = certCountText();
  }

  function handleFilePick(el) {
    var fList = el && el.files;
    var file = fList && fList[0];
    var note = byId("bv2ResFileNote");
    if (!file) return;
    var size = Number(file.size) || 0;
    if (size > MAX_UPLOAD_BYTES) {
      state.resFile = null;
      var mb = (size / (1024 * 1024)).toFixed(2);
      if (note) { note.innerHTML = '<span class="bv2-badge bv2-badge-bad">' + esc(mb) + " MB &gt; 2.5 MB — use Sheet link</span>"; note.style.display = "block"; }
      try { el.value = ""; } catch (_) {}
      return;
    }
    if (typeof FileReader === "undefined" && !(global && global.FileReader)) {
      if (note) { note.textContent = "Use Sheet link (no FileReader)"; note.style.display = "block"; }
      return;
    }
    var FR = global.FileReader || FileReader;
    var reader = new FR();
    reader.onload = function () {
      if (!state.active) return;
      var out = String(reader.result || "");
      var comma = out.indexOf(",");
      state.resFile = { name: String(file.name || "results.xlsx"), b64: comma >= 0 ? out.slice(comma + 1) : out };
      if (note) { note.innerHTML = resFileNoteText(); note.style.display = "block"; }
    };
    reader.onerror = function () {
      state.resFile = null;
      if (note) { note.innerHTML = '<span class="bv2-badge bv2-badge-bad">Read failed — use Sheet link</span>'; note.style.display = "block"; }
    };
    try { reader.readAsDataURL(file); } catch (_) {
      if (note) { note.textContent = "Read failed — use Sheet link"; note.style.display = "block"; }
    }
  }

  // ---------------- Step 1 Examinee Upload client helpers ----------------
  function examFileBadgeText() {
    if (!state.examFile) return "";
    var kb = Math.round((Number(state.examFile.size) || (state.examFile.base64.length * 0.75)) / 1024);
    return '<span class="bv2-badge bv2-badge-ok">' + esc(state.examFile.filename) + " (~" + kb + " KB)</span>";
  }
  function refreshExamBadgeNote(extraHtml) {
    var html = examFileBadgeText();
    if (extraHtml) html += (html ? " " : "") + '<span class="bv2-badge bv2-badge-muted">' + extraHtml + "</span>";
    setMiniNote("bv2ExamFileBadge", html);
  }
  function examListCommonParams() {
    var p = {
      file: { filename: (state.examFile && state.examFile.filename) || "examinees.xlsx", base64: (state.examFile && state.examFile.base64) || "" },
      program: String(state.form.examUpProgram || "").trim(),
      batch: String(state.form.examUpBatch || "").trim(),
      examDate: String(state.form.examUpDate || "").trim()
    };
    if (String(state.form.examUpSheet || "").trim()) p.sheetName = String(state.form.examUpSheet).trim();
    return p;
  }
  function examInputKeyNow() {
    return JSON.stringify([
      state.examFile ? String(state.examFile.filename || "") : "",
      state.examFile ? String(state.examFile.size || 0) : 0,
      state.examFile ? String(state.examFile.base64 || "").slice(-96) : "",
      String(state.form.examUpProgram || "").trim().toUpperCase(),
      String(state.form.examUpBatch || "").trim().toUpperCase(),
      String(state.form.examUpDate || "").trim(),
      String(state.form.examUpSheet || "").trim()
    ]);
  }
  function refreshExamSheetDropdownOnly() {
    if (!state.root) return;
    var sel = null;
    walkNodes(state.root, function (n) {
      if (!sel && n.getAttribute && n.getAttribute("data-bv2-f") === "examUpSheet") sel = n;
    });
    if (!sel) return;
    var cur = String(state.form.examUpSheet || "");
    var items = [{ value: "", label: "Auto — pick -EXAMLIST / examinee name tab (never PASSED or QUIZ grids)" }].concat((state.examSheets || []).map(function (sn) { return { value: String(sn), label: String(sn) }; }));
    var foundCur = items.some(function (o) { return o.value === cur; });
    if (!foundCur) items.push({ value: cur, label: cur });
    var h = "";
    items.forEach(function (o) { h += '<option value="' + esc(o.value) + '"' + (o.value === cur ? " selected" : "") + ">" + esc(o.label) + "</option>"; });
    sel.innerHTML = h;
  }

  function handleExamFilePick(el) {
    var fList = el && el.files;
    var file = fList && fList[0];
    if (!file) return;
    var size = Number(file.size) || 0;
    state.lastPrev.exam = null;
    if (size > MAX_UPLOAD_BYTES) {
      state.examFile = null;
      var mb = (size / (1024 * 1024)).toFixed(2);
      setMiniNote("bv2ExamFileBadge", '<span class="bv2-badge bv2-badge-bad">' + esc(mb) + " MB is larger than the 2.5 MB limit — save as `.csv` or split by batch and pick again</span>");
      try { el.value = ""; } catch (_) {}
      return;
    }
    if (typeof FileReader === "undefined") {
      setMiniNote("bv2ExamFileBadge", '<span class="bv2-badge bv2-badge-bad">Browser file reader unavailable</span>');
      return;
    }
    var FR = (typeof window !== "undefined" && window.FileReader) ? window.FileReader : FileReader;
    var reader = new FR();
    reader.onload = function () {
      if (!state.active) return;
      var out = String(reader.result || "");
      var comma = out.indexOf(",");
      var b64 = comma >= 0 ? out.slice(comma + 1) : out;
      state.examFile = { filename: String(file.name || "examinees.xlsx"), base64: b64, size: size || Math.round(b64.length * 0.75) };
      state.examSheets = [];
      state.lastPrev.exam = null;
      state.form.examUpSheet = "";
      walkNodes(state.root, function (n) { if (n.getAttribute && n.getAttribute("data-bv2-f") === "examUpSheet") n.value = ""; });
      refreshExamSheetDropdownOnly();
      refreshExamBadgeNote("");
    };
    reader.onerror = function () {
      state.examFile = null;
      setMiniNote("bv2ExamFileBadge", '<span class="bv2-badge bv2-badge-bad">Could not read that file — please pick it again</span>');
    };
    try { reader.readAsDataURL(file); } catch (_) {
      state.examFile = null;
      setMiniNote("bv2ExamFileBadge", '<span class="bv2-badge bv2-badge-bad">Could not read that file</span>');
    }
  }

  function insertPlaceholderToken(tok) {
    if (!state.emailTpl.open) state.emailTpl.open = true;
    if (state.emailTpl.tab !== "templates") { state.emailTpl.tab = "templates"; paintEmailTplArea(); }
    var fieldKeys = ["etPasSubj", "etPasBody", "etFailSubj", "etFailBody"];
    var targetField = (state.emailTpl.lastField && fieldKeys.indexOf(state.emailTpl.lastField) >= 0) ? state.emailTpl.lastField : "etPasBody";
    // Prefer the input/textarea element with real cursor selection if available:
    var elNode = null;
    if (state.root) walkNodes(state.root, function (n) { if (!elNode && n.getAttribute && n.getAttribute("data-bv2-f") === targetField) elNode = n; });
    var curVal = String(state.form[targetField] === undefined || state.form[targetField] === null ? "" : state.form[targetField]);
    var nextVal;
    if (elNode && typeof elNode.selectionStart === "number" && elNode.selectionStart >= 0 && elNode.selectionStart <= curVal.length) {
      var sPos = elNode.selectionStart, ePos = (typeof elNode.selectionEnd === "number") ? elNode.selectionEnd : sPos;
      nextVal = curVal.slice(0, sPos) + tok + curVal.slice(ePos);
    } else {
      nextVal = curVal + (curVal && curVal.slice(-1) !== " " ? " " : "") + tok;
    }
    state.form[targetField] = nextVal;
    if (elNode) elNode.value = nextVal;
  }

  // ---------- `▶ Start Here` guided walkthrough (OFF by default on mount) ----------
  function guideButtonsMatching(areaEl, target) {
    var found = [];
    if (!areaEl || !target) return found;
    walkNodes(areaEl, function (n) {
      if (!n || !n.getAttribute || String(n.tagName || "").toLowerCase() !== "button") return;
      if (typeof target === "string") {
        if (n.getAttribute("data-bv2-run") === target) found.push(n);
      } else if (target.openTab) {
        if (n.getAttribute("data-bv2-open-tab") === target.openTab) found.push(n);
      } else if (target.special) {
        if (n.getAttribute("data-bv2-special") === target.special) found.push(n);
      }
    });
    return found;
  }

  function setGuideHighlight(el, on) {
    if (!el) return;
    var parts = String(el.className || "").split(/\s+/).filter(function (c) { return c && c !== "bv2-guide-hl"; });
    if (on) parts.push("bv2-guide-hl");
    var next = parts.join(" ");
    el.className = next;
    if (el.setAttribute) el.setAttribute("class", next);
  }

  function paintGuide(doScroll) {
    if (!state.root) return;
    walkNodes(state.root, function (n) {
      if (n && n.className && String(n.className).indexOf("bv2-guide-hl") >= 0) setGuideHighlight(n, false);
    });
    var startBtn = byId("bv2StartGuideBtn");
    if (startBtn) startBtn.setAttribute("aria-expanded", state.guideOn ? "true" : "false");
    var bar = byId("bv2GuideBar");
    if (!bar) return;
    if (!state.guideOn) {
      bar.innerHTML = "";
      bar.style.display = "none";
      return;
    }
    var idx = Math.max(0, Math.min(GUIDE_STEPS.length - 1, Number(state.guideIdx) || 0));
    state.guideIdx = idx;
    var st = GUIDE_STEPS[idx], total = GUIDE_STEPS.length, isLast = idx === total - 1;
    bar.innerHTML =
      '<div class="bv2-guide-topline">' +
        '<span class="bv2-guide-badge">Step ' + (idx + 1) + " of " + total + "</span>" +
        '<strong class="bv2-guide-title">' + esc(st.title) + "</strong>" +
      "</div>" +
      '<div class="bv2-guide-text">' + esc(st.text) + "</div>" +
      '<div class="bv2-guide-btns">' +
        '<button type="button" class="btn-bv2-sec bv2-guide-small" data-bv2-guide="prev"' + (idx === 0 ? " disabled" : "") + ">← Back</button>" +
        '<button type="button" class="btn-bv2-main bv2-guide-small" data-bv2-guide="next">' + (isLast ? "Done ✓" : "Next →") + "</button>" +
        '<button type="button" class="btn-bv2-sec bv2-guide-small" data-bv2-guide="close" title="Close guide">Close ✕</button>' +
      "</div>";
    bar.style.display = "block";

    var mainArea = byId("bv2MainArea"), firstBtn = null;
    if (mainArea && state.view === st.view) {
      (st.targets || []).forEach(function (t) {
        var els = guideButtonsMatching(mainArea, t);
        els.forEach(function (el) { setGuideHighlight(el, true); if (!firstBtn) firstBtn = el; });
      });
    }
    if (doScroll && firstBtn && typeof firstBtn.scrollIntoView === "function") {
      try { firstBtn.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_) {}
    }
  }

  function goGuideStep(i, doScroll) {
    state.guideOn = true;
    state.guideIdx = Math.max(0, Math.min(GUIDE_STEPS.length - 1, Number(i) || 0));
    var st = GUIDE_STEPS[state.guideIdx];
    if (state.view !== st.view) switchView(st.view);
    paintGuide(doScroll === true);
  }

  function notifyGuideDone() {
    notify("Guide finished — all 12 main steps covered! Extra tabs only when needed: **Blogger Updates** (fix photo/name on pages), **Blog Dates** (renewal dates), **Phase 5 Trash** (trash failed pages).", "info");
    var stamp = Date.now();
    state.lastGuideFlash = stamp;
    setTimeout(function () {
      if (!state.active || state.lastGuideFlash !== stamp) return;
      var b = byId("bv2Flash");
      if (b) b.innerHTML = "";
    }, 12000);
  }

  function switchView(key) {
    if (!TABS.some(function (t) { return t.key === key; })) return;
    syncFormFromRoot();
    state.view = key;
    if (!state.emailTpl) state.emailTpl = { open: false, tab: "templates", loading: false, loaded: false, loadError: "", placeholders: [], programs: [], institutes: [], readiness: [], instituteReady: {} };
    state.emailTpl.open = false; // every tab switch returns to clean Button-First idle HTML
    if (state.root) {
      // Update tab strip `.active` classes:
      var tabs = [];
      walkNodes(state.root, function (n) {
        if (n && n.getAttribute && n.getAttribute("data-bv2-view") && n.className && String(n.className).indexOf("bv2-tab") >= 0) tabs.push(n);
      });
      tabs.forEach(function (tb) {
        var active = tb.getAttribute("data-bv2-view") === key;
        var c = String(tb.className || "").replace(/\s*\bactive\b/g, "").replace(/\s+/g, " ").trim();
        tb.className = active ? (c ? c + " active" : "active") : c;
      });
      var area = byId("bv2MainArea");
      if (area) {
        area.innerHTML = tabContentHtml(key);
        restoreMainSlots();
      }
      paintGuide(false);
    }
  }

  function onRootClick(e) {
    if (!state.active) return;
    var target = e && e.target ? e.target : null;
    if (!target || !state.root) return;

    if (target.getAttribute) {
      var tfClick = target.getAttribute("data-bv2-f");
      if (tfClick === "etPasSubj" || tfClick === "etPasBody" || tfClick === "etFailSubj" || tfClick === "etFailBody") state.emailTpl.lastField = tfClick;
    }

    // 0. Details icon (`ⓘ`) — shows instructions ONLY inside a popup on demand:
    var helpBtn = closestByAttr(target, "data-bv2-help-card", state.root);
    if (helpBtn) {
      if (e.preventDefault) e.preventDefault();
      var info = CARD_HELP[Number(helpBtn.getAttribute("data-bv2-help-card"))];
      if (info) {
        var body = info.desc || "";
        if (info.title === "Blogger Updates") body += "\n\n---\n\n" + buSourceNoteText();
        confirmDialog({ infoOnly: true, title: info.title, okLabel: "Close", message: body });
      }
      return;
    }

    // Guided walkthrough controls (`← Back`, `Next →` / `Done ✓`, `Close ✕`):
    var guideBtn = closestByAttr(target, "data-bv2-guide", state.root);
    if (guideBtn) {
      if (e.preventDefault) e.preventDefault();
      if (guideBtn.disabled) return;
      var gAct = guideBtn.getAttribute("data-bv2-guide");
      if (gAct === "next") {
        if (state.guideIdx >= GUIDE_STEPS.length - 1) {
          state.guideOn = false;
          paintGuide(false);
          notifyGuideDone();
        } else {
          goGuideStep(state.guideIdx + 1, true);
        }
      } else if (gAct === "prev") {
        goGuideStep(Math.max(0, state.guideIdx - 1), true);
      } else if (gAct === "close") {
        state.guideOn = false;
        paintGuide(false);
      }
      return;
    }

    // Email Setup Editor sub-tabs (`Templates` / `Programs` / `Institutes`):
    var etTabBtn = closestByAttr(target, "data-email-tpl-tab", state.root);
    if (etTabBtn) {
      if (e.preventDefault) e.preventDefault();
      syncFormFromRoot();
      state.emailTpl.tab = etTabBtn.getAttribute("data-email-tpl-tab") || "templates";
      if (state.emailTpl.tab !== "templates") state.emailTpl.open = true;
      paintEmailTplArea();
      return;
    }

    // Placeholder chip click -> inserts `[Name]` etc. into the active Subject/Body textarea:
    var chipBtn = closestByAttr(target, "data-bv2-email-chip", state.root);
    if (chipBtn) {
      if (e.preventDefault) e.preventDefault();
      insertPlaceholderToken(chipBtn.getAttribute("data-bv2-email-chip") || "[Name]");
      return;
    }

    // A. Tab switch (when guide is open and user clicks a guided tab by hand, point the guide at that tab's first step):
    var tabBtn = closestByAttr(target, "data-bv2-view", state.root);
    if (tabBtn) {
      if (e.preventDefault) e.preventDefault();
      var manualView = tabBtn.getAttribute("data-bv2-view");
      if (state.guideOn) {
        for (var gi = 0; gi < GUIDE_STEPS.length; gi++) {
          if (GUIDE_STEPS[gi].view === manualView) { state.guideIdx = gi; break; }
        }
      }
      switchView(manualView);
      return;
    }

    // B. Direct run button
    var runBtn = closestByAttr(target, "data-bv2-run", state.root);
    if (runBtn) {
      if (e.preventDefault) e.preventDefault();
      if (runBtn.disabled || state.busy) return;
      syncFormFromRoot();
      var key = runBtn.getAttribute("data-bv2-run");
      var fn = HANDLERS[key];
      if (fn) fn();
      return;
    }

    // C. Special buttons
    var spBtn = closestByAttr(target, "data-bv2-special", state.root);
    if (spBtn) {
      if (e.preventDefault) e.preventDefault();
      var sp = spBtn.getAttribute("data-bv2-special");
      if (sp === "sendEmails") {
        if (spBtn.disabled || state.busy || !mailFormMatchesLock()) return;
        var selRows = [];
        (state.mailHeld.held || []).forEach(function (h) { if (state.mailTicks[h.row]) selRows.push(Number(h.row)); });
        guardedApply({
          action: "sendEmails", slot: "emSend", title: "Confirm Sending Result Emails",
          label: "Sending emails via MailApp", okLabel: "Send Emails Now", danger: false,
          baseParams: { selectedFailedRows: selRows },
          zeroMessage: "The exact phrase from the server is `SEND 0` — meaning 0 emails are ready to send right now (`HELD` FAILED students you did not tick and `BLOCKED` students missing details are NOT in the send queue). Fill in the missing details in `EMAIL PROGRAMS` / `EMAIL INSTITUTES` or tick specific FAILED students and run Preview again.",
          message: "Apps Script will send via `MailApp` the ready emails in your last Preview lock (ready `PASSED` emails + only the specific `FAILED` students you personally ticked below). `BLOCKED` students missing `EMAIL PROGRAMS` / `EMAIL INSTITUTES` details (for example `CFAS` / `QB&XA` if not yet set up) are never included in the count or sent.",
        });
        return;
      }
      if (sp === "startGuide") {
        goGuideStep(0, true);
        return;
      }
      if (sp === "reloadOptions") {
        loadOptions(false);
        return;
      }
      if (sp === "goExamUpload") {
        if (state.view !== "setup") switchView("setup");
        var fiInput = byId("bv2ExamFileInput");
        if (fiInput && typeof fiInput.scrollIntoView === "function") {
          try { fiInput.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_) {}
        }
        if (fiInput && typeof fiInput.focus === "function") { try { fiInput.focus(); } catch (_) {} }
        return;
      }
      if (sp === "openEmailTpl" || sp === "reloadEmailTpl") {
        if (state.view !== "emails") switchView("emails");
        if (sp === "reloadEmailTpl" || !state.emailTpl.tab) state.emailTpl.tab = sp === "openEmailTpl" && !state.emailTpl.open ? "templates" : (state.emailTpl.tab || "templates");
        state.emailTpl.open = true;
        loadEmailSetupIntoEditor();
        return;
      }
      if (sp === "closeEmailTpl") {
        state.emailTpl.open = false;
        paintEmailTplArea();
        return;
      }
      if (sp === "saveEmailTpl") {
        syncFormFromRoot();
        var pS = String(state.form.etPasSubj || "").trim(), pB = String(state.form.etPasBody || "").replace(/\r\n/g, "\n").trim();
        var fS = String(state.form.etFailSubj || "").trim(), fB = String(state.form.etFailBody || "").replace(/\r\n/g, "\n").trim();
        var emptyErrs = [];
        if (!pS || !pB) emptyErrs.push("PASSED Subject and Body cannot be empty.");
        if (!fS || !fB) emptyErrs.push("FAILED Subject and Body cannot be empty.");
        if (emptyErrs.length) { putLocalMsg("emTpl", "Email Templates Not Saved", emptyErrs.join(" ")); return; }
        var tokWarns = localTemplateTokenWarnings(pS, pB, fS, fB);
        if (tokWarns.length) {
          putLocalMsg("emTpl", "Stop — Invalid `[...]` Tokens (Nothing Saved)", tokWarns.join("\n\n") + "\n\nValid placeholders are ONLY the 18 chips above (`[Name]`, `[First Name]`, `[Grade]`, `[Exam Date]`, `[Result]`, `[Program]`, `[Program Name]`, `[Exam Name]`, `[Designation]`, `[Forms Link]`, `[Membership Email]`, `[Application Subject]`, `[FB Group]`, `[Institute]`, `[Institute Name]`, `[Bank Name]`, `[Account Name]`, `[Account Number]`). Fix the text and click **Save Email Templates** again.");
          return;
        }
        confirmDialog({
          title: "Save PASSED & FAILED Email Templates?",
          okLabel: "Save Email Templates",
          message: "This writes directly to V2 **`EMAIL TEMPLATE`** (`SUBJECT` in col B, `BODY` in col C — the exact cells Preview Emails and Send Emails read). Never Supabase, never a Google Doc, never the old V1 `EMAIL TEMPLATES` tab.\n\nContinue?"
        }).then(function (yes) {
          if (!yes || !state.active) return;
          runAction({
            action: "emailTemplateSave",
            params: { passed: { subject: pS, body: pB }, failed: { subject: fS, body: fB } },
            slot: "emTpl", label: "Saving PASSED & FAILED templates into V2 EMAIL TEMPLATE", isPreview: false, isApply: true,
            afterDone: function (res) {
              if (res && res.ok !== false && res.templates) {
                if (res.templates.PASSED) { state.form.etPasSubj = res.templates.PASSED.subject || ""; state.form.etPasBody = res.templates.PASSED.body || ""; }
                if (res.templates.FAILED) { state.form.etFailSubj = res.templates.FAILED.subject || ""; state.form.etFailBody = res.templates.FAILED.body || ""; }
              }
            }
          });
        });
        return;
      }
      if (sp === "saveEmailProgram") {
        syncFormFromRoot();
        var objP = { program: String(state.form.epProgram || state.form.etProgPick || "").trim().toUpperCase() };
        EP_UI_FIELDS.slice(1).forEach(function (fm) { objP[fm.k] = String(state.form[fm.f] === undefined || state.form[fm.f] === null ? "" : state.form[fm.f]); });
        objP.program = objP.program || String(state.form.etProgPick || "");
        if (!objP.program) { putLocalMsg("emProg", "Program Code Required", "Choose or enter a program code like `CFAS` or `QB&XA`."); return; }
        runAction({
          action: "emailProgramSave", params: { program: objP }, slot: "emProg",
          label: "Saving EMAIL PROGRAMS for `" + objP.program + "` to V2", isPreview: false, isApply: true,
          afterDone: function (res) {
            if (res && res.ok !== false && res.program) {
              var codeSaved = String(res.program.program || objP.program).toUpperCase();
              var updatedList = [], foundIdx = -1;
              (state.emailTpl.programs || []).forEach(function (o) { if (String(o.program || "").toUpperCase() === codeSaved) foundIdx = updatedList.length; updatedList.push(o); });
              if (foundIdx >= 0) updatedList[foundIdx] = res.program; else updatedList.push(res.program);
              state.emailTpl.programs = updatedList;
              loadOptions(true);
            }
          }
        });
        return;
      }
      if (sp === "saveEmailInstitute") {
        syncFormFromRoot();
        var objI = {};
        EI_UI_FIELDS.forEach(function (fm) { objI[fm.k] = String(state.form[fm.f] === undefined || state.form[fm.f] === null ? "" : state.form[fm.f]); });
        objI.institute = String(objI.institute || "").trim().toUpperCase();
        if (!objI.institute) { putLocalMsg("emInst", "Institute Code Required", "Type a short Institute code in the first box (like `NCBI`) — programs link to it via `INSTITUTE` in `EMAIL PROGRAMS`."); return; }
        runAction({
          action: "emailInstituteSave", params: { institute: objI }, slot: "emInst",
          label: "Saving EMAIL INSTITUTES for `" + objI.institute + "` to V2", isPreview: false, isApply: true,
          afterDone: function (res) {
            if (res && res.ok !== false && res.institute) {
              var instSaved = String(res.institute.institute || objI.institute).toUpperCase();
              var il = (state.emailTpl.institutes || []).filter(function (o) { return String(o.institute || "").toUpperCase() !== instSaved; });
              il.push(res.institute);
              state.emailTpl.institutes = il;
              state.form.etInstPick = instSaved;
              state.emailTpl.tab = "institutes";
              paintEmailTplArea(true);
            }
          }
        });
        return;
      }
      if (sp === "stopRun") {
        state.cancelRun = true;
        var sub = byId("bv2ProgressSub");
        if (sub) sub.textContent = "Will stop after the current chunk finishes (will not auto-continue)...";
        return;
      }
      if (sp === "scrollRunLog") {
        var rBtn = byId("bv2ToolsArea");
        var runBox = byId("bv2Out_tlRunLog");
        var targetBox = runBox || rBtn;
        loadRunLogSilent();
        if (targetBox && typeof targetBox.scrollIntoView === "function") {
          try { targetBox.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (_) {}
        }
        return;
      }
    }

    // D. Open V2 tab shortcut (`data-bv2-open-tab="..."`)
    var otBtn = closestByAttr(target, "data-bv2-open-tab", state.root);
    if (otBtn) {
      if (e.preventDefault) e.preventDefault();
      var tn = otBtn.getAttribute("data-bv2-open-tab");
      state.form.viewerTab = tn;
      state.form.viewerSearch = "";
      state.form.viewerPage = 0;
      walkNodes(state.root, function (n) {
        if (n && n.getAttribute && n.getAttribute("data-bv2-f") === "viewerTab") n.value = tn;
        if (n && n.getAttribute && n.getAttribute("data-bv2-f") === "viewerSearch") n.value = "";
      });
      HANDLERS.readTab();
      var taArea = byId("bv2ToolsArea");
      if (taArea && typeof taArea.scrollIntoView === "function") {
        try { taArea.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (_) {}
      }
      return;
    }

    // E. Email program chip picker (`data-bv2-pick-mailprog`)
    var mpChip = closestByAttr(target, "data-bv2-pick-mailprog", state.root);
    if (mpChip) {
      if (e.preventDefault) e.preventDefault();
      var code = mpChip.getAttribute("data-bv2-pick-mailprog");
      state.form.mailProgram = code;
      if (!state.formTouched) state.formTouched = {};
      state.formTouched.mailProgram = true;
      walkNodes(state.root, function (n) {
        if (n && n.getAttribute && n.getAttribute("data-bv2-f") === "mailProgram") n.value = code;
      });
      paintMailChips();
      updateActionButtonsState();
      return;
    }

    // F. Generic `data-bv2` small controls (galing sa `resultHtml` buttons: Prev/Next/readTab cert ticks/redownload):
    var genBtn = closestByAttr(target, "data-bv2", state.root);
    if (genBtn) {
      var gv = genBtn.getAttribute("data-bv2");
      if (!gv) return;
      if (e.preventDefault) e.preventDefault();
      if (genBtn.disabled) return;
      if (gv === "certTickAllReady") {
        (state.certUi && state.certUi.passers || []).forEach(function (p) { state.certTicks[p.row] = !p.hasMissing; });
        walkNodes(state.root, function (n) {
          if (n && n.getAttribute) {
            var rr = n.getAttribute("data-bv2-certrow");
            if (rr !== null && rr !== undefined) n.checked = state.certTicks[Number(rr)] === true;
          }
        });
        var cnt = byId("bv2CertCountNote"); if (cnt) cnt.textContent = certCountText();
      } else if (gv === "certTickNone") {
        state.certTicks = {};
        walkNodes(state.root, function (n) {
          if (n && n.getAttribute && n.getAttribute("data-bv2-certrow") !== null) n.checked = false;
        });
        var cnt2 = byId("bv2CertCountNote"); if (cnt2) cnt2.textContent = certCountText();
      } else if (gv === "tabPrev") {
        state.form.viewerPage = Math.max(0, (Number(state.form.viewerPage) || 0) - 1);
        HANDLERS.readTab();
      } else if (gv === "tabNext") {
        state.form.viewerPage = (Number(state.form.viewerPage) || 0) + 1;
        HANDLERS.readTab();
      } else if (gv === "redownload") {
        var sl = genBtn.getAttribute("data-slot");
        var saved = sl && state.results[sl] && state.results[sl].data;
        if (saved && saved.base64) downloadBlob(saved.base64, saved.fileName, saved.mimeType);
      }
    }
  }

  function onRootInput(e) {
    if (!state.active) return;
    var t = e && e.target ? e.target : null;
    if (!t) return;
    if (t.getAttribute && t.getAttribute("data-bv2-f")) syncField(t, e && e.type === "change");
  }

  function onRootChange(e) {
    if (!state.active) return;
    var t = e && e.target ? e.target : null;
    if (!t) return;
    if (t.id === "bv2ResFileInput" || (t.getAttribute && t.getAttribute("id") === "bv2ResFileInput")) {
      handleFilePick(t);
      return;
    }
    if (t.id === "bv2ExamFileInput" || (t.getAttribute && t.getAttribute("id") === "bv2ExamFileInput")) {
      handleExamFilePick(t);
      return;
    }
    if (t.getAttribute) {
      if (t.getAttribute("data-bv2-mailrow") !== null && t.getAttribute("data-bv2-mailrow") !== undefined) {
        handleMailRowTick(t); return;
      }
      if (t.getAttribute("data-bv2-certrow") !== null && t.getAttribute("data-bv2-certrow") !== undefined) {
        handleCertRowTick(t); return;
      }
      if (t.getAttribute("data-bv2-f")) {
        syncField(t, true);
      }
    }
  }

  // ---------- Mount & Unmount (`window.ACTIBloggerV2`) ----------

  function mount(el, deps) {
    // Clean previous mount kung meron:
    if (state.active) unmount();

    state.active = true;
    state.root = el || (typeof document !== "undefined" ? document.getElementById("appContent") : null);
    state.deps = deps || {};
    state.busy = false;
    state.cancelRun = false;
    state.optsLoading = false;
    state.mailHeld = null;
    state.mailTicks = {};
    state.mailLockFormKey = "";
    state.certUi = null;
    state.certTicks = {};
    state.delFailLock = null;
    state.datesLock = null;
    state.guardLock = null;
    state.lastPrev = {};
    state.formTouched = {};
    state.guideOn = false;
    state.guideIdx = 0;
    state.examFile = null;
    state.examSheets = [];
    state.emailTpl = { open: false, tab: "templates", loading: false, loaded: false, loadError: "", placeholders: [], programs: [], institutes: [], readiness: [], instituteReady: {}, lastField: "etPasBody" };

    if (!state.root) return null;

    applyOptionsDefaults();
    state.root.innerHTML = shellHtml();

    // Attach delegated listeners lang sa mismong root container ng module (clean unmount — walang residue sa `document` o `window`):
    state.root.addEventListener("click", onRootClick);
    state.root.addEventListener("input", onRootInput);
    state.root.addEventListener("change", onRootChange);

    // Initial `options` load — una nating hintayin ito bago mag-render ulit ng phase form area para sigurado na
    // laman ng Group/Batch dropdowns ay ang mismong `groups` galing sa V2 `PROGRAM` mirror (`GROUPS` col D)!
    state.initialOptsLoaded = false;
    paintTopInfo();
    loadOptions(false).then(function (res) {
      if (!state.active) return;
      state.initialOptsLoaded = true;
      applyOptionsDefaults(true);
      var area = byId("bv2MainArea");
      if (area) {
        area.innerHTML = tabContentHtml(state.view);
        restoreMainSlots();
      }
      paintGuide(false);
    });
    return state.root;
  }

  function unmount() {
    state.active = false;
    state.cancelRun = true;
    if (state.root && state.root.removeEventListener) {
      try {
        state.root.removeEventListener("click", onRootClick);
        state.root.removeEventListener("input", onRootInput);
        state.root.removeEventListener("change", onRootChange);
      } catch (_) {}
    }
    state.root = null;
    state.busy = false;
    state.guideOn = false;
    state.guideIdx = 0;
    state.deps = {};
  }

  global.ACTIBloggerV2 = { mount: mount, unmount: unmount };
})(typeof window !== "undefined" ? window : globalThis);
