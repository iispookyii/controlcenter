/* Student Concerns ticket flow, end to end against a fake Google
   (Sheets + Gmail + token endpoint).  Run with:  node --test tests/*.test.js

   Covers the parts the Gmail OAuth change touches: a new answer becomes a
   Pending ticket and is e-mailed, the assigned staff are told about it, a
   revoked grant is reported and retried, the legacy service-account sender
   still works, staff actions still write the sheet and sign the upload link,
   and the cron route still guards. */

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const { HEADERS: NEW_FORM_HEADERS, row: newFormRow } = require("./new-form-fixture");

const ROOT = path.join(__dirname, "..");

/* The store writes db.json into the working directory: keep that out of the repo */
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-concerns-test-"));
process.chdir(WORK_DIR);

const FILES = [
  "api/_supabase.js", "api/_store.js", "api/_lock.js", "api/_lib.js", "api/_google.js",
  "api/_mailer.js", "api/_concerns.js", "api/concerns.js", "api/concerns-cron.js"
].map(p => path.join(ROOT, p));
const ENV_KEYS = [
  "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE",
  "GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY",
  "GOOGLE_SENDER_EMAIL", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET",
  "GOOGLE_OAUTH_REFRESH_TOKEN", "GOOGLE_OAUTH_REDIRECT_URI", "GOOGLE_TOKEN_URL", "GOOGLE_API_BASE", "GOOGLE_SHEETS_BASE",
  "CONCERNS_RESPONSE_SHEET", "CONCERNS_SHEET_ID", "CONCERNS_PUBLIC_URL", "CONCERNS_LINK_SECRET",
  "CONCERNS_GVIZ_BASE", "CONCERNS_TIMEZONE", "CRON_SECRET", "CONCERNS_CRON_SECRET"
];

const SENDER = "management@actinst.com";
const TAB = "Form Responses 2";
const SHEET = "1yMDupmNXt94IUvJ6NpC2YFSZVEbs0roVvXqcna7QM7M"; // the default CONCERNS_SHEET_ID
const OAUTH = {
  GOOGLE_OAUTH_CLIENT_ID: "client-id.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
  GOOGLE_OAUTH_REFRESH_TOKEN: "1//refresh-token"
};
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const SA_JSON = JSON.stringify({
  type: "service_account",
  client_email: "control-center@automatic-vent-516723-r1.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" })
});

const BASE_ENV = {
  CONCERNS_RESPONSE_SHEET: TAB,
  CONCERNS_PUBLIC_URL: "https://controlcenter.acti.ph",
  CONCERNS_LINK_SECRET: "link-secret",
  GOOGLE_SENDER_EMAIL: SENDER,
  GOOGLE_SERVICE_ACCOUNT_JSON: SA_JSON,
  CRON_SECRET: "s3cret"
};

/* ---------- fake Google ---------- */

let server;
let base;
let calls;
let respond;
let sheet;
let gvizMode;   // "signin" (the sheet is restricted) | "public" (anyone with the link)
let sheetsMode; // "ok" | "forbidden" (the service account has no access)
let tokenMode;  // "ok" | "invalid" (Google rejects the service account key)
let driveMode;  // "ok" | "disabled" (the Drive API cannot be asked what is visible)
let limits;     // the size of every tab, as Google reports it

function newSheet() {
  return {
    [TAB]: [
      ["Timestamp", "Email Address", "Full Name", "Phone", "Program", "Batch", "Concern Category", "Concern Description", "Upload"],
      // an older ticket that the first run must adopt without e-mailing
      ["2026-12-01 09:15:00", "old@example.com", "Old Student", "", "", "", "Payment", "Old concern", "",
        "TKT-2026-0005", "On-Process", "48 hours", dayOffset(30), "", "", "", ""],
      // the new answer
      ["2026-12-03 10:00:00", "student@example.com", "Juan Dela Cruz", "09171234567", "BSA", "12", "Certificate", "I need my certificate.", ""]
    ],
    "Form Responses 1": [
      ["Timestamp", "Email Address", "Full Name", "Concern Category", "Concern Description", "Ticket ID", "Status"],
      ["2026-11-20 08:00:00", "older@example.com", "Older Student", "Enrollment", "Old", "TKT-2026-0007", "Resolved"]
    ],
    "Concern Categories": [
      ["Concern Category", "Processing Time", "SLA"],
      ["Certificate", "3-6 weeks", 30],
      ["Payment", "2-3 days", 3]
    ],
    "Staff": [["Staff Name"], ["Abi"], ["Sarah"]]
  };
}

/* The grid of every tab. A write past it is refused the way Google refuses
   it ("exceeds grid limits"), unless the grid was made larger first. The
   response tab has no room for the seventeen managed columns. */
function newLimits() {
  return {
    [TAB]: { rows: 102, columns: 18 },
    "Form Responses 1": { rows: 101, columns: 12 },
    "Concern Categories": { rows: 100, columns: 3 },
    "Staff": { rows: 100, columns: 2 }
  };
}

