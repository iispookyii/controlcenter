// ======================================================================
// 11. ADDITIONAL MENU: `Dates Update` (hiwalay lang — HINDI kasama sa Phase 4!)
//     AT PHASE 5: `Delete Failed Pages & QR` (Preview → verified HTML backup →
//     Blogger Trash `useTrash=true` para sa LIVE lamang; QR sa Drive Trash kung walang ibang gumagamit!).
// ======================================================================

function findOrCreateRootFolder(folderName) {
  var r = driveListFiles("root", true); // mga folder sa root ng Drive ng script owner (`Drive.Files.list` "root" parent)
  for (var i = 0; i < r.length; i++) if (r[i].isFolder && up(r[i].name) === up(folderName)) return { id: r[i].id, name: r[i].name, url: "https://drive.google.com/drive/folders/" + r[i].id };
  // Baka hindi lumabas ang mga shared folders sa `'root' in parents` — gumamit ng `q` search:
  try {
    var q = encodeURIComponent("name = '" + folderName.replace(/'/g, "\\'") + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false");
    var rr = UrlFetchApp.fetch(CFG.DRIVE_API + "/files?q=" + q + "&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name)", { headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    var d = JSON.parse(rr.getContentText() || "{}");
    if (d.files && d.files.length) return { id: String(d.files[0].id), name: text(d.files[0].name), url: "https://drive.google.com/drive/folders/" + d.files[0].id };
  } catch (e) {}
  return driveMakeSubFolder("root", folderName);
}

// Parse V2 `BLOG DATES` gamit ang header rules: `SINCE` startsWith (`SINCE` o `SINCE (DATE OF MEMBERSHIP)`!):
function blogDatesEntries() {
  var sh = v2Sheet("BLOG DATES", true), lastR = Math.max(1, sh.getLastRow());
  var vals = sh.getRange(1, 1, lastR, Math.min(10, sh.getMaxColumns())).getDisplayValues(), h0 = vals[0].map(normHead);
  var cP = h0.indexOf("PROGRAM"), cB = h0.indexOf("BATCH"), cS = -1, cU = h0.indexOf("VALID UNTIL");
  for (var i = 0; i < h0.length; i++) if (h0[i].indexOf("SINCE") === 0) { cS = i; break; }
  if (cP < 0) cP = 0; if (cB < 0) cB = 1; if (cS < 0) cS = 2; if (cU < 0) cU = 3;
  var out = [];
  for (var r = 1; r < vals.length; r++) {
    if (!text(vals[r][cP]) && !text(vals[r][cB])) continue;
    out.push({ row: r + 1, program: text(vals[r][cP]), batch: text(vals[r][cB]), sinceRaw: text(vals[r][cS]), untilRaw: cU >= 0 ? text(vals[r][cU]) : "" });
  }
  return out;
}

function planDatesTargets(p, m) {
  var pProg = p.program ? (programCodeOf(p.program) || up(p.program)) : (sVal(m, "ACTIVE_PROGRAM", "CSA") ? programCodeOf(sVal(m, "ACTIVE_PROGRAM", "CSA")) : "");
  var pBatch = cleanOneLine(p.batch || sVal(m, "ACTIVE_BATCH", ""));
  var manualIds = String(p.pageIdsText || "").split(/[\s,]+/).map(cleanIdDigits).filter(Boolean);

  // Target dates: puwede magbigay sa UI ng `since`/`until`, O mula sa `BLOG DATES` row na tugma sa batch!
  var sinceStr = "", untilStr = "", dateSourceNote = "";
  var bRows = blogDatesEntries();
  if (text(p.since)) {
    sinceStr = formatDate(p.since) || text(p.since);
    untilStr = text(p.validUntil) ? (formatDate(p.validUntil) || text(p.validUntil)) : formatDate(addYears(p.since, 2));
    dateSourceNote = "Using the dates you typed in the Control Center form (`VALID UNTIL` = SINCE + 2 years if blank, leap-year safe!).";
  } else {
    // Hanapin ang matching row sa `BLOG DATES`:
    var matched = null;
    for (var i = 0; i < bRows.length; i++) {
      var br = bRows[i], rP = programCodeOf(br.program) || up(br.program);
      if (pProg && rP && rP !== pProg) continue;
      if (batchRelation(pBatch, br.batch) || sameBatch(pBatch, br.batch)) { matched = br; break; }
    }
    if (!matched) {
      // Fallback: `dateRowFor` ng V2 `BLOG DATES` entries (tulad ng `BATCH` plain vs `BATCH 09` nuance — `batchRelation`/`sameBatch`):
      var gList = bRows.map(function (br) { return { program: br.program, batch: br.batch, since: br.sinceRaw, validUntil: br.untilRaw, row: br.row }; });
      var dr = dateRowFor(pProg, pBatch, gList);
      if (dr) { for (var j = 0; j < bRows.length; j++) if (bRows[j].row === dr.row) matched = bRows[j]; }
    }
    if (!matched || !text(matched.sinceRaw)) {
      return { ok: false, error: "No `SINCE` date found for scope `" + pProg + "` / `" + pBatch + "`! The `BLOG DATES` tab in your V2 workbook currently has blank data rows (left blank by design so no guessed dates are used!). Add a row in V2 `BLOG DATES` (`PROGRAM` e.g. `CSA`, `BATCH` e.g. `CSA BATCH 18`, `SINCE` e.g. `November 30, 2026` — leave `VALID UNTIL` blank for automatic SINCE + 2 years!) OR type the `since` date directly in the Blog Dates form in Control Center!", links: [{ label: "Open V2 `BLOG DATES` tab", url: v2TabUrl("BLOG DATES") }] };
    }
    sinceStr = formatDate(matched.sinceRaw) || text(matched.sinceRaw);
    untilStr = text(matched.untilRaw) ? (formatDate(matched.untilRaw) || text(matched.untilRaw)) : formatDate(addYears(matched.sinceRaw, 2)); // `SINCE + 2 yrs` leap-clamped!
    dateSourceNote = "From V2 `BLOG DATES` row " + matched.row + " (SINCE = `" + sinceStr + "`, VALID UNTIL = `" + untilStr + "`" + (!text(matched.untilRaw) ? " — auto SINCE + 2 years because `VALID UNTIL` is blank!" : "") + ").";
  }

  // Target page IDs: may `PAGE ID` sa V2 `STUDENTS` kung programa/batch tumugma (`batchRelation`/`sameBatch`):
  var stAll = readStudents().list, targets = [], seenId = {};
  function addT(pid, label, st) {
    pid = cleanIdDigits(pid);
    if (!pid || seenId[pid]) return;
    seenId[pid] = true;
    targets.push({ pageId: pid, label: label || (st ? st.fullName : pid), stRow: st ? st.row : 0, program: st ? st.program : (pProg || "") });
  }

  if (manualIds.length) {
    manualIds.forEach(function (id) {
      var stM = null;
      for (var s = 0; s < stAll.length; s++) if (cleanIdDigits(stAll[s].pageId) === id) { stM = stAll[s]; break; }
      addT(id, stM ? stM.fullName : "Manual PAGE ID " + id, stM);
    });
  } else {
    stAll.forEach(function (st) {
      if (!cleanIdDigits(st.pageId) || isTrashedStatus(st.pageStatus)) return;
      if (pProg && (programCodeOf(st.program) || up(st.program)) !== pProg) return;
      // Batch match: `BATCH` (walang numero) hindi papantayin sa `BATCH 09` (`batchRelation`/`sameBatch` — at hindi plain `indexOf`!):
      if (pBatch && up(pBatch) !== "ALL") {
        var bRel = (normBatch(st.batch) === normBatch(pBatch)) ? "exact" : (sameBatch(st.batch, pBatch) ? "sameBatch" : ""); // `batchRelation` ("numbered") ay para sa SCHEDULE row lookup lang — BAWAL sa target students para hindi mag-match ang plain `BATCH` sa `BATCH 09`!
        if (!bRel) return;
      }
      addT(st.pageId, st.fullName + " (" + st.batch + ")", st);
    });
  }
  return { ok: true, targets: targets, sinceStr: sinceStr, untilStr: untilStr, dateSourceNote: dateSourceNote, pProg: pProg, pBatch: pBatch };
}

// Action 27 `previewDates` (menu `🗓️ ADDITIONAL — DATES UPDATE` lamang!):
function actionPreviewDates(p) {
  var m = settingsMap(), t0 = Date.now(), cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : null;
  var planObj = cursor && cursor.plan ? cursor.plan : planDatesTargets(p, m);
  if (!planObj.ok) return planObj;
  var allT = planObj.targets, list = allT.slice(), idx = cursor ? Number(cursor.idx || 0) : 0, acc = cursor ? (cursor.acc || []) : [];

  for (; idx < list.length; idx++) {
    if (idx > (cursor ? Number(cursor.idx || 0) : 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
    var it = list[idx], g = bGetPage(it.pageId, m);
    if (!g.ok || !g.data) { acc.push({ pageId: it.pageId, label: it.label, curSince: "—", curUntil: "—", planSince: planObj.sinceStr, planUntil: planObj.untilStr, st: "ERROR getPage (HTTP " + g.status + ")" }); continue; }
    var f = readPageFields(String(g.data.content || ""));
    var rTest = replaceDatesOnly(String(g.data.content || ""), planObj.sinceStr, planObj.untilStr);
    acc.push({
      pageId: it.pageId, label: it.label, title: text(g.data.title), status: up(g.data.status || "LIVE"),
      curSince: f.since || f.dateOfMembership || "(blank)", curUntil: f.validUntil || "(blank)",
      planSince: planObj.sinceStr, planUntil: planObj.untilStr, st: rTest.changed ? "WILL UPDATE" : "Already matches"
    });
  }

  if (idx < list.length) {
    return { ok: true, done: false, nextCursor: { idx: idx, acc: acc.slice(0, 120), plan: planObj }, summary: { checkedSoFar: idx, totalTargets: list.length }, message: "Reading current SINCE / VALID UNTIL from Blogger pages (Preview — read-only `getPage`)..." };
  }

  // Preview lock sa DocProps/ScriptProps sa eksaktong `PAGE ID` at exact dates na nakita mo sa Preview!
  spSet("BV2_DATE_LOCK", { pageIds: list.map(function (x) { return x.pageId; }), since: planObj.sinceStr, until: planObj.untilStr, program: planObj.pProg, batch: planObj.pBatch, ts: nowFull() });
  return {
    ok: true, mode: "preview", done: true, title: "Preview Dates Update — READ-ONLY Preview (Blog Dates tab only!)",
    summary: { pagesInExactLockedScope: list.length, sinceTarget: planObj.sinceStr, validUntilTarget: planObj.untilStr, alreadyMatching: acc.filter(function (r) { return r.st === "Already matches"; }).length, willChange: acc.filter(function (r) { return r.st === "WILL UPDATE"; }).length },
    message: planObj.dateSourceNote + "\n\nScope: program **`" + (planObj.pProg || "ALL") + "`**, batch **`" + (planObj.pBatch || "ALL") + "`** — `PAGE ID`s in V2 `STUDENTS` matching that batch via `sameBatch`/`batchRelation` (a plain `BATCH` label without numbers never matches `BATCH 09`!). Only these exact locked IDs will be updated by Apply! Apply uses **`?publish=false`** (drafts stay drafts, live stays live, and page URL never changes). This **Blog Dates** tab is the ONLY place that changes dates — Blogger Updates never touches dates.",
    columns: ["Student / Target", "PAGE ID", "Current `SINCE` / `DATE OF MEMBERSHIP`", "Target `SINCE`", "Current `VALID UNTIL`", "Target `VALID UNTIL`", "Result", "Status"],
    rows: acc.slice(0, 80).map(function (r) { return [r.label, r.pageId, r.curSince, r.planSince, r.curUntil, r.planUntil, r.st, r.status || ""]; }),
    links: [{ label: "Open V2 `BLOG DATES` tab", url: v2TabUrl("BLOG DATES") }]
  };
}

// Action 28 `applyDates` — locked sa exact PAGE IDs na pinreview mo lang! `PUT ?publish=false`:
function actionApplyDates(p) {
  var m = settingsMap(), lock = spGet("BV2_DATE_LOCK");
  if (!lock || !lock.pageIds || !lock.pageIds.length) return { ok: false, needsPreview: true, error: "No locked `Preview Dates` lock found — run Preview Dates on the Blog Dates tab first!" };
  var wantTxt = "UPDATE " + lock.pageIds.length;
  if (!p.cursor && text(p.typedConfirm || "") !== wantTxt) {
    return { ok: false, needConfirmText: true, error: "For safety, type exactly `" + wantTxt + "` to apply `SINCE = " + lock.since + "` and `VALID UNTIL = " + lock.until + "` to the " + lock.pageIds.length + " exact page IDs locked in Preview." };
  }
  var t0 = Date.now(), cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, doneCount: 0, failCount: 0, unchCount: 0, errs: [] }, idx = Number(cursor.idx || 0);
  var ids = lock.pageIds;
  for (; idx < ids.length; idx++) {
    if (idx > Number(cursor.idx || 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
    var id = ids[idx], g = bGetPage(id, m);
    if (!g.ok || !g.data) { cursor.failCount++; cursor.errs.push(id + " (getPage HTTP " + g.status + ")"); continue; }
    var pg = g.data, oldUrl = text(pg.url), next = replaceDatesOnly(String(pg.content || ""), lock.since, lock.until);
    if (!next.changed) { cursor.unchCount++; continue; }
    var put = bUpdatePage(id, text(pg.title), next.content, false, m); // `publish=false` — hindi binabago ang publish status o url!
    if (!put.ok) { cursor.failCount++; if (cursor.errs.length < 10) cursor.errs.push(id + " (" + text(pg.title) + "): " + put.message); }
    else {
      var vf = bGetPage(id, m), urlOk = !vf.ok || text(vf.data && vf.data.url) === oldUrl;
      cursor.doneCount++;
      if (!urlOk && cursor.errs.length < 10) cursor.errs.push("URL changed note on " + id + "!");
    }
  }

  if (idx < ids.length) {
    return { ok: true, mode: "progress", done: false, nextCursor: { idx: idx, doneCount: cursor.doneCount, failCount: cursor.failCount, unchCount: cursor.unchCount, errs: cursor.errs }, summary: { appliedSoFar: cursor.doneCount, unchanged: cursor.unchCount, errors: cursor.failCount, remaining: ids.length - idx }, message: "Applying dates (`?publish=false`) to locked PAGE IDs..." };
  }

  // Record metadata sa V2 `BLOG DATES` matching row (cols `UPDATED AT` at `PAGES UPDATED` — V2 lamang!):
  try {
    var bdSh = v2Sheet("BLOG DATES", true), vals = bdSh.getRange(1, 1, Math.max(2, bdSh.getLastRow()), 8).getDisplayValues();
    for (var r = 1; r < vals.length; r++) {
      var bP = programCodeOf(vals[r][0]) || up(vals[r][0]), bB = text(vals[r][1]);
      if ((bP === lock.program || !lock.program) && (normBatch(bB) === normBatch(lock.batch) || !lock.batch)) {
        bdSh.getRange(r + 1, 7).setValue(nowStamp());
        bdSh.getRange(r + 1, 8).setValue(String(cursor.doneCount));
        break;
      }
    }
  } catch (eB) {}

  spDel("BV2_DATE_LOCK");
  logRow(p.by || "dates", "APPLY DATES UPDATE (separate menu)", "Locked " + ids.length + " IDs; `SINCE`/`DATE OF MEMBERSHIP` = `" + lock.since + "`, `VALID UNTIL` = `" + lock.until + "`. Updated " + cursor.doneCount + " via `?publish=false`.");
  flushLogs();
  return {
    ok: true, done: true, mode: "done", title: "Apply Dates Update — DONE (`?publish=false`)",
    summary: { updatedPages: cursor.doneCount, alreadyMatchingUnchanged: cursor.unchCount, errors: cursor.failCount, lockedPageIds: ids.length },
    message: "Applied `SINCE` & `DATE OF MEMBERSHIP` = **" + lock.since + "** and `VALID UNTIL` = **" + lock.until + "** to **" + cursor.doneCount + "** locked pages (`publish=false`!). No pages outside those exact Preview PAGE IDs were touched. A note was logged in V2 `BLOG DATES`!" + (cursor.errs.length ? "\n\nNotes:\n• " + cursor.errs.join("\n• ") : ""),
    links: [{ label: "Open V2 `BLOG DATES` tab", url: v2TabUrl("BLOG DATES") }]
  };
}

// ================= PHASE 5 — SAFE DELETE FAILED PAGES & QR =================

function planDeleteFailed(p, m) {
  var passG = sNum(m, "PASSING_GRADE", 75) || 75;
  var stAll = readStudents().list, idCount = {};
  stAll.forEach(function (s) { var id = cleanIdDigits(s.pageId); if (id) idCount[id] = (idCount[id] || 0) + 1; });

  var wantG = text(p.group || sVal(m, "ACTIVE_BATCH", "")), isAll = !wantG || up(wantG) === "ALL";
  var wantProg = p.program ? programCodeOf(p.program) : "";

  var candidates = [], excludedNotes = [];
  stAll.forEach(function (st) {
    var rVal = up(st.result);
    if (rVal !== "FAILED") return; // UNANG GUARD: laging explicit `FAILED` sa STUDENTS (`16ZF` absence o `RESULTS` tab wala → hindi `FAILED`!)
    if (!isAll && normBatch(st.batch) !== normBatch(wantG)) return;
    if (wantProg && (programCodeOf(st.program) || up(st.program)) !== wantProg) return;
    var pid = cleanIdDigits(st.pageId), cnClean = titleCleanNameForPage(st);
    var gNum = gradePctNum(st.grade);

    if (!pid) { excludedNotes.push(st.fullName + ": no `PAGE ID` in STUDENTS so there is no page to delete."); return; }
    if (isTrashedStatus(st.pageStatus)) { excludedNotes.push(cnClean + ": `PAGE STATUS` is already `TRASHED`."); return; }
    if (idCount[pid] > 1) { excludedNotes.push(cnClean + " (Page ID " + pid + "): this PAGE ID is **assigned to MORE THAN ONE student in STUDENTS** — excluded for safety!"); return; }
    if (isFinite(gNum) && gNum >= passG) { excludedNotes.push(cnClean + " (grade " + st.grade + " ≥ " + passG + "%) — has a failing label but a passing grade on record, so it is **excluded for safety**!"); return; }
    if (!isFinite(gNum) && p.allowMissingGrade !== true) { excludedNotes.push(cnClean + ": `GRADE` is blank/unreadable — held out of Phase 5 unless you tick the `Allow missing grade` checkbox." ); return; }
    candidates.push({ stuRow: st.row, fullName: cnClean, rawStuFull: st.fullName, email: st.email, lastName: st.lastName, pageId: pid, qrFileId: text(st.qrFileId), grade: st.grade });
  });
  return { candidates: candidates, excludedNotes: excludedNotes, scopeTxt: isAll ? "ALL batches in STUDENTS" : ("batch/group `" + wantG + "`") };
}

// Action 29 `previewDeleteFailed` — read-only sa Blogger (`getPage`) at Drive (info lang); hindi nagtatraspa sa Preview!
function actionPreviewDeleteFailed(p) {
  var m = settingsMap(), pl = planDeleteFailed(p, m), list = pl.candidates, cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : null;
  var idx = cursor ? Number(cursor.idx || 0) : 0, acc = cursor ? (cursor.acc || []) : [], excl = cursor ? (cursor.excl || pl.excludedNotes) : pl.excludedNotes.slice();
  var t0 = Date.now();

  for (; idx < list.length; idx++) {
    if (idx > (cursor ? Number(cursor.idx || 0) : 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
    var it = list[idx], g = bGetPage(it.pageId, m);
    var rowR = {
      stuRow: it.stuRow, fullName: it.fullName, pageId: it.pageId, qrFileId: it.qrFileId, grade: it.grade,
      title: "", pageStatus: "", innerName: "", liveUrl: "", planAction: "", qrPlan: "", allowed: false, pageContentLen: 0
    };
    if (!g.ok || !g.data) {
      rowR.planAction = "SKIP (getPage HTTP " + g.status + " — page could not be verified, will not be deleted)"; acc.push(rowR); continue;
    }
    var pg = g.data, pSt = up(pg.status || "LIVE"), innerN = readCellVal(String(pg.content || ""), "NAME");
    rowR.title = text(pg.title); rowR.pageStatus = pSt; rowR.innerName = innerN; rowR.liveUrl = text(pg.url);
    rowR.pageContentLen = String(pg.content || "").length;

    if (pSt === "DRAFT" && p.allowDrafts !== true) {
      rowR.planAction = "SKIP — DRAFT page (DRAFTs are excluded unless you tick the `Include DRAFT pages` option `allowDrafts`!)";
    } else if (!innerN) {
      rowR.planAction = "SKIP — inner `NAME:` on the page is blank (cannot prove this page belongs to the student, so it will NOT be deleted!)";
    } else if (!namesMatchCleanly(innerN, it.fullName) && !namesMatchCleanly(innerN, it.rawStuFull)) {
      rowR.planAction = "SKIP — inner `NAME:` on the page (`" + innerN + "`) does NOT match the student (`" + it.fullName + "`) — cloned / misassigned page safety guard!";
    } else {
      rowR.allowed = true;
      rowR.planAction = (pSt === "DRAFT") ? "TRASH PERMANENT (DRAFT — explicit `allowDrafts` ON — DRAFTs do not go to Blogger Trash!)" : "MOVE TO BLOGGER TRASH (`useTrash=true` — recoverable in Blogger Trash for ~30 days!)";
    }
    // QR Trash safety (binabasa lang ang metadata ng file ngayon — read-only):
    if (it.qrFileId) {
      var qMeta = UrlFetchApp.fetch(CFG.DRIVE_API + "/files/" + encodeURIComponent(it.qrFileId) + "?fields=id,name,trashed,description&supportsAllDrives=true", { method: "get", headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
      if (qMeta.getResponseCode() === 200) {
        var qd = JSON.parse(qMeta.getContentText() || "{}");
        // QR referenced by other students?
        var stNow = readStudents().list, sharedByOther = stNow.some(function (s) { return s.row !== it.stuRow && text(s.qrFileId) === it.qrFileId; });
        var descOk = !text(qd.description) || (rowR.liveUrl && text(qd.description) === rowR.liveUrl);
        if (qd.trashed) rowR.qrPlan = "Already in Drive Trash";
        else if (sharedByOther) rowR.qrPlan = "KEEP QR file (shared with another student in STUDENTS!)";
        else if (!descOk) rowR.qrPlan = "KEEP QR file (`description` metadata does not match the page URL — not certain it belongs to this page!)";
        else rowR.qrPlan = "MOVE QR TO DRIVE TRASH (`setTrashed` — recoverable in Drive Trash for ~30 days!)";
      } else rowR.qrPlan = "QR metadata unreadable — QR file will NOT be touched.";
    } else rowR.qrPlan = "No `QR FILE ID` in this row — no QR will be touched.";
    acc.push(rowR);
  }

  if (idx < list.length) {
    return { ok: true, done: false, nextCursor: { idx: idx, acc: acc.slice(0, 120), excl: excl.slice(0, 80) }, summary: { checkedSoFar: idx, totalCandidates: list.length }, message: "Verifying pages via `getPage` (Phase 5 Preview — read-only)..." };
  }

  var allowedList = acc.filter(function (r) { return r.allowed; });
  // Store exact locked IDs in Script Properties (4KB safe compact object):
  var lockData = {
    pages: allowedList.map(function (r) { return { pageId: r.pageId, stuRow: r.stuRow, fullName: r.fullName, isDraft: r.pageStatus === "DRAFT" }; }),
    qrIds: allowedList.filter(function (r) { return text(r.qrPlan).indexOf("MOVE QR") === 0; }).map(function (r) { return r.qrFileId; }),
    allowDrafts: p.allowDrafts === true, group: p.group || "", batchTs: nowFull()
  };
  spSet("BV2_DEL_LOCK", lockData);
  var lockCount = lockData.pages.length, typedPhrase = "TRASH " + lockCount;

  return {
    ok: true, mode: "preview", done: true, title: "Preview Delete Failed Pages & QR — READ-ONLY (0 nadelete!)",
    summary: { willTrashToTrashBin: lockCount, draftsSkippedInThisPreview: acc.filter(function (r) { return r.pageStatus === "DRAFT" && !p.allowDrafts; }).length, skippedByInnerNameOrOtherGuard: acc.filter(function (r) { return !r.allowed; }).length - acc.filter(function (r) { return r.pageStatus === "DRAFT" && !p.allowDrafts && !r.allowed; }).length, qrFilesToTrash: lockData.qrIds.length },
    message: "0 pages and 0 QRs were changed here — this is Preview only! The students in **Locked Plan** (" + lockCount + ") are **explicitly marked `RESULT = FAILED` in V2 `STUDENTS`**, not sharing their PAGE ID with another student, below passing grade, **and their inner `NAME:` on the page matches** (so cloned or misnamed pages are never hit!).\n\nDuring Apply: **1.) We save each page's full HTML backup to your Google Drive folder `ACTI V2 Page Backups` FIRST** before deleting; **2.) LIVE pages → Blogger Trash (`useTrash=true` — restorable from Blogger UI for ~30 days!)**; DRAFTs are not deleted unless `allowDrafts` is ticked; **3.) QR PNGs in `QR UPLOADING` → Drive Trash only if no other student in `STUDENTS` uses the same file and its `description` matches the page URL!**\n\nTo Apply, type: **`" + typedPhrase + "`** (the script locked these exact " + lockCount + " PAGE IDs in Script Properties — the list cannot grow!).",
    columns: ["Student", "PAGE ID", "Page status", "Inner `NAME:` on page", "Phase 5 Page action", "QR plan", "Live URL"], rows: acc.slice(0, 80).map(function (r) { return [r.fullName, r.pageId, r.pageStatus, r.innerName, r.planAction, r.qrPlan, r.liveUrl]; }),
    extraColumns: (excl.length ? ["Excluded from Phase 5 candidates (why they were not included)"] : []), extraRows: excl.slice(0, 40).map(function (s) { return [s]; }),
    lockCountForUi: lockCount, typedPhraseForUi: typedPhrase
  };
}

// Action 30 `applyDeleteFailed` — type `TRASH <N>` bago gumana; locked sa exact `pageId`s!
function actionApplyDeleteFailed(p) {
  var m = settingsMap(), lock = spGet("BV2_DEL_LOCK");
  if (!lock || !lock.pages) return { ok: false, needsPreview: true, error: "No locked `Phase 5 Preview` found — run Preview Phase 5 first!" };
  var want = "TRASH " + lock.pages.length;
  if (!p.cursor && text(p.typedConfirm || "") !== want) {
    return { ok: false, needConfirmText: true, error: 'Confirmation did not match. Type exactly `' + want + '` to move the ' + lock.pages.length + ' locked FAILED pages to Blogger Trash (after saving HTML backups to Drive!).' };
  }

  var cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, backedUp: 0, trashedLive: 0, trashedQr: 0, skipped: 0, errs: [] };
  if (!cursor.bkFolder) { var bkf = findOrCreateRootFolder("ACTI V2 Page Backups"); cursor.bkFolder = bkf.id; }
  var t0 = Date.now(), budgetMs = CFG.WORK_BUDGET_MS, idx = Number(cursor.idx || 0), pages = lock.pages;
  var touchedStRows = [];

  for (; idx < pages.length; idx++) {
    if (idx > Number(cursor.idx || 0) && Date.now() - t0 > budgetMs - 5000) break;
    var it = pages[idx], g = bGetPage(it.pageId, m);

    // Verify ulit na kanya pa rin ang page bago mag-delete (double-safety):
    if (!g.ok || !g.data) { cursor.errs.push(it.fullName + ": skip (getPage HTTP " + g.status + " — could not verify the page, so nothing was deleted!)"); cursor.skipped++; continue; }
    var pg = g.data, pSt = up(pg.status || "LIVE"), innerN = readCellVal(String(pg.content || ""), "NAME");
    if (innerN && !namesMatchCleanly(innerN, it.fullName)) { cursor.errs.push(it.fullName + ": skip — inner `NAME:` is `" + innerN + "`, not `" + it.fullName + "`"); cursor.skipped++; continue; }

    if (pSt === "DRAFT" && !lock.allowDrafts) { cursor.skipped++; continue; }

    // 1) Backup full HTML to Drive folder `ACTI V2 Page Backups` BAGO mag-DELETE (crash-safe intent):
    try {
      var bkpName = "BACKUP_" + it.pageId + "_" + lettersKey(it.fullName) + "_" + nowStamp().replace(/[^0-9]/g, "") + ".html";
      var bkp = driveUploadBytes("", cursor.bkFolder, bkpName, "text/html", Utilities.newBlob(String(pg.content || ""), "text/html").getBytes(), JSON.stringify({ title: text(pg.title), url: text(pg.url), status: pSt, savedAt: nowFull(), pageId: it.pageId }));
      // Private folder lang (hindi ginagawang public ang backup!) — accessible sa iyo (`management@actinst.com` default owner kung siya nag-deploy):
      driveShareReaderWithCC(bkp.id);
      cursor.backedUp++;
    } catch (eBk) {
      cursor.errs.push(it.fullName + ": BACKUP FAILED (" + String(eBk.message || eBk).slice(0, 90) + ") — **NOT DELETED because backup failed!**");
      cursor.skipped++; continue;
    }

    // 2) Write `TRASHING...` intent sa V2 `STUDENTS` muna bago DELETE:
    if (it.stuRow > 1) {
      var shS = v2Sheet("STUDENTS", true), sr = shS.getRange(it.stuRow, 1, 1, 33).getDisplayValues()[0], sO = sFromRow(sr, it.stuRow);
      sO.pageStatus = "TRASHING (" + nowStamp() + ")"; writeStudentRow(sO); SpreadsheetApp.flush();
    }

    var delRes = (pSt === "DRAFT" && lock.allowDrafts) ? bDeletePermanentDraft(it.pageId, m) : bTrashLive(it.pageId, m); // `useTrash=true` on LIVE!
    if (delRes.ok || delRes.status === 404) {
      if (it.stuRow > 1) {
        var shS2 = v2Sheet("STUDENTS", true), sr2 = shS2.getRange(it.stuRow, 1, 1, 33).getDisplayValues()[0], sO2 = sFromRow(sr2, it.stuRow);
        sO2.pageStatus = (pSt === "DRAFT") ? "DELETED (draft)" : "TRASHED (Blogger Trash)"; sO2.liveUrl = text(pg.url);
        // 3) QR sa Drive Trash kung kasama sa lock `qrIds` at hindi ginagamit ng iba:
        if (lock.qrIds && lock.qrIds.indexOf(text(sO2.qrFileId)) >= 0 && text(sO2.qrFileId)) {
          var qrShare = false;
          // Double-check fresh kung may ibang student ngayon na may ganitong `QR FILE ID`:
          var allOther = readStudents().list.some(function (x) { return x.row !== sO2.row && text(x.qrFileId) === text(sO2.qrFileId); });
          if (!allOther) {
            var tq = UrlFetchApp.fetch(CFG.DRIVE_API + "/files/" + encodeURIComponent(sO2.qrFileId) + "?supportsAllDrives=true&fields=id,trashed", {
              method: "patch", headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
              contentType: "application/json", payload: JSON.stringify({ trashed: true }), muteHttpExceptions: true
            });
            if (tq.getResponseCode() < 300) { sO2.qrStatus = "TRASHED (Drive Trash)"; cursor.trashedQr++; }
          }
        }
        sO2.updatedAt = nowStamp(); writeStudentRow(sO2);
      }
      cursor.trashedLive++;
    } else {
      cursor.errs.push(it.fullName + ": Blogger Trash failed HTTP " + delRes.status + " (" + delRes.message + ") — HTML backup is already safely saved in Drive (`ACTI V2 Page Backups`)!");
      if (it.stuRow > 1) {
        var shS3 = v2Sheet("STUDENTS", true), sr3 = shS3.getRange(it.stuRow, 1, 1, 33).getDisplayValues()[0], sO3 = sFromRow(sr3, it.stuRow);
        sO3.pageStatus = "TRASH FAILED (see RUN LOG)"; writeStudentRow(sO3);
      }
    }
  }

  if (idx < pages.length) {
    return { ok: true, mode: "progress", done: false, nextCursor: { idx: idx, backedUp: cursor.backedUp, trashedLive: cursor.trashedLive, trashedQr: cursor.trashedQr, skipped: cursor.skipped, errs: cursor.errs, bkFolder: cursor.bkFolder }, summary: { backedUp: cursor.backedUp, trashedToBloggerTrash: cursor.trashedLive, qrMovedToDriveTrash: cursor.trashedQr, remaining: pages.length - idx }, message: "Phase 5 running (HTML backup to Drive first → Blogger `useTrash=true` Trash)..." };
  }

  spDel("BV2_DEL_LOCK");
  logRow(p.by || "delete", "PHASE 5 DELETE FAILED", "Moved to Blogger Trash: " + cursor.trashedLive + " page(s) (HTML backups saved in Drive folder `" + cursor.bkFolder + "`); QRs moved to Drive Trash: " + cursor.trashedQr + "; skipped: " + cursor.skipped + "; errors: " + cursor.errs.length + ".");
  flushLogs();
  return {
    ok: true, done: true, mode: "done", title: "Delete Failed Pages & QR — DONE",
    summary: { htmlBackupsSavedFirst: cursor.backedUp, movedToBloggerTrash: cursor.trashedLive, qrFilesMovedToDriveTrash: cursor.trashedQr, skipped: cursor.skipped, errors: cursor.errs.length },
    message: "**" + cursor.trashedLive + "** pages were moved to Blogger Trash (`useTrash=true` — you can restore them from Blogger Dashboard → Pages → Trash for about 30 days before they expire!). Before being moved, **each page's full HTML was saved to your Google Drive folder `ACTI V2 Page Backups`** (link below — private to your account!). Unshared QRs with matching `description` were moved to Drive Trash (" + cursor.trashedQr + "). ZERO external spreadsheets were touched!" + (cursor.errs.length ? "\n\nNotes:\n• " + cursor.errs.slice(0, 10).join("\n• ") : ""),
    links: [{ label: "Open `ACTI V2 Page Backups` Drive folder (HTML backups)", url: "https://drive.google.com/drive/folders/" + cursor.bkFolder }, { label: "Open V2 `STUDENTS` tab", url: v2TabUrl("STUDENTS") }]
  };
}
