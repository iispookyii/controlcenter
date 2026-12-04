/* Student Concerns: the "send more proof" page, end to end against a fake
   Google (Sheets + Drive + token endpoint).  Run with:  node --test tests/*.test.js

   The staff asks for more proof, the student opens the signed link, sends a
   file or a link, and the ticket goes back to the staff. This file covers the
   student half: api/concerns-upload.js. The staff half (the e-mail that
   carries the link) is in concerns-ticket-flow.test.js. */

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");

const ROOT = path.join(__dirname, "..");

/* The store writes db.json into the working directory: keep that out of the repo */
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-upload-test-"));
process.chdir(WORK_DIR);

const FILES = [
  "api/_supabase.js", "api/_store.js", "api/_lock.js", "api/_lib.js", "api/_google.js",
  "api/_mailer.js", "api/_concerns.js", "api/concerns.js", "api/concerns-upload.js"
].map(p => path.join(ROOT, p));
const ENV_KEYS = [
  "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE",
  "GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY",
  "GOOGLE_SENDER_EMAIL", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET",
  "GOOGLE_OAUTH_REFRESH_TOKEN", "GOOGLE_OAUTH_REDIRECT_URI", "GOOGLE_TOKEN_URL", "GOOGLE_API_BASE", "GOOGLE_SHEETS_BASE",
  "CONCERNS_RESPONSE_SHEET", "CONCERNS_SHEET_ID", "CONCERNS_PUBLIC_URL", "CONCERNS_LINK_SECRET",
  "CONCERNS_STAFF_EMAIL", "CONCERNS_FROM_NAME", "CONCERNS_REPLY_TO", "CONCERNS_LOGO_URL",
  "CONCERNS_GVIZ_BASE", "CONCERNS_TIMEZONE", "CRON_SECRET", "CONCERNS_CRON_SECRET"
];

const TAB = "Form Responses 2";
const LINK_SECRET = "link-secret";
const DRIVE_FOLDER_ID = "1HMXd725essjQhkb0EIH1sgpcQkrddnnx3mF5ym2D7yUMOH15RbwZA186gVjCFZdmRbTyDDE6";
const TICKET = "TKT-2026-0008";
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const SA_JSON = JSON.stringify({
  type: "service_account",
  client_email: "control-center@automatic-vent-516723-r1.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" })
});

const BASE_ENV = {
  CONCERNS_RESPONSE_SHEET: TAB,
  CONCERNS_PUBLIC_URL: "https://controlcenter.acti.ph",
  CONCERNS_LINK_SECRET: LINK_SECRET,
  GOOGLE_SENDER_EMAIL: "management@actinst.com",
  GOOGLE_SERVICE_ACCOUNT_JSON: SA_JSON,
  CRON_SECRET: "s3cret"
};

/* The columns the system manages, after the form's own answers */
const MANAGED = [
  "Ticket ID", "Status", "Processing Time", "Target Date", "Message to Student",
  "Status Updated", "Last Email Sent", "Last Notified Status", "Resolved By",
  "Resolved At", "Complexity", "Additional Proof", "Proof Received",
  "Resolution Attachment", "SLA Paused At", "Message from Student", "Overdue Notified At"
];
const FORM = ["Timestamp", "Email Address", "Full Name", "Phone", "Program", "Batch", "Concern Category", "Concern Description", "Upload"];
const HEADERS = FORM.concat(MANAGED);
const managed = (name, value) => ({ col: HEADERS.indexOf(name), value });

function answerRow(overrides) {
  const row = HEADERS.map(() => "");
  const set = (name, value) => { row[HEADERS.indexOf(name)] = value; };
  set("Timestamp", "2026-12-03 10:00:00");
  set("Email Address", "student@example.com");
  set("Full Name", "Juan Dela Cruz");
  set("Phone", "09171234567");
  set("Program", "BSA");
  set("Batch", "12");
  set("Concern Category", "Certificate Requests and Concerns");
  set("Concern Description", "I need my certificate.");
  set("Ticket ID", TICKET);
  set("Status", "Needs More Proof/Details");
  set("Processing Time", "3-6 weeks");
  set("Target Date", "2026-12-10");
  set("Message to Student", "Please upload your receipt.");
  set("Status Updated", "2026-12-03 19:16:00");
  set("SLA Paused At", "2026-12-03 19:16:00");
  Object.keys(overrides || {}).forEach(name => set(name, overrides[name]));
  return row;
}

function newSheet() {
  return { [TAB]: [HEADERS.slice(), answerRow()] };
}

