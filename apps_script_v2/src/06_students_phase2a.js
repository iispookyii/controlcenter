// ======================================================================
// 06. `STUDENTS` (33 cols A–AG — ang roster state ng V2) at `FOR BLOGGER` (8 CC cols)
//     AT PHASE 2A: `forBloggerList` (Preview → Apply) at `syncPages` (read-only GET sa Blogger)
// ======================================================================

function sFromRow(r, rowNum) {
  var s = {};
  for (var k in ST) s[k] = text(r[ST[k]]);
  s.pageId = cleanIdDigits(r[ST.pageId]);
  s.row = Number(rowNum) || 0;
  return s;
}
function titleNameOfSt(st) {
  var fn = text(st.fullName) || cleanNameFields(st.firstName, st.middleName, st.lastName).fullName;
  return [up(fn), programCodeOf(st.program) || up(st.program)].filter(Boolean).join(", ");
}
function sToRow(s) {
  // Laging 33 strings rectangular, clean full name (`FIRST M. LAST`):
  var c = cleanNameFields(s.firstName || s.fullName, s.middleName, s.lastName);
  var full = c.fullName || up(s.fullName);
  var arr = new Array(33).fill("");
  arr[ST.email] = normEmail(s.email);
  arr[ST.firstName] = c.firstName || text(s.firstName);
  arr[ST.middleName] = (s.middleName !== undefined && s.middleName !== null && text(s.middleName) !== "") ? up(s.middleName) : (c.middleName || "");
  arr[ST.lastName] = s.lastName ? up(s.lastName) : c.lastName;
  arr[ST.fullName] = full || text(s.fullName);
  arr[ST.program] = programCodeOf(s.program) || up(s.program);
  arr[ST.batch] = text(s.batch);
  arr[ST.examDate] = text(s.examDate);
  arr[ST.eligibility] = text(s.eligibility);
  arr[ST.course] = text(s.course);
  arr[ST.school] = text(s.school);
  arr[ST.address] = text(s.address);
  arr[ST.photo] = text(s.photo);
  arr[ST.signature] = text(s.signature); // signature sa STUDENTS col N (ID!) — hindi sa poster!
  arr[ST.consent] = text(s.consent);
  arr[ST.remarks] = cleanPosterRemarks([], s.remarks); // keep clean flags; no signature leak anywhere
  arr[ST.titleName] = text(s.titleName) || [arr[ST.fullName], arr[ST.program]].filter(Boolean).join(", ");
  arr[ST.pageId] = cleanIdDigits(s.pageId);   // col R `@` text
  arr[ST.pageStatus] = text(s.pageStatus);
  arr[ST.liveUrl] = text(s.liveUrl);
  arr[ST.qrLink] = text(s.qrLink);
  arr[ST.qrFileId] = text(s.qrFileId);        // col V `@`
  arr[ST.qrStatus] = text(s.qrStatus);
  arr[ST.qrPageUrl] = text(s.qrPageUrl);
  arr[ST.result] = text(s.result) ? up(s.result) : "";
  arr[ST.grade] = text(s.grade);
  arr[ST.certNo] = text(s.certNo);            // col AA `@`
  arr[ST.resultAt] = text(s.resultAt);
  arr[ST.nameDiff] = text(s.nameDiff);
  arr[ST.emailStatus] = text(s.emailStatus);
  arr[ST.emailAt] = text(s.emailAt);
  arr[ST.posterLink] = text(s.posterLink);
  arr[ST.updatedAt] = text(s.updatedAt) || nowStamp();
  return arr;
}
function studentKey(s) {
  var c = programCodeOf(s.program) || up(s.program);
  var fn = text(s.fullName) || cleanNameFields(s.firstName, s.middleName, s.lastName).fullName;
  return c + "|" + normBatch(s.batch) + "|" + lettersKey(fn);
}
function readStudents() {
  var g = readV2Table("STUDENTS", 33, ST_TEXT_COLS), list = [];
  g.rows.forEach(function (r, i) {
    var has = false;
    for (var c = 0; c < 33; c++) if (text(r[c]) !== "") { has = true; break; }
    if (has) list.push(sFromRow(r, i + 2)); // `row` = exact V2 sheet row number!
  });
  return { sh: g.sh, list: list };
}

