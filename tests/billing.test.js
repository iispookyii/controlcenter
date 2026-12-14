/* Student Invoices & Refunds, end to end against a fake Google Sheets.
   Run with:  node --test tests/*.test.js

   The pure helpers (api/_billing.js) are checked against the real tabs of the
   "REFUND AND INVOICE REQUEST" sheet, and the route (api/billing.js) against a
   local stand-in for the Sheets API: reading the four tabs, the status lists,
   encoding a request into the tracking tables, and what the staff are told
   when the sheet is not shared with the service account. */

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const { SHEET_ID, TABS, META, clone } = require("./billing-fixture");

const ROOT = path.join(__dirname, "..");

/* The store writes db.json into the working directory: keep that out of the repo */
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-billing-test-"));
process.chdir(WORK_DIR);

const FILES = [
  "api/_supabase.js", "api/_store.js", "api/_lib.js", "api/_google.js", "api/_billing.js", "api/billing.js"
].map(p => path.join(ROOT, p));
const ENV_KEYS = [
  "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE",
  "GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY",
  "GOOGLE_TOKEN_URL", "GOOGLE_API_BASE", "GOOGLE_SHEETS_BASE", "BILLING_SHEET_ID"
];

const SA_EMAIL = "control-center@automatic-vent-516723-r1.iam.gserviceaccount.com";
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const SA_JSON = JSON.stringify({
  type: "service_account",
  client_email: SA_EMAIL,
  private_key: privateKey.export({ type: "pkcs8", format: "pem" })
});

const lib = require(path.join(ROOT, "api/_billing.js"));

/* ---------- the real tabs, parsed ---------- */

const parse = (key) => lib.parseTab(key, clone(TABS[lib.TABS[key].title]));

test("INVOICE REQUESTS: the form answer, with the timestamp and the stray note outside the table ignored", () => {
  const tab = parse("invoiceRequests");
  assert.deepEqual(tab.columns, {
    timestamp: 0, email: 1, name: 2, program: 3, invoiceCopy: 4, facebook: 5, amountPaid: 6,
    proof: 7, company: 8, address: 9, tin: 10, lineOfBusiness: 11, status: 12
  });
  assert.equal(tab.rows.length, 1);
  const r = tab.rows[0];
  assert.equal(r.row, 2);
  assert.equal(r.timestamp, "Dec 2, 2026, 4:07 PM");
  assert.equal(r.timestampIso, "2026-12-02");
  assert.equal(r.name, "John Carlo Noege E. Paghubasan");
  assert.equal(r.program, "CIAS - CERTIFIED INTERNAL AUDIT SPECIALIST");
  assert.equal(r.invoiceCopy, "SCANNED COPY - will send to your facebook messenger");
  assert.equal(r.amountPaidNumber, 2900);
  assert.deepEqual(r.proofUrls, ["https://drive.google.com/open?id=10PotL45sjW1KzlwmXqoC4B9xGDxKW9_g"]);
  assert.equal(r.tin, "0005678850000");
  assert.equal(r.status, "SHIPPED W/ CERT AND ID");
});

test("REFUND REQUESTS: both answers, the blank row skipped, the refund form still missing", () => {
  const tab = parse("refundRequests");
  assert.equal(tab.rows.length, 2);
  assert.deepEqual(tab.rows.map(r => r.row), [3, 4]);
  assert.equal(tab.rows[0].timestamp, "Nov 30, 2026, 10:53 AM");
  assert.equal(tab.rows[0].name, "JAMILA SAN PEDRO PASCUA");
  assert.equal(tab.rows[0].facebook, "JAMILA PASCUA");
  assert.equal(tab.rows[0].amountPaidNumber, 2600);
  assert.deepEqual(tab.rows[0].refundFormUrls, []);
  assert.equal(tab.rows[1].email, "libunganericka75@gmail.com");
  assert.equal(tab.rows[1].status, "ENDORSED TO SUP.");
});

test("INVOICE: five records, the numbered rows 6-10 are free, the note next to the table is kept", () => {
  const tab = parse("invoiceTracking");
  assert.deepEqual(tab.columns, {
    no: 0, date: 1, payee: 2, company: 3, address: 4, tin: 5, lineOfBusiness: 6, program: 7, amount: 8, status: 9, note: 10
  });
  assert.deepEqual(tab.rows.map(r => r.no), ["1", "2", "3", "4", "5"]);
  assert.equal(tab.rows[0].date, "Oct 1, 2026");
  assert.equal(tab.rows[0].dateIso, "2026-10-01");
  assert.equal(tab.rows[0].amountNumber, 4500);
  assert.equal(tab.rows[2].amount, "2946.43\n350.00", "two amounts in one cell stay as they are");
  assert.equal(tab.rows[2].amountNumber, null);
  assert.equal(tab.rows[2].note, "COD");
  assert.deepEqual(tab.slots, [
    { row: 7, no: 6 }, { row: 8, no: 7 }, { row: 9, no: 8 }, { row: 10, no: 9 }, { row: 11, no: 10 }
  ]);
  assert.deepEqual(tab.labelRows, []);
  assert.equal(tab.lastRow, 11);
});

