/* ==========================================================================
   CONTROL CENTER — Blogger Auto V2 (menu `#/blogger-v2`, module key `bloggerv2`)
   ----------------------------------------------------------------------------
   • Si Control Center ay ang FRONT-END UI lang (tables, buttons, checkboxes,
     progress bar, confirmation modals). Ang mismong engine ay ang Google Apps
     Script `doPost` nasa workbook na `ACTI BLOGGER V2` (`1xaW06...`).
   • Lahat ng tawag ng UI dito ay pupunta sa relative endpoint na `/api/blogger-v2`
     (ang serverless proxy ng Control Center — hindi nagti-travel ang secret token
     papunta sa browser, hindi nagco-connect ang browser nang direkta sa ibang host).
   • Sa `mount(el, deps)` lamang binibuo ang 10 sub-panel forms (isang beses);
     habang nag-ooperate ang user sa mga Preview/Apply buttons ay nilalagay lamang
     ang mga resulta sa specific `<div id="bv2Out_...">` sa ilalim ng bawat card
     upang HINDI mawala ang mga naka-type o naka-check sa mga inputs!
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
    { key: "phase2", label: "Phase 2 — Pages" },
    { key: "qr", label: "QR Codes" },
    { key: "results", label: "Results" },
    { key: "emails", label: "Result Emails" },
    { key: "bu", label: "Blogger Updates" },
    { key: "dates", label: "Blog Dates" },
    { key: "phase5", label: "Phase 5 — Trash" },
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
    checkedCount: "Checked", matchedPages: "Matched pages", linkedToStudents: "Linked to STUDENTS"
  };

  var state = {
    active: false,
    root: null,
    deps: {},
    view: "setup",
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
    tabView: { tab: "STUDENTS", search: "", page: 0 }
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
      h += '<tr><td colspan="' + cols.length + '" style="text-align:center;color:#64748b;padding:16px;">Walang laman / zero matching rows para sa scope na ito.</td></tr>';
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
    if (meta.stoppedByUser) h += '<div class="bv2-banner bv2-banner-warn">🛑 Huminto ka sa pag-auto-continue sa huling chunk na natapos. Pwede mo ulit i-click ang button para mag-preview ulit o kung Apply loop ay gumamit muli ng bagong preview lock.</div>';
    h += '<div class="bv2-banner ' + bClass + '">';
    h += '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:4px;"><div class="bv2-res-head" style="margin:0;">' + esc(res.title || (meta.title || "Result")) + "</div>" + chip + "</div>";
    if (res.message) h += "<div>" + mdLite(res.message) + "</div>";
    else if (res.error) h += "<div>" + mdLite(res.error) + "</div>";
    if (res.message && res.error && res.message !== res.error) h += '<div style="margin-top:4px;font-weight:500;">' + mdLite(res.error) + "</div>";
    h += "</div>";

    if (res.isDownload && res.base64) {
      h += '<div class="bv2-actions" style="margin:6px 0 10px 0;"><button type="button" class="btn-bv2-main" data-bv2="redownload" data-slot="' + esc(meta.slot || "") + '">Download ulit: ' + esc(res.fileName || "list.xlsx") + '</button></div>';
      h += '<div class="bv2-muted" style="margin-bottom:6px;">Direct <strong>.xlsx</strong> download sa iyong computer — <strong>hindi nagbubukas ng Google Sheet tab</strong>. Sheet: <strong>' + esc(res.sheetName || "") + "</strong> · columns: " + esc(res.columnsInfo || "") + (res.widthsInfo ? " · column widths: " + esc(res.widthsInfo) : "") + "</div>";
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
      h += '<div class="bv2-tickbox"><div style="font-weight:600;font-size:0.78rem;margin-bottom:4px;">Pumili kung aling passers ang kasama sa `.xlsx` download (pumunta ang mga naka-untick sa `excludeRows`):</div>';
      h += '<div class="bv2-muted">Ang mga passers na <strong>walang `CERT NO.` o may `FOR UPDATE`</strong> ay naka-untick by default para hindi harangin ang download ng ready na! Kung gusto mo silang isama, punan muna ang `CERT NO.` nila sa V2 `STUDENTS` col AA (ang engine mismo ay tatanggi kung may kasama na walang cert no.!). Ang mga naka-tick na may `NAME DIFFERENCE` ay kailangan ng Confirm checkbox bago mag-export.</div>';
      h += '<div class="bv2-actions" style="margin:6px 0 2px 0;"><button type="button" class="btn-bv2-sec" data-bv2="certTickAllReady">Tick lahat ng may CERT NO.</button><button type="button" class="btn-bv2-sec" data-bv2="certTickNone">Untick lahat</button></div>';
      if (cu.passers.length) {
        h += '<div class="bv2-ticklist" id="bv2CertTicksBox">';
        cu.passers.forEach(function (p) {
          var checked = state.certTicks[p.row] ? " checked" : "";
          var badge = p.hasMissing
            ? '<span class="bv2-badge bv2-badge-bad" style="margin-left:4px;">Walang CERT NO.</span>'
            : '<span class="bv2-badge bv2-badge-ok" style="margin-left:4px;">' + esc(p.certNumber || "May CERT") + "</span>";
          var db = p.hasDiff ? '<span class="bv2-badge bv2-badge-warn" style="margin-left:4px;">May NAME DIFF</span>' : "";
          h += '<label class="bv2-tickrow"><input type="checkbox" data-bv2-certrow="' + Number(p.row) + '"' + checked + "><span><strong>" + esc(p.name) + "</strong> " + badge + db + "</span></label>";
        });
        h += "</div>";
      } else {
        h += '<div class="bv2-note" style="margin-top:6px;">0 passers sa piniling scope.</div>';
      }
      h += '<div class="bv2-muted" id="bv2CertCountNote" style="margin-top:6px;font-weight:600;">' + certCountText() + "</div></div>";
      if (Array.isArray(cu.missing) && cu.missing.length) {
        var missRows = cu.missing.slice(0, 30).map(function (m) { return [m.name || m.fullName || m, m.reason || m.detail || "Walang cert no."]; });
        h += '<div class="bv2-banner bv2-banner-warn" style="margin-top:8px;">' + cu.missing.length + " passer(s) ang walang `CERT NO.` / `FOR UPDATE` sa scope:</div>" + tableHtml(["Student", "Dahilan"], missRows);
      }
    }

    // previewEmails: samples + per-student FAILED tick boxes
    if (Array.isArray(res.mailSamples) && res.mailSamples.length) {
      h += '<div style="font-weight:600;font-size:0.78rem;margin:10px 0 6px 0;">📧 Sample email previews (galing mismo sa rendered template ng engine — walang sinend na email):</div>';
      res.mailSamples.forEach(function (m) {
        h += '<div class="bv2-mail-sample"><div class="bv2-mail-subj">' + esc(m.label || "Sample") + '</div><div class="bv2-mail-body">' + esc(m.body || "") + "</div></div>";
      });
    }
    if (res.mailHeldForUi && Array.isArray(res.mailHeldForUi.held)) {
      var held = res.mailHeldForUi.held;
      h += '<div class="bv2-tickbox"><div style="font-weight:600;font-size:0.78rem;margin-bottom:4px;">⚠️ `FAILED` emails ay HELD by default — per-student lang ang pwede i-send!</div>';
      h += '<div class="bv2-muted">Ang mga estudyanteng `PASSED` na handa nang mailakbay ay hindi kailangan ng tick. Dito sa listahan sa baba ay <strong>`FAILED` students lamang</strong> ang naka-lista (ang mga `BLOCKED` kulang sa `EMAIL PROGRAMS` details ay hindi kasama — hindi magagalaw sila kahit i-tick!). Tick mo LANG ang mismong estudyanteng gusto mong personally ipadalan.</div>';
      if (held.length) {
        h += '<div class="bv2-ticklist">';
        held.forEach(function (x) {
          var ck = state.mailTicks[x.row] ? " checked" : "";
          h += '<label class="bv2-tickrow"><input type="checkbox" data-bv2-mailrow="' + Number(x.row) + '"' + ck + '><span><strong>' + esc(x.name) + "</strong> · " + esc(x.email) + " · Grade: " + esc(x.grade || "—") + '<div class="bv2-muted">' + esc(x.reason || "") + "</div></span></label>";
        });
        h += "</div>";
      } else {
        h += '<div class="bv2-muted" style="margin-top:6px;">Walang `HELD` FAILED students sa scope na ito.</div>';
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
      h += '<div class="bv2-actions" style="margin-top:10px;"><span class="bv2-muted">Page ' + (pg + 1) + " — showing " + fromN + "–" + toN + " of <strong>" + res.totalMatching + "</strong> matching (" + res.totalRows + " total non-blank rows sa `" + esc(res.tab || "") + "`)</span>";
      h += '<button type="button" class="btn-bv2-sec" data-bv2="tabPrev"' + (res.hasPrev ? "" : " disabled") + ">← Prev</button>";
      h += '<button type="button" class="btn-bv2-sec" data-bv2="tabNext"' + (res.hasNext ? "" : " disabled") + ">Next →</button></div>";
    }

    if (res.v2TabUrl) {
      h += '<div class="bv2-linkbar"><a class="bv2-a-link" href="' + esc(res.v2TabUrl) + '" target="_blank" rel="noopener noreferrer">Open V2 `' + esc(res.tab || "tab") + "` sa Google Sheets ↗</a></div>";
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
    return "Magse-send ang button ngayon ng: " + (b + t) + " email(s) (`SEND " + (b + t) + "` — " + b + " ready PASSED" + (t ? (" + " + t + " naka-tick na FAILED") : " + 0 ticked FAILED") + "). Failed na hindi naka-tick ay laging HINDI ipapadala.";
  }
  function certCountText() {
    if (!state.certUi || !Array.isArray(state.certUi.passers)) return "";
    var inN = 0, outMissing = 0;
    state.certUi.passers.forEach(function (p) {
      if (state.certTicks[p.row]) inN++; else if (p.hasMissing) outMissing++;
    });
    return "Kasama ngayon sa `.xlsx` export: " + inN + " passer(s) (naka-untick/excluded: " + (state.certUi.passers.length - inN) + ", kabilang ang " + outMissing + " walang CERT NO.).";
  }

  // ---------- API caller & universal cursor-chunk chain runner ----------
  function callGs(action, params) {
    var payload = {};
    Object.keys(params || {}).forEach(function (k) { if (params[k] !== undefined) payload[k] = params[k]; });
    payload.action = action;
    if (typeof global.fetch !== "function") {
      return Promise.resolve({ ok: false, error: "Browser mo ay walang `fetch` support." });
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
          return { ok: false, error: "Server proxy HTTP " + r.status + " — hindi JSON ang binalik (" + txt.slice(0, 180).replace(/\s+/g, " ") + ")." };
        }
      });
    }).catch(function (e) {
      return { ok: false, networkError: true, error: "Network error papunta sa `/api/blogger-v2`: " + String(e && e.message || e), message: "Hindi nakakonekta sa `/api/blogger-v2`. Siguraduhing naka-login ka sa Control Center at nasa online connection ka." };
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
    if (lbl) lbl.innerHTML = '<span class="bv2-spin"></span><strong>' + esc(state.busyLabel || "Running") + "</strong> — on going (Apps Script GS engine)...";
    if (sub) sub.textContent = state.progressText || "Kumokonekta...";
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
    if (out) out.innerHTML = resultHtml(res, m);
    updateActionButtonsState();
    updateDynamicTexts();
  }

  // Universal runner: awtomatikong sumusunod sa `{done: false, nextCursor}` protocol ng Apps Script engine!
  function runAction(cfg) {
    if (state.busy) return Promise.resolve(null);
    state.busy = true;
    state.cancelRun = false;
    state.busyLabel = cfg.label || cfg.action;
    state.progressText = "Nagsisimula...";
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
        lastRes = res || { ok: false, error: "Walang response mula sa server." };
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
        state.optsError = (res && (res.error || res.message)) || "Hindi makuha ang `options` mula sa Apps Script engine.";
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
              ? '<div class="bv2-banner bv2-banner-warn" style="margin-top:10px;margin-bottom:8px;">Type eksaktong: <strong style="font-size:0.95rem;font-family:monospace;">' + esc(needTxt) + "</strong></div>" +
                '<input type="text" class="bv2-input" id="bv2ModalType" placeholder="' + esc(needTxt) + '" autocomplete="off">'
              : "") +
          "</div>" +
          '<div class="bv2-modal-foot">' +
            '<button type="button" class="btn-bv2-sec" id="bv2ModalCancel">Cancel</button>' +
            '<button type="button" class="' + (opts.danger ? "btn-bv2-danger" : "btn-bv2-main") + '" id="bv2ModalOk"' + (needTxt ? " disabled" : "") + ">" + esc(opts.okLabel || "Continue") + "</button>" +
          "</div>" +
        "</div>";
      document.body.appendChild(wrap);
      var inpM = wrap.querySelector("#bv2ModalType"), btnOk = wrap.querySelector("#bv2ModalOk");
      function cleanup(val) {
        try { wrap.remove(); } catch (_) {}
        resolve(val);
      }
      wrap.querySelector("#bv2ModalCancel").addEventListener("click", function () { cleanup(false); });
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
  function inp(f, label, placeholder, type, extraAttr) {
    var val = state.form[f];
    val = val === undefined || val === null ? "" : val;
    return '<div class="bv2-field"><label>' + esc(label) + '</label><input class="bv2-input" type="' + esc(type || "text") + '" data-bv2-f="' + esc(f) + '" value="' + esc(val) + '" placeholder="' + esc(placeholder || "") + '"' + (extraAttr || "") + "></div>";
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
    var h = '<div class="bv2-field"><label>' + esc(label) + '</label><select class="bv2-select" data-bv2-f="' + esc(f) + '" data-bv2-selectkind="' + esc(f) + '">';
    vals.forEach(function (o) {
      h += '<option value="' + esc(o.value) + '"' + (String(o.value) === cur ? " selected" : "") + ">" + esc(o.label) + "</option>";
    });
    return h + "</select></div>";
  }

  function chk(f, label) {
    var on = state.form[f] === true ? " checked" : "";
    return '<label class="bv2-check"><input type="checkbox" data-bv2-f="' + esc(f) + '"' + on + "><span>" + mdLite(label) + "</span></label>";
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
      var label = g === "ALL" ? "ALL batches in V2 STUDENTS" : (g === "" ? "(walang specific batch / all batches)" : String(g));
      return { value: g, label: label };
    });
  }

  function groupOptionsFor(f, withAll) {
    return optHtml(f, f === "group" ? "Group / Batch" : "Group / Batch (Groups list mula sa V2 `PROGRAM` mirror)", groupOptions(withAll, false), true);
  }

  function outBox(slot) {
    return '<div id="bv2Out_' + slot + '" class="bv2-out"></div>';
  }


  // ========================================================================
  // PART 2 — HTML builders ng 10 sub-panels. Sinisiguro namin na bawat param at
  // description dito ay tugma 100% sa mismong engine code sa `apps_script_v2/src`!
  // Ang inputs ay ginagawa isang beses kada view switch (at ang values ay naka-save
  // lagi sa `state.form`), habang ang results ay sa mga `bv2Out_<slot>` lang!
  // ========================================================================
  state.lastPrev = {};

  function cardOpen(title, desc, tag) {
    return '<div class="bv2-card"><div class="bv2-card-head"><h3>' + esc(title) + "</h3>" + (tag ? '<span class="bv2-badge bv2-badge-muted">' + esc(tag) + "</span>" : "") + '</div><div class="bv2-card-body">' +
      (desc ? '<div class="bv2-note">' + mdLite(desc) + "</div>" : "");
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
    var h = '<div class="bv2-field"><label>' + esc(label) + '</label><select class="bv2-select" data-bv2-f="' + esc(f) + '">';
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
    if (cfg.withAll !== false) vals.push({ value: "ALL", label: "ALL batches (walang specific batch filter)" });
    if (state.opts && state.opts.activeBatch) vals.push({ value: state.opts.activeBatch, label: state.opts.activeBatch + " (ACTIVE_BATCH)" });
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

  // ---------------- Panel 1 · Setup & Sync ----------------
  function panel_setup() {
    var h = '<div class="bv2-panel-title">Setup, Health Check, Source Sync (read-only → V2), References, at `maps` suggestions</div>';

    h += cardOpen("A · Health Check & V2 Tabs / Reference Setup",
      "Ang **Run Health Check** ay tatawag sa Apps Script `health` — puro read-only check (`openById` / `getDisplayValues`, Blogger `GET` lang, Drive folder info, at `MailApp` daily quota — **hindi ito nag-a-upload, nag-a-update ng pages, o nagsesend ng emails** sa mga source sheets!) kung nakaka-access ang V2 workbook, ang tatlong external sources (`SOURCE` sa `1Yzru0`, master `PROGRAM` sa `18Rk`, at `16ZF`), Blogger blog, at QR Drive folder. (Isang linya lang nito ang idinaragdag sa loob mismo ng V2 `RUN LOG` tab, gaya ng ibang actions.)\n\n• Ang `options` na laman sa taas ay awtomatikong i-re-refresh pagkatapos nito. Kung kulang ang reference tabs sa health check, i-click ang **Load 136 SCHOOLS & 127 COURSES** — sini-re-refresh nito ang V2 `SCHOOLS` at `COURSES` tabs gamit ang built-in verified reference lists (ang `maps` tab ninyo ay hindi nito ginalaw!).");
    h += '<div class="bv2-actions">' +
      btn("Run Health Check", "health", "sHealth", "btn-bv2-main") +
      btn("Setup Tabs (non-destructive — gumagawa lang ng kulang na tabs/headers)", "setupTabs", "sTabs", "btn-bv2-sec") +
      btn("Load 136 SCHOOLS & 127 COURSES", "loadRefs", "sRefs", "btn-bv2-main") +
      "</div>" +
      outBox("sHealth") + outBox("sTabs") + outBox("sRefs") + "</div></div>";

    h += cardOpen("B · Sync SOURCE & PROGRAM `GROUPS` → V2 Mirrors (`syncSource`)",
      "I-click ito bago magsimula ng mga bagong batch!\n\n• **External sources ay hindi sinasulatan — read-only sila lagi:**\n   - **V2 `SOURCE` tab (30 cols)** ay pumupunta mula sa **Intake `SOURCE` (`1Yzru0...` — ACTI Registration)**. Kung may rich-text links sa col O (`2X2` photo) o col Y (`SIGNATURE`), binabasa ng engine ang kanilang URL kaya hindi nawawala ang mga link! Awtomatiko nitong nilalaktawan ang row 2 legend o mga rows na walang valid email.\n   - **V2 `PROGRAM` tab (7 cols — may `GROUPS` sa col D!)** ay pumupunta mula sa **Master `18Rk...` tab `PROGRAM` (col D `GROUPS` column)** — `1Yzru0` kasi ay walang `PROGRAM` tab! Kaya mula sa V2 `PROGRAM` col D kumukuha ang Group dropdowns ng batch labels gaya ng `CSA BATCH 18`.\n• **Hindi ginagalaw ng Sync ang V2 `SCHEDULE` tab!** Kung 0 pa ang laman ng `SCHEDULE` (external `SCHEDULE` ngayon ay header lang), mag-type ng totoong exam dates sa V2 `SCHEDULE` tab (`PROGRAM CODE` `CSA`, `BATCH` `CSA BATCH 18`, `EXAM DATE` / `EXTENDED DATE`) — iyon ang ginagamit ng Phase 1 THIS WEEK poster.");
    h += '<div class="bv2-banner bv2-banner-gray" style="font-size:0.72rem;" id="bv2GroupsSourceBanner">' + esc(state.opts ? (state.opts.groupsSourceNote || "") : "Loading groups info...") + "</div>";
    h += '<div class="bv2-actions">' +
      btn("Sync SOURCE + PROGRAM (`GROUPS`) into V2 mirrors", "syncSource", "sSync", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="SCHEDULE">View V2 `SCHEDULE` ↓</button>' +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="BLOG DATES">View V2 `BLOG DATES` ↓</button>' +
      "</div>" + outBox("sSync") + "</div></div>";

    h += cardOpen("C · V2 `maps` Suggestions (`maps` tab — 6 columns, V2 lamang!)",
      "Ang tab na ito ay lowercase na **`maps`** sa V2 workbook, may eksaktong 6 columns: `KIND` (`SCHOOL` o `COURSE`), `RAW VALUE`, `SUGGESTED OFFICIAL`, `SCORE`, `STATUS` (`REVIEW` o `APPROVED`), `APPROVED VALUE`.\n\n• Kapag pinindot mo ang **Refresh maps suggestions**, tinitingnan ng engine ang mga raw school/course names mula sa working source na hindi pa tugma sa 136 `SCHOOLS` / 127 `COURSES` at pinupunan niya ang `SUGGESTED OFFICIAL` + `SCORE` (pangalan lamang — walang student email o personal info!).\n• **Pinapanatili nito ang mga `APPROVED` rows mo dati** (`STATUS` at `APPROVED VALUE` naka-save!). Para gamitin sa Poster/Students ang isang mapping, baguhin ang row sa V2 `maps` tab (sa mismong Google Sheet — open links nasa baba o sa result link!) at ilagay ang **`STATUS` = `APPROVED`** at tamang `APPROVED VALUE`.");
    h += '<div class="bv2-actions">' +
      btn("Refresh `maps` suggestions (saves REVIEW suggestions sa V2)", "refreshMaps", "sMaps", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="maps">View V2 `maps` table dito sa baba ↓</button>' +
      "</div>" + outBox("sMaps") + "</div></div>";

    return h;
  }

  // ---------------- Panel 2 · Phase 1 Poster ----------------
  function panel_poster() {
    var h = '<div class="bv2-panel-title">Phase 1 · FOR POSTER (17 cols A–Q, clean REMARKS — signature hindi kasama sa remarks) &amp; THIS WEEK (16 cols A–P)</div>';

    h += cardOpen("1A · FOR POSTER — V2 `FOR POSTER` (17 columns, para sa Canva bulk-create)",
      "Dalawang paraan ng pag-build ang nasa engine (`buildPosterCandidates` — pinipili sa checkbox kung `fromSource`):\n\n1. **From V2 `PROGRAM` `GROUPS` mirror (unchecked — recommended para sa isang batch!)**: tinitingnan ng engine ang lahat ng estudyante na may `GROUPS` batch label sa V2 `PROGRAM` mirror (col D mula sa master `PROGRAM`) na nasa napiling `group` (`" + esc(state.form.posterGroup || (state.opts && state.opts.activeBatch) || "CSA BATCH 18") + "` o `ALL` para sa lahat ng batches/programs!) at hinahanap ang kanilang `SOURCE` registration details (`photo` 2X2, consent, eligibility, course, school). Ang `program` code ng bawat row ay kinukuha mula sa mismong group label (hal. `CSA` mula sa `CSA BATCH 18`).\n2. **Direct from `SOURCE` by Program code (`fromSource` checked)**: pinipilit ng engine ang **iisang program code** na nasa `Program` dropdown sa baba (hal. `CSA` — hindi `ALL` dito!) mula sa `SOURCE` records (V2 `SOURCE` mirror kung meron, kundi read-only live intake `SOURCE`), at ang `group` label ng estudyante ay mula sa nakamatch na row niya sa V2 `PROGRAM` mirror.\n\n**Safe rules:** Ang `SCHEDULE` exam date (`EXTENDED DATE` o `EXAM DATE` mula sa V2 `SCHEDULE` o external read-only) ang ginagamit bilang `EXAM DATE` (col O) at `WEEK` (col P), `RESULT` sa col Q, `BATCH` sa col N, `PROGRAM` sa col M. Sa `REMARKS` (col L), mga flag lang gaya ng `MISSING: 2X2, CONSENT` / consent note — **walang signature URL o signature text na isinasama sa REMARKS**! Non-136 school ay warning count lang (`schoolNotIn136`), hindi bino-block.");
    h += '<div class="bv2-grid">' +
      batchSelect("posterGroup", "Batch / Group label (`group` — sa `GROUPS` mode; pinapabayaan lang ito ng engine kapag `fromSource` checked)", { withAll: true }) +
      specProgSelect("posterProgram", "Specific Program code (`program` — ginagamit kapag `From SOURCE` mode ang naka-check)", null) +
      "</div>";
    h += '<label class="bv2-check"><input type="checkbox" data-bv2-f="posterFromSource"' + (state.form.posterFromSource === true ? " checked" : "") + '><span><strong>`fromSource` — Build mula direkta sa `SOURCE` ng specific Program code sa itaas</strong> (kung hindi naka-check: build mula sa V2 `PROGRAM` `GROUPS` batch list gamit ang Group dropdown!)</span></label>';
    h += '<div class="bv2-actions">' +
      btn("Preview FOR POSTER (`previewPoster` — zero writes)", "previewPoster", "pPrev", "btn-bv2-main") +
      btn("Build / Update FOR POSTER sa V2 (`buildPoster` — merge-safe 17 cols!)", "buildPoster", "pBuild", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="FOR POSTER">View V2 `FOR POSTER` ↓</button>' +
      "</div>";
    h += '<div class="bv2-muted" style="margin-top:6px;">Note: Ang `buildPoster` ay **merge-safe** sa V2 `FOR POSTER` — pinananatili nito ang mga rows na wala sa piniling scope, ang dating `RESULT` (col Q) at manual flags sa remarks, at pinapatok na clean ang mga bagong rows. Hindi ito kailangang hilingin ng preview lock sa engine, pero makikita mo ang result summary & preview rows dito agad.</div>';
    h += outBox("pPrev") + outBox("pBuild") + "</div></div>";

    h += cardOpen("1B · FOR POSTER (THIS WEEK) — V2 16-column sheet (A–P, walang `RESULT` col)",
      "Pumupunta ito sa V2 **`FOR POSTER (THIS WEEK)`** tab (16 columns A–P — walang col `RESULT` para sa Canva template na iyon!). Pinipili niya ang mga estudyante na ang `SCHEDULE` exam date (`EXTENDED DATE` muna kung meron, kundi `EXAM DATE`) ay nasa window mula sa start date hanggang `days` araw matapos noon.\n\n**Paalala:** Isinusulat nito at nililinawan ng engine ang laman ng V2 `FOR POSTER (THIS WEEK)` (mga A2:P data rows lamang — headers A1:P1 stay!). At dahil galing ito sa **`SCHEDULE`** dates, kung walang nakalagay na exam dates sa V2 `SCHEDULE` ay **0** ang makikita dito at ipapakita sa iyo ng result kung anong upcoming rows ang huling nakita — maglagay muna ng exam dates sa V2 `SCHEDULE`!");
    h += '<div class="bv2-grid">' +
      inp("twDays", "Window size sa araw (`days` — default 10)", "10", "number") +
      inp("twFromDate", "Start date (`fromDate` — `YYYY-MM-DD` o blank = ngayong Manila date)", "", "text") +
      "</div>";
    h += '<div class="bv2-actions">' +
      btn("Build FOR POSTER (THIS WEEK) sa V2 (16 cols A–P)", "buildThisWeek", "pTw", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="FOR POSTER (THIS WEEK)">View V2 `FOR POSTER (THIS WEEK)` ↓</button>' +
      "</div>" + outBox("pTw") + "</div></div>";

    return h;
  }

  // ---------------- Panel 3 · Phase 2A Students & Pages ----------------
  function panel_phase2() {
    var h = '<div class="bv2-panel-title">Phase 2A · Build STUDENTS + FOR BLOGGER, Sync PAGE IDs mula sa Blog, at Create Pages (DRAFT default)</div>';

    h += cardOpen("2A.1 · Build / Refresh FOR BLOGGER List → V2 `STUDENTS` (33 cols) & V2 `FOR BLOGGER` (8 cols)",
      "Dumudugtong ito ng candidate rows papunta sa **V2 `STUDENTS`** at **V2 `FOR BLOGGER`** (`TITLE NAME`, `FULL NAME`, `PAGE STATUS`, `PAGE ID`, `LIVE URL`, `EMAIL`...) — **walang external sheet na sinasulatan!**\n\n• Unchecked ang **`fromSource`** (default): ginagamit ang V2 `PROGRAM` `GROUPS` rows ng napiling `Group` (`posterGroup`-style na batch labels mula sa V2 `PROGRAM` mirror). Kung may `group = ALL` lahat ng batches ang kukunin.\n• Checked ang `fromSource`: kumukuha mula direkta sa `SOURCE` records ng specific `Program` code dropdown (hal. `CSA`).\n• **Ligtas ang mga dating data mo:** kapag nagmi-merge sa `STUDENTS`, pinananatili ng engine ang naka-save nang `PAGE ID`, `LIVE URL`, `QR`, `RESULT`, `GRADE`, `CERT NO.` at `SIGNATURE` ng mga existing rows! Hindi binubura ang mga old `STUDENTS` na wala sa bagong batch.");
    h += '<div class="bv2-grid">' +
      batchSelect("stGroup", "Group / Batch (`group` — default ACTIVE_BATCH mo; `ALL` = lahat ng groups sa `PROGRAM` mirror)", { withAll: true }) +
      specProgSelect("stProgram", "Program code (`program` — ginagamit ng filter kapag `fromSource` checked)", null) +
      "</div>";
    h += '<label class="bv2-check"><input type="checkbox" data-bv2-f="stFromSource"' + (state.form.stFromSource === true ? " checked" : "") + '><span><strong>`fromSource`</strong> — gamitin ang `SOURCE` rows ng specific program code sa itaas imbes na sa `PROGRAM` `GROUPS` mirror</span></label>';
    h += '<div class="bv2-actions">' +
      btn("Preview FOR BLOGGER List (`previewForBloggerList`)", "previewForBloggerList", "stPrev", "btn-bv2-main") +
      btn("Apply → Write to V2 STUDENTS & FOR BLOGGER", "applyForBloggerList", "stApply", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="STUDENTS">View V2 `STUDENTS` ↓</button>' +
      "</div>" + outBox("stPrev") + outBox("stApply") + "</div></div>";

    h += cardOpen("2A.2 · Sync Pages from Blogger → V2 (`syncPages` — read-only sa Blogger `getPage`!)",
      "Inaayos nito ang linking ng mga existing pages (halimbawa ang 56 CSA `Published` pages sa blog mo!) papunta sa **V2 `STUDENTS` at V2 `FOR BLOGGER`**.\n\n• Paano: binabasa ng engine ang mga hints mula sa V2 `FOR BLOGGER` at binubuklat ang blog pages via Blogger API (`GET` lang — **hindi gumagamit ng write sa Blogger, hindi mags-create ng pages dito**!), hinahanap ang kanya-kanyang `PAGE ID` (anti-ambiguity check — hindi ginagalaw ang may dalawa o higit pang tugma!), at nilalagay sa V2 `STUDENTS` ang `pageId` (`PAGE ID` column), `pageStatus` (`Published` / `Draft`), `liveUrl`, at `pageId` din sa V2 `FOR BLOGGER`.\n• May **chunking cursor** ito — habang maraming estudyante, awtomatikong magpapatuloy ang UI hanggang tapos (`Stop auto-continue` button sa progress bar kung gusto mong ihinto pagkatapos ng current chunk!).");
    h += '<div class="bv2-grid">' +
      batchSelect("syncGroup", "Group / Batch scope (`group` — default `ALL` para makuha lahat ng pages sa STUDENTS)", { withAll: true }) +
      specProgSelect("syncProgram", "Program filter (`program` — optional; `ALL` = lahat)", "ALL — all programs (no program filter)", "ALL") +
      "</div>";
    h += '<div class="bv2-actions">' +
      btn("Sync Pages from Blogger → V2 STUDENTS & FOR BLOGGER", "syncPages", "stSync", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="FOR BLOGGER">View V2 `FOR BLOGGER` (check PAGE IDs) ↓</button>' +
      "</div>" + outBox("stSync") + "</div></div>";

    h += cardOpen("2A.3 · Create New Blogger Pages — Preview first, then `DRAFT` (default) or `LIVE`",
      "Bumubuo ng mga bagong Blogger pages para sa mga `STUDENTS` sa napiling `group` at optional `program` na **walang page pa**.\n\n• **Anti-duplicate guarantee ng engine:** bago gumawa, binubuo muna nito ang cached index ng buong blog mula sa Blogger `pages.list` (`LIVE` + `DRAFT` — chunk by chunk din sa cursor, stored sa Script Properties upang kasyahin)! Kapag may nahanap na page na tugma (`title`/clean name), isasama niya lang sa `alreadyHavePageSkip` at **pina-pag-link pabalik sa V2 `STUDENTS`** kung wala pa roon ang pageId — **hindi gagawan ng pangalawang page!**\n• `DRAFT` mode (`mode: \"DRAFT\"` default): naii-post bilang Draft (`isDraft: true`) at walang `FOR UPDATE` tag na bine-block o ginagawa! `LIVE` mode (`mode: \"LIVE\"`): `isDraft: false` agad — makikita sa public blog, at hindi isinasama ang mga rows na may `FOR UPDATE`.\n• **Logo sa mga BAGONG pages:** default ng engine ay `SETTINGS` key `NEW_PAGE_LOGO_URL` na laging default sa **`https://i.imgur.com/5L3LOXc.png`** (ang CSA logo mo!) — ang `LOGO_URL` rule na hindi ginagalaw ang logo ay para naman sa Phase 4 Blogger Updates.\n• **Consent & DONT POST holds:** Ang mga students na walang consent (`YES`) o walang source details ay `HELD` sa preview (makikita mo ang listahan ng HELD at dahilan!) maliban kung i-check mo ang `allowConsentOverride` sa baba — **PERO ANG `DONT POST` ay LAGING NAKA-HOLD KAHIT I-CHECK MO MAN IYAN!**\n• Sa `STUDENTS` col AA/kung saan naka-set ang `PAGE ID` at V2 `FOR BLOGGER` lang nagsusulat ng bagong page IDs — **hindi sinasulatan ng engine ang `16ZF` col G (`PAGE ID`) o anumang external sheet!**");
    h += '<div class="bv2-grid">' +
      batchSelect("createGroup", "Target Group / Batch (`group` sa V2 STUDENTS — `ALL` o specific batch label)", { withAll: true }) +
      specProgSelect("createProgram", "Program filter (`program` — `ALL` para sa lahat ng programs sa group na iyon)", "ALL programs (no program filter)", "ALL") +
      "</div>";
    h += '<div class="bv2-radio-box">' +
      '<label class="bv2-radio' + (state.form.createMode !== "LIVE" ? " active" : "") + '"><input type="radio" name="bv2_createMode" value="DRAFT" data-bv2-f="createMode"' + (state.form.createMode !== "LIVE" ? " checked" : "") + '><span><strong>DRAFT</strong> (`isDraft=true` — hindi lalabas sa publiko agad)</span></label>' +
      '<label class="bv2-radio bv2-radio-live' + (state.form.createMode === "LIVE" ? " active" : "") + '"><input type="radio" name="bv2_createMode" value="LIVE" data-bv2-f="createMode"' + (state.form.createMode === "LIVE" ? " checked" : "") + '><span><strong>LIVE</strong> (`isDraft=false` — lalabas agad sa blog!)</span></label>' +
      "</div>";
    h += chk("allowConsentOverride", "**Optional only:** Allow consent override (`allowConsentOverride` — payagan ang mga rows na blank pa ang consent; mga naka-`DONT POST` ay hindi kailanman mapipilit nito!)");
    h += '<div class="bv2-actions">' +
      btn("Preview Create Pages (verifies LIVE + DRAFT on blog — zero creation)", "previewCreatePages", "crPrev", "btn-bv2-main") +
      btn("Create Pages Now (`mode` from your chosen Preview settings)", "createPages", "crApply", "btn-bv2-main") +
      "</div>";
    h += '<div class="bv2-muted" id="bv2CreateModeHint" style="margin-top:4px;"></div>';
    h += outBox("crPrev") + outBox("crApply") + "</div></div>";

    return h;
  }

  // ---------------- Panel 4 · Phase 3 QR ----------------
  function panel_qr() {
    var h = '<div class="bv2-panel-title">Phase 3 · QR Codes — 600×600 PNG generation, naka-save SA iyong Drive folder (`QR UPLOADING`)</div>';

    h += cardOpen("Phase 3 · Create / Verify QR Codes sa Drive at ilink sa V2 `STUDENTS`",
      "Ang QR codes ng V2 engine ay **600×600 pixel PNG** (target size mula sa `SETTINGS` `QR_SIZE` — default **600**) na gawa mismo ng pure-JS QR library na naka-bundle sa Apps Script `Code.gs` (walang external QR service kaya walang third-party failures!).\n\n• Sino ang tinatamaan: **lahat ng estudyante sa napiling `group` na may `PAGE ID` na** sa V2 `STUDENTS` at hindi `TRASHED` ang `PAGE STATUS` (**hindi lang passers — lahat ng may page!**). Ang mga walang page id ay binibilang at nilalaktawan.\n• Saan sine-save: sa **QR Drive folder `135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5`** (`QR UPLOADING`) — o sa **per-batch subfolder** doon kung `QR_SUBFOLDER_BY_BATCH` = `YES` sa V2 `SETTINGS` (default `YES`!). Ang filename ng QR ay pangalan ng estudyante (`SURNAME.png` style at caption sa ilalim ng QR) at **ang URL ng totoong Blogger page** ang nakasulat sa QR code mismo (kinukuha via `getPage` sa Blogger!).\n• Nilalagay nito ang **upload link ng QR sa V2 `STUDENTS`** (`QR LINK` at internal `QR FILE ID`, `QR STATUS`) — hindi sa `16ZF` o ibang external sheet!\n• Kapag may existing QR na naka-save na (`qrFileId` na `SAVED` status), pinapanatili o dine-update in-place ang file (hindi nag-iipon ng mga kalat na duplicate files sa folder).");
    h += '<div class="bv2-grid">' + batchSelect("qrGroup", "Group / Batch (`group` sa STUDENTS — `ALL` para sa lahat ng batches na may PAGE ID)", { withAll: true }) + "</div>";
    h += '<div class="bv2-actions">' +
      btn("Preview QR (`previewQr` — summary ng pool, walang upload)", "previewQr", "qrPrev", "btn-bv2-main") +
      btn("Generate & Save QRs to Drive Folder (`createQr` — chunked)", "createQr", "qrRun", "btn-bv2-main") +
      '<a class="bv2-a-link" id="bv2QrFolderOpenLink" href="' + esc(DEFAULT_QR_URL) + '" target="_blank" rel="noopener noreferrer">Open Drive QR Folder `QR UPLOADING` ↗</a>' +
      "</div>" + outBox("qrPrev") + outBox("qrRun") + "</div></div>";

    return h;
  }

  // ---------------- Helpers dagdag para sa Part 2B ----------------
  function ta(f, label, placeholder) {
    var v = state.form[f] === undefined || state.form[f] === null ? "" : String(state.form[f]);
    return '<div class="bv2-field" style="margin-bottom:10px;"><label>' + esc(label) + '</label><textarea class="bv2-textarea" data-bv2-f="' + esc(f) + '" rows="3" placeholder="' + esc(placeholder || "") + '">' + esc(v) + "</textarea></div>";
  }

  // ---------------- Panel 5 · Phase 4 Results Import ----------------
  function panel_results() {
    var h = '<div class="bv2-panel-title">Phase 4 · Results Import — Google Sheet link, `.xlsx`/`.csv` file upload, o V2 `RESULTS` tab</div>';

    var modeRadios = '<div class="bv2-radio-box">' +
      '<label class="bv2-radio' + (state.form.resMode !== "all" ? " active" : "") + '"><input type="radio" name="bv2_resMode" value="passers" data-bv2-f="resMode"' + (state.form.resMode !== "all" ? " checked" : "") + '><span><strong>`passers` (Safe Default)</strong> — hindi ginagawang `FAILED` ang mga estudyante sa batch/program na wala sa file! Mula sa mga rows sa result file lang ang grade/result at cert no.</span></label>' +
      '<label class="bv2-radio' + (state.form.resMode === "all" ? " active" : "") + '"><input type="radio" name="bv2_resMode" value="all"' + (state.form.resMode === "all" ? " checked" : "") + ' data-bv2-f="resMode"><span><strong>`all` (Full Batch)</strong> — ang mga naka-scope sa program/batch na WALA sa file ay magiging `FAILED` (`Missing from file`)! Kailangang mag-type ng eksaktong <code>ALL</code> para mag-save.</span></label>' +
      "</div>";

    h += cardOpen("4A · Import Results mula sa Google Sheet Link o `.xlsx` / `.csv` File mula sa PC",
      "Pinipili mo sa baba kung **link** o **file** ang source:\n\n• **Link mode:** ilagay ang Google Sheet URL (`https://docs.google.com/spreadsheets/d/...`) o Spreadsheet ID. Binabasa ng Apps Script ang mga tabs ng sheet na iyon (read-only — hindi siya sinasulatan!).\n• **File upload mode (`.xlsx` o `.csv`):** pipili ka lang ng file sa computer mo → binibigay ng browser bilang base64 sa `/api/blogger-v2` → Apps Script ang nagde-decode sa memory gamit ang sarili nitong OOXML reader (`SpreadsheetApp` import na hindi nag-iiwan ng stray `.xlsx` files sa Drive mo!).\n• **Hindi sinasama bilang `FAILED` ang mga scores mula sa `RANK` / `RANKING` / `QUIZ` tabs o mga quiz-only score tabs** — binibigyan ng focus ang official results/exam scores (Faye Corpuz protection rule!).\n• **Grade at Cert formatting:** kapag may cert number na galing sa file o pasado, isinasulat sa V2 `STUDENTS` `CERT NO.` (col AA) bilang **plain text (`@`)** — kaya ang mga codes na parang `26SA18D0310` o mga numero na may leading digits ay hindi napupunta sa scientific notation!\n• Makikita mo sa preview table ang summary: `passersFromFile`, `failuresFromFile`, `missingFromFileUnchangedOrMarked`, `certsWrittenOrFound`, `withNameDifference`, `unmatchedRows`, `ambiguousRows` (mga ambiguous names na hindi awtomatikong itinutugma para hindi magkamali!).");
    h += '<div class="bv2-radio-box">' +
      '<label class="bv2-radio' + (state.form.resMethod !== "file" ? " active" : "") + '"><input type="radio" name="bv2_resMethod" value="link" data-bv2-f="resMethod"' + (state.form.resMethod !== "file" ? " checked" : "") + '><span>Google Sheet link o Spreadsheet ID</span></label>' +
      '<label class="bv2-radio' + (state.form.resMethod === "file" ? " active" : "") + '"><input type="radio" name="bv2_resMethod" value="file" data-bv2-f="resMethod"' + (state.form.resMethod === "file" ? " checked" : "") + '><span>Upload `.xlsx` / `.csv` file mula sa PC ko</span></label>' +
      "</div>";
    h += '<div id="bv2ResLinkRow" style="' + (state.form.resMethod === "file" ? "display:none;" : "") + '">' +
      inp("resLink", "Google Sheet link o Spreadsheet ID (`link` param)", "https://docs.google.com/spreadsheets/d/.../edit", "text") +
      "</div>";
    h += '<div id="bv2ResFileRow" style="margin-bottom:10px;' + (state.form.resMethod === "file" ? "" : "display:none;") + '">' +
      '<label style="display:block;font-size:0.66rem;font-weight:600;text-transform:uppercase;color:var(--ink-dim);margin-bottom:5px;">Piliin ang `.xlsx` o `.csv` file (`fileBase64` + `fileName` — hindi nagse-save ng file sa Drive!)</label>' +
      '<input type="file" id="bv2ResFileInput" class="bv2-input" accept=".xlsx,.csv" style="padding:7px;">' +
      '<div class="bv2-muted" id="bv2ResFileNote" style="margin-top:6px;">' + resFileNoteText() + "</div></div>";
    h += '<div class="bv2-grid">' +
      specProgSelect("resProgram", "Program scope (`program` param — `ALL` = lahat ng programs)", "ALL programs (walang program filter)", "ALL") +
      batchSelect("resBatch", "Batch scope (`batch` param — hindi `group`! `ALL` = lahat ng batches)", { withAll: true }) +
      inp("resPassing", "Passing grade (`passing` — default 75)", "75", "number") +
      "</div>";
    h += modeRadios;
    h += chk("resAddMissing", "Allow adding missing passers (`addMissing` — idagdag ang mga passers sa result file na wala pa sa V2 `STUDENTS` bilang bagong rows; ang mga existing rows ng iba ay hindi pinapalitan!).");
    h += '<div class="bv2-actions">' +
      btn("Preview Results Link / File (zero writes sa STUDENTS)", "previewResults", "rsPrev", "btn-bv2-main") +
      btn("Import & Save Results to V2 `STUDENTS`", "importResults", "rsImport", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="RESULT LINKS">View V2 `RESULT LINKS` (history ng links) ↓</button>' +
      "</div>" + outBox("rsPrev") + outBox("rsImport") + "</div></div>";

    h += cardOpen("4B · Mula sa naka-paste na V2 `RESULTS` tab (`previewResultsTab` / `importResultsTab`)",
      "Kung mas gusto mong kopyahin (copy-paste) ang results table sa loob mismo ng **V2 workbook mo** sa tab na **`RESULTS`** (12 header columns sa header row 1), dito mo ito i-pre-preview at i-i-import papunta sa V2 `STUDENTS`! Read-only din ito sa `RESULTS` tab (tumatawid lamang ang results papunta sa `STUDENTS` cols ng grade, result, cert no., name difference).");
    h += '<div class="bv2-grid">' +
      specProgSelect("resTabProgram", "Program scope (`program`)", "ALL programs", "ALL") +
      batchSelect("resTabBatch", "Batch scope (`batch`)", { withAll: true }) +
      inp("resTabPassing", "Passing grade (`passing` — default 75)", "75", "number") +
      "</div>";
    h += chk("resTabAddMissing", "Idagdag din ang missing passers mula sa `RESULTS` tab papunta sa bagong rows ng `STUDENTS` (`addMissing`)?");
    h += '<div class="bv2-actions">' +
      btn("Preview from V2 `RESULTS` tab", "previewResultsTab", "rtPrev", "btn-bv2-main") +
      btn("Import from V2 `RESULTS` tab → V2 STUDENTS", "importResultsTab", "rtImport", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="RESULTS">View V2 `RESULTS` tab ↓</button>' +
      "</div>" + outBox("rtPrev") + outBox("rtImport") + "</div></div>";

    return h;
  }

  function resFileNoteText() {
    if (state.resFile) {
      var kb = Math.round(state.resFile.b64.length * 0.75 / 1024);
      return "Naka-select: <strong>" + esc(state.resFile.name) + "</strong> (~" + kb + " KB — ok na para sa Vercel payload limit!)";
    }
    return "Walang napiling file pa. Para sa files na mas malaki sa <strong>2.5 MB</strong>, gamitin na lang ang Google Sheet link option sa itaas (para hindi lampasan ang serverless request size limit).";
  }

  // ---------------- Panel 6 · Phase 4 Result Emails ----------------
  function panel_emails() {
    var h = '<div class="bv2-panel-title">Phase 4 · Result Emails — PASSED priority, FAILED per-student HELD lamang, kulang sa details = BLOCKED</div>';

    h += cardOpen("4C · Preview & Send Result Emails (`previewEmails` → `sendEmails` via MailApp)",
      "Ito ang pinaka-maingat na safety flow ng engine (`apps_script_v2/src/09_email.js`):\n\n1. `PASSED` priority: ang mga `ready` na sa scope ang automatic kasama sa preview lock (`lock.baseReadyRows`). Ang lahat ng **`FAILED` ay `HELD`** by default — **hindi mo sila mapapadalhan kung hindi mo i-tick isa-isa ang mismong checkbox ng bawat estudyante** sa lalabas na listahan pagkatapos ng Preview (`selectedFailedRows` na niri-rererecheck ng engine kontra `lock.heldRows`!).\n2. BLOCKED pa ang mga kulang sa details! Kapag sa `EMAIL PROGRAMS` tab ng V2 kulang pa ang `EXAM NAME`, `DESIGNATION`, `FORMS LINK`, membership email o application subject (hal. `CFAS` at `QB&XA` ngayon — makikita mo sa status chips sa baba!), ang estudyante ng program na iyon ay nasa state na **`BLOCKED` at `state.blocked` — hindi sinasama ng `mailPlanRun` sa sendable rows kahit mag-type pa ng confirm!** Punan muna ang V2 `EMAIL PROGRAMS` at `EMAIL INSTITUTES` tabs ninyo, tapos i-`Preview` ulit para sila'y maging `ready`.\n3. `SEND <count>` typed confirm + crash-safe fixed queue: bago mag-send ay may lalabas na modal kung saan ita-type mo ang eksaktong `SEND <bilang ng talagang ready na ipapadala>` (babalanggin ng server mismo kung ano ang eksaktong `N`!). Sa loob ng pag-send, bawat student na magiging `SENT` sa V2 `STUDENTS` ay sinasalat ng `emailStatus = \"SENDING\"` bago `MailApp.sendEmail` (crash-safe dedupe!), at sinasave ang log sa V2 `EMAIL LOG`. Kapag natapos ang isang send batch, **ginige-delete ng engine ang `BV2_MAIL_LOCK` para single-use ito** — bago ulit mag-send ay `Preview` muna muli!\n4. Sender: `MailApp` mula sa account na nag-deploy ng Apps Script Web App (kaya dapat ang V2 Web App deployer ay ang accounts na gusto mong nagse-send!), `replyTo` mula sa `EMAIL_REPLY_TO` setting (default `examresults@acti.ph`) — **walang Gmail inbox read scope** sa Apps Script!");
    h += '<div class="bv2-grid">' +
      specProgSelect("mailProgram", "Program (`program` — single code para malinis ang group mo, o `ALL` para sa lahat)", "ALL programs (lahat ng programs na may results)", "ALL") +
      batchSelect("mailBatch", "Batch (`batch` — `ALL` para sa lahat ng batch ng program, o specific batch label)", { withAll: true }) +
      "</div>";
    h += '<div style="font-size:0.7rem;font-weight:600;color:#475569;margin-bottom:3px;">Status ng `EMAIL PROGRAMS` details (click ang chip para i-select ang program na iyon):</div>';
    h += '<div class="bv2-pchips" id="bv2MailChips">' + mailChipsHtml() + "</div>";
    h += '<div class="bv2-actions">' +
      btn("Preview Result Emails (`previewEmails` — zero sending!)", "previewEmails", "emPrev", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-main" id="bv2SendMailBtn" data-bv2-special="sendEmails" disabled>Send Ready Emails (FAILED = HELD maliban sa naka-tick)</button>' +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="EMAIL PROGRAMS">View V2 `EMAIL PROGRAMS` ↓</button>' +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="EMAIL INSTITUTES">View V2 `EMAIL INSTITUTES` ↓</button>' +
      "</div>";
    h += '<div class="bv2-muted" id="bv2MailSendHint" style="margin-top:4px;">' + esc(mailSendHintText()) + "</div>";
    h += outBox("emPrev") + outBox("emSend") + "</div></div>";

    return h;
  }

  function mailChipsHtml() {
    if (!state.opts || !Array.isArray(state.opts.emailProgramsSummary) || !state.opts.emailProgramsSummary.length) {
      return '<span class="bv2-muted">Loading `emailProgramsSummary` mula sa `options`... (kung blangko pa rito, i-click ang `Refresh status / options` sa taas.)</span>';
    }
    var cur = String(state.form.mailProgram || "");
    return state.opts.emailProgramsSummary.map(function (p) {
      var okP = !!p.readyForEmails && !(p.missingCount > 0);
      var bg = okP ? "#dcfce7" : "#fee2e2", col = okP ? "#166534" : "#991b1b";
      var border = cur === p.code ? "border:2px solid var(--teal-dark);font-weight:700;" : "";
      var lab = p.code + (okP ? " ✓ ready setup" : " ✖ BLOCKED (" + p.missingCount + " missing)");
      return '<button type="button" class="bv2-pchip" data-bv2-pick-mailprog="' + esc(p.code) + '" style="background:' + bg + ';color:' + col + ";" + border + ' cursor:pointer;border-radius:999px;padding:4px 10px;border:1px solid transparent;" title="' + esc(p.name || p.code) + '">' + esc(lab) + "</button>";
    }).join("");
  }

  function mailSendHintText() {
    if (!state.mailHeld) return "I-click muna ang Preview Result Emails para makuha ang `BV2_MAIL_LOCK` mula sa engine. Ang Send button ay naka-disable hanggang hindi mo ginagawa ang preview.";
    var b = Number(state.mailHeld.baseReadyCount || 0), t = mailTickCount();
    if (b + t === 0) return "0 ang pwedeng i-send ngayon (lahat ay `HELD`, `BLOCKED`, `SENT` na, o walang results pa sa scope na ito — o i-tick mo muna ang mga FAILED na gusto mo ipadalhan).";
    return "Handa nang i-preview-lock para sa Send: " + b + " base ready PASSED" + (t ? " + " + t + " naka-tick na FAILED" : "") + ". Kapag nag-send na ito, kakailanganin ulit ng bagong Preview bago ang susunod na batch.";
  }

  // ---------------- Panel 7 · Phase 4 Blogger Updates ----------------
  function panel_bu() {
    var h = '<div class="bv2-panel-title">Phase 4 · Blogger Updates — inner `NAME:` clean up, grade, cert no., photo — SLUG at DATES AY HINDI GINALAW!</div>';

    h += cardOpen("4D · Preview & Apply Blogger Page Content Updates",
      "Nag-uupdate ng page content sa Blogger sa pamamagitan ng `PUT` na may body na `{title, content}` lang at `?publish=false` (`muteHttpExceptions: true` sa fetch ng engine, at may timeout handling!).\n\n**Mga garantiya ng engine dito (na-test ko nang eksakto):**\n• WALANG `url` na sinisend sa PUT body — kaya **hindi nagbabago ang URL slug** ng page! At `publish=false` lang — **hindi nagiging LIVE ang mga DRAFT pages at hindi nagbabago ang LIVE status ng Published pages**!\n• WALANG DATE CHANGES DITO: hindi hinihipo ng Blogger Updates ang `SINCE`, `VALID UNTIL`, o `DATE OF MEMBERSHIP` — **ang petsa ay nagbabago lamang sa tab na `Dates Update`**!\n• LOGO SAFETY: **Hindi pinapalitan ang logo `5L3LOXc.png`** (kapag `LOGO_URL` sa SETTINGS ay blank ay laging pinananatili ang existing logo URL na nasa page!).\n• Inner `NAME:` clean up: pag tinatawag nito ang inner name ay hinuhugot ang clean name (lalo na pag `cleanInnerName` on), kaya ang mga page na nagkakamali noon sa inner `NAME:` (katulad ng case ng page `mary-joy-escala-csa.html` na may nakasulat na `MAXENE FLOR O. ABOBO` sa inner NAME!) ay nao-ayos papunta sa clean student name!\n• **Mary Joy rule (`nameSource`):** default (`reg`) ay gumagamit ng clean registration/`STUDENTS` name (`MARY JOY TABARNILLA`, kasama ang `lastName` ng `STUDENTS` sa password helper) — at ipinapakita ng preview ang special note tungkol sa `MARY JOY ESCALA` conflict! Kapag sinadya mong pumili ng `16ZF` (`nameSource: \"16ZF\"`), doon lang gagamitin ang `16ZF` col A name (`MARY JOY ESCALA`).\n• **Photo priority (Mary Joy 2X2 rule!):** una ay photo link mula sa source row (`16ZF` col C `DRIVE LINK` o STUDENTS photo) at ang naka-match na file sa `photoFolderUrl` kung binigyan mo ng Google Drive photo folder link (`DONT POST...` filenames ay **laging hindi pinipili**, at ang ambiguous na parehong matches ay hindi pinipilit — report lang!). Ang V2 `STUDENTS` photo fallback (`photoStu2x2` — hal. ang registration 2X2 `1KUb...` ni Mary Joy na walang link sa `16ZF` col C `DRIVE LINK`) ay **HINDI AWTOMATIKONG ISINASALPAK** — **OPT-IN LAMANG** kapag naka-tick ang checkbox na `allowStuPhotoFallback` sa ilalim! Ang student photo style sa page ay may `height: auto !important` para hindi lumaki nang pahaba.");
    h += '<div class="bv2-grid">' +
      optHtmlPlain("buSource", "Source ng kukunin na estudyante (`source` param)", [
        { value: "16ZF", label: "`16ZF` Sheet1 (`UPDATES_SOURCE_ID` — read-only! Source links sa col C `DRIVE LINK`, PAGE IDs sa col G o STUDENTS)" },
        { value: "STUDENTS", label: "V2 `STUDENTS` passers (`RESULT=PASSED` o may `CERT NO.` at hindi `FAILED`, na may `PAGE ID`)" },
        { value: "BLOG UPDATES", label: "V2 `BLOG UPDATES` tab (`source` = `BLOG UPDATES` — basahin sa loob ng V2 workbook mo)" }
      ]) +
      optHtmlPlain("buProgram", "Program (`program` — para sa `16ZF` scope o `STUDENTS` program filter)", [{ value: "ACTIVE", label: "Use ACTIVE_PROGRAM from SETTINGS (default: CSA)" }].concat(progOptions(false, ""))) +
      batchSelect("buBatch", "Batch filter (`batch` — applicable para sa STUDENTS source filter; blank = all batches sa STUDENTS)", { withAll: true }) +
      "</div>";
    h += '<div class="bv2-note" id="bv2BuSourceNote" style="font-size:0.72rem;padding:8px 10px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">' + mdLite(buSourceNoteText()) + "</div>";
    h += '<div class="bv2-radio-box">' +
      '<label class="bv2-radio' + (state.form.buNameSource !== "16ZF" ? " active" : "") + '"><input type="radio" name="bv2_buNameSource" value="reg" data-bv2-f="buNameSource"' + (state.form.buNameSource !== "16ZF" ? " checked" : "") + '><span><strong>Clean Registration / STUDENTS name</strong> (`nameSource` default — hal. `MARY JOY TABARNILLA`)</span></label>' +
      '<label class="bv2-radio' + (state.form.buNameSource === "16ZF" ? " active" : "") + '"><input type="radio" name="bv2_buNameSource" value="16ZF" data-bv2-f="buNameSource"' + (state.form.buNameSource === "16ZF" ? " checked" : "") + '><span>Use `16ZF` col A name (`nameSource: "16ZF"` — opt-in lang, hal. `MARY JOY ESCALA`)</span></label>' +
      "</div>";
    h += chk("buCleanInnerName", "**Clean inner `NAME:`** (`cleanInnerName` — ON by default: ginagawang clean student name ang inner `NAME:` laman; uncheck lang kung ayaw mo)");
    h += chk("buCleanTitle", "**Clean page title** (`cleanTitle` — ON by default)");
    h += chk("buSyncStudents", "**Sync pabalik sa V2 `STUDENTS`** (`syncStudents` — ON by default; sa V2 cols 11–12 lang nagsusulat nito, hindi sa `16ZF`!)");
    h += chk("buModePending", "Para sa `BLOG UPDATES` source lamang: **i-skip ang mga rows na `UPDATED` na ang `STATUS` sa col K** (`mode: \"pending\"` — ON by default)");
    h += chk("buAllWithCert", "Para sa `STUDENTS` source: kung naka-tick ito (`allWithCert = true`), mga rows na may `CERT NO.` ang kukunin; kung naka-untick (engine default), mga `RESULT = PASSED` o may `CERT NO.` at hindi `FAILED` ang passers na kukunin.");
    h += chk("buAllowStuPhotoFallback", "**OPT-IN (OFF by default): `allowStuPhotoFallback` — Payagan ang photo mula sa V2 `STUDENTS` (`photoStu2x2`)** bilang fallback kapag walang photo link na nakuha mula sa `16ZF` col C `DRIVE LINK`. (Para sa `STUDENTS` source, ang V2 `STUDENTS` photo na mismo ang default photo.) **Iwanan unchecked kung gusto mo lamang ng photo galing sa mismong source link o sa Photo Folder.**");
    h += inp("buPhotoFolderUrl", "Optional Photo Folder URL (`photoFolderUrl` — Google Drive folder link ng mga 2X2 ID photos; i-check din ang subfolders niya!)", "https://drive.google.com/drive/folders/...", "text");
    h += '<div class="bv2-actions">' +
      btn("Preview Blogger Updates (chunked check ng pages — zero PUT!)", "previewBloggerUpdates", "buPrev", "btn-bv2-main") +
      btn("Apply Blogger Updates (`publish=false`, slug/dates/logo safe!)", "applyBloggerUpdates", "buRun", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="BLOG UPDATES">View V2 `BLOG UPDATES` tab ↓</button>' +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="UPDATES IMPORT">View V2 `UPDATES IMPORT` reference tab ↓</button>' +
      "</div>";
    h += '<div class="bv2-muted" style="margin-top:6px;">Maliliit na paalala tungkol sa `16ZF`: sinasabi ng `16ZF` preview summary kung ilang rows sa `16ZF` ang na-skip dahil ibang program (hal. `CAS` habang `ACTIVE_PROGRAM` ay `CSA`) o blanko ang `NAME` nila. Ang V2 `UPDATES IMPORT` tab ay reference tab lang para i-view — ang mga totoong sources ng Blogger Updates engine ay `16ZF`, `STUDENTS`, at `BLOG UPDATES` (ang `UPDATES IMPORT` ay hindi awtomatikong source ng engine).</div>';
    h += outBox("buPrev") + outBox("buRun") + "</div></div>";

    return h;
  }

  function buSourceNoteText() {
    var s = state.form.buSource || "16ZF";
    if (s === "STUDENTS") return "Pinili mo: **`STUDENTS`** — gagamit ng V2 `STUDENTS` rows na may `PAGE ID` at passers (`RESULT = PASSED` o may `CERT NO.`, basta hindi `FAILED`; kapag `allWithCert` naka-check ay sinesearch niya ang rows na may `CERT NO.`). Gumagana dito ang `program` at `batch` filter (`ALL` batch = walang batch filter).";
    if (s === "BLOG UPDATES") return "Pinili mo: **`BLOG UPDATES`** — gagamit ng rows ng V2 `BLOG UPDATES` tab (12 columns: `EMAIL`, `PROGRAM`, `FULL NAME`, `LAST NAME`, `IMGUR LINK` (photo link col E), `MEMBERSHIP NO` (col F), grade (col G), password (col H), `PAGE ID` (col I), at `STATUS` (col K)). Sa engine (`parseFromBlogUpdatesV2`) ang `BLOG UPDATES` source ay nagbabasa ng non-blank rows ng tab na ito (hindi ginagamit ang `program` dropdown filter nito — doon mo nase-set ang kung ano ang nasa tab na iyon!), at kapag `mode = \"pending\"` ay nilalaktawan ang mga `UPDATED` na sa col K.";
    return "Pinili mo: **`16ZF`** (default) — binabasa nito nang **READ-ONLY** ang `16ZF` spreadsheet (`UPDATES_SOURCE_ID`) sa tab na `Sheet1` (`UPDATES_SOURCE_TAB` sa SETTINGS). Hinahanap niya ang `PAGE ID` sa `16ZF` col G (at kung wala doon, kinukuha niya mula sa naka-link na V2 `STUDENTS` — **hindi niya sinasulat pabalik sa `16ZF`**!). Ang program filter nito ay ang `program` code na piliin mo (o `ACTIVE_PROGRAM` kung `ACTIVE`).";
  }

  // ---------------- Panel 8 · Dates Update ----------------
  function panel_dates() {
    var h = '<div class="bv2-panel-title">Additional — Dates Update: ang TANGING phase na pwedeng magpalit ng `SINCE` at `VALID UNTIL`!</div>';

    h += cardOpen("Dates Update (`previewDates` / `applyDates`) — auto `VALID UNTIL` = `SINCE + 2 years`",
      "Ito ang **nag-iisang phase** sa buong V2 system na nagpapalit ng mga dates sa loob ng Blogger pages (`SINCE` o `DATE OF MEMBERSHIP` at `VALID UNTIL`) gamit ang `replaceDatesOnly` (kaya **hindi nito ginagalaw ang logo, photo, inner `NAME:`, grade, o URL slug**, at gumagamit ito ng `?publish=false` + post-verify na pareho pa rin ang `url` ng page!).\n\n**Paano kukuha ng target dates ang engine:**\n• Kapag nilagyan mo ng laman ang **`since` box** sa ibaba: ang `SINCE` ay yan ang gagamitin, at kung **blanko** ang `validUntil` box, **awtomatiko siyang lalabas na `SINCE + 2 years`** (leap-year safe, hal. Feb 29 → Feb 28)! Puwede ring mag-lagay ng custom `validUntil`.\n• Kapag **blanko ang `since` box**: hahanapin ng engine ang tugmang row sa V2 **`BLOG DATES`** tab (`PROGRAM`, `BATCH`, `SINCE (DATE OF MEMBERSHIP)`, `VALID UNTIL`). Makakatanggap ka ng malinaw na message at direct link papunta sa V2 `BLOG DATES` tab kung blangko pa ang data rows doon (default ay blangko nga po iyan ngayon para walang hula-hulang petsa!).\n• **Batch safety:** ang `batch` filter ay gumagamit ng strict `normBatch` at `sameBatch` matching sa target students — kaya ang text na `BATCH` (walang numero) ay **HINDI papantayin sa `BATCH 09`**! Para sa all batches ng isang program, pumili ng `ALL batches` sa dropdown (ito ay explicit na sinusuportahan ng engine `up(pBatch) !== \"ALL\"`).\n• **Manual Page IDs:** pwede kang mag-paste ng specific numeric `pageIdsText` (comma o newline separated) — kung may manual IDs, **ang manual IDs lang ang magiging targets** (ni-bypass nila ang program/batch filter, pero `SINCE` at `VALID UNTIL` ay kukunin pa rin mula sa `since` box o mula sa matching `BLOG DATES` row!).");
    h += '<div class="bv2-grid">' +
      optHtmlPlain("datesProgram", "Program scope (`program` — blank = `ACTIVE_PROGRAM` ng SETTINGS)", [{ value: "", label: "ACTIVE_PROGRAM mula sa SETTINGS (default: CSA)" }].concat(progOptions(false, ""))) +
      batchSelect("datesBatch", "Batch scope (`batch` — default ACTIVE_BATCH mo; `ALL` = lahat ng batches ng program na iyon)", { withAll: true }) +
      inp("datesSince", "`since` (`SINCE` date — hal. `2026-11-30` o `November 30, 2026`; blank = hanapin sa V2 `BLOG DATES`)", "", "text") +
      inp("datesValidUntil", "`validUntil` (optional — blank = automatic `SINCE + 2 years`)", "", "text") +
      "</div>" +
      ta("datesManualIds", "Optional manual Blogger `PAGE ID`s (`pageIdsText` — numeric page IDs lang, hiwalay sa comma, space, o newline; hindi Blog ID!)", "Hal: 7503347554170772155, 5312806388103000852");
    h += '<div class="bv2-actions">' +
      btn("Preview Dates (`previewDates` — read-only `getPage` check)", "previewDates", "dPrev", "btn-bv2-main") +
      btn("Apply Dates to Locked Pages (type `UPDATE N` in confirm box!)", "applyDates", "dRun", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="BLOG DATES">View V2 `BLOG DATES` ↓</button>' +
      "</div>" + outBox("dPrev") + outBox("dRun") + "</div></div>";

    return h;
  }

  // ---------------- Panel 9 · Phase 5 Delete Failed & Guarded Trash ----------------
  function panel_phase5() {
    var h = '<div class="bv2-panel-title">Phase 5 · Guarded Delete Failed Pages — backup muna, malinis na lock, at typed `TRASH N`!</div>';

    h += cardOpen("5A · Phase 5 Delete FAILED — `previewDeleteFailed` / `applyDeleteFailed` (STUDENTS RESULT = FAILED lang!)",
      "Pinaka-protektado nito ang blog mo laban sa kamaliang pag-delete:\n\n• Sino lang ang kandidato: mga rows sa V2 `STUDENTS` na eksaktong **`RESULT` = `FAILED`** sa napiling `Group` (o `ALL`) + optional `program` — **hindi** ang mga absent sa results file (tandaan: `passers` import mode hindi naglalagay ng `FAILED` sa absent!), at **hindi** rin kasama ang mga student na may **grade ≥ passing grade** (`75%`) kahit nakasulat nang `FAILED` para safety (`planDeleteFailed` guard!).\n• Anti-shared / Anti-misassigned guards: hindi kasama ang `PAGE ID` na **nakatatakda sa higit sa isang estudyante** sa `STUDENTS`, ang naka-`TRASHED` na status, ang walang page, ang mga page na **blangko ang inner `NAME:`** sa Blogger, o ang page na **ang inner `NAME:` ay hindi tugma** sa pangalan ng estudyante (cloned/wrong-linked page guard!). Makikita mo lahat ng mga excluded names at kung bakit sila excluded sa Preview!\n• Backups before Trash: sa mismong pag-Apply (`applyDeleteFailed`), bago ilipat ang page sa Blogger Trash, **sine-save muna ng engine ang buong HTML ng page bilang `.html` file sa iyong private Google Drive folder na `ACTI V2 Page Backups`**! Kapag **nag-fail ang pag-save ng HTML backup, hindi niya binubura o nilalagay sa trash ang page** (laging safe!). LIVE pages ay dina-DELETE gamit ang Blogger `useTrash=true` (nasa Blogger Trash — recoverable!). Ang QRs sa Drive ay nilalagay din sa Drive Trash kung unshared na at naka-lock.\n• **Tungkol sa DRAFTs:** sa default (`allowDrafts` OFF), lahat ng `DRAFT` pages ay sini-skip. Kung i-tick mo ang `allowDrafts` sa ibaba, ipinaaalaala ko sa iyo na sa engine code (`11_dates_phase5.js`) ang DRAFT pages na naka-lock ay tinatanggal via `bDeletePermanentDraft` (permanent delete sa Blogger para sa drafts dahil hindi nati-trash sa Blogger Trash ang drafts!) — **pero bago iyon ay naka-save na din sa Drive ang kanilang `.html` backup!** Kaya tanging kapag sadyang gusto mo lang naka-tick ito.");
    h += '<div class="bv2-grid">' +
      batchSelect("delFailGroup", "Group / Batch ng mga `FAILED` rows (`group` sa V2 STUDENTS)", { withAll: true }) +
      specProgSelect("delFailProgram", "Program filter (optional — `ALL` para sa lahat ng programs sa group na iyon)", "ALL programs", "ALL") +
      "</div>";
    h += chk("delFailAllowDrafts", "Include DRAFT pages (`allowDrafts` — **OFF by default**; kapag naka-check, DRAFT pages sa failed lock ay permanently deleted sa Blogger **matapos** ma-save ang kanilang `.html` backup sa Drive! OFF = DRAFTs ay laging hindi hinihipo!)");
    h += chk("delFailAllowMissingGrade", "Allow missing grade (`allowMissingGrade` — **OFF by default**; i-check mo lang ito kung talagang gusto mong ma-include ang `FAILED` students na blangko o hindi mabasa ang numeric `GRADE` nila sa STUDENTS)");
    h += '<div class="bv2-actions">' +
      btn("Preview Phase 5 (`previewDeleteFailed` — may getPage verify, zero deletes!)", "previewDeleteFailed", "fPrev", "btn-bv2-main") +
      btn("Trash Locked FAILED Pages (HTML backup → Trash → type `TRASH N`)", "applyDeleteFailed", "fRun", "btn-bv2-danger") +
      "</div>" + outBox("fPrev") + outBox("fRun") + "</div></div>";

    h += cardOpen("5B · Guarded Trash ng Manual Page IDs — LIVE pages only (`previewGuardedTrash` / `applyGuardedTrash`)",
      "Para naman ito kung may specific `PAGE IDs` kang type o galing sa ibang source na gusto mong ilipat sa **Blogger Trash** gamit ang same guarded pattern:\n\n• Ilalagay mo ang mga numeric page IDs sa box (`pageIdsText`).\n• Sa Preview ay kinukuha ng engine via `getPage` ang bawat ID. **LIVE pages lamang** ang nilalagay sa lock (`lockedLiveTargets`); ang mga `DRAFT` pages, mga `NOT FOUND` o 404 IDs, o mga non-LIVE status ay **sini-skip at sinasabi kung bakit** (`skippedDraftsOrNotFound`)! Inaayos din nito ang mga duplicate IDs na ipinaste mo.\n• Sa Apply (`applyGuardedTrash`): kailangan ang exact **`TRASH N`** mula sa Preview, pagkatapos ay nililipat niya lang sa **Blogger Trash (`useTrash=true`)** ang mga IDs na totoo pa ring `LIVE` pag-check ulit niya bago mag-trash (`useTrash=true` = recoverable sa Blogger Trash sa loob ng mga 30 araw, zero hard-deletes!).\n• **Matagal na paalaala tungkol dito sa 5B vs 5A:** Ang **5B** ay direktang LIVE pages → Blogger Trash (`useTrash=true`), **hindi ito gumagawa ng `.html` backup file sa Drive** (kung gusto mo ay manual mo i-backup o gamitin ang 5A na may built-in backup). At hindi din ginagalaw ng 5B ang mga QR files sa Drive.");
    h += ta("guardIdsText", "Mga Page IDs na ipre-preview para sa Guarded Trash (`pageIdsText` — deduplicated automatically)", "7503347554170772155\n5312806388103000852");
    h += '<div class="bv2-actions">' +
      btn("Preview Guarded Trash (`previewGuardedTrash`)", "previewGuardedTrash", "gPrev", "btn-bv2-main") +
      btn("Trash Locked LIVE Pages (`applyGuardedTrash` — `useTrash=true`)", "applyGuardedTrash", "gRun", "btn-bv2-danger") +
      "</div>" + outBox("gPrev") + outBox("gRun") + "</div></div>";

    return h;
  }

  // ---------------- Panel 10 · Phase 6 Cert & ID Lists ----------------
  function panel_phase6() {
    var h = '<div class="bv2-panel-title">Phase 6 · Certificate & Membership `.xlsx` — direct download sa computer mo, hindi nagbubukas ng Google Sheet tab!</div>';

    h += cardOpen("Phase 6 · Step 1: `certCheck` (sino ang passers na may cert no.) → Step 2: pumili at mag-download ng `.xlsx`!",
      "Dalawang malinaw na steps dito:\n\n**Step 1 — I-click ang `Run Cert Check`:** tinitingnan nito ang mga passers sa V2 `STUDENTS` (`RESULT` ay `PASSED`, o grade ≥ passing grade at hindi naka-`FAILED`!) sa piniling scope. Lalabas sa table kung sino sila, ang pangalan sa Certificate (proper case at one middle initial), ang `CERT. NO.` nila, at kung sino ang **may missing `CERT NO.` o `FOR UPDATE`** (col AA) o may `NAME DIFFERENCE` note (col AC — mula sa pagkakaiba ng registration name vs result file name!).\n\n**Step 2 — I-tick ang mga isasama mo at mag-export:**\n• Sa checkbox list na lalabas sa ilalim ng Cert Check result, awtomatikong **naka-TICK ang mga passers na MAY kumpletong `CERT NO.`** at **naka-UNTICK ang mga walang `CERT NO.` o naka-`FOR UPDATE`** para hindi harangin ng missing cert numbers ang download mo! Kapag binaguhin mo ang mga ticks, ang mga naka-untick ang siyang papasok bilang `excludeRows` ng engine (`certExport`).\n• Kapag may natitira pang naka-tick na `hasMissing` (walang cert no.) kapag pinindot mo ang Export, **tumatanggi ang engine (`missingCertNumbers`)** para walang blangko o `FOR UPDATE` na lumabas sa certificate o ID! Punan ang `CERT NO.` sa V2 `STUDENTS` col AA o i-untick sila.\n• Ang mga `NAME` / `FIRST NAME` / `MIDDLE NAME` / `LAST NAME` sa listahan ay gamit ang **registration name ng estudyante** (hindi pinapalitan ng result file spelling!), kaya kapag may `NAME DIFFERENCE` notes sa mga kasama mo sa export, kailangan i-tick mo ang `confirmNameDiff` checkbox para isama sila nang nakumpirma.\n\n**EXACT `.xlsx` FORMAT (parehong `CC` format):**\n• **Certificate `.xlsx`** (`kind: \"certificate\"` — default): sheet name **`Certificate`**, columns **`NAME`** (width **36**) at **`CERT. NO.`** (width **18** — plain text `inlineStr` / `@`!).\n• **Membership `.xlsx`** (`kind: \"membership\"`): sheet name **`Membership`**, 4 columns na **`FIRST NAME`, `MIDDLE NAME`, `LAST NAME`** (CAPS format — first name with initial rule, buong middle name o blangko kung `N/A`, last name CAPS — width **26** bawat isa!) at **`CERT. NO.`** (width **18** — text din!).\n• **Paano mo makukuha:** direktang `.xlsx` download sa iyong computer mula sa base64 na binalik ng Apps Script (via Blob + temporary `<a download>` click — **hindi nito binubuksan ang Google Sheet**!). Gumagawa rin siya ng extra backup copy sa private Drive folder mo na `ACTI V2 ID & Cert Lists` (may link na lang dito sa result kung interesado ka — hindi ito awtomatikong binubuksan!).");
    h += '<div class="bv2-grid">' +
      specProgSelect("certProgram", "Program filter (`program` — specific code o `ALL` para sa lahat ng programs)", "ALL programs (walang program filter)", "ALL") +
      batchSelect("certBatch", "Batch filter (`batch` — `ALL` para sa lahat ng batches o specific batch label)", { withAll: true }) +
      "</div>";
    h += '<div class="bv2-actions">' + btn("Run Cert Check (`certCheck` — Preview/Check lang)", "certCheck", "cPrev", "btn-bv2-main") + "</div>" + outBox("cPrev");
    h += '<hr style="border:none;border-top:1px solid #eef2f7;margin:14px 0 10px 0;">';
    h += '<div class="bv2-note" style="font-weight:600;margin-bottom:6px;">Piliin ang format ng `.xlsx` file na gusto mong i-download (gamit ang mga naka-tick sa Cert Check sa itaas):</div>';
    h += '<div class="bv2-radio-box">' +
      '<label class="bv2-radio' + (state.form.certKind !== "membership" ? " active" : "") + '"><input type="radio" name="bv2_certKind" value="certificate" data-bv2-f="certKind"' + (state.form.certKind !== "membership" ? " checked" : "") + '><span><strong>Certificate List `.xlsx`</strong> — `NAME` (w36) + `CERT. NO.` (w18)</span></label>' +
      '<label class="bv2-radio' + (state.form.certKind === "membership" ? " active" : "") + '"><input type="radio" name="bv2_certKind" value="membership" data-bv2-f="certKind"' + (state.form.certKind === "membership" ? " checked" : "") + '><span><strong>Membership List `.xlsx`</strong> — `FIRST/MIDDLE/LAST` CAPS (w26) + `CERT. NO.` (w18)</span></label>' +
      "</div>";
    h += chk("certConfirmDiff", "`confirmNameDiff` — **Confirm name differences (use registration name on certificate)** (kailangang naka-check ito kapag may kasamang passers na may `NAME DIFFERENCE` note!)");
    h += chk("certFillForIdList", "`fillForIdList` — Fill din ang V2 `FOR ID LIST` tab (12 cols, kasama ang `SIGNATURE` mula sa `STUDENTS`) bago i-download (optional — sa V2 lang ito nagsusulat!)");
    h += '<div class="bv2-actions">' +
      btn("Download `.xlsx` Now (gamit ang ticks sa Cert Check)", "certExport", "cExport", "btn-bv2-main") +
      '<button type="button" class="btn-bv2-sec" data-bv2-open-tab="FOR ID LIST">View V2 `FOR ID LIST` ↓</button>' +
      "</div>" + outBox("cExport") + "</div></div>";

    return h;
  }

  // ---------------- Persistent bottom tools: Run Log + Pause/Resume + Tab Viewer ----------------
  function sideToolsHtml() {
    var h = '<div class="bv2-panel-title">V2 Tools — `RUN LOG` · Queue `PAUSED` toggle · Live V2 Tab Viewer (22 viewable tabs nang hindi nagbubukas ng Google Sheet tab!)</div>';

    h += cardOpen("Run Log & Engine Queue Controls (`RUN LOG` tab sa V2)", "Ang mga aksyon ng engine ay nagsusulat ng audit trail sa V2 `RUN LOG` tab (at hindi sa ibang spreadsheet!). Ang `Pause queue` / `Resume queue` ay nagba-bago ng `PAUSED` sa V2 `SETTINGS` — nakakahinto ito sa mga queue loops gaya ng `Create Pages`, `QR`, `Sync Pages`, `Blogger Updates`, at `sendEmails` sa dulo ng kanilang safe chunk!");
    h += '<div class="bv2-actions">' +
      btn("Load / Refresh RUN LOG", "openRunLog", "tlRunLog", "btn-bv2-main") +
      btn("Pause Queue (`PAUSED = YES`)", "pauseQueue", "tlPause", "btn-bv2-sec") +
      btn("Resume Queue (`PAUSED = NO`)", "resumeQueue", "tlResume", "btn-bv2-main") +
      "</div>" + outBox("tlPause") + outBox("tlResume") + outBox("tlRunLog") + "</div></div>";

    var tabList = VIEW_TABS.map(function (t) { return { value: t, label: t + (t === "maps" ? " (school/course approval mappings)" : "") }; });
    h += cardOpen("V2 Tab Viewer (`readTab` — 30 rows kada page, may search box at Prev/Next!)",
      "Mabilis na pag-view ng mga tabs ng V2 workbook mo nang hindi mo ginagalaw o binubuksan sa magulong Google Sheets tabs — lahat ay via `/api/blogger-v2` papunta sa `readTab` ng Apps Script (`page` sa engine ay **0-based** at sinisingkronisado ko sa pagination buttons ko rito!).\n\nPaalala: ito ay **viewer lamang**. Kung kailangang baguhin ang mga cells ng `SCHEDULE`, `BLOG DATES`, `maps` (`STATUS = APPROVED` at `APPROVED VALUE`), o `EMAIL PROGRAMS` / `EMAIL INSTITUTES` details, may link na lalabas sa ilalim ng bawat view na magbubukas sa mismong tamang tab ng V2 workbook sa Google Sheets kapag ikaw mismo ang pipindot!");
    h += '<div class="bv2-grid">' +
      optHtmlPlain("viewerTab", "Piliin ang V2 tab (`tab` — isa sa 22 non-guide tabs)", tabList) +
      inp("viewerSearch", "Search text (`search` — hinahanap sa buong row)", "Hal. apelyido, batch, o status...", "text") +
      "</div>";
    h += '<div class="bv2-actions">' +
      btn("Load / Refresh Tab", "readTab", "tlTab", "btn-bv2-main") +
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
          "<div>" +
            "<h2>Blogger Auto V2 — Control Center UI + Apps Script Engine</h2>" +
            '<div class="bv2-sub">Control Center ang front-end (tables, buttons, checkboxes, progress bar). Ang mismong engine (sheets, Drive QRs/photos/backups, Blogger pages/updates/dates/trash, result `.xlsx` parsing, MailApp emails, cert `.xlsx` writer) ay ang <strong>Google Apps Script Web App</strong> na nakakabit sa V2 workbook mo — kaya walang CORS o tab-timeout issue sa browser mo, at <strong>strictly read-only</strong> ang external sheets!</div>' +
            '<div class="bv2-linkbar">' +
              '<a class="bv2-a-link" href="' + esc(DEFAULT_V2_URL) + '" target="_blank" rel="noopener noreferrer">V2 Workbook ↗</a>' +
              '<a class="bv2-a-link" href="' + esc(DEFAULT_QR_URL) + '" target="_blank" rel="noopener noreferrer">Drive QR Folder ↗</a>' +
              '<a class="bv2-a-link" href="https://www.blogger.com/blog/posts/7849997954804289339" target="_blank" rel="noopener noreferrer">Blogger Admin ↗</a>' +
            "</div>" +
          "</div>" +
          '<div class="bv2-topbtns">' +
            '<button type="button" class="btn-bv2-sec" data-bv2-special="reloadOptions" id="bv2ReloadOptsBtn">Refresh status</button>' +
            '<button type="button" class="btn-bv2-sec" data-bv2-special="scrollRunLog">Run Log</button>' +
          "</div>" +
        "</div>" +
        '<div id="bv2TopStatus" style="margin-top:10px;"></div>' +
      "</div>" +

      '<div id="bv2Flash"></div>' +

      '<div class="bv2-progress" id="bv2Progress">' +
        '<div style="font-size:0.77rem;" id="bv2ProgressLbl">Working...</div>' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<span class="bv2-muted" id="bv2ProgressSub"></span>' +
          '<button type="button" class="btn-bv2-sec" data-bv2-special="stopRun" style="padding:4px 10px;font-size:0.7rem;">Stop after this chunk</button>' +
        "</div>" +
      "</div>" +

      '<div class="bv2-tabs">' + tabsBtns + "</div>" +
      '<div id="bv2MainArea">' + tabContentHtml(state.view) + "</div>" +

      '<hr style="border:none;border-top:1px solid var(--line,#e2e8f0);margin:20px 0 14px 0;">' +
      '<div id="bv2ToolsArea">' + sideToolsHtml() + "</div>" +

      '<div style="margin:8px 0 16px;font-size:0.68rem;color:#64748b;line-height:1.5;">Tips: (1) External spreadsheets `1Yzru0...` (registration), `18Rk...` (master), at `16ZF...` (updates) ay **laging read-only** — lahat ng writes ng engine ay pumupunta lang sa V2 workbook mo (`1xaW06...`) at sa Blogger pages mismo. (2) Huwag i-close ang browser tab habang may tumatakbong chain na may progress bar — kung gusto mo itigil ng maayos, pindutin ang **Stop after this chunk** (hihinto siya pagkatapos ng kasalukuyang ~20–25s chunk ng engine). (3) Wala rito na awtomatikong nagbubukas ng bagong browser tab maliban kung ikaw mismo ang pipindot sa mga link na `<a target=\"_blank\">`.</div>' +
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
        "<strong>Connection Setup Needed — Hindi pa naka-link ang Apps Script Engine sa Vercel bridge (`/api/blogger-v2`)</strong><br>" +
        mdLite(state.optsError || "Walang `BLOGGER_V2_GAS_URL` o `BLOGGER_V2_GAS_TOKEN` na naka-set sa Vercel environment.") +
        "<div style=\"margin-top:8px;font-weight:600;\">4 steps para gumana (nasusulat din sa setup guide ng deliverables):</div>" +
        '<ol style="margin:6px 0 0 20px;line-height:1.7;">' +
          "<li>Buksan ang <strong>Apps Script editor</strong> ng V2 workbook mo (<a href=\"" + esc(DEFAULT_V2_URL) + "\" target=\"_blank\" rel=\"noopener noreferrer\">open V2</a> → Extensions → Apps Script), paste and save ang `Code.gs` mula sa `Code.gs` deliverable mo.</li>" +
          "<li>Piliin sa function dropdown ang **`setupWebToken`** tapos pindutin ang <strong>Run (`▶`)</strong> → i-copy ang token na lalabas sa popup!</li>" +
          "<li>Mag-Deploy → New deployment → Type: <strong>Web app</strong>, <strong>Execute as: Me</strong> (account mo na Blog Admin ng `acti-passers.com`!), <strong>Who has access: Anyone</strong>. I-copy ang Web App `/exec` URL.</li>" +
          "<li>Sa Vercel → `controlcenter` → Settings → Environment Variables, magdagdag ng <strong>`BLOGGER_V2_GAS_URL`</strong> (ang `/exec` URL) at <strong>`BLOGGER_V2_GAS_TOKEN`</strong> (ang token mula sa `setupWebToken`) para sa <strong>Production at Preview</strong>, tapos <strong>Redeploy</strong> ang website.</li>" +
        "</ol></div>";
      return;
    }
    if (state.optsError) {
      box.innerHTML = '<div class="bv2-banner bv2-banner-danger"><strong>Hindi nakuha ang `options` mula sa engine:</strong><br>' + mdLite(state.optsError) +
        '<div style="margin-top:6px;font-size:0.71rem;">Tingnan mo rin ang `SETUP-GUIDE.md` (kung Web App ito na may `Who has access` na `Only myself` ay lalabas ang Google Sign-in page — dapat `Anyone`; kung lumang code pa sa deployment, gumawa ng <strong>New version</strong> sa `Deploy → Manage deployments`).</div></div>';
      return;
    }
    if (state.opts) {
      var o = state.opts;
      var groupsN = (o.groups || []).length;
      var paused = !!o.paused;
      var chips = '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;">' +
        '<span class="bv2-badge bv2-badge-ok">Engine Connected ✓</span>' +
        '<span class="bv2-badge bv2-badge-muted">Active: ' + esc(o.activeProgram || "CSA") + " · " + esc(o.activeBatch || "—") + "</span>" +
        '<span class="bv2-badge ' + (groupsN ? "bv2-badge-ok" : "bv2-badge-warn") + '">V2 `GROUPS` batches sa options: ' + groupsN + "</span>" +
        (paused
          ? '<span class="bv2-badge bv2-badge-bad" style="padding:4px 10px;">PAUSED = YES — tumitigil ang queues (pindutin ang Resume Queue sa Tools sa baba!)</span>'
          : '<span class="bv2-badge bv2-badge-ok">Queue: Active (`PAUSED = NO`)</span>') +
        "</div>";
      var gNote = groupsN ? "" : ('<div class="bv2-banner bv2-banner-info" style="margin-bottom:0;">' + mdLite(o.groupsSourceNote || "Wala pang batch groups sa `groups` list — i-Sync muna ang `SOURCE` para mag-mirror ng `PROGRAM` `GROUPS` sa V2!") + "</div>");
      box.innerHTML = chips + gNote;
      return;
    }
    box.innerHTML = '<div class="bv2-muted" style="font-size:0.75rem;"><span class="bv2-spin"></span>Kinokonekta sa Apps Script engine via `/api/blogger-v2` (`options`)...</div>';
  }

  function syncSelectOptions() {
    paintMailChips();
    updateDynamicTexts();
  }
  function paintMailChips() {
    var c = byId("bv2MailChips");
    if (c) c.innerHTML = mailChipsHtml();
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
    // Disable run buttons while a foreground task is running (except Stop button & tab viewer which is quick — disable all run buttons for clean UX):
    allBtns.forEach(function (bEl) {
      if (bEl.getAttribute("data-bv2-special") === "stopRun") return;
      if (bEl.id === "bv2SendMailBtn") return; // handled above
      if (bEl.getAttribute("data-bv2-run") || bEl.getAttribute("data-bv2-special")) {
        if (state.busy) bEl.disabled = true;
        else if (bEl.getAttribute("data-prev-disabled") === "1") bEl.disabled = true;
        else bEl.disabled = false;
      }
    });

    var hint = byId("bv2MailSendHint");
    if (hint) {
      if (state.busy) hint.textContent = "May tumatakbong task sa Apps Script — hintayin matapos o gamitin ang Stop after this chunk.";
      else if (!state.mailHeld) hint.textContent = mailSendHintText();
      else if (!mailFormMatchesLock()) hint.textContent = "Binago mo ang Program o Batch sa dropdown simula nung huling Preview! I-click ulit ang `Preview Result Emails` para sa bagong program/batch scope bago mo mapindot ang Send (laging preview-first ang lock!).";
      else hint.textContent = mailSendHintText();
    }
    paintCreateModeHint();
  }

  function paintCreateModeHint() {
    var el = byId("bv2CreateModeHint");
    if (!el) return;
    var cr = state.lastPrev.cr;
    if (cr) {
      el.textContent = "Huling na-preview: Group = `" + (cr.group || "ALL") + "`, Program = `" + (cr.program || "ALL") + "`, Mode = `" + (cr.mode || "DRAFT") + "`" +
        (cr.allowConsentOverride ? ", with consent override." : ".") + " Ang `Create Pages` button ay gumagamit ng exact settings na iyon mula sa huling Preview.";
    } else {
      el.textContent = "Current choice mo ngayon: `" + (state.form.createMode || "DRAFT") + "` — makikita mo ang final na magiging isasangguni sa `Create Pages` button sa linyang ito matapos ka mag-Preview.";
    }
  }

  function renderGuardStatusTexts() {}
  function restoreMainSlots() {
    if (!state.root) return;
    Object.keys(state.results).forEach(function (slot) {
      var box = byId("bv2Out_" + slot);
      if (box) {
        var saved = state.results[slot];
        box.innerHTML = resultHtml(saved.data, Object.assign({}, saved.meta || {}, { slot: slot }));
      }
    });
    updateActionButtonsState();
  }

  function putLocalMsg(slot, title, message, kind) {
    var res = { ok: false, title: title || "Notice", error: message || "", message: message || "" };
    state.results[slot] = { data: res, meta: { isLocalNotice: true } };
    var box = byId("bv2Out_" + slot);
    if (box) box.innerHTML = resultHtml(res, { title: title, isPreview: false });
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
  function guardedApply(opts) {
    if (state.busy) return;
    syncFormFromRoot();
    var baseP = Object.assign({}, opts.baseParams || {});
    state.busy = true; // hold run buttons during probe:
    state.busyLabel = opts.label || "Checking confirmation";
    state.progressText = "Kumukuha ng exact confirmation phrase mula sa server (zero writes / zero sends pa ito)...";
    paintProgress();
    updateActionButtonsState();

    // Probe = eksaktong baseParams (hal. may `selectedFailedRows`) PERO WALANG `typedConfirm`:
    callGs(opts.action, baseP).then(function (probe) {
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
        putLocalMsg(opts.slot, opts.title || "Confirm needed", (probe && (probe.error || probe.message)) || "Hindi nakuha ang confirmation phrase mula sa server.");
        return;
      }
      if (opts.blockZero !== false && / (?:0)$/.test(phrase)) {
        putLocalMsg(opts.slot, "0 items sa naka-lock na queue", opts.zeroMessage || ("Ang server ay nag-compute ng **`" + phrase + "`** — ibig sabihin **0** ang maii-process kapag tinuloy mo iyan (mga DRAFTs/missing ay na-skip o walang tao sa `ready` queue). Mas mainam kung mag-aayos o mag-Preview ulit kaysa magpatakbo ng `" + phrase + "`!"));
        return;
      }
      confirmDialog({
        title: opts.title || "Confirm Action",
        requireText: phrase,
        okLabel: opts.okLabel || "Confirm & Run",
        danger: !!opts.danger,
        message: opts.message || (probe && (probe.error || probe.message)) || "Para matuloy, type eksaktong `" + phrase + "` sa kahon sa ibaba."
      }).then(function (okGo) {
        if (!okGo || !state.active) return;
        runAction({
          action: opts.action,
          slot: opts.slot,
          isPreview: false,
          isApply: true,
          label: opts.label || opts.action,
          params: Object.assign({}, baseP, { typedConfirm: phrase })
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
        afterDone: function (res) { if (res && res.ok !== false) loadOptions(true); }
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
        resultMeta: { title: "Build FOR POSTER sa V2" }
      });
    },
    buildThisWeek: function () {
      confirmDialog({
        title: "Build FOR POSTER (THIS WEEK)",
        message: "Ito ay magsusulat sa **V2 `FOR POSTER (THIS WEEK)`** tab (mga cells A2:P ay lalaman ng bagong window ng mga exam dates mula sa V2 `SCHEDULE` — **16 columns, walang `RESULT` col**). External sheets hindi galawin. Gusto mo bang ituloy?"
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
        putLocalMsg("stApply", "Preview muna bago mag-Apply", "Pindutin mo muna ang **Preview FOR BLOGGER List** para sa group/batch na gusto mo — ang mismong settings ng preview ang gagamitin sa pag-write sa V2 `STUDENTS` at V2 `FOR BLOGGER`.");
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
        putLocalMsg("crApply", "Preview Create Pages muna!", "Bago gumawa ng anumang page sa blog, kailangan mo munang pindutin ang **Preview Create Pages** sa itaas para makita ang exact listahan (`willCreate`, mga already-have-page na lalaktawan, at mga `HELD` students na may kulang na consent/2X2 o `DONT POST`!) at para ma-lock ang `mode` (`DRAFT` o `LIVE`) na nakuha mo roon.");
        return;
      }
      var p = Object.assign({}, cr);
      confirmDialog({
        title: "Confirm Create Blogger Pages (`" + (cr.mode || "DRAFT") + "`)",
        message: "Gagawa ng bagong Blogger pages ang engine para sa mga **bagong pasok** sa napreview mo na scope: Group **`" + esc(cr.group) + "`**, Program **`" + esc(cr.program || "ALL") + "`**, mode **`" + esc(cr.mode) + "`** (`isDraft: " + (cr.mode === "LIVE" ? "false" : "true") + "`).\n\n- Ang mga may page na (naka-check laban sa buong blog!) ay hindi gagawan ng duplicate.\n- Ang mga `HELD` at `DONT POST` ay hindi gagawan.\n- Sa V2 `STUDENTS` at V2 `FOR BLOGGER` lang ilalagay ang bagong `PAGE ID`s (hindi sa `16ZF`!).",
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
        putLocalMsg("rsPrev", "Walang file na naka-select", "Pinili mo ang **`.xlsx` / `.csv` file upload** mode — pumili muna ng file sa file picker box sa taas, o lumipat sa **Google Sheet link** mode!");
        return;
      }
      if (state.form.resMethod !== "file" && !p.link) {
        putLocalMsg("rsPrev", "Walang link na nailagay", "Ilagay ang Google Sheet link o Spreadsheet ID ng result file mo sa text box (o lumipat sa `.xlsx` file upload).");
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
        putLocalMsg("rsImport", "Preview muna ng Results", "Mag-click muna ng **Preview Results** sa itaas para makita mo kung ilang `PASSED` o `FAILED` at cert numbers ang makikita sa file/link bago ito i-save sa V2 `STUDENTS`!");
        return;
      }
      if (p.mode === "all") {
        confirmDialog({
          title: "Confirm `all` Mode — type `ALL`",
          requireText: "ALL",
          danger: true,
          okLabel: "Save Results (`mode: all`)",
          message: "Pinili mo ang **`mode: \"all\"`** — ang mga estudyante sa piniling program/batch scope na **wala sa file** ay maa-mark bilang **`FAILED`** sa V2 `STUDENTS` (ang mga mula sa `RANK`/`QUIZ` tabs ay hindi kailanman isinasama!). Para siguradong sadyang ito ang gusto mo, type **`ALL`**."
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
          state.mailLockFormKey = p.program + "|" + p.batch;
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
        putLocalMsg("buRun", "Preview Blogger Updates muna!", "Kailangan ng Apps Script ng aktibong `BV2_BU_LOCK` mula sa `previewBloggerUpdates` (kaya ang Apply dito ay gumagamit ng exact preview settings mo, hindi ng mga bago pa na pinagpalit-palitan sa form).");
        return;
      }
      confirmDialog({
        title: "Apply Blogger Updates (`publish=false`)",
        message: "I-a-apply sa Blogger ang updates mula sa huling Preview mo (`source`: **`" + esc(p.source || "16ZF") + "`**).\n\n• PUT body ay `{title, content}` lang sa `publish=false` — hindi magbabago ang URL slug o publish status.\n• Hindi gagalawin ang `SINCE`/`VALID UNTIL`/`DATE OF MEMBERSHIP`.\n• Hindi mapapalitan ang logo `5L3LOXc.png`.\n• Photo fallback 2X2 (`allowStuPhotoFallback`): **" + (p.allowStuPhotoFallback ? "ON (sinadya mong naka-check sa Preview)" : "OFF (default — hindi isasama kung walang ibang photo)") + "**.",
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
        putLocalMsg("dRun", "Preview Dates muna", "Kailangang mag-Preview muna (`previewDates`) para makuha ang exact locked `PAGE IDs` at target `SINCE`/`VALID UNTIL` sa Apps Script. Kung nagka-error ang Preview tungkol sa `BLOG DATES`, maglagay muna ng `since` date sa box o punan ang V2 `BLOG DATES` tab.");
        return;
      }
      guardedApply({
        action: "applyDates", slot: "dRun", title: "Confirm Dates Update on Locked Pages",
        fallbackPhrase: state.datesLock.phrase, label: "Applying locked SINCE / VALID UNTIL", okLabel: "Update Dates",
        message: "Ilalapat ang naka-lock na `SINCE = " + (state.datesLock.since || "") + "` at `VALID UNTIL = " + (state.datesLock.until || "") + "` sa **" + state.datesLock.count + "** exact `PAGE ID`s mula sa iyong huling Dates Preview (gamit ang `?publish=false`, walang pagbabago ng URL slug o ibang part ng page!)."
      });
    },

    previewDeleteFailed: function () {
      var p = delFailParams();
      runAction({ action: "previewDeleteFailed", params: p, slot: "fPrev", label: "Preview Phase 5 (`getPage` verification)", isPreview: true });
    },
    applyDeleteFailed: function () {
      if (!state.delFailLock) {
        putLocalMsg("fRun", "Preview Phase 5 muna", "Kailangan ng valid `Phase 5 Preview` lock mula sa `previewDeleteFailed` sa itaas bago mag-Apply.");
        return;
      }
      guardedApply({
        action: "applyDeleteFailed", slot: "fRun", title: "Trash Locked FAILED Pages (HTML backup first)",
        fallbackPhrase: state.delFailLock.phrase, label: "Backing up HTML → Blogger Trash", okLabel: "Backup & Trash", danger: true,
        message: "Gagawin ng engine bago i-trash: **sine-save muna ang `.html` backup ng bawat page sa Drive folder `ACTI V2 Page Backups`**. Kung nag-fail ang backup ng isang page ay hindi siya tinatanggal. Ang LIVE pages ay lilipat sa **Blogger Trash (`useTrash=true`)**!" +
          (state.delFailLock.count === 0 ? "\n\n⚠️ PAALALA: **0** ang na-lock sa Preview — hindi naman magiging produktibo ang mag-`TRASH 0`, tingnan mo muna ang Preview summary kung bakit walang na-lock!" : "")
      });
    },

    previewGuardedTrash: function () {
      var ids = String(state.form.guardIdsText || "").trim();
      if (!ids) { putLocalMsg("gPrev", "Walang Page IDs na nailagay", "Mag-paste muna ng numeric Blogger Page IDs (18–19 digits — hal. `7503347554170772155`), hiwalay sa newline, comma, o space."); return; }
      runAction({ action: "previewGuardedTrash", params: { pageIdsText: ids }, slot: "gPrev", label: "Verifying Page IDs (`getPage`)", isPreview: true });
    },
    applyGuardedTrash: function () {
      if (!state.guardLock) {
        putLocalMsg("gRun", "Preview Guarded Trash muna", "Kailangan ng huling `previewGuardedTrash` lock muna bago mag-Apply.");
        return;
      }
      guardedApply({
        action: "applyGuardedTrash", slot: "gRun", title: "Trash Locked LIVE Pages (`useTrash=true`)",
        fallbackPhrase: state.guardLock.phrase, label: "Moving LIVE pages to Blogger Trash", okLabel: "Move LIVE Pages to Trash", danger: true,
        message: "Ililipat sa **Blogger Trash (`useTrash=true`)** ang **" + state.guardLock.count + "** naka-lock na **LIVE** page IDs mula sa Preview mo (DRAFTs at not-found ay ni-skip na ng Preview at hindi kailanman ginagalaw; hindi rin ito gumagawa ng Drive HTML backup — galing ito sa `applyGuardedTrash` mismo). Recoverable sa Blogger dashboard → Pages → Trash."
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
        putLocalMsg("cExport", "Mag-run muna ng Cert Check", "Pindutin mo muna ang **Run Cert Check** sa itaas para lumabas ang listahan ng mga passers na may checkbox kung sinong isasama sa `.xlsx` file.");
        return;
      }
      var excluded = [], included = 0;
      state.certUi.passers.forEach(function (p) {
        if (state.certTicks[p.row]) included++; else excluded.push(Number(p.row));
      });
      if (!included) {
        putLocalMsg("cExport", "Walang naka-tick na passers para i-export", "Mukhang lahat ng passers sa iyong listahan ay naka-untick (kasi maaaring karamihan sa kanila ay `FOR UPDATE` o walang `CERT NO.`). Punan muna ang `CERT NO.` sa V2 `STUDENTS` col AA o i-tick mo mismo ang mga gusto mong isama bago mag-Export!");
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
      if (box && !state.busy) box.innerHTML = resultHtml(res, { slot: "tlRunLog", isPreview: true });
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
      if (f === "buSource") {
        var bn = byId("bv2BuSourceNote");
        if (bn) bn.innerHTML = mdLite(buSourceNoteText());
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
      if (note) note.innerHTML = '<span style="color:#b91c1c;font-weight:600;">⚠️ Ang laki ng file mo (' + esc(mb) + ' MB)! Limit dito ay 2.5 MB lang (dahil sa Vercel serverless payload limit ~4.5 MB kasama ang JSON base64).</span><br>Gamitin mo na lang ang **Google Sheet link** option sa taas (i-upload mo muna ang `.xlsx` sa Google Drive mo bilang Google Sheet o i-save as Sheets copy — read-only yun sa engine!).';
      try { el.value = ""; } catch (_) {}
      return;
    }
    if (typeof FileReader === "undefined" && !(global && global.FileReader)) {
      if (note) note.textContent = "Ang browser mo ay hindi suportado ang FileReader API — gamitin ang Google Sheet link option na lang.";
      return;
    }
    var FR = global.FileReader || FileReader;
    var reader = new FR();
    reader.onload = function () {
      if (!state.active) return;
      var out = String(reader.result || "");
      var comma = out.indexOf(",");
      state.resFile = { name: String(file.name || "results.xlsx"), b64: comma >= 0 ? out.slice(comma + 1) : out };
      if (note) note.innerHTML = '<span style="color:#166534;font-weight:600;">✓ Naka-ready ang file na `' + esc(state.resFile.name) + '` (~' + Math.round(size / 1024) + ' KB) — pwede mo na i-click ang **Preview Results**!</span>';
    };
    reader.onerror = function () {
      state.resFile = null;
      if (note) note.innerHTML = '<span style="color:#b91c1c;">Hindi nabasa ang file mo sa browser — subukan ulit o gamitin ang Google Sheet link.</span>';
    };
    try { reader.readAsDataURL(file); } catch (_) {
      if (note) note.textContent = "Hindi mabasa ang napiling file — gamitin ang Google Sheet link option.";
    }
  }

  function switchView(key) {
    if (!TABS.some(function (t) { return t.key === key; })) return;
    syncFormFromRoot();
    state.view = key;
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
    }
  }

  function onRootClick(e) {
    if (!state.active) return;
    var target = e && e.target ? e.target : null;
    if (!target || !state.root) return;

    // A. Tab switch
    var tabBtn = closestByAttr(target, "data-bv2-view", state.root);
    if (tabBtn) {
      if (e.preventDefault) e.preventDefault();
      switchView(tabBtn.getAttribute("data-bv2-view"));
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
          zeroMessage: "Ang exact phrase mula sa server ay `SEND 0` — ibig sabihin 0 ang handang ipadala ng engine ngayon (ang mga `HELD` na FAILED na hindi mo naka-tick at mga `BLOCKED` na kulang sa details ay hindi kasama sa send queue!). Punan muna ang kulang sa `EMAIL PROGRAMS`/`EMAIL INSTITUTES` o mag-Preview ulit.",
          message: "Ipapadala ng Apps Script via `MailApp` ang mga handa nang emails sa lock ng huling Preview mo (READY `PASSED` emails + yung mga naka-tick mo na `FAILED` emails kung may binago kang ticks). Ang mga `BLOCKED` (kulang sa `EMAIL PROGRAMS` / `EMAIL INSTITUTES` details gaya ng `CFAS` / `QB&XA` kung hindi pa sila naka-setup) ay hindi kasama sa bibilangin.",
        });
        return;
      }
      if (sp === "reloadOptions") {
        loadOptions(false);
        return;
      }
      if (sp === "stopRun") {
        state.cancelRun = true;
        var sub = byId("bv2ProgressSub");
        if (sub) sub.textContent = "Hihinto matapos ang kasalukuyang chunk na ito (hindi na mag-a-auto-continue)...";
        return;
      }
      if (sp === "scrollRunLog") {
        var rBtn = byId("bv2ToolsArea");
        var runBox = byId("bv2Out_tlRunLog");
        var targetBox = runBox || rBtn;
        if (targetBox && typeof targetBox.scrollIntoView === "function") {
          try { targetBox.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (_) {}
        }
        if (!state.results.tlRunLog) loadRunLogSilent();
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
    });
    loadRunLogSilent();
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
    state.deps = {};
  }

  global.ACTIBloggerV2 = { mount: mount, unmount: unmount };
})(typeof window !== "undefined" ? window : globalThis);
