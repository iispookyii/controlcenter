// ======================================================================
// 01. UTILITIES, V2-ONLY WRITE GUARDS, READ-ONLY EXTERNAL READERS
// ======================================================================

function text(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (Object.prototype.toString.call(v) === "[object Date]") return isNaN(v.getTime()) ? "" : Utilities.formatDate(v, CFG.TZ, "yyyy-MM-dd");
  return String(v).replace(/\uFEFF/g, "").trim();
}
function up(v) { return text(v).toUpperCase().replace(/\s+/g, " ").trim(); }
function normEmail(v) { return text(v).toLowerCase().replace(/\s+/g, ""); }
function isEmail(v) { return CFG.EMAIL_RE.test(normEmail(v)); }
function isSharedEmail(e) { return !!SHARED_EMAILS[normEmail(e)]; }
function normHead(v) { return up(v); }
function hkey(v) { return up(v).replace(/[^A-Z0-9]/g, ""); }
function cleanOneLine(v) { return String(v === null || v === undefined ? "" : v).replace(/[\t\r\n]+/g, " ").replace(/\s+/g, " ").trim(); }
function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function escXml(s) {
  return String(s === null || s === undefined ? "" : s)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escHtmlJs(s) {
  return String(s === null || s === undefined ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function unescHtml(s) {
  return text(s)
    .replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&nbsp;/gi, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}
function colLetter(idx0) {
  var out = "", n = Number(idx0) + 1;
  while (n > 0) { var r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
  return out;
}
function colIndexFromRef(ref) {
  var m = /^([A-Za-z]+)/.exec(String(ref || ""));
  if (!m) return 0;
  var s = m[1].toUpperCase(), n = 0;
  for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
  return n - 1;
}
function nowStamp() { return Utilities.formatDate(new Date(), CFG.TZ, "yyyy-MM-dd HH:mm"); }
function nowFull() { return Utilities.formatDate(new Date(), CFG.TZ, "yyyy-MM-dd HH:mm:ss"); }

// LAHAT NG SULATAN SA GS AY DITO SA V2 WORKBOOK LANG (`1xaW06...`).
// Gagamit ng `openById(V2_SS_ID)` (hindi `getActiveSpreadsheet()`!) para gumana
// kahit galing sa Web App `doPost` kung saan walang active sheet!
function v2Book() { return SpreadsheetApp.openById(CFG.V2_SS_ID); }

function assertOwnTab(sh) {
  if (!sh) throw new Error("Missing tab sa V2 workbook — pindutin muna ang Setup Tabs & Headers.");
  if (String(sh.getParent().getId()) !== String(CFG.V2_SS_ID)) {
    throw new Error('SAFETY STOP: Sinubukang magsulat sa labas ng V2 workbook ("' + sh.getName() + '"). Blocked ng assertOwnTab.');
  }
  return sh;
}
function v2Sheet(name, createMissing) {
  var ss = v2Book();
  var sh = ss.getSheetByName(name);
  if (!sh && createMissing) {
    sh = ss.insertSheet(name);
    var sp = specForTab(name);
    if (sp && sp.headers.length) {
      sh.getRange(1, 1, 1, sp.headers.length).setValues([sp.headers.slice()]);
      sh.getRange(1, 1, 1, sp.headers.length).setFontWeight("bold").setBackground("#e8eaf6");
      sh.setFrozenRows(1);
    }
  }
  return sh ? assertOwnTab(sh) : null;
}
function specForTab(name) {
  for (var i = 0; i < TABS_SPEC.length; i++) if (TABS_SPEC[i].name === name) return TABS_SPEC[i];
  return null;
}

// External read ONLY — `openById` + `getRange().getDisplayValues()` (ignores basic filter hidden rows!).
// Walang IMPORTRANGE at walang anumang `.set*` calls dito. `linkCols` = columns where links may be richText/HYPERLINK.
function readExtValues(ssId, tabName, widthCols, linkCols) {
  var extSs = SpreadsheetApp.openById(text(ssId)); // READ-ONLY ACCESS ONLY
  var sh = extSs.getSheetByName(tabName);
  if (!sh) {
    var tabs = extSs.getSheets().map(function (s) { return s.getName(); });
    throw new Error('Walang tab na "' + tabName + '" sa external spreadsheet ' + ssId + ' (' + extSs.getName() + '). Tabs doon: ' + tabs.join(", "));
  }
  var lastR = sh.getLastRow();
  var w = widthCols || Math.max(1, sh.getLastColumn());
  w = Math.min(Math.max(1, w), sh.getMaxColumns());
  if (lastR < 1) return { ssName: extSs.getName(), ssId: text(ssId), tabName: tabName, headers: [], rows: [], allRows: [], lastRow: 0 };
  var vals = sh.getRange(1, 1, lastR, w).getDisplayValues();
  if (linkCols && linkCols.length) {
    for (var lc = 0; lc < linkCols.length; lc++) {
      var c = linkCols[lc];
      if (c < 0 || c >= w) continue;
      var colRng = sh.getRange(1, c + 1, lastR, 1);
      var fmls = colRng.getFormulas();
      var rts = colRng.getRichTextValues();
      for (var r = 0; r < lastR; r++) vals[r][c] = extractUrlCell(vals[r][c], fmls[r][0], rts[r][0]);
    }
  }
  return { ssName: extSs.getName(), ssId: text(ssId), tabName: tabName, headers: vals[0] || [], rows: vals.slice(1), allRows: vals, lastRow: lastR };
}

function extractUrlCell(displayVal, formula, richText) {
  if (richText && typeof richText.getLinkUrl === "function") {
    try {
      var whole = richText.getLinkUrl();
      if (whole) return String(whole).trim();
      if (typeof richText.getRuns === "function") {
        var runs = richText.getRuns();
        for (var i = 0; i < runs.length; i++) { var u = runs[i].getLinkUrl && runs[i].getLinkUrl(); if (u) return String(u).trim(); }
      }
    } catch (e) {}
  }
  if (formula) {
    var m = String(formula).match(/HYPERLINK\(\s*"([^"]+)"/i);
    if (m && m[1]) return m[1].trim();
  }
  return text(displayVal);
}

// V2 tab reader (`@` plain text formatting applied muna sa textCols bago basahin bilang strings).
function readV2Table(name, widthCols, textCols) {
  var sh = v2Sheet(name, true);
  var spec = specForTab(name);
  var w = widthCols || (spec ? spec.headers.length : Math.max(1, sh.getLastColumn()));
  var lastR = Math.max(1, sh.getLastRow());
  var maxGrid = sh.getMaxRows();
  if (textCols && textCols.length) {
    for (var t = 0; t < textCols.length; t++) {
      if (textCols[t] >= 0 && textCols[t] < w) sh.getRange(1, textCols[t] + 1, Math.min(maxGrid, 5000), 1).setNumberFormat("@");
    }
  }
  var vals = sh.getRange(1, 1, lastR, Math.min(w, sh.getMaxColumns())).getDisplayValues();
  return { sh: sh, headers: vals[0] || [], rows: vals.slice(1), width: w };
}

// Writes full table body to a V2 tab (sa V2 lamang — rectangular rows with `''` padding!).
function writeV2Full(name, headers, dataRows, opts) {
  var o = opts || {};
  var sh = v2Sheet(name, true); // calls assertOwnTab already
  assertOwnTab(sh);
  var cols = headers.length;
  if (cols < 1) throw new Error("Zero columns passed for " + name);
  if (sh.getMaxColumns() < cols) sh.insertColumnsAfter(sh.getMaxColumns(), cols - sh.getMaxColumns());
  if (sh.getMaxRows() < Math.max(dataRows.length + 1, o.minRows || 10)) {
    sh.insertRowsAfter(sh.getMaxRows(), Math.max(dataRows.length + 1, o.minRows || 10) - sh.getMaxRows());
  }
  if (o.keepHeader !== true) {
    sh.getRange(1, 1, 1, cols).setValues([headers.slice()]);
    sh.getRange(1, 1, 1, cols).setFontWeight("bold").setBackground("#e8eaf6");
    sh.setFrozenRows(1);
  }
  var clearW = Math.min(sh.getMaxColumns(), Math.max(cols, o.clearWidth || cols));
  var clearR = Math.max(sh.getLastRow(), dataRows.length + 1, o.minClearRows || 2) - 1;
  if (clearR > 0) sh.getRange(2, 1, clearR, clearW).clearContent();
  if (dataRows.length) {
    var rows = dataRows.map(function (r) {
      var out = [];
      for (var c = 0; c < cols; c++) out.push(r[c] === undefined || r[c] === null ? "" : r[c]);
      return out;
    });
    (o.textCols || []).forEach(function (tc) {
      if (tc >= 0 && tc < cols) sh.getRange(2, tc + 1, Math.max(rows.length, 1), 1).setNumberFormat("@");
    });
    sh.getRange(2, 1, rows.length, cols).setValues(rows);
  }
  SpreadsheetApp.flush();
  return v2TabUrl(name);
}

function v2TabUrl(tabName) {
  var ss = v2Book(), sh = ss.getSheetByName(tabName);
  return "https://docs.google.com/spreadsheets/d/" + CFG.V2_SS_ID + "/edit" + (sh ? ("#gid=" + sh.getSheetId()) : "");
}
function v2SheetLink(name) { return "https://docs.google.com/spreadsheets/d/" + CFG.V2_SS_ID + "/edit#gid=" + (v2Sheet(name, true).getSheetId()); }

// SETTINGS — dynamic read sa V2 `SETTINGS` tab (fresh bawat read para sa PAUSED):
function settingsMap() {
  var sh = v2Sheet("SETTINGS", true);
  var vals = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 2).getDisplayValues();
  var m = {};
  for (var i = 1; i < vals.length; i++) { var k = up(vals[i][0]); if (k && m[k] === undefined) m[k] = text(vals[i][1]); }
  return m;
}
function sVal(m, key, def) { var k = up(key); return (m && m[k] !== undefined) ? m[k] : (def === undefined ? "" : String(def)); }
function sNum(m, k, def) { var n = Number(sVal(m, k, def)); return isFinite(n) && n > 0 ? n : Number(def); }
function sOn(m, k, defBool) { return /^(1|true|yes|on)$/i.test(text(sVal(m, k, defBool ? "ON" : "OFF"))); }
function isPaused() { return up(sVal(settingsMap(), "PAUSED", "NO")) === "YES"; }

function setSettingValue(key, val) {
  var sh = v2Sheet("SETTINGS", true); // V2-only
  var vals = sh.getRange(1, 1, Math.max(2, sh.getLastRow()), 1).getDisplayValues();
  for (var i = 1; i < vals.length; i++) {
    if (up(vals[i][0]) === up(key)) {
      sh.getRange(i + 1, 2).setNumberFormat("@").setValue(String(val));
      SpreadsheetApp.flush();
      return;
    }
  }
  sh.getRange(sh.getLastRow() + 1, 1, 1, 3).setValues([[up(key), String(val), ""]]);
  SpreadsheetApp.flush();
}

// Batch RUN LOG sa V2 lang (`RUN LOG` 4 cols: TIMESTAMP, USER, ACTION, DETAILS).
var LOG_Q = [];
function logRow(user, action, details) { LOG_Q.push([nowFull(), String(user || currentEmail()), String(action || ""), String(details || "").slice(0, 3500)]); }
function flushLogs() {
  if (!LOG_Q.length) return;
  var rows = LOG_Q.splice(0, LOG_Q.length);
  try {
    var sh = v2Sheet("RUN LOG", true);
    var start = sh.getLastRow() + 1;
    var r2 = rows.map(function (r) { return [String(r[0]), String(r[1]), String(r[2]), String(r[3])]; });
    sh.getRange(start, 1, r2.length, 4).setValues(r2);
  } catch (e) { Logger.log("RUN LOG write note: " + e.message); }
}
function currentEmail() {
  try { var e = Session.getEffectiveUser().getEmail(); if (e) return e; } catch (x) {}
  try { return Session.getActiveUser().getEmail() || ""; } catch (e2) { return "apps-script"; }
}

// Script Properties chunked storage (hanggang 7,500 chars kada chunk; 500KB limit — konti lang ginagamit natin).
function spSet(key, obj) {
  var p = PropertiesService.getScriptProperties(), s = JSON.stringify(obj), chunks = [];
  for (var i = 0; i < s.length; i += 7500) chunks.push(s.slice(i, i + 7500));
  if (!chunks.length) chunks = [""];
  var old = Number(p.getProperty(key + "_N") || 0);
  p.setProperty(key + "_N", String(chunks.length));
  for (var j = 0; j < chunks.length; j++) p.setProperty(key + "_" + j, chunks[j]);
  for (var k = chunks.length; k < old; k++) p.deleteProperty(key + "_" + k);
}
function spGet(key) {
  var p = PropertiesService.getScriptProperties(), n = Number(p.getProperty(key + "_N") || 0);
  if (!n) return null;
  var s = "";
  for (var j = 0; j < n; j++) s += p.getProperty(key + "_" + j) || "";
  try { return JSON.parse(s); } catch (e) { return null; }
}
function spDel(key) {
  var p = PropertiesService.getScriptProperties(), n = Number(p.getProperty(key + "_N") || 0);
  for (var j = 0; j < Math.max(n, 1); j++) p.deleteProperty(key + "_" + j);
  p.deleteProperty(key + "_N");
}
function sha256Hex(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);
  var h = "";
  for (var i = 0; i < b.length; i++) { var v = b[i] < 0 ? b[i] + 256 : b[i]; h += (v < 16 ? "0" : "") + v.toString(16); }
  return h;
}

// ---------- Dates (`Month D, YYYY` Manila-safe via UTC anchor) ----------

function toDate(v) {
  if (v === null || v === undefined || v === "") return null;
  if (Object.prototype.toString.call(v) === "[object Date]") {
    if (isNaN(v.getTime())) return null;
    return new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()));
  }
  if (typeof v === "number") {
    if (!isFinite(v) || v < 1 || v > 2958465) return null;
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(v + 1e-9) * 86400000);
  }
  var raw = String(v).trim();
  if (!raw) return null;
  var m = /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(raw);
  if (m) {
    var mi = -1, nd = m[1].slice(0, 3).toLowerCase();
    MONTHS_EN.forEach(function (mn, idx) { if (mn.slice(0, 3).toLowerCase() === nd) mi = idx; });
    if (mi >= 0) return new Date(Date.UTC(Number(m[3]), mi, Number(m[2])));
  }
  m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(raw);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  m = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/.exec(raw);
  if (m) {
    var mo = Number(m[1]), dy = Number(m[2]);
    if (mo > 12 && dy <= 12) { var t = mo; mo = dy; dy = t; }
    return new Date(Date.UTC(Number(m[3]), mo - 1, dy));
  }
  var p = new Date(raw);
  return isNaN(p.getTime()) ? null : new Date(Date.UTC(p.getFullYear(), p.getMonth(), p.getDate()));
}
function formatDate(v) { var d = toDate(v); return d ? (MONTHS_EN[d.getUTCMonth()] + " " + d.getUTCDate() + ", " + d.getUTCFullYear()) : ""; }
function addYears(v, years) {
  var d = toDate(v);
  if (!d) return null;
  var mo = d.getUTCMonth(), yr = d.getUTCFullYear() + Number(years || 0);
  var lastDay = new Date(Date.UTC(yr, mo + 1, 0)).getUTCDate();
  return new Date(Date.UTC(yr, mo, Math.min(d.getUTCDate(), lastDay)));
}
function weekLabel(v) {
  var d = toDate(v);
  if (!d) return "";
  var dow = d.getUTCDay(), back = dow === 0 ? 6 : dow - 1;
  var st = new Date(d.getTime() - back * 86400000), en = new Date(st.getTime() + 6 * 86400000);
  return "WEEK OF " + MONTHS_EN[st.getUTCMonth()] + " " + st.getUTCDate() + " - " + MONTHS_EN[en.getUTCMonth()] + " " + en.getUTCDate();
}
function todayManila() {
  var p = Utilities.formatDate(new Date(), CFG.TZ, "yyyy-MM-dd").split("-").map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2]));
}
function cleanIdDigits(v) {
  var s = text(v);
  if (/^\d{1,25}$/.test(s)) return s;
  var m = /\/blog\/page\/edit\/\d+\/(\d{10,25})/i.exec(s) || /[?#;&]pageid=(\d{10,25})/i.exec(s);
  return m ? m[1] : "";
}
function validPageId(v, m) {
  var s = cleanIdDigits(v);
  if (!s || !/^[1-9]\d{9,24}$/.test(s)) return "";
  if (s === sVal(m || settingsMap(), "BLOG_ID", CFG.BLOG_ID_DEFAULT)) return "";
  return s;
}
