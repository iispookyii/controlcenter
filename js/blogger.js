/* ==========================================================================
   CONTROL CENTER — Blogger Automation

   One menu, many tabs. Everything on this page comes from the ACTI workbook
   through /api/blogger (api/blogger.js); nothing is kept in the browser.

     Overview          what is connected, what is waiting
     New Batch         the list of a new batch: upload, check, save to INTAKE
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

  var TABS = [
    { key: "overview", label: "Overview" },
    { key: "intake", label: "New Batch" },
    { key: "details", label: "Update Details" },
    { key: "passwords", label: "Passwords" },
    { key: "dates", label: "Update Dates" },
    { key: "photos", label: "Pictures (Drive)" },
    { key: "pages", label: "Pages" },
    { key: "activity", label: "Activity" },
    { key: "drafts", label: "Drafts" },
    { key: "setup", label: "Setup" }
  ];

  var state = {
    tab: "overview",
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
    sync: null,
    intake: null,           // the last intake_check / intake_save answer
    intakeFile: null,       // { filename, base64 } of the chosen file
    intakeProgram: "",
    intakeBatch: "",
    intakeList: null,       // the INTAKE tab as the server lists it
    intakeLoading: false,
    intakeOnlyBlocked: false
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

  var disabled = function () { return state.busy ? "disabled" : ""; };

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

  var chips = function (list) {
    return (list || []).map(function (item) { return '<span class="bl-chip">' + esc(item) + "</span>"; }).join(" ");
  };

  var thumb = function (url) {
    return url ? '<img class="bl-thumb" src="' + esc(url) + '" alt="" loading="lazy">' : '<span class="bl-muted">none</span>';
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

  /* One action. options: { into: "state key", toast: "text" } */
  function call(payload, options) {
    var opts = options || {};
    if (state.busy) return Promise.resolve(null);
    state.busy = true;
    state.notice = null;
    paint();
    return deps.api.bloggerAction(payload).then(function (res) {
      state.busy = false;
      if (opts.into) state[opts.into] = res;
      state.notice = { text: opts.toast || "Done.", error: false };
      paint();
      return res;
    }).catch(function (e) {
      state.busy = false;
      state.notice = { text: message(e), error: true };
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
    if (!file) { state.intakeFile = null; paint(); return null; }
    return readFile(file).then(function (upload) {
      state.intakeFile = upload;
      state.notice = { text: upload.filename + " is ready. Press “Check list”.", error: false };
      paint();
    }).catch(function (e) {
      state.intakeFile = null;
      state.notice = { text: message(e), error: true };
      paint();
    });
  }

  function intakePayload(action) {
    return {
      action: action,
      file: state.intakeFile,
      program: state.intakeProgram,
      batch: state.intakeBatch
    };
  }

  function intakeCheck() {
    if (!state.intakeFile) {
      state.notice = { text: "Choose the CSV or Excel file of the students first.", error: true };
      paint();
      return null;
    }
    state.intake = null;
    return call(intakePayload("intake_check"), { into: "intake", toast: "The list was checked. Nothing was written." });
  }

  function intakeSave() {
    if (!state.intakeFile) {
      state.notice = { text: "Choose the CSV or Excel file of the students first.", error: true };
      paint();
      return null;
    }
    var total = state.intake ? state.intake.total : 0;
    if (!ask("Save " + (total ? total + " student(s)" : "the list") + " to the INTAKE tab of the workbook?")) return null;
    return call(intakePayload("intake_save"), { into: "intake", toast: "The list was saved." }).then(function (res) {
      if (!res) return null;
      toast(res.saved + " student(s) saved to INTAKE" + (res.skipped.length ? ", " + res.skipped.length + " already there" : "") + ".", "success");
      return intakeLoad();
    });
  }

  function intakeStudentsTable(students) {
    return '<div class="bl-wrap"><table class="bl-table"><thead><tr><th>#</th><th>Student</th><th>E-mail</th><th>Program / batch</th><th>Course / school</th><th>2x2</th><th>Consent</th><th>Needs</th></tr></thead><tbody>' +
      students.map(function (s) {
        var needs = (s.warnings || []).map(function (w) {
          return '<span class="bl-chip' + (w.blocking ? " bl-chip-warn" : "") + '">' + esc(w.text) + "</span>";
        }).join("");
        return "<tr><td>" + esc(s.line || s.row) + '</td><td><div class="bl-main">' + esc(s.displayName || s.fullName || "—") + '</div><div class="bl-sub">' + esc(s.fullName || "") + "</div></td>" +
          '<td class="bl-sub">' + esc(s.sourceEmail || "—") + "</td>" +
          "<td>" + esc(s.program || "—") + '<div class="bl-sub">' + esc(s.batch ? "Batch " + s.batch : "no batch") + "</div></td>" +
          '<td><div class="bl-main">' + esc(s.course || "—") + '</div><div class="bl-sub">' + esc(s.school || "") + "</div></td>" +
          "<td>" + thumb(s.photoUrl) + "</td>" +
          "<td>" + (s.consentYes ? '<span class="badge badge-success">YES</span>' : '<span class="badge badge-warning">NO</span>') + "</td>" +
          "<td>" + (s.blocked ? '<span class="badge badge-error">NEEDS FIXING</span>' : '<span class="badge badge-success">READY</span>') +
          (needs ? '<div class="bl-chips">' + needs + "</div>" : "") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }

  function intakeResult(r) {
    var reg = r.registration || {};
    var file = r.file || {};
    var missing = file.missingColumns || [];
    var shown = state.intakeOnlyBlocked ? r.students.filter(function (s) { return s.blocked; }) : r.students;
    return '<div class="card"><div class="card-header"><h3>' + (r.dryRun ? "Checked: " : "Saved: ") + esc(file.name || "the list") + "</h3>" +
      '<div class="card-actions">' + (r.dryRun ? '<button class="btn-sm teal" data-act="intake-save"' + disabled() + ">Save to INTAKE</button>" : "") +
      '<button class="btn-sm" data-act="intake-clear">Clear</button></div></div><div class="card-body">' +
      '<div class="bl-kv"><span class="badge badge-info">' + r.total + " students</span>" +
      '<span class="badge badge-success">' + r.ready + " ready</span>" +
      (r.blocked ? '<span class="badge badge-warning">' + r.blocked + " need fixing</span>" : "") +
      (missing.length ? '<span class="badge badge-warning">not in the file: ' + esc(missing.join(", ")) + "</span>" : "") +
      "</div>" +
      '<p class="hint">Registration sheet: ' + reg.rows + " student(s) in " + (reg.tabs || []).length + " tab(s)" +
      (reg.duplicates && reg.duplicates.length ? ", " + reg.duplicates.length + " e-mail(s) listed twice" : "") + ". " +
      (r.dryRun
        ? "Nothing was written yet."
        : "<strong>" + r.saved + "</strong> row(s) written to the INTAKE tab" + (r.saved ? " (rows " + r.firstRow + "–" + r.lastRow + ")" : "") +
          (r.skipped && r.skipped.length ? ", " + r.skipped.length + " already there" : "") + ".") + "</p>" +
      (r.blocked ? '<label class="bl-check" style="margin-bottom:8px;"><input type="checkbox" data-change="intake-blocked"' + (state.intakeOnlyBlocked ? " checked" : "") + "> show only the students that need fixing</label>" : "") +
      '<div id="blIntakeTable">' + intakeStudentsTable(shown) + "</div></div></div>";
  }

  function intakeListCard() {
    var list = state.intakeList;
    return '<div class="card"><div class="card-header"><h3>The INTAKE tab</h3>' +
      '<div class="card-actions"><button class="btn-sm" data-act="intake-refresh"' + disabled() + ">" + (state.intakeLoading ? "Loading…" : "Refresh") + "</button></div></div>" +
      '<div class="card-body">' +
      (list
        ? (list.exists
          ? '<p class="hint">' + list.total + " student(s) in INTAKE: " + list.ready + " ready, " + list.blocked + " need fixing" +
            (list.total > list.rows.length ? " (the newest " + list.rows.length + " shown)" : "") + ".</p>" + intakeStudentsTable(list.rows)
          : '<p class="hint">The workbook has no INTAKE tab yet. It is created the first time a list is saved.</p>')
        : '<p class="hint">Press Refresh to list the students that were saved.</p>') +
      "</div></div>";
  }

  function intakeTab() {
    var f = state.intakeFile;
    return '<div class="card"><div class="card-header"><h3>Upload the list of students</h3></div><div class="card-body">' +
      '<p class="hint">A CSV or Excel (.xlsx) file with one student per row and these columns: <code>SOURCE EMAIL, FIRST NAME, MIDDLE NAME, LAST NAME, FULL NAME, ELIGIBILITY, COURSE, SCHOOL, ADDRESS, 2X2, CONSENT, REMARKS, PROGRAM, BATCH</code>. ' +
      "Only the e-mail is required: every student is looked up in the registration sheet by e-mail address, and what the list leaves blank is taken from there. " +
      "Put the Google Drive link of the student's 2x2 picture in <code>2X2</code>; when it is blank, the 2x2 the student uploaded in the registration form is used. " +
      "The 2x2 goes into the student's poster, and the poster is the picture of the student's page. " +
      "Nothing is written to the workbook until you press “Save to INTAKE”.</p>" +
      '<div class="bl-inline">' +
      '<input type="file" id="blIntakeFile" data-change="intake-file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">' +
      (f ? '<span class="badge badge-info">' + esc(f.filename) + "</span>" : '<span class="bl-muted">no file chosen</span>') +
      "</div>" +
      '<div class="bl-inline" style="margin-top:8px;">' +
      '<input class="bl-input" id="blIntakeProgram" data-input="intake-program" value="' + esc(state.intakeProgram) + '" placeholder="Program (when the list has none)">' +
      '<input class="bl-input" id="blIntakeBatch" data-input="intake-batch" value="' + esc(state.intakeBatch) + '" placeholder="Batch (when the list has none)">' +
      '<button class="btn-sm teal" data-act="intake-check"' + disabled() + ">Check list</button>" +
      '<button class="btn-sm" data-act="intake-clear"' + disabled() + ">Clear</button>" +
      "</div></div></div>" +
      (state.intake ? intakeResult(state.intake) : "") +
      intakeListCard();
  }

  /* ---------- what the buttons do ---------- */

  var ACTIONS = {
    tab: function (el) {
      state.tab = el.getAttribute("data-tab") || "overview";
      state.notice = null;
      paint();
      if (state.tab === "intake" && state.intakeList === null) return intakeLoad();
      return null;
    },
    refresh: function () { return load(true); },
    back: function () { if (deps.back) deps.back(); },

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
    "photos-public": function (el) {
      var fileId = el.getAttribute("data-file") || "";
      if (!ask("Make this picture visible to anyone with the link? It will show on the public page.")) return null;
      return call({ action: "make_photo_public", fileId: fileId }, { toast: "The picture is public." }).then(function (res) {
        return res ? photosScan() : null;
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
    "intake-refresh": function () { return intakeLoad(); },
    "intake-clear": function () {
      state.intake = null;
      state.intakeFile = null;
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
    }
  };

  var INPUTS = {
    "details-search": function (el) {
      state.search = String(el.value || "");
      repaint("blDetailsList", detailsTable());
    },
    "pages-query": function (el) {
      state.pagesQuery = String(el.value || "");
    },
    "intake-program": function (el) { state.intakeProgram = String(el.value || ""); },
    "intake-batch": function (el) { state.intakeBatch = String(el.value || ""); }
  };

  var CHANGES = {
    "details-filter": function (el) {
      state.filter = String(el.value || "all");
      repaint("blDetailsList", detailsTable());
    },
    "dates-bytitle": function (el) { state.byTitle = !!el.checked; },
    "photos-all": function (el) { state.photosAll = !!el.checked; },
    "photos-pick": function (el) { state.picks[el.getAttribute("data-row")] = String(el.value || ""); },
    "intake-file": function (el) { return intakeFileChosen(el); },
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
      if (t.key === "intake" && state.intakeList && state.intakeList.blocked) {
        extra = '<span class="badge badge-warning">' + state.intakeList.blocked + "</span>";
      }
      return '<button class="tab-btn' + (state.tab === t.key ? " active" : "") + '" data-act="tab" data-tab="' + t.key + '">' +
        "<span>" + esc(t.label) + "</span>" + extra + "</button>";
    }).join("") + "</div>";
  }

  function notice() {
    var parts = [];
    if (state.busy) {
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
    if (state.tab === "details") return detailsTab();
    if (state.tab === "passwords") return passwordsTab();
    if (state.tab === "dates") return datesTab();
    if (state.tab === "photos") return photosTab();
    if (state.tab === "pages") return pagesTab();
    if (state.tab === "activity") return activityTab();
    if (state.tab === "drafts") return '<div id="blDrafts"></div>';
    if (state.tab === "setup") return setupTab();
    return overviewTab();
  }

  function html() {
    return header() + tabs() + notice() + body();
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
    return '<div class="kpi-row">' +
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
      '<div class="card"><div class="card-header"><h3>How the tabs work</h3></div><div class="card-body">' +
      '<ol class="bl-steps">' +
      "<li><strong>Update Details</strong> pushes the picture, membership number, final grade and password of the BLOG UPDATES rows to their pages. Preview first: a preview changes nothing.</li>" +
      "<li><strong>Passwords</strong> fills the PASSWORD column with the Del123 rule.</li>" +
      "<li><strong>Update Dates</strong> sets SINCE, VALID UNTIL and DATE OF MEMBERSHIP for the pages of one batch.</li>" +
      "<li><strong>Pictures (Drive)</strong> pairs the files of a Drive folder with the students.</li>" +
      "<li>Every change is written back to the workbook (status, timestamp) and to its LOG tab.</li>" +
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
              "<td>" + (m.public ? '<span class="badge badge-success">yes</span>'
                : '<span class="badge badge-warning">no</span> <button class="btn-sm" data-act="photos-public" data-file="' + esc(m.fileId) + '"' + disabled() + ">Make public</button>") + "</td></tr>";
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
            return '<tr><td><div class="bl-main">' + esc(p.title) + "</div></td><td>" + esc(p.program) + "</td><td>" + esc(p.pageStatus) + '</td><td class="bl-sub">' + esc(p.email) + "</td><td>" + link(p.url, "open") + "</td></tr>";
          }).join("") + "</tbody></table></div>"
        : '<p class="hint" style="margin-top:10px;">Type a name and press Search.</p>') +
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
      "</ol></div></div>";
  }

  /* ---------- mounting ---------- */

  function mount(el, dependencies) {
    root = el;
    deps = dependencies || {};
    state.active = true;
    if (root.addEventListener && !root.__bloggerBound) {
      root.__bloggerBound = true;
      root.addEventListener("click", onClick);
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
