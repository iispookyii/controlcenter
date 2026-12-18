/* ==========================================================================
   CONTROL CENTER — Blogger Automation: the list of a new batch

   Pure helpers (no network): reading the CSV or Excel list that the staff
   upload, finding each student in the registration sheet by e-mail, and
   saying what is missing before a poster can be made.

   The uploaded list has these columns (any of them may be left out; what is
   blank is taken from the registration sheet):
     SOURCE EMAIL, FIRST NAME, MIDDLE NAME, LAST NAME, FULL NAME, ELIGIBILITY,
     COURSE, SCHOOL, ADDRESS, 2X2, CONSENT, REMARKS, PROGRAM, BATCH

   The registration sheet ("ACTI ONLINE REGISTRATION V2 (Mga Tugon)") is a
   form-response workbook: one tab per form, a legend row under the header,
   and one row per student. Its "2X2 ID Picture" link is the student's own
   upload, so the picture is used exactly as the student sent it.

   The rows are saved in the tab "FOR POSTER (THIS WEEK)" of the ACTI
   workbook, the list the posters of the passers are made from after the
   exam. That tab already had EXAM DATE and WEEK next to the 14 columns;
   the columns the system needs are added after them the first time a list
   is saved.
   ========================================================================== */

const { readXlsx, readSheets } = require("./_xlsx");
const { normKey, COURSE_MAP, SCHOOL_MAP } = require("./_maps");

const DEFAULT_REGISTRATION_SHEET_ID = "1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk";
const INTAKE_TAB = "FOR POSTER (THIS WEEK)";

const LIST_FIELDS = [
  { key: "sourceEmail", header: "SOURCE EMAIL", match: ["SOURCEEMAIL", "EMAIL", "EMAILADDRESS", "SOURCEEMAILADDRESS"] },
  { key: "firstName", header: "FIRST NAME", match: ["FIRSTNAME", "FIRST", "GIVENNAME"] },
  { key: "middleName", header: "MIDDLE NAME", match: ["MIDDLENAME", "MIDDLE", "MIDDLEINITIAL"] },
  { key: "lastName", header: "LAST NAME", match: ["LASTNAME", "LAST", "SURNAME", "FAMILYNAME"] },
  { key: "fullName", header: "FULL NAME", match: ["FULLNAME", "NAME", "COMPLETENAME", "STUDENTNAME"] },
  { key: "eligibility", header: "ELIGIBILITY", match: ["ELIGIBILITY", "ELIGIBILITIES", "TITLE"] },
  { key: "course", header: "COURSE", match: ["COURSE", "DEGREE"] },
  { key: "school", header: "SCHOOL", match: ["SCHOOL", "COLLEGE", "UNIVERSITY", "COLLEGEUNIVERSITY"] },
  { key: "address", header: "ADDRESS", match: ["ADDRESS", "SCHOOLADDRESS", "COMPLETEADDRESS"] },
  { key: "photo", header: "2X2", match: ["2X2", "2X2IDPICTURE", "2X2PICTURE", "2X2ID", "PHOTO", "PICTURE"] },
  { key: "consent", header: "CONSENT", match: ["CONSENT", "CONSENTTOPOST", "CONSENTFORPOSTING"] },
  { key: "remarks", header: "REMARKS", match: ["REMARKS", "REMARK", "NOTES", "NOTE"] },
  { key: "program", header: "PROGRAM", match: ["PROGRAM", "PROGRAMS", "CERTIFICATIONPROGRAM", "CERTIFICATIONPROGRAMS"] },
  { key: "batch", header: "BATCH", match: ["BATCH", "BATCHNO", "BATCHNUMBER"] }
];
const LIST_HEADERS = LIST_FIELDS.map(f => f.header);

/* Two columns the tab already had. They are kept when the list has them and
   are never required. */
const LIST_EXTRA = [
  { key: "examDate", header: "EXAM DATE", match: ["EXAMDATE", "DATEOFEXAM", "EXAMINATIONDATE"] },
  { key: "week", header: "WEEK", match: ["WEEK"] }
];

/* The link of the finished poster, when the list itself already has it. */
const POSTER_FIELDS = [
  { key: "posterUrl", header: "POSTER LINK", match: ["POSTERLINK", "POSTER", "POSTERURL", "PUBMAT", "PUBMATLINK", "POSTERPICTURE"] }
];

/* What the tab keeps for every student after the list was saved. */
const INTAKE_STATE = [
  { key: "titleName", header: "TITLE NAME" },
  { key: "pageId", header: "PAGE ID" },
  { key: "pageStatus", header: "PAGE STATUS" },
  { key: "liveUrl", header: "LIVE URL" },
  { key: "posterUrl", header: "POSTER LINK" },
  { key: "posterFileId", header: "POSTER FILE ID" },
  { key: "posterFileName", header: "POSTER FILE NAME" },
  { key: "posterFolderId", header: "POSTER FOLDER ID" },
  { key: "posterStatus", header: "POSTER STATUS" },
  { key: "qrUrl", header: "QR LINK" },
  { key: "qrFileId", header: "QR FILE ID" },
  { key: "qrStatus", header: "QR STATUS" },
  { key: "qrPageUrl", header: "QR PAGE URL" },
  { key: "result", header: "RESULT" },
  { key: "grade", header: "GRADE" },
  { key: "resultAt", header: "RESULT AT" },
  /* The number the certificate and the membership ID share, taken from the
     file of passers when the results are saved. */
  { key: "certNumber", header: "CERT NO." },
  /* The name exactly as the file of passers wrote it. It is kept so that the
     certificate list can show where the file and the registration disagree. */
  { key: "resultFirstName", header: "RESULT FIRST NAME" },
  { key: "resultMiddleName", header: "RESULT MIDDLE NAME" },
  { key: "resultLastName", header: "RESULT LAST NAME" },
  { key: "nameDifference", header: "NAME DIFFERENCE" },
  { key: "emailStatus", header: "EMAIL STATUS" },
  { key: "emailAt", header: "EMAIL AT" }
];
/* The standing list of the passers whose picture is still not on their page.
   It is a tab of its own, beside the list, so a batch worked in March can
   still be seen in June: who was already given a poster, who is still waiting,
   and which program and batch the wait belongs to. */
const BLANK_TAB = "NO POSTER";
const BLANK_HEADERS = [
  "EMAIL", "STUDENT", "PROGRAM", "BATCH", "ROW", "WHAT IS WRITTEN", "LOOKED FOR",
  "FOUND AT", "FOUND ON", "NOTE"
];

const INTAKE_HEADERS = [
  ...LIST_HEADERS, ...LIST_EXTRA.map(f => f.header), "ADDED AT", "ADDED BY", ...INTAKE_STATE.map(f => f.header)
];

const MATCH = new Map();
for (const field of LIST_FIELDS) for (const alias of field.match) MATCH.set(alias, field.key);

/* What the registration sheet calls each thing. The headers there are whole
   questions, so they are recognised by how they start. */
const REGISTRATION_TESTS = {
  email: h => h === "EMAILADDRESS" || h === "EMAIL",
  program: h => h === "CERTIFICATIONPROGRAMS" || h === "CERTIFICATIONPROGRAM" || h === "PROGRAM",
  firstName: h => h === "FIRSTNAME",
  middleName: h => h === "MIDDLENAME",
  lastName: h => h === "LASTNAME",
  eligibility: h => h.startsWith("TITLE"),
  course: h => h.startsWith("COURSE"),
  school: h => h === "COLLEGEUNIVERSITY" || h === "SCHOOL" || h === "UNIVERSITY",
  address: h => h === "SCHOOLADDRESS" || h === "ADDRESS",
  photo: h => h.startsWith("2X2"),
  consent: h => h.startsWith("DOYOUGIVEYOURCONSENT") || h === "CONSENT",
  timestamp: h => h === "TIMESTAMP"
};
const REG_KEYS = ["firstName", "middleName", "lastName", "eligibility", "course", "school", "address", "photo", "consent", "program"];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOT_APPLICABLE = /^(n\/?a|none|non|-+|)$/i;
/* A middle-name box filled with a dash or a dot ("-", ".", "-.", "..") says the
   same thing as an empty one: there is no middle name. Printed as it stood, it
   put "KATRINA .. SALUDARES" and "ERIKA KAYE -. BARDINAS" on live pages. */
const noMiddle = (value) => NOT_APPLICABLE.test(value) || !/[\p{L}\p{N}]/u.test(value);
const YES = /^(yes|y|true|1|oo|yes po|oo po)$/i;
const NO_POST = /don'?t\s*post|do not post|huwag\s*i?\s*post/i;
/* blocked = no poster can be made (owner spec 2026-12-18: required before the
   poster — First, Middle, Last, Eligibility, Course, School, School Address,
   2x2, Consent, Signature, Program). Middle is not here on purpose: a middle
   name that does not apply ("N/A", a dash) is a real answer and prints as no
   middle name. Signature is not here because no column of the list or of the
   registration sheet carries it — there is nothing to check. Eligibility is
   not here either: "None" and "N/A" are answers the student gave, and the
   save writes them to the tab as a blank, so a blank cannot be told apart
   from a box that was left out — it would hold every "None" row. */