test("REFUND: eight records, the rows above the form links are free, and the links are found", () => {
  const tab = parse("refundTracking");
  assert.deepEqual(tab.columns, {
    name: 0, program: 1, amount: 2, fivePercent: 3, convenienceFee: 4, refundAmount: 5, column9: 6,
    status: 7, remarks: 8, note: 9
  });
  assert.equal(tab.rows.length, 8);
  assert.equal(tab.rows[0].name, "DEONIEL TUMAMBING");
  assert.equal(tab.rows[0].amountNumber, 1250);
  assert.equal(tab.rows[0].fivePercentNumber, 62.5);
  assert.equal(tab.rows[0].refundAmountNumber, 1100);
  assert.equal(tab.rows[0].column9Number, 1095);
  assert.equal(tab.rows[7].remarks, "NCB MEMBERSHIP");
  assert.equal(tab.rows[7].note, "JNT FUND KAY EDS WITH AR");
  assert.deepEqual(tab.slots.map(s => s.row), [10, 11, 12, 13, 14, 15, 16]);
  assert.deepEqual(tab.labelRows, [17, 18, 20, 21], "the two labels and the two links; the blank row between them is not one");
  assert.deepEqual(lib.footerLinks(tab, clone(TABS.REFUND)), [
    { label: "REQUEST FOR REFUND FORM", url: "https://drive.google.com/file/d/1EajoSh3rAALc4XEfhp5DdpA16jhOxRRN/view?usp=sharing" },
    { label: "GOOGLE FORMS - REFUND APPLICATION FORM", url: "https://forms.gle/N5Tbu93gAirhcXaA8" }
  ]);
});

test("the tabs are found by name, whatever their case, and a missing tab is reported", () => {
  const tabs = lib.resolveTabs(META.map(m => ({ sheetId: m.sheetId, title: m.title.toLowerCase() })));
  assert.equal(tabs.refundRequests.gid, 1110743213);
  assert.equal(tabs.invoiceTracking.title, "invoice");
  assert.throws(() => lib.resolveTabs(META.filter(m => m.title !== "INVOICE")), (e) => {
    assert.equal(e.code, "tab_missing");
    assert.match(e.message, /INVOICE/);
    return true;
  });
});

test("dates: serial numbers, the form's text and ISO all read the same", () => {
  assert.equal(lib.formatDate(46296), "Oct 1, 2026");
  assert.equal(lib.formatDate("10/01/2026"), "Oct 1, 2026");
  assert.equal(lib.formatDateTime("12/2/2026 16:07:39"), "Dec 2, 2026, 4:07 PM");
  assert.equal(lib.formatDateTime(46358.67198407407), "Dec 2, 2026, 4:07 PM");
  assert.equal(lib.toIsoDate(46296), "2026-10-01");
  assert.equal(lib.toIsoDate("Oct 1, 2026"), "2026-10-01");
  assert.equal(lib.toIsoDate("12/2/2026 16:07:39"), "2026-12-02");
  assert.equal(lib.toIsoDate("not a date"), "");
  assert.equal(lib.isoToUsDate("2026-12-02"), "12/2/2026");
  assert.equal(lib.toNumber("2,600"), 2600);
  assert.equal(lib.toNumber("₱1,250.00"), 1250);
  assert.equal(lib.toNumber("2946.43\n350.00"), null);
});

