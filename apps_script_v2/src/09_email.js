// ======================================================================
// 09. PHASE 4 — RESULT EMAILS (`Preview Result Emails` & `Send Result Emails`)
//     Base sa CC `api/_email.js` (eksaktong placeholders, `FB Group` block dropped
//     kapag blangko). Gumagamit ng `MailApp` (`script.send_mail` scope lamang —
//     pareho sa `MailApp.getRemainingDailyQuota()`, walang kailangang Gmail inbox read!).
// ======================================================================

var EP_KEYS = ["program", "programName", "examName", "designation", "institute", "formsLink", "membershipEmail", "applicationSubject", "fbGroupLink"];
var EP_HEADS = ["PROGRAM", "PROGRAM NAME", "EXAM NAME", "DESIGNATION", "INSTITUTE", "FORMS LINK", "MEMBERSHIP EMAIL", "APPLICATION SUBJECT", "FB GROUP LINK"];
var EI_KEYS = ["institute", "instituteName", "bankName", "accountName", "accountNumber"];
var EI_HEADS = ["INSTITUTE", "INSTITUTE NAME", "BANK NAME", "ACCOUNT NAME", "ACCOUNT NUMBER"];

function readEmailTables() {
  var sSh = v2Sheet("EMAIL TEMPLATE", true), tVals = sSh.getRange(1, 1, Math.max(1, sSh.getLastRow()), 3).getDisplayValues(), tpl = {};
  for (var i = 1; i < tVals.length; i++) {
    var rK = up(tVals[i][0]);
    if (rK === "PASSED" || rK === "FAILED") tpl[rK] = { subject: text(tVals[i][1]), body: String(tVals[i][2] || "").replace(/\r\n/g, "\n").trim() };
  }

  var pSh = v2Sheet("EMAIL PROGRAMS", true), pVals = pSh.getRange(1, 1, Math.max(1, pSh.getLastRow()), 9).getDisplayValues(), pHeads = pVals[0].map(hkey), progs = {};
  for (var r = 1; r < pVals.length; r++) {
    var o = {};
    for (var k = 0; k < EP_KEYS.length; k++) { var ci = pHeads.indexOf(hkey(EP_HEADS[k])); o[EP_KEYS[k]] = ci >= 0 ? text(pVals[r][ci]) : ""; }
    if (!o.program) continue;
    var code = programCodeOf(o.program) || up(o.program);
    if (!progs[code]) progs[code] = o;
  }

  var iSh = v2Sheet("EMAIL INSTITUTES", true);
  iSh.getRange(2, 5, Math.max(1, Math.min(1000, iSh.getMaxRows() - 1)), 1).setNumberFormat("@"); // bank acct numbers text sa V2 lang
  var iVals = iSh.getRange(1, 1, Math.max(1, iSh.getLastRow()), 5).getDisplayValues(), iHeads = iVals[0].map(hkey), insts = {};
  for (var r2 = 1; r2 < iVals.length; r2++) {
    var o2 = {};
    for (var k2 = 0; k2 < EI_KEYS.length; k2++) { var ci2 = iHeads.indexOf(hkey(EI_HEADS[k2])); o2[EI_KEYS[k2]] = ci2 >= 0 ? text(iVals[r2][ci2]) : text(iVals[r2][k2]); }
    if (o2.institute) insts[up(o2.institute)] = o2;
  }
  return { templates: tpl, programs: progs, institutes: insts };
}

function lineTokensOf(ln) {
  var m = String(ln || "").match(/\[([A-Za-z][A-Za-z ]*)\]/g);
  if (!m) return [];
  return m.map(function (x) { return x.slice(1, -1).toUpperCase().replace(/\s+/g, " ").trim(); });
}

