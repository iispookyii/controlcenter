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
  "api/_mailer.js", "api/_concerns.js", "api/concerns.js", "api/_concerns-cron.js"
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
let sessions;   // upload_id -> { info, size, received, parts }
let files;      // file id -> { name, mimeType, content, trashed }
let sessionCount;
let fileCount;
let trashMode;  // "ok" | "forbidden"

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

  // the proofs folder: a small file in one request, a big one in parts
  if (pathname === "/upload/drive/v3/files") {
    if (req.method === "POST" && /^multipart\/related/.test(entry.headers["content-type"] || "")) {
      const meta = /Content-Type: application\/json; charset=UTF-8\r\n\r\n(\{.*?\})\r\n/s.exec(entry.body);
      const info = meta ? JSON.parse(meta[1]) : {};
      const id = `file-${++fileCount}`;
      files.set(id, { name: info.name, mimeType: info.mimeType, content: "the file", trashed: false });
      return { body: { id, name: info.name, webViewLink: `https://drive.google.com/file/d/${id}/view` } };
    }
    if (req.method === "POST") { // uploadType=resumable: Google opens a session
      const info = JSON.parse(entry.body);
      const id = `session-${++sessionCount}`;
      sessions.set(id, { info, size: Number(entry.headers["x-upload-content-length"]), received: 0, parts: [] });
      return { headers: { Location: `${base}/upload/drive/v3/files?uploadType=resumable&upload_id=${id}` }, body: {} };
    }
    if (req.method === "PUT") {
      const session = sessions.get(parsed.searchParams.get("upload_id"));
      if (!session) return { status: 404, body: { error: { code: 404, message: "Invalid upload_id." } } };
      const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(entry.headers["content-range"] || "");
      if (!range || Number(range[1]) !== session.received || Number(range[3]) !== session.size) {
        return { status: 400, body: { error: { code: 400, message: "Invalid request. The Content-Range header is not valid." } } };
      }
      const part = Buffer.from(entry.body, "latin1");
      session.received += part.length;
      session.parts.push(part);
      if (session.received < session.size) return { status: 308, body: {} };
      const id = `file-${++fileCount}`;
      files.set(id, { name: session.info.name, mimeType: session.info.mimeType, content: "the file", trashed: false });
      return { body: { id, name: session.info.name, webViewLink: `https://drive.google.com/file/d/${id}/view` } };
    }
  }
  const permission = /^\/drive\/v3\/files\/([^/]+)\/permissions$/.exec(pathname);
  if (permission) return { body: { id: "anyoneWithLink", type: "anyone", role: "reader" } };
  const oneFile = /^\/drive\/v3\/files\/([^/]+)$/.exec(pathname);
  if (oneFile && parsed.searchParams.get("alt") === "media") {
    const file = files.get(oneFile[1]);
    if (!file) return { status: 404, body: { error: { code: 404, message: "File not found." } } };
    return { body: file.content };
  }
  if (oneFile && req.method === "PATCH") {
    const file = files.get(oneFile[1]);
    if (!file) return { status: 404, body: { error: { code: 404, message: "File not found." } } };
    if (trashMode === "forbidden") return { status: 403, body: { error: { code: 403, message: "Insufficient permissions." } } };
    file.trashed = true;
    return { body: { id: oneFile[1], trashed: true } };
  }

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
        headers: req.headers,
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
      res.writeHead(reply.status || 200, { "Content-Type": "application/json", ...(reply.headers || {}) });
      // a string body (the gviz payload, a downloaded file) is sent as it is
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
  sessions = new Map();
  files = new Map();
  sessionCount = 0;
  fileCount = 0;
  trashMode = "ok";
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
    cron: require(path.join(ROOT, "api/_concerns-cron.js"))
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
  await m.store.create("sessions", { id: "s1", userId: "u0", email: "actinst.admin@gmail.com", authMethod: "google-oauth" });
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
  await m.store.create("sessions", { id: "s1", userId: "u0", email: "actinst.admin@gmail.com", authMethod: "google-oauth" });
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

  assert.equal(limits[TAB].columns, width + 6, "the grid was made six columns larger before the headers were written");
  assert.equal(sheet[TAB][0][width], "Resolution Attachment");
  assert.equal(sheet[TAB][0][width + 1], "SLA Paused At");
  assert.equal(sheet[TAB][0][width + 2], "Message from Student");
  assert.equal(sheet[TAB][0][width + 3], "Overdue Notified At");
  assert.equal(sheet[TAB][0][width + 4], "Staff Attachments");
  assert.equal(sheet[TAB][0][width + 5], "Duplicate Check");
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
    NEW_FORM_HEADERS.slice(), // a copy: the fake Google appends the columns it adds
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

  // already On-Process (for example because the status was typed into the
  // sheet): the button says "send e-mail", so the student is e-mailed
  calls = [];
  const again = await staffRequest(m, { action: "on_process", ticketId: "TKT-2026-0008" });
  assert.equal(JSON.parse(again.body).email.sent, true);
  assert.equal(sendCalls().length, 1);
  assert.equal(subjectOf(sentMail(sendCalls()[0]).mime), "Ticket #TKT-2026-0008 \u2013 Your concern is now being processed");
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