test("a TIN that starts with zeros is stored as text, everything else is typed", () => {
  const tab = parse("invoiceTracking");
  const write = lib.buildInvoiceRow(tab, 7, {
    date: "2026-12-02", payee: "JC PAGHUBASAN", tin: "0005678850000", amount: "2900", status: "TO PROCESS"
  }, null, 6);
  assert.deepEqual(write.rawColumns, [5], "column F (TIN)");
  assert.deepEqual(lib.splitWrite(write), [
    { range: "'INVOICE'!A7:E7", values: [[6, "12/2/2026", "JC PAGHUBASAN", "", ""]], raw: false },
    { range: "'INVOICE'!F7:F7", values: [["0005678850000"]], raw: true },
    { range: "'INVOICE'!G7:K7", values: [["", "", "2900", "TO PROCESS", ""]], raw: false }
  ]);
  // a phone-like number in any other column is caught as well
  assert.deepEqual(lib.splitWrite({ range: "'Tab'!A2:C2", values: [["09171234567", "x", 5]] }), [
    { range: "'Tab'!A2:A2", values: [["09171234567"]], raw: true },
    { range: "'Tab'!B2:C2", values: [["x", 5]], raw: false }
  ]);
  // a single cell, and a write whose range cannot be read, are passed through
  assert.deepEqual(lib.splitWrite({ range: "'INVOICE REQUESTS'!M2", values: [["DONE"]] }), [
    { range: "'INVOICE REQUESTS'!M2:M2", values: [["DONE"]], raw: false }
  ]);
  assert.deepEqual(lib.splitWrite({ range: "odd", values: [["x"]] }), [{ range: "odd", values: [["x"]], raw: false }]);
  assert.equal(lib.needsRaw("005-070-153"), false, "dashes keep it text");
  assert.equal(lib.needsRaw(5678850000), false);
});

test("the refund computation follows the REFUND tab's formulas", () => {
  assert.deepEqual(lib.refundComputation(3000, 150), { fivePercent: 150, convenienceFee: 150, refundAmount: 2850, column9: 2845 });
  assert.deepEqual(lib.refundComputation("1,250", ""), { fivePercent: 62.5, convenienceFee: 150, refundAmount: 1100, column9: 1095 });
  assert.deepEqual(lib.refundComputation("", undefined), { fivePercent: 0, convenienceFee: 150, refundAmount: -150, column9: -155 });
});

test("only the statuses of the tab are accepted, in any case", () => {
  assert.equal(lib.checkStatus("invoiceRequests", "for shipping"), "FOR SHIPPING");
  assert.equal(lib.checkStatus("refundTracking", "REFUNDED"), "REFUNDED");
  assert.equal(lib.checkStatus("invoiceTracking", "to process"), "TO PROCESS");
  assert.throws(() => lib.checkStatus("invoiceRequests", "RESOLVED"), (e) => e.code === "invalid_status" && /INVOICE REQUESTS/.test(e.message));
  assert.throws(() => lib.checkStatus("refundRequests", ""), (e) => e.code === "invalid_status");
  assert.throws(() => lib.checkStatus("nope", "REFUNDED"), (e) => e.code === "unknown_tab");
  assert.equal(lib.checkRemarks("ncb membership"), "NCB MEMBERSHIP");
  assert.equal(lib.checkRemarks(""), "");
  assert.throws(() => lib.checkRemarks("others"), (e) => e.code === "invalid_remarks");
});

test("a new tracking record goes to a free row, never over anything", () => {
  assert.deepEqual(lib.nextTrackingRow("invoiceTracking", parse("invoiceTracking")), { row: 7, no: 6 });
  assert.deepEqual(lib.nextTrackingRow("refundTracking", parse("refundTracking")), { row: 10, no: null });

  // every numbered row is taken: the row after the table, numbered after the last NO.
  const full = parse("invoiceTracking");
  full.rows = full.rows.concat(full.slots.map(s => ({ row: s.row, no: String(s.no), payee: "Someone" })));
  full.slots = [];
  assert.deepEqual(lib.nextTrackingRow("invoiceTracking", full), { row: 12, no: 11 });

  // the REFUND table reaches the form links: the staff are told what to do
  const packed = parse("refundTracking");
  packed.slots = [];
  assert.throws(() => lib.nextTrackingRow("refundTracking", packed), (e) => {
    assert.equal(e.code, "no_free_row");
    assert.match(e.message, /Insert 1 row above/);
    return true;
  });
  assert.throws(() => lib.nextTrackingRow("invoiceRequests", parse("invoiceRequests")), (e) => e.code === "unknown_tab");
});

test("the cells that are written", () => {
  assert.deepEqual(lib.buildStatusWrite("invoiceRequests", parse("invoiceRequests"), 2, "DONE"), {
    range: "'INVOICE REQUESTS'!M2", values: [["DONE"]]
  });
  assert.deepEqual(lib.buildStatusWrite("refundRequests", parse("refundRequests"), 4, "FOR REFUND"), {
    range: "'REFUND REQUESTS'!I4", values: [["FOR REFUND"]]
  });
  assert.deepEqual(lib.buildStatusWrite("invoiceTracking", parse("invoiceTracking"), 3, "SHIPPED"), {
    range: "'INVOICE'!J3", values: [["SHIPPED"]]
  });
  assert.deepEqual(lib.buildStatusWrite("refundTracking", parse("refundTracking"), 9, "REFUNDED"), {
    range: "'REFUND'!H9", values: [["REFUNDED"]]
  });
  assert.throws(() => lib.buildStatusWrite("invoiceRequests", parse("invoiceRequests"), 1, "DONE"), (e) => e.code === "invalid_row");
  assert.deepEqual(lib.colLetter(0), "A");
  assert.deepEqual(lib.colLetter(25), "Z");
  assert.deepEqual(lib.colLetter(26), "AA");
});

