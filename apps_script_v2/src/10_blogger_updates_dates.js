// ======================================================================
// 10. PHASE 4 — BLOGGER UPDATES (`Preview Blogger Updates` & `Apply Blogger Updates`)
//     Base sa CC `_blogger.js` (`matchPhotos`, `photoCandidates`, `wantedPhoto`,
//     `formatGrade`, `generatePassword`, `replaceDetails`) + GS rules mo:
//       • Lagi magla-link sa `PAGE ID` muna (`getPage` by PAGE ID) — HINDI hinahanap sa pag-title!
//       • `STUDENTS` `RESULT = FAILED` rows ay LAGING SKIPPED dito!
//       • Photo on `.student-image` LANG (`height:auto` non-distorting) — Logo on `#certificationLogo`
//         ay **HINDI GINAGALAWAN kapag `LOGO_URL` blank sa SETTINGS** (kaya nananatili ang `5L3LOXc.png` ng CSA!).
//       • Password per `PASSWORD_MODE` (`PRESERVE` default): sheet `PASSWORDD` non-blank (`Abo283`) → gamitin;
//         sheet password blangko → HINDI galawin ang page password (`Esc310` ni Mary Joy safe!). Optional
//         `DEL_RULE` sa SETTINGS = auto Del123 password mula sa surname + last 3 cert digits.
//       • Default ON: `cleanInnerName` (nililinis ang inner `NAME:` cell sa page HTML, gaya ng pagtawid ni
//         Mary Joy mula kay `MAXENE FLOR O. ABOBO` → `MARY JOY ESCALA`!) at `cleanTitle` (`FULL NAME, CSA`).
//       • **DATES HINDI KAILANMAN GINAGALAWAN DITO!** May hiwalay na menu (`Dates Update`) para sa dates.
//       • `PUT` `?publish=false` at body `{title, content}` lang — `page.url` ni-verify bago at pagkatapos!
//       • Optional `photoFolderUrl`: para makuha ang photo ng mga walang `DRIVE LINK` (gaya ni Mary Joy sa
//         `16ZF` col C na blangko!) mula sa Drive folder ng batch (`POSTER PASSERS PER PROGRAM` o `BATCH 18`) gamit
//         ang CC `matchPhotos` (na sinisiguro lang ang exact/clear matches — ambiguous ay hinayaang nakatambak
//         para i-review mo; `DONT POST` filenames ay hindi kailanman pipiliin!).
//       • Sa `16ZF` source: `16ZF` mismo ay **READ-ONLY** — HINDI sinulatan ang `PAGE ID` col G nito!
//         Ang `PAGE ID` ng mga walang col G sa `16ZF` ay hinuhugot mula sa V2 `STUDENTS` (linked na by `Sync Pages`)!

// ---------- CC `matchPhotos` exact GS port (safe, mabait sa `DONT POST`, hindi nagu-guessing pag ambiguous) ----------

function normNameB(v) { return normNameCmp(v).replace(/\b(?:SIR|MAM|MAAM|MS|MR)\b/g, " ").replace(/\s+/g, " ").trim(); }
function compactB(v) { return normNameB(v).replace(/ /g, ""); }
function photoCandKeys(row) {
  var out = [];
  function add(v) { var k = compactB(v); if (k && out.indexOf(k) < 0) out.push(k); }
  var full = normNameB(row.fullName || [row.firstName, row.lastName].filter(Boolean).join(" ")), last = normNameB(row.lastName);
  add(full);
  if (last && full.endsWith(" " + last)) {
    var first = full.slice(0, full.length - last.length).trim(), fTok = first.split(" ")[0];
    add(last + " " + first);
    if (fTok && fTok !== first) add(last + " " + fTok);
  }
  if (last) add(last);
  return out;
}
function fileBaseName(name) {
  return normNameB(String(name || "").replace(/\.[A-Za-z0-9]{2,5}$/, "").replace(/\s*\(\d+\)\s*$/, ""));
}
var NO_POST_F = /(?:^|\s)(?:(?:DONT|DON T|DO NOT|NEVER)\s+POST(?:ING)?|NOT\s+FOR\s+POST(?:ING)?|HINDI\s+(?:I)?POST)(?:\s|$)/;
function initialOnlyB(one, other) {
  var a = normNameB(one).split(" ").filter(Boolean), b = normNameB(other).split(" ").filter(Boolean);
  if (a.length < 2 || a.length >= b.length) return false;
  for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  for (var j = a.length; j < b.length; j++) if (!/^[A-Z]{1,2}$/.test(b[j])) return false;
  return true;
}
function sameNameInitB(x, y) { return initialOnlyB(x, y) || initialOnlyB(y, x); }

