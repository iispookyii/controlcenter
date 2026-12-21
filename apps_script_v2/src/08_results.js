// ======================================================================
// 08. PHASE 4 — RESULTS IMPORT (`Import Results (Paste Link)` & `Import Results from RESULTS Tab`)
//     - Google Sheet link → `SpreadsheetApp.openById` READ-ONLY (`getDisplayValues()`).
//       Binabasa ang `PASSED` at `FAILED` tabs (at `RESULT`/`RESULTS` kung walang pair) —
//       **HINDI KAILANMAN ang `RANK`/`RANKING` tabs o ang first tab na `QUIZ`!**
//       Hinuhugot ng bawat tab ang columns **SA PAMAMAGITAN NG HEADER NAME**, saka pinagsasama —
//       kaya `GRADE` at `CERT. NO.` at `REMARKS` ay hindi nalilipat ng posisyon!
//     - `.xlsx` sa Drive → `DriveApp.getFileById` (read-only) + `Utilities.unzip` + `XmlService` (localName).
//     - `.csv` sa Drive → UTF-8 string + CSV parser na kayang `,`, `;` at tab delimiters at quoted newlines.
//     - Tinatanggap ang `CERT NO.` at `CERT. NO.`, `GRADE` o `SCORE`, at scales tulad ng `Grade/25.00` (`24/25` = `96%`).
//     - `RESULT` (`PASSED`/`FAILED`) muna; kapag blangko o unreadable (`FOR CONSIDERATION`), `GRADE` vs `PASSING_GRADE` (75).
//     - Default mode = `passers`: ang wala sa file ay **HINDI ginagawang `FAILED`** (`Faye Corpuz` protected!).
//     - Registration name stays truth — hindi pinapalitan ang name ng estudyante; kung magkaiba ang file name,
//       itatala sa `STUDENTS` `NAME DIFFERENCE` (col AC).
// ======================================================================

var R_FIELDS = [
  { key: "sourceEmail", match: ["EMAIL", "EMAILADDRESS", "SOURCEEMAIL", "STUDENTEMAIL"] },
  { key: "firstName", match: ["FIRSTNAME", "FIRST", "GIVENNAME"] },
  { key: "middleName", match: ["MIDDLENAME", "MIDDLE", "MIDDLEINITIAL"] },
  { key: "lastName", match: ["LASTNAME", "LAST", "SURNAME", "FAMILYNAME"] },
  { key: "fullName", match: ["FULLNAME", "NAME", "COMPLETENAME", "STUDENTNAME"] },
  { key: "grade", match: ["GRADE", "FINALGRADE", "SCORE", "PERCENTAGE", "RATING", "OVERALLGRADE", "AVERAGE", "TOTALSCORE", "RAWSCORE"] },
  { key: "result", match: ["RESULT", "STATUS", "PASSED", "PASSFAIL", "OUTCOME", "REMARKS", "REMARK", "VERDICT", "ASSESSMENT"] },
  { key: "examDate", match: ["EXAMDATE", "DATEOFEXAM", "EXAMINATIONDATE", "DATE"] },
  { key: "program", match: ["PROGRAM", "PROGRAMS", "CERTIFICATIONPROGRAM", "CERTIFICATIONPROGRAMS"] },
  { key: "batch", match: ["BATCH", "BATCHNO", "BATCHNUMBER"] },
  { key: "certNumber", match: ["CERTNO", "CERTNUMBER", "MEMBERSHIPNO", "MEMBERSHIPNUMBER", "MEMBERNO"] }, // `hkey` ng `CERT NO.` at `CERT. NO.` = `CERTNO` pareho!
  { key: "posterUrl", match: ["POSTERLINK", "POSTER", "POSTERURL", "PUBMAT", "POSTERPICTURE"] }
];
var R_MAP = (function () { var m = {}; R_FIELDS.forEach(function (f) { f.match.forEach(function (a) { m[hkey(a)] = f.key; }); }); return m; })();
var SUMMARY_RE = /^(OVERALL|TOTAL|AVERAGE|MEAN|SUMMARY|GRANDTOTAL|GRANDAVERAGE|OVERALLAVERAGE|CLASSAVERAGE)/;
var R_PAIR = { PASSED: 1, FAILED: 1, PASSERS: 1, PASSER: 1, PASSEDLIST: 1, FAIL: 1, FAILURES: 1, FAILEDLIST: 1 };
var R_NAMES_ORDER = ["PASSED", "PASSERS", "RESULT", "RESULTS", "FINALRESULT", "EXAMRESULT", "MASTERLIST", "FAILED", "FAILURES"];
var R_NOT = { RANK: 1, RANKING: 1, RANKS: 1, ORDER: 1, ORDERING: 1, CLASSRANK: 1 };