/* ---------- a status changed in the sheet itself ---------- */

const setCell = (ticketId, name, value) => {
  const headers = sheet[TAB][0];
  rowOf(ticketId)[headers.indexOf(name)] = value;
};

test("a status typed into the sheet is e-mailed to the student", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} }); // TKT-2026-0008 is Pending and was acknowledged
  calls = [];

  // the admin changes the status in the Google Sheet, not with the dashboard
  setCell("TKT-2026-0008", "Status", "On-Process");
  setCell("TKT-2026-0008", "Message to Student", "We are fixing your LMS access.");

  const result = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(result.statusNotified, ["TKT-2026-0008"]);
  assert.deepEqual(result.errors, []);
  assert.equal(sendCalls().length, 1);
  const mail = sentMail(sendCalls()[0]);
  assert.match(mail.mime, /^To: .*<student@example\.com>/m);
  assert.equal(subjectOf(mail.mime), "Ticket #TKT-2026-0008 \u2013 Your concern is now being processed");
  assert.match(mail.text, /Message\n\nWe are fixing your LMS access\./);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Last Notified Status"), "On-Process");
  assert.match(cell(rowOf("TKT-2026-0008"), "Last Email Sent"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

  // a second run does not send it again
  calls = [];
  const again = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(again.statusNotified, []);
  assert.equal(sendCalls().length, 0);
});

test("Needs More Proof and Resolved typed into the sheet are e-mailed too; Pending is only recorded", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });

  setCell("TKT-2026-0008", "Status", "Needs More Proof/Details");
  setCell("TKT-2026-0008", "Message to Student", "Please upload your receipt.");
  let result = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(result.statusNotified, ["TKT-2026-0008"]);
  let mail = sentMail(sendCalls()[sendCalls().length - 1]);
  assert.equal(subjectOf(mail.mime), "Ticket #TKT-2026-0008 \u2013 Action needed: more details required");
  assert.match(mail.text, /https:\/\/controlcenter\.acti\.ph\/upload\.html\?ticket=TKT-2026-0008&token=/);

  calls = [];
  setCell("TKT-2026-0008", "Status", "Resolved");
  result = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(result.statusNotified, ["TKT-2026-0008"]);
  mail = sentMail(sendCalls()[0]);
  assert.equal(subjectOf(mail.mime), "Ticket #TKT-2026-0008 \u2013 Your concern has been resolved");

  // back to Pending, then a status the system does not know: nothing is sent
  calls = [];
  setCell("TKT-2026-0008", "Status", "Pending");
  result = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(result.statusNotified, []);
  assert.equal(sendCalls().length, 0);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Last Notified Status"), "Pending");
  setCell("TKT-2026-0008", "Status", "On-Hold");
  result = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(result.statusNotified, []);
  assert.equal(sendCalls().length, 0);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Last Notified Status"), "On-Hold");
});