test("one INVOICE row: NO., the date in the sheet's format, and every column of the table", () => {
  const tab = parse("invoiceTracking");
  const write = lib.buildInvoiceRow(tab, 7, {
    date: "2026-12-02", payee: "JC PAGHUBASAN", company: "ATENEO DE ZAMBOANGA UNIVERSITY",
    address: "ZONE III, La Purisima, Zamboanga City", tin: "0005678850000", lineOfBusiness: "EDUCATION",
    program: "CIAS", amount: "2900", status: "TO PROCESS", note: ""
  }, null, 6);
  assert.equal(write.range, "'INVOICE'!A7:K7");
  assert.deepEqual(write.values, [[
    6, "12/2/2026", "JC PAGHUBASAN", "ATENEO DE ZAMBOANGA UNIVERSITY", "ZONE III, La Purisima, Zamboanga City",
    "0005678850000", "EDUCATION", "CIAS", "2900", "TO PROCESS", ""
  ]]);

  // editing: what is not typed stays, and NO. is kept
  const existing = tab.rows[2];
  const edit = lib.buildInvoiceRow(tab, existing.row, { status: "SHIPPED" }, existing, null);
  assert.equal(edit.range, "'INVOICE'!A4:K4");
  assert.deepEqual(edit.values[0], [
    3, "8/25/2026", "JUSTINE RHANE TOLENTINO", "MILESTONE PETROELUM MARKETING CORPORATION",
    "Unit 506 Textron building 168 Luna Mencias ST Addition Hills San Juan City 1500", "220-989-452",
    "LOGISTICS", "NCB - NATIONAL CERTIFIED BOOKKEEPER", "2946.43\n350.00", "SHIPPED", "COD"
  ]);
});

test("one REFUND row: 5%, REFUND AMOUNT and Column 9 are the sheet's own formulas", () => {
  const tab = parse("refundTracking");
  const write = lib.buildRefundRow(tab, 10, {
    name: "JAMILA SAN PEDRO PASCUA", program: "CSA", amount: "2,600", convenienceFee: "150",
    status: "FOR APPROVAL", remarks: "ENROLLMENT", note: ""
  }, null);
  assert.equal(write.range, "'REFUND'!A10:J10");
  assert.deepEqual(write.values, [[
    "JAMILA SAN PEDRO PASCUA", "CSA", 2600, "=C10*0.05", 150, "=C10-E10", "=F10-5", "FOR APPROVAL", "ENROLLMENT", ""
  ]]);
  assert.throws(() => lib.buildRefundRow(tab, 10, { amount: "two thousand" }, null), (e) => e.code === "invalid_amount");
  assert.throws(() => lib.buildRefundRow(tab, 10, { amount: 2600, convenienceFee: "free" }, null), (e) => e.code === "invalid_amount");
});

/* ---------- the route, against a fake Sheets API ---------- */

let server;
let base;
let calls;
let respond;
let sheet;
let sheetsMode; // "ok" | "forbidden" | "missing"