// CC `email.render` equivalent (deterministic string replace — walang shared regex `lastIndex` bug):
function renderEmailCc(template, map) {
  var missing = [], mSeen = {}, opt = { "FB GROUP": true }, blockHead = { "BANK NAME": true };
  function blank(k) { return !text(map[k]); }
  function fill(s) {
    return String(s === null || s === undefined ? "" : s).replace(/\[([A-Za-z][A-Za-z ]*)\]/g, function (whole, inner) {
      var key = inner.toUpperCase().replace(/\s+/g, " ").trim();
      if (!Object.prototype.hasOwnProperty.call(map, key)) return whole;
      var v = map[key] === undefined || map[key] === null ? "" : String(map[key]);
      if (!v.trim() && !opt[key] && !mSeen[key]) { mSeen[key] = true; missing.push(inner); }
      return v;
    });
  }
  var lines = String(template.body || "").split("\n"), gone = [];
  for (var z = 0; z < lines.length; z++) gone.push(false);
  lines.forEach(function (line, at) {
    var toks = lineTokensOf(line), isBlock = false;
    for (var t = 0; t < toks.length; t++) if ((opt[toks[t]] || blockHead[toks[t]]) && blank(toks[t])) { isBlock = true; break; }
    if (!isBlock) return;
    var st = at, en = at, above = lines[at - 1];
    if (above && /[A-Za-z][A-Za-z ]*:\s*$/.test(above)) st = at - 1;
    while (en + 1 < lines.length && lines[en + 1].trim() !== "") en++;
    for (var g = st; g <= en; g++) gone[g] = true;
  });
  // Ang `BLOCK_HEADS` (e.g. `BANK NAME` block na binlock kapag walang bank account) — inaalis sa preview para hindi naka-torn page,
  // PERO naiiwan sa `missing` kaya `BLOCKED` pa rin ang pag-send! (Ganap katugma sa CC `api/_email.js`.)
  lines.forEach(function (line, at) {
    if (!gone[at]) return;
    lineTokensOf(line).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(map, key) && blank(key) && !opt[key] && !mSeen[key]) {
        mSeen[key] = true;
        missing.push(key.charAt(0) + key.slice(1).toLowerCase());
      }
    });
  });
  var kept = [];
  for (var i = 0; i < lines.length; i++) if (!gone[i]) kept.push(fill(lines[i]));
  return { subject: fill(template.subject), body: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim(), missing: missing };
}

function buildMailMap(st, tbl, resultVal) {
  var code = programCodeOf(st.program) || up(st.program), prog = tbl.programs[code] || {}, inst = tbl.institutes[up(prog.institute)] || {};
  var fName = text(st.firstName).replace(/\s+[A-ZÑ]\.?$/, "").trim() || firstWordClean(st.fullName);
  return {
    "NAME": text(st.fullName) || [st.firstName, st.lastName].filter(Boolean).join(" "), "FIRST NAME": fName,
    "GRADE": formatGrade(st.grade) || text(st.grade), "EXAM DATE": text(st.examDate), "RESULT": resultVal,
    "PROGRAM": code, "PROGRAM NAME": prog.programName || "", "EXAM NAME": prog.examName || "", "DESIGNATION": prog.designation || "",
    "FORMS LINK": prog.formsLink || "", "MEMBERSHIP EMAIL": prog.membershipEmail || "", "APPLICATION SUBJECT": prog.applicationSubject || "",
    "FB GROUP": prog.fbGroupLink || "", "INSTITUTE": prog.institute || inst.institute || "", "INSTITUTE NAME": inst.instituteName || "",
    "BANK NAME": inst.bankName || "", "ACCOUNT NAME": inst.accountName || "", "ACCOUNT NUMBER": inst.accountNumber || ""
  };
}

function readMailLogKeys() {
  var sh = v2Sheet("EMAIL LOG", true), vals = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 7).getDisplayValues();
  var sent = {}, unc = {};
  for (var i = 1; i < vals.length; i++) {
    var em = normEmail(vals[i][1]), pr = programCodeOf(vals[i][2]) || up(vals[i][2]), res = up(vals[i][3]), st = up(vals[i][5]);
    if (!em) continue;
    var k = em + "|" + pr + "|" + res;
    if (st === "SENT") sent[k] = true;
    if (/^(ERROR|SENDING)/.test(st)) unc[k] = true;
  }
  return { sent: sent, unc: unc };
}