test("a status notice that could not be sent is tried again on the next run", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];
  setCell("TKT-2026-0008", "Status", "On-Process");
  respond = (req, entry) => req.url === "/gmail/v1/users/me/messages/send"
    ? { status: 401, body: { error: { code: 401, message: "Invalid Credentials" } } }
    : googleDefault(req, entry);

  const first = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(first.statusNotified, []);
  assert.equal(first.errors.length, 1);
  assert.equal(first.errors[0].ticketId, "TKT-2026-0008");
  assert.equal(cell(rowOf("TKT-2026-0008"), "Last Notified Status"), "Pending", "not recorded, so it is retried");

  respond = googleDefault;
  calls = [];
  const second = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(second.statusNotified, ["TKT-2026-0008"]);
  assert.equal(sendCalls().length, 1);
  assert.deepEqual(second.errors, []);
});

test("opening the dashboard e-mails a status that was typed into the sheet", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];
  setCell("TKT-2026-0008", "Status", "On-Process");

  const res = await dashboardRequest(m);
  assert.equal(res.statusCode, 200);
  const data = JSON.parse(res.body).data;
  assert.deepEqual(data.processing.statusNotified, ["TKT-2026-0008"]);
  assert.equal(sendCalls().length, 1);
  const ticket = data.tickets.find(t => t.ticketId === "TKT-2026-0008");
  assert.equal(ticket.status, "On-Process");
});

/* ---------- several resolvers ---------- */

test("staff action: Resolve credits everyone who helped, and the KPI points are divided", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];

  const res = await staffRequest(m, { action: "resolve", ticketId: "TKT-2026-0008", resolvedBy: " Ten , Sarah and ten ", complexity: "High" });
  assert.equal(res.statusCode, 200, res.body);
  const row = rowOf("TKT-2026-0008");
  assert.equal(cell(row, "Resolved By"), "Ten, Sarah");
  assert.equal(cell(row, "Complexity"), "High");

  const dash = await dashboardRequest(m);
  const data = JSON.parse(dash.body).data;
  assert.equal(data.tickets.find(t => t.ticketId === "TKT-2026-0008").resolvedBy, "Ten, Sarah");
  // [name, resolved, shared, low, medium, high, complexity points, on time, average days]
  const kpi = data.kpi.allTime;
  const ten = kpi.find(r => r[0] === "Ten");
  const sarah = kpi.find(r => r[0] === "Sarah");
  assert.deepEqual(ten.slice(1, 7), [1, 1, 0, 0, 1, 1.5], "Ten: one shared ticket, High = 3 points shared by two");
  assert.deepEqual(sarah.slice(1, 7), [1, 1, 0, 0, 1, 1.5]);
  assert.deepEqual(kpi.find(r => r[0] === "Abi").slice(1, 7), [0, 0, 0, 0, 0, 0]);

  // nobody chosen
  const none = await staffRequest(m, { action: "resolve", ticketId: "TKT-2026-0005", resolvedBy: " , " });
  assert.equal(none.statusCode, 400);
  assert.match(JSON.parse(none.body).error, /Choose who resolved this ticket/);
});

/* ---------- documents and big files on Resolve ---------- */

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MB = 1024 * 1024;

test("staff action: Resolve attaches a Word document and calls it a file", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];

  const res = await staffRequest(m, {
    action: "resolve", ticketId: "TKT-2026-0008", resolvedBy: "Ten", complexity: "Low",
    attachment: { name: "certificate.docx", type: DOCX, data: `data:${DOCX};base64,${Buffer.from("a certificate").toString("base64")}` }
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Resolution Attachment"), "https://drive.google.com/file/d/file-1/view");
  assert.equal(files.get("file-1").mimeType, DOCX);

  const mail = sentMail(sendCalls()[0]);
  assert.match(mail.text, /A file is attached for your reference\./);
  assert.match(mail.mime, /Content-Disposition: attachment; filename="certificate.docx"/);

  // a picture keeps the wording of the template
  calls = [];
  await staffRequest(m, {
    action: "resolve", ticketId: "TKT-2026-0005", resolvedBy: "Ten", complexity: "Low",
    attachment: { name: "id.png", type: "image/png", data: `data:image/png;base64,${Buffer.from("a picture").toString("base64")}` }
  });
  assert.match(sentMail(sendCalls()[0]).text, /A picture is attached for your reference\./);
});