const BLOCKING = new Set(["no_email", "bad_email", "not_found", "no_name", "no_photo", "no_consent", "no_program", "no_course", "no_school", "no_address", "dont_post"]);

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const norm = (value) => text(value).normalize("NFC").toUpperCase().replace(/[^A-Z0-9]/g, "");
const head = (value) => text(value).toUpperCase().replace(/\s+/g, " ");

/* ---------- the uploaded file ---------- */

function parseCsv(input) {
  const src = String(input || "").replace(/^\uFEFF/, "");
  const line = src.split(/\r?\n/)[0] || "";
  const count = (ch) => {
    let n = 0;
    let quoted = false;
    for (const c of line) {
      if (c === '"') quoted = !quoted;
      else if (!quoted && c === ch) n++;
    }
    return n;
  };
  const delimiter = count(";") > count(",") && count(";") >= count("\t") ? ";" : count("\t") > count(",") ? "\t" : ",";
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === delimiter) { row.push(cell); cell = ""; continue; }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/* { filename, base64 } (what the browser sends) or { text } -> rows of cells. */
function readList(input) {
  const name = text(input && input.filename);
  let buffer;
  if (input && typeof input.base64 === "string" && input.base64) buffer = Buffer.from(input.base64, "base64");
  else if (input && typeof input.text === "string") buffer = Buffer.from(input.text, "utf8");
  else throw new Error("No file was uploaded.");
  if (/\.xls$/i.test(name)) throw new Error("An old .xls file cannot be read. Save it as .xlsx or as CSV.");
  const zip = buffer.length > 4 && buffer.readUInt32LE(0) === 0x04034b50;
  if (/\.xlsx$/i.test(name) || zip) {
    /* Every tab, so the list can pick the one that names the students. */
    const sheet = readSheets(buffer);
    const all = sheet;
    /* A workbook of the institute is not one table. The first tab of it is
       QUIZ 1, a column of quiz codes that has no name and no e-mail: reading it
       turned the list of a batch into 42 rows of nothing. The tab of the
       STUDENTS is the one with a header that names them, so it is the one
       taken; only a workbook whose every tab lacks one falls back to the first.
       RANK is never read: it is an order, not a list. */
    const usable = all.filter(s => !NOT_RESULT_TAB.includes(norm(s.sheetName)));
    /* Which tab names the students is not a question of being first: every
       QUIZ tab has a name and an e-mail, and so does PASSED. The tab of the
       RESULT is taken first (PASSED and FAILED are the two halves of it), then
       any tab whose header names a student, then the first tab as before. */
    const pair = usable.filter(s => RESULT_TAB_PAIR.includes(norm(s.sheetName)));
    const wanted = pair.find(s => norm(s.sheetName) === "passed") || pair[0]
      || usable.find(s => RESULT_TAB_NAMES.includes(norm(s.sheetName)));
    const named = wanted || usable.find(s => listHeaderAt(s.rows) >= 0);
    const chosen = named || usable[0] || all[0] || { sheetName: "", rows: [] };
    return {
      name, kind: "xlsx", sheetName: chosen.sheetName || "", rows: chosen.rows || [],
      sheets: all.map(s => s.sheetName), picked: chosen.sheetName || ""
    };
  }
  return { name, kind: "csv", rows: parseCsv(buffer.toString("utf8")) };
}

/* The names a sheet of RESULTS is called by. A workbook of the institute is
   not one table: QUIZ 1, QUIZ 2, FINAL EXAM are tabs, and the tab that carries
   the result of each student is the one called PASSED (or RANK, or RESULTS).
   Reading the first tab — QUIZ 1 — is what put every student in the screen as
   "no result and no grade". */
/* The tabs that hold a RESULT, in the order they are read. PASSED and FAILED
   are two tabs of the same answer: both are read, and the two are put together.
   RANK is NOT one of them: it is an order, not a result, and a student whose
   grade sits in RANK and nowhere else has no PASSED or FAILED to send. */
const RESULT_TAB_NAMES = ["PASSED", "PASSERS", "PASSER", "PASSEDLIST", "FAILED", "FAIL", "FAILURES", "FAILEDLIST", "RESULT", "RESULTS", "FINALRESULT", "FINALRESULTS", "RESULTOFEXAM", "EXAMRESULT", "EXAMRESULTS", "MASTERLIST"];
/* The tabs that are read TOGETHER: a passer and a failure are both an answer. */
const RESULT_TAB_PAIR = ["PASSED", "FAILED", "PASSERS", "FAIL", "FAILURES", "PASSER", "PASSEDLIST", "FAILEDLIST"];
/* Never read as a result, even when nothing else is there. */
const NOT_RESULT_TAB = ["RANK", "RANKING", "RANKS", "ORDER", "ORDERING", "CLASSRANK"];

/* { filename, base64 } -> { name, kind, sheetName, rows, sheets }. An .xlsx
   with a tab called PASSED (or RANK, or RESULTS) is read from that tab; a file
   with no such tab is read from the first, as before. Every sheet is kept
   under `sheets`, so a screen can say which tabs there were. */
function readResults(input) {
  const name = text(input && input.filename);
  let buffer;
  if (input && typeof input.base64 === "string" && input.base64) buffer = Buffer.from(input.base64, "base64");
  else if (input && typeof input.text === "string") buffer = Buffer.from(input.text, "utf8");
  else throw new Error("No file was uploaded.");
  if (/\.xls$/i.test(name)) throw new Error("An old .xls file cannot be read. Save it as .xlsx or as CSV.");
  const zip = buffer.length > 4 && buffer.readUInt32LE(0) === 0x04034b50;
  if (!/\.xlsx$/i.test(name) && !zip) {
    return { name, kind: "csv", sheetName: "", rows: parseCsv(buffer.toString("utf8")), sheets: [] };
  }
  const sheets = readSheets(buffer);
  /* PASSED and FAILED are two halves of the same answer: every student in
     either tab is a student with a result, and both get the e-mail. */
  const pair = sheets.filter(s => RESULT_TAB_PAIR.includes(norm(s.sheetName)));
  if (pair.length) {
    return {
      name, kind: "xlsx",
      sheetName: pair.map(s => s.sheetName).join(" + "),
      rows: joinResultTabs(pair).rows, sheets: sheets.map(s => s.sheetName),
      picked: pair.map(s => s.sheetName).join(" + ")
    };
  }
  /* One tab of its own, or a sheet whose FIRST row already reads like a results
     header, before giving up and taking the first tab. A RANK tab is never
     read: it is an order, not a result. */
  const candidates = sheets.filter(s => !NOT_RESULT_TAB.includes(norm(s.sheetName)));
  const wanted = candidates.find(s => RESULT_TAB_NAMES.includes(norm(s.sheetName)));
  const chosen = wanted || candidates.find(s => resultsHeaderAt(s.rows) >= 0) || candidates[0] || sheets[0];
  return {
    name, kind: "xlsx", sheetName: chosen ? chosen.sheetName : "", rows: chosen ? chosen.rows : [],
    sheets: sheets.map(s => s.sheetName), picked: wanted ? wanted.sheetName : ""
  };
}

/* PASSED and FAILED are two halves of the same answer, and they do not have
   their columns in the same place: PASSED has CERT. NO. before GRADE, FAILED
   has GRADE before REMARKS. The columns of the FIRST tab are the ones kept,
   and every later tab is mapped to them BY ITS HEADER — copying the cells by
   position puts "FAILED" where the grade belongs. The same join serves a
   downloaded .xlsx and a Google Sheet read tab by tab. */
function joinResultTabs(tabs) {
  const rows = [];
  let master = null;
  for (const sheet of tabs) {
    const header = resultsHeaderAt(sheet.rows);
    if (header < 0) continue;
    const names = (sheet.rows[header] || []).map(c => norm(c));
    if (!master) {
      master = names;
      rows.push(...sheet.rows.slice(header));
      continue;
    }
    for (const raw of sheet.rows.slice(header + 1)) {
      const row = [];
      names.forEach((name, at) => {
        if (!name) return;
        const to = master.indexOf(name);
        if (to >= 0) row[to] = raw[at];
      });
      if (row.some(cell => text(cell))) rows.push(row);
    }
  }
  return { sheetName: tabs.map(t => t.sheetName).join(" + "), rows };
}

/* Where the header of a results table is, or -1: the same reading as
   resultsFromRows, so the two never disagree. */
function resultsHeaderAt(rows) {
  const table = (rows || []).slice(0, 10);
  for (let i = 0; i < table.length; i++) {
    const keys = (table[i] || []).map(cell => RESULT_MATCH.get(norm(cell))).filter(Boolean);
    if (keys.includes("sourceEmail") || keys.length >= 2) return i;
  }
  return -1;
}

/* Where the header of a LIST of students is, or -1: the same reading as
   listFromRows, so a tab that is picked is a tab that can be read. */