function mailPlanRun(m, tbl, program, batch, chosenFailedRows) {
  var allSt = readStudents().list, logK = readMailLogKeys();
  var wantP = text(program) && up(program) !== "ALL" ? (programCodeOf(program) || up(program)) : "";
  var wantB = text(batch) && up(batch) !== "ALL" ? up(batch) : "";
  var chSet = chosenFailedRows || {};
  var emailNameSets = {};
  allSt.forEach(function (s) { if (s.email) { if (!emailNameSets[s.email]) emailNameSets[s.email] = {}; emailNameSets[s.email][lettersKey(s.fullName)] = true; } });

  var appendPw = sOn(m, "EMAIL_APPEND_PASSWORD", false), items = [];
  allSt.forEach(function (st) {
    var rVal = up(st.result);
    if (rVal !== "PASSED" && rVal !== "FAILED") return;
    var pCode = programCodeOf(st.program) || up(st.program);
    if (wantP && pCode !== wantP) return;
    if (wantB && normBatch(st.batch) !== wantB && !sameBatch(st.batch, wantB)) return;

    var reasons = [], em = normEmail(st.email), lk = em + "|" + pCode + "|" + rVal;
    if (!isEmail(em)) reasons.push("Invalid or missing email address");
    else if (isSharedEmail(em)) reasons.push("Staff/shared inbox pa ang email (`" + em + "`, hal. `operations@actinst.com`) — laging hino-hold para hindi mag-mix ang results!");
    else if (emailNameSets[em] && Object.keys(emailNameSets[em]).length > 1) reasons.push("Email na ito ay naka-link sa iba't ibang pangalan sa `STUDENTS` (safety hold!)");

    var prog = tbl.programs[pCode];
    if (!prog) reasons.push("Program `" + pCode + "` ay wala sa `EMAIL PROGRAMS` tab");
    var tpl = tbl.templates[rVal];
    if (!tpl || !text(tpl.subject) || !text(tpl.body)) reasons.push("Walang `" + rVal + "` row sa `EMAIL TEMPLATE`");

    var mail = { subject: "", body: "" };
    if (!reasons.length) {
      var ren = renderEmailCc(tpl, buildMailMap(st, tbl, rVal));
      mail = ren;
      if (ren.missing.length) reasons.push("Kulang sa `EMAIL PROGRAMS`/`EMAIL INSTITUTES` details: " + ren.missing.map(function (x) { return "[" + x + "]"; }).join(", ") + " (ito ang hino-hold kaya hindi makakapadalang sirang email — gaya ng `CFAS` o `QB&XA` habang blank!)");
    }
    if (appendPw && mail.body) {
      var pw = sanitizePassword(generatePassword(st.lastName, st.certNo) || sVal(m, "MEMBERSHIP_PASSWORD", ""));
      if (pw) mail.body = mail.body + "\n\nPassword: " + pw;
    }

    var state = reasons.length ? "blocked" : "ready", why = reasons.join("; ");
    if (state === "ready") {
      var sS = up(st.emailStatus);
      if (sS === "SENT" || logK.sent[lk]) { state = "sent"; why = "Already sent for this result (`EMAIL LOG` / `EMAIL STATUS`)."; }
      else if (/^(SENDING|ERROR)/.test(sS) || logK.unc[lk]) { state = "uncertain"; why = "Previous `SENDING`/`ERROR` attempt — posible nang nakarating kaya hindi awtomatikong inuulit (gamitin ang `confirmResendSingle` checkbox sa UI kung ikaw mismo nag-verify sa Gmail Sent folder)."; }
    }
    if (state === "ready" && rVal === "FAILED" && !chSet[st.row]) { state = "held"; why = "FAILED result — held by policy (`FAILED` per-student lang! Sa Send panel sa Control Center, tick mo lang ang estudyanteng gusto mo ipadalan)."; }

    items.push({ row: st.row, name: st.fullName, email: em, program: pCode, batch: st.batch, result: rVal, grade: formatGrade(st.grade) || st.grade, state: state, reason: why, subject: mail.subject, body: mail.body });
  });
  var c = { total: items.length, ready: 0, held: 0, blocked: 0, sent: 0, uncertain: 0, passed: 0, failed: 0 };
  items.forEach(function (it) { if (c[it.state] !== undefined) c[it.state]++; if (it.result === "PASSED") c.passed++; else if (it.result === "FAILED") c.failed++; });
  return { items: items, counts: c };
}