const colToIndex = (letters) => [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;

/* "K5", "A1:ZZ1", "A1:ZZ" (open-ended) */
function parseA1(range) {
  const m = /^([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/.exec(range);
  if (!m) throw new Error(`bad range: ${range}`);
  return {
    c1: colToIndex(m[1]),
    r1: m[2] ? Number(m[2]) - 1 : 0,
    c2: m[3] ? colToIndex(m[3]) : null,
    r2: m[4] ? Number(m[4]) - 1 : null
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

function writeRange(tab, a, values) {
  values.forEach((row, dr) => row.forEach((value, dc) => {
    const r = a.r1 + dr;
    const c = a.c1 + dc;
    while (tab.length <= r) tab.push([]);
    while (tab[r].length <= c) tab[r].push("");
    tab[r][c] = value;
  }));
}

/* A tab as the public "Google Visualization" endpoint returns it */
function gvizBody(values) {
  const grid = Array.isArray(values) ? values : [];
  const headers = (grid[0] || []).map(v => String(v === null || v === undefined ? "" : v));
  const table = {
    cols: headers.map(label => ({ id: "", label, type: "string" })),
    rows: grid.slice(1).map(cells => ({ c: (Array.isArray(cells) ? cells : []).map(v => ({ v: v === undefined ? null : v })) }))
  };
  return `/*O_o*/\ngoogle.visualization.Query.setResponse(${JSON.stringify({ version: "0.6", status: "ok", table })});`;
}

function googleDefault(req, entry) {
  if (req.url === "/token") {
    if (entry.form.grant_type === "refresh_token") return { body: { access_token: "user-token-1", expires_in: 3600 } };
    if (entry.form.grant_type === "urn:ietf:params:oauth:grant-type:jwt-bearer") {
      if (tokenMode === "invalid") return { status: 400, body: { error: "invalid_grant", error_description: "Invalid JWT Signature." } };
      return { body: { access_token: "sa-token", expires_in: 3600 } };
    }
  }
  if (req.url === "/gmail/v1/users/me/messages/send") return { body: { id: `msg-${calls.filter(c => c.url === req.url).length}` } };
  if (req.url === "/gmail/v1/users/me/profile") return { body: { emailAddress: SENDER } };

  const parsed = new URL(req.url, "http://x");
  const pathname = decodeURIComponent(parsed.pathname);

  // the public link the dashboard reads through
  if (/\/gviz\/tq$/.test(pathname)) {
    if (gvizMode !== "public") return { status: 200, html: "<html><body>Sign in to continue to Google Sheets</body></html>" };
    const byName = parsed.searchParams.get("sheet");
    const gid = parsed.searchParams.get("gid");
    const title = byName || Object.keys(sheet)[Number(gid)];
    if (!title || !sheet[title]) {
      return { body: `/*O_o*/\ngoogle.visualization.Query.setResponse(${JSON.stringify({ version: "0.6", status: "error", errors: [{ reason: "not_found", message: `Sheet not found: ${byName || gid}` }] })});` };
    }
    return { body: gvizBody(sheet[title]) };
  }
  // the student form (public when it answers without a sign-in)
  if (pathname === "/forms/d/test/viewform") return { status: 200, html: "<html><body>ACTI Student Concerns</body></html>" };

  // what the service account can see (named in the "not found" message)
  if (pathname === "/drive/v3/files") {
    if (driveMode === "disabled") return { status: 403, body: { error: { code: 403, message: "Drive API has not been used in project 1 before or it is disabled." } } };
    return { body: { files: [
      { id: SHEET, name: "Student Concerns (Responses)" },
      { id: "1FileResponsesSpreadsheetId000000000000", name: "Student Concerns (File responses)" }
    ] } };
  }

  const prefix = "/v4/spreadsheets/"; // sheets.googleapis.com (not www.googleapis.com/sheets/v4)
  if (pathname.startsWith(prefix)) {
    if (sheetsMode === "forbidden") return { status: 403, body: { error: { code: 403, message: "The caller does not have permission." } } };
    if (sheetsMode === "missing") return { status: 404, body: { error: { code: 404, message: "Requested entity was not found." } } };
    const rest = pathname.slice(prefix.length);
    if (rest.endsWith("/values:batchUpdate")) {
      const data = (entry.json && entry.json.data) || [];
      for (let i = 0; i < data.length; i++) {
        const { title, a1 } = splitRange(data[i].range);
        const limit = limits[title];
        if (!limit) continue;
        const rows = data[i].values.length;
        const cols = Math.max(...data[i].values.map(row => row.length));
        const lastRow = (a1.r2 === null ? a1.r1 : a1.r2) + rows - 1;
        const lastCol = (a1.c2 === null ? a1.c1 : a1.c2) + cols - 1;
        if (lastRow >= limit.rows || lastCol >= limit.columns) {
          const message = `Invalid data[${i}]: Range (${data[i].range}) exceeds grid limits. Max rows: ${limit.rows}, max columns: ${limit.columns}`;
          return { status: 400, body: { error: { code: 400, message } } };
        }
      }
      let updated = 0;
      data.forEach(item => {
        const { title, a1 } = splitRange(item.range);
        if (!sheet[title]) throw new Error(`no such tab: ${title}`);
        writeRange(sheet[title], a1, item.values);
        updated += item.values.reduce((n, row) => n + row.length, 0);
      });
      return { body: { spreadsheetId: "sheet", totalUpdatedCells: updated } };
    }
    // spreadsheets.batchUpdate: the only request the app makes is a larger grid
    if (rest.endsWith(":batchUpdate")) {
      ((entry.json && entry.json.requests) || []).forEach(request => {
        const props = request.updateSheetProperties && request.updateSheetProperties.properties;
        const title = props ? Object.keys(sheet)[props.sheetId] : "";
        if (!title || !limits[title]) throw new Error("unknown sheet in batchUpdate");
        if (props.gridProperties && props.gridProperties.columnCount) limits[title].columns = props.gridProperties.columnCount;
        if (props.gridProperties && props.gridProperties.rowCount) limits[title].rows = props.gridProperties.rowCount;
      });
      return { body: { spreadsheetId: "sheet", replies: [{}] } };
    }
    const read = /^(.+)\/values\/(.+)$/.exec(rest);
    if (read) {
      const { title, a1 } = splitRange(read[2]);
      if (!sheet[title]) return { status: 400, body: { error: { code: 400, message: `Unable to parse range: ${read[2]}` } } };
      return { body: { range: read[2], majorDimension: "ROWS", values: readRange(sheet[title], a1) } };
    }
    return { body: { sheets: Object.keys(sheet).map((title, i) => ({
      properties: { sheetId: i, title, gridProperties: { rowCount: limits[title].rows, columnCount: limits[title].columns } }
    })) } };
  }
  return { status: 404, body: { error: { message: "not found" } } };
}

before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => {
      let json = null;
      try { json = body ? JSON.parse(body) : null; } catch (_) { /* form body */ }
      const entry = {
        method: req.method,
        url: req.url,
        auth: req.headers.authorization || "",
        form: Object.fromEntries(new URLSearchParams(body)),
        body,
        json
      };
      calls.push(entry);
      let reply;
      try { reply = respond(req, entry); }
      catch (e) { reply = { status: 500, body: { error: { message: String(e && e.message || e) } } }; }
      if (reply.html !== undefined) {
        res.writeHead(reply.status || 200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(reply.html);
        return;
      }
      res.writeHead(reply.status || 200, { "Content-Type": "application/json" });
      // a string body (the gviz payload) is sent as it is
      res.end(typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body === undefined ? {} : reply.body));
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
  sheet = newSheet();
  limits = newLimits();
  gvizMode = "signin";
  sheetsMode = "ok";
  tokenMode = "ok";
  driveMode = "ok";
  // every test starts with a fresh database (the store keeps db.json in WORK_DIR)
  fs.rmSync(path.join(WORK_DIR, "db.json"), { force: true });
});

/* ---------- helpers ---------- */

function load(env) {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, {
    GOOGLE_TOKEN_URL: `${base}/token`,
    GOOGLE_API_BASE: base,
    GOOGLE_SHEETS_BASE: base,
    CONCERNS_GVIZ_BASE: base,
    CONCERNS_TIMEZONE: "Asia/Manila"
  }, env);
  return {
    google: require(path.join(ROOT, "api/_google.js")),
    mailer: require(path.join(ROOT, "api/_mailer.js")),
    lib: require(path.join(ROOT, "api/_concerns.js")),
    store: require(path.join(ROOT, "api/_store.js")),
    concerns: require(path.join(ROOT, "api/concerns.js")),
    cron: require(path.join(ROOT, "api/concerns-cron.js"))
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

const cell = (row, name) => {
  const headers = sheet[TAB][0];
  const col = headers.indexOf(name);
  return col < 0 ? undefined : row[col];
};
const rowOf = (ticketId) => sheet[TAB].find(row => cell(row, "Ticket ID") === ticketId);
const sendCalls = () => calls.filter(c => c.url === "/gmail/v1/users/me/messages/send");

/* A date as the sheet writes it (YYYY-MM-DD), `days` from today in the sheet's time zone */
function dayOffset(days) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const get = (type) => Number(parts.find(p => p.type === type).value);
  return new Date(Date.UTC(get("year"), get("month") - 1, get("day") + days)).toISOString().slice(0, 10);
}
/* The same day as the notices write it: "Dec 1, 2026" */
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const niceDay = (days) => {
  const [y, m, d] = dayOffset(days).split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
};

/* The older ticket of the fixture, with one of its managed cells changed */
const OLD_MANAGED = ["Ticket ID", "Status", "Processing Time", "Target Date", "Message to Student", "Status Updated", "Last Email Sent", "Last Notified Status"];
const oldTicket = (name, value) => { sheet[TAB][1][9 + OLD_MANAGED.indexOf(name)] = value; };

/* Headers + the decoded text of every MIME part */
function sentMail(entry) {
  const mime = Buffer.from(JSON.parse(entry.body).raw, "base64url").toString("utf8");
  const parts = [...mime.matchAll(/\r\n\r\n([A-Za-z0-9+/=\r\n]+)\r\n--/g)]
    .map(m => Buffer.from(m[1].replace(/\r\n/g, ""), "base64").toString("utf8"));
  return { mime, text: parts.join("\n") };
}

/* The Subject header, decoded (it is base64 when it is not plain ASCII) */
function subjectOf(mime) {
  const line = /^Subject: (.*)$/m.exec(mime);
  const raw = line ? line[1].trim() : "";
  const encoded = /^=\?UTF-8\?B\?(.*)\?=$/.exec(raw);
  return encoded ? Buffer.from(encoded[1], "base64").toString("utf8") : raw;
}

/* A signed-in super admin (u0 = actinst.admin@gmail.com is in the seed) */
async function staffRequest(m, body) {
  await m.store.create("sessions", { id: "s1", userId: "u0", email: "actinst.admin@gmail.com" });
  const req = Readable.from([Buffer.from(JSON.stringify(body), "utf8")]);
  req.method = "POST";
  req.url = "/api/concerns";
  req.headers = { cookie: "cc_sid=s1", "content-type": "application/json", host: "controlcenter.acti.ph" };
  const res = makeRes();
  await m.concerns(req, res);
  return res;
}

/* The dashboard of a signed-in super admin (u0 = actinst.admin@gmail.com) */
async function dashboardRequest(m) {
  await m.store.create("sessions", { id: "s1", userId: "u0", email: "actinst.admin@gmail.com" });
  const res = makeRes();
  await m.concerns({ method: "GET", url: "/api/concerns?refresh=1", headers: { cookie: "cc_sid=s1", host: "controlcenter.acti.ph" } }, res);
  return res;
}
const gvizCalls = () => calls.filter(c => /\/gviz\/tq/.test(c.url));
const FORM_ENV = () => ({ CONCERNS_FORM_URL: `${base}/forms/d/test/viewform` });

/* ---------- tests ---------- */

test("a new answer becomes a Pending ticket and the student is e-mailed through OAuth", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  const result = await m.concerns.processNewTickets({ headers: {} });

  assert.deepEqual(result.created, ["TKT-2026-0008"], "numbering continues from the highest ID in every Form Responses tab");
  assert.deepEqual(result.notified, ["TKT-2026-0008"]);
  assert.deepEqual(result.staffNotified, [], "the Staff tab lists no e-mail address");
  assert.deepEqual(result.errors, []);

  const row = rowOf("TKT-2026-0008");
  assert.equal(cell(row, "Status"), "Pending");
  assert.equal(cell(row, "Processing Time"), "3-6 weeks");
  assert.match(cell(row, "Target Date"), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(cell(row, "Last Notified Status"), "Pending");
  assert.match(cell(row, "Last Email Sent"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

  // the older ticket is adopted silently: marked, never e-mailed
  const old = rowOf("TKT-2026-0005");
  assert.equal(cell(old, "Last Notified Status"), "On-Process");
  assert.equal(cell(old, "Status"), "On-Process");

  assert.equal(sendCalls().length, 1);
  assert.equal(sendCalls()[0].auth, "Bearer user-token-1");
  const mail = sentMail(sendCalls()[0]);
  assert.match(mail.mime, /^From: .*<management@actinst\.com>/m);
  assert.match(mail.mime, /^To: .*<student@example\.com>/m);
  assert.equal(subjectOf(mail.mime), "Student Concern Received \u2013 Ticket #TKT-2026-0008");
  assert.match(mail.text, /Hi Juan!/);
  assert.match(mail.text, /I need my certificate\./);
  assert.match(mail.text, /Certificate \u2014 3-6 weeks/);

  // Sheets went through the service account
  assert.ok(calls.some(c => c.url === "/token" && c.form.grant_type.includes("jwt-bearer")));
});

test("a second run does not create or e-mail the ticket again", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];
  const again = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(again.created, []);
  assert.deepEqual(again.notified, []);
  assert.equal(sendCalls().length, 0);
});

test("an edited template is the text of the ticket e-mail", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.store.create("concerns_templates", {
    id: "acknowledgment",
    template: {
      ...m.mailer.DEFAULT_TEMPLATES.acknowledgment,
      subject: "ACTI: ticket {{ticket_id}}",
      body: "Hello {{student}},\n\nWe have your {{concern}} concern."
    }
  });

  const result = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(result.notified, ["TKT-2026-0008"]);
  const mail = sentMail(sendCalls()[0]);
  assert.match(mail.mime, /^Subject: ACTI: ticket TKT-2026-0008/m);
  assert.match(mail.text, /Hello Juan Dela Cruz,/);
  assert.match(mail.text, /We have your Certificate concern\./);
});

test("a revoked grant: the ticket is created, the failure is reported, and the e-mail is retried later", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  respond = (req, entry) => req.url === "/token" && entry.form.grant_type === "refresh_token"
    ? { status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } }
    : googleDefault(req, entry);

  const first = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(first.created, ["TKT-2026-0008"]);
  assert.deepEqual(first.notified, []);
  assert.equal(first.errors.length, 1);
  assert.equal(first.errors[0].ticketId, "TKT-2026-0008");
  assert.equal(first.errors[0].code, "gmail_reauth_required");
  assert.match(first.errors[0].error, /\/api\/google\/connect/);
  assert.ok(!cell(rowOf("TKT-2026-0008"), "Last Notified Status"), "not marked as notified, so it is retried");
  assert.equal(sendCalls().length, 0);

  // after re-running /api/google/connect and updating the token
  respond = googleDefault;
  process.env.GOOGLE_OAUTH_REFRESH_TOKEN = "1//new-refresh-token";
  const second = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(second.created, []);
  assert.deepEqual(second.notified, ["TKT-2026-0008"]);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Last Notified Status"), "Pending");
  assert.equal(sendCalls().length, 1);
});

test("without the OAuth token the legacy service-account sender still works", async () => {
  const m = load(BASE_ENV);
  assert.equal(m.google.gmailMode(), "service-account");
  const result = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(result.notified, ["TKT-2026-0008"]);
  assert.equal(sendCalls().length, 1);
  assert.equal(sendCalls()[0].auth, "Bearer sa-token");
});

test("without any Google credentials the module stays view-only", async () => {
  const m = load({ CONCERNS_RESPONSE_SHEET: TAB });
  assert.deepEqual(await m.concerns.processNewTickets({ headers: {} }), { skipped: "not_configured" });
  assert.equal(calls.length, 0);
});

test("staff action: Needs More Proof updates the sheet and e-mails a signed upload link", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];

  const res = await staffRequest(m, { action: "needs_more", ticketId: "TKT-2026-0008", message: "Please upload your receipt." });
  assert.equal(res.statusCode, 200);
  const data = JSON.parse(res.body);
  assert.equal(data.status, "Needs More Proof/Details");
  assert.equal(data.email.sent, true);

  const row = rowOf("TKT-2026-0008");
  assert.equal(cell(row, "Status"), "Needs More Proof/Details");
  assert.equal(cell(row, "Message to Student"), "Please upload your receipt.");
  assert.match(cell(row, "SLA Paused At"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(cell(row, "Last Notified Status"), "Needs More Proof/Details");

  assert.equal(sendCalls().length, 1);
  const mail = sentMail(sendCalls()[0]);
  assert.equal(subjectOf(mail.mime), "Ticket #TKT-2026-0008 \u2013 Action needed: more details required");
  const link = /https:\/\/controlcenter\.acti\.ph\/upload\.html\?ticket=TKT-2026-0008&token=([^\s"]+)/.exec(mail.text);
  assert.ok(link, "the e-mail carries the upload link");
  const token = decodeURIComponent(link[1]);
  assert.equal(m.lib.verifyUploadToken("TKT-2026-0008", token), true);
  assert.equal(m.lib.verifyUploadToken("TKT-2026-0009", token), false, "the link is bound to its ticket");
});

test("staff action: the last managed columns are added when the tab ends at its last column", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  // The live sheet: the form's answers and the first managed columns fill the
  // grid, and four managed columns are still missing. Google refuses a header
  // written past the last column ("exceeds grid limits").
  const form = ["Timestamp", "Email Address", "Full Name", "Phone", "Program", "Batch", "Concern Category", "Concern Description", "Upload"];
  const managed = ["Ticket ID", "Status", "Processing Time", "Target Date", "Message to Student", "Status Updated", "Last Email Sent", "Last Notified Status", "Resolved By", "Resolved At", "Complexity", "Additional Proof", "Proof Received"];
  const headers = form.concat(managed);
  const answer = headers.map(() => "");
  const put = (name, value) => { answer[headers.indexOf(name)] = value; };
  put("Timestamp", "2026-12-04 06:48:25");
  put("Email Address", "student@example.com");
  put("Full Name", "Juan Dela Cruz");
  put("Concern Category", "Certificate");
  put("Ticket ID", "TKT-2026-0008");
  put("Status", "Pending");
  put("Processing Time", "3-6 weeks");
  put("Target Date", "2026-12-10");
  const width = headers.length; // the fake writes into this array: keep the size from before
  sheet[TAB] = [headers, answer];
  limits[TAB] = { rows: 102, columns: width };

  const res = await staffRequest(m, { action: "needs_more", ticketId: "TKT-2026-0008", message: "Please upload your receipt." });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(JSON.parse(res.body).status, "Needs More Proof/Details");

  assert.equal(limits[TAB].columns, width + 4, "the grid was made four columns larger before the headers were written");
  assert.equal(sheet[TAB][0][width], "Resolution Attachment");
  assert.equal(sheet[TAB][0][width + 1], "SLA Paused At");
  assert.equal(sheet[TAB][0][width + 2], "Message from Student");
  assert.equal(sheet[TAB][0][width + 3], "Overdue Notified At");
  const row = rowOf("TKT-2026-0008");
  assert.equal(cell(row, "Status"), "Needs More Proof/Details");
  assert.match(cell(row, "SLA Paused At"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(sendCalls().length, 1, "the student was e-mailed");

  // a second action finds every column and does not touch the grid
  calls = [];
  const again = await staffRequest(m, { action: "on_process", ticketId: "TKT-2026-0008" });
  assert.equal(again.statusCode, 200, again.body);
  assert.equal(calls.filter(c => c.url.endsWith(":batchUpdate") && !c.url.endsWith("/values:batchUpdate")).length, 0);
});

test("a new ticket is announced to the staff assigned to its concerns", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  // Certificate is handled by Mon / Eds / Abi; only two of them have an address
  sheet.Staff = [["Staff Name", "Email"], ["Abi", "abi@acti.ph"], ["Sarah", "sarah@acti.ph"], ["Mon", "mon@acti.ph"]];

  const result = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(result.created, ["TKT-2026-0008"]);
  assert.deepEqual(result.notified, ["TKT-2026-0008"]);
  assert.deepEqual(result.staffNotified.slice().sort(), ["abi@acti.ph", "mon@acti.ph"]);
  assert.deepEqual(result.errors, []);

  assert.equal(sendCalls().length, 3, "the student, then the two staff members");
  const staff = sendCalls().slice(1).map(sentMail);
  for (const mail of staff) {
    assert.equal(subjectOf(mail.mime), "[New ticket TKT-2026-0008] Certificate - Juan Dela Cruz");
    assert.match(mail.text, /Certificate \u2014 3-6 weeks \u2014 assigned to Mon \/ Eds \/ Abi/);
    assert.match(mail.text, /Student: Juan Dela Cruz/);
    assert.match(mail.text, /Open in Google Sheets: https:\/\/docs\.google\.com\/spreadsheets\/d\/1yMDupmNXt94IUvJ6NpC2YFSZVEbs0roVvXqcna7QM7M\/edit#gid=0&range=A3/);
  }
  assert.deepEqual(staff.map(mail => /^To: (.*)$/m.exec(mail.mime)[1]).sort(), ["Abi <abi@acti.ph>", "Mon <mon@acti.ph>"]);

  // a second run does not announce it again
  calls = [];
  const again = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(again.created, []);
  assert.deepEqual(again.staffNotified, []);
  assert.equal(sendCalls().length, 0);
});

test("an answer of the current form: its sub-category and details reach the student, the staff and the dashboard", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  sheet.Staff = [["Staff Name", "Email"], ["Ten", "ten@acti.ph"], ["Sarah", "sarah@acti.ph"], ["Eds", "eds@acti.ph"]];
  sheet[TAB] = [
    NEW_FORM_HEADERS,
    newFormRow({
      A: "12/4/2026 14:48:25", B: "student@example.com", C: "Juan Dela Cruz", D: "09171234567",
      E: "CFAS - CERTIFIED FUNDAMENTAL ACCOUNTING SPECIALIST", F: "Learning Management System (LMS)", G: "11",
      I: "https://drive.google.com/open?id=1kw_0nb8MOApsLSD78UdAHsMrprf0RGfb",
      M: "Cannot access quiz", N: "juan.lms", O: "Quiz 3", AD: "Urgent"
    })
  ];

  const result = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(result.created, ["TKT-2026-0008"]);
  assert.deepEqual(result.notified, ["TKT-2026-0008"]);
  assert.deepEqual(result.staffNotified.slice().sort(), ["eds@acti.ph", "sarah@acti.ph", "ten@acti.ph"]);
  assert.deepEqual(result.errors, []);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Processing Time"), "within 24 hours");

  assert.equal(sendCalls().length, 4, "the student, then the three staff members");
  const student = sentMail(sendCalls()[0]);
  assert.match(student.text, /Learning Management System \(LMS\) \u203a Cannot access quiz \u2014 within 24 hours/);
  assert.match(student.text, /Details you submitted\nLMS username\/Full Name\/Email: juan\.lms\nQuiz number\/Module\/Video: Quiz 3\nLevel of Urgency: Urgent/);
  assert.ok(!student.text.includes("Your concern (as submitted)"), "the description was left blank");

  for (const entry of sendCalls().slice(1)) {
    const mail = sentMail(entry);
    assert.equal(subjectOf(mail.mime), "[New ticket TKT-2026-0008] Learning Management System (LMS) \u203a Cannot access quiz - Juan Dela Cruz");
    assert.match(mail.text, /Learning Management System \(LMS\) \u203a Cannot access quiz \u2014 within 24 hours \u2014 assigned to Ten \/ Sarah \/ Eds \/ Sir Jun/);
    assert.match(mail.text, /Details from the form\nLMS username\/Full Name\/Email: juan\.lms\nQuiz number\/Module\/Video: Quiz 3\nLevel of Urgency: Urgent/);
    assert.match(mail.text, /Attachment: https:\/\/drive\.google\.com\/open\?id=1kw_0nb8MOApsLSD78UdAHsMrprf0RGfb/);
  }

  // the dashboard shows what the form answered
  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 200);
  const ticket = JSON.parse(res.body).data.tickets.find(t => t.ticketId === "TKT-2026-0008");
  assert.equal(ticket.concerns, "Learning Management System (LMS)");
  assert.deepEqual(ticket.subCategories, ["Cannot access quiz"]);
  assert.equal(ticket.description, "");
  assert.deepEqual(ticket.answers, [
    { label: "LMS username/Full Name/Email", value: "juan.lms" },
    { label: "Quiz number/Module/Video", value: "Quiz 3" },
    { label: "Level of Urgency", value: "Urgent" }
  ]);
  assert.equal(ticket.handlers, "Ten / Sarah / Eds / Sir Jun");
  assert.deepEqual(ticket.attachments, ["https://drive.google.com/open?id=1kw_0nb8MOApsLSD78UdAHsMrprf0RGfb"]);
});

test("staff action: On-Process e-mails the student, with the optional message", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];

  const res = await staffRequest(m, { action: "on_process", ticketId: "TKT-2026-0008", message: "Your LMS access is fixed." });
  assert.equal(res.statusCode, 200);
  const data = JSON.parse(res.body);
  assert.equal(data.status, "On-Process");
  assert.equal(data.email.sent, true);

  const row = rowOf("TKT-2026-0008");
  assert.equal(cell(row, "Status"), "On-Process");
  assert.equal(cell(row, "Message to Student"), "Your LMS access is fixed.");
  assert.equal(cell(row, "Last Notified Status"), "On-Process");

  assert.equal(sendCalls().length, 1);
  const mail = sentMail(sendCalls()[0]);
  assert.equal(subjectOf(mail.mime), "Ticket #TKT-2026-0008 \u2013 Your concern is now being processed");
  assert.match(mail.text, /Message\n\nYour LMS access is fixed\./);
  assert.match(mail.text, /Certificate \u2014 3-6 weeks/);

  // already On-Process: nothing is written and nothing is sent
  calls = [];
  const again = await staffRequest(m, { action: "on_process", ticketId: "TKT-2026-0008" });
  assert.equal(JSON.parse(again.body).email.skipped, true);
  assert.equal(sendCalls().length, 0);
});

