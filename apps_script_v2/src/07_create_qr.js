// ======================================================================
// 07. PHASE 2A — `Create Pages` (`previewCreatePages`, `createPages`) AT
//     PHASE 3 — QR (`previewQr`, `createQr` — LAHAT ng may page, hindi lang passers,
//     at **ISAVE SA FOLDER (`QR UPLOADING` / `QR_FOLDER_ID`) LAHAT NG GAGAWAN!**)
// ======================================================================

// ---------- Shared Blogger blog-index pre-step para sa `Create Pages` (laging chineck ang actual blog LIVE+DRAFT bago mag-POST) ----------

function driveListFiles(folderId, foldersToo) {
  var all = [], tok = "", guard = 0, tokH = "Bearer " + ScriptApp.getOAuthToken();
  do {
    var q = "'" + folderId + "' in parents and trashed = false";
    var u = CFG.DRIVE_API + "/files?q=" + encodeURIComponent(q) + "&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true" +
      "&fields=" + encodeURIComponent("nextPageToken,files(id,name,mimeType,description,webViewLink)") +
      (tok ? "&pageToken=" + encodeURIComponent(tok) : "");
    var resp = UrlFetchApp.fetch(u, { method: "get", headers: { "Authorization": tokH }, muteHttpExceptions: true });
    var code = resp.getResponseCode(), d = null;
    try { d = JSON.parse(resp.getContentText() || "{}"); } catch (e) {}
    if (code < 200 || code >= 300) throw new Error("Drive folder list failed (HTTP " + code + ") sa folder " + folderId + ": " + ((d && d.error && d.error.message) || resp.getContentText().slice(0, 150)));
    (d.files || []).forEach(function (f) {
      var isF = f.mimeType === "application/vnd.google-apps.folder";
      if (isF && !foldersToo) return;
      all.push({ id: String(f.id), name: text(f.name), isFolder: isF, mime: text(f.mimeType), description: text(f.description), url: text(f.webViewLink) || ("https://drive.google.com/file/d/" + f.id + "/view") });
    });
    tok = d.nextPageToken || "";
    guard++;
  } while (tok && guard < 30);
  return all;
}

function driveMakeSubFolder(parentId, name) {
  var resp = UrlFetchApp.fetch(CFG.DRIVE_API + "/files?supportsAllDrives=true&fields=id,name,webViewLink", {
    method: "post",
    headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
    contentType: "application/json",
    payload: JSON.stringify({ name: name, mimeType: "application/vnd.google-apps.folder", parents: [parentId] }),
    muteHttpExceptions: true
  });
  var d = JSON.parse(resp.getContentText() || "{}");
  if (resp.getResponseCode() >= 300 || !d.id) throw new Error("Hindi nakagawa ng Drive folder na `" + name + "`: " + resp.getContentText().slice(0, 200));
  return { id: String(d.id), name: d.name || name, url: text(d.webViewLink) || ("https://drive.google.com/drive/folders/" + d.id) };
}

// SCOPE helper para sa Phase 2A: filter ng `STUDENTS` rows mula sa `group` (`GROUPS` label tulad ng `CSA BATCH 18` o `ALL`) at `program`:
function scopeFilterFn(p, m) {
  var g = cleanOneLine(p.group || (m || settingsMap()).ACTIVE_BATCH || "CSA BATCH 18"), allG = up(g) === "ALL" || !g;
  var wantProg = programCodeOf(p.program || "") || up(p.program || "");
  return function (st) {
    var okG = allG || normBatch(st.batch) === normBatch(g) || sameBatch(st.batch, g);
    var okP = !wantProg || (programCodeOf(st.program) || up(st.program)) === wantProg;
    return okG && okP;
  };
}

function inScopeLabelsText(p, m) {
  var g = cleanOneLine(p.group || (m || settingsMap()).ACTIVE_BATCH || "CSA BATCH 18");
  return up(g) === "ALL" ? ("ALL STUDENTS on V2 `STUDENTS`" + (p.program ? (" (program " + p.program + ")") : "")) : ("GROUPS/BATCH `" + g + "`");
}

// Bikin ang cache ng buong Blog `pages.list` (`LIVE` + `DRAFT`, lightweight `id,title,url,status` lang!) gamit ang cursor paging
// kaya hindi lalagpas ng ~25s bawat HTTP `doPost` call (at walang bago ginagawang duplicate page!).
// Ginagamit natin ang `CacheService.getScriptCache()` (naka-chunk sa ≤65,000 chars kada piece — lampas sa 100KB limit per cache entry ay safe!)
// para sa blog index imbes na `Script Properties` na may 500KB TOTAL quota lang para sa buong script. Ang `spSet` ay para sa maliit na metadata lang.
function blogIdxSaveCache(propKey, items, pageToken, doneFlag) {
  var s = JSON.stringify(items || []), cache = CacheService.getScriptCache(), n = Math.ceil(s.length / 65000) || 1;
  for (var i = 0; i < n; i++) {
    try { cache.put(propKey + "_C" + i, s.slice(i * 65000, (i + 1) * 65000), 21600); } catch (eC) {}
  }
  spSet(propKey, { done: !!doneFlag, pageToken: String(pageToken || ""), chunks: n });
}
function blogIdxReadCache(propKey) {
  var meta = spGet(propKey);
  if (!meta) return null;
  if (!meta.chunks) return meta.items ? meta : null; // legacy fallback kung maliit pa
  var cache = CacheService.getScriptCache(), s = "";
  for (var i = 0; i < Number(meta.chunks); i++) {
    var part = cache.get(propKey + "_C" + i);
    if (part === null || part === undefined) return null; // expired ang cache piece — rebuild from Blogger read-only index
    s += part;
  }
  try { return { items: JSON.parse(s) || [], pageToken: meta.pageToken || "", done: !!meta.done }; } catch (eP) { return null; }
}

function stageBuildBlogIndex(cursor, m, t0, budgetMs, propKey) {
  var cached = blogIdxReadCache(propKey);
  if (cached && cached.done && (cached.items || []).length !== 0) return { ok: true, doneIndex: true, items: cached.items };
  var st = cached ? { items: cached.items || [], pageToken: cached.pageToken || "" } : { items: [], pageToken: "" };
  while (Date.now() - t0 < budgetMs - 6000) {
    var lp = bListPagesOnePage(st.pageToken, m); // GET only (read-only sa Blogger!)
    if (!lp.ok) return { ok: false, message: "Hindi na-fetch ang Blogger admin `pages.list` (`LIVE`+`DRAFT`): HTTP " + lp.status + " — " + lp.message };
    for (var i = 0; i < lp.items.length; i++) st.items.push(lp.items[i]);
    st.pageToken = lp.nextPageToken || "";
    if (!st.pageToken) {
      blogIdxSaveCache(propKey, st.items, "", true);
      return { ok: true, doneIndex: true, items: st.items };
    }
  }
  blogIdxSaveCache(propKey, st.items, st.pageToken, false);
  return { ok: true, doneIndex: false, nextCursor: { stage: "index" } };
}

// ---------- Menu items 11 & 12: `previewCreatePages` / `createPages` ----------

function getTemplateHtmlForNew(m) {
  var tid = text(sVal(m, "TEMPLATE_PAGE_ID", ""));
  if (tid) {
    var g = bGetPage(tid, m);
    if (g.ok && g.data && text(g.data.content)) return { html: String(g.data.content), from: "Blogger template page " + tid };
  }
  return { html: PAGE_TEMPLATE, from: "built-in ACTI PAGE_TEMPLATE" };
}

function newPageDatesFor(code, batchLabel, bDates, m) {
  var dRow = dateRowFor(code, batchLabel, bDates || []);
  if (dRow && text(dRow.since)) {
    var since = formatDate(dRow.since), until = text(dRow.validUntil) ? formatDate(dRow.validUntil) : formatDate(addYears(dRow.since, 2));
    if (since) return { since: since, until: until, from: "BLOG DATES (" + dRow.program + " " + dRow.batch + ")" };
  }
  var sRaw = sVal(m, "MEMBERSHIP_START", ""), uRaw = sVal(m, "MEMBERSHIP_END", "");
  var sT = formatDate(sRaw) || text(sRaw), uT = formatDate(uRaw) || formatDate(addYears(sRaw, 2)) || text(uRaw);
  return { since: sT, until: uT, from: "V2 SETTINGS (`MEMBERSHIP_START` / `MEMBERSHIP_END`)" };
}

