// ======================================================================
// 12. PHASE 6 — Certificate & Membership ID Lists (`.xlsx` exact CC format!)
//     AT SAFETY / ADVANCED TOOLS (`Open RUN LOG`, `Pause Queue` / `Resume Queue`,
//     `Guarded Trash Pages` — LIVE only via `useTrash=true`, never hard-delete LIVE),
//     AT V2 Tab Viewer helper para makita mo ang mga tab values sa loob ng Control Center!
// ======================================================================

// CC `certificatesPlan` para sa V2 `STUDENTS` (passers lamang — `RESULT=PASSED` o `RESULT` blank na `GRADE >= passing`; `FAILED` hindi kasama!):
function computeCertPlan(p, m) {
  var passG = sNum(m || settingsMap(), "PASSING_GRADE", 75) || 75, stAll = readStudents().list;
  var wP = p.program ? (programCodeOf(p.program) || up(p.program)) : "";
  var wB = text(p.batch) ? up(p.batch) : (p.group && up(p.group) !== "ALL" ? up(p.group) : "");
  var exSet = {};
  (p.excludeRows || []).forEach(function (rn) { exSet[Number(rn)] = true; });

  var inScope = stAll.filter(function (st) {
    if (exSet[st.row]) return false;
    if (wP && (programCodeOf(st.program) || up(st.program)) !== wP) return false;
    if (wB && normBatch(st.batch) !== wB && !sameBatch(st.batch, wB)) return false;
    // Passers only: `RESULT` ay `PASSED` o grade ≥ passing kapag blangko ang `RESULT` (`16ZF` / results table rule ni CC).
    // Hindi kailanman passers ang `RESULT = FAILED`!
    if (up(st.result) === "FAILED") return false;
    var rEff = up(st.result) === "PASSED" ? "PASSED" : resultFromGradeVal(st.grade, passG, 100);
    return rEff === "PASSED";
  });

  var rows = [], discrepancies = [], missing = [];
  inScope.forEach(function (st) {
    var parts = nameParts(st), first = text(st.firstName) || text(st.fullName), last = text(st.lastName);
    // For full middle name: `nameParts` strips `N/A` → `""`:
    var mMid = noMiddle(parts.middle) ? "" : up(parts.middle);
    var stForCert = { firstName: first, middleName: parts.middle, lastName: last, fullName: st.fullName };
    // `membershipFirstNameOf` expects `firstName` na maaaring may middle initial (`MAXENE FLOR O.`) — gamitin ang `cleanNameFields().posterFirst` para ganun katulad ng CC `nameParts`:
    var cn = cleanNameFields(first || st.fullName, parts.middle, last);
    var mfStudent = { firstName: cn.posterFirst || st.firstName, middleName: parts.middle, lastName: last || cn.lastName, fullName: st.fullName };
    var mFirst = membershipFirstNameOf(mfStudent).toUpperCase();
    var mMidFull = noMiddle(st.middleName) ? "" : up(text(st.middleName)); // full middle name CAPS (`""` if `N/A`)
    var mLast = up(last || cn.lastName);
    var certN = text(st.certNo), certIsMissing = !certN || /FOR\s*UPDATE/i.test(certN);

    var entry = {
      row: st.row, name: certificateNameOf({ firstName: cn.posterFirst || first, middleName: st.middleName, lastName: last, fullName: st.fullName }),
      certNumber: certN,
      membershipFirst: mFirst, membershipMiddle: mMidFull, membershipLast: mLast,
      program: wP || (programCodeOf(st.program) || up(st.program)), batch: text(st.batch) || text(p.batch || p.group || ""),
      photo: st.photo, signature: st.signature, qrLink: st.qrLink, examDate: st.examDate, email: st.email, differs: text(st.nameDiff) ? text(st.nameDiff).split(/\s*;\s*/).filter(Boolean) : []
    };
    // Keep certNumber col as text (`CERT. NO.` sa `.xlsx` ay `t="inlineStr"` para hindi maging scientific notation!):
    if (certIsMissing) missing.push({ row: st.row, name: entry.name, reason: certN ? "CERT. NO. = FOR UPDATE" : "no CERT. NO. yet (blank in STUDENTS col AA)" });
    if (entry.differs.length) discrepancies.push({ row: st.row, name: entry.name, certNumber: entry.certNumber, differs: entry.differs });
    rows.push(entry);
  });
  rows.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  return { rows: rows, discrepancies: discrepancies, missing: missing };
}