function listHeaderAt(rows) {
  const table = (rows || []).slice(0, 10);
  for (let i = 0; i < table.length; i++) {
    const keys = (table[i] || []).map(cell => MATCH.get(norm(cell))).filter(Boolean);
    if (keys.length >= 3 || (keys.length >= 1 && keys.includes("sourceEmail"))) return i;
  }
  return -1;
}

/* What the tabs of the workbook are, for the screen: every tab, and the one
   the results would be read from. */
function sheetReport(list) {
  /* The list of tabs is handed back as NAMES. It used to be the objects the
     reader returns, so every screen that wrote `.map(s => s.sheetName)` printed
     the same empty string for every tab, and an .xlsx looked like a workbook
     with ten blank tabs. */
  const names = (list.sheets || []).map(s => text(typeof s === "string" ? s : s && s.sheetName)).filter(Boolean);
  return {
    sheets: names,
    sheet: list.sheetName || "",
    picked: list.picked || list.sheetName || ""
  };
}

/* rows of cells -> { headers, fields, rows } where every row is one student
   with the 14 keys and the line it came from. The header is the first row
   with three known column names, or with the e-mail column. */
function listFromRows(rows) {
  const table = (rows || []).slice(0, 5000);
  let headerAt = -1;
  for (let i = 0; i < Math.min(table.length, 10); i++) {
    const keys = (table[i] || []).map(cell => MATCH.get(norm(cell))).filter(Boolean);
    if (keys.length >= 3 || (keys.length >= 1 && keys.includes("sourceEmail"))) { headerAt = i; break; }
  }
  if (headerAt < 0) return { headers: [], fields: {}, rows: [] };
  const headers = (table[headerAt] || []).map(text);
  const fields = {};
  const extra = {};
  headers.forEach((header, index) => {
    const key = MATCH.get(norm(header));
    if (key && fields[key] === undefined) fields[key] = index;
    const optional = [...LIST_EXTRA, ...POSTER_FIELDS].find(f => f.match.includes(norm(header)));
    if (optional && extra[optional.key] === undefined) extra[optional.key] = index;
  });
  const out = [];
  for (let i = headerAt + 1; i < table.length; i++) {
    const row = table[i] || [];
    const student = { line: i + 1 };
    let any = false;
    for (const field of LIST_FIELDS) {
      const index = fields[field.key];
      const value = index === undefined ? "" : text(row[index]);
      student[field.key] = value;
      if (value) any = true;
    }
    if (any) {
      for (const field of [...LIST_EXTRA, ...POSTER_FIELDS]) {
        student[field.key] = extra[field.key] === undefined ? "" : text(row[extra[field.key]]);
      }
      out.push(student);
    }
  }
  return { headers, fields, rows: out };
}

/* ---------- the registration sheet ---------- */

function findRegistrationColumns(headerRow) {
  const cols = {};
  (headerRow || []).forEach((cell, index) => {
    const h = norm(cell);
    if (!h) return;
    for (const key of Object.keys(REGISTRATION_TESTS)) {
      if (cols[key] === undefined && REGISTRATION_TESTS[key](h)) cols[key] = index;
    }
  });
  return cols;
}

/* The row of a tab that holds the column names (-1 when there is none). */
function registrationHeaderRow(rows) {
  const table = rows || [];
  for (let i = 0; i < Math.min(table.length, 10); i++) {
    if (findRegistrationColumns(table[i]).email !== undefined) return i;
  }
  return -1;
}

/* tabs: [{ title, rows }] -> every student of every response tab, by e-mail.
   A row without an e-mail address (the legend under the header, notes) is not
   a student. When an e-mail appears twice the later row wins. */
function indexRegistration(tabs) {
  const byEmail = new Map();
  const duplicates = [];
  const used = [];
  let rows = 0;
  for (const tab of tabs || []) {
    const table = (tab && tab.rows) || [];
    const headerAt = registrationHeaderRow(table);
    if (headerAt < 0) continue;
    const cols = findRegistrationColumns(table[headerAt]);
    const get = (row, key) => (cols[key] === undefined ? "" : text(row[cols[key]]));
    let found = 0;
    for (let i = headerAt + 1; i < table.length; i++) {
      const row = table[i] || [];
      const email = get(row, "email").toLowerCase();
      if (!EMAIL.test(email)) continue;
      found++;
      const record = { email, tab: tab.title, row: i + 1, timestamp: get(row, "timestamp") };
      for (const key of REG_KEYS) record[key] = get(row, key);
      const before = byEmail.get(email);
      if (!before) { byEmail.set(email, record); continue; }
      if (!duplicates.includes(email)) duplicates.push(email);
      const later = Date.parse(record.timestamp);
      const earlier = Date.parse(before.timestamp);
      const newer = Number.isFinite(later) && Number.isFinite(earlier) ? later >= earlier : record.row >= before.row;
      if (newer) byEmail.set(email, record);
    }
    if (found) { used.push({ title: tab.title, rows: found }); rows += found; }
  }
  return { byEmail, tabs: used, rows, duplicates };
}

/* ---------- putting the two together ---------- */

/* A Drive folder link, which is not a file link: /drive/folders/<id>, or the
   ?id= form Drive uses when a folder is opened another way. */
function driveFolderId(value) {
  const raw = text(value);
  const patterns = [
    /drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,})/,
    /drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,})\?/,
    /\/folders\/([A-Za-z0-9_-]{10,})/
  ];
  for (const re of patterns) {
    const m = re.exec(raw);
    if (m) return m[1];
  }
  /* A bare id is what "Add shortcut" copies on some screens. */
  return /^[A-Za-z0-9_-]{10,}$/.test(raw) ? raw : "";
}

function driveFileId(value) {
  const raw = text(value);
  const patterns = [
    /lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]{10,})/,
    /drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,})/,
    /drive\.google\.com\/open\?id=([A-Za-z0-9_-]{10,})/,
    /[?&]id=([A-Za-z0-9_-]{10,})/
  ];
  for (const re of patterns) {
    const m = re.exec(raw);
    if (m) return m[1];
  }
  return "";
}

/* The id of a Google Sheets link or of a bare id. */
function sheetIdFrom(value) {
  const raw = text(value);
  const m = /docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{10,})/.exec(raw);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{10,}$/.test(raw) ? raw : "";
}