function getBlogDatesList(m) {
  var sh = v2Sheet("BLOG DATES", true), lastR = Math.max(1, sh.getLastRow());
  var vals = sh.getRange(1, 1, lastR, 8).getDisplayValues(), heads = vals[0].map(normHead);
  var cProg = heads.indexOf("PROGRAM"), cBatch = heads.indexOf("BATCH"), cSince = -1, cUntil = heads.indexOf("VALID UNTIL"), cNote = heads.indexOf("NOTE");
  for (var i = 0; i < heads.length; i++) if (heads[i].indexOf("SINCE") === 0) { cSince = i; break; } // `SINCE` o `SINCE (DATE OF MEMBERSHIP)` — startsWith rule!
  if (cSince < 0) cSince = 2;
  if (cProg < 0) cProg = 0; if (cBatch < 0) cBatch = 1;
  var out = [];
  for (var r = 1; r < vals.length; r++) {
    if (!text(vals[r][cProg]) && !text(vals[r][cBatch])) continue;
    out.push({ row: r + 1, program: text(vals[r][cProg]), batch: text(vals[r][cBatch]), since: vals[r][cSince], validUntil: cUntil >= 0 ? vals[r][cUntil] : "", note: cNote >= 0 ? text(vals[r][cNote]) : "" });
  }
  return out;
}

function emailProgramNamesMap() {
  var m = {}, sh = v2Sheet("EMAIL PROGRAMS", true), lastR = Math.max(1, sh.getLastRow());
  var vals = sh.getRange(1, 1, lastR, 9).getDisplayValues();
  for (var i = 1; i < vals.length; i++) { var c = programCodeOf(vals[i][0]) || up(vals[i][0]); if (c && !m[c]) m[c] = text(vals[i][1]) || PROGRAM_NAMES[c] || c; }
  return m;
}

function planCreateFromList(stRows, blogPagesList, m, optsIn) {
  var o = optsIn || {}, emailProgMap = emailProgramNamesMap(), bDates = getBlogDatesList(m);
  var photoW = sNum(m, "PHOTO_WIDTH", 1200);
  var allowConsentOverride = o.allowConsentOverride === true;

  // Index ng blog pages (`LIVE` + `DRAFT`):
  var byId = {}, cleanByCk = {};
  (blogPagesList || []).forEach(function (bp) {
    byId[bp.id] = bp;
    var ck = lettersKey(cleanPageTitleName(bp.title));
    if (ck) { if (!cleanByCk[ck]) cleanByCk[ck] = []; cleanByCk[ck].push(bp); }
  });

  var toCreate = [], alreadyHas = [], held = [], ambiguous = [];
  stRows.forEach(function (st) {
    var code = programCodeOf(st.program) || up(st.program);
    var fullClean = titleCleanNameForPage(st) || cleanPageTitleName(st.fullName), titleClean = [fullClean, code].filter(Boolean).join(", ");
    var dInfo = newPageDatesFor(code, st.batch, bDates, m);

    // Isang student na nasa `STUDENTS` na may `pageId`:
    if (st.pageId && !isTrashedStatus(st.pageStatus) && (!blogPagesList || byId[st.pageId])) {
      alreadyHas.push({ name: fullClean, pid: st.pageId, status: up(st.pageStatus) || "linked on STUDENTS", url: st.liveUrl, via: "mayroon nang `PAGE ID` sa V2 `STUDENTS`" });
      return;
    }
    // Hanapin din sa blog list via clean page title + program (kahit na-dirty ang URL slug):
    var ckM = lettersKey(cleanPageTitleName(titleClean)), candPages = (ckM && cleanByCk[ckM] ? cleanByCk[ckM] : []).filter(function (bp) {
      return bp.status !== "SOFT_TRASHED" && namesMatchCleanly(cleanPageTitleName(bp.title), fullClean) && titleOrSlugHasProg(bp, code);
    });
    var byTitle = [];
    if (!candPages.length) {
      var cnck = lettersKey(fullClean);
      if (cnck) (cleanByCk[cnck] || []).forEach(function (bp) { if (bp.status !== "SOFT_TRASHED" && titleOrSlugHasProg(bp, code) && namesMatchCleanly(cleanPageTitleName(bp.title), fullClean)) byTitle.push(bp); });
      candPages = byTitle;
    }
    if (candPages.length > 1) {
      ambiguous.push({ name: fullClean, reason: candPages.length + " existing pages on Blogger match clean name — i-Sync Pages muna at piliin ang PAGE ID (hindi gagawa ng isa pa!)" });
      return;
    }
    if (candPages.length === 1) {
      alreadyHas.push({ name: fullClean, pid: candPages[0].id, status: candPages[0].status, url: candPages[0].url, via: "nakita sa Blogger `pages.list` (LIVE/DRAFT) — i-link na lang sa `STUDENTS` at hindi gagawan ng bagong page!", foundTitle: candPages[0].title });
      return;
    }

    // Consent / privacy holds (base sa CC `phase3PrivacyHold`):
    var consentT = text(st.consent), fbNo = NO_FB_RE.test(consentT), dontPostH = NO_POST_RE.test(consentT) || NO_POST_RE.test(text(st.remarks));
    var reason = "";
    if (dontPostH) reason = "Consent/remarks says `DONT POST` — hindi kailanman ginagawang page!";
    else if (!consentT && !allowConsentOverride) reason = "Walang makuha na `CONSENT` mula sa ACTI REGISTRATION (hal. person mula lang sa `PROGRAM` LMS list gaya ng staff-email rows). Kung ikaw mismo ay naka-verify at pinayagan mo, i-check ang `Allow missing consent` option sa UI.";
    if (reason) { held.push({ name: fullClean, reason: reason }); return; }

    var rawPhoto = o.photoSource === "posterFirst" && text(st.posterLink) ? text(st.posterLink) : text(st.photo);
    var ph = normalizePhoto(rawPhoto, photoW), certT = text(st.certNo), gradeT = text(st.grade) ? formatGrade(st.grade) : "";
    var hasForUpd = /FOR\s*UPDATE/i.test([st.pageStatus, st.certNo, st.remarks, st.grade].join(" "));
    toCreate.push({
      stRow: st.row, fullName: fullClean, innerName: fullClean, title: titleClean, program: code, programName: emailProgMap[code] || PROGRAM_NAMES[code] || code,
      batch: st.batch, email: st.email, rawPhoto: rawPhoto, photoUrlForImg: ph.kind === "drive" ? ph.url : BLANK_PIXEL, photoFileId: ph.kind === "drive" ? ph.fileId : "",
      photoNote: ph.kind === "drive" ? ("photo from Drive ID " + ph.fileId) : (rawPhoto ? "non-Drive link (blank placeholder pixel muna)" : "no photo link (blank pixel muna)"),
      cert: certT || "pending", hasCert: !!certT, grade: gradeT, hasGrade: !!gradeT,
      passwordInit: sanitizePassword(certT ? generatePassword(st.lastName, certT) : sVal(m, "MEMBERSHIP_PASSWORD", "123123")),
      since: dInfo.since, until: dInfo.until, datesFrom: dInfo.from, forUpdate: hasForUpd
    });
  });
  return { toCreate: toCreate, alreadyHas: alreadyHas, held: held, ambiguous: ambiguous };
}
function isTrashedStatus(stStatus) { return /^(TRASH|DELETED)/i.test(text(stStatus)); }