// Pure-GS OOXML `.xlsx` writer gamit ang `Utilities.zip` (blob names = paths sa loob ng zip — siniguro ng Google docs na ganito!).
function writeSimpleXlsxBlob(sheetTitle, headers, widths, rowsData, fileName) {
  function xmlEsc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  // `sheet1.xml` — laging string (`t="inlineStr"`) ang cells para `CERT. NO.` ay laging text (`26SA18D0283` o numbers string safe!):
  var totalCols = headers.length, lastColL = colLetter(totalCols - 1), refDim = "A1:" + lastColL + (Math.max(rowsData.length + 1, 1));
  var colsXml = "";
  for (var w = 0; w < widths.length; w++) colsXml += '<col min="' + (w + 1) + '" max="' + (w + 1) + '" width="' + Number(widths[w]) + '" customWidth="1"/>';
  var sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="' + refDim + '"/>' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="18"/>' +
    (colsXml ? '<cols>' + colsXml + '</cols>' : '') +
    '<sheetData>';
  var allR = [headers].concat(rowsData.map(function (r) {
    var o = []; for (var i = 0; i < totalCols; i++) o.push(r[i] === undefined || r[i] === null ? "" : String(r[i]));
    return o;
  }));
  for (var ri = 0; ri < allR.length; ri++) {
    var rNum = ri + 1, isH = (ri === 0);
    sheetXml += '<row r="' + rNum + '"' + (isH ? ' s="1" customFormat="1"' : '') + '>';
    for (var ci = 0; ci < totalCols; ci++) {
      sheetXml += '<c r="' + colLetter(ci) + rNum + '" t="inlineStr"' + (isH ? ' s="1"' : '') + '><is><t xml:space="preserve">' + xmlEsc(allR[ri][ci]) + '</t></is></c>';
    }
    sheetXml += '</row>';
  }
  sheetXml += '</sheetData></worksheet>';

  var xmlDecl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  var contentTypes = xmlDecl + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>';
  var relsXml = xmlDecl + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';
  var wbXml = xmlDecl + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="' + xmlEsc(String(sheetTitle).slice(0, 31)) + '" sheetId="1" r:id="rId1"/></sheets></workbook>';
  var wbRels = xmlDecl + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';
  var stylesXml = xmlDecl + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/></cellXfs>' +
    '</styleSheet>';

  var blobs = [
    Utilities.newBlob(contentTypes, "application/xml", "[Content_Types].xml"),
    Utilities.newBlob(relsXml, "application/xml", "_rels/.rels"),
    Utilities.newBlob(wbXml, "application/xml", "xl/workbook.xml"),
    Utilities.newBlob(wbRels, "application/xml", "xl/_rels/workbook.xml.rels"),
    Utilities.newBlob(stylesXml, "application/xml", "xl/styles.xml"),
    Utilities.newBlob(sheetXml, "application/xml", "xl/worksheets/sheet1.xml")
  ];
  // `Utilities.zip(blobs, fileName)` — i-check kung may 2-arg version sa GAS (`Utilities.zip(blobs, name)` ay mayroon sa docs!); kung hindi, `Utilities.zip(blobs)` at i-set lang ang name ng returned blob:
  var zipBlob;
  try { zipBlob = Utilities.zip(blobs, fileName); }
  catch (e) { zipBlob = Utilities.zip(blobs); }
  zipBlob.setName(fileName).setContentType(CFG.XLSX_MIME);
  return zipBlob;
}