function fullNameOf(student) {
  const middle = noMiddle(text(student.middleName)) ? "" : text(student.middleName);
  return [text(student.firstName), middle, text(student.lastName)].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

/* FIRST NAME M. LAST NAME in capitals, the way the passer pages and the
   posters show a name. A middle name that is not applicable is left out. */
function displayName(student) {
  const clean = (value) => text(value).replace(/\s+/g, " ").trim();
  const dropTail = (whole, tail) => {
    const end = " " + tail.toUpperCase();
    return tail && whole.toUpperCase().endsWith(end) ? whole.slice(0, whole.length - tail.length).trim() : whole;
  };
  let first = clean(student.firstName);
  let last = clean(student.lastName);
  let middle = noMiddle(text(student.middleName)) ? "" : clean(student.middleName);
  /* The same initial written twice inside the first-name box ("Norjanah B. B."
     — a roster that carries the middle initial and then the middle name in the
     next column) is one initial. It reached the page because nothing looked
     inside the box itself, only across the two boxes. */
  first = first.replace(/(^|\s)(\p{L})\.\s+\2\.?(?=\s|$)/gu, "$1$2.").replace(/\s+/g, " ").trim();
  if (!first && !last) return text(student.fullName).toUpperCase();
  /* A name typed into the middle-name box by mistake ("MA. SANTINA MALAYAS"
     with "Malayas" beside it) is printed once, not twice — and the initial of
     it still opens the surname, as the page of that passer already shows. The
     first name must keep two words of its own when it happens: "Anna Marie"
     with a middle name of "Marie" is a name, not a doubled one. */
  const withoutMiddle = dropTail(first, middle);
  if (middle && withoutMiddle !== first && withoutMiddle.split(" ").filter(Boolean).length >= 2) first = withoutMiddle;
  /* The initial of the first name stands for the middle name here, as it does
     on the poster of the batch ("KHATRISSE JOY U. ABO"): carrying the whole
     middle name as well printed a second initial ("U. U.") on 19 pages of one
     batch, and in the address of the page itself. */
  /* The middle's own first letter, saved before the rule below may clear the
     box: it tells a middle initial typed into the first name ("Aldrich A."
     with "Agrisola") apart from the surname's initial written there
     ("Jenny Rose G." for Gunday). */
  const middleHead = middle ? middle.charAt(0).toUpperCase() : "";
  const firstInitial = /(?:^|\s)(\p{L})\.?$/u.exec(first);
  if (firstInitial && middle && firstInitial[1].toUpperCase() === middle.charAt(0).toUpperCase()) middle = "";
  /* The surname typed into the first name too ("MA. SANTINA ABRAHAM" with
     "Abraham" beside it) is printed once. */
  if (last) first = dropTail(first, last);
  /* The surname's initial at the end of the first-name box ("Jenny Rose G."
     for Gunday) is the surname shown twice — two initials on one name
     ("JENNY ROSE G. B. GUNDAY"). The system reads it out, so only the one
     initial the name should carry is left ("JENNY ROSE B. GUNDAY"). An
     initial that stands for the middle name ("Aldrich A." with "Agrisola",
     "Marie Vincy B." with "BORABO") is that initial and stays — it is
     already the single initial the name reads with. */
  if (last && middleHead) {
    const tailInitial = /(?:^|\s)(\p{L})\.?$/u.exec(first);
    const tailLetter = tailInitial ? tailInitial[1].toUpperCase() : "";
    const withoutTail = tailInitial ? first.replace(/(?:^|\s)(\p{L})\.?$/u, "").replace(/\s+/g, " ").trim() : "";
    if (tailLetter && tailLetter === last.charAt(0).toUpperCase() && tailLetter !== middleHead && withoutTail) first = withoutTail;
  }
  const initial = middle ? middle.charAt(0).toUpperCase() + "." : "";
  return [first, initial, last].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().toUpperCase();
}

/* ---------- Phase 1 formatting rules (owner, 2026-12-18)

   The list the school sends is read the way the school means it:
   - FULL NAME is built from the parts — FIRST M. LAST in capitals — so a
     full middle name is never repeated beside its own initial
     ("Maxene Flor" + "Ortecio" + "Abobo" -> "MAXENE FLOR O. ABOBO").
   - SCHOOL ADDRESS keeps only the city and the province, proper-cased,
     one comma between them ("Purok 5, Brgy. Centro, Cauayan City, Isabela"
     -> "Cauayan City, Isabela").
   - COURSE says "B.S. IN ..." for every Bachelor of Science.
   - ELIGIBILITY never repeats the program the row is already under:
     program CSA with "Certified Accounting System Auditor (CSA)" reads
     "Certified Accounting System Auditor". */

/* The poster's places, owner rules 2026-12-18: the SCHOOL MAP carries the
   city of the school, and the printed address is "City, Province",
   proper-cased, one comma. A place in Metro Manila takes "Metro Manila" as
   its province; a city that is also a province of the same name ("Batangas")
   is only recognized as the city when the whole value says so, so
   "Balayan Batangas" still reads the province. Longest name first, so
   "South Cotabato" is never read as "Cotabato". */
const METRO_MANILA = ["las piñas city", "las piñas", "muntinlupa city", "muntinlupa", "quezon city", "northern caloocan", "valenzuela city", "valenzuela", "marikina city", "marikina", "malabon city", "malabon", "parañaque", "pasig city", "pasig", "makati", "taguig", "mandaluyong", "caloocan", "pasay city", "pasay", "san juan city", "san juan", "navotas", "pateros", "alabang", "intramuros", "sampaloc", "cubao", "manila"];
/* A city the map names without its province: suffix match unless the key is
   itself a province (see the note above). */
const CITY_PROVINCE = [
  ["olongapo city sports complex", "Zambales"], ["iloilo city proper", "Iloilo"],
  ["maraouy lipa city batangad", "Batangas"], ["maraouy lipa city", "Batangas"],
  ["marawoy lipa city", "Batangas"], ["cagayan de oro city", "Misamis Oriental"],
  ["cagayan de oro", "Misamis Oriental"], ["general santos city", ""], ["puerto princesa city", "Palawan"],
  ["cabanatuan city", "Nueva Ecija"], ["tacurong city", "Sultan Kudarat"], ["koronadal city", "South Cotabato"],
  ["kidapawan city", "North Cotabato"], ["zamboanga city", "Zamboanga del Sur"], ["pagadian city", "Zamboanga del Sur"],
  ["dumaguete city", "Negros Oriental"], ["bantayan dumaguete city", "Negros Oriental"],
  ["kabankalan city", "Negros Occidental"], ["bacolod city", "Negros Occidental"], ["binalbagan", "Negros Occidental"],
  ["bacolod", "Negros Occidental"], ["ormoc city", "Leyte"], ["iriga city", "Camarines Sur"],
  ["naga city", "Camarines Sur"], ["daet", "Camarines Norte"], ["legazpi city", "Albay"],
  ["tabaco city", "Albay"], ["masbate city", "Masbate"], ["sorsogon city", "Sorsogon"],
  ["roxas city", "Capiz"], ["sibalom", "Antique"], ["catarman", "Northern Samar"],
  ["guiuan", "Eastern Samar"], ["marawi city", "Lanao del Sur"], ["tuguegarao city", "Cagayan"],
  ["cauayan city", "Isabela"], ["santiago city", "Isabela"], ["lagawe", "Ifugao"],
  ["bangued", "Abra"], ["laoag city", "Ilocos Norte"], ["batac city", "Ilocos Norte"],
  ["baguio city", "Benguet"], ["olongapo city", "Zambales"], ["dagupan city", "Pangasinan"],
  ["urdaneta city", "Pangasinan"], ["angeles city", "Pampanga"], ["lucena city", "Quezon"],
  ["batangas city", "Batangas"], ["balayan", "Batangas"], ["dasmariñas city", "Cavite"],
  ["dasmariñas", "Cavite"], ["dasma", "Cavite"], ["calamba city", "Laguna"],
  ["calamba", "Laguna"], ["cabuyao city", "Laguna"], ["mamatid cabuyao", "Laguna"],
  ["cabuyao", "Laguna"], ["lipa city", "Batangas"], ["sm city lipa", "Batangas"], ["lipa", "Batangas"],
  ["tanauan city", "Batangas"], ["marawi", "Lanao del Sur"], ["cebu city", "Cebu"],
  ["mandaue city", "Cebu"], ["danao city", "Cebu"], ["bogo city", "Cebu"],
  ["iloilo city", "Iloilo"], ["iligan city", "Misamis Oriental"], ["bututuan city", "Agusan del Norte"],
  ["butuan city", "Agusan del Norte"], ["cabadbaran city", "Agusan del Norte"], ["davao city", "Davao del Sur"],
  ["surigao city", "Surigao del Norte"], ["puerto princesa", "Palawan"], ["valencia city", "Bukidnon"],
  ["batangas", "Batangas"]
];
/* Provinces under their own names — a value that is only the province keeps
   itself; a value that ends with one gains ", Province". */
const PROVINCES = {
  "maguindanao delnorte": "Maguindanao del Norte",
  "maguindanao del norte": "Maguindanao del Norte",
  "negros occidental": "Negros Occidental",
  "negros oriental": "Negros Oriental",
  "northern samar": "Northern Samar",
  "southern leyte": "Southern Leyte",
  "western samar": "Samar",
  "davao occidental": "Davao Occidental",
  "davao oriental": "Davao Oriental",
  "davao del norte": "Davao del Norte",
  "davao del sur": "Davao del Sur",
  "davao de oro": "Davao de Oro",
  "dinagat islands": "Dinagat Islands",
  "south cotabato": "South Cotabato",
  "sultan kudarat": "Sultan Kudarat",
  "surigao del norte": "Surigao del Norte",
  "surigao del sur": "Surigao del Sur",
  "zamboanga del norte": "Zamboanga del Norte",
  "zamboanga del sur": "Zamboanga del Sur",
  "zamboanga sibugay": "Zamboanga Sibugay",
  "occidental mindoro": "Occidental Mindoro",
  "oriental mindoro": "Oriental Mindoro",
  "camarines norte": "Camarines Norte",
  "camarines sur": "Camarines Sur",
  "mountain province": "Mountain Province",
  "nueva vizcaya": "Nueva Vizcaya",
  "nueva ecija": "Nueva Ecija",
  "la union": "La Union",
  "samar": "Samar",
  "leyte": "Leyte",
  "sulu": "Sulu",
  "tawi-tawi": "Tawi-Tawi",
  "quezon": "Quezon",
  "rizal": "Rizal",
  "romblon": "Romblon",
  "antique": "Antique",
  "aurora": "Aurora",
  "apayao": "Apayao",
  "batanes": "Batanes",
  "bohol": "Bohol",
  "bulacan": "Bulacan",
  "cagayan": "Cagayan",
  "camiguin": "Camiguin",
  "catanduanes": "Catanduanes",
  "cavite": "Cavite",
  "cebu": "Cebu",
  "bukidnon": "Bukidnon",
  "biliran": "Biliran",
  "benguet": "Benguet",
  "batangas": "Batangas",
  "basilan": "Basilan",
  "marinduque": "Marinduque",
  "masbate": "Masbate",
  "pampanga": "Pampanga",
  "pangasinan": "Pangasinan",
  "siquijor": "Siquijor",
  "sorsogon": "Sorsogon",
  "tarlac": "Tarlac",
  "aklan": "Aklan",
  "albay": "Albay",
  "abra": "Abra",
  "agusan del norte": "Agusan del Norte",
  "agusan del sur": "Agusan del Sur",
  "cotabato": "Cotabato",
  "north cotabato": "North Cotabato",
  "eastern samar": "Eastern Samar",
  "guimaras": "Guimaras",
  "ifugao": "Ifugao",
  "ilocos norte": "Ilocos Norte",
  "ilocos sur": "Ilocos Sur",
  "iloilo": "Iloilo",
  "isabela": "Isabela",
  "kalinga": "Kalinga",
  "laguna": "Laguna",
  "lanao del norte": "Lanao del Norte",
  "lanao del sur": "Lanao del Sur",
  "maguindanao": "Maguindanao",
  "misamis occidental": "Misamis Occidental",
  "misamis oriental": "Misamis Oriental",
  "quirino": "Quirino",
  "sarangani": "Sarangani"
};
const PROVINCE_SET = new Set(Object.keys(PROVINCES));
const PROVINCE_BY_LENGTH = Object.keys(PROVINCES).sort((a, b) => b.length - a.length);
const CITY_BY_LENGTH = CITY_PROVINCE.slice().sort((a, b) => b[0].length - a[0].length);
const METRO_BY_LENGTH = METRO_MANILA.slice().sort((a, b) => b.length - a.length);

/* One city of the map, printed "City, Province": a value that already has a
   comma is only proper-cased; otherwise the province is found by name. */
function formatCity(value) {
  let v = String(value == null ? "" : value).replace(/\s+/g, " ").trim()
    .replace(/\s+philippines$/i, " ").replace(/\b\d{4,6}\b/g, " ")
    .replace(/\s+/g, " ").trim();
  if (!v) return "";
  if (v.includes(",")) {
    return v.split(",").map((p) => p.trim()).filter(Boolean).map(properCase).join(", ");
  }
  const low = v.toLowerCase();
  if (low.endsWith("metro manila")) return properCase(v);
  /* "Batangas" on its own is the city; "Balayan Batangas" ends with the
     province, and only the province loop may read it that way. */
  for (const [city, province] of CITY_BY_LENGTH) {
    if (low === city) return province ? properCase(v) + ", " + province : properCase(v);
  }
  for (const province of PROVINCE_BY_LENGTH) {
    if (low === province) return properCase(v);
    if (low.endsWith(" " + province)) {
      return properCase(v.slice(0, v.length - province.length).trim()) + ", " + PROVINCES[province];
    }
  }
  for (const [city, province] of CITY_BY_LENGTH) {
    if (!PROVINCE_SET.has(city) && low.endsWith(" " + city)) {
      return province ? properCase(v) + ", " + province : properCase(v);
    }
  }
  for (const place of METRO_BY_LENGTH) {
    if (low === place || low.endsWith(" " + place)) return properCase(v) + ", Metro Manila";
  }
  return properCase(v);
}

/* The SCHOOL ADDRESS the poster prints: the city the SCHOOL MAP carries for
   this school, converted above; a school the map has no city for (or does not
   know) keeps the address of the row, down to city and province. */
function addressDisplay(value, school) {
  const mapped = text(school) ? SCHOOL_MAP[normKey(school)] : null;
  if (mapped && mapped[1]) return formatCity(mapped[1]);
  const raw = text(value);
  if (!raw) return "";
  const parts = raw.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return raw;
  return parts.slice(-2).map(properCase).join(", ");
}

/* The school as the SCHOOL MAP writes it (owner rule, 2026-12-18); a school
   the map does not know keeps the spelling it came with. */
function schoolDisplay(value) {
  const raw = text(value);
  if (!raw) return "";
  const hit = SCHOOL_MAP[normKey(raw)];
  return hit ? hit[0] : raw;
}

/* The course as the COURSE MAP writes it — every spelling the form has seen
   ("BSA", "B.S IN ACCOUNTANCY", "Bachelor of Science in Accountancy") reads
   as one standard. A course outside the map keeps the B.S. IN rule and the
   capitals. */
function courseDisplay(value) {
  const raw = text(value);
  if (!raw) return "";
  const hit = COURSE_MAP[normKey(raw)];
  if (hit) return hit;
  const match = /^bachelor of science\s*(?:in\s+)?(.+)$/i.exec(raw.trim());
  const course = match ? "B.S. IN " + match[1].trim() : raw.trim();
  return course.replace(/\s+/g, " ").toUpperCase();
}


/* What every shortcut in the eligibility column means — the owner's own
   program list plus the two licensures the staff write (2026-12-18). */
const ELIGIBILITY_NAMES = {
  NCB: "NATIONAL CERTIFIED BOOKKEEPER",
  CFAS: "CERTIFIED FUNDAMENTAL ACCOUNTING SPECIALIST",
  CBLP: "CERTIFIED BUSINESS LAW PARALEGAL",
  CIAS: "CERTIFIED INTERNAL AUDIT SPECIALIST",
  CSA: "CERTIFIED ACCOUNTING SYSTEM AUDITOR",
  CFRS: "CERTIFIED FINANCIAL REPORTING SPECIALIST",
  CTP: "CHARTERED TAX PROFESSIONAL",
  CFMA: "CHARTERED FINANCIAL MANAGEMENT ANALYST",
  CAS: "COST ACCOUNTING SPECIALIST",
  CPS: "CERTIFIED PAYROLL SPECIALIST",
  CJB: "CERTIFIED JUNIOR BOOKKEEPER",
  LPT: "LICENSED PROFESSIONAL TEACHER",
  CPA: "CERTIFIED PUBLIC ACCOUNTANT"
};

/* The Civil Service shortcuts the form still sends, beside the full titles
   the owner standardized on (owner spec, 2026-12-18). */
const CIVIL_SERVICE = {
  "CSE PROFESSIONAL": "CIVIL SERVICE PROFESSIONAL PASSER",
  "CSE PROFESSIONAL PASSER": "CIVIL SERVICE PROFESSIONAL PASSER",
  "CS PROFESSIONAL": "CIVIL SERVICE PROFESSIONAL PASSER",
  "CS PROFESSIONAL PASSER": "CIVIL SERVICE PROFESSIONAL PASSER",
  "CIVIL SERVICE PROFESSIONAL": "CIVIL SERVICE PROFESSIONAL PASSER",
  "CSE SUB-PROFESSIONAL": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "CSE SUBPROFESSIONAL": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "CSE SUB PROFESSIONAL": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "CS SUB-PROFESSIONAL": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "CS SUBPROFESSIONAL": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "CS SUB-PROFESSIONAL PASSER": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "CS SUBPROFESSIONAL PASSER": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "SUB-PROFESSIONAL PASSER": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "SUBPROFESSIONAL PASSER": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "CIVIL SERVICE SUBPROFESSIONAL": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "CIVIL SERVICE SUBPROFESSIONAL PASSER": "CIVIL SERVICE SUB-PROFESSIONAL PASSER",
  "CIVIL SERVICE SUB-PROFESSIONAL": "CIVIL SERVICE SUB-PROFESSIONAL PASSER"
};

/* Spellings the form has actually sent, corrected to the title the owner
   keeps (data review of Form 1, 2026-12-18). */
const TYPO_TITLES = {
  "CERTIFIED BOOKKEPPER": "CERTIFIED BOOKKEEPER",
  "CERTIFIED JUNIOR BOOKKPPEER": "CERTIFIED JUNIOR BOOKKEEPER",
  "NATIONAL CERTIFIED BOKKEEPER": "NATIONAL CERTIFIED BOOKKEEPER",
  "NOTIONAL CERTIFIED BOOKKEEPER": "NATIONAL CERTIFIED BOOKKEEPER",
  "NATIONA CERTIFIED BOOKKEEPER": "NATIONAL CERTIFIED BOOKKEEPER",
  "CERTIFIED PAYROLL SPEALIST": "CERTIFIED PAYROLL SPECIALIST",
  "CIVIL SERVICE PROFESSIONAL PASSSER": "CIVIL SERVICE PROFESSIONAL PASSER",
  "CERTIFIED TAX PROFESIONAL": "CERTIFIED TAX PROFESSIONAL",
  "CERTIFIED PUBLIC ACCOUNT": "CERTIFIED PUBLIC ACCOUNTANT"
};

function expandTitleToken(part) {
  const key = part.trim().replace(/\s+/g, " ");
  return ELIGIBILITY_NAMES[key] || CIVIL_SERVICE[key] || TYPO_TITLES[key] || null;
}

/* A shortcut is never left in the eligibility column: it is expanded to
   its meaning, a code that only repeats what the title already says is
   dropped, and the title ends up in capitals (owner rules, 2026-12-18).
   One cell often holds several titles ("CFMS,NCB", "LPT, CS PROFESSIONAL"):
   every part is expanded on its own and the parts are joined with the
   poster's comma. Nothing changes when no part is a shortcut. */
function eligibilityDisplay(value, program) {
  let title = text(value).toUpperCase();
  if (!title) return "";
  const bare = title.replace(/^\((.+)\)$/, "$1").trim();
  if (ELIGIBILITY_NAMES[bare]) title = ELIGIBILITY_NAMES[bare];
  else {
    const parts = title.split(/\s+and\s+|[,;/&]/);
    let changed = false;
    const grown = parts.map((part) => {
      const found = expandTitleToken(part);
      if (found && found !== part.trim().replace(/\s+/g, " ")) {
        changed = true;
        return found;
      }
      return part;
    });
    if (changed) title = grown.join(", ");
  }
  /* "CERTIFIED ACCOUNTING SYSTEM AUDITOR (CSA)" says it twice. */
  const paren = /^(.*?)\s*\(([A-Z]{2,6})\)$/.exec(title);
  if (paren && ELIGIBILITY_NAMES[paren[2]] === paren[1].trim()) title = paren[1].trim();
  /* The program column already carries the code: the title need not. */
  const code = text(program).trim().toUpperCase();
  if (/^[A-Z]{2,6}$/.test(code)) {
    title = title.replace(
      new RegExp("(^|[^A-Za-z0-9])" + code + "(?![A-Za-z0-9])", "gi"), "$1");
  }
  return title.replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—:,.;]+/, "").replace(/\s+([,.;])/g, "$1").trim();
}