test("staff action: resend on a Pending ticket sends the pending notice", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];

  const res = await staffRequest(m, { action: "resend", ticketId: "TKT-2026-0008" });
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body).email.sent, true);
  assert.equal(sendCalls().length, 1);
  const mail = sentMail(sendCalls()[0]);
  assert.equal(subjectOf(mail.mime), "Ticket #TKT-2026-0008 \u2013 Your concern is pending review");
  assert.match(mail.text, /Message\n\nNo additional message was provided\./);
});

test("staff action: with a revoked grant the sheet is still updated and the error names the fix", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];
  // the cached access token stops working and the refresh is refused
  respond = (req, entry) => {
    if (req.url === "/token" && entry.form.grant_type === "refresh_token") return { status: 400, body: { error: "invalid_grant" } };
    if (req.url === "/gmail/v1/users/me/messages/send") return { status: 401, body: { error: { code: 401, message: "Invalid Credentials" } } };
    return googleDefault(req, entry);
  };

  const res = await staffRequest(m, { action: "on_process", ticketId: "TKT-2026-0008" });
  assert.equal(res.statusCode, 200);
  const first = JSON.parse(res.body);
  assert.equal(first.status, "On-Process");
  assert.equal(first.email.sent, false, "On-Process e-mails the student, and that failed");
  assert.equal(first.email.code, "gmail_reauth_required");
  assert.equal(cell(rowOf("TKT-2026-0008"), "Last Notified Status"), "Pending", "not marked as notified for On-Process, so it can be resent");

  const res2 = await staffRequest(m, { action: "resend", ticketId: "TKT-2026-0008" });
  assert.equal(res2.statusCode, 200);
  const data = JSON.parse(res2.body);
  assert.equal(data.email.sent, false);
  assert.equal(data.email.code, "gmail_reauth_required");
  assert.match(data.email.error, /\/api\/google\/connect/);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Status"), "On-Process");
});