function filePartClean(v) {
  var raw = String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return raw.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase() || "ALL";
}
function scopeFileParts(p, planRows, m) {
  var wantP = text(p.program) || sVal(m || settingsMap(), "ACTIVE_PROGRAM", "CSA");
  if (!wantP && planRows.length) wantP = planRows[0].program;
  var pPart = filePartClean(programCodeOf(wantP) || wantP);
  // Batch part: ang `GROUPS` ay madalas `"CSA BATCH 18"` — alisin lang kung nauulit ang program code sa unahan para hindi maging `cert_CSA_CSA_BATCH_18`:
  var rawB = text(p.batch || p.group || "");
  if (!rawB || up(rawB) === "ALL") rawB = planRows.length ? planRows[0].batch : "";
  var bClean = up(rawB);
  if (pPart && bClean.indexOf(pPart + " ") === 0) bClean = bClean.slice(pPart.length + 1).trim();
  var bPart = filePartClean(bClean || p.batch || p.group || "ALL");
  return { pPart: pPart, bPart: bPart };
}

// Action 31 `certCheck` (`Check Certificate & ID List` — Preview lang, hindi nage-export):
function actionCertCheck(p) {
  var m = settingsMap(), plan = computeCertPlan(p, m);
  var rowsP = plan.rows.slice(0, 100).map(function (r) {
    return [r.name, r.certNumber || "(MISSING!)", (r.membershipFirst + " | " + r.membershipMiddle + " | " + r.membershipLast).replace(/\|\s*\|\s*/g, "|").replace(/\s+\|$/, ""), r.program + " · " + r.batch, r.differs.length ? r.differs.join("; ") : "—"];
  });
  return {
    ok: true, mode: "preview", title: "Cert Check — Passers only!",
    summary: { passersInScope: plan.rows.length, withCertNumber: plan.rows.filter(function (r) { return r.certNumber && !/FOR\s*UPDATE/i.test(r.certNumber); }).length, missingOrForUpdateCert: plan.missing.length, withNameDiffNotes: plan.discrepancies.length },
    message: "Scope is **passers only** (`RESULT = PASSED` or `GRADE ≥ " + (sNum(m, "PASSING_GRADE", 75)) + "%` and not marked `FAILED`). `CERT. NO.` is taken from col AA of V2 `STUDENTS` (`@` plain text).\n\n" +
      (plan.missing.length ? ("⚠️ **" + plan.missing.length + " PASSER(S) IN SCOPE HAVE NO `CERT NO.` OR HAVE `FOR UPDATE`** — they start **unticked** so they do not get exported with a blank/for-update number (the script refuses to put `FOR UPDATE` or blank numbers on certificates!). Fill in their `CERT NO.` in V2 `STUDENTS` (col AA) — or leave them unticked below.\n") : "✅ All passers in scope already have a complete `CERT. NO.`!\n") +
      (plan.discrepancies.length ? ("\n⚠️ **" + plan.discrepancies.length + "** student(s) have a `NAME DIFFERENCE` note (col AC of STUDENTS, from difference between registration name and result-file name). Names on the Certificate are always the **registration name** (proper case, one M.I.) — tick the **`Confirm name differences`** checkbox before downloading to include them.") : "\nNo pending `NAME DIFFERENCE` discrepancies in this scope!"),
    columns: ["Name on Certificate (proper case, one M.I.)", "CERT. NO. (text)", "Membership (FIRST | MIDDLE | LAST)", "Program · Batch", "NAME DIFFERENCE (col AC)"], rows: rowsP,
    certPlanUi: {
      summary: { passers: plan.rows.length, missing: plan.missing.length, discrepancies: plan.discrepancies.length },
      missing: plan.missing, discrepancies: plan.discrepancies.slice(0, 60),
      passers: plan.rows.map(function (r) { return { row: r.row, name: r.name, certNumber: r.certNumber, hasMissing: !r.certNumber || /FOR\s*UPDATE/i.test(r.certNumber), hasDiff: !!r.differs.length }; })
    }
  };
}