/* One student: the row of the list, what the registration sheet knows about
   the same e-mail, and what is still missing. blocked = no poster can be made. */
function describe(row, reg, duplicates, options) {
  const opts = options || {};
  const email = text(row.sourceEmail).toLowerCase();
  const explicitFields = new Set(Array.isArray(row && row.__explicitFields) ? row.__explicitFields : []);
  const s = { ...row, sourceEmail: email };
  for (const key of REG_KEYS) {
    s[key] = explicitFields.has(key) ? text(row[key]) : (text(row[key]) || (reg ? reg[key] : ""));
  }
  delete s.__explicitFields;
  /* The picture of the list is the one the staff chose. When the list has
     none, or something that is not a Drive link, the picture the student
     uploaded in the registration form is used and the row says so. */
  let pictureNote = "";
  if (opts.fromList !== false && reg) {
    const own = text(row.photo);
    if (own && !driveFileId(own) && driveFileId(reg.photo)) {
      s.photo = reg.photo;
      pictureNote = "photo_not_drive";
    } else if (!own && driveFileId(reg.photo)) {
      s.photo = reg.photo;
      pictureNote = "photo_from_registration";
    }
  }
  s.batch = text(row.batch);
  s.remarks = text(row.remarks);
  if (NOT_APPLICABLE.test(s.eligibility)) s.eligibility = "";
  /* The Phase 1 formatting rules (owner, 2026-12-18) — see the note above
     addressDisplay: the name from its parts, the address down to city and
     province, "B.S. IN" for a Bachelor of Science, and no program code
     repeated inside the eligibility. */
  s.eligibility = eligibilityDisplay(s.eligibility, s.program);
  s.course = courseDisplay(s.course);
  s.address = addressDisplay(s.address, s.school);
  s.school = schoolDisplay(s.school);
  if (text(s.firstName) && text(s.lastName)) s.fullName = displayName(s);
  else if (!s.fullName) s.fullName = fullNameOf(s);
  s.displayName = displayName(s);
  const id = driveFileId(s.photo);
  s.photoFileId = id;
  s.photoUrl = id ? `https://lh3.googleusercontent.com/d/${id}=w400` : "";
  s.consentYes = YES.test(s.consent);
  s.registrationTab = reg ? reg.tab : "";
  const warnings = [];
  const warn = (code, message) => warnings.push({ code, text: message, blocking: BLOCKING.has(code) });
  if (!email) warn("no_email", "No SOURCE EMAIL");
  else if (!EMAIL.test(email)) warn("bad_email", "The e-mail address is not valid");
  else if (!reg && opts.looked !== false) warn("not_found", "Not in the registration sheet");
  if (reg && (duplicates || []).includes(email)) warn("duplicate", "Two registration rows have this e-mail; the later one was used");
  if (!s.fullName) warn("no_name", "No name");
  else if (reg && text(row.lastName) && reg.lastName && norm(row.lastName) !== norm(reg.lastName)) {
    warn("name_differs", `The surname of the list differs from the registration sheet (${reg.lastName})`);
  }
  if (!id) warn("no_photo", "No 2x2 picture");
  else if (pictureNote === "photo_from_registration") warn("photo_from_registration", "No picture link in the list; the picture the student uploaded is used");
  else if (pictureNote === "photo_not_drive") warn("photo_not_drive", "The 2X2 of the list is not a Google Drive link; the picture the student uploaded is used");
  if (!s.consentYes) warn("no_consent", "No consent to post");
  if (!s.program) warn("no_program", "No program");
  if (!s.batch) warn("no_batch", "No batch");
  if (!s.course) warn("no_course", "No course");
  if (!s.school) warn("no_school", "No school");
  if (!s.address) warn("no_address", "No school address");
  if (NO_POST.test(s.remarks)) warn("dont_post", "The remarks say not to post");
  s.warnings = warnings;
  s.blocked = warnings.some(w => BLOCKING.has(w.code));
  s.publicHold = warnings.some(w => w.code === "no_consent" || w.code === "dont_post");
  s.needsAttention = warnings.some(w => w.blocking && w.code !== "no_consent" && w.code !== "dont_post");
  return s;
}