const colToIndex = (letters) => [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;

function parseA1(range) {
  const m = /^([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/.exec(range);
  if (!m) throw new Error(`bad range: ${range}`);
  return {
    c1: colToIndex(m[1]), r1: m[2] ? Number(m[2]) - 1 : 0,
    c2: m[3] ? colToIndex(m[3]) : null, r2: m[4] ? Number(m[4]) - 1 : null
  };
}

function splitRange(full) {
  const m = /^'(.*)'!(.+)$/.exec(full);
  if (!m) throw new Error(`bad range: ${full}`);
  return { title: m[1].replace(/''/g, "'"), a1: parseA1(m[2]) };
}

function readRange(tab, a) {
  const lastRow = tab.length - 1;
  let lastCol = 0;
  tab.forEach(row => { lastCol = Math.max(lastCol, row.length - 1); });
  const r2 = a.r2 === null ? lastRow : Math.min(a.r2, lastRow);
  const c2 = a.c2 === null ? lastCol : a.c2;
  const values = [];
  for (let r = a.r1; r <= r2; r++) {
    const row = [];
    for (let c = a.c1; c <= c2; c++) row.push(tab[r] && tab[r][c] !== undefined ? tab[r][c] : "");
    while (row.length && row[row.length - 1] === "") row.pop();
    values.push(row);
  }
  while (values.length && values[values.length - 1].length === 0) values.pop();
  return values;
}

/* USER_ENTERED: "12/2/2026" becomes a date, "2900" a number, "=C10*0.05" its
   result — and "0005678850000" the number 5678850000. RAW stores what it gets. */
function asTyped(value, tab, row, col) {
  if (typeof value !== "string") return value;
  const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (date) return (Date.UTC(Number(date[3]), Number(date[1]) - 1, Number(date[2])) - Date.UTC(1899, 11, 30)) / 86400000;
  if (!value.startsWith("=")) return /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
  const expression = value.slice(1).replace(/\b([A-Z]+)(\d+)\b/g, (_, letters, rowNumber) => {
    const cell = tab[Number(rowNumber) - 1] && tab[Number(rowNumber) - 1][colToIndex(letters)];
    const n = Number(typeof cell === "string" ? asTyped(cell, tab, Number(rowNumber) - 1, colToIndex(letters)) : cell);
    return Number.isFinite(n) ? String(n) : "0";
  });
  if (!/^[0-9+\-*/.() ]+$/.test(expression)) return value;
  return Function(`"use strict"; return (${expression});`)(); // only digits and + - * / ( )
}

function writeRange(tab, a, values, typed) {
  values.forEach((row, dr) => row.forEach((value, dc) => {
    const r = a.r1 + dr;
    const c = a.c1 + dc;
    while (tab.length <= r) tab.push([]);
    while (tab[r].length <= c) tab[r].push("");
    tab[r][c] = typed ? asTyped(value, tab, r, c) : value;
  }));
}

function googleDefault(req, entry) {
  if (req.url === "/token") return { body: { access_token: "sa-token", expires_in: 3600 } };
  const parsed = new URL(req.url, "http://x");
  const pathname = decodeURIComponent(parsed.pathname);
  const prefix = "/v4/spreadsheets/";
  if (!pathname.startsWith(prefix)) return { status: 404, body: { error: { message: "not found" } } };
  if (sheetsMode === "forbidden") return { status: 403, body: { error: { code: 403, message: "The caller does not have permission." } } };
  if (sheetsMode === "missing") return { status: 404, body: { error: { code: 404, message: "Requested entity was not found." } } };
  const rest = pathname.slice(prefix.length);
  if (rest.endsWith("/values:batchUpdate")) {
    const typed = entry.json.valueInputOption === "USER_ENTERED";
    assert.ok(typed || entry.json.valueInputOption === "RAW", "only USER_ENTERED or RAW");
    let updated = 0;
    (entry.json.data || []).forEach(item => {
      const { title, a1 } = splitRange(item.range);
      if (!sheet[title]) throw new Error(`no such tab: ${title}`);
      writeRange(sheet[title], a1, item.values, typed);
      updated += item.values.reduce((n, row) => n + row.length, 0);
    });
    return { body: { spreadsheetId: SHEET_ID, totalUpdatedCells: updated } };
  }
  const read = /^(.+)\/values\/(.+)$/.exec(rest);
  if (read) {
    const { title, a1 } = splitRange(read[2]);
    if (!sheet[title]) return { status: 400, body: { error: { code: 400, message: `Unable to parse range: ${read[2]}` } } };
    assert.equal(parsed.searchParams.get("valueRenderOption"), "UNFORMATTED_VALUE");
    return { body: { range: read[2], majorDimension: "ROWS", values: readRange(sheet[title], a1) } };
  }
  return { body: { sheets: META.filter(m => sheet[m.title]).map(m => ({ properties: { sheetId: m.sheetId, title: m.title } })) } };
}

before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => {
      let json = null;
      try { json = body ? JSON.parse(body) : null; } catch (_) { /* form body */ }
      const entry = {
        method: req.method, url: req.url, auth: req.headers.authorization || "",
        form: Object.fromEntries(new URLSearchParams(body)), body, json
      };
      calls.push(entry);
      let reply;
      try { reply = respond(req, entry); }
      catch (e) { reply = { status: 500, body: { error: { message: String(e && e.message || e) } } }; }
      res.writeHead(reply.status || 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply.body === undefined ? {} : reply.body));
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  try { fs.rmSync(WORK_DIR, { recursive: true, force: true }); } catch (_) { /* leave it to the OS */ }
});

beforeEach(() => {
  calls = [];
  respond = googleDefault;
  sheet = clone(TABS);
  sheetsMode = "ok";
  fs.rmSync(path.join(WORK_DIR, "db.json"), { force: true });
});

function load(env) {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, {
    GOOGLE_TOKEN_URL: `${base}/token`,
    GOOGLE_API_BASE: base,
    GOOGLE_SHEETS_BASE: base,
    GOOGLE_SERVICE_ACCOUNT_JSON: SA_JSON,
    BILLING_SHEET_ID: SHEET_ID
  }, env || {});
  return {
    store: require(path.join(ROOT, "api/_store.js")),
    billing: require(path.join(ROOT, "api/billing.js"))
  };
}

