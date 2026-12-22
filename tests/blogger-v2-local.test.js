/* Tests for `api/_bv2_local.js` + the local-action branch in `api/blogger-v2.js` — writes DIRECTLY
   into the Blogger Auto V2 workbook (`1xaW06...`) via Google Sheets REST API (NO Apps Script `Code.gs` change):

   • Name parsing (`FIRST NAME` `"MAXENE FLOR O."` with MI inside first name, Moodle `"Mirabueno,Joana Marie O."`,
     `GROUPS` like `CFAS BATCH` without a number, group code beats fallback dropdown).
   • `SOURCE` registration enrichment (2X2/course/school/consent/signature pulled from SOURCE;
     signature only to `STUDENTS` col N — never into remarks).
   • Template saving touches ONLY `EMAIL TEMPLATE` `B:C` (`SUBJECT`/`BODY`); `CFAS`/`QB&XA` never invented.
   • Fake `[...]` tokens (`[Student Name]` -> `[Name]`, `[Fee Amount]` -> write `P350`/`P1,000` directly) blocked with 0 writes.
   • `previewExamList` = ZERO writes, auto-picks `-EXAMLIST` (never `PASSED`/`QUIZ`/`RANK` tabs).
   • `applyExamList` requires exact `previewHash`, preserves existing `STUDENTS` `R:AF` (`PAGE ID`, `RESULT`, `CERT NO.`),
     `PROGRAM` `CERT NUMBER` (col E) & manual F–G, `FOR POSTER` `RESULT` (col Q), `SCHEDULE` `EXTENDED DATE` (col G) —
     and NEVER writes to external spreadsheets.
   • `reapplyExamList` restores uploaded `GROUPS` into V2 `PROGRAM` col D.
   • Route `api/blogger-v2.js` handles the 7 local actions with `requireAdmin(..., "bloggerv2")` and works
     even without `BLOGGER_V2_GAS_URL` / `BLOGGER_V2_GAS_TOKEN` (while GAS actions still need env).

   Run with:  node --test tests/blogger-v2-local.test.js */
"use strict";

const { test, after, before } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { Readable } = require("node:stream");

const ROOT = path.join(__dirname, "..");
const localMod = require(path.join(ROOT, "api/_bv2_local.js"));
const google = require(path.join(ROOT, "api/_google.js"));
const { writeXlsx } = require(path.join(ROOT, "api/_xlsx.js"));

const V2_ID = localMod.V2_SS_ID;
const EXT_SRC_ID = "1Yzru0MOCKEXTERNALREADONLY0000000000000";
const EXT_MASTER_ID = "18RkMOCKMASTERREADONLY000000000000000";

