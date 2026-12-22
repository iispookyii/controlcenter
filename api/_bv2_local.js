/* ==========================================================================
   CONTROL CENTER — BLOGGER AUTO V2: LOCAL VERCEL ACTIONS (`api/_bv2_local.js`)
   --------------------------------------------------------------------------
   Handled directly by Vercel (Google Sheets REST API) for `/api/blogger-v2`
   WITHOUT editing or redeploying the Apps Script `Code.gs` Web App:

     • emailSetupRead       (read-only: EMAIL TEMPLATE, EMAIL PROGRAMS, EMAIL INSTITUTES)
     • emailTemplateSave    (writes ONLY V2 `EMAIL TEMPLATE` B & C of PASSED and FAILED)
     • emailProgramSave     (writes ONLY the one program's row in V2 `EMAIL PROGRAMS`)
     • emailInstituteSave   (writes ONLY the one institute's row in V2 `EMAIL INSTITUTES`)
     • previewExamList      (zero-write preview of pre-exam examinee list upload)
     • applyExamList        (merges uploaded examinees into V2 STUDENTS, PROGRAM
                             GROUPS mirror, FOR POSTER, SCHEDULE (when date given)
                             and `EXAM LIST UPLOADS` — ALL inside the V2 workbook)
     • reapplyExamList      (re-merges `EXAM LIST UPLOADS` into V2 PROGRAM GROUPS mirror
                             after `Sync SOURCE & PROGRAM` so uploaded batches remain
                             in `group` dropdowns and poster candidate pool)

   Hard safety rules:
     • `assertV2Target` refuses ANY write whose spreadsheet id is not the fixed
       ACTI BLOGGER V2 workbook (`1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY`).
       External workbooks (`1Yzru0...` registration, `18Rk...` master intake)
       are ONLY ever read (`GET`).
     • Existing rows in `STUDENTS` are updated ONLY in `A:Q` (plus `AG` timestamp):
       `PAGE ID`, `PAGE STATUS`, `LIVE URL`, `QR`, `RESULT`, `GRADE`, `CERT NO.`,
       `EMAIL STATUS`, etc. (`R:AF`) are NEVER written on existing rows.
     • Existing `FOR POSTER` rows are updated ONLY in `A:P` (col Q `RESULT` is never touched).
     • Existing `PROGRAM` mirror rows are updated ONLY in `A:D` (`FIRST NAME`,
       `LAST NAME`, `EMAIL ADDRESS`, `GROUPS`) — manual `CERT NUMBER`, `MANUAL 2X2`,
       `MANUAL SIGNATURE` (`E:G`) on existing rows are preserved.
     • Signature (`SOURCE` col Y / `STUDENTS` col N) NEVER goes into poster remarks.
     • Preview → Apply lock: `applyExamList` requires `previewHash` matching the
       SHA-256 computed from a fresh preview of the exact uploaded file + inputs.
     • Pure top-level require (no network / no sheet calls at require time).
   ========================================================================== */
"use strict";

const crypto = require("crypto");
const google = require("./_google");
const intake = require("./_intake");
const { readSheets, writeXlsx } = require("./_xlsx");
const emailLib = require("./_email");

const V2_SS_ID = "1xaW06oAS7CbrbIGk-Bkg6EWedyHK3m0l4GSwOUURWVY";
const DEFAULT_INTAKE_SOURCE_ID = "1Yzru0_T4mpLmhktmgN4D1sWKXUB6HJXdlygYGdtvMVk"; // ACTI Registration — READ ONLY
const DEFAULT_MASTER_SOURCE_ID = "18RkOjQvqMqAcZPD-YRymzCr8DNXgtOkoZqacVIWZ5C0"; // Master intake — READ ONLY
const MAX_UPLOAD_BYTES = 2.5 * 1024 * 1024;

const PROGRAM_CODES = ["NCB", "CJB", "CTP", "CBLP", "CAS", "CSA", "CIAS", "CPS", "CFRS", "CFMA", "CFAS", "QB&XA"];
const PROGRAM_NAMES = {
  NCB: "National Certified Bookkeeper",
  CJB: "Certified Junior Bookkeeper",
  CTP: "Chartered Tax Professional",
  CBLP: "Certified Business Law Paralegal",
  CAS: "Cost Accounting Specialist",
  CSA: "Certified Accounting System Auditor",
  CIAS: "Certified Internal Audit Specialist",
  CPS: "Certified Payroll Specialist",
  CFRS: "Certified Financial Reporting Specialist",
  CFMA: "Chartered Financial Management Analyst",
  CFAS: "Certified Fundamental Accounting Specialist",
  "QB&XA": "QuickBooks ProAdvisor and Xero Advisor"
};
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SHARED_EMAILS = { "operations@actinst.com": true, "examresults@acti.ph": true };
const NOT_APPLICABLE = /^(n\/?a|na|none|-+|n)$/i;
const NO_POST_RE = /don'?t\s*post|do\s+not\s+post|never\s*post|huwag\s*i?\s*post/i;
const YES_RE = /^(yes|y|true|1|oo|yes po|oo po)$/i;
const NO_FB_RE = /^(no|n|false|0|hindi|no po|hindi po)$/i;
const SURNAME_PARTICLES = { DE: true, DELA: true, DEL: true, LAS: true, LOS: true, LA: true, EL: true, DI: true, DA: true, DO: true, VAN: true, VON: true, SAN: true, SANTA: true };