test("staff action: a file too big for the e-mail is uploaded in parts and sent as a link", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];
  const total = 3 * MB;

  const start = await staffRequest(m, { action: "attach_start", ticketId: "TKT-2026-0008", slot: "resolution", pending: true, name: "recording.mp4", type: "video/mp4", size: total });
  assert.equal(start.statusCode, 200, start.body);
  const started = JSON.parse(start.body);
  assert.equal(started.chunkSize, 2 * MB);

  let last = null;
  for (const [at, size] of [[0, 2 * MB], [2 * MB, MB]]) {
    const res = await staffRequest(m, {
      action: "attach_chunk", ticketId: "TKT-2026-0008", slot: "resolution", pending: true,
      uploadUri: started.uploadUri, data: Buffer.alloc(size, 3).toString("base64"), start: at, total
    });
    assert.equal(res.statusCode, 200, res.body);
    last = JSON.parse(res.body);
  }
  assert.equal(last.done, true);
  assert.equal(last.file.url, "https://drive.google.com/file/d/file-1/view");
  assert.ok(last.fileToken);
  assert.equal(sessions.get("session-1").received, total);
  // nothing was written to the ticket yet
  assert.equal(cell(rowOf("TKT-2026-0008"), "Resolution Attachment") || "", "");
  assert.equal(cell(rowOf("TKT-2026-0008"), "Status"), "Pending");

  // the link is only accepted with the token of its own upload
  const forged = await staffRequest(m, { action: "resolve", ticketId: "TKT-2026-0008", resolvedBy: "Ten", attachmentUrl: last.file.url });
  assert.equal(forged.statusCode, 400);
  const otherTicket = await staffRequest(m, {
    action: "resolve", ticketId: "TKT-2026-0008", resolvedBy: "Ten",
    attachmentUrl: last.file.url, fileToken: m.lib.signFileToken("TKT-2026-0005", "file-1")
  });
  assert.equal(otherTicket.statusCode, 400, "a token of another ticket is refused");
  const otherFile = await staffRequest(m, {
    action: "resolve", ticketId: "TKT-2026-0008", resolvedBy: "Ten",
    attachmentUrl: last.file.url, fileToken: m.lib.signFileToken("TKT-2026-0008", "file-2")
  });
  assert.equal(otherFile.statusCode, 400, "a token of another file is refused");
  assert.equal(cell(rowOf("TKT-2026-0008"), "Status"), "Pending");

  const res = await staffRequest(m, { action: "resolve", ticketId: "TKT-2026-0008", resolvedBy: "Ten", complexity: "Medium", attachmentUrl: last.file.url, fileToken: last.fileToken });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Resolution Attachment"), "https://drive.google.com/file/d/file-1/view");
  const mail = sentMail(sendCalls()[0]);
  assert.match(mail.text, /The file is too large to attach, so it is shared with you through the link below\./);
  assert.match(mail.text, /File: https:\/\/drive\.google\.com\/file\/d\/file-1\/view/);
  assert.doesNotMatch(mail.mime, /Content-Disposition: attachment/);
});

/* ---------- files on a ticket: upload, replace, remove ---------- */

test("staff action: an admin can upload a file to a ticket, replace it and remove it", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];
  const row = rowOf("TKT-2026-0008");

  const upload = async (name, extra) => {
    const start = JSON.parse((await staffRequest(m, { action: "attach_start", ticketId: "TKT-2026-0008", slot: "staff", name, type: "application/pdf", size: MB, ...extra })).body);
    const res = await staffRequest(m, {
      action: "attach_chunk", ticketId: "TKT-2026-0008", slot: "staff", uploadUri: start.uploadUri,
      data: Buffer.alloc(MB, 1).toString("base64"), start: 0, total: MB, ...extra
    });
    return JSON.parse(res.body);
  };

  const first = await upload("form.pdf");
  assert.equal(first.done, true);
  assert.equal(cell(row, "Staff Attachments"), "https://drive.google.com/file/d/file-1/view");
  assert.match(sessions.get("session-1").info.name, /^TKT-2026-0008-staff-\d+-form\.pdf$/);

  const second = await upload("form-v2.pdf", { replaceUrl: first.file.url });
  assert.equal(second.replaced, true);
  assert.equal(second.driveDeleted, true);
  assert.equal(cell(row, "Staff Attachments"), "https://drive.google.com/file/d/file-2/view");
  assert.equal(files.get("file-1").trashed, true, "the replaced file was moved to the trash");

  const removed = JSON.parse((await staffRequest(m, { action: "attach_remove", ticketId: "TKT-2026-0008", url: second.file.url })).body);
  assert.equal(removed.removed, true);
  assert.equal(removed.driveDeleted, true);
  assert.equal(cell(row, "Staff Attachments"), "");
  assert.equal(files.get("file-2").trashed, true);

  const missing = await staffRequest(m, { action: "attach_remove", ticketId: "TKT-2026-0008", url: "https://drive.google.com/file/d/not-on-this-ticket/view" });
  assert.equal(missing.statusCode, 404);

  const audit = await m.store.list("audit");
  const actions = audit.map(a => a.action).filter(a => /^concern_attachment/.test(a)).sort();
  assert.deepEqual(actions, ["concern_attachment_added", "concern_attachment_removed", "concern_attachment_replaced"]);
});

