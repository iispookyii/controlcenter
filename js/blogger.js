/* ==========================================================================
   CONTROL CENTER — Blogger Automation

   One menu, many tabs. Everything on this page comes from the ACTI workbook
   through /api/blogger (api/blogger.js); nothing is kept in the browser.

     Overview          what is connected, what is waiting
     New Batch         a new batch in three steps: 1 the list, the titles, the
                       QR pictures and the posters; 2 the results and the
                       result e-mails; 3 Blogger, the pages themselves
     Email Templates   one PASSED and one FAILED e-mail for every program,
                       the programs, the institutes, and a preview
     Update Details    picture, membership number, grade and password of a page
     Passwords         the Del123 rule: first 3 letters of the last name +
                       last 3 characters of the membership number
     Update Dates      SINCE / VALID UNTIL / DATE OF MEMBERSHIP of a batch
     Pictures (Drive)  pair the files of a Drive folder with the students
     Pages             the pages listed in the workbook
     Activity          the LOG tab of the workbook
     Drafts            the local drafts and their QR codes (js/app.js)
     Setup             the settings and the Google connection

   The buttons carry data-act / data-input / data-change; one listener on the
   module root answers them. Nothing here writes to a page or to the workbook
   without a preview or a confirmation first.
   ========================================================================== */

var ACTIBlogger = (function (global) {
  "use strict";

  /* Three tabs in the row: the work of a batch, the templates, the setup.
     Everything else is still there, under Setup → Tools — not deleted, not
     forgotten, just out of the way of the everyday work. */
  var TABS = [
    /* The tab holds the four phases, and it says so: "Batch" alone made the
       staff look for a "batch" that was really the whole of Phase 1-4. */
    { key: "intake", label: "Phase 1–4" },
    { key: "emails", label: "Email Templates" },
    { key: "setup", label: "Setup" }
  ];
  /* The tools that used to be tabs of their own. Each one is the same screen
     as before; only the way in has moved. */
  var TOOLS = [
    { key: "overview", label: "Overview", note: "the numbers of the workbook" },
    { key: "details", label: "Update Details", note: "push the BLOG UPDATES rows to their pages" },
    { key: "passwords", label: "Passwords", note: "fill the PASSWORD column with the Del123 rule" },
    { key: "dates", label: "Update Dates", note: "SINCE, VALID UNTIL and DATE OF MEMBERSHIP of one batch" },
    { key: "photos", label: "Pictures (Drive)", note: "pair a Drive folder with the students" },
    { key: "pages", label: "Pages", note: "every page, and the kept copies" },
    { key: "activity", label: "Activity", note: "what was written and when" },
    { key: "drafts", label: "Drafts", note: "the drafts of the blog" }
  ];
  function isTool(key) {
    for (var i = 0; i < TOOLS.length; i++) if (TOOLS[i].key === key) return true;
    return false;
  }

  var state = {
    tab: "intake",
    data: null,
    loading: false,
    busy: false,
    active: false,
    error: "",
    notice: null,        // { text, error }
    progress: null,      // { done, total } while a long run is going
    search: "",
    filter: "all",
    run: null,           // the last update_details answer
    inspect: null,       // the last inspect_row answer
    passwords: null,     // the last generate_passwords answer
    datesPreview: null,
    datesResult: null,
    editing: 0,          // row of the batch being edited
    byTitle: false,
    folderId: "",
    photosAll: false,
    photos: null,
    picks: {},           // row -> file id chosen for a doubtful pair
    pages: null,
    pagesQuery: "",
    backups: null,          // the kept copies of the pages (GET ?view=backups)
    sync: null,
    intake: null,           // the last intake_check / intake_save answer
    intakeFile: null,       // { filename, base64 } of the chosen file
    intakeProgram: "",
    intakeBatch: "",
    intakeList: null,       // the FOR POSTER (THIS WEEK) tab as the server lists it
    intakeLoading: false,
    intakeOnlyBlocked: false,
    intakeEdits: {},
    intakeRemovedLines: {},
    intakeEditRow: "",
    intakeEditValues: {},
    intakeDownloadPreview: false,
    intakeDatesConfirmedRow: 0,
    intakeDateSince: "",
    intakeDateUntil: "",
    phase: 1,               // the step of New Batch that is open
    phaseTransition: "",    // forward or back while a phase page-turn animates
    phaseOnePane: "intake", // the Phase 1 workspace: list, QR, pages, or saved list
    gen: null,              // the last batch_generate answer
    posterFile: null,       // { filename, base64 } of the file with the poster links
    posters: null,          // the last batch_posters answer
    results: null,          // the last results_check / results_save answer
    /* The result list of a batch, read-only: what Phase 2 wrote, shown in the
       same two tables here and in Phase 3 and 4. Nothing is written by it. */
    resultsView: null,      // the last results_view answer
    viewProgram: "",
    viewBatch: "",
    viewLoading: false,
    certProgram: "",        // phase 4: the program and the batch of the lists
    certBatch: "",
    cert: null,             // the last certificates_check answer
    certScopes: null,       // the program and batch combinations the tab has
    resultsLink: "",        // phase 2: the link to a sheet, instead of an upload
    linkCheck: null,        // what the link holds
    resultsProgram: "",
    resultsBatch: "",
    resultsMode: "passers",
    resultsImportMissing: false,
    phaseTwoPane: "phase1",
    existingLink: "",
    existingProgram: "",
    existingBatch: "",
    existingScope: null,
    existingScopeLink: "",
    existingScopeLoading: false,
    existingScopeError: "",
    existingScopeTimer: null,
    existingScopeRequest: 0,
    existingProgramManual: false,
    existingBatchManual: false,
    existingPreview: null,
    existingPreviewStale: false,
    existingResultDrafts: {},
    existingSaved: null,
    existingPhase3Review: null,
    pageListRequest: 0,
    pageListLinkManual: false,
    pageListResultsLinkManual: false,
    pageListProgramManual: false,
    pageListBatchManual: false,
    pageListLink: "",
    pageListResultsLink: "",
    pageListProgram: "",
    pageListBatch: "",
    pageListPosterFolder: "",
    pageListPreview: null,
    pageListStale: false,
    pageListChecking: false,
    pageListCorrectionNotice: "",
    pageListShowOtherPrograms: false,
    pageListOverrides: {},
    pageListHistory: null,
    pageListInspection: null,
    pageListRun: null,
    existingMail: null,
    existingCorrections: {},
    resultsScopes: null,    // { programs, batches } as the tab really spells them
    posterFolderMissing: false,  // the scan was pressed with no folder link
    mail: null,             // the last results_email_preview answer
    mailSend: null,         // the last results_email_send answer
    mailSingle: null,       // individual result email preview
    legacyMailEvidence: "",
    mailResend: false,
    /* The failures ticked ONE BY ONE: row -> true. There is no "send all the
       failures" switch, on purpose: a failure is a decision about one student,
       and two ways to say yes is one way to send one by mistake. */
    failPicks: {},
    mailProgram: "",        // phase 2: the program and the batch the e-mails are for
    mailBatch: "",
    mailStep: 0,            // 0 nothing asked, 1 the batch, 2 the bank, 3 sending
    mailScopes: null,       // the program and batch combinations with a result
    mailConfirmed: "",      // the scope that passed both questions
    blogger: null,          // the last blogger_preview / blogger_run answer
    bloggerPreviewStale: true,   // true until a Preview has been read for this run
    bloggerPilotRows: {},       // explicit 2–3 row pilot choices for the current preview
    /* the poster on the screen, big, while it is pressed open */
    posterZoom: null,
    /* the long cards: which are slid open (a folded card is only its head) */
    folds: {},
    /* step 3, before the pages: the posters of a batch, found in Drive by name */
    posterFolder: "",        // the link of the folder the posters are in
    posterProgram: "",
    posterBatch: "",
    posterScan: null,        // the last posters_scan answer
    posterSkip: {},          // rows of the scan the staff left unticked (a wrong face)
    /* Phase 3, the second pane: the passers whose picture was not updated,
       kept from every scan and every Update Blogger, program by program. It is
       a record, so a batch worked yesterday is still there today. */
    /* Phase 3, the values of the passers before an update: grade, password,
       poster link, and what the page says now. */
    bloggerDetails: null,
    showAllFields: false,
    bloggerDetailsLoading: false,
    noPages: null,           // the passers of this batch with no page yet
    batchPages: null,        // the pages a batch already has, and its QR folder
    batchPagesLoading: false,
    noPagesLoading: false,
    makePagesRun: null,      // the last press of "Make Blogger pages"
    posterBlanks: null,      // null = not read yet; the pane reads it when it opens
    missing: null,          // the pictures a reader cannot open (Phase 3)
    posterBlanksLoaded: false,
    reviewPane: "overview",
    failedPagesReview: null,
    failedQrReview: null,
    failedQrOutcome: null,
    failedQrInspection: null,
    batchResetPreview: null,
    batchResetBackup: null,
    batchResetVerification: null,
    batchResetSelected: {},
    batchResetOutcome: null,
    failedPagesAll: [],
    failedPagesExcluded: {},
    failedDeleteResults: null,
    pageLinkRow: 0,
    pageLinkUrl: "",
    pageLinkPreview: null,
    interruptedRow: 0,
    interruptedUrl: "",
    interruptedInspection: null,
    phaseThreeStep: 1,
    phaseThreeTransition: "",
    phaseThreeOptionsOpen: false,
    phaseThreePane: "with-phase1", // work/missing are legacy aliases for the guided steps
    bloggerDeleteFailed: false,
    bloggerPublish: false,
    connection: null,       // the last connection_check answer
    emails: null,           // the e-mail template, the programs and the institutes
    emailsLoading: false,
    emailProgram: "",       // the program of the preview
    emailName: "Juan Dela Cruz",
    emailGrade: "88%",
    emailExamDate: "November 29, 2026",
    emailPreview: null,     // the last email_preview answer
    emailDraft: {},         // RESULT -> { subject, body } typed on the page, not saved yet
    emailEditProgram: "",   // the program row being edited ("+" = a new one)
    emailEditInstitute: ""  // the institute row being edited ("+" = a new one)
  };

  var deps = {};
  var root = null;

  /* ---------- small helpers ---------- */

  var esc = function (value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };

  var message = function (e) {
    return (e && e.message) || "The request failed.";
  };

  var ask = function (text) {
    return typeof global.confirm === "function" ? !!global.confirm(text) : true;
  };

  var toast = function (text, kind) {
    if (deps.showToast) deps.showToast(text, kind);
  };

  var val = function (id) {
    var el = root && root.querySelector ? root.querySelector("#" + id) : null;
    return el ? String(el.value === undefined || el.value === null ? "" : el.value) : "";
  };

  var repaint = function (id, html) {
    var box = root && root.querySelector ? root.querySelector("#" + id) : null;
    if (box) box.innerHTML = html;
  };

  var disabled = function () { return state.busy ? " disabled" : ""; };

  var badge = function (status) {
    var s = String(status || "").trim().toUpperCase();
    if (s === "UPDATED") return '<span class="badge badge-success">UPDATED</span>';
    if (s.indexOf("ERROR") === 0) return '<span class="badge badge-error">' + esc(status) + '</span>';
    if (s === "NO CHANGE" || s === "DATES UNCHANGED") return '<span class="badge">' + esc(s) + '</span>';
    if (!s) return '<span class="badge badge-warning">NOT RUN</span>';
    return '<span class="badge badge-info">' + esc(status) + '</span>';
  };

  var link = function (url, text) {
    return url
      ? '<a class="bl-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(text) + "</a>"
      : esc(text);
  };

  /* A long card that slides: the head is the whole of it when it is folded,
     and the press opens it where it stands. A folded card is not hidden — its
     first line stays on the screen, so the page still says what is there.
     `open` is kept in the state by key, so a repaint does not close a card
     somebody just opened. */
  var slide = function (key, title, summary, body, actions, openByDefault) {
    var open = state.folds[key] !== undefined ? state.folds[key] : !!openByDefault;
    return '<div class="card bl-slide' + (open ? " is-open" : "") + '">' +
      '<div class="card-header"><h3>' +
      '<button type="button" class="bl-fold-btn" data-act="fold" data-key="' + esc(key) + '" aria-expanded="' + (open ? "true" : "false") + '">' +
      '<span class="bl-fold-arrow" aria-hidden="true">' + (open ? "\u25be" : "\u25b8") + "</span>" + esc(title) +
      (summary ? '<span class="bl-fold-sum">' + esc(summary) + "</span>" : "") +
      "</button></h3>" +
      (actions && open ? '<div class="card-actions">' + actions + "</div>" : "") +
      "</div>" +
      (open ? '<div class="card-body">' + body + "</div>" : "") +
      "</div>";
  };

  var chips = function (list) {
    return (list || []).map(function (item) { return '<span class="bl-chip">' + esc(item) + "</span>"; }).join(" ");
  };

  var thumb = function (url) {
    return url ? '<img class="bl-thumb" src="' + esc(url) + '" alt="" loading="lazy">' : '<span class="bl-muted">none</span>';
  };

  /* The picture of a poster: small enough to sit in a row of the table, big
     enough to know whose face it is. The name is under it, so the face is a
     confirmation and not a puzzle. */
  var face = function (url, name) {
    if (!url) return '<span class="bl-muted">—</span>';
    return '<img class="bl-thumb bl-face" src="' + esc(url) + '" alt="' + esc(name || "") + '" loading="lazy">';
  };

  /* The same picture, pressable: a poster is printed small on a page, and the
     only way to be sure of a name in it is to see it big. The button opens the
     picture over the table; Escape or a press outside it closes it. */
  var zoomFace = function (url, name, fullUrl, original) {
    if (!url) return '<span class="bl-muted">—</span>';
    return '<button type="button" class="bl-zoom-btn" data-act="poster-zoom" data-url="' + esc(url) + '" ' +
      (fullUrl ? 'data-full-url="' + esc(fullUrl) + '" ' : '') + (original ? 'data-original="' + esc(original) + '" ' : '') +
      'data-name="' + esc(name || "") + '" title="Press the picture to see it big">' + face(url, name) + "</button>";
  };

  /* The picture, big, with the name under it. It is not a page of its own: the
     table stays behind it, and one press puts it away. */
  var zoomOverlay = function () {
    var z = state.posterZoom;
    if (!z) return "";
    return '<div class="bl-zoom" data-act="poster-zoom-close" role="dialog" aria-label="The poster, bigger">' +
      '<figure class="bl-zoom-box"><img src="' + esc(z.url) + '" alt="' + esc(z.name || "") + '">' +
      '<figcaption>' + esc(z.name || "the poster") + ' <span class="bl-muted">— press anywhere to close</span>' + (z.original ? ' · ' + link(z.original, 'Open original in Drive') : '') + '</figcaption>' +
      "</figure></div>";
  };

  var code = function (value) {
    return value ? "<code>" + esc(value) + "</code>" : '<span class="bl-muted">—</span>';
  };

  var pageList = function (pages) {
    if (!pages || !pages.length) return '<span class="bl-muted">none</span>';
    return '<ul class="bl-list">' + pages.map(function (p) {
      return "<li>" + link(p.url, p.title || p.fileName || p.fullName) +
        (p.match ? ' <span class="bl-chip">' + esc(p.match) + "</span>" : "") +
        (p.batch ? ' <span class="bl-sub">' + esc(p.batch) + "</span>" : "") + "</li>";
    }).join("") + "</ul>";
  };

  var summarize = function (results) {
    var out = { updated: 0, unchanged: 0, errors: 0 };
    (results || []).forEach(function (r) {
      if (r.error) out.errors++;
      else if (r.status === "UPDATED") out.updated++;
      else out.unchanged++;
    });
    return out;
  };

  /* ---------- talking to the server ---------- */

  function paint() {
    if (!root || !state.active) return;
    root.innerHTML = html();
    if (state.tab === "drafts" && deps.paintDrafts) {
      var box = root.querySelector("#blDrafts");
      if (box) deps.paintDrafts(box);
    }
  }

  function load(refresh) {
    state.loading = !state.data;
    state.error = "";
    paint();
    return deps.api.blogger(refresh).then(function (res) {
      state.loading = false;
      state.data = res.data;
      state.error = "";
      if (!state.folderId) state.folderId = (res.data && res.data.photoFolderId) || "";
      paint();
    }).catch(function (e) {
      state.loading = false;
      state.error = message(e);
      paint();
    });
  }

  /* One action. options: { into: "state key", toast: "text", quiet: true }
     (quiet: a read like the e-mail preview, which does not say "Working…") */
  function call(payload, options) {
    var opts = options || {};
    if (state.busy) return Promise.resolve(null);
    state.busy = true;
    state.quiet = !!opts.quiet;
    if (!opts.quiet) state.notice = null;
    paint();
    return deps.api.bloggerAction(payload).then(function (res) {
      state.busy = false;
      state.quiet = false;
      if (opts.into) state[opts.into] = res;
      if (!opts.quiet) state.notice = { text: opts.toast || "Done.", error: false };
      paint();
      return res;
    }).catch(function (e) {
      state.busy = false;
      state.quiet = false;
      if (!opts.current || opts.current()) state.notice = { text: message(e), error: true };
      paint();
      return null;
    });
  }

  /* Update Details, batch after batch, until no row is left. */
  function detailsRun(mode, cursor) {
    var done = 0;
    var results = [];
    state.busy = true;
    state.notice = null;
    state.progress = { done: 0, total: 0 };
    paint();
    var step = function () {
      return deps.api.bloggerAction({ action: "update_details", mode: mode, cursor: cursor, limit: 20 })
        .then(function (res) {
          done += res.processed;
          results = results.concat(res.results || []);
          state.progress = { done: done, total: done + res.remaining };
          state.run = { dryRun: false, mode: mode, processed: done, remaining: res.remaining, summary: summarize(results), results: results };
          if (res.remaining > 0 && res.processed > 0) {
            cursor = res.nextCursor;
            paint();
            return step();
          }
          state.busy = false;
          state.progress = null;
          var s = state.run.summary;
          state.notice = { text: "Updated " + s.updated + ", unchanged " + s.unchanged + ", errors " + s.errors + ".", error: s.errors > 0 };
          toast(state.notice.text, state.notice.error ? "error" : "ok");
          paint();
          return load(false);
        })
        .catch(function (e) {
          state.busy = false;
          state.progress = null;
          state.notice = { text: message(e), error: true };
          paint();
        });
    };
    return step();
  }

  /* Pages: walk the blog until its last page. */
  function syncLoop(dry) {
    var start = 0;
    var pageToken = "";
    var walked = 0;
    var changed = 0;
    var notInSheet = 0;
    var missing = [];
    var sample = [];
    state.busy = true;
    state.notice = null;
    state.sync = null;
    state.progress = { done: 0, total: 0 };
    paint();
    var step = function () {
      return deps.api.bloggerAction({ action: "sync_pages", start: start, pageToken: pageToken, max: 2000, dryRun: dry })
        .then(function (res) {
          walked = res.walked;
          changed += res.changed;
          notInSheet += res.notInSheet;
          missing = missing.concat(res.missingSample || []);
          sample = sample.concat(res.sample || []);
          state.progress = { done: walked, total: walked };
          state.sync = { dry: dry, walked: walked, changed: changed, notInSheet: notInSheet, missing: missing, sample: sample, done: res.done };
          if (!res.done && res.next) {
            start = res.next.start;
            pageToken = res.next.pageToken;
            paint();
            return step();
          }
          state.busy = false;
          state.progress = null;
          state.notice = { text: changed + " row(s) " + (dry ? "would be refreshed." : "refreshed."), error: false };
          paint();
          return dry ? null : load(false);
        })
        .catch(function (e) {
          state.busy = false;
          state.progress = null;
          state.notice = { text: message(e), error: true };
          paint();
        });
    };
    return step();
  }

  function pagesLoad() {
    return deps.api.bloggerPages(state.pagesQuery).then(function (res) {
      state.pages = res;
      paint();
    }).catch(function (e) {
      state.notice = { text: message(e), error: true };
      paint();
    });
  }

  /* The kept copies of the pages. Older pages of the module that do not
     carry bloggerBackups simply do not show the section. */
  function backupsLoad() {
    if (!deps.api || typeof deps.api.bloggerBackups !== "function") return Promise.resolve(null);
    return deps.api.bloggerBackups().then(function (res) {
      state.backups = (res && res.backups) || [];
      state.backupsKeep = (res && res.keepPerPage) || 10;
      paint();
      return res;
    }).catch(function (e) {
      state.backups = [];
      state.notice = { text: message(e), error: true };
      paint();
      return null;
    });
  }

  function photosScan() {
    var folder = val("blFolder").trim() || state.folderId;
    var m = /\/folders\/([A-Za-z0-9_-]+)/.exec(folder);
    if (m) folder = m[1];
    state.folderId = folder;
    state.picks = {};
    return call({ action: "scan_photos", folderId: folder, all: state.photosAll }, { into: "photos" });
  }

  /* ---------- New Batch: the list of students ---------- */

  /* A File -> { filename, base64 }. The test passes its own reader. */
  function readFile(file) {
    if (deps.readFile) return deps.readFile(file);
    return new Promise(function (resolve, reject) {
      if (typeof FileReader === "undefined") { reject(new Error("This browser cannot read the file.")); return; }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("The file could not be read.")); };
      reader.onload = function () {
        var result = String(reader.result || "");
        var comma = result.indexOf(",");
        resolve({ filename: (file && file.name) || "list", base64: comma >= 0 ? result.slice(comma + 1) : result });
      };
      reader.readAsDataURL(file);
    });
  }

  function intakeLoad() {
    if (!deps.api.bloggerIntake) return Promise.resolve(null);
    state.intakeLoading = true;
    paint();
    return deps.api.bloggerIntake().then(function (res) {
      state.intakeLoading = false;
      state.intakeList = res;
      paint();
      return res;
    }).catch(function (e) {
      state.intakeLoading = false;
      state.notice = { text: message(e), error: true };
      paint();
      return null;
    });
  }

  function intakeFileChosen(el) {
    var file = el && el.files && el.files[0];
    state.intake = null;
    state.intakeEdits = {};
    state.intakeRemovedLines = {};
    state.intakeDownloadPreview = false;
    if (!file) { state.intakeFile = null; paint(); return null; }
    return readFile(file).then(function (upload) {
      state.intakeFile = upload;
      state.notice = { text: upload.filename + " is ready. Press Upload and read the list to preview its rows.", error: false };
      paint();
    }).catch(function (e) {
      state.intakeFile = null;
      state.notice = { text: message(e), error: true };
      paint();
    });
  }

  function intakePayload(action) {
    var payload = {
      action: action,
      file: state.intakeFile,
      program: state.intakeProgram,
      batch: state.intakeBatch
    };
    if (action === "intake_save") {
      var removed = state.intakeRemovedLines || {};
      var omitLines = Object.keys(removed).map(Number);
      if (omitLines.length) payload.omitLines = omitLines;
      payload.edits = Object.keys(state.intakeEdits || {}).filter(function (line) {
        return !removed[String(line)];
      }).map(function (line) {
        return { line: Number(line), fields: state.intakeEdits[line] };
      });
    }
    return payload;
  }

  function intakeCheck() {
    if (!state.intakeFile) {
      state.notice = { text: "Choose the CSV or Excel file of the students first, then press Upload and read the list.", error: true };
      paint();
      return null;
    }
    state.intake = null;
    state.intakeEdits = {};
    state.intakeRemovedLines = {};
    state.intakeDownloadPreview = false;
    return call(intakePayload("intake_check"), { into: "intake", toast: "Preview ready. Nothing was written." });
  }

  function intakeSave() {
    if (!state.intakeFile) {
      state.notice = { text: "Choose the CSV or Excel file of the students first.", error: true };
      paint();
      return null;
    }
    var total = state.intake ? intakeResultRows(state.intake).length : 0;
    if (!total) {
      state.notice = { text: "Keep at least one student in the preview before saving for Poster.", error: true };
      paint();
      return null;
    }
    var tab = (state.data && state.data.intakeTab) || "FOR POSTER (THIS WEEK)";
    if (!ask("Save " + (total ? total + " student(s)" : "the list") + " to the " + tab + " tab of the workbook?")) return null;
    return call(intakePayload("intake_save"), { into: "intake", toast: "The list was saved." }).then(function (res) {
      if (!res) return null;
      state.intakeEdits = {};
      state.intakeRemovedLines = {};
      state.intakeEditRow = "";
      state.intakeEditValues = {};
      state.intakeDownloadPreview = false;
      toast(res.saved + " student(s) saved to " + res.tab + (res.skipped.length ? ", " + res.skipped.length + " already there" : "") + ".", "success");
      return intakeLoad();
    });
  }

  function intakeRemovePreviewRow(line) {
    var id = String(line || "");
    if (!id || !state.intake || !state.intake.dryRun) return null;
    var row = (state.intake.students || []).find(function (student) { return String(student.line || student.row || "") === id; });
    if (!row || state.intakeRemovedLines[id]) return null;
    var name = row.fullName || row.displayName || row.sourceEmail || "this student";
    if (!ask("Delete " + name + " from this poster-list preview? It will not be saved to For Poster.")) return null;
    state.intakeRemovedLines[id] = true;
    delete state.intakeEdits[id];
    paint();
    return null;
  }

  function intakeSaveRow(row) {
    var id = String(row || "");
    var fields = state.intakeEditValues[id] || {};
    if (!Object.keys(fields).length) {
      state.intakeEditRow = "";
      paint();
      return null;
    }
    return call({ action: "intake_update", rows: [{ row: Number(id), fields: fields }] }, { into: "intakeList", toast: "The poster-list row was updated." }).then(function (res) {
      if (!res) return null;
      var current = (res.rows || []).find(function (s) { return Number(s.row) === Number(id); });
      if (current && state.intake && state.intake.students) {
        state.intake.students = state.intake.students.map(function (s) {
          return Number(s.savedRow) === Number(id) ? { ...s, ...current, savedRow: Number(id) } : s;
        });
      }
      state.intakeEditRow = "";
      delete state.intakeEditValues[id];
      state.intakeDownloadPreview = false;
      paint();
      return res;
    });
  }

  function intakeStudentsTable(students, mode) {
    var fields = [
      ["sourceEmail", "SOURCE EMAIL"], ["firstName", "FIRST NAME"], ["middleName", "MIDDLE NAME"],
      ["lastName", "LAST NAME"], ["fullName", "FULL NAME"], ["eligibility", "ELIGIBILITY"],
      ["course", "COURSE"], ["school", "SCHOOL"], ["address", "School Address"], ["photo", "2X2 · Drive link"],
      ["consent", "CONSENT"], ["remarks", "REMARKS"], ["program", "PROGRAM"], ["batch", "BATCH"]
    ];
    var uppercaseFields = { fullName: true, eligibility: true, course: true, school: true };
    var displayValue = function (field, value) {
      var text = String(value == null ? "" : value);
      return uppercaseFields[field] ? text.toUpperCase() : text;
    };
    var editableCell = function (student, field, id, source) {
      var edits = source === "preview" ? (state.intakeEdits[id] || {}) : (state.intakeEditValues[id] || {});
      var initial = field === "fullName" ? (student.fullName || student.displayName || "") : (student[field] || "");
      var value = displayValue(field, Object.prototype.hasOwnProperty.call(edits, field) ? edits[field] : initial);
      if ((source === "preview") || state.intakeEditRow === id) {
        return '<input class="bl-input bl-intake-cell" data-input="intake-row" data-source="' + source + '" data-id="' + esc(id) +
          '" data-field="' + field + '" value="' + esc(value) + '" aria-label="' + esc(fields.find(function (f) { return f[0] === field; })[1]) + '">';
      }
      if (field === "photo" && value) return link(value, "View 2x2 in Drive");
      return esc(value || "—");
    };
    var editable = mode === "preview" || mode === "saved" || mode === "history";
    return '<div class="bl-wrap"><table class="bl-table bl-intake-table"><thead><tr><th>#</th>' +
      fields.map(function (f) { return '<th>' + esc(f[1]) + '</th>'; }).join("") +
      '<th>Consent / status</th>' + (mode === "preview" || mode === "saved" || mode === "history" ? "<th>Actions</th>" : "") +
      "</tr></thead><tbody>" + (students || []).map(function (s) {
        var id = String(mode === "preview" ? (s.line || s.row || "") : (mode === "saved" ? (s.savedRow || "") : (s.row || "")));
        var source = mode === "preview" ? "preview" : "saved";
        var warnings = s.warnings || [];
        var needsAttention = s.needsAttention !== undefined
          ? s.needsAttention
          : warnings.some(function (w) { return w.blocking && ["no_consent", "dont_post"].indexOf(w.code) < 0; });
        var publicHold = s.publicHold !== undefined
          ? s.publicHold
          : warnings.some(function (w) { return ["no_consent", "dont_post"].indexOf(w.code) >= 0; });
        var status = needsAttention
          ? '<span class="badge badge-error">NEEDS FIXING</span>'
          : publicHold
            ? '<span class="badge badge-info">NO — NOT PUBLIC</span>'
            : '<span class="badge badge-success">READY</span>';
        var controls = "";
        if (mode === "preview" && id) {
          controls = '<button class="btn-sm" data-act="intake-row-remove" data-line="' + esc(id) + '" title="Delete this student from the preview">Delete</button>';
        } else if ((mode === "saved" || mode === "history") && id) {
          controls = state.intakeEditRow === id
            ? '<button class="btn-sm teal" data-act="intake-row-save" data-row="' + esc(id) + '"' + disabled() + ">Save changes</button> " +
              '<button class="btn-sm" data-act="intake-row-cancel" data-row="' + esc(id) + '">Cancel</button>'
            : '<button class="btn-sm" data-act="intake-row-edit" data-row="' + esc(id) + '">Edit</button> ' +
              '<button class="btn-sm" data-act="intake-row-delete" data-row="' + esc(id) + '" title="Delete this saved row from For Poster">Delete</button>';
        }
        return '<tr><td class="bl-nowrap">' + esc(s.line || s.row || "—") + "</td>" + fields.map(function (f) {
          return '<td class="bl-nowrap">' + (editable ? editableCell(s, f[0], id, source) : esc(displayValue(f[0], s[f[0]] || "—"))) + "</td>";
        }).join("") +
          '<td class="bl-nowrap">' + (s.consentYes ? '<span class="badge badge-success">YES</span>' : '<span class="badge badge-info">' + esc(s.consent || "NO") + "</span>") +
          '<div class="bl-sub">' + status + "</div>" +
          (warnings.length ? '<div class="bl-chips">' + warnings.filter(function (w) { return w.code !== "no_consent" && w.code !== "dont_post"; }).map(function (w) {
            return '<span class="bl-chip' + (w.blocking ? " bl-chip-warn" : "") + '">' + esc(w.text) + "</span>";
          }).join("") + "</div>" : "") + "</td>" +
          ((mode === "preview" || mode === "saved" || mode === "history") ? '<td class="bl-nowrap">' + controls + "</td>" : "") +
          "</tr>";
      }).join("") + "</tbody></table></div>";
  }

  function intakeResultRows(r) {
    var rows = r.students || [];
    if (r.dryRun) {
      var removed = state.intakeRemovedLines || {};
      rows = rows.filter(function (s) { return !removed[String(s.line || s.row || "")]; });
    }
    if (!r.dryRun && r.skipped && r.skipped.length) {
      var skipped = {};
      r.skipped.forEach(function (s) { skipped[String(s.line || "") + "|" + String(s.email || "").toLowerCase()] = true; });
      rows = rows.filter(function (s) { return !skipped[String(s.line || "") + "|" + String(s.sourceEmail || "").toLowerCase()]; });
    }
    return rows;
  }

  function activePreviewRows(rows) {
    return (rows || []).filter(function (row) { return !row.phase3Done; });
  }

  function completedPreviewCount(rows) {
    return (rows || []).filter(function (row) { return row.phase3Done; }).length;
  }

  function completedPreviewNote(count) {
    return count
      ? '<p class="hint">' + count + ' successfully updated in Phase 3 hidden from this preview. The saved records are kept.</p>'
      : "";
  }

  function intakeNeedsAttention(s) {
    var privacyCodes = ["no_consent", "dont_post"];
    return s.needsAttention !== undefined
      ? Boolean(s.needsAttention)
      : (s.warnings || []).some(function (w) { return w.blocking && privacyCodes.indexOf(w.code) < 0; });
  }

  function intakePublicHold(s) {
    var privacyCodes = ["no_consent", "dont_post"];
    return s.publicHold !== undefined
      ? Boolean(s.publicHold)
      : (s.warnings || []).some(function (w) { return privacyCodes.indexOf(w.code) >= 0; });
  }

  function intakeResult(r) {
    var reg = r.registration || {};
    var file = r.file || {};
    var missing = file.missingColumns || [];
    var rows = intakeResultRows(r);
    var activeRows = activePreviewRows(rows);
    var shown = state.intakeOnlyBlocked ? activeRows.filter(intakeNeedsAttention) : activeRows;
    var hiddenCompleted = completedPreviewCount(rows);
    var needsAttention = activeRows.filter(intakeNeedsAttention).length;
    var publicHold = activeRows.filter(intakePublicHold).length;
    var ready = activeRows.length - needsAttention;
    return '<div class="card"><div class="card-header"><h3>' + (r.dryRun ? "Poster list ready: " : "Saved poster list: ") + esc(file.name || "the list") + "</h3>" +
      '<div class="card-actions">' +
      (!r.dryRun && rows.length ? '<button class="btn-sm" data-act="intake-download-preview">Preview before download</button>' : "") +
      (r.dryRun ? '<button class="btn-sm teal" data-act="intake-save"' + (rows.length ? disabled() : " disabled") + ">Save for Poster</button>" :
        '<button class="btn-sm teal" data-act="phase1-next-poster">Next: For Poster →</button>') +
      '<button class="btn-sm" data-act="intake-clear">Clear</button></div></div><div class="card-body">' +
      '<div class="bl-kv"><span class="badge badge-info">' + rows.length + " student(s) in this list</span>" +
      '<span class="badge badge-success">' + ready + " ready</span>" +
      (needsAttention ? '<span class="badge badge-warning">' + needsAttention + " need attention</span>" : "") +
      (publicHold ? '<span class="badge badge-info">' + publicHold + " not for public posting</span>" : "") +
      (missing.length ? '<span class="badge badge-warning">not in the file: ' + esc(missing.join(", ")) + "</span>" : "") +
      "</div>" + completedPreviewNote(hiddenCompleted) +
      (r.dryRun && rows.length ? '<p class="hint">Delete removes a row from this preview; deleted rows will not be saved to For Poster.</p>' : "") +
      (!rows.length && r.dryRun ? '<p class="hint">No students remain in this preview. Add or restore a row before saving for Poster.</p>' : "") +
      '<p class="hint">Registration sheet: ' + reg.rows + " student(s) in " + (reg.tabs || []).length + " tab(s)" +
      (reg.duplicates && reg.duplicates.length ? ", " + reg.duplicates.length + " e-mail(s) listed twice" : "") + ". " +
      (r.dryRun
        ? "Check the rows, then save this list to FOR POSTER (THIS WEEK)."
        : "<strong>" + (r.saved || 0) + "</strong> new row(s) saved to " + esc(r.tab || "FOR POSTER (THIS WEEK)") +
          (r.skipped && r.skipped.length ? "; existing rows are not repeated here" : "") + ".") + "</p>" +
      (needsAttention ? '<label class="bl-check" style="margin-bottom:8px;"><input type="checkbox" data-change="intake-blocked"' + (state.intakeOnlyBlocked ? " checked" : "") + "> show only rows that need attention</label>" : "") +
      '<div id="blIntakeTable">' + intakeStudentsTable(shown, r.dryRun ? "preview" : "saved") + "</div></div></div>" + intakeDownloadPreview();
  }

  function intakeDownloadPreview() {
    if (!state.intakeDownloadPreview || !state.intake || state.intake.dryRun) return "";
    var rows = activePreviewRows(intakeResultRows(state.intake));
    if (!rows.length) return "";
    return '<div class="card bl-confirm"><div class="card-header"><h3>Preview the download · ' + rows.length + " saved row(s)</h3>" +
      '<div class="card-actions"><button class="btn-sm" data-act="intake-download-cancel">Close</button>' +
      '<button class="btn-sm teal" data-act="intake-download">Download CSV</button></div></div>' +
      '<div class="card-body"><p class="hint">Review the exact rows before downloading. The 2X2 column contains the Drive link and CONSENT is included.</p>' +
      intakeStudentsTable(rows, "read") + "</div></div>";
  }

  function intakeListCard() {
    var list = state.intakeList;
    var name = (list && list.tab) || (state.data && state.data.intakeTab) || "FOR POSTER (THIS WEEK)";
    var privacyCodes = ["no_consent", "dont_post"];
    var needCount = list && list.needsAttention !== undefined ? list.needsAttention : list && (list.rows || []).filter(function (s) {
      return (s.warnings || []).some(function (w) { return w.blocking && privacyCodes.indexOf(w.code) < 0; });
    }).length;
    var holdCount = list && list.publicHold !== undefined ? list.publicHold : list && (list.rows || []).filter(function (s) {
      return (s.warnings || []).some(function (w) { return privacyCodes.indexOf(w.code) >= 0; });
    }).length;
    var visibleRows = activePreviewRows((list && list.rows) || []);
    var hiddenCompleted = completedPreviewCount((list && list.rows) || []);
    var body = list
      ? (list.exists
          ? '<p class="hint">' + list.total + " saved student(s) in " + esc(name) + ": " + (list.total - needCount) + " ready for the poster list, " +
          needCount + " need attention, " + holdCount + " not for public posting." +
          (list.total > list.rows.length ? " The newest " + list.rows.length + " are shown here." : "") + "</p>" +
          completedPreviewNote(hiddenCompleted) + intakeStudentsTable(visibleRows, "history")
        : '<p class="hint">The workbook has no ' + esc(name) + " tab yet. It is created the first time a list is saved.</p>")
      : '<p class="hint">Press Refresh to list the students that were saved.</p>';
    var open = !!state.folds["p1-saved-history"];
    var view = '<div class="card-actions">' +
      (list && list.exists && visibleRows.length
        ? '<button class="btn-sm" data-act="intake-download-saved">Download CSV</button>' +
          '<button class="btn-sm" data-act="intake-clear-saved">Clear all saved rows</button>' : "") +
      '<button class="btn-sm" data-act="fold" data-key="p1-saved-history">' + (open ? "Hide list" : "View list") + "</button></div>";
    return view + slide("p1-saved-history", "FOR POSTER list", list ? `${list.total || 0} saved` : "in the workbook", body +
      '<div class="card-actions"><button class="btn-sm" data-act="intake-refresh"' + disabled() + ">" + (state.intakeLoading ? "Loading…" : "Refresh") + "</button></div>", "", false);
  }

  function intakeBatchScope(savedOnly) {
    var students = savedOnly ? [] : (state.intake ? intakeResultRows(state.intake) : []);
    if (!students.length) students = (state.intakeList && state.intakeList.rows) || [];
    var pairs = {};
    students.forEach(function (s) {
      var program = String(s.program || "").trim();
      var batch = String(s.batch || "").trim();
      if (!program && !batch) return;
      pairs[program + "|" + batch] = { program: program, batch: batch };
    });
    var keys = Object.keys(pairs);
    if (keys.length === 1) return pairs[keys[0]];
    if (state.intakeProgram && state.intakeBatch) {
      return { program: String(state.intakeProgram).trim(), batch: String(state.intakeBatch).trim() };
    }
    return { program: "", batch: "" };
  }

  function intakeDateRow(scope) {
    var rows = (state.data && state.data.dates) || [];
    var program = String(scope.program || "").trim().toUpperCase().replace(/\s+/g, " ");
    var batch = String(scope.batch || "").trim().toUpperCase().replace(/\s+/g, " ");
    var candidates = rows.filter(function (row) { return String(row.program || "").trim().toUpperCase() === program; });
    var exact = candidates.find(function (row) { return String(row.batch || "").trim().toUpperCase().replace(/\s+/g, " ") === batch; });
    if (exact) return exact;
    var targetNumber = batch.match(/[0-9]+/);
    if (targetNumber) {
      var numbered = candidates.find(function (row) {
        var number = String(row.batch || "").match(/[0-9]+/);
        return number && number[0] === targetNumber[0];
      });
      if (numbered) return numbered;
      var numbers = candidates.map(function (row) { return Number((String(row.batch || "").match(/[0-9]+/) || [])[0]) || 0; });
      if (Number(targetNumber[0]) > Math.max.apply(Math, numbers)) return candidates.find(function (row) { return !/[0-9]/.test(String(row.batch || "")); }) || null;
      return null;
    }
    var numberedForPlain = candidates.find(function (row) {
      var rowBatch = String(row.batch || "").trim().toUpperCase().replace(/\s+/g, " ");
      return rowBatch.indexOf(batch + " ") === 0 && /^[0-9]+$/.test(rowBatch.slice(batch.length + 1));
    });
    if (numberedForPlain) return numberedForPlain;
    return candidates.find(function (row) { return !/[0-9]/.test(String(row.batch || "")); }) || (candidates.length === 1 ? candidates[0] : null);
  }

  function intakeBatchStats(scope) {
    var groups = state.intakeList && state.intakeList.batches || [];
    var exact = groups.find(function (item) {
      return String(item.program || "").trim().toUpperCase() === String(scope.program || "").trim().toUpperCase() &&
        String(item.batch || "").trim().toUpperCase() === String(scope.batch || "").trim().toUpperCase();
    });
    if (exact) return exact;
    var targetNumber = String(scope.batch || "").match(/[0-9]+/);
    if (targetNumber) return groups.find(function (item) {
      var number = String(item.batch || "").match(/[0-9]+/);
      return String(item.program || "").trim().toUpperCase() === String(scope.program || "").trim().toUpperCase() &&
        number && number[0] === targetNumber[0];
    }) || null;
    return null;
  }

  function intakeNextCard() {
    var savedList = state.intakeList;
    if (!savedList || !savedList.exists || !(Number(savedList.total) > 0)) return "";
    var scope = intakeBatchScope(true);
    var dateRow = intakeDateRow(scope);
    var rowId = dateRow ? Number(dateRow.row) : 0;
    var since = rowId && state.intakeDatesConfirmedRow === rowId ? state.intakeDateSince : (dateRow && dateRow.sinceIso) || "";
    var until = rowId && state.intakeDatesConfirmedRow === rowId ? state.intakeDateUntil : (dateRow && dateRow.validUntilIso) || "";
    var datesConfirmed = Boolean(rowId && state.intakeDatesConfirmedRow === rowId && since);
    var stats = intakeBatchStats(scope);
    var total = stats ? stats.total : Number(savedList.total || 0);
    var made = stats ? stats.withPage : 0;
    var held = stats ? (stats.heldWithoutPage || 0) : 0;
    var remaining = stats ? Math.max(0, stats.withoutPage - held) : Math.max(0, total - made);
    var canPrepare = Boolean(scope.program && scope.batch && datesConfirmed && remaining > 0);
    var datePanel = dateRow
      ? '<div class="card bl-date-gate"><div class="card-header"><h4>Confirm membership validity dates</h4><span class="badge ' + (datesConfirmed ? "badge-success" : "badge-warning") + '">' +
        (datesConfirmed ? "DATES SAVED" : "REQUIRED BEFORE BLOGGER PAGES") + '</span></div><div class="card-body">' +
        /* The same two dates Setup → Update Dates writes. Said once here, in the
            one press that also gates the pages, so nobody saves them twice. */
        '<p class="hint">' + esc(dateRow.program) + " · " + esc(dateRow.batch) + ". These are the batch's SINCE and VALID UNTIL in BLOG DATES (the same two Setup → Update Dates writes); saving them here is also what lets the pages be made.</p>" +
        '<div class="bl-row"><label class="bl-field"><span>SINCE</span><input class="bl-input" id="blIntakeDateSince" type="date" data-input="intake-date-since" value="' + esc(since) + '"></label>' +
        '<label class="bl-field"><span>VALID UNTIL <i>(optional; defaults to SINCE + 2 years)</i></span><input class="bl-input" id="blIntakeDateUntil" type="date" data-input="intake-date-until" value="' + esc(until) + '"></label>' +
        '<button class="btn-sm teal" data-act="intake-save-dates" data-row="' + rowId + '"' + (since ? "" : " disabled") + '>Save/confirm dates</button></div>' +
        '<p class="bl-muted">' + (datesConfirmed ? "Dates are saved. You can continue to the Blogger page step." : "Save or confirm these batch dates before making pages.") + "</p></div></div>"
      : '<div class="concerns-notice error">No matching BLOG DATES row was found for ' + esc(scope.program || "this program") + " · " + esc(scope.batch || "this batch") +
        ". Add the batch’s membership dates under Setup → Update Dates first.</div>";
    return datePanel + '<div class="card bl-confirm"><div class="card-header"><h3>Blogger pages and QR codes</h3>' +
      '<div class="card-actions"><button class="btn-sm teal" data-act="intake-prepare-pages"' + (canPrepare ? "" : " disabled") + '>' +
      (remaining ? "Make Blogger pages + QR" : (held ? "No eligible pages remaining" : "All pages made")) + "</button></div></div>" +
      '<div class="card-body"><div class="bl-kv"><span class="badge badge-info">' + total + " students in this batch</span>" +
      '<span class="badge badge-success">' + made + " pages made</span>" +
      '<span class="badge ' + (remaining ? "badge-warning" : "badge-success") + '">' + remaining + " eligible pages remaining</span>" +
      "</div>" +
      '<p class="hint">Each draft page is created before its QR is saved to Drive. If QR saving fails, use the QR tab to retry; check the result for each student. Rows held for review are not made, and nothing is published.</p>' +
      (state.prepareIntakeRun ? bloggerView(state.prepareIntakeRun) : "") + "</div></div>";
  }

  function csvValue(value) {
    var raw = String(value == null ? "" : value);
    return /[",\r\n]/.test(raw) ? '"' + raw.replace(/"/g, '""') + '"' : raw;
  }

  function downloadIntakeList(savedRows) {
    var rows = savedRows ? savedRows.slice() : intakeResultRows(state.intake || {});
    if (!rows.length) return null;
    var headers = ["SOURCE EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "ELIGIBILITY", "COURSE", "SCHOOL", "School Address", "2X2", "CONSENT", "REMARKS", "PROGRAM", "BATCH"];
    var uppercaseFields = { fullName: true, eligibility: true, course: true, school: true };
    var body = rows.map(function (s) {
      return [s.sourceEmail, s.firstName, s.middleName, s.lastName,
        uppercaseFields.fullName ? String(s.fullName || "").toUpperCase() : s.fullName,
        uppercaseFields.eligibility ? String(s.eligibility || "").toUpperCase() : s.eligibility,
        uppercaseFields.course ? String(s.course || "").toUpperCase() : s.course,
        uppercaseFields.school ? String(s.school || "").toUpperCase() : s.school,
        s.address, s.photo, s.consent, s.remarks, s.program, s.batch]
        .map(csvValue).join(",");
    });
    var csv = "\uFEFF" + [headers.join(",")].concat(body).join("\r\n");
    var scope = intakeBatchScope();
    var filePart = function (value) { return String(value || "all").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase() || "ALL"; };
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "poster-list_" + filePart(scope.program) + "_" + filePart(scope.batch) + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return a.download;
  }

  /* ---------- New Batch: the three steps ---------- */

  /* The four phases of a batch, in the owner's own words. Phase 1 is named for
     what it really makes — the pages and the QR — because the pages are made
     early on purpose: Blogger has a cool time and a ceiling of 300 pages, so a
     batch of 300 made on exam day is a batch that misses its deadline. */
  var PHASES = [
    { n: 1, label: "Poster list + pages", hint: "save the list, then make draft pages with dates and QR pictures" },
    { n: 2, label: "Results", hint: "the results of the exam, from a file or a link" },
    { n: 3, label: "Update Blogger", hint: "the pages filled in, the posters, the publish" },
    { n: 3.5, label: "Review & Fix", hint: "review batch exceptions and saved run history" },
    { n: 4, label: "Cert and ID list", hint: "the two lists downloaded from the saved results" }
  ];
  var PHASE_STEPS = {
    1: ["Upload the student list", "Save it to For Poster", "Confirm dates, then create pages", "QR is saved automatically"],
    2: ["Choose the results file or link", "Preview and check the results", "Save results to the batch", "Preview, then send e-mails if needed"],
    3: ["Load batch results and review the page list", "Open No poster and save missing poster links", "Preview, then update Blogger; publish only if ready"],
    3.5: ["Review workbook snapshot and saved run history", "With Phase 1: preview in Phase 3; without it: use the shared list in Phase 3"],
    4: ["Check the batch and certificate numbers", "Download the certificate list", "Download the membership ID list"]
  };
  var PHASE3_STEPS = ["The pages", "No poster", "Preview and update"];
  var FILE_ACCEPT = ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  function phaseBar() {
    return '<div class="bl-phases" role="navigation" aria-label="The four phases of a batch">' +
      '<span class="bl-muted bl-phases-label">Phases</span>' +
      PHASES.map(function (p) {
        var cls = "bl-phase" + (p.n === state.phase ? " active" : p.n < state.phase ? " done" : "");
        return '<button class="' + cls + '" data-act="phase" data-phase="' + p.n + '"' + disabled() +
          (p.n === state.phase ? ' aria-current="step"' : "") + ' title="' + esc(p.hint) + '">' +
          '<span class="bl-phase-n">' + p.n + "</span><span>" + esc(p.label) + "</span></button>";
      }).join('<span class="bl-phase-arrow" aria-hidden="true">→</span>') + "</div>" +
      /* What the open phase is for, in one line under the bar, so the name does
         not have to carry the whole explanation. */
      (PHASES.find(function (p) { return p.n === state.phase; }) ? '<p class="hint bl-phase-hint">' + esc(PHASES.find(function (p) { return p.n === state.phase; }).hint) + "</p>" : "");
  }

  function phaseStepGuide() {
    if (state.phase === 3 && state.phaseThreePane === "upload-pages") {
      var independent = ['Choose program, batch and shared page list', 'Check shared page list (read-only)', 'Next: Phase 3.5 — Update all ready; review not updated'];
      return '<div class="bl-phase-guide bl-phase3-guide" aria-label="Update Blogger steps"><span class="bl-phase-guide-title">Do in order</span><ol class="bl-phase-step-list">' + independent.map(function (step, index) {
        var target = index === 0 ? 'blPageListLink' : index === 1 ? 'blPageListCheck' : 'blPageListPreview';
        return '<li class="bl-phase3-step"><button type="button" class="bl-phase3-step-btn" data-act="page-list-step" data-target="' + target + '"><span class="bl-phase-step-n">' + (index + 1) + '</span><span>' + esc(step) + '</span></button></li>';
      }).join('') + '</ol></div>';
    }
    var steps = PHASE_STEPS[state.phase] || [];
    var currentStep = state.phase === 3 ? Number(state.phaseThreeStep) || 1 : 0;
    var ariaLabel = state.phase === 3 ? "Update Blogger steps" : "Steps to follow in this phase";
    if (!steps.length) return "";
    return '<div class="bl-phase-guide' + (state.phase === 3 ? " bl-phase3-guide" : "") + '" aria-label="' + ariaLabel + '">' +
      '<span class="bl-phase-guide-title">Do in order</span>' +
      '<ol class="bl-phase-step-list">' + steps.map(function (step, index) {
        var number = index + 1;
        var cls = state.phase === 3 ? " class=\"bl-phase3-step" + (number === currentStep ? " active" : number < currentStep ? " visited" : "") + "\"" : "";
        var current = state.phase === 3 && number === currentStep ? ' aria-current="step"' : "";
        var label = '<span class="bl-phase-step-n">' + number + '</span><span>' + esc(step) + '</span>';
        return '<li' + cls + '>' + (state.phase === 3 ? '<button type="button" class="bl-phase3-step-btn" data-act="phase3-step" data-step="' + number + '"' + current + disabled() + '>' + label + '</button>' : label) + '</li>';
      }).join("") + '</ol></div>';
  }

  /* Moving from one step to the next sends nothing and writes nothing. */
  function goPhase(n) {
    var wanted = Number(n);
    if (!PHASES.some(function (p) { return p.n === wanted; })) return null;
    var previous = state.phase;
    state.phaseTransition = wanted === previous ? "" : (wanted > previous ? "forward" : "back");
    if (wanted === 3 && previous !== 3) {
      state.phaseThreeStep = 1;
      state.phaseThreeTransition = "";
      state.phaseThreeOptionsOpen = false;
      if (state.phaseThreePane !== "upload-pages") state.phaseThreePane = "with-phase1";
    }
    state.phase = wanted;
    state.notice = null;
    paint();
    var bar = root && root.querySelector ? root.querySelector(".bl-phases") : null;
    if (bar && typeof bar.scrollIntoView === "function") bar.scrollIntoView({ behavior: "smooth", block: "start" });
    if (state.phaseTransition) {
      var direction = state.phaseTransition;
      setTimeout(function () {
        if (state.phaseTransition === direction) state.phaseTransition = "";
      }, 280);
    }
    if (state.intakeList === null) return intakeLoad();
    /* Phase 2 no longer reads the list back: what it saves is named in its own
       answer, and the two tables are read in Phase 3 and Phase 4, where they
       are used. One copy of the longest table on the screen, not three. */
    /* Phase 1 opens with the pages of the batch already read: the QR folder of
       the batch is the thing the staff look for there, and a link behind a
       press is a link nobody opens. Reading writes nothing. */
    return null;
  }

  /* The program and the batch Phase 2 should read: the one already chosen, or
     the one the tab holds. One combination on the tab is the answer; several
     are a question only a person can answer, so nothing is guessed. */
  function phaseTwoScope() {
    var list = state.intakeList || {};
    var program = state.viewProgram || state.resultsProgram;
    var batch = state.viewBatch || state.resultsBatch;
    if (!program && !batch) {
      /* The tab itself is asked which batch it holds: one combination is the
         answer, several are a question only a person can answer. */
      var seen = {};
      (list.rows || []).forEach(function (r) {
        if (!r.program && !r.batch) return;
        seen[(r.program || "") + "|" + (r.batch || "")] = { program: r.program || "", batch: r.batch || "" };
      });
      var only = Object.keys(seen);
      if (only.length === 1) {
        program = seen[only[0]].program;
        batch = seen[only[0]].batch;
      }
    }
    if (!program && !batch) return null;
    state.viewProgram = program || "";
    state.viewBatch = batch || "";
    return { program: program || "", batch: batch || "" };
  }

  var countBadge = function (n, label, kind) {
    return n ? '<span class="badge ' + (kind || "badge-info") + '">' + n + " " + esc(label) + "</span>" : "";
  };

  /* A list of students, closed by default once it is long: thirty names in a
     paragraph is a wall, not information. The first few are always shown, the
     rest wait behind "show all". */
  var sayList = function (list, what) {
    if (!list || !list.length) return "";
    var many = list.length > 4;
    var say = function (x) {
      return esc((x.fullName || x.email || "a student") + (x.reason ? " (" + x.reason + ")" : ""));
    };
    var shown = many ? list.slice(0, 3).map(say).join("; ") : list.map(say).join("; ");
    if (!many) return '<p class="hint bl-say">' + esc(what) + " (" + list.length + "): " + shown + ".</p>";
    return '<p class="hint bl-say">' + esc(what) + " (" + list.length + "): " + shown + "&hellip;</p>" +
      '<details class="bl-say-more"><summary>Show all ' + list.length + "</summary>" +
      '<div class="bl-say-body">' + list.map(say).join("<br>") + "</div></details>";
  };

  /* A file chosen in a step: { filename, base64 } kept in state[key]. */
  function fileChosen(el, key, hint) {
    var file = el && el.files && el.files[0];
    if (!file) { state[key] = null; paint(); return null; }
    return readFile(file).then(function (upload) {
      state[key] = upload;
      state.notice = { text: upload.filename + " is ready. " + hint, error: false };
      paint();
    }).catch(function (e) {
      state[key] = null;
      state.notice = { text: message(e), error: true };
      paint();
    });
  }

  var fileBadge = function (upload) {
    return upload ? '<span class="badge badge-info">' + esc(upload.filename) + "</span>" : '<span class="bl-muted">no file chosen</span>';
  };

  /* A long run, batch after batch, until the server says there is nothing left.
     into: the state key that is shown; sum: add up the numbers of every batch. */
  /* How long a run may go on without anyone pressing again. 300 pages at 12 a
     batch is 25 rounds; a round that fails to bring the count down stops it.
     The ceiling is here so a bug cannot keep a browser awake all night. */
  var RUN_ROUNDS_MAX = 40;
  var RUN_RETRY_DELAY_MS = 1500;

  function runLoop(action, payload, into, sum, finish) {
    var all = { processed: 0, results: [], students: [] };
    var body = { action: action };
    var lastRemaining = Infinity;
    var rounds = 0;
    var retries = 0;
    Object.keys(payload || {}).forEach(function (k) { body[k] = payload[k]; });
    if (action === "blogger_run" && body.prepare !== true) {
      body.batchRunId = global.crypto && global.crypto.randomUUID ? global.crypto.randomUUID() :
        "run_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      body.chunkIndex = 0;
    }
    var step = function () {
      return deps.api.bloggerAction(body).then(function (res) {
        var out = {};
        Object.keys(res).forEach(function (k) { out[k] = res[k]; });
        out.processed = all.processed + (res.processed || 0);
        out.results = all.results.concat(res.results || []);
        out.students = all.students.concat(res.students || []);
        if (sum && res.summary) {
          out.summary = {};
          Object.keys(res.summary).forEach(function (k) { out.summary[k] = res.summary[k] + ((all.summary && all.summary[k]) || 0); });
        }
        if (typeof res.sent === "number") out.sent = (all.sent || 0) + res.sent;
        if (typeof res.failed === "number") out.failed = (all.failed || 0) + res.failed;
        all = out;
        state[into] = out;
        state.progress = { done: out.processed, total: out.processed + (res.remaining || 0) };
        paint();
        /* A batch that does not bring the number left down (a student whose page
           cannot be written, say) stops the run instead of trying for ever. */
        // A failed page may have reached Blogger even when the response was
        // received. Stop the entire run for reconciliation, never move on or
        // automatically retry after a potentially uncertain write.
        var pageError = action === "blogger_run" && res.summary && Number(res.summary.errors) > 0;
        if (!pageError && res.remaining > 0 && res.processed > 0 && res.remaining < lastRemaining && rounds < RUN_ROUNDS_MAX) {
          lastRemaining = res.remaining;
          rounds++;
          if (body.batchRunId) body.chunkIndex++;
          retries = 0;   /* a batch that answered is a batch that worked */
          /* A short breath between batches, so the run is not a burst of calls
             at a service that has a cool time. */
          return new Promise(function (resolve) { setTimeout(resolve, RUN_RETRY_DELAY_MS); }).then(step);
        }
        state.busy = false;
        state.progress = null;
        var said = finish(out);
        if (out.remaining > 0) said.text += pageError ? " " + out.remaining + " left. Stop and check Blogger, the workbook and history before any retry." : " " + out.remaining + " left: preview again before continuing.";
        state.notice = { text: said.text, error: said.error };
        toast(said.text, said.error ? "error" : "ok");
        paint();
        return intakeLoad();
      }).catch(function (e) {
        /* A batch that never answered (a timeout, a deploy) is tried again a
           moment later, twice, because the rows are the truth and the run can
           go on from what was written. If it still fails, the staff is told
           what was finished and presses again. */
        if (action !== "results_email_send" && action !== "blogger_run" && retries < 2 && (all.processed || 0) > 0) {
          retries++;
          return new Promise(function (resolve) { setTimeout(resolve, RUN_RETRY_DELAY_MS * 2); }).then(step);
        }
        state.busy = false;
        state.progress = null;
        var done = all.processed || 0;
        var why = message(e);
        state[into] = { ...all, stopped: true, stoppedAt: done };
        state.notice = {
          text: why + ((action === "results_email_send" || action === "blogger_run") ? " The last request may have completed; check saved run history and the workbook" + (action === "results_email_send" ? " and the Sent folder" : " and Blogger") + " before retrying." : (done ? " " + done + " student(s) were finished before it stopped; press the button again to go on." : " Nothing was finished; press the button again.")),
          error: true
        };
        toast(state.notice.text, "error");
        paint();
        return null;
      });
    };
    state.busy = true;
    state.notice = null;
    state.progress = { done: 0, total: 0 };
    paint();
    return step();
  }

  var afterIntake = function (res) { return res ? intakeLoad() : null; };

  /* ----- step 1: titles, QR pictures, posters ----- */

  function genView(r) {
    if (!r) return "";
    var students = r.students || [];
    var saved = students.filter(function (x) { return x.status === "SAVED"; }).length;
    var failed = students.length - saved;
    return '<div class="bl-kv">' +
      '<span class="badge badge-info">' + students.length + " title(s)</span>" +
      '<span class="badge badge-success">' + saved + " QR saved</span>" +
      countBadge(failed, "failed", "badge-error") +
      countBadge((r.noPoster || []).length, "without a poster yet", "badge-warning") + "</div>" +
      sayList(r.skipped, "Left out") +
      (students.length ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>Title of the page</th><th>Address</th><th>QR picture</th><th>Status</th><th>Notes</th></tr></thead><tbody>' +
        students.map(function (x) {
          return "<tr><td><div class=\"bl-main\">" + esc(x.fullName || "—") + '</div><div class="bl-sub">' + esc(x.email) + "</div></td>" +
            "<td>" + esc(x.title) + "</td><td>" + link(x.url, x.url) + "</td>" +
            "<td>" + (x.qrUrl ? link(x.qrUrl, "View QR") + '<div class="bl-sub">' + esc(x.fileName || "") + "</div>" : '<span class="bl-muted">—</span>') + "</td>" +
            "<td>" + badge(x.status) + "</td><td>" + chips(x.notes) + "</td></tr>";
        }).join("") + "</tbody></table></div>" : "");
  }

  /* What this batch already has: the pages that were made for it, program by
     program, and the Drive folder its QR pictures land in — one folder per
     program and batch, with the link to open it. Read from the tab, so it is
     the same list the blog was given when the pages were made. */
  /* The folder every QR picture of the blog is kept in — QR UPLOADING. It is
     the link the staff asked for, and it is on the screen whether or not the
     list below has been read: the root id is the one the workbook already
     gave, so nothing has to be sent to show it. */
  function qrRoot() {
    var d = state.data || {};
    var id = d.qrFolderId || (d.settings && d.settings.QR_FOLDER_ID) || "";
    if (/^[A-Za-z0-9_-]{20,}$/.test(String(id))) return String(id);
    return d.qrRoot || "";
  }

  function qrRootLine() {
    var root = qrRoot();
    if (!root) return "";
    var url = "https://drive.google.com/drive/folders/" + root;
    return '<p class="hint bl-qrlink">QR pictures: <a class="bl-link" href="' + esc(url) +
      '" target="_blank" rel="noopener noreferrer">open QR UPLOADING in Drive</a></p>';
  }

  function batchPagesCard(scope) {
    var d = state.batchPages;
    var ready = Boolean(scope && scope.program && scope.batch);
    var head = '<div class="card"><div class="card-header"><h3>The pages of this batch</h3>' +
      '<div class="card-actions">' +
      '<button class="btn-sm" data-act="batch-pages"' + (state.busy || !ready ? " disabled" : "") + ">" +
      (state.batchPagesLoading ? "Reading…" : "Refresh this batch") + "</button>" +
      "</div></div>";
    if (!d) {
      return head + '<div class="card-body"><p class="hint">' +
        (ready ? "Reading " + esc(scope.program) + " · Batch " + esc(scope.batch) + ". This shows each student, their current picture and page status. Reading writes nothing." :
          "Save a single-batch list in <strong>Phase 1 → Upload list</strong> first. Then the students, pictures, page status and QR links will appear here.") +
        "</p>" + qrRootLine() + "</div></div>";
    }
    var batches = d.batches || [];
    var pages = d.pages || [];
    var folderRows = batches.map(function (b) {
      return "<tr><td><div class=\"bl-main\">" + esc(b.name) + "</div>" +
        '<div class="bl-sub">' + esc(b.program) + (b.batch ? " · Batch " + esc(b.batch) : "") + "</div></td>" +
        "<td>" + (b.withPage || 0) + " of " + b.total + "</td>" +
        "<td>" + (b.withQr || 0) + "</td>" +
        "<td>" + (b.folderUrl ? '<a class="bl-link" href="' + esc(b.folderUrl) + '" target="_blank" rel="noopener noreferrer">open the QR folder</a>' : '<span class="bl-muted">—</span>') + "</td></tr>";
    }).join("");
    var body = pages.map(function (p) {
      var pageStatus = p.pageId
        ? '<span class="badge badge-success">' + esc(p.pageStatus || "page exists") + "</span>"
        : '<span class="badge badge-info">No Blogger page yet</span>';
      return '<tr><td><div class="bl-main">' + esc(p.fullName || ("row " + p.row)) + "</div>" +
        '<div class="bl-sub">' + esc(p.email) + " · row " + p.row + "</div></td>" +
        "<td>" + (p.pictureUrl ? zoomFace(p.pictureUrl, p.fullName || "Student picture") : '<span class="bl-muted">No picture</span>') +
        '<div class="bl-sub">' + esc(p.pictureFrom || "") + "</div></td>" +
        "<td><div class=\"bl-sub\">" + esc(p.title || "—") + "</div>" +
        (p.url ? link(p.url, "View page") : pageStatus) + "</td>" +
        "<td>" + (p.qrUrl ? link(p.qrUrl, "View QR") : '<span class="bl-muted">not made yet</span>') + "</td></tr>";
    }).join("");
    return head + '<div class="card-body">' +
      qrRootLine() +
      '<div class="bl-kv">' +
      '<span class="badge badge-info">' + (d.total || 0) + " student(s) in this batch</span>" +
      '<span class="badge badge-success">' + (d.withPage || 0) + " with a page</span>" +
      (d.withoutPage ? '<span class="badge badge-warning">' + d.withoutPage + " without a page yet</span>" : "") +
      "</div>" +
      '<p class="hint" style="margin:6px 0 10px;">The students and pictures are shown whether or not their Blogger page is ready.</p>' +
      (batches.length
        ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Batch</th><th>Pages made</th><th>QR pictures</th><th>Folder</th></tr></thead><tbody>' + folderRows + "</tbody></table></div>"
        : "") +
      (pages.length
        ? '<div class="bl-subhead" style="margin-top:12px;"><h4>Students in this batch (' + pages.length + ")</h4></div>" +
          '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>Picture</th><th>Page</th><th>QR picture</th></tr></thead><tbody>' + body + "</tbody></table></div>"
        : '<p class="hint">No students match this program and batch.</p>') +
      "</div></div>";
  }

  function genCard(scope) {
    var ready = Boolean(scope && scope.program && scope.batch);
    /* Inside <strong>, so no markup is escaped into the sentence by accident. */
    var label = ready ? "<strong>" + esc(scope.program + " · Batch " + scope.batch) + "</strong>"
      : "Choose one program and batch in <strong>Phase 1 → Upload list</strong> first.";
    return '<div class="card"><div class="card-header"><h3>Titles and QR pictures</h3>' +
      '<div class="card-actions">' +
      '<button class="btn-sm teal" data-act="gen-run" data-force="0"' + (state.busy || !ready ? " disabled" : "") + ">Make the titles and QR pictures</button>" +
      '<button class="btn-sm" data-act="gen-run" data-force="1"' + (state.busy || !ready ? " disabled" : "") + ">Make them again</button>" +
      "</div></div>" +
      '<div class="card-body"><p class="hint">Batch: ' + label + ". Only this batch is affected. QR uses the saved page URL; students without a page and URL are skipped for review.</p>" +
      helpMore("What is written, and what is left alone", [
        "The name and the program go under the code.",
        "A student who already has both is left alone; <strong>Make them again</strong> writes over them.",
        "A picture already in the folder under the student's name is written over, so the links to it stay.",
        "The 2x2 picture of the list goes into the poster; the poster is what the page shows later."
      ]) +
      genView(state.gen) + "</div></div>";
  }

  function posterView(r) {
    if (!r) return "";
    return '<div class="bl-kv">' + countBadge(r.saved, "poster link(s) saved", "badge-success") +
      countBadge((r.unmatched || []).length, "not in the tab", "badge-warning") +
      countBadge((r.ambiguous || []).length, "match more than one student", "badge-warning") + "</div>" +
      sayList(r.unmatched, "Not in the tab") + sayList(r.ambiguous, "More than one student matches");
  }

  /* The inside of the Posters slide: a file of e-mail and poster link, and
     what the last save did with it. No card of its own — the slide is the card. */
  function posterCard() {
    return '<div class="bl-inline"><input type="file" id="blPosterFile" data-change="poster-file" accept="' + FILE_ACCEPT + '">' +
      '<button class="btn-sm teal" data-act="poster-save"' + disabled() + ">Save the poster links</button>" +
      fileBadge(state.posterFile) + "</div>" +
      '<p class="hint">A CSV or Excel file with an e-mail column (EMAIL or SOURCE EMAIL) and a POSTER LINK column: ' +
      "the Drive link of each finished poster. A student is found by e-mail. A single poster is better set from " +
      "<strong>Phase 3 → No poster</strong>, where the student is on the screen.</p>" +
      posterView(state.posters);
  }

  /* The box on a waiting line of the No poster tab: the poster is found in
     Drive, its link is pasted here, and Save writes it to that student's row of
     the list. The line of the tab is what is sent — never the ROW column, which
     is the student's row in FOR POSTER and is a different number as soon as the
     tab has a blank line in it. Saving a link does not change the page. */
  function blankLinkCell(r) {
    /* A line that was saved in this visit keeps its link in the box, with the
       button saying Updated and not pressable: pressing it again would write the
       same link a second time and say nothing new. The link in the box is the
       one that was written, so pasting a different poster over it is a new
       save — which is the only way to correct a wrong one. */
    var saved = state.blankSaved && state.blankSaved[r.line];
    var refused = (state.blankUnreadable || {})[r.line];
    return "<td>" +
      '<div class="bl-inline"><input class="bl-input bl-wide" id="blBlank' + r.line + '" data-input="blank-link" ' +
      'data-saved="' + esc(saved ? saved.posterUrl || "" : "") + '" data-saved-status="' + esc(saved ? saved.posterStatus || "" : "") + '" data-line="' + r.line + '" ' +
      'value="' + esc(saved ? saved.posterUrl || "" : "") + '" placeholder="Paste the Drive link of the poster">' +
      '<button class="btn-sm' + (refused ? " teal" : "") + '" id="blBlankBtn' + r.line + '" data-act="blank-link" data-line="' + r.line + '"' +
      (saved ? " disabled>" + (saved.posterStatus === "CHECK LINK" ? "Check link" : "Updated") + "</button>" : disabled() + ">" + (refused ? "Save anyway" : "Save") + "</button>") +
      "</div>" +
      (saved
        ? '<div class="bl-sub">' + (saved.posterFileName || saved.posterStatus === "CHECK LINK" ? esc(saved.posterFileName || "CHECK LINK") + " · " : "") +
          (saved.posterStatus === "CHECK LINK"
            ? "Drive has not opened this file yet — check the link"
            : "press <strong>Update Blogger</strong> (Preview first) to put it on the page") + "</div>"
        : refused
          ? '<div class="bl-sub">Drive has not opened this file — <strong>Save anyway</strong> writes it marked CHECK LINK, and the wait stays open</div>'
          : '<div class="bl-sub">the page changes only after <strong>Update Blogger</strong>; the wait stays open until the page and poster are verified</div>') +
      "</td>";
  }

  /* ----- step 2: results and e-mail ----- */

  function resultsView(r) {
    if (!r) return "";
    var f = r.file || {};
    var allMatched = r.matched || [];
    var matched = allMatched;
    var lists = [
      ["Not in the file (saved as failed when everything is saved)", (r.failedByAbsence || [])],
      ["In the file, but without a result or a grade", (r.noResult || [])],
      ["Not in the tab", (r.unmatched || [])],
      ["More than one student matches", (r.ambiguous || [])]
    ];
    var hiddenCompleted = completedPreviewCount(allMatched) +
      (r.failedByAbsence || []).reduce(function (n, row) { return n + (row.phase3Done ? 1 : 0); }, 0) +
      (r.noResult || []).reduce(function (n, row) { return n + (row.phase3Done ? 1 : 0); }, 0);
    return '<div class="bl-kv">' +
      '<span class="badge badge-info">' + (r.dryRun ? "checked: " : "saved: ") + esc(f.name || "the file") + "</span>" +
      '<span class="badge badge-info">' + r.total + " in the file</span>" +
      '<span class="badge badge-success">' + r.passed + " passed</span>" +
      countBadge(r.failed, "failed", "badge-error") +
      '<span class="badge badge-info">' + matched.length + " matched</span>" +
      countBadge(lists[0][1].length, "not in the file", "badge-warning") +
      countBadge(lists[1][1].length, "without a result", "badge-warning") +
      countBadge(lists[2][1].length, "not in the tab", "badge-warning") +
      countBadge(lists[3][1].length, "ambiguous", "badge-warning") + "</div>" +
      (r.seeded && r.seeded.saved
        ? '<p class="hint" style="color:#065f46;"><strong>' + r.seeded.saved + "</strong> student(s) were saved to the tab from the same link first (it was empty), " +
          "then the results were written onto them.</p>"
        : "") +
      (r.seeded && r.seeded.refused && r.seeded.refused.length ? '<details><summary>' + r.seeded.refused.length + ' not imported — review identity</summary><ul>' + r.seeded.refused.map(function (x) { return '<li>Row ' + esc(x.line) + ': ' + esc(x.fullName || x.email || 'unknown') + ' — ' + esc(x.reason) + '</li>'; }).join('') + '</ul></details>' : '') +
      (r.readByGrade
        ? '<p class="hint" style="color:#065f46;"><strong>' + r.readByGrade + "</strong> row(s) were read by their <strong>grade</strong>: the RESULT (or REMARKS / STATUS) column of the file is empty or says something that is not PASSED or FAILED. A grade at or above " + (r.passing || 75) + " counts as PASSED, below it as FAILED.</p>"
        : "") +
      ((r.unreadableResults || []).length
        ? '<p class="hint" style="color:#92400e;">These rows say neither a result nor a grade, so nothing is written for them. The RESULT column of the file says: ' +
          r.unreadableResults.map(function (x) { return "<code>" + esc(x) + "</code>"; }).join(" · ") +
          ". Fix that column (PASSED or FAILED), or add their grades, then check the link again.</p>"
        : "") +
      (r.dryRun
        ? '<p class="hint">Nothing was written. “Save the results” writes ' + (r.mode === "all" ? "the passers, the failures and the students who are not in the file" : "the passers") + " to the tab.</p>"
        : '<p class="hint"><strong>' + r.saved + "</strong> result(s) written to the tab.</p>") +
      /* A save of zero is not a mystery. It happens for one reason, and the
         reason has a way out: the tab holds no student of that program and
         batch, so there is nobody to write a result onto. Said here, where the
         zero is, with the press that adds them. */
      (!r.dryRun && !r.saved && r.cohortEmpty
        ? '<p class="hint" style="color:#92400e;">Nobody is in the tab under <strong>' +
          esc((r.scopeAsked && r.scopeAsked.program) || "that program") +
          (r.scopeAsked && r.scopeAsked.batch ? " · Batch " + esc(r.scopeAsked.batch) : "") +
          "</strong> yet, so there was nobody to write a result onto. The file has " +
          r.total + " student(s): add them from this same link with <strong>Save the students, then the results</strong>, " +
          'or save the student list in <strong>Phase 1</strong> first.</p>' +
          '<div class="bl-inline" style="margin:6px 0 0;">' +
          '<button class="btn-sm teal" data-act="results-link-save-students"' + disabled() + '>Save the students, then the results</button>' +
          '<button class="btn-sm" data-act="phase" data-phase="1"' + disabled() + '>Open Phase 1</button></div>'
        : "") +
      (!r.dryRun && !r.saved && !r.cohortEmpty && matched.length === 0
        ? '<p class="hint" style="color:#92400e;">No result matched this program and batch, although the tab has students in it. Check the <strong>Program</strong> and <strong>Batch</strong> against the list, and that the e-mails of the file are the e-mails of the tab.</p>'
        : "") +
      (matched.length ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>E-mail</th><th>Program / batch</th><th>Result</th><th>Grade</th><th>Exam date</th><th>Found by</th></tr></thead><tbody>' +
        matched.map(function (x) {
          return "<tr><td><div class=\"bl-main\">" + esc(x.fullName || "—") + "</div></td><td class=\"bl-sub\">" + esc(x.email) + "</td>" +
            "<td>" + esc(x.program || "—") + '<div class="bl-sub">' + esc(x.batch ? "Batch " + x.batch : "") + "</div></td>" +
            "<td>" + badge(x.result === "PASSED" ? "UPDATED" : x.result === "FAILED" ? "ERROR: FAILED" : "") + "</td>" +
            "<td>" + esc(x.grade || "—") + "</td><td>" + esc(x.examDate || "—") + "</td><td>" + esc(x.matchedBy) + "</td></tr>";
        }).join("") + "</tbody></table></div>" : "") +
      lists.map(function (pair) { return sayList(pair[1], pair[0]); }).join("");
  }

  /* A paragraph of instructions is worth reading once, not before every
     press. It sits behind one press, and the card shows the short line. */
  function helpMore(summary, lines) {
    return '<details class="bl-help"><summary>' + esc(summary) + "</summary>" +
      '<div class="bl-help-body">' + (Array.isArray(lines) ? lines : [lines]).map(function (l) {
        return "<p>" + l + "</p>";
      }).join("") + "</div></details>";
  }

  /* One student row of the view: the same columns the pass/fail sheet of a
     workbook has, so the screen and the printed list agree. */
  function resultRow(x) {
    return "<tr><td><div class=\"bl-main\">" + esc(x.fullName || "—") + '</div><div class="bl-sub">' + esc(x.email || "") + "</div></td>" +
      "<td>" + esc(x.program || "—") + '<div class="bl-sub">' + esc(x.batch ? "Batch " + x.batch : "") + "</div></td>" +
      "<td>" + esc(x.grade || "—") + "</td><td>" + esc(x.certNumber || "—") + "</td></tr>";
  }

  /* The PASSED and the FAILED of the batch, side by side and apart. This is
     what the staff could not see before: a count is not a name. */
  function resultTables(r) {
    if (!r) return "";
    var allPassers = r.passers || [];
    var allFailures = r.failures || [];
    var passers = allPassers;
    var failures = allFailures;
    var head = '<thead><tr><th>Student</th><th>Program / batch</th><th>Grade</th><th>CERT. NO.</th></tr></thead>';
    var says = function (kind, list, cls) {
      return '<div class="bl-subhead"><h4>' + kind + " (" + list.length + ')</h4></div>' +
        (list.length
          ? '<div class="bl-wrap"><table class="bl-table">' + head + "<tbody>" + list.map(resultRow).join("") + "</tbody></table></div>"
          : '<p class="hint">None.</p>');
    };
    return says("PASSED", passers, "success") + says("FAILED", failures, "error");
  }

  /* What the link holds, said in names and not only in numbers. Nothing has
     been written yet at this point, and the line says so. */
  function linkCheckView(r) {
    if (!r) return "";
    return '<div class="bl-kv">' + countBadge(r.total, "row(s) behind the link", "badge-info") +
      countBadge(r.passed, "passed", "badge-success") +
      countBadge(r.failed, "failed", "badge-error") +
      countBadge(r.withNumber, "with a cert number", "badge-warning") +
      countBadge((r.unmatched || []).length, "not in the tab yet", "badge-warning") +
      countBadge((r.ambiguous || []).length, "ambiguous", "badge-warning") +
      "</div>" +
      /* The comparison with the tab failed, and the list of the link did not.
         The reason is said here, in the card that is being read, instead of
         only in the strip at the top of a page that scrolls away from it. */
      (r.tabError
        ? '<p class="hint" style="color:#92400e;">The students of the link are below. The ' +
          '<code>FOR POSTER (THIS WEEK)</code> tab could not be read, so who is already in it is not known yet: ' +
          esc(r.tabError) + " Fix that before <strong>Save result</strong>; the list below is still the link's.</p>"
        : "") +
      '<p class="hint">Read from ' + esc((r.source || {}).name || "the link") +
      (r.source && r.source.sheet ? " · the <strong>" + esc(r.source.sheet) + "</strong> tab" : "") +
      ((r.source && r.source.sheets && r.source.sheets.length > 1)
        ? " of " + r.source.sheets.map(function (n) { return "<code>" + esc(n) + "</code>"; }).join(", ")
        : "") +
      (r.ofLink
        ? ". Nothing has been written yet: this is the list of the link, read as it will be saved."
        : ". Nothing has been written yet.") +
      "</p>" +
      resultTables(r) +
      (r.ofLink ? "" : sayList(activePreviewRows(r.unmatched || []), "Not in the tab yet (missing students in this cohort are added when you save the link)")) +
      sayList(activePreviewRows(r.ambiguous || []), "More than one student matches") +
      sayList(activePreviewRows(r.noResult || []), "In the link, but without a result or a grade");
  }

  /* The program and the batch of the saved results, and the link that made
     them. Phase 3 and Phase 4 show this, so the staff never have to remember
     which link a batch came from. */
  function resultsProvenance(r) {
    if (!r) return "";
    return '<p class="hint" style="margin:6px 0 0;">Saved results: <strong>' + esc(r.program || "—") +
      "</strong> · Batch <strong>" + esc(r.batch || "—") + "</strong>" +
      (r.link ? " · " + link(r.link, "the link they came from") : "") +
      (r.savedAt ? " · saved " + esc(r.savedAt) : "") +
      (r.savedBy ? " by " + esc(r.savedBy) : "") + ".</p>";
  }

  /* The read-only list of a batch: Phase 2, 3 and 4 open the same card, and
     none of them writes anything. */
  function resultsViewCard(title, blurb, embedded) {
    var r = state.resultsView;
    var head = embedded
      ? '<section class="bl-review-section"><div class="bl-subhead"><h4>' + esc(title) + "</h4>"
      : '<div class="card"><div class="card-header"><h3>' + esc(title) + "</h3>";
    var bodyOpen = embedded ? "" : '<div class="card-body">';
    var bodyClose = embedded ? "</section>" : "</div></div>";
    return head +
      '<div class="card-actions">' +
      /* The programs and batches are read on the way in (Phase 4 reads them the
         moment it opens), so the press that read them again is gone: what is
         left is the press that reads the chosen batch. With nothing chosen yet
         it is the read that is offered, not an empty View. */
      (state.resultsScopes
        ? '<button class="btn-sm teal" data-act="results-view"' + disabled() + '>View the results</button>'
        : '<button class="btn-sm teal" data-act="results-scopes"' + disabled() + '>Load the programs and batches</button>') +
      "</div>" + (embedded ? "</div>" : "</div>") +
      bodyOpen + '<p class="hint">' + blurb + "</p>" +
      '<div class="bl-row">' +
      '<label class="bl-field"><span>Program</span>' +
      resultsScopeSelect("view-program", state.viewProgram, "program") + "</label>" +
      '<label class="bl-field"><span>Batch</span>' +
      resultsScopeSelect("view-batch", state.viewBatch, "batch") + "</label>" +
      "</div>" +
      (r
        ? '<div class="bl-kv" style="margin-top:10px;">' +
          countBadge(r.total, "student(s)", "badge-info") +
          countBadge(r.passed, "passed", "badge-success") +
          countBadge(r.failed, "failed", "badge-error") + "</div>" +
          resultsProvenance(r) + resultTables(r)
        : (state.viewLoading ? '<p class="hint">Reading the tab…</p>' : "")) +
      bodyClose;
  }

  function savedBatchResultsInline() {
    var r = state.resultsView;
    return '<div class="bl-subhead" style="margin-top:14px;"><h4>The results of this batch</h4></div>' +
      (r
        ? '<div class="bl-kv">' + countBadge(r.total, "student(s)", "badge-info") + countBadge(r.passed, "passed", "badge-success") + countBadge(r.failed, "failed", "badge-error") + "</div>" +
          resultsProvenance(r) + resultTables(r)
        : '<p class="hint">Choose or load the batch above, then press <strong>View saved results</strong>. The batch read and its results stay together in this one Phase 2 card.</p>');
  }

  function resultsCard() {
    return '<div class="card"><div class="card-header"><h3>Step 1 · Exam results</h3>' +
      '<div class="card-actions">' +
      '<button class="btn-sm" data-act="results-clear"' + disabled() + ">Clear the results</button>" +
      "</div></div>" +
      '<div class="card-body">' +
      '<label class="bl-field bl-field-wide"><span>Link of the results (Google Sheet, or a file in Drive)</span>' +
      '<input class="bl-input" id="blResultsLink" data-input="results-link" ' +
      'value="' + esc(state.resultsLink) + '" placeholder="https://docs.google.com/spreadsheets/d/…"></label>' +
      '<div class="bl-inline" style="margin-top:8px;">' +
      '<button class="btn-sm teal" data-act="results-link-check"' + disabled() + ">Check the link</button>" +
      '<button class="btn-sm teal" data-act="results-link-save"' + disabled() + ">Save result</button>" +
      '<button class="btn-sm" data-act="results-link-save-students"' + disabled() + '>Save result + add missing students</button>' +
      "</div>" +
      '<p class="bl-muted" style="margin:6px 0 0;">No press here writes a file. <strong>Check the link</strong> shows the PASSED and the FAILED with their names and writes nothing; ' +
      "<strong>Save result</strong> writes them into the batch and keeps the link for Phase 3 and Phase 4.</p>" +
      helpMore("How the link is read, and what counts as PASSED", [
        "An e-mail column (EMAIL) and a GRADE or RESULT column are needed. FULL NAME, EXAM DATE, PROGRAM and BATCH are used when they are there.",
        "A grade of 75 or more is PASSED; a grade like <code>Grade/25.00</code> is scaled to a percentage first.",
        "A student is found by e-mail first, then by name. “Check the link” writes nothing.",
        "The file stays in Drive and is read as management@actinst.com — it does not have to be shared with anyone with the link.",
        "A workbook is read from its PASSED and FAILED tabs, not from its first tab (that one is QUIZ 1)."
      ]) +
      /* One answer at a time: once the results are on the screen, the link
         check above them is the same thing said twice. */
      (state.results ? "" : linkCheckView(state.linkCheck)) +
      /* The program and the batch are CHOSEN from the tab, not typed: a typed
         program that the tab spells differently matches nothing, and the
         screen then blames the file. "Load" reads what the tab really has. */
      '<div class="bl-row">' +
      '<label class="bl-field"><span>Program</span>' +
      resultsScopeSelect("results-program", state.resultsProgram, "program") + "</label>" +
      '<label class="bl-field"><span>Batch</span>' +
      resultsScopeSelect("results-batch", state.resultsBatch, "batch") + "</label>" +
      '<button class="btn-sm" data-act="results-scopes"' + disabled() + ">Load batches</button>" +
      '<button class="btn-sm teal" data-act="results-view"' + (state.busy || state.viewLoading ? " disabled" : "") + ">View saved results</button>" +
      "</div>" +
      '<p class="hint" style="margin:4px 0 0;">Check the link may fill these in. Before saving, choose one exact Program and Batch—not “all”. If the file name says an institute such as <strong>NCBI</strong>, choose the exam program itself (for example, NCB or CJB).</p>' +
      '<div class="bl-row" style="margin-top:8px;">' +
      '<label class="bl-field bl-field-wide"><span>What to save</span>' +
      '<select class="bl-input" data-change="results-mode">' +
      '<option value="passers"' + (state.resultsMode === "passers" ? " selected" : "") + ">save the passers and the failures (both get the e-mail)</option>" +
      '<option value="all"' + (state.resultsMode === "all" ? " selected" : "") + ">also mark the students who are not in the file as FAILED</option>" +
      "</select></label></div>" +
      '<label class="bl-check"><input type="checkbox" data-change="results-import-missing"' + (state.resultsImportMissing ? " checked" : "") + '> Import missing students from this results link (existing-page/update-only work)</label>' +
      '<p class="hint">No page or QR is created. Missing students need a unique registration match; check unmatched names and consent. Blogger updates still require the correct existing page, complete details and poster.</p>' +
      resultsView(state.results) + savedBatchResultsInline() +
      "</div></div>";
  }


  /* ---------- Phase 4: the certificate and the membership ID ---------- */

  function certRow(r) {
    var hasDiff = r.differs && r.differs.length;
    return "<tr" + (hasDiff ? ' class="bl-warn-row"' : "") + ">" +
      "<td>" + esc(r.name || "—") + "</td>" +
      "<td>" + esc(r.certNumber || "—") + "</td>" +
      "<td>" + (hasDiff
        ? '<span class="badge badge-warning">DIFFERS</span><div class="bl-sub">' + esc(r.differs.join("; ")) + "</div>"
        : '<span class="badge badge-success">MATCH</span>') + "</td></tr>";
  }

  function scopeOptions(list, value, kind) {
    var opts = '<option value="">— choose ' + kind + ' —</option>';
    (list || []).forEach(function (s) {
      var hit = kind === "program" ? s.program === value : s.batch === value;
      opts += '<option value="' + esc(kind === "program" ? s.program : s.batch) + '"' + (hit ? " selected" : "") + ">" +
        esc(kind === "program" ? s.program : s.batch) + "</option>";
    });
    return opts;
  }

  function certView(c) {
    if (!c) return "";
    var rows = c.rows || [];
    return '<div class="bl-kv">' +
      countBadge(c.total, "passer" + (c.total === 1 ? "" : "s"), "badge-info") +
      countBadge(c.withNumber, "with a cert number", "badge-success") +
      countBadge((c.discrepancies || []).length, "name difference" + ((c.discrepancies || []).length === 1 ? "" : "s"), "badge-warning") +
      countBadge((c.missing || []).length, "no cert number", "badge-error") +
      "</div>" +
      ((c.missing || []).length
        ? '<p class="hint">A passer without a cert number is not left blank in a list that will be printed. Put the numbers in the tab, or bring the passers in again from the link or the file.</p>'
        : "") +
      (rows.length ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Name on the certificate</th><th>CERT. NO.</th><th>Name check</th></tr></thead><tbody>' +
        rows.map(certRow).join("") + "</tbody></table></div>" : "");
  }

  /* One choice for the phase: the program and batch picked in the results card
     above. The certificate card only says what that batch holds, and the two
     downloads read it — the staff never choose the same batch twice, and never
     wonder which of two dropdowns the download used. */
  function certProgram() { return state.viewProgram || state.certProgram || ""; }
  function certBatch() { return state.viewBatch || state.certBatch || ""; }

  function certScopeView() {
    var list = state.certScopes || [];
    if (!list.length) return '<p class="hint">The tab has no program and batch yet. Save a list first (step 1), then bring the passers in (step 2).</p>';
    var program = certProgram();
    var batch = certBatch();
    var chosen = list.filter(function (s) {
      return (!program || s.program === program) && (!batch || s.batch === batch);
    });
    if (!chosen.length) return '<p class="hint">The program and the batch are chosen in the card above; this list has no such batch.</p>';
    return '<p class="hint" style="margin-top:8px;">' + chosen.map(function (s) {
      return esc(s.program || "—") + " · Batch " + esc(s.batch || "—") + ": " + s.total + " student(s), " + s.passed + " passed, " + s.withNumber + " with a number.";
    }).join("<br>") + "</p>";
  }

  function certCard() {
    return '<div class="card"><div class="card-header"><h3>Certificate and membership ID</h3>' +
      '<div class="card-actions">' +
      /* The programs and batches are read when the phase opens, so the press
         that read them again is gone: three buttons did one read. */
      '<button class="btn-sm teal" data-act="cert-check"' + disabled() + ">Get the details from step 2</button>" +
      '<button class="btn-sm" data-act="cert-certificate"' + disabled() + ">Download the certificate list</button>" +
      '<button class="btn-sm" data-act="cert-membership"' + disabled() + ">Download the membership ID list</button>" +
      "</div></div>" +
      '<div class="card-body"><p class="hint">The program and the batch are the ones chosen above; <strong>Get the details from step 2</strong> ' +
      "reads the results saved there and compares each name with the registration sheet. The two downloads use the same choice.</p>" +
      certScopeView() +
      helpMore("What comes out of the two downloads", [
        "The results saved in step 2 carry the CERT. NO. with them; nothing is typed again here.",
        "A name that differs from the registration sheet is <strong>shown, never corrected</strong>.",
        "The certificate list: proper case, with the middle initial only once and the number.",
        "The membership ID list: four columns, in capitals, with the whole middle name; the first-name column does not repeat its initial.",
        "The downloads use the program and batch in the file name: cert_PROGRAM_BATCH.xlsx and memb_ID_PROGRAM_BATCH.xlsx."
      ]) +
      certView(state.cert) + "</div></div>";
  }

  /* The two downloads arrive as base64, so the browser saves them without a
     second request and the workbook never leaves the page. */
  function saveWorkbook(res) {
    var binary = atob(res.base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    var blob = new Blob([bytes], { type: res.mimeType });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = res.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return res;
  }

  /* The list of the chosen batch, read from the tab. One function, so the
     three places that show it cannot show three different lists. */
  function loadResultsView() {
    return call({ action: "results_view", program: state.viewProgram, batch: state.viewBatch },
      { into: "resultsView", quiet: true }).catch(function () { return null; });
  }

  var mailState = function (s) {
    if (s.state === "ready") return '<span class="badge badge-success">READY</span>';
    if (s.state === "sent") return '<span class="badge badge-info">SENT</span>';
    /* A failure is not a broken row: it is a row a human has to choose. */
    if (s.state === "held") return '<span class="badge badge-warning">HELD BACK</span>';
    return '<span class="badge badge-error">CANNOT BE SENT</span>';
  };

  /* The failures a human ticked, as the row numbers the server holds. */
  function failPickedRows() {
    return Object.keys(state.failPicks).filter(function (k) { return state.failPicks[k]; }).map(Number).filter(function (n) { return n > 0; });
  }

  /* The failures of the batch, each with its own tick. Nothing here is
     pre-ticked: a failure leaves only because a person said so, one student
     at a time. */
  function failPickView(r) {
    var list = (r && r.failures) || [];
    if (!list.length) return "";
    var picks = failPickedRows();
    var sendable = list.filter(function (f) { return f.canSend; });
    var allTicked = sendable.length > 0 && picks.length === sendable.length;
    return '<div class="bl-subhead"><h4>The failures of this batch</h4>' +
      '<span class="hint">' + picks.length + " of " + sendable.length + " ticked</span>" +
      /* Two buttons, one table: "all of them" is still a choice a person
         makes, made here, not a switch that is already on. */
      (sendable.length
        ? '<span class="bl-inline" style="margin-left:8px;">' +
          '<button class="btn-sm" data-act="fail-all"' + (allTicked ? " disabled" : "") + ">Tick all</button>" +
          '<button class="btn-sm" data-act="fail-none"' + (!picks.length ? " disabled" : "") + ">Untick all</button></span>"
        : "") +
      "</div>" +
      '<p class="hint">A <strong>FAILED</strong> row is never sent by &ldquo;Send the e-mails&rdquo;. ' +
      "Tick the students who are meant to receive it &mdash; each one on its own, or all of them.</p>" +
      '<div class="bl-wrap"><table class="bl-table"><thead><tr>' +
      "<th>Send</th><th>Student</th><th>Grade</th><th>State</th></tr></thead><tbody>" +
      list.map(function (f) {
        var on = picks.indexOf(Number(f.row)) >= 0;
        return "<tr><td>" +
          (f.canSend
            ? '<input type="checkbox" data-change="fail-pick" data-row="' + f.row + '"' + (on ? " checked" : "") + ' aria-label="send this failure">'
            : '<span class="bl-muted">&mdash;</span>') +
          '</td><td><div class="bl-main">' + esc(f.fullName || "—") + '</div><div class="bl-sub">' + esc(f.email) + "</div></td>" +
          "<td>" + esc(f.grade || "—") + "</td>" +
          "<td>" + (f.canSend ? (on ? '<span class="badge badge-info">CHOSEN</span>' : '<span class="badge badge-warning">HELD BACK</span>')
            : '<span class="badge badge-error">CANNOT BE SENT</span>' +
              (f.reason ? '<div class="bl-sub">' + esc(f.reason) + "</div>" : "")) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }

  function mailView(r) {
    if (!r) return "";
    var students = r.students || [];
    var from = r.from || {};
    return '<div class="bl-kv"><span class="badge badge-info">' + r.total + " with a result</span>" +
      '<span class="badge badge-success">' + r.ready + " ready</span>" +
      countBadge(r.passed, "passer(s)", "badge-success") +
      countBadge(r.failed, "failure(s)", "badge-warning") +
      /* The failures held back: a number of its own, never hidden in "cannot
         be sent" and never counted as ready. */
      (r.held ? '<span class="badge badge-warning">' + r.held + " held back</span>" : "") +
      countBadge(r.blocked, "cannot be sent", "badge-error") +
      countBadge(r.sent, "already sent") + "</div>" +
      (r.held
        ? '<p class="hint"><strong>' + r.held + "</strong> failure(s) are <strong>held back</strong>. " +
          "They are not sent by &ldquo;Send the e-mails&rdquo;. Tick them in the list of failures above, then preview again, if they are meant to go.</p>"
        : "") +
      (from.email ? '<p class="hint">From ' + esc(from.name || "") + " &lt;" + esc(from.email) + "&gt;" + (from.replyTo ? ", replies to " + esc(from.replyTo) : "") + ".</p>" : "") +
      (students.length ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>Result</th><th>State</th><th>Subject</th><th>Message</th></tr></thead><tbody>' +
        students.map(function (s) {
          return "<tr><td><div class=\"bl-main\">" + esc(s.fullName || "—") + '</div><div class="bl-sub">' + esc(s.email) + "</div></td>" +
            "<td>" + esc(s.result) + "</td><td>" + mailState(s) + (s.reason ? '<div class="bl-sub">' + esc(s.reason) + "</div>" : "") + "</td>" +
            "<td>" + esc(s.subject || "—") + (s.templateSource ? '<div class="bl-sub">Source: ' + esc(s.templateSource) + "</div>" : "") + "</td>" +
            '<td><details class="bl-mail-body"><summary>read</summary><pre class="bl-email">' + esc(s.body || "") + '</pre></details>' + ((s.state === 'ready' || s.state === 'held' || s.state === 'blocked' || s.state === 'sent') ? '<button class="btn-sm" data-act="mail-single-preview" data-row="' + esc(s.row) + '"' + disabled() + '>' + (s.state === 'blocked' || s.state === 'sent' ? 'Review this student’s delivery history' : 'Preview only this student') + '</button>' : '') + '</td></tr>';
        }).join("") + "</tbody></table></div>" : "");
  }

  function mailSendView(r) {
    if (!r) return "";
    var results = r.results || [];
    return '<div class="bl-kv">' + countBadge(r.sent, "sent", "badge-success") +
      countBadge(r.failed, "failed", "badge-error") +
      countBadge(r.blocked, "cannot be sent", "badge-warning") +
      countBadge(r.logged, "in the delivery log") + "</div>" +
      (results.length ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>E-mail</th><th>Status</th><th>When</th><th>Error</th></tr></thead><tbody>' +
        results.map(function (x) {
          return "<tr><td>" + esc(x.fullName || "—") + '</td><td class="bl-sub">' + esc(x.email) + "</td><td>" + badge(x.status) + "</td>" +
            "<td>" + esc(x.at) + "</td><td>" + esc(x.error || "") + "</td></tr>";
        }).join("") + "</tbody></table></div>" : "");
  }

  /* A dropdown of the programs or the batches the tab really holds. Until the
     tab is read it says so, and offers nothing to pick by mistake. */
  function resultsScopeSelect(change, chosen, kind) {
    var scopes = state.resultsScopes || null;
    var values = scopes ? ((kind === "program" ? scopes.programs : scopes.batches) || []) : [];
    if (!scopes) {
      return '<select class="bl-input" data-change="' + change + '" disabled>' +
        "<option>" + (kind === "program" ? "Program" : "Batch") + " — press Load</option></select>";
    }
    if (chosen && values.indexOf(chosen) < 0) values = values.concat([chosen]);
    if (!values.length) {
      /* An empty tab is not a broken screen: it is a batch whose list has not
         been saved yet. A dropdown with nothing in it is useless there, so the
         box becomes a box to type in — still the same change handler, so the
         rest of the screen does not care which one it got. */
      return '<input class="bl-input" data-input="' + change + '" ' +
        'value="' + esc(chosen || "") + '" placeholder="' +
        (kind === "program" ? "the program has no rows yet — type it" : "the tab is empty — type the batch") + '">';
    }
    return '<select class="bl-input" data-change="' + change + '">' +
      '<option value="">— all —</option>' +
      values.map(function (v) {
        return '<option value="' + esc(v) + '"' + (String(v) === String(chosen || "") ? " selected" : "") + ">" + esc(v) + "</option>";
      }).join("") + "</select>";
  }

  function mailSingleView() {
    var p = state.mailSingle, s = p && p.student, review = p && p.review;
    if (!s) return '';
    var history = review && review.history || [], independent = review && review.independent || [];
    return '<div class="card bl-confirm"><div class="card-header"><h3>Single-student email preview</h3></div><div class="card-body">' +
      '<p>' + esc(p.scope.program) + ' · Batch ' + esc(p.scope.batch) + ' · ' + esc(s.fullName) + ' · ' + esc(s.email) + ' · ' + esc(s.result) + ' · ' + esc(s.state) + '</p>' +
      '<p>' + esc(s.reason || '') + '</p>' + (review ? '<h4>Legacy delivery review</h4><p>' + esc(review.note) + '</p><p>Workbook status: ' + esc(review.rowStatus || 'blank') + ' · ' + esc(review.rowAt || '') + '</p>' + (history.length ? '<ul>' + history.map(function (h) { return '<li>' + esc(h.at) + ' · ' + esc(h.email) + ' · ' + esc(h.status) + ' · ' + esc(h.detail) + (h.sheetRow ? ' · sheet row ' + esc(h.sheetRow) : '') + '</li>'; }).join('') + '</ul>' : '<p>No matching legacy log entries found; that does not prove non-delivery.</p>') + (independent.length ? '<p>Independent delivery history exists: ' + independent.map(function (i) { return esc(i.status) + ' · ' + esc(i.email); }).join(', ') + '. Review it before any action.</p>' : '') + (review.reconciliation ? '<p>Staff decision: ' + esc(review.reconciliation.status) + ' · ' + esc(review.reconciliation.evidence) + '</p>' : '') + (review.staleReconciliation ? '<p class="hint">Previous evidence changed; the old decision is not applied.</p>' : '') + (review.canReconcile ? '<label class="bl-field"><span>Recipient-specific evidence (sender mailbox or positive hard bounce)</span><textarea class="bl-input" data-input="legacy-mail-evidence" placeholder="Describe the exact recipient, date and evidence">' + esc(state.legacyMailEvidence) + '</textarea></label><button class="btn-sm" data-act="mail-single-reconcile" data-decision="sent"' + disabled() + '>Record staff evidence: sent</button> <button class="btn-sm" data-act="mail-single-reconcile" data-decision="not_delivered"' + disabled() + '>Record positive non-delivery evidence</button>' : '') : '') + '<strong>' + esc(s.subject) + '</strong><pre class="bl-email">' + esc(s.body) + '</pre>' +
      (s.state === 'ready' || s.state === 'retry_ready' ? '<button class="btn-sm teal" data-act="mail-single-send"' + disabled() + '>' + (s.state === 'retry_ready' ? 'Separately confirm retry only for this student' : 'Confirm and send only this student') + '</button>' : '') + '</div></div>';
  }

  function mailCard() {
    return '<div class="card"><div class="card-header"><h3>Step 2 · Result e-mails</h3>' +
      '<div class="card-actions">' +
      '<button class="btn-sm" data-act="mail-scopes"' + disabled() + ">Load the programs and batches</button>" +
      '<button class="btn-sm teal" data-act="mail-preview"' + disabled() + ">Preview the e-mails</button>" +
      '<button class="btn-sm" data-act="mail-send"' + disabled() + ">Send the e-mails</button>" +
      "</div></div>" +
      '<div class="card-body">' +
      '<p class="hint">Choose the <strong>program</strong> and the <strong>batch</strong> below: they decide who is sent to, ' +
      "and which bank account the e-mail carries.</p>" +
      mailScopeView() +
      '<p class="hint">Bulk resend is disabled to prevent duplicate messages. Review each prior attempt before any retry.</p>' +
      '<p class="hint">A <strong>FAILED</strong> result never goes on a press of “Send the e-mails”: it is held back until its own tick is set below.</p>' +
      helpMore("Who is sent to, and how a send is remembered", [
        "Every student with a result in that program and batch gets the e-mail of their program (Email Templates tab).",
        "The preview shows what would be sent; nothing is sent until you press “Send the e-mails” and answer the two questions.",
        "A student who already received it is not sent it again, unless the box above is ticked.",
        "Every attempt is written to the EMAIL LOG tab of the workbook, which remembers a send even after the results are cleared.",
        "The failures of a batch are the students whose result is really FAILED (the FAILED tab), not the students who are simply not in the file."
      ]) +
      mailConfirmView() + mailSingleView() +
      failPickView(state.mail) +
      mailView(state.mail) + mailSendView(state.mailSend) + "</div></div>";
  }

  /* ---------- the scope of the e-mails, and the two questions ---------- */

  /* The dropdowns are fed by the tab itself (certificates_scopes), so what can
     be chosen is what has a result, never a program typed from memory. */
  function mailScopeView() {
    var list = state.mailScopes || [];
    if (!list.length) {
      return '<p class="hint">Press <strong>Load the programs and batches</strong> to see what this batch has. ' +
        "The dropdowns stay empty until the tab is read.</p>";
    }
    var programs = [];
    var batches = [];
    list.forEach(function (s) {
      if (s.program && programs.indexOf(s.program) < 0) programs.push(s.program);
      if (s.batch && batches.indexOf(s.batch) < 0) batches.push(s.batch);
    });
    var chosen = list.filter(function (s) {
      return (!state.mailProgram || s.program === state.mailProgram) && (!state.mailBatch || s.batch === state.mailBatch);
    });
    return '<div class="bl-inline">' +
      '<select class="bl-input" data-change="mail-program">' + scopeOptions(programs.map(function (p) { return { program: p }; }), state.mailProgram, "program") + "</select>" +
      '<select class="bl-input" data-change="mail-batch">' + scopeOptions(batches.map(function (b) { return { batch: b }; }), state.mailBatch, "batch") + "</select>" +
      "</div>" +
      '<p class="hint">' + chosen.map(function (s) {
        return esc(s.program || "&mdash;") + " &middot; " + esc(s.batch || "&mdash;") + ": " + s.total + " student(s), " + s.passed + " passed.";
      }).join("<br>") + "</p>";
  }

  /* The bank that goes with the chosen program: the institute of the program,
     and the account of that institute. Never typed on this screen. */
  function mailBank() {
    var emails = state.emails || {};
    var program = (emails.programs || []).filter(function (p) {
      return String(p.program || "").toUpperCase() === String(state.mailProgram || "").toUpperCase();
    })[0];
    if (!program) return null;
    var institute = (emails.institutes || []).filter(function (i) { return i.institute === program.institute; })[0];
    return { program: program, institute: institute || null };
  }

  /* The two questions. The first names the batch; the second names the bank
     account that will be printed in every e-mail. "No" at either one goes
     back to the dropdowns, and nothing is sent. */
  function mailConfirmView() {
    if (state.mailStep === 1) {
      var m1 = state.mail || {};
      var count = m1.ready || 0;
      /* The two results are counted apart, so nobody confirms a number that
         hides a failure in it. */
      var failRows = (m1.students || []).filter(function (x) { return String(x.result || "").toUpperCase() === "FAILED"; });
      var failReady = failRows.filter(function (x) { return x.state === "ready"; }).length;
      var failHeld = failRows.filter(function (x) { return x.state === "held"; }).length;
      return '<div class="card bl-confirm"><div class="card-header"><h3>Before sending &mdash; is this the right batch?</h3></div>' +
        '<div class="card-body"><p><strong>Program:</strong> ' + esc(state.mailProgram || "not chosen") +
        " &nbsp;&middot;&nbsp; <strong>Batch:</strong> " + esc(state.mailBatch || "not chosen") + "</p>" +
        '<p><strong>' + count + "</strong> e-mail(s) are ready to go to this program and batch: " +
        "<strong>" + (m1.passed || 0) + "</strong> passer(s)" +
        (failReady ? " and <strong>" + failReady + "</strong> failure(s)" : "") + ".</p>" +
        (failHeld
          ? '<p class="hint"><strong>' + failHeld + "</strong> failure(s) are <strong>held back</strong> and will not be sent: " +
            "go back and tick them in the list of failures first, if they are meant to go.</p>"
          : "") +
        '<p class="hint">If this is not right, press No: nothing is sent, and you can choose again.</p>' +
        '<div class="bl-inline"><button class="btn-sm teal" data-act="mail-yes-batch"' + disabled() + ">Yes, this is the batch</button>" +
        '<button class="btn-sm" data-act="mail-no"' + disabled() + ">No, choose again</button></div></div></div>";
    }
    if (state.mailStep === 2) {
      var bank = mailBank();
      var inst = (bank && bank.institute) || null;
      var rows = inst
        ? [["Bank", inst.bankName], ["Account name", inst.accountName], ["Account number", inst.accountNumber]]
        : [["Bank", "not found for " + (state.mailProgram || "this program")]];
      return '<div class="card bl-confirm"><div class="card-header"><h3>Before sending &mdash; is this the right account?</h3></div>' +
        '<div class="card-body"><p>Under <strong>' + esc(state.mailProgram || "this program") + "</strong>, every e-mail carries these payment details:</p>" +
        '<table class="bl-table"><tbody>' + rows.map(function (r) {
          return "<tr><th>" + esc(r[0]) + "</th><td>" + esc(r[1] || "&mdash;") + "</td></tr>";
        }).join("") + "</tbody></table>" +
        (inst ? '<p class="hint">They come from the EMAIL INSTITUTES tab, through the institute of ' + esc(state.mailProgram || "this program") +
          ". They are not typed here.</p>" : '<p class="hint">Without them the e-mail is refused: a student who is told to pay must be told where.</p>') +
        (function () {
          var m2 = state.mail || {};
          var failRows = (m2.students || []).filter(function (x) { return String(x.result || "").toUpperCase() === "FAILED"; });
          var failReady = failRows.filter(function (x) { return x.state === "ready"; }).length;
          var failHeld = failRows.filter(function (x) { return x.state === "held"; }).length;
          return '<p class="hint"><strong>' + (m2.passed || 0) + "</strong> passer(s) and <strong>" +
            failReady + "</strong> failure(s) will receive an e-mail" +
            (failHeld ? ". <strong>" + failHeld + "</strong> failure(s) stay held back." : ".") + "</p>";
        })() +
        '<div class="bl-inline"><button class="btn-sm teal" data-act="mail-yes-bank"' + disabled() + ">Yes, send the e-mails</button>" +
        '<button class="btn-sm" data-act="mail-no"' + disabled() + ">No, choose again</button></div></div></div>";
    }
    if (state.mailStep === 3) {
      return '<div class="bl-kv"><span class="badge badge-info">sending ' + esc(state.mailProgram || "") + " &middot; " + esc(state.mailBatch || "") + "</span></div>";
    }
    return "";
  }

  /* ----- step 3: Blogger ----- */

  var actionBadge = function (action) {
    if (action === "create") return '<span class="badge badge-success">CREATE</span>';
    if (action === "update") return '<span class="badge badge-info">UPDATE</span>';
    if (action === "delete") return '<span class="badge badge-error">DELETE</span>';
    return '<span class="badge badge-warning">SKIP</span>';
  };

  function bloggerView(r) {
    if (!r) return "";
    var c = r.counts || {};
    var items = r.items || (r.results || []).concat(r.skipped || []);
    var s = r.summary;
    /* What the page shows, said in a word and shown as a face: "picture: the
       poster" was a sentence nobody could check, and a 2x2 where a poster
       belongs is exactly what must be noticed before a run, not after. */
    var picture = function (x) {
      var img = x.pictureUrl ? zoomFace(x.pictureUrl, x.fullName) : "";
      if (img) return '<div class="bl-pic">' + img + '<span class="bl-sub">' + (x.pictureFrom === "poster" ? "the poster" : x.pictureFrom === "2x2" ? "the 2x2" : "") + "</span></div>";
      if (x.pictureFrom === "poster") return '<div class="bl-sub">picture: the poster</div>';
      if (x.pictureFrom === "2x2") return '<div class="bl-sub">picture: the 2x2</div>';
      return "";
    };
    /* The picture each student ended with, shown in the answer of the run:
       "the picture was not updated" is seen here, not guessed from a note. */
    var ranPicture = function (x) {
      if (!x.pictureUrl) return "";
      return '<div class="bl-pic">' + zoomFace(x.pictureUrl, x.fullName) + '<span class="bl-sub">' +
        (x.pictureFrom === "poster" ? "the poster" : x.pictureFrom === "2x2" ? "the 2x2" : "") + "</span></div>";
    };
    var page = function (x) {
      if (x.action === "create" && !x.pageId) {
        return '<span class="bl-muted">a new page (' + (x.status === "Published" ? "published" : "draft") + ")</span>" +
          '<div class="bl-sub">Blogger assigns and verifies the URL.</div>' + picture(x);
      }
      return (x.url ? link(x.url, x.title || x.url) : '<span class="bl-muted">—</span>') + picture(x);
    };
    /* The posters that are missing are said before the table: a page made
       with a 2x2 where a poster belongs is a page that will be looked at
       again, and the staff should know it now. */
    var missingPosters = (r.missingPosters || []).length
      ? '<div class="concerns-notice error">' + (r.missingPosters || []).length +
        " passer(s) have no poster; page content will not be updated. A verified current page may still get its missing QR. " +
        esc((r.missingPosters || []).map(function (m) { return m.fullName; }).join(", ").slice(0, 400)) + "</div>"
      : "";
    return missingPosters + '<div class="bl-kv">' +
      '<span class="badge badge-success">' + (c.create || 0) + " to create</span>" +
      '<span class="badge badge-info">' + (c.update || 0) + " to update</span>" +
      countBadge(c.delete, "to delete", "badge-error") +
      countBadge(c.skip, "skipped", "badge-warning") + "</div>" +
      (s ? '<div class="bl-kv">' + countBadge(s.created, "created", "badge-success") + countBadge(s.updated, "updated", "badge-success") +
        countBadge(s.unchanged, "unchanged") + countBadge(s.published, 'published', 'badge-success') + countBadge(s.deleted, "deleted", "badge-error") + countBadge(s.errors, "error(s)", "badge-error") + countBadge(s.qr, 'QR generated', 'badge-success') + countBadge(s.qrErrors, 'QR needs review', 'badge-warning') + "</div>" : "") +
      /* The values are NOT repeated here: the card "What will change on the
         pages" above is the one place where every field is read beside what
         the page has now. Two lists of the same numbers, one under the other,
         only made the screen long. */
      (items.length ? '<div class="bl-wrap bl-preview-scroll" tabindex="0" aria-label="Scrollable Blogger preview and results"><table class="bl-table"><thead><tr><th>Student</th><th>Result</th><th>What</th><th>Page</th><th>QR</th><th>Notes</th><th>Picture</th></tr></thead><tbody>' +
        items.map(function (x) {
          return "<tr><td><div class=\"bl-main\">" + esc(x.fullName || "—") + '</div><div class="bl-sub">' + esc(x.email) + "</div></td>" +
            "<td>" + esc(x.result || "—") + "</td><td>" + (r.dryRun ? (x.qrOnly ? '<span class="badge badge-info">QR ONLY</span>' : actionBadge(x.action)) + (x.status ? ' <span class="bl-sub">' + esc(x.status) + "</span>" : "") : badge(x.status) + (x.qrOnly ? ' <span class="bl-sub">QR only</span>' : '')) + "</td>" +
            "<td>" + page(x) + "</td><td>" + (x.qrUrl ? link(x.qrUrl, "View QR") + (x.qrFileName ? '<div class="bl-sub">' + esc(x.qrFileName) + "</div>" : "") : '<span class="bl-muted">not made yet</span>') + "</td>" +
            "<td>" + chips(x.notes) + (x.qrError ? '<div class="bl-sub">QR needs review: ' + esc(x.qrError) + '</div>' : '') + (x.fields && x.fields.length ? '<div class="bl-sub">sets: ' + esc(x.fields.join(", ")) + "</div>" : "") + "</td>" +
            "<td>" + ranPicture(x) + "</td></tr>";
        }).join("") + "</tbody></table></div>" : "");
  }

  /* Who of this batch has no page yet. The staff asked for this to be a list
     they can read, not a count they have to trust: every name is on the
     screen, with the poster the page would take, and one button makes them.
     Nothing is made until the button is pressed and the question is answered,
     and a page that exists is never made twice. */
  function noPagesCard() {
    var d = state.noPages;
    var head = '<div class="card"><div class="card-header"><h3>Students with no Blogger page yet</h3>' +
      '<div class="card-actions">' +
      '<button class="btn-sm" data-act="blogger-no-pages"' + disabled() + ">" +
      (state.noPagesLoading ? "Reading…" : "Read the list") + "</button>" +
      "</div></div>";
    if (!d) {
      return head + '<div class="card-body"><p class="hint">Every passer of this batch who has no page on the blog — ' +
        "the pages that are already there are not in this list. Press <strong>Read the list</strong> to see who they are; " +
        "nothing is made by reading.</p></div></div>";
    }
    var rows = d.rows || [];
    var folders = d.qrFolder || [];
    var folderLine = folders.map(function (f) {
      return '<a class="bl-link" href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer">' +
        esc(f.name || f.program) + "</a>";
    }).join(", ");
    var badges = '<div class="bl-kv">' +
      '<span class="badge badge-info">' + (d.total || 0) + " passer(s) of this batch</span>" +
      '<span class="badge badge-warning">' + (d.noPage || 0) + " with no page yet</span>" +
      '<span class="badge badge-success">' + (d.havePage || 0) + " already have a page</span>" +
      (d.withoutPoster ? '<span class="badge badge-warning">' + d.withoutPoster + " without a poster yet</span>" : "") +
      "</div>";
    var body = rows.map(function (r) {
      var poster = r.poster === "ok"
        ? '<span class="badge badge-success">poster</span>'
        : (r.poster === "unreadable"
          ? '<span class="badge badge-warning">link cannot be opened</span>'
          : '<span class="badge badge-warning">2x2 picture</span>');
      return '<tr><td>' + face(r.pictureUrl, r.fullName) + "</td>" +
        '<td class="bl-who"><div class="bl-main">' + esc(r.fullName || ("row " + r.row)) + "</div>" +
        '<div class="bl-sub">' + esc(r.email) + " · row " + r.row + "</div></td>" +
        "<td>" + esc(r.program || "—") + '<div class="bl-sub">' + esc(r.batch ? "Batch " + r.batch : "") + "</div></td>" +
        "<td>" + poster + "</td>" +
        '<td class="bl-sub">' + esc(r.title || "") + "</td></tr>";
    }).join("");
    var last = state.makePagesRun;
    var made = last && last.summary
      ? '<div class="bl-made"><div class="bl-made-head">' + (last.summary.created || 0) + " page(s) made" +
        ((last.summary.published || 0) ? ", " + last.summary.published + " live" : "") +
        ((last.summary.qr || 0) ? ", " + last.summary.qr + " QR picture(s)" : "") +
        ((last.summary.errors || 0) ? ", " + last.summary.errors + " error(s)" : "") + "</div>" +
        '<div class="bl-notice-line">' + (last.done ? "Every passer of this batch has a page now." : (last.remaining || 0) + " still to make: press again.") + "</div>" +
        '<div class="bl-wrap" style="margin-top:8px;"><table class="bl-table"><thead><tr><th>Student</th><th>Page</th><th>QR picture</th><th>Notes</th></tr></thead><tbody>' +
        (last.results || []).map(function (x) {
          return '<tr><td><div class="bl-main">' + esc(x.fullName || ("row " + x.row)) + "</div></td>" +
            "<td>" + (x.url ? link(x.url, x.status === "CREATED" && x.published === false ? "draft page" : "the page") : '<span class="bl-muted">—</span>') + "</td>" +
            "<td>" + (x.qrUrl ? link(x.qrUrl, x.qrFileName || "the picture") : '<span class="bl-muted">—</span>') + "</td>" +
            '<td class="bl-sub">' + esc((x.notes || []).join("; ")) + (x.error ? '<div class="bl-sub">' + esc(x.error) + "</div>" : "") + "</td></tr>";
        }).join("") + "</tbody></table></div></div>"
      : "";
    return head + '<div class="card-body">' +
      badges +
      '<p class="hint">Create missing draft pages and QR codes in Phase 1 first, or preview Phase 3 to create missing pages and QR codes for eligible passers. An accessible poster is required to create a page; failed students are excluded. Nothing is made without confirmation.</p>' +
      (rows.length
        ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th></th><th>Student</th><th>Program / batch</th><th>Picture</th><th>Title of the page</th></tr></thead><tbody>' + body + "</tbody></table></div>"
        : '<p class="hint" style="color:#065f46;">Nobody: every passer of this batch has a page.</p>') +
      made + "</div></div>";
  }

  /* Every passer of the batch with every field the run would write, beside
     what the page says now. The table is quiet on purpose: one short line per
     field, and only the fields left to write until "Show all fields" is
     pressed. A page with two fields to write does not need nine lines. */
  function shortPicture(value) {
    if (!value) return "";
    var m = /\/d\/([A-Za-z0-9_-]+)/.exec(value);
    return m ? "the file " + m[1].slice(0, 8) + "…" : "a picture";
  }

  function fieldValue(f) {
    return f.key === "picture" ? shortPicture(f.value) : f.value;
  }

  function bloggerDetailsCard(embedded) {
    var d = state.bloggerDetails;
    var head = embedded
      ? '<section class="bl-review-section"><div class="bl-subhead"><h4>What will change on the pages</h4>'
      : '<div class="card"><div class="card-header"><h3>What will change on the pages</h3>';
    var bodyOpen = embedded ? "" : '<div class="card-body">';
    var bodyClose = embedded ? "</section>" : "</div></div>";
    head += '<div class="card-actions">' +
      (d ? '<button class="btn-sm" data-act="blogger-details-all"' + disabled() + ">" +
        (state.showAllFields ? "Show only what is left" : "Show all fields") + "</button>" : "") +
      '<button class="btn-sm teal" data-act="blogger-details"' + disabled() + ">" +
      (state.bloggerDetailsLoading ? "Reading…" : "Read the values") + "</button>" +
      "</div></div>";
    if (!d) {
      return head + bodyOpen + '<p class="hint">Every passer of the batch, with the fields the run would write — ' +
        "name, program, membership number, final grade, password, picture, SINCE, VALID UNTIL and DATE OF MEMBERSHIP — " +
        "and what the page says now beside each one. Nothing is written here.</p>" + bodyClose;
    }
    var rows = d.rows || [];
    var body = rows.map(function (r) {
      var shown = (r.fields || []).filter(function (f) { return state.showAllFields || f.changed; });
      var lines = shown.map(function (f) {
        var value = fieldValue(f);
        if (!value) {
          return '<div class="bl-fline bl-fline-off"><span class="bl-fname">' + esc(f.label) +
            '</span><span class="bl-fval">—</span></div>';
        }
        var note = "";
        if (f.changed) {
          if (f.now && f.now !== f.value) {
            note = '<span class="bl-fnow">now: ' + esc(f.key === "picture" ? shortPicture(f.now) : f.now) + "</span>";
          }
        } else {
          note = '<span class="bl-fsame">same</span>';
        }
        var open = f.key === "picture" && f.value
          ? ' <a class="bl-link" href="' + esc(f.value) + '" target="_blank" rel="noopener noreferrer">open</a>' : "";
        return '<div class="bl-fline' + (f.changed ? " bl-fline-todo" : " bl-fline-same") + '">' +
          '<span class="bl-fname">' + esc(f.label) + '</span>' +
          '<span class="bl-fval">' + esc(value) + open + "</span>" + note + "</div>";
      }).join("");
      var status = !r.pageId
        ? '<span class="badge badge-info">new page</span>'
        : (r.changeCount ? '<span class="badge badge-warning">' + r.changeCount + " left</span>"
          : '<span class="badge badge-success">up to date</span>');
      return '<tr><td class="bl-who"><div class="bl-main">' + esc(r.fullName || ("row " + r.row)) + "</div>" +
        '<div class="bl-sub">' + esc(r.email) + " · row " + r.row + "</div>" +
        '<div class="bl-sub">' + esc(r.program || "—") + (r.batch ? " · Batch " + esc(r.batch) : "") +
        (r.url ? ' · <a class="bl-link" href="' + esc(r.url) + '" target="_blank" rel="noopener noreferrer">the page</a>' : "") +
        "</div></td><td>" + status + "</td><td>" +
        (lines || '<div class="bl-fline bl-fline-same"><span class="bl-fname">—</span>' +
          '<span class="bl-fval">nothing to write</span></div>') +
        "</td></tr>";
    }).join("");
    return head + bodyOpen +
      '<div class="bl-kv">' +
      countBadge(d.total, "passer(s)", "badge-info") +
      countBadge(d.toUpdate, "with something to write", d.toUpdate ? "badge-warning" : "badge-success") +
      countBadge(d.ready, "already up to date", "badge-success") +
      "</div>" +
      '<p class="hint" style="margin:6px 0 10px;">Only the fields left to write are shown; ' +
      "<strong>Show all fields</strong> adds the ones already right. Nothing is written here.</p>" +
      (rows.length
        ? '<div class="bl-wrap"><table class="bl-table bl-what"><thead><tr><th>Student</th>' +
          "<th>State</th><th>Fields to write</th></tr></thead><tbody>" + body + "</tbody></table></div>"
        : '<p class="hint">No passer is in this program and batch yet. Save the results in Phase 2 first.</p>') +
      bodyClose;
  }

  function connectionView(r) {
    if (!r) return "";
    var who = function (x) {
      if (x.identity !== "service-account") return "the connected account";
      return x.fallback
        ? "the service account \u2014 the connected account has no permission for this; connect Google again to use management@actinst.com"
        : "the service account";
    };
    var row = function (label, x, okText) {
      return "<tr><th>" + esc(label) + '</th><td><span class="badge ' + (x.ok ? "badge-success" : "badge-error") + '">' +
        (x.ok ? esc(okText(x)) : "not working") + "</span></td><td>" + (x.ok ? "" : esc(x.error || "")) + "</td></tr>";
    };
    return '<div class="bl-panel-note"><table class="bl-table"><tbody>' +
      row("Workbook", r.sheets || {}, function (x) { return x.rows + " rows of SETTINGS, read as " + who(x); }) +
      row("QR folder", r.drive || {}, function (x) { return x.files + " file(s) in the folder, read as " + who(x); }) +
      row("Blog", r.blogger || {}, function (x) { return x.name + ", " + x.pages + " page(s)"; }) +
      row("E-mail", r.gmail || {}, function (x) {
        if (x.scope === "send-only") return "sending works (gmail.send); the mailbox itself cannot be read"; // four-scope token: expected
        return "sending as " + (x.email || "the connected account");
      }) +
      "</tbody></table></div>";
  }

  /* ----- step 3: the posters of a batch, found in Drive ----- */

  /* The posters are named after the student — first name, or last name, or
     last name then first name — so the folder is the list, not a file of
     links. The staff choose the batch, paste the folder, and look at what the
     scan found before anything is written. */
  function posterFinderCard() {
    var r = state.posterScan;
    return '<div class="card"><div class="card-header"><h3>Find the posters in Drive</h3>' +
      '<div class="card-actions">' +
      '<button class="btn-sm teal" data-act="posters-scan"' + disabled() + ">Scan the folder</button>" +
      (r && (r.matches || []).length ? '<button class="btn-sm" data-act="posters-save"' + disabled() + ">Save the poster links</button>" : "") +
      "</div></div>" +
      '<div class="card-body"><p class="hint">One folder per program: paste the <strong>link of the Drive folder</strong> of this one. ' +
      "Each file is matched to a passer <strong>by the name on the file</strong>; anyone the scan does not find lands in " +
      "<strong>No poster</strong> above.</p>" +
      helpMore("How a poster is found, and who is named when it is not", [
        "<code>CASTRO.png</code>, <code>MABELLE.png</code> and <code>CASTRO MABELLE.png</code> all find Mabelle Princess Castro.",
        "A poster uploaded again is the newer file of that name — even one batch folder down, and even when the newer export leaves a middle initial out.",
        "Passers without an accessible poster are skipped and listed under No poster."
      ]) +
      '<div class="bl-row">' +
      '<label class="bl-field"><span>Program</span>' +
      '<input class="bl-input" id="blPosterProgram" data-input="poster-program" value="' + esc(state.posterProgram) + '" placeholder="NCB"></label>' +
      '<label class="bl-field"><span>Batch</span>' +
      '<input class="bl-input" id="blPosterBatch" data-input="poster-batch" value="' + esc(state.posterBatch) + '" placeholder="153"></label>' +
      '<label class="bl-field bl-field-wide"><span>Drive folder' +
      (state.posterFolderMissing ? ' <b style="color:#b91c1c;">— needed</b>' : "") +
      "</span>" +
      '<input class="bl-input' + (state.posterFolderMissing ? " bl-input-bad" : "") + '" id="blPosterFolder" data-input="poster-folder" ' +
      'value="' + esc(state.posterFolder) + '" placeholder="https://drive.google.com/drive/folders/…"></label>' +
      "</div>" +
      scanView(r) + "</div></div>";
  }

  /* Phase 3, second pane: the standing list of the passers whose picture was
     not updated — the ones a scan did not find a file for, and the ones an
     Update Blogger put the 2x2 on instead of a poster. It is a tab of the
     workbook (NO POSTER), so it is still there tomorrow, and it is written by
     the work itself: nothing has to be typed here. */
  function posterBlanksView() {
    var list = state.posterBlanks;
    var head = '<div class="card"><div class="card-header"><h3>No poster</h3>' +
      '<div class="card-actions">' +
      '<button class="btn-sm teal" data-act="posters-blanks"' + disabled() + '>' +
      (state.posterBlanksLoading ? "Reading…" : "Read the list") + "</button>" +
      (list ? '<button class="btn-sm" data-act="posters-blanks-clear"' + disabled() + '>Clear list</button>' : "") +
      "</div></div><div class=\"card-body\">";
    if (!list) {
      return head + '<p class="hint">Every passer whose picture was not updated: the ones a <strong>Scan the folder</strong> did not find ' +
        "a file for, and the ones <strong>Update Blogger</strong> had to give the 2x2 picture. The list is kept in the " +
        "<code>NO POSTER</code> tab of the workbook, so it does not go away when the screen is closed.</p>" +
        '<p class="hint">Press <strong>Read the list</strong> to see who is still waiting.</p></div></div>';
    }
    var waiting = list.waiting || [];
    var rows = list.rows || [];
    var found = rows.filter(function (r) { return !r.waiting; });
    var summary = '<div class="bl-kv">' +
      '<span class="badge badge-warning">' + (list.waitingCount || 0) + " still without a picture</span>" +
      '<span class="badge badge-success">' + (list.foundCount || 0) + " found</span>" +
      '<span class="badge badge-info">' + (list.programs || 0) + " program(s)</span>" +
      '<span class="bl-muted">in the <code>' + esc(list.tab || "NO POSTER") + "</code> tab</span></div>";
    var table = function (list_, withFound) {
      return '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>Program / batch</th>' +
        "<th>What is written</th><th>Name the file</th>" + (withFound ? "<th>Found</th>" : "<th>Poster</th>") + "</tr></thead><tbody>" +
        list_.map(function (r) {
          return "<tr><td><div class=\"bl-main\">" + esc(r.fullName) + '</div><div class="bl-sub">' + esc(r.email) + "</div></td>" +
            "<td>" + esc(r.program || "—") + '<div class="bl-sub">' + esc(r.batch ? "Batch " + r.batch : "") + "</div></td>" +
            "<td>" + esc(r.whatIsWritten || "—") +
            (r.note ? '<div class="bl-sub">' + esc(r.note) + "</div>" : "") + "</td>" +
            '<td><div class="bl-inline">' + (r.lookedFor || []).map(function (k) { return "<code>" + esc(k) + "</code>"; }).join(" · ") + "</div></td>" +
            (withFound ? "<td>" + esc(r.foundOn || "") + "</td>" : blankLinkCell(r)) + "</tr>";
        }).join("") + "</tbody></table></div>";
    };
    var scopes = (list.scopes || []).map(function (sc) {
      return "<tr><td><div class=\"bl-main\">" + esc(sc.program || "—") + '</div><div class="bl-sub">' +
        esc(sc.batch ? "Batch " + sc.batch : "") + "</div></td><td>" + sc.waiting + "</td><td>" + sc.found + "</td></tr>";
    }).join("");
    return head + '<p class="hint">Every passer whose picture was not updated: the ones a <strong>Scan the folder</strong> did not find a file for, ' +
      "and the ones <strong>Update Blogger</strong> skipped because no poster was accessible. It is the <code>" + esc(list.tab || "NO POSTER") +
      "</code> tab of the workbook, written by the work itself. When a poster turns up in Drive, paste its link on its line and press " +
      "<strong>Save</strong> — then run <strong>Update Blogger</strong> (Preview first), because saving a link does not change a page. " +
      "When the page already shows the poster and there is no link to paste, press <strong>Done</strong> on that line: the wait closes " +
      "with the day and the name of who closed it, and the page is left as it is.</p>" +
      summary +
      (waiting.length
        ? '<div class="bl-subhead"><h4>Still waiting (' + waiting.length + ")</h4></div>" + table(waiting, false)
        : '<p class="hint" style="color:#065f46;">Nobody is waiting: every passer has a poster on their page.</p>') +
      (scopes
        ? '<div class="bl-subhead"><h4>By program and batch</h4></div>' +
          '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Program / batch</th><th>Waiting</th><th>Found</th></tr></thead><tbody>' +
          scopes + "</tbody></table></div>"
        : "") +
      (found.length
        ? '<details class="bl-help"><summary>Already found (' + found.length + ")</summary><div class=\"bl-help-body\">" +
          table(found, true) + "</div></details>"
        : "") +
      "</div></div>";
  }

  function scanView(r) {
    if (!r) return "";
    var out = '<div class="bl-kv" style="margin-top:10px;">' +
      '<span class="badge badge-success">' + (r.matches || []).length + " found</span>" +
      countBadge((r.missing || []).length, "without a poster", "badge-warning") +
      countBadge((r.ambiguous || []).length, "doubtful", "badge-warning") +
      countBadge((r.replaced || []).length, "replaced by a newer upload", "badge-info") +
      '<span class="badge badge-info">' + (r.files || 0) + " file(s) in the folder</span></div>";
    if (r.folderId) out += '<div class="bl-sub">folder <code>' + esc(r.folderId) + "</code></div>";
    /* The warning the owner asked for: said first, and it does not stop the run. */
    if ((r.missing || []).length) {
      out += '<div class="concerns-notice error" style="margin-top:10px;">' + (r.missing || []).length +
        " passer(s) of this batch have no poster in the folder. Their update will be skipped. Upload the poster and scan again, or save the others and come back.</div>" +
        '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>Program</th><th>Why</th></tr></thead><tbody>' +
        r.missing.map(function (m) {
          /* What the scan looked for, so a poster named after another part of
             the name is a thing the staff can see, not guess at. */
          var looked = (m.lookedFor || []).length
            ? '<div class="bl-sub">looked for: ' + (m.lookedFor || []).map(function (k) { return "<code>" + esc(k) + "</code>"; }).join(" · ") + "</div>"
            : "";
          return '<tr><td><div class="bl-main">' + esc(m.fullName) + '</div><div class="bl-sub">row ' + m.row + "</div>" + looked + "</td><td>" + esc(m.program || "—") + "</td><td>" + esc(m.reason) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    if ((r.ambiguous || []).length) {
      /* Two files fit one student: the faces are shown side by side, and the
         right one is typed into the list. A guess would put a stranger's face
         on a page. */
      out += '<p class="hint" style="margin-top:10px;">These files fit more than one student: look at the faces and choose the right one in the tab. Nothing is written on a guess.</p>' +
        '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>The files that fit</th></tr></thead><tbody>' +
        r.ambiguous.map(function (m) {
          return "<tr><td>" + esc(m.fullName) + '</td><td><div class="bl-inline">' +
            m.files.map(function (f) {
              return '<span class="bl-facewrap">' + zoomFace(f.thumb || f.posterUrl, f.fullName + " — " + f.fileName) + '<span class="bl-sub">' + esc(f.fileName) + "</span></span>";
            }).join("") + "</div></td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    if ((r.replaced || []).length) {
      out += '<p class="hint" style="margin-top:10px;">Uploaded again: the newer file of that name is the poster that will be used — even when the newer export spells one middle initial less, and even when it sits in another batch folder.</p>' +
        '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Not used</th><th>Used instead</th><th>When</th></tr></thead><tbody>' +
        r.replaced.map(function (f) {
          return "<tr><td>" + esc(f.fileName) + "</td><td>" + esc(f.replacedBy.fileName) + "</td><td>" + esc(shortTime(f.replacedBy.modifiedTime)) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    if ((r.refused || []).length) {
      out += '<p class="hint" style="margin-top:10px;">Refused by the staff. Nothing uses these files; the student waits for a new upload.</p>' +
        '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>The file that was refused</th></tr></thead><tbody>' +
        r.refused.map(function (m) {
          return "<tr><td>" + esc(m.fullName) + "</td><td>" + esc(m.fileName) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    if ((r.waiting || []).length) {
      out += '<p class="hint" style="margin-top:10px;">Waiting for a new poster: the picture on their page is the 2x2 until one is uploaded.</p>' +
        '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>Why</th></tr></thead><tbody>' +
        r.waiting.map(function (m) {
          return "<tr><td>" + esc(m.fullName || ("row " + m.row)) + "</td><td>" + esc(m.note) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    if ((r.matches || []).length) {
      /* The face on the screen is the decision: the file is named after the
         student and the picture is right beside the name, so nobody has to
         open Drive in another tab, and nobody has to confirm one at a time
         what they can see at once. Saving is one press for the whole list. */
      out += '<p class="hint" style="margin-top:10px;">Check each face against the name: the picture the poster shows is on the screen, ' +
        "so there is nothing to open and nothing to decide one by one. <strong>Save the poster links</strong> writes the ones below; " +
        "a student whose face is wrong is left for a new upload by unticking them.</p>" +
        '<div class="bl-wrap"><table class="bl-table"><thead><tr><th></th><th>Student</th><th>File</th><th>Uploaded</th><th>In the list</th></tr></thead><tbody>' +
        r.matches.map(function (m) {
          var yes = m.approved ? ' <span class="badge badge-success">approved</span>' : "";
          return "<tr><td>" + zoomFace(m.thumb || m.posterUrl, m.fullName) + "</td>" +
            '<td><div class="bl-main">' + esc(m.fullName) + '</div><div class="bl-sub">' + esc(m.program || "") + " \u00b7 row " + m.row + "</div></td>" +
            "<td>" + esc(m.fileName) + "</td>" +
            "<td>" + esc(shortTime(m.modifiedTime)) + "</td>" +
            '<td><div class="bl-inline">' +
            (m.already ? '<span class="badge badge-success">already saved</span>' : '<label class="bl-check"><input type="checkbox" data-change="poster-keep" data-row="' + m.row + '" data-file="' + esc(m.fileId) + '"' +
              (state.posterSkip[m.row] ? "" : " checked") + "> use this</label>") + yes +
            "</div></td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    return out;
  }

  function shortTime(value) {
    if (!value) return "";
    var d = new Date(value);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString() + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  /* Phase 1 makes the draft pages and QR after the poster list is saved. This
     phase is for checking what remains and updating those pages after results. */
  function alwaysRow() {
    return '<div class="bl-btnrow">' +
      '<span class="bl-btnrow-label">Before updating</span>' +
      '<button class="btn-sm quiet" data-act="connection-check"' + disabled() + ">Check the Google connection</button>" +
      "</div>" +
      helpMore("What Update Blogger does", [
        "Preview reads each page and shows the grade, number, password, picture and dates beside what the page says now. Nothing is written.",
        "Update Blogger includes every eligible saved passer: it updates existing pages, creates missing pages and QR codes, and generates a missing QR on a verified current page without rewriting it. An already-current page with a saved QR is left alone.",
        "The saved result and applicable privacy checks govern updates; failed students are never updated or generated. Facebook NO alone does not block Blogger. Publishing is a separate choice.",
        "A picture that is on the page but closed to strangers is not a page update: the card below opens it."
      ]);
  }

  /* What only a Preview can make honest: the two ticks that change what the
     run writes, and the press that publishes drafts. Shown once a preview has
     been read, so nothing on the screen looks like an update that is already
     waiting to happen. Ticking either one asks for the preview again. */
  function afterPreviewRow() {
    return '<div class="bl-btnrow">' +
      '<span class="bl-btnrow-label">Publishing</span>' +
      '<span class="hint">Choose whether to publish in the preview, then use Update Blogger.</span>' +
      "</div>" +
      (state.bloggerPreviewStale
        ? '<p class="hint bl-stale">A tick changed what the run writes, so the preview above no longer matches it: press <strong>Preview again</strong>.</p>'
        : "") +
      '<div class="bl-inline">' +

      '<label class="bl-check"><input type="checkbox" data-change="blogger-publish"' + (state.bloggerPublish ? " checked" : "") + "> publish the new pages right away</label>" +
      "</div>";
  }

  /* What every page of a program still misses — the photo, the password, the
     grade, the number, the name, the dates — read from the page itself, one
     student at a time, across all the batches of that program. Nothing is
     written here: the repair is the Preview-then-Update Blogger the staff
     already use, and this says which batch to run. */
  function missingCard() {
    var r = state.missing;
    /* One card answers the whole question the screen is about: is the page
       right, and can a stranger load its picture? Two separate reads of the
       same pages with two sets of buttons was one question asked twice. */
    var head = '<div class="card"><div class="card-header"><h3>What every page still misses</h3>' +
      '<div class="card-actions">' +
      '<button class="btn-sm teal" data-act="missing-check"' + disabled() + '>Check this batch</button>' +
      '<button class="btn-sm" data-act="missing-all-batches"' + disabled() + '>Check all batches of ' +
        esc(state.viewProgram || "the program") + '</button>' +
      (r && r.closed
        ? '<button class="btn-sm" data-act="missing-open"' + disabled() + '>Open ' + r.closed + ' picture(s) to anyone with the link</button>'
        : "") +
      /* The record and the page can disagree. The workbook's own "UPDATED" is
         what hides a page from the next run, so this is the press that makes
         the work visible again — offered only when a page was read and found
         wrong while the workbook says done. */
      (r && r.recordedWrong
        ? '<button class="btn-sm" data-act="missing-clear-marks"' + disabled() + '>Clear ' + r.recordedWrong + ' wrong UPDATED mark(s)</button>'
        : "") +
      '</div></div><div class="card-body">' +
      '<p class="hint">One read of the pages, two answers. <strong>What the page says</strong>: ' +
      '<code>PHOTO</code>, <code>PASSWORD</code>, <code>FINAL GRADE</code>, <code>MEMBERSHIP NUMBER</code>, ' +
      '<code>NAME</code>, <code>SINCE</code>, <code>VALID UNTIL</code>, compared with the workbook. ' +
      '<strong>Who may open its picture</strong>: a poster that is on the page but closed to strangers is the broken square. ' +
      'Nothing is written here and no page is touched: a page that is missing something is repaired by ' +
      '<strong>Update Blogger</strong> (Preview first) for its batch, and a picture that is only closed is opened by the press above. ' +
      'A row that says <code>UPDATED</code> in the workbook while its page still misses something is a page the next run skips: ' +
      '<strong>Clear the wrong UPDATED marks</strong> sets those rows back to <code>NOT RUN</code> so the next Preview names them. ' +
      'Only that cell changes; no page is rewritten.</p>';
    if (!r) return head + "</div></div>";
    var rows = r.rows || [];
    var marked = rows.filter(function (x) { return x.recordedWrong; });
    var bad = rows.filter(function (x) { return x.status === "NOT UPDATED" && !x.recordedWrong; });
    var noPage = rows.filter(function (x) { return x.status === "NO PAGE"; });
    var bad_ = rows.filter(function (x) { return x.status === "UNREADABLE"; });
    var closed = rows.filter(function (x) { return x.pictureClosed; });
    var byField = r.byField || {};
    var chips = Object.keys(byField).filter(function (k) { return byField[k].count; })
      .map(function (k) { return '<span class="badge badge-warning">' + esc(byField[k].label) + ": " + byField[k].count + " page(s)</span>"; })
      .join("");
    var line = function (x) {
      var miss = (x.fields || []).filter(function (f) { return !f.ok; }).map(function (f) {
        return '<div class="bl-fline bl-fline-todo"><span class="bl-fname">' + esc(f.label) + '</span>' +
          '<span class="bl-fval">' + esc(f.key === "picture" ? shortPicture(f.wanted) : (f.wanted || "—")) + '</span>' +
          (f.now ? '<span class="bl-fnow">now: ' + esc(f.key === "picture" ? shortPicture(f.now) : f.now) + "</span>" : "") +
          "</div>";
      }).join("");
      var note = x.note || x.pictureProblem || "";
      /* What to press, on the line itself: a field the run writes is work for
         the Preview-then-Update Blogger of its batch, and a field it cannot
         write is a page to look at — never a button to press again. */
      var writable = (x.fields || []).some(function (f) { return !f.ok && f.wanted; });
      var press = miss
        ? (writable
          ? '<div class="bl-sub">Preview, then Update Blogger for this batch: the run writes it.</div>'
          : '<div class="bl-sub"><strong>nothing left to write</strong> — the run cannot put this value on the page; look at the page.</div>')
        : "";
      return '<tr><td class="bl-who"><div class="bl-main">' + esc(x.fullName || ("row " + x.row)) + "</div>" +
        '<div class="bl-sub">' + esc(x.email || "") + " · row " + x.row + "</div>" +
        '<div class="bl-sub">' + esc(x.program || "—") + (x.batch ? " · Batch " + esc(x.batch) : "") +
        (x.url ? ' · <a class="bl-link" href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">the page</a>' : "") +
        /* The sheet's claim, beside the page's answer. */
        (x.recorded ? ' · workbook says <code>' + esc(x.recorded) + "</code>" +
          (x.recordedAt ? " since " + esc(x.recordedAt) : "") : "") +
        "</div></td><td>" + (miss || '<span class="bl-muted">—</span>') +
        (note ? '<div class="bl-sub">' + esc(note) + "</div>" : "") + press + "</td></tr>";
    };
    var table = function (list) {
      return '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>What the page is missing</th></tr></thead><tbody>' +
        list.map(line).join("") + "</tbody></table></div>";
    };
    return head +
      '<div class="bl-kv">' +
      '<span class="badge badge-info">' + (r.checked || 0) + " page(s) read" + (r.total > r.checked ? " of " + r.total : "") + "</span>" +
      '<span class="badge badge-success">' + (r.updated || 0) + " up to date</span>" +
      '<span class="badge ' + (r.notUpdated ? "badge-warning" : "badge-success") + '">' + (r.notUpdated || 0) + " missing something</span>" +
      (r.closed ? '<span class="badge badge-error">' + r.closed + " picture(s) a reader cannot open</span>" : "") +
      (r.noPage ? '<span class="badge badge-info">' + r.noPage + " without a page</span>" : "") +
      (r.unreadable ? '<span class="badge badge-error">' + r.unreadable + " could not be read</span>" : "") +
      "</div>" +
      (chips ? '<div class="bl-kv">' + chips + "</div>" : "") +
      '<p class="hint">' + esc(r.note || "") + "</p>" +
      ((r.byBatch || []).filter(function (g) { return g.notUpdated; }).length
        ? '<div class="bl-subhead"><h4>Which batch to run</h4></div>' +
          '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Program / batch</th>' +
          "<th>Missing something</th><th>What is missing</th><th>Can Update Blogger write it?</th></tr></thead><tbody>" +
          r.byBatch.filter(function (g) { return g.notUpdated; }).map(function (g) {
            var waiting = (g.missingLabels || []).length;
            return "<tr><td><div class=\"bl-main\">" + esc(g.program || "—") + '</div><div class="bl-sub">Batch ' + esc(g.batch || "—") + "</div></td>" +
              "<td>" + g.notUpdated + " of " + g.pages + "</td><td>" + esc((g.missingLabels || []).join(", ") || "—") +
              (g.closed ? '<div class="bl-sub">' + g.closed + " picture(s) closed to readers</div>" : "") + "</td>" +
              "<td>" + (waiting
                ? '<span class="badge badge-success">yes, press it</span>'
                : '<span class="badge badge-warning">nothing left to write</span>' +
                  '<div class="bl-sub">the page shows what the run can write; the next press repeats the same answer</div>') +
              "</td></tr>";
          }).join("") + "</tbody></table></div>" +
          '<p class="hint">Run <strong>Update Blogger</strong> (Preview first) with the program and batch above in the fields on the screen; the pages of a batch are written together. ' +
          "A row that says <strong>nothing left to write</strong> is not a page the run can improve: pressing it again answers the same. " +
          "It is a value the workbook asks for but the run cannot put there — an empty picture, a name the page no longer matches — and the field is named beside the count.</p>"
        : "") +
      (marked.length
        ? '<div class="bl-subhead"><h4>Marked UPDATED in the workbook, but the page is not (' + marked.length + ")</h4></div>" +
          '<p class="hint">A pending run skips these rows, and the previews hide them: that is why "may hindi naupdate" and nothing happens. ' +
          'Clear their marks above, then Preview and Update Blogger for the batch.</p>' +
          table(marked)
        : "") +
      (bad.length
        ? '<div class="bl-subhead"><h4>Not updated (' + bad.length + ")</h4></div>" +
          '<p class="hint">Every line names the field the page is missing. A page whose line says ' +
          "<strong>nothing left to write</strong> shows what the run can write, so pressing Update Blogger again repeats the same answer: " +
          "the value the workbook asks for is one the run cannot put there, and the page has to be looked at.</p>" +
          table(bad)
        : "") +
      (closed.length
        ? '<div class="bl-subhead"><h4>A reader gets a broken picture (' + closed.length + ")</h4></div>" +
          '<p class="hint">The right poster is on these pages; only the file is closed. The press at the top of this card opens them to anyone with the link, and the page is not rewritten.</p>' +
          '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>Page</th></tr></thead><tbody>' +
          closed.map(function (x) {
            return "<tr><td><div class=\"bl-main\">" + esc(x.fullName || ("row " + x.row)) + '</div><div class="bl-sub">' + esc(x.email || "") + "</div></td>" +
              "<td>" + (x.url ? link(x.url, "the page") : '<span class="bl-muted">—</span>') + "</td></tr>";
          }).join("") + "</tbody></table></div>"
        : "") +
      (bad_.length ? '<details class="bl-help"><summary>Could not be read (' + bad_.length + ")</summary>" + table(bad_) + "</details>" : "") +
      (noPage.length ? '<details class="bl-help"><summary>No page yet (' + noPage.length + ")</summary>" + table(noPage) + "</details>" : "") +
      "</div></div>";
  }

  function bloggerCard() {
    /* Two buttons where the work happens, and the three that are pressed once
       a batch — a strip of five equal buttons made nobody read any of them. */
    return '<div class="card"><div class="card-header"><h3>Update Blogger</h3>' +
      '<div class="card-actions">' +
      '<button class="btn-sm' + (state.bloggerPreviewStale ? " teal" : "") + '" data-act="blogger-preview"' + disabled() + ">" +
      (state.blogger && state.bloggerPreviewStale ? "Preview again" : "Preview") + "</button>" +
      /* A run that has not been read first is a run nobody can name the size
         of. Update Blogger waits for the Preview, and says why in its title. */
      '<button class="btn-sm' + (state.bloggerPreviewStale ? "" : " teal") + '" data-act="blogger-run"' +
      (state.busy || state.bloggerPreviewStale ? " disabled" : "") +
      (state.bloggerPreviewStale
        ? ' title="Press Preview first: it reads the pages and says what would change, and writes nothing."'
        : ' title="Write the grade, the number, the password, the picture and the dates of the pages the preview named."') +
      ">Update Blogger</button>" +
      "</div></div>" +
      '<div class="card-body"><p class="hint"><strong>Preview</strong> first: it reads the pages, says what would change and how many, and changes nothing. ' +
      "<strong>Update Blogger</strong> updates complete passers in the chosen program and batch, creates missing pages and QR codes when eligible, and leaves failed students alone. Missing posters are recorded under No poster; mismatched page titles stay held. " +
      (state.bloggerPreviewStale ? "<strong>Update Blogger is waiting for a Preview.</strong>" : "The Preview above is the list this run writes.") + "</p>" +
      /* The screen opens on what the preview says, not on a row of controls
         that belong to the run: a tick above a disabled button is a question
         that looks answerable before the list it belongs to has been read. */
      alwaysRow() +
      /* Ticks are shown only once a preview has named what they change; after
         that they stay, even when they are stale, so nothing jumps under the
         hand that ticked it. */
      (state.blogger ? afterPreviewRow() : "") +
      connectionView(state.connection) + bloggerView(state.blogger) + "</div></div>";
  }

  function phaseOneIntake() {
    var f = state.intakeFile;
    return '<div class="card"><div class="card-header"><h3>Upload the list of students</h3></div><div class="card-body">' +
      '<label class="bl-field bl-field-wide"><span>File of the students (CSV or Excel)</span>' +
      '<input type="file" id="blIntakeFile" data-change="intake-file" accept="' + FILE_ACCEPT + '"></label>' +
      (f ? fileBadge(f) : '<span class="bl-muted">no file chosen</span>') +
      '<div class="bl-row" style="margin-top:10px;">' +
      '<label class="bl-field"><span>Program <i>(if the list has none)</i></span>' +
      '<input class="bl-input" id="blIntakeProgram" data-input="intake-program" value="' + esc(state.intakeProgram) + '" placeholder="NCB"></label>' +
      '<label class="bl-field"><span>Batch <i>(if the list has none)</i></span>' +
      '<input class="bl-input" id="blIntakeBatch" data-input="intake-batch" value="' + esc(state.intakeBatch) + '" placeholder="10"></label>' +
      '<button class="btn-sm teal" data-act="intake-check"' + disabled() + '>' +
      (state.intakeLoading ? "Reading the list…" : "Upload and read the list") + "</button>" +
      '<button class="btn-sm" data-act="intake-clear"' + disabled() + '>Clear</button>' +
      "</div>" +
      '<p class="bl-muted" style="margin:8px 0 0;">Program and batch are used only when the file has no such columns. ' +
      "Reading the list writes nothing: it shows every row first, and <strong>Save for Poster</strong> is the press that writes them to " +
      "<code>FOR POSTER (THIS WEEK)</code>.</p>" +
      helpMore("The columns the list needs", [
        "One student per row: <code>SOURCE EMAIL, FIRST NAME, MIDDLE NAME, LAST NAME, FULL NAME, ELIGIBILITY, COURSE, SCHOOL, School Address, 2X2, CONSENT, REMARKS, PROGRAM, BATCH</code>.",
        "Only the e-mail is required: every student is looked up in the registration sheet by e-mail, and what the list leaves blank is taken from there.",
        "Put the Google Drive link of the student's 2x2 picture in <code>2X2</code>. It stays in the generated list as a Drive link; when blank, the registration-form 2x2 is used.",
        "CONSENT=NO refers to Facebook sharing, not Blogger. Missing consent or a separate do-not-post instruction still requires review."
      ]) + "</div></div>" +
      (state.intake ? intakeResult(state.intake) : "");
  }

  function phaseOneTabs() {
    /* Named after the work, not after a "new batch" that the phase already
       knows: this tab is where the list is uploaded. */
    var keys = [["intake", "Upload list"], ["list", "For Poster"], ["pages", "Blogger Pages"], ["titles", "QR"]];
    var saved = state.intakeList && Number(state.intakeList.total);
    return '<div class="bl-subtabs bl-phase1-tabs" role="tablist" aria-label="Phase 1 work">' + keys.map(function (item) {
      var badge = item[0] === "list" && saved ? '<span class="badge badge-info">' + saved + "</span>" : "";
      return '<button class="bl-subtab' + (state.phaseOnePane === item[0] ? " active" : "") + '" data-act="phase1-pane" data-pane="' + item[0] +
        '" role="tab" aria-selected="' + (state.phaseOnePane === item[0] ? "true" : "false") + '"><span>' + esc(item[1]) + "</span>" + badge + "</button>";
    }).join("") + "</div>";
  }

  function phaseOne() {
    var content = state.phaseOnePane === "list"
      ? intakeListCard()
      : state.phaseOnePane === "pages"
        ? intakeNextCard() + batchPagesCard(intakeBatchScope(true))
        : state.phaseOnePane === "titles"
          ? genCard(intakeBatchScope())
          : phaseOneIntake();
    return phaseOneTabs() + content;
  }

  /* Poster links belong with poster work in Phase 3, not among the list and
     page setup in Phase 1. */
  function posterCardHolder() {
    var r = state.posters;
    var summary = r ? (r.saved || 0) + " link(s) saved" : "a file of e-mail and poster link";
    return slide("p3-poster-links", "Poster links from a file", summary, posterCard(), "", false);
  }

  function invalidatePageList(scopeChanged, preserve, sourceChanged) {
    state.pageListRequest++;
    state.pageListInspection = null; state.pageListChecking = false;
    if (!preserve) state.pageListPreview = null;
    state.pageListStale = !!(preserve && state.pageListPreview);
    if (preserve || scopeChanged || sourceChanged) state.pageListCorrectionNotice = '';
    if (scopeChanged || sourceChanged) state.pageListOverrides = {};
    if (scopeChanged) { state.pageListHistory = null; state.pageListShowOtherPrograms = false; }
    if (!preserve) state.pageListRun = null;
  }

  function syncExistingToPageList() {
    var oldLink = state.pageListLink, oldResults = state.pageListResultsLink, oldProgram = state.pageListProgram, oldBatch = state.pageListBatch;
    var savedLink = state.existingSaved && state.existingSaved.source && state.existingSaved.source.link || '';
    if (!state.pageListLinkManual) state.pageListLink = state.existingLink.trim();
    if (!state.pageListResultsLinkManual) state.pageListResultsLink = state.existingLink.trim() || savedLink;
    if (!state.pageListProgramManual) state.pageListProgram = state.existingProgram;
    if (!state.pageListBatchManual) state.pageListBatch = state.existingBatch;
    if (oldLink !== state.pageListLink || oldProgram !== state.pageListProgram || oldBatch !== state.pageListBatch) invalidatePageList(oldProgram !== state.pageListProgram || oldBatch !== state.pageListBatch, false, oldLink !== state.pageListLink);
    else if (oldResults !== state.pageListResultsLink) invalidatePageList(false, true);
  }

  function pageListRowKey(row) {
    return String(row && (row.rowKey || row.email || (row.line ? 'line-' + row.line : '')) || '');
  }
  function pageListAllRows(preview) { return (preview && preview.rows || []).concat(preview && preview.generation || []); }
  function pageListSelected(rows) {
    return (rows || []).filter(function (r) { return !r.program || !state.pageListProgram || pageListProgram(r.program) === pageListProgram(state.pageListProgram); });
  }
  function pageListOutcome(row) {
    var run = state.pageListRun, key = pageListRowKey(row);
    return run && run.items && key ? run.items[key] : null;
  }
  function pageListFailed(row) { return /FAILED/i.test(String(row.result || row.student && row.student.result || '')) || !!(row.student && /FAILED/i.test(String(row.student.result || ''))); }
  function pageListReady(rows) {
    return pageListSelected(rows).filter(function (r) {
      var outcome = pageListOutcome(r);
      return !pageListFailed(r) && r.state === 'ready' && r.fingerprint && (!outcome || outcome.status !== 'updated' && outcome.status !== 'current' && outcome.status !== 'failed' && outcome.status !== 'partial');
    });
  }
  function pageListNotUpdated(rows) {
    return pageListSelected(rows).filter(function (r) {
      var outcome = pageListOutcome(r);
      if (r.generationCandidate && !outcome && (r.state === 'needs_generation' || (rows || []).some(function (g) { return g.generation && g.email === r.email && pageListProgram(g.program) === pageListProgram(r.program); }))) return false;
      return (outcome && (outcome.status === 'failed' || outcome.status === 'partial')) || (r.state !== 'ready' && r.state !== 'already_current' && (!outcome || outcome.status !== 'updated' && outcome.status !== 'current'));
    });
  }
  function pageListCurrent(rows) {
    return pageListSelected(rows).filter(function (r) { var o = pageListOutcome(r); return r.state === 'already_current' || o && (o.status === 'updated' || o.status === 'current'); });
  }
  function pageListFreshRun(rows) {
    var run = state.pageListRun;
    if (!run || !run.items) return;
    (rows || []).forEach(function (r) {
      var key = pageListRowKey(r), old = run.items[key];
      if (old && (old.status === 'failed' && r.state === 'ready' || (old.status === 'updated' || old.status === 'current') && r.state === 'ready' && old.fingerprint !== r.fingerprint)) delete run.items[key];
    });
  }
  function pageListRunItem(row, status, reason) {
    return {rowKey:pageListRowKey(row), email:row.email || '', fullName:row.fullName || '', pageId:row.pageId || '', url:row.url || '', fingerprint:row.fingerprint || '', generation:!!row.generation, action:row.action || '', status:status, reason:reason || ''};
  }
  function pageListRunStart(rows) {
    var previous = state.pageListRun, items = previous && pageListScopeMatches(previous.scope) && previous.items || {};
    rows.forEach(function (r) { var key = pageListRowKey(r); if (key && !items[key]) items[key] = pageListRunItem(r, 'pending', ''); });
    state.pageListRun = {scope:{program:state.pageListProgram,batch:state.pageListBatch}, total:Object.keys(items).length,
      processed:Object.keys(items).filter(function (k) { return items[k].status !== 'pending'; }).length, running:true, items:items};
  }
  function pageListRecord(row, status, reason) {
    if (!state.pageListRun) pageListRunStart([row]);
    var item = pageListRunItem(row, status, reason), key = pageListRowKey(row);
    if (key) state.pageListRun.items[key] = item;
    state.pageListRun.total = Object.keys(state.pageListRun.items).length;
    if (status !== 'pending') state.pageListRun.processed = Object.keys(state.pageListRun.items).filter(function (k) { return state.pageListRun.items[k].status !== 'pending'; }).length;
    return item;
  }
  function pageListDomKey(key) { return String(key || '').replace(/[^A-Za-z0-9_-]/g, '-'); }

  function paintPageListFocus(el) {
    var focused = global.document && global.document.activeElement;
    var id = focused && focused.id || el && el.id;
    var position = null;
    if (id && focused && focused.id === id) {
      try { position = [focused.selectionStart, focused.selectionEnd, focused.selectionDirection]; } catch (_) {}
    }
    paint();
    if (id && root && root.querySelector) {
      var next = root.querySelector('#' + id);
      if (next && typeof next.focus === 'function') {
        next.focus();
        if (position && position[0] !== null && typeof next.setSelectionRange === 'function') {
          try { next.setSelectionRange(position[0], position[1], position[2]); } catch (_) {}
        }
      }
    }
  }

  function prunePageListCorrections(rows) {
    if (!Array.isArray(rows) || !rows.length) return;
    var active = {};
    rows.forEach(function (r) { var key = pageListRowKey(r); if (key) active[key] = true; });
    var ignored = 0;
    [state.pageListOverrides].forEach(function (bucket) {
      Object.keys(bucket).forEach(function (key) { if (!active[key]) { delete bucket[key]; ignored++; } });
    });
    state.pageListCorrectionNotice = ignored ? 'Some entered corrections no longer match the current linked rows and were not applied. Re-enter them in the correct row, then check again.' : '';
  }

  function pageListDraft(el, field) {
    var key = String(el.getAttribute('data-row-key') || el.getAttribute('data-email') || '');
    if (!key) return;
    var bucket = state.pageListOverrides;
    var value = String(el.value || '');
    if (value === String(bucket[key] || '')) return;
    if (value.trim()) bucket[key] = value; else delete bucket[key];
    invalidatePageList(false, true);
    paintPageListFocus(el);
  }

  function existingLinkLooksValid(value) {
    var link = String(value || '').trim();
    return /^[A-Za-z0-9_-]{10,}$/.test(link) || /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]{10,}/i.test(link) || /^https:\/\/drive\.google\.com\/(?:file\/d\/[A-Za-z0-9_-]{10,}|open\?[^#]*[?&]?id=[A-Za-z0-9_-]{10,})/i.test(link);
  }

  function updateExistingScopeFields() {
    var program = root && root.querySelector ? root.querySelector('#blExistingProgram') : null;
    var batch = root && root.querySelector ? root.querySelector('#blExistingBatch') : null;
    var hint = root && root.querySelector ? root.querySelector('#blExistingScopeHint') : null;
    var preview = root && root.querySelector ? root.querySelector('#blExistingPreview') : null;
    var view = root && root.querySelector ? root.querySelector('#blExistingView') : null;
    if (program) { program.disabled = !state.existingLink.trim(); if (program.value !== state.existingProgram) program.value = state.existingProgram; }
    if (batch) { batch.disabled = !state.existingLink.trim(); if (batch.value !== state.existingBatch) batch.value = state.existingBatch; }
    if (hint) hint.textContent = existingScopeHint();
    if (preview) preview.disabled = !!(state.busy || !state.existingLink.trim() || !state.existingProgram.trim() || !state.existingBatch.trim());
    if (view) view.disabled = !!(state.busy || !state.existingProgram.trim() || !state.existingBatch.trim());
  }

  function paintExistingScope() {
    var focused = global.document && global.document.activeElement;
    var id = focused && focused.id;
    var position = null;
    if (id === 'blExistingLink' || id === 'blExistingProgram' || id === 'blExistingBatch') {
      try { position = [focused.selectionStart, focused.selectionEnd, focused.selectionDirection]; } catch (_) {}
    } else id = '';
    paint();
    if (id && root && root.querySelector) {
      var replacement = root.querySelector('#' + id);
      if (replacement && typeof replacement.focus === 'function') {
        replacement.focus();
        if (position && position[0] !== null && typeof replacement.setSelectionRange === 'function') {
          try { replacement.setSelectionRange(position[0], position[1], position[2]); } catch (_) {}
        }
      }
    }
  }

  function requestExistingScope(link, force) {
    if (!link || !existingLinkLooksValid(link)) return null;
    if (!force && state.existingScopeLink === link && (state.existingScopeLoading || state.existingScope)) return null;
    var token = ++state.existingScopeRequest;
    state.existingScopeLink = link;
    state.existingScopeLoading = true;
    state.existingScopeError = '';
    state.existingScope = null;
    updateExistingScopeFields();
    return deps.api.bloggerAction({action:'existing_results_scope', link:link}).then(function (res) {
      if (token !== state.existingScopeRequest || link !== state.existingLink.trim()) return null;
      state.existingScope = res;
      var detected = res && (res.scope || res.detected) || {};
      if (!state.existingProgramManual) state.existingProgram = String(detected.program || '');
      if (!state.existingBatchManual) state.existingBatch = String(detected.batch || '');
      state.existingScopeLoading = false;
      syncExistingToPageList();
      paintExistingScope();
      return res;
    }).catch(function (e) {
      if (token !== state.existingScopeRequest || link !== state.existingLink.trim()) return null;
      state.existingScopeLoading = false;
      state.existingScopeError = message(e);
      paintExistingScope();
      return null;
    });
  }

  function existingLinkChanged(value, immediate) {
    var link = String(value || '').trim();
    if (link === state.existingLink.trim() && state.existingScopeLink === link && (state.existingScope || state.existingScopeLoading)) return null;
    if (link !== state.existingLink.trim()) {
      state.existingScopeRequest++;
      state.existingScope = null; state.existingScopeLink = ''; state.existingScopeError = '';
      state.existingScopeLoading = false; state.existingProgram = ''; state.existingBatch = '';
      state.existingProgramManual = false; state.existingBatchManual = false;
      state.existingPreview = null; state.existingPreviewStale = false; state.existingResultDrafts = {}; state.existingSaved = null; state.existingPhase3Review = null; state.existingMail = null;
    }
    state.existingLink = link;
    syncExistingToPageList();
    updateExistingScopeFields();
    if (state.existingScopeTimer !== null && global.clearTimeout) global.clearTimeout(state.existingScopeTimer);
    state.existingScopeTimer = null;
    if (!link || !existingLinkLooksValid(link)) { if (immediate) paint(); return null; }
    if (immediate) return requestExistingScope(link, false);
    state.existingScopeTimer = setTimeout(function () {
      state.existingScopeTimer = null;
      if (link === state.existingLink.trim()) requestExistingScope(link, false);
    }, 450);
    return null;
  }

  function existingScopeHint() {
    if (state.existingScopeLoading) return 'Reading Program and Batch from the shared link…';
    if (state.existingScopeError) return state.existingScopeError;
    if (!state.existingLink.trim()) return state.existingProgram && state.existingBatch
      ? 'Program and Batch came from Phase 3. View saved batch works without a results link; paste the results link to preview or add held students.'
      : 'Paste the results link first. Program and Batch stay disabled until a link is entered.';
    if (state.existingScope && state.existingScope.note) return state.existingScope.note;
    if (state.existingScope && state.existingScope.scope && state.existingScope.scope.program && state.existingScope.scope.batch) return 'Program and Batch were detected from the link. Check them before previewing results.';
    return 'Program and Batch will be detected automatically. If the link does not identify one cohort, enter the missing value here.';
  }

  function existingResultDraft(key) { return state.existingResultDrafts[key] || (state.existingResultDrafts[key] = {}); }

  function existingResultPayload() {
    var p = {link:state.existingLink, program:state.existingProgram, batch:state.existingBatch};
    var emails = {}, identities = {};
    Object.keys(state.existingResultDrafts).forEach(function (key) {
      var draft = state.existingResultDrafts[key] || {};
      if (Object.prototype.hasOwnProperty.call(draft, 'email')) emails[key] = String(draft.email || '').trim();
      if (Object.prototype.hasOwnProperty.call(draft, 'identity')) identities[key] = String(draft.identity || '');
    });
    if (Object.keys(emails).length) p.emailOverrides = emails;
    if (Object.keys(identities).length) p.identityConfirmations = identities;
    return p;
  }

  function existingResultControls(s) {
    var key = String(s.rowKey || '');
    if (!key) return '';
    var draft = state.existingResultDrafts[key] || {};
    var value = Object.prototype.hasOwnProperty.call(draft, 'email') ? draft.email : s.emailCorrected ? s.email : '';
    var candidates = s.registrationCandidates || [];
    var review = s.registrationReview;
    var checked = Object.prototype.hasOwnProperty.call(draft, 'identity') ? !!draft.identity : !!s.registrationConfirmed;
    return '<div class="bl-page-correction"><label class="bl-field"><span>Correct registration email for this saved result</span>' +
      '<input class="bl-input" id="blResultEmail-' + esc(key) + '" type="email" autocomplete="off" data-input="existing-result-email" data-row-key="' + esc(key) + '" value="' + esc(value) + '" placeholder="Registration email for this student"></label>' +
      (candidates.length ? '<div class="bl-sub">Matching registration email(s): ' + candidates.map(function (c) { return '<button class="btn-sm" data-act="existing-result-use-email" data-row-key="' + esc(key) + '" data-email="' + esc(c.email) + '">' + esc(c.email) + (c.duplicate ? ' · duplicate registration' : '') + '</button>'; }).join(' ') + '</div>' : '<div class="bl-sub">No matching registration email was found for this name and program. Do not guess.</div>') +
      (review ? '<label class="bl-field"><span><input type="checkbox" data-change="existing-result-identity" data-row-key="' + esc(key) + '" data-fingerprint="' + esc(review.fingerprint) + '"' + (checked ? ' checked' : '') + '> I checked the identical registration copies in ' + esc((review.tabs || []).join(' and ')) + ' and confirm this is the same student.</span></label>' : '') +
      '<div class="bl-sub">Preview again to validate; then confirm and save or add newly ready students. Phase 3 will use the saved email automatically.</div></div>';
  }

  function phaseTwo() {
    var nav = '<div class="bl-subtabs">' + [["phase1", "With Phase 1"], ["existing", "Existing students"]].map(function (item) {
      return '<button class="bl-subtab' + (state.phaseTwoPane === item[0] ? ' active' : '') + '" data-act="phase2-pane" data-pane="' + item[0] + '">' + item[1] + '</button>';
    }).join('') + '</div>';
    if (state.phaseTwoPane !== 'existing') return nav + resultsCard() + mailCard();
    var p = state.existingPreview;
    var savedEmails = (state.existingSaved && state.existingSaved.students || []).map(function (s) { return String(s.email || '').toLowerCase(); });
    var newlyReady = p && state.existingSaved ? (p.students || []).filter(function (s) { return s.status === 'ready' && savedEmails.indexOf(String(s.email || '').toLowerCase()) < 0; }).length : 0;
    return nav + '<div class="card"><div class="card-header"><h3>Existing students · Results preview</h3></div><div class="card-body">' +
      '<p class="hint">Independent results: no FOR POSTER, page or QR is created. Phase 2 owns saved result-email corrections. Correct held identities here when needed, preview again, then save or add newly ready results. Phase 3 can independently verify held or absent PASSED students; a saved hold is not a Phase 3 blocker. Each email must be previewed and confirmed individually.</p>' +
      '<p class="hint">Phase 2.5 membership-link email: Coming soon (deferred). Phase 3.5 Review &amp; Fix is a separate, existing phase.</p>' +
      '<label class="bl-field bl-field-wide"><span>Results link</span><input class="bl-input" id="blExistingLink" data-input="existing-link" data-change="existing-link" type="url" value="' + esc(state.existingLink) + '" placeholder="https://docs.google.com/spreadsheets/d/…" aria-describedby="blExistingScopeHint"></label>' +
      '<p class="hint" id="blExistingScopeHint" aria-live="polite">' + esc(existingScopeHint()) + '</p>' +
      '<div class="bl-row"><label class="bl-field"><span>Program</span><input class="bl-input" id="blExistingProgram" data-input="existing-program" value="' + esc(state.existingProgram) + '"' + (!state.existingLink.trim() ? ' disabled' : '') + ' aria-describedby="blExistingScopeHint"></label>' +
      '<label class="bl-field"><span>Batch</span><input class="bl-input" id="blExistingBatch" data-input="existing-batch" value="' + esc(state.existingBatch) + '"' + (!state.existingLink.trim() ? ' disabled' : '') + ' aria-describedby="blExistingScopeHint"></label></div>' +
      '<button class="btn-sm teal" id="blExistingPreview" data-act="existing-preview"' + (disabled() || !state.existingLink.trim() || !state.existingProgram.trim() || !state.existingBatch.trim() ? ' disabled' : '') + '>Preview existing students</button> ' +
      '<button class="btn-sm" id="blExistingView" data-act="existing-view"' + (disabled() || !state.existingProgram.trim() || !state.existingBatch.trim() ? ' disabled' : '') + '>View saved batch</button> ' +
      (state.existingLink.trim() && (state.existingScopeError || (state.existingScope && (!state.existingProgram || !state.existingBatch))) ? '<button class="btn-sm" data-act="existing-scope"' + disabled() + '>Recheck link</button> ' : '') +
      (p && p.ready && !state.existingSaved ? '<button class="btn-sm" data-act="existing-save"' + (state.existingPreviewStale ? ' disabled' : disabled()) + '>Confirm and save ready results</button>' : '') +
      (newlyReady ? '<button class="btn-sm" data-act="existing-add-ready"' + (state.existingPreviewStale ? ' disabled' : disabled()) + '>Add ' + newlyReady + ' newly ready student(s)</button>' : '') +
      (state.existingSaved ? '<p>Saved independently: ' + esc((state.existingSaved.students || []).length) + ' student(s); ' + esc((state.existingSaved.held || []).length) + ' held. This is the saved snapshot; it can differ from the fresh preview below. Saved results cannot be overwritten. Only newly ready students can be added after confirmation.</p><button class="btn-sm" data-act="existing-email-preview"' + disabled() + '>Preview result emails</button> <button class="btn-sm" data-act="existing-phase3-review"' + disabled() + '>Check Phase 3 compatibility</button>' : '') +
      (state.existingSaved && (state.existingSaved.held || []).length ? '<details><summary>Saved held students · review in Phase 2 (' + esc(state.existingSaved.held.length) + ')</summary><p class="hint">These are the saved reasons, not a fresh check. Paste the original results link and preview again to correct a held registration email or confirm identical registration copies. This snapshot alone does not block Phase 3; do not enter an email there.</p>' + state.existingSaved.held.map(function (s) { return '<p>' + esc(s.fullName || 'Unnamed') + ' · ' + esc(s.email) + ' · ' + esc((s.reasons || []).join('; ')) + '</p>'; }).join('') + '</details>' : '') +
      (state.existingPhase3Review ? '<h4>Phase 3 compatibility · read-only</h4><p class="hint">This checks roster alignment only. It does not verify pages or posters. To update an existing page without a Phase 1 row, open Update Blogger → Without Phase 1 · Shared link.</p>' + (state.existingPhase3Review.students || []).map(function (s) { return '<p>' + esc(s.fullName) + ' · ' + esc(s.state) + ' ' + esc((s.reasons || []).join('; ')) + '</p>'; }).join('') : '') +
      (state.existingMail ? '<h4>Email review · individual send</h4><p class="hint">Confirm each student separately. Uncertain attempts stay held unless staff attest to positive non-delivery evidence. Corrections require an identity check; retries can still duplicate an email if the evidence is wrong.</p><div style="max-height:400px;overflow:auto">' + (state.existingMail.students || []).map(function (s) { return '<details><summary>' + esc(s.fullName) + ' · ' + esc(s.email) + ' · ' + esc(s.result) + ' · ' + esc(s.state) + '</summary><p>' + esc((s.reasons || []).join('; ')) + '</p>' + ((s.correctionHistory || []).length ? '<p>Address history: ' + (s.correctionHistory || []).map(function (h) { return esc(h.from) + ' → ' + esc(h.to) + ' (' + esc(h.at) + ' · ' + esc(h.by) + ' · ' + esc(h.reason) + ')'; }).join('<br>') + '</p>' : '') + (s.delivery ? '<p>Attempt: ' + esc(s.delivery.status) + ' · ' + esc(s.delivery.startedAt || '') + ' · ' + esc(s.delivery.error || '') + (s.delivery.review ? '<br>Staff-attested review: ' + esc(s.delivery.review.evidence) + ' · ' + esc(s.delivery.review.by) : '') + ((s.delivery.attempts || []).length ? '<br>Earlier attempts: ' + s.delivery.attempts.map(function (a) { return esc(a.status) + ' · ' + esc(a.email) + ' · ' + esc(a.startedAt) + (a.review ? ' · ' + esc(a.review.evidence) : ''); }).join('<br>') : '') + '</p>' : '') + (s.state === 'uncertain' && s.delivery && s.delivery.id ? '<label class="bl-field"><span>Evidence found in sender mailbox (20+ characters)</span><input class="bl-input" data-input="existing-review-evidence" data-email="' + esc(s.originalEmail) + '"></label><button class="btn-sm" data-act="existing-review-sent" data-email="' + esc(s.originalEmail) + '"' + disabled() + '>Record reviewed as sent</button> <button class="btn-sm" data-act="existing-review-nondelivery" data-email="' + esc(s.originalEmail) + '"' + disabled() + '>Record positive non-delivery evidence</button><p class="hint">Staff attestation only; Control Center does not verify Gmail. Absence from Sent alone is not proof. Retry can duplicate a message if the evidence is wrong.</p>' : '') + '<strong>' + esc(s.subject) + '</strong><pre style="white-space:pre-wrap">' + esc(s.body) + '</pre>' + (['ready','blocked','retry_ready','retry_blocked'].indexOf(s.state) >= 0 ? '<label class="bl-field"><span>Corrected address</span><input class="bl-input" data-input="existing-correct-address" data-email="' + esc(s.originalEmail) + '"></label><label class="bl-field"><span>Reason / identity check</span><input class="bl-input" data-input="existing-correct-reason" data-email="' + esc(s.originalEmail) + '"></label><button class="btn-sm" data-act="existing-email-correct" data-email="' + esc(s.originalEmail) + '"' + disabled() + '>Confirm corrected address</button>' : '') + (['ready','retry_ready'].indexOf(s.state) >= 0 ? '<button class="btn-sm" data-act="existing-email-send" data-email="' + esc(s.email) + '"' + disabled() + '>Confirm and send this email</button>' : '') + '</details>'; }).join('') + '</div>' : '') +
      (p ? '<p><strong>Fresh preview:</strong> ' + esc(p.ready) + ' ready · ' + esc(p.held) + ' held. ' + (state.existingPreviewStale ? 'Changes need another preview; save/add is disabled.' : 'Nothing saved by preview. Review the current reasons below before adding newly ready students.') + '</p><div style="max-height:400px;overflow:auto"><table><thead><tr><th>Student</th><th>Email</th><th>Result</th><th>Grade</th><th>Status / reasons</th></tr></thead><tbody>' +
        (p.students || []).map(function (s) { return '<tr><td>' + esc(s.fullName) + '</td><td>' + esc(s.email) + (s.emailCorrected ? '<div class="bl-sub">Original: ' + esc(s.sourceEmail || 'blank') + '</div>' : '') + '</td><td>' + esc(s.result) + '</td><td>' + esc(s.grade) + '</td><td>' + esc(s.status) + ' ' + esc((s.reasons || []).join('; ')) + (s.registrationConfirmed ? '<div class="bl-sub">Identical registration copies confirmed in Phase 2.</div>' : '') + (s.status === 'held' ? existingResultControls(s) : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
      '</div></div>';
  }

  /* Phase 3 is a short guided sequence: review the batch pages, handle any
     missing posters, then preview and write the Blogger changes. */
  function phaseThreeStepTo(value) {
    var wanted = Number(value);
    if (!(wanted >= 1 && wanted <= PHASE3_STEPS.length) || wanted === state.phaseThreeStep) return null;
    var previous = state.phaseThreeStep;
    state.phaseThreeStep = wanted;
    state.phaseThreeTransition = wanted > previous ? "forward" : "back";
    state.phaseThreePane = wanted === 2 ? "missing" : "work";
    state.phaseThreeOptionsOpen = false;
    paint();
    var guide = root && root.querySelector ? root.querySelector(".bl-phase3-guide") : null;
    if (guide && typeof guide.scrollIntoView === "function") guide.scrollIntoView({ behavior: "smooth", block: "start" });
    var direction = state.phaseThreeTransition;
    setTimeout(function () {
      if (state.phaseThreeTransition === direction) state.phaseThreeTransition = "";
    }, 280);
    return null;
  }

  /* The one question of this phase: what is left to do, and which press does
     it. Read from the two answers the phase already has — the values of the
     pages and the list of the ones without a poster — so it asks the server
     for nothing a card below is already showing. */
  function phaseThreeBanner() {
    var d = state.bloggerDetails;
    var nb = state.posterBlanks;
    if (!d && !nb) return "";
    var parts = [];
    var next = null;
    var toWrite = d ? (d.toUpdate || 0) : 0;
    var waiting = nb ? (nb.waitingCount || 0) : 0;
    var noPage = state.noPages ? (state.noPages.noPage || 0) : 0;
    if (toWrite) {
      parts.push('<span class="bl-step"><b>' + toWrite + "</b> passer(s) still have something to write on their page — " +
        "the grade, the number, the password, the picture or the dates.</span>");
      next = ["work", "Read the values below, then press Preview and Update Blogger."];
    } else if (d && !noPage) {
      parts.push('<span class="bl-step ok">No outstanding page fields were found in this check.</span>');
    }
    if (noPage) {
      parts.push('<span class="bl-step"><b>' + noPage + "</b> passer(s) have no Blogger page yet.</span>");
      if (!next) next = ["work", "Preview Phase 3 to create missing pages and QR codes for eligible passers."];
    }
    if (waiting) {
      parts.push('<span class="bl-step warn"><b>' + waiting + "</b> passer(s) have no poster yet; their pages must be reviewed before updating.</span>");
      if (!next) next = ["missing", "Upload the poster to the program's Drive folder, then Scan the folder."];
    } else if (nb) {
      parts.push('<span class="bl-step ok">Every passer who was scanned has a poster.</span>');
    }
    if (!parts.length) return "";
    var done = false; // A field count alone cannot prove the whole batch is complete.
    return '<div class="card"><div class="card-body"><div class="bl-banner">' +
      '<div class="bl-steps">' + parts.join("") + "</div>" +
      (next
        ? '<div class="bl-banner-next"><strong>' + esc(next[1]) + "</strong>" +
          '<button class="btn-sm teal" data-act="phase3-pane" data-pane="' + next[0] + '">Open this section</button></div>'
        : "") +
      '<div class="bl-banner-done"><button class="btn-sm' + (done ? " teal" : "") + '" data-act="phase3-done"' + disabled() + ">Check remaining</button>" +
      '<span class="bl-sub">' + (done ? "everything of this batch is written and every scanned passer has a poster"
        : "Preview the selected batch and review skipped rows before calling it complete") + "</span></div>" +
      "</div></div></div>";
  }

  function phaseThreeReviewCard() {
    return '<div class="card"><div class="card-header"><h3>Review this batch</h3></div>' +
      '<div class="card-body">' +
      resultsViewCard("The results of this batch",
        "The program and the batch are read from the tab; choose one, then press <strong>View the results</strong>. Nothing is written here.", true) +
      bloggerDetailsCard(true) +
      "</div></div>";
  }

  function phaseThreeStepContent() {
    var step = Number(state.phaseThreeStep) || 1;
    var content;
    if (step === 1) {
      var d = state.bloggerDetails;
      var noPage = state.noPages ? (state.noPages.noPage || 0) : 0;
      var summary = d ? (d.toUpdate || 0) + " page(s) to review" : "load the batch and review its pages";
      if (noPage) summary += " · " + noPage + " without a page";
      content = slide("p3-pages", "Load batch results and review the page list", summary,
        phaseThreeReviewCard() + noPagesCard(), "", true);
    } else if (step === 2) {
      content = posterBlanksView() +
        '<div class="bl-phase3-options"><button class="btn-sm" data-act="phase3-options">' +
        (state.phaseThreeOptionsOpen ? "Hide other poster tools" : "Other poster tools (optional)") + "</button>" +
        (state.phaseThreeOptionsOpen
          ? '<div class="bl-phase3-options-body">' + posterFinderCard() + posterCardHolder() + "</div>"
          : "") + "</div>";
    } else {
      var counts = state.blogger && state.blogger.counts;
      var summary = counts ? (counts.create + counts.update) + " page(s) to write" : "preview the changes, then update";
      content = slide("p3-update", "Preview and update Blogger", summary,
        bloggerCard() + missingCard(), "", true);
    }
    var motion = state.phaseThreeTransition ? " bl-page-enter-" + state.phaseThreeTransition : "";
    return '<div class="bl-phase3-content' + motion + '" data-substep="' + step + '">' + content + '</div>';
  }

  function pageListPayload() {
    var p = {program:state.pageListProgram, batch:state.pageListBatch, posterFolder:state.pageListPosterFolder, pageListLink:state.pageListLink.trim()};
    if (state.pageListResultsLink.trim()) p.resultsLink = state.pageListResultsLink.trim();
    if (Object.keys(state.pageListOverrides).length) p.pageIdOverrides = state.pageListOverrides;
    return p;
  }

  function pageListProgram(value) { return String(value || '').trim().toUpperCase().replace(/\s+/g, ' '); }
  function pageListScopeMatches(scope) { return !!(scope && pageListProgram(scope.program) === pageListProgram(state.pageListProgram) && String(scope.batch || '').trim() === String(state.pageListBatch || '').trim()); }

  function pageListState(row) {
    if (row.generation && row.state === 'ready') return row.action === 'qr' ? ['Ready — generate QR', 'ready'] : row.pageExists ? (row.needsUpdate ? ['Ready — update discovered page', 'ready'] : ['Ready — save verified page link', 'ready']) : ['Ready — create page + QR', 'ready'];
    if (row.generation && row.state === 'held') return ['Held — not generated', 'held'];
    if (row.generation && row.state === 'already_current') return ['Already current — no change', 'current'];
    var states = {
      ready:['Ready — update this page', 'ready'], already_current:['Already current — save link only', 'current'],
      held:['Held — no update', 'held'], interrupted:['Review — inspect before retrying', 'held'], not_checked:['Not checked', 'check'],
      page_verified_poster_not_checked:['Page verified — poster not checked', 'check'], needs_generation:['Missing page reference — checked separately', 'check'],
      needs_page_verification:['Needs page verification', 'check']
    };
    return states[row.state] || ['Not checked', 'check'];
  }

  function pageListGuidance(row) {
    var reasons = (row.reasons || []).join('; '), poster = row.poster || {};
    if (row.generation && row.state === 'ready') return row.action === 'qr' ? 'Generate a QR for the verified live URL. Existing QR files are preserved; no Blogger content is changed.' : row.pageExists ? (row.needsUpdate ? 'Update the discovered page with a verified backup and preserve its URL.' : 'Save the verified existing page link; no Blogger content change is needed.') : 'Create a live page and its QR only after confirmation. The complete Blogger title listing found no matching page.';
    if (row.state === 'needs_generation') return 'No Page ID or URL is listed. Phase 3 checks Blogger separately before offering a new page.';
    if (row.generation && row.state === 'held') return /saved grade|certificate number|multiple saved students|same name|registration|identity/.test(reasons) ? 'Review the result or identity conflict below before generating. Phase 2 owns email corrections; a held snapshot alone is not a blocker. No page or QR was changed.' : 'Review the reason below before generating. No page or QR was changed.';
    if (row.state === 'ready') return 'Review the Page ID, URL and fields below, then press Update this page or Update all in Ready to update.';
    if (row.state === 'already_current') return 'No Blogger content change is needed. Save verified link records the association.';
    if (row.state === 'interrupted') return 'Press Inspect page before retrying. Do not update while REVIEW is set.';
    if (!(row.generation && row.action === 'qr') && poster.state === 'missing') return 'No matching poster was found in the supplied Drive folder. Check the folder and poster filename, then check again.';
    if (!(row.generation && row.action === 'qr') && poster.state === 'ambiguous') return 'More than one poster matches this student. Review the candidate files and correct the folder or filenames, then check again.';
    if (!(row.generation && row.action === 'qr') && poster.state === 'scan_incomplete') return 'The Drive poster listing was incomplete; uniqueness or absence cannot be verified. Use a smaller folder or restore access, then check again.';
    if (row.state === 'page_verified_poster_not_checked') return 'Page identity is verified. Add the poster Drive folder, then check again.';
    if (row.state === 'needs_page_verification') return 'Press Check shared page list (read-only) to verify the page with Blogger.';
    if (/different exact page is already linked|exact page is already linked to a different/.test(reasons)) return 'Open View history and review the saved page link before changing the Page ID.';
    if (/linked email already matches|full name differs|title differs from student and program|multiple saved students|listed result differs|saved result is not PASSED|saved grade or certificate|identity is ambiguous|official result|registration match not found/.test(reasons)) return 'Review the identity or official result conflict below. Phase 2 owns email corrections; a held snapshot alone does not block Phase 3. Do not update this row yet.';
    if (!row.student && row.nameMatch) return 'A result has the same name and program. Review the other held reasons; Phase 3 does not change email.';
    if (!row.exactId || row.invalidOverride) return 'Copy the complete Page ID as text, then check again. Do not enter scientific notation.';
    if (/no verified PASSED|no matching saved student and program/.test(reasons)) return 'No verified PASSED result was found. Supply the official results link if available; a Page ID list label alone is not proof. This does not prove a live page is missing.';
    return row.state === 'held' ? 'Review the reason(s) below. No page update is available yet.' : '';
  }

  function pageListRow(row) {
    var key = pageListRowKey(row), poster = row.poster || {}, status = pageListState(row), outcome = pageListOutcome(row);
    var sourceEmail = row.sourceEmail !== undefined ? row.sourceEmail : row.email || '';
    var exact = Object.prototype.hasOwnProperty.call(state.pageListOverrides, key) ? state.pageListOverrides[key] : '';
    var updateDisabled = state.pageListStale || state.pageListChecking ? ' disabled' : disabled();
    var guidance = outcome && outcome.status === 'updated' ? (row.generation ? 'Completed and verified. No email or roster was changed.' : 'Updated and verified by Blogger read-back.') : outcome && outcome.status === 'current' ? 'Already current; no Blogger content change was needed.' : outcome && outcome.status === 'partial' ? 'Page verified; QR still needs review: ' + outcome.reason : outcome && outcome.status === 'failed' ? 'Not updated: ' + outcome.reason + ' Check again before retrying.' : pageListGuidance(row);
    if (outcome && outcome.status === 'updated') status = ['Updated — verified', 'current'];
    if (outcome && outcome.status === 'current') status = ['Already current — no change', 'current'];
    if (outcome && outcome.status === 'partial') status = ['Page verified — QR needs review', 'held'];
    if (outcome && outcome.status === 'failed') status = ['Not updated — review reason', 'held'];
    return '<tr data-page-row="' + esc(key) + '"><td><strong>' + esc(row.fullName || 'Unnamed row') + '</strong>' +
      (row.line ? '<div class="bl-sub">Shared row ' + esc(row.line) + (row.program ? ' · ' + esc(row.program) : '') + '</div>' : row.generation ? '<div class="bl-sub">Verified passer · ' + esc(row.program || '') + ' · Batch ' + esc(row.batch || '') + '</div>' : '') +
      '<div class="bl-sub">' + (row.generation ? (row.student && row.student.evidence === 'official results' ? 'Verified result email: ' : 'Saved email: ') + esc(row.email || '') : 'Linked email: ' + esc(sourceEmail || 'none in shared list')) + '</div>' +
      (row.emailCorrected ? '<div class="bl-sub">' + (row.emailCorrectionSource === 'Phase 2 saved result' || row.emailCorrectionSource === 'previously verified link' ? 'Phase 2 saved email (automatic)' : 'Verified result email (automatic)') + ': <strong>' + esc(row.email) + '</strong></div>' : '') +
      (row.nameMatch && !row.student ? '<div class="bl-page-name-match">' + (row.emailCorrectionSource === 'official results' ? 'Official result match' : 'Phase 2 saved result') + ': <strong>' + esc(row.nameMatch.email) + '</strong></div>' : '') +
      (row.phase2Held ? '<div class="bl-sub">Phase 2 held snapshot (informational): ' + esc((row.phase2Reasons || []).join('; ') || 'held status only') + '</div>' : '') +
      '<div class="bl-sub">Email comes from a verified result. The shared list is not edited.</div></td>' +
      '<td><div class="bl-page-id">' + esc(row.pageId || (row.generation ? (row.state === 'ready' ? 'No matching Blogger page found' : 'No verified Page ID') : 'No Page ID')) + '</div>' + (row.url ? link(row.url, 'View live page') : '') +
      (row.idSource ? '<div class="bl-sub">Source: ' + esc(row.idSource) + '</div>' : '') +
      (row.qr && row.qr.state ? '<div class="bl-sub">QR: ' + esc(row.qr.state) + (row.qr.reason ? ' — ' + esc(row.qr.reason) : '') + '</div>' : '') +
      (!row.generation && (!row.exactId || row.invalidOverride) ? '<label class="bl-field bl-page-correction"><span>Staff exact Page ID <i>(text only)</i></span>' +
        '<input class="bl-input" id="blPageListId-' + esc(pageListDomKey(key)) + '" type="text" inputmode="numeric" autocomplete="off" data-input="page-list-exact-id" data-row-key="' + esc(key) + '" data-email="' + esc(sourceEmail) + '" value="' + esc(exact) + '" placeholder="Copy the complete ID as text"></label>' : '') + '</td>' +
      '<td><span class="bl-page-state ' + status[1] + '" data-state="' + esc(row.state || '') + '">' + esc(status[0]) + '</span>' +
      (guidance ? '<div class="bl-page-guidance">' + esc(guidance) + '</div>' : '') +
      ((row.reasons || []).length ? '<div class="bl-sub">' + esc(row.reasons.join('; ')) + '</div>' : '') +
      (row.savedLink ? '<div class="bl-sub">Saved link: ' + esc(row.savedLink.status) + '</div>' : '') +
      (poster.state ? '<div class="bl-sub">Poster: ' + esc(poster.state) + ' ' + esc(poster.fileName || '') + (poster.width ? ' · display width ' + esc(poster.width) + 'px' : '') + '</div>' : '') +
      (poster.thumb ? zoomFace(poster.thumb, row.fullName || 'Poster preview', poster.previewUrl, poster.url) : '') +
      (poster.url ? '<div>' + link(poster.url, 'Open original poster in Drive') + '</div>' : '') +
      ((poster.files || []).map(function (f) { return '<div>' + esc(f.fileName) + (f.thumb ? zoomFace(f.thumb, f.fileName, f.previewUrl, f.url) : '') + (f.url ? ' ' + link(f.url, 'Open original') : '') + '</div>'; }).join('')) +
      (row.expected ? '<div class="bl-sub">Expected: ' + esc(row.expected.name) + ' · ' + esc(row.expected.program) + ' · ' + esc(row.expected.grade) + ' · ' + esc(row.expected.certificateNumber) + '</div>' : '') +
      (row.changes && row.changes.length ? '<div class="bl-sub">Fields: ' + esc(row.changes.join(', ')) + '</div>' : '') +
      (!pageListFailed(row) && row.state === 'ready' && row.fingerprint && (!outcome || outcome.status !== 'updated' && outcome.status !== 'current' && outcome.status !== 'partial') ? '<button class="btn-sm teal bl-page-action" data-act="' + (row.generation ? 'existing-page-generate' : 'existing-page-update') + '" data-row-key="' + esc(key) + '" data-email="' + esc(row.email) + '"' + (outcome && outcome.status === 'failed' ? ' disabled' : updateDisabled) + '>' + (row.generation ? (row.action === 'qr' ? 'Generate QR' : row.pageExists ? (row.needsUpdate ? 'Update discovered page' : 'Save verified page link') : 'Create page + QR') : 'Update this page') + '</button>' : '') +
      (!row.generation && row.state === 'already_current' && row.fingerprint && (!outcome || outcome.status !== 'updated' && outcome.status !== 'current') ? '<button class="btn-sm bl-page-action" data-act="existing-page-update" data-row-key="' + esc(key) + '" data-email="' + esc(row.email) + '"' + updateDisabled + '>Save verified link</button>' : '') +
      (row.state === 'interrupted' ? '<button class="btn-sm bl-page-action" data-act="existing-page-inspect" data-email="' + esc(row.email) + '"' + disabled() + '>Inspect page</button>' : '') + '</td></tr>';
  }

  function updateExistingPageRows(rows, all) {
    var payload = pageListPayload(), token = state.pageListRequest;
    pageListRunStart(rows); state.busy = true; state.quiet = true; state.notice = null; paint();
    var index = 0, run = state.pageListRun;
    function next() {
      if (token !== state.pageListRequest) {
        while (index < rows.length) { pageListRecord(rows[index++], 'failed', 'The shared inputs changed; check again before retrying.'); }
      }
      if (index >= rows.length) {
        run.running = false; state.busy = false; state.quiet = false;
        var items = Object.keys(run.items).map(function (k) { return run.items[k]; });
        var updated = items.filter(function (i) { return i.status === 'updated'; }).length, current = items.filter(function (i) { return i.status === 'current'; }).length, failed = items.filter(function (i) { return i.status === 'failed'; }).length, partial = items.filter(function (i) { return i.status === 'partial'; }).length;
        state.notice = {text:updated + ' updated and verified · ' + current + ' already current · ' + failed + ' not updated.' + (partial ? ' ' + partial + ' page(s) verified; QR needs review.' : '') + ' ' + (failed || partial ? 'Review the reasons before retrying.' : items.some(function (i) { return i.generation; }) ? 'No email or roster was changed.' : 'No page, QR, roster or email was created.'), error:failed > 0 || partial > 0};
        if (all && state.phase === 3 && state.pageListPreview) { state.reviewPane = pageListNotUpdated(pageListAllRows(state.pageListPreview)).length ? 'skipped' : 'current'; goPhase(3.5); }
        else if (all && state.phase === 3.5) state.reviewPane = pageListNotUpdated(pageListAllRows(state.pageListPreview)).length ? 'skipped' : 'current';
        paint(); return Promise.resolve(run);
      }
      var row = rows[index++];
      pageListRecord(row, 'pending', ''); paint();
      return deps.api.bloggerAction({...payload, action:row.generation ? 'existing_page_list_generate' : 'existing_page_list_update', email:row.email, rowKey:row.rowKey, pageId:row.pageId, fingerprint:row.fingerprint, confirm:true}).then(function (res) {
        if (res && res.page) { if (res.page.pageId) row.pageId = res.page.pageId; if (res.page.url) row.url = res.page.url; }
        if (!res || res.status !== 'VERIFIED') { pageListRecord(row, 'failed', res && (res.error || res.note) || 'No verified Blogger read-back was returned. Inspect history before retrying.'); }
        else if (res.partial) pageListRecord(row, 'partial', res.qrError || res.note || 'The page is verified but the QR needs review.');
        else pageListRecord(row, res.changed ? 'updated' : 'current', '');
        paint(); return next();
      }).catch(function (e) {
        var reason = message(e);
        pageListRecord(row, 'failed', reason);
        if (e && e.code === 'page_review_required' || /inspect before retrying|remains REVIEW|previous attempt is uncertain|poster could not be opened to everyone/i.test(reason)) row.state = 'interrupted';
        paint(); return next();
      });
    }
    return next();
  }

  function pageListActions(rows) {
    var ready = pageListReady(rows), skipped = pageListNotUpdated(rows);
    var next = '<button class="btn-sm teal" data-act="page-list-next"' + disabled() + '>Next: Phase 3.5 — Review &amp; Fix</button>';
    var all = ready.length ? '<button class="btn-sm teal" data-act="existing-page-update-all"' + (state.pageListStale || state.pageListChecking ? ' disabled' : disabled()) + '>Update all (' + ready.length + ')</button>' : '';
    return '<div class="bl-page-actions">' + all + ' ' + next + (skipped.length ? ' <button class="btn-sm" data-act="page-list-skipped"' + disabled() + '>Review not updated (' + skipped.length + ')</button>' : '') + '</div>';
  }

  function pageListRunReport() {
    var run = state.pageListRun;
    if (!run) return '';
    var items = Object.keys(run.items || {}).map(function (k) { return run.items[k]; });
    var updated = items.filter(function (i) { return i.status === 'updated'; }).length;
    var current = items.filter(function (i) { return i.status === 'current'; }).length;
    var failed = items.filter(function (i) { return i.status === 'failed'; }), partial = items.filter(function (i) { return i.status === 'partial'; });
    return '<div class="bl-page-run"><strong>' + (run.running ? 'Updating ready pages…' : 'Update report') + '</strong> · ' + (run.processed || 0) + '/' + (run.total || 0) + ' processed · ' + updated + ' updated and verified · ' + current + ' already current · ' + failed.length + ' failed' + (partial.length ? ' · ' + partial.length + ' page(s) verified; QR needs review' : '') +
      (run.running ? '<div class="bl-sub">Keep this tab open. Each page is verified separately; failures will not stop the remaining ready pages.</div>' : '') +
      (failed.length || partial.length ? '<ul>' + failed.concat(partial).map(function (i) { return '<li><strong>' + esc(i.fullName || i.email) + '</strong> — ' + esc(i.reason) + (i.url ? ' · ' + link(i.url, 'View live page') : '') + '</li>'; }).join('') + '</ul>' : '') + '</div>';
  }

  function sharedPageReview(nav) {
    var p = state.pageListPreview, rows = pageListAllRows(p), selected = pageListSelected(rows);
    var scope = p && p.scope || {};
    if (!p || !scope.program || !scope.batch || !pageListScopeMatches(scope)) return nav + '<div class="card"><div class="card-body"><h3>Without Phase 1 · Review &amp; Fix</h3><p>Run Check shared page list in Phase 3 first. This view shows the checked program and batch, not all batches.</p><button class="btn-sm teal" data-act="phase" data-phase="3" data-path="upload-pages"' + disabled() + '>Go to shared page list</button></div></div>';
    var pane = state.reviewPane, ready = pageListReady(rows), skipped = pageListNotUpdated(rows), current = pageListCurrent(rows);
    var shown = [];
    if (pane === 'ready') shown = ready;
    if (pane === 'skipped') shown = skipped;
    if (pane === 'current') shown = current;
    if (pane === 'poster') shown = selected.filter(function (r) { var s = r.poster || {}; return r.state === 'page_verified_poster_not_checked' || s.state === 'missing' || s.state === 'ambiguous' || s.state === 'scan_incomplete'; });
    if (pane === 'match') shown = selected.filter(function (r) { return /title|name|duplicate|page ID|URL|matching saved student|already linked/i.test((r.reasons || []).join(' ')); });
    if (pane === 'details') shown = selected.filter(function (r) { return /grade|certificate|result|program|email|registration/i.test((r.reasons || []).join(' ')); });
    if (pane === 'interrupted') shown = selected.filter(function (r) { var o = pageListOutcome(r); return r.state === 'interrupted' || o && (o.status === 'failed' || o.status === 'partial'); });
    if (pane === 'missing-page') shown = selected.filter(function (r) { return !pageListFailed(r) && (r.generation || r.generationCandidate || !r.exactId && !r.generation); });
    if (pane === 'failed') shown = selected.filter(pageListFailed);
    var history = state.pageListHistory;
    var titles = {overview:'Overview',ready:'Ready to update',skipped:'Not updated — reasons and next actions',poster:'No poster',match:'Page match / duplicates',details:'Incomplete details',interrupted:'Interrupted / failed','missing-page':'Missing pages / QR codes',failed:'Failed students’ pages',current:'Verified current',history:'Run history'};
    var intro = pane === 'ready' ? 'Only verified ready operations are included in Update all. Existing URLs are preserved; missing pages and QR codes are generated only when explicitly confirmed. No email or roster is changed.' : pane === 'skipped' ? 'These linked rows or verified passers were not updated. The reason and next action are shown for each; open a live page or review the official result when indicated. Phase 2 owns email corrections.' : pane === 'poster' ? 'A page verified without a poster is not ready. Add or correct the poster Drive folder, then check again. A missing QR for an already verified page can be generated separately.' : pane === 'current' ? 'These pages were already current or were verified after this run. No extra Blogger update is needed.' : '';
    return nav + '<div class="card"><div class="card-header"><h3>Without Phase 1 · ' + esc(titles[pane] || 'Review & Fix') + '</h3></div><div class="card-body"><p><strong>' + esc(scope.program) + ' · Batch ' + esc(scope.batch) + '</strong> · ' + ready.length + ' ready · ' + skipped.length + ' not updated · ' + current.length + ' current / verified</p>' +
      '<div class="bl-page-actions"><button class="btn-sm" data-act="phase" data-phase="3" data-path="upload-pages"' + disabled() + '>Back to Phase 3 · Shared link</button> <button class="btn-sm" data-act="phase" data-phase="2" data-pane="existing"' + disabled() + '>Go to Phase 2</button></div>' + pageListRunReport() +
      (state.pageListStale ? '<p class="bl-page-stale">The inputs changed or the latest check did not finish. Check the shared page list again before updating.</p>' : '') +
      (pane === 'overview' ? '<p>Start in <strong>Ready to update</strong>, then review <strong>All skipped</strong> for anything not updated. Each row keeps its reason and live-page link.</p>' + pageListActions(rows) : '') +
      (pane === 'ready' ? '<p class="hint">' + intro + '</p>' + (ready.length ? '<button class="btn-sm teal" data-act="existing-page-update-all"' + (state.pageListStale || state.pageListChecking ? ' disabled' : disabled()) + '>Update all (' + ready.length + ')</button>' : '<p>No ready pages. Review All skipped for reasons, or return to Phase 3 to check again.</p>') : '') +
      (pane === 'history' ? '<button class="btn-sm" data-act="existing-page-history"' + disabled() + '>View history</button>' + (history && history.scope && history.scope.program === scope.program && history.scope.batch === scope.batch ? runHistory({history:history.history || []}) : '<p class="hint">History is read-only. Per-page updates are verified and recorded individually.</p>') : '') +
      (pane === 'missing-page' ? '<p>Missing pages are checked against the complete authenticated Blogger listing; missing QR codes are checked in the configured program/batch Drive folder. Only ready passers can generate them, and only after confirmation. Ambiguous identities, page references and QR files stay held.</p>' : '') +
      (pane === 'failed' ? '<p>Failed results are not eligible for updates, page creation or QR generation. No failed student’s page is created or deleted here.</p>' : '') +
      (intro && pane !== 'ready' ? '<p class="hint">' + intro + '</p>' : '') +
      (shown.length ? '<div class="bl-wrap"><table class="bl-table bl-page-table"><thead><tr><th>Student / verified email</th><th>Live Page ID / URL</th><th>Status / next action</th></tr></thead><tbody>' + shown.map(pageListRow).join('') + '</tbody></table></div>' : pane !== 'overview' && pane !== 'history' && pane !== 'missing-page' ? '<p>No matching rows in this check.</p>' : '') +
      (pane === 'skipped' && (p.missing || []).length ? '<h4>Results not matched in the linked list</h4><p class="hint">This does not by itself prove a live page is missing. Verified passers are checked separately against Blogger and shown above when a page or QR can be generated.</p><ul>' + (p.missing || []).map(function (s) { return '<li>' + esc(s.fullName || s.email) + ' — ' + esc(s.reason || 'student and program not in linked page list') + '</li>'; }).join('') + '</ul>' : '') +
      (pane === 'skipped' && (p.heldPassers || []).length ? '<h4>Phase 2 held passers — informational, not a Phase 3 blocker</h4><ul>' + p.heldPassers.map(function (s) { return '<li>' + esc(s.fullName || s.email) + ' — ' + esc((s.reasons || []).join('; ') || s.reason || 'Phase 2 snapshot only') + (s.phase3State ? ' · Phase 3: ' + esc(s.phase3State) : '') + '</li>'; }).join('') + '</ul>' : '') + '</div></div>';
  }

  function phaseThree() {
    var nav = '<div class="bl-subtabs">' + [["with-phase1", "With Phase 1"], ["upload-pages", "Without Phase 1 · Shared link"]].map(function (item) {
      return '<button class="bl-subtab' + ((item[0] === 'with-phase1' ? state.phaseThreePane !== 'upload-pages' : state.phaseThreePane === item[0]) ? ' active' : '') + '" data-act="phase3-path" data-path="' + item[0] + '">' + item[1] + '</button>';
    }).join('') + '</div>';
    if (state.phaseThreePane !== 'upload-pages') return nav + phaseThreeStepContent();
    var p = state.pageListPreview, history = state.pageListHistory, inspection = state.pageListInspection;
    if (p && !pageListScopeMatches(p.scope)) p = null;
    if (history && !pageListScopeMatches(history.scope)) history = null;
    if (inspection && !pageListScopeMatches(inspection.scope)) inspection = null;
    var linkedRows = p && p.rows || [], generation = p && p.generation || [], rows = pageListAllRows(p);
    var selected = pageListSelected(rows), linkedSelected = pageListSelected(linkedRows);
    var other = linkedRows.length - linkedSelected.length;
    var shown = state.pageListShowOtherPrograms ? linkedRows : linkedSelected;
    var counts = {ready:pageListReady(rows).length, held:0, current:pageListCurrent(rows).length, verified:0};
    selected.forEach(function (r) { var outcome = pageListOutcome(r); if (outcome && (outcome.status === 'updated' || outcome.status === 'current')) return; if (r.state === 'held' || r.state === 'interrupted' || outcome && (outcome.status === 'failed' || outcome.status === 'partial')) counts.held++; else if (r.state === 'page_verified_poster_not_checked') counts.verified++; });
    return nav + '<div class="card"><div class="card-header"><h3>Without Phase 1 · Existing Blogger page list</h3></div><div class="card-body">' +
      '<p class="hint">1. Choose the program, batch and shared Page ID link. 2. Run a read-only check. 3. Continue to Phase 3.5, update ready passers and review every row not updated. Missing Blogger pages and QR codes are generated only after explicit confirmation; existing live URLs are preserved. Failed students are excluded. No email is sent.</p>' +
      '<p class="hint">Required columns: TITLE NAME, FULL NAME, PAGE STATUS, PAGE ID, LIVE URL, EMAIL, PROGRAM, RESULT. Keep PAGE ID as text. The Phase 2 link is prefilled when available; replace it here if the page list is a different workbook. The official results link is separate and is used only to verify held or absent saved students.</p>' +
      '<p class="hint">Phase 2 supplies the email when saved; it is a gate, not a blocker. If the linked email is wrong or blank, Phase 3 automatically uses a unique verified name and program; do not enter an email here. First and last names are matched even when Blogger omits a middle name; conflicting middle names stay held. Ambiguous identities and FAILED results stay held; a held or absent Phase 2 snapshot alone does not block verified PASSED students. Exact Page ID, title, URL, program, certificate and poster checks still apply. No email is sent.</p>' +
      '<div class="bl-row"><label class="bl-field"><span>Program</span><input class="bl-input" id="blPageListProgram" data-input="page-list-program" value="' + esc(state.pageListProgram) + '"' + (state.pageListRun && state.pageListRun.running ? ' disabled' : '') + '></label>' +
      '<label class="bl-field"><span>Batch</span><input class="bl-input" id="blPageListBatch" data-input="page-list-batch" value="' + esc(state.pageListBatch) + '"' + (state.pageListRun && state.pageListRun.running ? ' disabled' : '') + '></label></div>' +
      '<label class="bl-field"><span>Page ID link</span><input class="bl-input" id="blPageListLink" data-input="page-list-link" type="url" value="' + esc(state.pageListLink) + '" placeholder="https://docs.google.com/spreadsheets/d/…" aria-describedby="blPageListLinkHint"' + (state.pageListRun && state.pageListRun.running ? ' disabled' : '') + '></label>' +
      '<p class="hint" id="blPageListLinkHint">Paste the shared Google Sheets or Drive workbook link containing the Page IDs, not an individual Blogger page URL.</p>' +
      '<label class="bl-field"><span>Official results link (optional if saved or recorded)</span><input class="bl-input" id="blPageListResultsLink" data-input="page-list-results-link" type="url" value="' + esc(state.pageListResultsLink) + '" placeholder="https://docs.google.com/spreadsheets/d/…" aria-describedby="blPageListResultsLinkHint"' + (state.pageListRun && state.pageListRun.running ? ' disabled' : '') + '></label>' +
      '<p class="hint" id="blPageListResultsLinkHint">Use the official results workbook for held or absent saved students. It must contain result rows with GRADE or CERT. NO.; a Page ID list RESULT label alone is not proof. The saved Phase 2 source or one exact RESULT LINKS record is used automatically when available.</p>' +
      '<label class="bl-field"><span>Poster Drive folder (required for page updates)</span><input class="bl-input" id="blPageListPosterFolder" data-input="page-list-poster-folder" value="' + esc(state.pageListPosterFolder) + '" placeholder="https://drive.google.com/drive/folders/…"' + (state.pageListRun && state.pageListRun.running ? ' disabled' : '') + '></label>' +
      '<button class="btn-sm teal" id="blPageListCheck" data-act="existing-page-preview"' + disabled() + '>' + (state.pageListChecking ? 'Checking pages…' : 'Check shared page list (read-only)') + '</button> <button class="btn-sm" data-act="existing-page-history" aria-label="View saved page links and history"' + disabled() + '>View history</button> <button class="btn-sm" data-act="phase" data-phase="2" data-pane="existing" aria-label="Go to Phase 2 · Existing students"' + disabled() + '>Go to Phase 2</button>' +
      '<div id="blPageListPreview">' + (p ? '<p class="hint">' + esc(p.note) + '</p>' +
        (p.officialResults && p.officialResults.state !== 'verified' ? '<p class="hint">Official results: ' + esc(p.officialResults.reason || p.officialResults.state) + '</p>' : p.officialResults && p.officialResults.state === 'verified' ? '<p class="hint">Official results: ' + esc(p.officialResults.name || 'linked workbook') + (p.officialResults.sheet ? ' · ' + esc(p.officialResults.sheet) : '') + ' · ' + esc(p.officialResults.students || 0) + ' result row(s).' + (p.officialResults.registrationChecked === false ? ' Registration could not be checked; known identity conflicts still stay held.' : '') + '</p>' : '') +
        (state.pageListStale ? '<p class="bl-page-stale"><strong>Check again before updating.</strong> The fields changed or the latest check did not finish. The rows below are from the previous check; update buttons are disabled.</p>' : '') +
        (state.pageListCorrectionNotice ? '<p class="bl-page-stale">' + esc(state.pageListCorrectionNotice) + '</p>' : '') +
        '<div class="bl-page-summary"><strong>' + esc(state.pageListProgram || 'Selected program') + ':</strong> ' + counts.ready + ' ready · ' + counts.held + ' held · ' + counts.current + ' already current · ' + counts.verified + ' page verified, poster not checked.<div class="bl-sub">These are linked page rows, not the number of saved Phase 2 students. Missing-page and QR operations are listed separately below.</div>' +
        (other ? ' <button class="btn-sm" data-act="page-list-programs">' + (state.pageListShowOtherPrograms ? 'Show selected program only' : 'Show other programs (' + other + ')') + '</button>' : '') + '</div>' + pageListActions(rows) + pageListRunReport() +
        (shown.length ? '<div class="bl-wrap"><table class="bl-table bl-page-table"><thead><tr><th>Student / verified email</th><th>Live Page ID / URL</th><th>Status / next action</th></tr></thead><tbody>' + shown.map(pageListRow).join('') + '</tbody></table></div>' : '<p class="hint">No linked rows for this program. Use Show other programs to inspect the rest, or check the shared link.</p>') +
        (generation.length ? '<h4>Missing Blogger pages / QR codes — saved passers and verified official passers</h4><p class="hint">Blogger and Drive are checked before any creation. Existing QR files are preserved; failed students are excluded.</p><div class="bl-wrap"><table class="bl-table bl-page-table"><thead><tr><th>Student / verified email</th><th>Page / QR</th><th>Status / next action</th></tr></thead><tbody>' + generation.map(pageListRow).join('') + '</tbody></table></div>' : '') +
        ((p.heldPassers || []).length ? '<h4>Phase 2 held passers — informational, not a Phase 3 blocker</h4><ul>' + p.heldPassers.map(function (s) { return '<li>' + esc(s.fullName || s.email) + ' — ' + esc((s.reasons || []).join('; ') || s.reason || 'Phase 2 snapshot only') + (s.phase3State ? ' · Phase 3: ' + esc(s.phase3State) : '') + '</li>'; }).join('') + '</ul>' : '') +
        ((p.missing || []).length ? '<h4>Results not matched in the linked list</h4><p class="hint">This does not by itself prove a live page is missing. Verified passers are checked against Blogger separately; only conflicting identities stay held. Failed students are never generated.</p><ul>' + (p.missing || []).map(function (s) { return '<li>' + esc(s.fullName || s.email) + (s.fullName && s.email ? ' · ' + esc(s.email) : '') + (s.result ? ' · ' + esc(s.result) : '') + (s.poster ? ' (poster: ' + esc(s.poster.state) + ')' : '') + '</li>'; }).join('') + '</ul>' : '') : '') + '</div>' +
      (inspection ? '<h4>Authenticated inspection</h4><p>' + esc(inspection.note) + '</p><ul>' + Object.keys(inspection.checks || {}).map(function (k) { return '<li>' + esc(k) + ': ' + esc(inspection.checks[k]) + '</li>'; }).join('') + '</ul>' + (inspection.eligibleForResolution ? '<button class="btn-sm teal" data-act="existing-page-reconcile"' + disabled() + '>Confirm current page and clear REVIEW</button>' : '') : '') +
      (history ? '<h4>Independent page links and history</h4><ul>' + (history.records || []).map(function (r) { return '<li>' + esc(r.fullName || r.email) + ' · ' + esc(r.status) + ' · ' + esc(r.pageId) + (r.url ? ' · ' + link(r.url, 'View live page') : '') + (r.emailCorrected ? ' · linked email: ' + esc(r.sourceEmail || 'blank') + ' → saved email: ' + esc(r.email) : '') + (r.status === 'REVIEW' ? ' <button class="btn-sm" data-act="existing-page-inspect" data-email="' + esc(r.email) + '"' + disabled() + '>Inspect page</button>' : '') + '</li>'; }).join('') + '</ul>' + runHistory({history:history.history || []}) : '') + '</div></div>';
  }

  function phaseFour() {
    return resultsViewCard("The results of this batch",
      "The same list the certificate is built from: the passers are the names of the list, and a failure is never on a certificate. " +
      "Nothing is written here.") + certCard();
  }

  function runHistory(list) {
    var history = list && list.history || [];
    if (!history.length) return '<p class="hint">No saved run chunks yet.</p>';
    return '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Started / scope</th><th>Before</th><th>Outcome</th><th>Exceptions to review</th></tr></thead><tbody>' +
      history.map(function (r) {
        var b = r.before || {}, o = r.outcome || {}, c = b.counts || {};
        var before = r.kind === 'independent Blogger update'
          ? (b.student || 'Student') + ' · ' + (b.title || '') + ' · ' + (b.pageId || '')
          : r.kind === 'failed QR trash'
          ? ((b.student && (b.student.fullName || b.student.email)) || 'Student') + ' · ' + (b.fileName || b.fileId || '')
          : r.kind === 'batch scoped reset' || r.kind === 'batch reset restore'
          ? (b.backupId || 'backup') + ' · ' + (b.selected || []).length + ' target(s)'
          : r.kind === 'interrupted page review'
          ? ((b.student && (b.student.fullName || b.student.email)) || 'Student') + ' · ' + (b.title || '')
          : r.kind === 'failed page deletion'
          ? ((b.student && b.student.name) || 'Student') + ' · ' + (b.result || '') + ' · ' + (b.title || '')
          : r.kind === 'result email chunk'
            ? 'Ready ' + (b.ready || 0) + ' · held ' + (b.held || 0) + ' · blocked ' + (b.blocked || 0) + ' · selected ' + (b.selected || 0)
            : 'Ready ' + ((c.update || 0) + (c.create || 0)) + ' · skipped ' + (c.skip || 0) + ' · selected ' + (b.selected || 0);
        var after = !r.outcome ? 'Outcome unknown: inspect saved history and the workbook / Drive / Blogger before retrying.' : r.kind === 'independent Blogger update'
          ? (o.status || 'unknown') + (o.changed === false ? ' · already current; no Blogger PUT' : '') + (o.reason ? ' · ' + o.reason : '') + (o.backupId ? ' · backup saved' : '')
          : r.kind === 'failed QR trash'
          ? (o.status || 'unknown') + (o.reason ? ' · ' + o.reason : '') + (o.qrChanged === true ? ' · Drive trash verified' : '')
          : r.kind === 'batch scoped reset' || r.kind === 'batch reset restore'
          ? (o.status || 'unknown') + ' · ' + (o.outcomes || []).length + ' target(s)' + (o.error ? ' · ' + o.error : '')
          : r.kind === 'interrupted page review'
          ? (o.status || 'unknown') + (o.reason ? ' · ' + o.reason : '') + ' · earlier request outcome remains unknown'
          : r.kind === 'failed page deletion'
          ? (o.status || 'unknown') + (o.reason ? ' · ' + o.reason : '') + (o.backupId ? ' · backup saved' : '')
          : r.kind === 'result email chunk'
            ? 'Sent ' + (o.sent || 0) + ' · failed ' + (o.failed || 0) + ' · remaining ' + (o.remaining || 0) + (o.finalStatusSaved === false ? ' · workbook status not saved: check Sent folder before retry' : '')
            : 'Updated ' + (o.updated || 0) + ' · created ' + (o.created || 0) + ' · unchanged ' + (o.unchanged || 0) + ' · errors ' + (o.errors || 0) + ' · remaining ' + (o.remaining || 0) + (o.qr ? ' · QR generated ' + o.qr : '') + (o.qrErrors ? ' · QR needs review ' + o.qrErrors : '');
        var exceptions = (b.skipped || []).map(function (e) { return '<li>Row ' + esc(e.row) + ' ' + esc(e.name) + ': ' + esc(e.reason || 'review before updating') + '</li>'; }).join('');
        var qrErrors = (o.results || []).filter(function (e) { return e.qrError; }).map(function (e) { return '<li>' + esc(e.name || e.email || ('Row ' + e.row)) + ': QR needs review — ' + esc(e.qrError) + '</li>'; }).join('');
        return '<tr><td>' + esc(r.startedAt) + '<div class="bl-sub">' + esc(r.kind) + ' · ' + esc(r.program || 'all programs') + ' / ' + esc(r.batch || 'all batches') + '</div></td><td>' + esc(before) + '</td><td>' + esc(after) + '</td><td>' + (exceptions ? '<details><summary>' + (b.skipped || []).length + ' skipped — view reasons</summary><ul>' + exceptions + '</ul></details>' : '') + (qrErrors ? '<ul>' + qrErrors + '</ul>' : '') + (exceptions || qrErrors ? '' : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function batchRunSummaries(list) {
    var runs = list && list.runSummaries || [];
    if (!runs.length) return '<p class="hint">No consolidated Phase 3 runs yet. Older runs remain in request history below.</p>';
    return '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Started / scope</th><th>Status</th><th>Known outcomes</th><th>Student outcomes / initial skips</th></tr></thead><tbody>' + runs.map(function (r) {
      var c = r.counts || {};
      var results = (r.results || []).map(function (x) { return '<li>' + esc(x.name || x.email || ('Row ' + x.row)) + ': ' + esc(x.status || 'unknown') + (x.error ? ' — ' + esc(x.error) : '') + (x.qrOnly ? ' · QR only' : '') + (x.qrCreated ? ' · QR generated' : x.qrVerified ? ' · QR verified' : '') + (x.qrError ? ' · QR needs review — ' + esc(x.qrError) : '') + '</li>'; }).join('');
      var skipped = (r.initialSkipped || []).map(function (x) { return '<li>' + esc(x.name || ('Row ' + x.row)) + ': ' + esc(x.reason || 'review') + '</li>'; }).join('');
      var uncertain = (r.uncertain || []).map(function (x) { return '<li>' + esc(x.name || ('Row ' + x.row)) + ': ' + esc(x.reason) + '</li>'; }).join('');
      return '<tr><td>' + esc(r.startedAt) + '<div class="bl-sub">' + esc(r.program) + ' · Batch ' + esc(r.batch) + '</div></td><td>' + esc(r.state) + '<div class="bl-sub">' + r.chunks + ' saved request(s)' + (r.remaining == null ? ' · remaining unknown' : ' · ' + r.remaining + ' remaining') + '</div></td>' +
        '<td>Updated ' + (c.updated || 0) + ' · created ' + (c.created || 0) + ' · unchanged ' + (c.unchanged || 0) + ' · errors ' + (c.errors || 0) + (c.published ? ' · published ' + c.published : '') + (c.qr ? ' · QR generated ' + c.qr : '') + (c.qrErrors ? ' · QR needs review ' + c.qrErrors : '') + '</td><td><details><summary>View recorded details</summary><strong>Request outcomes</strong><ul>' + (results || '<li>None recorded</li>') + '</ul><strong>Uncertain requests</strong><ul>' + (uncertain || '<li>None recorded</li>') + '</ul><strong>Initial skipped snapshot' + (r.initialSkippedComplete ? '' : ' (first request missing)') + '</strong><ul>' + (skipped || '<li>None recorded</li>') + '</ul></details></td></tr>';
    }).join('') + '</tbody></table></div>';
  }

  /* Read-only dashboard: counts are reconstructed from workbook records, not
     the transient preview. They are not a replacement for the final preview. */
  function batchDashboard() {
    var list = state.intakeList;
    var groups = list && list.batches || [];
    var content = !list ? '<p class="hint">Loading workbook records…</p>' : !groups.length
      ? '<p class="hint">No saved batches found.</p>'
      : '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Program / batch</th><th>Phase 1 · List / pages / QR</th><th>Phase 2 · Results / email</th><th>Phase 3 · Blogger / posters</th></tr></thead><tbody>' +
        groups.map(function (g) {
          return '<tr><td><strong>' + esc(g.program || '—') + '</strong><div class="bl-sub">Batch ' + esc(g.batch || '—') + '</div></td>' +
            '<td>' + g.total + ' students · ' + g.withPage + ' pages · ' + g.withQr + ' QR<div class="bl-sub">' + (g.blocked || 0) + ' list blocked</div></td>' +
            '<td>' + (g.resulted || 0) + ' with result · ' + (g.passed || 0) + ' passed · ' + (g.failed || 0) + ' failed<div class="bl-sub">' + (g.emailSent || 0) + ' email marked sent · ' + (g.emailReview || 0) + ' error / sending</div></td>' +
            '<td>' + (g.phase3Updated || 0) + ' recorded updated<div class="bl-sub">' + (g.missingPoster || 0) + ' passed without poster link</div></td></tr>';
        }).join('') + '</tbody></table></div>';
    return '<div class="card"><div class="card-header"><h3>Batch dashboard</h3><div class="card-actions"><button class="btn-sm" data-act="intake-refresh"' + disabled() + '>Refresh</button></div></div>' +
      '<div class="card-body"><p class="hint">Saved workbook status by program and batch. Counts are a snapshot of current records, not a send/update approval or historical run summary. Preview each phase for ready, skipped, held and inaccessible posters.</p>' + content + '<h4>Consolidated Phase 3 runs</h4><p class="hint">Summaries are reconstructed from saved requests; incomplete or uncertain requests require review. Skips are the first request’s snapshot, not added repeatedly.</p>' + batchRunSummaries(list) + '<h4>Saved run history</h4><p class="hint">Each row is one server request, not necessarily the whole batch. An interrupted request requires review before retrying.</p>' + runHistory(list) + '</div></div>';
  }

  function resetApply(restore) {
    var scope = phaseTwoScope(), p = state.batchResetPreview, b = state.batchResetBackup, v = state.batchResetVerification;
    if (!scope || !p || !b || !v || !v.restoreVerified || !p.scope || p.scope.program !== scope.program || p.scope.batch !== scope.batch || !b.scope || b.scope.program !== scope.program || b.scope.batch !== scope.batch) return null;
    var keys = (b.targets || []).filter(function (t) { return state.batchResetSelected[t.key] && (v.current || []).some(function (c) { return c.key === t.key && c.state === (restore ? 'empty' : 'unchanged'); }); }).map(function (t) { return t.key; });
    if (!keys.length || !p.fingerprint || !ask((restore ? 'Restore ' : 'Clear ') + keys.length + ' exact selected records for ' + scope.program + ' · Batch ' + scope.batch + '? ' + (restore ? 'Only empty or unchanged targets can be restored.' : 'This clears only the selected records; external Blogger pages, QR/poster files, shared rows and delivery history are preserved.'))) return null;
    state.batchResetPreview = null; state.batchResetVerification = null; state.batchResetOutcome = null;
    return call({action:restore ? 'batch_reset_restore' : 'batch_reset_confirm', program:scope.program, batch:scope.batch, backupId:b.backupId, fingerprint:p.fingerprint, targets:keys, confirm:true}, {quiet:true}).then(function (r) { if (r) state.batchResetOutcome = {...r, scope:scope}; paint(); return r; });
  }

  function resetInventoryCard() {
    var scope = phaseTwoScope(), preview = state.batchResetPreview, backup = state.batchResetBackup, verification = state.batchResetVerification, outcome = state.batchResetOutcome;
    if (!scope || !scope.program || !scope.batch) return '<div class="card"><div class="card-body"><p>Choose a program and batch in Phase 3 to inventory a possible reset.</p></div></div>';
    if (preview && (!preview.scope || preview.scope.program !== scope.program || preview.scope.batch !== scope.batch)) preview = null;
    if (backup && (!backup.scope || backup.scope.program !== scope.program || backup.scope.batch !== scope.batch)) backup = null;
    if (verification && (!verification.scope || verification.scope.program !== scope.program || verification.scope.batch !== scope.batch)) verification = null;
    if (outcome && (!outcome.scope || outcome.scope.program !== scope.program || outcome.scope.batch !== scope.batch)) outcome = null;
    var counts = preview && preview.counts || {}, targets = preview && preview.targets || [];
    var selected = targets.filter(function (t) { return state.batchResetSelected[t.key]; });
    var verifiedTargets = backup && backup.targets || [];
    return '<div class="card"><div class="card-header"><h3>Fresh-start inventory · ' + esc(scope.program) + ' · Batch ' + esc(scope.batch) + '</h3></div><div class="card-body">' +
      '<p class="hint">Read-only inventory. No backup or reset is performed by inventory. Backup and restore verification are separate from clearing exact records. This does not authorize deleting pages or QR files.</p>' +
      '<button class="btn-sm" data-act="batch-reset-preview"' + disabled() + '>Review records before reset</button>' +
      (preview ? '<p>Roster: ' + esc(counts.roster) + ' · results: ' + esc(counts.withResults) + ' · page references: ' + esc(counts.withPage) + ' · QR references: ' + esc(counts.withQr) + ' · uncertain email statuses: ' + esc(counts.uncertainEmail) + '</p><p>Matching page-list records: ' + esc(counts.matchingPageListRecords) + ' · update records: ' + esc(counts.matchingUpdateRecords) + ' · saved result links: ' + esc(counts.matchingResultLinks) + ' · matching legacy email log entries: ' + esc(counts.matchingLegacyEmailLog) + ' · same students in other batches: ' + esc(counts.sameStudentOtherBatchRows) + ' · independent batch saved: ' + (counts.independentBatchPresent ? 'yes' : 'no') + '</p><p class="hint">' + esc(preview.note) + '</p><div style="max-height:300px;overflow:auto"><ul>' + (preview.rows || []).map(function (r) { return '<li>' + esc(r.fullName || r.email) + ' · ' + esc(r.result || 'no result') + ' · page ' + esc(r.pageId || 'none') + ' · QR ' + esc(r.qrFileId || 'none') + ' · email ' + esc(r.emailStatus || 'blank') + '</li>'; }).join('') + '</ul></div>' + (targets.length ? '<h4>Exact deletion candidates (nothing selected by default)</h4><ul>' + targets.map(function (t) { return '<li><label><input type="checkbox" data-change="batch-reset-target" data-key="' + esc(t.key) + '"' + (state.batchResetSelected[t.key] ? ' checked' : '') + '> ' + esc(t.label) + '</label></li>'; }).join('') + '</ul><p>' + selected.length + ' selected. Shared rows and delivery history are references only and are never cleared.</p>' : '<p>No exact batch-owned deletion candidates found.</p>') + (selected.length && preview.fingerprint ? '<button class="btn-sm" data-act="batch-reset-backup"' + disabled() + '>Back up selected records (no clearing)</button>' : '') : '') +
      (backup ? '<h4>Scoped backup</h4><p>' + esc(backup.backupId) + ' · ' + verifiedTargets.length + ' targets · ' + esc(backup.note) + '</p><button class="btn-sm" data-act="batch-reset-verify"' + disabled() + '>Verify backup and restore inputs (read only)</button>' : '') +
      (verification ? '<p>' + esc(verification.note) + '</p><ul>' + (verification.current || []).map(function (c) { return '<li>' + esc(c.label) + ': ' + esc(c.state) + '</li>'; }).join('') + '</ul>' + (verification.restoreVerified && preview && preview.fingerprint && (verification.current || []).every(function (c) { return c.state === 'unchanged'; }) ? '<button class="btn-sm" data-act="batch-reset-confirm"' + disabled() + '>Separately confirm clearing these exact records</button>' : '') + (verification.restoreVerified && preview && preview.fingerprint && (verification.current || []).some(function (c) { return c.state === 'empty'; }) ? '<button class="btn-sm" data-act="batch-reset-restore"' + disabled() + '>Restore empty selected records from verified backup</button>' : '') : '') +
      (outcome ? '<h4>Reset outcome</h4><p>' + esc(outcome.note) + '</p><ul>' + (outcome.outcomes || []).map(function (o) { return '<li>' + esc(o.key) + ': ' + esc(o.status) + '</li>'; }).join('') + '</ul>' : '') + '</div></div>';
  }

  function failedPagesCard() {
    var scope = phaseTwoScope();
    var review = state.failedPagesReview;
    if (!scope || !scope.program || !scope.batch) return '<div class="card"><div class="card-body"><p>Choose a program and batch in Phase 3 first.</p><button class="btn-sm" data-act="phase" data-phase="3">Go to Phase 3</button></div></div>';
    if (review && (!review.scope || review.scope.program !== scope.program || review.scope.batch !== scope.batch)) review = null;
    var rows = review ? state.failedPagesAll : [];
    var selected = rows.filter(function (r) { return r.status === "verified_for_delete" && !state.failedPagesExcluded[String(r.row)]; });
    var table = rows.map(function (r) {
      var eligible = r.status === "verified_for_delete";
      var check = eligible ? '<input type="checkbox" aria-label="Include ' + esc(r.fullName || r.email) + '" data-change="failed-delete-select" data-row="' + Number(r.row) + '"' + (state.failedPagesExcluded[String(r.row)] ? '' : ' checked') + '>' : '—';
      var qrButton = Number.isInteger(Number(r.row)) && Number(r.row) >= 2 ? '<br><button class="btn-sm" data-act="failed-qr-check" data-row="' + Number(r.row) + '"' + disabled() + '>Review QR</button>' : '';
      return '<tr><td>' + check + '</td><td>' + esc(r.fullName || r.email || '—') + '<div class="bl-sub">' + esc(r.email || '') + '</div></td><td>' + esc(r.result) + ' · ' + esc(r.grade || '—') + '</td><td>' + esc(r.title || '—') + (r.url ? '<div>' + link(r.url, 'View page') + '</div>' : '') + '</td><td>' + esc(r.reason) + qrButton + '</td></tr>';
    }).join('');
    var outcomes = state.failedDeleteResults;
    if (outcomes && (!outcomes.scope || outcomes.scope.program !== scope.program || outcomes.scope.batch !== scope.batch)) outcomes = null;
    var out = outcomes ? '<h4>Deletion outcomes</h4><ul>' + outcomes.rows.map(function (r) { return '<li>' + esc(r.name || ('Row ' + r.row)) + ': ' + esc(r.status) + (r.reason ? ' — ' + esc(r.reason) : '') + '</li>'; }).join('') + '</ul>' : '';
    var qr = state.failedQrReview, qrOutcome = state.failedQrOutcome, qrInspection = state.failedQrInspection;
    if (qr && (!qr.scope || qr.scope.program !== scope.program || qr.scope.batch !== scope.batch)) qr = null;
    if (qrOutcome && (!qrOutcome.scope || qrOutcome.scope.program !== scope.program || qrOutcome.scope.batch !== scope.batch)) qrOutcome = null;
    if (qrInspection && (!qrInspection.scope || qrInspection.scope.program !== scope.program || qrInspection.scope.batch !== scope.batch)) qrInspection = null;
    var qrInfo = qr ? '<h4>Failed student QR · separate review</h4><p>' + esc(qr.student && qr.student.fullName || '') + ' · ' + esc(qr.status) + ' · ' + esc(qr.fileName || '') + '</p><p>' + esc((qr.reasons || []).join('; ')) + '</p><p class="hint">' + esc(qr.note) + '</p>' + (qr.imageScanned ? '<p>Scanned target: ' + esc(qr.scannedTarget) + '</p>' : '') + (qr.status === 'candidate_only' && qr.fingerprint && qr.fileId ? '<button class="btn-sm" data-act="failed-qr-trash"' + disabled() + '>Separately confirm trash for this one QR file</button>' : '') + (qr.qrStatus === 'REVIEW - QR trash in progress' ? '<button class="btn-sm" data-act="failed-qr-inspect"' + disabled() + '>Inspect interrupted QR in Drive</button>' : '') : '<p class="hint">Use Review QR for a read-only check. No file is changed until separate per-file confirmation.</p>';
    if (qrInspection) qrInfo += '<h4>Interrupted QR inspection</h4><p>' + esc(qrInspection.note) + '</p><p>Drive: ' + esc(qrInspection.drive ? (qrInspection.drive.trashed ? 'TRASHED' : 'ACTIVE') : 'not verified') + '</p>' + (qrInspection.eligibleForResolution ? '<button class="btn-sm" data-act="failed-qr-reconcile"' + disabled() + '>Confirm current Drive state and clear QR REVIEW</button>' : '');
    if (qrOutcome) qrInfo += '<p>QR outcome: ' + esc(qrOutcome.status) + ' · ' + esc(qrOutcome.reason || qrOutcome.note || '') + '</p>';
    return '<div class="card"><div class="card-header"><h3>Failed results · ' + esc(scope.program) + ' · Batch ' + esc(scope.batch) + '</h3><div class="card-actions">' +
      '<button class="btn-sm" data-act="failed-pages-check" data-offset="0"' + disabled() + '>Check pages</button>' +
      (review && review.remaining ? '<button class="btn-sm" data-act="failed-pages-check" data-offset="' + Number(review.nextOffset) + '"' + disabled() + '>Next 20</button>' : '') +
      (review && review.complete && selected.length ? '<button class="btn-sm" data-act="failed-delete-selected"' + disabled() + '>Delete ' + selected.length + ' verified failed page(s)</button>' : '') +
      '</div></div><div class="card-body"><p class="hint">Check every page before selecting deletion. Only rows with uniquely verified result, student, program and page evidence can be selected. Page deletion never deletes a QR; QR trash is separate, per file, and can affect printed codes. The original page URL may not be restorable. Each selected page is rechecked and backed up; uncertain outcomes stop the run.</p>' +
      (review ? '<p>Reviewed ' + rows.length + ' of ' + review.total + ' failed results; ' + review.remaining + ' remain. ' + selected.length + ' selected for deletion.</p>' : '<p>Press Check pages to inspect this batch.</p>') +
      (table ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Include</th><th>Student</th><th>Result / grade</th><th>Page</th><th>Review</th></tr></thead><tbody>' + table + '</tbody></table></div>' : '') + qrInfo + out + '</div></div>';
  }

  function pageLinkCard(preview) {
    var scope = preview && preview.scope || {};
    var selected = (preview && preview.items || []).find(function (i) { return Number(i.row) === Number(state.pageLinkRow) && i.action !== 'create' && (i.issues || []).indexOf("missing_page") >= 0; });
    var result = state.pageLinkPreview;
    if (!selected || !scope.program || !scope.batch) return '<p class="hint">Select a missing-page row below. A saved certificate number and matching page details are required; uncertain matches stay for manual review.</p>';
    if (result && (!result.student || Number(result.student.row) !== Number(selected.row) || !result.scope || result.scope.program !== scope.program || result.scope.batch !== scope.batch || !result.page || result.page.url !== state.pageLinkUrl.trim())) result = null;
    return '<div class="card bl-confirm"><div class="card-header"><h4>Link existing page · ' + esc(selected.fullName || selected.email) + '</h4></div><div class="card-body">' +
      '<label class="bl-field bl-field-wide"><span>Existing Blogger page URL</span><input class="bl-input" data-input="page-link-url" value="' + esc(state.pageLinkUrl) + '" placeholder="https://www.acti-passers.com/p/..."></label>' +
      '<button class="btn-sm" data-act="page-link-preview"' + disabled() + '>Verify page</button>' +
      (result ? '<p>Verified against saved student and certificate: ' + esc(result.student.fullName) + ' · ' + esc(result.certificateNumber) + ' · ' + esc(result.page.title) + ' · ' + link(result.page.url, 'View page') + '</p>' +
        '<button class="btn-sm teal" data-act="page-link-confirm"' + disabled() + '>Confirm page link</button>' : '') +
      '<p class="hint">Linking records the page ID and URL only. It does not update Blogger, publish a page, or change any QR. Preview Phase 3 again afterwards.</p></div></div>';
  }

  function interruptedCard(preview) {
    var selected = (preview.items || []).find(function (i) { return Number(i.row) === Number(state.interruptedRow) && (i.issues || []).indexOf("interrupted") >= 0; });
    if (!selected) return '<p class="hint">Select an interrupted student to inspect their authenticated Blogger page. Nothing is changed.</p>';
    var result = state.interruptedInspection;
    if (result && (!result.student || Number(result.student.row) !== Number(selected.row) || !result.scope ||
        result.scope.program !== preview.scope.program || result.scope.batch !== preview.scope.batch ||
        !result.page || result.page.url !== state.interruptedUrl.trim())) result = null;
    var checks = result ? Object.keys(result.checks || {}).map(function (key) { return '<li>' + esc(key) + ': ' + esc(result.checks[key]) + '</li>'; }).join('') : '';
    return '<div class="card bl-confirm"><div class="card-header"><h4>Inspect interrupted page · ' + esc(selected.fullName || selected.email) + '</h4></div><div class="card-body">' +
      '<label class="bl-field bl-field-wide"><span>Existing Blogger page URL</span><input class="bl-input" data-input="interrupted-url" value="' + esc(state.interruptedUrl) + '" placeholder="https://www.acti-passers.com/p/..."></label>' +
      '<button class="btn-sm" data-act="interrupted-inspect"' + disabled() + '>Inspect authenticated page</button>' +
      (result ? '<p>' + esc(result.page.title) + ' · ' + link(result.page.url, 'View page') + '</p><ul>' + checks + '</ul><p>' + esc(result.note) + '</p>' +
        (result.eligibleForResolution && result.fingerprint ? '<button class="btn-sm teal" data-act="interrupted-resolve"' + disabled() + '>Confirm verified page and clear REVIEW</button>' : '<p>REVIEW cannot be cleared through this check while fields or identity need attention.</p>') : '') +
      '<p class="hint">Inspection is read only. Resolution requires all checks and confirmation; it changes the roster marker only. The earlier request outcome remains unknown, and no QR is changed.</p></div></div>';
  }

  /* Review categories show the most recent scoped preview only. This is not
     a verified batch audit: skipped and interrupted work must remain visible. */
  function reviewCenter() {
    var panes = [["overview", "Overview"], ["ready", "Ready to update"], ["skipped", "All skipped"], ["poster", "No poster"],
      ["missing-page", "Missing page / QR"], ["match", "Page match / duplicates"], ["details", "Incomplete details"],
      ["interrupted", "Interrupted / failed"], ["failed", "Failed students’ pages"], ["current", "Verified current"], ["history", "Run history"]];
    var nav = '<div class="bl-subtabs" role="tablist" aria-label="Review and Fix">' + panes.map(function (p) {
      return '<button class="bl-subtab' + (state.reviewPane === p[0] ? ' active' : '') + '" data-act="review-pane" data-pane="' + p[0] + '" role="tab" aria-selected="' + (state.reviewPane === p[0] ? 'true' : 'false') + '">' + esc(p[1]) + '</button>';
    }).join('') + '</div>';
    if (state.phaseThreePane === 'upload-pages') return sharedPageReview(nav);
    if (state.reviewPane === "overview") return nav + batchDashboard() + resetInventoryCard();
    if (state.reviewPane === "history") return nav + batchDashboard();
    if (state.reviewPane === "failed") return nav + failedPagesCard();
    var preview = state.blogger && state.blogger.dryRun && !state.bloggerPreviewStale ? state.blogger : null;
    if (!preview) return nav + '<div class="card"><div class="card-body"><p>Choose a program and batch in Phase 3 and press Preview for With Phase 1. This view only shows that preview; it does not scan all batches or verify old history.</p><p class="hint">For live pages without Phase 1, use Without Phase 1 · Shared link and press Check shared page list, then continue to Phase 3.5 to update ready pages and review reasons for anything not updated.</p><button class="btn-sm" data-act="phase" data-phase="3"' + disabled() + '>Go to Phase 3</button> <button class="btn-sm" data-act="phase" data-phase="3" data-path="upload-pages"' + disabled() + '>Go to shared page list</button></div></div>';
    var items = (preview.items || []).filter(function (item) {
      var issues = item.issues || [];
      if (state.reviewPane === "ready") return item.action === "update" || item.action === "create";
      if (state.reviewPane === "skipped") return item.action === "skip";
      if (state.reviewPane === "poster") return issues.indexOf("no_poster") >= 0;
      if (state.reviewPane === "missing-page") return issues.indexOf("missing_page") >= 0 || issues.indexOf("missing_qr") >= 0 || issues.indexOf("qr_mismatch") >= 0 || issues.indexOf('qr_review') >= 0;
      if (state.reviewPane === "match") return issues.indexOf("page_match") >= 0;
      if (state.reviewPane === "details") return issues.indexOf("missing_details") >= 0;
      if (state.reviewPane === "interrupted") return issues.indexOf("interrupted") >= 0 || issues.indexOf("page_read_failed") >= 0 || issues.indexOf('qr_review') >= 0;
      if (state.reviewPane === "current") return issues.indexOf("already_current") >= 0;
      return false;
    });
    var rows = items.map(function (item) { return '<tr><td>' + (state.reviewPane === "ready" && item.pictureUrl ? zoomFace(item.pictureUrl, item.fullName || 'Student poster') : '') + esc(item.fullName || item.email || '—') + '</td><td>' + esc(item.title || '—') + '</td><td>' + esc(item.qrOnly ? 'QR only' : item.action || '—') + '</td><td>' + esc((item.notes || []).join('; ') || '—') + (state.reviewPane === "missing-page" && (item.issues || []).indexOf("missing_page") >= 0 ? (item.action === 'create' ? ' <button class="btn-sm teal" data-act="phase" data-phase="3" data-step="3">Review and create in Phase 3</button>' : ' <button class="btn-sm" data-act="page-link-select" data-row="' + Number(item.row) + '">Link existing page</button>') : '') + (state.reviewPane === "missing-page" && item.qrOnly ? ' <button class="btn-sm teal" data-act="phase" data-phase="3" data-step="3">Review and generate QR in Phase 3</button>' : '') + (state.reviewPane === 'missing-page' && item.qrUrl ? ' ' + link(item.qrUrl, 'Inspect saved QR') : '') + (state.reviewPane === "interrupted" && (item.issues || []).indexOf("interrupted") >= 0 ? ' <button class="btn-sm" data-act="interrupted-select" data-row="' + Number(item.row) + '">Inspect page</button>' : '') + (state.reviewPane === "ready" && item.previewFingerprint ? ' <button class="btn-sm" data-act="pilot-toggle" data-row="' + Number(item.row) + '" aria-pressed="' + (state.bloggerPilotRows[item.row] ? 'true' : 'false') + '">' + (state.bloggerPilotRows[item.row] ? 'Remove from pilot' : 'Select for pilot') + '</button>' : '') + '</td></tr>'; }).join('');
    return nav + '<div class="card"><div class="card-header"><h3>Selected preview: ' + esc((preview.scope && preview.scope.program) || '—') + ' · Batch ' + esc((preview.scope && preview.scope.batch) || '—') + '</h3></div><div class="card-body"><p class="hint">These categories are based on the latest preview, not a complete audit. Checks may stop at the first issue, so other issues can be hidden. Failed results do not establish a safe page match or authorize deletion. Always check All skipped and saved run history. A missing row does not prove the page is resolved. For Update All, return to Phase 3 and review the complete preview.</p>' +
      (state.reviewPane === "missing-page" ? '<p class="hint">Eligible missing pages can be created after preview and confirmation. Saved workbook status and target alone do not verify the Drive file or scan the QR; eligible missing QR references are checked in the complete Drive folder and matching images are scanned to the exact page URL and preserved. Saved mismatches and prior QR review states are not overwritten. Linking a page does not create or alter a QR.</p>' + pageLinkCard(preview) : '') +
      (state.reviewPane === "interrupted" ? interruptedCard(preview) : '') +
      (state.reviewPane === "current" ? '<p class="hint">These pages matched the checked fields at preview time; this is not proof that earlier issues were resolved or that the page has not changed since. For recorded outcomes, see Run history.</p>' : '') +
      (state.reviewPane === "ready" ? '<p class="hint">Ready includes page updates, missing page + QR creation and QR-only work. Optional pilot: first review each student’s poster and full page details in the Phase 3 preview, then select exactly 2 or 3 ready students here. The pilot writes only those selected rows; a fresh preview and confirmation are required.</p><button class="btn-sm" data-act="pilot-run"' + disabled() + '>Update selected pilot students</button>' : '') +
      (rows ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>Page title</th><th>Action</th><th>Review notes</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p>No matching rows in the latest preview.</p>') + '</div></div>';
  }

  function intakeTab() {
    var phasePage = state.phase === 1 ? phaseOne()
      : state.phase === 2 ? phaseTwo()
      : state.phase === 3 ? phaseThree()
      : state.phase === 3.5 ? reviewCenter()
      : phaseFour();
    var motion = state.phaseTransition ? " bl-page-enter-" + state.phaseTransition : "";
    return '<div class="bl-batch-work">' + phaseBar() +
      '<div class="bl-phase-page' + motion + '" data-phase="' + state.phase + '">' + phaseStepGuide() + phasePage + '</div></div>';
  }

  /* ---------- Email Templates ---------- */

  /* [key, label, width of the input] */
  var PROGRAM_FIELDS = [
    ["program", "Program", 80], ["programName", "Program name", 190], ["examName", "Exam name", 190], ["designation", "Designation", 150],
    ["institute", "Institute", 90], ["formsLink", "Forms link", 170], ["membershipEmail", "Membership e-mail", 160],
    ["applicationSubject", "Application subject", 160], ["fbGroupLink", "FB group link", 170]
  ];
  var INSTITUTE_FIELDS = [
    ["institute", "Institute", 80], ["instituteName", "Institute name", 250], ["bankName", "Bank name", 190],
    ["accountName", "Account name", 250], ["accountNumber", "Account number", 120]
  ];
  var EMAIL_RESULTS = ["PASSED", "FAILED"];

  function emailsLoad(preview) {
    if (!deps.api.bloggerEmails) return Promise.resolve(null);
    state.emailsLoading = true;
    paint();
    return deps.api.bloggerEmails().then(function (res) {
      state.emailsLoading = false;
      state.emails = res;
      var codes = ((res && res.programs) || []).map(function (p) { return p.program; });
      if (codes.indexOf(state.emailProgram) < 0) state.emailProgram = codes[0] || "";
      state.emailPreview = null;
      paint();
      return preview && state.tab === "emails" ? emailPreviewRun() : res;
    }).catch(function (e) {
      state.emailsLoading = false;
      state.notice = { text: message(e), error: true };
      paint();
      return null;
    });
  }

  /* The text typed on the page for one result, or what is in the box. */
  function emailDraft(result) {
    return state.emailDraft[result] || { subject: val("blEmailSubject" + result), body: val("blEmailBody" + result) };
  }

  function emailPreviewRun() {
    if (!state.emails || !state.emailProgram) return null;
    var drafts = {};
    EMAIL_RESULTS.forEach(function (result) { drafts[result] = emailDraft(result); });
    return call({
      action: "email_preview", program: state.emailProgram,
      name: state.emailName, grade: state.emailGrade, examDate: state.emailExamDate, drafts: drafts
    }, { into: "emailPreview", quiet: true });
  }

  function emailPlaceholderHelp() {
    var groups = [["student", "Student"], ["result", "Result"], ["program", "Program"], ["institute", "Institute"]];
    var list = (state.emails && state.emails.placeholders) || [];
    return groups.map(function (g) {
      var names = list.filter(function (p) { return p.group === g[0]; }).map(function (p) {
        return "<code>[" + esc(p.name) + "]</code>" + (p.optional ? " <span class=\"bl-muted\">(optional)</span>" : "");
      });
      return names.length ? "<div><strong>" + g[1] + ":</strong> " + names.join(" ") + "</div>" : "";
    }).join("");
  }

  function emailTemplateCard() {
    var t = (state.emails && state.emails.template) || {};
    var blocks = EMAIL_RESULTS.map(function (result) {
      var row = t[result.toLowerCase()] || {};
      var draft = state.emailDraft[result];
      return '<div class="bl-email-edit"><h4>' + result + "</h4>" +
        '<label class="bl-label" for="blEmailSubject' + result + '">Subject</label>' +
        '<input class="bl-input bl-wide" id="blEmailSubject' + result + '" data-input="email-draft" data-result="' + result + '" value="' + esc(draft ? draft.subject : row.subject) + '">' +
        '<label class="bl-label" for="blEmailBody' + result + '">Message</label>' +
        '<textarea class="bl-textarea" id="blEmailBody' + result + '" data-input="email-draft" data-result="' + result + '" rows="18" spellcheck="false">' + esc(draft ? draft.body : row.body) + "</textarea>" +
        '<div class="card-actions" style="margin-top:8px;">' +
        '<button class="btn-sm teal" data-act="email-template-save" data-result="' + result + '"' + disabled() + ">Save the " + result + " template</button>" +
        '<button class="btn-sm" id="blEmailUndo' + result + '" data-act="email-template-undo" data-result="' + result + '"' +
          (draft ? "" : ' style="display:none"') + ">Undo my changes</button>" +
        "</div></div>";
    }).join("");
    return '<div class="card"><div class="card-header"><h3>One template for every program</h3>' +
      '<div class="card-actions"><button class="btn-sm" data-act="emails-refresh"' + disabled() + ">" + (state.emailsLoading ? "Loading…" : "Refresh") + "</button></div></div>" +
      '<div class="card-body"><p class="hint">The same PASSED e-mail and the same FAILED e-mail are sent to every program, including CTP. These templates are saved in Control Center, not read from a linked template sheet. ' +
      "What changes from program to program, and from institute to institute, is written in square brackets and taken from the two tables below. " +
      "A line that uses <code>[FB Group]</code>, and the lines after it up to the next blank line, are left out when the program has no Facebook group. " +
      "Nothing is sent from this tab.</p>" +
      '<div class="bl-panel-note">' + emailPlaceholderHelp() + "</div>" +
      '<div class="bl-grid" style="margin-top:12px;">' + blocks + "</div></div></div>";
  }

  function emailPreviewBox(result) {
    var r = state.emailPreview && state.emailPreview[result.toLowerCase()];
    if (!r) return "<div><h4>" + result + '</h4><p class="hint">Press Preview to see the e-mail of the chosen program.</p></div>';
    var chips = (r.missing || []).map(function (m) { return '<span class="bl-chip bl-chip-warn">[' + esc(m) + "] has no value</span>"; }).join("") +
      (r.unknown || []).map(function (m) { return '<span class="bl-chip bl-chip-warn">[' + esc(m) + "] is not a placeholder</span>"; }).join("");
    return "<div><h4>" + result + "</h4>" +
      (chips ? '<div class="bl-chips">' + chips + "</div>" : "") +
      '<div class="bl-email-subject">' + esc(r.subject) + '</div><pre class="bl-email">' + esc(r.body) + "</pre></div>";
  }

  function emailPreviewCard() {
    var programs = (state.emails && state.emails.programs) || [];
    return '<div class="card"><div class="card-header"><h3>Preview</h3>' +
      '<div class="card-actions"><button class="btn-sm teal" data-act="email-preview"' + disabled() + ">Preview</button></div></div>" +
      '<div class="card-body"><div class="bl-inline">' +
      '<select class="bl-input" data-change="email-program">' +
      programs.map(function (p) {
        return '<option value="' + esc(p.program) + '"' + (p.program === state.emailProgram ? " selected" : "") + ">" + esc(p.program) + "</option>";
      }).join("") + "</select>" +
      '<input class="bl-input" data-input="email-name" value="' + esc(state.emailName) + '" placeholder="Name">' +
      '<input class="bl-input" data-input="email-grade" value="' + esc(state.emailGrade) + '" placeholder="Grade">' +
      '<input class="bl-input" data-input="email-examdate" value="' + esc(state.emailExamDate) + '" placeholder="Exam date">' +
      "</div>" +
      '<p class="hint">The e-mail a student of the chosen program would receive. The text you typed above is used even when it is not saved yet.</p>' +
      '<div class="bl-grid">' + emailPreviewBox("PASSED") + emailPreviewBox("FAILED") + "</div></div></div>";
  }

  function emailCell(value, isLink) {
    if (!value) return '<span class="bl-muted">—</span>';
    return isLink && /^https?:\/\//i.test(value) ? link(value, value) : esc(value);
  }

  function emailInstituteSelect(id, current) {
    var list = (state.emails && state.emails.institutes) || [];
    var codes = list.map(function (i) { return i.institute; });
    if (current && codes.indexOf(current) < 0) codes.push(current);
    return '<select class="bl-input" id="' + id + '"><option value="">—</option>' +
      codes.map(function (c) { return '<option value="' + esc(c) + '"' + (c === current ? " selected" : "") + ">" + esc(c) + "</option>"; }).join("") + "</select>";
  }

  function emailEditCells(fields, prefix, row, isNew, withInstitutes) {
    return fields.map(function (f) {
      var id = prefix + f[0];
      if (withInstitutes && f[0] === "institute") return "<td>" + emailInstituteSelect(id, row[f[0]]) + "</td>";
      var locked = !isNew && (f[0] === "program" || f[0] === "institute");
      return '<td><input class="bl-input" style="width:' + f[2] + 'px" id="' + id + '" value="' + esc(row[f[0]] || "") + '"' + (locked ? " readonly" : "") + "></td>";
    }).join("");
  }

  function emailProgramsCard() {
    var programs = (state.emails && state.emails.programs) || [];
    var rows = programs.map(function (p) {
      if (state.emailEditProgram === p.program) {
        return '<tr class="bl-editing">' + emailEditCells(PROGRAM_FIELDS, "blEmailP_", p, false, true) +
          '<td class="bl-actions"><button class="btn-sm teal" data-act="email-program-save"' + disabled() + ">Save</button>" +
          '<button class="btn-sm" data-act="email-program-cancel">Cancel</button></td></tr>';
      }
      var institute = ((state.emails && state.emails.institutes) || []).filter(function (i) { return i.institute === p.institute; })[0];
      return "<tr>" + PROGRAM_FIELDS.map(function (f) {
        return "<td>" + emailCell(p[f[0]], f[0] === "formsLink" || f[0] === "fbGroupLink") + "</td>";
      }).join("") +
        '<td class="bl-actions">' +
        (institute || !p.institute ? "" : '<span class="badge badge-warning" title="This institute is not in the Institutes table">no institute</span> ') +
        '<button class="btn-sm" data-act="email-program-edit" data-program="' + esc(p.program) + '"' + (state.emailEditProgram || state.emailEditInstitute ? " disabled" : "") + ">Edit</button></td></tr>";
    }).join("");
    if (state.emailEditProgram === "+") {
      rows += '<tr class="bl-editing">' + emailEditCells(PROGRAM_FIELDS, "blEmailP_", {}, true, true) +
        '<td class="bl-actions"><button class="btn-sm teal" data-act="email-program-save"' + disabled() + ">Save</button>" +
        '<button class="btn-sm" data-act="email-program-cancel">Cancel</button></td></tr>';
    }
    return '<div class="card"><div class="card-header"><h3>Programs</h3>' +
      '<div class="card-actions"><button class="btn-sm" data-act="email-program-add"' + (state.emailEditProgram || state.emailEditInstitute ? " disabled" : "") + ">Add a program</button></div></div>" +
      '<div class="card-body"><p class="hint">What changes from program to program. The institute gives the name of the awarding body and the bank account.</p>' +
      '<div class="bl-wrap"><table class="bl-table"><thead><tr>' + PROGRAM_FIELDS.map(function (f) { return "<th>" + esc(f[1]) + "</th>"; }).join("") + "<th></th></tr></thead><tbody>" +
      rows + "</tbody></table></div></div></div>";
  }

  function emailInstitutesCard() {
    var institutes = (state.emails && state.emails.institutes) || [];
    var rows = institutes.map(function (i) {
      if (state.emailEditInstitute === i.institute) {
        return '<tr class="bl-editing">' + emailEditCells(INSTITUTE_FIELDS, "blEmailI_", i, false, false) +
          '<td class="bl-actions"><button class="btn-sm teal" data-act="email-institute-save"' + disabled() + ">Save</button>" +
          '<button class="btn-sm" data-act="email-institute-cancel">Cancel</button></td></tr>';
      }
      var used = ((state.emails && state.emails.programs) || []).filter(function (p) { return p.institute === i.institute; }).map(function (p) { return p.program; });
      return "<tr>" + INSTITUTE_FIELDS.map(function (f) { return "<td>" + emailCell(i[f[0]], false) + "</td>"; }).join("") +
        '<td class="bl-actions">' + (used.length ? '<span class="bl-sub">' + esc(used.join(", ")) + "</span> " : "") +
        '<button class="btn-sm" data-act="email-institute-edit" data-institute="' + esc(i.institute) + '"' + (state.emailEditProgram || state.emailEditInstitute ? " disabled" : "") + ">Edit</button></td></tr>";
    }).join("");
    if (state.emailEditInstitute === "+") {
      rows += '<tr class="bl-editing">' + emailEditCells(INSTITUTE_FIELDS, "blEmailI_", {}, true, false) +
        '<td class="bl-actions"><button class="btn-sm teal" data-act="email-institute-save"' + disabled() + ">Save</button>" +
        '<button class="btn-sm" data-act="email-institute-cancel">Cancel</button></td></tr>';
    }
    return '<div class="card"><div class="card-header"><h3>Institutes</h3>' +
      '<div class="card-actions"><button class="btn-sm" data-act="email-institute-add"' + (state.emailEditProgram || state.emailEditInstitute ? " disabled" : "") + ">Add an institute</button></div></div>" +
      '<div class="card-body"><p class="hint">The body that awards the designation, and the bank account the membership fee is paid to. Programs of the same institute share it.</p>' +
      '<div class="bl-wrap"><table class="bl-table"><thead><tr>' + INSTITUTE_FIELDS.map(function (f) { return "<th>" + esc(f[1]) + "</th>"; }).join("") + "<th>Programs</th></tr></thead><tbody>" +
      rows + "</tbody></table></div></div></div>";
  }

  function emailMissingCard() {
    var d = state.emails || {};
    var names = d.tabNames || {};
    var missing = ["template", "programs", "institutes"].filter(function (k) { return d.tabs && d.tabs[k] === false; })
      .map(function (k) { return names[k] || k; });
    if (!missing.length) return "";
    return '<div class="card bl-panel"><div class="card-body"><p><strong>The workbook has no ' + esc(missing.join(", ")) + " tab yet.</strong> " +
      "What is shown below is the standard text; it is written to the workbook when the tabs are created. A tab that already exists is never overwritten.</p>" +
      '<button class="btn-sm teal" data-act="email-setup"' + disabled() + ">Create the e-mail tabs</button></div></div>";
  }

  function emailsTab() {
    if (!state.emails) {
      return '<div class="card"><div class="card-body"><p class="hint">' +
        (state.emailsLoading ? "Reading the e-mail tabs of the workbook…" : "The e-mail tabs could not be read. Press Refresh.") + "</p>" +
        '<button class="btn-sm" data-act="emails-refresh"' + disabled() + ">Refresh</button></div></div>";
    }
    return emailMissingCard() + emailTemplateCard() + emailPreviewCard() + emailProgramsCard() + emailInstitutesCard();
  }

  /* ---------- what the buttons do ---------- */

  var ACTIONS = {
    tab: function (el) {
      state.tab = el.getAttribute("data-tab") || "overview";
      state.notice = null;
      paint();
      if (state.tab === "intake" && state.intakeList === null) return intakeLoad();
      if (state.tab === "intake" && state.phase === 4 && state.certScopes === null) return ACTIONS["cert-scopes"]();
      if (state.tab === "emails" && state.emails === null) return emailsLoad(true);
      if (state.tab === "pages" && state.backups === null) return backupsLoad();
      return null;
    },
    "interrupted-select": function (el) {
      state.interruptedRow = Number(el.getAttribute("data-row")) || 0;
      state.interruptedUrl = "";
      state.interruptedInspection = null;
      paint();
      return null;
    },
    "interrupted-inspect": function () {
      var preview = state.blogger, scope = preview && preview.scope;
      if (!preview || state.bloggerPreviewStale || !scope || !state.interruptedRow || !state.interruptedUrl.trim()) return null;
      var item = (preview.items || []).find(function (i) { return Number(i.row) === Number(state.interruptedRow) && (i.issues || []).indexOf("interrupted") >= 0; });
      if (!item) return null;
      state.interruptedInspection = null;
      return call({ action: "interrupted_page_inspect", program: scope.program, batch: scope.batch, row: state.interruptedRow, url: state.interruptedUrl.trim() },
        { into: "interruptedInspection", toast: "Page inspected. REVIEW and history were not changed." });
    },
    "interrupted-resolve": function () {
      var preview = state.blogger, scope = preview && preview.scope, verified = state.interruptedInspection;
      if (!preview || state.bloggerPreviewStale || !scope || !verified || !verified.eligibleForResolution || !verified.fingerprint ||
          !verified.student || Number(verified.student.row) !== Number(state.interruptedRow) || !verified.page ||
          verified.page.url !== state.interruptedUrl.trim() || !verified.scope || verified.scope.program !== scope.program || verified.scope.batch !== scope.batch) return null;
      if (!ask("Clear REVIEW for " + (verified.student.fullName || "this student") + " after verifying the current page? This does not prove the earlier request completed and does not change Blogger or the QR.")) return null;
      return call({ action: "interrupted_page_resolve", program: scope.program, batch: scope.batch, row: state.interruptedRow,
        url: state.interruptedUrl.trim(), fingerprint: verified.fingerprint, confirm: true }, { toast: "REVIEW resolved. The earlier request outcome remains unknown." }).then(function (res) {
          // A failed response may follow a successful workbook write. Never
          // offer a retry from the old inspection; force a fresh preview.
          state.interruptedInspection = null; state.bloggerPreviewStale = true; paint();
          return res;
        });
    },
    "page-link-select": function (el) {
      state.pageLinkRow = Number(el.getAttribute("data-row")) || 0;
      state.pageLinkUrl = "";
      state.pageLinkPreview = null;
      paint();
      return null;
    },
    "page-link-preview": function () {
      var preview = state.blogger, scope = preview && preview.scope;
      if (!preview || state.bloggerPreviewStale || !scope || !state.pageLinkRow || !state.pageLinkUrl.trim()) return null;
      state.pageLinkPreview = null;
      return call({ action: "page_link_preview", program: scope.program, batch: scope.batch, row: state.pageLinkRow, url: state.pageLinkUrl.trim() },
        { into: "pageLinkPreview", toast: "Page checked. Nothing has been linked yet." });
    },
    "page-link-confirm": function () {
      var preview = state.blogger, scope = preview && preview.scope, verified = state.pageLinkPreview;
      if (!preview || state.bloggerPreviewStale || !scope || !verified || !verified.student || !verified.page ||
          Number(verified.student.row) !== Number(state.pageLinkRow) || verified.page.url !== state.pageLinkUrl.trim() ||
          !verified.scope || verified.scope.program !== scope.program || verified.scope.batch !== scope.batch) return null;
      if (!ask("Link the existing page for " + verified.student.fullName + " (" + scope.program + " · Batch " + scope.batch + ")? This does not change Blogger or the QR.")) return null;
      return call({ action: "page_link_confirm", program: scope.program, batch: scope.batch, row: state.pageLinkRow,
        url: state.pageLinkUrl.trim(), fingerprint: verified.fingerprint, confirm: true }, { toast: "Page link saved and read back. Preview Phase 3 again." }).then(function (res) {
          // A failed request may still have saved the roster link. Never retry
          // from the old preview; re-read the row before doing anything else.
          state.pageLinkPreview = null; state.bloggerPreviewStale = true; paint();
          return res;
        });
    },
    "batch-reset-preview": function () {
      var scope = phaseTwoScope();
      if (!scope || !scope.program || !scope.batch) return null;
      state.batchResetPreview = null; state.batchResetVerification = null;
      return call({action:'batch_reset_preview', program:scope.program, batch:scope.batch}, {quiet:true}).then(function (res) {
        var current = phaseTwoScope();
        if (res && res.scope && current && current.program === scope.program && current.batch === scope.batch && res.scope.program === scope.program && res.scope.batch === scope.batch) state.batchResetPreview = res;
        paint(); return res;
      });
    },
    "batch-reset-backup": function () {
      var p = state.batchResetPreview, scope = phaseTwoScope();
      var selected = p && (p.targets || []).filter(function (t) { return state.batchResetSelected[t.key]; }).map(function (t) { return t.key; }) || [];
      if (!p || !p.fingerprint || !scope || !p.scope || p.scope.program !== scope.program || p.scope.batch !== scope.batch || !selected.length) return null;
      if (!ask('Back up ' + selected.length + ' exact records for ' + scope.program + ' · Batch ' + scope.batch + '? This does not clear records or touch pages, QR or emails.')) return null;
      state.batchResetBackup = null; state.batchResetVerification = null;
      return call({action:'batch_reset_backup', program:scope.program, batch:scope.batch, fingerprint:p.fingerprint, targets:selected, confirm:true}, {quiet:true}).then(function (r) { if (r) state.batchResetBackup = {...r, scope:scope}; paint(); return r; });
    },
    "batch-reset-verify": function () {
      var scope = phaseTwoScope(), b = state.batchResetBackup;
      if (!scope || !b || !b.scope || b.scope.program !== scope.program || b.scope.batch !== scope.batch) return null;
      state.batchResetVerification = null;
      return call({action:'batch_reset_verify', program:scope.program, batch:scope.batch, backupId:b.backupId}, {quiet:true}).then(function (r) { if (r) state.batchResetVerification = {...r, scope:scope}; paint(); return r; });
    },
    "batch-reset-confirm": function () { return resetApply(false); },
    "batch-reset-restore": function () { return resetApply(true); },
    "failed-pages-check": function (el) {
      var scope = phaseTwoScope(), offset = Number(el.getAttribute("data-offset")) || 0;
      if (!scope || !scope.program || !scope.batch) return null;
      var previous = state.failedPagesReview;
      if (offset && (!previous || !previous.scope || previous.scope.program !== scope.program || previous.scope.batch !== scope.batch || Number(previous.nextOffset) !== offset)) return null;
      if (!offset) { state.failedPagesReview = null; state.failedQrReview = null; state.failedPagesAll = []; state.failedPagesExcluded = {}; state.failedDeleteResults = null; }
      return call({ action: "failed_pages_review", program: scope.program, batch: scope.batch, offset: offset }, { toast: "Failed-results review loaded. Nothing was deleted." }).then(function (res) {
        if (!res || !res.scope || res.scope.program !== scope.program || res.scope.batch !== scope.batch || Number(res.offset) !== offset || (offset && res.total !== previous.total)) {
          state.failedPagesReview = null; state.failedPagesAll = []; paint(); return null;
        }
        var combined = state.failedPagesAll.concat(res.rows || []);
        var keys = combined.map(function (r) { return String(r.row); });
        if (new Set(keys).size !== keys.length) { state.failedPagesReview = null; state.failedPagesAll = []; paint(); return null; }
        state.failedPagesAll = combined;
        state.failedPagesReview = { ...res, complete: res.remaining === 0 && combined.length === Number(res.total) };
        paint(); return res;
      });
    },
    "failed-qr-check": function (el) {
      var scope = phaseTwoScope(), row = Number(el.getAttribute('data-row'));
      var review = state.failedPagesReview;
      if (!scope || !review || !review.scope || review.scope.program !== scope.program || review.scope.batch !== scope.batch ||
          !state.failedPagesAll.some(function (r) { return Number(r.row) === row && r.result === 'FAILED'; })) return null;
      state.failedQrReview = null; state.failedQrOutcome = null; state.failedQrInspection = null;
      return call({action:'failed_qr_review', program:scope.program, batch:scope.batch, row:row}, {quiet:true}).then(function (res) {
        var current = phaseTwoScope();
        if (res && current && current.program === scope.program && current.batch === scope.batch) state.failedQrReview = {...res, scope:scope};
        paint(); return res;
      });
    },
    "failed-qr-trash": function () {
      var q = state.failedQrReview, scope = phaseTwoScope(), s = q && q.student;
      if (!q || !s || !q.scope || !scope || q.scope.program !== scope.program || q.scope.batch !== scope.batch || q.status !== 'candidate_only' || !q.fingerprint || !q.fileId) return null;
      if (!ask('Trash ONLY ' + q.fileName + ' for ' + (s.fullName || s.email) + ' (' + scope.program + ' · Batch ' + scope.batch + ')? Printed QR codes may be affected. This does not delete the Blogger page. Recovery from Drive trash is not guaranteed.')) return null;
      state.failedQrReview = null; state.failedQrOutcome = null; state.failedQrInspection = null;
      return call({action:'failed_qr_trash', program:scope.program, batch:scope.batch, row:s.row, fileId:q.fileId, fingerprint:q.fingerprint, confirmedCount:1, acceptPrintedRisk:true, confirm:true}, {quiet:true}).then(function (r) { if (r) state.failedQrOutcome = {...r, scope:scope}; paint(); return r; });
    },
    "failed-qr-inspect": function () {
      var q = state.failedQrReview, scope = phaseTwoScope(), s = q && q.student;
      if (!q || !s || !scope || !q.scope || q.scope.program !== scope.program || q.scope.batch !== scope.batch || q.qrStatus !== 'REVIEW - QR trash in progress') return null;
      state.failedQrInspection = null;
      return call({action:'failed_qr_inspect', program:scope.program, batch:scope.batch, row:s.row}, {quiet:true}).then(function (r) { if (r) state.failedQrInspection = r; paint(); return r; });
    },
    "failed-qr-reconcile": function () {
      var p = state.failedQrInspection, scope = phaseTwoScope(), s = p && p.student;
      if (!p || !s || !scope || !p.scope || p.scope.program !== scope.program || p.scope.batch !== scope.batch || !p.eligibleForResolution || !p.fingerprint) return null;
      if (!ask('Clear QR REVIEW for ' + (s.fullName || s.email) + ' based on the current Drive state? This does not prove the earlier request completed and does not change the Drive file.')) return null;
      state.failedQrInspection = null; state.failedQrReview = null;
      return call({action:'failed_qr_reconcile', program:scope.program, batch:scope.batch, row:s.row, fingerprint:p.fingerprint, confirm:true}, {quiet:true}).then(function (r) { if (r) state.failedQrOutcome = {...r,scope:scope}; paint(); return r; });
    },
    "failed-delete-selected": function () {
      var scope = phaseTwoScope(), review = state.failedPagesReview;
      if (!scope || !review || !review.complete || !review.scope || review.scope.program !== scope.program || review.scope.batch !== scope.batch) return null;
      var selected = state.failedPagesAll.filter(function (r) { return r.status === "verified_for_delete" && r.fingerprint && !state.failedPagesExcluded[String(r.row)]; });
      if (!selected.length || !ask("Delete " + selected.length + " verified failed page(s) for " + scope.program + " · Batch " + scope.batch + "? Each page is rechecked and backed up. The original URL may not be restorable. QR files are not deleted.")) return null;
      var report = state.failedPagesAll.filter(function (r) { return r.status !== "verified_for_delete" || state.failedPagesExcluded[String(r.row)]; }).map(function (r) {
        return { row: r.row, name: r.fullName, status: "skipped", reason: r.status === "verified_for_delete" ? "excluded" : r.reason };
      });
      state.failedPagesReview = null;
      state.failedDeleteResults = { scope: scope, rows: report };
      state.busy = true; state.notice = null; paint();
      function finish() {
        state.busy = false;
        state.notice = { text: "Deletion run stopped or finished. Review each outcome; uncertain pages must not be retried without reconciliation.", error: report.some(function (r) { return r.status === "uncertain"; }) };
        paint(); return null;
      }
      function step(index) {
        if (index >= selected.length) return Promise.resolve(finish());
        var item = selected[index];
        if (!ask("Delete the Blogger page for " + (item.fullName || item.email || ("row " + item.row)) + " (" + scope.program + " · Batch " + scope.batch + ")? The page will be backed up and rechecked; its URL may not be restorable. This does not delete the QR.")) {
          selected.slice(index).forEach(function (r) { report.push({ row:r.row, name:r.fullName, status:"not attempted", reason:"individual confirmation declined" }); });
          return Promise.resolve(finish());
        }
        return deps.api.bloggerAction({ action: "failed_page_delete", program: scope.program, batch: scope.batch, row: item.row,
          fingerprint: item.fingerprint, confirmedCount: selected.length, confirm: true }).then(function (res) {
          report.push({ row: item.row, name: item.fullName, status: res.status || "uncertain", reason: res.reason || "" });
          if (res.status === "uncertain" || !res.status) {
            selected.slice(index + 1).forEach(function (r) { report.push({ row: r.row, name: r.fullName, status: "not attempted", reason: "previous outcome uncertain" }); });
            return finish();
          }
          paint(); return step(index + 1);
        }).catch(function () {
          report.push({ row: item.row, name: item.fullName, status: "uncertain", reason: "response not received; check history and Blogger" });
          selected.slice(index + 1).forEach(function (r) { report.push({ row: r.row, name: r.fullName, status: "not attempted", reason: "previous outcome uncertain" }); });
          return finish();
        });
      }
      return step(0);
    },
    "review-pane": function (el) {
      var pane = el.getAttribute("data-pane") || "overview";
      if (["overview", "ready", "skipped", "poster", "missing-page", "match", "details", "interrupted", "failed", "current", "history"].indexOf(pane) < 0) return null;
      state.reviewPane = pane;
      paint();
      return null;
    },
    refresh: function () { return load(true); },
    back: function () { if (deps.back) deps.back(); },

    phase: function (el) {
      var wanted = Number(el.getAttribute("data-phase"));
      if (wanted === 2 && el.getAttribute("data-pane") === "existing") {
        state.phaseTwoPane = "existing";
        if (!state.existingProgram && state.pageListProgram) state.existingProgram = state.pageListProgram;
        if (!state.existingBatch && state.pageListBatch) state.existingBatch = state.pageListBatch;
      }
      if (wanted === 3 && el.getAttribute("data-path") === "upload-pages") {
        state.phaseThreePane = "upload-pages";
        syncExistingToPageList();
      }
      var moved = goPhase(el.getAttribute("data-phase"));
      if (wanted === 3 && el.getAttribute('data-step')) phaseThreeStepTo(el.getAttribute('data-step'));
      /* Step 4 needs to know which programs and batches the tab has, so its two
         lists are filled from the tab itself and nobody types "153" by hand. */
      if (state.phase === 4 && state.certScopes === null) return ACTIONS["cert-scopes"]();
      /* With Phase 1 opens with its answers already read. The shared-link pane
         instead waits for its own explicit Check; never run legacy reads there. */
      if (state.phase === 3 && state.tab === "intake" && state.phaseThreePane !== "upload-pages") return ACTIONS["phase3-load"]();
      return moved;
    },

    "phase3-path": function (el) {
      var independent = el.getAttribute('data-path') === 'upload-pages';
      state.phaseThreePane = independent ? 'upload-pages' : 'with-phase1';
      if (independent) syncExistingToPageList();
      paint();
    },
    "page-list-step": function (el) {
      var target = el.getAttribute('data-target');
      if (['blPageListLink','blPageListCheck','blPageListPreview'].indexOf(target) < 0) return null;
      var node = root && root.querySelector ? root.querySelector('#' + target) : null;
      if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({behavior:'smooth', block:'center'});
      if (target === 'blPageListLink' && node && typeof node.focus === 'function') node.focus();
      return null;
    },
    "page-list-programs": function () { state.pageListShowOtherPrograms = !state.pageListShowOtherPrograms; paint(); },
    "existing-page-preview": function () {
      var link = state.pageListLink.trim();
      if (!link || !state.pageListProgram || !state.pageListBatch) { state.notice = {text:'Paste the shared page-list link and choose the program and batch. File upload is not used here.', error:true}; paint(); return null; }
      var token = ++state.pageListRequest;
      state.pageListInspection = null; state.pageListChecking = true; state.pageListStale = !!state.pageListPreview;
      return call({...pageListPayload(), action:'existing_page_list_preview'}, {quiet:true, current:function () { return token === state.pageListRequest; }}).then(function (r) {
        if (token === state.pageListRequest) {
          state.pageListChecking = false;
          if (r) { state.pageListPreview = r; state.pageListStale = false; prunePageListCorrections(r.rows); pageListFreshRun(pageListAllRows(r)); }
        }
        paint(); return token === state.pageListRequest ? r : null;
      });
    },
    "existing-page-update": function (el) {
      var p = state.pageListPreview, address = String(el.getAttribute('data-email') || ''), key = String(el.getAttribute('data-row-key') || '');
      var row = p && (p.rows || []).find(function (r) { return r.email === address && (!key || pageListRowKey(r) === key) && (r.state === 'ready' || r.state === 'already_current') && r.fingerprint; });
      var old = row && pageListOutcome(row);
      if (state.busy || state.pageListStale || state.pageListChecking || !row || pageListFailed(row) || !pageListScopeMatches(p.scope) || old && (old.status === 'updated' || old.status === 'current' || old.status === 'failed')) return null;
      var linked = row.sourceEmail !== undefined ? row.sourceEmail : '';
      if (!ask((row.state === 'ready' ? 'Update the existing Blogger page for ' : 'Save the verified existing link for ') + (row.fullName || row.email) + '?\nPage ID: ' + row.pageId + '\nURL: ' + (row.url || '') + '\nSaved result email: ' + address + (row.emailCorrected ? '\nLinked email: ' + (linked || 'blank') : '') + '\nThis preserves the URL and does not create a page or QR. No email will be sent. ' + (row.state === 'ready' ? 'A verified backup is required before writing.' : 'The Blogger page is already current; no content change is needed.'))) return null;
      state.pageListInspection = null; state.pageListHistory = null;
      return updateExistingPageRows([row], false);
    },
    "existing-page-generate": function (el) {
      var p = state.pageListPreview, address = String(el.getAttribute('data-email') || ''), key = String(el.getAttribute('data-row-key') || '');
      var row = p && (p.generation || []).find(function (r) { return r.email === address && pageListRowKey(r) === key && r.state === 'ready' && r.fingerprint; });
      var old = row && pageListOutcome(row);
      if (state.busy || state.pageListStale || state.pageListChecking || !row || pageListFailed(row) || !pageListScopeMatches(p.scope) || old && (old.status === 'updated' || old.status === 'current' || old.status === 'failed' || old.status === 'partial')) return null;
      var action = row.action === 'qr' ? 'Generate the missing QR for the verified live page of ' : row.pageExists ? (row.needsUpdate ? 'Update the discovered Blogger page for ' : 'Save the verified page link for ') : 'Create a live Blogger page and its QR for ';
      if (!ask(action + (row.fullName || row.email) + '?\nSaved result email: ' + address + (row.pageId ? '\nPage ID: ' + row.pageId : '\nNo matching page was found in the complete Blogger listing.') + (row.url ? '\nURL: ' + row.url : '') + '\nNo email or roster will be changed. The action is rechecked and verified before it is recorded.')) return null;
      state.pageListInspection = null; state.pageListHistory = null;
      return updateExistingPageRows([row], false);
    },
    "existing-page-update-all": function () {
      var p = state.pageListPreview, rows = p && pageListReady(pageListAllRows(p)) || [];
      if (state.busy || state.pageListStale || state.pageListChecking || !rows.length || !pageListScopeMatches(p.scope)) return null;
      var create = rows.filter(function (r) { return r.generation && r.action === 'page' && !r.pageExists; }).length, qr = rows.filter(function (r) { return r.generation && r.action === 'qr'; }).length;
      if (!ask('Update all ' + rows.length + ' ready operations for ' + state.pageListProgram + ' · Batch ' + state.pageListBatch + '?\nOnly ready passers from this check will be processed, one at a time. Existing URLs are preserved; existing page updates require a verified backup.' + (create ? '\n' + create + ' missing live page(s) and their QR code(s) will be created.' : '') + (qr ? '\n' + qr + ' missing QR code(s) will be generated for verified existing pages.' : '') + '\nNo email or roster is changed. If one fails, remaining ready operations continue and every failure is listed.')) return null;
      state.pageListInspection = null; state.pageListHistory = null;
      return updateExistingPageRows(rows, true);
    },
    "page-list-next": function () {
      if (!state.pageListPreview || !pageListScopeMatches(state.pageListPreview.scope)) return null;
      state.reviewPane = pageListReady(pageListAllRows(state.pageListPreview)).length ? 'ready' : 'skipped';
      goPhase(3.5); return null;
    },
    "page-list-skipped": function () {
      state.reviewPane = 'skipped'; goPhase(3.5); return null;
    },
    "existing-page-history": function () {
      if (!state.pageListProgram || !state.pageListBatch) return null;
      return call({action:'existing_page_list_view', program:state.pageListProgram, batch:state.pageListBatch}, {into:'pageListHistory', quiet:true});
    },
    "existing-page-inspect": function (el) {
      var address = String(el.getAttribute('data-email') || '');
      if (!address || !state.pageListProgram || !state.pageListBatch) return null;
      state.pageListInspection = null;
      return call({action:'existing_page_list_inspect', program:state.pageListProgram, batch:state.pageListBatch, email:address}, {into:'pageListInspection', quiet:true});
    },
    "existing-page-reconcile": function () {
      var p = state.pageListInspection, r = p && p.record;
      if (!r || !p.eligibleForResolution || !p.fingerprint || !p.scope || p.scope.program !== state.pageListProgram || p.scope.batch !== state.pageListBatch) return null;
      if (!ask('Clear REVIEW for ' + (r.fullName || r.email) + ' after checking the current page? This does not prove the earlier request completed and does not change Blogger or QR.')) return null;
      state.pageListInspection = null; state.pageListPreview = null;
      return call({action:'existing_page_list_reconcile', program:p.scope.program, batch:p.scope.batch, email:r.email, fingerprint:p.fingerprint, confirm:true}, {quiet:true}).then(function (res) { if (res) state.notice = {text:res.note || 'REVIEW cleared after authenticated inspection.', error:false}; state.pageListHistory = null; paint(); return res; });
    },
    "phase2-pane": function (el) { state.phaseTwoPane = el.dataset.pane === 'existing' ? 'existing' : 'phase1'; paint(); },
    "existing-scope": function () { return requestExistingScope(state.existingLink.trim(), true); },
    "existing-preview": function () {
      if (!state.existingLink || !state.existingProgram || !state.existingBatch) { state.notice = { text: 'Enter the results link, then check the detected program and batch.', error: true }; paint(); return null; }
      state.existingPreviewStale = true;
      return call({...existingResultPayload(), action:'existing_results_preview'}, { into:'existingPreview', quiet:true }).then(function (r) { if (r && r.scope) { state.existingPreviewStale = false; if (Object.prototype.hasOwnProperty.call(r, 'savedBatch')) state.existingSaved = r.savedBatch || null; if (!state.existingProgramManual) state.existingProgram = r.scope.program || state.existingProgram; if (!state.existingBatchManual) state.existingBatch = r.scope.batch || state.existingBatch; syncExistingToPageList(); } paint(); return r; });
    },
    "existing-view": function () {
      if (!state.existingProgram || !state.existingBatch) { state.notice = { text:'Enter the program and batch.', error:true }; paint(); return null; }
      return call({ action:'existing_results_view', program:state.existingProgram, batch:state.existingBatch }, { quiet:true }).then(function (r) { state.existingSaved = r && r.batch || null; if (r && r.batch && r.batch.source && r.batch.source.link && !state.existingLink) { state.existingLink = r.batch.source.link; syncExistingToPageList(); } if (r && !r.batch) state.notice = {text:'No independent batch is saved for this scope.', error:false}; paint(); return r; });
    },
    "existing-result-use-email": function (el) {
      var key = String(el.getAttribute('data-row-key') || ''), email = String(el.getAttribute('data-email') || '');
      if (!key || !email) return null;
      existingResultDraft(key).email = email; state.existingPreviewStale = true; paint(); return null;
    },
    "existing-add-ready": function () {
      var p = state.existingPreview, saved = state.existingSaved;
      if (!p || !saved || state.existingPreviewStale) return null;
      var addresses = (saved.students || []).map(function (s) { return String(s.email || '').toLowerCase(); });
      var count = (p.students || []).filter(function (s) { return s.status === 'ready' && addresses.indexOf(String(s.email || '').toLowerCase()) < 0; }).length;
      if (!count || !ask('Add ' + count + ' newly ready student(s) to ' + p.scope.program + ' · Batch ' + p.scope.batch + '? Previously saved results will not be overwritten.')) return null;
      return call({...existingResultPayload(), action:'existing_results_add_ready', fingerprint:p.fingerprint, confirmCount:count, confirm:true}, {quiet:true}).then(function (r) { if (r && r.batch) { state.existingSaved = r.batch; state.existingPreview = null; state.existingPreviewStale = false; state.existingResultDrafts = {}; state.existingMail = null; state.notice = {text:'Newly ready results added and read back.', error:false}; } paint(); return r; });
    },
    "existing-phase3-review": function () {
      state.existingPhase3Review = null;
      return call({action:'existing_phase3_review', program:state.existingProgram, batch:state.existingBatch}, {into:'existingPhase3Review', quiet:true}).then(function (r) { paint(); return r; });
    },
    "existing-email-preview": function () {
      state.existingMail = null;
      return call({action:'existing_email_preview', program:state.existingProgram, batch:state.existingBatch}, {into:'existingMail', quiet:true}).then(function (r) { paint(); return r; });
    },
    "existing-review-sent": function (el) {
      var original = String(el.dataset.email || '');
      var s = state.existingMail && (state.existingMail.students || []).find(function (item) { return item.originalEmail === original; });
      var evidence = (state.existingCorrections[original] || {}).evidence || '';
      if (!s || evidence.trim().length < 20) { state.notice = {text:'Enter specific evidence from the sender mailbox (at least 20 characters).', error:true}; paint(); return null; }
      if (!ask('Did you personally check the sender mailbox and find evidence that the result email to ' + s.email + ' was sent? This records your attestation, not automated Gmail verification. No email will be sent.')) return null;
      return call({action:'existing_email_attest_sent', program:state.existingProgram, batch:state.existingBatch, originalEmail:original, fingerprint:s.fingerprint, evidence:evidence, checkedSender:true, confirm:true}, {quiet:true}).then(function (r) { if (r && r.attested) { state.existingMail = null; state.existingCorrections = {}; state.notice = {text:'Staff attestation saved. Refresh email review for history.', error:false}; } paint(); return r; });
    },
    "existing-review-nondelivery": function (el) {
      var original = String(el.dataset.email || '');
      var s = state.existingMail && (state.existingMail.students || []).find(function (item) { return item.originalEmail === original; });
      var evidence = (state.existingCorrections[original] || {}).evidence || '';
      if (!s || evidence.trim().length < 30) { state.notice = {text:'Describe positive evidence such as a hard bounce for this exact recipient and attempt (30 characters minimum).', error:true}; paint(); return null; }
      if (!ask('Did you personally find positive evidence that the message to ' + s.email + ' was NOT delivered, such as its specific hard bounce? A missing Sent item alone is not proof.')) return null;
      if (!ask('This is your attestation, NOT an automated Gmail check. If the evidence is wrong, a later retry may duplicate the email. Accept this risk and record the evidence? No email will be sent now.')) return null;
      return call({action:'existing_email_attest_nondelivery', program:state.existingProgram, batch:state.existingBatch, originalEmail:original, fingerprint:s.fingerprint, evidence:evidence, checkedBounce:true, acceptDuplicateRisk:true, confirm:true}, {quiet:true}).then(function (r) { if (r && r.attested) { state.existingMail = null; state.existingCorrections = {}; state.notice = {text:'Non-delivery attestation saved. Preview again; no email was sent.', error:false}; } paint(); return r; });
    },
    "existing-email-correct": function (el) {
      var original = String(el.dataset.email || '');
      var s = state.existingMail && (state.existingMail.students || []).find(function (item) { return item.originalEmail === original; });
      var edit = state.existingCorrections[original] || {};
      if (!s || !edit.address || !edit.reason) { state.notice = {text:'Enter the corrected address and how the identity was checked.', error:true}; paint(); return null; }
      if (!ask('Confirm ' + s.fullName + ': change recipient from ' + s.email + ' to ' + edit.address + '? Verify this address belongs to this student. No email will be sent now.')) return null;
      return call({action:'existing_email_correct', program:state.existingProgram, batch:state.existingBatch, originalEmail:original, correctedEmail:edit.address, reason:edit.reason, fingerprint:s.fingerprint, confirm:true}, {quiet:true}).then(function (r) { if (r && r.corrected) { state.existingMail = null; state.existingCorrections = {}; state.notice = {text:'Address saved and read back. Preview the email again before sending.', error:false}; } paint(); return r; });
    },
    "existing-email-send": function (el) {
      var address = String(el.dataset.email || '');
      var s = state.existingMail && (state.existingMail.students || []).find(function (item) { return item.email === address; });
      if (!s || ['ready','retry_ready'].indexOf(s.state) < 0) return null;
      if (s.state === 'retry_ready' && !ask('This is a RETRY after a staff-attested non-delivery. Control Center did not verify the evidence; a duplicate is possible. Continue?')) return null;
      if (!ask('Send the previewed ' + s.result + ' email to ' + s.fullName + ' at ' + s.email + '? Confirm the student, result and message first.')) return null;
      return call({action:'existing_email_send', program:state.existingProgram, batch:state.existingBatch, email:s.email, fingerprint:s.fingerprint, confirm:true, confirmRetry:s.state === 'retry_ready'}, {quiet:true}).then(function (r) {
        state.existingMail = null;
        if (r) state.notice = {text:r.sent ? 'Email sent and delivery recorded.' : 'Delivery uncertain. Do not retry; review sender and history.', error:!r.sent};
        paint(); return r;
      });
    },
    "existing-save": function () {
      var p = state.existingPreview;
      if (!p || !p.fingerprint || !p.ready || state.existingPreviewStale || state.existingSaved) return null;
      if (!ask('Save ' + p.ready + ' ready result(s) for ' + p.scope.program + ' · Batch ' + p.scope.batch + '? ' + p.held + ' held student(s) will not be saved as ready. No e-mails will be sent.')) return null;
      return call({...existingResultPayload(), action:'existing_results_save', fingerprint:p.fingerprint, confirmCount:p.ready, confirm:true}, {quiet:true}).then(function (r) { if (r && r.batch) { state.existingSaved = r.batch; state.existingPreview = null; state.existingPreviewStale = false; state.existingResultDrafts = {}; state.notice = {text:'Results saved and read back.', error:false}; } paint(); return r; });
    },
    "phase1-pane": function (el) {
      var pane = el.getAttribute("data-pane");
      if (["intake", "list", "pages", "titles"].indexOf(pane) < 0) return null;
      state.phaseOnePane = pane;
      paint();
      if (pane === "pages") return ACTIONS["batch-pages"]();
      if (pane === "list" && state.intakeList === null) return intakeLoad();
      return null;
    },
    "phase1-next-poster": function () {
      if (!state.intake || state.intake.dryRun) return null;
      state.phaseOnePane = "list";
      /* Clear the completed upload preview from Upload list after the explicit
         Next press. The saved workbook rows remain in For Poster. */
      state.intake = null;
      state.intakeFile = null;
      state.intakeEdits = {};
      state.intakeRemovedLines = {};
      state.intakeDownloadPreview = false;
      state.intakeOnlyBlocked = false;
      paint();
      if (state.intakeList === null) return intakeLoad();
      return null;
    },
    "intake-row-remove": function (el) { return intakeRemovePreviewRow(el.getAttribute("data-line")); },
    "gen-run": function (el) {
      var force = el.getAttribute("data-force") === "1";
      var scope = intakeBatchScope();
      if (!scope.program || !scope.batch) {
        toast("Choose or save one program and batch first. Nothing was changed.", "error");
        return null;
      }
      if (!ask((force ? "Make the titles and QR pictures again for " : "Make missing titles and QR pictures for ") +
        scope.program + " · Batch " + scope.batch + "? The QR images are saved in Drive.")) return null;
      return runLoop("batch_generate", { force: force, requirePage: true, program: scope.program, batch: scope.batch }, "gen", false, function (r) {
        var students = r.students || [];
        var saved = students.filter(function (x) { return x.status === "SAVED"; }).length;
        var failed = students.length - saved;
        return { text: students.length + " title(s): " + saved + " QR picture(s) saved" + (failed ? ", " + failed + " failed" : "") + ".", error: failed > 0 };
      });
    },
    /* Step 3: the posters of a batch, found by name in the folder of Drive. */
    /* The two panes of Phase 3. The list is read the first time it is opened,
       so the badge on the tab is right without a press of its own. */
    "phase3-step": function (el) {
      return phaseThreeStepTo(el.getAttribute("data-step"));
    },
    "phase3-options": function () {
      state.phaseThreeOptionsOpen = !state.phaseThreeOptionsOpen;
      paint();
    },
    /* Compatibility for older UI actions: the former work/missing panes now
       open the matching page of the guided Phase 3 flow. */
    "phase3-pane": function (el) {
      var pane = el.getAttribute("data-pane");
      if (pane !== "missing" && pane !== "work") return;
      return phaseThreeStepTo(pane === "missing" ? 2 : 1);
    },
    /* The two answers this phase needs are read once, when the phase opens:
       what is left to write, and who still has no poster. The staff should not
       have to press two buttons to find out where they are. */
    "phase3-load": function () {
      /* One after the other, not at once: both of them paint, and the busy
         flag of the first would swallow the second. */
      var first = !state.bloggerDetails ? ACTIONS["blogger-details"]() : null;
      return Promise.resolve(first).then(function () {
        return !state.posterBlanksLoaded ? ACTIONS["posters-blanks"]() : null;
      }).then(function () {
        return !state.noPages ? ACTIONS["blogger-no-pages"]() : null;
      }).then(function () {
        /* The list of the batch, read where it is used: it is the same read the
           values of the pages come from, and the slide shows it without a
           button of its own. Nothing is pressed, nothing is written. */
        var scope = phaseTwoScope();
        if (state.resultsView || !scope) return null;
        return call({ action: "results_view", program: scope.program, batch: scope.batch },
          { into: "resultsView", quiet: true }).then(function () { paint(); return null; });
      });
    },
    /* The batch is finished: this is the press that says so. It writes no page
       — it reads what is left, says it in one line, and only then calls the
       batch done. */
    "phase3-done": function () {
      state.notice = { text: "Use Preview to check every student in the selected program and batch; review skipped and missing items before calling it complete.", error: false };
      paint();
      return null;
    },
    "blogger-details-all": function () {
      state.showAllFields = !state.showAllFields;
      paint();
    },
    /* The grade, the password and the poster link of the passers of this
       program and batch, read from the same plan the run uses. */
    "blogger-details": function () {
      state.bloggerDetailsLoading = true;
      paint();
      return call({ action: "blogger_details", program: state.viewProgram, batch: state.viewBatch },
        { into: "bloggerDetails", quiet: true }).then(function (res) {
        state.bloggerDetailsLoading = false;
        paint();
        return res;
      });
    },
    /* The pages a batch already has, and the QR folder of the batch: read
       only, so the staff can look without pressing anything that writes. */
    "batch-pages": function () {
      var scope = intakeBatchScope();
      if (!scope.program || !scope.batch) {
        state.notice = { text: "Save or choose one program and batch first to read its pages.", error: true };
        paint();
        return null;
      }
      state.batchPagesLoading = true;
      paint();
      return call({ action: "blogger_pages_view", peek: true, program: scope.program, batch: scope.batch },
        { into: "batchPages", quiet: true }).then(function (res) {
        state.batchPagesLoading = false;
        paint();
        return res;
      });
    },
    /* Who of this batch has no page yet — read, never made. */
    "blogger-no-pages": function () {
      state.noPagesLoading = true;
      paint();
      return call({ action: "blogger_no_pages", program: state.viewProgram, batch: state.viewBatch },
        { into: "noPages", quiet: true }).then(function (res) {
        state.noPagesLoading = false;
        paint();
        return res;
      });
    },
    /* The press that makes them: a page and its QR picture per passer. The
       question names the count, so a batch of 300 is not made by a slip. */
    "blogger-make-pages": function () {
      var d = state.noPages || {};
      var count = d.noPage || 0;
      if (!count) return null;
      var withPoster = (d.rows || []).filter(function (r) { return r.poster === "ok"; }).length;
      if (!ask("Make " + count + " Blogger page(s) and their QR pictures for " +
        (d.program || "this program") + (d.batch ? " Batch " + d.batch : "") + "?" +
        (withPoster < count ? " " + (count - withPoster) + " of them have no poster: the 2x2 picture is used and they are written on No poster." : "") +
        " The pages go live as they are made.")) return null;
      state.makePagesRun = null;
      return call({ action: "blogger_make_pages", program: state.viewProgram, batch: state.viewBatch, confirm: true },
        { into: "makePagesRun", quiet: true }).then(function (res) {
        if (!res) return null;
        state.makePagesRun = res;
        state.noPages = null;
        state.bloggerDetails = null;
        var s = res.summary || {};
        var text = (s.created || 0) + " page(s) made" +
          ((s.published || 0) ? " and live" : "") +
          ((s.qr || 0) ? ", " + s.qr + " QR picture(s)" : "") +
          ((s.errors || 0) ? ", " + s.errors + " error(s)" : "") + ".";
        if (res.remaining) text += " " + res.remaining + " still to make: press again.";
        if (res.blanks && res.blanks.added) text += " " + res.blanks.added + " passer(s) whose picture is the 2x2 are on No poster.";
        toast(text, (s.errors || 0) > 0 ? "error" : "success");
        /* the three lists that the press changed are read again, one after
           the other: the names just given a page are gone from the first. */
        return ACTIONS["blogger-no-pages"]().then(function () {
          return ACTIONS["blogger-details"]();
        }).then(function () {
          return ACTIONS["posters-blanks"]();
        });
      });
    },
    /* Every page of a program, field by field. The program is the one on the
       screen; the batch is left out on purpose when every batch is asked for,
       because the owner's question is about the whole program. */
    "missing-run": function (allBatches) {
      var rows = [];
      var totals = { total: 0, checked: 0, updated: 0, notUpdated: 0, noPage: 0, unreadable: 0 };
      var byField = {};
      var byBatch = {};
      var closedFiles = [];
      /* The pages the workbook calls done and are not: their records have to
         travel with the answer, because the press that clears them names them. */
      var recordedPageIds = [];
      var cursor = 0;
      var step = function () {
        var payload = { action: "missing_fields", program: state.viewProgram, from: cursor };
        if (!allBatches && state.viewBatch) payload.batch = state.viewBatch;
        return call(payload, { quiet: true }).then(function (res) {
          if (!res) return null;
          rows = rows.concat(res.rows || []);
          totals.total = res.total || totals.total;
          totals.checked += res.checked || 0;
          totals.updated += res.updated || 0;
          totals.notUpdated += res.notUpdated || 0;
          totals.noPage += res.noPage || 0;
          totals.unreadable += res.unreadable || 0;
          Object.keys(res.byField || {}).forEach(function (k) {
            var seen = byField[k] || { label: res.byField[k].label, count: 0 };
            byField[k] = { label: seen.label, count: seen.count + (res.byField[k].count || 0) };
          });
          (res.closedFiles || []).forEach(function (id) {
            if (id && closedFiles.indexOf(id) < 0) closedFiles.push(id);
          });
          (res.recordedPageIds || []).forEach(function (id) {
            if (id && recordedPageIds.indexOf(id) < 0) recordedPageIds.push(id);
          });
          (res.byBatch || []).forEach(function (g) {
            var key = (g.program || "") + "|" + (g.batch || "");
            var merged = byBatch[key] || { program: g.program, batch: g.batch, pages: 0, updated: 0, notUpdated: 0, missingLabels: [] };
            merged.pages += g.pages || 0;
            merged.updated += g.updated || 0;
            merged.notUpdated += g.notUpdated || 0;
            (g.missingLabels || []).forEach(function (label) {
              if (merged.missingLabels.indexOf(label) < 0) merged.missingLabels.push(label);
            });
            byBatch[key] = merged;
          });
          state.missing = {
            program: res.program, batch: allBatches ? "" : res.batch,
            allBatches: allBatches, total: totals.total, checked: Math.min(totals.total || totals.checked, totals.checked),
            updated: totals.updated, notUpdated: totals.notUpdated, noPage: totals.noPage,
            unreadable: totals.unreadable, byField: byField,
            byBatch: Object.keys(byBatch).map(function (k) { return byBatch[k]; })
              .sort(function (a, b) { return (b.notUpdated || 0) - (a.notUpdated || 0); }),
            closed: (state.missing && state.missing.closed ? 0 : 0) +
              rows.filter(function (x) { return x.pictureClosed; }).length,
            closedFiles: closedFiles,
            recordedPageIds: recordedPageIds,
            recordedWrong: recordedPageIds.length,
            rows: rows,
            remaining: res.remaining, done: res.done, note: res.note
          };
          paint();
          if (!res.done && res.remaining > 0 && res.checked > 0 && res.nextFrom > cursor) {
            cursor = res.nextFrom;
            return step();
          }
          return state.missing;
        });
      };
      return step();
    },
    "missing-check": function () {
      if (!state.viewProgram) {
        state.notice = { text: "Choose the program first: the check reads the pages of that program.", error: true };
        paint();
        return null;
      }
      return ACTIONS["missing-run"](false).then(function (r) {
        if (!r) return null;
        state.notice = {
          text: r.notUpdated
            ? r.notUpdated + " of " + r.checked + " page(s) are missing something. " +
              Object.keys(r.byField).filter(function (k) { return r.byField[k].count; })
                .map(function (k) { return r.byField[k].label + ": " + r.byField[k].count; }).join(", ") +
              ". " + ((r.byBatch || []).filter(function (g) { return g.notUpdated; }).length === 1
                ? "Run Update Blogger (Preview first) on Batch " + esc((r.byBatch.find(function (g) { return g.notUpdated; }) || {}).batch) + "."
                : "Which batch is behind is in the list below: run Update Blogger (Preview first) for it.")
            : "Every page of this program is up to date: the photo, the password, the grade, the number, the name and the dates are on it.",
          error: false
        };
        paint();
        return r;
      });
    },
    "missing-all-batches": function () {
      if (!state.viewProgram) {
        state.notice = { text: "Choose the program first: the check reads the pages of that program.", error: true };
        paint();
        return null;
      }
      return ACTIONS["missing-run"](true).then(function (r) {
        if (!r) return null;
        state.notice = {
          text: "Read " + r.checked + " page(s) of " + (r.program || "this program") +
            ", every batch: " + r.notUpdated + " missing something, " + r.updated + " up to date" +
            (r.noPage ? ", " + r.noPage + " without a page" : "") + ".",
          error: false
        };
        paint();
        return r;
      });
    },
    /* The second half of the same read: the pictures on the pages are the
       right ones and only the file is closed, so nothing is rewritten — each
       file is opened to anyone with the link. */
    /* The sheet's "UPDATED" is what makes a page invisible to the next run.
       The pages were already read and each one said what it is missing, so
       this press does not guess: it names those pages, and only their rows. */
    "missing-clear-marks": function () {
      var r = state.missing || {};
      var ids = (r.recordedPageIds || []).slice();
      if (!ids.length) return null;
      if (!ask("Clear the UPDATED mark of " + ids.length + " page(s) whose page still misses something? " +
        "The rows are set back to NOT RUN so the next Preview names them; no page is rewritten.")) return null;
      return call({ action: "records_clear", pageIds: ids }, { quiet: true }).then(function (res) {
        if (!res) return null;
        state.notice = {
          text: res.cleared + " row(s) are marked NOT RUN again" +
            (ids.length > res.cleared ? " (" + (ids.length - res.cleared) + " had no row in the workbook)" : "") +
            ". Press Preview, then Update Blogger, for this batch — their pages will be written.",
          error: res.cleared ? false : true
        };
        /* The answer on the screen is now older than the workbook: the read is
           repeated by the staff, not guessed here. */
        state.missing = null;
        paint();
        return res;
      });
    },
    "missing-open": function () {
      var r = state.missing || {};
      var files = (r.closedFiles || []).slice();
      if (!files.length) return null;
      if (!ask("Open " + files.length + " picture(s) to anyone with the link? The pages themselves are not changed.")) return null;
      var opened = 0;
      var failed = [];
      var step = function () {
        return call({ action: "pictures_open", fileIds: files.slice(opened, opened + 20) }, { quiet: true })
          .then(function (res) {
            if (!res) return null;
            opened += (res.opened || []).length;
            failed = failed.concat(res.failed || []);
            if (opened < files.length && res.opened && res.opened.length) return step();
            return { opened: opened, failed: failed };
          });
      };
      return step().then(function (res) {
        if (!res) return null;
        state.notice = {
          text: res.opened + " picture(s) were opened" + (res.failed.length ? ", " + res.failed.length + " could not be: " + res.failed[0].why : "") +
            ". Open a page and press Ctrl+F5: the picture is the same file, so the page does not have to be updated again.",
          error: Boolean(res.failed.length)
        };
        /* The answer on the screen is now older than the files: what is
           closed is read again, by the staff, not guessed here. */
        state.missing = null;
        paint();
        return res;
      });
    },
    "posters-blanks-clear": function () {
      state.posterBlanks = null;
      state.posterBlanksLoaded = false;
      paint();
    },
    "posters-blanks": function () {
      state.posterBlanksLoading = true;
      paint();
      return call({ action: "posters_blanks" }, { into: "posterBlanks", quiet: true }).then(function (res) {
        state.posterBlanksLoading = false;
        state.posterBlanksLoaded = true;
        paint();
        return res;
      });
    },
    "posters-scan": function () {
      if (!state.posterFolder.trim()) {
        /* The message points at the field it is about, and the field is
           marked. A red banner with no field next to it is a riddle. */
        state.posterFolderMissing = true;
        state.notice = { text: "Paste the Google Drive link of the folder that holds the posters first — the box under “Find the posters in Drive”.", error: true };
        paint();
        return null;
      }
      state.posterFolderMissing = false;
      state.posterSkip = {};
      return call({
        action: "posters_scan", folderId: state.posterFolder.trim(),
        program: state.posterProgram.trim(), batch: state.posterBatch.trim()
      }, { into: "posterScan", toast: "The folder was read. Nothing is written until you save." });
    },

    "posters-save": function () {
      var r = state.posterScan;
      /* What is ticked is what is saved: a face the staff left unticked is a
         student who waits for a new upload, and no picture is written for
         them. */
      var picks = (r && (r.matches || [])).filter(function (m) { return !m.already && !state.posterSkip[m.row]; })
        .map(function (m) { return { row: m.row, fileId: m.fileId, posterUrl: m.posterUrl }; });
      if (!picks.length) {
        state.notice = { text: "Every poster the scan found is already saved.", error: false };
        paint();
        return null;
      }
      var missing = (r.missing || []).length;
      if (!ask("Save " + picks.length + " poster link(s)?" + (missing ? " " + missing + " passer(s) still have no poster and will be skipped." : ""))) return null;
      return call({ action: "posters_save", picks: picks }, { into: "posterSave", toast: picks.length + " poster link(s) saved." }).then(function (res) {
        if (!res) return res;
        state.posterScan = null;
        paint();
        /* The workbook and the blog are two places. Saving here puts the link
           in the tab; the page is written by the Blogger run, which shows what
           it will change first. The staff is told, not surprised. */
        var stale = (res.pageNeedsUpdate || []).length;
        if (stale) {
          state.notice = {
            text: picks.length + " poster link(s) saved. " + stale + " page(s) still show the old picture: run “Update Blogger” (Preview first) to put the new one on the page.",
            error: false
          };
          paint();
        }
        return res;
      });
    },
    "poster-save": function () {
      if (!state.posterFile) {
        state.notice = { text: "Choose the file with the poster links first.", error: true };
        paint();
        return null;
      }
      return call({ action: "batch_posters", file: state.posterFile }, { into: "posters", toast: "The poster links were saved." }).then(afterIntake);
    },
    /* Sliding a long card open or shut. It reads nothing and writes nothing;
       what the card shows is what the phase already read. */
    "fold": function (el) {
      var key = el.getAttribute("data-key") || "";
      if (!key) return;
      /* The arrow on the button says what the card is doing right now, so the
         press is always the other way — no second source of truth. */
      var open = el.getAttribute("aria-expanded") === "true";
      state.folds[key] = !open;
      paint();
    },

    /* A poster, big. Nothing is written by looking. */
    "poster-zoom": function (el) {
      state.posterZoom = { url: el.getAttribute("data-full-url") || el.getAttribute("data-url") || "", name: el.getAttribute("data-name") || "", original: el.getAttribute("data-original") || "" };
      paint();
    },
    "poster-zoom-close": function () {
      state.posterZoom = null;
      paint();
    },

    /* Save on a waiting line of the No poster tab. The line of the tab is sent,
       so the answer names the student that line holds — a link can never land
       on a neighbor because a line was blank. The list is read again, because
       the line has just stopped waiting.
       A link Drive will not open is a question, not a save: the same press
       sends acceptUnreadable and the link is written marked CHECK LINK. */
    "blank-link": function (el) {
      var line = Number(el.getAttribute("data-line"));
      var typed = val("blBlank" + line).trim();
      var refused = (state.blankUnreadable || {})[line] || "";
      /* The button says "Save anyway" only while the box still holds the very
         address that was refused: a different link pasted over it is a fresh
         question, not a yes to the old one. */
      var anyway = Boolean(refused) && typed === refused;
      var posterUrl = typed || refused;
      if (!posterUrl) {
        state.notice = { text: "Paste the Google Drive link of the poster first.", error: true };
        paint();
        return null;
      }
      var payload = { action: "posters_link", line: line, posterUrl: posterUrl };
      if (anyway) payload.acceptUnreadable = true;
      return call(payload, { toast: anyway ? "Saved, marked CHECK LINK." : "The poster was saved." }).then(function (res) {
        /* call() answers null after a failure and has already put the reason on
           the screen. A link Drive will not open is that same answer, kept so
           that "Save anyway" sends the very address that was refused. */
        if (!res) {
          if (/Drive did not open that file/.test(String(state.notice && state.notice.text || ""))) {
            state.blankUnreadable = state.blankUnreadable || {};
            state.blankUnreadable[line] = posterUrl;
            paint();
          }
          return null;
        }
        delete (state.blankUnreadable || {})[line];
        state.blankSaved = state.blankSaved || {};
        state.blankSaved[line] = {
          posterUrl: res.posterUrl || posterUrl,
          posterFileName: res.posterFileName || "",
          posterStatus: res.posterStatus || ""
        };
        var savedText = res.warning
          ? res.warning
          : (res.fullName ? res.fullName : "That student") + ": the poster is saved. " +
            "The page still shows the old picture — press Update Blogger (Preview first) to put this one on it.";
        return call({ action: "posters_blanks" }, { into: "posterBlanks", quiet: true }).then(function () {
          /* The notice survives the re-read; the quiet call clears it. */
          state.notice = { text: savedText, error: !!res.warning };
          paint();
          return res;
        });
      });
    },
    /* Clearing takes back the batch that was just saved or shown. The scope is
       never typed here: it is the one the save came back with. */
    "results-clear": function () {
      var saved = (state.results && state.results.scope) || {};
      var shown = state.resultsView || {};
      var program = state.resultsProgram || state.viewProgram || saved.program || shown.program || "";
      var batch = state.resultsBatch || state.viewBatch || saved.batch || shown.batch || "";
      var what = (program || batch) ? " of " + (program || "—") + " · Batch " + (batch || "—") : " of the chosen program and batch";
      if (!ask("Take the results" + what + " back, so that another link can be saved?")) return null;
      return call({ action: "results_clear", program: program, batch: batch, confirm: true }, { toast: "The results were cleared." })
        .then(function (res) {
          state.results = null;
          state.mail = null;
          state.mailSend = null;
          paint();
          return afterIntake(res);
        });
    },
    "cert-scopes": function () {
      return call({ action: "certificates_scopes" }, { into: "certScopes", quiet: true }).then(function (res) {
        state.certScopes = (res && res.scopes) || [];
        /* One read answers three cards: the certificate list, the results of
           the batch and the two dropdowns that choose it. */
        var scopes_ = (res && res.scopes) || [];
        var programs_ = (res && res.programs) || [];
        var batches_ = (res && res.batches) || [];
        /* A list that came back without its two plain lists still names them. */
        scopes_.forEach(function (s) {
          if (s.program && programs_.indexOf(s.program) < 0) programs_.push(s.program);
          if (s.batch && batches_.indexOf(s.batch) < 0) batches_.push(s.batch);
        });
        state.resultsScopes = { programs: programs_, batches: batches_ };
        if (!state.viewProgram && state.resultsScopes.programs.length === 1) state.viewProgram = state.resultsScopes.programs[0];
        if (!state.viewBatch && state.resultsScopes.batches.length === 1) state.viewBatch = state.resultsScopes.batches[0];
        paint();
        return res;
      });
    },
    /* The list of a batch, read from the tab: nothing is written, and the
       link the results came from is shown with them. */
    "cert-check": function () {
      return call({ action: "certificates_check", program: certProgram(), batch: certBatch() },
        { into: "cert", toast: "The details were read from step 2. Nothing was written." });
    },
    "results-view": function () {
      state.viewProgram = state.resultsProgram || state.viewProgram;
      state.viewBatch = state.resultsBatch || state.viewBatch;
      state.viewLoading = true;
      paint();
      return call({ action: "results_view", program: state.viewProgram, batch: state.viewBatch },
        { into: "resultsView", quiet: true }).then(function (r) {
        state.viewLoading = false;
        paint();
        return r;
      });
    },
    "results-link-check": function () {
      if (!state.resultsLink) {
        state.notice = { text: "Paste the Google Sheets or Drive link of the results first.", error: true };
        paint();
        return null;
      }
      return call({ action: "results_link_check", link: state.resultsLink }, { into: "linkCheck", quiet: true }).then(function (r) {
        /* The batch of the link is put in the two boxes, with the reason: the
           program of the link, or the one the workbook knows, and the batch
           number in the name of the file. A box already filled by a person is
           left alone. */
        var d = (r && r.detected) || {};
        if (d.program && !state.resultsProgram) state.resultsProgram = d.program;
        if (d.batch && !state.resultsBatch) state.resultsBatch = d.batch;
        if (d.from) {
          var pair = [state.resultsProgram, state.resultsBatch].filter(Boolean).join(" · Batch ");
          if (pair) toast("Read from " + d.from + ": " + pair + ".", "success");
        }
        paint();
        return r;
      });
    },
    /* The zero save the owner hit: the tab has nobody in that program and
       batch, so 237 results had nowhere to go. This press adds the students of
       the same link to that cohort and saves their results in one go — the
       same path as Save, with the seeding made explicit instead of hoped for. */
    "results-link-save-students": function () {
      if (!state.resultsLink) {
        state.notice = { text: "Paste the Google Sheets or Drive link of the results first.", error: true };
        paint();
        return null;
      }
      if (!state.resultsProgram || !state.resultsBatch) {
        state.notice = { text: "Choose one exact Program and Batch first, so the students are added under the right cohort.", error: true };
        paint();
        return null;
      }
      if (state.resultsMode === "all") { state.notice = { text: "Use results-only mode when importing missing students; absent students must not be marked failed.", error: true }; paint(); return null; }
      if (!ask("Add the students of this link to " + state.resultsProgram + " · Batch " + state.resultsBatch +
        " if they are missing, then save their results?")) return null;
      return call({ action: "results_link_save", link: state.resultsLink, program: state.resultsProgram, batch: state.resultsBatch, mode: state.resultsMode, importMissing: true },
        { into: "results", toast: "The students were added and the results saved." }).then(function (res) {
          state.linkCheck = null;
          if (res && res.scope) {
            state.viewProgram = res.scope.program || state.resultsProgram;
            state.viewBatch = res.scope.batch || state.resultsBatch;
            state.mailProgram = state.viewProgram;
            state.mailBatch = state.viewBatch;
            if (state.viewProgram) state.resultsProgram = state.viewProgram;
            if (state.viewBatch) state.resultsBatch = state.viewBatch;
          }
          paint();
          return afterIntake(res);
        });
    },
    "results-link-save": function () {
      if (!state.resultsLink) {
        state.notice = { text: "Paste the Google Sheets or Drive link of the results first.", error: true };
        paint();
        return null;
      }
      if (!state.resultsProgram || !state.resultsBatch) {
        state.notice = { text: "Choose one exact Program and Batch first.", error: true }; paint(); return null;
      }
      /* The results are written into the rows of the tab that already hold the
         students (Phase 1 made them): the RESULT, the GRADE and the certificate
         number. This is not the list of a new batch, so its name is not read
         out here: the server knows which tab holds the students and says so in
         its own answer. */
      if (state.resultsImportMissing && state.resultsMode === "all") { state.notice = { text: "Use results-only mode when importing missing students; absent students must not be marked failed.", error: true }; paint(); return null; }
      if (!ask("Save the results behind that link to the rows of the students in the workbook?" + (state.resultsImportMissing ? " Missing students with a unique registration match will be added; no pages or QR codes will be created." : ""))) return null;
      return call({ action: "results_link_save", link: state.resultsLink, program: state.resultsProgram, batch: state.resultsBatch, mode: state.resultsMode, importMissing: state.resultsImportMissing },
        { into: "results", toast: "The results were saved from the link." }).then(function (res) {
          state.linkCheck = null;
          /* What was just written is read back from the tab, once: the screen
             shows the batch as it is, not as the link said it would be. */
          if (res && res.scope) {
            state.viewProgram = res.scope.program || state.resultsProgram;
            state.viewBatch = res.scope.batch || state.resultsBatch;
            state.mailProgram = state.viewProgram;
            state.mailBatch = state.viewBatch;
            /* The boxes show the batch that was really saved, so the next press
               (clear, e-mails, the pages) speaks about the same batch. */
            if (state.viewProgram) state.resultsProgram = state.viewProgram;
            if (state.viewBatch) state.resultsBatch = state.viewBatch;
            if (res.detected && res.detected.from && (res.detected.program || res.detected.batch)) {
              toast("Saved as " + (state.viewProgram || "—") + " · Batch " + (state.viewBatch || "—") +
                " (read from " + res.detected.from + ").", "success");
            }
          }
          paint();
          /* The save answers with what it wrote, name by name. The two tables
             are read in Phase 3 and Phase 4, where they are used — not here,
             where the table of the same batch would be printed a second time
             under the press that had just made it. */
          return afterIntake(res);
        });
    },
    "cert-certificate": function () {
      return call({ action: "certificates_export", kind: "certificate", program: certProgram(), batch: certBatch() },
        { quiet: true }).then(function (res) { saveWorkbook(res); state.cert = res; toast("The certificate list was downloaded.", "success"); paint(); return res; });
    },
    "cert-membership": function () {
      return call({ action: "certificates_export", kind: "membership", program: certProgram(), batch: certBatch() },
        { quiet: true }).then(function (res) { saveWorkbook(res); state.cert = res; toast("The membership ID list was downloaded.", "success"); paint(); return res; });
    },
    "mail-scopes": function () {
      /* Two reads: who has a result, and the institute of each program (the
         bank account the second question reads back). Both are read-only. */
      var tabs = state.emails ? Promise.resolve(state.emails) : emailsLoad(true);
      return Promise.all([
        call({ action: "certificates_scopes" }, { into: "mailScopes", quiet: true }),
        tabs
      ]).then(function (all) {
        state.mailScopes = (all[0] && all[0].scopes) || [];
        paint();
        return all[0];
      });
    },
    /* Tick all / untick all: still a choice a person makes here, in the list,
       not a switch that is already on. */
    "fail-all": function () {
      var list = (state.mail && state.mail.failures) || [];
      var picks = {};
      list.forEach(function (f) { if (f.canSend) picks[String(f.row)] = true; });
      state.failPicks = picks;
      /* The answer is KEPT: the table stays on the screen with the new ticks,
         and the next "Preview the e-mails" reads the same list from the
         server again. Dropping it here would empty the very table the staff
         are looking at. */
      paint();
      return null;
    },
    "fail-none": function () {
      state.failPicks = {};
      paint();
      return null;
    },
    /* Load: what the tab really holds. A dropdown of nothing is worse than a
       text box, so the lists come from the workbook, not from the code. */
    "results-scopes": function () {
      return call({ action: "certificates_scopes" }, { quiet: true }).then(function (r) {
        state.resultsScopes = { programs: r.programs || [], batches: r.batches || [] };
        /* A tab that has no rows yet still names its programs; and a program
           with nothing chosen yet is chosen for you, because there is only one
           thing to choose. The staff press Load and the box is already right. */
        if (!state.resultsProgram && state.resultsScopes.programs.length === 1) {
          state.resultsProgram = state.resultsScopes.programs[0];
        }
        if (!state.resultsBatch && state.resultsScopes.batches.length === 1) {
          state.resultsBatch = state.resultsScopes.batches[0];
        }
        toast(r.empty
          ? "The tab has no students yet. The programs were read from the workbook's own tabs."
          : "The programs and batches of the tab are loaded.", "success");
        paint();
        return r;
      });
    },
    "mail-preview": function () {
      if (!state.mailProgram && !state.mailBatch) {
        state.notice = { text: "Choose the program and the batch these e-mails are for first.", error: true };
        paint();
        return null;
      }
      /* Read again with the ticks as they are now, and say the count out loud
         so the staff see what the next press would do before they press it. */
      var picked = failPickedRows();
      return call({ action: "results_email_preview", program: state.mailProgram, batch: state.mailBatch, resend: state.mailResend, sendFailedRows: picked },
        { into: "mail", quiet: true }).then(function (r) {
        if (picked.length) toast(picked.length + " failure(s) ticked: they go with the passers.", "success");
        return r;
      });
    },
    "mail-single-preview": function (el) {
      if (!state.mailProgram || !state.mailBatch) { state.notice = {text:'Choose the exact program and batch.', error:true}; paint(); return null; }
      var row = Number(el.getAttribute('data-row'));
      state.mailSingle = null; state.legacyMailEvidence = '';
      return call({action:'results_email_single_preview', program:state.mailProgram, batch:state.mailBatch, row:row}, {into:'mailSingle', quiet:true}).then(function (r) { paint(); return r; });
    },
    "mail-single-send": function () {
      var p = state.mailSingle, s = p && p.student;
      if (!s || (s.state !== 'ready' && s.state !== 'retry_ready')) return null;
      if (!ask((s.state === 'retry_ready' ? 'Retry only after positive non-delivery evidence; a duplicate is possible. ' : '') + 'Send the previewed ' + s.result + ' email ONLY to ' + s.fullName + ' at ' + s.email + ' for ' + p.scope.program + ' · Batch ' + p.scope.batch + '?')) return null;
      state.mailSingle = null; state.legacyMailEvidence = '';
      return call({action:'results_email_single_send', program:p.scope.program, batch:p.scope.batch, row:s.row, fingerprint:p.fingerprint, confirm:true, ...(s.state === 'retry_ready' ? {confirmRetry:true} : {})}, {into:'mailSend', quiet:true}).then(function (r) { state.mail = null; if (r) state.notice = {text:(r.sent || 0) + ' email(s) sent; review delivery history.', error:!!r.failed}; paint(); return r; });
    },
    "mail-single-reconcile": function (el) {
      var p = state.mailSingle, s = p && p.student, review = p && p.review, decision = String(el.getAttribute('data-decision') || '');
      if (!review || !review.canReconcile || !review.attemptFingerprint || !['sent','not_delivered'].includes(decision) || state.legacyMailEvidence.trim().length < (decision === 'sent' ? 20 : 30)) { state.notice = {text:'Enter positive recipient-specific evidence (20 characters for sent, 30 for non-delivery).', error:true}; paint(); return null; }
      if (!ask(decision === 'sent' ? 'Did you personally check the sender mailbox and find evidence that this exact recipient was sent the email? This is a staff attestation, not Gmail verification.' : 'Did you personally check positive evidence (such as a hard bounce) that this exact recipient did not receive this attempt? A later retry may duplicate a message.')) return null;
      state.mailSingle = null;
      return call({action:'results_email_single_reconcile', program:p.scope.program, batch:p.scope.batch, row:s.row, attemptFingerprint:review.attemptFingerprint, decision:decision, evidence:state.legacyMailEvidence, ...(decision === 'sent' ? {checkedSender:true} : {checkedBounce:true,acceptDuplicateRisk:true}), confirm:true}, {quiet:true}).then(function (r) { if (r) state.notice = {text:r.note || 'Staff evidence recorded; no email sent.', error:false}; state.legacyMailEvidence = ''; state.mail = null; paint(); return r; });
    },
    "mail-send": function () {
      if (!state.mailProgram && !state.mailBatch) {
        state.notice = { text: "Choose the program and the batch these e-mails are for first.", error: true };
        paint();
        return null;
      }
      if (!state.mail || !state.mail.ready) {
        state.notice = { text: "Preview the e-mails first: nothing is sent that has not been read.", error: true };
        paint();
        return null;
      }
      /* The first of the two questions. Nothing leaves this page until both
         are answered Yes; the batch and the bank are read back to the staff. */
      state.mailStep = 1;
      state.mailConfirmed = "";
      paint();
      return null;
    },
    "mail-no": function () {
      /* Nothing has been sent: the questions close and the dropdowns are
         still there to choose again. */
      state.mailStep = 0;
      state.mailConfirmed = "";
      paint();
      return null;
    },
    "mail-yes-batch": function () {
      if (state.mailStep !== 1) return null;
      state.mailStep = 2;
      paint();
      return null;
    },
    "mail-yes-bank": function () {
      if (state.mailStep !== 2) return null;
      var ready = state.mail ? state.mail.ready : 0;
      var approved = {};
      ((state.mail && state.mail.students) || []).forEach(function (student) {
        if (student.state === 'ready' && student.previewFingerprint) approved[String(student.row)] = student.previewFingerprint;
      });
      state.mailStep = 3;
      state.mailConfirmed = (state.mailProgram || "") + "|" + (state.mailBatch || "");
      paint();
      return runLoop("results_email_send", { program: state.mailProgram, batch: state.mailBatch, approved:approved, sendFailedRows: failPickedRows(), confirm: true }, "mailSend", false, function (r) {
        return {
          text: r.sent + " e-mail(s) sent" + (r.failed ? ", " + r.failed + " failed" : "") + (r.blocked ? ", " + r.blocked + " could not be sent" : "") + ".",
          error: r.failed > 0
        };
      });
    },
    /* Before the exam: the drafts. A preview first, because 300 pages is a lot
       of calls and the staff should see the names and the titles. */
    "blogger-prepare": function () {
      var c = state.blogger && state.blogger.counts;
      var what = c ? c.create + " page(s) would be made" : "the pages that are not there yet would be made";
      if (!ask("Prepare the pages as drafts: " + what + "? Nothing is published.")) return null;
      return runLoop("blogger_run", { prepare: true, publish: false, confirm: true }, "blogger", true, function (r) {
        var s = r.summary || {};
        return { text: s.created + " draft page(s) made, " + s.updated + " updated" + (s.errors ? ", " + s.errors + " failed" : "") + ".", error: s.errors > 0 };
      });
    },
    "blogger-preview": function () {
      var scope = phaseTwoScope();
      if (!scope || !scope.program || !scope.batch) {
        state.notice = { text: "Choose the program and batch under The results of this batch before previewing.", error: true }; paint(); return null;
      }
      state.bloggerPreviewStale = true;
      state.bloggerPilotRows = {};
      return call({ action: "blogger_preview", program: scope.program, batch: scope.batch, publish: state.bloggerPublish }, { into: "blogger", toast: "Preview ready. Nothing was changed." }).then(function (res) {
        var current = phaseTwoScope();
        if (res && current && current.program === scope.program && current.batch === scope.batch &&
            (!res.scope || (res.scope.program === scope.program && res.scope.batch === scope.batch))) state.bloggerPreviewStale = false;
        paint();
        return res;
      });
    },
    "pilot-toggle": function (el) {
      var row = Number(el.getAttribute("data-row"));
      var preview = state.blogger;
      var item = preview && (preview.items || []).find(function (x) { return Number(x.row) === row && (x.action === 'update' || x.action === 'create') && x.previewFingerprint; });
      if (state.bloggerPreviewStale || !preview || !preview.dryRun || !item) return null;
      if (state.bloggerPilotRows[row]) delete state.bloggerPilotRows[row];
      else if (Object.keys(state.bloggerPilotRows).length < 3) state.bloggerPilotRows[row] = true;
      else { state.notice = { text: "Select at most 3 students for a pilot.", error: true }; }
      paint(); return null;
    },
    "pilot-run": function () {
      var preview = state.blogger, scope = phaseTwoScope();
      if (state.bloggerPreviewStale || !preview || !preview.dryRun || !preview.scope || !scope ||
          preview.scope.program !== scope.program || preview.scope.batch !== scope.batch) {
        state.notice = { text: "Preview this program and batch again before a pilot.", error: true }; paint(); return null;
      }
      var selected = (preview.items || []).filter(function (x) { return state.bloggerPilotRows[x.row] && (x.action === 'update' || x.action === 'create') && x.previewFingerprint; });
      if (selected.length < 2 || selected.length > 3 || selected.length !== Object.keys(state.bloggerPilotRows).length) {
        state.notice = { text: "Select exactly 2 or 3 ready students from the current preview.", error: true }; paint(); return null;
      }
      var approved = {}, rows = selected.map(function (x) { approved[String(x.row)] = x.previewFingerprint; return Number(x.row); });
      var names = selected.map(function (x) { return x.fullName || x.email || ("row " + x.row); }).join(", ");
      var creates = selected.filter(function (x) { return x.action === 'create'; }).length;
      var qrOnly = selected.filter(function (x) { return x.qrOnly; }).length;
      if (!ask("Pilot update for " + scope.program + " · Batch " + scope.batch + ": " + selected.length + " students: " + names + ". Only these rows will be updated." + (creates ? ' ' + creates + ' missing page(s) and their QR will be created.' : '') + (qrOnly ? ' ' + qrOnly + ' QR-only operation(s).' : '') + (state.bloggerPublish ? (selected.length > qrOnly ? " Publishing is enabled." : " QR-only operations do not publish a page.") : " Nothing will be published.") + " Continue?")) return null;
      state.bloggerPilotRows = {};
      state.bloggerPreviewStale = true;
      return runLoop("blogger_run", { program: scope.program, batch: scope.batch, rows: rows, pilot: true, approved: approved, publish: state.bloggerPublish, confirm: true }, "blogger", true, function (r) {
        var s = r.summary || {};
        return { text: "Pilot: " + (s.created || 0) + " created, " + (s.updated || 0) + " updated, " + (s.errors || 0) + " errors" + (s.qrErrors ? ', ' + s.qrErrors + ' QR needs review' : '') + ". Review each result and history before continuing.", error: !!s.errors };
      });
    },
    "blogger-run": function () {
      if (state.bloggerPreviewStale) {
        state.notice = { text: "Press Preview first: it reads the pages and says what would change. It writes nothing.", error: true };
        paint();
        return null;
      }
      var scope = phaseTwoScope();
      if (!scope || !scope.program || !scope.batch) { state.bloggerPreviewStale = true; paint(); return null; }
      var c = state.blogger && state.blogger.counts || {};
      var items = (state.blogger && state.blogger.items) || [];
      var qrOnly = items.filter(function (item) { return item.action === 'update' && item.qrOnly && item.previewFingerprint; }).length;
      var what = (c.create || 0) + " missing page(s) and their QR created, " + (c.update || 0) + " updated" + (qrOnly ? ' (' + qrOnly + ' QR-only)' : '') + (c.delete ? ", " + c.delete + " deleted" : "");
      /* Publishing remains a separate, explicit choice; QR-only never publishes. */
      var publishable = (c.create || 0) + (c.update || 0) - qrOnly;
      var goesLive = state.bloggerPublish
        ? (publishable ? ' ' + publishable + ' page(s) go live.' : ' No page is published by these QR-only operations.')
        : " Nothing is published.";
      if (!ask("Update Blogger for " + scope.program + " · Batch " + scope.batch + ": " + what + "?" + goesLive)) return null;
      var approved = {};
      items.forEach(function (item) {
        if ((item.action === 'update' || item.action === 'create') && item.previewFingerprint) approved[String(item.row)] = item.previewFingerprint;
      });
      return runLoop("blogger_run", { program: scope.program, batch: scope.batch, approved: approved, publish: state.bloggerPublish, confirm: true }, "blogger", true, function (r) {
        var s = r.summary || {};
        /* The run has just said who it could not give a poster to. That is the
           list of this phase, so it is read again before the message is shown:
           the pane says "3 still waiting" with the names, not only a count of
           errors that is gone by the next screen. */
        var b = r.blanks || {};
        /* The list answers both questions at once: who it had to leave with the
           2x2, and whose wait is over because the poster reached the page. */
        var tail = b.added ? " " + b.added + " passer(s) whose picture was not updated are on No poster." : "";
        if (b.warning) tail += " Warning: " + b.warning;
        if (b.settled) tail += " " + b.settled + " line(s) left the No poster list: the poster is on the page.";
        /* The list is marked for a fresh read, not read here: the pane reads it
           the moment it is opened, so a run does not put a second request in
           the middle of its own answer. */
        state.posterBlanksLoaded = false;
        /* and so is the list of the passers with no page: a run may have made
           some of them, and the card must not name them again. */
        state.noPages = null;
        state.makePagesRun = null;
        /* The pages have just been written, so what they said a moment ago is
           no longer true: "now: NORJANAH B. B. ALIMODING" stayed on the screen
           after the run that put "NORJANAH B. ALIMODING" on the page. The
           card is read again on the next look, and the Preview is asked for
           again, because this run was the last thing that read them. */
        state.bloggerDetails = null;
        state.bloggerPreviewStale = true;
        /* Clear stale Phase 1 and Phase 2 previews, then re-read the retained
           source rows when those phases reopen. Phase 3 keeps the run result;
           nothing is deleted from the workbook. */
        state.intake = null;
        state.intakeDownloadPreview = false;
        state.intakeList = null;
        state.linkCheck = null;
        state.results = null;
        state.resultsView = null;
        return {
          text: "Created " + (s.created || 0) + ", updated " + (s.updated || 0) + ", published " + (s.published || 0) + ", unchanged " + (s.unchanged || 0) + ", deleted " + (s.deleted || 0) + ", errors " + (s.errors || 0) + (s.qr ? ", QR generated " + s.qr : "") + (s.qrErrors ? ", QR needs review " + s.qrErrors : "") + "." + tail,
          error: (s.errors || 0) > 0
        };
      });
    },
    /* Publishing the drafts that are already filled in: the last step of the
       batch, and the only one whose whole point is the tick. */
    "blogger-publish": function () {
      var c = state.blogger && state.blogger.counts;
      if (!ask("Publish the drafts of this batch: " + (c ? c.update + " page(s)" : "the pages that are waiting") + "? A page that still waits for its certificate number is not published.")) return null;
      var scope = phaseTwoScope();
      if (!scope || !scope.program || !scope.batch) { state.notice = { text: "Choose a program and batch first.", error: true }; paint(); return null; }
      return runLoop("blogger_run", { program: scope.program, batch: scope.batch, publish: true, confirm: true }, "blogger", true, function (r) {
        var s = r.summary || {};
        return { text: (s.published || 0) + " page(s) published.", error: (s.errors || 0) > 0 };
      });
    },
    "connection-check": function () {
      return call({ action: "connection_check" }, { into: "connection", toast: "The Google connection was checked." });
    },

    "details-preview": function (el) {
      state.inspect = null;
      return call({ action: "update_details", mode: el.getAttribute("data-mode") || "pending", dryRun: true, limit: 40 }, { into: "run" });
    },
    "details-run": function (el) {
      var mode = el.getAttribute("data-mode") || "pending";
      var cursor = Number(el.getAttribute("data-cursor")) || 0;
      if (!ask(mode === "all" ? "Update the details of every row? Pages that are already correct are left as they are." : "Update the details of the rows that are not marked UPDATED yet?")) return null;
      return detailsRun(mode, cursor);
    },
    "details-row": function (el) {
      var row = Number(el.getAttribute("data-row"));
      if (!ask("Update the page of row " + row + "?")) return null;
      state.inspect = null;
      return call({ action: "update_details", mode: "all", only: [row] }, { into: "run" }).then(function (res) {
        return res ? load(false) : null;
      });
    },
    "details-inspect": function (el) {
      return call({ action: "inspect_row", row: Number(el.getAttribute("data-row")) }, { into: "inspect" });
    },
    "details-clear": function () {
      state.run = null;
      state.inspect = null;
      paint();
    },

    "pw-preview": function () {
      return call({ action: "generate_passwords", dryRun: true }, { into: "passwords", toast: "Preview ready." });
    },
    "pw-generate": function () {
      if (!ask("Write a password to every row that has none yet?")) return null;
      return call({ action: "generate_passwords" }, { into: "passwords", toast: "Passwords written." }).then(function (res) {
        return res ? load(false) : null;
      });
    },
    "pw-regenerate": function () {
      if (!ask("Replace the passwords of every row that has a last name and a membership number?")) return null;
      return call({ action: "generate_passwords", overwrite: true }, { into: "passwords", toast: "Passwords replaced." }).then(function (res) {
        return res ? load(false) : null;
      });
    },
    "pw-use": function (el) {
      return call({ action: "set_password", row: Number(el.getAttribute("data-row")), password: el.getAttribute("data-password") || "" }, { toast: "Password saved." }).then(function (res) {
        return res ? load(false) : null;
      });
    },
    "pw-save": function (el) {
      var row = Number(el.getAttribute("data-row"));
      return call({ action: "set_password", row: row, password: val("blPw" + row) }, { toast: "Password saved." }).then(function (res) {
        return res ? load(false) : null;
      });
    },

    "dates-preview": function (el) {
      state.datesResult = null;
      return call({ action: "preview_dates", row: Number(el.getAttribute("data-row")), byTitle: state.byTitle }, { into: "datesPreview" });
    },
    "dates-run": function (el) {
      var row = Number(el.getAttribute("data-row"));
      if (!ask("Change the dates on the pages of this batch?")) return null;
      state.datesPreview = null;
      return call({ action: "update_dates", row: row, byTitle: state.byTitle }, { into: "datesResult" }).then(function (res) {
        if (!res) return null;
        var text = res.updated + " page(s) updated, " + res.unchanged + " already correct, " + res.errors + " errors.";
        toast(text, res.errors ? "error" : "ok");
        return load(false);
      });
    },
    "dates-edit": function (el) {
      state.editing = Number(el.getAttribute("data-row"));
      paint();
    },
    "dates-cancel": function () {
      state.editing = 0;
      paint();
    },
    "dates-save": function (el) {
      var row = Number(el.getAttribute("data-row"));
      return call({
        action: "save_dates", row: row,
        program: val("blDateProgram"), batch: val("blDateBatch"),
        since: val("blDateSince"), validUntil: val("blDateUntil"), note: val("blDateNote")
      }, { toast: "Batch saved." }).then(function (res) {
        if (!res) return null;
        state.editing = 0;
        return load(false);
      });
    },
    "dates-clear": function () {
      state.datesPreview = null;
      state.datesResult = null;
      paint();
    },

    "photos-scan": function () { return photosScan(); },
    "photos-apply": function () {
      var picks = ((state.photos && state.photos.matches) || []).map(function (m) { return { row: m.row, fileId: m.fileId }; });
      Object.keys(state.picks).forEach(function (row) {
        if (state.picks[row]) picks.push({ row: Number(row), fileId: state.picks[row] });
      });
      if (!picks.length) return null;
      if (!ask("Write " + picks.length + " picture link(s) to the IMGUR LINK column of the sheet?")) return null;
      return call({ action: "apply_photos", picks: picks }, { toast: "Picture links written." }).then(function (res) {
        return res ? load(false).then(function () { return photosScan(); }) : null;
      });
    },
    "photos-public-all": function () {
      var seen = {};
      var list = ((state.photos && state.photos.matches) || []).filter(function (m) { return !m.public && !seen[m.fileId] && (seen[m.fileId] = true); })
        .map(function (m) { return m.fileId; });
      if (!list.length) return null;
      if (!ask("Make " + list.length + " picture(s) visible to anyone with the link? They will show on the public pages.")) return null;
      var failed = 0;
      var chain = Promise.resolve();
      for (var i = 0; i < list.length; i += 50) {
        (function (batch) {
          chain = chain.then(function () {
            return call({ action: "make_photos_public", fileIds: batch }, { toast: "Making pictures public…" }).then(function (res) {
              failed += res ? (res.failed || []).length : batch.length;
            });
          });
        })(list.slice(i, i + 50));
      }
      return chain.then(function () {
        toast(failed ? failed + " picture(s) could not be made public." : "The pictures are public.", failed ? "error" : "success");
        return photosScan();
      });
    },

    "intake-check": function () { return intakeCheck(); },
    "intake-save": function () { return intakeSave(); },
    "intake-download-preview": function () { state.intakeDownloadPreview = true; paint(); },
    "intake-download-cancel": function () { state.intakeDownloadPreview = false; paint(); },
    "intake-download": function () { return downloadIntakeList(); },
    "intake-download-saved": function () { return downloadIntakeList((state.intakeList && state.intakeList.rows) || []); },
    "intake-row-edit": function (el) {
      state.intakeEditRow = String(el.getAttribute("data-row") || "");
      state.intakeEditValues[state.intakeEditRow] = {};
      paint();
    },
    "intake-row-cancel": function (el) {
      var row = String(el.getAttribute("data-row") || "");
      state.intakeEditRow = "";
      delete state.intakeEditValues[row];
      paint();
    },
    "intake-row-save": function (el) { return intakeSaveRow(el.getAttribute("data-row")); },
    "intake-row-delete": function (el) {
      var row = Number(el.getAttribute("data-row"));
      var student = ((state.intakeList && state.intakeList.rows) || []).find(function (item) { return Number(item.row) === row; });
      if (!student || !Number.isInteger(row)) return null;
      var name = student.fullName || student.displayName || student.sourceEmail || "this student";
      if (!ask("Delete " + name + " from the saved For Poster list? This removes only the workbook row; Blogger pages and Drive files are not deleted.")) return null;
      state.intakeEditRow = "";
      state.intakeEditValues = {};
      return call({ action: "intake_delete", rows: [row] }, { into: "intakeList", toast: "The saved For Poster row was deleted." });
    },
    "intake-clear-saved": function () {
      var total = Number(state.intakeList && state.intakeList.total) || 0;
      if (!total) return null;
      if (!ask("Clear all " + total + " saved row(s) from FOR POSTER (THIS WEEK)? Their Blogger pages and Drive files are not deleted.")) return null;
      state.intakeEditRow = "";
      state.intakeEditValues = {};
      return call({ action: "intake_clear" }, { into: "intakeList", toast: "The saved For Poster list was cleared." });
    },
    "intake-prepare-pages": function () {
      var scope = intakeBatchScope();
      if (!scope.program || !scope.batch) {
        state.notice = { text: "Choose one program and batch before making the Blogger pages.", error: true };
        paint();
        return null;
      }
      var stats = intakeBatchStats(scope);
      var count = stats ? stats.withoutPage : intakeResultRows(state.intake || {}).length;
      if (!ask("Prepare draft Blogger pages for the " + count + " remaining student(s) in " + scope.program + " · Batch " + scope.batch + " using the membership dates saved in BLOG DATES? Each page is made first, then its QR picture is saved to Drive. Nothing is published.")) return null;
      return runLoop("blogger_run", { prepare: true, publish: false, confirm: true, program: scope.program, batch: scope.batch }, "prepareIntakeRun", true, function (r) {
        var s = r.summary || {};
        return { text: (s.created || 0) + " draft Blogger page(s) made with dates and QR" + (s.errors ? ", " + s.errors + " error(s)" : "") + ".", error: s.errors > 0 };
      });
    },
    "intake-save-dates": function (el) {
      var row = Number(el.getAttribute("data-row"));
      var since = val("blIntakeDateSince");
      var validUntil = val("blIntakeDateUntil");
      if (!row || !since) {
        state.notice = { text: "Enter the batch’s SINCE date first.", error: true };
        paint();
        return null;
      }
      if (!ask("Save membership validity dates for this batch to BLOG DATES before making its Blogger pages?")) return null;
      return call({ action: "save_dates", row: row, since: since, validUntil: validUntil }, { toast: "The batch dates were saved." }).then(function (res) {
        if (!res) return null;
        state.intakeDatesConfirmedRow = row;
        state.intakeDateSince = since;
        state.intakeDateUntil = validUntil;
        return load(false);
      });
    },
    "intake-refresh": function () { return intakeLoad(); },

    "emails-refresh": function () { return emailsLoad(true); },
    "email-setup": function () {
      if (!ask("Create the e-mail tabs that the workbook does not have yet? The tabs that are already there are left as they are.")) return null;
      return call({ action: "email_setup" }, { toast: "The e-mail tabs are ready." }).then(function (res) {
        return res ? emailsLoad(true) : null;
      });
    },
    "email-template-save": function (el) {
      var result = el.getAttribute("data-result") || "PASSED";
      var draft = emailDraft(result);
      if (!ask("Save the " + result + " template? Every program will use it.")) return null;
      return call({ action: "email_template_save", result: result, subject: draft.subject, body: draft.body },
        { toast: "The " + result + " template was saved." }).then(function (res) {
        if (!res) return null;
        state.emailDraft[result] = null;
        return emailsLoad(true);
      });
    },
    "email-template-undo": function (el) {
      state.emailDraft[el.getAttribute("data-result")] = null;
      paint();
    },
    "email-preview": function () { return emailPreviewRun(); },
    "email-program-edit": function (el) {
      state.emailEditProgram = el.getAttribute("data-program") || "";
      state.emailEditInstitute = "";
      paint();
    },
    "email-program-add": function () {
      state.emailEditProgram = "+";
      state.emailEditInstitute = "";
      paint();
    },
    "email-program-cancel": function () {
      state.emailEditProgram = "";
      paint();
    },
    "email-program-save": function () {
      var fields = {};
      PROGRAM_FIELDS.forEach(function (f) { fields[f[0]] = val("blEmailP_" + f[0]); });
      return call({ action: "email_program_save", program: fields }, { toast: "The program was saved." }).then(function (res) {
        if (!res) return null;
        state.emailEditProgram = "";
        state.emailProgram = res.program.program;
        return emailsLoad(true);
      });
    },
    "email-institute-edit": function (el) {
      state.emailEditInstitute = el.getAttribute("data-institute") || "";
      state.emailEditProgram = "";
      paint();
    },
    "email-institute-add": function () {
      state.emailEditInstitute = "+";
      state.emailEditProgram = "";
      paint();
    },
    "email-institute-cancel": function () {
      state.emailEditInstitute = "";
      paint();
    },
    "email-institute-save": function () {
      var fields = {};
      INSTITUTE_FIELDS.forEach(function (f) { fields[f[0]] = val("blEmailI_" + f[0]); });
      return call({ action: "email_institute_save", institute: fields }, { toast: "The institute was saved." }).then(function (res) {
        if (!res) return null;
        state.emailEditInstitute = "";
        return emailsLoad(true);
      });
    },
    "intake-clear": function () {
      state.intake = null;
      state.intakeFile = null;
      state.intakeEdits = {};
      state.intakeRemovedLines = {};
      state.intakeOnlyBlocked = false;
      state.notice = null;
      paint();
    },

    "pages-search": function () {
      state.pagesQuery = val("blPagesQuery");
      return pagesLoad();
    },
    "pages-sync-dry": function () { return syncLoop(true); },
    "pages-sync": function () {
      if (!ask("Refresh the title, status and link of the rows that are in the sheet?")) return null;
      return syncLoop(false);
    },
    "page-backup": function (el) {
      var pageId = el.getAttribute("data-page-id") || "";
      if (!pageId) return null;
      return call({ action: "page_backup", pageId: pageId }, { toast: "The page was copied." }).then(function (res) {
        if (!res) return null;
        return backupsLoad();
      });
    },
    "backups-refresh": function () { return backupsLoad(); },
    "page-restore": function (el) {
      var pageId = el.getAttribute("data-page-id") || "";
      var id = el.getAttribute("data-id") || "";
      if (!pageId || !id) return null;
      if (!ask("Restore this page from the kept copy? The page on the blog is overwritten.")) return null;
      return call({ action: "page_restore", pageId: pageId, backupId: id, confirm: true }, { toast: "The page was restored." })
        .then(function (res) {
          if (!res) return null;
          if (res.readback === false) {
            state.notice = { text: "The copy was written, but the page did not read back the same. Open the page and check it.", error: true };
            paint();
          }
          return backupsLoad();
        });
    }
  };

  var INPUTS = {
    "intake-row": function (el) {
      var source = el.getAttribute("data-source") || "preview";
      var id = String(el.getAttribute("data-id") || "");
      var field = String(el.getAttribute("data-field") || "");
      if (!id || !field) return;
      var bucket = source === "preview" ? state.intakeEdits : state.intakeEditValues;
      bucket[id] = bucket[id] || {};
      bucket[id][field] = String(el.value == null ? "" : el.value);
    },
    "page-link-url": function (el) { state.pageLinkUrl = String(el.value || ""); state.pageLinkPreview = null; },
    "interrupted-url": function (el) { state.interruptedUrl = String(el.value || ""); state.interruptedInspection = null; },
    "details-search": function (el) {
      state.search = String(el.value || "");
      repaint("blDetailsList", detailsTable());
    },
    "pages-query": function (el) {
      state.pagesQuery = String(el.value || "");
    },
    "intake-program": function (el) { state.intakeProgram = String(el.value || ""); },
    "intake-batch": function (el) { state.intakeBatch = String(el.value || ""); },
    "intake-date-since": function (el) { state.intakeDateSince = String(el.value || ""); state.intakeDatesConfirmedRow = 0; },
    "intake-date-until": function (el) { state.intakeDateUntil = String(el.value || ""); state.intakeDatesConfirmedRow = 0; },
    /* An updated line comes alive again the moment its link is changed: the
       button goes back to Save, and the line says it will be written again.
       No repaint on the way, so the cursor stays where it is. */
    "blank-link": function (el) {
      var url = String(el.value || "").trim();
      var was = String(el.getAttribute("data-saved") || "");
      var savedStatus = String(el.getAttribute("data-saved-status") || "");
      var line = el.getAttribute("data-line");
      var btn = root && root.querySelector ? root.querySelector("#blBlankBtn" + line) : null;
      if (!btn) return;
      var changed = url !== was;
      if (changed) btn.removeAttribute("disabled");
      else btn.setAttribute("disabled", "disabled");
      btn.textContent = !changed && was ? (savedStatus === "CHECK LINK" ? "Check link" : "Updated") : "Save";
    },
    "poster-program": function (el) { state.posterProgram = String(el.value || ""); state.posterScan = null; },
    "poster-batch": function (el) { state.posterBatch = String(el.value || ""); state.posterScan = null; },
    "poster-folder": function (el) { state.posterFolder = String(el.value || ""); state.posterScan = null; },
    "results-program": function (el) { state.resultsProgram = String(el.value || ""); },
    "results-batch": function (el) { state.resultsBatch = String(el.value || ""); },
    "results-link": function (el) { state.resultsLink = String(el.value || ""); state.linkCheck = null; },
    "page-list-link": function (el) { var value = String(el.value || ''); if (value !== state.pageListLink) { invalidatePageList(false, false, true); state.pageListLink = value; state.pageListLinkManual = !!state.pageListLink.trim(); paintPageListFocus(el); } },
    "page-list-results-link": function (el) { var value = String(el.value || ''); if (value !== state.pageListResultsLink) { invalidatePageList(false, true); state.pageListResultsLink = value; state.pageListResultsLinkManual = !!state.pageListResultsLink.trim(); paintPageListFocus(el); } },
    "page-list-program": function (el) { var value = String(el.value || ''); if (value !== state.pageListProgram) { invalidatePageList(true); state.pageListProgram = value; state.pageListProgramManual = !!state.pageListProgram.trim(); paintPageListFocus(el); } },
    "page-list-batch": function (el) { var value = String(el.value || ''); if (value !== state.pageListBatch) { invalidatePageList(true); state.pageListBatch = value; state.pageListBatchManual = !!state.pageListBatch.trim(); paintPageListFocus(el); } },
    "page-list-poster-folder": function (el) { var value = String(el.value || ''); if (value !== state.pageListPosterFolder) { invalidatePageList(false); state.pageListPosterFolder = value; paintPageListFocus(el); } },
    "page-list-exact-id": function (el) { pageListDraft(el, 'id'); },
    "legacy-mail-evidence": function (el) { state.legacyMailEvidence = String(el.value || ''); },
    "existing-review-evidence": function (el) { var key = String(el.dataset.email || ''); state.existingCorrections[key] = state.existingCorrections[key] || {}; state.existingCorrections[key].evidence = String(el.value || ''); },
    "existing-correct-address": function (el) { var key = String(el.dataset.email || ''); state.existingCorrections[key] = state.existingCorrections[key] || {}; state.existingCorrections[key].address = String(el.value || ''); },
    "existing-correct-reason": function (el) { var key = String(el.dataset.email || ''); state.existingCorrections[key] = state.existingCorrections[key] || {}; state.existingCorrections[key].reason = String(el.value || ''); },
    "existing-result-email": function (el) { var key = String(el.getAttribute('data-row-key') || ''); if (key) { existingResultDraft(key).email = String(el.value || ''); state.existingPreviewStale = true; paintPageListFocus(el); } },
    "existing-link": function (el) { return existingLinkChanged(el.value, false); },
    "existing-program": function (el) { state.existingProgram = String(el.value || ''); state.existingProgramManual = !!state.existingProgram.trim(); state.existingPreview = null; state.existingPreviewStale = false; state.existingResultDrafts = {}; state.existingSaved = null; state.existingPhase3Review = null; state.existingMail = null; syncExistingToPageList(); updateExistingScopeFields(); },
    "existing-batch": function (el) { state.existingBatch = String(el.value || ''); state.existingBatchManual = !!state.existingBatch.trim(); state.existingPreview = null; state.existingPreviewStale = false; state.existingResultDrafts = {}; state.existingSaved = null; state.existingPhase3Review = null; state.existingMail = null; syncExistingToPageList(); updateExistingScopeFields(); },
    "view-program": function (el) {
      state.viewProgram = String(el.value || "");
      if (!state.viewProgram) state.resultsProgram = "";
      state.resultsView = null; state.bloggerDetails = null; state.noPages = null; state.blogger = null; state.bloggerPreviewStale = true;
      state.batchResetPreview = null; state.batchResetBackup = null; state.batchResetVerification = null; state.batchResetSelected = {}; state.batchResetOutcome = null; state.failedQrReview = null; state.failedQrOutcome = null; state.failedQrInspection = null;
    },
    "view-batch": function (el) {
      state.viewBatch = String(el.value || "");
      if (!state.viewBatch) state.resultsBatch = "";
      state.resultsView = null; state.bloggerDetails = null; state.noPages = null; state.blogger = null; state.bloggerPreviewStale = true;
      state.batchResetPreview = null; state.batchResetBackup = null; state.batchResetVerification = null; state.batchResetSelected = {}; state.batchResetOutcome = null; state.failedQrReview = null; state.failedQrOutcome = null; state.failedQrInspection = null;
    },
    "email-name": function (el) { state.emailName = String(el.value || ""); },
    "email-grade": function (el) { state.emailGrade = String(el.value || ""); },
    "email-examdate": function (el) { state.emailExamDate = String(el.value || ""); },
    "email-draft": function (el) {
      var result = el.getAttribute("data-result") || "PASSED";
      state.emailDraft[result] = { subject: val("blEmailSubject" + result), body: val("blEmailBody" + result) };
      /* the page is not redrawn while typing: only the Undo button appears */
      var undo = root && root.querySelector ? root.querySelector("#blEmailUndo" + result) : null;
      if (undo && undo.style) undo.style.display = "";
    }
  };

  var CHANGES = {
    "batch-reset-target": function (el) { var key = String(el.getAttribute('data-key') || ''); if (key) { if (el.checked) state.batchResetSelected[key] = true; else delete state.batchResetSelected[key]; } paint(); },
    "failed-delete-select": function (el) {
      var row = String(el.getAttribute("data-row") || "");
      if (!row) return;
      state.failedPagesExcluded[row] = !el.checked;
      paint();
    },
    "view-program": function (el) { INPUTS["view-program"](el); paint(); },
    "view-batch": function (el) { INPUTS["view-batch"](el); paint(); },
    "details-filter": function (el) {
      state.filter = String(el.value || "all");
      repaint("blDetailsList", detailsTable());
    },
    "dates-bytitle": function (el) { state.byTitle = !!el.checked; },
    "photos-all": function (el) { state.photosAll = !!el.checked; },
    "photos-pick": function (el) { state.picks[el.getAttribute("data-row")] = String(el.value || ""); },
    "intake-file": function (el) { return intakeFileChosen(el); },
    "existing-link": function (el) { return existingLinkChanged(el.value, true); },
    "existing-result-identity": function (el) { var key = String(el.getAttribute('data-row-key') || ''); if (key) { existingResultDraft(key).identity = el.checked ? String(el.getAttribute('data-fingerprint') || '') : ''; state.existingPreviewStale = true; paint(); } },
    "poster-file": function (el) { return fileChosen(el, "posterFile", "Press “Save the poster links”."); },
    "results-mode": function (el) { state.resultsMode = el.value === "all" ? "all" : "passers"; },
    "results-import-missing": function (el) { state.resultsImportMissing = !!el.checked; },
    "results-program": function (el) { state.resultsProgram = String(el.value || ""); },
    "results-batch": function (el) { state.resultsBatch = String(el.value || ""); },
    /* One failure, chosen by a human: the row number travels, never the
       e-mail, so a typo cannot send to somebody else. */
    "fail-pick": function (el) {
      var row = String(el.getAttribute("data-row") || "");
      if (!row) return;
      if (el.checked === true) state.failPicks[row] = true;
      else delete state.failPicks[row];
      if (state.mail) state.mail = null;
    },
    "mail-resend": function (el) { state.mailResend = !!el.checked; },
    /* A different program or batch is a different set of e-mails and a
       different bank: the preview is dropped, and so are the answers. */
    "mail-program": function (el) {
      state.mailProgram = String(el.value || "");
      state.mail = null; state.mailSingle = null;
      state.mailStep = 0;
      state.mailConfirmed = "";
    },
    "mail-batch": function (el) {
      state.mailBatch = String(el.value || "");
      state.mail = null; state.mailSingle = null;
      state.mailStep = 0;
      state.mailConfirmed = "";
    },
    /* A wrong face is left unticked; what is ticked is what Save writes. */
    "poster-keep": function (el) {
      var row = String(el.getAttribute("data-row") || "");
      if (!row) return;
      if (el.checked === true) delete state.posterSkip[row];
      else state.posterSkip[row] = true;
    },
    "blogger-delete": function (el) {
      state.bloggerDeleteFailed = !!el.checked;
      /* The preview was read with the old answer: the run must be read again. */
      state.bloggerPreviewStale = true;
      paint();
    },
    "blogger-publish": function (el) {
      state.bloggerPublish = !!el.checked;
      state.bloggerPreviewStale = true;
      paint();
    },
    "email-program": function (el) {
      state.emailProgram = String(el.value || "");
      return emailPreviewRun();
    },
    "intake-blocked": function (el) {
      state.intakeOnlyBlocked = !!el.checked;
      if (state.intake) repaint("blIntakeTable", intakeStudentsTable(state.intakeOnlyBlocked
        ? state.intake.students.filter(function (s) { return s.blocked; })
        : state.intake.students));
    }
  };

  function onClick(event) {
    var target = event && event.target;
    var el = target && target.closest ? target.closest("[data-act]") : null;
    if (!el || !root || !root.contains(el) || el.disabled) return;
    var fn = ACTIONS[el.getAttribute("data-act")];
    if (!fn) return;
    if (event.preventDefault) event.preventDefault();
    fn(el);
  }

  function onInput(event) {
    var el = event && event.target;
    var fn = el && el.getAttribute && INPUTS[el.getAttribute("data-input")];
    if (fn) fn(el);
  }

  function onChange(event) {
    var el = event && event.target;
    var fn = el && el.getAttribute && CHANGES[el.getAttribute("data-change")];
    if (fn) fn(el);
  }

  /* ---------- the page ---------- */

  function header() {
    return '<div class="module-header"><div>' +
      "<h2>Blogger Automation</h2>" +
      '<div class="sub">The passer pages of acti-passers.com, updated from the ACTI workbook.</div>' +
      '</div><div class="card-actions">' +
      '<button class="btn-sm" data-act="refresh"' + disabled() + ">Refresh</button>" +
      '<button class="btn-sm" data-act="back">Back</button>' +
      "</div></div>";
  }

  function tabs() {
    var counts = (state.data && state.data.counts) || {};
    return '<div class="module-tabs">' + TABS.map(function (t) {
      var extra = t.key === "details" && counts.pending ? '<span class="badge badge-warning">' + counts.pending + "</span>" : "";
      if (t.key === "intake" && state.intakeList) {
        var attention = state.intakeList.needsAttention !== undefined
          ? Number(state.intakeList.needsAttention) || 0
          : (state.intakeList.rows || []).filter(intakeNeedsAttention).length;
        if (attention) extra = '<span class="badge badge-warning">' + attention + "</span>";
      }
      return '<button class="tab-btn' + (state.tab === t.key ? " active" : "") + '" data-act="tab" data-tab="' + t.key + '">' +
        "<span>" + esc(t.label) + "</span>" + extra + "</button>";
    }).join("") + "</div>";
  }

  function notice() {
    var parts = [];
    if (state.busy && !state.quiet) {
      parts.push('<div class="concerns-notice">Working…' +
        (state.progress && state.progress.total > state.progress.done ? " " + state.progress.done + " of " + state.progress.total + " done" : "") +
        ". Keep this tab open.</div>");
    }
    if (state.notice) {
      parts.push('<div class="concerns-notice' + (state.notice.error ? " error" : "") + '">' + esc(state.notice.text) + "</div>");
    }
    return parts.join("");
  }

  function body() {
    if (state.loading && !state.data) return '<div class="empty-state"><h3>Loading…</h3><p>Reading the ACTI workbook.</p></div>';
    if (state.error && !state.data) {
      return '<div class="empty-state"><h3>The ACTI workbook could not be read</h3><p>' + esc(state.error) + '</p>' +
        '<button class="btn-sm teal" data-act="refresh">Try again</button></div>';
    }
    if (state.tab === "intake") return intakeTab();
    if (state.tab === "emails") return emailsTab();
    if (state.tab === "setup") return setupTab();
    /* A tool opened from Setup is painted with the way back to Setup above it,
       so nobody lands on "Passwords" and wonders where the rest went. */
    if (state.tab === "details") return toolBar("details") + detailsTab();
    if (state.tab === "passwords") return toolBar("passwords") + passwordsTab();
    if (state.tab === "dates") return toolBar("dates") + datesTab();
    if (state.tab === "photos") return toolBar("photos") + photosTab();
    if (state.tab === "pages") return toolBar("pages") + pagesTab();
    if (state.tab === "activity") return toolBar("activity") + activityTab();
    if (state.tab === "drafts") return toolBar("drafts") + '<div id="blDrafts"></div>';
    if (state.tab === "overview") return toolBar("overview") + overviewTab();
    return intakeTab();
  }

  function html() {
    return header() + tabs() + notice() + body() + zoomOverlay();
  }

  /* The strip above a tool that was opened from Setup: where you are, and the
     one press that goes back. The tools did not disappear; they were put
     together in one place so the everyday screen has three tabs, not eleven. */
  function toolBar(key) {
    var tool = null;
    for (var i = 0; i < TOOLS.length; i++) if (TOOLS[i].key === key) tool = TOOLS[i];
    if (!tool) return "";
    return '<div class="card" style="margin-bottom:12px;"><div class="card-body">' +
      '<div class="bl-inline"><button class="btn-sm" data-act="tab" data-tab="setup"' + disabled() + ">← Setup</button>" +
      '<span class="bl-muted">Tools</span><span class="bl-muted">/</span>' +
      '<strong>' + esc(tool.label) + "</strong>" +
      '<span class="bl-muted">— ' + esc(tool.note) + "</span></div></div></div>";
  }

  /* Setup: the settings, and the way to every tool that used to be a tab. */
  function toolsCard() {
    return '<div class="card"><div class="card-header"><h3>Tools</h3></div><div class="card-body">' +
      '<p class="hint">The screens that used to be tabs of their own. Nothing was removed: ' +
      "they are here, one press away, so the row above holds only the work of a batch, the templates and this page.</p>" +
      '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Tool</th><th>What it does</th><th></th></tr></thead><tbody>' +
      TOOLS.map(function (t) {
        var count = t.key === "details" && state.data && state.data.counts && state.data.counts.pending
          ? ' <span class="badge badge-warning">' + state.data.counts.pending + "</span>" : "";
        return "<tr><td><strong>" + esc(t.label) + "</strong>" + count + '</td><td class="bl-sub">' + esc(t.note) + "</td>" +
          '<td><button class="btn-sm" data-act="tab" data-tab="' + t.key + '"' + disabled() + ">Open</button></td></tr>";
      }).join("") + "</tbody></table></div></div></div>";
  }

  /* ---------- Overview ---------- */

  function googleRow(label, value, ok) {
    return "<tr><th>" + esc(label) + '</th><td><span class="badge ' + (ok ? "badge-success" : "badge-warning") + '">' +
      esc(value) + "</span></td></tr>";
  }

  function overviewTab() {
    var d = state.data || {};
    var c = d.counts || {};
    var g = d.google || {};
    var connected = g.blogger === "user";
    /* This page is the numbers of the workbook. The work of a batch — the
       list, the results, the pages, the lists — is four steps inside "New
       Batch", and someone looking at this page has no way to know that
       unless it says so here. */
    var go = '<div class="card"><div class="card-header"><h3>Where the work is</h3>' +
      '<div class="card-actions"><button class="btn-sm teal" data-act="tab" data-tab="intake"' + disabled() + ">Open the batch</button></div></div>" +
      '<div class="card-body"><p class="hint">A batch is made of four phases, and they are all in the <strong>Phase 1–4</strong> tab:</p>' +
      '<ol class="bl-steps">' +
      "<li><strong>Phase 1 · Blogger and QR</strong> — the list, the titles, the QR pictures and the posters. The pages are made here, early, because Blogger has a cool time.</li>" +
      "<li><strong>Phase 2 · Results</strong> — the results of the exam, from a file or a link.</li>" +
      "<li><strong>Phase 3 · Update Blogger</strong> — the pages filled in, the posters from Drive, the drafts and the publish.</li>" +
      "<li><strong>Phase 4 · Cert and ID list</strong> — the two lists downloaded from the saved results.</li>" +
      "</ol></div></div>";
    return go + '<div class="kpi-row">' +
      '<div class="kpi"><div class="kpi-label">Pages in the sheet</div><div class="kpi-value">' + (c.pages || 0) + '</div><div class="kpi-delta neu">' + (c.students || 0) + " students in PROGRAM</div></div>" +
      '<div class="kpi"><div class="kpi-label">Rows to update</div><div class="kpi-value">' + (c.pending || 0) + '</div><div class="kpi-delta neu">' + (c.updated || 0) + " already updated</div></div>" +
      '<div class="kpi"><div class="kpi-label">Rows with errors</div><div class="kpi-value">' + (c.errors || 0) + '</div><div class="kpi-delta neu">' + (c.noPageId || 0) + " without a Page ID</div></div>" +
      '<div class="kpi"><div class="kpi-label">Incomplete rows</div><div class="kpi-value">' + (c.incomplete || 0) + '</div><div class="kpi-delta neu">missing picture, number, grade or password</div></div>' +
      '<div class="kpi"><div class="kpi-label">Batches</div><div class="kpi-value">' + (c.batches || 0) + '</div><div class="kpi-delta neu">' + (c.pagesOutsideBatches || 0) + " pages outside every batch</div></div>" +
      "</div>" +
      '<div class="bl-grid">' +
      '<div class="card"><div class="card-header"><h3>Google connection</h3></div><div class="card-body">' +
      '<table class="bl-table"><tbody>' +
      googleRow("Blogger", connected ? "connected" : "not connected", connected) +
      googleRow("Workbook", g.sheets === "none" ? "not configured" : "read as " + (g.sheets === "user" ? "the connected account" : "the service account"), g.sheets !== "none") +
      googleRow("Drive", g.drive === "none" ? "not configured" : "read as " + (g.drive === "user" ? "the connected account" : "the service account"), g.drive !== "none") +
      "</tbody></table>" +
      (connected ? "" : '<p class="hint" style="margin-top:10px;">To edit the pages, open <code>/api/google/connect?key=&lt;CRON_SECRET&gt;</code>, sign in as management@actinst.com, and put the new refresh token in Vercel as <code>GOOGLE_OAUTH_REFRESH_TOKEN</code>. See the Setup tab.</p>') +
      (d.blogUrl ? '<p class="hint" style="margin-top:10px;">Blog: ' + link(d.blogUrl, d.blogUrl) + "</p>" : "") +
      "</div></div>" +
      '<div class="card"><div class="card-header"><h3>About the page password</h3></div><div class="card-body">' +
      "<p>Each page unlocks its Membership Information tab with a password that is written in the page's own script. The Del123 rule makes it easy to send in the exam-result e-mail, but anyone can read it with “View page source”.</p>" +
      '<p class="hint">It keeps casual visitors out; it does not protect the membership number from someone who knows how to look. Say so if the tab should be protected for real.</p>' +
      "</div></div>" +
      "</div>" +
      '<div class="card"><div class="card-header"><h3>How the tools work</h3></div><div class="card-body">' +
      '<ol class="bl-steps">' +
      "<li><strong>Update Details</strong> pushes the picture, membership number, final grade and password of the BLOG UPDATES rows to their pages. Preview first: a preview changes nothing.</li>" +
      "<li><strong>Passwords</strong> fills the PASSWORD column with the Del123 rule.</li>" +
      "<li><strong>Update Dates</strong> sets SINCE, VALID UNTIL and DATE OF MEMBERSHIP for the pages of one batch.</li>" +
      "<li><strong>Pictures (Drive)</strong> pairs the files of a Drive folder with the students.</li>" +
      "<li>Every change is written back to the workbook (status, timestamp) and to its LOG tab.</li>" +
      "<li>All of them are under <strong>Setup → Tools</strong>. The batch itself is the first tab, in its four steps.</li>" +
      "</ol></div></div>";
  }

  /* ---------- Update Details ---------- */

  function detailsRows() {
    var rows = (state.data && state.data.updates) || [];
    var q = state.search.trim().toLowerCase();
    return rows.filter(function (r) {
      if (state.filter === "pending" && (!r.pageId || /^UPDATED$/i.test(r.status))) return false;
      if (state.filter === "updated" && !/^UPDATED$/i.test(r.status)) return false;
      if (state.filter === "errors" && !/^ERROR/i.test(r.status)) return false;
      if (state.filter === "incomplete" && (!r.pageId || !r.missing.length)) return false;
      if (state.filter === "nopage" && r.pageId) return false;
      if (q && (r.fullName + " " + r.email + " " + r.program + " " + r.membershipNo + " " + r.status).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function detailsRow(r) {
    var picture = r.photo.url
      ? thumb(r.photo.url) + (r.photo.skipped ? ' <span class="badge badge-warning" title="This link is not in Google Drive, so it is not pushed to the page">not in Drive</span>' : "")
      : '<span class="bl-muted">none</span>';
    var page = r.pageId
      ? (r.url ? link(r.url, r.pageStatus || "page") : '<span class="bl-muted">' + esc(r.pageId) + "</span>")
      : '<span class="badge badge-error">no Page ID</span>';
    var password = r.password ? "<code>" + esc(r.password) + "</code>"
      : (r.suggestedPassword ? '<span class="bl-muted">would be <code>' + esc(r.suggestedPassword) + "</code></span>" : '<span class="bl-muted">—</span>');
    return "<tr>" +
      '<td><div class="bl-main">' + esc(r.fullName || "(no name)") + '</div><div class="bl-sub">' + esc(r.email) + "</div></td>" +
      "<td>" + esc(r.program) + "</td>" +
      "<td>" + picture + "</td>" +
      "<td>" + code(r.membershipNo) + "</td>" +
      "<td>" + code(r.finalGrade) + "</td>" +
      "<td>" + password + "</td>" +
      "<td>" + page + "</td>" +
      "<td>" + badge(r.status) + (r.updatedAt ? '<div class="bl-sub">' + esc(r.updatedAt) + "</div>" : "") +
      (r.missing.length ? '<div class="bl-chips">' + chips(r.missing) + "</div>" : "") + "</td>" +
      '<td class="bl-actions">' +
      '<button class="btn-sm" data-act="details-inspect" data-row="' + r.row + '"' + disabled() + ">Inspect</button>" +
      '<button class="btn-sm teal" data-act="details-row" data-row="' + r.row + '"' + (r.pageId && !state.busy ? "" : " disabled") + ">Update</button>" +
      "</td></tr>";
  }

  function detailsTable() {
    var rows = detailsRows();
    if (!rows.length) return '<div class="empty-state"><p>No row matches this filter.</p></div>';
    return '<div class="bl-wrap"><table class="bl-table"><thead><tr>' +
      "<th>Student</th><th>Program</th><th>Picture</th><th>Membership no.</th><th>Grade</th><th>Password</th><th>Page</th><th>Status</th><th></th>" +
      "</tr></thead><tbody>" + rows.map(detailsRow).join("") + "</tbody></table></div>";
  }

  function runTable(results) {
    if (!results || !results.length) return '<p class="hint">Nothing to run.</p>';
    return '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Row</th><th>Student</th><th>Result</th><th>Changed</th><th>Notes</th></tr></thead><tbody>' +
      results.map(function (r) {
        return "<tr><td>" + r.row + "</td><td>" + link(r.url, r.fullName) + "</td><td>" + badge(r.status) + "</td>" +
          "<td>" + chips(r.fields) + "</td>" +
          '<td class="bl-sub">' + (r.notes || []).map(esc).join("; ") +
          (r.password ? " password written: <code>" + esc(r.password) + "</code>" : "") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }

  function runPanel() {
    var run = state.run;
    if (!run) return "";
    var s = run.summary || { updated: 0, unchanged: 0, errors: 0 };
    /* The real run starts at the top of the sheet again, so that it covers
       exactly the rows that were just previewed. */
    var go = run.dryRun
      ? '<button class="btn-sm teal" data-act="details-run" data-mode="' + esc(run.mode) + '" data-cursor="0"' + disabled() +
        ">Run for real (" + (run.processed + run.remaining) + " rows)</button>"
      : "";
    return '<div class="card bl-panel"><div class="card-header"><h3>' + (run.dryRun ? "Preview — nothing was changed" : "Last run") + "</h3>" +
      '<div class="card-actions">' + go + '<button class="btn-sm" data-act="details-clear">Close</button></div></div>' +
      '<div class="card-body"><div class="bl-kv">' +
      '<span class="badge badge-success">' + s.updated + " updated</span>" +
      '<span class="badge">' + s.unchanged + " unchanged</span>" +
      '<span class="badge' + (s.errors ? " badge-error" : "") + '">' + s.errors + " errors</span>" +
      (run.remaining > 0 ? '<span class="bl-muted">' + run.remaining + " more row(s) are processed in the next batches.</span>" : "") +
      (run.skipped ? '<span class="bl-muted">' + run.skipped + " row(s) have no Page ID.</span>" : "") +
      "</div>" + runTable(run.results) + "</div></div>";
  }

  function inspectPanel() {
    var x = state.inspect;
    if (!x) return "";
    var row = function (label, now, wanted) {
      return "<tr><th>" + esc(label) + "</th><td>" + now + "</td><td>" + wanted + "</td></tr>";
    };
    var same = '<span class="bl-muted">not changed here</span>';
    return '<div class="card bl-panel"><div class="card-header"><h3>Page of ' + esc(x.fullName) + " — " +
      (x.same ? "already up to date" : "would change: " + esc((x.changes || []).join(", "))) + "</h3>" +
      '<div class="card-actions">' + (x.url ? '<a class="btn-sm" href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">Open page</a>' : "") +
      '<button class="btn-sm" data-act="details-clear">Close</button></div></div>' +
      '<div class="card-body"><div class="bl-wrap"><table class="bl-table"><thead><tr><th></th><th>On the page now</th><th>The sheet says</th></tr></thead><tbody>' +
      row("Picture", thumb(x.now.photo), thumb(x.wanted.photo)) +
      row("Membership number", code(x.now.membershipNo), code(x.wanted.membershipNo)) +
      row("Final grade", code(x.now.finalGrade), code(x.wanted.finalGrade)) +
      row("Password", code(x.now.password), code(x.wanted.password)) +
      row("Name", code(x.now.name), same) +
      row("Since", code(x.now.since), '<span class="bl-muted">see Update Dates</span>') +
      "</tbody></table></div>" +
      (x.notes && x.notes.length ? '<p class="hint">' + x.notes.map(esc).join("; ") + "</p>" : "") +
      "</div></div>";
  }

  function detailsTab() {
    var filters = [
      ["all", "All rows"], ["pending", "Not updated yet"], ["updated", "Updated"], ["errors", "Errors"],
      ["incomplete", "Missing details"], ["nopage", "No Page ID"]
    ];
    return '<div class="card"><div class="card-header"><h3>BLOG UPDATES</h3>' +
      '<div class="card-actions">' +
      '<button class="btn-sm" data-act="details-preview" data-mode="pending"' + disabled() + ">Preview pending</button>" +
      '<button class="btn-sm" data-act="details-preview" data-mode="all"' + disabled() + ">Preview all</button>" +
      "</div></div><div class=\"card-body\">" +
      '<div class="bl-toolbar">' +
      '<input class="bl-input" data-input="details-search" value="' + esc(state.search) + '" placeholder="Search name, e-mail, program…">' +
      '<select class="bl-input" data-change="details-filter">' +
      filters.map(function (f) { return '<option value="' + f[0] + '"' + (state.filter === f[0] ? " selected" : "") + ">" + esc(f[1]) + "</option>"; }).join("") +
      "</select></div>" +
      '<p class="hint">A row is skipped when its STATUS is already UPDATED. "Preview" reads the pages and tells you what would change; nothing is written until you press "Run for real".</p>' +
      '<div id="blDetailsList">' + detailsTable() + "</div>" +
      "</div></div>" + runPanel() + inspectPanel();
  }

  /* ---------- Passwords ---------- */

  function passwordsTab() {
    var rows = ((state.data && state.data.updates) || []).filter(function (r) { return r.pageId; });
    var picks = state.passwords;
    return '<div class="card"><div class="card-header"><h3>The rule</h3></div><div class="card-body">' +
      "<p>The password of a membership tab is the <strong>first three letters of the last name</strong> (first letter capital) followed by the <strong>last three characters of the membership number</strong>.</p>" +
      '<p class="bl-examples"><code>DELA CRUZ</code> + <code>ABC123</code> → <code>Del123</code> &nbsp;·&nbsp; <code>ABO</code> + <code>NCB-001234</code> → <code>Abo234</code> &nbsp;·&nbsp; <code>BITO-ON</code> + <code>12345</code> → <code>Bit345</code></p>' +
      '<div class="card-actions" style="margin-top:10px;">' +
      '<button class="btn-sm" data-act="pw-preview"' + disabled() + ">Preview</button>" +
      '<button class="btn-sm teal" data-act="pw-generate"' + disabled() + ">Generate the missing ones</button>" +
      '<button class="btn-sm" data-act="pw-regenerate"' + disabled() + ">Regenerate all</button>" +
      "</div>" +
      (picks ? '<p class="hint" style="margin-top:10px;">' + (picks.dryRun ? "Preview: " : "Written: ") + picks.count + " password(s). " +
        (picks.picks || []).map(function (p) { return esc(p.fullName) + " → <code>" + esc(p.password) + "</code>"; }).join(", ") + "</p>" : "") +
      "</div></div>" +
      '<div class="card"><div class="card-header"><h3>Passwords of the rows</h3></div><div class="card-body">' +
      '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Student</th><th>Last name</th><th>Membership no.</th><th>Password now</th><th>Del123</th><th>Set by hand</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return "<tr>" +
          '<td><div class="bl-main">' + esc(r.fullName) + '</div><div class="bl-sub">' + esc(r.email) + "</div></td>" +
          "<td>" + (r.lastName ? esc(r.lastName) : '<span class="badge badge-warning">missing</span>') + "</td>" +
          "<td>" + (r.membershipNo ? esc(r.membershipNo) : '<span class="badge badge-warning">missing</span>') + "</td>" +
          "<td>" + code(r.password) + "</td>" +
          "<td>" + (r.suggestedPassword
            ? '<button class="btn-sm" data-act="pw-use" data-row="' + r.row + '" data-password="' + esc(r.suggestedPassword) + '"' + disabled() + ">Use <code>" + esc(r.suggestedPassword) + "</code></button>"
            : '<span class="bl-muted">—</span>') + "</td>" +
          '<td class="bl-inline"><input class="bl-input" id="blPw' + r.row + '" value="' + esc(r.password) + '" maxlength="40" placeholder="password">' +
          '<button class="btn-sm" data-act="pw-save" data-row="' + r.row + '"' + disabled() + ">Save</button></td>" +
          "</tr>";
      }).join("") +
      "</tbody></table></div></div></div>";
  }

  /* ---------- Update Dates ---------- */

  function datesRow(d) {
    if (state.editing === d.row) {
      return '<tr class="bl-editing">' +
        '<td><input class="bl-input" id="blDateProgram" value="' + esc(d.program) + '"></td>' +
        '<td><input class="bl-input" id="blDateBatch" value="' + esc(d.batch) + '"></td>' +
        '<td><input class="bl-input" type="date" id="blDateSince" value="' + esc(d.sinceIso) + '"></td>' +
        '<td><input class="bl-input" type="date" id="blDateUntil" value="' + esc(d.validUntilIso) + '"></td>' +
        '<td colspan="2"><input class="bl-input" id="blDateNote" value="' + esc(d.note) + '" placeholder="note"></td>' +
        '<td class="bl-actions"><button class="btn-sm teal" data-act="dates-save" data-row="' + d.row + '"' + disabled() + ">Save</button>" +
        '<button class="btn-sm" data-act="dates-cancel">Cancel</button></td></tr>';
    }
    return "<tr>" +
      "<td>" + esc(d.program) + "</td>" +
      '<td><div class="bl-main">' + esc(d.batch) + "</div>" + (d.note ? '<div class="bl-sub">' + esc(d.note) + "</div>" : "") + "</td>" +
      "<td>" + (d.since ? esc(d.since) : '<span class="badge badge-error">no date</span>') + "</td>" +
      "<td>" + esc(d.validUntil) + "</td>" +
      "<td>" + (d.matched ? '<span class="badge badge-info">' + d.matched + " pages</span>" : '<span class="bl-muted">0 pages</span>') +
      (d.unknown ? ' <span class="bl-muted" title="Pages of this program whose student is not in the PROGRAM tab">+' + d.unknown + " unknown</span>" : "") +
      (d.other ? ' <span class="bl-muted">' + d.other + " other batch</span>" : "") + "</td>" +
      '<td class="bl-sub">' + (d.updatedAt ? esc(d.updatedAt) + "<br>" + esc(d.updatedBy) + " · " + esc(d.pagesUpdated) + " updated" : "never") + "</td>" +
      '<td class="bl-actions">' +
      '<button class="btn-sm" data-act="dates-preview" data-row="' + d.row + '"' + disabled() + ">Preview</button>" +
      '<button class="btn-sm teal" data-act="dates-run" data-row="' + d.row + '"' + disabled() + ">Update dates</button>" +
      '<button class="btn-sm" data-act="dates-edit" data-row="' + d.row + '"' + disabled() + ">Edit</button>" +
      "</td></tr>";
  }

  var dateCell = function (value) {
    return value ? esc(value) : '<span class="bl-muted">not found</span>';
  };

  function datesPreviewPanel() {
    var p = state.datesPreview;
    if (!p) return "";
    var now = p.now || [];
    var nowTable = now.length
      ? "<h4>Dates on the pages now" + (p.matched.length > now.length ? " (first " + now.length + " of " + p.matched.length + ")" : "") + "</h4>" +
        '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Page</th><th>SINCE</th><th>VALID UNTIL</th><th>DATE OF MEMBERSHIP</th></tr></thead><tbody>' +
        now.map(function (x) {
          if (x.error) return "<tr><td>" + link(x.url, x.title) + '</td><td colspan="3"><span class="badge badge-error">' + esc(x.error) + "</span></td></tr>";
          return "<tr><td>" + link(x.url, x.title) + "</td><td>" + dateCell(x.since) + "</td><td>" + dateCell(x.validUntil) + "</td><td>" + dateCell(x.dateOfMembership) + "</td></tr>";
        }).join("") + "</tbody></table></div>"
      : "";
    var computed = p.computedUntil
      ? '<p class="hint">VALID UNTIL is empty in the sheet: ' + esc(p.validUntil) + " (SINCE + 2 years) will be used and written to the sheet.</p>"
      : "";
    return '<div class="card bl-panel"><div class="card-header"><h3>Preview — ' + esc(p.program + " " + p.batch) + ": " + esc(p.since) + " → " + esc(p.validUntil) + "</h3>" +
      '<div class="card-actions"><button class="btn-sm teal" data-act="dates-run" data-row="' + p.row + '"' + disabled() + ">Update these " + p.matched.length + " pages</button>" +
      '<button class="btn-sm" data-act="dates-clear">Close</button></div></div>' +
      '<div class="card-body">' + computed + nowTable +
      '<div class="bl-grid" style="margin-top:12px;">' +
      "<div><h4>Will be updated (" + p.matched.length + ")</h4>" + pageList(p.matched) + "</div>" +
      "<div><h4>Student not in PROGRAM (" + p.unknown.length + ")</h4>" + pageList(p.unknown) + "</div>" +
      "<div><h4>Another batch (" + p.other.length + ")</h4>" + pageList(p.other) + "</div>" +
      "</div></div></div>";
  }

  function datesResultPanel() {
    var r = state.datesResult;
    if (!r) return "";
    return '<div class="card bl-panel"><div class="card-header"><h3>' + esc(r.program + " " + r.batch) + " — " + r.updated + " updated, " + r.unchanged + " already correct, " + r.errors + " errors</h3>" +
      '<div class="card-actions"><button class="btn-sm" data-act="dates-clear">Close</button></div></div>' +
      '<div class="card-body"><div class="bl-wrap"><table class="bl-table"><thead><tr><th>Page</th><th>Result</th><th>Changed</th><th>Notes</th></tr></thead><tbody>' +
      (r.results || []).map(function (x) {
        return "<tr><td>" + link(x.url, x.title) + "</td><td>" + badge(x.status) + "</td><td>" + chips(x.fields) + "</td>" +
          '<td class="bl-sub">' + (x.notes || []).map(esc).join("; ") + "</td></tr>";
      }).join("") + "</tbody></table></div></div></div>";
  }

  function datesTab() {
    var rows = (state.data && state.data.dates) || [];
    return '<div class="card"><div class="card-header"><h3>BLOG DATES</h3>' +
      '<label class="bl-check"><input type="checkbox" data-change="dates-bytitle"' + (state.byTitle ? " checked" : "") + "> also pages whose title carries the batch name</label></div>" +
      '<div class="card-body"><p class="hint">A page belongs to a batch through the student\'s e-mail in the PROGRAM tab (GROUPS). Preview a batch to see exactly which pages are covered before anything changes.</p>' +
      '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Program</th><th>Batch</th><th>Since</th><th>Valid until</th><th>Pages</th><th>Last run</th><th></th></tr></thead><tbody>' +
      rows.map(datesRow).join("") + "</tbody></table></div></div></div>" +
      datesPreviewPanel() + datesResultPanel();
  }

  /* ---------- Pictures (Drive) ---------- */

  function photosResult(p) {
    var chosen = Object.keys(state.picks).filter(function (row) { return state.picks[row]; });
    var total = p.matches.length + chosen.length;
    var notPublic = p.matches.filter(function (m) { return !m.public; }).length;
    var skipped = p.skipped || [];
    var where = function (f) { return f && f.folder ? ' <span class="bl-sub">' + esc(f.folder) + "</span>" : ""; };
    return '<div class="card bl-panel"><div class="card-header"><h3>' + p.files + " files" + (p.folders ? " in " + p.folders + " sub-folder(s)" : "") + " · " + p.matches.length + " paired · " + p.ambiguous.length +
      " need a choice · " + p.rowsWithoutFile.length + " rows without a file</h3>" +
      '<div class="card-actions">' +
      (notPublic ? '<button class="btn-sm" data-act="photos-public-all"' + disabled() + ">Make " + notPublic + " picture(s) public</button>" : "") +
      '<button class="btn-sm teal" data-act="photos-apply"' + (total && !state.busy ? "" : " disabled") + ">Write " + total + " picture link(s) to the sheet</button></div></div>" +
      '<div class="card-body">' +
      (p.truncated ? '<p class="hint"><b>Not everything was read.</b> The folder holds more pictures or folders than one scan takes. Scan the folder of one program or one batch instead.</p>' : "") +
      (p.matches.length
        ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Row</th><th>Student</th><th>File</th><th>Matched by</th><th>Anyone with the link?</th></tr></thead><tbody>' +
          p.matches.map(function (m) {
            return "<tr><td>" + m.row + '</td><td><div class="bl-main">' + esc(m.fullName) + '</div><div class="bl-sub">' + esc(m.program) + "</div></td>" +
              '<td><a class="bl-link" href="https://drive.google.com/file/d/' + esc(m.fileId) + '/view" target="_blank" rel="noopener noreferrer">' + esc(m.fileName) + "</a>" + where(m) + "</td>" +
              '<td><span class="bl-chip">' + esc(m.how) + "</span></td>" +
              /* The answer, not a press: one press at the top of the card opens
                 every closed picture of this scan, and the same answer is
                 given per student in Update Blogger → No poster. */
              "<td>" + (m.public ? '<span class="badge badge-success">yes</span>'
                : '<span class="badge badge-warning">no</span>') + "</td></tr>";
          }).join("") + "</tbody></table></div>"
        : '<p class="hint">No file could be paired without doubt.</p>') +
      (notPublic ? '<p class="hint">A picture that is not shared with “anyone with the link” will not show on the public page. Make those ' + notPublic + " file(s) public, or ask the owner of the folder to do it.</p>" : "") +
      (p.matches.length ? '<p class="hint">Next: <b>Update Details</b> puts the link of every row into the student picture of its page.</p>' : "") +
      (p.ambiguous.length
        ? "<h4>Needs a choice</h4><div class=\"bl-wrap\"><table class=\"bl-table\"><thead><tr><th>Row</th><th>Student</th><th>Choose the file</th></tr></thead><tbody>" +
          p.ambiguous.map(function (a) {
            return "<tr><td>" + a.row + "</td><td>" + esc(a.fullName) + '</td><td><select class="bl-input" data-change="photos-pick" data-row="' + a.row + '"><option value="">—</option>' +
              a.files.map(function (f) {
                return '<option value="' + esc(f.fileId) + '"' + (state.picks[a.row] === f.fileId ? " selected" : "") + ">" + esc(f.fileName) + (f.folder ? " — " + esc(f.folder) : "") + "</option>";
              }).join("") + "</select></td></tr>";
          }).join("") + "</tbody></table></div>"
        : "") +
      (skipped.length
        ? "<h4>Left out on purpose (" + skipped.length + ")</h4>" + pageList(skipped) +
          '<p class="hint">The file name of these pictures says not to post them, so they are never paired.</p>'
        : "") +
      '<div class="bl-grid" style="margin-top:12px;">' +
      "<div><h4>Rows without a picture file (" + p.rowsWithoutFile.length + ")</h4>" + pageList(p.rowsWithoutFile) + "</div>" +
      "<div><h4>Files that fit nobody (" + p.unmatchedFiles.length + ")</h4>" + pageList(p.unmatchedFiles) + "</div>" +
      "</div></div></div>";
  }

  function photosTab() {
    var g = (state.data && state.data.google) || {};
    var reader = g.drive === "service-account" ? g.serviceAccount : "the connected Google account";
    return '<div class="card"><div class="card-header"><h3>Student pictures from Google Drive</h3></div><div class="card-body">' +
      '<p class="hint">The picture of a page is a Google Drive file. Paste the folder that holds the pictures: it and every folder inside it (the program and batch folders) are read, and the files are paired with the students by their file name. Nothing is written until you say so. The column of the sheet is still named IMGUR LINK; it now holds Drive links.</p>' +
      '<div class="bl-inline">' +
      '<input class="bl-input" id="blFolder" style="min-width:320px" value="' + esc(state.folderId) + '" placeholder="Drive folder link or id">' +
      '<label class="bl-check"><input type="checkbox" data-change="photos-all"' + (state.photosAll ? " checked" : "") + "> include rows that already have a picture</label>" +
      '<button class="btn-sm teal" data-act="photos-scan"' + disabled() + ">Scan folder</button>" +
      "</div>" +
      '<p class="hint" style="margin-top:8px;">Drive is read as ' + esc(g.drive === "none" ? "nothing: Google is not configured" : reader) + ". A folder that is not shared with it cannot be listed.</p>" +
      "</div></div>" +
      (state.photos ? photosResult(state.photos) : "");
  }

  /* ---------- Pages ---------- */

  function syncPanel(s) {
    return '<div class="bl-panel-note">' +
      (s.dry ? "Checked " : "Walked ") + s.walked + " pages of the blog: <strong>" + s.changed + "</strong> row(s) " + (s.dry ? "differ" : "refreshed") +
      ", " + s.notInSheet + " blog page(s) are not in the sheet" +
      (s.missing.length ? ", <strong>" + s.missing.length + "</strong> row(s) of the sheet are gone from the blog" : "") + "." +
      (s.sample.length ? "<h4>Rows that differ</h4>" + pageList(s.sample.map(function (x) { return { title: "row " + x.row + ": " + x.title, url: x.url }; })) : "") +
      (s.missing.length ? "<h4>Gone from the blog</h4>" + pageList(s.missing) : "") +
      "</div>";
  }

  function pagesTab() {
    var list = state.pages;
    return '<div class="card"><div class="card-header"><h3>FOR BLOGGER</h3>' +
      '<div class="card-actions"><button class="btn-sm" data-act="pages-sync-dry"' + disabled() + ">Check against the blog</button>" +
      '<button class="btn-sm teal" data-act="pages-sync"' + disabled() + ">Refresh titles and links</button></div></div>" +
      '<div class="card-body"><p class="hint">“Refresh” walks the pages of the blog and corrects the title, status and link of the rows that are already in the sheet. Pages that are not in the sheet are only counted: the sheet is a list of passers, not a copy of the whole blog.</p>' +
      '<div class="bl-inline"><input class="bl-input" id="blPagesQuery" data-input="pages-query" value="' + esc(state.pagesQuery) + '" placeholder="name, e-mail or program" style="min-width:240px">' +
      '<button class="btn-sm" data-act="pages-search"' + disabled() + ">Search</button></div>" +
      (state.sync ? syncPanel(state.sync) : "") +
      (list
        ? '<p class="hint" style="margin-top:10px;">' + list.found + " of " + list.total + " rows" + (list.found > list.pages.length ? " (first " + list.pages.length + " shown)" : "") + "</p>" +
          '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Title</th><th>Program</th><th>Status</th><th>E-mail</th><th></th></tr></thead><tbody>' +
          list.pages.map(function (p) {
            return '<tr><td><div class="bl-main">' + esc(p.title) + "</div></td><td>" + esc(p.program) + "</td><td>" + esc(p.pageStatus) + '</td><td class="bl-sub">' + esc(p.email) + "</td><td>" + link(p.url, "open") +
              (p.pageId ? ' <button class="btn-sm" data-act="page-backup" data-page-id="' + esc(p.pageId) + '"' + disabled() + ">Back up</button>" : "") + "</td></tr>";
          }).join("") + "</tbody></table></div>"
        : '<p class="hint" style="margin-top:10px;">Type a name and press Search.</p>') +
      "</div></div>" +
      backupsCard();
  }

  /* The kept copies: what was saved before a page was changed, and the way
     to put one back. */
  function backupsCard() {
    var list = state.backups;
    if (!list) return "";
    return '<div class="card" style="margin-top:12px;"><div class="card-header"><h3>Kept copies of the pages</h3>' +
      '<div class="card-actions"><button class="btn-sm" data-act="backups-refresh"' + disabled() + ">Refresh</button></div></div>" +
      '<div class="card-body"><p class="hint">A copy of a page is kept before it is changed or deleted, and by “Back up” in the list above. ' +
      "“Restore” puts the copy back on the blog; the page as it is right now is kept as a new copy first, so a restore can be undone. " +
      "The last " + (state.backupsKeep || 10) + " copies of each page are kept.</p>" +
      (list.length
        ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>Page</th><th>Kept</th><th>Why</th><th>By</th><th></th></tr></thead><tbody>' +
          list.map(function (b) {
            return '<tr><td><div class="bl-main">' + esc(b.title || b.pageId) + '</div><div class="bl-sub">' + esc(b.pageId) + "</div></td>" +
              '<td class="bl-nowrap">' + esc(b.at) + '</td><td class="bl-sub">' + esc(b.reason || "—") + '</td><td class="bl-sub">' + esc(b.by || "—") + "</td>" +
              '<td><button class="btn-sm" data-act="page-restore" data-id="' + esc(b.id) + '" data-page-id="' + esc(b.pageId) + '"' + disabled() + ">Restore</button></td></tr>";
          }).join("") + "</tbody></table></div>"
        : '<p class="hint">No copies yet. “Back up” in the list above keeps the first one.</p>') +
      "</div></div>";
  }

  /* ---------- Activity, Setup ---------- */

  function activityTab() {
    var log = (state.data && state.data.log) || [];
    return '<div class="card"><div class="card-header"><h3>LOG — the last ' + log.length + " entries</h3></div><div class=\"card-body\">" +
      (log.length
        ? '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead><tbody>' +
          log.map(function (x) {
            return '<tr><td class="bl-nowrap">' + esc(x.at) + '</td><td class="bl-sub">' + esc(x.user) + "</td><td>" + esc(x.action) + "</td><td>" + esc(x.details) + "</td></tr>";
          }).join("") + "</tbody></table></div>"
        : '<p class="hint">The LOG tab is empty.</p>') +
      "</div></div>";
  }

  function setupTab() {
    var d = state.data || {};
    var g = d.google || {};
    var rows = [
      ["Workbook", d.sheetId, "BLOGGER_SHEET_ID"],
      ["Blog", (d.blogUrl || "https://www.acti-passers.com") + " (id " + d.blogId + ")", "BLOGGER_BLOG_ID"],
      ["Registration sheet (New Batch)", d.registrationSheetId || "not set", "BLOGGER_REGISTRATION_SHEET_ID"],
      ["Picture folder", d.photoFolderId || "not set", "BLOGGER_PHOTO_FOLDER_ID"],
      ["Picture width on the page", d.photoWidth + " px", "BLOGGER_PHOTO_WIDTH"],
      ["Certification logo", d.logoUrl || "left as it is on every page", "BLOGGER_LOGO_URL"],
      ["Pictures that are not in Drive", d.allowOtherPhotos ? "accepted" : "skipped", "BLOGGER_ALLOW_OTHER_PHOTOS"],
      ["Service account", (g.serviceAccount || "not configured") + (g.serviceAccountAllowed ? " (fallback allowed)" : " (not used: everything runs as the connected account)"), "GOOGLE_SERVICE_ACCOUNT_JSON"]
    ];
    return '<div class="card"><div class="card-header"><h3>Settings</h3></div><div class="card-body">' +
      '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>What</th><th>Value</th><th>Vercel variable</th></tr></thead><tbody>' +
      rows.map(function (r) { return "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td><td><code>" + esc(r[2]) + "</code></td></tr>"; }).join("") +
      "</tbody></table></div></div></div>" +
      '<div class="card"><div class="card-header"><h3>Connecting Google</h3></div><div class="card-body">' +
      '<ol class="bl-steps">' +
      "<li>The OAuth consent screen of the Google Cloud project must be <strong>In production</strong>. In “Testing” a refresh token expires after 7 days.</li>" +
      "<li>The account must be an <strong>Admin</strong> of the blog: Blogger → Settings → Permissions → Blog admins and authors. An Author (" +
      '"contributor") may only edit the posts it created itself, and the passer pages were created by another account.</li>' +
      "<li>Open <code>/api/google/connect?key=&lt;CRON_SECRET&gt;</code> and sign in as <strong>management@actinst.com</strong>.</li>" +
      "<li>Google shows “This app isn't verified”: choose Advanced → Go to ACTI Control Center → Continue. The app asks for four scopes: gmail.send, blogger, drive and spreadsheets.</li>" +
      "<li>Copy the refresh token into Vercel → Settings → Environment Variables as <code>GOOGLE_OAUTH_REFRESH_TOKEN</code> (Production, Preview, Development), then redeploy.</li>" +
      "<li>The workbook and the picture folder must be shared with the account that is used: the connected account, or the service account when the connected token has no Sheets or Drive scope.</li>" +
      "</ol></div></div>" + toolsCard();
  }

  /* ---------- mounting ---------- */

  function mount(el, dependencies) {
    root = el;
    deps = dependencies || {};
    state.active = true;
    if (root.addEventListener && !root.__bloggerBound) {
      root.__bloggerBound = true;
      root.addEventListener("click", onClick);
      /* Escape puts a poster away, the same as a press outside it. It is bound
         on the page, because the key is pressed while the picture has no focus
         of its own. */
      if (global.document && global.document.addEventListener) {
        global.document.addEventListener("keydown", function (event) {
          if (!state.posterZoom) return;
          if (event && (event.key === "Escape" || event.key === "Esc")) {
            state.posterZoom = null;
            paint();
          }
        });
      }
      root.addEventListener("input", onInput);
      root.addEventListener("change", onChange);
    }
    if (!state.data && !state.loading) return load(false);
    paint();
    return Promise.resolve();
  }

  function unmount() {
    state.active = false;
  }

  return {
    mount: mount,
    unmount: unmount,
    TABS: TABS,
    /* for the tests */
    _test: {
      state: state,
      html: html,
      detailsTable: detailsTable,
      ACTIONS: ACTIONS,
      INPUTS: INPUTS,
      CHANGES: CHANGES,
      onClick: onClick,
      onInput: onInput,
      onChange: onChange,
      setDeps: function (d) { deps = d || {}; },
      setRoot: function (el) { root = el; },
      paint: paint
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