function makeRes() {
  const res = { statusCode: 200, headers: {}, body: "", ended: false };
  res.setHeader = (name, value) => { res.headers[String(name).toLowerCase()] = value; };
  res.writeHead = (code, headers) => { res.statusCode = code; Object.assign(res.headers, headers || {}); };
  res.end = (chunk) => {
    if (chunk !== undefined && chunk !== null) res.body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
    res.ended = true;
  };
  return res;
}

async function call(m, method, url, body, cookie = "cc_sid=s1") {
  const req = Readable.from([Buffer.from(JSON.stringify(body === undefined ? {} : body), "utf8")]);
  req.method = method;
  req.url = url;
  req.headers = { cookie, "content-type": "application/json", host: "controlcenter.acti.ph" };
  const res = makeRes();
  await m.billing(req, res);
  return { status: res.statusCode, json: JSON.parse(res.body || "{}") };
}

async function signedIn(env) {
  const m = load(env);
  await m.store.create("sessions", { id: "s1", userId: "u0", email: "actinst.admin@gmail.com", authMethod: "google-oauth" });
  return m;
}

const get = (m, refresh) => call(m, "GET", "/api/billing" + (refresh ? "?refresh=1" : ""));
const post = (m, body) => call(m, "POST", "/api/billing", body);
const sheetCalls = () => calls.filter(c => c.url.startsWith("/v4/spreadsheets/"));
const audit = async (m) => (await m.store.list("audit")).filter(a => String(a.action).startsWith("billing_"));

test("the dashboard reads the four tabs of the sheet", async () => {
  const m = await signedIn();
  const { status, json } = await get(m, true);
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  const d = json.data;
  assert.equal(d.sheetId, SHEET_ID);
  assert.equal(d.tabs.invoiceRequests.rows.length, 1);
  assert.equal(d.tabs.refundRequests.rows.length, 2);
  assert.equal(d.tabs.invoiceTracking.rows.length, 5);
  assert.equal(d.tabs.refundTracking.rows.length, 8);
  assert.equal(d.tabs.refundRequests.gid, 1110743213);
  assert.deepEqual(d.options, {
    invoiceRequestStatus: ["PROCESSING", "SENT VIA FB", "FOR SHIPPING", "DONE", "SHIPPED W/ CERT AND ID"],
    refundStatus: ["REFUNDED", "ENDORSED TO SUP.", "TO ENDORSE", "FOR APPROVAL", "FOR REFUND"],
    invoiceStatus: ["RESOLVED", "SHIPPED", "FOR SHIPPING", "TO SEND", "TO PROCESS"],
    refundRemarks: ["ENROLLMENT", "NCB MEMBERSHIP"]
  });
  assert.deepEqual(d.rules, { convenienceFee: 150, column9Deduction: 5 });
  assert.equal(d.links.length, 2);
  assert.equal(sheetCalls().length, 5, "one metadata call and one call per tab");
  assert.ok(sheetCalls().every(c => c.auth === "Bearer sa-token"), "through the service account");
});

test("nothing is read without a session", async () => {
  const m = load();
  const { status, json } = await call(m, "GET", "/api/billing", undefined, "");
  assert.equal(status, 401);
  assert.match(json.error, /Not signed in/);
  assert.equal(sheetCalls().length, 0);
});

test("a sheet that is not shared with the service account: the staff are told who to share it with", async () => {
  const m = await signedIn();
  sheetsMode = "forbidden";
  const { status, json } = await get(m, true);
  assert.equal(status, 403);
  assert.equal(json.code, "sheet_not_shared");
  assert.equal(json.serviceAccount, SA_EMAIL);
  assert.match(json.error, new RegExp(SA_EMAIL.replace(/[.@]/g, "\\$&")));
  assert.match(json.error, /Editor/);

  sheetsMode = "missing";
  assert.equal((await get(m, true)).json.code, "sheet_not_shared");
});

test("a renamed tab is reported by name", async () => {
  const m = await signedIn();
  sheet["INVOICE "] = sheet.INVOICE;
  delete sheet.INVOICE;
  const { status, json } = await get(m, true);
  assert.equal(status, 502);
  assert.equal(json.code, "tab_missing");
  assert.match(json.error, /INVOICE/);
});