test("staff action: an unknown ticket and an unknown action are refused", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  let res = await staffRequest(m, { action: "on_process", ticketId: "TKT-2026-9999" });
  assert.equal(res.statusCode, 404);
  res = await staffRequest(m, { action: "explode", ticketId: "TKT-2026-0005" });
  assert.equal(res.statusCode, 400);
});

test("the cron route still requires the bearer secret", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  const run = async (headers) => {
    const res = makeRes();
    await m.cron({ method: "GET", url: "/api/concerns/cron", headers }, res);
    return res;
  };
  assert.equal((await run({})).statusCode, 401);
  assert.equal((await run({ authorization: "Bearer wrong" })).statusCode, 401);
  const ok = await run({ authorization: "Bearer s3cret" });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(JSON.parse(ok.body).result.created, ["TKT-2026-0008"]);
  assert.deepEqual(JSON.parse(ok.body).overdue.notified, []);
});

/* ---------- overdue ---------- */

test("overdue: an open concern past its target date is reported once to the office and its handlers", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  sheet.Staff = [["Staff Name", "Email"], ["Abi", "abi@acti.ph"], ["Sarah", "sarah@acti.ph"], ["Sir Jun", "jun@acti.ph"]];
  oldTicket("Target Date", dayOffset(-3));
  await m.concerns.processNewTickets({ headers: {} }); // the ticket is adopted first
  calls = [];

  const result = await m.concerns.processOverdue();
  assert.deepEqual(result.notified, ["TKT-2026-0005"]);
  assert.deepEqual(result.errors, []);

  assert.equal(sendCalls().length, 1);
  const mail = sentMail(sendCalls()[0]);
  // Payment is handled by Sir Jun / Abi / Sarah / Eds; Eds has no address in the Staff tab
  assert.equal(/^To: (.*)$/m.exec(mail.mime)[1], "management@actinst.com, jun@acti.ph, abi@acti.ph, sarah@acti.ph");
  assert.equal(subjectOf(mail.mime), "Ticket #TKT-2026-0005 \u2013 Overdue by 3 days");
  assert.match(mail.text, /^This concern is overdue/);
  assert.match(mail.text, /Ticket number: TKT-2026-0005/);
  assert.match(mail.text, /Status: On-Process/);
  assert.match(mail.text, /Student: Old Student/);
  assert.match(mail.text, /Email: old@example\.com/);
  assert.match(mail.text, /Concern: Payment/);
  assert.match(mail.text, /Description: Old concern/);
  assert.match(mail.text, new RegExp(`Target date: ${niceDay(-3)}`));
  assert.match(mail.text, /Days overdue: 3 days/);
  assert.match(mail.text, /Can be handled by: Sir Jun \/ Abi \/ Sarah \/ Eds/);
  assert.match(mail.text, /Open the dashboard: https:\/\/controlcenter\.acti\.ph\/dashboard\.html#\/studentconcerns/);
  assert.match(cell(rowOf("TKT-2026-0005"), "Overdue Notified At"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

  // a second run does not warn again
  calls = [];
  const again = await m.concerns.processOverdue();
  assert.deepEqual(again.notified, []);
  assert.deepEqual(again.errors, []);
  assert.equal(sendCalls().length, 0);
});

test("overdue: a resolved concern, and one whose target date is today or later, are not reported", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  oldTicket("Target Date", dayOffset(-5));
  oldTicket("Status", "Resolved");
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];
  assert.deepEqual((await m.concerns.processOverdue()).notified, []);
  assert.equal(sendCalls().length, 0);

  oldTicket("Status", "On-Process");
  oldTicket("Target Date", dayOffset(0)); // due today: not overdue yet
  assert.deepEqual((await m.concerns.processOverdue()).notified, []);
  assert.equal(sendCalls().length, 0);

  oldTicket("Target Date", dayOffset(-1));
  assert.deepEqual((await m.concerns.processOverdue()).notified, ["TKT-2026-0005"]);
  assert.equal(subjectOf(sentMail(sendCalls()[0]).mime), "Ticket #TKT-2026-0005 \u2013 Overdue by 1 day");
});

