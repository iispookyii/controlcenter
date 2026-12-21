// End-to-end mock verification of the Blogger Auto V2 Apps Script engine (V2-only writes asserted strictly).
// Run: python3 apps_script_v2/build.py && node apps_script_v2/test/final_verify.js
const fs = require("fs");
const vm = require("vm");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const CODE = fs.readFileSync(require("path").join(__dirname, "..", "Code.gs"), "utf8");

const V2_ID = "1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY";
const REG_ID = "1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk";
const MASTER_ID = "18RkOjQvqMqAcZPD-YRymzCr8DNXgtOkoZqacVIWZ5C0";
const UP16_ID = "16ZFhm3XXFxmmr8VX6P71CfHkBEYRGGtV81yRQ1EvCS8";
const QR_ROOT_ID = "135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5";
const RES_SHEET_ID = "resSheet000000000000000000000001";

let writeCallsOnExternal = [];
const sideEffects = [];
const counters = { bloggerGet: 0, bloggerPut: 0, bloggerPostInsert: 0, bloggerDelete: 0, mailSent: 0 };
const assertions = [];
function assert(cond, msg) {
  if (!cond) throw new Error("ASSERT FAILED: " + msg);
  assertions.push(msg);
}

class FakeSheet {
  constructor(book, name, rows, cols) {
    this.book = book; this.name = name;
    this.grid = (rows || []).map(r => r.slice());
    this.maxRows = Math.max(500, rows ? rows.length + 200 : 500);
    this.maxCols = Math.max(cols || 26, 35);
    this.sheetId = Math.floor(Math.random() * 2000000000) + 1;
    this.formats = {};
  }
  _isExternal() { return this.book.id !== V2_ID; }
  _guardWrite(kind) {
    if (this._isExternal()) {
      writeCallsOnExternal.push({ ss: this.book.id, tab: this.name, op: kind });
      throw new Error("EXTERNAL SHEET WRITE BLOCKED: " + kind + " on " + this.book.id + " tab " + this.name);
    }
  }
  getName() { return this.name; }
  getParent() { return this.book; }
  getSheetId() { return this.sheetId; }
  getLastRow() {
    for (let r = this.grid.length - 1; r >= 0; r--) if ((this.grid[r] || []).some(v => v !== "" && v !== null && v !== undefined)) return r + 1;
    return 0;
  }
  getLastColumn() {
    let m = 0;
    for (const row of this.grid) for (let c = row.length - 1; c >= 0; c--) if (row[c] !== "" && row[c] !== null && row[c] !== undefined) { if (c + 1 > m) m = c + 1; break; }
    return m;
  }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxCols; }
  insertRowsBefore(before, count) {
    this._guardWrite("insertRowsBefore");
    for (let i = 0; i < count; i++) this.grid.splice(before - 1, 0, new Array(this.maxCols).fill(""));
    this.maxRows += count;
  }
  insertColumnsBefore(before, count) {
    this._guardWrite("insertColumnsBefore");
    this.grid.forEach(r => { for (let i = 0; i < count; i++) r.splice(before - 1, 0, ""); });
    this.maxCols += count;
  }
  deleteRows(before, count) {
    this._guardWrite("deleteRows");
    this.grid.splice(before - 1, count);
    this.maxRows = Math.max(0, this.maxRows - count);
  }
  deleteColumns(before, count) {
    this._guardWrite("deleteColumns");
    this.grid.forEach(r => r.splice(before - 1, count));
    this.maxCols = Math.max(0, this.maxCols - count);
  }
  clear() { this._guardWrite("clear"); this.grid = []; return this; }
  clearContents() { this._guardWrite("clearContents"); this.grid.forEach(r => r.fill("")); return this; }
  setFrozenRows(n) { this._guardWrite("setFrozenRows"); this.frozen = n; return this; }
  getFrozenRows() { return this.frozen || 0; }
  _span(r, c, nr, nc) {
    const out = [];
    for (let rr = 0; rr < nr; rr++) {
      const row = [];
      for (let cc = 0; cc < nc; cc++) {
        const gr = this.grid[r - 1 + rr] || [], val = gr[c - 1 + cc];
        row.push(val === undefined || val === null ? "" : val);
      }
      out.push(row);
    }
    return out;
  }
  _put(r, c, vals) {
    for (let rr = 0; rr < vals.length; rr++) {
      const rIdx = r - 1 + rr;
      while (this.grid.length <= rIdx) this.grid.push([]);
      const gr = this.grid[rIdx];
      for (let cc = 0; cc < vals[rr].length; cc++) gr[c - 1 + cc] = vals[rr][cc];
    }
  }
  getRange(a, b, c, d) {
    let r1, c1, nr, nc;
    if (typeof a === "string") {
      // Handle simple A1 (like A1) if used:
      const mm = /^([A-Z]+)(\d+)$/.exec(a);
      if (!mm) throw new Error("Unexpected A1 range in mock: " + a);
      r1 = parseInt(mm[2], 10); c1 = mm[1].charCodeAt(0) - 64; nr = 1; nc = 1;
    } else { r1 = a; c1 = b; nr = (c === undefined ? 1 : c); nc = (d === undefined ? 1 : d); }
    if (nr < 1 || nc < 1) throw new Error(`Invalid range size ${nr}x${nc} on ${this.name} r=${r1} c=${c1} (call getLastRow=${this.getLastRow()})`);
    const sh = this;
    return {
      getRow() { return r1; }, getColumn() { return c1; }, getNumRows() { return nr; }, getNumColumns() { return nc; },
      getDisplayValues() { return sh._span(r1, c1, nr, nc).map(r => r.map(v => typeof v === "string" ? v : String(v))); },
      getValues() { return sh._span(r1, c1, nr, nc); },
      getRichTextValues() { return sh._span(r1, c1, nr, nc).map(r => r.map(v => ({ getLinkUrl: () => /^https?:\/\//.test(String(v)) ? String(v) : null, getRuns: () => [] }))); },
      getFormulas() { return Array.from({ length: nr }, () => Array(nc).fill("")); },
      setValues(vals) {
        sh._guardWrite("setValues");
        if (!Array.isArray(vals) || vals.length !== nr) throw new Error(`setValues row count mismatch on ${sh.name} r=${r1}: gave ${vals && vals.length}, expected ${nr}`);
        vals.forEach((row, i) => { if (!Array.isArray(row) || row.length !== nc) throw new Error(`setValues non-rectangular col count on ${sh.name} row ${i}: gave ${row && row.length}, expected ${nc}`); });
        sh._put(r1, c1, vals); return this;
      },
      setValue(v) { sh._guardWrite("setValue"); sh._put(r1, c1, [[v]]); return this; },
      clearContent() { sh._guardWrite("clearContent"); sh._put(r1, c1, Array.from({ length: nr }, () => Array(nc).fill(""))); return this; },
      clear() { sh._guardWrite("clear"); sh._put(r1, c1, Array.from({ length: nr }, () => Array(nc).fill(""))); return this; },
      clearContents() { sh._guardWrite("clearContents"); sh._put(r1, c1, Array.from({ length: nr }, () => Array(nc).fill(""))); return this; },
      setNumberFormat(f) { if (!sh._isExternal()) sh.formats[`${r1}:${c1}:${nc}`] = f; return this; },
      setFontWeight() { sh._guardWrite("setFontWeight"); return this; },
      setFontSize() { sh._guardWrite("setFontSize"); return this; },
      setBackground() { sh._guardWrite("setBackground"); return this; },
      setHorizontalAlignment() { sh._guardWrite("setHorizontalAlignment"); return this; },
      setWrap() { sh._guardWrite("setWrap"); return this; },
      setBorder() { sh._guardWrite("setBorder"); return this; },
      merge() { sh._guardWrite("merge"); return this; },
    };
  }
  setColumnWidth(c, w) { this._guardWrite("setColumnWidth"); }
  autoResizeColumns(c, n) { this._guardWrite("autoResizeColumns"); }
  hideColumns() {}
  setName(n) { delete this.book.sheets[this.name]; this.name = n; this.book.sheets[n] = this; return this; }
}

class FakeBook {
  constructor(id, name, isExternal) { this.id = id; this._name = name; this.sheets = {}; this.isExternal = !!isExternal; }
  getId() { return this.id; }
  getName() { return this._name; }
  getSheetByName(n) { return this.sheets[n] || null; }
  getSheets() { return Object.keys(this.sheets).map(k => this.sheets[k]); }
  insertSheet(n, rows, cols) {
    if (this.isExternal) throw new Error("EXTERNAL insertSheet attempt on " + this.id);
    const s = new FakeSheet(this, n, [], cols || 26); this.sheets[n] = s; return s;
  }
  deleteSheet(sheet) { if (this.isExternal) throw new Error("EXTERNAL deleteSheet attempt"); delete this.sheets[sheet.getName()]; }
  getActiveSheet() { throw new Error("getActiveSpreadsheet/getActiveSheet forbidden in Web App code!"); }
}

const books = {};
books[V2_ID] = new FakeBook(V2_ID, "ACTI BLOGGER V2", false);
books[REG_ID] = new FakeBook(REG_ID, "ACTI ONLINE REGISTRATION V2 (Mga Tugon)", true);
books[MASTER_ID] = new FakeBook(MASTER_ID, "18Rk External Master", true);
books[UP16_ID] = new FakeBook(UP16_ID, "NEW BLOGGER UPDATE (16ZF)", true);
books[RES_SHEET_ID] = new FakeBook(RES_SHEET_ID, "Exam Results Sheet", true);

const S30 = JSON.parse(fs.readFileSync("/home/user/controlcenter/apps_script_v2/tab_specs.json", "utf8")).find(t => t.name === "SOURCE").headers.slice();
const srcRows = [S30.slice()];
const legend = new Array(30).fill(""); legend[0] = "YELLOW HIGHLIGHT"; legend[1] = "Means Need to Text"; srcRows.push(legend);
function makeSrc(email, prog, first, mid, last, elig, course, school, addr, phId, consent, sigId) {
  const r = new Array(30).fill("");
  r[0] = "2026-11-15 09:12:00"; r[1] = email; r[2] = prog; r[3] = "Diploma"; r[4] = first; r[5] = mid; r[6] = last; r[7] = elig;
  r[8] = course; r[9] = school; r[10] = addr; r[11] = "2025"; r[12] = "09171234567"; r[13] = "123 St Manila";
  r[14] = "https://drive.google.com/open?id=" + phId; r[15] = consent; r[16] = ""; r[17] = "1500"; r[18] = "OK";
  r[19] = "https://drive.google.com/open?id=PAYMENT_PROOF_DO_NOT_USE_AS_SIG";
  r[20] = "N/A"; r[21] = "OK"; r[22] = "Full"; r[23] = "Current";
  r[24] = sigId.startsWith("http") ? sigId : ("https://drive.google.com/open?id=" + sigId); r[25] = "2026-11-15"; r[26] = "REF123"; r[27] = "09:15"; r[28] = ""; r[29] = "";
  return r;
}
srcRows.push(makeSrc("maxene@example.com", "CERTIFIED ACCOUNTING SYSTEM AUDITOR", "Maxene Flor", "Ortecio", "Abobo", "None", "B.S. IN ACCOUNTING INFORMATION SYSTEM", "Far Eastern University", "Manila", "PHOTO_MAXENE_ID_0001", "YES", "SIG_MAXENE_0001"));
srcRows.push(makeSrc("alexis@example.com", "CERTIFIED ACCOUNTING SYSTEM AUDITOR", "Alexisw/ gc link", "N/A", "Santos", "CPA", "BS in Accountancy", "Unknown Local College Inc", "Quezon City", "PHOTO_ALEXIS_ID_0002", "YES", "SIG_ALEXIS_0003"));
srcRows.push(makeSrc("charina@example.com", "CERTIFIED ACCOUNTING SYSTEM AUDITOR", "Charinalyn CSA BATCH 16", "", "Dela Cruz", "", "BS Accountancy", "ADAMSON UNIVERSITY", "Cavite?", "PHOTO_CHARINA_ID_0003", "NO", "SIG_CHARINA_0004"));
srcRows.push(makeSrc("jomilyn@example.com", "CERTIFIED ACCOUNTING SYSTEM AUDITOR", "Jomilyn", "HTTPS://DRIVE.GOOGLE.COM/OPEN?ID=XYZ12345678", "Pangilinan", "LPT", "Bachelor of Science in Accountancy", "Polytechnic University of the Philippines", "", "PHOTO_JOMI_ID_0004", "YES", "SIG_JOMI_0005"));
srcRows.push(makeSrc("maryjoyescala3@gmail.com", "CERTIFIED ACCOUNTING SYSTEM AUDITOR", "MARY JOY", "N/A", "TABARNILLA", "CSE Professional", "B.S. IN ACCOUNTANCY", "University of Santo Tomas", "", "1KUbfbVDtIeIAmRoMRKKvIfBSJktoKPzj", "YES", "https://drive.google.com/open?id=1El44ElkXCt6HI-QPsmbmi2wT__FZL94q"));
srcRows.push(makeSrc("failing@example.com", "CERTIFIED ACCOUNTING SYSTEM AUDITOR", "Paolo Miguel", "D.", "Bautista", "", "B.S. IN ACCOUNTANCY", "Adamson University", "", "PHOTO_FAIL_ID_0006", "YES", "SIG_FAIL_0006"));
books[REG_ID].sheets["SOURCE"] = new FakeSheet(books[REG_ID], "SOURCE", srcRows, 30);

const progHeader = ["FIRST NAME", "LAST NAME", "EMAIL ADDRESS", "GROUPS", "CERT NUMBER", "MANUAL 2X2", "MANUAL SIGNATURE"];
const pRows = [
  ["MAXENE FLOR", "ABOBO", "maxene@example.com", "CSA BATCH 18", "", "", ""],
  ["ALEXIS", "SANTOS", "alexis@example.com", "CSA BATCH 18", "", "", ""],
  ["CHARINALYN", "DELA CRUZ", "charina@example.com", "CSA BATCH 18", "", "", ""],
  ["JOMILYN", "PANGILINAN", "jomilyn@example.com", "CSA BATCH 18", "", "", ""],
  ["MARY JOY", "TABARNILLA", "maryjoyescala3@gmail.com", "CSA BATCH 18", "", "", ""],
  ["FAYE", "CORPUZ", "faye.real@example.com", "CSA BATCH 18", "", "", ""],
  ["PAOLO", "BAUTISTA", "failing@example.com", "CSA BATCH 18", "", "", ""],
  ["JUAN", "DELA CRUZ", "juan.other@example.com", "CSA BATCH 09", "", "", ""],
  ["NORMA", "REYES", "norma@example.com", "BATCH", "", "", ""]
];
books[MASTER_ID].sheets["PROGRAM"] = new FakeSheet(books[MASTER_ID], "PROGRAM", [progHeader].concat(pRows), 7);
const fbH = ["TITLE NAME", "FULL NAME", "PAGE STATUS", "PAGE ID", "LIVE URL", "EMAIL", "PROGRAM", "RESULT"];
const fbRows = [
  ["MAXENE FLOR O. ABOBO, CSA", "MAXENE FLOR O. ABOBO", "Published", "7000000000000000001", "https://www.acti-passers.com/p/maxene-flor-abobo-csa.html", "maxene@example.com", "CSA", ""],
  ["ALEXIS SANTOS, CSA", "ALEXIS SANTOS", "Published", "7000000000000000002", "https://www.acti-passers.com/p/alexis-santos-csa.html", "alexis@example.com", "CSA", ""],
  ["CHARINALYN DELA CRUZ, CSA", "CHARINALYN DELA CRUZ", "Published", "7000000000000000003", "https://www.acti-passers.com/p/charinalyn-dela-cruz-csa.html", "charina@example.com", "CSA", ""],
  ["JOMILYN PANGILINAN, CSA", "JOMILYN PANGILINAN", "Published", "7000000000000000004", "https://www.acti-passers.com/p/jomilyn-pangilinan-csa.html", "jomilyn@example.com", "CSA", ""],
  ["FAYE CORPUZ, CSA", "FAYE CORPUZ", "Published", "5312806388103000852", "https://www.acti-passers.com/p/faye-corpuz-csa.html", "faye.real@example.com", "CSA", ""],
  ["PAOLO BAUTISTA, CSA", "PAOLO BAUTISTA", "Published", "7000000000000000006", "https://www.acti-passers.com/p/paolo-bautista-csa.html", "failing@example.com", "CSA", ""]
];
books[MASTER_ID].sheets["FOR BLOGGER"] = new FakeSheet(books[MASTER_ID], "FOR BLOGGER", [fbH].concat(fbRows), 8);
books[MASTER_ID].sheets["SCHEDULE"] = new FakeSheet(books[MASTER_ID], "SCHEDULE", [["PROGRAM CODE","PROGRAM","BATCH","REGISTRATION UNTIL","REVIEW PERIOD","EXAM DATE","EXTENDED DATE","NOTE","EXTENDED BY"]], 9);

const s16H = ["NAME", "NAME + TITLE", "DRIVE LINK", "CERT. NO.", "GRADE", "PASSWORDD", "PAGE ID", "remarks", "", "colJ"];
const s16R = [];
for (let i = 0; i < 27; i++) {
  const cert = "26SA18D0" + (283 + i);
  const nm = i === 0 ? "MAXENE FLOR O. ABOBO" : (i === 1 ? "ALEXIS SANTOS" : (i === 2 ? "CHARINALYN DELA CRUZ" : (i === 3 ? "JOMILYN PANGILINAN" : "PASSER STUDENT " + (i+1))));
  s16R.push([nm, nm + ", CSA", i < 4 ? "https://drive.google.com/uc?export=view&id=" + (i === 0 ? "1TBLcN75tDuU_oqErpMh6kDiV60isdOij" : "PHOTO_SIXTEEN_" + i) : "", cert, (90 + i).toFixed(2) + "%", i === 0 ? "Abo283" : ("Pas" + (284 + i)), "", "", "CSA", ""]);
}
s16R.push(["MARY JOY ESCALA", "MARY JOY ESCALA, CSA", "", "26SA18D0310", "93.53%", "Esc310", "7503347554170772155", "", "CSA", ""]);
s16R.push(["", "", "", "26CA60D0994", "97.57%", "Aco994", "", "", "CAS", ""]);
books[UP16_ID].sheets["Sheet1"] = new FakeSheet(books[UP16_ID], "Sheet1", [s16H].concat(s16R), 10);
const V2_SETTINGS_ROWS = [["KEY", "VALUE", "NOTE"],
  ["BLOG_ID", "7849997954804289339", ""], ["BLOG_URL", "https://www.acti-passers.com", ""],
  ["INTAKE_SOURCE_ID", REG_ID, ""], ["INTAKE_TAB", "SOURCE", ""],
  ["INTAKE_MASTER_ID", MASTER_ID, ""], ["INTAKE_MASTER_PROGRAM_TAB", "PROGRAM", ""], ["INTAKE_MASTER_FB_TAB", "FOR BLOGGER", ""],
  ["UPDATES_SOURCE_ID", UP16_ID, ""], ["UPDATES_SOURCE_TAB", "Sheet1", ""],
  ["QR_FOLDER_ID", QR_ROOT_ID, ""], ["QR_SUBFOLDER_BY_BATCH", "YES", ""], ["QR_REPLACE_EXISTING", "OFF", ""],
  ["LOGO_URL", "", "Blank = never touch page logo (5L3LOXc stays)"], ["PASSWORD_MODE", "PRESERVE", ""],
  ["ACTIVE_PROGRAM", "CSA", ""], ["ACTIVE_BATCH", "CSA BATCH 18", ""], ["PAUSED", "NO", ""], ["PASSING_GRADE", "75", ""],
  ["NEW_PAGE_LOGO_URL", "https://i.imgur.com/5L3LOXc.png", ""],
  ["EMAIL_SENDER_NAME", "ACTI Board of Examination", ""], ["EMAIL_REPLY_TO", "examresults@acti.ph", ""]
];
books[V2_ID].sheets["SETTINGS"] = new FakeSheet(books[V2_ID], "SETTINGS", V2_SETTINGS_ROWS, 3);


const resTabs = {
  "RANK": [["RANK", "NAME", "GRADE", "RESULT"], [1, "JOMILYN PANGILINAN", "99.99%", "PASSED"], [2, "ALEXIS SANTOS", "10%", "FAILED"]],
  "QUIZ 1": [["NAME", "SCORE"], ["FAYE CORPUZ", "0"]],
  "PASSED": [["CERT NO.", "SCORE", "RESULT", "NAME", "GRADE", "EMAIL"], ["26SA18D0283", "91.5", "PASSED", "Maxene F. Abobo", "91.5", "maxene@example.com"]],
  "FAILED": [["EMAIL", "GRADE", "NAME", "CERT. NO.", "RESULT"], ["failing@example.com", "63.20%", "Paolo M. Bautista", "26SA18D0401", "FAILED"]]
};
Object.keys(resTabs).forEach(tn => { books[RES_SHEET_ID].sheets[tn] = new FakeSheet(books[RES_SHEET_ID], tn, resTabs[tn], 8); });

const BLOG_ID = "7849997954804289339";
const logoHtml = '<img id="certificationLogo" class="certification-logo" src="https://i.imgur.com/5L3LOXc.png" alt="Certification Logo" style="display: block;">';
function pageHtml(fullName, cert, grade, password, photoId, since, until) {
  const pUrl = photoId ? (String(photoId).startsWith("http") ? photoId : `https://lh3.googleusercontent.com/d/${photoId}=w1200`) : "https://lh3.googleusercontent.com/d/PHOTO_MAXENE_ID_0001=w1200";
  return `<div class="page-wrap"><img class="student-image" src="${pUrl}" alt="Student Image" style="width:100%; aspect-ratio:1200/630; object-fit:contain;" width="1200" height="630">
  ${logoHtml}
  <table>
  <tr><td>NAME:</td><td>${fullName}</td></tr>
  <tr><td>CERTIFICATION PROGRAM:</td><td>Certified Accounting System Auditor</td></tr>
  <tr><td>MEMBERSHIP NUMBER:</td><td>${cert}</td></tr>
  <tr><td>SINCE:</td><td>${since || "November 30, 2026"}</td></tr>
  <tr><td>VALID UNTIL:</td><td>${until || "November 30, 2028"}</td></tr>
  <tr><td>DATE OF MEMBERSHIP:</td><td>${since || "November 30, 2026"}</td></tr>
  <tr><td>FINAL GRADE:</td><td>${grade || "Updating…(%)"}</td></tr>
  </table><script>var correctPassword = "${password || "123123"}";</script></div>`;
}

const blogPages = {};
function addBlogPage(id, title, content, status, slug) {
  blogPages[id] = { id: String(id), title, content, status: status || "LIVE", url: `https://www.acti-passers.com/p/${slug || id}.html` };
}
addBlogPage("7000000000000000001", "MAXENE FLOR O. ABOBO, CSA", pageHtml("MAXENE FLOR O. ABOBO", "pending", "Updating…(%)", "123123", "PHOTO_MAXENE_ID_0001"), "LIVE", "maxene-flor-abobo-csa");
addBlogPage("7000000000000000002", "Alexis Santos, CSA", pageHtml("ALEXIS SANTOS", "pending", "", "KeepMe909", "PHOTO_ALEXIS_ID_0002"), "LIVE", "alexis-santos-csa");
addBlogPage("7000000000000000003", "CHARINALYN DELA CRUZ, CSA", pageHtml("CHARINALYN DELA CRUZ", "", "", "123123", ""), "LIVE", "charinalyn-dela-cruz-csa");
addBlogPage("7000000000000000004", "JOMILYN PANGILINAN, CSA", pageHtml("JOMILYN PANGILINAN", "", "", "123123", ""), "LIVE", "jomilyn-pangilinan-csa");
addBlogPage("7503347554170772155", "MARY JOY ESCALA, CSA", pageHtml("MAXENE FLOR O. ABOBO", "26SA18D0310", "93.53%", "Esc310", "1TBLcN75tDuU_oqErpMh6kDiV60isdOij"), "LIVE", "mary-joy-escala-csa");
addBlogPage("5312806388103000852", "FAYE CORPUZ, CSA", pageHtml("FAYE CORPUZ", "pending", "Updating…(%)", "123123", "PHOTO_FAYE_ID_09"), "LIVE", "faye-corpuz-csa");
addBlogPage("7000000000000000006", "Paolo Bautista, CSA", pageHtml("Paolo Bautista", "26SA18D0401", "63.20%", "Bau001", "PHOTO_FAIL_ID_0006"), "LIVE", "paolo-bautista-csa");
addBlogPage("7000000000000000099", "JUAN DELA CRUZ, CSA", pageHtml("JUAN DELA CRUZ", "26SA17D0999", "91%", "Del991", "PHOTO_JUAN_ID_09"), "LIVE", "juan-dela-cruz-csa");

const driveFiles = {};
function addDriveFolder(id, name, parentId) {
  driveFiles[id] = { id, name, mimeType: "application/vnd.google-apps.folder", parents: parentId ? [parentId] : ["root"], trashed: false, bytes: Buffer.alloc(0), webViewLink: "https://drive.google.com/drive/folders/" + id };
}
addDriveFolder(QR_ROOT_ID, "QR UPLOADING", "root");
addDriveFolder("FOLDER_CAS60_EXISTING", "CAS BATCH 60", QR_ROOT_ID);

function jsonResponse(status, obj, rawText) {
  const t = rawText !== undefined ? rawText : JSON.stringify(obj);
  return { getResponseCode: () => status, getContentText: () => t, getBytes: () => Array.from(Buffer.from(t)).map(b => b > 127 ? b - 256 : b) };
}
function parseMultipart(payloadArr, contentType) {
  const m = /boundary=([^\s;]+)/i.exec(contentType || "");
  const b = m ? m[1] : "";
  const buf = Buffer.from(payloadArr.map(x => x & 255));
  const s = buf.toString("latin1");
  const chunks = s.split("--" + b).filter(c => c.includes("\r\n\r\n"));
  return chunks.map(part => {
    const idx = part.indexOf("\r\n\r\n");
    return { head: part.slice(0, idx), bodyLatin: part.slice(idx + 4).replace(/\r\n$/, "") };
  });
}
let uuidCounter = 1;

function fakeFetch(url, opts) {
  opts = opts || {};
  const method = String(opts.method || "GET").toUpperCase();
  const u = new URL(url);

  if (u.hostname === "www.googleapis.com" && u.pathname.startsWith("/blogger/v3/")) {
    const rel = u.pathname.slice("/blogger/v3".length);
    if (!String((opts.headers || {})["Authorization"] || "").startsWith("Bearer ")) return jsonResponse(401, { error: { message: "No OAuth bearer token" } });
    if (method === "GET" && rel === `/blogs/${BLOG_ID}`) { counters.bloggerGet++; return jsonResponse(200, { id: BLOG_ID, name: "ACTI Passers", url: "https://www.acti-passers.com" }); }
    if (method === "GET" && rel === `/blogs/${BLOG_ID}/pages`) {
      counters.bloggerGet++;
      if (u.searchParams.get("view") === "ADMIN" && u.searchParams.get("maxResults") === "1" && !u.searchParams.getAll("status").length) return jsonResponse(200, { items: [{ id: "7000000000000000001" }], nextPageToken: null });
      const statuses = u.searchParams.getAll("status").map(s => s.toUpperCase());
      const want = statuses.length ? statuses : ["LIVE"];
      const pTok = Number(u.searchParams.get("pageToken") || "0");
      const allL = Object.values(blogPages).filter(p => want.includes(String(p.status).toUpperCase()));
      const pageSize = 40;
      const slice = allL.slice(pTok, pTok + pageSize);
      return jsonResponse(200, { items: slice.map(p => ({ id: p.id, title: p.title, url: p.url, status: p.status })), nextPageToken: (pTok + pageSize < allL.length) ? String(pTok + pageSize) : undefined });
    }
    let mId = new RegExp("^/blogs/" + BLOG_ID + "/pages/(\\d+)$").exec(rel);
    if (method === "GET" && mId) {
      counters.bloggerGet++;
      const p = blogPages[mId[1]];
      if (!p || p.status === "TRASH_DELETED" || p.status === "TRASH_BLOGGER") return jsonResponse(404, { error: { message: "Page not found" } });
      return jsonResponse(200, Object.assign({}, p));
    }
    if (method === "POST" && rel === `/blogs/${BLOG_ID}/pages`) {
      if (opts.muteHttpExceptions !== true) throw new Error("Blogger POST insert missing muteHttpExceptions:true");
      const body = JSON.parse(opts.payload);
      if ("url" in body || "id" in body) throw new Error("Blogger insert body must be {title, content} only");
      const isDraft = u.searchParams.get("isDraft") === "true";
      const newId = String(8000000000000000000n + BigInt(++uuidCounter));
      const slug = body.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 45);
      blogPages[newId] = { id: newId, title: body.title, content: body.content, status: isDraft ? "DRAFT" : "LIVE", url: "https://www.acti-passers.com/p/" + slug + (isDraft ? "-draft" : "") + ".html" };
      counters.bloggerPostInsert++;
      sideEffects.push({ type: "blogger.insert", isDraft, id: newId });
      return jsonResponse(200, blogPages[newId]);
    }
    if (method === "PUT" && mId) {
      if (opts.muteHttpExceptions !== true) throw new Error("Blogger PUT missing muteHttpExceptions:true");
      const body = JSON.parse(opts.payload || "{}");
      if (Object.keys(body).some(k => k !== "title" && k !== "content")) throw new Error("Blogger PUT body had forbidden keys (only {title, content} allowed!): " + Object.keys(body).join(","));
      if (u.searchParams.get("publish") !== "false") throw new Error("PUT called without ?publish=false!");
      const p = blogPages[mId[1]];
      if (!p) return jsonResponse(404, { error: { message: "Page not found" } });
      p.content = body.content; p.title = body.title;
      counters.bloggerPut++;
      sideEffects.push({ type: "blogger.put", pageId: p.id, publishParam: u.searchParams.get("publish") });
      return jsonResponse(200, Object.assign({}, p));
    }
    if (method === "DELETE" && mId) {
      const p = blogPages[mId[1]];
      if (!p) return jsonResponse(404, { error: { message: "Page not found" } });
      const useTrash = u.searchParams.get("useTrash");
      if (p.status === "LIVE" && useTrash !== "true") throw new Error("LIVE PAGE HARD DELETE ATTEMPTED WITHOUT useTrash=true!");
      sideEffects.push({ type: "blogger.delete", pageId: p.id, isDraft: p.status === "DRAFT", useTrash });
      p.status = (useTrash === "true" && p.status === "LIVE") ? "TRASH_BLOGGER" : "TRASH_DELETED";
      counters.bloggerDelete++;
      return jsonResponse(200, {});
    }
  }

  if (u.hostname === "www.googleapis.com" && (u.pathname.startsWith("/drive/v3/") || u.pathname.startsWith("/upload/drive/v3/"))) {
    if (!String((opts.headers || {})["Authorization"] || "").startsWith("Bearer ")) return jsonResponse(401, { error: { message: "unauthorized" } });

    if ((method === "POST" || method === "PATCH") && u.pathname.startsWith("/upload/drive/v3/files")) {
      const parts = parseMultipart(opts.payload, (opts.headers || {})["Content-Type"] || (opts.headers || {})["content-type"]);
      if (parts.length < 2) throw new Error("driveUploadBytes multipart parse failed — got " + parts.length + " parts (boundary mismatch or payload type wrong!)");
      const meta = JSON.parse(parts[0].bodyLatin);
      const bytes = Buffer.from(parts[1].bodyLatin, "latin1");
      const existingId = method === "PATCH" ? u.pathname.slice("/upload/drive/v3/files/".length) : null;
      if (existingId) {
        const ex = driveFiles[existingId];
        if (!ex) return jsonResponse(404, { error: { message: "No Drive file " + existingId } });
        ex.bytes = bytes;
        if (meta.name) ex.name = meta.name;
        if (meta.description !== undefined) ex.description = meta.description;
        sideEffects.push({ type: "drive.updateFileBytes", id: ex.id, name: ex.name, len: bytes.length });
        return jsonResponse(200, { id: ex.id, name: ex.name, webViewLink: ex.webViewLink, description: ex.description || "" });
      }
      const fid = "drvfile_" + (++uuidCounter);
      driveFiles[fid] = { id: fid, name: meta.name, mimeType: meta.mimeType || "application/octet-stream", parents: meta.parents || ["root"], description: meta.description || "", trashed: false, bytes, webViewLink: "https://drive.google.com/file/d/" + fid + "/view" };
      sideEffects.push({ type: "drive.createFile", id: fid, name: meta.name, folder: (meta.parents || [])[0], mime: driveFiles[fid].mimeType, bytesLen: bytes.length });
      return jsonResponse(200, { id: fid, name: meta.name, webViewLink: driveFiles[fid].webViewLink, description: driveFiles[fid].description });
    }
    if (u.pathname === "/drive/v3/files" && method === "POST") {
      const meta = JSON.parse(opts.payload || "{}");
      if (meta.mimeType === "application/vnd.google-apps.folder") {
        const fid = "folder_" + (++uuidCounter);
        addDriveFolder(fid, meta.name, (meta.parents || ["root"])[0]);
        sideEffects.push({ type: "drive.createFolder", id: fid, name: meta.name, parent: (meta.parents || ["root"])[0] });
        return jsonResponse(200, { id: fid, name: meta.name, webViewLink: driveFiles[fid].webViewLink });
      }
      // Simple media upload or JSON create fallback:
      const fid = "drvfile_" + (++uuidCounter);
      driveFiles[fid] = { id: fid, name: meta.name, mimeType: meta.mimeType, parents: meta.parents || ["root"], description: meta.description || "", trashed: false, bytes: opts.payload ? Buffer.from(opts.payload) : Buffer.alloc(0), webViewLink: "https://drive.google.com/file/d/" + fid + "/view" };
      return jsonResponse(200, { id: fid, name: meta.name, webViewLink: driveFiles[fid].webViewLink });
    }
    if (u.pathname === "/drive/v3/files" && method === "GET") {
      const q = u.searchParams.get("q") || "";
      const mPar = /'([^']+)' in parents/.exec(q);
      const mName = /name\s*=\s*'([^']*)'/.exec(q);
      let list = Object.values(driveFiles).filter(f => !f.trashed);
      if (mPar) list = list.filter(f => (f.parents || []).indexOf(mPar[1]) >= 0);
      if (mName) list = list.filter(f => f.name === mName[1]);
      if (/mimeType/.test(q) && /folder/.test(q)) list = list.filter(f => f.mimeType === "application/vnd.google-apps.folder");
      return jsonResponse(200, { files: list.map(f => ({ id: f.id, name: f.name, mimeType: f.mimeType, description: f.description, webViewLink: f.webViewLink })) });
    }
    if (u.pathname.endsWith("/permissions")) return jsonResponse(200, { id: "perm_" + (++uuidCounter) });
    const fm = /^\/drive\/v3\/files\/([^\/]+)(\?.*)?$/.exec(u.pathname + (u.search || ""));
    if (fm) {
      const f = driveFiles[fm[1]];
      if (!f) return jsonResponse(404, { error: { message: "File not found" } });
      if (method === "PATCH") {
        const b = JSON.parse(opts.payload || "{}");
        if (b.trashed === true) sideEffects.push({ type: "drive.trash", id: f.id, name: f.name });
        f.trashed = b.trashed === true;
        return jsonResponse(200, { id: f.id, trashed: f.trashed });
      }
      return jsonResponse(200, { id: f.id, name: f.name, trashed: f.trashed, description: f.description || "", mimeType: f.mimeType });
    }
  }
  throw new Error("Unhandled mock fetch: " + method + " " + url);
}

