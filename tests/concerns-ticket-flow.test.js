/* Student Concerns ticket flow, end to end against a fake Google
   (Sheets + Gmail + token endpoint).  Run with:  node --test tests/*.test.js

   Covers the parts the Gmail OAuth change touches: a new answer becomes a
   Pending ticket and is e-mailed, a revoked grant is reported and retried,
   the legacy service-account sender still works, staff actions still write
   the sheet and sign the upload link, and the cron route still guards. */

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
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-concerns-test-"));
process.chdir(WORK_DIR);

const FILES = [
  "api/supabase.js", "api/store.js", "api/_lock.js", "api/_lib.js", "api/_google.js",
  "api/_mailer.js", "api/_concerns.js", "api/concerns.js", "api/concerns-cron.js"
].map(p => path.join(ROOT, p));
const ENV_KEYS = [
  "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE",
  "GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY",
  "GOOGLE_SENDER_EMAIL", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET",
  "GOOGLE_OAUTH_REFRESH_TOKEN", "GOOGLE_OAUTH_REDIRECT_URI", "GOOGLE_TOKEN_URL", "GOOGLE_API_BASE",
  "CONCERNS_RESPONSE_SHEET", "CONCERNS_SHEET_ID", "CONCERNS_PUBLIC_URL", "CONCERNS_LINK_SECRET",
  "CONCERNS_GVIZ_BASE", "CONCERNS_TIMEZONE", "CRON_SECRET", "CONCERNS_CRON_SECRET"
];

const SENDER = "management@actinst.com";
const TAB = "Form Responses 2";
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

function newSheet() {
  return {
    [TAB]: [
      ["Timestamp", "Email Address", "Full Name", "Phone", "Program", "Batch", "Concern Category", "Concern Description", "Upload"],
      // an older ticket that the first run must adopt without e-mailing
      ["2026-12-01 09:15:00", "old@example.com", "Old Student", "", "", "", "Payment", "Old concern", "",
        "TKT-2026-0005", "On-Process", "48 hours", "2026-12-05", "", "", "", ""],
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

function googleDefault(req, entry) {
  if (req.url === "/token") {
    if (entry.form.grant_type === "refresh_token") return { body: { access_token: "user-token-1", expires_in: 3600 } };
    if (entry.form.grant_type === "urn:ietf:params:oauth:grant-type:jwt-bearer") return { body: { access_token: "sa-token", expires_in: 3600 } };
  }
  if (req.url === "/gmail/v1/users/me/messages/send") return { body: { id: `msg-${calls.filter(c => c.url === req.url).length}` } };
  if (req.url === "/gmail/v1/users/me/profile") return { body: { emailAddress: SENDER } };

  const pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const prefix = "/sheets/v4/spreadsheets/";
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
    CONCERNS_GVIZ_BASE: base,
    CONCERNS_TIMEZONE: "Asia/Manila"
  }, env);
  return {
    google: require(path.join(ROOT, "api/_google.js")),
    mailer: require(path.join(ROOT, "api/_mailer.js")),
    lib: require(path.join(ROOT, "api/_concerns.js")),
    store: require(path.join(ROOT, "api/store.js")),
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

/* Headers + the decoded text of every MIME part */
function sentMail(entry) {
  const mime = Buffer.from(JSON.parse(entry.body).raw, "base64url").toString("utf8");
  const parts = [...mime.matchAll(/\r\n\r\n([A-Za-z0-9+/=\r\n]+)\r\n--/g)]
    .map(m => Buffer.from(m[1].replace(/\r\n/g, ""), "base64").toString("utf8"));
  return { mime, text: parts.join("\n") };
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

/* ---------- tests ---------- */

test("a new answer becomes a Pending ticket and the student is e-mailed through OAuth", async () => {
  const m = load({ ...BASE_ENV, ...OAUTH });
  const result = await m.concerns.processNewTickets({ headers: {} });

  assert.deepEqual(result.created, ["TKT-2026-0008"], "numbering continues from the highest ID in every Form Responses tab");
  assert.deepEqual(result.notified, ["TKT-2026-0008"]);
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
  assert.match(mail.mime, /^Subject: We received your concern \(TKT-2026-0008\)/m);
  assert.match(mail.text, /Juan Dela Cruz/);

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
  assert.match(mail.mime, /^Subject: Action needed: more details for TKT-2026-0008/m);
  const link = /https:\/\/controlcenter\.acti\.ph\/upload\.html\?ticket=TKT-2026-0008&token=([^\s"]+)/.exec(mail.text);
  assert.ok(link, "the e-mail carries the upload link");
  const token = decodeURIComponent(link[1]);
  assert.equal(m.lib.verifyUploadToken("TKT-2026-0008", token), true);
  assert.equal(m.lib.verifyUploadToken("TKT-2026-0009", token), false, "the link is bound to its ticket");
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
  assert.equal(JSON.parse(res.body).email.skipped, true, "On-Process sends no e-mail");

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
});