test("overdue: a warning that could not be sent is not stamped and is tried again", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  oldTicket("Target Date", dayOffset(-2));
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];
  respond = (req, entry) => {
    if (req.url === "/gmail/v1/users/me/messages/send") return { status: 403, body: { error: { code: 403, message: "Insufficient Permission" } } };
    return googleDefault(req, entry);
  };

  const failed = await m.concerns.processOverdue();
  assert.deepEqual(failed.notified, []);
  assert.equal(failed.errors.length, 1);
  assert.equal(failed.errors[0].ticketId, "TKT-2026-0005");
  assert.match(failed.errors[0].error, /Insufficient Permission/);
  assert.ok(!cell(rowOf("TKT-2026-0005"), "Overdue Notified At"), "no stamp: the ticket is still waiting for its warning");

  respond = googleDefault;
  const sent = await m.concerns.processOverdue();
  assert.deepEqual(sent.notified, ["TKT-2026-0005"]);
  assert.match(cell(rowOf("TKT-2026-0005"), "Overdue Notified At"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});

test("the cron also warns about overdue concerns", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  oldTicket("Target Date", dayOffset(-1));
  const res = makeRes();
  await m.cron({ method: "GET", url: "/api/concerns/cron", headers: { authorization: "Bearer s3cret" } }, res);
  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.deepEqual(body.result.created, ["TKT-2026-0008"]);
  assert.deepEqual(body.overdue.notified, ["TKT-2026-0005"]);
  assert.match(cell(rowOf("TKT-2026-0005"), "Overdue Notified At"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});

test("the cron still warns about overdue concerns when a ticket could not be created", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  oldTicket("Target Date", dayOffset(-1));
  // the first read of the response tab fails: the ticket cannot be created
  let refused = false;
  respond = (req, entry) => {
    const pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (!refused && /\/values\/'Form Responses 2'/.test(pathname)) {
      refused = true;
      return { status: 500, body: { error: { code: 500, message: "Internal error encountered." } } };
    }
    return googleDefault(req, entry);
  };

  const res = makeRes();
  await m.cron({ method: "GET", url: "/api/concerns/cron", headers: { authorization: "Bearer s3cret" } }, res);
  assert.equal(res.statusCode, 500);
  const body = JSON.parse(res.body);
  assert.equal(body.error, "Processing failed");
  assert.deepEqual(body.overdue.notified, ["TKT-2026-0005"]);
  assert.equal(sendCalls().length, 1, "only the overdue warning went out");
});