test("without the Google service account the module says so instead of failing", async () => {
  const m = await signedIn({ GOOGLE_SERVICE_ACCOUNT_JSON: "" });
  const { status, json } = await get(m, true);
  assert.equal(status, 503);
  assert.equal(json.code, "not_configured");
});

test("a second read within 20 seconds is served from the cache; Refresh reads the sheet again", async () => {
  const m = await signedIn();
  const first = await get(m);
  const callsAfterFirst = sheetCalls().length;
  const second = await get(m);
  assert.equal(second.json.cached, true);
  assert.deepEqual(second.json.data, first.json.data);
  assert.equal(sheetCalls().length, callsAfterFirst);
  const third = await get(m, true);
  assert.equal(third.json.cached, undefined);
  assert.equal(sheetCalls().length, callsAfterFirst * 2);
});

test("set_status writes the STATUS cell of the request and is audited", async () => {
  const m = await signedIn();
  const { status, json } = await post(m, { action: "set_status", tab: "invoiceRequests", row: 2, status: "for shipping" });
  assert.equal(status, 200);
  assert.deepEqual(json, { ok: true, tab: "invoiceRequests", row: 2, status: "FOR SHIPPING" });
  assert.equal(sheet["INVOICE REQUESTS"][1][12], "FOR SHIPPING");
  const entries = await audit(m);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].action, "billing_set_status");
  assert.equal(entries[0].email, "actinst.admin@gmail.com");
  assert.match(entries[0].meta, /FOR SHIPPING/);

  // the cache is dropped: the next read shows the new status
  assert.equal((await get(m)).json.data.tabs.invoiceRequests.rows[0].status, "FOR SHIPPING");
});

test("set_status refuses a status that is not in the tab's list, and a row that is gone", async () => {
  const m = await signedIn();
  const bad = await post(m, { action: "set_status", tab: "invoiceRequests", row: 2, status: "RESOLVED" });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, "invalid_status");
  const gone = await post(m, { action: "set_status", tab: "refundRequests", row: 9, status: "REFUNDED" });
  assert.equal(gone.status, 409);
  assert.match(gone.json.error, /Refresh/);
  assert.equal(calls.filter(c => c.url.endsWith(":batchUpdate")).length, 0, "nothing was written");
  assert.equal((await audit(m)).length, 0);
});

test("set_status on a refund record can also set the REMARKS", async () => {
  const m = await signedIn();
  const { status } = await post(m, { action: "set_status", tab: "refundTracking", row: 3, status: "TO ENDORSE", remarks: "ncb membership" });
  assert.equal(status, 200);
  assert.equal(sheet.REFUND[2][7], "TO ENDORSE");
  assert.equal(sheet.REFUND[2][8], "NCB MEMBERSHIP");
  const bad = await post(m, { action: "set_status", tab: "refundTracking", row: 3, status: "REFUNDED", remarks: "whatever" });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, "invalid_remarks");
});

test("save_invoice encodes a request into the first numbered row and moves the request along", async () => {
  const m = await signedIn();
  const { status, json } = await post(m, {
    action: "save_invoice",
    fields: {
      date: "2026-12-02", payee: "John Carlo Noege E. Paghubasan", company: "ATENEO DE ZAMBOANGA UNIVERSITY",
      address: "ZONE III, La Purisima, Zamboanga City", tin: "0005678850000", lineOfBusiness: "EDUCATION",
      program: "CIAS - CERTIFIED INTERNAL AUDIT SPECIALIST", amount: "2900", status: "TO PROCESS"
    },
    requestRow: 2,
    requestStatus: "PROCESSING"
  });
  assert.equal(status, 200);
  assert.deepEqual(json, { ok: true, tab: "invoiceTracking", row: 7, no: "6", created: true });
  assert.deepEqual(sheet.INVOICE[6], [
    6, 46358, "John Carlo Noege E. Paghubasan", "ATENEO DE ZAMBOANGA UNIVERSITY", "ZONE III, La Purisima, Zamboanga City",
    "0005678850000", "EDUCATION", "CIAS - CERTIFIED INTERNAL AUDIT SPECIALIST", 2900, "TO PROCESS", ""
  ]);
  const batches = calls.filter(c => c.url.endsWith(":batchUpdate"));
  assert.deepEqual(batches.map(c => c.json.valueInputOption), ["USER_ENTERED", "RAW"]);
  assert.deepEqual(batches[1].json.data, [{ range: "'INVOICE'!F7:F7", values: [["0005678850000"]] }]);
  assert.equal(sheet["INVOICE REQUESTS"][1][12], "PROCESSING");
  const again = await get(m);
  assert.equal(again.json.data.tabs.invoiceTracking.rows.length, 6);
  assert.equal(again.json.data.tabs.invoiceTracking.slots[0].no, 7, "the next free NO. is 7");
});