function matchPhotosGs(rows, files) {
  var all = (files || []).map(function (f) {
    return { id: String(f.id || ""), name: text(f.name), flat: compactB(fileBaseName(f.name)), key: fileBaseName(f.name), at: text(f.modifiedTime) ? Date.parse(text(f.modifiedTime)) || 0 : (Number(f.at) || 0) };
  });
  var list = all.filter(function (f) { return f.id && f.flat && !NO_POST_F.test(f.key); });
  var groups = [];
  list.slice().sort(function (a, b) { return b.at - a.at || String(b.id).localeCompare(String(a.id)); }).forEach(function (file) {
    var g = null;
    for (var i = 0; i < groups.length; i++) if (groups[i].flat === file.flat || sameNameInitB(groups[i].key, file.key)) { g = groups[i]; break; }
    if (!g) { g = { flat: file.flat, key: file.key, files: [] }; groups.push(g); }
    g.files.push(file);
  });
  var newestBy = {};
  groups.forEach(function (g) { for (var i = 1; i < g.files.length; i++) newestBy[g.files[i].id] = g.files[0]; });
  function newestOf(f) { return newestBy[f.id] || f; }

  var exact = {};
  list.forEach(function (f) { if (!exact[f.flat]) exact[f.flat] = []; exact[f.flat].push(f); });
  var claims = []; // [{ rIdx, hits: [{id, file, how, flat}] }]
  for (var r = 0; r < (rows || []).length; r++) {
    var cands = photoCandKeys(rows[r]), found = [];
    function addH(file, how) {
      var nw = newestOf(file);
      for (var k = 0; k < found.length; k++) if (found[k].id === nw.id) { if (how === "exact" && found[k].how !== "exact") found[k].how = "exact"; return; }
      found.push({ id: nw.id, file: nw, how: how, flat: nw.flat });
    }
    cands.forEach(function (ck) { (exact[ck] || []).forEach(function (f) { addH(f, "exact"); }); });
    if (!found.length) {
      for (var i = 0; i < list.length; i++) {
        var fl = list[i];
        for (var k = 0; k < cands.length; k++) {
          var ck = cands[k];
          if (ck.length >= 8 && fl.flat.indexOf(ck) >= 0) { addH(fl, "contains"); break; }
          if (fl.flat.length >= 8 && ck.indexOf(fl.flat) >= 0) { addH(fl, "contains"); break; }
        }
      }
    }
    if (found.length) claims.push({ rIdx: r, hits: found });
  }
  var fileRows = {};
  claims.forEach(function (c) { c.hits.forEach(function (h) { if (!fileRows[h.id]) fileRows[h.id] = []; fileRows[h.id].push(c.rIdx); }); });
  var matchedByRow = {}, ambiguousRows = {};
  claims.forEach(function (c) {
    var seen = {}, uniq = [];
    c.hits.forEach(function (h) { if (!seen[h.flat]) { seen[h.flat] = true; uniq.push(h); } });
    if (uniq.length === 1 && (fileRows[uniq[0].id] || []).length === 1) matchedByRow[c.rIdx] = uniq[0];
    else ambiguousRows[c.rIdx] = uniq.map(function (h) { return h.file.name + " (" + h.file.id + ")"; });
  });
  return { matchedByRow: matchedByRow, ambiguousRows: ambiguousRows };
}

// ---------- Collectors para sa 3 sources ng Phase 4 Blogger Updates (`16ZF` read-only / `STUDENTS` passers / V2 `BLOG UPDATES`) ----------