test("dashboard: opening it warns about an overdue concern and shows when the warning went out", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  oldTicket("Target Date", dayOffset(-2));
  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 200);
  const { data } = JSON.parse(res.body);
  const ticket = data.tickets.find(t => t.ticketId === "TKT-2026-0005");
  assert.equal(ticket.overdue, true);
  assert.match(ticket.overdueNotified, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(data.summary.overdue, 1);
  // the student is told about the new ticket, then the staff get the warning
  assert.equal(sendCalls().length, 2);
  assert.equal(subjectOf(sentMail(sendCalls()[1]).mime), "Ticket #TKT-2026-0005 \u2013 Overdue by 2 days");
});

/* ---------- reading the sheet ---------- */

test("dashboard: a restricted sheet is read through the service account", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  // the form's timestamp arrives as a Sheets serial number through the API
  sheet[TAB][2][0] = 25569 + Date.UTC(2026, 11, 3, 10, 0, 0) / 86400000;

  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 200);
  const { data } = JSON.parse(res.body);

  assert.equal(data.responseSheet, TAB);
  assert.equal(data.summary.total, 2);
  const fresh = data.tickets.find(t => t.ticketId === "TKT-2026-0008");
  assert.ok(fresh, "the new answer became a ticket");
  assert.equal(fresh.status, "Pending");
  assert.equal(fresh.student, "Juan Dela Cruz");
  assert.equal(fresh.email, "student@example.com");
  assert.equal(fresh.submitted, "2026-12-03 10:00");
  assert.equal(fresh.processingTime, "3-6 weeks");
  assert.ok(data.tickets.some(t => t.ticketId === "TKT-2026-0005" && t.status === "On-Process"));

  assert.deepEqual(data.staff, ["Abi", "Sarah"], "the Staff tab came through the service account too");
  assert.equal(data.staffSource, "sheet");
  assert.equal(data.form.public, true);
  assert.equal(data.config.actions, true);
  assert.equal(data.config.email, true);
  assert.equal(data.config.emailMode, "oauth");
  assert.deepEqual(data.processing.created, ["TKT-2026-0008"]);
  assert.deepEqual(data.processing.notified, ["TKT-2026-0008"]);
  assert.equal(sendCalls().length, 1);
  assert.ok(calls.some(c => c.url.startsWith("/v4/spreadsheets/")), "Sheets is called on its own host");
  assert.ok(!calls.some(c => c.url.startsWith("/sheets/v4/")), "never on www.googleapis.com/sheets/v4 (404 there)");
});