function parseCsvRows(input) {
  var src = String(input || "").replace(/^\uFEFF/, ""), line = src.split(/\r?\n/)[0] || "";
  function cnt(ch) { var n = 0, q = false; for (var i = 0; i < line.length; i++) { if (line[i] === '"') q = !q; else if (!q && line[i] === ch) n++; } return n; }
  var delim = (cnt(";") > cnt(",") && cnt(";") >= cnt("\t")) ? ";" : (cnt("\t") > cnt(",") ? "\t" : ",");
  var rows = [], row = [], cell = "", q = false;
  for (var i = 0; i < src.length; i++) {
    var ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') { q = true; continue; }
    if (ch === delim) { row.push(cell); cell = ""; continue; }
    if (ch === "\r" || ch === "\n") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; continue; }
    cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function resultsHeaderIndex(rows) {
  for (var i = 0; i < Math.min(12, (rows || []).length); i++) {
    var r = rows[i] || [], hits = 0, hasEm = false;
    for (var c = 0; c < r.length; c++) {
      var bare = text(r[c]).replace(/\s*[\/]\s*\d+(?:\.\d+)?\s*$/, "");
      var key = R_MAP[hkey(bare)] || R_MAP[hkey(r[c])];
      if (key) hits++;
      if (key === "sourceEmail") hasEm = true;
    }
    if (hasEm || hits >= 2) return i;
  }
  return -1;
}

// Binabasa ang ISANG tab sa pamamagitan ng kanyang sariling headers, tapos pinaghahalo ang mga results objects:
// (Hindi gaya ng positional copy na naglalagay ng `FAILED` sa halip na grade — laging field-by-header name!)
function parseOneResultTab(rows, tabName) {
  var table = (rows || []).slice(0, 8000), hAt = resultsHeaderIndex(table);
  if (hAt < 0) return [];
  var headers = table[hAt].map(text), idxMap = {}, scale = 0;
  headers.forEach(function (h, ci) {
    var bare = String(h).replace(/\s*[\/]\s*\d+(?:\.\d+)?\s*$/, ""), key = R_MAP[hkey(bare)] || R_MAP[hkey(h)];
    if (key) {
      if (!idxMap[key]) idxMap[key] = [];
      idxMap[key].push(ci);
      if (key === "grade" && !scale) { var sm = /[\/]\s*(\d+(?:\.\d+)?)\s*$/.exec(String(h)); if (sm && Number(sm[1]) > 0) scale = Number(sm[1]); }
    }
  });
  function pick(row, key) {
    var ids = idxMap[key] || [];
    for (var j = 0; j < ids.length; j++) { var v = row[ids[j]]; if (v !== undefined && v !== null && String(v).trim() !== "") return v; }
    return "";
  }
  var out = [];
  for (var r = hAt + 1; r < table.length; r++) {
    var row = table[r] || [];
    var st = {
      line: r + 1, sourceTab: tabName || "",
      sourceEmail: normEmail(pick(row, "sourceEmail")), firstName: text(pick(row, "firstName")),
      middleName: text(pick(row, "middleName")), lastName: text(pick(row, "lastName")),
      fullName: text(pick(row, "fullName")), grade: text(pick(row, "grade")), result: text(pick(row, "result")),
      examDate: text(pick(row, "examDate")), program: text(pick(row, "program")), batch: text(pick(row, "batch")),
      certNumber: text(pick(row, "certNumber")), posterUrl: text(pick(row, "posterUrl")), gradeScale: scale || 0
    };
    if (!st.fullName) st.fullName = [st.firstName, noMiddle(st.middleName) ? "" : st.middleName, st.lastName].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    if ((!st.sourceEmail && !lettersKey(st.fullName)) || SUMMARY_RE.test(lettersKey(st.fullName))) continue;
    out.push(st);
  }
  return out;
}

function parseTabsForResults(tabs) {
  // `tabs` = [{sheetName, rows (kasama header rows)}] — pinipili ang `PASSED`+`FAILED` pair kung meron!
  var pair = (tabs || []).filter(function (t) { return R_PAIR[lettersKey(t.sheetName)]; });
  pair.sort(function (a, b) { return (lettersKey(a.sheetName) === "PASSED" ? 0 : 1) - (lettersKey(b.sheetName) === "PASSED" ? 0 : 1); });
  var picked = [];
  if (pair.length) picked = pair;
  else {
    var nonRank = (tabs || []).filter(function (t) { return !R_NOT[lettersKey(t.sheetName)] && !/^\s*(QUIZ|RANK|RANKING)/i.test(text(t.sheetName)); }), chosen = null;
    for (var i = 0; i < R_NAMES_ORDER.length && !chosen; i++) {
      for (var j = 0; j < nonRank.length; j++) if (lettersKey(nonRank[j].sheetName) === R_NAMES_ORDER[i]) { chosen = nonRank[j]; break; }
    }
    if (!chosen) for (var k = 0; k < nonRank.length; k++) if (resultsHeaderIndex(nonRank[k].rows) >= 0) { chosen = nonRank[k]; break; }
    if (!chosen) chosen = nonRank[0] || tabs[0];
    if (chosen) picked = [chosen];
  }
  var outRows = [], perTab = {};
  picked.forEach(function (t) { var r = parseOneResultTab(t.rows, t.sheetName); perTab[t.sheetName] = r.length; outRows = outRows.concat(r); });
  return { rows: outRows, pickedNames: picked.map(function (t) { return t.sheetName; }), allNames: (tabs || []).map(function (t) { return t.sheetName; }), perTabCounts: perTab };
}

// `.xlsx` reading via `Utilities.unzip` + `XmlService` localName helpers (column letters sa `r` attribute kaya hindi nagkakamali ng column!):
function xlLocal(el) { return el && typeof el.getName === "function" ? String(el.getName()).replace(/^.*:/, "") : ""; }
function xlCollect(el, want, out) {
  out = out || [];
  if (!el || typeof el.getChildren !== "function") return out;
  if (xlLocal(el) === want) out.push(el);
  var ch = el.getChildren();
  for (var i = 0; i < ch.length; i++) xlCollect(ch[i], want, out);
  return out;
}
function xlAttr(el, name) {
  var a = el.getAttributes();
  for (var i = 0; i < a.length; i++) if (String(a[i].getName()).replace(/^.*:/, "") === name) return String(a[i].getValue());
  return "";
}
function xlChildText(el, childName) {
  var ch = el.getChildren();
  for (var i = 0; i < ch.length; i++) if (xlLocal(ch[i]) === childName) return ch[i].getText();
  return "";
}
function xlAllT(el) {
  var ts = xlCollect(el, "t", []), p = [];
  for (var i = 0; i < ts.length; i++) p.push(ts[i].getText());
  return p.join("");
}

function readXlsxTabsGs(zipBlob) {
  var parts = Utilities.unzip(zipBlob), txt = {};
  for (var i = 0; i < parts.length; i++) txt[String(parts[i].getName() || "").replace(/^\/+/, "")] = parts[i].getDataAsString("UTF-8");
  function getPart(want) {
    if (txt[want] !== undefined) return txt[want];
    var ks = Object.keys(txt);
    for (var k = 0; k < ks.length; k++) if (ks[k] === want || ks[k].slice(-(want.length + 1)) === "/" + want) return txt[ks[k]];
    return "";
  }
  var shared = [], ssXml = getPart("xl/sharedStrings.xml");
  if (ssXml) { var ssRoot = XmlService.parse(ssXml).getRootElement(); xlCollect(ssRoot, "si", []).forEach(function (si) { shared.push(xlAllT(si)); }); }

  var wbRoot = XmlService.parse(getPart("xl/workbook.xml")).getRootElement(), sheets = xlCollect(wbRoot, "sheet", []);
  var relMap = {}, relXml = getPart("xl/_rels/workbook.xml.rels");
  if (relXml) xlCollect(XmlService.parse(relXml).getRootElement(), "Relationship", []).forEach(function (r) {
    var id = xlAttr(r, "Id"), t = xlAttr(r, "Target").replace(/^\/+/, "");
    if (t.indexOf("xl/") !== 0) t = "xl/" + t;
    if (id) relMap[id] = t;
  });

  var tabs = [];
  for (var s = 0; s < sheets.length; s++) {
    var nm = xlAttr(sheets[s], "name") || ("Sheet" + (s + 1)), rId = xlAttr(sheets[s], "id");
    var path = (rId && relMap[rId]) ? relMap[rId] : ("xl/worksheets/sheet" + (s + 1) + ".xml"), wsXml = getPart(path);
    if (!wsXml) { tabs.push({ sheetName: nm, rows: [] }); continue; }
    var wsRoot = XmlService.parse(wsXml).getRootElement(), rowsE = xlCollect(wsRoot, "row", []), table = [];
    for (var ri = 0; ri < rowsE.length; ri++) {
      var rEl = rowsE[ri], kids = rEl.getChildren(), vals = [], maxI = -1;
      for (var ci = 0; ci < kids.length; ci++) {
        if (xlLocal(kids[ci]) !== "c") continue;
        var cEl = kids[ci], ref = xlAttr(cEl, "r"), colI = ref ? colIndexFromRef(ref) : (maxI + 1), tA = xlAttr(cEl, "t"), v = "";
        if (tA === "s") { var sv = Number(xlChildText(cEl, "v")); v = isFinite(sv) && shared[sv] !== undefined ? String(shared[sv]) : ""; }
        else if (tA === "inlineStr") v = xlAllT(cEl);
        else if (tA === "b") v = xlChildText(cEl, "v") === "1" ? "TRUE" : "FALSE";
        else v = xlChildText(cEl, "v"); // number/plain string — e.g. `"92.6"` or `"26SA..."` (stays string!)
        while (vals.length <= colI) vals.push("");
        vals[colI] = String(v); if (colI > maxI) maxI = colI;
      }
      var rNum = Number(xlAttr(rEl, "r") || (ri + 1));
      while (table.length < rNum) table.push([]);
      table[rNum - 1] = vals;
    }
    var mw = 0; table.forEach(function (rr) { if (rr.length > mw) mw = rr.length; });
    tabs.push({ sheetName: nm, rows: table.map(function (rr) { var c = rr.slice(); while (c.length < mw) c.push(""); return c; }) });
  }
  return tabs;
}

// Unified link reader (`Paste Link`): tinatanggap ang Google Sheet URL, Drive `/file/d/<id>`, `drive.google.com/open?id=<id>`, o bare ID.
function readResultsLinkRows(linkStr) {
  var raw = text(linkStr);
  if (!raw) throw new Error("No link entered yet. Paste a Google Sheets link or a Google Drive `.xlsx` / `.csv` link.");
  var sm = /docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{10,})/i.exec(raw), fm = /\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(raw) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(raw);
  var id = sm ? sm[1] : (fm ? fm[1] : (/^[A-Za-z0-9_-]{20,}$/.test(raw) ? raw : ""));
  if (!id) throw new Error("Could not recognize your entry as a Google Sheet or Google Drive link: " + raw);

  function readNative(ssId) {
    var ss = SpreadsheetApp.openById(ssId); // STRICTLY READ-ONLY `openById` — hindi kailanman isusulatan!
    var tabs = [];
    ss.getSheets().forEach(function (sh) {
      try {
        var lr = sh.getLastRow(), lc = sh.getLastColumn();
        if (lr < 1 || lc < 1) return;
        tabs.push({ sheetName: sh.getName(), rows: sh.getRange(1, 1, Math.min(lr, 6000), Math.min(Math.max(lc, 12), 80)).getDisplayValues() }); // getDisplayValues ignores basic filter hidden rows!
      } catch (e) {}
    });
    var p = parseTabsForResults(tabs);
    return { kind: "gsheet", label: ss.getName() + " (`" + p.pickedNames.join("` + `") + "` tabs, by header name!)", allNames: p.allNames, perTab: p.perTabCounts, rows: p.rows, linkUrl: "https://docs.google.com/spreadsheets/d/" + ssId + "/edit" };
  }

  if (sm) {
    try { return readNative(id); } catch (eS) {
      // Baka `.xlsx` office file ang naka-link — try natin sa Drive file read sa baba!
    }
  } else {
    try {
      var mime = DriveApp.getFileById(id).getMimeType();
      if (mime === "application/vnd.google-apps.spreadsheet") return readNative(id);
      if (mime && mime.indexOf("application/vnd.google-apps.") === 0) throw new Error("Your link points to a Google Doc or non-sheet Google file (" + mime + ") — please use a Google Sheets link or an `.xlsx` / `.csv` file.");
    } catch (eM) { if (eM.message && eM.message.indexOf("non-sheet Google file") >= 0) throw eM; }
  }

  var f = DriveApp.getFileById(id), fname = f.getName(), fb = f.getBlob(), bts = fb.getBytes();
  var isZip = bts.length > 4 && (bts[0] & 255) === 0x50 && (bts[1] & 255) === 0x4B; // `PK` ZIP signature = `.xlsx`!
  if (isZip || /\.xlsx$/i.test(fname)) {
    if (!isZip) throw new Error('The file `' + fname + '` is not a valid `.xlsx` zip archive (it may be an older `.xls` file — save it as `.xlsx` or `.csv` first).');
    var tx = parseTabsForResults(readXlsxTabsGs(fb));
    return { kind: "xlsx", label: fname + " (`.xlsx` — `" + tx.pickedNames.join("` + `") + "`)", allNames: tx.allNames, perTab: tx.perTabCounts, rows: tx.rows, linkUrl: "https://drive.google.com/file/d/" + id + "/view" };
  }
  if (/\.xls$/i.test(fname)) throw new Error("Older `.xls` file — please save as `.xlsx` or `.csv` first.");
  var tc = parseTabsForResults([{ sheetName: fname, rows: parseCsvRows(fb.getDataAsString("UTF-8")) }]);
  return { kind: "csv", label: fname + " (`.csv`)", allNames: [fname], perTab: tc.perTabCounts, rows: tc.rows, linkUrl: "https://drive.google.com/file/d/" + id + "/view" };
}