function mergeList(listRows, index) {
  const byEmail = (index && index.byEmail) || new Map();
  const duplicates = (index && index.duplicates) || [];
  const students = (listRows || []).map((row) => {
    const email = text(row.sourceEmail).toLowerCase();
    const reg = EMAIL.test(email) ? byEmail.get(email) || null : null;
    return describe(row, reg, duplicates, { fromList: true });
  });
  return { students, ready: students.filter(s => !s.blocked), blocked: students.filter(s => s.blocked) };
}

/* A row that is already in the tab: the same checks, without the
   registration sheet. */
function intakeRow(row) {
  return describe(row, null, [], { fromList: false, looked: false });
}

/* rows of cells of the tab -> { columns, rows } */
function parseIntake(values) {
  const table = Array.isArray(values) ? values : [];
  const heads = (table[0] || []).map(head);
  const columns = {};
  const fields = [...LIST_FIELDS, ...LIST_EXTRA, ...INTAKE_STATE];
  for (const field of fields) columns[field.key] = heads.indexOf(field.header);
  columns.addedAt = heads.indexOf("ADDED AT");
  columns.addedBy = heads.indexOf("ADDED BY");
  const rows = [];
  for (let i = 1; i < table.length; i++) {
    const cells = table[i] || [];
    if (!cells.some(cell => text(cell))) continue;
    const s = { row: i + 1 };
    for (const field of fields) {
      const index = columns[field.key];
      s[field.key] = index >= 0 ? text(cells[index]) : "";
    }
    s.addedAt = columns.addedAt >= 0 ? text(cells[columns.addedAt]) : "";
    s.addedBy = columns.addedBy >= 0 ? text(cells[columns.addedBy]) : "";
    rows.push(intakeRow(s));
  }
  return { columns, rows };
}

/* What makes a student the same student in the tab. */
function intakeKey(student) {
  return [text(student.sourceEmail).toLowerCase(), norm(student.program), norm(student.batch)].join("|");
}

/* The 14 columns, EXAM DATE, WEEK and the two bookkeeping columns of a new
   row, in the order of INTAKE_HEADERS. */
function intakeValues(student, addedAt, addedBy) {
  return [
    ...LIST_FIELDS.map(f => text(student[f.key])),
    ...LIST_EXTRA.map(f => text(student[f.key])),
    text(addedAt),
    text(addedBy)
  ];
}

/* The cells of a new row in the order of the tab's own headers (heads is the
   header row as it is in the sheet). A column the tab does not have is left
   out, and the empty cells at the end are not written. */