test("google client: Sheets uses its own host, Drive and Gmail stay on www.googleapis.com", () => {
  load({});
  const file = path.join(ROOT, "api/_google.js");
  const saved = { api: process.env.GOOGLE_API_BASE, sheets: process.env.GOOGLE_SHEETS_BASE };
  delete process.env.GOOGLE_API_BASE;
  delete process.env.GOOGLE_SHEETS_BASE;
  delete require.cache[require.resolve(file)];
  try {
    const g = require(file);
    assert.equal(g.apiBase, "https://www.googleapis.com");
    assert.equal(g.sheetsBase, "https://sheets.googleapis.com");
  } finally {
    if (saved.api !== undefined) process.env.GOOGLE_API_BASE = saved.api;
    if (saved.sheets !== undefined) process.env.GOOGLE_SHEETS_BASE = saved.sheets;
    delete require.cache[require.resolve(file)];
  }
});

test("dashboard: once the public link is known to be closed it is not asked again", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  await dashboardRequest(m);
  const afterFirst = gvizCalls().length;
  assert.ok(afterFirst > 0);
  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 200);
  assert.equal(gvizCalls().length, afterFirst, "the second load goes straight to the service account");
});

test("dashboard: a public sheet is still read through the public link", async () => {
  gvizMode = "public";
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 200);
  const { data } = JSON.parse(res.body);
  assert.equal(data.summary.total, 2);
  assert.equal(data.staffSource, "sheet");
  assert.ok(gvizCalls().length > 0);
  assert.equal(gvizCalls()[0].url.includes(`sheet=${encodeURIComponent(TAB)}`), true);
});