function colIdx(letters) {
  let n = 0;
  for (const ch of String(letters)) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function parseRangeFull(a1Full) {
  const s = String(a1Full || "");
  const bang = s.lastIndexOf("!");
  let tab = "", rng = s;
  if (bang >= 0) {
    tab = s.slice(0, bang).replace(/^'/, "").replace(/'$/, "").replace(/''/g, "'");
    rng = s.slice(bang + 1);
  }
  const parts = rng.split(":");
  const m1 = /^([A-Z]+)(\d+)?$/.exec(parts[0]);
  const startCol = m1 ? colIdx(m1[1]) : 0;
  const startRow = m1 && m1[2] ? Number(m1[2]) : 1;
  let endCol = startCol, endRow = startRow;
  if (parts.length > 1) {
    const m2 = /^([A-Z]+)(\d+)?$/.exec(parts[1]);
    if (m2) {
      endCol = m2[1] ? colIdx(m2[1]) : startCol;
      endRow = m2[2] ? Number(m2[2]) : null; // open-ended `A1:AG`
    } else { endRow = null; }
  }
  return { tab, startCol, startRow, endCol, endRow };
}

function makeFixtureStore() {
  const tabs = {};
  const props = [];
  let nextSheetId = 100;

  function setSheet(title, rows, gridOpts) {
    tabs[title] = (rows || []).map(r => (r || []).slice());
    const ex = props.find(p => p.title === title);
    if (ex) return ex;
    const p = {
      sheetId: nextSheetId++,
      title: title,
      index: props.length,
      hidden: false,
      gridProperties: Object.assign({ rowCount: 1000, columnCount: 40 }, gridOpts || {})
    };
    props.push(p);
    return p;
  }

  setSheet("SETTINGS", [["KEY", "VALUE"], ["ACTIVE_PROGRAM", "CSA"], ["ACTIVE_BATCH", "CAS BATCH"], ["INTAKE_SOURCE_ID", EXT_SRC_ID], ["INTAKE_MASTER_ID", EXT_MASTER_ID]]);
  setSheet("SCHOOLS", [["SCHOOL", "ADDRESS"], ["Isabela State University", "Cauayan City, Isabela"]]);
  setSheet("COURSES", [["COURSE"], ["BS in Accountancy"]]);
  setSheet("maps", [["KIND", "RAW VALUE", "SUGGESTED OFFICIAL", "SCORE", "STATUS", "APPROVED VALUE"]]);

  // V2 `SOURCE` mirror (30 cols; header in row 1; col B = Email, E/F/G = First/Middle/Last, O = 2X2, P = consent, Y = signature):
  const srcMax = new Array(30).fill("");
  srcMax[1] = "maxene@example.com"; srcMax[2] = "Cost Accounting Specialist";
  srcMax[4] = "MAXENE FLOR O."; srcMax[6] = "ABOBO"; srcMax[7] = "Licensed Professional Teacher";
  srcMax[8] = "BS in Accountancy"; srcMax[9] = "Isabela State University"; srcMax[10] = "Cauayan City, Isabela";
  srcMax[14] = "https://drive.google.com/open?id=PHOTO2X2_MAXENE"; srcMax[15] = "YES"; srcMax[24] = "https://drive.google.com/open?id=SIG_URL_MAXENE";
  const srcJo = new Array(30).fill("");
  srcJo[1] = "joana@example.com"; srcJo[2] = "National Certified Bookkeeper";
  srcJo[4] = "JOANA MARIE"; srcJo[6] = "MIRABUENO"; srcJo[7] = "Bachelor's Degree";
  srcJo[8] = "BS in Accountancy"; srcJo[9] = "Isabela State University"; srcJo[10] = "Cauayan City, Isabela";
  srcJo[14] = "https://drive.google.com/open?id=PHOTO2X2_JOANA"; srcJo[15] = "YES"; srcJo[24] = "https://drive.google.com/open?id=SIG_URL_JOANA";
  setSheet("SOURCE", [["Timestamp", "Email Address", "Certification Programs"], ...[srcMax, srcJo]]);

  // STUDENTS (33 cols): row 2 = EXISTING student with protected fields in R:AF!
  const stHdr = ["EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "PROGRAM", "BATCH", "EXAM DATE", "ELIGIBILITY", "COURSE", "SCHOOL", "ADDRESS", "2X2", "SIGNATURE", "CONSENT", "REMARKS", "TITLE NAME", "PAGE ID", "PAGE STATUS", "LIVE URL", "QR LINK", "QR FILE ID", "QR STATUS", "QR PAGE URL", "RESULT", "GRADE", "CERT NO.", "RESULT AT", "NAME DIFFERENCE", "EMAIL STATUS", "EMAIL AT", "POSTER LINK", "LAST UPDATED"];
  const stExist = new Array(33).fill("");
  stExist[0] = "joana@example.com"; stExist[1] = "JOANA MARIE"; stExist[2] = "O"; stExist[3] = "MIRABUENO"; stExist[4] = "JOANA MARIE O. MIRABUENO";
  stExist[5] = "NCB"; stExist[6] = "NCB BATCH 155"; stExist[7] = "March 1, 2027"; stExist[16] = "JOANA MARIE O. MIRABUENO, NCB";
  stExist[17] = "987654321098"; stExist[18] = "Published"; stExist[19] = "https://acti-passers.com/p/joana-mirabueno.html"; stExist[20] = "https://drive.google.com/qr.png";
  stExist[24] = "PASSED"; stExist[25] = "91"; stExist[26] = "26NB18D0999"; stExist[29] = "SENT";
  setSheet("STUDENTS", [stHdr, stExist]);

  // PROGRAM mirror (7 cols): row 2 has GROUPS `CAS BATCH` and CERT NUMBER + manual photo!
  setSheet("PROGRAM", [
    ["FIRST NAME", "LAST NAME", "EMAIL ADDRESS", "GROUPS", "CERT NUMBER", "MANUAL 2X2", "MANUAL SIGNATURE"],
    ["JOANA MARIE", "MIRABUENO", "joana@example.com", "CAS BATCH", "26CB99D0001", "https://manual-photo.example.com/p.png", "https://manual-sig.example.com/s.png"]
  ]);

  // FOR POSTER (17 cols): row 2 has manual RESULT in col Q (index 16)!
  const fpExist = ["joana@example.com", "JOANA MARIE O.", "", "MIRABUENO", "JOANA MARIE O. MIRABUENO", "", "", "", "", "", "", "KEEP MY REMARK", "CAS", "CAS BATCH", "", "", "PASSED"];
  setSheet("FOR POSTER", [["SOURCE EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "ELIGIBILITY", "COURSE", "SCHOOL", "ADDRESS", "2X2", "CONSENT", "REMARKS", "PROGRAM", "BATCH", "EXAM DATE", "WEEK", "RESULT"], fpExist]);

  // SCHEDULE (9 cols): row 2 has `EXTENDED DATE` col G = index 6!
  setSheet("SCHEDULE", [
    ["PROGRAM CODE", "PROGRAM", "BATCH", "REGISTRATION UNTIL", "REVIEW PERIOD", "EXAM DATE", "EXTENDED DATE", "NOTE", "EXTENDED BY"],
    ["CAS", "Cost Accounting Specialist", "CAS BATCH", "", "", "February 10, 2027", "February 20, 2027", "Keep note", ""]
  ]);

  // Email setup tabs:
  setSheet("EMAIL TEMPLATE", [
    ["RESULT", "SUBJECT", "BODY"],
    ["PASSED", "Old Passed Subj", "Old Passed Body [Name]"],
    ["FAILED", "Old Failed Subj", "Old Failed Body [Name]"]
  ]);
  setSheet("EMAIL PROGRAMS", [
    ["PROGRAM", "PROGRAM NAME", "EXAM NAME", "DESIGNATION", "INSTITUTE", "FORMS LINK", "MEMBERSHIP EMAIL", "APPLICATION SUBJECT", "FB GROUP LINK"],
    ["CSA", "Certified Accounting System Auditor", "CSA Exam", "Certified Accounting System Auditor", "NCBI", "https://forms.gle/csa-real", "csa@example.com", "Membership Application", "https://fb.example.com/csa"],
    ["CFAS", "", "", "", "", "", "", "", ""],
    ["QB&XA", "", "", "", "", "", "", "", ""]
  ]);
  setSheet("EMAIL INSTITUTES", [
    ["INSTITUTE", "INSTITUTE NAME", "BANK NAME", "ACCOUNT NAME", "ACCOUNT NUMBER"],
    ["NCBI", "National Bookkeepers Institute", "BDO", "NCBI Inc", "00123"],
    ["IAT", "Institute of Accounting Technicians", "BPI", "IAT Inc", "00456"],
    ["IBPTP", "IBPTP", "Metrobank", "IBPTP", "00789"],
    ["ACIAS", "ACIAS", "PNB", "ACIAS", "00011"],
    ["CAIP", "CAIP", "UnionBank", "CAIP", "00022"]
  ]);

  const extSrcOnlyRow = new Array(30).fill("");
  extSrcOnlyRow[1] = "external-only@example.com"; extSrcOnlyRow[2] = "Certified Internal Audit Specialist";
  extSrcOnlyRow[4] = "EXTERNAL"; extSrcOnlyRow[6] = "READONLYPERSON"; extSrcOnlyRow[7] = "Licensed Professional Teacher";
  extSrcOnlyRow[8] = "BS in Accountancy"; extSrcOnlyRow[9] = "Isabela State University"; extSrcOnlyRow[10] = "Cauayan City";
  extSrcOnlyRow[14] = "https://drive.google.com/open?id=EXT_ONLY_2X2"; extSrcOnlyRow[15] = "YES";
  const extTabs = {
    [EXT_SRC_ID]: {
      SOURCE: [
        ["Timestamp", "Email Address", "Certification Programs"],
        ["YELLOW HIGHLIGHT legend row — not an email", "LEGEND", ""],
        extSrcOnlyRow
      ]
    }
  };

  return { tabs, props, extTabs, setSheet };
}

function startMockSheetsServer(store) {
  const log = { gets: [], valueWrites: [], gridWrites: [], externalWrites: [], authHeaders: new Set(), requestsCount: 0 };
  const server = http.createServer((req, res) => {
    log.requestsCount++;
    const chunks = [];
    req.on("data", c => chunks.push(c));
    req.on("end", () => {
      const bodyRaw = Buffer.concat(chunks).toString("utf8");
      let body = null;
      try { body = bodyRaw ? JSON.parse(bodyRaw) : null; } catch (_) { body = bodyRaw; }
      log.authHeaders.add(String(req.headers.authorization || ""));
      const u = new URL(req.url, "http://127.0.0.1");
      const m = /^\/v4\/spreadsheets\/([^/:]+)(.*)$/.exec(u.pathname);
      function send(code, obj) {
        res.writeHead(code, { "Content-Type": "application/json" });
        res.end(JSON.stringify(obj));
      }
      if (!m) return send(404, { error: { message: "Not found: " + u.pathname } });
      const ssId = decodeURIComponent(m[1]), tail = m[2];

      const isWrite = req.method !== "GET";
      if (isWrite && ssId !== V2_ID) {
        log.externalWrites.push({ method: req.method, ssId, tail, body });
        return send(403, { error: { message: "Mock server forbids any write on external spreadsheet!" } });
      }

      if (req.method === "GET" && tail === "") {
        return send(200, { spreadsheetId: ssId, sheets: store.props.map(p => Object.assign({}, p)) });
      }
      if (req.method === "GET" && tail.startsWith("/values/")) {
        const a1Full = decodeURIComponent(tail.slice("/values/".length));
        log.gets.push({ ssId, a1Full });
        const info = parseRangeFull(a1Full);
        const arr = (ssId === V2_ID ? store.tabs[info.tab] : ((store.extTabs[ssId] || {})[info.tab])) || [];
        const lastR = info.endRow === null ? arr.length : info.endRow;
        const rows = [];
        for (let r = info.startRow; r <= lastR; r++) {
          const src = arr[r - 1] || [];
          const out = [];
          for (let c = info.startCol; c <= info.endCol; c++) out.push(src[c] !== undefined && src[c] !== null ? String(src[c]) : "");
          while (out.length && out[out.length - 1] === "") out.pop();
          rows.push(out);
        }
        while (rows.length && rows[rows.length - 1].length === 0) rows.pop();
        return send(200, { range: a1Full, values: rows });
      }
      if (req.method === "POST" && tail === "/values:batchUpdate") {
        log.valueWrites.push({ ssId, body, ranges: (body.data || []).map(d => d.range) });
        for (const d of (body.data || [])) {
          const info = parseRangeFull(d.range);
          const arr = store.tabs[info.tab] || (store.tabs[info.tab] = []);
          (d.values || []).forEach((rowVals, rOff) => {
            const rIdx = info.startRow - 1 + rOff;
            if (!arr[rIdx]) arr[rIdx] = [];
            (rowVals || []).forEach((val, cOff) => {
              arr[rIdx][info.startCol + cOff] = val === undefined || val === null ? "" : String(val);
            });
          });
        }
        return send(200, { spreadsheetId: ssId, totalUpdatedCells: 1 });
      }
      if (req.method === "POST" && tail === ":batchUpdate") {
        log.gridWrites.push({ ssId, requests: (body && body.requests) || [] });
        for (const r of (body && body.requests || [])) {
          if (r.addSheet) {
            const p = r.addSheet.properties || {};
            store.props.push({
              sheetId: 9000 + store.props.length, title: p.title, index: store.props.length, hidden: !!p.hidden,
              gridProperties: Object.assign({ rowCount: 2000, columnCount: 12 }, p.gridProperties || {})
            });
            if (!store.tabs[p.title]) store.tabs[p.title] = [];
          } else if (r.updateSheetProperties) {
            const prop = store.props.find(p => p.sheetId === r.updateSheetProperties.properties.sheetId);
            if (prop) Object.assign(prop.gridProperties, r.updateSheetProperties.properties.gridProperties || {});
          }
        }
        return send(200, { replies: [] });
      }
      return send(400, { error: { message: "Unhandled mock route: " + req.method + " " + tail } });
    });
  });
  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => {
      const url = "http://127.0.0.1:" + server.address().port;
      resolve({ server, url, log });
    });
  });
}

let mockCtx = null;
let origGoogle = {};
const origEnv = {};

before(async () => {
  origGoogle = {
    sheetsBase: google.sheetsBase,
    getUserAccessToken: google.getUserAccessToken,
    getAccessToken: google.getAccessToken,
    bloggerClient: google.bloggerClient
  };
  origEnv.BLOGGER_ALLOW_SERVICE_ACCOUNT = process.env.BLOGGER_ALLOW_SERVICE_ACCOUNT;
  const store = makeFixtureStore();
  const srv = await startMockSheetsServer(store);
  mockCtx = { store, ...srv };
  google.sheetsBase = srv.url;
  google.bloggerClient = () => ({ mockOauthClient: true });
  google.getUserAccessToken = async () => "mock-user-oauth-token";
  google.getAccessToken = async () => "mock-sa-token";
  process.env.BLOGGER_ALLOW_SERVICE_ACCOUNT = "1";
});

after(async () => {
  google.sheetsBase = origGoogle.sheetsBase;
  google.getUserAccessToken = origGoogle.getUserAccessToken;
  google.getAccessToken = origGoogle.getAccessToken;
  google.bloggerClient = origGoogle.bloggerClient;
  if (origEnv.BLOGGER_ALLOW_SERVICE_ACCOUNT === undefined) delete process.env.BLOGGER_ALLOW_SERVICE_ACCOUNT;
  else process.env.BLOGGER_ALLOW_SERVICE_ACCOUNT = origEnv.BLOGGER_ALLOW_SERVICE_ACCOUNT;
  if (mockCtx && mockCtx.server) await new Promise(r => mockCtx.server.close(r));
});

function resetLog() {
  const l = mockCtx.log;
  l.gets.length = 0; l.valueWrites.length = 0; l.gridWrites.length = 0; l.externalWrites.length = 0; l.authHeaders.clear();
}

function cellAt(tab, row1, col0) {
  const arr = mockCtx.store.tabs[tab] || [];
  const r = arr[row1 - 1] || [];
  return r[col0] === undefined ? "" : r[col0];
}

// ---------------- Pure tests (run without touching mock network, still fine inside same file) ----------------

test("Pure `-EXAMLIST` parser: `FIRST NAME` = `MAXENE FLOR O.` → STUDENTS `MAXENE FLOR` / `O`, poster `MAXENE FLOR O.`, `midPoster` `''`", () => {
  const p = localMod.parseRowsToRawItems([
    ["FIRST NAME", "LAST NAME", "EMAIL ADDRESS", "GROUPS"],
    ["MAXENE FLOR O.", "ABOBO", "maxene@example.com", "CFAS BATCH 02"],
    ["JUAN", "DELA CRUZ", "juan@example.com", "CAS BATCH"]
  ], "NCB");
  const en = localMod.buildEnrichedItems(p.items, { defaultProgram: "NCB" });
  const a = en.items[0];
  assert.equal(a.firstName, "MAXENE FLOR");
  assert.equal(a.middleForSt, "O", "STUDENTS middleName = O so `sToRow` recomputes `MAXENE FLOR O. ABOBO`");
  assert.equal(a.lastName, "ABOBO");
  assert.equal(a.fullName, "MAXENE FLOR O. ABOBO");
  assert.equal(a.titleName, "MAXENE FLOR O. ABOBO, CFAS");
  assert.equal(a.posterFirst, "MAXENE FLOR O.");
  assert.equal(a.midPoster, "", "single-letter initial not duplicated in FOR POSTER col C");
  assert.equal(a.code, "CFAS", "`GROUPS` code CFAS wins over dropdown fallback `NCB`");
  assert.equal(a.group, "CFAS BATCH 02");
  assert.equal(en.items[1].group, "CAS BATCH", "`GROUPS` without batch number preserved");
  assert.equal(en.items[1].code, "CAS");
});

test("Pure Moodle comma name `\"Mirabueno,Joana Marie O.\"` → JOANA MARIE / O / MIRABUENO with `GROUPS` fill", () => {
  const p = localMod.parseRowsToRawItems([
    ["Name", "Email address"],
    ["Mirabueno,Joana Marie O.", "joana@example.com"]
  ], "NCB", "NCB BATCH 155", "2027-03-15");
  const en = localMod.buildEnrichedItems(p.items, { defaultProgram: "NCB", defaultBatch: "NCB BATCH 155", defaultExamDate: "2027-03-15" });
  const it = en.items[0];
  assert.equal(it.firstName, "JOANA MARIE");
  assert.equal(it.middleForSt, "O");
  assert.equal(it.lastName, "MIRABUENO");
  assert.equal(it.fullName, "JOANA MARIE O. MIRABUENO");
  assert.equal(it.posterFirst, "JOANA MARIE O.");
  assert.equal(it.code, "NCB");
  assert.equal(it.group, "NCB BATCH 155");
  assert.equal(it.examDate, "March 15, 2027");
});

test("Signature URL from `SOURCE` col Y goes ONLY to `signature` (STUDENTS col N), never into remarks; `DONT POST` preserved", () => {
  const srcRow = new Array(30).fill("");
  srcRow[1] = "d@example.com"; srcRow[4] = "DELIA"; srcRow[6] = "SANTOS";
  srcRow[14] = "https://drive.google.com/open?id=PH_1"; srcRow[15] = "DONT POST"; srcRow[24] = "https://drive.google.com/open?id=SIG_SECRET_99";
  const sr = localMod.parseSrcRow(srcRow, 1);
  const en = localMod.buildEnrichedItems(
    localMod.parseRowsToRawItems([["FIRST NAME", "LAST NAME", "GROUPS"], ["DELIA", "SANTOS", "CSA BATCH 20"]]).items,
    { srcIndex: localMod.buildSourceIndexes([sr]) }
  );
  const it = en.items[0];
  assert.equal(it.signature, "https://drive.google.com/open?id=SIG_SECRET_99");
  assert.equal(it.photo, "https://drive.google.com/open?id=PH_1");
  assert.ok(!it.studentRemarks.includes("SIG_SECRET_99") && !it.studentRemarks.includes("drive.google"), "no signature URL in STUDENTS remarks");
  assert.ok(!it.posterRemarks.includes("SIG_SECRET_99") && !it.posterRemarks.includes("drive.google"), "no signature URL in poster remarks");
  assert.ok(it.studentRemarks.indexOf("DONT POST") >= 0, "DONT POST kept in remarks");
});

// ---------------- Live local HTTP mock tests for email actions ----------------

test("`emailSetupRead` returns real V2 sheets data (PASSED/FAILED, programs incl CFAS & QB&XA, 5 institutes, 18 placeholders)", async () => {
  resetLog();
  const res = await localMod.LOCAL_ACTIONS.emailSetupRead({});
  assert.equal(res.ok, true);
  assert.equal(res.spreadsheetId, V2_ID);
  assert.equal(res.templates.PASSED.subject, "Old Passed Subj");
  assert.equal(res.templates.FAILED.body, "Old Failed Body [Name]");
  assert.ok(res.programs.some(p => p.program === "CFAS"));
  assert.ok(res.programs.some(p => p.program === "QB&XA"));
  assert.equal(res.institutes.length, 5);
  assert.equal(res.placeholders.length, 18);
  assert.equal(mockCtx.log.valueWrites.length, 0, "read-only action writes nothing");
  assert.equal(res.programReadiness.find(p => p.program === "CFAS").readyForEmails, false, "CFAS shown as not ready yet until user fills details");
});

test("`emailTemplateSave` writes ONLY `EMAIL TEMPLATE` `B:C` (`SUBJECT`, `BODY`) and verifies by read-back", async () => {
  resetLog();
  const res = await localMod.LOCAL_ACTIONS.emailTemplateSave({
    passed: { subject: "Congratulations, [First Name]! Result for [Program]", body: "Hi [Name],\nYou passed [Exam Name] on [Exam Date]. Grade: [Grade].\nResult: [Result]" },
    failed: { subject: "Exam Result Update — [Program]", body: "Dear [Name],\nPlease settle the retake fee of P350 directly.\nSee [Forms Link] or [FB Group]" }
  });
  assert.equal(res.ok, true, "save ok: " + (res.error || ""));
  assert.equal(res.verified, true, "verified by re-reading sheet cells");
  assert.ok(mockCtx.log.valueWrites.length >= 1);
  for (const w of mockCtx.log.valueWrites) {
    assert.equal(w.ssId, V2_ID, "writes ONLY to V2 workbook");
    for (const r of w.ranges) {
      assert.match(r, /^'EMAIL TEMPLATE'![BC]\d+(?::[BC]\d+)?$/, "range `" + r + "` touches ONLY `EMAIL TEMPLATE` B/C (never col A label, never other tabs)");
    }
  }
  assert.equal(cellAt("EMAIL TEMPLATE", 2, 0), "PASSED", "col A label `PASSED` unchanged");
  assert.equal(cellAt("EMAIL TEMPLATE", 3, 0), "FAILED", "col A label `FAILED` unchanged");
  assert.equal(cellAt("EMAIL TEMPLATE", 2, 1), "Congratulations, [First Name]! Result for [Program]");
  assert.ok(cellAt("EMAIL TEMPLATE", 2, 2).includes("[Name]"));
  assert.equal(cellAt("EMAIL TEMPLATE", 3, 1), "Exam Result Update — [Program]");
  assert.equal(mockCtx.log.externalWrites.length, 0);
  assert.ok([...mockCtx.log.authHeaders].some(h => h.includes("mock-user-oauth-token")), "user OAuth token (`management@actinst.com`) used");
});

test("`emailTemplateSave` rejects `[Student Name]` and `[Fee Amount]` BEFORE any write, with `[Name]` and `P350` hints", async () => {
  resetLog();
  const res = await localMod.LOCAL_ACTIONS.emailTemplateSave({
    passed: { subject: "Congrats [Student Name]", body: "Pay [Fee Amount] today." },
    failed: { subject: "Fail", body: "Retake fee: [Fee Amount]" }
  });
  assert.equal(res.ok, false);
  assert.match(res.error, /Student Name/);
  assert.match(res.error, /\[Name\]/);
  assert.match(res.error, /Fee Amount/);
  assert.match(res.error, /P350|P1,000/);
  assert.equal(mockCtx.log.valueWrites.length, 0, "ZERO sheet writes when placeholder validation fails");
});

test("`emailProgramSave` saves `CFAS` (and leaves blank values blank — never invents values) into V2 `EMAIL PROGRAMS` only", async () => {
  resetLog();
  // Without any invented defaults: when user only supplies `examName` on a fresh program, others stay empty:
  const partial = await localMod.LOCAL_ACTIONS.emailProgramSave({ program: { program: "QB&XA", examName: "QB&XA Certification Exam" } });
  assert.equal(partial.ok, true);
  assert.equal(partial.program.programName, "", "programName NOT invented by server!");
  assert.equal(partial.program.designation, "", "designation NOT invented by server!");

  resetLog();
  const full = await localMod.LOCAL_ACTIONS.emailProgramSave({
    program: {
      program: "CFAS", programName: "User Typed CFAS Name", examName: "CFAS Official Exam", designation: "Certified Fundamental Accounting Specialist",
      institute: "IAT", formsLink: "https://forms.gle/real-cfas", membershipEmail: "membership@example.com",
      applicationSubject: "CFAS Membership", fbGroupLink: "https://fb.example.com/cfas-group"
    }
  });
  assert.equal(full.ok, true);
  assert.ok(mockCtx.log.valueWrites.every(w => w.ssId === V2_ID && w.ranges.every(r => r.startsWith("'EMAIL PROGRAMS'!"))), "writes ONLY `EMAIL PROGRAMS`");
  const cfasRow = mockCtx.store.tabs["EMAIL PROGRAMS"].find(r => r[0] === "CFAS");
  assert.equal(cfasRow[1], "User Typed CFAS Name");
  assert.equal(cfasRow[5], "https://forms.gle/real-cfas");
  assert.equal(mockCtx.log.externalWrites.length, 0);
});

test("`emailInstituteSave` saves bank details as plain text (`@` number format) into V2 `EMAIL INSTITUTES` only", async () => {
  resetLog();
  const res = await localMod.LOCAL_ACTIONS.emailInstituteSave({
    institute: { institute: "CAIP", instituteName: "CAIP Institute Real", bankName: "Landbank", accountName: "CAIP Foundation", accountNumber: "001234567890" }
  });
  assert.equal(res.ok, true);
  assert.equal(res.institute.accountNumber, "001234567890", "leading zeros preserved as string");
  assert.ok(mockCtx.log.valueWrites.every(w => w.ssId === V2_ID && w.ranges.every(r => r.startsWith("'EMAIL INSTITUTES'!"))), "writes ONLY `EMAIL INSTITUTES`");
  const allGridReqs = mockCtx.log.gridWrites.flatMap(g => g.requests);
  assert.ok(allGridReqs.some(r => r.repeatCell && r.repeatCell.cell && r.repeatCell.cell.userEnteredFormat && r.repeatCell.cell.userEnteredFormat.numberFormat && r.repeatCell.cell.userEnteredFormat.numberFormat.type === "TEXT"), "ACCOUNT NUMBER formatted as TEXT `@`");
});

// ---------------- Examinee upload preview / apply / reapply tests ----------------

function buildExamXlsx() {
  return writeXlsx([
    { title: "PASSED", rows: [["Name", "Grade", "Result"], ["Someone Else", 95, "PASSED"], ["Another Passer", 92, "PASSED"]] },
    { title: "CFAS-EXAMLIST", rows: [
      ["FIRST NAME", "LAST NAME", "EMAIL ADDRESS", "GROUPS"],
      ["MAXENE FLOR O.", "ABOBO", "maxene@example.com", "CFAS BATCH 02"],
      ["JOANA MARIE O.", "MIRABUENO", "joana@example.com", "CAS BATCH"]
    ] },
    { title: "QUIZ 1", rows: [["Name", "Score"], ["Quiz Only Student", 44]] }
  ]);
}

test("`previewExamList` (.xlsx) auto-picks `-EXAMLIST` (NOT `PASSED`/`QUIZ` tabs), pulls `SOURCE` details, makes ZERO writes", async () => {
  resetLog();
  const b64 = buildExamXlsx().toString("base64");
  const res = await localMod.LOCAL_ACTIONS.previewExamList({
    file: { filename: "ACTI-CAS-EXAMLIST.xlsx", base64: b64 },
    program: "CFAS" // fallback — GROUPS codes (CFAS and CAS) must win per row!
  });
  assert.equal(res.ok, true, "preview ok: " + (res.error || ""));
  assert.equal(res.mode, "preview");
  assert.equal(res.sheetName, "CFAS-EXAMLIST", "auto-picked `-EXAMLIST` tab, not PASSED/QUIZ");
  assert.equal(res.summary.totalRows, 2, "2 examinees from EXAMLIST, not 3 rows from PASSED/QUIZ");
  assert.equal(res.summary.matchedInRegistration, 2, "both matched in V2 SOURCE registration!");
  assert.equal(res.summary.missing2x2, 0, "2X2 photos pulled from SOURCE so nobody is missing 2X2");
  assert.equal(res.summary.missingConsent, 0);
  assert.ok(res.previewHash && /^[0-9a-f]{64}$/.test(res.previewHash), "returns 64-char sha256 previewHash lock");
  assert.equal(res.canApply, true);
  assert.equal(mockCtx.log.valueWrites.length, 0, "PREVIEW MAKES ZERO SHEET WRITES!");
  assert.equal(mockCtx.log.gridWrites.length, 0, "PREVIEW MAKES ZERO GRID WRITES!");
  assert.equal(mockCtx.log.externalWrites.length, 0);
});

test("`applyExamList` refuses missing or mismatched `previewHash` (and refuses changed inputs) with ZERO writes", async () => {
  resetLog();
  const fileObj = { filename: "ACTI-CAS-EXAMLIST.xlsx", base64: buildExamXlsx().toString("base64") };
  const rNo = await localMod.LOCAL_ACTIONS.applyExamList({ file: fileObj });
  assert.equal(rNo.ok, false);
  assert.equal(rNo.needsPreview, true);

  const prev = await localMod.LOCAL_ACTIONS.previewExamList({ file: fileObj, examDate: "2027-04-10" });
  assert.equal(prev.ok, true);
  // Change `batch` param after preview while sending the old previewHash:
  const rWrong = await localMod.LOCAL_ACTIONS.applyExamList({ file: fileObj, examDate: "2027-04-10", batch: "CHANGED BATCH 99", previewHash: prev.previewHash });
  assert.equal(rWrong.ok, false);
  assert.equal(rWrong.needsPreview, true);
  // Corrupt hash:
  const rFake = await localMod.LOCAL_ACTIONS.applyExamList({ file: fileObj, examDate: "2027-04-10", previewHash: "0".repeat(64) });
  assert.equal(rFake.ok, false);
  assert.equal(mockCtx.log.valueWrites.length, 0, "mismatched previewHash wrote NOTHING");
  assert.equal(mockCtx.log.gridWrites.length, 0, "mismatched previewHash did NO grid updates");
});

test("`applyExamList` with matching `previewHash` writes ONLY V2 `STUDENTS`/`PROGRAM`/`FOR POSTER`/`SCHEDULE`/`EXAM LIST UPLOADS` and PRESERVES protected columns", async () => {
  resetLog();
  const fileObj = { filename: "ACTI-CAS-EXAMLIST.xlsx", base64: buildExamXlsx().toString("base64") };
  // Upload Joana in CAS BATCH (existing row 2 has group `NCB BATCH 155` -> new group CAS BATCH added, and Maxene in CFAS BATCH 02):
  // Use file with GROUPS `CFAS BATCH 02` for both so both are brand-new students & CAS existing row untouched, plus a separate overlap file test below!
  const prev = await localMod.LOCAL_ACTIONS.previewExamList({ file: fileObj, examDate: "2027-04-10" });
  assert.equal(prev.ok, true);

  const ap = await localMod.LOCAL_ACTIONS.applyExamList({ file: fileObj, examDate: "2027-04-10", previewHash: prev.previewHash });
  assert.equal(ap.ok, true, "apply ok: " + (ap.error || ap.message || ""));
  assert.equal(mockCtx.log.externalWrites.length, 0, "ZERO external writes");

  // Verify writes were ONLY to allowed V2 tabs and allowed ranges:
  const writtenRanges = mockCtx.log.valueWrites.flatMap(w => w.ranges);
  assert.ok(writtenRanges.every(r => /^'(STUDENTS|PROGRAM|FOR POSTER|SCHEDULE|EXAM LIST UPLOADS)'!/.test(r)), "all ranges belong to approved V2 tabs: " + JSON.stringify(writtenRanges.filter(r => !/^'(STUDENTS|PROGRAM|FOR POSTER|SCHEDULE|EXAM LIST UPLOADS)'!/.test(r))));

  // STUDENTS new rows added with MAXENE FLOR / O and PAGE ID etc. protected on existing row 2:
  assert.equal(cellAt("STUDENTS", 2, 17), "987654321098", "existing STUDENTS row 2 PAGE ID untouched");
  assert.equal(cellAt("STUDENTS", 2, 24), "PASSED", "existing STUDENTS row 2 RESULT untouched");
  assert.equal(cellAt("STUDENTS", 2, 25), "91", "existing STUDENTS row 2 GRADE untouched");
  assert.equal(cellAt("STUDENTS", 2, 26), "26NB18D0999", "existing STUDENTS row 2 CERT NO. untouched");
  const stAll = mockCtx.store.tabs["STUDENTS"];
  const newMaxRow = stAll.find(r => r[4] === "MAXENE FLOR O. ABOBO");
  assert.ok(newMaxRow, "MAXENE FLOR O. ABOBO added to STUDENTS with exact fullName!");
  assert.equal(newMaxRow[1], "MAXENE FLOR");
  assert.equal(newMaxRow[2], "O");
  assert.equal(newMaxRow[5], "CFAS");
  assert.equal(newMaxRow[6], "CFAS BATCH 02");
  assert.equal(newMaxRow[12], "https://drive.google.com/open?id=PHOTO2X2_MAXENE", "2X2 from SOURCE stored in STUDENTS photo");
  assert.equal(newMaxRow[13], "https://drive.google.com/open?id=SIG_URL_MAXENE", "signature from SOURCE stored in STUDENTS col N (14th)");
  assert.ok(!String(newMaxRow[15]).includes("drive.google"), "signature never in STUDENTS remarks");

  // FOR POSTER col Q RESULT on existing row preserved:
  const fpAll = mockCtx.store.tabs["FOR POSTER"];
  const exFp = fpAll.find(r => r[4] === "JOANA MARIE O. MIRABUENO" && r[13] === "CAS BATCH");
  assert.equal(exFp[16], "PASSED", "existing FOR POSTER col Q `RESULT` preserved!");
  const fpWrites = writtenRanges.filter(r => r.startsWith("'FOR POSTER'!"));
  assert.ok(fpWrites.every(r => !/:[A-Z]*Q\d+$/.test(r.split(":")[1] || "") && !/^'FOR POSTER'!Q/.test(r)), "no single writes into FOR POSTER col Q (`" + fpWrites.join(", ") + "`)");

  // SCHEDULE exam date F updated while EXTENDED DATE (col G) preserved on existing row:
  const schAll = mockCtx.store.tabs["SCHEDULE"];
  assert.equal(cellAt("SCHEDULE", 2, 5), "April 10, 2027", "SCHEDULE EXAM DATE col F updated");
  assert.equal(cellAt("SCHEDULE", 2, 6), "February 20, 2027", "SCHEDULE EXTENDED DATE col G NEVER overwritten");
  assert.equal(schAll[1][7], "Keep note", "SCHEDULE NOTE preserved");

  // PROGRAM mirror GROUPS updated while CERT NUMBER and manual cols E-G preserved:
  const prAll = mockCtx.store.tabs["PROGRAM"];
  assert.equal(prAll[1][4], "26CB99D0001", "PROGRAM `CERT NUMBER` (col E) untouched");
  assert.equal(prAll[1][5], "https://manual-photo.example.com/p.png", "PROGRAM `MANUAL 2X2` (col F) untouched");
  assert.equal(prAll[1][6], "https://manual-sig.example.com/s.png", "PROGRAM `MANUAL SIGNATURE` (col G) untouched");
  assert.ok(prAll.some(r => r[3] === "CFAS BATCH 02"), "uploaded `CFAS BATCH 02` added to PROGRAM `GROUPS` col D!");

  // EXAM LIST UPLOADS persistence tab created with 10 cols:
  assert.ok(mockCtx.store.tabs["EXAM LIST UPLOADS"], "`EXAM LIST UPLOADS` tab created in V2");
  assert.equal(mockCtx.store.tabs["EXAM LIST UPLOADS"][0].length, 10, "10 columns in `EXAM LIST UPLOADS`");

  // reapplyExamList after simulated Sync SOURCE wiping uploaded GROUPS:
  // Simulate GAS `syncSource` mirroring `PROGRAM` from `18Rk` (which replaced PROGRAM with master rows only):
  mockCtx.store.setSheet("PROGRAM", [
    ["FIRST NAME", "LAST NAME", "EMAIL ADDRESS", "GROUPS", "CERT NUMBER", "MANUAL 2X2", "MANUAL SIGNATURE"],
    ["JUAN", "MASTER", "juan@example.com", "MASTER BATCH 01", "CERT_MASTER_1", "", ""]
  ]);
  resetLog();
  const reap = await localMod.LOCAL_ACTIONS.reapplyExamList({});
  assert.equal(reap.ok, true);
  assert.ok(reap.summary.reappliedCount >= 2, "reapplied stored uploaded examinees");
  const prAfter = mockCtx.store.tabs["PROGRAM"];
  assert.ok(prAfter.some(r => r[3] === "CFAS BATCH 02"), "`reapplyExamList` restored `CFAS BATCH 02` back into V2 `PROGRAM` col D after Sync!");
  assert.equal(prAfter[1][4], "CERT_MASTER_1", "master row `CERT NUMBER` untouched");
  assert.ok(mockCtx.log.valueWrites.every(w => w.ranges.every(r => r.startsWith("'PROGRAM'!"))), "`reapplyExamList` touches ONLY `PROGRAM` (`GROUPS`), never `STUDENTS` or `FOR POSTER`");
});

test("Overlapping existing `STUDENTS` row is updated only in `A:Q` + `AG` (PAGE ID / RESULT / GRADE / CERT NO. untouched)", async () => {
  resetLog();
  // Upload Joana with matching `NCB BATCH 155` (same group & full name as existing STUDENTS row 2 so matched in place):
  const csvText = "FIRST NAME,LAST NAME,EMAIL ADDRESS,GROUPS\r\nJOANA MARIE O.,MIRABUENO,joana@example.com,NCB BATCH 155\r\n";
  const fileObj = { filename: "update-joana.csv", base64: Buffer.from(csvText, "utf8").toString("base64") };
  const prev = await localMod.LOCAL_ACTIONS.previewExamList({ file: fileObj, examDate: "2027-06-01" });
  assert.equal(prev.ok, true);
  assert.equal(prev.summary.willUpdateStudents, 1, "preview recognizes existing STUDENTS row for update");
  const ap = await localMod.LOCAL_ACTIONS.applyExamList({ file: fileObj, examDate: "2027-06-01", previewHash: prev.previewHash });
  assert.equal(ap.ok, true, ap.error || "");
  const stWrites = mockCtx.log.valueWrites.flatMap(w => w.ranges).filter(r => r.startsWith("'STUDENTS'!"));
  assert.ok(stWrites.some(r => r === "'STUDENTS'!A2:Q2"), "wrote STUDENTS `A2:Q2`: got " + JSON.stringify(stWrites));
  assert.ok(stWrites.some(r => r === "'STUDENTS'!AG2"), "wrote STUDENTS `AG2` timestamp");
  assert.ok(stWrites.every(r => r === "'STUDENTS'!A2:Q2" || r === "'STUDENTS'!AG2"), "NEVER wrote into STUDENTS `R:AF` (`" + stWrites.join(", ") + "`)!");
  assert.equal(cellAt("STUDENTS", 2, 17), "987654321098", "PAGE ID still intact!");
  assert.equal(cellAt("STUDENTS", 2, 24), "PASSED", "RESULT still intact!");
  assert.equal(cellAt("STUDENTS", 2, 26), "26NB18D0999", "CERT NO. still intact!");
});

test("External `1Yzru0` `SOURCE` fallback (only when V2 `SOURCE` mirror is empty) is READ-ONLY `GET` and NEVER written to", async () => {
  const store = mockCtx.store;
  const savedV2Src = store.tabs["SOURCE"];
  resetLog();
  try {
    store.tabs["SOURCE"] = [["Timestamp", "Email Address", "Certification Programs"]]; // empty mirror -> fallback to external 1Yzru0
    const csv = "FIRST NAME,LAST NAME,EMAIL ADDRESS,GROUPS\r\nEXTERNAL,READONLYPERSON,external-only@example.com,CIAS BATCH 02\r\n";
    const res = await localMod.LOCAL_ACTIONS.previewExamList({
      file: { filename: "cias-list.csv", base64: Buffer.from(csv).toString("base64") }
    });
    assert.equal(res.ok, true, res.error || "");
    assert.equal(res.summary.matchedInRegistration, 1, "matched student from external `1Yzru0` `SOURCE` via GET!");
    assert.ok(mockCtx.log.gets.some(g => g.ssId === EXT_SRC_ID), "did `GET` on external `1Yzru0` sheet");
    assert.equal(mockCtx.log.valueWrites.length, 0, "zero writes during preview");
    assert.equal(mockCtx.log.gridWrites.length, 0);
    assert.equal(mockCtx.log.externalWrites.length, 0, "ZERO writes ever attempted on external `1Yzru0`!");

    // Also test apply still NEVER writes to external `1Yzru0` when external fallback was used:
    const ap = await localMod.LOCAL_ACTIONS.applyExamList({
      file: { filename: "cias-list.csv", base64: Buffer.from(csv).toString("base64") },
      previewHash: res.previewHash
    });
    assert.equal(ap.ok, true, ap.error || "");
    assert.ok(mockCtx.log.valueWrites.every(w => w.ssId === V2_ID), "EVERY value write was on V2 only (`ssId === V2_ID`)!");
    assert.equal(mockCtx.log.externalWrites.length, 0);
  } finally {
    store.tabs["SOURCE"] = savedV2Src;
  }
});

// ---------------- Route integration: `api/blogger-v2.js` with local actions ----------------

function makeRouteHandler(localOverrides) {
  const ROUTE_PATH = require.resolve(path.join(ROOT, "api/blogger-v2.js"));
  const LIB_PATH = require.resolve(path.join(ROOT, "api/_lib.js"));
  const LOCAL_PATH = require.resolve(path.join(ROOT, "api/_bv2_local.js"));
  const libStub = {
    json: (res, code, obj) => { res.statusCode = code; res.end(JSON.stringify(obj)); },
    preflight: () => false,
    readJson: (req) => new Promise((resolve, reject) => {
      const ch = []; req.on("data", c => ch.push(c)); req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(ch).toString("utf8") || "{}")); } catch (e) { reject(e); } });
    }),
    requireAdmin: async (req, modKey) => {
      if (modKey !== "bloggerv2") throw new Error("Expected module bloggerv2");
      return { ok: true, user: { email: "admin@example.test", role: "admin" } };
    },
    logAudit: async () => ({})
  };
  const fakeLocal = Object.assign({}, localMod, {
    LOCAL_ACTIONS: Object.assign({}, localMod.LOCAL_ACTIONS, localOverrides || {})
  });
  const origLoad = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === ROUTE_PATH) {
      if (request === "./_lib") return libStub;
      if (request === "./_bv2_local") return fakeLocal;
    }
    return origLoad.apply(this, arguments);
  };
  try {
    delete require.cache[ROUTE_PATH];
    const m = new Module(ROUTE_PATH, module);
    m.filename = ROUTE_PATH;
    m.paths = Module._nodeModulePaths(path.dirname(ROUTE_PATH));
    m._compile(fs.readFileSync(ROUTE_PATH, "utf8"), ROUTE_PATH);
    delete require.cache[ROUTE_PATH];
    return m.exports;
  } finally {
    Module._load = origLoad;
  }
}