function normalizeResultVal(v) {
  var s = hkey(v);
  if (!s) return "";
  if (/^(PASSED|PASS|PASSER|PASADO|QUALIFIED|OK)$/.test(s)) return "PASSED";
  if (/^(FAILED|FAIL|FAILURE|NOTPASSED|NONPASSER|DIDNOTPASS|NOTQUALIFIED|RETAKE|RETAKER)$/.test(s)) return "FAILED";
  return "";
}
function resultFromGradeVal(value, passing, scale) {
  var raw = text(value).replace(/[%,\s]/g, "");
  if (!raw) return "";
  var n = Number(raw);
  if (!isFinite(n)) return "";
  var limit = Number(passing) > 0 ? Number(passing) : 75, outOf = Number(scale) > 0 ? Number(scale) : 100;
  var pct = (n > 0 && n <= 1 && outOf === 100) ? n * 100 : (n / outOf) * 100;
  return pct >= limit ? "PASSED" : "FAILED";
}
function resultKeysFor(r) {
  var c = cleanNameFields(r.firstName || r.fullName, r.middleName, r.lastName);
  var ks = [lettersKey(r.fullName), lettersKey(c.fullName), lettersKey(c.firstName + c.lastName), lettersKey(c.lastName + c.firstName)], seen = {};
  return ks.filter(function (k) { if (!k || seen[k]) return false; seen[k] = true; return true; });
}