const ZIP_BRIDGE_PY = `
import sys, json, zipfile, io
data = json.loads(sys.stdin.read())
if data["mode"] == "zip":
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for item in data["entries"]:
            z.writestr(item["name"], bytes([(b+256)%256 for b in item["bytes"]]))
    sys.stdout.write(json.dumps({"bytes": [b if b < 128 else b-256 for b in buf.getvalue()]}))
else:
    buf = io.BytesIO(bytes([(b+256)%256 for b in data["bytes"]]))
    out = []
    with zipfile.ZipFile(buf, "r") as z:
        for n in z.namelist():
            raw = z.read(n)
            out.append({"name": n, "bytes": [b if b < 128 else b-256 for b in raw]})
    sys.stdout.write(json.dumps(out))
`;
const XML_TO_JSON_PY = `
import sys, json, xml.etree.ElementTree as ET
root = ET.fromstring(sys.stdin.read())
def conv(el):
    tag = el.tag.split('}')[-1]
    return {"name": tag, "text": el.text or "", "attrs": {k.split('}')[-1]: v for k,v in el.attrib.items()}, "children": [conv(c) for c in list(el)]}
sys.stdout.write(json.dumps(conv(root)))
`;
function toSignedByteArray(buf) { return Array.from(buf).map(b => b > 127 ? b - 256 : b); }
function unsignedByteArray(arr) { return arr.map(b => b & 255); }
function makeElFromJ(o) {
  const kids = o.children.map(makeElFromJ);
  const attrs = Object.keys(o.attrs).map(k => ({ getName: () => k, getValue: () => o.attrs[k] }));
  return { getName: () => o.name, getText: () => o.text || "", getAttributes: () => attrs, getChildren: () => kids };
}

