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
    if (certIsMissing) missing.push({ row: st.row, name: entry.name, reason: certN ? "CERT. NO. = FOR UPDATE" : "no CERT. NO. yet (blangko sa STUDENTS col AA)" });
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
    return [r.name, r.certNumber || "(WALA!)", (r.membershipFirst + " | " + r.membershipMiddle + " | " + r.membershipLast).replace(/\|\s*\|\s*/g, "|").replace(/\s+\|$/, ""), r.program + " · " + r.batch, r.differs.length ? r.differs.join("; ") : "—"];
  });
  return {
    ok: true, mode: "preview", title: "Check Certificate & ID List — Passers lang!",
    summary: { passersInScope: plan.rows.length, withCertNumber: plan.rows.filter(function (r) { return r.certNumber && !/FOR\s*UPDATE/i.test(r.certNumber); }).length, missingOrForUpdateCert: plan.missing.length, withNameDiffNotes: plan.discrepancies.length },
    message: "Para sa mga **passers lang** (`RESULT = PASSED` o `GRADE ≥ " + (sNum(m, "PASSING_GRADE", 75)) + "%` na hindi naka-`FAILED`!). `CERT. NO.` mula sa col AA ng V2 `STUDENTS` (text `@`).\n\n" +
      (plan.missing.length ? ("⚠️ **MAY " + plan.missing.length + " PASSER(S) NA WALANG `CERT NO.` O `FOR UPDATE` ANG LAMAN** — **HINDI nila palalabas sa `.xlsx` download ng script kapag kasama sa export** (ayaw kong may blangko o `FOR UPDATE` na laman sa certificate/ID ng iba!). Punan ang kanilang `CERT NO.` sa V2 `STUDENTS` (col AA) — o alisin muna sa checkbox sa Control Center ang mga estudyanteng hindi pa isasama.\n") : "✅ Lahat ng kasama sa export ay may kumpletong `CERT. NO.`!\n") +
      (plan.discrepancies.length ? ("\n⚠️ May **" + plan.discrepancies.length + "** estudyante na may nakasulat sa `NAME DIFFERENCE` (col AC ng STUDENTS, mula sa pagkakaiba ng reg name vs result file name). Ang pangalan sa Certificate ay **registration name pa rin** (proper case, one M.I.) — kailangang i-tick mo ang `Confirm` checkbox sa export button para sa mga ito para hindi mapagkakamalang iba!") : "\nWalang pending `NAME DIFFERENCE` discrepancy sa scope na ito!"),
    columns: ["Name sa Certificate (proper case, one M.I.)", "CERT. NO. (text)", "Membership ID 4 cols (FIRST | MIDDLE buo | LAST)", "Program · Batch", "NAME DIFFERENCE (col AC) — kung mayroon"], rows: rowsP,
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
  if (!plan.rows.length) return { ok: false, error: "Walang passer na makikita sa piniling Program/Batch! (Kailangan `RESULT` = `PASSED` o grade ≥ 75 sa `STUDENTS` at hindi mo naka-exclude.) Pindutin muna ang `Check Certificate & ID List`." };

  // REFUSAL GUARD: bawal i-export kapag may kahit isa pa lang passer na kasama na walang CERT. NO. o `FOR UPDATE`!
  if (plan.missing.length) {
    return {
      ok: false, missingCertNumbers: true,
      error: "REFUSED TO EXPORT: May **" + plan.missing.length + "** passer(s) sa piniling listahan na walang `CERT. NO.` o `FOR UPDATE` ang laman sa `STUDENTS` col `CERT NO.` (AA): **" + plan.missing.map(function (x) { return x.name + " (" + x.reason + ")"; }).join(", ") + "**. Ayaw kong maging blangko o `FOR UPDATE` ang lalagay sa napi-print na sertipiko o ID! Puwede mong punan iyon sa V2 `STUDENTS` col AA (`CERT NO.`) — o **i-untick lang sila** sa export checkboxes sa ibaba ng `Check Certificate & ID List` para export-in mo muna lang ang mga may numbers na.",
      links: [{ label: "Punan ang `CERT NO.` sa V2 `STUDENTS` col AA", url: v2TabUrl("STUDENTS") }]
    };
  }
  if (plan.discrepancies.length && p.confirmNameDiff !== true) {
    return {
      ok: false, confirmDiffRequired: true,
      error: "Para sa seguridad ng pangalan sa certificate/ID: may **" + plan.discrepancies.length + "** estudyanteng may pagkakaiba ang pangalan sa registration vs result file (nakalista sa `Check Certificate & ID List`). I-tick ang checkbox na **`Confirm name differences (use registration name on certificate)`** bago i-download. Ang registration name pa rin ang lalagay — hindi binabago!"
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

  logRow(p.by || "cert", "EXPORT " + (kind === "membership" ? "MEMBERSHIP ID" : "CERTIFICATE") + " LIST", baseName + ".xlsx — " + plan.rows.length + " passers, `.xlsx` sheet `" + sheetTitle + "` at columns na naka-`inlineStr` text (`CERT. NO.` safe!).");
  flushLogs();

  return {
    ok: true, isDownload: true,
    fileName: cleanBaseName, mimeType: CFG.XLSX_MIME, base64: Utilities.base64Encode(xlsxBlob.getBytes()),
    sheetName: sheetTitle, columnsInfo: header.join(", "), widthsInfo: widths.join(", "),
    summary: { rowsExported: plan.rows.length, formatDetails: kind === "membership" ? "4 cols (FIRST NAME CAPS walang M.I. | buong MIDDLE NAME CAPS (`\"\"` kung N/A) | LAST NAME CAPS | CERT. NO. text), width [26,26,26,18]" : "2 cols (`NAME` proper case one M.I. | `CERT. NO.` text), width [36,18]" },
    title: (kind === "membership" ? "Membership ID" : "Certificate") + " `.xlsx` — READY TO DOWNLOAD! (" + plan.rows.length + " rows)",
    message: "Hindi magbubukas ng Google Sheet — direct download ang file na **`" + cleanBaseName + "`** sa iyong computer mula dito sa Control Center! Naka-format ito eksaktong gaya ng ginagamit ng CC: sheet **`" + sheetTitle + "`**, lahat ng `CERT. NO.` ay **text** (`t=\"inlineStr\"`, style `@` plain text para hindi mawala leading zero o maging float). " + (savedLink ? ("May backup copy din nito sa iyong Google Drive (folder `ACTI V2 ID & Cert Lists`) — link sa baba.") : "") + (p.fillForIdList ? " At na-fill din ang V2 tab na **`FOR ID LIST`** (12 columns kabilang ang `SIGNATURE` mula sa STUDENTS col N!)!" : ""),
    links: [{ label: "Open V2 `FOR ID LIST` tab", url: v2TabUrl("FOR ID LIST") }].concat(savedLink ? [{ label: "Open saved copy sa Google Drive (`ACTI V2 ID & Cert Lists`)", url: savedLink }] : [])
  };
}

// ================= SAFETY / ADVANCED (5 items: Open RUN LOG, Pause Queue, Resume Queue, Guarded Trash Preview, Guarded Trash Apply — o 1 combined pa kay UI) =================

function actionOpenRunLog() {
  var sh = v2Sheet("RUN LOG", true), lastR = sh.getLastRow();
  var vals = lastR >= 1 ? sh.getRange(Math.max(1, lastR - 119), 1, Math.min(120, lastR), 4).getDisplayValues() : [];
  var rowsOut = [];
  for (var i = vals.length - 1; i >= 0; i--) { if (text(vals[i][2]) || text(vals[i][3])) rowsOut.push([vals[i][0], vals[i][1], vals[i][2], vals[i][3]]); }
  return {
    ok: true, title: "Open RUN LOG — pinakabagong " + rowsOut.length + " log entries sa V2",
    summary: { recentLogEntries: rowsOut.length },
    message: "Ito ang pinakabagong mga ginawa ng V2 (`RUN LOG` tab sa loob ng `ACTI BLOGGER V2` workbook mo lang — hindi sinasama ang tab ng ibang sheet!). Gusto mo ring buksan sa full Google Sheet? May link sa ibaba.",
    columns: ["Timestamp", "User", "Action", "Details"], rows: rowsOut.slice(0, 100),
    links: [{ label: "Buksan ang buong V2 `RUN LOG` tab sa Google Sheet", url: v2TabUrl("RUN LOG") }]
  };
}

function actionTogglePause(toPaused) {
  setSettingValue("PAUSED", toPaused ? "YES" : "NO");
  logRow("safety", toPaused ? "PAUSE QUEUE" : "RESUME QUEUE", toPaused ? "`PAUSED` = YES — tumitigil agad ang mga queue & batch loops (QR, Create Pages, Sync Pages, Updates, Emails)." : "`PAUSED` = NO — maaari nang ipagpatuloy ang mga queues.");
  flushLogs();
  return {
    ok: true, mode: "done", paused: !!toPaused, title: toPaused ? "Queue PAUSED (`PAUSED = YES`)" : "Queue RESUMED (`PAUSED = NO`)",
    summary: { paused: !!toPaused },
    message: toPaused ? "Naka-set ang `PAUSED = YES` sa V2 `SETTINGS`! Lahat ng batches ng script (`Create Pages`, `Create QR`, `Sync Pages`, `Apply Blogger Updates`, `Send Emails`, `Apply Dates`, `Phase 5`) ay sinusuri iyon sa bawat batch at hihinto kung `YES`!" : "`PAUSED = NO` na ulit sa `SETTINGS` — puwede mo nang pindutin ulit ang gusto mong mga buttons!",
    links: [{ label: "Open V2 `SETTINGS` tab (`PAUSED` sa row 21)", url: v2TabUrl("SETTINGS") }]
  };
}

// `Guarded Trash Pages` — user supplies explicit `PAGE ID`s (`pageIdsText`) → verify via `getPage` → LIVE lang (`useTrash=true`) → typed `TRASH <N>`!
function actionGuardedTrash(p) {
  var m = settingsMap(), isPreview = p.dryRun !== false;
  if (isPreview) {
    var rawIds = String(p.pageIdsText || "").split(/[\s,;]+/).map(cleanIdDigits).filter(function (id, idx, arr) { return id && arr.indexOf(id) === idx; });
    if (!rawIds.length) return { ok: false, error: "Walang ilang `PAGE ID` na nailagay sa box! Mag-paste ng Blogger Page IDs (mga numerong 18–19 digits — hindi URL o Blog ID)." };

    var cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, rows: [] }, idx = Number(cursor.idx || 0), acc = cursor.rows || [], t0 = Date.now();
    for (; idx < rawIds.length; idx++) {
      if (idx > Number(cursor.idx || 0) && Date.now() - t0 > CFG.WORK_BUDGET_MS - 3000) break;
      var id = rawIds[idx], g = bGetPage(id, m);
      if (!g.ok || !g.data) { acc.push({ pageId: id, allowed: false, status: "NOT FOUND", title: "", inner: "", msg: "Hindi makuha sa blog na ito via `getPage` (HTTP " + g.status + "). Hindi gagalawin." }); continue; }
      var pg = g.data, st = up(pg.status || "LIVE"), innerN = readCellVal(String(pg.content || ""), "NAME");
      acc.push({
        pageId: id, allowed: st === "LIVE", status: st, title: text(pg.title), inner: innerN, url: text(pg.url),
        msg: st === "LIVE" ? ("OK para i-Blogger Trash (`useTrash=true`) — recuperable sa Blogger Trash") : (st === "DRAFT" ? "SKIPPED — DRAFT pages ay hindi ginagalaw dito (dapat Live sa Guarded Trash para `useTrash` ok!)" : "SKIPPED — status `" + st + "` (hindi Live)")
      });
    }
    if (idx < rawIds.length) {
      return { ok: true, done: false, nextCursor: { idx: idx, rows: acc }, summary: { checkedSoFar: idx, total: rawIds.length }, message: "Verifying supplied PAGE IDs via `getPage`..." };
    }
    var okList = acc.filter(function (r) { return r.allowed; });
    spSet("BV2_GUARD_TRASH", { ids: okList.map(function (r) { return r.pageId; }), ts: nowFull() });
    return {
      ok: true, mode: "preview", done: true, title: "Guarded Trash — Preview (LIVE pages lang, via Blogger Trash)",
      summary: { lockedLiveTargets: okList.length, skippedDraftsOrNotFound: acc.length - okList.length },
      message: "**`useTrash=true` sa LIVE pages lamang** (`GET` + `useTrash=true` sa Blogger — recoverable sa Blogger Trash sa loob ng ~30 araw!). HINDI gumagamit ng permanent delete sa LIVE, HINDI hinahawakan ang DRAFTs o mga in-upload mo lang sa URL na wala naman sa listahan mo.\n\nType **`TRASH " + okList.length + "`** sa confirmation box ng Control Center pag i-apply mo.",
      columns: ["PAGE ID", "Blogger status", "Page title", "Inner `NAME:` sa page", "Plan", "Live URL"], rows: acc.slice(0, 80).map(function (r) { return [r.pageId, r.status, r.title, r.inner, r.msg, r.url || ""]; }),
      lockCountForUi: okList.length, typedPhraseForUi: "TRASH " + okList.length
    };
  }

  var lockG = spGet("BV2_GUARD_TRASH");
  if (!lockG || !lockG.ids) return { ok: false, needsPreview: true, error: "Magpa-Preview muna sa `Guarded Trash` (para ma-check ang mga PAGE IDs mo muna!)." };
  var n = lockG.ids.length, wantT = "TRASH " + n;
  if (!p.cursor && text(p.typedConfirm || "") !== wantT) return { ok: false, needConfirmText: true, error: "Type eksaktong `" + wantT + "` para ilipat sa Blogger Trash ang " + n + " na naka-lock na LIVE PAGE IDs." };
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
  return { ok: true, done: true, mode: "done", title: "Guarded Trash — DONE (nasa Blogger Trash)", summary: { movedToBloggerTrash: cur.done, skippedBecauseNotLive: cur.skip }, message: "Nilipat sa Blogger Trash (`useTrash=true`) ang **" + cur.done + "** na LIVE page(s) mula sa eksaktong binigay mo at pinreview mo na PAGE IDs. Puwede mong i-restore sa Blogger dashboard → Pages → Trash! Walang draft na nagalaw.", links: [{ label: "Open V2 RUN LOG", url: v2TabUrl("RUN LOG") }] };
}

// Para sa "View V2 Tabs" section sa ilalim ng UI (`Blogger Auto V2` data inspector — 100% READ-ONLY sa V2 workbook lang!):
function actionReadTabView(p) {
  var name = text(p.tab || "STUDENTS"), sp = specForTab(name);
  if (!sp || name === "START HERE") {
    // Support any of the 23 known spec tabs only (safe whitelist — hindi arbitrary sheet sa ibang ID!):
    return { ok: false, error: "Ang tab na `" + name + "` ay hindi kasama sa 23 allowed V2 tabs ng script." };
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
    groups: groupsList, groupsFromMirror: groupsList.length, groupsSourceNote: groupsList.length ? "mula sa V2 `PROGRAM` mirror (`GROUPS` col D — `INTAKE_MASTER_ID` " + sVal(m, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT).slice(0, 6) + "…)" : "Wala pang rows sa V2 `PROGRAM` mirror — i-click ang `Sync SOURCE from ACTI Registration` para mag-mirror ng `GROUPS` (`18Rk` PROGRAM — `1Yzru0` ay walang `PROGRAM` tab)!",
    scopesOnStudents: stB, emailProgramsSummary: epInfo
  };
}