// Shared plan on V2 `STUDENTS` (`passers` default — people absent from file are NOT marked FAILED!):
function computeResPlan(uploadRows, optsIn) {
  var m = settingsMap(), o = optsIn || {};
  var wantP = text(o.program) && up(o.program) !== "ALL" ? (programCodeOf(o.program) || up(o.program)) : "";
  var wantB = text(o.batch) && up(o.batch) !== "ALL" ? up(o.batch) : "";
  var passing = Number(o.passing) > 0 ? Number(o.passing) : (sNum(m, "PASSING_GRADE", 75) || 75);
  var mode = o.mode === "all" ? "all" : "passers";

  var stLoad = readStudents(), stList = stLoad.list;
  var inScope = stList.filter(function (st) {
    var pc = programCodeOf(st.program) || up(st.program);
    if (wantP && pc !== wantP) return false;
    if (wantB && normBatch(st.batch) !== wantB && !sameBatch(st.batch, wantB)) return false;
    return true;
  });

  var wrongScope = [], cand = [];
  uploadRows.forEach(function (r) {
    var rp = r.program ? (programCodeOf(r.program) || up(r.program)) : "";
    if (wantP && rp && rp !== wantP) { wrongScope.push(r); return; }
    if (wantB && text(r.batch) && !sameBatch(r.batch, wantB) && normBatch(r.batch) !== wantB) { wrongScope.push(r); return; }
    cand.push(r);
  });

  var judged = cand.map(function (r) {
    var c = {}; for (var k in r) c[k] = r[k];
    var w = normalizeResultVal(c.result);
    if (w) c.effRes = w;
    else {
      var bg = resultFromGradeVal(c.grade, passing, c.gradeScale);
      c.effRes = bg || ""; c.byGrade = !!bg;
    }
    return c;
  });
  var byGradeCount = judged.filter(function (r) { return r.byGrade; }).length;
  var withR = judged.filter(function (r) { return r.effRes; }), noR = judged.filter(function (r) { return !r.effRes; });

  var byE = {}, byN = {};
  inScope.forEach(function (st) {
    if (st.email && !isSharedEmail(st.email)) { if (!byE[st.email]) byE[st.email] = []; byE[st.email].push(st); }
    resultKeysFor(st).forEach(function (k) { if (!byN[k]) byN[k] = []; byN[k].push(st); });
  });
  var agreeP = function (a, b) { return !text(a) || !text(b) || (programCodeOf(a) || up(a)) === (programCodeOf(b) || up(b)); };
  var agreeB = function (a, b) { return !text(a) || !text(b) || normBatch(a) === normBatch(b) || sameBatch(a, b); };

  function matchList(arr) {
    var matched = [], unmatched = [], ambiguous = [], used = {};
    arr.forEach(function (r) {
      var em = normEmail(r.sourceEmail), cs = (em && byE[em]) ? byE[em].slice() : [], via = "email";
      if (!cs.length) {
        var ks = resultKeysFor(r);
        for (var k = 0; k < ks.length; k++) if (byN[ks[k]]) { cs = byN[ks[k]].slice(); via = "name"; break; }
      }
      cs = cs.filter(function (c) { return agreeP(r.program, c.program) && agreeB(r.batch, c.batch); });
      var uniq = [], sR = {};
      cs.forEach(function (c) { if (!sR[c.row]) { sR[c.row] = true; uniq.push(c); } });
      cs = uniq;
      var base = {
        line: r.line, email: em, fullName: text(r.fullName), result: r.effRes || "", gradeFmt: formatGrade(r.grade, r.gradeScale),
        examDate: text(r.examDate), certNumber: text(r.certNumber), posterUrl: text(r.posterUrl),
        firstName: text(r.firstName), middleName: text(r.middleName), lastName: text(r.lastName), reason: "", targetRow: 0, regFull: ""
      };
      if (!cs.length) { base.reason = em ? "No matching student on `STUDENTS` in chosen scope" : "No email and name does not match"; unmatched.push(base); return; }
      if (cs.length > 1) { base.reason = "Matches more than 1 student on STUDENTS"; ambiguous.push(base); return; }
      var st = cs[0];
      if (used[st.row]) { base.reason = "Duplicate line in file pointing to same student (already matched another row)"; ambiguous.push(base); return; }
      used[st.row] = true;
      base.targetRow = st.row; base.regFull = st.fullName;
      base.differs = nameDiscrepancyList({ firstName: st.firstName, middleName: st.middleName, lastName: st.lastName, fullName: st.fullName }, { firstName: r.firstName, middleName: r.middleName, lastName: r.lastName, fullName: r.fullName });
      matched.push(base);
    });
    return { matched: matched, unmatched: unmatched, ambiguous: ambiguous };
  }

  var fR = matchList(withR), fNo = matchList(noR), inFile = {};
  fR.matched.forEach(function (m) { inFile[m.targetRow] = true; });
  fNo.matched.forEach(function (m) { inFile[m.targetRow] = true; });
  var byAbsence = inScope.filter(function (s) { return !inFile[s.row]; });
  var toSave = fR.matched.slice(), absenceMark = mode === "all" ? byAbsence : [];

  // `addMissing` (option ng user para sa mga wala pa sa `STUDENTS` gaya ni Mary Joy — bagong row lang sa `STUDENTS` niya, hindi pinapalitan ang pangalan ng ibang row!):
  var addList = [];
  if (o.addMissing === true) {
    var sNew = {};
    fR.unmatched.forEach(function (u) {
      if (!u.result) return;
      var nk = (isEmail(u.email) && !isSharedEmail(u.email) ? u.email : lettersKey(u.fullName)) + "|" + wantP;
      if (!nk || sNew[nk]) return;
      sNew[nk] = true;
      var cm = (u.firstName || u.lastName) ? cleanNameFields(u.firstName, u.middleName, u.lastName) : cleanFieldsFromFull(u.fullName);
      addList.push({
        email: isEmail(u.email) ? u.email : "", firstName: cm.firstName, middleName: cm.middleName, lastName: cm.lastName,
        fullName: cm.fullName, program: wantP || programCodeOf(u.program || "") || "", batch: wantB || u.batch || "",
        examDate: formatDate(u.examDate || "") || u.examDate || "", result: u.result, grade: u.gradeFmt || "", certNo: u.certNumber || ""
      });
    });
  }

  return {
    inScopeCount: inScope.length, wantProg: wantP, wantBatch: wantB, mode: mode, passing: passing,
    fileTotal: uploadRows.length, toSave: toSave, passersCount: toSave.filter(function (m) { return m.result === "PASSED"; }).length,
    failsCount: toSave.filter(function (m) { return m.result === "FAILED"; }).length,
    byAbsenceCount: byAbsence.length, absenceToMark: absenceMark, addList: addList, byGradeCount: byGradeCount,
    noResultCount: noR.length, wrongScopeCount: wrongScope.length, wrongScopeSample: wrongScope.slice(0, 8).map(function (r) { return (r.fullName || r.sourceEmail) + " (" + (r.program || "?") + " / " + (r.batch || "?") + ")"; }),
    unmatched: fR.unmatched, ambiguous: fR.ambiguous, diffCount: toSave.filter(function (m) { return m.differs && m.differs.length; }).length,
    byAbsenceSample: byAbsence.slice(0, 20).map(function (s) { return [s.fullName, s.email]; })
  };
}