/* ---------- fake Google ---------- */

let server;
let base;
let calls;
let respond;
let sheet;
let driveMode; // "ok" | "fail" (Drive refuses the upload)

const colToIndex = (letters) => [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;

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

function googleDefault(req, entry) {
  if (req.url === "/token") return { body: { access_token: "sa-token", expires_in: 3600 } };
  if (req.url === "/gmail/v1/users/me/messages/send") return { body: { id: `msg-${calls.filter(c => c.url === req.url).length}` } };

  const parsed = new URL(req.url, "http://x");
  const pathname = decodeURIComponent(parsed.pathname);

  // the public link the dashboard tries first: the sheet is not shared with the link
  if (/\/gviz\/tq$/.test(pathname)) {
    return { status: 200, html: "<html><body>Sign in to continue to Google Sheets</body></html>" };
  }

  // the proofs folder
  if (pathname === "/upload/drive/v3/files") {
    if (driveMode === "fail") return { status: 403, body: { error: { code: 403, message: "Insufficient permissions." } } };
    const meta = /Content-Type: application\/json; charset=UTF-8\r\n\r\n(\{.*?\})\r\n/s.exec(entry.body);
    const info = meta ? JSON.parse(meta[1]) : {};
    const id = `file-${calls.filter(c => c.url === req.url).length}`;
    return { body: { id, name: info.name, webViewLink: `https://drive.google.com/file/d/${id}/view` } };
  }
  const permission = /^\/drive\/v3\/files\/([^/]+)\/permissions$/.exec(pathname);
  if (permission) return { body: { id: "anyoneWithLink", type: "anyone", role: "reader" } };

  const prefix = "/v4/spreadsheets/";
  if (pathname.startsWith(prefix)) {
    const rest = pathname.slice(prefix.length);
    if (rest.endsWith("/values:batchUpdate")) {
      let updated = 0;
      (entry.json && entry.json.data || []).forEach(item => {
        const { title, a1 } = splitRange(item.range);
        if (!sheet[title]) throw new Error(`no such tab: ${title}`);
        writeRange(sheet[title], a1, item.values);
        updated += item.values.reduce((n, row) => n + row.length, 0);
      });
      return { body: { spreadsheetId: "sheet", totalUpdatedCells: updated } };
    }
    const read = /^(.+)\/values\/(.+)$/.exec(rest);
    if (read) {
      const { title, a1 } = splitRange(read[2]);
      if (!sheet[title]) return { status: 400, body: { error: { code: 400, message: `Unable to parse range: ${read[2]}` } } };
      return { body: { range: read[2], majorDimension: "ROWS", values: readRange(sheet[title], a1) } };
    }
    return { body: { sheets: Object.keys(sheet).map((title, i) => ({ properties: { sheetId: i, title } })) } };
  }
  return { status: 404, body: { error: { message: "not found" } } };
}

before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", chunk => { chunks.push(chunk); });
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("latin1");
      let json = null;
      try { json = body ? JSON.parse(body) : null; } catch (_) { /* multipart or form body */ }
      const entry = { method: req.method, url: req.url, body, json };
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
  sheet = newSheet();
  driveMode = "ok";
  fs.rmSync(path.join(WORK_DIR, "db.json"), { force: true });
});

/* ---------- helpers ---------- */