// Action 32 `certExport` — bumubuo ng `.xlsx` sa `ACTI V2 ID & Cert Lists` Drive folder AT nagbibigay ng base64 content
// para direct na ma-download ng browser ng Control Center via `/api/blogger-v2`!
function actionCertExport(p) {
  var m = settingsMap(), kind = p.kind === "membership" ? "membership" : "certificate";
  var plan = computeCertPlan(p, m);
  if (!plan.rows.length) return { ok: false, error: "No passers found in the selected Program/Batch! (Requires `RESULT` = `PASSED` or grade ≥ 75 in `STUDENTS` and not excluded.) Click Run Cert Check first to see who qualifies." };

  // REFUSAL GUARD: bawal i-export kapag may kahit isa pa lang passer na kasama na walang CERT. NO. o `FOR UPDATE`!
  if (plan.missing.length) {
    return {
      ok: false, missingCertNumbers: true,
      error: "EXPORT BLOCKED FOR SAFETY: **" + plan.missing.length + "** passer(s) included in your selection have a blank `CERT NO.` or `FOR UPDATE` in `STUDENTS` column `CERT NO.` (AA): **" + plan.missing.map(function (x) { return x.name + " (" + x.reason + ")"; }).join(", ") + "**. Certificates or IDs must never be exported with blank or `FOR UPDATE` numbers! Fill in their numbers in V2 `STUDENTS` col AA (`CERT NO.`) — or **leave them unticked** in the Cert Check list (click Run Cert Check again) so only passers with cert numbers are exported.",
      links: [{ label: "Open V2 `STUDENTS` (fill in `CERT NO.` in col AA)", url: v2TabUrl("STUDENTS") }]
    };
  }
  if (plan.discrepancies.length && p.confirmNameDiff !== true) {
    return {
      ok: false, confirmDiffRequired: true,
      error: "To protect certificate/ID names: **" + plan.discrepancies.length + "** student(s) have a difference between their registration name and their result-file name (listed in Cert Check). Tick the **`Confirm name differences`** checkbox before downloading. Registration names are still used on the `.xlsx` — names are not overwritten!"
    };
  }

  var pP = scopeFileParts(p, plan.rows, m);
  var sheetTitle = kind === "membership" ? "Membership" : "Certificate";
  var header = kind === "membership" ? ["FIRST NAME", "MIDDLE NAME", "LAST NAME", "CERT. NO."] : ["NAME", "CERT. NO."];
  var widths = kind === "membership" ? [26, 26, 26, 18] : [36, 18];
  var vals = plan.rows.map(function (r) { return kind === "membership" ? [String(r.membershipFirst), String(r.membershipMiddle), String(r.membershipLast), String(r.certNumber)] : [String(r.name), String(r.certNumber)]; });
  var baseName = kind === "membership" ? ("memb_ID_" + pP.pPart + "_" + pP.bPart) : ("cert_" + pP.pPart + "_" + pP.bPart);
  var cleanBaseName = baseName + ".xlsx";
  var xlsxBlob = writeSimpleXlsxBlob(sheetTitle, header, widths, vals, cleanBaseName);

  // I-save din sa Drive folder `ACTI V2 ID & Cert Lists` (may timestamp suffix para walang file na nahuhugutan/overwritten) — PRIVATE lang:
  var savedLink = "";
  try {
    var outF = findOrCreateRootFolder("ACTI V2 ID & Cert Lists"), stSuf = Utilities.formatDate(new Date(), CFG.TZ, "yyyyMMdd-HHmmss");
    var fSaved = driveUploadBytes("", outF.id, cleanBaseName.replace(/\.xlsx$/i, "_" + stSuf + ".xlsx"), CFG.XLSX_MIME, xlsxBlob.getBytes(), "Exported from Blogger Auto V2 (Control Center menu via Apps Script engine) for " + plan.rows.length + " passers");
    driveShareReaderWithCC(fSaved.id);
    savedLink = fSaved.url;
  } catch (eSv) {
    // Direct download pa rin gagana kahit nag-timeout ang pag-save sa Drive folder (sinasabi namin sa note!):
    logRow("cert", "CERT EXPORT DRIVE SAVE NOTE", String(eSv.message || eSv));
  }

  // Fill optional `FOR ID LIST` sa V2 (12 cols incl `SIGNATURE` mula sa `STUDENTS` col N `signature` — base ng ID layout!):
  if (p.fillForIdList === true) {
    // I-verify exact header positions ng `FOR ID LIST` (12 headers):
    var specH = specForTab("FOR ID LIST").headers;
    var fixedRows = plan.rows.map(function (r) {
      var obj = {};
      obj["FIRST NAME"] = r.membershipFirst; obj["MIDDLE NAME"] = r.membershipMiddle; obj["LAST NAME"] = r.membershipLast;
      obj["CERT. NO."] = String(r.certNumber); obj["PROGRAM"] = pP.pPart; obj["BATCH"] = text(r.batch || p.batch || p.group || "");
      obj["EXAM DATE"] = r.examDate || ""; obj["2X2 LINK"] = text(r.photo || ""); obj["SIGNATURE"] = text(r.signature || "");
      obj["QR LINK"] = text(r.qrLink || ""); obj["FULL NAME"] = r.name; obj["STATUS"] = "READY";
      return specH.map(function (h) { return obj[h] !== undefined ? String(obj[h]) : ""; });
    });
    writeV2Full("FOR ID LIST", specH, fixedRows, { clearWidth: 12, textCols: [3] });
  }

  logRow(p.by || "cert", "EXPORT " + (kind === "membership" ? "MEMBERSHIP ID" : "CERTIFICATE") + " LIST", baseName + ".xlsx — " + plan.rows.length + " passers, `.xlsx` sheet `" + sheetTitle + "` with `inlineStr` plain-text columns (`CERT. NO.` safe!).");
  flushLogs();

  return {
    ok: true, isDownload: true,
    fileName: cleanBaseName, mimeType: CFG.XLSX_MIME, base64: Utilities.base64Encode(xlsxBlob.getBytes()),
    sheetName: sheetTitle, columnsInfo: header.join(", "), widthsInfo: widths.join(", "),
    summary: { rowsExported: plan.rows.length, formatDetails: kind === "membership" ? "4 cols (FIRST NAME CAPS no M.I. | full MIDDLE NAME CAPS (`\"\"` if N/A) | LAST NAME CAPS | CERT. NO. text), width [26,26,26,18]" : "2 cols (`NAME` proper case one M.I. | `CERT. NO.` text), width [36,18]" },
    title: (kind === "membership" ? "Membership ID" : "Certificate") + " `.xlsx` — READY TO DOWNLOAD! (" + plan.rows.length + " rows)",
    message: "This does not open a Google Sheet — it downloads the file **`" + cleanBaseName + "`** directly to your computer from here in Control Center! Formatted to exact spec: sheet **`" + sheetTitle + "`**, and every `CERT. NO.` is **plain text** (`t=\"inlineStr\"`, `@` format so leading zeros are never lost or turned into decimals). " + (savedLink ? ("A private backup copy was also saved in your Google Drive folder `ACTI V2 ID & Cert Lists` — link below.") : "") + (p.fillForIdList ? " And the V2 tab **`FOR ID LIST`** was also filled (12 columns including `SIGNATURE` from STUDENTS col N!)!" : ""),
    links: [{ label: "Open V2 `FOR ID LIST` tab", url: v2TabUrl("FOR ID LIST") }].concat(savedLink ? [{ label: "Open saved backup copy in Google Drive (`ACTI V2 ID & Cert Lists`)", url: savedLink }] : [])
  };
}