function applySaveResultsPlan(plan, linkMeta) {
  var g = readV2Table("STUDENTS", 33, ST_TEXT_COLS), list = [];
  g.rows.forEach(function (r, i) {
    var has = false; for (var c = 0; c < 33; c++) if (text(r[c]) !== "") has = true;
    if (has) list.push(sFromRow(r, i + 2));
  });
  // Use targeted writes per row so row numbers on `STUDENTS` never move habang magsusulat:
  var byRow = {};
  list.forEach(function (s) { byRow[s.row] = s; });
  var at = nowStamp(), savedN = 0, certsN = 0, touchedNew = [];

  plan.toSave.forEach(function (m) {
    var s = byRow[m.targetRow];
    if (!s) return;
    s.result = m.result;
    if (text(m.gradeFmt)) s.grade = m.gradeFmt; // `formatGrade` (`92.60%`, hindi `9260%`!)
    s.resultAt = at;
    if (text(m.certNumber)) { s.certNo = String(m.certNumber); certsN++; }
    if (text(m.examDate) && !text(s.examDate)) s.examDate = formatDate(m.examDate) || text(m.examDate);
    if (text(m.posterUrl)) s.posterLink = text(m.posterUrl);
    if (m.differs && m.differs.length) s.nameDiff = appendNoteOnce(s.nameDiff, m.differs.join("; "));
    s.updatedAt = at;
    writeStudentRow(s); // updates ONLY that student's row on V2 `STUDENTS` (`@` cols R/V/AA set!)
    savedN++;
  });
  if (plan.mode === "all") {
    plan.absenceToMark.forEach(function (stO) {
      var s = byRow[stO.row]; if (!s) return;
      s.result = "FAILED"; s.grade = ""; s.resultAt = at; s.updatedAt = at; writeStudentRow(s); savedN++;
    });
  }
  if (plan.addList && plan.addList.length) {
    var appendObjs = [];
    plan.addList.forEach(function (inc) {
      var ns = mergeStudentsInList([], inc, true); // fresh object (`merge` returns new row in list with row 0)
      ns.row = 0;
      ns.result = inc.result; ns.grade = inc.grade; ns.certNo = inc.certNo; ns.resultAt = at; ns.examDate = inc.examDate;
      appendObjs.push(ns);
    });
    appendStudents(appendObjs); // bagong rows sa ilalim lang ng V2 `STUDENTS` — hindi nawawala ang mga lumang rows!
    savedN += appendObjs.length;
  }

  // Update `RESULT` (col Q = col 17) sa V2 `FOR POSTER` in ONE batch write (preserve other columns!):
  try {
    var fg = readV2Table("FOR POSTER", 17, []), pRows = fg.rows.filter(function (r) { return r.some(function (x) { return text(x) !== ""; }); }).map(function (r) { var a = r.slice(0, 17); while (a.length < 17) a.push(""); return a; });
    var allSt = readStudents().list;
    pRows.forEach(function (pr) {
      var prP = programCodeOf(pr[12]) || up(pr[12]);
      for (var k = 0; k < allSt.length; k++) {
        var s = allSt[k]; if (!text(s.result)) continue;
        if ((programCodeOf(s.program) || up(s.program)) !== prP) continue;
        if ((text(pr[0]) && !isSharedEmail(pr[0]) && normEmail(pr[0]) === normEmail(s.email)) || (lettersKey(pr[4]) && lettersKey(pr[4]) === lettersKey(s.fullName))) { pr[16] = s.result; break; }
      }
      pr[11] = cleanPosterRemarks([], pr[11]); // poster L clean
    });
    if (pRows.length) {
      var shP = v2Sheet("FOR POSTER", true);
      shP.getRange(2, 17, pRows.length, 1).setValues(pRows.map(function (r) { return [r[16]]; })); // col Q = column 17 (`RESULT` lang!)
    }
  } catch (eP) {}

  if (linkMeta && linkMeta.recordLink && linkMeta.linkUrl) {
    var shRL = v2Sheet("RESULT LINKS", true), lr = Math.max(2, shRL.getLastRow()), vals = shRL.getRange(1, 1, lr, 8).getDisplayValues(), rows = [];
    vals.slice(1).forEach(function (r) { if (text(r[0]) || text(r[2])) rows.push(r.slice(0, 8)); });
    var nr = [plan.wantProg || text(linkMeta.program || ""), plan.wantBatch || text(linkMeta.batch || ""), linkMeta.linkUrl, nowStamp(), text(linkMeta.by || currentEmail()), savedN, plan.passersCount, plan.failsCount];
    var foundIdx = -1;
    for (var i = 0; i < rows.length; i++) if ((programCodeOf(rows[i][0]) || up(rows[i][0])) === (plan.wantProg || up(linkMeta.program)) && (normBatch(rows[i][1]) === plan.wantBatch)) { foundIdx = i; break; }
    if (foundIdx >= 0) rows[foundIdx] = nr; else rows.push(nr);
    writeV2Full("RESULT LINKS", specForTab("RESULT LINKS").headers, rows, { clearWidth: 8 });
  }

  SpreadsheetApp.flush();
  return { savedTotal: savedN, certsWritten: certsN };
}