function actionPreviewEmails(p) {
  var m = settingsMap(), tbl = readEmailTables(), plan = mailPlanRun(m, tbl, p.program, p.batch, null);
  var baseReadyRows = plan.items.filter(function (x) { return x.state === "ready"; }).map(function (x) { return x.row; });
  var heldRows = plan.items.filter(function (x) { return x.state === "held"; }).map(function (x) { return x.row; });

  var lockObj = { p: p.program || "", b: p.batch || "", baseReadyRows: baseReadyRows, heldRows: heldRows, ts: nowFull() };
  spSet("BV2_MAIL_LOCK", lockObj);

  var c = plan.counts;
  var heldList = plan.items.filter(function (x) { return x.state === "held"; }).map(function (x) { return { row: x.row, name: x.name, email: x.email, grade: x.grade, reason: x.reason }; });
  var blockedList = plan.items.filter(function (x) { return x.state === "blocked"; }).slice(0, 30).map(function (x) { return [x.name, x.result, x.reason]; });
  var readySample = plan.items.filter(function (x) { return x.state === "ready"; }).slice(0, 30).map(function (x) { return [x.name, x.email, x.result, x.grade, x.subject]; });
  var samplesBody = [];
  plan.items.filter(function (x) { return x.state === "ready"; }).slice(0, 2).forEach(function (x) { samplesBody.push({ label: x.name + " (" + x.result + " — subject: " + x.subject + ")", body: x.body }); });

  return {
    ok: true, mode: "preview", title: "Preview Result Emails — Dry Run (walang email na ipinadala!)",
    summary: { readyToSendNow: c.ready, failedHeldPerStudentOnly: c.held, blockedKulangSaDetails: c.blocked, alreadySent: c.sent, uncertainPriorSendingError: c.uncertain, totalWithResultsInScope: c.total },
    message: "Preview lang — walang sinu-send! Ang mga `BLOCKED` (" + c.blocked + ") ay **hindi kasasama kahit mag-Send ka** dahil kulang pa ang details nila (hal. `CFAS` o `QB&XA` sa `EMAIL PROGRAMS` — punan mo lang iyon!). Ang mga `FAILED` (" + c.held + ") ay **`HELD`** by default — ang i-send nito ay `PASSED` ang priority, at ang `FAILED` ay **per-student lang** (tick mo ang checkbox sa baba ng card!) at naka-lock pa sa `SEND <count>`.",
    columns: ["Ready student", "Email", "Result", "Grade", "Subject"], rows: readySample,
    extraColumns: blockedList.length ? ["BLOCKED student", "Result", "Bakit BLOCKED (kulang na details / reason)"] : [], extraRows: blockedList,
    mailHeldForUi: { p: p.program || "", b: p.batch || "", counts: c, held: heldList.slice(0, 300), baseReadyCount: baseReadyRows.length },
    mailSamples: samplesBody,
    links: [
      { label: "Punan ang EMAIL PROGRAMS (`CFAS` / `QB&XA` details dito!)", url: v2TabUrl("EMAIL PROGRAMS") },
      { label: "Open EMAIL TEMPLATE", url: v2TabUrl("EMAIL TEMPLATE") }, { label: "Open EMAIL LOG", url: v2TabUrl("EMAIL LOG") }
    ]
  };
}