test("dashboard: restricted sheet and no service account -> 'not shared'", async () => {
  const m = load({ CONCERNS_RESPONSE_SHEET: TAB, ...FORM_ENV() });
  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 502);
  assert.match(JSON.parse(res.body).detail, /Anyone with the link can view/);
});

test("dashboard: the service account has no access to the sheet -> say so", async () => {
  sheetsMode = "forbidden";
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 502);
  const { detail } = JSON.parse(res.body);
  assert.match(detail, /service account as Editor/);
  assert.match(detail, /control-center@automatic-vent-516723-r1\.iam\.gserviceaccount\.com/);
  assert.match(detail, /1yMDup…QM7M/, "the spreadsheet that was asked for");
});

test("dashboard: a wrong sheet id is reported as not found, not as a missing tab", async () => {
  sheetsMode = "missing";
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 502);
  const { detail } = JSON.parse(res.body);
  assert.match(detail, /CONCERNS_SHEET_ID/);
  assert.match(detail, /control-center@automatic-vent-516723-r1\.iam\.gserviceaccount\.com/);
  assert.match(detail, /1yMDup…QM7M/, "the spreadsheet that was asked for");
  assert.match(detail, /Spreadsheets this account can see: Student Concerns \(Responses\) \(1yMDup…QM7M\)/);
});

test("dashboard: when Drive cannot be asked, the 'not found' message says so", async () => {
  sheetsMode = "missing";
  driveMode = "disabled";
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 502);
  assert.match(JSON.parse(res.body).detail, /Spreadsheets this account can see: unknown \(Drive API has not been used/);
});

test("dashboard: a rejected service account key is not reported as a missing sheet", async () => {
  tokenMode = "invalid";
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 502);
  const { detail } = JSON.parse(res.body);
  assert.match(detail, /Google sign-in/);
  assert.doesNotMatch(detail, /was not found/);
});

test("dashboard: a tab that does not exist is skipped for the next candidate", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV(), CONCERNS_RESPONSE_SHEET: "" });
  // "Form Responses 9" does not exist: the Sheets API answers 400 for it
  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 200);
  const { data } = JSON.parse(res.body);
  assert.equal(data.responseSheet, TAB, "the newest existing Form Responses tab is used");
  assert.equal(data.summary.total, 2);
});