function renderResPlanResult(plan, parsedInfo, didSave, savedStats, p) {
  var modeTxt = plan.mode === "all" ? "`all` mode" : "`passers` (default safe) mode";
  var sampleRows = plan.toSave.slice(0, 60).map(function (m) {
    return [m.regFull || m.fullName || m.email, m.email, m.result, m.gradeFmt || "—", m.certNumber || "—", m.differs && m.differs.length ? m.differs.join("; ") : "—"];
  });
  var hCols = ["Student (STUDENTS name — registration truth!)", "Email", "RESULT", "GRADE to save", "CERT. NO.", "NAME DIFFERENCE details"];
  if (parsedInfo) {
    // Add file label summary inside message
  }
  var msg = (didSave ? "Saved to V2 `STUDENTS` (`RESULT`, `GRADE` in `%` format like `92.60%` — `92.6` is never multiplied by 100 again! —, `RESULT AT`, and `CERT NO.` in col AA as `@` plain text)! Registration `First/Middle/Last` names are NOT replaced by names from the file." : "Preview only (zero writes to `STUDENTS`!).");
  msg += "\n\n• **Mode:** `" + plan.mode + "` — " + (plan.mode === "all" ? ("Also marks **" + plan.absenceToMark.length + "** students in scope who are not in the file as `FAILED` (because you chose `all` mode — and clears `GRADE` so the two do not conflict).") : ("**Students missing from the file are NOT marked `FAILED`** (`" + plan.byAbsenceCount + "` student/s in `STUDENTS` who are not in the file are left unchanged — e.g. Faye Corpuz is protected!).")) +
    "\n• **Explicit rows in the file:** " + plan.passersCount + " PASSED and " + plan.failsCount + " FAILED (" + plan.toSave.length + " total rows from the file to write). Students marked `FAILED` in the file itself will get `FAILED` — that comes from the file, not from absence!" +
    (plan.byGradeCount ? ("\n• **" + plan.byGradeCount + "** row(s) were graded using the `GRADE` column (`PASSING_GRADE` = " + plan.passing + ") because their `RESULT` cell was blank or unreadable (e.g. `FOR CONSIDERATION`).") : "") +
    (plan.diffCount ? ("\n• **" + plan.diffCount + "** student(s) have a difference between registration name and result-file name → details will be placed in `NAME DIFFERENCE` (col AC) for your review; names are not changed automatically.") : "") +
    (plan.wrongScopeCount ? ("\n• Skipped **" + plan.wrongScopeCount + "** row(s) whose `PROGRAM` or `BATCH` written in the file belongs to a different scope (e.g. a different batch) so they never touch another student's record!") : "") +
    (parsedInfo && parsedInfo.label ? ("\n\nSource: **" + parsedInfo.label + "** (read tabs: `" + (parsedInfo.perTab ? Object.keys(parsedInfo.perTab).join(", ") : "") + "` — never `RANK` or `QUIZ` tabs!)") : "");

  return {
    ok: true, mode: didSave ? "done" : "preview", title: didSave ? "Results Saved to V2 `STUDENTS` ✓" : "Import Results — Preview (Dry Run)",
    summary: {
      studentsSaved: didSave ? savedStats.savedTotal : plan.toSave.length, passersFromFile: plan.passersCount, failuresFromFile: plan.failsCount,
      missingFromFileUnchangedOrMarked: plan.mode === "all" ? plan.absenceToMark.length : plan.byAbsenceCount, certsWrittenOrFound: didSave ? savedStats.certsWritten : plan.toSave.filter(function (m) { return m.certNumber; }).length,
      withNameDifference: plan.diffCount, unmatchedRows: plan.unmatched.length, ambiguousRows: plan.ambiguous.length, addedFromMissing: didSave ? plan.addList.length : plan.addList.length
    },
    message: msg,
    columns: hCols, rows: sampleRows,
    extraColumns: (plan.unmatched.length ? ["Unmatched rows in file (not matched to STUDENTS in scope)"] : []).concat(plan.unmatched.length ? ["Email", "Result/Grade in file", "Why unmatched"] : []),
    extraRows: plan.unmatched.slice(0, 20).map(function (u) { return [u.fullName || "?", u.email || "—", (u.result || "?") + " / " + (u.gradeFmt || "no grade"), u.reason]; }),
    links: [
      { label: "Open V2 STUDENTS tab", url: v2TabUrl("STUDENTS") },
      { label: "Open V2 FOR POSTER (RESULT col Q updated)", url: v2TabUrl("FOR POSTER") }
    ]
  };
}

