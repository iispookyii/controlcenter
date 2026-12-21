// ======================================================================
// 05. PHASE 1 — FOR POSTER (base sa GS script mo na `ACTI PHASE 1 CODE...` (`PF`)):
//     - `FOR POSTER` = 17 columns A–Q, merge-safe, laging `RESULT` at manual flags preserved.
//     - `FOR POSTER (THIS WEEK)` = 16 columns A–P lang sa loob ng V2 workbook —
//       HINDI kailanman sinusulatan ang 41-col tab ng `1lMW`!
//     - Registration details mula sa ACTI REGISTRATION (`1Yzru0` `SOURCE` — read-only).
//     - Batch labels (`GROUPS`) mula sa `PROGRAM` mirror (`INTAKE_MASTER_ID` = `18Rk` — read-only).
//     - Signature (`SOURCE` col Y) ay pinupunta sa `STUDENTS` col `SIGNATURE` (para sa ID) —
//       **HINDI KAILANMAN isinisama sa `FOR POSTER` `REMARKS`!**
// ======================================================================

function looksLikeUrl(v) { return /^https?:\/\//i.test(text(v)) || /drive\.google|docs\.google/i.test(text(v)); }

function parseSrcRow(row, emCol) {
  var cn = cleanNameFields(row[4], row[5], row[6]); // E First, F Middle, G Last
  var pr = cleanOneLine(row[2]); // C Certification Programs
  return {
    email: normEmail(row[emCol === undefined ? 1 : emCol]),
    progRaw: pr, progCode: programCodeOf(pr),
    firstName: cn.firstName, middleName: cn.middleName, lastName: cn.lastName,
    fullName: cn.fullName, posterFirst: cn.posterFirst,
    eligRaw: text(row[7]),                    // H Title / Eligibility
    courseRaw: cleanOneLine(row[8]),           // I Course
    schoolRaw: cleanOneLine(row[9]),           // J College/University (SCHOOL — hindi col D Diploma!)
    schoolAddrRaw: cleanOneLine(row[10]),      // K School Address (hindi shipping address col N!)
    photoUrl: cleanOneLine(row[14]),           // O 2X2 ID Picture
    consent: up(row[15]),                     // P Consent
    signatureUrl: looksLikeUrl(row[24]) ? text(row[24]) : "" // Y (index 24 — signature upload link)
  };
}

// V2 `SOURCE` mirror kung may laman na; kung wala pa (0 rows), basahin direkta mula sa ACTI REGISTRATION (`INTAKE_SOURCE_ID`) — READ-ONLY!
function getWorkingSourceRecords(m) {
  var s = m || settingsMap();
  var loc = readV2Table("SOURCE", 30, []);
  var locRecs = [];
  loc.rows.forEach(function (r) { if (isEmail(r[1])) locRecs.push(parseSrcRow(r, 1)); });
  if (locRecs.length) return { records: locRecs, fromMirror: true, mirrorRows: loc.rows.length };

  var srcId = sVal(s, "INTAKE_SOURCE_ID", CFG.INTAKE_SOURCE_DEFAULT), tabN = sVal(s, "INTAKE_TAB", "SOURCE") || "SOURCE";
  var ext = readExtValues(srcId, tabN, 30, [14, 24]); // STRICTLY READ-ONLY sa `1Yzru0`!
  var emCol = 1;
  ext.headers.forEach(function (h, idx) { var hk = hkey(h); if (hk === "EMAILADDRESS" || hk === "EMAIL") emCol = idx; });
  var recs = [];
  ext.rows.forEach(function (r) { if (isEmail(r[emCol])) recs.push(parseSrcRow(r, emCol)); });
  return { records: recs, fromMirror: false, mirrorRows: 0 };
}

function getProgramMirrorRows(m) {
  var s = m || settingsMap();
  var loc = readV2Table("PROGRAM", 7, [4]);
  var out = [];
  loc.rows.forEach(function (r) {
    if (!text(r[0]) && !text(r[1]) && !text(r[2]) && !text(r[3])) return;
    out.push({ first: cleanOneLine(r[0]), last: cleanOneLine(r[1]), email: normEmail(r[2]), group: cleanOneLine(r[3]), certNumber: text(r[4]), manual2x2: cleanOneLine(r[5]), manualSig: cleanOneLine(r[6]) });
  });
  if (out.length) return { rows: out, fromMirror: true };
  var mId = sVal(s, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT);
  var ext = readExtValues(mId, "PROGRAM", 7, [5, 6]); // read-only sa `18Rk` (o `1jEI`)
  var eo = [];
  ext.rows.forEach(function (r) {
    if (!text(r[0]) && !text(r[1]) && !text(r[2]) && !text(r[3])) return;
    eo.push({ first: cleanOneLine(r[0]), last: cleanOneLine(r[1]), email: normEmail(r[2]), group: cleanOneLine(r[3]), certNumber: text(r[4]), manual2x2: cleanOneLine(r[5]), manualSig: cleanOneLine(r[6]) });
  });
  return { rows: eo, fromMirror: false };
}

// `SCHEDULE` entries: external `SCHEDULE` (read-only) pinaghahalo sa V2's own `SCHEDULE` tab (piniprioritize ang V2!).
// Laging `EXTENDED DATE` (col G / index 6) muna kung may laman, kundi `EXAM DATE` (col F / index 5)!
function getScheduleEntries(m) {
  var s = m || settingsMap(), list = [];
  function addRows(rows, origin) {
    (rows || []).forEach(function (r) {
      var code = programCodeOf(r[0]) || programCodeOf(r[1]), b = cleanOneLine(r[2]);
      var eff = toDate(r[6]) || toDate(r[5]);
      if (!code || !eff) return;
      list.push({ key: code + "|" + normBatch(b), code: code, batch: b || code, eff: eff, origin: origin });
    });
  }
  var mId = sVal(s, "INTAKE_MASTER_ID", CFG.MASTER_SOURCE_DEFAULT), sId = sVal(s, "SCHEDULE_SOURCE_ID", "") || mId;
  try { var ex = readExtValues(sId, "SCHEDULE", 9); addRows(ex.rows, "External SCHEDULE (read-only)"); } catch (e) {}
  var lv = readV2Table("SCHEDULE", 9, []);
  addRows(lv.rows, "V2 SCHEDULE tab (manual mo)");

  // Dedupe sa `code|batch` — ang mga V2 rows (last in list) ay nananalo!
  var byK = {}, order = [];
  list.forEach(function (e) { if (!(e.key in byK)) order.push(e.key); byK[e.key] = e; });
  return { entries: order.map(function (k) { return byK[k]; }), v2Count: lv.rows.filter(function (r) { return text(r[0]) || text(r[5]) || text(r[6]); }).length };
}

function findExamFor(code, batchLabel, schedList) {
  var exact = [], rel = [];
  (schedList || []).forEach(function (e) {
    if (!e.code || e.code !== code || !e.eff) return;
    if (normBatch(e.batch) === normBatch(batchLabel)) exact.push(e);
    else if (sameBatch(e.batch, batchLabel)) rel.push(e);
  });
  var arr = exact.length ? exact : rel;
  if (!arr.length) return null;
  arr.sort(function (a, b) { return a.eff.getTime() - b.eff.getTime(); });
  return arr[0];
}

function buildSourceIndexes(recs) {
  var byE = {}, byN = {};
  recs.forEach(function (r) {
    if (isEmail(r.email) && !isSharedEmail(r.email)) { if (!byE[r.email]) byE[r.email] = []; byE[r.email].push(r); }
    if (r.lastName && r.firstName) {
      var nk = lettersKey(r.lastName) + "|" + lettersKey(r.firstName);
      if (!byN[nk]) byN[nk] = [];
      byN[nk].push(r);
    }
  });
  return { byE: byE, byN: byN };
}

function findSrcMatch(ix, email, pFirst, pLast) {
  var em = normEmail(email);
  if (em && isEmail(em) && !isSharedEmail(em) && ix.byE[em] && ix.byE[em].length) {
    var a = ix.byE[em]; return { rec: a[a.length - 1], via: "email" };
  }
  var cf = cleanNameFields(pFirst, "", pLast), nk = cf.lastName && cf.firstName ? (lettersKey(cf.lastName) + "|" + lettersKey(cf.firstName)) : "";
  if (nk && ix.byN[nk] && ix.byN[nk].length === 1) return { rec: ix.byN[nk][0], via: "name" };
  // Last + first word fallback (unique lang tanggapin):
  var fw = firstWordClean(cf.firstName || pFirst), lk = lettersKey(cf.lastName || pLast);
  if (fw && lk) {
    var cands = [];
    Object.keys(ix.byN).forEach(function (k) {
      var parts = k.split("|");
      if (parts[0] === lk && parts[1] && parts[1].indexOf(fw) === 0) (ix.byN[k] || []).forEach(function (r) { if (cands.indexOf(r) < 0) cands.push(r); });
    });
    if (cands.length === 1) return { rec: cands[0], via: "name-first" };
  }
  return { rec: null, via: "none" };
}

function cleanPosterRemarks(parts, manualStr) {
  var seen = {}, out = [];
  function add(v) {
    v = cleanOneLine(v);
    if (!v || /SIGNATURE/i.test(v)) return; // TALAGANG HINDI ISINISAMA ANG SIGNATURE SA POSTER REMARKS!
    var k = up(v);
    if (!seen[k]) { seen[k] = true; out.push(v); }
  }
  (parts || []).forEach(add);
  String(manualStr || "").split(/\s*·\s*/).forEach(function (part) {
    var p = text(part);
    if (!p || /^(MISSING:|CANNOT FIND SOURCE DETAILS)/i.test(p)) return;
    add(p); // manual flags gaya ng `DONT POST` ay pinananatili!
  });
  return out.join(" · ");
}

// Builds clean poster candidates mula sa PROGRAM `GROUPS` (o mula SOURCE kung `fromSource`):
function buildPosterCandidates(scope) {
  var m = settingsMap(), sc = scope || {};
  var wantGroup = cleanOneLine(sc.group || sVal(m, "ACTIVE_BATCH", "CSA BATCH 18"));
  var allG = up(wantGroup) === "ALL";
  var fromSrc = sc.fromSource === true;
  var wantProgCode = programCodeOf(sc.program || sVal(m, "ACTIVE_PROGRAM", "CSA")) || "CSA";

  var sInfo = getWorkingSourceRecords(m), srcIx = buildSourceIndexes(sInfo.records), ref = getRefData();
  var prInfo = getProgramMirrorRows(m), progRows = prInfo.rows, schInfo = getScheduleEntries(m), sched = schInfo.entries;

  var stMap = {};
  readV2Table("STUDENTS", 33, ST_TEXT_COLS).rows.forEach(function (r) {
    if (!text(r[4]) && !text(r[0])) return;
    var st = sFromRow(r, 0);
    stMap[(programCodeOf(st.program) || up(st.program)) + "|" + normBatch(st.batch) + "|" + lettersKey(st.fullName)] = st;
  });
  var oldP = readV2Table("FOR POSTER", 17, []).rows.filter(function (r) { return text(r[4]) || text(r[0]); });

  var pByEmail = {}, pByName = {};
  progRows.forEach(function (pr) {
    if (pr.email && !isSharedEmail(pr.email) && !pByEmail[pr.email]) pByEmail[pr.email] = pr;
    var cf = cleanNameFields(pr.first, "", pr.last), nk = cf.lastName && cf.firstName ? lettersKey(cf.lastName) + "|" + lettersKey(cf.firstName) : "";
    if (nk && pr.group && !pByName[nk]) pByName[nk] = pr;
  });

  var cands = [], seen = {};
  function pushCand(opts) {
    var src = opts.src || null, pr = opts.pr || null;
    var group = text(opts.group !== undefined ? opts.group : (pr ? pr.group : ""));
    var code = up(opts.code || programCodeOf(group) || (src ? src.progCode : "") || (pr ? programCodeOf(pr.group) : ""));
    var cn = src ? cleanNameFields(src.firstName, src.middleName, src.lastName) : cleanNameFields(opts.fFirst || "", opts.fMiddle || "", opts.fLast || "");
    var full = cn.fullName;
    var keyFull = lettersKey(full), ck = code + "|" + normBatch(group) + "|" + (keyFull || pr && normEmail(pr.email) || "");
    if (seen[ck]) return;
    seen[ck] = true;

    var refR = src ? applyRefToRaw(src.schoolRaw, src.courseRaw, src.schoolAddrRaw, ref) : applyRefToRaw("", "", "", ref);
    var photo = pr && text(pr.manual2x2) ? cleanOneLine(pr.manual2x2) : (src ? src.photoUrl : "");
    var sig = pr && text(pr.manualSig) ? cleanOneLine(pr.manualSig) : (src ? src.signatureUrl : "");
    var consent = src ? src.consent : "";
    var sK = code + "|" + normBatch(group) + "|" + keyFull, exSt = stMap[sK] || null;
    var schedM = findExamFor(code, group, sched);
    var examStr = schedM && schedM.eff ? formatDate(schedM.eff) : (exSt && exSt.examDate ? (formatDate(exSt.examDate) || text(exSt.examDate)) : "");
    var weekStr = examStr ? weekLabel(examStr) : "";

    // Hanapin dating FOR POSTER row para sa manual RESULT (`col Q`) at manual `REMARKS`:
    var exP = null;
    for (var i = 0; i < oldP.length; i++) {
      var op = oldP[i];
      if (up(op[12]) === up(code) && lettersKey(op[4]) === keyFull && (normBatch(op[13]) === normBatch(group) || !group)) { exP = op; break; }
    }
    var resText = exSt && text(exSt.result) ? up(exSt.result) : (exP ? up(exP[16]) : "");
    var miss = [];
    if (!photo) miss.push("2X2");
    if (!text(consent)) miss.push("CONSENT");
    var remParts = [];
    if (!src && !fromSrc) remParts.push("CANNOT FIND SOURCE DETAILS");
    if (miss.length) remParts.push("MISSING: " + miss.join(", "));
    if (NO_POST_RE.test(consent)) remParts.push("DONT POST");
    else if (consent && !YES_RE.test(consent)) remParts.push(NO_FB_RE.test(consent) ? "NO CONSENT" : "CONSENT: " + consent);

    var emailOut = (src && src.email) ? src.email : (pr && !isSharedEmail(pr.email) ? normEmail(pr.email) : (pr ? pr.email : ""));
    cands.push({
      email: emailOut, srcEmail: src ? src.email : "",
      firstName: cn.firstName, middleName: cn.middleName, lastName: cn.lastName, posterFirst: cn.posterFirst || cn.firstName,
      fullName: full, eligibility: src ? normalizeEligibility(src.eligRaw) : "",
      course: refR.course, school: refR.school, address: refR.address,
      schoolOfficial: refR.schoolOfficial, courseOfficial: refR.courseOfficial,
      photo: photo, signature: sig, consent: consent,
      remarks: cleanPosterRemarks(remParts, exP ? exP[11] : ""),
      program: code, batch: group, examDate: examStr, week: weekStr, result: resText,
      certNumber: pr && text(pr.certNumber) ? pr.certNumber : (exSt ? exSt.certNo : ""),
      titleName: [full, code].filter(Boolean).join(", "),
      matchedSource: !!src, noConsent: !YES_RE.test(consent), dontPost: NO_POST_RE.test(consent) || NO_POST_RE.test(exP ? exP[11] : ""),
      schedMatched: !!(schedM && schedM.eff)
    });
  }

  if (fromSrc) {
    sInfo.records.forEach(function (sr) {
      if (sr.progCode !== wantProgCode) return;
      var pr = (sr.email && !isSharedEmail(sr.email) ? pByEmail[sr.email] : null) || pByName[lettersKey(sr.lastName) + "|" + lettersKey(sr.firstName)] || null;
      if (pr && pr.email !== sr.email && lettersKey(cleanNameFields(pr.first, "", pr.last).lastName) !== lettersKey(sr.lastName)) pr = null;
      pushCand({ src: sr, pr: pr, group: pr ? pr.group : "", code: wantProgCode });
    });
  } else {
    progRows.forEach(function (pr) {
      if (!pr.group) return;
      if (!allG && normBatch(pr.group) !== normBatch(wantGroup)) return;
      var m = findSrcMatch(srcIx, pr.email, pr.first, pr.last);
      pushCand({ src: m.rec, pr: pr, group: pr.group, code: programCodeOf(pr.group), fFirst: pr.first, fLast: pr.last });
    });
  }
  return {
    candidates: cands, scopeLabel: fromSrc ? ("SOURCE program code `" + wantProgCode + "`") : (allG ? "ALL `GROUPS` sa PROGRAM mirror" : ("GROUPS = `" + wantGroup + "`")),
    fromSourceMode: fromSrc, sourceFromMirror: sInfo.fromMirror, programFromMirror: prInfo.fromMirror, schedV2Count: schInfo.v2Count, schedTotalCount: sched.length
  };
}

function posterRow17(p) {
  return [
    p.email || p.srcEmail || "", p.posterFirst || p.firstName || "", p.middleName || "", p.lastName || "",
    p.fullName || "", p.eligibility || "", p.course || "", p.school || "", p.address || "",
    p.photo || "", p.consent || "", cleanPosterRemarks([], p.remarks), p.program || "", p.batch || "",
    p.examDate || "", p.week || "", p.result || ""
  ]; // EXACT 17 cols A–Q (`RESULT` sa index 16)
}

function summarizePosterCands(cands) {
  var noS = 0, noP = 0, nonS = 0, nonC = 0, withEx = 0, exC = 0;
  cands.forEach(function (c) {
    if (!c.matchedSource) noS++;
    if (!c.photo) noP++;
    if (!c.schoolOfficial) nonS++;
    if (!c.courseOfficial) nonC++;
    if (c.schedMatched) withEx++;
  });
  exC = Math.round(cands.length * 0);
  return { total: cands.length, noSource: noS, missing2x2: noP, schoolNotIn136: nonS, courseNotExactIn127: nonC, withScheduleExamDate: withEx };
}

function actionPreviewPoster(p) {
  var res = buildPosterCandidates({ group: p.group || "ALL", program: p.program, fromSource: p.fromSource === true });
  var sum = summarizePosterCands(res.candidates), r17 = res.candidates.map(posterRow17);
  return {
    ok: true, mode: "preview", title: "Preview FOR POSTER (dry run — zero writes)",
    summary: sum,
    message: "Preview lang ito — walang isinulat sa `FOR POSTER`! Scope: **" + res.scopeLabel + "**. `SOURCE` ay mula sa " + (res.sourceFromMirror ? "V2 `SOURCE` mirror (ACTI REGISTRATION)" : "LIVE read-only mula sa ACTI REGISTRATION (`1Yzru0` — mas ok kung i-click mo muna Sync SOURCE para maka-mirror sa V2)") + ". Ang `EXAM DATE` ay mula sa `SCHEDULE` (`EXTENDED DATE` kung meron, kundi `EXAM DATE`) — V2 `SCHEDULE` manual rows count = " + res.schedV2Count + ". Ang `SIGNATURE` ay HINDI isinasama sa poster `REMARKS` (nakatabi sa `STUDENTS` col `SIGNATURE` para sa ID)! Warning lang ang non-136 school (`" + sum.schoolNotIn136 + "`) — hindi bino-block.",
    columns: specForTab("FOR POSTER").headers, rows: r17.slice(0, 80),
    links: [{ label: "Open V2 SCHEDULE tab", url: v2TabUrl("SCHEDULE") }]
  };
}

// Merge-safe writer sa V2 `FOR POSTER` (17 cols A–Q): pinapanatili ang ibang batch rows na wala sa scope, `RESULT` (Q) at manual `REMARKS`.
function actionBuildPoster(p) {
  var res = buildPosterCandidates({ group: p.group || "ALL", program: p.program, fromSource: p.fromSource === true });
  var newR = res.candidates.map(posterRow17);
  var oldG = readV2Table("FOR POSTER", 17, []), old = [];
  oldG.rows.forEach(function (r) {
    var row = r.slice(0, 17); while (row.length < 17) row.push("");
    if (row.some(function (x) { return text(x) !== ""; })) old.push(row);
  });
  function rk(r) { return up(r[12]) + "|" + normBatch(r[13]) + "|" + lettersKey(r[4]); }

  var usedNew = {}, newAttachedOld = [];
  newR.forEach(function (nr, idx) {
    nr[11] = cleanPosterRemarks([], nr[11]);
    var foundIdx = -1;
    for (var j = 0; j < old.length; j++) { if (rk(old[j]) === rk(nr)) { foundIdx = j; break; } }
    newAttachedOld.push(foundIdx);
    if (foundIdx >= 0) {
      var ex = old[foundIdx];
      if (text(ex[16])) nr[16] = text(ex[16]); // keep existing `RESULT`!
      nr[11] = cleanPosterRemarks(nr[11].split(/\s*·\s*/).filter(Boolean), ex[11]); // keep manual flags & laging walang SIGNATURE!
      if (!text(nr[9]) && text(ex[9])) nr[9] = text(ex[9]);
    }
  });
  var merged = [], usedIdx = {};
  for (var oi = 0; oi < old.length; oi++) {
    var att = -1;
    for (var ni = 0; ni < newAttachedOld.length; ni++) if (newAttachedOld[ni] === oi && !usedIdx[ni]) { att = ni; break; }
    if (att >= 0) { merged.push(newR[att]); usedIdx[att] = true; } else merged.push(old[oi]);
  }
  for (var ni2 = 0; ni2 < newR.length; ni2++) if (!usedIdx[ni2]) merged.push(newR[ni2]);
  merged.forEach(function (row) { row[11] = cleanPosterRemarks([], row[11]); });

  var u = writeV2Full("FOR POSTER", specForTab("FOR POSTER").headers.slice(), merged, { clearWidth: 17 });
  logRow(p && p.by || "poster", "BUILD FOR POSTER", "Scope: " + res.scopeLabel + " — " + newR.length + " scope rows updated/appended; " + merged.length + " total sa V2 `FOR POSTER` (17 cols A–Q). Walang SIGNATURE sa remarks.");
  flushLogs();
  return {
    ok: true, mode: "done", title: "Build / Update FOR POSTER — DONE (17 cols A–Q, sa V2 lang!)",
    summary: { scopeUpdated: newR.length, totalOnForPoster: merged.length, oldRowsPreservedWhenOutOfScope: Math.max(0, merged.length - newR.length) },
    message: "Naka-save ang `FOR POSTER` sa **V2 workbook mo lang** (17 columns A–Q — laging clean names `FIRST M. LAST` sa `FULL NAME`, clean `REMARKS` na WALANG `SIGNATURE`, at pinanatili ang ibang batch rows at manual `RESULT`). `SOURCE` at `PROGRAM` external sources ay HINDI sinulatan!",
    links: [{ label: "Open V2 `FOR POSTER` (17 cols A–Q)", url: u }]
  };
}

// Action 8: `buildThisWeek` — 16 columns A–P sa V2 `FOR POSTER (THIS WEEK)` LANG, mula sa totoong `SCHEDULE` rows!
function actionBuildThisWeek(p) {
  var m = settingsMap();
  var days = Number(p.days) > 0 ? Number(p.days) : sNum(m, "POSTER_WINDOW_DAYS", 10);
  var fromD = toDate(p.fromDate || "") || todayManila();
  var toD = new Date(fromD.getTime() + Math.round(days) * 86400000);
  var bc = buildPosterCandidates({ group: "ALL" }); // buong poster pool mula sa `PROGRAM` `GROUPS` + `SOURCE`
  var cands = bc.candidates, sched = getScheduleEntries(m).entries;

  // Isama rin ang manual rows sa V2 `FOR POSTER` na hindi kasama sa `PROGRAM` pool (ngunit walang doble!):
  var seenK = {};
  cands.forEach(function (c) { seenK[c.program + "|" + normBatch(c.batch) + "|" + lettersKey(c.fullName)] = true; });
  var extraRows16 = [];
  readV2Table("FOR POSTER", 17, []).rows.forEach(function (r) {
    if (!text(r[4]) && !text(r[0])) return;
    var pr = up(programCodeOf(r[12]) || r[12]), k = pr + "|" + normBatch(r[13]) + "|" + lettersKey(r[4]);
    if (seenK[k]) return;
    seenK[k] = true;
    extraRows16.push({ code: programCodeOf(pr) || pr, batch: text(r[13]), row16: r.slice(0, 16) });
  });

  var out16 = [], byGroup = {}, near = [], noDate = 0, totalPool = cands.length + extraRows16.length;
  function consider(code, batch, eff, row16) {
    if (!eff) { noDate++; return; }
    if (eff.getTime() >= fromD.getTime() && eff.getTime() <= toD.getTime()) {
      var r = row16.slice(0, 16);
      while (r.length < 16) r.push("");
      r[11] = cleanPosterRemarks([], r[11]); // REMARKS walang SIGNATURE
      r[14] = formatDate(eff); r[15] = weekLabel(eff); // `EXAM DATE` O at `WEEK` P — WALANG `RESULT` col!
      out16.push(r);
      var gk = (code || "?") + " (" + (batch || "no batch") + ")";
      byGroup[gk] = (byGroup[gk] || 0) + 1;
    }
    if (eff.getTime() >= fromD.getTime()) near.push({ label: code + " (" + batch + ")", d: eff });
  }

  cands.forEach(function (c) {
    var sm = findExamFor(c.program, c.batch, sched); // LAGING mula sa totoong `SCHEDULE` rows (`EXTENDED DATE` || `EXAM DATE`):
    consider(c.program, c.batch, sm ? sm.eff : null, posterRow17(c).slice(0, 16));
  });
  extraRows16.forEach(function (ex) {
    var sm = findExamFor(ex.code, ex.batch, sched);
    consider(ex.code, ex.batch, sm ? sm.eff : null, ex.row16.slice(0, 16));
  });
  out16.sort(function (a, b) { return (a[14] || "").localeCompare(b[14] || "") || (a[4] || "").localeCompare(b[4] || ""); });

  var wH = specForTab("FOR POSTER (THIS WEEK)").headers.slice(); // 16 headers exact (A–P)
  var url = writeV2Full("FOR POSTER (THIS WEEK)", wH, out16, { clearWidth: 16, minClearRows: Math.max(20, out16.length + 2) });

  near.sort(function (a, b) { return a.d.getTime() - b.d.getTime(); });
  var uNear = [], sN = {};
  near.forEach(function (n) { var k = n.label + "|" + n.d.getTime(); if (!sN[k] && uNear.length < 10) { sN[k] = true; uNear.push([n.label, formatDate(n.d), Math.round((n.d.getTime() - fromD.getTime()) / 86400000) + " days from window start"]); } });

  logRow(p && p.by || "poster", "BUILD THIS WEEK", "V2 `FOR POSTER (THIS WEEK)` (16 cols A–P): " + out16.length + " rows sa window " + formatDate(fromD) + " – " + formatDate(toD) + " (" + days + " araw). Na-clean ang lumang A2:P rows.");
  flushLogs();

  var msg = "Window: **" + formatDate(fromD) + "** to **" + formatDate(toD) + "** (`EXTENDED DATE` muna sa SCHEDULE, kundi `EXAM DATE`).";
  if (!out16.length) {
    msg += "\n\n**0 ang kasama sa window ngayon — at nalinis na ang mga lumang data rows sa V2 `FOR POSTER (THIS WEEK)` (headers A–P lang ang natira!).** " +
      "Tinignan ko ang SCHEDULE: " + bc.schedV2Count + " manual rows sa V2 `SCHEDULE` tab at **0 data rows sa external SCHEDULE tabs ng `18Rk`/`1jEI` ngayon** (kung 0 din ang external)! Para magamit ito, mag-type ng totoong exam dates sa **V2 `SCHEDULE` tab** (`PROGRAM CODE` hal. `CSA`, `BATCH` hal. `CSA BATCH 18`, `EXAM DATE` o `EXTENDED DATE`) at `BATCH` sa poster ay `GROUPS` mula sa `PROGRAM` (`CSA BATCH 18`). Walang fake Sunday dates na ginagawa ng V2.";
  }
  return {
    ok: true, mode: "done", title: "Build FOR POSTER (THIS WEEK) — sa V2 (16 cols A–P)!",
    summary: { written: out16.length, windowDays: days, totalPool: totalPool, withoutScheduleDate: noDate, v2ManualSchedRows: bc.schedV2Count },
    message: msg,
    groupCounts: byGroup,
    extraColumns: out16.length ? [] : (uNear.length ? ["Upcoming SCHEDULE batch", "Exam date", "Gap"] : []),
    extraRows: uNear,
    columns: wH, rows: out16.slice(0, 80),
    links: [{ label: "Open V2 `FOR POSTER (THIS WEEK)` (16 cols A–P)", url: url }, { label: "Open V2 SCHEDULE tab (fill exam dates here)", url: v2TabUrl("SCHEDULE") }]
  };
}