async function callLocalRoute(handler, action, params) {
  const req = Readable.from([Buffer.from(JSON.stringify(Object.assign({ action }, params || {})))]);
  req.method = "POST";
  req.url = "/api/blogger-v2";
  req.headers = { host: "controlcenter.acti.ph", origin: "https://controlcenter.acti.ph", "content-type": "application/json" };
  let bodyText = "";
  const res = {
    statusCode: 0, setHeader() {}, getHeader() { return ""; }, writeHead(c) { res.statusCode = c; },
    end(chunk) { res.statusCode = res.statusCode || 200; if (chunk) bodyText += chunk.toString("utf8"); }
  };
  await handler(req, res);
  return { status: res.statusCode || 200, body: JSON.parse(bodyText || "{}") };
}

test("Route `api/blogger-v2.js` serves the 7 local actions even when `BLOGGER_V2_GAS_URL`/`TOKEN` are unset, returns HTTP 200 `{ok:false,error}` on failures, and keeps `ALLOWED_ACTIONS` gates", async () => {
  const oldUrl = process.env.BLOGGER_V2_GAS_URL, oldTok = process.env.BLOGGER_V2_GAS_TOKEN;
  delete process.env.BLOGGER_V2_GAS_URL; delete process.env.BLOGGER_V2_GAS_TOKEN;
  try {
    resetLog();
    const origSetupRead = localMod.LOCAL_ACTIONS.emailSetupRead;
    localMod.LOCAL_ACTIONS.emailSetupRead = async () => { throw new Error("simulated local boom"); };
    let rReadFail;
    try {
      const hFail = makeRouteHandler();
      rReadFail = await callLocalRoute(hFail, "emailSetupRead", {});
    } finally {
      localMod.LOCAL_ACTIONS.emailSetupRead = origSetupRead;
    }
    assert.equal(rReadFail.status, 200);
    assert.equal(rReadFail.body.ok, false);
    assert.equal(rReadFail.body.error, "simulated local boom");

    const hReal = makeRouteHandler();
    const rPrev = await callLocalRoute(hReal, "previewExamList", {
      file: { filename: "list.csv", base64: Buffer.from("FIRST NAME,LAST NAME,GROUPS\nANA,SANTOS,CSA BATCH 5\n").toString("base64") },
      examDate: ""
    });
    assert.equal(rPrev.status, 200, "local preview works via `/api/blogger-v2` without GAS env!");
    assert.equal(rPrev.body.ok, true);

    const rTplBad = await callLocalRoute(hReal, "emailTemplateSave", {
      passed: { subject: "S", body: "B [Student Name]" }, failed: { subject: "F", body: "B" }
    });
    assert.equal(rTplBad.status, 200);
    assert.equal(rTplBad.body.ok, false);

    // Non-allowlisted GAS action still rejected:
    const rBad = await callLocalRoute(hReal, "notARealAction", {});
    assert.equal(rBad.status, 400);
    // Real allowlisted GAS action still tries GAS config (missingConfig) rather than running locally:
    const rOpt = await callLocalRoute(hReal, "options", {});
    assert.equal(rOpt.status, 200);
    assert.equal(rOpt.body.missingConfig, true);
  } finally {
    if (oldUrl !== undefined) process.env.BLOGGER_V2_GAS_URL = oldUrl;
    if (oldTok !== undefined) process.env.BLOGGER_V2_GAS_TOKEN = oldTok;
  }
});