test("save_invoice edits a record in place and keeps NO., the date and the two amounts", async () => {
  const m = await signedIn();
  const { status, json } = await post(m, {
    action: "save_invoice", row: 4, fields: { status: "SHIPPED", note: "COD paid" }
  });
  assert.equal(status, 200);
  assert.deepEqual(json, { ok: true, tab: "invoiceTracking", row: 4, no: "3", created: false });
  assert.deepEqual(sheet.INVOICE[3], [
    3, 46259, "JUSTINE RHANE TOLENTINO", "MILESTONE PETROELUM MARKETING CORPORATION",
    "Unit 506 Textron building 168 Luna Mencias ST Addition Hills San Juan City 1500", "220-989-452",
    "LOGISTICS", "NCB - NATIONAL CERTIFIED BOOKKEEPER", "2946.43\n350.00", "SHIPPED", "COD paid"
  ]);
  const bad = await post(m, { action: "save_invoice", row: 4, fields: { status: "DONE" } });
  assert.equal(bad.status, 400, "DONE belongs to the request tab, not to the tracking table");
  const gone = await post(m, { action: "save_invoice", row: 99, fields: { status: "SHIPPED" } });
  assert.equal(gone.status, 409);
});

test("save_refund writes the sheet's formulas, so 5%, REFUND AMOUNT and Column 9 follow the amount", async () => {
  const m = await signedIn();
  const { status, json } = await post(m, {
    action: "save_refund",
    fields: {
      name: "JAMILA SAN PEDRO PASCUA", program: "CSA - CERTIFIED ACCOUNTING SYSTEM AUDITOR",
      amount: "2,600", convenienceFee: "150", status: "FOR APPROVAL", remarks: "ENROLLMENT"
    },
    requestRow: 3,
    requestStatus: "TO ENDORSE"
  });
  assert.equal(status, 200);
  assert.deepEqual(json, { ok: true, tab: "refundTracking", row: 10, created: true });
  assert.deepEqual(sheet.REFUND[9], [
    "JAMILA SAN PEDRO PASCUA", "CSA - CERTIFIED ACCOUNTING SYSTEM AUDITOR", 2600, 130, 150, 2450, 2445,
    "FOR APPROVAL", "ENROLLMENT", ""
  ]);
  assert.equal(sheet["REFUND REQUESTS"][2][8], "TO ENDORSE");
  const read = await get(m);
  const row = read.json.data.tabs.refundTracking.rows.find(r => r.row === 10);
  assert.equal(row.refundAmountNumber, 2450);
  assert.equal(row.column9Number, 2445);
});

test("save_refund refuses an amount that is not a number, and a request row that is gone", async () => {
  const m = await signedIn();
  const bad = await post(m, { action: "save_refund", fields: { name: "X", amount: "two thousand" } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, "invalid_amount");
  const gone = await post(m, {
    action: "save_refund", fields: { name: "X", amount: 1000, status: "FOR REFUND" }, requestRow: 50, requestStatus: "FOR REFUND"
  });
  assert.equal(gone.status, 409);
  assert.equal(calls.filter(c => c.url.endsWith(":batchUpdate")).length, 0, "nothing was written");
});

test("save_refund refuses when the table reaches the form links, and says how to make room", async () => {
  const m = await signedIn();
  sheet.REFUND.splice(9, 7); // no blank row between the table and "REQUEST FOR REFUND FORM"
  const { status, json } = await post(m, { action: "save_refund", fields: { name: "X", amount: 1000, status: "FOR REFUND" } });
  assert.equal(status, 409);
  assert.equal(json.code, "no_free_row");
  assert.match(json.error, /REQUEST FOR REFUND FORM/);
});

test("an unknown action is refused", async () => {
  const m = await signedIn();
  const { status, json } = await post(m, { action: "drop_everything" });
  assert.equal(status, 400);
  assert.equal(json.code, "unknown_action");
  assert.equal((await post(m, { action: "set_status", tab: "nope", row: 2, status: "DONE" })).status, 400);
});

test("a write that Google refuses is reported, not swallowed", async () => {
  const m = await signedIn();
  respond = (req, entry) => {
    if (entry.url.endsWith(":batchUpdate")) return { status: 403, body: { error: { code: 403, message: "The caller does not have permission." } } };
    return googleDefault(req, entry);
  };
  const { status, json } = await post(m, { action: "set_status", tab: "refundRequests", row: 3, status: "REFUNDED" });
  assert.equal(status, 403);
  assert.equal(json.code, "sheet_not_shared");
  assert.match(json.error, /Editor/);
});