// Cursor-driven create pages so laging nagla-live sa actual blog (`pages.list` index muna bago pumunta sa creation loop).
function actionPreviewCreatePages(p) {
  var m = settingsMap(), t0 = Date.now(), cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { stage: "index" };
  var propKey = "BV2_BLOG_IDX_PREVIEW";
  if (cursor.stage === "index") {
    var stIdx = blogIdxReadCache(propKey);
    if (!stIdx || !stIdx.done) {
      if (!stIdx) blogIdxSaveCache(propKey, [], "", false);
      var rIdx = stageBuildBlogIndex(cursor, m, t0, CFG.WORK_BUDGET_MS, propKey);
      if (!rIdx.ok) { spDel(propKey); return { ok: false, error: rIdx.message }; }
      if (!rIdx.doneIndex) {
        return { ok: true, done: false, nextCursor: { stage: "index" }, title: "Checking all LIVE + DRAFT pages on Blogger...", summary: { status: "Building blog page index (anti-duplicate check)..." }, message: "Binabasa ang listahan ng buong blog (`pages.list` LIVE + DRAFT, mga 500 pages kada call) para siguradong hindi gagawan ng duplicate page kahit hindi pa naka-link sa `STUDENTS`..." };
      }
    }
    cursor.stage = "plan";
  }
  var blogIdx = blogIdxReadCache(propKey) || { items: [] };
  spDel(propKey); // clean up right after so malinis ang ScriptProperties!

  var stAll = readStudents().list, inSc = stAll.filter(scopeFilterFn(p, m));
  if (!inSc.length) {
    return { ok: true, mode: "preview", done: true, title: "Preview New Pages to Create — 0 `STUDENTS` sa scope", summary: { studentsInScope: 0 }, message: "Wala pang `STUDENTS` rows sa V2 para sa scope na ito! Pindutin muna ang **Phase 2A → `Build / Refresh FOR BLOGGER List`** (itatabi nito ang estudyante sa `STUDENTS`) at pagkatapos ay `Sync Pages from Blogger`." };
  }
  var plan = planCreateFromList(inSc, blogIdx.items || [], m, { allowConsentOverride: p.allowConsentOverride === true, photoSource: p.photoSource || "2x2" });
  var rowsP = plan.toCreate.slice(0, 80).map(function (it) { return [it.fullName, it.title, it.program + " · " + it.batch, it.photoNote, it.since + " → " + it.until, it.datesFrom.split(" (")[0]]; });
  return {
    ok: true, mode: "preview", done: true, title: "Preview New Pages to Create (verified kontra existing pages sa blog!)",
    summary: { willCreate: plan.toCreate.length, alreadyHavePageSkip: plan.alreadyHas.length, heldConsentOrReview: plan.held.length, ambiguousBlogPages: plan.ambiguous.length },
    message: "Na-verify laban sa totoong Blogger admin `pages.list` (`LIVE` + `DRAFT`) — ang mga `Already have page` (" + plan.alreadyHas.length + ") ay **HINDI gagawan ng bago**! Scope: **" + inScopeLabelsText(p, m) + "**.\n\n• **DRAFT muna** = `isDraft=true` (hindi makikita agad ng public hanggat hindi pinapublish).\n• **LIVE** = `isDraft=false` (agad lalabas sa public website!). Sa `LIVE` ay hindi kasama ang mga rows na may `FOR UPDATE`.\n• Dates na ilalagay sa BAGONG pages ay nakikita mo sa column `SINCE → UNTIL` (mula sa `BLOG DATES` kung may row, kundi sa `SETTINGS` `MEMBERSHIP_START`/`END` — puwede mo iyon palitan sa `SETTINGS` o sa `Dates Update` menu).",
    columns: ["Student", "Blogger page `title`", "Program · Batch", "Initial photo", "SINCE → VALID UNTIL", "Dates source"], rows: rowsP,
    extraColumns: plan.held.length ? ["HELD student", "Bakit hindi sinasama sa pag-create"] : [],
    extraRows: plan.held.slice(0, 20).map(function (h) { return [h.name, h.reason]; }),
    previewPayload: { group: p.group || "", program: p.program || "", allowConsentOverride: !!p.allowConsentOverride, photoSource: p.photoSource || "2x2" },
    links: [{ label: "Open V2 STUDENTS tab", url: v2TabUrl("STUDENTS") }, { label: "Open V2 BLOG DATES tab", url: v2TabUrl("BLOG DATES") }]
  };
}