// ---------------- `downloadForPoster` (read-only local V2 FOR POSTER .xlsx export) ----------------

const FP_HEADS_17 = ["SOURCE EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "FULL NAME", "ELIGIBILITY", "COURSE", "SCHOOL", "ADDRESS", "2X2", "CONSENT", "REMARKS", "PROGRAM", "BATCH", "EXAM DATE", "WEEK", "RESULT"];
function pad17(r) {
  const out = [];
  for (let i = 0; i < 17; i++) out.push(r && r[i] !== undefined && r[i] !== null ? String(r[i]) : "");
  return out;
}
function fpFixtureRow(batch, first, last, extraIdx) {
  const r = new Array(17).fill("");
  r[0] = last.toLowerCase() + "@example.test";
  r[1] = first; r[3] = last; r[4] = first + " " + last;
  r[6] = "B.S. IN ACCOUNTANCY & FINANCE";
  r[7] = "ISU — <Cauayan> Campus & Main";
  r[9] = "https://drive.google.com/open?id=PHOTO_" + first + "_" + last;
  r[11] = extraIdx ? ("Manual note #" + extraIdx) : "";
  r[12] = batch.split(" ")[0]; r[13] = batch;
  r[16] = extraIdx === 99 ? "PASSED" : "";
  return r;
}
function readExportXlsx(b64) {
  const { readSheets } = require(path.join(ROOT, "api/_xlsx.js"));
  const sheets = readSheets(Buffer.from(String(b64 || ""), "base64"));
  assert.equal(sheets.length, 1, "Downloaded .xlsx contains ONLY ONE sheet (`FOR POSTER`), never SETTINGS/STUDENTS/etc.");
  assert.equal(sheets[0].sheetName, "FOR POSTER", "The single sheet is named `FOR POSTER`");
  return sheets[0].rows;
}

test("Pure `selectForPosterExport`: exact 17 strings, skips blanks/repeated header, keeps `CFAS BATCH` separate from `CFAS BATCH 02`, no 80-row cap", () => {
  const raw = [
    FP_HEADS_17,
    fpFixtureRow("CFAS BATCH 02", "ANA", "SANTOS", 1),
    new Array(17).fill(""),
    FP_HEADS_17.slice(),
    fpFixtureRow("CFAS BATCH", "BERNIE", "CRUZ", 2),
    fpFixtureRow("CSA BATCH 18", "CARA", "REYES", 99)
  ];
  const allSel = localMod.selectForPosterExport(raw, { batch: "ALL" });
  assert.equal(allSel.allRows.length, 3, "Skips blank rows & repeated headers; returns all 3 real data rows");
  assert.deepEqual(JSON.parse(JSON.stringify(allSel.rows)), raw.filter(r => r[0] && r[0] !== "SOURCE EMAIL"));

  const cfas02 = localMod.selectForPosterExport(raw, { batch: "CFAS BATCH 02" });
  assert.equal(cfas02.rows.length, 1, "`CFAS BATCH 02` must NOT pull the 2 bare `CFAS BATCH` rows");
  assert.equal(cfas02.rows[0][4], "ANA SANTOS");
  assert.equal(cfas02.fileName, "FOR POSTER - CFAS BATCH 02.xlsx");

  const cfasBare = localMod.selectForPosterExport(raw, { batch: "cfas batch" }); // case-insensitive
  assert.equal(cfasBare.rows.length, 1, "`cfas batch` matches bare `CFAS BATCH` only");
  assert.equal(cfasBare.rows[0][4], "BERNIE CRUZ");

  const big = [FP_HEADS_17];
  for (let i = 1; i <= 135; i++) big.push(fpFixtureRow("CSA BATCH 18", "STU" + i, "LAST" + i, i));
  const bigSel = localMod.selectForPosterExport(big, { batch: "CSA BATCH 18" });
  assert.equal(bigSel.rows.length, 135, "Exports ALL matching rows (not capped to 80 preview sample rows)");
});

test("`LOCAL_ACTIONS.downloadForPoster` downloads valid .xlsx of ONLY V2 `FOR POSTER` (round-trip exact strings, special chars & URLs intact), `ALL` vs specific batch, 0 sheet/external writes, and clean 0-row refusal", async () => {
  const prevFP = mockCtx.store.tabs["FOR POSTER"];
  resetLog();
  try {
    const r1 = fpFixtureRow("CFAS BATCH 02", "JUANA", "DELA CRUZ", 0);
    const r2 = fpFixtureRow("CFAS BATCH 02", "MARIA", "LÓPEZ", 99);
    const r3 = fpFixtureRow("CFAS BATCH", "PEDRO", "GÓMEZ", 3);
    mockCtx.store.tabs["FOR POSTER"] = [FP_HEADS_17, r1, r2, r3];

    const resB = await localMod.LOCAL_ACTIONS.downloadForPoster({ batch: "CFAS BATCH 02" });
    assert.equal(resB.ok, true, resB.error || "");
    assert.equal(resB.isDownload, true);
    assert.equal(resB.fileName, "FOR POSTER - CFAS BATCH 02.xlsx");
    assert.equal(resB.mimeType, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const parsedB = readExportXlsx(resB.base64);
    assert.deepEqual(JSON.parse(JSON.stringify(pad17(parsedB[0]))), FP_HEADS_17, "Exact 17 headers A–Q");
    assert.equal(parsedB.length - 1, 2, "Only the 2 CFAS BATCH 02 rows included");
    assert.deepEqual(JSON.parse(JSON.stringify(pad17(parsedB[1]))), pad17(r1), "Row 1 exact cell-by-cell (`&` XML escaping, 2X2 URL intact)");
    assert.deepEqual(JSON.parse(JSON.stringify(pad17(parsedB[2]))), pad17(r2), "Row 2 exact (accent `Ó` preserved, col Q `RESULT` intact)");
    assert.deepEqual(JSON.parse(JSON.stringify(resB.groupCounts)), { "CFAS BATCH 02": 2 });

    resetLog();
    const resAll = await localMod.LOCAL_ACTIONS.downloadForPoster({ batch: "ALL" });
    assert.equal(resAll.ok, true);
    assert.equal(resAll.fileName, "FOR POSTER - ALL.xlsx");
    const parsedAll = readExportXlsx(resAll.base64);
    assert.equal(parsedAll.length - 1, 3, "ALL returns all 3 rows including bare CFAS BATCH");

    assert.equal(mockCtx.log.valueWrites.length, 0, "ZERO values:batchUpdate writes");
    assert.equal(mockCtx.log.gridWrites.length, 0, "ZERO sheets batchUpdate/grid writes");
    assert.equal(mockCtx.log.externalWrites.length, 0, "ZERO external writes");
    assert.ok(mockCtx.log.gets.length > 0, "It actually read from Sheets via GET");
    assert.ok(mockCtx.log.gets.every(g => g.ssId === V2_ID && g.a1Full.includes("FOR POSTER")), "Every Sheets value read was V2 `FOR POSTER` only");

    // Empty filter match:
    resetLog();
    const none = await localMod.LOCAL_ACTIONS.downloadForPoster({ batch: "NCB BATCH 155" });
    assert.equal(none.ok, false);
    assert.ok(!none.isDownload && !none.base64, "No empty file is downloaded when filter matches 0 rows");
    assert.match(none.error, /NCB BATCH 155/);

    // Whole tab headers-only (0 examinees — exactly the live V2 state right now!):
    mockCtx.store.tabs["FOR POSTER"] = [FP_HEADS_17.slice()];
    resetLog();
    const emptyTab = await localMod.LOCAL_ACTIONS.downloadForPoster({ batch: "ALL" });
    assert.equal(emptyTab.ok, false);
    assert.ok(!emptyTab.isDownload && !emptyTab.base64);
    assert.match(emptyTab.error, /Save Examinee List to V2|EXAM LIST/);
    assert.equal(mockCtx.log.valueWrites.length, 0);
    assert.equal(mockCtx.log.gridWrites.length, 0);
  } finally {
    mockCtx.store.tabs["FOR POSTER"] = prevFP;
  }
});

test("Route `/api/blogger-v2` serves `downloadForPoster` locally (requires `bloggerv2` admin) with GAS env unset and ZERO sheet writes", async () => {
  const prevFP = mockCtx.store.tabs["FOR POSTER"];
  const oldUrl = process.env.BLOGGER_V2_GAS_URL, oldTok = process.env.BLOGGER_V2_GAS_TOKEN;
  delete process.env.BLOGGER_V2_GAS_URL;
  delete process.env.BLOGGER_V2_GAS_TOKEN;
  try {
    const r0 = fpFixtureRow("CAS BATCH", "LIZA", "SORTE", 1);
    mockCtx.store.tabs["FOR POSTER"] = [FP_HEADS_17, r0];
    resetLog();
    const hReal = makeRouteHandler();
    const r = await callLocalRoute(hReal, "downloadForPoster", { batch: "CAS BATCH" });
    assert.equal(r.status, 200, "Local action responds HTTP 200 without `BLOGGER_V2_GAS_URL`");
    assert.equal(r.body.ok, true, r.body.error || r.body.message || "");
    assert.equal(r.body.isDownload, true);
    assert.equal(r.body.fileName, "FOR POSTER - CAS BATCH.xlsx");
    assert.ok(readExportXlsx(r.body.base64).length === 2);
    assert.equal(mockCtx.log.valueWrites.length, 0);
    assert.equal(mockCtx.log.gridWrites.length, 0);

    // Non-local GAS actions still go to GAS gate (missingConfig when env unset), NOT to local handler:
    const rOpt = await callLocalRoute(hReal, "previewPoster", {});
    assert.equal(rOpt.status, 200);
    assert.equal(rOpt.body.missingConfig, true, "GAS actions still require GAS config (proves `downloadForPoster` is specifically local)");
  } finally {
    mockCtx.store.tabs["FOR POSTER"] = prevFP;
    if (oldUrl !== undefined) process.env.BLOGGER_V2_GAS_URL = oldUrl;
    if (oldTok !== undefined) process.env.BLOGGER_V2_GAS_TOKEN = oldTok;
  }
});