function actionSendEmails(p) {
  var m = settingsMap();
  if (isPaused()) return { ok: true, done: false, paused: true, nextCursor: p.cursor || 0, summary: {}, message: "`PAUSED = YES` — huminto ang pagse-send ng emails." };

  var lock = spGet("BV2_MAIL_LOCK");
  if (!lock) return { ok: false, needsPreview: true, error: "Walang naka-ready na `Preview Result Emails` lock! I-click muna ang `Preview Result Emails` (isang click lang — hindi nagse-send) bago pindutin ang Send." };

  var tbl = readEmailTables(), t0 = Date.now(), queueRows = [];
  var startIdx = 0, doneTot = 0, failTot = 0, forceResendSingle = false, resendTarget = 0;

  if (!p.cursor) {
    // Fixed queue ng `STUDENTS` row numbers mula sa Preview lock (hindi babaguhin kapag naging `SENT` na ang ibang rows sa unang batch!).
    var chSet = {}, seenQ = {}, queueTmp = [];
    (p.selectedFailedRows || []).forEach(function (rNum) {
      var n = Number(rNum);
      if (isFinite(n) && (lock.heldRows || []).indexOf(n) >= 0) chSet[n] = true;
    });
    (lock.baseReadyRows || []).concat(Object.keys(chSet).map(Number)).forEach(function (rn) {
      rn = Number(rn);
      if (rn > 1 && !seenQ[rn]) { seenQ[rn] = true; queueTmp.push(rn); }
    });
    if (p.resendRow && Number(p.resendRow) > 1 && !seenQ[Number(p.resendRow)]) {
      queueTmp.push(Number(p.resendRow));
      forceResendSingle = p.confirmedInSentFolder === true;
      resendTarget = Number(p.resendRow);
    }
    queueTmp.sort(function (a, b) { return a - b; });
    // Count how many in `queueTmp` are `ready` now (plus chosen held rows that are actually sendable — `mailPlanRun` handles state check, at `SEND` guard):
    var plan0 = mailPlanRun(m, tbl, lock.p, lock.b, chSet), byR0 = {};
    plan0.items.forEach(function (it) { byR0[it.row] = it; });
    var willSendCount = 0;
    queueTmp.forEach(function (rn) {
      var it = byR0[rn];
      if (!it) return;
      if (it.state === "ready") willSendCount++;
      else if (rn === resendTarget && forceResendSingle && it.state === "uncertain") willSendCount++;
    });
    var expectTxt = "SEND " + willSendCount;
    if (text(p.typedConfirm || "") !== expectTxt) {
      return {
        ok: false, needConfirmText: true, expectTextForUi: expectTxt,
        error: "Para sa safety, type eksaktong `" + expectTxt + "` sa confirmation box mo para makapagsend (" + willSendCount + " email(s): " + plan0.counts.ready + " ready PASSED" + (Object.keys(chSet).length ? " + ang mga naka-tick na FAILED na handa nang ipadala" : "") + (resendTarget ? " + single resend request" : "") + "). Ang mga hindi kumpletong details ay naka-block parin at hindi kasama."
      };
    }
    lock.queueRows = queueTmp;
    lock.queueAllowUncertainRow = forceResendSingle ? resendTarget : 0;
    spSet("BV2_MAIL_LOCK", lock); // `queueRows` lang ang idinagdag — mga numerong row lang, maliit (< 5KB)!
    queueRows = queueTmp;
  } else {
    queueRows = (lock.queueRows || []).map(Number);
    resendTarget = Number(lock.queueAllowUncertainRow || 0);
    forceResendSingle = resendTarget > 0;
    if (typeof p.cursor === "object" && p.cursor !== null) {
      startIdx = Number(p.cursor.idx || 0); doneTot = Number(p.cursor.done || 0); failTot = Number(p.cursor.fail || 0);
    } else { startIdx = Number(p.cursor || 0); }
  }

  // Build `byRow` ng current email content para makuha ang tama at bagong-render na subject/body ng bawat student sa fixed `queueRows`:
  var chSetRun = {};
  queueRows.forEach(function (rn) { if ((lock.heldRows || []).indexOf(rn) >= 0) chSetRun[rn] = true; });
  var planCur = mailPlanRun(m, tbl, lock.p, lock.b, chSetRun), byRow = {};
  planCur.items.forEach(function (it) { byRow[it.row] = it; });

  var fromName = sVal(m, "EMAIL_SENDER_NAME", "ACTI Board of Examination"), replyTo = sVal(m, "EMAIL_REPLY_TO", "examresults@acti.ph"), logRows = [], idx = startIdx;
  var shSt = v2Sheet("STUDENTS", true);
  for (; idx < queueRows.length; idx++) {
    if (Date.now() - t0 > 20000) break;
    var rowNum = queueRows[idx], it = byRow[rowNum];
    if (!it) continue;
    var rArr = shSt.getRange(rowNum, 1, 1, 33).getDisplayValues()[0], stNow = sFromRow(rArr, rowNum);
    var isSingleForce = (rowNum === resendTarget && forceResendSingle);
    // Skip ang mga na-send na ng prior chunk (`emailStatus === "SENT"` — hindi binibilang ulit sa `doneTot` para hindi mag-double count!):
    if (!isSingleForce && up(stNow.emailStatus) === "SENT") continue;
    // Skip ang `blocked` o hindi handang `held` na hindi nai-tick (safety double-check bago `MailApp`!):
    if (it.state !== "ready" && !(it.state === "uncertain" && isSingleForce)) continue;

    // SAVING ANG `SENDING` SA `STUDENTS` BAGO `MailApp.sendEmail` (crash-safe dedupe!):
    stNow.emailStatus = "SENDING"; stNow.emailAt = nowStamp(); writeStudentRow(stNow); SpreadsheetApp.flush();
    try {
      var opts = { name: fromName };
      if (isEmail(replyTo)) opts.replyTo = replyTo;
      MailApp.sendEmail(it.email, it.subject, it.body, opts);
      stNow.emailStatus = "SENT"; stNow.emailAt = nowStamp(); writeStudentRow(stNow);
      logRows.push([nowStamp(), it.email, it.program, it.result, it.subject, "SENT", "Sent via MailApp (from Control Center → Apps Script engine)"]);
      doneTot++;
    } catch (eM) {
      stNow.emailStatus = "ERROR"; stNow.emailAt = nowStamp(); writeStudentRow(stNow);
      logRows.push([nowStamp(), it.email, it.program, it.result, it.subject, "ERROR", String(eM.message || eM).slice(0, 350)]);
      failTot++;
    }
    SpreadsheetApp.flush();
  }
  if (logRows.length) {
    var shLog = v2Sheet("EMAIL LOG", true), sRow = shLog.getLastRow() + 1;
    shLog.getRange(sRow, 1, logRows.length, 7).setValues(logRows);
  }
  SpreadsheetApp.flush();

  var remaining = queueRows.length - idx;
  if (remaining > 0) {
    return {
      ok: true, mode: "progress", done: false, nextCursor: { idx: idx, done: doneTot, fail: failTot },
      summary: { sentSoFarInThisRun: doneTot, errorsSoFar: failTot, remainingToProcess: remaining, totalQueueRows: queueRows.length },
      message: "Sending result emails via `MailApp`... (" + (queueRows.length - remaining) + "/" + queueRows.length + " queue items processed — awtomatikong nagpapatuloy hangga't tapos!)"
    };
  }

  spDel("BV2_MAIL_LOCK"); // isang beses lang magagamit ang bawat Preview lock — bago ulit mag-send ay gumawa ng bagong Preview!
  logRow(p.by || "email", "SEND RESULT EMAILS", "Sent batch (`" + lock.p + "` / `" + lock.b + "`): " + doneTot + " SENT, " + failTot + " ERROR. Fixed `queueRows` (" + queueRows.length + " STUDENTS row IDs) sinunod nang hindi na-s-skip kahit nagbabago ang state habang nagse-send.");
  flushLogs();
  return {
    ok: true, done: true, mode: "done", title: "Send Result Emails — DONE",
    summary: { sent: doneTot, errors: failTot, remainingUnprocessed: 0 },
    message: "Nag-send tayo ng **" + doneTot + "** email(s) gamit ang Apps Script `MailApp` (Sender name: `" + fromName + "`" + (text(replyTo) ? (", Reply-To: `" + replyTo + "`") : "") + " — ito ang `script.send_mail` scope!). Ang mga `FAILED` na hindi mo ni-tick ay hindi naipadala, at ang mga `BLOCKED` ay hindi kailanman sinama. Makikita sa tab na `EMAIL LOG` at sa V2 `STUDENTS` cols `AD`–`AE`. Para mag-send ng bago, gumawa muna ng bagong `Preview Result Emails`.",
    links: [{ label: "Open V2 `EMAIL LOG` tab", url: v2TabUrl("EMAIL LOG") }, { label: "Open V2 `STUDENTS` tab", url: v2TabUrl("STUDENTS") }]
  };
}