// Action 12 `createPages` — `DRAFT` o `LIVE` na pinili mo sa UI, auto-continue kapag marami (cursor paging bawat ~25s):
function actionCreatePages(p) {
  var m = settingsMap(), t0 = Date.now(), budgetMs = CFG.WORK_BUDGET_MS, modeType = p.mode === "LIVE" ? "LIVE" : "DRAFT";
  if (isPaused()) return { ok: true, done: false, paused: true, nextCursor: p.cursor || { stage: "index", workRow: 0, createdRows: [] }, summary: { paused: true }, message: "`PAUSED = YES` sa V2 `SETTINGS` — hininto muna ang Create Pages queue! Pindutin ang Resume para ipagpatuloy." };

  var cursor = p.cursor && typeof p.cursor === "object" ? JSON.parse(JSON.stringify(p.cursor)) : { stage: "index", workRow: 0, alreadyLinkedRows: [] };
  // `createdRows` hindi kailanganin na puno — itatanim lang sa V2 `STUDENTS` via targeted row writes; cum stats sa maliit na `tot` object:
  if (!cursor.tot) cursor.tot = { created: 0, linkedExisting: 0, skipped: 0, failed: 0 };

  // Stage 1: build small Blog Index (`LIVE` + `DRAFT` lightweight) para makita kung meron nang page bago mag-create!
  if (cursor.stage === "index") {
    var rIdx = stageBuildBlogIndex(cursor, m, t0, budgetMs, "BV2_BLOG_IDX_CREATE");
    if (!rIdx.ok) { spDel("BV2_BLOG_IDX_CREATE"); return { ok: true, done: true, fatal: true, title: "Create Pages — STOPPED (safety fail-closed)", summary: {}, message: rIdx.message + "\n\nHindi namin pinayagan ang mag-create nang wala naming ma-verify ang mga existing pages sa blog (baka mag-doble!). I-check ang `Blogger` API enablement sa Health Check." }; }
    if (!rIdx.doneIndex) {
      return { ok: true, mode: "progress", done: false, nextCursor: { stage: "index", workRow: 0, tot: cursor.tot, extraPlan: cursor.extraPlan || null }, summary: cursor.tot, message: "Checking existing LIVE & DRAFT pages sa buong blog muna (so walang magdodoble na page)..." };
    }
    cursor.stage = "work";
    // Compute ang full `plan` ng `toCreate` (na na-check laban sa blog list!) + `alreadyHas` para i-link muna sa `STUDENTS` yung mga existing pages:
    var stAll0 = readStudents().list, scF = scopeFilterFn(p, m), inSc0 = stAll0.filter(scF);
    var blogItems = rIdx.items || [];
    var plan0 = planCreateFromList(inSc0, blogItems, m, { allowConsentOverride: p.allowConsentOverride === true, photoSource: p.photoSource || "2x2" });
    // Importanteng safety fix: ANG `cursor.rowsList` ay EKSAKTONG `plan0.toCreate` (`STUDENTS` row numbers) lamang — kaya ang mga `held` (kulang sa consent/review) at `ambiguous` ay HINDI kailanman kasama sa gagawang pages!
    cursor.rowsList = plan0.toCreate.map(function (it) { return Number(it.stRow); }).filter(function (n) { return n > 1; }).sort(function (a, b) { return a - b; });
    // I-link sa V2 `STUDENTS` ang `alreadyHas` na walang `pageId` doon dati (nagagamit ng `stRow` o clean match!):
    var linkedExtra = [];
    (plan0.alreadyHas || []).forEach(function (a) {
      if (a.via && a.via.indexOf("nakita sa Blogger") === 0) {
        for (var i = 0; i < stAll0.length; i++) {
          if (titleCleanNameForPage(stAll0[i]) === a.name && !stAll0[i].pageId) { stAll0[i].pageId = String(a.pid); stAll0[i].liveUrl = text(a.url) || stAll0[i].liveUrl; stAll0[i].pageStatus = up(a.status) === "LIVE" ? "Published" : "Draft"; writeStudentRow(stAll0[i]); linkedExtra.push(stAll0[i]); }
        }
      }
    });
    if (linkedExtra.length) mergeForBloggerFromStudents(linkedExtra);
    cursor.tot.alreadyLinked = linkedExtra.length;
    spDel("BV2_BLOG_IDX_CREATE"); // malinis na agad (hindi pumupuno sa ScriptProperties)!
  }

  // Stage 2: process actual creation items sa order ng `plan.toCreate` — `workRow` = last `stRow` na na-process na:
  // Para deterministic ang order, i-save ang maliit na list ng student row numbers na gagawan sa `cursor.rowsList` (mga numerong sheet row lang — maliit!):
  var stList = readStudents().list, inScAll = stList.filter(scopeFilterFn(p, m));
  if (!cursor.rowsList) cursor.rowsList = [];
  var workList = cursor.rowsList || [], pos = Number(cursor.workRow || 0); // `workRow` dito = INDEX sa `workList` (na naka-sort na):
  // (Note: i-adjust nating gamit ay index cursor sa `workList` — clean!)
  var nextIdx = Number(cursor.idx || 0);
  var tplInfo = null, bDates = getBlogDatesList(m), emailProgMap = emailProgramNamesMap(), photoW = sNum(m, "PHOTO_WIDTH", 1200), logoNew = sVal(m, "NEW_PAGE_LOGO_URL", "https://i.imgur.com/5L3LOXc.png");
  var touched = [];

  while (nextIdx < workList.length) {
    if (isPaused()) {
      mergeForBloggerFromStudents(touched);
      return { ok: true, done: false, paused: true, nextCursor: { stage: "work", idx: nextIdx, rowsList: workList, tot: cursor.tot }, summary: cursor.tot, message: "Na-pause (`PAUSED = YES` sa `SETTINGS`) — naka-save ang progress. I-click ang `Resume` o baguhin ang `PAUSED`." };
    }
    if (Date.now() - t0 > budgetMs - 4000) {
      mergeForBloggerFromStudents(touched);
      logRow(p.by || "create", "CREATE PAGES (" + modeType + ") batch", "created=" + cursor.tot.created + ", failed=" + cursor.tot.failed + ", pos=" + nextIdx + "/" + workList.length);
      flushLogs();
      return { ok: true, mode: "progress", done: false, nextCursor: { stage: "work", idx: nextIdx, rowsList: workList, tot: cursor.tot }, summary: cursor.tot, message: "Create Pages progress (" + modeType + ") — gumagana ang auto-continue..." };
    }

    var rowNum = workList[nextIdx];
    // Read fresh from V2 `STUDENTS` sheet by actual row number (`sh.getRange(rowNum, ...)` — V2-only!):
    var shSt = v2Sheet("STUDENTS", true);
    var rowArr = shSt.getRange(rowNum, 1, 1, 33).getDisplayValues()[0];
    var st = sFromRow(rowArr, rowNum);

    // Skip kung meron nang `pageId` sa `STUDENTS` ngayon (`last-run` check — hindi magdodoble!):
    if (cleanIdDigits(st.pageId)) { cursor.tot.linkedExisting++; nextIdx++; continue; }

    var fullClean = titleCleanNameForPage(st), code = programCodeOf(st.program) || up(st.program), titleClean = [fullClean, code].filter(Boolean).join(", ");
    // Live forbidden while any `FOR UPDATE` on planned row:
    if (modeType === "LIVE" && /FOR\s*UPDATE/i.test([st.pageStatus, st.certNo, st.remarks, st.grade].join(" "))) {
      cursor.tot.skipped++; cursor.lastNote = "Skipped LIVE (`FOR UPDATE` field): " + fullClean; nextIdx++; continue;
    }

    // Re-check kontra `FOR BLOGGER` hints bago `POST` (mabilis na hint check para hindi mag-doble kahit na may na-link nang iba):
    var rawPhoto = p.photoSource === "posterFirst" && text(st.posterLink) ? text(st.posterLink) : text(st.photo), ph = normalizePhoto(rawPhoto, photoW);
    if (p.makePhotoPublic !== false && ph.kind === "drive") {
      try { driveMakePublicSafe(ph.fileId); } catch (eP) {}
    }

    if (!tplInfo) tplInfo = getTemplateHtmlForNew(m);
    var dInfo = newPageDatesFor(code, st.batch, bDates, m), certT = text(st.certNo);
    var built = newPageContentHtml({
      templateHtml: tplInfo.html,
      photoUrl: ph.kind === "drive" ? ph.url : BLANK_PIXEL,
      name: fullClean, programName: emailProgMap[code] || PROGRAM_NAMES[code] || code,
      membershipNo: certT || "pending", finalGrade: text(st.grade) ? formatGrade(st.grade) : "",
      password: sanitizePassword(certT ? generatePassword(st.lastName, certT) : sVal(m, "MEMBERSHIP_PASSWORD", "123123")),
      since: dInfo.since, until: dInfo.until, logoUrl: logoNew
    });

    // Durable intent sa V2 `STUDENTS` bago `POST`:
    st.pageStatus = "CREATING (" + modeType + ")"; st.titleName = titleClean; writeStudentRow(st); SpreadsheetApp.flush();

    var ins = bInsertPage(titleClean, built.content, modeType === "DRAFT", m); // `POST ?isDraft=true` (DRAFT) o `?isDraft=false` (LIVE)
    if (!ins.ok || !ins.data || !ins.data.id) {
      st.pageStatus = "Create error (" + ins.status + ") — review"; writeStudentRow(st);
      cursor.tot.failed++;
      logRow("create", "CREATE PAGE ERROR", fullClean + " — HTTP " + ins.status + ": " + ins.message);
      nextIdx++;
      continue;
    }
    var newPid = String(ins.data.id), gp = bGetPage(newPid, m), pgObj = (gp.ok && gp.data) ? gp.data : ins.data;
    var stNow = up(pgObj.status || (modeType === "LIVE" ? "LIVE" : "DRAFT"));
    st.pageId = newPid; // agad i-save sa V2 `STUDENTS` (`@` format sa `writeStudentRow`!)
    st.pageStatus = stNow === "LIVE" ? "Published" : (stNow === "DRAFT" ? "Draft" : stNow);
    st.liveUrl = text(pgObj.url) || text(ins.data.url);
    st.updatedAt = nowStamp();
    writeStudentRow(st); SpreadsheetApp.flush();
    touched.push(st);
    cursor.tot.created++;
    nextIdx++;
  }

  mergeForBloggerFromStudents(touched);
  logRow(p.by || "create", "CREATE PAGES COMPLETED (" + modeType + ")", "Created " + cursor.tot.created + " new pages (" + modeType + "); failed " + cursor.tot.failed + ".");
  flushLogs();
  return {
    ok: true, done: true, mode: "done", title: "Create Pages — DONE (" + modeType + " mode!)",
    summary: { newlyCreatedPages: cursor.tot.created, skippedAlreadyHadPage: cursor.tot.linkedExisting, skippedForUpdateOrOther: cursor.tot.skipped, failed: cursor.tot.failed },
    message: "Tapos na ang queue! Gumawa ng **" + cursor.tot.created + "** bagong pages bilang **" + modeType + "** (para sa `DRAFT`, naka-draft sila sa Blogger at hindi pa nakikita ng public). `PAGE ID` at `LIVE URL` ay naka-save sa V2 `STUDENTS` at `FOR BLOGGER`. Dates sa mga existing pages ay HINDI ginagalaw dito." + (cursor.tot.skipped ? "\n\nMay " + cursor.tot.skipped + " na na-skip (`FOR UPDATE` guard kapag LIVE)." : ""),
    links: [{ label: "Open V2 STUDENTS tab", url: v2TabUrl("STUDENTS") }, { label: "Open V2 FOR BLOGGER tab", url: v2TabUrl("FOR BLOGGER") }]
  };
}

// ---------- Drive helpers para sa QR PNGs at `.xlsx` files ----------

function driveMakePublicSafe(fileId) {
  var resp = UrlFetchApp.fetch(CFG.DRIVE_API + "/files/" + encodeURIComponent(fileId) + "/permissions?supportsAllDrives=true&sendNotificationEmail=false", {
    method: "post", headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
    contentType: "application/json", payload: JSON.stringify({ type: "anyone", role: "reader" }), muteHttpExceptions: true
  });
  return resp.getResponseCode() < 300 || /already exists/i.test(resp.getContentText() || "");
}

// Private share sa `management@actinst.com` lang (para ma-download ng CC backend nang hindi ginagawang public ang certificates):
function driveShareReaderWithCC(fileId) {
  try {
    UrlFetchApp.fetch(CFG.DRIVE_API + "/files/" + encodeURIComponent(fileId) + "/permissions?supportsAllDrives=true&sendNotificationEmail=false", {
      method: "post", headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
      contentType: "application/json", payload: JSON.stringify({ type: "user", role: "reader", emailAddress: CFG.CC_ACCOUNT }), muteHttpExceptions: true
    });
  } catch (e) {}
}