function load() {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, {
    GOOGLE_TOKEN_URL: `${base}/token`,
    GOOGLE_API_BASE: base,
    GOOGLE_SHEETS_BASE: base,
    CONCERNS_GVIZ_BASE: base,
    CONCERNS_TIMEZONE: "Asia/Manila"
  }, BASE_ENV);
  return {
    lib: require(path.join(ROOT, "api/_concerns.js")),
    store: require(path.join(ROOT, "api/_store.js")),
    upload: require(path.join(ROOT, "api/concerns-upload.js"))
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

/* What the student's browser sends: no session, only the signed link */
async function studentRequest(m, method, query, body) {
  const req = Readable.from([Buffer.from(JSON.stringify(body === undefined ? {} : body), "utf8")]);
  req.method = method;
  req.url = "/api/concerns/upload" + (query || "");
  req.headers = { "content-type": "application/json", host: "controlcenter.acti.ph" };
  const res = makeRes();
  await m.upload(req, res);
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}

const rowOf = (ticketId) => sheet[TAB].find(row => row[HEADERS.indexOf("Ticket ID")] === ticketId);
const cell = (row, name) => row[HEADERS.indexOf(name)];
const uploadCalls = () => calls.filter(c => /^\/upload\/drive\/v3\/files/.test(c.url));
const permissionCalls = () => calls.filter(c => /^\/drive\/v3\/files\/[^/]+\/permissions/.test(c.url));
const sendCalls = () => calls.filter(c => c.url === "/gmail/v1/users/me/messages/send");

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
const link = (m, ticketId) => `?ticket=${encodeURIComponent(ticketId)}&token=${encodeURIComponent(m.lib.signUploadToken(ticketId))}`;
const file = (name, type, text) => ({ name, type, data: `data:${type};base64,${Buffer.from(text, "utf8").toString("base64")}` });

/* ---------- tests ---------- */

test("the link shows the student their ticket", async () => {
  const m = load();
  const res = await studentRequest(m, "GET", link(m, TICKET));
  assert.equal(res.status, 200);
  assert.equal(res.body.ticket.ticketId, TICKET);
  assert.equal(res.body.ticket.status, "Needs More Proof/Details");
  assert.equal(res.body.ticket.concerns, "Certificate Requests and Concerns");
  assert.equal(res.body.ticket.message, "Please upload your receipt.");
  assert.equal(res.body.ticket.proofReceived, false);
});

test("a guessed, expired or foreign link is refused", async () => {
  const m = load();
  const expired = Date.now() - 1000;
  const expiredToken = `${expired}.${crypto.createHmac("sha256", LINK_SECRET).update(`${TICKET}|${expired}`).digest("base64url")}`;

  for (const query of [
    "",
    `?ticket=${TICKET}`,
    `?ticket=${TICKET}&token=not-a-token`,
    `?ticket=${TICKET}&token=${expiredToken}`,
    `?ticket=${TICKET}&token=${encodeURIComponent(m.lib.signUploadToken("TKT-2026-0009"))}` // signed for another ticket
  ]) {
    const res = await studentRequest(m, "GET", query);
    assert.equal(res.status, 403, query);
    assert.match(res.body.error, /invalid or has expired/);
  }
  assert.equal(uploadCalls().length, 0);
});

test("a file goes to the proofs folder and the ticket goes back to the staff", async () => {
  const m = load();
  const res = await studentRequest(m, "POST", "", { ticket: TICKET, token: m.lib.signUploadToken(TICKET), file: file("receipt.png", "image/png", "a picture of the receipt") });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body.files, ["https://drive.google.com/file/d/file-1/view"]);

  // the file is in the form's proofs folder, is named after the ticket, and can be opened by the staff
  assert.equal(uploadCalls().length, 1);
  const meta = JSON.parse(/Content-Type: application\/json; charset=UTF-8\r\n\r\n(\{.*?\})\r\n/s.exec(uploadCalls()[0].body)[1]);
  assert.deepEqual(meta.parents, [DRIVE_FOLDER_ID]);
  assert.equal(meta.mimeType, "image/png");
  assert.match(meta.name, new RegExp(`^${TICKET}-proof-\\d+-receipt\\.png$`));
  assert.equal(permissionCalls().length, 1);

  const row = rowOf(TICKET);
  assert.equal(cell(row, "Additional Proof"), "https://drive.google.com/file/d/file-1/view");
  assert.match(cell(row, "Proof Received"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(cell(row, "Status Updated"), cell(row, "Proof Received"));
  assert.equal(cell(row, "Status"), "On-Process");          // the wait is over
  assert.equal(cell(row, "SLA Paused At"), "");             // the countdown runs again
  assert.notEqual(cell(row, "Target Date"), "2026-12-10");  // with the business days that were left

  const audit = await m.store.list("audit");
  assert.equal(audit[0].action, "concern_proof_received");
  assert.equal(audit[0].target, TICKET);
});

test("the countdown resumes with the business days that were left", async () => {
  const m = load();
  const before = rowOf(TICKET);
  const paused = m.lib.toDate(cell(before, "SLA Paused At"));
  const target = m.lib.toDate(cell(before, "Target Date"));
  const left = m.lib.businessDaysBetween(paused, target);
  const expected = m.lib.fmtDate(m.lib.addBusinessDays(m.lib.nowWall(), left));

  const res = await studentRequest(m, "POST", "", { ticket: TICKET, token: m.lib.signUploadToken(TICKET), link: "https://drive.google.com/file/d/student-link/view" });
  assert.equal(res.status, 200);
  assert.equal(cell(rowOf(TICKET), "Target Date"), expected);
});

test("a link is proof too, and several proofs are all kept", async () => {
  const m = load();
  const token = m.lib.signUploadToken(TICKET);
  const first = await studentRequest(m, "POST", "", { ticket: TICKET, token, link: "https://drive.google.com/file/d/one/view" });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.files, ["https://drive.google.com/file/d/one/view"]);
  assert.equal(uploadCalls().length, 0, "nothing is uploaded for a link");

  const second = await studentRequest(m, "POST", "", { ticket: TICKET, token, file: file("more.pdf", "application/pdf", "%PDF-1.4") });
  assert.equal(second.status, 200);

  const row = rowOf(TICKET);
  assert.equal(cell(row, "Additional Proof"), "https://drive.google.com/file/d/one/view\nhttps://drive.google.com/file/d/file-1/view");
  assert.equal(cell(row, "Status"), "On-Process");

  const seen = await studentRequest(m, "GET", link(m, TICKET));
  assert.equal(seen.body.ticket.proofReceived, true);
});

test("nothing to send, a bad link, a wrong file type and a file that is too large are refused", async () => {
  const m = load();
  const token = m.lib.signUploadToken(TICKET);
  const cases = [
    [{}, /Choose a file, paste a link, or write a message/],
    [{ link: "drive.google.com/file/d/x/view" }, /must start with http/],
    [{ file: file("notes.txt", "text/plain", "hello") }, /Only photos, videos and PDF/],
    [{ file: { name: "x.png", type: "image/png", data: "data:image/png;base64,***" } }, /could not be read/],
    [{ file: { name: "big.mp4", type: "video/mp4", data: Buffer.alloc(3 * 1024 * 1024 + 1).toString("base64") } }, /larger than 3 MB/]
  ];
  for (const [body, message] of cases) {
    const res = await studentRequest(m, "POST", "", { ticket: TICKET, token, ...body });
    assert.equal(res.status, 400, JSON.stringify(Object.keys(body)));
    assert.match(res.body.error, message);
  }
  assert.equal(uploadCalls().length, 0);
  const row = rowOf(TICKET);
  assert.equal(cell(row, "Additional Proof"), "");
  assert.equal(cell(row, "Status"), "Needs More Proof/Details");
});

test("an unknown ticket is not found", async () => {
  const m = load();
  const res = await studentRequest(m, "POST", "", { ticket: "TKT-2026-9999", token: m.lib.signUploadToken("TKT-2026-9999"), link: "https://example.com/proof" });
  assert.equal(res.status, 404);
  assert.match(res.body.error, /not found/);
});

test("a ticket that was not waiting for proof keeps its status", async () => {
  const m = load();
  sheet[TAB][1] = answerRow({ Status: "Pending", "SLA Paused At": "", "Message to Student": "" });
  const res = await studentRequest(m, "POST", "", { ticket: TICKET, token: m.lib.signUploadToken(TICKET), link: "https://example.com/proof" });
  assert.equal(res.status, 200);
  const row = rowOf(TICKET);
  assert.equal(cell(row, "Status"), "Pending");
  assert.equal(cell(row, "Additional Proof"), "https://example.com/proof");
  assert.equal(cell(row, "Target Date"), "2026-12-10");
});

test("when Drive refuses the file nothing is written to the ticket", async () => {
  const m = load();
  driveMode = "fail";
  const res = await studentRequest(m, "POST", "", { ticket: TICKET, token: m.lib.signUploadToken(TICKET), file: file("receipt.png", "image/png", "a picture") });
  assert.equal(res.status, 502);
  assert.match(res.body.error, /could not be uploaded/);
  assert.match(res.body.error, /Insufficient permissions/, "the reason Google gave is shown");
  const row = rowOf(TICKET);
  assert.equal(cell(row, "Additional Proof"), "");
  assert.equal(cell(row, "Proof Received"), "");
  assert.equal(cell(row, "Status"), "Needs More Proof/Details");
});

test("a message for the staff is kept on the ticket, and the ticket keeps waiting for the proof", async () => {
  const m = load();
  const res = await studentRequest(m, "POST", "", {
    ticket: TICKET,
    token: m.lib.signUploadToken(TICKET),
    message: "I will send the receipt tomorrow.\nThank you."
  });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body.files, []);
  assert.equal(res.body.message, true);
  assert.equal(uploadCalls().length, 0, "nothing is uploaded for a message");

  const row = rowOf(TICKET);
  assert.match(cell(row, "Message from Student"), /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\] I will send the receipt tomorrow\.\nThank you\.$/);
  assert.equal(cell(row, "Status"), "Needs More Proof/Details", "a message alone does not end the wait");
  assert.equal(cell(row, "Additional Proof"), "");
  assert.equal(cell(row, "Proof Received"), "");
  assert.equal(cell(row, "SLA Paused At"), "2026-12-03 19:16:00");
  assert.equal(cell(row, "Target Date"), "2026-12-10");

  const audit = await m.store.list("audit");
  assert.equal(audit[0].action, "concern_student_message");
  assert.equal(audit[0].target, TICKET);
  assert.match(audit[0].meta, /I will send the receipt tomorrow/);
});