test("staff action: a file the system cannot delete in Drive is still taken off the ticket", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];
  // the student's own file from the form, and a proof
  setCell("TKT-2026-0008", "Upload", "https://drive.google.com/open?id=1kw_0nb8MOApsLSD78UdAHsMrprf0RGfb");
  setCell("TKT-2026-0008", "Additional Proof", "https://drive.google.com/file/d/file-proof/view\nhttps://drive.google.com/file/d/file-proof-2/view");

  const form = JSON.parse((await staffRequest(m, { action: "attach_remove", ticketId: "TKT-2026-0008", url: "https://drive.google.com/open?id=1kw_0nb8MOApsLSD78UdAHsMrprf0RGfb" })).body);
  assert.equal(form.removed, true);
  assert.equal(form.driveDeleted, false, "the form's file is not the service account's to delete");
  assert.match(form.driveError, /File not found/);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Upload"), "");

  const proof = JSON.parse((await staffRequest(m, { action: "attach_remove", ticketId: "TKT-2026-0008", url: "https://drive.google.com/file/d/file-proof/view" })).body);
  assert.equal(proof.removed, true);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Additional Proof"), "https://drive.google.com/file/d/file-proof-2/view", "only that one file is gone");
});

test("staff action: a file that is not a document, or a part that is not valid, is refused", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  await m.concerns.processNewTickets({ headers: {} });
  calls = [];

  const bad = await staffRequest(m, { action: "attach_start", ticketId: "TKT-2026-0008", name: "notes.txt", type: "text/plain", size: 100 });
  assert.equal(bad.statusCode, 400);
  assert.match(JSON.parse(bad.body).error, /Only photos, videos, PDF and Office documents/);
  const slot = await staffRequest(m, { action: "attach_start", ticketId: "TKT-2026-0008", slot: "nowhere", name: "x.png", type: "image/png", size: 100 });
  assert.equal(slot.statusCode, 400);

  const start = JSON.parse((await staffRequest(m, { action: "attach_start", ticketId: "TKT-2026-0008", name: "x.png", type: "image/png", size: 2 * MB })).body);
  const chunk = await staffRequest(m, {
    action: "attach_chunk", ticketId: "TKT-2026-0008", uploadUri: start.uploadUri,
    data: Buffer.alloc(300000, 1).toString("base64"), start: 0, total: 2 * MB
  });
  assert.equal(chunk.statusCode, 400);
  assert.match(JSON.parse(chunk.body).error, /wrong size/);
  const foreign = await staffRequest(m, {
    action: "attach_chunk", ticketId: "TKT-2026-0008", uploadUri: "https://elsewhere.example.com/upload/drive/v3/files?upload_id=x",
    data: Buffer.alloc(MB, 1).toString("base64"), start: 0, total: 2 * MB
  });
  assert.equal(foreign.statusCode, 502);
  assert.equal(cell(rowOf("TKT-2026-0008"), "Staff Attachments") || "", "");
});

/* ---------- the same concern again, and floods ---------- */

const formAnswer = (overrides) => newFormRow({
  A: "12/5/2026 9:00:00", B: "student@example.com", C: "Juan Dela Cruz", D: "09171234567",
  E: "CFAS - CERTIFIED FUNDAMENTAL ACCOUNTING SPECIALIST", F: "Learning Management System (LMS)", G: "11",
  M: "Cannot access quiz", N: "juan.lms", O: "Quiz 3",
  ...overrides
});