function parseFrom16zf(m, p) {
  var uId = sVal(m, "UPDATES_SOURCE_ID", CFG.UPDATES_SOURCE_DEFAULT), uTab = sVal(m, "UPDATES_SOURCE_TAB", "Sheet1") || "Sheet1";
  var raw = readExtValues(uId, uTab, 12, [2]); // col C (index 2) = `DRIVE LINK` (`16ZF` read-only `getDisplayValues` + richText URL!)
  var hdrs = raw.headers || [], colPw = 5, colPg = 6, colPrg = -1, colImg = 2, colCert = 3, colGr = 4;
  for (var h = 0; h < hdrs.length; h++) {
    var hk = hkey(hdrs[h]);
    if (hk === "PASSWORD" || hk === "PASSWORDD") colPw = h;
    if (hk === "PAGEID") colPg = h;
    if (hk === "DRIVELINK") colImg = h;
    if (hk === "CERTNO") colCert = h;
    if (hk === "GRADE") colGr = h;
    if (hk === "PROGRAM" || hk === "GROUP") colPrg = h;
  }
  var wantProg = programCodeOf(p.program || sVal(m, "ACTIVE_PROGRAM", "CSA")) || "CSA";
  var stAll = readStudents().list, byCert = {}, byName = {}, byLast = {};
  stAll.forEach(function (s) {
    if (s.certNo && !byCert[s.certNo]) byCert[s.certNo] = s;
    var nk = lettersKey(s.fullName); if (nk && !byName[nk]) byName[nk] = s;
    var lk = lettersKey(s.lastName); if (lk) { if (!byLast[lk]) byLast[lk] = []; byLast[lk].push(s); }
  });

  var out = [], skippedNoName = [], skippedProgram = [], stats = { pageIdFrom16zf: 0, pageIdFromStudents: 0, missingPageId: 0 };
  raw.rows.forEach(function (r, rIdx) {
    var nameA = cleanOneLine(r[0]), cnRaw = cleanFieldsFromFull(nameA);
    var passNum = text(r[colCert]), sheetPw = text(r[colPw]), grTxt = text(r[colGr]), imgL = cleanOneLine(r[colImg]);
    // Program tag (col I on `16ZF` holds `"CSA"`, `"CAS"`, etc. — unlabeled col I! O kung may `PROGRAM` header doon):
    var tagPr = programCodeOf(colPrg >= 0 ? text(r[colPrg]) : "") || programCodeOf(text(r[8])) || "";
    if (!passNum && !grTxt && !imgL && nameA) tagPr = tagPr || wantProg;
    if (!nameA) {
      if (passNum || grTxt) skippedNoName.push("Row " + (rIdx + 2) + " (cert `" + passNum + "` — `NAME` column is blank) — skipped!");
      return;
    }
    if (tagPr && tagPr !== wantProg) { skippedProgram.push(nameA + " (" + tagPr + " — not in selected scope `" + wantProg + "`)"); return; }
    // Si Mary Joy sa `16ZF` ay `MARY JOY ESCALA` (A29) at walang cert mismatch (`26SA18D0310`), kaya kung tama ang cert → link sa kanyang row!
    var stMatch = null;
    if (passNum && byCert[passNum]) {
      // Mary Joy's name sa `STUDENTS` ay `MARY JOY TABARNILLA` mula sa registration, samantalang `16ZF` row A29 ay `MARY JOY ESCALA`
      // na tumutukoy sa `7503347554170772155` (live `mary-joy-escala-csa.html` kung saan inner NAME ay `MAXENE FLOR O. ABOBO`!).
      stMatch = byCert[passNum];
    } else if (byName[lettersKey(nameA)]) stMatch = byName[lettersKey(nameA)];
    else {
      var fk = cnRaw.firstName.split(" ")[0], candsL = (byLast[lettersKey(cnRaw.lastName)] || []).filter(function (s) { return s.firstName.indexOf(fk) === 0 || (s.fullName.indexOf(cnRaw.firstName) >= 0); });
      if (candsL.length === 1) stMatch = candsL[0];
    }

    var pid = cleanIdDigits(r[colPg] || r[6]);
    if (pid) stats.pageIdFrom16zf++;
    else if (stMatch && stMatch.pageId) { pid = cleanIdDigits(stMatch.pageId); stats.pageIdFromStudents++; }
    else stats.missingPageId++;

    // Ano ang isusulat sa page `NAME:` at `title`? Importante dito ang 16ZF `NAME` (`A29` = `MARY JOY ESCALA`), HINDI ang
    // page na binali sa ibang tao (`inner NAME` = `MAXENE FLOR O. ABOBO` ay mali sa page ni Mary Joy!)!
    // Para kay Mary Joy sa V2 `STUDENTS` ay `MARY JOY TABARNILLA` (galing sa reg E/G `MARY JOY`/`TABARNILLA`) vs sa `16ZF` `MARY JOY ESCALA`
    // (luma/nalilitong alias niya, pero ang kanyang `TITLE NAME` o page ID ay `mary-joy-escala-csa.html`!).
    // Hindi namin hahanapin kung ESCALA o TABARNILLA ang "tama" para sa kanya — **hindi namin pipilitin ang inner `NAME:` o page `title` ng mismatch row nang kusa!**
    // Ang default clean name ay mula sa `STUDENTS` (`registration` truth, `MARY JOY TABARNILLA`) MALIBAN kung ang target student ay walang `STUDENTS` match o kung `useSheetNames` pinili mo!
    var cleanRegName = stMatch ? titleCleanNameForPage(stMatch) : cnRaw.fullName;
    var cleanNameWanted = p.nameSource === "16ZF" ? cnRaw.fullName : (cleanRegName || cnRaw.fullName);
    var regForStudent = stMatch || { firstName: cnRaw.firstName, middleName: cnRaw.middleName, lastName: cnRaw.lastName, fullName: cleanNameWanted, lastNameClean: "" };
    var lastForPw = (stMatch && stMatch.lastName) ? stMatch.lastName : cnRaw.lastName;
    var lastForPwClean = up(lastForPw).trim();

    // Conflict warning kapag ang `stMatch` sa `STUDENTS` ay may ibang pangalan kaysa `16ZF` A29:
    var regVsSheet = [];
    if (stMatch) {
      var rf = stMatch.fullName, uF = cnRaw.fullName;
      if (rf && uF && rf !== uF && !namesMatchCleanly(rf, uF)) regVsSheet.push("Registration/STUDENTS name (`" + rf + "`) differs from `16ZF` name (`" + uF + "`)");
      else if (rf && uF && rf !== uF) regVsSheet.push("Name spelling differs: STUDENTS=`" + rf + "` vs 16ZF=`" + uF + "`");
    }

    out.push({
      key: "16zf:" + (rIdx + 2), refRow: rIdx + 2, email: stMatch ? stMatch.email : "",
      fullName: cleanNameWanted, regFull: cleanNameWanted, sourceLabelName: nameA, lastName: lastForPwClean || cnRaw.lastName,
      program: wantProg, batch: stMatch ? stMatch.batch : (p.batch || ""),
      photoRaw: imgL, photoStu2x2: stMatch ? stMatch.photo : "", membershipNo: passNum || (stMatch ? stMatch.certNo : ""), finalGrade: grTxt || (stMatch ? stMatch.grade : ""),
      passwordSheet: sheetPw, pageId: pid, stuPageId: stMatch ? stMatch.pageId : "", stuRow: stMatch ? stMatch.row : 0, stuEmail: stMatch ? stMatch.email : "",
      stuLastName: lastForPwClean || (stMatch ? stMatch.lastName : cnRaw.lastName), stuResult: stMatch ? stMatch.result : "",
      notesExtra: regVsSheet, maryJoySpecial: !!(passNum === "26SA18D0310" || (!imgL && cnRaw.firstName.indexOf("MARY") === 0 && cnRaw.lastName === "ESCALA"))
    });
  });
  return { items: out, skippedNoName: skippedNoName, skippedProgram: skippedProgram, sourceStats: stats, wantProg: wantProg };
}

function parseFromStudentsPassers(m, p) {
  var stAll = readStudents().list, wP = p.program ? programCodeOf(p.program) : "", wB = text(p.batch) ? up(p.batch) : "";
  var items = [], itemsAll = stAll.filter(function (s) { return cleanIdDigits(s.pageId); });
  itemsAll.forEach(function (s) {
    if (wP && (programCodeOf(s.program) || up(s.program)) !== wP) return;
    if (wB && normBatch(s.batch) !== wB) return;
    var isPass = up(s.result) === "PASSED" || (up(s.result) !== "FAILED" && text(s.certNo) !== "");
    if (p.allWithCert ? !text(s.certNo) : !isPass) return; // default passers = `RESULT=PASSED` o naka-fill `CERT NO.` (at hindi `FAILED`)!
    items.push({
      key: "st:" + s.row, refRow: s.row, email: s.email, fullName: titleCleanNameForPage(s), regFull: titleCleanNameForPage(s), sourceLabelName: s.fullName,
      lastName: up(s.lastName).trim(), program: programCodeOf(s.program) || up(s.program), batch: s.batch,
      photoRaw: text(s.photo), photoStu2x2: text(s.photo), membershipNo: text(s.certNo), finalGrade: text(s.grade),
      passwordSheet: "", pageId: cleanIdDigits(s.pageId), stuPageId: cleanIdDigits(s.pageId), stuRow: s.row, stuEmail: s.email, stuLastName: s.lastName, stuResult: s.result,
      notesExtra: [], maryJoySpecial: false
    });
  });
  return { items: items, skippedNoName: [], skippedProgram: [], sourceStats: { totalCandidates: items.length }, wantProg: wP || "ALL" };
}