test("a message can come with the proof, and several messages are all kept", async () => {
  const m = load();
  const token = m.lib.signUploadToken(TICKET);
  const first = await studentRequest(m, "POST", "", { ticket: TICKET, token, message: "Here is my receipt." });
  assert.equal(first.status, 200);

  const second = await studentRequest(m, "POST", "", {
    ticket: TICKET,
    token,
    file: file("receipt.png", "image/png", "a picture of the receipt"),
    message: "The second page is the ID."
  });
  assert.equal(second.status, 200);
  assert.deepEqual(second.body.files, ["https://drive.google.com/file/d/file-1/view"]);

  const row = rowOf(TICKET);
  const replies = cell(row, "Message from Student").split("\n");
  assert.equal(replies.length, 2, "two messages, one line each");
  assert.match(replies[0], /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\] Here is my receipt\.$/);
  assert.match(replies[1], /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\] The second page is the ID\.$/);
  assert.equal(cell(row, "Status"), "On-Process", "the proof ends the wait");
  assert.equal(cell(row, "Additional Proof"), "https://drive.google.com/file/d/file-1/view");
});

test("a message is cut to 1,000 characters and a ticket is not flooded with messages", async () => {
  const m = load();
  const token = m.lib.signUploadToken(TICKET);
  const long = "x".repeat(1500);
  const res = await studentRequest(m, "POST", "", { ticket: TICKET, token, message: long });
  assert.equal(res.status, 200);
  const stored = cell(rowOf(TICKET), "Message from Student").replace(/^\[[^\]]*\] /, "");
  assert.equal(stored.length, 1000);

  const many = Array.from({ length: 10 }, (_, i) => `[2026-12-03 10:0${i}:00] message ${i}`).join("\n");
  sheet[TAB][1] = answerRow({ "Message from Student": many });
  const flooded = await studentRequest(m, "POST", "", { ticket: TICKET, token, message: "one more" });
  assert.equal(flooded.status, 429);
  assert.match(flooded.body.error, /already sent several messages/);
  assert.equal(cell(rowOf(TICKET), "Message from Student"), many);

  // a proof can still be sent when the messages are used up
  const proof = await studentRequest(m, "POST", "", { ticket: TICKET, token, link: "https://example.com/proof" });
  assert.equal(proof.status, 200);
});