// ================= SAFETY / ADVANCED (5 items: Open RUN LOG, Pause Queue, Resume Queue, Guarded Trash Preview, Guarded Trash Apply — o 1 combined pa kay UI) =================

function actionOpenRunLog() {
  var sh = v2Sheet("RUN LOG", true), lastR = sh.getLastRow();
  var vals = lastR >= 1 ? sh.getRange(Math.max(1, lastR - 119), 1, Math.min(120, lastR), 4).getDisplayValues() : [];
  var rowsOut = [];
  for (var i = vals.length - 1; i >= 0; i--) { if (text(vals[i][2]) || text(vals[i][3])) rowsOut.push([vals[i][0], vals[i][1], vals[i][2], vals[i][3]]); }
  return {
    ok: true, title: "Open RUN LOG — latest " + rowsOut.length + " log entries in V2",
    summary: { recentLogEntries: rowsOut.length },
    message: "Here are the latest V2 activity entries (`RUN LOG` tab inside your `ACTI BLOGGER V2` workbook only — no other spreadsheet's tabs are read!). Prefer viewing in full Google Sheets? Link below.",
    columns: ["Timestamp", "User", "Action", "Details"], rows: rowsOut.slice(0, 100),
    links: [{ label: "Open the full V2 `RUN LOG` tab in Google Sheets", url: v2TabUrl("RUN LOG") }]
  };
}