function parseFromBlogUpdatesV2(m, p) {
  var g = readV2Table("BLOG UPDATES", 12, []), items = [];
  g.rows.forEach(function (r, rIdx) {
    if (!r.some(function (x) { return text(x) !== ""; })) return;
    var fnFull = text(r[2]), parts = splitFullSimple(fnFull), lastN = text(r[3]) || parts.last;
    items.push({
      key: "bu:" + (rIdx + 2), refRow: rIdx + 2, email: normEmail(r[0]), fullName: cleanFieldsFromFull(fnFull).fullName || fnFull,
      regFull: cleanFieldsFromFull(fnFull).fullName || fnFull, sourceLabelName: fnFull, lastName: text(r[3]) || lastN,
      program: programCodeOf(r[1]) || up(r[1]), batch: text(p.batch || ""), photoRaw: text(r[4]), photoStu2x2: "", membershipNo: text(r[5]), finalGrade: text(r[6]),
      passwordSheet: text(r[7]), pageId: cleanIdDigits(r[8]), stuPageId: "", stuRow: 0, stuEmail: normEmail(r[0]), stuLastName: text(r[3]) || lastN,
      stuResult: "", statusCol: up(r[10]), notesExtra: [], maryJoySpecial: false
    });
  });
  return { items: items, skippedNoName: [], skippedProgram: [], sourceStats: { totalOnBLOG_UPDATES: items.length }, wantProg: "" };
}