// Targeted update ng isang estudyante sa kanyang eksaktong row sa V2 `STUDENTS` (HINDI nagri-reorder ng rows!):
function writeStudentRow(s) {
  var sh = v2Sheet("STUDENTS", true); // V2-only
  if (!s.row || s.row < 2) throw new Error("Invalid student row for STUDENTS write: " + s.row);
  ST_TEXT_COLS.forEach(function (c) { sh.getRange(s.row, c + 1).setNumberFormat("@"); });
  sh.getRange(s.row, 1, 1, 33).setValues([sToRow(s)]);
}
function writeStudentRowsBatch(stObjs) {
  (stObjs || []).forEach(function (s) { writeStudentRow(s); });
  SpreadsheetApp.flush();
}
function appendStudents(stListNew) {
  if (!stListNew || !stListNew.length) return;
  var sh = v2Sheet("STUDENTS", true); // V2-only
  var startR = sh.getLastRow() + 1;
  ST_TEXT_COLS.forEach(function (c) { sh.getRange(startR, c + 1, stListNew.length, 1).setNumberFormat("@"); });
  sh.getRange(startR, 1, stListNew.length, 33).setValues(stListNew.map(sToRow));
  SpreadsheetApp.flush();
}

// Merge helper (protected fields pinapanatili):
function mergeStudentObj(target, inc, fullProfile) {
  var fp = fullProfile !== false;
  function fill(k, v) { if (v !== undefined && v !== null && text(v) !== "") target[k] = v; }
  if (fp) {
    if (text(inc.firstName) || text(inc.lastName) || text(inc.fullName)) {
      var c = cleanNameFields(inc.firstName || inc.fullName, inc.middleName, inc.lastName);
      target.firstName = c.firstName; target.middleName = c.middleName; target.lastName = c.lastName; target.fullName = c.fullName;
    }
    if (text(inc.program)) target.program = programCodeOf(inc.program) || up(inc.program);
    target.batch = text(inc.batch);
    fill("examDate", inc.examDate); fill("eligibility", inc.eligibility);
    fill("course", inc.course); fill("school", inc.school); fill("address", inc.address);
    fill("photo", inc.photo); fill("signature", inc.signature); fill("consent", inc.consent);
    if (inc.remarks !== undefined) {
      var rNew = cleanPosterRemarks([], inc.remarks);
      if (NO_POST_RE.test(text(target.remarks)) && !NO_POST_RE.test(rNew)) rNew = rNew ? rNew + " · DONT POST" : "DONT POST";
      target.remarks = rNew;
    }
  }
  fill("titleName", inc.titleName); fill("pageId", cleanIdDigits(inc.pageId)); fill("pageStatus", inc.pageStatus);
  fill("liveUrl", inc.liveUrl); fill("qrLink", inc.qrLink); fill("qrFileId", inc.qrFileId); fill("qrStatus", inc.qrStatus);
  fill("qrPageUrl", inc.qrPageUrl); fill("result", inc.result); fill("grade", inc.grade); fill("certNo", inc.certNo);
  fill("resultAt", inc.resultAt); fill("nameDiff", inc.nameDiff); fill("emailStatus", inc.emailStatus);
  fill("emailAt", inc.emailAt); fill("posterLink", inc.posterLink);
  if (text(inc.email)) target.email = normEmail(inc.email);
  target.updatedAt = nowStamp();
}

function mergeStudentsInList(list, inc, fullProfile) {
  var target = null, pid = cleanIdDigits(inc.pageId);
  if (pid) for (var i = 0; i < list.length; i++) if (cleanIdDigits(list[i].pageId) === pid) { target = list[i]; break; }
  var k = studentKey(inc);
  if (!target) for (var j = 0; j < list.length; j++) if (studentKey(list[j]) === k) { target = list[j]; break; }
  if (!target) {
    target = sFromRow(new Array(33).fill(""), 0);
    target.email = ""; target.pageId = ""; target.row = 0;
    mergeStudentObj(target, inc, fullProfile);
    list.push(target);
    return target;
  }
  mergeStudentObj(target, inc, fullProfile);
  return target;
}