// Para sa CC website file picker: direktang `.xlsx` o `.csv` file mula sa computer ng user (via `fileBase64` + `fileName`)!
// Binabasahi lamang ng engine sa memory gamit ang `Utilities.newBlob` — HINDI gumagawa ng bagong file sa Google Drive, HINDI binubuksan ang Google Sheet sa iyo, at HINDI nagsusulat sa external sheet!
function readResultsFromBase64(fileName, b64) {
  var cleanB64 = String(b64 || "").replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  if (!cleanB64) throw new Error("No file content was received from the selected file.");
  if (cleanB64.length > 5500000) throw new Error("File is too large for a single run (base64 limit ~5.5M characters / ~4 MB file; direct uploader in Control Center is capped at 2.5 MB) — paste the results into a Google Sheet link or into the V2 `RESULTS` tab instead.");
  var bytes = Utilities.base64Decode(cleanB64);
  var nm = text(fileName || "upload.xlsx") || "upload.xlsx";
  var mime = "application/octet-stream";
  var blob = Utilities.newBlob(bytes, mime, nm);
  var isZip = bytes.length > 4 && (bytes[0] & 255) === 0x50 && (bytes[1] & 255) === 0x4B; // `PK` zip header = `.xlsx`
  if (isZip || /\.xlsx$/i.test(nm)) {
    if (!isZip) throw new Error('The file `' + nm + '` is not a valid `.xlsx` zip archive (it may be an older `.xls` — save it as `.xlsx` or `.csv` first!).');
    var tx = parseTabsForResults(readXlsxTabsGs(blob));
    return { kind: "xlsx", label: nm + " (`.xlsx` uploaded from your computer — `" + tx.pickedNames.join("` + `") + "` tabs, matched by header name!)", allNames: tx.allNames, perTab: tx.perTabCounts, rows: tx.rows, linkUrl: "", uploadedFile: nm };
  }
  if (/\.xls$/i.test(nm)) throw new Error("Older `.xls` files are not supported — please save as `.xlsx` or `.csv` first before uploading.");
  var tc = parseTabsForResults([{ sheetName: nm, rows: parseCsvRows(blob.getDataAsString("UTF-8")) }]);
  return { kind: "csv", label: nm + " (`.csv` uploaded from your computer)", allNames: [nm], perTab: tc.perTabCounts, rows: tc.rows, linkUrl: "", uploadedFile: nm };
}