test("a concern sent again by the same e-mail address is flagged, and the staff are not told a second time", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  sheet.Staff = [["Staff Name", "Email"], ["Ten", "ten@acti.ph"], ["Sarah", "sarah@acti.ph"]];
  sheet[TAB] = [
    NEW_FORM_HEADERS.slice(), // a copy: the fake Google appends the columns it adds
    formAnswer({ A: "12/5/2026 9:00:00" }),                                       // TKT-2026-0008
    formAnswer({ A: "12/5/2026 9:10:00", B: "Student@Example.com" }),              // the same person, the same concern
    formAnswer({ A: "12/5/2026 9:20:00", M: "Cannot access video", O: "Week 2" }), // the same person, another concern
    formAnswer({ A: "12/5/2026 9:30:00", B: "other@example.com" })                 // another student, the same concern
  ];

  const result = await m.concerns.processNewTickets({ headers: {} });
  const all = ["TKT-2026-0008", "TKT-2026-0009", "TKT-2026-0010", "TKT-2026-0011"];
  assert.deepEqual(result.created, all, "every answer becomes a ticket: a student may send as many as they have");
  assert.deepEqual(result.flagged, [{ ticketId: "TKT-2026-0009", flag: "Possible duplicate of TKT-2026-0008" }]);
  assert.deepEqual(result.suppressed, []);
  assert.deepEqual(result.notified, all, "the student gets a receipt for the repeat too");
  assert.deepEqual(result.staffNotified, ["ten@acti.ph", "sarah@acti.ph", "ten@acti.ph", "sarah@acti.ph", "ten@acti.ph", "sarah@acti.ph"],
    "the staff are told about the three different concerns, not about the repeat");
  assert.equal(sendCalls().length, 4 + 6);

  assert.equal(cell(rowOf("TKT-2026-0009"), "Duplicate Check"), "Possible duplicate of TKT-2026-0008");
  for (const id of ["TKT-2026-0008", "TKT-2026-0010", "TKT-2026-0011"]) assert.equal(cell(rowOf(id), "Duplicate Check") || "", "");
  const audit = await m.store.list("audit");
  assert.deepEqual(audit.filter(a => a.action === "concern_duplicate_flagged").map(a => a.target), ["TKT-2026-0009"]);

  // the dashboard shows it
  const res = await dashboardRequest(m);
  const tickets = JSON.parse(res.body).data.tickets;
  assert.equal(tickets.find(t => t.ticketId === "TKT-2026-0009").duplicateCheck, "Possible duplicate of TKT-2026-0008");
  assert.equal(JSON.parse(res.body).data.summary.flagged, 1);
});

test("a concern that differs in any detail is a different concern", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  sheet[TAB] = [
    NEW_FORM_HEADERS.slice(), // a copy: the fake Google appends the columns it adds
    formAnswer({ A: "12/5/2026 9:00:00" }),
    formAnswer({ A: "12/5/2026 9:10:00", O: "Quiz 4" }),     // another quiz
    formAnswer({ A: "12/5/2026 9:20:00", N: "juan.lms2" }),   // another account
    formAnswer({ A: "12/5/2026 9:30:00", F: "Certificate" }) // another category
  ];
  const result = await m.concerns.processNewTickets({ headers: {} });
  assert.equal(result.created.length, 4);
  assert.deepEqual(result.flagged, []);
});

test("the same concern is not a duplicate once the earlier ticket is resolved", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  sheet[TAB] = [NEW_FORM_HEADERS.slice(), formAnswer({ A: "12/5/2026 9:00:00" })];
  await m.concerns.processNewTickets({ headers: {} });
  const resolved = await staffRequest(m, { action: "resolve", ticketId: "TKT-2026-0008", resolvedBy: "Ten", complexity: "Low" });
  assert.equal(resolved.statusCode, 200, resolved.body);

  calls = [];
  sheet[TAB].push(formAnswer({ A: "12/5/2026 9:10:00" }));
  const result = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(result.created, ["TKT-2026-0009"]);
  assert.deepEqual(result.flagged, [], "it came back after it was fixed: that is a new concern");
});