function writeWholeStudentsList(list) {
  // Para LANG sa full list builds (`forBloggerList` / import missing sa start — hindi sa gitnang Apply loop!):
  var rows = list.map(sToRow);
  writeV2Full("STUDENTS", specForTab("STUDENTS").headers.slice(), rows, { clearWidth: 33, textCols: ST_TEXT_COLS.slice() });
}

function titleCleanNameForPage(s) { return cleanNameFields(s.firstName || s.fullName, s.middleName, s.lastName).fullName; }

function fbRowFromSt(st) {
  return [
    text(st.titleName) || titleNameOfSt(st), text(st.fullName) || titleCleanNameForPage(st), text(st.pageStatus),
    cleanIdDigits(st.pageId), text(st.liveUrl), normEmail(st.email), up(programCodeOf(st.program) || st.program),
    text(st.result) ? up(st.result) : ""
  ]; // exact 8 columns A–H ng `FOR BLOGGER`!
}
function mergeForBloggerFromStudents(touchedList) {
  if (!touchedList || !touchedList.length) return 0;
  var g = readV2Table("FOR BLOGGER", 8, [3]), old = [];
  g.rows.forEach(function (r) { var a = r.slice(0, 8); if (a.some(function (x) { return text(x) !== ""; })) old.push(a); });
  var out = old.map(function (r) { return r.slice(); });
  touchedList.forEach(function (st) {
    var nr = fbRowFromSt(st), idx = -1;
    if (nr[3]) for (var i = 0; i < out.length; i++) if (cleanIdDigits(out[i][3]) === cleanIdDigits(nr[3])) { idx = i; break; }
    if (idx < 0) {
      var nk = lettersKey(nr[1]) + "|" + up(nr[6]);
      for (var j = 0; j < out.length; j++) if (lettersKey(out[j][1]) + "|" + up(out[j][6]) === nk) { idx = j; break; }
    }
    if (idx >= 0) {
      var oldR = out[idx];
      if (!nr[2] && text(oldR[2])) nr[2] = text(oldR[2]);
      if (!nr[3] && text(oldR[3])) nr[3] = text(oldR[3]);
      if (!nr[4] && text(oldR[4])) nr[4] = text(oldR[4]);
      if (!nr[7] && text(oldR[7])) nr[7] = text(oldR[7]);
      out[idx] = nr;
    } else out.push(nr);
  });
  writeV2Full("FOR BLOGGER", specForTab("FOR BLOGGER").headers.slice(), out, { clearWidth: 8, textCols: [3] });
  return touchedList.length;
}

// `STUDENTS` candidate builder mula sa poster candidates (`05`) para Phase 2A (`STUDENTS` 33 cols + `FOR BLOGGER`):
function candToStudentFields(c) {
  return {
    email: c.srcEmail || c.email || "", firstName: c.firstName, middleName: c.middleName, lastName: c.lastName, fullName: c.fullName,
    program: c.program, batch: c.batch, examDate: c.examDate, eligibility: c.eligibility, course: c.course, school: c.school,
    address: c.address, photo: c.photo, signature: c.signature, consent: c.consent, remarks: c.remarks,
    titleName: [c.fullName, c.program].filter(Boolean).join(", "), certNo: c.certNumber || ""
  };
}