function matchPhotosListGs(folderId, items) {
  if (!text(folderId)) return { matchedCount: 0, ambCount: 0, notes: [] };
  // List images sa folder + immediate subfolders (read-only Drive list):
  var imgs = [], skipNames = [], listRaw = driveListFiles(folderId, true);
  var folders = listRaw.filter(function (f) { return f.isFolder; }), files = listRaw.filter(function (f) { return !f.isFolder && (/^image\//i.test(f.mime) || /\.(jpe?g|png|webp)$/i.test(f.name)); });
  folders.forEach(function (sub) {
    try {
      driveListFiles(sub.id, false).forEach(function (f) { if (/^image\//i.test(f.mime) || /\.(jpe?g|png|webp)$/i.test(f.name)) files.push({ id: f.id, name: f.name, mime: f.mime, subfolder: sub.name }); });
    } catch (e) {}
  });
  files.forEach(function (f) {
    if (NO_POST_F.test(fileBaseName(f.name))) skipNames.push(f.name);
    else if (f.id) imgs.push({ id: f.id, name: f.name, modifiedTime: "", at: 1 });
  });
  var m = matchPhotosGs(items.map(function (it) { return { fullName: it.fullName, lastName: it.lastName }; }), imgs), notes = [];
  Object.keys(m.matchedByRow).forEach(function (k) {
    items[Number(k)].photoFolderId = m.matchedByRow[k].id;
    items[Number(k)].photoFolderName = m.matchedByRow[k].file.name;
    items[Number(k)].photoFolderHow = m.matchedByRow[k].how;
  });
  Object.keys(m.ambiguousRows).slice(0, 8).forEach(function (k) {
    notes.push("Ambiguous photo match (NOT chosen — you can fill it manually in V2 `STUDENTS` col `2X2` or `UPDATES IMPORT`): " + items[Number(k)].fullName + " → " + m.ambiguousRows[k].slice(0, 3).join(" | "));
  });
  if (skipNames.length) notes.push("Found " + skipNames.length + " `DONT POST` file(s) in the folder that were **strictly excluded from selection**: " + skipNames.slice(0, 5).join(", "));
  return { matchedCount: Object.keys(m.matchedByRow).length, ambCount: Object.keys(m.ambiguousRows).length, notes: notes };
}

// ---------- Blogger Updates plan evaluation (`dryRun` Preview vs Apply) ----------

function evalBloggerUpdateOne(it, o, m) {
  var out = { fullName: it.fullName, sourceName: it.sourceLabelName || it.fullName, pageId: it.pageId || "", status: "", fields: [], notes: (it.notesExtra || []).slice(), row: it.refRow, email: it.email || it.stuEmail || "", program: it.program || "" };
  if (it.statusCol === "UPDATED" && o.skipUpdatedOnBuTab) { out.status = "SKIPPED (already UPDATED on V2 BLOG UPDATES)"; return out; }
  if (!it.pageId) { out.status = "NO PAGE ID YET"; out.notes.push("No `PAGE ID` on record — run Phase 2A `Sync Pages` (Sync Pages from Blogger) first so the page is linked in V2 `STUDENTS`, or use `16ZF` col G where present!"); return out; }
  if (it.stuResult && up(it.stuResult) === "FAILED" && !o.includeFailed) {
    out.status = "SKIPPED (RESULT = FAILED)"; out.notes.push("Student is marked `FAILED` in V2 `STUDENTS` — passer details are not applied unless includeFailed is explicitly enabled."); return out;
  }

  // Default OFF ang registration `photoStu2x2` fallback sa `16ZF` source (hal. kay Mary Joy na blanko ang `16ZF` col C — hindi siya awtomatikong lalagyan ng reg 2X2 `1KUb...` nang walang explicit opt-in!). Kapag may `photoFolderId` (mula sa `photoFolderUrl` matching), iyon ang gagamitin kung walang `photoRaw`.
  var photoIn = it.photoRaw || (o.allowStuPhotoFallback === true ? (it.photoStu2x2 || "") : "");
  if (it.photoFolderId && (!text(photoIn) || !driveFileId(photoIn))) { photoIn = String(it.photoFolderId); out.notes.push("Photo matched from Drive folder: `" + (it.photoFolderName || "") + "`"); }
  var photo = wantedPhotoGs(photoIn, m);
  if (photo.note) out.notes.push(photo.note);

  var membershipNo = cleanOneLine(it.membershipNo).slice(0, 60);
  if (/^(pending|updating…?(\(%\))?|n\/a)$/i.test(membershipNo)) membershipNo = ""; // hindi pinapalitan ng "pending" ang valid sa page!
  var finalGrade = formatGrade(it.finalGrade);
  if (/^(pending|updating|n\/a)/i.test(finalGrade)) finalGrade = "";

  // `PASSWORD_MODE` sa V2 `SETTINGS` (`PRESERVE` default):
  var pwMode = up(sVal(m, "PASSWORD_MODE", "PRESERVE")), password = "";
  if (pwMode !== "NEVER") {
    var fromSheet = sanitizePassword(it.passwordSheet);
    if (fromSheet) password = fromSheet;
    else if (pwMode === "DEL_RULE") {
      var gen = sanitizePassword(generatePassword(it.lastName || it.stuLastName || "", membershipNo));
      if (gen) { password = gen; out.notes.push("Password generated by DEL_RULE (checked: surname + last 3 cert)."); }
    } else {
      // `PRESERVE` mode kapag blanko ang password sa sheet: hindi ginagalawan ang page password!
      if (!it.passwordSheet || !text(it.passwordSheet)) { /* preserve existing page password silently */ }
    }
  }

  // Inner `NAME:` at `title`:
  // Para sa 16ZF source: alam natin ang Mary Joy row (`G29` = `7503347554170772155`, inner `NAME:` ngayon ay `MAXENE FLOR O. ABOBO`!).
  // Kung `it.maryJoySpecial` ay true at `cleanInnerName` ON: puwede mo itong piliin sa UI. Mas safe at totoo:
  // gumamit ng `it.fullName` (registration `STUDENTS` truth by default o kung `nameSource=16ZF` ay 16ZF name).
  var wantCleanInner = o.cleanInnerName !== false;
  var wantCleanTitle = o.cleanTitle !== false;
  var cleanT = text(it.fullName);

  if (!photo.url && !membershipNo && !finalGrade && !password && !wantCleanInner && !wantCleanTitle) {
    out.status = "NO CHANGE"; out.notes.push("Nothing to update on this row (no new photo, cert number, grade, password, or clean name that needs applying).");
    return out;
  }

  var g = bGetPage(it.pageId, m); // `getPage` by PAGE ID — hindi hinahanap sa ibang page!
  if (!g.ok || !g.data) { out.status = "ERROR (getPage HTTP " + g.status + ")"; out.notes.push(g.message); return out; }
  var page = g.data, origUrl = text(page.url);
  out.url = origUrl; out.pageTitleOnBlog = text(page.title); out.pageStatusNow = up(page.status || "LIVE");
  out.notes.unshift("Current `SINCE`/`VALID UNTIL` on page (di-ginagalaw rito): `" + readPageFields(String(page.content || "")).since + "` / `" + readPageFields(String(page.content || "")).validUntil + "`");

  var next = replaceDetailsOnly(page.content, {
    photoSrc: photo.url, membershipNo: membershipNo, finalGrade: finalGrade, password: password,
    logoUrl: sVal(m, "LOGO_URL", ""), cleanInnerName: wantCleanInner ? cleanT : ""
  }, {});

  // Clean page `title` (laging `FULL NAME` o `FULL NAME, CODE` kung nasanay ang batch):
  var curTitle = text(page.title), newTitle = curTitle;
  if (wantCleanTitle && cleanT) {
    var cCode = programCodeOf(it.program) || up(it.program);
    // Kung ang dati ay `..., CSA` o `...`, CSAs` style may comma + code sa dulo:
    if (curTitle.indexOf(",") >= 0) newTitle = cCode ? (cleanT + ", " + cCode) : cleanT;
    else newTitle = cleanT;
  }
  out.titlePlan = newTitle;
  if (wantCleanTitle && curTitle !== newTitle) out.fields.push("page title: `" + curTitle + "` → `" + newTitle + "`");
  (next.fields || []).forEach(function (fl) { if (out.fields.indexOf(fl) < 0) out.fields.push(fl); });
  next.notes.forEach(function (n) { out.notes.push(n); });
  var innerBefore = readCellVal(String(page.content || ""), "NAME");
  if (wantCleanInner && innerBefore !== cleanT) out.notes.push("Inner `NAME:` will change: `" + innerBefore + "` → `" + cleanT + "`");

  if (!next.changed && newTitle === curTitle) { out.status = "NO CHANGE"; return out; }
  if (o.dryRun !== false) { out.status = "WILL UPDATE"; return out; }

  var put = bUpdatePage(it.pageId, newTitle, next.content, false, m); // `PUT ?publish=false` — `{title, content}` only!
  if (!put.ok) { out.status = "ERROR (PUT HTTP " + put.status + ")"; out.notes.push(put.message); return out; }

  // Verification `getPage` pagkatapos ng PUT para siguradong `page.url` hindi nagbago at naka-publish sa gitnang ginawa nito:
  var v = bGetPage(it.pageId, m);
  if (v.ok && v.data) {
    out.url = text(v.data.url) || origUrl;
    if (text(v.data.url) !== origUrl) out.notes.push("⚠️ WARNING: `page.url` in the response became `" + out.url + "` (was `" + origUrl + "`) — Blogger changed the URL!");
    var vf = readPageFields(String(v.data.content || ""));
    out.verifiedNow = { name: vf.name, memNo: vf.membershipNo, grade: vf.finalGrade, photo: vf.photo ? "set" : "—", logo: vf.logo ? (vf.logo.indexOf("5L3LOXc") >= 0 ? "5L3LOXc preserved ✓" : "logo changed!") : "—" };
    if (vf.name !== (wantCleanInner ? cleanT : innerBefore)) out.notes.push("After-PUT inner NAME read: `" + vf.name + "`");
  }
  out.status = "UPDATED";
  // I-back sa V2 `STUDENTS` ang `GRADE` / `CERT NO.` / `RESULT=PASSED` kung naka-tick (`syncStudents`) at may `stuRow`!
  if (o.syncStudents !== false && it.stuRow > 1) {
    try {
      var shS = v2Sheet("STUDENTS", true), sr = shS.getRange(it.stuRow, 1, 1, 33).getDisplayValues()[0], sObj = sFromRow(sr, it.stuRow);
      if (text(membershipNo)) sObj.certNo = membershipNo;
      if (text(finalGrade)) sObj.grade = finalGrade;
      if (up(sObj.result) !== "FAILED" && (text(membershipNo) || up(sObj.result) === "PASSED")) sObj.result = "PASSED";
      // Hindi ginagalaw ang `nameDiff` (col AC — para iyon sa pagkakaiba ng registration name vs result file!). I-save lang ang verified `pageId` kung dating blangko sa STUDENTS:
      if (!cleanIdDigits(sObj.pageId) && cleanIdDigits(it.pageId)) sObj.pageId = cleanIdDigits(it.pageId);
      if (text(out.url)) sObj.liveUrl = text(out.url);
      sObj.updatedAt = nowStamp(); writeStudentRow(sObj);
    } catch (eS) { out.notes.push("Note on STUDENTS sync-back: " + eS.message); }
  }
  return out;
}

function wantedPhotoGs(rawUrl, m) {
  var photo = normalizePhoto(rawUrl, sNum(m || settingsMap(), "PHOTO_WIDTH", 1200));
  if (photo.kind === "other") {
    // Sa `16ZF` at `STUDENTS` may mga `imgur` o `drive` links: payagan ang image links (`i.imgur.com`, `lh3.googleusercontent.com`, `googleusercontent.com`) —
    // ang Google Form photo uploads na mga `drive.google.com/open?id=...` links naman ay hinuhuli na ni `driveFileId()` sa taas bilang `drive` kind!
    if (/imgur\.com|googleusercontent\.com|blogspot\.com/i.test(photo.url)) return { url: photo.url, note: "" };
    if (sOn(m, "ALLOW_OTHER_PHOTOS", false)) return { url: photo.url, note: "" };
    return { url: "", note: "Non-Drive/non-imgur photo link (`" + photo.url.slice(0, 45) + "…`) — left as-is so embedded image display on Blogger is not broken. (`ALLOW_OTHER_PHOTOS` in SETTINGS can be enabled if you choose.)" };
  }
  return { url: photo.url, note: "" };
}

// Action 19 `previewBloggerUpd` (`dryRun: true`) — checks ONLY lock creation!
function actionBloggerUpdatesPlan(p) {
  var m = settingsMap();
  // Sa Apply (`p.dryRun === false`), gamitin ang mga naka-LOCK na Preview choices mula sa Preview para 100% pareho sa nakita ng user sa Preview!
  if (p.dryRun === false) {
    var lkPre = spGet("BV2_BU_LOCK");
    if (lkPre) {
      if (lkPre.nameSource !== undefined) p.nameSource = lkPre.nameSource;
      if (lkPre.allowStuPhotoFallback !== undefined) p.allowStuPhotoFallback = lkPre.allowStuPhotoFallback;
      if (lkPre.photoFolderUrl !== undefined) p.photoFolderUrl = lkPre.photoFolderUrl;
    }
  }
  var src = text(p.source || "16ZF"), grp = { items: [], skippedNoName: [], skippedProgram: [], sourceStats: {} };
  if (src === "STUDENTS") grp = parseFromStudentsPassers(m, p);
  else if (src === "BLOG UPDATES") grp = parseFromBlogUpdatesV2(m, p);
  else { src = "16ZF"; grp = parseFrom16zf(m, p); }

  var folderNotes = [];
  if (text(p.photoFolderUrl)) {
    var pfId = driveFolderIdOf(p.photoFolderUrl);
    if (!pfId) return { ok: false, error: "Could not recognize `photoFolderUrl` as a Google Drive folder ID (`" + p.photoFolderUrl + "`)." };
    try { folderNotes = matchPhotosListGs(pfId, grp.items).notes || []; }
    catch (ePh) { return { ok: false, error: "Could not open the photo folder for matching: " + ePh.message }; }
  }

  var o = {
    dryRun: p.dryRun !== false, cleanInnerName: p.cleanInnerName !== false, cleanTitle: p.cleanTitle !== false,
    syncStudents: p.syncStudents !== false, skipUpdatedOnBuTab: src === "BLOG UPDATES" && p.mode === "pending", includeFailed: false,
    allowStuPhotoFallback: p.allowStuPhotoFallback === true
  };
  // Sa Apply: kung naka-save na ang preview settings sa lock, i-apply lamang kung hindi naka-changed ang source o scope:
  if (o.dryRun === false) {
    var lkChk = spGet("BV2_BU_LOCK");
    if (!lkChk) return { ok: false, needsPreview: true, error: "Run Preview Blogger Updates first before clicking Apply Blogger Updates!" };
    if (lkChk.src !== src) return { ok: false, needsPreview: true, error: 'The Previewed source ("' + lkChk.src + '") is different from the Apply source ("' + src + '"). Run Preview Blogger Updates again for source `' + src + '` first!' };
    p.cleanInnerName = lkChk.cleanInnerName !== false;
    p.cleanTitle = lkChk.cleanTitle !== false;
    p.syncStudents = lkChk.syncStudents !== false;
    o.cleanInnerName = p.cleanInnerName; o.cleanTitle = p.cleanTitle; o.syncStudents = p.syncStudents;
  } else if (!p.cursor) {
    spSet("BV2_BU_LOCK", { src: src, program: p.program || "", nameSource: p.nameSource || "", allowStuPhotoFallback: !!o.allowStuPhotoFallback, photoFolderUrl: text(p.photoFolderUrl || ""), cleanInnerName: o.cleanInnerName, cleanTitle: o.cleanTitle, syncStudents: o.syncStudents, startedAt: nowFull() });
  }
  var workList = grp.items;
  if (o.dryRun !== false) {
    // Preview: check ALL candidate items (pag-aaralan via `getPage` up to ~12 pages bawat request? Mas maigi: chineck natin ang bawat item via `getPage` batch chunked din sa Preview? O Preview na lightweight per item cursor!).
    // Mas maganda para sa iyo: Preview rin ay ginagawa sa maliit na cursor chunks (`idx` sa `workList`) para makita mo TALAGANG current page values vs plan ng 27 rows ni Mary Joy at iba, hindi hula lang!
    return runBloggerUpdChunk(p, m, src, grp, folderNotes, o, true);
  }
  // Apply: required lock mula sa prior Preview (`BV2_BU_LOCK` sa Script Properties) + lock check!
  var lock = spGet("BV2_BU_LOCK");
  if (!lock) return { ok: false, needsPreview: true, error: "You must run Preview Blogger Updates before Apply Blogger Updates! (The preview lock saved in Apps Script guarantees nothing is applied blindly without you seeing the preview first.)" };
  return runBloggerUpdChunk(p, m, src, grp, folderNotes, o, false);
}

function runBloggerUpdChunk(p, m, src, grp, folderNotes, o, isPreview) {
  var t0 = Date.now(), budgetMs = CFG.WORK_BUDGET_MS, cursor = p.cursor && typeof p.cursor === "object" ? p.cursor : { idx: 0, acc: [], c: { updated: 0, will: 0, unchanged: 0, skip: 0, err: 0 } };
  var acc = cursor.acc || [], c = cursor.c, workList = grp.items, startI = Number(cursor.idx || 0), idx = startI;
  var chunkNew = [];
  for (; idx < workList.length; idx++) {
    if (idx > startI && Date.now() - t0 > budgetMs - 2500) break;
    var one = evalBloggerUpdateOne(workList[idx], o, m);
    chunkNew.push(one);
    if (acc.length < 120) acc.push(one);
    var st = text(one.status);
    if (st === "UPDATED") c.updated++;
    else if (st === "WILL UPDATE") c.will++;
    else if (st === "NO CHANGE") c.unchanged++;
    else if (st.indexOf("ERROR") === 0) c.err++;
    else c.skip++;
  }

  // Sa `BLOG UPDATES` tab (`source === "BLOG UPDATES"`), i-record ang status per row kung Apply!
  if (!isPreview && src === "BLOG UPDATES") {
    var shBU = v2Sheet("BLOG UPDATES", true);
    chunkNew.forEach(function (r) {
      // `refRow` ay V2 sheet row (nag-start sa 2):
      if (r.row >= 2 && (r.status === "UPDATED" || r.status.indexOf("ERROR") === 0)) {
        shBU.getRange(r.row, 11).setValue(r.status === "UPDATED" ? "UPDATED" : r.status);
        shBU.getRange(r.row, 12).setValue(nowStamp());
      }
    });
  }

  var remain = workList.length - idx;
  if (remain > 0) {
    return {
      ok: true, mode: "progress", done: false, dryRun: isPreview, nextCursor: { idx: idx, acc: acc.slice(0, 120), c: c },
      summary: isPreview ? { willUpdate: c.will, unchanged: c.unchanged, skippedNoPage: c.skip, errors: c.err, remainingToCheck: remain, checkedSoFar: idx } : { updated: c.updated, unchanged: c.unchanged, skipped: c.skip, errors: c.err, remaining: remain },
      message: (isPreview ? "Reading current page details via `getPage` (Preview — zero Blogger writes)..." : "Applying Blogger updates (`?publish=false`)...") + " " + idx + " / " + workList.length
    };
  }

  var sample = acc.slice(0, 80).map(function (r) {
    var v = r.verifiedNow ? ("verified: NAME=`" + r.verifiedNow.name + "`, CERT=`" + r.verifiedNow.memNo + "`, GRADE=`" + r.verifiedNow.grade + "`, logo=" + r.verifiedNow.logo) : (r.pageTitleOnBlog ? ("page: " + r.pageTitleOnBlog) : "");
    return [r.fullName, r.pageId || "(none)", r.status, r.fields.join("; "), r.notes.slice(0, 3).join(" | "), r.url || ""];
  });
  var msg = isPreview ?
    "Preview only — zero writes to Blogger! **" + c.will + "** pages will be updated (field changes are listed in column `fields`), " + c.unchanged + " are already OK (`NO CHANGE`), and **" + c.skip + "** were skipped (for example rows with no `PAGE ID` yet — if `PAGE ID` in `16ZF` col G is blank for those rows, run Phase 2A `Sync Pages` first so we can get each student's `PAGE ID` from V2 `STUDENTS`! We never write `PAGE ID` back into `16ZF` col G)." : 
    "Applied to Blogger via `PUT ?publish=false` (body `{title, content}` only — `url` was never sent so the slug is unchanged!) on **" + c.updated + "** pages. `page.url` was verified via `getPage` afterwards! Across all updates: **`SINCE` / `DATE OF MEMBERSHIP` / `VALID UNTIL` dates were NOT touched** (only the **Blog Dates** tab changes those), **and the logo (`5L3LOXc.png` when `LOGO_URL` is blank) is never replaced!**";

  var mjItemMsg = (grp.items || []).filter(function (x) { return x.maryJoySpecial; })[0];
  if (mjItemMsg && isPreview) {
    var mjHasStMatch = mjItemMsg.stuRow > 1;
    msg += "\n\n**Mary Joy (`16ZF` row 29 — `" + mjItemMsg.fullName + "` / PAGE ID `" + mjItemMsg.pageId + "`):** You have two choices in the name-source radio buttons above in Control Center: " +
      (mjHasStMatch ? ("• **Default (Clean Registration / STUDENTS name)** = `" + mjItemMsg.fullName + "` (from their registration) · • **Or use `16ZF` column A name** = `" + mjItemMsg.sourceLabelName + "`. ") : "• This page (`7503347554170772155`) has no exact cert match in `STUDENTS`, so the `16ZF` name (`" + mjItemMsg.fullName + "`) will be used. ") +
      "Right now the inner `NAME:` on the page says `" + "MAXENE FLOR O. ABOBO" + "` — if `Clean inner NAME` is ticked, it will be replaced with the chosen student name. `SINCE`/`VALID UNTIL` and the logo (`5L3LOXc`) are never changed here! Her registration 2X2 photo (`photoStu2x2`) is **NOT** added unless you tick the `allowStuPhotoFallback` checkbox or provide a `photoFolderUrl`!";
  }
  if (src === "16ZF") {
    msg += "\n\nSource: **`16ZF` (`NEW BLOGGER UPDATE`, tab `" + sVal(m, "UPDATES_SOURCE_TAB", "Sheet1") + "`) — 100% READ-ONLY!** Scope program = **`" + grp.wantProg + "`** (from `ACTIVE_PROGRAM` in SETTINGS or your dropdown). Rows with a blank `NAME` (e.g. row 30 `26CA60D0994` for CAS) were **skipped**: " + grp.skippedNoName.length + ". Rows skipped because they belong to another program (e.g. `CAS` on other rows): " + grp.skippedProgram.length + ".";
    msg += "\n• `PAGE ID`s taken directly from `16ZF` col G: " + (grp.sourceStats.pageIdFrom16zf || 0) + " · `PAGE ID`s found from V2 `STUDENTS` (read-only use — **never written back to `16ZF`**): " + (grp.sourceStats.pageIdFromStudents || 0) + " · Missing `PAGE ID` (no match found): " + (grp.sourceStats.missingPageId || 0);
  }
  if (o.cleanInnerName !== false) {
    msg += "\n• `Clean inner NAME:` is **ON** (sets the inner `NAME:` line on the page to the `" + (grp.items[0] ? "clean student name" : "name") + "` — fixing pages whose inner name is wrong, such as `mary-joy-escala-csa.html` containing `MAXENE FLOR O. ABOBO`!). It never changes `SINCE` or `VALID UNTIL` dates.";
  }

  var skipDetail = [];
  grp.skippedNoName.slice(0, 6).forEach(function (s) { skipDetail.push([s, "16ZF skipped row"]); });
  grp.skippedProgram.slice(0, 8).forEach(function (s) { skipDetail.push([s, "Other program on 16ZF (e.g. CAS) skipped by ACTIVE_PROGRAM scope"]); });
  if (!isPreview) {
    logRow(p.by || "phase4", "APPLY BLOGGER UPDATES", "source=" + src + " — updated=" + c.updated + ", unchanged=" + c.unchanged + ", skipped=" + c.skip + ", errors=" + c.err + ". Dates not touched.");
    flushLogs();
  }

  return {
    ok: true, mode: isPreview ? "preview" : "done", done: true, dryRun: isPreview,
    title: isPreview ? ("Preview Blogger Updates — DONE (source: " + src + ")") : ("Apply Blogger Updates — DONE (" + c.updated + " updated)"),
    summary: isPreview ? { willUpdate: c.will, alreadyNoChange: c.unchanged, cannotUpdateOrSkipped: c.skip, errorsInPreview: c.err, skippedBlankNameOn16zf: grp.skippedNoName.length, skippedOtherProgramOn16zf: grp.skippedProgram.length } : { updated: c.updated, unchanged: c.unchanged, skipped: c.skip, errors: c.err },
    message: msg,
    columns: ["Student", "PAGE ID", "Status", "Fields that changed/will change", "Details & notes (SINCE/VALID UNTIL never touched)", "Live URL (`page.url` verified)"], rows: sample,
    extraColumns: skipDetail.length ? ["Skipped row detail", "Reason"] : [], extraRows: skipDetail,
    links: [{ label: "Open V2 `STUDENTS` tab", url: v2TabUrl("STUDENTS") }].concat(src === "BLOG UPDATES" ? [{ label: "Open V2 `BLOG UPDATES` tab", url: v2TabUrl("BLOG UPDATES") }] : [])
  };
}

function driveFolderIdOf(s) {
  var raw = text(s);
  if (!raw) return "";
  var m = /\/folders\/([A-Za-z0-9_-]{10,})/i.exec(raw) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(raw);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{15,}$/.test(raw) ? raw : "";
}