const STUDENT_HEADERS = ["EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "PROGRAM", "BATCH", "EXAM DATE", "ELIGIBILITY", "COURSE", "SCHOOL", "ADDRESS", "2X2", "SIGNATURE", "CONSENT", "REMARKS", "TITLE NAME", "PAGE ID", "PAGE STATUS", "LIVE URL", "QR LINK", "QR FILE ID", "QR STATUS", "QR PAGE URL", "RESULT", "GRADE", "CERT NO.", "RESULT AT", "NAME DIFFERENCE", "EMAIL STATUS", "EMAIL AT", "POSTER LINK", "LAST UPDATED"];
const ST_TEXT_COLS = [17, 21, 26]; // R PAGE ID, V QR FILE ID, AA CERT NO. (never written on existing rows)
const FP_HEADERS = ["SOURCE EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "ELIGIBILITY", "COURSE", "SCHOOL", "ADDRESS", "2X2", "CONSENT", "REMARKS", "PROGRAM", "BATCH", "EXAM DATE", "WEEK", "RESULT"];
const PROG_HEADERS = ["FIRST NAME", "LAST NAME", "EMAIL ADDRESS", "GROUPS", "CERT NUMBER", "MANUAL 2X2", "MANUAL SIGNATURE"];
const SCHED_HEADERS = ["PROGRAM CODE", "PROGRAM", "BATCH", "REGISTRATION UNTIL", "REVIEW PERIOD", "EXAM DATE", "EXTENDED DATE", "NOTE", "EXTENDED BY"];

const UPLOAD_TAB = "EXAM LIST UPLOADS";
const UPLOAD_HEADERS = ["UPLOADED AT", "PROGRAM", "BATCH", "EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "EXAM DATE", "RESOLVED JSON"];

const EP_KEYS = emailLib.PROGRAM_FIELDS.map(f => f.key);
const EP_HEADS = emailLib.PROGRAM_FIELDS.map(f => f.header);
const EI_KEYS = emailLib.INSTITUTE_FIELDS.map(f => f.key);
const EI_HEADS = emailLib.INSTITUTE_FIELDS.map(f => f.header);

const PLACEHOLDERS = emailLib.PLACEHOLDERS.map(p => ({
  name: p.name, group: p.group, token: "[" + p.name + "]", optional: !!p.optional
}));
const PLACEHOLDER_KEYS = new Set(PLACEHOLDERS.map(p => p.token.slice(1, -1).toUpperCase()));

/* ==========================================================================
   PURE HELPERS — faithful ports of V2 engine (`00_config`, `01_util`, `02_names`,
   `05_poster`) so sheet rows match what the Apps Script engine expects.
   ========================================================================== */
function up(v) { return String(v === null || v === undefined ? "" : v).toUpperCase().trim(); }
function text(v) { return String(v === null || v === undefined ? "" : v).trim(); }
function cleanOneLine(v) { return String(v === null || v === undefined ? "" : v).replace(/[\t\r\n]+/g, " ").replace(/\s+/g, " ").trim(); }
function hkey(v) { return up(v).replace(/[^A-Z0-9]/g, ""); }
function normEmail(v) { return text(v).toLowerCase().replace(/\s+/g, ""); }
function isEmail(v) { return EMAIL_RE.test(normEmail(v)); }
function isSharedEmail(v) { return !!SHARED_EMAILS[normEmail(v)]; }
function lettersKey(s) { return String(s || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z0-9]/g, ""); }
function normBatch(b) { return up(b); }
function batchNumber(v) { var raw = normBatch(v).replace(/\s*\([^)]*\)\s*$/, "").trim(), m = /(\d+)\s*$/.exec(raw); return m ? String(Number(m[1])) : ""; }
function sameBatch(a, b) {
  var x = normBatch(a), y = normBatch(b);
  if (!x || !y) return !x && !y;
  if (x === y) return true;
  var nx = batchNumber(x), ny = batchNumber(y);
  if (!nx || !ny || nx !== ny) return false;
  var tx = x.replace(/\d+\s*$/, "").trim(), ty = y.replace(/\d+\s*$/, "").trim();
  return !tx || !ty || tx === ty || tx.endsWith(ty) || ty.endsWith(tx);
}
function firstWordClean(v) {
  var s = cleanOneLine(v).split(/\s+/)[0] || "";
  return s.replace(/[^A-Za-zÑñ.'-]/g, "");
}
function looksLikeUrl(v) { return /^https?:\/\//i.test(text(v)) || /drive\.google|docs\.google/i.test(text(v)); }

function noMiddle(m) {
  var s = text(m);
  if (!s || NOT_APPLICABLE.test(s)) return true;
  if (/http|www\.|drive\.google|docs\.google/i.test(s)) return true;
  return !/[A-ZÑa-zñ0-9]/.test(s);
}
function stripStaffNotes(v) {
  var s = String(v === null || v === undefined ? "" : v).replace(/[\t\r\n]+/g, " ").replace(/https?:\/\/\S+/gi, " ");
  s = s.replace(/([^\s])w\/\s*gc\s*link/gi, "$1");
  s = s.replace(/\bw\/\s*gc\s*link/gi, " ").replace(/w\/\s*gc\s*link/gi, " ");
  s = s.replace(/\([^)]*(?:LINK|PAID|LMS|GC\s*LINK)[^)]*\)/gi, " ");
  s = s.replace(/\b(?:WAITING\s+FOR\s+LMS\s+LINK|FOR\s+LMS\s+LINK|LMS\s+LINK)\b/gi, " ");
  s = s.replace(/\b[A-Z]{2,6}\s+TO\s+CSA\s+\d+\b/gi, " ");
  s = s.replace(/\bCIAS\s+\d+\b/gi, " ");
  s = s.replace(/\bCSA\s+(?:BATCH\s*)?\d+\b/gi, " ");
  s = s.replace(/\bBATCH\s+\d+\b/gi, " ");
  s = s.replace(/\bPAID\s*[\d,\.]+/gi, " ").replace(/(?:PHP|₱)\s*[\d,]+(?:\.\d+)?/gi, " ");
  s = s.replace(/\s+\./g, ".").replace(/\s+/g, " ").trim();
  return s.replace(/^[\s,\-]+|[\s,\-]+$/g, "").trim();
}
function dropTailPhrase(whole, tail) {
  var w = text(whole).replace(/\s+/g, " ").trim(), t = text(tail).replace(/\s+/g, " ").trim();
  if (!w || !t) return w;
  if (w.toUpperCase().endsWith(" " + t.toUpperCase())) return w.slice(0, w.length - t.length).replace(/[\s,.]+$/, "").trim();
  return w;
}
function initialOf(middle) {
  var raw = text(middle).replace(/\./g, " ").trim(), w = raw.split(/\s+/).filter(Boolean)[0];
  return w ? w.charAt(0).toUpperCase() + "." : "";
}
function splitFullSimple(fullStr) {
  var c = stripStaffNotes(fullStr).toUpperCase().replace(/\s*,\s*/g, " ");
  c = c.replace(/\s+(QB&XA|NCB|CJB|CTP|CBLP|CAS|CSA|CIAS|CPS|CFRS|CFMA|CFAS)$/i, "").trim();
  c = stripStaffNotes(c);
  var toks = c.split(/\s+/).filter(Boolean);
  if (!toks.length) return { first: "", middle: "", last: "" };
  if (toks.length === 1) return { first: toks[0], middle: "", last: "" };
  var lastStart = toks.length - 1;
  while (lastStart > 0 && SURNAME_PARTICLES[toks[lastStart - 1]]) lastStart--;
  var last = toks.slice(lastStart).join(" "), rest = toks.slice(0, lastStart);
  var middle = "", fp = [];
  for (var i = 0; i < rest.length; i++) {
    if (/^[A-ZÑ]\.?$/i.test(rest[i])) { if (!middle) middle = rest[i].replace(/\./g, "").toUpperCase(); }
    else fp.push(rest[i]);
  }
  if (!fp.length) fp = rest.slice(0, 1);
  return { first: fp.join(" "), middle: middle, last: last };
}
function cleanNameFields(rawFirst, rawMiddle, rawLast) {
  var sF = stripStaffNotes(rawFirst).replace(/,/g, " ").replace(/\s+/g, " ").toUpperCase().trim();
  var sM = stripStaffNotes(rawMiddle).replace(/\s+/g, " ").toUpperCase().trim();
  var sL = stripStaffNotes(rawLast).replace(/\s+/g, " ").toUpperCase().trim();
  if (noMiddle(sM)) sM = "";
  if (sM && sM === sL) sM = "";
  if (sL && sF.length > sL.length && sF.endsWith(" " + sL)) sF = sF.slice(0, sF.length - sL.length).trim();
  if (sM) {
    var wo = dropTailPhrase(sF, sM);
    if (wo !== sF && wo.split(/\s+/).filter(Boolean).length >= 2) sF = wo;
  }
  var prev;
  do {
    prev = sF;
    sF = sF.replace(/(^|\s)([A-ZÑ])\.\s+\2\.?(?=\s|$)/g, "$1$2.").replace(/\s+/g, " ").trim();
  } while (sF !== prev);
  var mi = "";
  var tm = /(?:^|\s)([A-ZÑ])\.?$/i.exec(sF);
  if (tm) {
    var tailI = tm[1].toUpperCase();
    sF = sF.slice(0, sF.length - tm[0].length).trim();
    mi = sM ? initialOf(sM) : (tailI + ".");
  } else if (sM) mi = initialOf(sM);
  var full = [sF, mi, sL].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  return { firstName: sF, middleName: sM, lastName: sL, mi: mi, posterFirst: [sF, mi].filter(Boolean).join(" "), fullName: full };
}
function middleForStudents(c) {
  var m = text(c.middleName).replace(/\./g, "");
  return m || (c.mi ? c.mi.replace(/\./g, "") : "");
}
function posterMiddleName(c) {
  var m = up(c.middleName || "");
  if (!m || /^[A-ZÑ]\.?$/i.test(m)) return ""; // single-letter initial is already inside `posterFirst` (`MAXENE FLOR O.`)
  return m;
}

function programCodeOf(v) {
  var s = up(v);
  if (!s) return "";
  if (s.indexOf("QB") === 0 && (s.indexOf("XERO") >= 0 || s.indexOf("&") >= 0)) return "QB&XA";
  var tok = s.split(/[\s\-\/]/)[0].replace(/[^A-Z&]/g, "");
  if (PROGRAM_CODES.indexOf(tok) >= 0) return tok;
  var m = s.match(/^(QB&XA|NCB|CJB|CTP|CBLP|CFMA|CFRS|CFAS|CIAS|CPS|CSA|CAS)(?=\s|$)/);
  if (m) return m[1];
  if (s.indexOf("QUICKBOOK") >= 0 || s.indexOf("XERO") >= 0) return "QB&XA";
  if (s.indexOf("PARALEGAL") >= 0 || s.indexOf("BUSINESS LAW") >= 0) return "CBLP";
  if (s.indexOf("PAYROLL") >= 0) return "CPS";
  if (s.indexOf("INTERNAL AUDIT") >= 0) return "CIAS";
  if (s.indexOf("FUNDAMENTAL") >= 0) return "CFAS";
  if (s.indexOf("FINANCIAL REPORTING") >= 0) return "CFRS";
  if (s.indexOf("FINANCIAL MANAGEMENT") >= 0) return "CFMA";
  if (s.indexOf("SYSTEM AUDITOR") >= 0) return "CSA";
  if (s.indexOf("COST ACCOUNT") >= 0) return "CAS";
  if (s.indexOf("JUNIOR BOOKKEEP") >= 0) return "CJB";
  if (s.indexOf("BOOKKEEP") >= 0) return "NCB";
  if (s.indexOf("TAX") >= 0) return "CTP";
  return tok || s;
}
function knownProgramCode(val) {
  var pc = programCodeOf(val);
  if (PROGRAM_CODES.indexOf(pc) >= 0) return pc;
  var u = up(val).replace(/[^A-Z0-9&]/g, "");
  return PROGRAM_CODES.indexOf(u) >= 0 ? u : "";
}

/* Batch label for `PROGRAM` col D `GROUPS`, `STUDENTS` `BATCH`, and `FOR POSTER`
   `BATCH`. Must be non-empty and — for buildPosterCandidates (`code =
   programCodeOf(pr.group)`) — start with the program code so `programCodeOf(group) === code`. */
function cleanBatchLabel(rawBatch, code) {
  var c = knownProgramCode(code) || up(code || "");
  var b = cleanOneLine(rawBatch).toUpperCase();
  if (!b) return c ? c + " BATCH" : "";
  if (/^\d+$/.test(b)) return (c ? c + " BATCH " : "BATCH ") + String(Number(b));
  var bc = programCodeOf(b);
  if (PROGRAM_CODES.indexOf(bc) >= 0) return b; // e.g. "CSA BATCH 18", "CFAS BATCH 02", "CFAS BATCH"
  if (/^BATCH\b/.test(b)) return (c ? c + " " : "") + b;
  if (c) return c + " " + b;
  return b;
}

function normNameCmp(v) { return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim(); }
function normalizeEligibility(v) {
  if (!text(v)) return "";
  var out = [], seen = {};
  function add(s) { var k = normNameCmp(s); if (s && !seen[k]) { seen[k] = true; out.push(s); } }
  String(v).split(/[,;]+/).forEach(function (it) {
    var t = text(it);
    if (!t) return;
    var tl = t.toLowerCase().replace(/[\s.\-\/]/g, "");
    if (tl === "none" || tl === "na" || tl === "notapplicable" || tl === "n" || tl === "notyet") return;
    if (tl.indexOf("subprofessional") >= 0) add("CIVIL SERVICE SUB-PROFESSIONAL PASSER");
    else if (tl.indexOf("civilservice") >= 0 || tl.indexOf("csepasser") >= 0 || tl.indexOf("cseprofessional") >= 0 || tl === "cspasser" || tl === "cscpasser") add("CIVIL SERVICE PROFESSIONAL PASSER");
    else if (tl === "cpa" || tl.indexOf("certifiedpublicaccountant") >= 0) add("CERTIFIED PUBLIC ACCOUNTANT");
    else if (tl === "lpt" || tl.indexOf("licensedprofessionalteacher") >= 0) add("LICENSED PROFESSIONAL TEACHER");
    else if (tl === "ncb" || tl === "nationalcertifiedbookkeeper") add("NATIONAL CERTIFIED BOOKKEEPER");
    else if (tl === "cjb" || tl === "certifiedjuniorbookkeeper") add("CERTIFIED JUNIOR BOOKKEEPER");
    else if (tl === "ctp" || tl === "charteredtaxprofessional") add("CHARTERED TAX PROFESSIONAL");
    else if (tl === "cblp" || tl.indexOf("certifiedbusinesslawparalegal") >= 0) add("CERTIFIED BUSINESS LAW PARALEGAL");
    else if (tl === "cas" || tl === "costaccountingspecialist") add("COST ACCOUNTING SPECIALIST");
    else if (tl === "csa" || tl === "certifiedaccountingsystemauditor") add("CERTIFIED ACCOUNTING SYSTEM AUDITOR");
    else if (tl === "cias" || tl === "certifiedinternalauditspecialist") add("CERTIFIED INTERNAL AUDIT SPECIALIST");
    else if (tl === "cps" || tl === "certifiedpayrollspecialist") add("CERTIFIED PAYROLL SPECIALIST");
    else if (tl === "cfrs" || tl.indexOf("certifiedfinancialreportingspecialist") >= 0) add("CERTIFIED FINANCIAL REPORTING SPECIALIST");
    else if (tl === "cfma" || tl.indexOf("charteredfinancialmanagementanalyst") >= 0) add("CHARTERED FINANCIAL MANAGEMENT ANALYST");
    else if (tl === "cfas" || tl.indexOf("certifiedfundamentalaccountingspecialist") >= 0) add("CERTIFIED FUNDAMENTAL ACCOUNTING SPECIALIST");
    else add(t.toUpperCase());
  });
  return out.join(", ");
}

function courseKey(raw) {
  var s = up(raw)
    .replace(/\bBACHELOR\s+OF\s+SCIENCE\s+IN\b/gi, "BS IN").replace(/\bBACHELOR\s+OF\s+SCIENCE\b/gi, "BS IN")
    .replace(/\bBACHELOR\s+OF\s+ARTS\s+IN\b/gi, "BA IN").replace(/\bBACHELOR\s+OF\s+ARTS\b/gi, "BA IN")
    .replace(/\bBSBA\s+MAJOR\s+IN\b/gi, "BSBA - ").replace(/\bMAJOR\s+IN\b/gi, "");
  s = s.replace(/[^A-Z0-9]/g, "");
  if (s.indexOf("BSIN") === 0) s = "BS" + s.slice(4);
  else if (s.indexOf("BAIN") === 0) s = "BA" + s.slice(4);
  return s.replace(/INFORMATIONSYSTEMS/g, "INFORMATIONSYSTEM");
}
function buildCourseLookup(list) {
  var m = {};
  (list || []).forEach(function (c) { var k = courseKey(c); if (!k) return; m[k] = (m[k] === undefined ? text(c) : null); });
  return m;
}
function buildSchoolLookup(pairs) {
  var m = {};
  (pairs || []).forEach(function (p) { var k = lettersKey(p[0]); if (k && !m[k]) m[k] = { name: text(p[0]), address: text(p[1]) }; });
  return m;
}
function buildRefData(schoolsVals, coursesVals, mapsVals) {
  var sPairs = [];
  (schoolsVals || []).slice(1).forEach(function (r) { var nm = cleanOneLine(r && r[0]), ad = cleanOneLine(r && r[1]); if (nm) sPairs.push([nm, ad]); });
  var cList = [];
  (coursesVals || []).slice(1).forEach(function (r) { var c = text(r && r[0]); if (c) cList.push(c); });
  var appSchool = {}, appCourse = {};
  (mapsVals || []).slice(1).forEach(function (r) {
    if (!r || up(r[4]) !== "APPROVED") return;
    var kind = up(r[0]), raw = text(r[1]), ap = text(r[5]);
    if (!raw || !ap) return;
    if (kind === "SCHOOL") appSchool[lettersKey(raw)] = ap;
    else if (kind === "COURSE") appCourse[lettersKey(raw)] = ap;
  });
  return { schoolLookup: buildSchoolLookup(sPairs), courseLookup: buildCourseLookup(cList), appSchool: appSchool, appCourse: appCourse };
}
function applyRefToRaw(schoolRaw, courseRaw, schoolAddrRaw, ref) {
  ref = ref || { schoolLookup: {}, courseLookup: {}, appSchool: {}, appCourse: {} };
  var sRaw = cleanOneLine(schoolRaw), cRaw = cleanOneLine(courseRaw), sKey = lettersKey(sRaw), cKey = lettersKey(cRaw);
  var offSch = "", schAddr = cleanOneLine(schoolAddrRaw);
  if (ref.appSchool[sKey]) {
    offSch = up(ref.appSchool[sKey]);
    var m1 = ref.schoolLookup[lettersKey(offSch)];
    if (m1 && m1.address) schAddr = m1.address;
  } else if (ref.schoolLookup[sKey]) {
    offSch = ref.schoolLookup[sKey].name;
    if (ref.schoolLookup[sKey].address) schAddr = ref.schoolLookup[sKey].address;
  }
  var offCourse = "";
  if (ref.appCourse[cKey]) offCourse = up(ref.appCourse[cKey]);
  else if (ref.courseLookup[courseKey(cRaw)]) offCourse = ref.courseLookup[courseKey(cRaw)];
  return { school: offSch || up(sRaw), address: schAddr || "", course: offCourse || up(cRaw) };
}

function cleanPosterRemarks(parts, manualStr) {
  var seen = {}, out = [];
  function add(v) {
    v = cleanOneLine(v);
    if (!v || /SIGNATURE/i.test(v)) return;
    var k = up(v);
    if (!seen[k]) { seen[k] = true; out.push(v); }
  }
  (parts || []).forEach(add);
  String(manualStr || "").split(/\s*·\s*/).forEach(function (part) {
    var p = text(part);
    if (!p || /^(MISSING:|CANNOT FIND SOURCE DETAILS)/i.test(p)) return;
    add(p);
  });
  return out.join(" · ");
}
function cleanRemarksLabel(parts, manualStr) {
  // Auto-generated flags (MISSING..., CONSENT...) are replaced fresh on each apply;
  // manual flags in remarks (`DONT POST`, custom notes, etc.) are kept.
  var cleanManual = cleanPosterRemarks([], manualStr);
  return cleanPosterRemarks(parts, cleanManual);
}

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
  return null; // deliberately avoid locale-dependent `new Date(raw)` surprises
}
function formatDate(v) { var d = toDate(v); return d ? (MONTHS_EN[d.getUTCMonth()] + " " + d.getUTCDate() + ", " + d.getUTCFullYear()) : ""; }
function weekLabel(v) {
  var d = toDate(v);
  if (!d) return "";
  var day = d.getUTCDay(); // Sun = 0 -> Monday of that week is day+6 back
  var back = day === 0 ? 6 : day - 1;
  var mon = new Date(d.getTime() - back * 86400000);
  var sun = new Date(mon.getTime() + 6 * 86400000);
  function shortMd(x) { return MONTHS_EN[x.getUTCMonth()].slice(0, 3) + " " + x.getUTCDate(); }
  return "WEEK OF " + shortMd(mon) + " - " + shortMd(sun);
}
function nowStamp() {
  var manila = new Date(Date.now() + 8 * 3600 * 1000);
  return manila.toISOString().slice(0, 16).replace("T", " ");
}
function sha256Hex(str) { return crypto.createHash("sha256").update(String(str), "utf8").digest("hex"); }

function parseSrcRow(row, emCol) {
  var cn = cleanNameFields(row[4], row[5], row[6]); // E First, F Middle, G Last
  var pr = cleanOneLine(row[2]); // C Certification Programs
  return {
    email: normEmail(row[emCol === undefined ? 1 : emCol]),
    progRaw: pr, progCode: knownProgramCode(pr) || programCodeOf(pr),
    firstName: cn.firstName, middleName: cn.middleName, lastName: cn.lastName,
    fullName: cn.fullName, posterFirst: cn.posterFirst,
    eligRaw: text(row[7]),
    courseRaw: cleanOneLine(row[8]),
    schoolRaw: cleanOneLine(row[9]),
    schoolAddrRaw: cleanOneLine(row[10]),
    photoUrl: cleanOneLine(row[14]),           // O 2X2 ID Picture
    consent: up(row[15]),                     // P Consent
    signatureUrl: looksLikeUrl(row[24]) ? text(row[24]) : "" // Y signature upload link — NEVER in remarks!
  };
}

function buildSourceIndexes(recs) {
  var byE = {}, byN = {}, byLF = {};
  (recs || []).forEach(function (r) {
    if (isEmail(r.email) && !isSharedEmail(r.email)) { if (!byE[r.email]) byE[r.email] = []; byE[r.email].push(r); }
    if (r.lastName && r.firstName) {
      var nk = lettersKey(r.lastName) + "|" + lettersKey(r.firstName);
      if (!byN[nk]) byN[nk] = [];
      byN[nk].push(r);
      var lfw = lettersKey(r.lastName) + "|" + lettersKey((String(r.firstName || "").split(/\s+/)[0]) || "");
      if (lfw) { if (!byLF[lfw]) byLF[lfw] = []; byLF[lfw].push(r); }
    }
  });
  return { byE: byE, byN: byN, byLF: byLF };
}

function findSrcMatch(ix, email, pFirst, pLast) {
  var em = normEmail(email);
  if (em && isEmail(em) && !isSharedEmail(em) && ix.byE[em] && ix.byE[em].length) {
    var a = ix.byE[em]; return { rec: a[a.length - 1], via: "email" };
  }
  var cf = cleanNameFields(pFirst, "", pLast), nk = cf.lastName && cf.firstName ? (lettersKey(cf.lastName) + "|" + lettersKey(cf.firstName)) : "";
  if (nk && ix.byN[nk] && ix.byN[nk].length === 1) return { rec: ix.byN[nk][0], via: "name" };
  var fw = firstWordClean(cf.firstName || pFirst), lk = lettersKey(cf.lastName || pLast);
  var lkFirst = lk + "|" + lettersKey(fw || "");
  if (fw && lk && ix.byLF[lkFirst] && ix.byLF[lkFirst].length === 1) return { rec: ix.byLF[lkFirst][0], via: "name-first" };
  return { rec: null, via: "none" };
}

/* ==========================================================================
   EXAMINEE FILE PARSER — `.xlsx` (all tabs, smart non-result tab choice) & `.csv`
   Handles `-EXAMLIST` (`FIRST NAME`, `LAST NAME`, `EMAIL ADDRESS`, `GROUPS`),
   Moodle exports (`Name` = `Last,First M.`, `Last name`, `First name`, `Email address`),
   `Full Name` lists, V2 `STUDENTS`/`FOR POSTER` exports, and optional `PROGRAM`/
   `PROGRAMS` columns.
   ========================================================================== */
var RESULT_TAB_RE = /^(PASSED|PASSERS|FAILED|FAILURES|RESULT|RESULTS|RANK|RANKING|GRADE|GRADES|GRADE COMPUTATION|FINAL RESULTS?)(?:\s*\(.*\))?\s*$/i;
var QUIZ_TAB_RE = /^(QUIZ|Q\d|PRELIM|MIDTERM|FINAL EXAM|EXAM\b)/i;

function fieldForHeader(cellVal) {
  var h = hkey(cellVal);
  if (!h) return "";
  if (["SOURCEEMAIL", "EMAIL", "EMAILADDRESS", "SOURCEEMAILADDRESS", "EMAILADD"].indexOf(h) >= 0) return "sourceEmail";
  if (["FIRSTNAME", "FIRST", "GIVENNAME"].indexOf(h) >= 0 || h.indexOf("FIRSTNAME") === 0) return "firstName";
  if (["MIDDLENAME", "MIDDLE", "MI", "MIDDLEINITIAL"].indexOf(h) >= 0 || h.indexOf("MIDDLENAME") === 0) return "middleName";
  if (["LASTNAME", "LAST", "SURNAME", "FAMILYNAME"].indexOf(h) >= 0 || h.indexOf("LASTNAME") === 0 || h.indexOf("SURNAME") === 0) return "lastName";
  if (["FULLNAME", "NAME", "COMPLETENAME", "STUDENTNAME", "STUDENT", "STUDENTFULLNAME"].indexOf(h) >= 0) return "fullName";
  if (h.indexOf("EXAMDATE") === 0 || h === "DATEOFEXAM") return "examDate";
  if (h.indexOf("CERTIFICATIONPROGRAM") === 0 || h === "PROGRAM" || h === "PROGRAMS" || h.indexOf("CERTPROGRAM") === 0) return "program";
  if (["GROUPS", "GROUP", "BATCH", "BATCHNO", "BATCHNUMBER", "GROUPNAME", "GROUPNO"].indexOf(h) >= 0 || h.indexOf("GROUPS") === 0) return "batch";
  if (h.indexOf("ELIGIBILITY") === 0 || h.indexOf("TITLE") === 0) return "eligibility";
  if (h.indexOf("SCHOOLADDRESS") === 0) return "schoolAddr";
  if (h.indexOf("SCHOOL") === 0 || h.indexOf("COLLEGE") === 0 || h.indexOf("UNIVERSITY") === 0) return "school";
  if (h.indexOf("COURSE") === 0 || h.indexOf("DEGREE") === 0) return "course";
  if (h.indexOf("2X2") === 0 || h.indexOf("PHOTO") === 0 || h.indexOf("PICTURE") === 0) return "photo";
  if (h.indexOf("SIGNATURE") >= 0) return "signature";
  if (h.indexOf("CONSENT") >= 0 || (h.indexOf("DOYOU") === 0 && h.indexOf("FACEBOOK") >= 0)) return "consent";
  if (h.indexOf("REMARK") === 0 || h.indexOf("NOTE") === 0) return "remarks";
  return "";
}

function headerMapAt(row) {
  var map = {}, count = 0;
  (row || []).forEach(function (cell, idx) {
    var f = fieldForHeader(cell);
    if (f && map[f] === undefined) { map[f] = idx; count++; }
  });
  var kinds = Object.keys(map);
  var namesCount = kinds.filter(k => ["firstName", "lastName", "fullName"].indexOf(k) >= 0).length;
  return { map: map, count: count, namesCount: namesCount, hasEmail: map.sourceEmail !== undefined };
}

function isGoodHeaderMap(hm) {
  if (hm.namesCount >= 2) return true; // e.g. FIRST NAME + LAST NAME
  if (hm.map.fullName !== undefined) return true;
  if (hm.map.firstName !== undefined && hm.map.sourceEmail !== undefined) return true;
  return hm.hasEmail && hm.namesCount >= 1;
}

function findHeaderRowIn(rows) {
  var bestIdx = -1, bestScore = -1;
  var limit = Math.min(Array.isArray(rows) ? rows.length : 0, 15);
  for (var i = 0; i < limit; i++) {
    var hm = headerMapAt(rows[i]);
    if (!isGoodHeaderMap(hm)) continue;
    // Exact `-EXAMLIST` headers (`FIRST NAME`, `LAST NAME`, `EMAIL ADDRESS`, `GROUPS`) get a bonus
    var bonus = 0;
    (rows[i] || []).forEach(function (c) {
      var hk = hkey(c);
      if (hk === "FIRSTNAME" || hk === "LASTNAME" || hk === "GROUPS" || hk === "EMAILADDRESS") bonus += 2;
    });
    var sc = hm.count * 3 + hm.namesCount * 4 + bonus - i * 0.2;
    if (sc > bestScore) { bestScore = sc; bestIdx = i; }
  }
  return bestIdx;
}

function readWorkbookSheets(fileInput) {
  var f = fileInput && fileInput.file ? fileInput.file : fileInput;
  if (!f || typeof f !== "object") {
    var err = new Error("Choose your examinee list `.xlsx` or `.csv` file first.");
    err.status = 400;
    throw err;
  }
  var name = String(f.filename || f.name || "examinees.xlsx").trim() || "examinees.xlsx";
  var b64 = f.base64 || f.fileBase64 || (typeof f === "string" ? f : "");
  if (!b64 && !f.text) {
    var e2 = new Error("The uploaded file is empty — choose an `.xlsx` or `.csv` file.");
    e2.status = 400;
    throw e2;
  }
  if (typeof b64 === "string" && b64.length > Math.ceil(MAX_UPLOAD_BYTES * 1.4)) {
    var e3 = new Error("The file is too large (max 2.5 MB). Save as `.csv` or one batch per file and try again.");
    e3.status = 413;
    throw e3;
  }
  if (/\.xls$/i.test(name)) {
    var e4 = new Error("Old `.xls` files cannot be read here — open the file in Excel/Sheets and save as `.xlsx` or `.csv`.");
    e4.status = 400;
    throw e4;
  }
  var buf = typeof b64 === "string" && b64 ? Buffer.from(b64, "base64") : Buffer.from(String(f.text || ""), "utf8");
  if (buf.length > MAX_UPLOAD_BYTES) {
    var e5 = new Error("The file is larger than 2.5 MB. Save as `.csv` and upload again.");
    e5.status = 413;
    throw e5;
  }
  var isZip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;
  try {
    if (/\.xlsx$/i.test(name) || isZip) {
      var sheets = readSheets(buf);
      return { name: name, kind: "xlsx", sheets: sheets.map(s => ({ sheetName: String(s.sheetName || ""), rows: s.rows || [] })) };
    }
    return { name: name, kind: "csv", sheets: [{ sheetName: "CSV", rows: intake.parseCsv(buf.toString("utf8")) }] };
  } catch (eParse) {
    var e6 = new Error("Could not read the file: " + String(eParse.message || eParse) + " (Save as `.xlsx` or `.csv`.)");
    e6.status = 400;
    throw e6;
  }
}

function pickSheet(wb, requestedSheetName) {
  var want = cleanOneLine(requestedSheetName || "");
  if (want) {
    var exact = wb.sheets.find(s => s.sheetName === want) || wb.sheets.find(s => up(s.sheetName) === up(want));
    if (!exact) {
      var e = new Error("Tab `" + want + "` is not in `" + wb.name + "`. Available tabs: " + wb.sheets.map(s => s.sheetName).join(", "));
      e.status = 400;
      throw e;
    }
    return { sheet: exact, autoPicked: false, warning: "" };
  }
  // Score each tab so we NEVER silently grab `PASSED` or a `QUIZ` grade grid from an old exam file!
  var scored = wb.sheets.map(function (s, idx) {
    var hIdx = findHeaderRowIn(s.rows);
    var hName = up(s.sheetName);
    var score = 0;
    if (hIdx >= 0) {
      var hm = headerMapAt(s.rows[hIdx]);
      score = 100 + hm.namesCount * 5 + (hm.map.batch !== undefined ? 6 : 0) + (hm.map.program !== undefined ? 4 : 0) + (hm.map.sourceEmail !== undefined ? 4 : 0);
    }
    if (RESULT_TAB_RE.test(s.sheetName)) score -= 5000;
    if (QUIZ_TAB_RE.test(s.sheetName)) score -= 300;
    if (/\bEXAMLIST\b/.test(hName.replace(/[^A-Z0-9]/g, ""))) score += 60;
    if (/GROUPS/i.test(JSON.stringify((s.rows[hIdx >= 0 ? hIdx : 0]) || []))) score += 10;
    return { sheet: s, idx: idx, headerIdx: hIdx, score: score };
  });
  var valid = scored.filter(x => x.headerIdx >= 0 && x.score > 0);
  valid.sort(function (a, b) { return (b.score - a.score) || (a.idx - b.idx); });
  if (valid.length) return { sheet: valid[0].sheet, autoPicked: true, warning: "" };

  var anyHeader = scored.filter(x => x.headerIdx >= 0 && !RESULT_TAB_RE.test(x.sheetName));
  if (anyHeader.length) {
    return {
      sheet: anyHeader[0].sheet, autoPicked: true,
      warning: "Auto-selected tab `" + anyHeader[0].sheet.sheetName + "`. Review the headers/rows below carefully — switch the Tab dropdown if your list is on another tab."
    };
  }
  var e = new Error("Could not find a header row with student names or emails in `" + wb.name + "` (checked all " + wb.sheets.length + " tabs). Expected `FIRST NAME`, `LAST NAME`, `EMAIL ADDRESS` (and optional `GROUPS`), or `FULL NAME` / `Name`.");
  e.status = 400;
  throw e;
}

/* Parse raw table rows (all 2D rows including header at any position in first 15)
   -> raw student-like items { sourceEmail, firstRaw, midRaw, lastRaw, fullRaw, ... } */
function indexProgramMirrorRows(prVals) {
  var byEmail = {}, byName = {};
  (prVals || []).slice(1).forEach(function (r, idx) {
    var row = rowAt([r], 0, 7);
    if (!text(row[0]) && !text(row[1]) && !text(row[2]) && !text(row[3])) return;
    var rec = { row: idx + 2, vals: row };
    var em = normEmail(row[2]);
    if (em && !isSharedEmail(em) && !byEmail[em]) byEmail[em] = rec;
    if (text(row[1])) {
      var cf = cleanNameFields(row[0], "", row[1]);
      var nk = lettersKey(cf.lastName || row[1]) + "|" + lettersKey(firstWordClean(row[0]));
      if (nk && !byName[nk]) byName[nk] = rec;
    }
  });
  return { byEmail: byEmail, byName: byName };
}
function findProgramForItem(it, prIx) {
  var em = normEmail(it.email);
  var prMatch = (em && !isSharedEmail(em) && prIx.byEmail[em]) ? prIx.byEmail[em] : null;
  if (prMatch) {
    var egc = knownProgramCode(prMatch.vals[3]);
    if (egc && egc !== it.code) prMatch = null; // same person enrolled in a DIFFERENT program — never overwrite their other-program row
  }
  if (!prMatch && it.lastName) {
    var nk = lettersKey(it.lastName) + "|" + lettersKey(firstWordClean(it.posterFirst || it.firstName));
    var cand = nk ? prIx.byName[nk] : null;
    if (cand && normBatch(cand.vals[3]) === normBatch(it.group)) prMatch = cand;
  }
  if (prMatch && normBatch(prMatch.vals[3]) !== normBatch(it.group)) {
    // Same program code, different batch number (e.g. enrolled in `CFAS BATCH 01` before, now `CFAS BATCH 02`):
    // add a NEW PROGRAM row for the new batch so the old batch roster is untouched too!
    return { rec: prMatch, appendNewBatch: true };
  }
  return prMatch ? { rec: prMatch, appendNewBatch: false } : null;
}

function parseRowsToRawItems(rows, defaultProgRaw, defaultBatchRaw, defaultDateRaw) {
  var hIdx = findHeaderRowIn(rows);
  if (hIdx < 0) {
    var err = new Error("No recognizable header row found on this tab. Use headers like `FIRST NAME`, `LAST NAME`, `EMAIL ADDRESS`, `GROUPS` (or `FULL NAME` / `Name`).");
    err.status = 400;
    throw err;
  }
  var hm = headerMapAt(rows[hIdx]).map;
  var out = [], skippedBlank = 0;
  for (var r = hIdx + 1; r < rows.length; r++) {
    var row = rows[r] || [];
    function cell(field) {
      var ci = hm[field];
      return ci !== undefined && ci < row.length ? row[ci] : "";
    }
    var emailRaw = normEmail(cell("sourceEmail"));
    var fRaw = cleanOneLine(cell("firstName")), mRaw = cleanOneLine(cell("middleName")), lRaw = cleanOneLine(cell("lastName")), fnRaw = cleanOneLine(cell("fullName"));
    if (!fRaw && !lRaw && !fnRaw && !emailRaw) { skippedBlank++; continue; }

    var fIn = fRaw, mIn = mRaw, lIn = lRaw;
    if (!fRaw && !lRaw && fnRaw) {
      // Full Name column (supports Moodle `"Mirabueno,Joana Marie O."` = `Last,First M.` AND `"JUAN DELA CRUZ"`)
      var commaPos = fnRaw.indexOf(",");
      if (commaPos >= 0) {
        // `"Mirabueno,Joana Marie O."` → left = LAST NAME, right = FIRST NAME (+ M.I. if present).
        var leftLast = cleanOneLine(fnRaw.slice(0, commaPos));
        var rightFirst = cleanOneLine(fnRaw.slice(commaPos + 1));
        lIn = lIn || leftLast;
        fIn = rightFirst || fnRaw;
      } else {
        var sp = splitFullSimple(fnRaw);
        fIn = sp.first || fnRaw;
        mIn = mRaw || sp.middle || "";
        lIn = lRaw || sp.last || "";
      }
    }
    var cn = cleanNameFields(fIn, mIn, lIn);
    if (!cn.fullName) {
      if (emailRaw) {
        var emName = emailRaw.split("@")[0].replace(/[._\-]+/g, " ").toUpperCase();
        var spE = splitFullSimple(emName);
        cn = cleanNameFields(spE.first, spE.middle, spE.last);
      }
    }
    if (!cn.fullName) continue;
    out.push({
      fileRow: r + 1,
      email: emailRaw,
      firstRaw: fIn, midRaw: mIn, lastRaw: lIn,
      cnFile: cn,
      eligibilityRaw: cleanOneLine(cell("eligibility")),
      courseRaw: cleanOneLine(cell("course")),
      schoolRaw: cleanOneLine(cell("school")),
      schoolAddrRaw: cleanOneLine(cell("schoolAddr")),
      photoRaw: cleanOneLine(cell("photo")),
      sigRaw: cleanOneLine(cell("signature")),
      consentRaw: up(cell("consent")),
      remarksRaw: cleanOneLine(cell("remarks")),
      programRaw: cleanOneLine(cell("program")),
      groupRaw: cleanOneLine(cell("batch")),
      examDateRaw: cell("examDate"),
      defaultProgram: cleanOneLine(defaultProgRaw || ""),
      defaultBatch: cleanOneLine(defaultBatchRaw || ""),
      defaultExamDate: cleanOneLine(defaultDateRaw || "")
    });
  }
  return { items: out, headerRowNumber: hIdx + 1, headers: (rows[hIdx] || []).map(x => text(x)), skippedBlank: skippedBlank };
}

/* Build enriched examinee candidates from raw items + registration source records.
   Precedence for explicit fields: non-blank cell in uploaded file -> matched ACTI
   registration (`SOURCE`) -> clean blank/default. */
function buildEnrichedItems(rawItems, ctx) {
  ctx = ctx || {};
  var srcIx = ctx.srcIndex || { byE: {}, byN: {}, byLF: {} };
  var ref = ctx.ref || null;
  var schedList = ctx.sched || []; // array of {code, batch, eff} (eff = UTC Date)
  var defaultProg = cleanOneLine(ctx.defaultProgram || "");
  var defaultBatch = cleanOneLine(ctx.defaultBatch || "");
  var defaultDate = formatDate(ctx.defaultExamDate || "") || cleanOneLine(ctx.defaultExamDate || "");

  var out = [], missingProgramRows = [], seenKey = {}, dupCount = 0;
  (rawItems || []).forEach(function (raw) {
    // findSrcMatch on file's clean name (lettersKey)
    var emToMatch = isEmail(raw.email) && !isSharedEmail(raw.email) ? raw.email : raw.email;
    var m = findSrcMatch(srcIx, emToMatch, raw.cnFile.posterFirst || raw.cnFile.firstName || raw.firstRaw, raw.cnFile.lastName || raw.lastRaw);
    var src = m.rec || null;

    var code = knownProgramCode(raw.programRaw)
      || knownProgramCode(raw.groupRaw)
      || knownProgramCode(defaultProg)
      || (src && PROGRAM_CODES.indexOf(src.progCode) >= 0 ? src.progCode : "")
      || "";
    // If GROUPS gave a code, prefer GROUPS code over fallback dropdown unless row PROGRAM cell explicit:
    if (!knownProgramCode(raw.programRaw)) {
      var gCode = knownProgramCode(raw.groupRaw);
      if (gCode) code = gCode;
    }

    var groupLabel = raw.groupRaw ? cleanBatchLabel(raw.groupRaw, code) : (defaultBatch ? cleanBatchLabel(defaultBatch, code) : (code ? code + " BATCH" : ""));
    if (!code && groupLabel) code = knownProgramCode(groupLabel) || "";

    // Clean name fields: prefer explicit non-blank file values; enrich missing middle/MI from src
    // while keeping MI (`O.`) inside STUDENTS `middleName` when full middle name is unknown so
    // `sToRow` (`cleanNameFields(firstName, middleName, lastName)`) preserves `FULL NAME`!
    var fileMi = raw.cnFile.mi || "";
    var srcMid = (src && src.middleName) ? src.middleName : "";
    var midIn = "";
    if (mFromRawNonBlank(raw)) {
      midIn = raw.midRaw;
    } else if (srcMid && (!fileMi || lettersKey(initialOf(srcMid)) === lettersKey(fileMi))) {
      midIn = srcMid;
    } else if (fileMi) {
      midIn = fileMi;
    }
    var fBase = raw.cnFile.firstName || (src ? src.firstName : "");
    var lastBase = raw.cnFile.lastName || (src ? src.lastName : "");
    var c = cleanNameFields(fBase, midIn, lastBase);
    if (!c.posterFirst) c.posterFirst = c.firstName;
    var middleSt = middleForStudents(c);

    var emailOut = raw.email || (src && src.email ? src.email : "") || "";
    var eligRaw = raw.eligibilityRaw || (src ? src.eligRaw : "");
    var elig = normalizeEligibility(eligRaw);
    var schR = raw.schoolRaw || (src ? src.schoolRaw : "");
    var crsR = raw.courseRaw || (src ? src.courseRaw : "");
    var schAdR = raw.schoolAddrRaw || (src ? src.schoolAddrRaw : "");
    var refR = applyRefToRaw(schR, crsR, schAdR, ref);

    var photo = raw.photoRaw || (src ? src.photoUrl : "");
    var sig = (raw.sigRaw && looksLikeUrl(raw.sigRaw) ? raw.sigRaw : "") || (src ? src.signatureUrl : "");
    var consent = raw.consentRaw || (src ? src.consent : "") || "";
    var examStr = formatDate(raw.examDateRaw) || defaultDate || "";

    var schedM = findExamInList(code, groupLabel, schedList);
    if (!examStr && schedM && schedM.eff) examStr = formatDate(schedM.eff);
    var weekStr = examStr ? weekLabel(examStr) : "";

    var parts = remarksPartsFor({ photo: photo, consent: consent, matchedSource: !!src });
    if (raw.remarksRaw) parts.push(raw.remarksRaw);

    var autoRemarks = cleanPosterRemarks(parts, "");
    var studentRemarks = cleanRemarksLabel(parts, raw.remarksRaw);

    var sKey = code + "|" + normBatch(groupLabel) + "|" + lettersKey(c.fullName);
    var item = {
      key: sKey,
      email: emailOut,
      firstName: c.firstName,
      middleForSt: middleSt,
      lastName: c.lastName,
      fullName: c.fullName,
      posterFirst: c.posterFirst || c.firstName,
      midPoster: posterMiddleName(c),
      code: code,
      programCode: code,
      group: groupLabel,
      examDate: examStr,
      week: weekStr,
      eligibility: elig,
      course: refR.course,
      school: refR.school,
      address: refR.address,
      photo: photo,
      signature: sig,
      consent: consent,
      posterRemarks: autoRemarks,
      fileRemarks: raw.remarksRaw || "",
      studentRemarks: studentRemarks,
      titleName: [c.fullName, code].filter(Boolean).join(", "),
      matchedSource: !!src,
      matchedVia: m.via,
      srcProgram: src ? src.progCode : "",
      fileRow: raw.fileRow,
      _srcConsent: src ? src.consent : ""
    };

    if (!code) {
      missingProgramRows.push(item.fullName + (item.email ? " (" + item.email + ")" : ""));
    }
    if (seenKey[sKey] !== undefined) {
      dupCount++;
      out[seenKey[sKey]] = item; // last row for exact same program+batch+name wins cleanly
    } else {
      seenKey[sKey] = out.length;
      out.push(item);
    }
  });

  return { items: out, duplicateCount: dupCount, missingProgramRows: missingProgramRows };
}
function mFromRawNonBlank(raw) {
  // Explicit non-empty middle name column value (excluding N/A handled by noMiddle)
  return !!cleanOneLine(raw.midRaw) && !noMiddle(raw.midRaw);
}

function scheduleListFromRows(v2Rows, extRows) {
  var list = [];
  function add(rows) {
    (rows || []).forEach(function (r) {
      if (!r) return;
      var code = knownProgramCode(r[0]) || knownProgramCode(r[1]) || programCodeOf(r[0]) || programCodeOf(r[1]);
      var b = cleanOneLine(r[2]);
      var eff = toDate(r[6]) || toDate(r[5]);
      if (!code || !eff) return;
      list.push({ key: code + "|" + normBatch(b), code: code, batch: b || code, eff: eff });
    });
  }
  add(extRows);
  add(v2Rows); // V2 SCHEDULE wins on same code|batch (applied later in findExamInList below)
  return list;
}
function findExamInList(code, batchLabel, schedList) {
  var exact = [], rel = [];
  (schedList || []).forEach(function (e) {
    if (!e || !e.code || e.code !== code || !e.eff) return;
    if (normBatch(e.batch) === normBatch(batchLabel)) exact.push(e);
    else if (sameBatch(e.batch, batchLabel)) rel.push(e);
  });
  var arr = exact.length ? exact : rel;
  if (!arr.length) return null;
  arr.sort(function (a, b) { return a.eff.getTime() - b.eff.getTime(); });
  return arr[0];
}

/* ==========================================================================
   GOOGLE SHEETS REST CLIENT — user OAuth (`management@actinst.com`) first, then
   service account fallback on 401/403 when allowed by BLOGGER_ALLOW_SERVICE_ACCOUNT.
   ========================================================================== */
function allowServiceAccount() {
  return /^(1|true|yes|on)$/i.test(String(process.env.BLOGGER_ALLOW_SERVICE_ACCOUNT || "").trim());
}
function sheetsBaseUrl() {
  return String(google.sheetsBase || process.env.GOOGLE_SHEETS_BASE || "https://sheets.googleapis.com").replace(/\/+$/, "");
}
function quoteA1(tabName) {
  return "'" + String(tabName).replace(/'/g, "''") + "'";
}
function encodeRangePath(tabName, a1Range) {
  var full = quoteA1(tabName) + "!" + a1Range;
  // Google Sheets API accepts the whole `'Tab Name'!A1:C` path segment percent-encoded:
  return encodeURIComponent(full);
}
function a1q(tabName, range) { return "'" + String(tabName).replace(/'/g, "''") + "'!" + range; }
function colLetter(index0) {
  var out = "", n = index0 + 1;
  while (n > 0) { var rem = (n - 1) % 26; out = String.fromCharCode(65 + rem) + out; n = Math.floor((n - 1) / 26); }
  return out;
}
function rangeColLetter(col1) { return colLetter(col1 - 1); }

function googleErr(what, status, data) {
  var msg = "";
  if (data && typeof data === "object") {
    if (data.error && typeof data.error === "object") msg = data.error.message || "";
    else if (typeof data.error === "string") msg = data.error_description || data.error;
  }
  if (!msg) msg = what + " failed (HTTP " + status + ")";
  var e = new Error(msg);
  e.status = status;
  e.authOrPermission = status === 401 || status === 403;
  return e;
}

async function rawSheetFetch(path, opts) {
  opts = opts || {};
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, 25000);
  try {
    var headers = { Authorization: "Bearer " + opts.token };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    var res = await fetch(sheetsBaseUrl() + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal
    });
    var txt = await res.text();
    var data = null;
    try { data = txt ? JSON.parse(txt) : null; } catch (_) { data = txt; }
    if (!res.ok) throw googleErr(opts.label || path.split("?")[0], res.status, data);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function getServiceAccountToken() {
  return google.getAccessToken([google.SCOPES.sheets]);
}
async function getUserSheetToken(force) {
  if (typeof google.bloggerClient !== "function") return "";
  var client = google.bloggerClient();
  if (!client || typeof google.getUserAccessToken !== "function") return "";
  try { return await google.getUserAccessToken(!!force, client); } catch (_) { return ""; }
}

/* Token runner with identity fallback + per-spreadsheet preferred identity memory
   (kept inside `clientState` — a plain object created per action call). */
async function withSheetsAuth(st, writeOp, fn) {
  var order = st.preferSa ? ["sa", "user"] : ["user", "sa"];
  var lastErr = null;
  for (var i = 0; i < order.length; i++) {
    var kind = order[i];
    if (kind === "user" && st.userUnavailable) continue;
    if (kind === "sa" && writeOp && !allowServiceAccount() && i > 0 && order[0] === "user" && st.userAttempted) continue;
    var tok = "";
    if (kind === "user") {
      tok = await getUserSheetToken(st.forceUserRefresh === true);
      st.forceUserRefresh = false;
      st.userAttempted = true;
      if (!tok) { st.userUnavailable = true; continue; }
    } else {
      try { tok = await getServiceAccountToken(); } catch (eSa) { lastErr = eSa; continue; }
      if (!tok) continue;
    }
    try {
      var res = await fn(tok);
      st.preferSa = kind === "sa";
      return res;
    } catch (e) {
      lastErr = e;
      if (e && e.authOrPermission) {
        if (kind === "user") st.forceUserRefresh = i === 0;
        continue;
      }
      throw e;
    }
  }
  if (lastErr && lastErr.authOrPermission) {
    var ePerm = new Error(
      "Google Sheets permission denied for `" + (writeOp ? "writing to" : "reading from") + "` the V2 workbook. " +
      "The connected Google account (`management@actinst.com`) or the configured service account must have Editor access to the ACTI BLOGGER V2 workbook (`1xaW06...`). " +
      "(Google said: " + String(lastErr.message || "").slice(0, 220) + ")"
    );
    ePerm.status = lastErr.status || 403;
    throw ePerm;
  }
  throw lastErr || new Error("Could not authenticate with Google Sheets.");
}

function assertV2Target(ssId) {
  if (String(ssId || "") !== V2_SS_ID) {
    throw new Error("Safety block: write attempted on non-V2 spreadsheet (`" + String(ssId) + "`). External sheets are strictly read-only.");
  }
}

function createSheetApi(ssId, isV2) {
  var st = { preferSa: false, userUnavailable: false, userAttempted: false, forceUserRefresh: false };
  function guardWrite() {
    if (!isV2) assertV2Target("EXTERNAL_NON_V2_FORBIDDEN");
    assertV2Target(ssId);
  }
  var basePath = "/v4/spreadsheets/" + encodeURIComponent(ssId);
  return {
    ssId: ssId,
    isV2: !!isV2,
    meta: function () {
      return withSheetsAuth(st, false, function (tok) {
        return rawSheetFetch(basePath + "?fields=" + encodeURIComponent("sheets.properties(sheetId,title,index,hidden,gridProperties(rowCount,columnCount))"), { token: tok });
      });
    },
    read: function (tabName, a1Range) {
      var p = basePath + "/values/" + encodeRangePath(tabName, a1Range || "") +
        "?valueRenderOption=FORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING&majorDimension=ROWS";
      return withSheetsAuth(st, false, function (tok) { return rawSheetFetch(p, { token: tok }); })
        .then(function (d) { return Array.isArray(d && d.values) ? d.values : []; });
    },
    writeBatchRaw: function (dataList) {
      guardWrite();
      if (!dataList || !dataList.length) return Promise.resolve({ updatedCells: 0 });
      return withSheetsAuth(st, true, function (tok) {
        return rawSheetFetch(basePath + "/values:batchUpdate", {
          method: "POST", token: tok, label: "Sheets values:batchUpdate",
          body: { valueInputOption: "RAW", data: dataList }
        });
      });
    },
    gridUpdate: function (requests) {
      guardWrite();
      if (!requests || !requests.length) return Promise.resolve({});
      return withSheetsAuth(st, true, function (tok) {
        return rawSheetFetch(basePath + ":batchUpdate", {
          method: "POST", token: tok, label: "Sheets batchUpdate",
          body: { requests: requests }
        });
      });
    }
  };
}

/* Pad/trim a returned 2D array into exact fixed-width rows so indexes are safe. */
function rowAt(vals, idx0, width) {
  var r = (vals && vals[idx0]) || [];
  var out = new Array(width).fill("");
  for (var c = 0; c < width; c++) out[c] = r[c] === undefined || r[c] === null ? "" : r[c];
  return out;
}
function rowNonEmpty(r, width) {
  for (var c = 0; c < width; c++) if (text(r[c]) !== "") return true;
  return false;
}
function lastNonEmptyRowNumber(vals, width, minOne) {
  var last = minOne === undefined ? 0 : (minOne || 0);
  (vals || []).forEach(function (r, i) {
    for (var c = 0; c < width; c++) {
      if (text(r && r[c]) !== "") { last = Math.max(last, i + 1); break; }
    }
  });
  return last;
}
function textFormatRequest(sheetIdNum, startRow1Inclusive, endRow1InclusiveEx, colIdx0) {
  return {
    repeatCell: {
      range: { sheetId: sheetIdNum, startRowIndex: startRow1Inclusive - 1, endRowIndex: endRow1InclusiveEx, startColumnIndex: colIdx0, endColumnIndex: colIdx0 + 1 },
      cell: { userEnteredFormat: { numberFormat: { type: "TEXT", pattern: "@" } } },
      fields: "userEnteredFormat.numberFormat"
    }
  };
}
function resizeGridRequest(sheetIdNum, wantRows, wantCols, curRows, curCols) {
  var r = Math.max(Number(curRows) || 0, Number(wantRows) || 0);
  var c = Math.max(Number(curCols) || 0, Number(wantCols) || 0);
  var fields = [];
  var gp = {};
  if (r !== (Number(curRows) || 0)) { gp.rowCount = r; fields.push("rowCount"); }
  if (c !== (Number(curCols) || 0)) { gp.columnCount = c; fields.push("columnCount"); }
  if (!fields.length) return null;
  return { updateSheetProperties: { properties: { sheetId: sheetIdNum, gridProperties: gp }, fields: "gridProperties(" + fields.join(",") + ")" } };
}

function findSheetProp(meta, title) {
  var sheets = (meta && meta.sheets) || [];
  for (var i = 0; i < sheets.length; i++) {
    var p = sheets[i].properties || sheets[i];
    if (String(p.title) === String(title)) {
      return { sheetId: Number(p.sheetId), title: p.title, index: Number(p.index || 0), hidden: !!p.hidden, rowCount: Number((p.gridProperties || {}).rowCount) || 0, columnCount: Number((p.gridProperties || {}).columnCount) || 0, props: p };
    }
  }
  return null;
}
function findSheetPropById(meta, sheetIdNum) {
  var sheets = (meta && meta.sheets) || [];
  for (var i = 0; i < sheets.length; i++) {
    var p = sheets[i].properties || sheets[i];
    if (Number(p.sheetId) === Number(sheetIdNum)) return p;
  }
  return null;
}

function v2SheetLink(tabTitle, sheetIdNum) {
  var u = "https://docs.google.com/spreadsheets/d/" + V2_SS_ID + "/edit";
  if (sheetIdNum !== undefined && sheetIdNum !== null) return u + "#gid=" + sheetIdNum;
  return u;
}

function v2Api() { return createSheetApi(V2_SS_ID, true); }

/* ==========================================================================
   EMAIL TEMPLATES & EMAIL PROGRAMS / INSTITUTES — V2 workbook direct
   ========================================================================== */
function readEmailTablesFromVals(tVals, pVals, iVals) {
  var tpl = {};
  for (var i = 1; i < (tVals || []).length; i++) {
    var rK = up((tVals[i] || [])[0]);
    if (rK === "PASSED" || rK === "FAILED") {
      tpl[rK] = { subject: text(tVals[i][1]), body: String(tVals[i][2] || "").replace(/\r\n/g, "\n").trim() };
    }
  }
  var pHead = (pVals && pVals[0]) || EP_HEADS;
  var pHeads = pHead.slice(0, Math.max(9, pHead.length)).map(hkey);
  var progCols = EP_HEADS.map(function (h) { var ci = pHeads.indexOf(hkey(h)); return ci >= 0 ? ci : EP_HEADS.indexOf(h); });
  var progs = {}, progRows = [], progRowNums = [];
  for (var r = 1; r < (pVals || []).length; r++) {
    var row = pVals[r] || [], o = {}, any = false;
    for (var k = 0; k < EP_KEYS.length; k++) { o[EP_KEYS[k]] = text(row[progCols[k]]); if (o[EP_KEYS[k]]) any = true; }
    if (!any) continue;
    progRows.push(o);
    progRowNums.push(r + 1);
    if (!o.program) continue;
    var code = programCodeOf(o.program) || up(o.program);
    if (!progs[code]) progs[code] = o;
  }
  var iHead = (iVals && iVals[0]) || EI_HEADS;
  var iHeads = iHead.slice(0, Math.max(5, iHead.length)).map(hkey);
  var instCols = EI_HEADS.map(function (h, k) { var ci = iHeads.indexOf(hkey(h)); return ci >= 0 ? ci : k; });
  var insts = {}, instRows = [], instRowNums = [];
  for (var r2 = 1; r2 < (iVals || []).length; r2++) {
    var row2 = iVals[r2] || [], o2 = {}, any2 = false;
    for (var k2 = 0; k2 < EI_KEYS.length; k2++) { o2[EI_KEYS[k2]] = text(row2[instCols[k2]]); if (o2[EI_KEYS[k2]]) any2 = true; }
    if (!any2) continue;
    instRows.push(o2);
    instRowNums.push(r2 + 1);
    if (o2.institute) insts[up(o2.institute)] = o2;
  }
  return {
    tpl: tpl, progs: progs, progRows: progRows, progRowNums: progRowNums, progCols: progCols,
    insts: insts, instRows: instRows, instRowNums: instRowNums, instCols: instCols,
    tHeadOk: !!(tVals && tVals[0])
  };
}

function computeProgramEmailReadiness(tplMap, progsObj, instsObj) {
  var codes = [];
  Object.keys(PROGRAM_NAMES).forEach(function (c) { if (codes.indexOf(c) < 0) codes.push(c); });
  Object.keys(progsObj || {}).forEach(function (c) { if (codes.indexOf(c) < 0) codes.push(c); });
  var F6 = ["programName", "examName", "designation", "formsLink", "membershipEmail", "applicationSubject"];
  var F_LABELS = { programName: "Program Name", examName: "Exam Name", designation: "Designation", formsLink: "Forms Link", membershipEmail: "Membership Email", applicationSubject: "Application Subject" };
  return codes.map(function (code) {
    var prog = (progsObj || {})[code] || {};
    var missingKeys = F6.filter(function (k) { return !text(prog[k]); });
    var missingFields = (prog.program ? missingKeys : F6).map(function (k) { return F_LABELS[k]; });
    // Exact match with Apps Script `emailProgramsSummary` (`12_phase6_misc.js`) so editor badges == Result Emails chips:
    return {
      program: code,
      programName: prog.programName || PROGRAM_NAMES[code] || code, // display label only — never auto-written to cells!
      exists: !!prog.program,
      readyForEmails: !!prog.program && missingKeys.length === 0,
      missingCount: prog.program ? missingKeys.length : 6,
      missingTokens: missingFields.map(function (l) { return "[" + l + "]"; }),
      missingFields: missingFields
    };
  });
}

async function actionEmailSetupRead(p) {
  var api = v2Api();
  var vals = await Promise.all([
    api.read("EMAIL TEMPLATE", "A1:C"),
    api.read("EMAIL PROGRAMS", "A1:I"),
    api.read("EMAIL INSTITUTES", "A1:E")
  ]);
  var t = readEmailTablesFromVals(vals[0], vals[1], vals[2]);
  var listFor = function (arr) {
    return arr.map(function (o) { var c = {}; EP_KEYS.forEach(function (k) { c[k] = o[k] || ""; }); return c; });
  };
  var progsOut = t.progRows.map(function (o) { var c = {}; EP_KEYS.forEach(function (k) { c[k] = o[k] || ""; }); return c; });
  var instsOut = t.instRows.map(function (o) { var c = {}; EI_KEYS.forEach(function (k) { c[k] = o[k] || ""; }); return c; });
  var readiness = computeProgramEmailReadiness(t.tpl, t.progs, t.insts);
  var instReady = {};
  Object.keys(t.insts).forEach(function (k) {
    var ins = t.insts[k];
    instReady[k] = !!(ins.instituteName || ins.bankName || ins.accountName || ins.accountNumber) &&
      !!(ins.bankName && ins.accountName && ins.accountNumber);
  });
  return {
    ok: true,
    spreadsheetId: V2_SS_ID,
    url: v2SheetLink("EMAIL TEMPLATE"),
    templates: {
      PASSED: t.tpl.PASSED || { subject: "", body: "" },
      FAILED: t.tpl.FAILED || { subject: "", body: "" }
    },
    programs: progsOut,
    institutes: instsOut,
    instituteReady: instReady,
    programReadiness: readiness,
    placeholders: PLACEHOLDERS.map(x => Object.assign({}, x)),
    sourceTabs: ["EMAIL TEMPLATE", "EMAIL PROGRAMS", "EMAIL INSTITUTES"]
  };
}

function findUnknownTokens(s, extraLabel) {
  var bad = [], seen = {};
  var src = String(s || "");
  var re = /\[([^\[\]\r\n]{1,60})\]/g, m;
  while ((m = re.exec(src)) !== null) {
    var whole = m[0], inner = m[1];
    if (!/^[A-Za-z]/.test(inner)) continue; // ignore `[1]`, `[/]` etc.
    var key = inner.toUpperCase().replace(/\s+/g, " ").trim();
    if (PLACEHOLDER_KEYS.has(key)) continue;
    if (!seen[key]) { seen[key] = true; bad.push({ token: whole, key: key }); }
  }
  return bad;
}

function tokenHintFor(badItem, which) {
  var k = badItem.key;
  var map = {
    "STUDENT NAME": "[Name]", "FULL NAME": "[Name]", "COMPLETE NAME": "[Name]", "STUDENT": "[Name]", "FULL NAME OF STUDENT": "[Name]",
    "FIRSTNAME": "[First Name]", "FIRST": "[First Name]", "GIVEN NAME": "[First Name]",
    "PROGRAM CODE": "[Program]", "EXAM TITLE": "[Exam Name]", "SUBJECT": "[Exam Name]",
    "SCHOOL": "[Designation]", "SCHOOL NAME": "[Designation]",
    "GRADE SCORE": "[Grade]", "RATING": "[Grade]", "SCORE": "[Grade]",
    "EXAMINATION DATE": "[Exam Date]", "EXAM SCHEDULE": "[Exam Date]",
    "INSTITUTE NAME": "[Institute Name]", "BANK": "[Bank Name]", "ACCOUNT NO": "[Account Number]", "ACCOUNT #": "[Account Number]", "ACCOUNT NUMBER": "[Account Number]",
    "FORM LINK": "[Forms Link]", "LINK": "[Forms Link]", "REGISTRATION LINK": "[Forms Link]", "ENROLLMENT LINK": "[Forms Link]",
    "FACEBOOK GROUP": "[FB Group]", "FB LINK": "[FB Group]", "FB GROUP LINK": "[FB Group]",
    "EMAIL": "[Membership Email]", "SUBJECT LINE": "[Application Subject]"
  };
  if (map[k]) return badItem.token + " → `" + map[k] + "`";
  if (/FEE|PAYMENT|AMOUNT|RATE|PRICE|TUITION|COST/i.test(k)) {
    return badItem.token + " → no `[Fee Amount]` placeholder exists in V2! Type the peso amount directly in the text — for example **`P350`** in PASSED or **`P1,000`** in FAILED";
  }
  if (/CERT/.test(k)) return badItem.token + " → type the label directly (V2 has no `[CERT NO.]` email token yet)";
  return badItem.token + " (not one of the 18 supported placeholders — click a valid placeholder chip below to insert the exact spelling)";
}

async function actionEmailTemplateSave(p) {
  var rawPassed = p && p.passed || {};
  var rawFailed = p && p.failed || {};
  var pasS = text(rawPassed.subject || (p && p.PASSED && p.PASSED.subject) || "");
  var pasB = emailLib.cleanBody(rawPassed.body !== undefined ? rawPassed.body : ((p && p.PASSED && p.PASSED.body) || ""));
  var failS = text(rawFailed.subject || (p && p.FAILED && p.FAILED.subject) || "");
  var failB = emailLib.cleanBody(rawFailed.body !== undefined ? rawFailed.body : ((p && p.FAILED && p.FAILED.body) || ""));
  // Clean control chars on subject (single line):
  pasS = emailLib.cleanLine(pasS, 1000);
  failS = emailLib.cleanLine(failS, 1000);
  // Length check on cleaned body BEFORE slicing so nothing silently cuts:
  var pasBRawLen = String(rawPassed.body !== undefined ? rawPassed.body : ((p && p.PASSED && p.PASSED.body) || "")).replace(/\r\n/g, "\n").trim().length;
  var failBRawLen = String(rawFailed.body !== undefined ? rawFailed.body : ((p && p.FAILED && p.FAILED.body) || "")).replace(/\r\n/g, "\n").trim().length;

  var errs = [];
  if (!pasS) errs.push("PASSED **Subject** is empty.");
  if (!pasB) errs.push("PASSED **Body** is empty.");
  if (!failS) errs.push("FAILED **Subject** is empty.");
  if (!failB) errs.push("FAILED **Body** is empty.");
  if (pasS.length > 300) errs.push("PASSED **Subject** is longer than 300 characters (" + pasS.length + ").");
  if (failS.length > 300) errs.push("FAILED **Subject** is longer than 300 characters (" + failS.length + ").");
  if (pasBRawLen > 30000) errs.push("PASSED **Body** is longer than 30,000 characters.");
  if (failBRawLen > 30000) errs.push("FAILED **Body** is longer than 30,000 characters.");

  var tokProblems = [];
  [["PASSED subject", pasS], ["PASSED body", pasB], ["FAILED subject", failS], ["FAILED body", failB]].forEach(function (pair) {
    findUnknownTokens(pair[1]).forEach(function (b) {
      tokProblems.push("`" + pair[0] + "`: " + tokenHintFor(b, pair[0]));
    });
  });
  if (tokProblems.length) {
    errs.push("Unrecognized square-bracket placeholders (V2 emails will NOT replace these, so they would go out literally with brackets!). Fix them first:\n\n- " + tokProblems.join("\n- ") + "\n\nThe valid placeholders are the 18 chips shown above.");
  }
  if (errs.length) {
    // ALL validation runs BEFORE any network write — neither PASSED nor FAILED is touched on error!
    return { ok: false, mode: "done", title: "Email Templates NOT saved — please fix first", error: errs.join("\n\n"), message: "Nothing was written to `EMAIL TEMPLATE`." };
  }

  var api = v2Api();
  var tVals = await api.read("EMAIL TEMPLATE", "A1:C");
  var pasRow = -1, failRow = -1;
  for (var i = 1; i < tVals.length; i++) {
    var v = up((tVals[i] || [])[0]);
    if (v === "PASSED" && pasRow < 0) pasRow = i + 1;
    if (v === "FAILED" && failRow < 0) failRow = i + 1;
  }
  var lastRow = lastNonEmptyRowNumber(tVals, 3, 1);
  var pasIsNew = pasRow < 0, failIsNew = failRow < 0;
  if (pasIsNew) pasRow = ++lastRow;
  if (failIsNew) failRow = ++lastRow;

  var writeData = [];
  if (pasIsNew) writeData.push({ range: a1q("EMAIL TEMPLATE", "A" + pasRow + ":C" + pasRow), values: [["PASSED", pasS, pasB]] });
  else writeData.push({ range: a1q("EMAIL TEMPLATE", "B" + pasRow + ":C" + pasRow), values: [[pasS, pasB]] });
  if (failIsNew) writeData.push({ range: a1q("EMAIL TEMPLATE", "A" + failRow + ":C" + failRow), values: [["FAILED", failS, failB]] });
  else writeData.push({ range: a1q("EMAIL TEMPLATE", "B" + failRow + ":C" + failRow), values: [[failS, failB]] });

  await api.writeBatchRaw(writeData);

  // Read back & verify exact match:
  var back = await api.read("EMAIL TEMPLATE", "A1:C");
  var gotP = null, gotF = null;
  for (var b = 1; b < back.length; b++) {
    var k = up((back[b] || [])[0]);
    if (k === "PASSED" && !gotP) gotP = { subject: text(back[b][1]), body: String(back[b][2] || "").replace(/\r\n/g, "\n").trim() };
    if (k === "FAILED" && !gotF) gotF = { subject: text(back[b][1]), body: String(back[b][2] || "").replace(/\r\n/g, "\n").trim() };
  }
  var verified = !!(gotP && gotF && gotP.subject === pasS && gotP.body === pasB && gotF.subject === failS && gotF.body === failB);
  return {
    ok: true, mode: "done", title: "Saved ✓ — PASSED & FAILED Email Templates (V2 `EMAIL TEMPLATE`)",
    message: verified
      ? "Both templates were saved directly to V2 **`EMAIL TEMPLATE`** (column `SUBJECT` and `BODY`) and verified by re-reading them from the sheet. Every **Preview Emails** / **Send Emails** run on this tab reads these exact cells!"
      : "Saved to V2 `EMAIL TEMPLATE` (read-back differed slightly — check the sheet to be sure).",
    verified: verified,
    templates: { PASSED: gotP || { subject: pasS, body: pasB }, FAILED: gotF || { subject: failS, body: failB } },
    links: [{ label: "Open V2 EMAIL TEMPLATE", url: v2SheetLink("EMAIL TEMPLATE") }]
  };
}

function cleanProgramObj(input) {
  var src = input && typeof input === "object" ? input : {};
  var out = emailLib.cleanFields(emailLib.PROGRAM_FIELDS, src);
  out.program = up(out.program); // keep e.g. `QB&XA`, `CFAS`
  return out;
}
function cleanInstObj(input) {
  var src = input && typeof input === "object" ? input : {};
  return emailLib.cleanFields(emailLib.INSTITUTE_FIELDS, src);
}

async function actionEmailProgramSave(p) {
  var raw = (p && p.program && typeof p.program === "object") ? p.program : p;
  var obj = cleanProgramObj(raw);
  var code = programCodeOf(obj.program) || up(obj.program);
  obj.program = code;
  if (!code || code.length > 20) {
    return { ok: false, error: "Please enter a valid program code (e.g. `CFAS` or `QB&XA`)." };
  }
  // Validate URL-ish fields lightly (only if non-empty — warn not block unless contains spaces or no scheme? Engine expects URL string for forms link):
  if (obj.formsLink && /\s/.test(obj.formsLink)) return { ok: false, error: "`FORMS LINK` has spaces in it — paste one clean URL (like `https://forms.gle/...`)." };

  var api = v2Api();
  var pVals = await api.read("EMAIL PROGRAMS", "A1:I");
  var heads = (pVals[0] || EP_HEADS).map(hkey);
  var cols = EP_HEADS.map(function (h) { var ci = heads.indexOf(hkey(h)); return ci >= 0 ? ci : EP_HEADS.indexOf(h); });
  var codeCol = cols[0]; // index of `PROGRAM` header (0 = col A)
  var foundRow = -1, lastR = lastNonEmptyRowNumber(pVals, 9, 1);
  for (var r = 1; r < pVals.length; r++) {
    var row = pVals[r] || [];
    var cVal = programCodeOf(row[codeCol]) || up(row[codeCol]);
    if (cVal === code) { foundRow = r + 1; break; }
  }
  var isNew = foundRow < 0;
  var rowNum = isNew ? (lastR + 1) : foundRow;
  // Preserve blank existing cells for keys not provided? On edit the form is pre-filled from `emailSetupRead`,
  // so `obj` carries all 9 fields. Only touch non-program-key columns that are in `cols`.
  var data = [];
  if (isNew) {
    var fullRow = new Array(9).fill("");
    EP_KEYS.forEach(function (k, idx) {
      var ci = cols[idx];
      if (ci >= 0 && ci < 9) fullRow[ci] = obj[k];
    });
    data.push({ range: a1q("EMAIL PROGRAMS", "A" + rowNum + ":I" + rowNum), values: [fullRow] });
  } else {
    EP_KEYS.forEach(function (k, idx) {
      var ci = cols[idx];
      if (ci >= 0) data.push({ range: a1q("EMAIL PROGRAMS", colLetter(ci) + rowNum), values: [[obj[k]]] });
    });
  }
  await api.writeBatchRaw(data);
  return {
    ok: true, mode: "done", title: "Saved ✓ — Program Email Details (`" + code + "`)",
    message: "Saved `" + code + "` to V2 **`EMAIL PROGRAMS`** (" + (isNew ? "new row" : "updated row " + rowNum) + "). Click **Preview Emails** again to refresh `BLOCKED` counts.",
    program: obj, row: rowNum,
    links: [{ label: "Open V2 EMAIL PROGRAMS", url: v2SheetLink("EMAIL PROGRAMS") }]
  };
}

async function actionEmailInstituteSave(p) {
  var raw = (p && p.institute && typeof p.institute === "object") ? p.institute : p;
  var obj = cleanInstObj(raw);
  obj.institute = up(obj.institute);
  if (!obj.institute || obj.institute.length > 20) {
    return { ok: false, error: "Please enter an institute code (like `NCBI`, `IAT`, `IBPTP`, `ACIAS`, `CAIP`)." };
  }

  var api = v2Api();
  var iVals = await api.read("EMAIL INSTITUTES", "A1:E");
  var heads = (iVals[0] || EI_HEADS).map(hkey);
  var cols = EI_HEADS.map(function (h, k) { var ci = heads.indexOf(hkey(h)); return ci >= 0 ? ci : k; });
  var instCol = cols[0];
  var foundRow = -1, lastR = lastNonEmptyRowNumber(iVals, 5, 1);
  for (var r = 1; r < iVals.length; r++) {
    if (up((iVals[r] || [])[instCol]) === obj.institute) { foundRow = r + 1; break; }
  }
  var isNew = foundRow < 0;
  var rowNum = isNew ? (lastR + 1) : foundRow;
  var acctCi = cols[4];
  // Set account number cells as TEXT (`@`) BEFORE `RAW` write so leading zeroes/spaces are never lost.
  var meta = await api.meta();
  var shP = findSheetProp(meta, "EMAIL INSTITUTES");
  if (shP && acctCi >= 0) {
    await api.gridUpdate([textFormatRequest(shP.sheetId, rowNum, rowNum + 1, acctCi)]);
  }
  var data = [];
  if (isNew) {
    var fullRow = new Array(5).fill("");
    EI_KEYS.forEach(function (k, idx) { if (cols[idx] >= 0 && cols[idx] < 5) fullRow[cols[idx]] = obj[k]; });
    data.push({ range: a1q("EMAIL INSTITUTES", "A" + rowNum + ":E" + rowNum), values: [fullRow] });
  } else {
    EI_KEYS.forEach(function (k, idx) {
      if (cols[idx] >= 0) data.push({ range: a1q("EMAIL INSTITUTES", colLetter(cols[idx]) + rowNum), values: [[obj[k]]] });
    });
  }
  await api.writeBatchRaw(data);
  return {
    ok: true, mode: "done", title: "Saved ✓ — Institute / Bank Details (`" + obj.institute + "`)",
    message: "Saved `" + obj.institute + "` to V2 **`EMAIL INSTITUTES`** (" + (isNew ? "new row" : "updated row " + rowNum) + "). Programs using institute `" + obj.institute + "` in `EMAIL PROGRAMS` automatically use these bank details via `[Bank Name]`, `[Account Name]`, and `[Account Number]`. Click **Preview Emails** again to refresh.",
    institute: obj, row: rowNum,
    links: [{ label: "Open V2 EMAIL INSTITUTES", url: v2SheetLink("EMAIL INSTITUTES") }]
  };
}

/* ==========================================================================
   EXAMINEE UPLOAD — context loader, preview, apply, reapply-after-sync
   Reads ONLY:
     V2 (read/write): STUDENTS, PROGRAM (mirror), FOR POSTER, SCHEDULE, SOURCE,
       SCHOOLS, COURSES, maps, SETTINGS, EXAM LIST UPLOADS (persistence tab)
     External (READ-ONLY `GET` ONLY — never written!):
       `INTAKE_SOURCE_ID` (`1Yzru0...`) `INTAKE_TAB` (`SOURCE`) — ONLY if V2 SOURCE has 0 records
       `INTAKE_MASTER_ID` (`18Rk...`) `SCHEDULE` (for exam date lookup — optional, try/catch)
   ========================================================================== */
async function loadExamContext(p, warnings) {
  var warnList = warnings || [];
  var v2 = v2Api();
  var settingsRows = await v2.read("SETTINGS", "A1:B");
  var sm = {};
  settingsRows.forEach(function (r) { if (r && text(r[0])) sm[up(r[0])] = text(r[1]); });

  var v2Reads = await Promise.all([
    v2.read("STUDENTS", "A1:AG"),
    v2.read("PROGRAM", "A1:G"),
    v2.read("FOR POSTER", "A1:Q"),
    v2.read("SCHEDULE", "A1:I"),
    v2.read("SOURCE", "A1:AD")
  ]);
  var stVals = v2Reads[0], progVals = v2Reads[1], fpVals = v2Reads[2], schedVals = v2Reads[3], srcVals = v2Reads[4];

  var srcRecs = [];
  srcVals.slice(1).forEach(function (r) { if (isEmail(r[1])) srcRecs.push(parseSrcRow(rowAt([r], 0, 30), 1)); });
  var srcFromMirror = srcRecs.length > 0, extReadsDone = 0;
  var settingsSrcId = (sm.INTAKE_SOURCE_ID || DEFAULT_INTAKE_SOURCE_ID).trim();
  var intakeTab = (sm.INTAKE_TAB || "SOURCE").trim() || "SOURCE";
  if (!srcRecs.length && settingsSrcId) {
    // External registration workbook — STRICTLY READ-ONLY `GET`:
    try {
      var extSrcApi = createSheetApi(settingsSrcId, false);
      var extRows = await extSrcApi.read(intakeTab, "A1:AD");
      extReadsDone++;
      var allFlat = extRows; // find header row containing Email Address
      var emCol = 1, hdrIdx = 0;
      for (var i = 0; i < Math.min(extRows.length, 20); i++) {
        var found = -1;
        (extRows[i] || []).forEach(function (c, ci) {
          var hk = hkey(c);
          if (hk === "EMAILADDRESS" || hk === "EMAIL") found = ci;
        });
        if (found >= 0) { emCol = found; hdrIdx = i; break; }
      }
      // Keep positions aligned with `parseSrcRow` (fixed cols B..Y from SOURCE layout):
      // `readExtValues` in engine slices rows from index 1; here external `SOURCE` has email col 1 in header row 1:
      var startIdx = hdrIdx >= 0 ? hdrIdx + 1 : 1;
      for (var rr = startIdx; rr < extRows.length; rr++) {
        var row = extRows[rr] || [];
        if (hdrIdx > 0 && emCol !== 1 && row[emCol] !== undefined) {
          // Map email to col 1 position if external header placed it elsewhere:
          var mapped = row.slice();
          if (emCol !== 1) { mapped[1] = row[emCol]; }
          if (isEmail(row[emCol])) srcRecs.push(parseSrcRow(mapped, 1));
        } else if (isEmail(row[emCol])) {
          srcRecs.push(parseSrcRow(row, emCol === 1 ? 1 : emCol));
        }
      }
    } catch (eExt) {
      // Continue with file's own fields + manual remarks; surface soft warning in preview:
      warnList.push("Could not read external registration fallback (`" + settingsSrcId.slice(0, 6) + "…` `" + intakeTab + "` — read-only): " + String(eExt.message || eExt).slice(0, 160));
    }
  }

  // Reference lists (optional soft-fail) + external SCHEDULE (read-only, optional soft-fail):
  var refSchools = [], refCourses = [], refMaps = [], extSchedRows = [];
  await Promise.all([
    v2.read("SCHOOLS", "A1:B").then(r => { refSchools = r; }).catch(() => {}),
    v2.read("COURSES", "A1:A").then(r => { refCourses = r; }).catch(() => {}),
    v2.read("maps", "A1:F").then(r => { refMaps = r; }).catch(() => {}),
    (function () {
      var mId = (sm.INTAKE_MASTER_ID || DEFAULT_MASTER_SOURCE_ID).trim();
      if (!mId || up(sm.SCHEDULE_SOURCE_ID) === "NONE") return Promise.resolve();
      var sId = (sm.SCHEDULE_SOURCE_ID || mId).trim();
      if (sId === V2_SS_ID) return Promise.resolve(); // V2 SCHEDULE already loaded
      var extSchedApi = createSheetApi(sId, false);
      return extSchedApi.read("SCHEDULE", "A1:I").then(function (r) { extSchedRows = r.slice(1); }).catch(function () {});
    })()
  ]);
  extReadsDone += extSchedRows.length ? 1 : 0;

  var ref = buildRefData(refSchools, refCourses, refMaps);
  var schedList = scheduleListFromRows(schedVals.slice(1), extSchedRows);
  var srcIndex = buildSourceIndexes(srcRecs);

  return {
    stVals: stVals, progVals: progVals, fpVals: fpVals, schedVals: schedVals,
    srcRecsCount: srcRecs.length, srcFromMirror: srcFromMirror,
    settings: sm, ref: ref, sched: schedList, srcIndex: srcIndex,
    defaultActiveProgram: sm.ACTIVE_PROGRAM || "CSA",
    defaultActiveBatch: sm.ACTIVE_BATCH || "",
    externalReadsUsed: extReadsDone
  };
}
async function buildExamPreviewModel(p, ec, warnings) {
  var warnList = warnings || [];
  var wb = readWorkbookSheets(p);
  var pick = pickSheet(wb, p.sheetName || "");
  var sheetName = pick.sheet.sheetName;
  var defaultProg = cleanOneLine(p.program || p.defaultProgram || ""); // explicit fallback program chosen in UI ("" = auto)
  var defaultBatch = cleanOneLine(p.batch || p.defaultBatch || "");
  var defaultDate = cleanOneLine(p.examDate || p.defaultExamDate || "");
  var parsed = parseRowsToRawItems(pick.sheet.rows, defaultProg, defaultBatch, defaultDate);
  if (!parsed.items.length) {
    var err = new Error("No student rows with names were found below row " + parsed.headerRowNumber + " on tab `" + sheetName + "` of `" + wb.name + "`.");
    err.status = 400;
    throw err;
  }
  var enriched = buildEnrichedItems(parsed.items, {
    srcIndex: ec.srcIndex, ref: ec.ref, sched: ec.sched,
    defaultProgram: defaultProg, defaultBatch: defaultBatch, defaultExamDate: defaultDate
  });
  var items = enriched.items;

  // Existing STUDENTS index for exact row-level plan (counts + preview status):
  var stRows = ec.stVals.slice(1); // row index 0 = header -> sheet row 2 = index 0
  var stByKey = {}, stByAlt = {};
  stRows.forEach(function (r, idx) {
    var sRow = rowAt([r], 0, 33);
    if (!rowNonEmpty(sRow, 33)) return;
    var sheetR = idx + 2;
    var codeEx = programCodeOf(sRow[5]) || up(sRow[5]);
    var fn = text(sRow[4]) || cleanNameFields(sRow[1], sRow[2], sRow[3]).fullName;
    var k = codeEx + "|" + normBatch(sRow[6]) + "|" + lettersKey(fn);
    if (!stByKey[k]) stByKey[k] = sheetR;
    var alt = codeEx + "|" + lettersKey(sRow[3]) + "|" + lettersKey(emailForSt(sRow));
    if (normEmail(sRow[0]) && !isSharedEmail(sRow[0]) && !stByAlt[alt]) stByAlt[alt] = sheetR;
  });

  // Existing FOR POSTER rows index:
  var fpByKey = {};
  ec.fpVals.slice(1).forEach(function (r, idx) {
    var row = rowAt([r], 0, 17);
    if (!text(row[4]) && !text(row[0])) return;
    var rk = up(programCodeOf(row[12]) || row[12]) + "|" + normBatch(row[13]) + "|" + lettersKey(row[4]);
    if (!fpByKey[rk]) fpByKey[rk] = idx + 2;
  });

  // Existing PROGRAM mirror index (by email or last|first) — shared logic with `applyExamList`:
  var prIx = indexProgramMirrorRows(ec.progVals);

  var willAddStudents = 0, willUpdateStudents = 0, willAddProgramRows = 0, willUpdateProgramRows = 0, matchedSrcCount = 0, missing2x2 = 0, missingConsent = 0, consentYes = 0, heldConsent = 0;
  var groupsMap = {};
  items.forEach(function (it) {
    // `STUDENTS` studentKey uses `fullName`:
    var stKeyCheck = it.code + "|" + normBatch(it.group) + "|" + lettersKey(it.fullName);
    var exStRow = stByKey[stKeyCheck] || (it.email && !isSharedEmail(it.email) ? stByAlt[it.code + "|" + lettersKey(it.lastName) + "|" + lettersKey(it.email)] : 0);
    it.stExists = !!exStRow;
    if (exStRow) willUpdateStudents++; else willAddStudents++;
    var pmPlan = findProgramForItem(it, prIx);
    it.prExists = !!(pmPlan && !pmPlan.appendNewBatch);
    if (!pmPlan || pmPlan.appendNewBatch) willAddProgramRows++;
    else if (cleanOneLine(pmPlan.rec.vals[3]) !== cleanOneLine(it.group)) willUpdateProgramRows++;
    it.fpExists = !!fpByKey[it.key]; // note `it.key` = `code|normBatch(group)|lettersKey(fullName)` and fpByKey also uses `up(programCodeOf(row[12]))` = code!
    if (it.matchedSource) matchedSrcCount++;
    if (!it.photo) missing2x2++;
    if (!text(it.consent)) missingConsent++;
    if (YES_RE.test(it.consent) || up(it.consent) === "YES") consentYes++;
    if (NO_POST_RE.test(it.consent) || NO_POST_RE.test(it.fileRemarks) || NO_FB_RE.test(it.consent)) heldConsent++;
    var gk = it.code + "|" + it.group;
    groupsMap[gk] = { code: it.code, group: it.group, count: (groupsMap[gk] ? groupsMap[gk].count : 0) + 1, examDate: it.examDate };
  });

  var hashPayload = {
    v: 1,
    inputs: {
      sheetName: up(sheetName), program: up(defaultProg), batch: defaultBatch,
      examDate: defaultDate ? (formatDate(defaultDate) || defaultDate) : ""
    },
    items: items.map(function (it) {
      return [it.key, it.email, it.firstName, it.middleForSt, it.lastName, it.fullName, it.posterFirst, it.midPoster,
        it.examDate, it.eligibility, it.course, it.school, it.address, it.photo, it.signature, it.consent, it.fileRemarks];
    })
  };
  var previewHash = sha256Hex(JSON.stringify(hashPayload));

  var groupList = Object.keys(groupsMap).sort().map(k => groupsMap[k]);
  var canApply = items.length > 0 && enriched.missingProgramRows.length === 0;

  var columns = ["Student Name", "Program", "Batch (GROUPS)", "Email", "2X2 / Consent", "Registration Match", "STUDENTS / FOR POSTER"];
  var sampleRows = items.slice(0, 120).map(function (it) {
    var pcInfo = [];
    pcInfo.push(it.photo ? "2X2 ✓" : "no 2X2");
    pcInfo.push(it.consent ? (YES_RE.test(it.consent) ? "YES" : it.consent) : "no consent");
    return [
      it.fullName || (it.firstName + " " + it.lastName),
      it.code || "(missing program)",
      it.group,
      it.email || "—",
      pcInfo.join(" · "),
      it.matchedSource ? "Matched (" + it.matchedVia + ")" : "Not in SOURCE",
      (it.stExists ? "Update STUDENTS row" : "Add to STUDENTS") + " · " + (it.fpExists ? "Update FOR POSTER" : "Add to FOR POSTER")
    ];
  });

  var summary = {
    totalRows: items.length,
    matchedInRegistration: matchedSrcCount,
    notInRegistration: items.length - matchedSrcCount,
    missing2x2: missing2x2,
    missingConsent: missingConsent,
    willAddStudents: willAddStudents,
    willUpdateStudents: willUpdateStudents,
    newProgramMirrorRows: willAddProgramRows,
    updatedProgramGroupLabels: willUpdateProgramRows,
    duplicateRowsMerged: enriched.duplicateCount,
    batchesFound: groupList.length
  };

  var fInputLabel = (p && p.file && (p.file.filename || p.file.name)) || (p && p.filename) || wb.name || "uploaded file";
  var msgParts = [
    "Read **" + items.length + "** examinee(s) from tab **`" + sheetName + "`** of **`" + fInputLabel + "`**.",
    "Each student's **2X2 photo, course, school, school address, consent, eligibility, and signature** are pulled automatically from ACTI Registration (`SOURCE`) when matched — a non-blank cell in your file overrides it.",
    "Clicking **Save Examinee List to V2** writes ONLY to your V2 workbook:",
    "1. **`STUDENTS`** — adds new rows (or updates matching students in place); `PAGE ID`, `RESULT`, `GRADE`, `CERT NO.`, QR and page links on existing students are **never touched**. So Pages, QR, Results, Blog Dates, and Result Emails all work right away.",
    "2. **`PROGRAM` mirror `GROUPS` (`col D`)** — so the batch shows up in all `Group / Batch` dropdowns and in `Build STUDENTS` / `Preview Poster`. Existing `CERT NUMBER` and manual overrides are kept.",
    "3. **`FOR POSTER`** — merged safely; existing `RESULT` and out-of-scope batches are untouched.",
    defaultDate ? "4. **`SCHEDULE`** — exam date **`" + (formatDate(defaultDate) || defaultDate) + "`** saved for the batch(es) being uploaded (read by Poster / This Week). Note: an existing `EXTENDED DATE` in col G of `SCHEDULE` takes priority over `EXAM DATE`." : "4. **`SCHEDULE`** — not changed unless you fill in an `Exam Date` above (or your file has an `EXAM DATE` column; Poster & This Week reads exam dates from `SCHEDULE`).",
    "Uploaded batches are also recorded in V2 **`EXAM LIST UPLOADS`** so that running **`Sync SOURCE & PROGRAM`** later automatically puts them back into V2 `PROGRAM` (`GROUPS`) — `STUDENTS` and `FOR POSTER` are never wiped by Sync anyway."
  ];

  if (enriched.missingProgramRows.length) {
    msgParts.push("⚠️ **Cannot Save yet — `" + enriched.missingProgramRows.length + "` student(s) have no program/batch code:** Pick a **Program** in the dropdown above (e.g. `CSA` or `CFAS`) or include a `GROUPS` column (like `CSA BATCH 18`) in your file and Preview again. Examples: " + enriched.missingProgramRows.slice(0, 5).join(", "));
  }
  if (missingConsent > 0) {
    msgParts.push("ℹ️ **`" + missingConsent + "` student(s) have no `YES` consent recorded** (either blank or not matched to `SOURCE`): Phase 2 `Create Pages` holds missing-consent students unless you tick `allowConsentOverride`, and `DONT POST` is always held. You can save them now and still create posters/records.");
  }
  if (pick.warning) msgParts.push("ℹ️ " + pick.warning);
  if (warnList.length) msgParts.push("⚠️ " + warnList.join(" "));

  return {
    previewHash: previewHash,
    canApply: canApply,
    wbName: wb.name,
    sheetName: sheetName,
    sheets: wb.sheets.map(s => s.sheetName),
    items: items,
    summary: summary,
    columns: columns,
    rows: sampleRows,
    groups: groupList,
    message: msgParts.join("\n\n"),
    parsed: parsed
  };
}
function emailForSt(sRow) { return normEmail(sRow[0]); }

function examUpLinks() {
  return [
    { label: "Open V2 STUDENTS", url: v2SheetLink("STUDENTS") },
    { label: "Open V2 PROGRAM (GROUPS col D)", url: v2SheetLink("PROGRAM") },
    { label: "Open V2 FOR POSTER", url: v2SheetLink("FOR POSTER") },
    { label: "Open V2 SCHEDULE", url: v2SheetLink("SCHEDULE") }
  ];
}

async function actionPreviewExamList(p) {
  p = p || {};
  var warnings = [];
  var ec = await loadExamContext(p, warnings);
  var m = await buildExamPreviewModel(p, ec, warnings);
  return {
    ok: true,
    mode: "preview",
    previewKey: "examList",
    title: "Preview Examinee List — Step 1 (Before Exam · Zero Writes)",
    sheetName: m.sheetName,
    sheets: m.sheets,
    summary: m.summary,
    canApply: m.canApply,
    previewHash: m.canApply ? m.previewHash : "",
    scope: { sheetName: m.sheetName, program: cleanOneLine(p.program || ""), batch: cleanOneLine(p.batch || ""), examDate: cleanOneLine(p.examDate || "") },
    groups: m.groups,
    columns: m.columns,
    rows: m.rows,
    message: m.message,
    links: examUpLinks()
  };
}

async function ensureUploadTab(api, meta) {
  var sh = findSheetProp(meta, UPLOAD_TAB);
  var metaFresh = meta;
  if (!sh) {
    var sheetsArr = (meta && meta.sheets) || [];
    var lastIndex = 0;
    sheetsArr.forEach(function (s) { var p = s.properties || s; var ix = Number(p.index); if (!isNaN(ix) && ix >= lastIndex) lastIndex = ix + 1; });
    await api.gridUpdate([{
      addSheet: { properties: { title: UPLOAD_TAB, index: lastIndex, hidden: false, gridProperties: { rowCount: 2000, columnCount: 12, frozenRowCount: 1 } } }
    }]);
    metaFresh = await api.meta();
    await api.writeBatchRaw([{ range: a1q(UPLOAD_TAB, "A1:J1"), values: [UPLOAD_HEADERS.slice()] }]);
  } else {
    // Check header row 1 has our 10 headers:
    var hRow = await api.read(UPLOAD_TAB, "A1:J1");
    if (!hRow.length || up(hRow[0][0]) !== "UPLOADED AT") {
      await api.writeBatchRaw([{ range: a1q(UPLOAD_TAB, "A1:J1"), values: [UPLOAD_HEADERS.slice()] }]);
    }
  }
  var freshProp = findSheetProp(metaFresh, UPLOAD_TAB);
  return freshProp || sh;
}

async function actionApplyExamList(p) {
  p = p || {};
  if (!p.previewHash || typeof p.previewHash !== "string") {
    return { ok: false, needsPreview: true, mode: "done", title: "Preview First Required", error: "Click **Preview Examinee List** first so you can check the batch, names, and registration matches before saving. Nothing was written." };
  }
  var warnings = [];
  var ec = await loadExamContext(p, warnings);
  var m = await buildExamPreviewModel(p, ec, warnings);
  if (!m.canApply || m.previewHash !== p.previewHash) {
    return {
      ok: false, needsPreview: true, mode: "done", title: "Preview Again Before Saving",
      error: "The file or Preview settings changed (or Save was clicked without a matching Preview). Run **Preview Examinee List** again to review and lock the exact list, then click **Save Examinee List to V2**."
    };
  }

  var api = v2Api();
  var meta = await api.meta();

  var sheetWrites = [];
  var gridRequests = [];
  var stamp = nowStamp();

  // ---- 1) STUDENTS (33 cols; existing rows ONLY A:Q + AG; never touch R:AF on existing rows) ----
  var stVals = ec.stVals;
  var stList = []; // entries {row: sheetRow, vals: 33-array, used: bool}
  var stByKey = {}, stByAlt = {};
  stVals.slice(1).forEach(function (r, idx) {
    var sRow = rowAt([r], 0, 33);
    if (!rowNonEmpty(sRow, 33)) return;
    var sheetR = idx + 2;
    stList.push({ row: sheetR, vals: sRow });
    var codeEx = programCodeOf(sRow[5]) || up(sRow[5]);
    var fn = text(sRow[4]) || cleanNameFields(sRow[1], sRow[2], sRow[3]).fullName;
    var k = codeEx + "|" + normBatch(sRow[6]) + "|" + lettersKey(fn);
    if (!stByKey[k]) stByKey[k] = stList[stList.length - 1];
    if (normEmail(sRow[0]) && !isSharedEmail(sRow[0])) {
      var ak = codeEx + "|" + lettersKey(sRow[3]) + "|" + lettersKey(normEmail(sRow[0]));
      if (!stByAlt[ak]) stByAlt[ak] = stList[stList.length - 1];
    }
  });
  var lastStRow = lastNonEmptyRowNumber(stVals, 33, 1);
  var stUsedRows = new Set();
  var stAdded = 0, stUpdated = 0;
  var stAppends = [];

  m.items.forEach(function (it) {
    var ex = stByKey[it.key];
    var ak = it.code + "|" + lettersKey(it.lastName) + "|" + lettersKey(it.email);
    if (!ex && it.email && !isSharedEmail(it.email)) ex = stByAlt[ak];
    if (ex && stUsedRows.has(ex.row)) ex = null; // never update the same sheet row twice

    if (ex) {
      stUsedRows.add(ex.row);
      var v = ex.vals;
      var photo = it.photo || text(v[12]);
      var sig = it.signature || text(v[13]);
      var consent = it.consent || text(v[14]);
      var manualSrc = v[15] || it.fileRemarks; // existing STUDENTS remarks (keeps DONT POST & manual notes)
      var stRemarks = cleanRemarksLabel(remarksPartsFor({ photo: photo, consent: consent, matchedSource: it.matchedSource }), manualSrc);
      var examS = it.examDate || text(v[7]);
      var titleNm = [it.fullName, it.code].filter(Boolean).join(", ");
      var first17 = [it.email || text(v[0]), it.firstName, it.middleForSt, it.lastName, it.fullName, it.code, it.group, examS, it.eligibility || text(v[8]), it.course || text(v[9]), it.school || text(v[10]), it.address || text(v[11]), photo, sig, consent, stRemarks, titleNm];
      sheetWrites.push({ range: a1q("STUDENTS", "A" + ex.row + ":Q" + ex.row), values: [first17] });
      sheetWrites.push({ range: a1q("STUDENTS", "AG" + ex.row), values: [[stamp]] });
      stUpdated++;
    } else {
      lastStRow++;
      stAppends.push({ row: lastStRow, first17: [it.email, it.firstName, it.middleForSt, it.lastName, it.fullName, it.code, it.group, it.examDate, it.eligibility, it.course, it.school, it.address, it.photo, it.signature, it.consent, cleanRemarksLabel(remarksPartsFor(it), it.fileRemarks), it.titleName] });
      stAdded++;
    }
  });
  if (stAppends.length) {
    var startR = stAppends[0].row, endR = stAppends[stAppends.length - 1].row;
    var gridRows = [];
    stAppends.forEach(function (s) {
      var full = new Array(33).fill("");
      for (var i = 0; i < 17; i++) full[i] = s.first17[i];
      full[32] = stamp;
      gridRows.push(full);
    });
    sheetWrites.push({ range: a1q("STUDENTS", "A" + startR + ":AG" + endR), values: gridRows });
    var stP = findSheetProp(meta, "STUDENTS");
    if (stP) {
      ST_TEXT_COLS.forEach(function (ci) { gridRequests.push(textFormatRequest(stP.sheetId, startR, endR + 1, ci)); });
      var rg = resizeGridRequest(stP.sheetId, endR + 5, 33, stP.rowCount, stP.columnCount);
      if (rg) gridRequests.push(rg);
    }
  }

  // ---- 2) PROGRAM mirror (7 cols A–G; existing rows ONLY A:D `GROUPS` etc. — never touch manual E:G!) ----
  var prVals = ec.progVals;
  var prIxApply = indexProgramMirrorRows(prVals);
  var lastPrRow = lastNonEmptyRowNumber(prVals, 7, 1);
  var prAdded = 0, prUpdated = 0;
  var prAppends = [];
  m.items.forEach(function (it) {
    var planP = findProgramForItem(it, prIxApply);
    var newVals = [it.posterFirst || it.firstName, it.lastName, it.email || "", it.group];
    if (planP && !planP.appendNewBatch) {
      var prMatch = planP.rec;
      var fnCell = prMatch.vals[0] ? prMatch.vals[0] : newVals[0];
      var lnCell = prMatch.vals[1] ? prMatch.vals[1] : newVals[1];
      var emCell = prMatch.vals[2] ? prMatch.vals[2] : newVals[2];
      if (cleanOneLine(prMatch.vals[3]) !== cleanOneLine(it.group)) {
        sheetWrites.push({ range: a1q("PROGRAM", "A" + prMatch.row + ":D" + prMatch.row), values: [[fnCell, lnCell, emCell, it.group]] });
        prUpdated++;
      }
    } else {
      lastPrRow++;
      prAppends.push({ row: lastPrRow, vals: [newVals[0], newVals[1], newVals[2], newVals[3], "", it.photo || "", it.signature || ""] });
      prAdded++;
    }
  });
  if (prAppends.length) {
    var pStart = prAppends[0].row, pEnd = prAppends[prAppends.length - 1].row;
    var pRowsOut = prAppends.map(x => x.vals);
    sheetWrites.push({ range: a1q("PROGRAM", "A" + pStart + ":G" + pEnd), values: pRowsOut });
    var prP = findSheetProp(meta, "PROGRAM");
    if (prP) {
      gridRequests.push(textFormatRequest(prP.sheetId, pStart, pEnd + 1, 4)); // CERT NUMBER plain text `@`
      var rgP = resizeGridRequest(prP.sheetId, pEnd + 10, 7, prP.rowCount, prP.columnCount);
      if (rgP) gridRequests.push(rgP);
    }
  }

  // ---- 3) FOR POSTER (17 cols A–Q; existing rows ONLY A:P — col Q RESULT never written on existing rows!) ----
  var fpVals = ec.fpVals;
  var fpByKey = {};
  fpVals.slice(1).forEach(function (r, idx) {
    var row = rowAt([r], 0, 17);
    if (!text(row[4]) && !text(row[0])) return;
    var rk = up(programCodeOf(row[12]) || row[12]) + "|" + normBatch(row[13]) + "|" + lettersKey(row[4]);
    if (!fpByKey[rk]) fpByKey[rk] = { row: idx + 2, vals: row };
  });
  var lastFpRow = lastNonEmptyRowNumber(fpVals, 17, 1);
  var fpAdded = 0, fpUpdated = 0;
  m.items.forEach(function (it) {
    var exP = fpByKey[it.key];
    if (exP) {
      var manualForFp = exP.vals[11] || it.fileRemarks;
      var fRem = cleanRemarksLabel(remarksPartsFor({ photo: it.photo || text(exP.vals[9]), consent: it.consent || text(exP.vals[10]), matchedSource: it.matchedSource }), manualForFp);
      var row16 = [
        it.email || text(exP.vals[0]), it.posterFirst || text(exP.vals[1]), it.midPoster, it.lastName, it.fullName,
        it.eligibility || text(exP.vals[5]), it.course || text(exP.vals[6]), it.school || text(exP.vals[7]), it.address || text(exP.vals[8]),
        it.photo || text(exP.vals[9]), it.consent || text(exP.vals[10]), fRem, it.code, it.group,
        it.examDate || text(exP.vals[14]), it.week || text(exP.vals[15])
      ];
      sheetWrites.push({ range: a1q("FOR POSTER", "A" + exP.row + ":P" + exP.row), values: [row16] });
      fpUpdated++;
    } else {
      lastFpRow++;
      var pRemNew = cleanRemarksLabel(remarksPartsFor(it), it.fileRemarks);
      var row17 = [it.email, it.posterFirst || it.firstName, it.midPoster, it.lastName, it.fullName, it.eligibility, it.course, it.school, it.address, it.photo, it.consent, pRemNew, it.code, it.group, it.examDate, it.week, it.result || ""];
      sheetWrites.push({ range: a1q("FOR POSTER", "A" + lastFpRow + ":Q" + lastFpRow), values: [row17] });
      fpAdded++;
    }
  });
  var fpP = findSheetProp(meta, "FOR POSTER");
  if (fpP && lastFpRow + 5 > fpP.rowCount) {
    var rgF = resizeGridRequest(fpP.sheetId, lastFpRow + 10, 17, fpP.rowCount, fpP.columnCount);
    if (rgF) gridRequests.push(rgF);
  }

  // ---- 4) SCHEDULE (only when at least one group has an exam date from file or `examUpDate`) ----
  var schedAdded = 0, schedUpdated = 0, schedExtendedWarn = 0;
  var schedGroups = {};
  m.items.forEach(function (it) {
    if (!it.examDate) return;
    var gk = it.code + "|" + normBatch(it.group);
    if (!schedGroups[gk]) schedGroups[gk] = { code: it.code, group: it.group, examDate: it.examDate };
  });
  if (Object.keys(schedGroups).length) {
    var sVals = ec.schedVals;
    var sByKey = {};
    sVals.slice(1).forEach(function (r, idx) {
      var row = rowAt([r], 0, 9);
      if (!text(row[0]) && !text(row[2]) && !text(row[5])) return;
      var c = programCodeOf(row[0]) || programCodeOf(row[1]) || up(row[0]);
      if (!c) return;
      var k = c + "|" + normBatch(row[2]);
      if (!sByKey[k]) sByKey[k] = { row: idx + 2, vals: row };
    });
    var lastSR = lastNonEmptyRowNumber(sVals, 9, 1);
    Object.keys(schedGroups).sort().forEach(function (gk) {
      var sg = schedGroups[gk];
      var exS = sByKey[gk];
      if (!exS) {
        // Check sameBatch fallback match (e.g. `SCHEDULE` had `BATCH` as `CSA BATCH 18` vs `batch` slight label difference):
        var keys = Object.keys(sByKey);
        for (var ki = 0; ki < keys.length; ki++) {
          var rowC = sByKey[keys[ki]];
          var rcCode = programCodeOf(rowC.vals[0]) || programCodeOf(rowC.vals[1]) || up(rowC.vals[0]);
          if (rcCode === sg.code && sameBatch(rowC.vals[2], sg.group)) { exS = rowC; break; }
        }
      }
      if (exS) {
        // Write col F EXAM DATE only (`F{row}`), preserve EXTENDED DATE col G, notes, registration dates!
        sheetWrites.push({ range: a1q("SCHEDULE", "F" + exS.row), values: [[sg.examDate]] });
        if (text(exS.vals[6])) schedExtendedWarn++;
        schedUpdated++;
      } else {
        lastSR++;
        sheetWrites.push({ range: a1q("SCHEDULE", "A" + lastSR + ":I" + lastSR), values: [[sg.code, PROGRAM_NAMES[sg.code] || sg.code, sg.group, "", "", sg.examDate, "", "From Step 1 examinee upload", ""]] });
        sByKey[gk] = { row: lastSR, vals: [sg.code, PROGRAM_NAMES[sg.code] || sg.code, sg.group, "", "", sg.examDate, "", "", ""] };
        schedAdded++;
      }
    });
    var scP = findSheetProp(meta, "SCHEDULE");
    if (scP && lastSR + 5 > scP.rowCount) {
      var rgS = resizeGridRequest(scP.sheetId, lastSR + 10, 9, scP.rowCount, scP.columnCount);
      if (rgS) gridRequests.push(rgS);
    }
  }

  // ---- 5) Persist to `EXAM LIST UPLOADS` tab (V2 only!) for reapply-after-sync ----
  var upP = await ensureUploadTab(api, meta);
  // Ensure grid is tall enough for `upP.rowCount`:
  var uVals = await api.read(UPLOAD_TAB, "A2:J");
  var upByKey = {};
  uVals.forEach(function (r, idx) {
    var row = rowAt([r], 0, 10);
    var k = "";
    try { k = JSON.parse(row[9]).key || ""; } catch (_) {}
    if (!k && row[1]) k = up(programCodeOf(row[1]) || row[1]) + "|" + normBatch(row[2]) + "|" + lettersKey(row[7]);
    if (k && !upByKey[k]) upByKey[k] = { row: idx + 2, vals: row };
  });
  var lastUpRow = 1; // `uVals` was read from `A2:J` so index `i` = sheet row `i + 2`
  uVals.forEach(function (r, i) { if (rowNonEmpty(rowAt([r], 0, 10), 10)) lastUpRow = i + 2; });
  m.items.forEach(function (it) {
    var cleanObj = {
      key: it.key, email: it.email, firstName: it.firstName, middleForSt: it.middleForSt, lastName: it.lastName,
      fullName: it.fullName, posterFirst: it.posterFirst, midPoster: it.midPoster, code: it.code, group: it.group,
      examDate: it.examDate, photo: it.photo, signature: it.signature
    };
    var upRow = [stamp, it.code, it.group, it.email, it.posterFirst || it.firstName, it.middleForSt, it.lastName, it.fullName, it.examDate, JSON.stringify(cleanObj)];
    var exU = upByKey[it.key];
    if (exU) {
      sheetWrites.push({ range: a1q(UPLOAD_TAB, "A" + exU.row + ":J" + exU.row), values: [upRow] });
    } else {
      lastUpRow++;
      sheetWrites.push({ range: a1q(UPLOAD_TAB, "A" + lastUpRow + ":J" + lastUpRow), values: [upRow] });
      upByKey[it.key] = { row: lastUpRow, vals: upRow };
    }
  });
  if (upP && lastUpRow + 10 > upP.rowCount) {
    var rgU = resizeGridRequest(upP.sheetId, lastUpRow + 20, 12, upP.rowCount, upP.columnCount);
    if (rgU) gridRequests.push(rgU);
  }

  // Execute writes: structure/format first, then all values in chunked `batchUpdate` (`RAW`).
  // Chunk into batches of 400 ranges to stay comfortably under URL/body limits:
  if (gridRequests.length) await api.gridUpdate(gridRequests);
  for (var ci = 0; ci < sheetWrites.length; ci += 400) {
    await api.writeBatchRaw(sheetWrites.slice(ci, ci + 400));
  }

  var groupLabels = m.groups.map(g => g.group);
  var links = examUpLinks();
  if (upP) links.push({ label: "Open V2 EXAM LIST UPLOADS", url: v2SheetLink(UPLOAD_TAB, upP.sheetId) });

  return {
    ok: true, mode: "done", title: "Saved ✓ — Examinee List Added to Blogger Auto V2 (Step 1)",
    sheetName: m.sheetName,
    summary: {
      totalSaved: m.items.length, studentsAdded: stAdded, studentsUpdated: stUpdated,
      programGroupRowsAdded: prAdded, programGroupRowsUpdated: prUpdated,
      forPosterAdded: fpAdded, forPosterUpdated: fpUpdated,
      scheduleRowsAdded: schedAdded, scheduleRowsUpdated: schedUpdated
    },
    message: "Saved **" + m.items.length + "** examinee(s) into your **Blogger Auto V2** workbook ONLY (tab **`" + m.sheetName + "`** of source file):\n\n" +
      "- **`STUDENTS`**: **" + stAdded + "** added, **" + stUpdated + "** updated in place. Existing `PAGE ID`, `LIVE URL`, `RESULT`, `GRADE`, `CERT NO.`, QR and Email statuses were **NOT touched**.\n" +
      "- **`PROGRAM` (`GROUPS` col D)**: **" + (prAdded + prUpdated) + "** row(s) linked to **" + groupLabels.map(g => "`" + g + "`").join(", ") + "** — so this batch now appears in the **Group / Batch dropdowns** across `Poster & This Week`, `Phase 2 Pages`, `QR Codes`, `Results`, and `Result Emails`, and in `Build STUDENTS` / `Preview Poster`.\n" +
      "- **`FOR POSTER`**: **" + fpAdded + "** added, **" + fpUpdated + "** updated (existing `RESULT` in col Q kept).\n" +
      (schedAdded || schedUpdated ? "- **`SCHEDULE`**: **" + (schedAdded + schedUpdated) + "** row(s) updated with exam date.\n" : "") +
      (schedExtendedWarn ? "\n⚠️ Note: `" + schedExtendedWarn + "` `SCHEDULE` row(s) also had an `EXTENDED DATE` in col G — Poster & This Week prioritizes `EXTENDED DATE` over `EXAM DATE`.\n" : "") +
      "\n**Next steps:** Go to **`Poster & This Week`** (Preview/Build poster for the batch, or Build This Week) or **`Phase 2 Pages`** (`Build STUDENTS` / `Preview Create Pages` — note: `STUDENTS` is already filled by this upload!). When **`Sync SOURCE & PROGRAM`** runs later, `STUDENTS` and `FOR POSTER` stay put, and `EXAM LIST UPLOADS` automatically puts your uploaded `GROUPS` back into `PROGRAM`.",
    groups: groupLabels,
    links: links
  };
}

function remarksPartsFor(it) {
  var parts = [], miss = [];
  if (!it.matchedSource) parts.push("CANNOT FIND SOURCE DETAILS");
  if (!it.photo) miss.push("2X2");
  if (!text(it.consent)) miss.push("CONSENT");
  if (miss.length) parts.push("MISSING: " + miss.join(", "));
  if (NO_POST_RE.test(it.consent)) parts.push("DONT POST");
  else if (it.consent && !YES_RE.test(it.consent)) parts.push(NO_FB_RE.test(it.consent) ? "NO CONSENT" : "CONSENT: " + it.consent);
  return parts;
}

/* Re-merge stored `EXAM LIST UPLOADS` students into V2 `PROGRAM` mirror (`GROUPS` col D)
   ONLY (never touches `STUDENTS`, `FOR POSTER`, `SOURCE`, or external sheets!).
   Called automatically after `Sync SOURCE & PROGRAM` in the UI, or by button. */
async function actionReapplyExamList(p) {
  var api = v2Api();
  var meta = await api.meta();
  if (!findSheetProp(meta, UPLOAD_TAB)) {
    return { ok: true, mode: "done", title: "Reapply Uploaded Examinees", reappliedCount: 0, summary: { reappliedCount: 0 }, message: "No stored examinee uploads yet in `EXAM LIST UPLOADS` — nothing to reapply." };
  }
  var uVals = await api.read(UPLOAD_TAB, "A2:J");
  var stored = [], seen = {};
  uVals.forEach(function (r) {
    var row = rowAt([r], 0, 10);
    if (!rowNonEmpty(row, 10)) return;
    var obj = null;
    try { obj = JSON.parse(row[9]); } catch (_) {}
    if (!obj || !obj.fullName) {
      obj = {
        code: knownProgramCode(row[1]) || row[1], group: row[2], email: normEmail(row[3]),
        posterFirst: row[4], lastName: row[6], fullName: row[7], examDate: row[8], photo: "", signature: ""
      };
    }
    if (!obj || !obj.fullName || !obj.group) return;
    if (!obj.code) obj.code = programCodeOf(obj.group) || "";
    var k = obj.code + "|" + normBatch(obj.group) + "|" + lettersKey(obj.fullName);
    if (!seen[k]) { seen[k] = true; stored.push(obj); }
  });
  if (!stored.length) {
    return { ok: true, mode: "done", title: "Reapply Uploaded Examinees", reappliedCount: 0, summary: { reappliedCount: 0 }, message: "`EXAM LIST UPLOADS` has no stored examinee rows yet." };
  }

  var pVals = await api.read("PROGRAM", "A1:G");
  var prByBatchName = {}, prByEmail = {};
  pVals.slice(1).forEach(function (r, idx) {
    var row = rowAt([r], 0, 7);
    if (!text(row[0]) && !text(row[1]) && !text(row[2]) && !text(row[3])) return;
    var em = normEmail(row[2]);
    var cnK = cleanNameFields(row[0], "", row[1]);
    var codeFromG = knownProgramCode(row[3]);
    var ck = codeFromG + "|" + normBatch(row[3]) + "|" + lettersKey(cnK.fullName || (row[0] + " " + row[1]));
    var rec = { row: idx + 2, vals: row };
    if (codeFromG) { if (!prByBatchName[ck]) prByBatchName[ck] = []; prByBatchName[ck].push(rec); }
    if (em && !isSharedEmail(em)) { if (!prByEmail[em]) prByEmail[em] = []; prByEmail[em].push(rec); }
  });

  var writes = [], added = 0, updated = 0;
  var lastPr = lastNonEmptyRowNumber(pVals, 7, 1);
  var firstAppendedRow = -1;
  stored.forEach(function (it) {
    var sk = it.code + "|" + normBatch(it.group) + "|" + lettersKey(it.fullName);
    var match = (prByBatchName[sk] && prByBatchName[sk][0]) || null;
    if (!match && it.email && !isSharedEmail(it.email) && prByEmail[it.email]) {
      var candList = prByEmail[it.email];
      for (var i = 0; i < candList.length; i++) {
        if (normBatch(candList[i].vals[3]) === normBatch(it.group)) { match = candList[i]; break; }
      }
    }
    if (match) {
      if (cleanOneLine(match.vals[3]) !== cleanOneLine(it.group)) {
        writes.push({
          range: a1q("PROGRAM", "A" + match.row + ":D" + match.row),
          values: [[cleanOneLine(match.vals[0]) || it.posterFirst || "", cleanOneLine(match.vals[1]) || it.lastName, cleanOneLine(match.vals[2]) || it.email || "", it.group]]
        });
        updated++;
      }
    } else {
      lastPr++;
      if (firstAppendedRow < 0) firstAppendedRow = lastPr;
      writes.push({
        range: a1q("PROGRAM", "A" + lastPr + ":G" + lastPr),
        values: [[it.posterFirst || it.firstName || "", it.lastName || "", it.email || "", it.group, "", it.photo || "", it.signature || ""]]
      });
      added++;
    }
  });

  var gridReqs = [];
  var prP = findSheetProp(meta, "PROGRAM");
  if (prP) {
    if (lastPr > prP.rowCount) {
      var rg = resizeGridRequest(prP.sheetId, lastPr + 50, 7, prP.rowCount, prP.columnCount);
      if (rg) gridReqs.push(rg);
    }
    if (firstAppendedRow > 0) gridReqs.push(textFormatRequest(prP.sheetId, firstAppendedRow, lastPr + 1, 4));
  }
  if (gridReqs.length) await api.gridUpdate(gridReqs);
  if (writes.length) {
    for (var i = 0; i < writes.length; i += 400) await api.writeBatchRaw(writes.slice(i, i + 400));
  }
  return {
    ok: true, mode: "done", title: "Reapplied ✓ — Uploaded Examinees Back in PROGRAM (`GROUPS`)",
    summary: { reappliedCount: stored.length, addedToProgramGroups: added, updatedGroupLabels: updated },
    message: "Checked **" + stored.length + "** student(s) from V2 `EXAM LIST UPLOADS` and restored missing `GROUPS` rows in V2 **`PROGRAM`** (**" + added + "** added, **" + updated + "** label updates). Existing `CERT NUMBER` and manual columns were not touched. (`STUDENTS` and `FOR POSTER` are not touched by `Sync` either.)",
    links: examUpLinks()
  };
}

/* ==========================================================================
   DOWNLOAD FOR POSTER (.xlsx) — STRICTLY READ-ONLY on V2 `FOR POSTER` (17 cols A–Q).
   Runs locally on Vercel via `v2Api()` (Google Sheets REST GET only — NO Apps Script
   `Code.gs` change needed). Only `api.meta()` + `api.read("FOR POSTER", "A1:Q")` are
   called: ZERO sheet writes (`writeBatchRaw`/`gridUpdate` are never called), `SCHEDULE`
   is never touched, external sheets are never read for writing, and no file is saved
   to Drive — the `.xlsx` bytes go straight back to the browser as base64.
   ========================================================================== */
const FP_DOWNLOAD_WIDTHS = [30, 20, 20, 24, 32, 30, 28, 34, 32, 42, 14, 34, 12, 24, 18, 18, 14];

function cleanFilenamePart(s) {
  return String(s || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 80);
}

/* Pure selector (`rawVals` = A1:Q 2D values with header in row 1): never mutates `rawVals`. */
function selectForPosterExport(rawVals, opts) {
  var o = opts || {};
  var wantB = cleanOneLine(o.batch || o.group || "");
  var allB = !wantB || up(wantB) === "ALL";
  var allRows = [];
  (Array.isArray(rawVals) ? rawVals.slice(1) : []).forEach(function (r) {
    var row17 = new Array(17);
    for (var c = 0; c < 17; c++) {
      var val = r && r[c] !== null && r[c] !== undefined ? r[c] : "";
      row17[c] = text(val);
    }
    if (!row17.some(function (v) { return v !== ""; })) return; // skip blank spacer rows
    if (up(row17[0]) === "SOURCE EMAIL" && up(row17[4]) === "FULL NAME") return; // skip accidental repeated header
    allRows.push(row17);
  });
  var wantU = up(wantB);
  var picked = allB ? allRows : allRows.filter(function (r) {
    return up(String(r[13] || "").trim()) === wantU;
  });
  var groupCounts = {};
  picked.forEach(function (r) {
    var gk = r[13] || "(no BATCH label)";
    groupCounts[gk] = (groupCounts[gk] || 0) + 1;
  });
  var labelClean = cleanFilenamePart(wantB) || "ALL";
  return {
    allRows: allRows,
    rows: picked.map(function (r) { return r.slice(0, 17); }),
    batchLabel: allB ? "ALL (all batches on FOR POSTER)" : wantB,
    fileName: "FOR POSTER - " + (allB ? "ALL" : labelClean) + ".xlsx",
    groupCounts: groupCounts
  };
}

async function actionDownloadForPoster(p) {
  p = p || {};
  var wantB = cleanOneLine(p.batch || p.group || "");
  var api = v2Api(); // V2 workbook ONLY — GET-only `.meta()` and `.read()` calls below
  var meta = null, rawVals = [];
  try {
    var pair = await Promise.all([
      api.meta().catch(function () { return null; }),
      api.read("FOR POSTER", "A1:Q")
    ]);
    meta = pair[0];
    rawVals = pair[1];
  } catch (eRead) {
    return {
      ok: false, done: true, mode: "done",
      title: "Download FOR POSTER — Could not read V2 `FOR POSTER`",
      summary: { rowsExported: 0 },
      error: String(eRead && eRead.message ? eRead.message : eRead),
      message: "Read-only: nothing was written or changed. Check your access to the V2 `Blogger Auto V2` workbook and refresh Control Center."
    };
  }

  var fpProp = meta ? findSheetProp(meta, "FOR POSTER") : null;
  var links = [{ label: "Open V2 FOR POSTER (in Google Sheets)", url: fpProp ? v2SheetLink("FOR POSTER", fpProp.sheetId) : v2SheetLink("FOR POSTER") }];
  var sel = selectForPosterExport(rawVals, { batch: wantB });

  if (!sel.rows.length) {
    return {
      ok: false, done: true, mode: "done",
      title: sel.allRows.length ? ("No FOR POSTER rows for `" + sel.batchLabel + "`") : "FOR POSTER is still empty — 0 rows",
      summary: { rowsExported: 0, totalOnForPoster: sel.allRows.length },
      error: sel.allRows.length
        ? "No rows on V2 `FOR POSTER` match `BATCH` **`" + sel.batchLabel + "`**. Choose a different batch in the dropdown above, or choose **ALL** to download every row on `FOR POSTER`."
        : "V2 `FOR POSTER` still has **0 examinee rows**. Upload your EXAM LIST first in **Upload Examinee List (Step 1)** above (**Preview Examinee List** → **Save Examinee List to V2**) — `FOR POSTER` fills right away, and you can download it here agad!",
      message: "Read-only: nothing was changed and no empty file was downloaded.",
      links: links
    };
  }

  var sheetRows = [FP_HEADERS.slice()].concat(sel.rows);
  var buf = writeXlsx([{ title: "FOR POSTER", rows: sheetRows, widths: FP_DOWNLOAD_WIDTHS }]);
  return {
    ok: true, done: true, mode: "done", isDownload: true,
    fileName: sel.fileName,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    base64: buf.toString("base64"),
    sheetName: "FOR POSTER",
    columnsInfo: "17 columns A–Q (SOURCE EMAIL → RESULT)",
    title: "FOR POSTER (.xlsx) Ready — " + sel.rows.length + " row(s)",
    summary: { rowsExported: sel.rows.length },
    groupCounts: sel.groupCounts,
    message: "Your browser is downloading **`" + sel.fileName + "`** directly to your computer — **only the `FOR POSTER` tab inside the file** (17 columns A–Q exact). Scope: **`" + sel.batchLabel + "`**. **READ-ONLY**: nothing was changed on V2 or any external sheet.",
    links: links
  };
}

const LOCAL_ACTIONS = {
  emailSetupRead: actionEmailSetupRead,
  emailTemplateSave: actionEmailTemplateSave,
  emailProgramSave: actionEmailProgramSave,
  emailInstituteSave: actionEmailInstituteSave,
  previewExamList: actionPreviewExamList,
  applyExamList: actionApplyExamList,
  reapplyExamList: actionReapplyExamList,
  downloadForPoster: actionDownloadForPoster
};

module.exports = {
  LOCAL_ACTIONS,
  LOCAL_AUDITED_ACTIONS: ["emailTemplateSave", "emailProgramSave", "emailInstituteSave", "applyExamList"],
  V2_SS_ID: V2_SS_ID,
  // Pure helpers exported for focused unit tests:
  cleanNameFields: cleanNameFields,
  splitFullSimple: splitFullSimple,
  programCodeOf: programCodeOf,
  knownProgramCode: knownProgramCode,
  cleanBatchLabel: cleanBatchLabel,
  middleForStudents: middleForStudents,
  posterMiddleName: posterMiddleName,
  pickSheet: pickSheet,
  readWorkbookSheets: readWorkbookSheets,
  findUnknownTokens: findUnknownTokens,
  cleanPosterRemarks: cleanPosterRemarks,
  normalizeEligibility: normalizeEligibility,
  formatDate: formatDate,
  weekLabel: weekLabel,
  parseRowsToRawItems: parseRowsToRawItems,
  buildEnrichedItems: buildEnrichedItems,
  selectForPosterExport: selectForPosterExport,
  parseSrcRow: parseSrcRow,
  buildSourceIndexes: buildSourceIndexes,
  findSrcMatch: findSrcMatch,
  buildRefData: buildRefData,
  applyRefToRaw: applyRefToRaw,
  toDate: toDate
};