// Menu item 9 (`forBloggerList` — user item: `Build / Refresh FOR BLOGGER List (Preview → Apply)`):
function actionForBloggerList(p) {
  var gVal = text(p.group || sVal(settingsMap(), "ACTIVE_BATCH", "CSA BATCH 18"));
  var cRes = buildPosterCandidates({ group: p.group === "" ? gVal : gVal, fromSource: p.fromSource === true, program: p.program });
  var existingSt = readStudents().list, stByKey = {};
  existingSt.forEach(function (st) { stByKey[studentKey(st)] = st; });
  var withPage = 0;
  cRes.candidates.forEach(function (c) {
    var inc = candToStudentFields(c), k = inc.program + "|" + normBatch(inc.batch) + "|" + lettersKey(inc.fullName);
    if (stByKey[k] && stByKey[k].pageId) withPage++;
  });

  if (p.dryRun !== false) {
    var rowsP = cRes.candidates.slice(0, 80).map(function (c) {
      var k = c.program + "|" + normBatch(c.batch) + "|" + lettersKey(c.fullName);
      var ex = stByKey[k];
      return [c.fullName, titleNameOfSt(c), c.program, c.batch, c.srcEmail || c.email, ex && ex.pageId ? ex.pageId : "(wala pa — i-Sync Pages!)"];
    });
    spSet("BV2_FB_LOCK", { group: gVal, program: p.program || "", fromSource: p.fromSource === true, ts: nowFull() });
    return {
      ok: true, mode: "preview", previewKey: "forBlogger", scope: { group: gVal, program: p.program, fromSource: p.fromSource === true },
      title: "Build / Refresh FOR BLOGGER List — Preview (dry run)",
      summary: { candidates: cRes.candidates.length, alreadyHavePageIdOnStudents: withPage, missingSourceDetails: cRes.candidates.filter(function (c) { return !c.matchedSource; }).length },
      message: "Dry run lamang — zero writes! Kapag pindutin mo ang **Apply Build**, imi-merge sa **V2 `STUDENTS` (33 cols)** at **V2 `FOR BLOGGER` (8 CC cols)** gamit ang clean name + program + batch (o `PAGE ID` una — hindi email lang!). Hindi binubura ang mga `PAGE ID`, `RESULT`, o QR details na nakasave na sa `STUDENTS`!",
      columns: ["FULL NAME", "TITLE NAME", "PROGRAM", "BATCH (GROUPS)", "EMAIL", "Current `PAGE ID` sa V2 `STUDENTS`"], rows: rowsP,
      links: [{ label: "Open V2 STUDENTS tab", url: v2TabUrl("STUDENTS") }, { label: "Open V2 FOR BLOGGER tab", url: v2TabUrl("FOR BLOGGER") }]
    };
  }
  // Apply (`dryRun === false`) — Preview lock required para pareho ang pattern ng Preview → Apply:
  var fbLock = spGet("BV2_FB_LOCK");
  if (!fbLock && p.forceApply !== true) {
    return { ok: false, needsPreview: true, error: "Mag-Preview muna (`Preview FOR BLOGGER List`) bago mag-Apply — para makita mo muna kung ilang rows ang lalagay sa `STUDENTS`!" };
  }

  // Apply (`dryRun === false`):
  var list = readStudents().list, touched = [], seenT = {};
  cRes.candidates.forEach(function (c) {
    var st = mergeStudentsInList(list, candToStudentFields(c), true);
    var kk = studentKey(st);
    if (!seenT[kk]) { seenT[kk] = true; touched.push(st); }
  });
  writeWholeStudentsList(list);
  mergeForBloggerFromStudents(touched);
  logRow(p.by || "phase2a", "FOR BLOGGER LIST (Build)", "Merged " + touched.length + " students sa V2 `STUDENTS` (" + list.length + ") at `FOR BLOGGER`. Scope: " + cRes.scopeLabel + ".");
  flushLogs();
  return {
    ok: true, mode: "done", title: "Build / Refresh FOR BLOGGER List — SAVED sa V2 ✓",
    summary: { studentsUpdatedInScope: touched.length, totalOnStudents: list.length },
    message: "Na-save sa **V2 `STUDENTS`** at **V2 `FOR BLOGGER`** lang (walang nilagyan sa labas ng V2!). Para hindi magdoble at para magamit agad ang `PAGE ID`s ng 27 existing pages ninyo, pindutin agad ang susunod na button sa baba: **`Sync Pages from Blogger`** (read-only `GET` sa Blogger!).",
    links: [{ label: "Open V2 STUDENTS (33 cols)", url: v2TabUrl("STUDENTS") }, { label: "Open V2 FOR BLOGGER (8 cols)", url: v2TabUrl("FOR BLOGGER") }],
    suggestNextAction: "syncPages"
  };
}