function intakeRowValues(heads, student, addedAt, addedBy) {
  const known = new Map();
  for (const field of [...LIST_FIELDS, ...LIST_EXTRA, ...POSTER_FIELDS]) known.set(field.header, text(student[field.key]));
  known.set("ADDED AT", text(addedAt));
  known.set("ADDED BY", text(addedBy));
  const out = [];
  (heads || []).forEach((header, index) => {
    const key = head(header);
    if (known.has(key)) out[index] = known.get(key);
  });
  for (let i = 0; i < out.length; i++) if (out[i] === undefined) out[i] = "";
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

/* ---------- names and page addresses ---------- */

const isEmail = (value) => EMAIL.test(text(value).toLowerCase());

/* The name a student is called in an e-mail: the first name, or the first
   word of the full name. */
function firstNameOf(student) {
  const first = text(student && student.firstName);
  if (first) return first;
  return text(student && student.fullName).split(/\s+/)[0] || "";
}

/* The title of the page: FIRST M. LAST, PROGRAM */
function titleNameOf(student) {
  const name = displayName(student);
  const program = text(student && student.program).toUpperCase();
  return [name, program].filter(Boolean).join(", ");
}

/* The last part of a page address: the title in small letters, with a dash
   where there is a space or a punctuation mark. Letters such as ñ stay. */
function pageSlug(title) {
  return text(title).normalize("NFC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

/* The address a page will have: https://www.acti-passers.com/p/<slug>.html */
function pageUrl(blogUrl, title) {
  const base = text(blogUrl).replace(/\/+$/, "");
  const slug = pageSlug(title);
  return base && slug ? `${base}/p/${slug}.html` : "";
}

/* ---------- the file of the results ---------- */

/* What the columns of the results file may be called. */
const RESULT_FIELDS = [
  { key: "sourceEmail", header: "EMAIL", match: ["EMAIL", "EMAILADDRESS", "SOURCEEMAIL", "STUDENTEMAIL"] },
  { key: "firstName", header: "FIRST NAME", match: ["FIRSTNAME", "FIRST", "GIVENNAME"] },
  { key: "middleName", header: "MIDDLE NAME", match: ["MIDDLENAME", "MIDDLE", "MIDDLEINITIAL"] },
  { key: "lastName", header: "LAST NAME", match: ["LASTNAME", "LAST", "SURNAME", "FAMILYNAME"] },
  { key: "fullName", header: "FULL NAME", match: ["FULLNAME", "NAME", "COMPLETENAME", "STUDENTNAME"] },
  /* "Grade/25.00" and "Score /50" are the headers of a quiz exported from a
     form: the grade is out of its own scale, not out of 100. Both are read as
     a grade, and the number after the slash is the scale. */
  { key: "grade", header: "GRADE", match: ["GRADE", "FINALGRADE", "SCORE", "PERCENTAGE", "RATING", "OVERALLGRADE", "AVERAGE", "TOTALSCORE", "RAWSCORE"] },
  { key: "result", header: "RESULT", match: ["RESULT", "STATUS", "PASSED", "PASSFAIL", "OUTCOME", "REMARKS", "REMARK", "VERDICT", "ASSESSMENT", "RESULTOFEXAM"] },
  { key: "examDate", header: "EXAM DATE", match: ["EXAMDATE", "DATEOFEXAM", "EXAMINATIONDATE", "DATE"] },
  { key: "program", header: "PROGRAM", match: ["PROGRAM", "PROGRAMS", "CERTIFICATIONPROGRAM", "CERTIFICATIONPROGRAMS"] },
  { key: "batch", header: "BATCH", match: ["BATCH", "BATCHNO", "BATCHNUMBER"] },
  /* The number of the certificate and of the membership ID are the same
     number, so one column carries both. It is read here because the file of
     passers is where the staff put it. */
  { key: "certNumber", header: "CERT. NO.", match: ["CERTNO", "CERTNUMBER", "MEMBERSHIPNO", "MEMBERSHIPNUMBER", "MEMBERNO"] },
  { key: "posterUrl", header: "POSTER LINK", match: ["POSTERLINK", "POSTER", "POSTERURL", "PUBMAT", "PUBMATLINK", "POSTERPICTURE"] }
];
const RESULT_HEADERS = RESULT_FIELDS.map(f => f.header);
const RESULT_MATCH = new Map();
for (const field of RESULT_FIELDS) for (const alias of field.match) RESULT_MATCH.set(alias, field.key);
const PASSING_GRADE = 75;
/* The lines a sheet keeps under the students: an average, a total, a count. */
const SUMMARY_ROW = /^(OVERALL|TOTAL|AVERAGE|MEAN|SUMMARY|GRANDAVERAGE|OVERALLAVERAGE|CLASS)($|[^A-Z])|AVERAGE$/;

/* rows of cells -> { headers, fields, rows }. The header is the first row
   with the e-mail column, or with two known column names. */
function resultsFromRows(rows) {
  const table = (rows || []).slice(0, 5000);
  let headerAt = -1;
  for (let i = 0; i < Math.min(table.length, 10); i++) {
    const keys = (table[i] || []).map(cell => RESULT_MATCH.get(norm(cell))).filter(Boolean);
    if (keys.includes("sourceEmail") || keys.length >= 2) { headerAt = i; break; }
  }
  if (headerAt < 0) return { headers: [], fields: {}, rows: [] };
  const headers = (table[headerAt] || []).map(text);
  const fields = {};
  /* The scale of a column called "Grade/25.00": the grade is out of 25, not
     out of 100. A header without a slash has no scale. */
  const scales = {};
  headers.forEach((header, index) => {
    const bare = norm(String(header).replace(/\s*[\/]\s*\d+(\.\d+)?\s*$/, ""));
    const key = RESULT_MATCH.get(bare) || RESULT_MATCH.get(norm(header));
    if (key && fields[key] === undefined) {
      fields[key] = index;
      const scale = /[\/]\s*(\d+(?:\.\d+)?)\s*$/.exec(String(header));
      if (key === "grade" && scale && Number(scale[1]) > 0) scales.grade = Number(scale[1]);
    }
  });
  const out = [];
  for (let i = headerAt + 1; i < table.length; i++) {
    const row = table[i] || [];
    const student = { line: i + 1 };
    let any = false;
    for (const field of RESULT_FIELDS) {
      const index = fields[field.key];
      const value = index === undefined ? "" : text(row[index]);
      student[field.key] = field.key === "sourceEmail" ? value.toLowerCase() : value;
      if (value) any = true;
    }
    if (!student.fullName) student.fullName = fullNameOf(student);
    /* A row that names nobody and reaches nobody is not a student: the empty
       rows at the foot of a sheet. A summary line ("Overall average") is not
       a student either, even though it has a name in the name column. */
    const nobody = (!student.sourceEmail && !norm(student.fullName)) ||
      SUMMARY_ROW.test(norm(student.fullName) || norm(student.result));
    if (!nobody) {
      /* "24 out of 25" is 96%, not 24%. The scale is kept on the row, so the
         check and the save read the same grade the same way. */
      if (scales.grade) student.gradeScale = scales.grade;
      out.push(student);
    }
  }
  return { headers, fields, scales, rows: out };
}

/* What the file says about the exam -> "PASSED" | "FAILED" | "" */
function normalizeResult(value) {
  const v = norm(value);
  if (!v) return "";
  if (/^(PASSED|PASS|PASSER|QUALIFIED|OK)$/.test(v)) return "PASSED";
  if (/^(FAILED|FAIL|FAILURE|NOTPASSED|NONPASSER|DIDNOTPASS|NOTQUALIFIED|RETAKE|RETAKER)$/.test(v)) return "FAILED";
  return "";
}

/* A grade -> "PASSED" | "FAILED" | "". "88", "88%" and "0.88" are the same
   grade; a grade that is not a number says nothing. */
function resultFromGrade(value, passing, scale) {
  const raw = text(value).replace(/[%,\s]/g, "");
  if (!raw) return "";
  const number = Number(raw);
  if (!Number.isFinite(number)) return "";
  const limit = Number(passing) > 0 ? Number(passing) : PASSING_GRADE;
  const outOf = Number(scale) > 0 ? Number(scale) : 100;
  /* A grade is turned into a percentage first: 24 out of 25 is 96%, and "88"
     out of nothing is still 88%. */
  const percent = number > 0 && number <= 1 && outOf === 100 ? number * 100 : (number / outOf) * 100;
  return percent >= limit ? "PASSED" : "FAILED";
}

/* What the file says about one row: "PASSED", "FAILED" or "". */
function resultOf(row, passing) {
  return normalizeResult(row && row.result) || resultFromGrade(row && row.grade, passing, row && row.gradeScale);
}

/* The ways a name may be written in the file. */
function nameKeys(student) {
  const first = text(student.firstName);
  const last = text(student.lastName);
  const keys = [norm(student.fullName), norm(displayName(student))];
  if (first || last) { keys.push(norm(first + last)); keys.push(norm(last + first)); }
  return [...new Set(keys.filter(Boolean))];
}

/* The rows of the result file against the rows of the tab.
   A student is found by e-mail first, then by name; a program or batch the
   file names must agree with the tab. Returns what matched and what did not. */
function matchResults(resultRows, intakeRows, options) {
  const passing = options && Number(options.passing) > 0 ? Number(options.passing) : PASSING_GRADE;
  const byEmail = new Map();
  const byName = new Map();
  for (const row of intakeRows || []) {
    const email = text(row.sourceEmail).toLowerCase();
    if (email) { if (!byEmail.has(email)) byEmail.set(email, []); byEmail.get(email).push(row); }
    for (const key of nameKeys(row)) { if (!byName.has(key)) byName.set(key, []); byName.get(key).push(row); }
  }
  const agree = (a, b) => !text(a) || !text(b) || norm(a) === norm(b);
  const matched = [];
  const unmatched = [];
  const ambiguous = [];
  const used = new Map();
  for (const r of resultRows || []) {
    const email = text(r.sourceEmail).toLowerCase();
    let candidates = email && byEmail.has(email) ? byEmail.get(email) : [];
    let matchedBy = "email";
    if (!candidates.length && !(options && options.emailOnly)) {
      const hit = nameKeys(r).map(key => byName.get(key)).find(Boolean);
      if (hit) { candidates = hit; matchedBy = "name"; }
    }
    candidates = candidates.filter(c => agree(r.program, c.program) && agree(r.batch, c.batch));
    const entry = {
      line: r.line, email, fullName: text(r.fullName), grade: text(r.grade), gradeScale: r.gradeScale || 0, examDate: text(r.examDate),
      program: text(r.program), batch: text(r.batch),
      /* The name of the file as well as the name of the tab, so the certificate
         list can show where the two disagree. */
      firstName: text(r.firstName), middleName: text(r.middleName), lastName: text(r.lastName),
      certNumber: text(r.certNumber),
      result: resultOf(r, passing)
    };
    if (!candidates.length) {
      unmatched.push({ ...entry, reason: email ? "no student with this e-mail in the tab" : "no e-mail, and no name that matches a student" });
      continue;
    }
    if (candidates.length > 1) {
      ambiguous.push({ ...entry, rows: candidates.map(c => c.row), reason: "more than one student matches" });
      continue;
    }
    const student = candidates[0];
    if (used.has(student.row)) {
      ambiguous.push({ ...entry, rows: [student.row], reason: `row ${student.row} is already set by line ${used.get(student.row)}` });
      continue;
    }
    used.set(student.row, r.line);
    matched.push({
      ...entry, row: student.row, matchedBy,
      student: {
        row: student.row, sourceEmail: text(student.sourceEmail), fullName: text(student.fullName),
        displayName: displayName(student), program: text(student.program), batch: text(student.batch),
        result: text(student.result), grade: text(student.grade)
      }
    });
  }
  return { matched, unmatched, ambiguous };
}

/* ---------- phase 4: the certificate and membership lists ---------- */

/* The parts of a name, kept as the registration wrote them. The registration
   sheet is the source of truth, so its case and its punctuation stay: "Ma.",
   "Niña", "De los Reyes" and a "Jr." are not rewritten. */
function nameParts(student) {
  return {
    first: text(student && student.firstName),
    middle: NOT_APPLICABLE.test(text(student && student.middleName)) ? "" : text(student && student.middleName),
    last: text(student && student.lastName),
    suffix: text(student && student.suffix)
  };
}

/* Proper case, keeping what is already a capital on purpose: "Ma." stays
   "Ma.", "Niña" stays "Niña", "Mc" and "dela" are not guessed at. Only a word
   written in ALL CAPS or all small letters is rewritten. */
function properCase(value) {
  const raw = text(value);
  if (!raw) return "";
  /* A name that is already mixed case was written that way on purpose: "Ma.",
     "McArthur", "dela Cruz" are kept. A name that is all capitals (Ñ
     included) or all small letters is rewritten. */
  const letters = raw.match(/\p{L}/gu) || [];
  const allUpper = letters.length > 0 && letters.every(ch => ch === ch.toUpperCase());
  const allLower = letters.length > 0 && letters.every(ch => ch === ch.toLowerCase());
  if (!allUpper && !allLower) return raw;
  return raw.toLowerCase().replace(/(^|[\s.'-])(\p{L})/gu, (all, before, ch) => before + ch.toUpperCase());
}

/* "Dela" -> "D." The middle name of a certificate is an initial; a middle name
   that is already an initial keeps its dot. */
function initialOf(middle) {
  const raw = text(middle).replace(/\./g, " ").trim();
  const word = raw.split(/\s+/).filter(Boolean)[0];
  return word ? word.charAt(0).toUpperCase() + "." : "";
}

/* The first-name field of a membership ID must not carry the middle initial:
   the middle name has its own column. Some exam lists put that initial at the
   end of FIRST NAME as well as keeping the whole middle name in MIDDLE NAME
   ("KHATRISSE JOY U." + "UNTALAN"). Remove it from the first-name field, and
   collapse an initial repeated inside that field ("NORJANAH B. B."). */
function membershipFirstName(student) {
  let first = text(student && student.firstName).replace(/\s+/g, " ").trim();
  const p = nameParts(student);
  const middle = p.middle;
  const dropTail = (whole, tail) => {
    const end = " " + tail.toUpperCase();
    return tail && whole.toUpperCase().endsWith(end) ? whole.slice(0, whole.length - tail.length).trim() : whole;
  };
  const withoutMiddle = dropTail(first, middle);
  if (middle && withoutMiddle !== first && withoutMiddle.split(/\s+/).filter(Boolean).length >= 2) first = withoutMiddle;
  first = dropTail(first, p.last);
  while (true) {
    const collapsed = first.replace(/(^|\s)(\p{L})\.?\s+\2\.?(?=\s|$)/giu, "$1$2.").replace(/\s+/g, " ").trim();
    if (collapsed === first) break;
    first = collapsed;
  }
  const firstTail = /(?:^|\s)(\p{L})\.?$/u.exec(first);
  const middleInitial = initialOf(middle).replace(/\./g, "");
  if (firstTail && middleInitial && firstTail[1].toUpperCase() === middleInitial.toUpperCase()) {
    first = first.replace(/\s+\p{L}\.?$/u, "").trim();
  }
  return first;
}

/* The certificate name uses one middle initial. displayName already handles
   an initial typed in FIRST NAME, a repeated initial inside that field, and a
   whole middle name accidentally repeated at its end. Reuse that same
   canonicalization here, then restore the certificate's proper case. */
function certificateName(student) {
  const p = nameParts(student);
  const name = displayName(student);
  if (!name) return properCase(text(student && student.fullName));
  return [properCase(name), properCase(p.suffix)].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

/* The name a membership ID carries: the normalized first-name field and the
   whole middle name, in capitals. */
function membershipName(student) {
  const p = nameParts(student);
  if (!p.first && !p.last) return text(student && student.fullName).toUpperCase();
  return [membershipFirstName(student), p.middle, p.last, p.suffix]
    .map(part => text(part).toUpperCase()).filter(Boolean)
    .join(" ").replace(/\s+/g, " ").trim();
}

/* The one name a comparison uses. Case, a dot after an initial and the order
   of the words do not make a difference. */
const nameCompare = (value) => text(value).normalize("NFC").toUpperCase()
  .replace(/[^A-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

/* Does an initial agree with a whole middle name? "V." agrees with "Villanueva"
   and with "V"; "M." does not agree with "Untalan". */
function initialAgrees(initial, whole) {
  const a = nameCompare(initial).replace(/\s/g, "");
  const b = nameCompare(whole).replace(/\s/g, "");
  if (!a || !b) return true;
  return a.charAt(0) === b.charAt(0);
}

/* Compares the name the registration carries with the name the result file
   carries. A difference is not corrected: it is reported, so the staff can look
   at the paper before a certificate is printed. The certificate itself always
   uses the registration side. */
function nameDiscrepancy(reg, upload) {
  const parts = [];
  const r = nameParts(reg || {});
  const u = nameParts(upload || {});
  const whole = (value) => text(value);
  for (const key of ["first", "last"]) {
    const a = nameCompare(r[key]);
    const b = nameCompare(u[key]);
    if (!a || !b || a === b) continue;
    parts.push(key === "first"
      ? `first name: registration "${whole(r.first)}", result file "${whole(u.first)}"`
      : `last name: registration "${whole(r.last)}", result file "${whole(u.last)}"`);
  }
  if (r.middle && u.middle && !initialAgrees(initialOf(r.middle), u.middle)) {
    parts.push(`middle name: registration "${whole(r.middle)}", result file "${whole(u.middle)}"`);
  }
  if (!u.first && !u.last && !u.middle) {
    const a = nameCompare(fullNameOf(r));
    const b = nameCompare(upload && upload.fullName);
    if (a && b && a !== b) parts.push(`full name: registration "${fullNameOf(r)}", result file "${text(upload.fullName)}"`);
    else if (!a && b) parts.push("");
  }
  return parts.filter(Boolean);
}

/* Rows of cells -> the text of a CSV file. The results of a linked workbook
   are turned into the same CSV an uploaded file would have been, so both paths
   run the same code from there on. */
function csvCell(value) {
  const raw = text(value);
  return /[",\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

function toCsv(headers, rows) {
  const lines = [Array.isArray(headers) ? headers : []];
  for (const row of rows || []) lines.push(Array.isArray(row) ? row : []);
  return lines.map(line => line.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

module.exports = {
  DEFAULT_REGISTRATION_SHEET_ID,
  INTAKE_TAB,
  LIST_FIELDS,
  LIST_HEADERS,
  LIST_EXTRA,
  POSTER_FIELDS,
  INTAKE_STATE,
  INTAKE_HEADERS,
  BLANK_TAB,
  BLANK_HEADERS,
  REG_KEYS,
  BLOCKING,
  norm,
  parseCsv,
  readList,
  readResults,
  resultsHeaderAt,
  sheetReport,
  listHeaderAt,
  joinResultTabs,
  RESULT_TAB_NAMES,
  RESULT_TAB_PAIR,
  NOT_RESULT_TAB,
  listFromRows,
  isEmail,
  firstNameOf,
  titleNameOf,
  pageSlug,
  pageUrl,
  RESULT_FIELDS,
  RESULT_HEADERS,
  PASSING_GRADE,
  resultsFromRows,
  normalizeResult,
  resultFromGrade,
  resultOf,
  matchResults,
  findRegistrationColumns,
  registrationHeaderRow,
  indexRegistration,
  driveFileId,
  driveFolderId,
  sheetIdFrom,
  fullNameOf,
  displayName,
  addressDisplay,
  courseDisplay,
  schoolDisplay,
  formatCity,
  eligibilityDisplay,
  describe,
  mergeList,
  intakeRow,
  parseIntake,
  intakeKey,
  intakeValues,
  intakeRowValues,
  nameParts,
  properCase,
  initialOf,
  certificateName,
  membershipFirstName,
  membershipName,
  nameCompare,
  initialAgrees,
  nameDiscrepancy,
  toCsv,
  csvCell
};
