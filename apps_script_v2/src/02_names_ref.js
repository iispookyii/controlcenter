// ======================================================================
// 02. NAMES (CLEAN, ONE M.I. ONCE, NO `U. U.`), ELIGIBILITY, PROGRAM/BATCH,
//     SCHOOLS & COURSES DETERMINISTIC MATCHING + MAPS SUGGESTIONS
// ======================================================================

var NOT_APPLICABLE = /^(n\/?a|na|none|-+|n)$/i;
var NO_POST_RE = /don'?t\s*post|do\s+not\s+post|never\s*post|huwag\s*i?\s*post/i;
var YES_RE = /^(yes|y|true|1|oo|yes po|oo po)$/i;
var NO_FB_RE = /^(no|n|false|0|hindi|no po|hindi po)$/i;
var SURNAME_PARTICLES = { DE: true, DELA: true, DEL: true, LAS: true, LOS: true, LA: true, EL: true, DI: true, DA: true, DO: true, VAN: true, VON: true, SAN: true, SANTA: true };

function noMiddle(m) {
  var s = text(m);
  if (!s || NOT_APPLICABLE.test(s)) return true;
  if (/http|www\.|drive\.google|docs\.google/i.test(s)) return true; // URL na nailagay sa Middle Name box!
  return !/[A-ZÑa-zñ0-9]/.test(s);
}

// Tinatanggal ang staff notes na nakikita natin sa `SOURCE` col E (First Name) at sa live page titles:
// - "w/ gc link", "w/gc link", at glued na "Alexisw/ gc link" → "Alexis"
// - "(WAITING FOR LMS LINK)" / "waiting for lms link", "CTP TO CSA 18", "CIAS 47", "CSA BATCH 16", "CSA 19", "(PAID 11,399)"
// - tabs/newlines, stray URLs
function stripStaffNotes(v) {
  var s = String(v === null || v === undefined ? "" : v).replace(/[\t\r\n]+/g, " ").replace(/https?:\/\/\S+/gi, " ");
  s = s.replace(/([^\s])w\/\s*gc\s*link/gi, "$1"); // glued `Alexisw/` -> `Alexis`
  s = s.replace(/\bw\/\s*gc\s*link/gi, " ").replace(/w\/\s*gc\s*link/gi, " ");
  s = s.replace(/\([^)]*(?:LINK|PAID|LMS|GC\s*LINK)[^)]*\)/gi, " ");
  s = s.replace(/\b(?:WAITING\s+FOR\s+LMS\s+LINK|FOR\s+LMS\s+LINK|LMS\s+LINK)\b/gi, " ");
  s = s.replace(/\b[A-Z]{2,6}\s+TO\s+CSA\s+\d+\b/gi, " "); // CTP TO CSA 18
  s = s.replace(/\bCIAS\s+\d+\b/gi, " ");                   // CIAS 47
  s = s.replace(/\bCSA\s+(?:BATCH\s*)?\d+\b/gi, " ");       // CSA 19, CSA BATCH 16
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

// Split ng string na buong pangalan (`MAXENE FLOR O. ABOBO`, `MARY JOY ESCALA`, `JUAN M. DELA CRUZ`).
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