// Action 15 `importResultsLink` (`dryRun: true` = Preview, `dryRun: false` = Save):
function actionImportResultsLink(p) {
  var parsed = text(p.fileBase64 || "") ? readResultsFromBase64(p.fileName || "upload.xlsx", p.fileBase64) : readResultsLinkRows(p.link || "");
  var opts = { program: p.program, batch: p.batch, mode: p.mode === "all" ? "all" : "passers", passing: Number(p.passing) || 75, addMissing: p.addMissing === true };
  if (opts.mode === "all" && p.dryRun === false && text(p.confirmAllText || "").trim() !== "ALL") {
    return { ok: false, needConfirmText: true, error: 'For `all` mode (which marks students missing from the file as `FAILED`), type `ALL` in the confirmation box in Control Center.' };
  }
  var plan = computeResPlan(parsed.rows, opts);
  var saved = { savedTotal: 0, certsWritten: 0 };
  if (p.dryRun === false) {
    saved = applySaveResultsPlan(plan, { recordLink: true, linkUrl: p.link || parsed.linkUrl || "", by: p.by || "results", program: opts.program, batch: opts.batch });
    logRow(p.by || "results", "IMPORT RESULTS (link)", "Saved " + saved.savedTotal + " results from link (`" + opts.mode + "` mode) into V2 `STUDENTS` (passers " + plan.passersCount + ", failures " + plan.failsCount + ").");
    flushLogs();
  }
  return renderResPlanResult(plan, parsed, p.dryRun === false, saved, opts);
}

// Action 16 `importResultsTab` — mula sa sariling V2 `RESULTS` tab (12 cols, accepts `CERT NO.` at `SCORE`):
function actionImportResultsTab(p) {
  var sh = v2Sheet("RESULTS", true), lastR = sh.getLastRow();
  if (lastR < 2) return { ok: false, error: "The V2 `RESULTS` tab is still blank. Paste (Ctrl+V) your results into the V2 `RESULTS` tab first (it has 12 headers — you can also include `CERT NO.` or `SCORE`) before clicking this!" };
  var vals = sh.getRange(1, 1, lastR, Math.min(Math.max(sh.getLastColumn(), 12), 60)).getDisplayValues();
  var parsedRows = parseOneResultTab(vals, "RESULTS");
  if (!parsedRows.length) return { ok: false, error: "No result rows found in the V2 `RESULTS` tab — make sure row 1 has headers like `EMAIL` (or `FIRST NAME`/`LAST NAME`) and `RESULT` or `GRADE` or `CERT. NO.`" };
  var opts = { program: p.program, batch: p.batch, mode: p.mode === "all" ? "all" : "passers", passing: Number(p.passing) || 75, addMissing: p.addMissing === true };
  if (opts.mode === "all" && p.dryRun === false && text(p.confirmAllText || "").trim() !== "ALL") {
    return { ok: false, needConfirmText: true, error: 'Type `ALL` in the confirmation box before saving in `all` mode.' };
  }
  var plan = computeResPlan(parsedRows, opts), saved = { savedTotal: 0, certsWritten: 0 };
  if (p.dryRun === false) {
    saved = applySaveResultsPlan(plan, { recordLink: false });
    logRow(p.by || "results", "IMPORT RESULTS (RESULTS tab)", "Saved " + saved.savedTotal + " results from V2 `RESULTS` tab (`" + opts.mode + "` mode).");
    flushLogs();
  }
  return renderResPlanResult(plan, { label: "V2 `RESULTS` tab (Ctrl+V paste)", perTab: { RESULTS: parsedRows.length }, linkUrl: "" }, p.dryRun === false, saved, opts);
}