function actionTogglePause(toPaused) {
  setSettingValue("PAUSED", toPaused ? "YES" : "NO");
  logRow("safety", toPaused ? "PAUSE QUEUE" : "RESUME QUEUE", toPaused ? "`PAUSED` = YES — all queues and batch loops stop (QR, Create Pages, Sync Pages, Updates, Emails)." : "`PAUSED` = NO — queues can run again.");
  flushLogs();
  return {
    ok: true, mode: "done", paused: !!toPaused, title: toPaused ? "Queue PAUSED (`PAUSED = YES`)" : "Queue RESUMED (`PAUSED = NO`)",
    summary: { paused: !!toPaused },
    message: toPaused ? "`PAUSED = YES` is now set in V2 `SETTINGS`! Every batch loop in the script (`Create Pages`, `Create QR`, `Sync Pages`, `Apply Blogger Updates`, `Send Emails`, `Apply Dates`, `Phase 5`) checks this at every chunk and stops when it is `YES`!" : "`PAUSED = NO` is back in `SETTINGS` — queues are active again, so you can run your buttons!",
    links: [{ label: "Open V2 `SETTINGS` tab (`PAUSED` on row 21)", url: v2TabUrl("SETTINGS") }]
  };
}

// `Guarded Trash Pages` — user supplies explicit `PAGE ID`s (`pageIdsText`) → verify via `getPage` → LIVE lang (`useTrash=true`) → typed `TRASH <N>`!
function actionGuardedTrash(p) {
  var m = settingsMap(), isPreview = p.dryRun !== false;
  if (isPreview) {
    var rawIds = String(p.pageIdsText || "").split(/[\s,;]+/).map(cleanIdDigits).filter(function (id, idx, arr) { return id && arr.indexOf(id) === idx; });
    if (!rawIds.length) return { ok: false, error: "No `PAGE ID`s entered in the box! Paste numeric Blogger Page IDs (18–19 digit numbers — not a page URL or the Blog ID)." };

    var cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, rows: [] }, idx = Number(cursor.idx || 0), acc = cursor.rows || [], t0 = Date.now();
    for (; idx < rawIds.length; idx++) {
      if (idx > Number(cursor.idx || 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
      var id = rawIds[idx], g = bGetPage(id, m);
      if (!g.ok || !g.data) { acc.push({ pageId: id, allowed: false, status: "NOT FOUND", title: "", inner: "", msg: "Could not retrieve this page ID on your blog via `getPage` (HTTP " + g.status + "). Will not be touched." }); continue; }
      var pg = g.data, st = up(pg.status || "LIVE"), innerN = readCellVal(String(pg.content || ""), "NAME");
      acc.push({
        pageId: id, allowed: st === "LIVE", status: st, title: text(pg.title), inner: innerN, url: text(pg.url),
        msg: st === "LIVE" ? ("OK for Blogger Trash (`useTrash=true`) — recoverable in Blogger Trash") : (st === "DRAFT" ? "SKIPPED — DRAFT pages are never touched here (Guarded Trash moves LIVE pages to `useTrash` only!)" : "SKIPPED — status `" + st + "` (not LIVE)")
      });
    }
    if (idx < rawIds.length) {
      return { ok: true, done: false, nextCursor: { idx: idx, rows: acc }, summary: { checkedSoFar: idx, total: rawIds.length }, message: "Verifying supplied PAGE IDs via `getPage`..." };
    }
    var okList = acc.filter(function (r) { return r.allowed; });
    spSet("BV2_GUARD_TRASH", { ids: okList.map(function (r) { return r.pageId; }), ts: nowFull() });
    return {
      ok: true, mode: "preview", done: true, title: "Guarded Trash — Preview (LIVE pages only, via Blogger Trash)",
      summary: { lockedLiveTargets: okList.length, skippedDraftsOrNotFound: acc.length - okList.length },
      message: "**`useTrash=true` on LIVE pages only** (`GET` + `useTrash=true` on Blogger — recoverable in Blogger Trash for ~30 days!). NEVER uses permanent delete on LIVE pages, NEVER touches `DRAFT` pages or pages not on your list.\n\nType **`TRASH " + okList.length + "`** in the confirmation box in Control Center when you Apply.",
      columns: ["PAGE ID", "Blogger status", "Page title", "Inner `NAME:` on page", "Plan", "Live URL"], rows: acc.slice(0, 80).map(function (r) { return [r.pageId, r.status, r.title, r.inner, r.msg, r.url || ""]; }),
      lockCountForUi: okList.length, typedPhraseForUi: "TRASH " + okList.length
    };
  }

  var lockG = spGet("BV2_GUARD_TRASH");
  if (!lockG || !lockG.ids) return { ok: false, needsPreview: true, error: "Run Preview Guarded Trash first (so your PAGE IDs are verified and locked before applying!)." };
  var n = lockG.ids.length, wantT = "TRASH " + n;
  if (!p.cursor && text(p.typedConfirm || "") !== wantT) return { ok: false, needConfirmText: true, error: "Type exactly `" + wantT + "` to move the " + n + " locked LIVE PAGE IDs to Blogger Trash." };
  var t0 = Date.now(), cur = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, done: 0, skip: 0, errs: [] }, ix = Number(cur.idx || 0), arrG = lockG.ids;
  for (; ix < arrG.length; ix++) {
    if (ix > Number(cur.idx || 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
    var gp = bGetPage(arrG[ix], m);
    if (!gp.ok || !gp.data || up(gp.data.status || "LIVE") !== "LIVE") { cur.skip++; continue; } // LIVE ONLY — double-verified before DELETE!
    var dr = bTrashLive(arrG[ix], m);
    if (dr.ok || dr.status === 404) cur.done++;
    else { cur.skip++; cur.errs.push(arrG[ix] + " HTTP " + dr.status + ": " + dr.message); }
  }
  if (ix < arrG.length) return { ok: true, done: false, nextCursor: { idx: ix, done: cur.done, skip: cur.skip, errs: cur.errs }, summary: { movedSoFar: cur.done, remaining: arrG.length - ix }, message: "Guarded Trash running (`useTrash=true` on verified LIVE pages only)..." };
  spDel("BV2_GUARD_TRASH");
  logRow(p.by || "guard", "GUARDED TRASH PAGES", "Moved " + cur.done + " LIVE page(s) to Blogger Trash (`useTrash=true`). Zero hard-deletes, zero drafts touched.");
  flushLogs();
  return { ok: true, done: true, mode: "done", title: "Guarded Trash — DONE (in Blogger Trash)", summary: { movedToBloggerTrash: cur.done, skippedBecauseNotLive: cur.skip }, message: "Moved **" + cur.done + "** LIVE page(s) to Blogger Trash (`useTrash=true`) from the exact PAGE IDs you supplied and previewed. You can restore them in Blogger Dashboard → Pages → Trash! No DRAFT pages were touched.", links: [{ label: "Open V2 RUN LOG", url: v2TabUrl("RUN LOG") }] };
}

// Para sa "View V2 Tabs" section sa ilalim ng UI (`Blogger Auto V2` data inspector — 100% READ-ONLY sa V2 workbook lang!):
function actionReadTabView(p) {
  var name = text(p.tab || "STUDENTS"), sp = specForTab(name);
  if (!sp || name === "START HERE") {
    // Support any of the 23 known spec tabs only (safe whitelist — hindi arbitrary sheet sa ibang ID!):
    return { ok: false, error: "The tab `" + name + "` is not among the allowed V2 tabs of this script." };
  }
  var tCols = (name === "STUDENTS") ? ST_TEXT_COLS : [];
  var g = readV2Table(name, sp.headers.length, tCols), allRows = [];
  for (var i = 0; i < g.rows.length; i++) if (g.rows[i].some(function (x) { return text(x) !== ""; })) allRows.push(g.rows[i].slice(0, sp.headers.length));

  var qS = up(p.search || ""), filtered = qS ? allRows.filter(function (r) { return up(r.join(" ")).indexOf(qS) >= 0; }) : allRows;
  var pageIdx = Math.max(0, Number(p.page || 0) || 0), pageSz = 30, sliceRows = filtered.slice(pageIdx * pageSz, (pageIdx + 1) * pageSz);
  return {
    ok: true, tab: name, columns: sp.headers, rows: sliceRows, totalMatching: filtered.length, totalRows: allRows.length, page: pageIdx, pageSize: pageSz,
    hasPrev: pageIdx > 0, hasNext: (pageIdx + 1) * pageSz < filtered.length, v2TabUrl: v2TabUrl(name)
  };
}

// List ng mga `GROUPS` o unique batches na nasa `PROGRAM` mirror (o `STUDENTS`) para sa dropdown sa UI:
function actionOptions() {
  var m = settingsMap(), pr = getProgramMirrorRows(m), groupsSeen = {}, groupsList = [];
  pr.rows.forEach(function (r) { var g = text(r.group); if (g && !groupsSeen[g]) { groupsSeen[g] = true; groupsList.push(g); } });
  groupsList.sort();

  var st = readStudents().list, sScopes = {}, stB = {};
  st.forEach(function (s) {
    var pc = programCodeOf(s.program) || up(s.program);
    if (pc) sScopes[pc] = (sScopes[pc] || 0) + 1;
    if (s.batch) {
      if (!stB[s.batch]) stB[s.batch] = { total: 0, withPage: 0, qrSaved: 0, pass: 0, fail: 0, withCert: 0 };
      var e = stB[s.batch]; e.total++; if (s.pageId) e.withPage++; if (s.qrFileId && s.qrStatus === "SAVED") e.qrSaved++; if (up(s.result) === "PASSED") e.pass++; if (up(s.result) === "FAILED") e.fail++; if (s.certNo) e.withCert++;
    }
  });

  // Email programs summary para alam agad kung aling programs ang `READY` at aling BLOKADO (hal. `CFAS` o `QB&XA`):
  var epInfo = [];
  try {
    var tbl = readEmailTables();
    Object.keys(PROGRAM_NAMES).forEach(function (code) {
      var prObj = tbl.programs[code] || {};
      var missing = ["programName", "examName", "designation", "formsLink", "membershipEmail", "applicationSubject"].filter(function (k) { return !text(prObj[k]); });
      epInfo.push({ code: code, name: text(prObj.programName) || PROGRAM_NAMES[code], readyForEmails: !!prObj.program && missing.length === 0, missingCount: prObj.program ? missing.length : 6, hasFbLink: !!prObj.fbGroupLink });
    });
  } catch (e) {}

  return {
    ok: true, blogId: sVal(m, "BLOG_ID", CFG.BLOG_ID_DEFAULT), blogUrl: sVal(m, "BLOG_URL", CFG.BLOG_URL_DEFAULT),
    v2SpreadsheetId: CFG.V2_SS_ID, v2Url: "https://docs.google.com/spreadsheets/d/" + CFG.V2_SS_ID + "/edit",
    qrFolderId: sVal(m, "QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT), qrFolderUrl: "https://drive.google.com/drive/folders/" + sVal(m, "QR_FOLDER_ID", CFG.QR_FOLDER_DEFAULT),
    intakeSourceId: sVal(m, "INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT), intakeMasterId: sVal(m, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT), updatesSourceId: sVal(m, "UPDATES_SOURCE_ID", CFG.UPDATES_SOURCE_DEFAULT),
    activeProgram: sVal(m, "ACTIVE_PROGRAM", "CSA"), activeBatch: sVal(m, "ACTIVE_BATCH", "CSA BATCH 18"), paused: isPaused(),
    logoUrl: sVal(m, "LOGO_URL", ""), passwordMode: up(sVal(m, "PASSWORD_MODE", "PRESERVE")) || "PRESERVE",
    programs: Object.keys(PROGRAM_NAMES).map(function (code) { return { code: code, name: PROGRAM_NAMES[code] }; }),
    groups: groupsList, groupsFromMirror: groupsList.length, groupsSourceNote: groupsList.length ? "from the V2 `PROGRAM` mirror (`GROUPS` col D — mirrored from `INTAKE_MASTER_ID` " + sVal(m, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT).slice(0, 6) + "…)" : "No rows yet in the V2 `PROGRAM` mirror — click `Sync SOURCE & PROGRAM (GROUPS) to V2 Mirrors` on the Setup tab first to load `GROUPS` (from `18Rk` PROGRAM — `1Yzru0` has no `PROGRAM` tab)!",
    scopesOnStudents: stB, emailProgramsSummary: epInfo
  };
}