test("a flood from one e-mail address is flagged as possible spam and gets no receipt", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  sheet.Staff = [["Staff Name", "Email"], ["Ten", "ten@acti.ph"]];
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push(formAnswer({ A: `12/5/2026 9:${String(i).padStart(2, "0")}:00`, M: `Concern ${i + 1}`, O: `Item ${i + 1}` }));
  rows.push(formAnswer({ A: "12/5/2026 9:15:00", B: "other@example.com", M: "Concern 1", O: "Item 1" }));
  sheet[TAB] = [NEW_FORM_HEADERS.slice(), ...rows];

  const result = await m.concerns.processNewTickets({ headers: {} });
  assert.equal(result.created.length, 7, "nothing is blocked: all 7 are tickets");
  const spam = result.created.slice(4, 6); // the 5th and the 6th in the hour; four are still fine
  assert.deepEqual(result.flagged, [
    { ticketId: spam[0], flag: "Possible spam: 5 tickets in the last hour" },
    { ticketId: spam[1], flag: "Possible spam: 6 tickets in the last hour" }
  ]);
  assert.deepEqual(result.suppressed, spam);
  assert.deepEqual(result.notified, result.created.filter(id => !spam.includes(id)));
  assert.equal(sendCalls().length, 5 + 5, "5 receipts and 5 staff notices; none for the flood");
  for (const id of result.created.slice(0, 4)) {
    assert.equal(cell(rowOf(id), "Duplicate Check") || "", "", "four concerns in an hour are not spam");
  }
  for (const id of spam) {
    assert.match(cell(rowOf(id), "Duplicate Check"), /^Possible spam: \d+ tickets in the last hour$/);
    assert.equal(cell(rowOf(id), "Last Notified Status"), "Pending", "recorded as handled, so no receipt is tried again");
  }
  const audit = await m.store.list("audit");
  assert.deepEqual(audit.filter(a => a.action === "concern_spam_flagged").map(a => a.target).sort(), spam.slice().sort());

  // a second run sends nothing more
  calls = [];
  const again = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(again.notified, []);
  assert.deepEqual(again.suppressed, []);
  assert.equal(sendCalls().length, 0);
});

test("more than 7 tickets in a day from one address is spam even when they are spread out", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH, ...FORM_ENV() });
  const rows = [];
  for (let i = 0; i < 8; i++) {
    const minutes = i * 120; // 8 tickets, two hours apart: 14 hours, never two in the same hour
    rows.push(formAnswer({
      A: `12/5/2026 ${6 + Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:00`,
      M: `Concern ${i + 1}`, O: `Item ${i + 1}`
    }));
  }
  sheet[TAB] = [NEW_FORM_HEADERS.slice(), ...rows];

  const result = await m.concerns.processNewTickets({ headers: {} });
  assert.equal(result.created.length, 8);
  const last = result.created[7];
  assert.deepEqual(result.flagged, [{ ticketId: last, flag: "Possible spam: 8 tickets in 24 hours" }], "seven in a day are fine, the eighth is marked");
  assert.deepEqual(result.suppressed, [last]);
  assert.deepEqual(result.notified, result.created.slice(0, 7));

  // the count only looks at the last 24 hours: the same address a day later starts again
  calls = [];
  sheet[TAB].push(formAnswer({ A: "12/7/2026 9:00:00", M: "Concern 9", O: "Item 9" }));
  const later = await m.concerns.processNewTickets({ headers: {} });
  assert.deepEqual(later.flagged, []);
  assert.deepEqual(later.notified, later.created);
});

test("overdue: a ticket flagged as possible spam is not reported, a duplicate still is", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  oldTicket("Target Date", dayOffset(-2));
  await m.concerns.processNewTickets({ headers: {} }); // the columns exist
  calls = [];
  const row = rowOf("TKT-2026-0005");
  const col = sheet[TAB][0].indexOf("Duplicate Check");
  row[col] = "Possible spam: 11 tickets in the last hour";
  assert.deepEqual((await m.concerns.processOverdue()).notified, []);
  assert.equal(sendCalls().length, 0);

  row[col] = "Possible duplicate of TKT-2026-0008";
  assert.deepEqual((await m.concerns.processOverdue()).notified, ["TKT-2026-0005"]);
});