test("the proof page offers the message field and sends it", () => {
  const html = fs.readFileSync(path.join(ROOT, "upload.html"), "utf8");
  assert.match(html, /<textarea id="note" rows="4" maxlength="1000"/);
  assert.match(html, /<label for="note">Message for our staff \(optional\)<\/label>/);
  assert.match(html, /message: note/);
  assert.match(html, /Choose a file, paste a link, or write a message\./);
});

test("a ticket that already has many proofs is not flooded", async () => {
  const m = load();
  const many = Array.from({ length: 10 }, (_, i) => `https://drive.google.com/file/d/old-${i}/view`).join("\n");
  sheet[TAB][1] = answerRow({ "Additional Proof": many });
  const res = await studentRequest(m, "POST", "", { ticket: TICKET, token: m.lib.signUploadToken(TICKET), link: "https://example.com/proof" });
  assert.equal(res.status, 429);
  assert.match(res.body.error, /already sent several proofs/);
  assert.equal(cell(rowOf(TICKET), "Additional Proof"), many);
});

/* ---------- the office is told when a student replies ---------- */

test("a message for the staff is sent to the office at once", async () => {
  const m = load();
  const res = await studentRequest(m, "POST", "", {
    ticket: TICKET,
    token: m.lib.signUploadToken(TICKET),
    message: "I will send the receipt tomorrow.\nThank you."
  });
  assert.equal(res.status, 200);
  assert.equal(sendCalls().length, 1, "one notice");
  const mail = sentMail(sendCalls()[0]);
  assert.match(mail.mime, /^To: management@actinst\.com$/m);
  assert.equal(subjectOf(mail.mime), `Ticket #${TICKET} – New message from the student`);
  // the ticket, the student and the message itself
  assert.match(mail.text, /Juan Dela Cruz sent a reply/);
  assert.match(mail.text, /Ticket number: TKT-2026-0008/);
  assert.match(mail.text, /Status: Needs More Proof\/Details/, "a message alone leaves the ticket as it was");
  assert.match(mail.text, /Message\nI will send the receipt tomorrow\.\nThank you\./);
  assert.match(mail.text, /Email: student@example\.com/);
  assert.match(mail.text, /Concern: Certificate Requests and Concerns/);
  assert.match(mail.text, /Open the dashboard: https:\/\/controlcenter\.acti\.ph\/dashboard\.html#\/studentconcerns/);
  assert.equal(uploadCalls().length, 0);
});

test("a proof is announced with its link, and a proof with a message is one notice", async () => {
  const m = load();
  const token = m.lib.signUploadToken(TICKET);
  const proof = await studentRequest(m, "POST", "", { ticket: TICKET, token, file: file("receipt.png", "image/png", "a picture") });
  assert.equal(proof.status, 200);
  assert.equal(sendCalls().length, 1);
  let mail = sentMail(sendCalls()[0]);
  assert.equal(subjectOf(mail.mime), `Ticket #${TICKET} – New proof from the student`);
  assert.match(mail.text, /Proof: https:\/\/drive\.google\.com\/file\/d\/file-1\/view/);
  assert.match(mail.text, /Status: On-Process/, "the ticket is back with the staff");
  assert.doesNotMatch(mail.text, /Message\n/);

  const both = await studentRequest(m, "POST", "", { ticket: TICKET, token, link: "https://drive.google.com/file/d/student-link/view", message: "Here is the second page." });
  assert.equal(both.status, 200);
  assert.equal(sendCalls().length, 2);
  mail = sentMail(sendCalls()[1]);
  assert.equal(subjectOf(mail.mime), `Ticket #${TICKET} – New proof and message from the student`);
  assert.match(mail.text, /Proof: https:\/\/drive\.google\.com\/file\/d\/student-link\/view/);
  assert.match(mail.text, /Message\nHere is the second page\./);
});

test("nothing is announced when nothing was saved", async () => {
  const m = load();
  const token = m.lib.signUploadToken(TICKET);
  await studentRequest(m, "POST", "", { ticket: TICKET, token });
  await studentRequest(m, "POST", "", { ticket: TICKET, token: "not-a-token", message: "hello" });
  await studentRequest(m, "POST", "", { ticket: "TKT-2026-9999", token: m.lib.signUploadToken("TKT-2026-9999"), message: "hello" });
  driveMode = "fail";
  await studentRequest(m, "POST", "", { ticket: TICKET, token, file: file("receipt.png", "image/png", "a picture") });
  assert.equal(sendCalls().length, 0);
});

test("the student's answer is kept when the office cannot be told", async () => {
  const m = load();
  respond = (req, entry) => req.url === "/gmail/v1/users/me/messages/send"
    ? { status: 500, body: { error: { message: "Backend Error" } } }
    : googleDefault(req, entry);
  const errors = [];
  const original = console.error;
  console.error = (...args) => { errors.push(args.map(String).join(" ")); };
  let res;
  try {
    res = await studentRequest(m, "POST", "", { ticket: TICKET, token: m.lib.signUploadToken(TICKET), file: file("receipt.png", "image/png", "a picture") });
  } finally { console.error = original; }
  assert.equal(res.status, 200, "the student is not asked to send it again");
  assert.deepEqual(res.body.files, ["https://drive.google.com/file/d/file-1/view"]);
  assert.equal(cell(rowOf(TICKET), "Status"), "On-Process");
  assert.ok(errors.some(line => /staff notice for TKT-2026-0008 was not sent/.test(line)), errors.join("\n"));
});

test("the notice goes to CONCERNS_STAFF_EMAIL when it is set", async () => {
  const m = load();
  process.env.CONCERNS_STAFF_EMAIL = "office@example.com";
  try {
    const res = await studentRequest(m, "POST", "", { ticket: TICKET, token: m.lib.signUploadToken(TICKET), message: "hello" });
    assert.equal(res.status, 200);
    assert.match(sentMail(sendCalls()[0]).mime, /^To: office@example\.com$/m);
  } finally { delete process.env.CONCERNS_STAFF_EMAIL; }
});