// Multipart upload ng PNG o `.xlsx` (`POST` bagong file sa `folderId` o `PATCH` content ng mismong `fileId`):
function driveUploadBytes(fileId, folderId, fileName, mimeType, bytesArr, description) {
  var bStr = "bv2b" + String(Utilities.getUuid()).replace(/-/g, "");
  var meta = fileId ? { name: fileName, description: String(description || "") } : { name: fileName, mimeType: mimeType, parents: [folderId], description: String(description || "") };
  var headS = "--" + bStr + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) +
    "\r\n--" + bStr + "\r\nContent-Type: " + mimeType + "\r\n\r\n";
  var tailS = "\r\n--" + bStr + "--";
  var b1 = Utilities.newBlob(headS, "text/plain").getBytes(), bImg = bytesArr, b2 = Utilities.newBlob(tailS, "text/plain").getBytes();
  var payload = [];
  function pushB(arr) { for (var i = 0; i < arr.length; i++) { var bv = Number(arr[i]) & 255; payload.push(bv > 127 ? bv - 256 : bv); } } // Signed Byte[] (-128..127) para sa GAS UrlFetchApp multipart!
  pushB(b1); pushB(bImg); pushB(b2);

  var url = (fileId ? (CFG.DRIVE_UPLOAD + "/files/" + encodeURIComponent(fileId)) : (CFG.DRIVE_UPLOAD + "/files")) +
    "?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink,description";
  var resp = UrlFetchApp.fetch(url, {
    method: fileId ? "patch" : "post",
    headers: { "Authorization": "Bearer " + ScriptApp.getOAuthToken() },
    contentType: "multipart/related; boundary=" + bStr,
    payload: payload,
    muteHttpExceptions: true
  });
  var code = resp.getResponseCode(), d = null;
  try { d = JSON.parse(resp.getContentText() || "{}"); } catch (e) {}
  if (code < 200 || code >= 300 || !d || !d.id) {
    throw new Error("Drive upload failed (HTTP " + code + ") para sa `" + fileName + "`: " + (d && d.error && d.error.message ? d.error.message : resp.getContentText().slice(0, 200)));
  }
  return { id: String(d.id), name: text(d.name) || fileName, url: text(d.webViewLink) || ("https://drive.google.com/file/d/" + d.id + "/view"), description: text(d.description) };
}

// ---------- PURE JS QR PNG RENDERER (CC round-dot style — embedded `js/qrcode.js` + Space Grotesk outlines) ----------

var QR_FONT_DATA = BV2_QRFONT;
var QRC_CWIDTH = 420 / 600, QRC_CTOP = 56 / 600, QRC_DOT = 0.38;
var QRC_FO = 0.9, QRC_FH = 0.7, QRC_FI = 0.45, QRC_ALR = 1.0, QRC_ALC = 0.25;
var QRC_CAP_S = 26.5 / 600, QRC_CAP_B = 553 / 600, QRC_CAP_M = 20 / 600, QRC_SS = 4;
var QRC_GLYPHS = {};