// Clean fields from First, Middle, Last (`SOURCE` cols E/F/G or `STUDENTS` cols B/C/D):
// - `firstName` = base first name nang walang trailing M.I. (hal. `MAXENE FLOR`).
// - `middleName` = buong middle name sa CAPS (hal. `ORTECIO`, o `""` kapag `N/A`/`NONE`).
// - `mi` = `"O."` o `""`. `fullName` = `FIRST M. LAST` uppercase sa iisang M.I. lamang (`MAXENE FLOR O. ABOBO`).
// - `posterFirst` = `MAXENE FLOR O.` (format ng `FIRST NAME` col B ng CC `FOR POSTER`).
function cleanNameFields(rawFirst, rawMiddle, rawLast) {
  var sF = stripStaffNotes(rawFirst).replace(/,/g, " ").replace(/\s+/g, " ").toUpperCase().trim();
  var sM = stripStaffNotes(rawMiddle).replace(/\s+/g, " ").toUpperCase().trim();
  var sL = stripStaffNotes(rawLast).replace(/\s+/g, " ").toUpperCase().trim();
  if (noMiddle(sM)) sM = "";
  if (sM && sM === sL) sM = "";
  if (sL && sF.length > sL.length && sF.endsWith(" " + sL)) sF = sF.slice(0, sF.length - sL.length).trim();
  if (sM) {
    var wo = dropTailPhrase(sF, sM);
    if (wo !== sF && wo.split(/\s+/).filter(Boolean).length >= 2) sF = wo; // "Anna Marie" + "Marie" hindi tinatanggal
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
  return {
    firstName: sF, middleName: sM, lastName: sL, mi: mi,
    posterFirst: [sF, mi].filter(Boolean).join(" "),
    fullName: full
  };
}

function cleanFieldsFromFull(fullStr) {
  var sp = splitFullSimple(fullStr);
  return cleanNameFields(sp.first, sp.middle, sp.last);
}

function nameParts(st) { return { first: text(st.firstName), middle: NOT_APPLICABLE.test(text(st.middleName)) ? "" : text(st.middleName), last: text(st.lastName) }; }

function properCase(value) {
  var raw = text(value);
  if (!raw) return "";
  var letters = raw.match(/\p{L}/gu) || [];
  var allU = letters.length > 0 && letters.every(function (c) { return c === c.toUpperCase(); });
  var allL = letters.length > 0 && letters.every(function (c) { return c === c.toLowerCase(); });
  if (!allU && !allL) return raw;
  return raw.toLowerCase().replace(/(^|[\s.'-])(\p{L})/gu, function (all, b, ch) { return b + ch.toUpperCase(); });
}

// CC `certificateName` — proper case with ONE M.I. (`Paul Christian I. Guce`, `Maxene Flor O. Abobo`).
function certificateNameOf(st) {
  var c = cleanNameFields(st.firstName || st.fullName, st.middleName, st.lastName);
  return properCase(c.fullName || st.fullName || "");
}

// CC `membershipFirstName` — first name na walang M.I. (para sa column `FIRST NAME` ng ID list).
function membershipFirstNameOf(st) {
  var first = text(st.firstName).replace(/\s+/g, " ").trim();
  var p = nameParts(st), middle = p.middle, last = p.last;
  var w1 = dropTailPhrase(first, middle);
  if (middle && w1 !== first && w1.split(/\s+/).filter(Boolean).length >= 2) first = w1;
  first = dropTailPhrase(first, last);
  var prev;
  do {
    prev = first;
    first = first.replace(/(^|\s)(\p{L})\.?\s+\2\.?(?=\s|$)/giu, "$1$2.").replace(/\s+/g, " ").trim();
  } while (first !== prev);
  var firstTail = /(?:^|\s)(\p{L})\.?$/u.exec(first), mi = initialOf(middle).replace(/\./g, "");
  if (firstTail && mi && firstTail[1].toUpperCase() === mi.toUpperCase()) first = first.replace(/\s+\p{L}\.?$/u, "").trim();
  return first.toUpperCase();
}

// CC `certificatesPlan` Membership columns: `FIRST` CAPS (walang M.I.), buong `MIDDLE` CAPS, `LAST` CAPS.
function membershipFieldsOf(st) {
  var p = nameParts(st);
  return { first: membershipFirstNameOf(st), middle: text(p.middle).toUpperCase(), last: text(p.last).toUpperCase() };
}

function normNameCmp(v) {
  return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function lettersKey(s) {
  return String(s || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z0-9]/g, "");
}
function initialAgrees(a, b) {
  var x = normNameCmp(a).replace(/\s/g, ""), y = normNameCmp(b).replace(/\s/g, "");
  return !x || !y || x.charAt(0) === y.charAt(0);
}
function firstWordClean(s) {
  var toks = text(s).split(/\s+/).filter(function (w) { return w && !/^[A-ZÑ]\.?$/i.test(w); });
  return toks.length ? normNameCmp(toks[0]).replace(/\s/g, "") : "";
}

// Tumingin lang kung magkatugma ang pangalang nasa page vs estudyante (ginagamit sa `Sync Pages` at Phase 5 safety check):
function namesMatchCleanly(aStr, bStr) {
  if (!text(aStr) || !text(bStr)) return false;
  var sa = splitFullSimple(aStr), sb = splitFullSimple(bStr);
  if (!sa.last || !sb.last || lettersKey(sa.last) !== lettersKey(sb.last)) return false;
  if (firstWordClean(sa.first) !== firstWordClean(sb.first)) return false;
  if (sa.middle && sb.middle && !initialAgrees(sa.middle, sb.middle)) return false;
  return true;
}

function appendNoteOnce(cur, add) {
  var c = text(cur), a = text(add);
  if (!a) return c;
  return c.toUpperCase().indexOf(a.toUpperCase()) >= 0 ? c : (c ? c + " | " + a : a);
}

// `NAME DIFFERENCE` — registration name ang ginagamit sa poster/page/cert; ang file name lang ang hinihingi para sa record.
function nameDiscrepancyList(reg, upFile) {
  var out = [], rF = text(reg.firstName), rM = text(reg.middleName), rL = text(reg.lastName);
  var rFull = text(reg.fullName) || [rF, rM, rL].filter(Boolean).join(" ");
  var uF = text(upFile.firstName), uM = text(upFile.middleName), uL = text(upFile.lastName), uFull = text(upFile.fullName) || [uF, uM, uL].filter(Boolean).join(" ");
  if (uF || uL) {
    if (rF && uF && normNameCmp(rF) !== normNameCmp(uF)) out.push('first name: registration "' + rF + '", file "' + uF + '"');
    if (rL && uL && normNameCmp(rL) !== normNameCmp(uL)) out.push('last name: registration "' + rL + '", file "' + uL + '"');
    if (rM && !noMiddle(rM) && uM && !initialAgrees(initialOf(rM), uM)) out.push('middle: registration "' + rM + '", file "' + uM + '"');
  } else if (uFull) {
    var sp = splitFullSimple(uFull);
    if (rL && sp.last && normNameCmp(rL) !== normNameCmp(sp.last)) out.push('last name: registration "' + rL + '", file "' + uFull + '"');
    var rfw = firstWordClean(rF || rFull), ffw = firstWordClean(sp.first);
    if (rfw && ffw && rfw !== ffw && rfw.indexOf(ffw) !== 0 && ffw.indexOf(rfw) !== 0) out.push('name: registration "' + rFull + '", file "' + uFull + '"');
  }
  return out;
}

// ---------- Eligibility (base sa `ACTI PHASE 1` GS script na `pfEligibility_`) ----------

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

// ---------- PROGRAM & BATCH rules (`sameBatch` — hindi pinaghahalo ang `BATCH` sa `BATCH 09`) ----------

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

function normBatch(b) { return up(b); }
function batchNumber(v) {
  var raw = normBatch(v).replace(/\s*\([^)]*\)\s*$/, "").trim(), m = /(\d+)\s*$/.exec(raw);
  return m ? String(Number(m[1])) : "";
}
function sameBatch(a, b) {
  var x = normBatch(a), y = normBatch(b);
  if (!x || !y) return !x && !y;
  if (x === y) return true;
  var nx = batchNumber(x), ny = batchNumber(y);
  if (!nx || !ny || nx !== ny) return false;
  var tx = x.replace(/\d+\s*$/, "").trim(), ty = y.replace(/\d+\s*$/, "").trim();
  return !tx || !ty || tx === ty || tx.endsWith(ty) || ty.endsWith(tx);
}
function batchRelation(a, b) {
  var x = normBatch(a), y = normBatch(b);
  if (!x || !y) return "";
  if (x === y) return "exact";
  if (!/\d/.test(x) && y.indexOf(x + " ") === 0 && /^\d+$/.test(y.slice(x.length + 1))) return "numbered";
  return "";
}
function dateRowFor(program, batch, rows) {
  var want = programCodeOf(program) || up(program);
  var pool = (rows || []).filter(function (r) { return (programCodeOf(r.program) || up(r.program)) === want; });
  if (!pool.length) return null;
  var i;
  for (i = 0; i < pool.length; i++) if (batchRelation(batch, pool[i].batch) === "exact") return pool[i];
  for (i = 0; i < pool.length; i++) if (batchRelation(batch, pool[i].batch) === "numbered") return pool[i];
  var nb = batchNumber(batch);
  if (nb) for (i = 0; i < pool.length; i++) if (batchNumber(pool[i].batch) === nb && sameBatch(batch, pool[i].batch)) return pool[i];
  var plain = null;
  for (i = 0; i < pool.length; i++) { var b = normBatch(pool[i].batch); if (!b || b === "ALL" || !batchNumber(b)) { plain = pool[i]; break; } }
  if (!plain) return null;
  if (!nb) return plain;
  var newest = 0;
  pool.forEach(function (r) { var n = Number(batchNumber(r.batch)); if (n > newest) newest = n; });
  return Number(nb) > newest ? plain : null;
}
function qrFolderName(program, batch) {
  var p = up(programCodeOf(program) || program), b = normBatch(batch);
  if (!p) return b || "BATCH";
  if (!b || b === p) return p;
  if (/^\d+$/.test(b)) return p + " BATCH " + b;
  if (/^BATCH\b/.test(b)) return p + " " + b;
  if (b.indexOf(p + " ") === 0) return b;
  return p + " " + b;
}

// ---------- SCHOOLS & COURSES (136 & 127 — deterministic exact matching lang) ----------

function courseKey(raw) {
  var s = up(raw)
    .replace(/\bBACHELOR\s+OF\s+SCIENCE\s+IN\b/gi, "BS IN").replace(/\bBACHELOR\s+OF\s+SCIENCE\b/gi, "BS IN")
    .replace(/\bBACHELOR\s+OF\s+ARTS\s+IN\b/gi, "BA IN").replace(/\bBACHELOR\s+OF\s+ARTS\b/gi, "BA IN")
    .replace(/\bBSBA\s+MAJOR\s+IN\b/gi, "BSBA - ").replace(/\bMAJOR\s+IN\b/gi, "");
  s = s.replace(/[^A-Z0-9]/g, "");
  if (s.indexOf("BSIN") === 0) s = "BS" + s.slice(4);
  else if (s.indexOf("BAIN") === 0) s = "BA" + s.slice(4);
  s = s.replace(/INFORMATIONSYSTEMS/g, "INFORMATIONSYSTEM"); // SYSTEM/SYSTEMS ng AIS ay iisang course
  return s;
}
function buildCourseLookup(list) {
  var m = {};
  (list || []).forEach(function (c) { var k = courseKey(c); if (!k) return; m[k] = (m[k] === undefined) ? text(c) : null; });
  return m;
}
function buildSchoolLookup(pairs) {
  var m = {};
  (pairs || []).forEach(function (p) { var k = lettersKey(p[0]); if (k && !m[k]) m[k] = { name: text(p[0]), address: text(p[1]) }; });
  return m;
}

function simScore(a, b) {
  var x = up(a).replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim(), y = up(b).replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (!x || !y) return 0;
  if (x === y) return 100;
  function bg(s) { var o = {}; for (var i = 0; i < s.length - 1; i++) { var g = s.substr(i, 2); o[g] = (o[g] || 0) + 1; } return o; }
  var bx = bg(x), by = bg(y), ix = 0, nx = 0, ny = 0;
  for (var k in bx) { nx += bx[k]; if (by[k]) ix += Math.min(bx[k], by[k]); }
  for (var k2 in by) ny += by[k2];
  var tx = x.split(" "), ty = y.split(" "), ti = 0, tm = {};
  tx.forEach(function (t) { tm[t] = true; });
  ty.forEach(function (t) { if (tm[t]) ti++; });
  var d = nx + ny > 0 ? (2 * ix) / (nx + ny) : 0, tS = tx.length + ty.length > 0 ? (2 * ti) / (tx.length + ty.length) : 0;
  return Math.min(100, Math.round((0.55 * d + 0.45 * tS) * 100));
}
function bestSuggestion(raw, list) {
  var bName = "", bSc = -1;
  for (var i = 0; i < list.length; i++) {
    var nm = text(list[i]); if (!nm) continue;
    var sc = simScore(raw, nm);
    if (sc > bSc) { bSc = sc; bName = nm; }
  }
  return { name: bName, score: Math.max(0, bSc) };
}