const propStore = {};
const mailsSent = [];
const sandbox = {
  console: { log: (...a) => {}, error: (...a) => {} },
  Logger: { log: () => {} },
  Session: { getEffectiveUser: () => ({ getEmail: () => "management@actinst.com" }), getActiveUser: () => ({ getEmail: () => "management@actinst.com" }) },
  SpreadsheetApp: {
    openById(id) {
      if (books[id]) return books[id];
      throw new Error("SpreadsheetApp.openById not allowed for unknown id in mock: " + id);
    },
    getUi() {
      return { ButtonSet: { OK: 1 }, alert: () => {}, createMenu: () => ({ addItem() { return this; }, addSeparator() { return this; }, addToUi() { return this; } }) };
    },
    flush() {},
    getActiveSpreadsheet() { throw new Error('FORBIDDEN getActiveSpreadsheet() called at runtime!'); },
    getActiveSheet() { throw new Error('FORBIDDEN getActiveSheet() called at runtime!'); }
  },
  DriveApp: {
    getFolderById(id) {
      const f = driveFiles[id];
      if (!f || f.mimeType !== "application/vnd.google-apps.folder") throw new Error("Folder not found in mock Drive: " + id);
      return { getName: () => f.name, getId: () => f.id };
    },
    getFileById(id) {
      const f = driveFiles[id];
      if (!f || f.trashed) throw new Error("Drive file not found in mock Drive: " + id);
      return {
        getName: () => f.name,
        getMimeType: () => f.mimeType,
        getBlob: () => ({ getBytes: () => toSignedByteArray(f.bytes), getDataAsString: () => f.bytes.toString("utf8") })
      };
    }
  },
  UrlFetchApp: { fetch: fakeFetch },
  MailApp: {
    getRemainingDailyQuota: () => 1487,
    sendEmail: (to, subject, body, opts) => {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error("Invalid email recipient: " + to);
      mailsSent.push({ to, subject, body, opts }); counters.mailSent++;
    }
  },
  PropertiesService: {
    getScriptProperties() {
      return {
        getProperty(k) { return Object.prototype.hasOwnProperty.call(propStore, k) ? propStore[k] : null; },
        setProperty(k, v) { propStore[k] = String(v); return this; },
        deleteProperty(k) { delete propStore[k]; }
      };
    }
  },
  ScriptApp: { getOAuthToken: () => "mock-gs-deployer-oauth-token-bearer-xyz" },
  Utilities: {
    getUuid: () => `00000000-0000-4000-8000-${String(++uuidCounter).padStart(12, "0")}`,
    formatDate(d, tz, fmt) {
      const dt = new Date(d.getTime() + (tz === "Asia/Manila" ? 8 * 3600 * 1000 : 0));
      const Y = dt.getUTCFullYear(), M = String(dt.getUTCMonth() + 1).padStart(2, "0"), D = String(dt.getUTCDate()).padStart(2, "0"), h = String(dt.getUTCHours()).padStart(2, "0"), m = String(dt.getUTCMinutes()).padStart(2, "0"), s = String(dt.getUTCSeconds()).padStart(2, "0");
      if (fmt === "yyyy-MM-dd") return `${Y}-${M}-${D}`;
      if (fmt === "yyyy-MM-dd HH:mm:ss") return `${Y}-${M}-${D} ${h}:${m}:${s}`;
      if (fmt === "yyyyMMdd-HHmmss") return `${Y}${M}${D}-${h}${m}${s}`;
      return `${Y}-${M}-${D} ${h}:${m}`;
    },
    computeDigest(alg, str) { return toSignedByteArray(crypto.createHash("sha256").update(String(str), "utf8").digest()); },
    newBlob(data, mime, name) {
      let buf;
      if (typeof data === "string") buf = Buffer.from(data, "utf8");
      else if (Array.isArray(data)) buf = Buffer.from(data.map(x => x & 255));
      else if (Buffer.isBuffer(data)) buf = data;
      else buf = Buffer.from(data);
      return {
        _b: buf, _name: name || "blob", _mime: mime || "application/octet-stream",
        getBytes() { return toSignedByteArray(this._b); },
        getDataAsString() { return this._b.toString("utf8"); },
        getName() { return this._name; }, setName(n) { this._name = n; return this; },
        getContentType() { return this._mime; }, setContentType(m) { this._mime = m; return this; }
      };
    },
    base64Encode(bytesArr) { return Buffer.from(unsignedByteArray(bytesArr)).toString("base64"); },
    base64Decode(b64) { return toSignedByteArray(Buffer.from(b64, "base64")); },
    base64EncodeWebSafe(bytesArr) { return Buffer.from(unsignedByteArray(bytesArr)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_"); },
    zip(blobs, name) {
      const entries = blobs.map(b => ({ name: b.getName(), bytes: b.getBytes() }));
      const out = JSON.parse(execFileSync("python3", ["-c", ZIP_BRIDGE_PY], { input: JSON.stringify({ mode: "zip", entries }), encoding: "utf8", maxBuffer: 50 * 1024 * 1024 }));
      return this.newBlob(out.bytes, "application/zip", name || "export.zip");
    },
    unzip(blob) {
      const rawBytes = blob.getBytes();
      const out = JSON.parse(execFileSync("python3", ["-c", ZIP_BRIDGE_PY], { input: JSON.stringify({ mode: "unzip", bytes: rawBytes }), encoding: "utf8", maxBuffer: 50 * 1024 * 1024 }));
      return out.map(e => sandbox.Utilities.newBlob(e.bytes, "application/xml", e.name));
    }
  },
  XmlService: {
    parse(xmlText) {
      const j = JSON.parse(execFileSync("python3", ["-c", XML_TO_JSON_PY], { input: String(xmlText), encoding: "utf8", maxBuffer: 50 * 1024 * 1024 }));
      const el = makeElFromJ(j);
      return { getRootElement: () => el };
    }
  },
  ContentService: {
    MimeType: { JSON: "application/json", TEXT: "text/plain" },
    createTextOutput(s) { return { _s: s, setMimeType() { return this; }, getContent() { return this._s; } }; }
  }
};

const cacheMap = new Map();
sandbox.CacheService = {
  getScriptCache() {
    return {
      put(k, v, ttl) { cacheMap.set(String(k), String(v)); },
      get(k) { return cacheMap.has(String(k)) ? cacheMap.get(String(k)) : null; },
      remove(k) { cacheMap.delete(String(k)); },
      removeAll(keys) { (keys || []).forEach(k => cacheMap.delete(String(k))); }
    };
  }
};
sandbox.Utilities.DigestAlgorithm = { SHA_256: "SHA_256" };
sandbox.Utilities.Charset = { UTF_8: "UTF_8" };
vm.createContext(sandbox);
vm.runInContext(CODE, sandbox, { filename: "Code.gs" });

function doRun() {
  assert(sandbox.CFG.V2_SS_ID === V2_ID, "CFG.V2_SS_ID locks to ACTI BLOGGER V2");
  
  for (const k of Object.keys(sandbox.BV2_ACTIONS)) assert(typeof sandbox.BV2_ACTIONS[k] === "function", "BV2_ACTIONS `" + k + "` is a function");
  console.log("PASS 0: Global config, no getActiveSpreadsheet, all", Object.keys(sandbox.BV2_ACTIONS).length, "BV2_ACTIONS mapped to real functions");

  const r0 = sandbox.doPost({ postData: { contents: JSON.stringify({ action: "options", token: "" }) } });
  assert(JSON.parse(r0.getContent()).needsSecretSetup === true, "doPost requires `BV2_API_SECRET` secret token setup");
  const token = sandbox.setupWebToken();
  assert(!!token && token.length > 30, "`setupWebToken` generates and saves a strong Web App secret token");

  function callApi(action, extra) {
    const resp = sandbox.doPost({ postData: { contents: JSON.stringify(Object.assign({ action, token }, extra || {})) } });
    return JSON.parse(resp.getContent());
  }
  function okCall(action, extra) {
    const r = callApi(action, extra);
    if (!r.ok) throw new Error(`API ${action} failed: ${r.error}\n${r.detail || ""}`);
    return r;
  }
  function runChunked(action, params) {
    let cur = undefined, r = null, loops = 0;
    do {
      r = callApi(action, Object.assign({}, params, { cursor: cur }));
      if (!r.ok) throw new Error(`${action} chunk failed: ${r.error}\n${r.detail || ""}`);
      cur = r.nextCursor !== undefined && r.nextCursor !== null ? r.nextCursor : (r.cursor || null);
      loops++;
      if (loops > 40) throw new Error(`${action} did not finish in 40 cursor calls! Last: ${JSON.stringify(r).slice(0,400)}`);
    } while (!r.done);
    return r;
  }

  okCall("setupTabs"); okCall("loadRefs");
  // Seed SETTINGS in mock (since loadRefs/setupTabs didn't put custom values on live V2 — verify defaults merge from settingsMap works):
  console.log("   DEFAULTS check: PASSING_GRADE=" + sandbox.sVal(sandbox.settingsMap(), "PASSING_GRADE") + ", ACTIVE_PROGRAM=" + sandbox.sVal(sandbox.settingsMap(), "ACTIVE_PROGRAM") + ", QR_FOLDER_ID=" + sandbox.sVal(sandbox.settingsMap(), "QR_FOLDER_ID"));

  const rSync = okCall("syncSource");
  console.log("PASS 1: syncSource summary =", JSON.stringify(rSync.summary), "| groups =", Object.keys(rSync.groupCounts || {}).join(", "));
  assert(rSync.summary.sourceRowsMirrored === 6, "`SOURCE` mirrors 6 student email rows from `1Yzru0` (`SOURCE`) and skips row-2 legend");
  assert((rSync.groupCounts["CSA BATCH 18"] || 0) === 7, "`PROGRAM` (`GROUPS` col D) mirrored 7 `CSA BATCH 18` students from `INTAKE_MASTER_ID` (`18Rk`) because `1Yzru0` has NO `PROGRAM` tab");
  assert(writeCallsOnExternal.length === 0, "ZERO writes to external spreadsheets after Sync SOURCE");

  // Fill V2 SCHEDULE manually (safe: SCHEDULE is ON V2 workbook itself, NOT external!):
  const realToday = sandbox.todayManila();
  const examD = new Date(realToday.getTime() + 2 * 86400000);
  const examDStr = sandbox.Utilities.formatDate(new Date(examD.getUTCFullYear(), examD.getUTCMonth(), examD.getUTCDate(), 12, 0, 0), "Asia/Manila", "yyyy-MM-dd");
  const schSh = books[V2_ID].getSheetByName("SCHEDULE");
  schSh.getRange(2, 1, 1, 9).setValues([["CSA", "Certified Accounting System Auditor", "CSA BATCH 18", "", "", examDStr, "", "", ""]]);
  schSh.getRange(3, 1, 1, 9).setValues([["CSA", "Certified Accounting System Auditor", "CSA BATCH 09", "", "", "2029-05-10", "", "", ""]]);

  const rMaps = okCall("refreshMaps");
  assert(rMaps.summary.reviewRows > 0, "refreshMaps put non-exact school/course in `maps` for REVIEW (`reviewRows` = " + rMaps.summary.reviewRows + ")");
  const mapsSh = books[V2_ID].getSheetByName("maps");
  const mVals = mapsSh.getRange(2, 1, mapsSh.getLastRow() - 1, 6).getDisplayValues();
  const unknownRow = mVals.find(r => r[0] === "SCHOOL" && r[1] === "Unknown Local College Inc");
  assert(!!unknownRow && unknownRow[4] === "REVIEW", "Unknown school stays `STATUS = REVIEW` until user approves in `maps` col F (`APPROVED VALUE`)");

  okCall("previewPoster", { group: "CSA BATCH 18" });
  okCall("buildPoster", { group: "CSA BATCH 18" });
  const fpSh = books[V2_ID].getSheetByName("FOR POSTER");
  const fpHdr = fpSh.getRange(1, 1, 1, 18).getDisplayValues()[0];
  assert(fpHdr[0] === "SOURCE EMAIL" && fpHdr[16] === "RESULT" && fpHdr[17] === "", "`FOR POSTER` has exact 17 cols A–Q ending in `RESULT` at col Q (col R untouched/blank)");
  const fpRows = fpSh.getRange(2, 1, Math.max(1, fpSh.getLastRow() - 1), 17).getDisplayValues();
  assert(fpRows.every(r => !/SIGNATURE/i.test(r[11])), "`SIGNATURE` never appears in `FOR POSTER` REMARKS (col L index 11)");
  const alexP = fpRows.find(r => /SANTOS/.test(r[3] + r[4] + r[1]));
  console.log("   Sample poster rows first 5:", JSON.stringify(fpRows.slice(0, 2)));
  okCall("buildThisWeek", { days: 10 });
  const twSh = books[V2_ID].getSheetByName("FOR POSTER (THIS WEEK)");
  const twHdr = twSh.getRange(1, 1, 1, 17).getDisplayValues()[0];
  assert(twHdr[15] === "WEEK" && twHdr[16] === "", "`FOR POSTER (THIS WEEK)` is EXACTLY 16 columns A–P (ends at `WEEK` col P index 15; col Q blank!)");
  const twRows = twSh.getRange(2, 1, Math.max(1, twSh.getLastRow() - 1), 16).getDisplayValues().filter(r => r.some(Boolean));
  assert(twRows.length >= 1, "This Week tab has rows from V2 `SCHEDULE` EXAM DATE `" + examDStr + "` (sample: " + JSON.stringify(twRows[0].slice(0, 8)) + ")");

  okCall("previewForBloggerList", { group: "CSA BATCH 18" });
  okCall("applyForBloggerList", { group: "CSA BATCH 18" });
  const stSh = books[V2_ID].getSheetByName("STUDENTS");
  let stVals = stSh.getRange(2, 1, stSh.getLastRow() - 1, 33).getDisplayValues();
  console.log("PASS 2: Phase 1 + FOR BLOGGER list built STUDENTS count =", stVals.length, "| names =", stVals.map(r => r[4] + "[" + r[6] + "]").join(" | "));

  runChunked("syncPages", { group: "CSA BATCH 18" });
  stVals = stSh.getRange(2, 1, stSh.getLastRow() - 1, 33).getDisplayValues();
  const findSt = (em) => stVals.find(r => r[0] === em);
  assert(findSt("maxene@example.com") && findSt("maxene@example.com")[17] === "7000000000000000001", "Abobo PAGE ID linked from `18Rk` `FOR BLOGGER` hints onto V2 `STUDENTS` col R (`" + findSt("maxene@example.com")[17] + "`)");
  assert(findSt("alexis@example.com")[17] === "7000000000000000002" && findSt("charina@example.com")[17] === "7000000000000000003", "Alexis & Charina PAGE IDs linked in `STUDENTS`");
  console.log("   Mary Joy STUDENTS row (pageId/status/result):", findSt("maryjoyescala3@gmail.com").slice(16, 26));

  // Preview Create Pages (DRAFT) for `program: "CSA"`:
  const prevCP = okCall("previewCreatePages", { program: "CSA", group: "ALL" });
  assert(prevCP.summary.willCreate >= 1 && prevCP.summary.alreadyHavePageSkip > 0, "previewCreatePages finds `willCreate` >= 1 (Juan dela Cruz / students without page) and skips `alreadyHavePageSkip` > 0! Actual summary: " + JSON.stringify(prevCP.summary));

  // Test HELD safety (`FROM CONSENT` missing): set Consent = "NO" on Charina row in V2 STUDENTS and clear her pageId temporarily?
  // Charina already has a pageId (`7000000000000000003`), so she is in alreadyHas. Instead let's verify `createPages` DRAFT creates ONLY those still without pageId:
  const cpPrevBeforeInsert = counters.bloggerPostInsert;
  const cpRun = runChunked("createPages", { group: "ALL", program: "CSA", mode: "DRAFT", allowConsentOverride: false });
  assert(cpRun.summary.newlyCreatedPages === prevCP.summary.willCreate, "createPages DRAFT created exact `willCreate` count (" + cpRun.summary.newlyCreatedPages + " vs " + prevCP.summary.willCreate + `) — ` + JSON.stringify(cpRun.summary));
  const blogDrafts = Object.values(blogPages).filter(p => p.status === "DRAFT");
  assert(blogDrafts.length === cpRun.summary.newlyCreatedPages, "Blogger received DRAFT inserts (`?isDraft=true` → `status === DRAFT`), and zero `FOR UPDATE` LIVE pages created!");
  const insertsNoUrl = sideEffects.filter(e => e.type === "blogger.insert");
  assert(insertsNoUrl.length === cpRun.summary.newlyCreatedPages && blogDrafts.every(b => b.content.includes("student-image")), "New pages built from template with `.student-image` and logo (`5L3LOXc.png` for new pages)!");

  // Phase 3 QR (LAHAT with page, even without PASSED result!):
  const prevQr = okCall("previewQr", { group: "CSA BATCH 18" });
  const qrR = runChunked("createQr", { group: "CSA BATCH 18" });
  const qrPngs = Object.values(driveFiles).filter(f => f.mimeType === "image/png" && !f.trashed);
  console.log("PASS 3: QR preview summary =", JSON.stringify(prevQr.summary));
  console.log("       QR create summary =", JSON.stringify(qrR.summary), "| PNGs on Drive =", qrPngs.length, "| links[0] =", JSON.stringify(qrR.links[0]));
  assert(qrPngs.length >= 5, "QR images physically uploaded to Drive `QR UPLOADING` (count=" + qrPngs.length + ") for ALL students with pages (not just passers — sa punto na ito ay 0 pa lang ang may `RESULT = PASSED` sa `CSA BATCH 18`!)");
  assert(qrR.links.some(l => l.url.indexOf(QR_ROOT_ID) >= 0), "`createQr` result includes clickable link to `QR UPLOADING` Drive folder (`135kJ6...`)!");
  // QR non-overwrite & filename check:
  assert(qrPngs.every(f => /\.png$/.test(f.name)), "All saved QR file names end with `.png` (`" + qrPngs.map(f => f.name).slice(0, 6).join(", ") + "`)");

  // Python validate PNG CRC + ZLIB stored-block decompress:
  const TMP_D = require("path").join(require("os").tmpdir(), "bv2-engine-verify"); fs.mkdirSync(TMP_D, { recursive: true }); const PNG_PATH = require("path").join(TMP_D, "sample_acti_qr.png"); fs.writeFileSync(PNG_PATH, qrPngs[0].bytes);
  const pngOut = execFileSync("python3", [require("path").join(__dirname, "check_png.py"), PNG_PATH], { encoding: "utf8" });
console.log("   " + pngOut.trim());

  // Phase 4 Results Import (Google Sheet link with RANK poison tab + .xlsx sparse test):
  const prevR = okCall("previewResultsLink", { link: "https://docs.google.com/spreadsheets/d/" + RES_SHEET_ID + "/edit", program: "CSA", mode: "passers" });
  assert(prevR.summary.passersFromFile === 1 && prevR.summary.failuresFromFile === 1, "Results parser from Google Sheet URL reads `PASSED` & `FAILED` by header names only (passersFromFile=" + prevR.summary.passersFromFile + ", failuresFromFile=" + prevR.summary.failuresFromFile + "); RANK poison tab ignored!");
  okCall("importResultsLink", { link: "https://docs.google.com/spreadsheets/d/" + RES_SHEET_ID + "/edit", program: "CSA", mode: "passers" });
  stVals = stSh.getRange(2, 1, stSh.getLastRow() - 1, 33).getDisplayValues();
  const mxR = stVals.find(r => r[0] === "maxene@example.com");
  assert(mxR[24] === "PASSED" && mxR[25] === "91.50%" && mxR[26] === "26SA18D0283", `Maxene RESULT=PASSED, GRADE=91.50% ("91.5" properly formatted as percentage!), CERT NO.="26SA18D0283" at col AA (idx 26) — actual RESULT=` + mxR[24] + " GRADE=" + mxR[25] + " CERT=" + mxR[26]);
  const paR = stVals.find(r => r[0] === "failing@example.com");
  assert(paR[24] === "FAILED", "Paolo explicitly on `FAILED` tab -> `RESULT = FAILED` on STUDENTS");
  const alR = stVals.find(r => r[0] === "alexis@example.com");
  assert(alR[24] === "" || alR[24] !== "FAILED", "Alexis (10% FAILED on RANK tab only) NOT marked FAILED by RANK tab!");
  assert(stVals.find(r => r[0] === "faye.real@example.com")[24] !== "FAILED", "Faye Corpuz (`faye.real@example.com`) — NOT in results file — is NOT marked FAILED (`passers` default absence-safe rule!)");

  // `all` mode without typed `ALL` refuses to overwrite absences:
  const badAll = callApi("importResultsLink", { link: "https://docs.google.com/spreadsheets/d/" + RES_SHEET_ID + "/edit", program: "CSA", mode: "all" });
  assert(badAll.ok === false && badAll.needConfirmText === true, "`mode: 'all'` requires `confirmAllText: 'ALL'` before marking absent students `FAILED`!");
  // Restore default preview state check — do NOT run `all` import (we want Faye safe for later tests).

  const XLSX_MAKER_PY = `
import zipfile, sys
out_path = sys.argv[1]
ss = ["Email", "RESULT", "GRADE", "CERT NO.", "alexis@example.com", "PASSED", "94.25", "26SA18D0501"]
ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Exam Scores" sheetId="1" r:id="rId1"/></sheets></workbook>'
wbr = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
wss = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="8" uniqueCount="8">' + ''.join('<si><t>' + s + '</t></si>' for s in ss) + '</sst>'
sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="D1" t="s"><v>3</v></c><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>GRADE</t></is></c></row><row r="2"><c r="D2" t="s"><v>7</v></c><c r="A2" t="s"><v>4</v></c><c r="B2" t="inlineStr"><is><t>PASSED</t></is></c><c r="C2" t="s"><v>6</v></c></row></sheetData></worksheet>'
with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", ct); z.writestr("_rels/.rels", rels); z.writestr("xl/workbook.xml", wb)
    z.writestr("xl/_rels/workbook.xml.rels", wbr); z.writestr("xl/sharedStrings.xml", wss); z.writestr("xl/worksheets/sheet1.xml", sheet)
`;
  const SPARSE_XLSX = require("path").join(TMP_D, "sparse_test.xlsx"); execFileSync("python3", ["-c", XLSX_MAKER_PY, SPARSE_XLSX]);
  driveFiles["DRV_XLSX_IMPORT_1"] = { id: "DRV_XLSX_IMPORT_1", name: "scores.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", parents: ["root"], trashed: false, bytes: fs.readFileSync(SPARSE_XLSX), description: "", webViewLink: "https://drive.google.com/file/d/DRV_XLSX_IMPORT_1/view" };
  const rPrevXlsx = callApi("previewResultsLink", { link: "https://drive.google.com/file/d/DRV_XLSX_IMPORT_1/view", program: "CSA", mode: "passers" });
  assert(rPrevXlsx.ok === true && rPrevXlsx.summary.passersFromFile === 1, ".xlsx sparse-cell + out-of-order headers parsed via `Utilities.unzip` + `XmlService`: " + (rPrevXlsx.error || JSON.stringify(rPrevXlsx.summary)));
  assert(rPrevXlsx.rows.some(r => r.join(" ").indexOf("94.25") >= 0), ".xlsx GRADE read & formatted (`94.25%`): " + JSON.stringify(rPrevXlsx.rows));

  // Phase 4 Blogger Updates (16ZF) — TEST A: default `allowStuPhotoFallback` OFF (Mary Joy's reg 2X2 `1KUb...` must NOT be put on her page!), reg name default:
  const buPrev = runChunked("previewBloggerUpdates", { source: "16ZF", program: "CSA", nameSource: "reg" });
  assert(buPrev.summary.skippedBlankNameOn16zf === 1, "16ZF blank-NAME row 30 (`26CA60D0994`) skipped and reported (`skippedBlankNameOn16zf=1`)! Other-program skipped = " + buPrev.summary.skippedOtherProgramOn16zf);
  const mjBeforeBU = blogPages["7503347554170772155"].content;
  assert(mjBeforeBU.indexOf("MAXENE FLOR O. ABOBO") >= 0, "Sanity before BU: Mary Joy's page currently has inner NAME `MAXENE FLOR O. ABOBO` (as user reported!)");
  const buApp = runChunked("applyBloggerUpdates", { source: "16ZF", program: "CSA" }); // Note: Preview lock forced for `program`? Check BU lock checks `lkChk.src === src` only!
  console.log("PASS 4 Blogger Updates on 16ZF (fallback OFF, reg name):", JSON.stringify(buApp.summary));
  const mjP = blogPages["7503347554170772155"], mjF = sandbox.readPageFields(mjP.content);
  console.log("   Mary Joy after default update:", JSON.stringify(mjF), "| logoOk =", mjP.content.includes("5L3LOXc.png"));
  assert(mjF.name === "MARY JOY ESCALA", "Mary Joy inner NAME cleaned from MAXENE FLOR O. ABOBO to MARY JOY ESCALA!");
  assert(mjF.photo.indexOf("1KUb") < 0 && mjF.photo.indexOf("1KUbfbVDtIeIAmRoMRKKvIfBSJktoKPzj") < 0, "Mary Joy reg 2X2 (`1KUb...`) NOT put on page while allowStuPhotoFallback is OFF! Actual photo = " + mjF.photo);
  assert(mjF.membershipNo === "26SA18D0310" && mjF.finalGrade === "93.53%", "Mary Joy cert no & grade correct on page");
  assert(mjP.content.indexOf("5L3LOXc.png") >= 0, "CSA certification logo `https://i.imgur.com/5L3LOXc.png` (`5L3LOXc`) UNTOUCHED by Blogger Updates (student photo only replaces `.student-image` tag!)");
  assert(mjP.content.indexOf("November 30, 2026") >= 0 && mjP.content.indexOf("November 30, 2028") >= 0, "Dates (`SINCE` / `VALID UNTIL`) NEVER changed during Blogger Updates!");
  assert(mjP.url === "https://www.acti-passers.com/p/mary-joy-escala-csa.html" && mjP.status === "LIVE", "Mary Joy's Blogger page URL slug (`mary-joy-escala-csa.html`) and LIVE status preserved (`?publish=false`, `{title,content}` only)!");

  // TEST B: Mary Joy with `photoFolderUrl` (Folder containing her real photo file named `MARY JOY ESCALA.jpg` and a `DONT POST Mary Joy.jpg` trap) and `nameSource: "16ZF"` (user opted in to 16ZF name `MARY JOY ESCALA`):
  addDriveFolder("PHOTO_FOLDER_TEST_MJ", "BATCH 18 Photos", "root");
  driveFiles["MJ_PHOTO_REAL_JPG"] = { id: "MJ_PHOTO_REAL_JPG", name: "Mary Joy Escala.jpg", mimeType: "image/jpeg", parents: ["PHOTO_FOLDER_TEST_MJ"], trashed: false, bytes: Buffer.from("fakejpeg"), webViewLink: "" };
  driveFiles["MJ_PHOTO_DONTPOT_JPG"] = { id: "MJ_PHOTO_DONTPOT_JPG", name: "DONT POST Mary Joy Escala.jpg", mimeType: "image/jpeg", parents: ["PHOTO_FOLDER_TEST_MJ"], trashed: false, bytes: Buffer.from("trap"), webViewLink: "" };
  const buPrevB = runChunked("previewBloggerUpdates", { source: "16ZF", program: "CSA", nameSource: "16ZF", photoFolderUrl: "https://drive.google.com/drive/folders/PHOTO_FOLDER_TEST_MJ", allowStuPhotoFallback: false });
  assert(buPrevB.ok, "previewBloggerUpdates with photoFolderUrl + nameSource=16ZF ok: " + (buPrevB.error || ""));
  const buAppB = runChunked("applyBloggerUpdates", { source: "16ZF", program: "CSA" }); // Locked options must be inherited automatically from Preview!
  const mjP2 = blogPages["7503347554170772155"], mjF2 = sandbox.readPageFields(mjP2.content);
  console.log("   Mary Joy after opt-in nameSource=16ZF + photoFolderUrl (locked auto-applied):", JSON.stringify(mjF2), "photo tag:", (mjP2.content.match(/<img class="student-image"[^>]*>/) || [""])[0]);
  assert(mjF2.name.indexOf("MARY JOY") === 0 && mjF2.name.indexOf("ABOBO") < 0, "Mary Joy inner `NAME:` cleaned (no longer `MAXENE FLOR O. ABOBO` — inner name is now `" + mjF2.name + "`)!");
  assert(mjP2.content.includes("MJ_PHOTO_REAL_JPG") && mjP2.content.indexOf("MJ_PHOTO_DONTPOT_JPG") < 0, "Photo matched from Drive folder (`Mary Joy Escala.jpg`) while `DONT POST Mary Joy Escala.jpg` was NEVER selected!");
  assert(mjP2.content.includes("5L3LOXc.png"), "Logo `5L3LOXc.png` still intact on Mary Joy's page after folder-photo update!");
  assert(mjP2.content.includes("93.53%"), "Mary Joy grade `93.53%` updated on page (`formatGrade`!)");

  // Emails:
  const pm = okCall("previewEmails", { program: "CSA" });
  assert(mailsSent.length === 0, "previewEmails sends 0 emails (dry run)");
  const badM = callApi("sendEmails", { typedConfirm: "SEND 999" });
  assert(badM.ok === false, "Mismatched typed confirm blocks sendEmails: " + badM.error);
  const epSum = okCall("options").emailProgramsSummary;
  const cfasOrQb = epSum.filter(x => x.code === "CFAS" || x.code === "QB&XA" || !x.readyForEmails);
  console.log("   Email programs readiness summary (count blocked):", cfasOrQb.length, "blocked programs (expected initially since EMAIL PROGRAMS details not yet filled)");

  // Dates Update (separate menu):
  assert(sandbox.sameBatch("BATCH", "BATCH 09") === false, "`sameBatch('BATCH', 'BATCH 09')` is false");
  // Inject a fake V2 STUDENTS row whose `batch` is plain `"BATCH"` (`pageId = 7000000000000000998`) and verify `planDatesTargets` for `batch: "BATCH 09"` does NOT target it:
  const fakeStRow = new Array(33).fill(""); fakeStRow[0] = "plainbatch@example.com"; fakeStRow[4] = "PLAIN BATCH PERSON"; fakeStRow[5] = "CSA"; fakeStRow[6] = "BATCH"; fakeStRow[17] = "7000000000000000998"; fakeStRow[18] = "Published";
  stSh.getRange(stSh.getLastRow() + 1, 1, 1, 33).setValues([fakeStRow]);
  const planB09 = sandbox.planDatesTargets({ program: "CSA", batch: "BATCH 09", since: "January 5, 2027" }, sandbox.settingsMap());
  assert(!planB09.targets.some(x => x.pageId === "7000000000000000998"), "`Dates Update` targeting for `BATCH 09` NEVER includes a student whose batch is plain `BATCH`!");
  // Remove that temporary injected row from mock so later tests aren't affected:
  const sLtemp = sandbox.readStudents().list, idxTemp = sLtemp.findIndex(s => s.email === "plainbatch@example.com");
  if (idxTemp >= 0) stSh.deleteRows(sLtemp[idxTemp].row, 1);
  assert(sandbox.formatDate(sandbox.addYears("2024-02-29", 2)) === "February 28, 2026", "Leap-clamped `+2 yrs` (`2024-02-29` → `February 28, 2026`)");
  // Fill a BLOG DATES row on V2 with `SINCE (DATE OF MEMBERSHIP)` header already in spec:
  const bdSh = books[V2_ID].getSheetByName("BLOG DATES");
  bdSh.getRange(2, 1, 1, 5).setValues([["CSA", "CSA BATCH 18", "December 1, 2026", "", "Test BLOG DATES row"]]);
  const pdR = runChunked("previewDates", { program: "CSA", batch: "CSA BATCH 18" }); // no p.since — must read BLOG DATES `SINCE (DATE OF MEMBERSHIP)`!
  assert(pdR.done === true && pdR.summary.pagesInExactLockedScope >= 1 && pdR.summary.sinceTarget === "December 1, 2026", "previewDates reads V2 `BLOG DATES` `SINCE (DATE OF MEMBERSHIP)` and auto-computes `VALID UNTIL` = SINCE + 2 yrs (`" + pdR.summary.validUntilTarget + "`), locks " + pdR.summary.pagesInExactLockedScope + " pages!");
  const adR = runChunked("applyDates", { typedConfirm: "UPDATE " + pdR.summary.pagesInExactLockedScope });
  assert(adR.done === true, "applyDates updates locked pages via `?publish=false`");
  const aboboLocked = sandbox.spGet("BV2_DATE_LOCK"); // Note: lock cleared or still present? Check if still stored, else check blog page 1:
  const aboboAfterDates = sandbox.readPageFields(blogPages["7000000000000000001"].content);
  assert(blogPages["7000000000000000001"].content.includes("December 1, 2026") && aboboAfterDates.validUntil === "December 1, 2028", "Dates Update (`?publish=false`) updated Abobo's page (`STUDENTS` CSA BATCH 18) to `SINCE = December 1, 2026` and auto `VALID UNTIL = December 1, 2028` (`SINCE + 2 yrs` — got since=`" + aboboAfterDates.since + "` until=`" + aboboAfterDates.validUntil + "`)!");
  // Page outside batch scope (`7000000000000099` is Juan dela Cruz whose batch is CSA BATCH 09 on STUDENTS, or not on STUDENTS in batch CSA BATCH 18) — check NOT in lock or not changed unless in scope:
  console.log("   Dates applied summary:", JSON.stringify(adR.summary));

  // Phase 6 Certificates (`Certificate` & `Membership`):
  const sList = sandbox.readStudents().list;
  const alSt = sList.find(s => s.email === "alexis@example.com");
  alSt.result = "PASSED"; alSt.certNo = ""; sandbox.writeStudentRow(alSt);
  const chDiffSt = sList.find(s => s.email === "charina@example.com");
  chDiffSt.result = "PASSED"; chDiffSt.certNo = "26SA18D0505"; chDiffSt.nameDiff = "Middle initial O. vs U. sa result file"; sandbox.writeStudentRow(chDiffSt); // Leave blank certNo first to test REFUSAL!
  const rCC = okCall("certCheck", { program: "CSA", batch: "CSA BATCH 18" });
  console.log("PASS 5 Phase 6 certCheck summary:", JSON.stringify(rCC.summary), "| certPlanUi.passers count =", rCC.certPlanUi.passers.length);
  assert(rCC.certPlanUi.passers.some(p => p.hasMissing), "`certPlanUi.passers` flags `hasMissing` on passer without `CERT NO.`!");
  const exRefusal = callApi("certExport", { kind: "certificate", program: "CSA", batch: "CSA BATCH 18" });
  assert(exRefusal.ok === false && exRefusal.missingCertNumbers === true, "certExport REFUSES to produce `.xlsx` when a passer in scope has missing or FOR UPDATE CERT NO.!");
  const exclRows = rCC.certPlanUi.passers.filter(p => p.hasMissing).map(p => p.row);
  // Also test `confirmNameDiff` guard:
  const rMemTest0 = callApi("certExport", { kind: "membership", program: "CSA", batch: "CSA BATCH 18", excludeRows: exclRows });
  if (rMemTest0.confirmDiffRequired) assert(rMemTest0.ok === false, "certExport refuses when discrepancies exist unless `confirmNameDiff` is checked!");
  const rCertFile = okCall("certExport", { kind: "certificate", program: "CSA", batch: "CSA BATCH 18", excludeRows: exclRows, confirmNameDiff: true });
  const rMemFile = okCall("certExport", { kind: "membership", program: "CSA", batch: "CSA BATCH 18", excludeRows: exclRows, confirmNameDiff: true, fillForIdList: true });
  const CERT_XLSX_OUT = require("path").join(TMP_D, "verify_cert_out.xlsx"), MEMB_XLSX_OUT = require("path").join(TMP_D, "verify_memb_out.xlsx"); fs.writeFileSync(CERT_XLSX_OUT, Buffer.from(rCertFile.base64, "base64"));
  fs.writeFileSync(MEMB_XLSX_OUT, Buffer.from(rMemFile.base64, "base64"));
  const xi = execFileSync("python3", ["-c", `
import zipfile, xml.etree.ElementTree as ET
for p, expected_sheet, exp_widths in [("${CERT_XLSX_OUT}", 'Certificate', ['36','18']), ("${MEMB_XLSX_OUT}", 'Membership', ['26','26','26','18'])]:
    with zipfile.ZipFile(p) as z:
        assert z.testzip() is None
        wb = ET.fromstring(z.read('xl/workbook.xml'))
        ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
        sn = wb.find('.//m:sheet', ns).attrib['name']
        assert sn == expected_sheet, f'sheet name {sn} != {expected_sheet}'
        ws = ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
        cols = [c.attrib['width'] for c in ws.findall('.//m:col', ns)]
        assert cols == exp_widths, f'widths {cols} != {exp_widths}'
        rows = []
        for r in ws.findall('.//m:row', ns):
            vals = []
            for c in r.findall('m:c', ns):
                assert c.attrib.get('t') == 'inlineStr'
                vals.append(''.join(t.text or '' for t in c.findall('.//m:t', ns)))
            rows.append(vals)
        assert rows[0][-1] == 'CERT. NO.', str(rows[0])
        for rr in rows[1:]:
            assert rr[-1].strip() and rr[-1] != 'FOR UPDATE' and ' ' not in rr[-1], f'CERT NO bad {rr[-1]}'
        print(p, 'VERIFIED ZIP/OOXML OK -> sheet=' + sn, 'widths=' + str(cols), 'sample rows:', rows[:4])
`], { encoding: "utf8" });
  console.log(xi);

  // Phase 5 Delete Failed (explicit FAILED + grade <75 + inner NAME match + HTML backup first + `useTrash=true`):
  const pDel = runChunked("previewDeleteFailed", { group: "CSA BATCH 18" });
  console.log("PASS 6 Phase 5 previewDeleteFailed:", JSON.stringify(pDel.summary), "| lockCount =", pDel.lockCountForUi, "| typedPhrase =", pDel.typedPhraseForUi);
  if (pDel.lockCountForUi > 0) {
    const aDel = runChunked("applyDeleteFailed", { typedConfirm: "TRASH " + pDel.lockCountForUi });
    const delIdx = sideEffects.findIndex(e => e.type === "blogger.delete" && e.useTrash === "true");
    const htmlBkpIdx = sideEffects.findIndex(e => e.mime === "text/html");
    assert(delIdx >= 0 && htmlBkpIdx >= 0 && htmlBkpIdx < delIdx, "Phase 5 backed up full HTML to Drive BEFORE `blogger.delete ?useTrash=true` (backup #" + htmlBkpIdx + " < delete #" + delIdx + ")");
    console.log("PASS 6 Phase 5 apply summary:", JSON.stringify(aDel.summary), "pages moved to Blogger Trash:", sideEffects.filter(e => e.type === "blogger.delete" && e.useTrash === "true").length);
  }
  assert(blogPages["7503347554170772155"] && (blogPages["7503347554170772155"].status === "LIVE"), "Mary Joy's LIVE page (`pageStatus` not `TRASHED` on STUDENTS & never RESULT=FAILED) is SAFE from Phase 5!");

  // Guarded Trash preview (`previewGuardedTrash` / `applyGuardedTrash`) — only explicit IDs given in `pageIdsText`:
  const gtP = runChunked("previewGuardedTrash", { pageIdsText: "5312806388103000852, abc-invalid" });
  assert(gtP.done === true && gtP.lockCountForUi === 1, "Guarded Trash Preview checks only explicitly supplied IDs and locks only valid LIVE page (lockCount = " + gtP.lockCountForUi + ")!");
  const gtA = runChunked("applyGuardedTrash", { typedConfirm: "TRASH 1" });
  assert(gtA.done === true && blogPages["5312806388103000852"].status === "TRASH_BLOGGER", "Guarded Trash moves ONLY the verified page to Blogger Trash (`useTrash=true`)");

  // `readTab` viewer:
  const rt = okCall("readTab", { tab: "STUDENTS", search: "MARY JOY", page: 0 });
  assert(rt.ok && rt.tab === "STUDENTS" && Array.isArray(rt.columns), "`readTab` V2 viewer works on whitelisted V2 tabs with search & pagination!");

  // ---------- EXTRA: Direct `.xlsx` file upload via `fileBase64` (`readResultsFromBase64` — zero Drive file needed!) ----------
  console.log("--- EXTRA DIRECT .XLSX UPLOAD + LIVE CREATE + GUARDED TRASH + EMAIL HAPPY PATH ---");
  const stShX = books[V2_ID].getSheetByName("STUDENTS");
  const b64Up = fs.readFileSync(SPARSE_XLSX).toString("base64"); // Contains alexis@example.com PASSED 94.25 cert 26SA18D0501
  const upPrev = callApi("previewResultsLink", { fileBase64: b64Up, fileName: "computer_scores.xlsx", program: "CSA", batch: "CSA BATCH 18", mode: "passers" });
  assert(upPrev.ok === true && upPrev.summary.passersFromFile === 1 && upPrev.summary.studentsSaved === 1 && upPrev.rows.some(r => r.join(" ").includes("94.25")), "Direct `.xlsx` fileBase64 upload preview (`readResultsFromBase64` via `Utilities.newBlob` — no Drive upload needed!) works: " + JSON.stringify(upPrev.summary || upPrev.error));
  const driveFilesBeforeUp = Object.keys(driveFiles).length;
  const upSave = callApi("importResultsLink", { fileBase64: b64Up, fileName: "computer_scores.xlsx", program: "CSA", batch: "CSA BATCH 18", mode: "passers" });
  assert(upSave.ok === true && upSave.mode === "done", "Direct `.xlsx` fileBase64 `importResultsLink` saves ok: " + JSON.stringify(upSave.summary || upSave.error));
  assert(Object.keys(driveFiles).length === driveFilesBeforeUp, "Direct `.xlsx` fileBase64 upload saved results WITHOUT creating any extra file in Google Drive!");

  // ---------- EXTRA: LIVE `createPages` (`mode: "LIVE"` → `pages.insert?isDraft=false`, page.status === "LIVE") ----------
  const liveCand = new Array(33).fill("");
  liveCand[0] = "livepioneer@example.com"; liveCand[1] = "LIVE"; liveCand[3] = "PIONEER"; liveCand[4] = "LIVE PIONEER";
  liveCand[5] = "CSA"; liveCand[6] = "CSA BATCH 18"; liveCand[7] = "December 23, 2026"; liveCand[12] = "https://drive.google.com/open?id=PHOTO_MAXENE_ID_0001"; liveCand[14] = "YES";
  liveCand[24] = "PASSED"; liveCand[25] = "91.00%"; liveCand[26] = "26SA18D0901";
  stShX.getRange(stShX.getLastRow() + 1, 1, 1, 33).setValues([liveCand]);
  const crPrevLive = runChunked("previewCreatePages", { program: "CSA", group: "CSA BATCH 18" });
  assert(crPrevLive.ok === true, "previewCreatePages works with LIVE PIONEER in scope");
  const crRunLive = runChunked("createPages", { program: "CSA", group: "CSA BATCH 18", mode: "LIVE" });
  const stLiveRowArr = stShX.getRange(2, 1, stShX.getLastRow() - 1, 33).getDisplayValues().find(r => r[0] === "livepioneer@example.com");
  const liveNewPid = stLiveRowArr ? stLiveRowArr[17] : "";
  assert(liveNewPid && blogPages[liveNewPid] && String(blogPages[liveNewPid].status).toUpperCase() === "LIVE", "LIVE mode created a real `status === 'LIVE'` page via Blogger insert (`isDraft=false` respected!): pid=" + liveNewPid + " status=" + (blogPages[liveNewPid] && blogPages[liveNewPid].status));

  // ---------- EXTRA: Guarded Trash Apply (`previewGuardedTrash` + wrong typed phrase refusal + `TRASH 1` LIVE `useTrash=true` + DRAFT never touched) ----------
  const aDraftPid = (Object.values(blogPages).find(pg => pg.status === "DRAFT") || {}).id || "123456789012345678901";
  const aDraftBeforeContent = blogPages[aDraftPid] ? blogPages[aDraftPid].content : "";
  const gtPrevLive = runChunked("previewGuardedTrash", { pageIdsText: liveNewPid + ", " + aDraftPid + ", " + liveNewPid });
  assert(gtPrevLive.ok === true && gtPrevLive.lockCountForUi === 1 && gtPrevLive.typedPhraseForUi === "TRASH 1", "previewGuardedTrash dedupes IDs and locks ONLY the 1 LIVE page (Faye/DRAFT or non-live skipped)! lockCount = " + gtPrevLive.lockCountForUi + " summary = " + JSON.stringify(gtPrevLive.summary));
  const wrongGT = callApi("applyGuardedTrash", { typedConfirm: "TRASH 999" });
  assert(wrongGT.ok === false && wrongGT.needConfirmText === true, "Guarded Trash refuses wrong typedConfirm (`TRASH 999` when 1 locked) and moves zero pages!");
  const gtDo = runChunked("applyGuardedTrash", { typedConfirm: "TRASH 1" });
  assert(!blogPages[aDraftPid] || blogPages[aDraftPid].content === aDraftBeforeContent, "DRAFT page included in input was NEVER touched by Guarded Trash!");
  assert(gtDo.ok === true && gtDo.done === true && gtDo.summary.movedToBloggerTrash === 1, "Guarded Trash moved 1 verified LIVE page to Blogger Trash via `useTrash=true` (recoverable!): " + JSON.stringify(gtDo.summary));
  assert(!gtDo.summary.deletedPermanently, "Zero permanent deletes on LIVE pages in Guarded Trash!");

  // ---------- EXTRA: Phase 4 Email Engine — blocked placeholders, `SEND 4` lock, 4 passers via cursor chain, FAILED HELD, per-student `selectedFailedRows` ----------
  const tplM = books[V2_ID].getSheetByName("EMAIL TEMPLATE");
  tplM.getRange(1, 1, Math.max(10, tplM.getLastRow() + 5), 3).clearContent();
  tplM.getRange(1, 1, 3, 3).setValues([
    ["RESULT", "SUBJECT", "BODY"],
    ["PASSED", "Congratulations [FIRST NAME] — [DESIGNATION]", "Dear [NAME],\n\nCongratulations on passing the [EXAM NAME]!\n\nKeep this safe:\nInstitute: [INSTITUTE NAME]\nBank Name: [BANK NAME]\n\nFB Group: [FB GROUP]\n\n[APPLICATION SUBJECT]"],
    ["FAILED", "Result Notice — [NAME]", "Dear [FIRST NAME],\n\nYour grade: [GRADE] (Result: [RESULT]). Next steps: [FORMS LINK]"]
  ]);
  const epM = books[V2_ID].getSheetByName("EMAIL PROGRAMS");
  epM.getRange(1, 1, Math.max(20, epM.getLastRow() + 5), 9).clearContent();
  epM.getRange(1, 1, 1, 9).setValues([["PROGRAM","PROGRAM NAME","EXAM NAME","DESIGNATION","INSTITUTE","FORMS LINK","MEMBERSHIP EMAIL","APPLICATION SUBJECT","FB GROUP LINK"]]);
  epM.getRange(2, 1, 1, 9).setValues([["CSA", "Certified Accounting System Auditor", "CSA Certification Exam", "Certified Accounting System Auditor (CSA)", "ACTI_INST", "https://forms.example.com/csa", "csa@example.com", "Membership Application", ""]]);

  let mStList = sandbox.readStudents().list;
  const chosenPass4 = ["maxene@example.com", "alexis@example.com", "charina@example.com", "jomilyn@example.com"].map(em => mStList.find(s => String(s.email).toLowerCase() === em)).filter(Boolean);
  assert(chosenPass4.length === 4, "Found 4 mock students to mark PASSED (check fixture emails)");
  chosenPass4.forEach((st, idxM) => { st.result = "PASSED"; st.grade = (88 + idxM) + ".50"; st.program = "CSA"; st.batch = "CSA BATCH 18"; st.emailStatus = ""; sandbox.writeStudentRow(st); });
  // Mark specific 2 non-passers as FAILED (by their STUDENTS row numbers in CSA BATCH 18):
  mStList = sandbox.readStudents().list;
  const chosenFail2 = mStList.filter(s => chosenPass4.every(p => p.row !== s.row) && s.batch === "CSA BATCH 18" && sandbox.normEmail(s.email) && String(s.email).indexOf("plainbatch") < 0).slice(0, 2);
  chosenFail2.forEach(st => { st.result = "FAILED"; st.grade = "62.00"; st.program = "CSA"; st.batch = "CSA BATCH 18"; st.emailStatus = ""; sandbox.writeStudentRow(st); });
  // Any other leftover CSA BATCH 18 FAILED? Clear their result to "" so failedHeld count is deterministic = 2:
  mStList = sandbox.readStudents().list;
  mStList.filter(s => chosenPass4.every(p => p.row !== s.row) && chosenFail2.every(f => f.row !== s.row) && s.batch === "CSA BATCH 18").forEach(st => { st.result = ""; st.grade = ""; st.emailStatus = ""; sandbox.writeStudentRow(st); });

  const pvBlockM = okCall("previewEmails", { program: "CSA", batch: "CSA BATCH 18" });
  assert(pvBlockM.summary.blockedKulangSaDetails >= 4 && pvBlockM.summary.readyToSendNow === 0, "When `[BANK NAME]`/`[INSTITUTE NAME]` details missing on `EMAIL INSTITUTES` (like `CFAS` / `QB&XA` today!), emails are `BLOCKED` (zero sendable!): " + JSON.stringify(pvBlockM.summary));

  const eiM = books[V2_ID].getSheetByName("EMAIL INSTITUTES");
  eiM.getRange(1, 1, Math.max(20, eiM.getLastRow() + 5), 5).clearContent();
  eiM.getRange(1, 1, 2, 5).setValues([["INSTITUTE", "INSTITUTE NAME", "BANK NAME", "ACCOUNT NAME", "ACCOUNT NUMBER"], ["ACTI_INST", "ACTI Institute", "BDO", "ACTI Foundation Inc", "001234567890"]]);
  eiM.getRange(2, 5, 1, 1).setValues([["001234567890"]]);

  const pvReadyM = okCall("previewEmails", { program: "CSA", batch: "CSA BATCH 18" });
  assert(pvReadyM.summary.blockedKulangSaDetails === 0 && pvReadyM.summary.readyToSendNow === 4 && pvReadyM.summary.failedHeldPerStudentOnly === 2 && pvReadyM.mailHeldForUi.held.length === 2, "With institute details filled: `readyToSendNow` = 4 (`PASSED`), `failedHeldPerStudentOnly` = 2, `mailHeldForUi.held` has 2 tickable failed students! Actual: " + JSON.stringify(pvReadyM.summary));

  const beforeMail = mailsSent.length;
  const badSend1 = callApi("sendEmails", { program: "CSA", batch: "CSA BATCH 18" });
  assert(badSend1.ok === false && badSend1.needConfirmText === true && badSend1.expectTextForUi === "SEND 4" && mailsSent.length === beforeMail, "`sendEmails` without typed `SEND 4` refuses cleanly via `needConfirmText` (`expectTextForUi: 'SEND 4'`) and sends ZERO emails! Got: " + JSON.stringify(badSend1).slice(0, 200));

  let mCursor = null, mChunks = 0, mDone = false;
  while (!mDone && mChunks < 20) {
    const rM = callApi("sendEmails", Object.assign({ selectedFailedRows: [], typedConfirm: "SEND 4" }, mCursor ? { cursor: mCursor } : {}));
    assert(rM.ok === true, "sendEmails chunk ok: " + JSON.stringify(rM).slice(0, 300));
    mChunks++;
    if (rM.done === false && rM.nextCursor) mCursor = rM.nextCursor;
    else mDone = true;
  }
  const batchMails = mailsSent.slice(beforeMail);
  const passEmailsSet = new Set(chosenPass4.map(s => String(s.email).toLowerCase()));
  const failEmailsSet = new Set(chosenFail2.map(s => String(s.email).toLowerCase()));
  assert(mDone && batchMails.length === 4 && batchMails.every(m => passEmailsSet.has(String(m.to).toLowerCase())) && !batchMails.some(m => failEmailsSet.has(String(m.to).toLowerCase())), "4 passers each received EXACTLY 1 PASSED email (across " + mChunks + " chunks — cursor queue locked!), and 0 of the 2 FAILED got an unsolicited email!");
  assert(batchMails.every(m => String(m.body).indexOf("[") < 0 || String(m.body).indexOf("[FB GROUP]") < 0), "Rendered bodies have no leftover `[FB GROUP]` token (optional FB Group block dropped cleanly!) — sample body: " + String(batchMails[0] && batchMails[0].body).slice(0, 140));

  // Per-student FAILED send using `selectedFailedRows: [chosenFail2[0].row]` ONLY!
  okCall("previewEmails", { program: "CSA", batch: "CSA BATCH 18" }); // fresh lock (4 passers are now `SENT` so baseReady = 0!)
  const beforeFailMail = mailsSent.length;
  const oneF = callApi("sendEmails", { selectedFailedRows: [chosenFail2[0].row], typedConfirm: "SEND 1" });
  assert(oneF.ok === true, "Selected single FAILED student send (`selectedFailedRows: [row]`, `typedConfirm: 'SEND 1'`) succeeds: " + JSON.stringify(oneF).slice(0, 250));
  const afterF = mailsSent.slice(beforeFailMail);
  assert(afterF.length === 1 && String(afterF[0].to).toLowerCase() === String(chosenFail2[0].email).toLowerCase() && String(afterF[0].body).indexOf("62.00%") >= 0 && failEmailsSet.has(String(afterF[0].to).toLowerCase()), "ONLY the 1 ticked FAILED student received her email with formatted grade `62.00%` — the unticked FAILED student stayed HELD!");

  assert(writeCallsOnExternal.length === 0, "ABSOLUTE ZERO external spreadsheet writes across ALL phases (including extra upload, LIVE create, Guarded Trash, and 5 emails)!");
  console.log("\n🎉🎉🎉 ALL CORE 95 + ALL EXTRA TESTS PASSED! Mail emails sent in mock =", mailsSent.length, "| Blogger counters =", JSON.stringify(counters), "| External writes =", writeCallsOnExternal.length);
  console.log("\n🎉 ALL END-TO-END GS MOCK ASSERTIONS PASSED (" + assertions.length + " assertions)! Counters:", JSON.stringify(counters));
}

try { doRun(); } catch (e) {
  console.error("TEST FAILURE:", e && e.stack || e);
  process.exit(1);
}