function qGlyph(ch) {
  if (QRC_GLYPHS[ch]) return QRC_GLYPHS[ch];
  var found = QR_FONT_DATA.glyphs[ch] ? ch : (QR_FONT_DATA.glyphs[ch.toUpperCase()] ? ch.toUpperCase() : "?");
  var ent = QR_FONT_DATA.glyphs[found] || [500, ""], adv = ent[0], data = String(ent[1] || "");
  var cs = [], cur = null, x = 0, y = 0, toks = data.match(/[MLQCZ]|-?\d+(?:\.\d+)?/g) || [];
  for (var i = 0; i < toks.length;) {
    var t = toks[i++];
    if (t === "M" || t === "L") {
      x = Number(toks[i++]); y = Number(toks[i++]);
      if (t === "M") { if (cur && cur.length > 2) cs.push(cur); cur = [[x, y]]; } else if (cur) cur.push([x, y]);
    } else if (t === "Q" || t === "C") {
      var stp = t === "Q" ? 6 : 8, pts = [];
      for (var k = 0; k < (t === "Q" ? 2 : 3); k++) pts.push([Number(toks[i++]), Number(toks[i++])]);
      if (!cur) cur = [[x, y]];
      for (var s = 1; s <= stp; s++) {
        var u = 1 - (s / stp), tt = s / stp;
        if (t === "Q") cur.push([u * u * x + 2 * u * tt * pts[0][0] + tt * tt * pts[1][0], u * u * y + 2 * u * tt * pts[0][1] + tt * tt * pts[1][1]]);
        else cur.push([
          u * u * u * x + 3 * u * u * tt * pts[0][0] + 3 * u * tt * tt * pts[1][0] + tt * tt * tt * pts[2][0],
          u * u * u * y + 3 * u * u * tt * pts[0][1] + 3 * u * tt * tt * pts[1][1] + tt * tt * tt * pts[2][1]
        ]);
      }
      x = pts[pts.length - 1][0]; y = pts[pts.length - 1][1];
    } else if (t === "Z") { if (cur && cur.length > 2) cs.push(cur); cur = null; }
  }
  if (cur && cur.length > 2) cs.push(cur);
  var g = { char: found, advance: adv, contours: cs };
  QRC_GLYPHS[ch] = g;
  return g;
}
function qLayoutText(str, size) {
  var scale = size / QR_FONT_DATA.unitsPerEm, gs = [], x = 0, prev = "", s = String(str || "");
  for (var i = 0; i < s.length; i++) {
    var g = qGlyph(s.charAt(i));
    if (prev) x += (QR_FONT_DATA.kerning[prev + g.char] || 0) * scale;
    gs.push({ g: g, x: x }); x += g.advance * scale; prev = g.char;
  }
  return { glyphs: gs, width: x };
}
function qDisc(ink, w, h, cx, cy, r) {
  var x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(w - 1, Math.ceil(cx + r + 1));
  var y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(h - 1, Math.ceil(cy + r + 1));
  for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
    var dx = x + 0.5 - cx, dy = y + 0.5 - cy, a = Math.min(1, r - Math.sqrt(dx * dx + dy * dy) + 0.5);
    if (a > 0) { var i = y * w + x; ink[i] = ink[i] + a * (1 - ink[i]); }
  }
}
function qRect(ink, w, h, l, t, rw, rh, r, dark) {
  var cx = l + rw / 2, cy = t + rh / 2, hx = rw / 2, hy = rh / 2, rr = Math.max(0, Math.min(r, hx, hy));
  var x0 = Math.max(0, Math.floor(l - 1)), x1 = Math.min(w - 1, Math.ceil(l + rw + 1)), y0 = Math.max(0, Math.floor(t - 1)), y1 = Math.min(h - 1, Math.ceil(t + rh + 1));
  for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
    var qx = Math.abs(x + 0.5 - cx) - (hx - rr), qy = Math.abs(y + 0.5 - cy) - (hy - rr);
    var ax = Math.max(qx, 0), ay = Math.max(qy, 0);
    var d = Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(qx, qy), 0) - rr, a = Math.min(1, Math.max(0, 0.5 - d));
    if (a <= 0) continue;
    var i = y * w + x; ink[i] = dark ? ink[i] + a * (1 - ink[i]) : ink[i] * (1 - a);
  }
}
function qContours(ink, w, h, contours) {
  var edges = [], top = Infinity, bot = -Infinity;
  for (var c = 0; c < contours.length; c++) {
    var ct = contours[c];
    for (var i = 0; i < ct.length; i++) {
      var a = ct[i], b = ct[(i + 1) % ct.length]; if (a[1] === b[1]) continue;
      edges.push([a[0], a[1], b[0], b[1]]); if (a[1] < top) top = a[1]; if (a[1] > bot) bot = a[1];
    }
  }
  if (!edges.length) return;
  var y0 = Math.max(0, Math.floor(top)), y1 = Math.min(h - 1, Math.ceil(bot)), cr = [];
  for (var py = y0; py <= y1; py++) {
    var row = new Float32Array(w), touched = false;
    for (var s = 0; s < QRC_SS; s++) {
      var sy = py + (s + 0.5) / QRC_SS; cr.length = 0;
      for (var e = 0; e < edges.length; e++) {
        var ed = edges[e];
        if ((sy >= ed[1] && sy < ed[3]) || (sy >= ed[3] && sy < ed[1])) cr.push([ed[0] + (sy - ed[1]) / (ed[3] - ed[1]) * (ed[2] - ed[0]), ed[3] > ed[1] ? 1 : -1]);
      }
      if (cr.length < 2) continue;
      cr.sort(function (p, q) { return p[0] - q[0]; });
      var win = 0;
      for (var j = 0; j < cr.length - 1; j++) {
        win += cr[j][1]; if (win === 0) continue;
        var first = Math.max(0, Math.floor(cr[j][0])), last = Math.min(w - 1, Math.ceil(cr[j + 1][0]) - 1);
        for (var px = first; px <= last; px++) { var lf = Math.max(cr[j][0], px), rt = Math.min(cr[j + 1][0], px + 1); if (rt > lf) { row[px] += (rt - lf) / QRC_SS; touched = true; } }
      }
    }
    if (!touched) continue;
    for (var x = 0; x < w; x++) if (row[x] > 0) { var ix = py * w + x, al = Math.min(1, row[x]); ink[ix] = ink[ix] + al * (1 - ink[ix]); }
  }
}
function qCaption(ink, w, h, textStr, size, baseline) {
  var fs = size, lay = qLayoutText(textStr, fs), room = w - 2 * Math.round(QRC_CAP_M * w);
  if (lay.width > room) { fs = Math.max(6, fs * room / lay.width); lay = qLayoutText(textStr, fs); }
  var scale = fs / QR_FONT_DATA.unitsPerEm, start = (w - lay.width) / 2;
  for (var i = 0; i < lay.glyphs.length; i++) {
    var it = lay.glyphs[i];
    if (!it.g.contours.length) continue;
    var cs = it.g.contours.map(function (c) { return c.map(function (pt) { return [start + it.x + pt[0] * scale, baseline - pt[1] * scale]; }); });
    qContours(ink, w, h, cs);
  }
}
function qAlignCentres(mc) {
  var v = (mc - 17) / 4; if (v < 2) return [];
  var count = Math.floor(v / 7) + 2, step = v === 32 ? 26 : Math.ceil((mc - 13) / (count - 1) / 2) * 2, ps = [6];
  for (var i = 0; i < count - 1; i++) ps.push(mc - 7 - i * step);
  ps.reverse(); var last = mc - 7, out = [];
  for (var a = 0; a < ps.length; a++) for (var b = 0; b < ps.length; b++) {
    var r = ps[a], c = ps[b];
    if ((r === 6 && c === 6) || (r === 6 && c === last) || (r === last && c === 6)) continue;
    out.push([r, c]);
  }
  return out;
}
function u32Arr(v) { v = Number(v) >>> 0; return [Math.floor(v / 16777216) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; }
var CRC_T = (function () {
  var t = new Uint32Array(256);
  for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
  return t;
})();
function crc32Of(arr) { var c = 0xFFFFFFFF >>> 0; for (var i = 0; i < arr.length; i++) c = (CRC_T[(c ^ arr[i]) & 255] ^ (c >>> 8)) >>> 0; return (c ^ 0xFFFFFFFF) >>> 0; }
function concatBytes(lists) {
  var tot = 0, i, j;
  for (i = 0; i < lists.length; i++) tot += lists[i].length;
  var out = new Uint8Array(tot), pos = 0;
  for (i = 0; i < lists.length; i++) for (j = 0; j < lists[i].length; j++) out[pos++] = lists[i][j];
  return out;
}
function pngChunkOf(typeS, dataArr) {
  var t = [typeS.charCodeAt(0), typeS.charCodeAt(1), typeS.charCodeAt(2), typeS.charCodeAt(3)];
  var body = concatBytes([t, dataArr]);
  return concatBytes([new Uint8Array(u32Arr(dataArr.length)), body, new Uint8Array(u32Arr(crc32Of(body)))]);
}
// Pure-JS stored-block ZLIB (header `[0x78, 0x01]` + ≤65535-byte blocks + Adler-32 BE) — walang Node `zlib` kailangan!
function zlibStoreArr(raw) {
  var n = raw.length, nb = Math.max(1, Math.ceil(n / 65535)), out = new Uint8Array(2 + n + nb * 5 + 4), op = 2, pos = 0;
  out[0] = 0x78; out[1] = 0x01;
  for (var b = 0; b < nb; b++) {
    var bl = Math.min(65535, n - pos), last = (pos + bl >= n) ? 1 : 0, nl = 65535 - bl;
    out[op++] = last; out[op++] = bl & 255; out[op++] = (bl >>> 8) & 255; out[op++] = nl & 255; out[op++] = (nl >>> 8) & 255;
    for (var j = 0; j < bl; j++) out[op++] = raw[pos + j];
    pos += bl;
  }
  var s1 = 1, s2 = 0;
  for (var k = 0; k < n; k++) { s1 += raw[k]; s2 += s1; if (k % 5552 === 5551) { s1 %= 65521; s2 %= 65521; } }
  s1 %= 65521; s2 %= 65521;
  var ab = u32Arr(s2 * 65536 + s1);
  out[op++] = ab[0]; out[op++] = ab[1]; out[op++] = ab[2]; out[op++] = ab[3];
  return out.subarray(0, op);
}
function renderQrBlob(targetUrl, size, captionStr, fileName) {
  var url = String(targetUrl || "").trim();
  if (!url) throw new Error("Walang target URL para sa QR.");
  var mat = BV2_QRLIB.encode(url, { ecLevel: "M" }), mc = mat.moduleCount, mods = mat.modules;
  var cap = String(captionStr || "").replace(/\s+/g, " ").trim();
  var w = Math.min(2000, Math.max(200, Math.round(Number(size) || 600))), codePx = Math.round(w * QRC_CWIDTH), left = Math.round((w - codePx) / 2);
  var top = cap ? Math.round(w * QRC_CTOP) : Math.round((w - codePx) / 2), sc = codePx / mc, ink = new Float32Array(w * w), acs = qAlignCentres(mc);
  function inF(r, c) { return (r < 7 && c < 7) || (r < 7 && c >= mc - 7) || (r >= mc - 7 && c < 7); }
  function inA(r, c) { for (var i = 0; i < acs.length; i++) if (Math.abs(r - acs[i][0]) <= 2 && Math.abs(c - acs[i][1]) <= 2) return true; return false; }
  for (var r = 0; r < mc; r++) for (var c = 0; c < mc; c++) if (mods[r][c] && !inF(r, c) && !inA(r, c)) qDisc(ink, w, w, left + (c + 0.5) * sc, top + (r + 0.5) * sc, QRC_DOT * sc);
  var crn = [[0, 0], [0, mc - 7], [mc - 7, 0]];
  for (var k = 0; k < 3; k++) {
    var x = left + crn[k][1] * sc, y = top + crn[k][0] * sc;
    qRect(ink, w, w, x, y, 7 * sc, 7 * sc, QRC_FO * sc, true);
    qRect(ink, w, w, x + sc, y + sc, 5 * sc, 5 * sc, QRC_FH * sc, false);
    qRect(ink, w, w, x + 2 * sc, y + 2 * sc, 3 * sc, 3 * sc, QRC_FI * sc, true);
  }
  for (var a = 0; a < acs.length; a++) {
    var ax = left + (acs[a][1] - 2) * sc, ay = top + (acs[a][0] - 2) * sc;
    qRect(ink, w, w, ax, ay, 5 * sc, 5 * sc, QRC_ALR * sc, true);
    qRect(ink, w, w, ax + sc, ay + sc, 3 * sc, 3 * sc, QRC_ALR * sc, false);
    qRect(ink, w, w, ax + 2 * sc, ay + 2 * sc, sc, sc, QRC_ALC * sc, true);
  }
  if (cap) qCaption(ink, w, w, cap, w * QRC_CAP_S, Math.round(w * QRC_CAP_B));

  // Greyscale PNG bytes (`IHDR` colorType 0, 8-bit):
  var stride = w + 1, raw = new Uint8Array(stride * w); raw.fill(255);
  for (var yy = 0; yy < w; yy++) { raw[yy * stride] = 0; for (var xx = 0; xx < w; xx++) raw[yy * stride + 1 + xx] = Math.round(255 * (1 - Math.min(1, ink[yy * w + xx]))); }
  var hdr = new Uint8Array(13), wb = u32Arr(w), hb = u32Arr(w);
  hdr.set(wb, 0); hdr.set(hb, 4); hdr[8] = 8; hdr[9] = 0;
  var png = concatBytes([
    [137, 80, 78, 71, 13, 10, 26, 10], pngChunkOf("IHDR", hdr),
    pngChunkOf("IDAT", zlibStoreArr(raw)), pngChunkOf("IEND", new Uint8Array(0))
  ]);
  var plain = []; for (var b = 0; b < png.length; b++) plain.push(png[b]);
  return { blobBytes: plain, mimeType: "image/png", caption: cap, width: w };
}

// ---------- PHASE 3 ACTIONS (LAHAT ng may verified page — at ISAVE SA FOLDER LAHAT!) ----------

function qrCfg(m) {
  var sz = Math.min(2000, Math.max(200, Math.round(sNum(m || settingsMap(), "QR_SIZE", 600))));
  var rootId = text(sVal(m || settingsMap(), "QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT)) || CFG.QR_FOLDER_DEFAULT;
  return {
    rootId: rootId, rootUrl: "https://drive.google.com/drive/folders/" + rootId, size: sz,
    subByBatch: up(sVal(m || settingsMap(), "QR_SUBFOLDER_BY_BATCH", "YES")) !== "NO",
    keepSaved: !sOn(m || settingsMap(), "QR_REPLACE_EXISTING", false)
  };
}
function qrSurnamePart(st) {
  var raw = text(st.lastName) || text(st.fullName).split(/\s+/).pop() || "STUDENT";
  return raw.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "") || "STUDENT";
}
function qrInitialPart(st) {
  var s = (text(st.firstName) || text(st.fullName)).toUpperCase().replace(/[^\p{L}]/gu, "");
  return s ? s.charAt(0) : "";
}
function findOrCreateBatchSubfolder(q, st, subCache, makeNew) {
  if (!q.subByBatch) return { id: q.rootId, name: "QR UPLOADING (root — walang subfolder dahil `QR_SUBFOLDER_BY_BATCH = NO`)", url: q.rootUrl };
  var wantName = qrFolderName(st.program, st.batch);
  if (subCache[wantName]) return subCache[wantName];
  var rootItems = subCache.__rootItems;
  if (!rootItems) { rootItems = driveListFiles(q.rootId, true); subCache.__rootItems = rootItems; }
  for (var i = 0; i < rootItems.length; i++) {
    var it = rootItems[i];
    if (it.isFolder && up(it.name) === up(wantName)) {
      subCache[wantName] = { id: it.id, name: it.name, url: "https://drive.google.com/drive/folders/" + it.id };
      return subCache[wantName];
    }
  }
  if (!makeNew) {
    return { id: "", virtual: true, name: wantName + " (BAGO — gagawin kapag mag-a-Apply sa loob ng QR UPLOADING)", url: q.rootUrl };
  }
  var fObj = driveMakeSubFolder(q.rootId, wantName);
  rootItems.push({ id: fObj.id, name: fObj.name, isFolder: true });
  subCache[wantName] = fObj;
  return fObj;
}

// Menu item 13 `previewQr` — READ-ONLY sa V2 `STUDENTS` (walang pagbabago sa Drive o Blogger sa Preview!):
function actionPreviewQr(p) {
  var m = settingsMap(), q = qrCfg(m), stAll = readStudents().list, isAll = !p.group || up(p.group) === "ALL";
  var pool = stAll.filter(function (st) { return cleanIdDigits(st.pageId) && !isTrashedStatus(st.pageStatus) && (isAll || normBatch(st.batch) === normBatch(p.group) || sameBatch(st.batch, p.group)); });
  var noPageCount = stAll.filter(function (st) { return !cleanIdDigits(st.pageId); }).length;
  var hasSaved = 0, toMake = 0, rowsP = [];
  var byFolder = {};
  pool.forEach(function (st, idx) {
    var fName = q.subByBatch ? qrFolderName(st.program, st.batch) : "(root ng QR UPLOADING)";
    if (!byFolder[fName]) byFolder[fName] = { total: 0, likelyMake: 0, likelyKeep: 0 };
    byFolder[fName].total++;
    var likelyKeep = !!(text(st.qrFileId) && text(st.qrStatus) === "SAVED" && text(st.qrLink));
    if (likelyKeep) { hasSaved++; byFolder[fName].likelyKeep++; }
    else { toMake++; byFolder[fName].likelyMake++; }
    if (idx < 80) rowsP.push([st.fullName, st.program, st.batch, st.pageStatus || "", likelyKeep ? "Likely KEEP (verify URL via getPage sa Apply)" : "MAKE / verify sa folder", st.qrLink || "(none)", st.liveUrl || "(page.url sa getPage sa Apply)"]);
  });
  var folderRows = Object.keys(byFolder).sort().map(function (fk) { return [fk, byFolder[fk].total, byFolder[fk].likelyMake, byFolder[fk].likelyKeep]; });
  return {
    ok: true, mode: "preview", title: "Preview QR to Create — LAHAT ng may page (hindi lang passers!)",
    summary: { studentsWithPageIdInPool: pool.length, likelyToMakeOrVerify: toMake, alreadyHaveSavedQRRow: hasSaved, withoutPageIdSkipped: noPageCount, targetSizePx: q.size, savedToFolderId: q.rootId },
    message: "Rule mo na sinusunod ko: **LAHAT ng estudyante na may verified Blogger page** ang gagawan ng QR — **hindi lang passers** (`RESULT` ay hindi hinihingi rito!). At **LAHAT ng gumagawang QR PNG ay ISE-SAVE sa Drive folder `QR UPLOADING` (`QR_FOLDER_ID`)** — makikita sa link sa ibaba!\n\n• Sa Apply, **bawat page ay chini-check sa Blogger via `getPage`** para ang `page.url` ng Blogger mismo ang laman ng QR!\n• Kapag may naka-save na QR na (`QR STATUS` = `SAVED`) at **`QR PAGE URL` pareho pa rin** sa URL ng page → **KEEP** lang (hindi ginagalaw!). Kapag nagbago ang URL ng page → i-update ang QR file niya.\n• Pangalan ng file: **`SURNAME.png`** o **`SURNAME_F.png`** (surname + unang letra ng first name, hal. `ABOBO_M.png`) o `SURNAME_2.png` — **HINDI KAILANMAN ino-overwrite ang QR file ng ibang tao!**\n• `QR_SUBFOLDER_BY_BATCH` sa SETTINGS ngayon ay **`" + (q.subByBatch ? "YES" : "NO") + "`** (" + (q.subByBatch ? "may subfolder per batch sa loob ng `QR UPLOADING` — gaya ng ibang batch folders mo doon tulad ng `CAS BATCH 60`" : "diretso lahat sa mismong root ng `QR_FOLDER_ID`") + ").",
    columns: ["Student", "Program", "Batch", "Page status", "Initial plan (verified getPage on Apply)", "Current QR link", "Current live URL"], rows: rowsP,
    extraColumns: ["QR destination folder (sa loob ng QR UPLOADING)", "Students", "Likely make", "Likely keep"], extraRows: folderRows,
    links: [{ label: "Open Drive folder kung saan ise-save LAHAT ng QR (`QR UPLOADING`)", url: q.rootUrl }, { label: "Open V2 STUDENTS tab (lalagyan ng QR LINK)", url: v2TabUrl("STUDENTS") }]
  };
}

// Action 14 `createQr` — sa batch subfolder o diretso sa root ng `QR_FOLDER_ID` (`QR UPLOADING`), auto-continue `cursor`!
function actionCreateQr(p) {
  var m = settingsMap(), q = qrCfg(m);
  if (isPaused()) return { ok: true, done: false, paused: true, nextCursor: p.cursor || { lastRow: 0, made: 0, kept: 0, fail: 0, errs: [] }, summary: {}, message: "`PAUSED = YES` — hininto ang QR queue. Pindutin Resume pag handa na!" };
  var cursor = p.cursor && typeof p.cursor === "object" ? JSON.parse(JSON.stringify(p.cursor)) : { lastRow: 0, made: 0, kept: 0, fail: 0, errs: [] };
  var t0 = Date.now(), budgetMs = CFG.WORK_BUDGET_MS;
  var stAll = readStudents().list, isAll = !p.group || up(p.group) === "ALL";
  var pool = stAll.filter(function (st) { return cleanIdDigits(st.pageId) && !isTrashedStatus(st.pageStatus) && (isAll || normBatch(st.batch) === normBatch(p.group) || sameBatch(st.batch, p.group)); }).sort(function (a, b) { return a.row - b.row; });

  // Track kung sinong files ang hawak ng ibang estudyante sa `STUDENTS` (`claimed`) para hindi magamit ang file ng iba:
  var claimed = {};
  stAll.forEach(function (s) { if (text(s.qrFileId)) claimed[text(s.qrFileId)] = studentKey(s); });

  var subCache = {}, folderFilesCache = {}, changedList = [], itemsDoneThis = 0, myKey = "";

  function filesInFolder(fid) {
    if (!folderFilesCache[fid]) folderFilesCache[fid] = driveListFiles(fid, false);
    return folderFilesCache[fid];
  }

  for (var i = 0; i < pool.length; i++) {
    var st = pool[i];
    if (st.row <= Number(cursor.lastRow || 0)) continue;
    if (itemsDoneThis >= 10 || (itemsDoneThis > 0 && Date.now() - t0 > budgetMs)) break;
    itemsDoneThis++;

    myKey = studentKey(st);
    var pid = cleanIdDigits(st.pageId), g = bGetPage(pid, m); // `getPage` sa Blogger bago mag-save (`getPage` verified!)!
    if (!g.ok || !g.data || !text(g.data.url)) {
      cursor.fail++;
      if (cursor.errs.length < 8) cursor.errs.push(st.fullName + ": hindi na-verify ang `getPage` (HTTP " + g.status + ")");
      cursor.lastRow = st.row; continue;
    }
    var pg = g.data, url = text(pg.url), pStatus = up(pg.status || "LIVE");
    st.liveUrl = url; st.pageStatus = pStatus === "LIVE" ? "Published" : "Draft";

    // Keep saved QR kung pareho pa rin ang `QR PAGE URL` (`QR_REPLACE_EXISTING` OFF default):
    if (q.keepSaved && text(st.qrFileId) && text(st.qrStatus) === "SAVED" && text(st.qrPageUrl) === url) {
      st.updatedAt = nowStamp(); writeStudentRow(st); cursor.kept++;
      cursor.lastRow = st.row; continue;
    }

    try {
      var destF = findOrCreateBatchSubfolder(q, st, subCache, true), fList = filesInFolder(destF.id);
      // Kapag ang `st.qrFileId` ay nasa folder na ito, i-update sa mismong file ID niya (keep QR link!):
      var updateFileId = (text(st.qrFileId) && fList.some(function (f) { return f.id === text(st.qrFileId); })) ? text(st.qrFileId) : "";

      // Kumuha ng pangalan na hindi mag-o-overwrite ng file ng IBA-IBANG tao:
      var sur = qrSurnamePart(st), ini = qrInitialPart(st), chosenName = "";
      var candNames = [sur + ".png"];
      if (ini) candNames.push(sur + "_" + ini + ".png");
      for (var n = 2; n < 100; n++) candNames.push(sur + "_" + n + ".png");

      if (updateFileId) {
        for (var u2 = 0; u2 < fList.length; u2++) if (fList[u2].id === updateFileId) { chosenName = fList[u2].name || (sur + ".png"); break; }
      } else {
        for (var c = 0; c < candNames.length; c++) {
          var nmTry = candNames[c], existingF = null;
          for (var x = 0; x < fList.length; x++) if (up(fList[x].name) === up(nmTry)) { existingF = fList[x]; break; }
          if (!existingF) { chosenName = nmTry; break; } // BAGONG PANGALAN NA WALA PA SA FOLDER!
          // O kung ang existing file na iyon ay may `description` na mismong URL ng page na ito (kanya iyon!):
          if (text(existingF.description) === url && (!claimed[existingF.id] || claimed[existingF.id] === myKey)) {
            chosenName = nmTry; updateFileId = existingF.id; break;
          }
          // Kapag occupied ng ibang may-ari ang `SURNAME.png` → hahanap ng `SURNAME_I.png` sa loop — hindi overwrite!
        }
        if (!chosenName) chosenName = sur + "_" + String(new Date().getTime()).slice(-6) + ".png";
      }

      var capTxt = titleNameOfSt(st) || (text(st.fullName) + ", " + programCodeOf(st.program));
      var qrOut = renderQrBlob(url, q.size, capTxt, chosenName); // pure GS QR PNG (round dots, rounded finders, name caption!)
      var uRes = driveUploadBytes(updateFileId || "", updateFileId ? "" : destF.id, chosenName, "image/png", qrOut.blobBytes, url); // `description` = URL ng page!
      try { driveMakePublicSafe(uRes.id); } catch (eSh) {} // para magamit sa ID layout bilang image kung kinakailangan

      st.qrLink = uRes.url; st.qrFileId = String(uRes.id); st.qrStatus = "SAVED"; st.qrPageUrl = url; st.liveUrl = url; st.updatedAt = nowStamp();
      writeStudentRow(st); // V2 `STUDENTS` lang!
      claimed[st.qrFileId] = myKey;
      // Idagdag sa local list ng folder para malaman ng susunod na estudyante na gamit na ang pangalan na ito:
      fList.push({ id: uRes.id, name: chosenName, description: url, isFolder: false });
      if (changedList.indexOf(st) < 0) changedList.push(st);
      cursor.made++;
    } catch (eOne) {
      cursor.fail++;
      if (cursor.errs.length < 8) cursor.errs.push(st.fullName + ": QR save error — " + String(eOne.message || eOne).slice(0, 180));
    }
    cursor.lastRow = st.row;
  }

  if (changedList.length) { /* naka-save na per row sa `writeStudentRow` — SpreadsheetApp.flush lang */ }
  SpreadsheetApp.flush(); flushLogs();

  var remainingCount = pool.filter(function (st) { return st.row > Number(cursor.lastRow || 0); }).length;
  if (remainingCount > 0) {
    return {
      ok: true, mode: "progress", done: false, nextCursor: cursor,
      summary: { madeSoFar: cursor.made, keptSoFar: cursor.kept, errorsSoFar: cursor.fail, remaining: remainingCount, totalPool: pool.length },
      message: "QR creation running — saving sa Drive folder (`" + q.rootUrl + "`)..."
    };
  }
  // Tapos na ang lahat — ulitin basahin ang exact totals mula sa `STUDENTS`:
  var stF = readStudents().list, poolF = stF.filter(function (st) { return cleanIdDigits(st.pageId) && !isTrashedStatus(st.pageStatus) && (isAll || normBatch(st.batch) === normBatch(p.group) || sameBatch(st.batch, p.group)); });
  var savedTotal = poolF.filter(function (s) { return s.qrStatus === "SAVED" && s.qrLink; }).length;
  logRow(p.by || "qr", "CREATE QR FOR ALL WITH PAGE", "Pool (all with page — hindi lang passers): " + poolF.length + ". New/rebuilt ngayong batch-chain: " + cursor.made + " (na-save sa Drive folder `QR UPLOADING`). Kept: " + cursor.kept + ". Failed: " + cursor.fail + ".");
  flushLogs();
  return {
    ok: true, done: true, mode: "done", title: "Create QR for All Students with Page — DONE (naka-save SA FOLDER!)",
    summary: { studentsWithPageInPool: poolF.length, withSavedQRAfterRun: savedTotal, createdOrRebuiltThisRun: cursor.made, keptExistingUnchanged: cursor.kept, errors: cursor.fail, qrFolderUsed: q.rootId },
    message: "LAHAT ng gumawang QR ay **naka-save sa Google Drive folder** (`QR_FOLDER_ID` link sa baba — makikita mo ang mga `SURNAME.png` at `SURNAME_F.png` files!). Naka-record din sa V2 `STUDENTS` ang `QR LINK` (col U), `QR FILE ID` (col V `@`), `QR STATUS` (`SAVED` sa col W), at `QR PAGE URL` (col X — target URL sa loob ng code). At gumana ito sa **lahat ng may page (passers man o hindi)**!" + (cursor.errs.length ? "\n\nSample notes/errors:\n• " + cursor.errs.join("\n• ") : ""),
    columns: ["Student (with page)", "QR link", "QR file ID", "QR status", "QR page URL encoded"], rows: poolF.filter(function (s) { return text(s.qrLink); }).slice(0, 60).map(function (s) { return [s.fullName, s.qrLink, s.qrFileId, s.qrStatus, s.qrPageUrl]; }),
    links: [
      { label: "📂 BUKSAN ANG DRIVE FOLDER NG LAHAT NG QRs (`QR UPLOADING`)", url: q.rootUrl },
      { label: "Open V2 STUDENTS tab (may QR links)", url: v2TabUrl("STUDENTS") }
    ]
  };
}