function cleanPageTitleName(rawTitle) {
  var t = text(rawTitle).replace(/\s*,\s*(?:QB\s*&\s*XA|QB&XA|NCB|CJB|CTP|CBLP|CAS|CSA|CIAS|CPS|CFRS|CFMA|CFAS)\s*$/i, "");
  return stripStaffNotes(t).toUpperCase();
}
function titleOrSlugHasProg(pg, code) {
  var want = up(code);
  if (!want) return true;
  var t = up(text(pg.title)), u = text(pg.url).toLowerCase();
  if (want === "QB&XA") return t.indexOf("QB") >= 0 || u.indexOf("quickbook") >= 0;
  if (u.indexOf("-" + want.toLowerCase() + ".html") >= 0) return true;
  var lc = t.lastIndexOf(",");
  if (lc >= 0 && t.slice(lc + 1).trim().split(/\s+/)[0] === want) return true;
  return false;
}

// Pag-load ng read-only `FOR BLOGGER` Page ID hints (galing sa `INTAKE_MASTER_ID` (`18Rk` — read-only!) + V2 `FOR BLOGGER`):
function getForBloggerHints(m) {
  var hints = [], seenP = {};
  function add(r, origin) {
    var pid = cleanIdDigits(r[3]);
    if (!pid || seenP[pid]) return;
    seenP[pid] = true;
    var title = text(r[0]), full = text(r[1]) || title, prog = programCodeOf(r[6]) || up(r[6]);
    hints.push({ pid: pid, title: title, full: full, clean: cleanPageTitleName(title || full), cleanFull: cleanPageTitleName(full || title), program: prog, email: normEmail(r[5]), url: text(r[4]), origin: origin });
  }
  var mId = sVal(m || settingsMap(), "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT);
  try { var ex = readExtValues(mId, "FOR BLOGGER", 8, []); ex.rows.forEach(function (r) { if (cleanIdDigits(r[3])) add(r, "External `FOR BLOGGER` (read-only)"); }); } catch (e) {}
  var own = readV2Table("FOR BLOGGER", 8, [3]);
  own.rows.forEach(function (r) { if (cleanIdDigits(r[3])) add(r, "V2 `FOR BLOGGER`"); });
  return hints;
}

// Action 10: `syncPages` — `Sync Pages from Blogger` (`LAHAT` GET sa Blogger — read-only on Blogger!).
// Writes lang sa V2 `STUDENTS` at V2 `FOR BLOGGER` ang `PAGE ID`, `PAGE STATUS`, `LIVE URL`.
// Cursor = JSON object (opaque sa Control Center — pinapasa lang pabalik hangga't `done: true`).
function actionSyncPages(p) {
  var m = settingsMap(), t0 = Date.now(), budgetMs = CFG.WORK_BUDGET_MS;
  var cursor = p.cursor && typeof p.cursor === "object" ? JSON.parse(JSON.stringify(p.cursor)) : {};
  if (!cursor.stage) cursor = { stage: "match", lastRow: 0, pageToken: "", totals: { linked: 0, checked: 0, stillNoPage: 0, ambig: 0 }, notes: [] };

  var stList = readStudents().list;
  var wantG = text(p.group || "");
  var isAll = !wantG || up(wantG) === "ALL";
  function inScope(st) {
    if (!isAll && normBatch(st.batch) !== normBatch(wantG) && !sameBatch(st.batch, wantG)) return false;
    if (p.program && programCodeOf(st.program) !== programCodeOf(p.program) && normBatch(p.program) !== "ALL") return false;
    return true;
  }

  // Pre-load `FOR BLOGGER` hints once per chunk (`getPage` pa rin ang final verifier):
  var hints = cursor.stage === "match" ? getForBloggerHints(m) : [];
  var claimed = {};
  stList.forEach(function (st) { if (st.pageId) claimed[st.pageId] = studentKey(st); });

  var changedRows = [], scanAllTargets = stList.filter(inScope).sort(function (a, b) { return a.row - b.row; });

  function applyPageToSt(st, pg, isKeep) {
    var stNow = up(pg.status || "LIVE");
    st.pageId = String(pg.id);
    st.pageStatus = stNow === "LIVE" ? "Published" : (stNow === "DRAFT" ? "Draft" : text(pg.status));
    st.liveUrl = text(pg.url) || st.liveUrl;
    st.titleName = st.titleName || titleNameOfSt(st);
    st.updatedAt = nowStamp();
    var innerN = readCellVal(String(pg.content || ""), "NAME");
    var cleanName = titleCleanNameForPage(st);
    if (innerN && cleanName && !namesMatchCleanly(innerN, cleanName)) {
      st.nameDiff = appendNoteOnce(st.nameDiff, "Page inner NAME: reads '" + innerN + "' (expected '" + cleanName + "')");
      if (cursor.notes.length < 12) cursor.notes.push("⚠️ INNER NAME MISMATCH — " + cleanName + " (Page ID " + st.pageId + "): sa loob ng page ay nakasulat na `" + innerN + "`! (Aayusin nito ng Phase 4 Blogger Updates kapag naka-on ang `Clean inner NAME` option.)");
    }
    writeStudentRow(st); // V2 `STUDENTS` lang (`@` sa PAGE ID)!
    claimed[st.pageId] = studentKey(st);
    if (changedRows.indexOf(st) < 0) changedRows.push(st);
    cursor.totals.linked++;
    if (isKeep) cursor.totals.kept = (cursor.totals.kept || 0) + 1;
    else cursor.totals.adopted = (cursor.totals.adopted || 0) + 1;
  }

  if (cursor.stage === "match") {
    // Process `STUDENTS` rows in scope one by one by `st.row` order — stateless cursor `lastRow`:
    for (var i = 0; i < scanAllTargets.length; i++) {
      var st = scanAllTargets[i];
      if (st.row <= Number(cursor.lastRow || 0)) continue;
      if (Date.now() - t0 > budgetMs - 3000) {
        mergeForBloggerFromStudents(changedRows); flushLogs();
        return syncChunkReturn(cursor, false, m, "Step 1: Matching sa `STUDENTS` PAGE ID at `FOR BLOGGER` hints (verification muna bago mag-sweep sa blog)...");
      }
      cursor.totals.checked++;
      var foundDone = false;

      // A) May `pageId` na sa `STUDENTS` — i-verify via `getPage`:
      if (cleanIdDigits(st.pageId)) {
        var r0 = bGetPage(st.pageId, m);
        if (r0.ok && r0.data && (up(r0.data.status || "LIVE") === "LIVE" || up(r0.data.status) === "DRAFT")) {
          applyPageToSt(st, r0.data, true); foundDone = true;
        } else if (r0.status === 404) {
          st.pageId = ""; st.pageStatus = "Page not found (404 sa Blogger)"; st.updatedAt = nowStamp();
          writeStudentRow(st);
        }
      }

      // B) Kung walang makuha dito, hanapin sa read-only `FOR BLOGGER` hints (lalo `18Rk` `FOR BLOGGER` — 56 CSA Page IDs doon!):
      if (!foundDone) {
        var codeS = programCodeOf(st.program) || up(st.program), cnFull = titleCleanNameForPage(st) || st.fullName;
        var candH = hints.filter(function (h) {
          if (claimed[h.pid] && claimed[h.pid] !== studentKey(st)) return false;
          if (codeS && h.program && h.program !== codeS) return false;
          if (st.email && h.email && !isSharedEmail(st.email) && st.email === h.email) return true;
          var hn = h.cleanFull || h.clean || h.title;
          if (hn && namesMatchCleanly(hn, cnFull)) return true;
          var sa = splitFullSimple(hn), sl = text(st.lastName), sf = text(st.firstName);
          return !!(sa.last && sl && lettersKey(sa.last) === lettersKey(sl) && firstWordClean(sa.first) === firstWordClean(sf));
        });
        var verP = {}, verList = [];
        for (var hi = 0; hi < candH.length; hi++) {
          if (Date.now() - t0 > budgetMs - 3000) break;
          var hh = candH[hi];
          if (verP[hh.pid]) continue;
          var gr = bGetPage(hh.pid, m);
          if (gr.ok && gr.data) {
            var pst = up(gr.data.status || "LIVE");
            if (pst === "LIVE" || pst === "DRAFT") { verP[hh.pid] = true; verList.push({ pid: hh.pid, pg: gr.data }); }
          }
        }
        if (verList.length === 1) { applyPageToSt(st, verList[0].pg, false); foundDone = true; }
        else if (verList.length > 1) {
          cursor.totals.ambig++;
          if (cursor.notes.length < 12) cursor.notes.push("Ambiguous (hindi ni-link para hindi mapunta sa maling page): " + st.fullName + " → candidates: " + verList.map(function (v) { return v.pid + " (" + v.pg.title + ")"; }).join(" | "));
          cursor.lastRow = st.row;
          continue;
        }
      }

      cursor.lastRow = st.row;
      if (!foundDone && p.includeBlogList === false) {
        cursor.totals.stillNoPage++;
        if (cursor.notes.length < 12) cursor.notes.push("No page yet: " + (titleCleanNameForPage(st) || st.fullName));
      }
    }
    // Matapos ang stage `match`: kung `includeBlogList` (default ON!) mag-sweep pa sa Blogger admin `pages.list` (`LIVE`+`DRAFT`) para sa mga natitirang wala pang page:
    cursor.stage = (p.includeBlogList === false) ? "finish" : "sweep";
    cursor.pageToken = "";
  }

  if (cursor.stage === "sweep") {
    var needFind = stList.filter(function (st) { return inScope(st) && !cleanIdDigits(st.pageId); });
    if (!needFind.length || p.includeBlogList === false) {
      cursor.stage = "finish";
    } else {
      // Bawat `doPost` call sa stage na ito ay kumukuha ng ~3 pages ng `pages.list` (hanggang 1,500 lightweight rows, ~4–6s):
      var pagesScanned = 0;
      while (pagesScanned < 3 && Date.now() - t0 < budgetMs - 5000) {
        var lp = bListPagesOnePage(cursor.pageToken || "", m); // `GET` `view=ADMIN&status=LIVE&status=DRAFT` `fetchBodies=false`
        pagesScanned++;
        if (!lp.ok) {
          if (cursor.notes.length < 15) cursor.notes.push("Blogger `pages.list` sweep note (HTTP " + lp.status + "): " + lp.message + " — ginamit na lang ang na-verified na mga links mula sa `STUDENTS` at `FOR BLOGGER` hints.");
          cursor.stage = "finish"; break;
        }
        // Hanapin sa `lp.items` para sa estudyanteng wala pa ring `pageId` sa `stList`:
        needFind = stList.filter(function (st) { return inScope(st) && !cleanIdDigits(st.pageId); });
        if (!needFind.length) { cursor.stage = "finish"; break; }
        var bestBySt = {};
        for (var pi = 0; pi < lp.items.length; pi++) {
          var bp = lp.items[pi];
          if (claimed[bp.id]) continue;
          var ct = cleanPageTitleName(bp.title), ctL = lettersKey(ct);
          if (!ctL) continue;
          for (var si = 0; si < needFind.length; si++) {
            var st2 = needFind[si], lk = lettersKey(st2.lastName), fw = firstWordClean(st2.firstName);
            if (lk && ctL.indexOf(lk) >= 0 && (!fw || ctL.indexOf(fw) >= 0) && titleOrSlugHasProg(bp, programCodeOf(st2.program))) {
              if (!bestBySt[st2.row]) bestBySt[st2.row] = [];
              if (bestBySt[st2.row].indexOf(bp) < 0) bestBySt[st2.row].push(bp);
            }
          }
        }
        Object.keys(bestBySt).forEach(function (rowK) {
          var stT = null;
          for (var x = 0; x < stList.length; x++) if (String(stList[x].row) === String(rowK)) stT = stList[x];
          if (!stT || cleanIdDigits(stT.pageId)) return;
          var cList = bestBySt[rowK];
          // Verify inner `CERTIFICATION PROGRAM` via `getPage` kapag konti lang (`<= 5` bawat slice — mabilis!):
          var okCands = [];
          for (var c = 0; c < cList.length && c < 5; c++) {
            var gp = bGetPage(cList[c].id, m);
            if (!gp.ok || !gp.data) continue;
            var ic = readCellVal(String(gp.data.content || ""), "CERTIFICATION PROGRAM"), codeW = programCodeOf(stT.program);
            var progOk = !codeW || !ic || programCodeOf(ic) === codeW || titleOrSlugHasProg(gp.data, codeW);
            if (progOk) okCands.push(gp.data);
          }
          if (okCands.length === 1) applyPageToSt(stT, okCands[0], false);
        });
        cursor.pageToken = lp.nextPageToken || "";
        if (!cursor.pageToken) { cursor.stage = "finish"; break; }
      }
      // Finish hint count para sa summary:
      if (cursor.stage === "finish") {
        var missingNow = stList.filter(function (st) { return inScope(st) && !cleanIdDigits(st.pageId); });
        cursor.totals.stillNoPage = missingNow.length;
        for (var mi = 0; mi < Math.min(missingNow.length, 15); mi++) {
          var nmM = titleCleanNameForPage(missingNow[mi]) || missingNow[mi].fullName;
          if (cursor.notes.length < 20) cursor.notes.push("Walang mahanap na page sa Blogger para sa " + nmM + " (" + nmM.length + " chars) — sila lang ang pwedeng pumunta sa `Create Pages`!");
        }
      }
    }
  }

  mergeForBloggerFromStudents(changedRows);
  flushLogs();
  var allDone = cursor.stage === "finish";
  if (allDone) {
    var stFinal = readStudents().list, scopeFinal = stFinal.filter(inScope);
    var finalMiss = scopeFinal.filter(function (st) { return !cleanIdDigits(st.pageId); });
    return {
      ok: true, mode: "done", done: true, title: "Sync Pages from Blogger — DONE (Blogger: `GET` read-only lang!)",
      summary: { checked: scopeFinal.length, withPageLinkedOnStudents: scopeFinal.length - finalMiss.length, stillWithoutPage: finalMiss.length, totalsFromRun: cursor.totals },
      message: "Binasa lang namin ang Blogger gamit ang `GET` (`pages.list` `view=ADMIN` kasama ang `LIVE` at `DRAFT` + `getPage` verification) — **walang nilikha, ni-edit, o ni-delete na page sa Blogger!** Ang `PAGE ID` (`@` text), `PAGE STATUS` (`Published`/`Draft`), at `LIVE URL` ay naka-save sa **V2 `STUDENTS`** at **V2 `FOR BLOGGER`**. Walang sinulatan sa `18Rk`/`1jEI`.",
      notes: cursor.notes,
      links: [{ label: "Open V2 STUDENTS (may PAGE ID)", url: v2TabUrl("STUDENTS") }, { label: "Open V2 FOR BLOGGER", url: v2TabUrl("FOR BLOGGER") }],
      suggestNextAction: finalMiss.length ? "previewCreatePages" : "previewQr"
    };
  }
  return syncChunkReturn(cursor, false, m, "Sync Pages tumatakbo (Blogger GET read-only)...");
}

function syncChunkReturn(cursor, isDone, m, msg) {
  logRow("sync", "SYNC PAGES (batch)", "progress — totals so far: " + JSON.stringify(cursor.totals));
  flushLogs();
  return {
    ok: true, mode: "progress", done: isDone, cursor: isDone ? null : cursor, nextCursor: isDone ? null : cursor,
    processed: cursor.totals.checked || (cursor.totals.linked || 0),
    summary: { runningTotals: cursor.totals },
    message: msg + " Counts so far: linked = " + (cursor.totals.linked || 0) + ", checked = " + (cursor.totals.checked || 0) + "."
  };
}
