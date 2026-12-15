/* Blogger Automation — ONE fictional student, end to end: page → QR → result,
   and nothing else. No e-mail is sent, and nothing outside this file is
   touched: a local HTTP server stands in for the token endpoint, the Sheets
   API, the Blogger API and the Drive API, so no Google account, no workbook
   and no blog of the school is used.

   The student is fictional on purpose:
     FICTIONAL SAMPLE · fictional.sample@example.invalid · NCB BATCH 153
   `.invalid` is a reserved domain: even if a message were ever attempted, it
   could not be delivered anywhere.

   What the test proves, in order:
     1. the list of the fictional student is saved to FOR POSTER (THIS WEEK);
     2. the title and the QR picture are made for the page address, and the
        picture reads back to that address with a real QR reader;
     3. the result (PASSED, 88) is saved on the student;
     4. the preview says "1 page would be created" and writes nothing;
     5. the run creates exactly one DRAFT page with the right name, program,
        grade, password and dates, and writes its PAGE ID back to the tab;
     6. the workbook never gets an EMAIL LOG tab, Gmail is never called, and
        no result-e-mail action is ever sent.

   Run this file alone:  node --test tests/blogger-fictional-route.test.js
   (it is also part of  node --test tests/*.test.js)
*/

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");

const { readQr } = require("./qr-fixture.js");

const ROOT = path.join(__dirname, "..");
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-blogger-fiction-"));
process.chdir(WORK_DIR);

const FILES = [
  "api/_supabase.js", "api/_store.js", "api/_lib.js", "api/_google.js", "api/_blogger.js", "api/_intake.js", "api/_email.js", "api/_xlsx.js",
  "api/_qr.js", "api/blogger.js"
].map(p => path.join(ROOT, p));
const ENV_KEYS = [
  "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE",
  "GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY",
  "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REFRESH_TOKEN",
  "GOOGLE_TOKEN_URL", "GOOGLE_API_BASE", "GOOGLE_SHEETS_BASE", "GOOGLE_SENDER_EMAIL",
  "BLOGGER_SHEET_ID", "BLOGGER_BLOG_ID", "BLOGGER_LOGO_URL", "BLOGGER_PHOTO_FOLDER_ID",
  "BLOGGER_PHOTO_WIDTH", "BLOGGER_ALLOW_OTHER_PHOTOS", "BLOGGER_ALLOW_SERVICE_ACCOUNT",
  "BLOGGER_REGISTRATION_SHEET_ID", "BLOGGER_QR_FOLDER_ID", "BLOGGER_QR_SIZE", "BLOGGER_TEMPLATE_PAGE_ID",
  "BLOGGER_EMAIL_FROM_NAME", "BLOGGER_EMAIL_REPLY_TO", "BLOGGER_QR_REPLACE"
];

/* Everything below is fictional: the ids, the blog, the workbook. */
const SHEET_ID = "1FictionWorkbook0000000000";
const REG_ID = "1FictionRegistration00000";
const BLOG_ID = "fictional-blog-0001";
const BLOG_URL = "https://fiction.example.invalid";
const QR_FOLDER = "1FictionQrFolder000000000";
const PHOTO_ID = "1FictionPhoto0000000000";
const STUDENT = {
  email: "fictional.sample@example.invalid",
  first: "Fictional", last: "Sample",
  display: "FICTIONAL SAMPLE",
  title: "FICTIONAL SAMPLE, NCB",
  slug: "fictional-sample-ncb"
};
const PAGE_URL = `${BLOG_URL}/p/${STUDENT.slug}.html`;
const NEW_PAGE_ID = "7000000000000000001";

const lib = require(path.join(ROOT, "api/_blogger.js"));
const intake = require(path.join(ROOT, "api/_intake.js"));

/* ---------- a very small fake Google ---------- */

let server;
let base;
let workbook;         // { tabName: [[cell, ...], ...] }
let registration;     // { tabName: [[cell, ...], ...] }
let grids;            // { tabName: { rowCount, columnCount } }
let blog;             // Map pageId -> page
let gmailCalls;
let postedPages;
let qrUploads;
let puts;

const clone = (value) => JSON.parse(JSON.stringify(value));

function colToIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function parseA1(a1) {
  const m = /^([A-Za-z]*)(\d*)(?::([A-Za-z]*)(\d*))?$/.exec(a1);
  if (!m) throw new Error(`bad range: ${a1}`);
  const r1 = m[2] ? Number(m[2]) - 1 : 0;
  const c1 = m[1] ? colToIndex(m[1]) : 0;
  if (!a1.includes(":")) return { r1, c1, r2: r1, c2: c1 };
  return { r1, c1, r2: m[4] ? Number(m[4]) - 1 : null, c2: m[3] ? colToIndex(m[3]) : (m[1] && !m[2] ? colToIndex(m[1]) : null) };
}

function splitRange(range) {
  const bang = range.lastIndexOf("!");
  return { title: range.slice(0, bang).replace(/^'|'$/g, "").replace(/''/g, "'"), a1: range.slice(bang + 1) };
}

function readRange(tab, a1) {
  const a = parseA1(a1);
  const lastRow = tab.length - 1;
  const lastCol = tab.reduce((n, r) => Math.max(n, r.length), 0) - 1;
  const r2 = a.r2 === null ? lastRow : Math.min(a.r2, lastRow);
  const c2 = a.c2 === null ? lastCol : Math.min(a.c2, lastCol);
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

function asTyped(value) {
  if (typeof value !== "string") return value;
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (date) return (Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3])) - Date.UTC(1899, 11, 30)) / 86400000;
  return value;
}

function writeRange(tab, a1, values, typed) {
  const a = parseA1(a1);
  values.forEach((row, dr) => row.forEach((value, dc) => {
    const r = a.r1 + dr;
    const c = a.c1 + dc;
    while (tab.length <= r) tab.push([]);
    while (tab[r].length <= c) tab[r].push("");
    tab[r][c] = typed ? asTyped(value) : value;
  }));
}

function sheets(req, entry, url, pathname) {
  const rest = pathname.slice("/v4/spreadsheets/".length).split("/");
  const id = rest[0].replace(/:batchUpdate$/, "");
  const book = id === REG_ID ? registration : workbook;
  if (id !== SHEET_ID && id !== REG_ID) return { status: 404, body: { error: { code: 404, message: "Requested entity was not found." } } };
  if (rest[0].endsWith(":batchUpdate")) {
    for (const request of entry.json.requests || []) {
      if (request.addSheet) {
        const p = request.addSheet.properties;
        if (book[p.title]) return { status: 400, body: { error: { code: 400, message: `A sheet with the name "${p.title}" already exists.` } } };
        book[p.title] = [];
        grids[p.title] = { rowCount: p.gridProperties.rowCount, columnCount: p.gridProperties.columnCount };
      }
      if (request.updateSheetProperties) {
        const p = request.updateSheetProperties.properties;
        const title = Object.keys(book)[p.sheetId - 1];
        if (title) grids[title] = { ...(grids[title] || { rowCount: 1000, columnCount: 26 }), ...p.gridProperties };
      }
    }
    return { body: { replies: [{}] } };
  }
  if (rest[1] === "values:batchUpdate") {
    const option = entry.json.valueInputOption;
    assert.ok(option === "RAW" || option === "USER_ENTERED", "only RAW or USER_ENTERED is written");
    let updated = 0;
    for (const item of entry.json.data || []) {
      const { title, a1 } = splitRange(item.range);
      assert.ok(book[title], `no such tab: ${title}`);
      writeRange(book[title], a1, item.values, option === "USER_ENTERED");
      updated += item.values.reduce((n, row) => n + row.length, 0);
    }
    return { body: { spreadsheetId: id, totalUpdatedCells: updated } };
  }
  if (rest[1] === "values") {
    const { title, a1 } = splitRange(rest.slice(2).join("/"));
    if (!book[title]) return { status: 400, body: { error: { code: 400, message: `Unable to parse range: ${rest.slice(2).join("/")}` } } };
    return { body: { range: rest.slice(2).join("/"), majorDimension: "ROWS", values: readRange(book[title], a1) } };
  }
  const gridOf = (title) => grids[title] || { rowCount: 1000, columnCount: 26 };
  return {
    body: {
      sheets: Object.keys(book).map((title, i) => ({ properties: { sheetId: i + 1, title, gridProperties: gridOf(title) } }))
    }
  };
}

const pageOf = (id, title, content, status) => ({
  kind: "blogger#page", id: String(id), title, content,
  status: status || "DRAFT", url: `${BLOG_URL}/p/${intake.pageSlug(title)}.html`
});

function blogger(req, entry, pathname) {
  const rest = pathname.slice("/blogger/v3/blogs/".length).split("/");
  assert.equal(rest[0], BLOG_ID, "the fictional blog is the only blog this test may talk to");
  if (rest.length === 1) return { body: { kind: "blogger#blog", id: BLOG_ID, name: "Fictional Passers", url: BLOG_URL, pages: { totalItems: blog.size } } };
  if (rest[1] !== "pages") return { status: 404, body: { error: { code: 404, message: "not found" } } };
  if (rest.length === 2 && req.method === "POST") {
    assert.deepEqual(Object.keys(entry.json).sort(), ["content", "status", "title"], "a new page gets a title, a content and a status");
    const page = pageOf(NEW_PAGE_ID, entry.json.title, entry.json.content, entry.json.status);
    blog.set(NEW_PAGE_ID, page);
    postedPages.push(clone(page));
    return { body: clone(page) };
  }
  if (rest.length === 2) {
    const items = [...blog.values()].map(p => ({ id: p.id, title: p.title, url: p.url, status: p.status }));
    return { body: { kind: "blogger#pageList", items } };
  }
  const page = blog.get(rest[2]);
  if (!page) return { status: 404, body: { error: { code: 404, message: "Resource Not Found: pageId" } } };
  if (req.method === "GET") return { body: clone(page) };
  if (req.method === "DELETE") { blog.delete(rest[2]); return { body: {} }; }
  page.title = entry.json.title;
  page.content = entry.json.content;
  puts.push(rest[2]);
  return { body: clone(page) };
}

let folderSeq = 0;

function drive(req, entry, url, pathname) {
  if (pathname === "/upload/drive/v3/files") {
    assert.equal(req.method, "POST");
    assert.match(req.headers["content-type"] || "", /^multipart\/related; boundary=cc[0-9a-f]{24}$/);
    const boundary = /boundary=([^;\s]+)/.exec(req.headers["content-type"])[1];
    /* multipart/related, as Google writes it: the metadata part, then the picture */
    const parts = entry.body.split("--" + boundary);
    assert.equal(parts.length >= 3, true, "a metadata part and a picture part");
    const meta = JSON.parse(parts[1].slice(parts[1].indexOf("{"), parts[1].lastIndexOf("}") + 1));
    const marker = Buffer.from("\r\n\r\n", "latin1");
    const metaEnd = entry.raw.indexOf(marker);
    const pictureStart = entry.raw.indexOf(marker, metaEnd + marker.length) + marker.length;
    const pictureEnd = entry.raw.lastIndexOf(Buffer.from("\r\n--" + boundary, "latin1"));
    const png = entry.raw.subarray(pictureStart, pictureEnd);
    const id = "1Qr" + String(qrUploads.length + 1).padStart(30, "0");
    qrUploads.push({ id, name: meta.name, folder: meta.parents[0], description: meta.description, png: Buffer.from(png) });
    return { body: { id, name: meta.name, webViewLink: `https://drive.google.com/file/d/${id}/view` } };
  }
  const rest = pathname.slice("/drive/v3/".length).split("/");
  if (rest[0] === "files" && rest.length === 1 && req.method === "POST") {
    assert.equal(entry.json.mimeType, "application/vnd.google-apps.folder", "only a folder is created here");
    const id = "1Folder" + String(++folderSeq).padStart(20, "0");
    return { body: { id, name: entry.json.name } };
  }
  if (rest[0] === "files" && rest.length === 1) {
    const q = url.searchParams.get("q") || "";
    const folder = /'([^']+)' in parents/.exec(q);
    assert.ok(folder, "the query names the parent folder");
    if (folder[1] === QR_FOLDER && /google-apps\.folder/.test(q)) {
      /* the root of QR UPLOADING has no folder yet: one is made for the batch */
      return { body: { files: [] } };
    }
    return { body: { files: [] } };
  }
  if (rest[0] === "files" && rest[2] === "permissions") {
    assert.deepEqual(entry.json, { type: "anyone", role: "reader" }, "a QR picture is opened to anyone with the link");
    return { body: { id: "perm-1" } };
  }
  return { status: 404, body: { error: { code: 404, message: "not found" } } };
}

function handle(req, res) {
  const chunks = [];
  req.on("data", chunk => chunks.push(chunk));
  req.on("end", () => {
    const raw = Buffer.concat(chunks);
    const body = /multipart\/related/.test(req.headers["content-type"] || "") ? raw.toString("latin1") : raw.toString("utf8");
    let json = null;
    try { json = body ? JSON.parse(body) : null; } catch (_) { /* a form body */ }
    const entry = { method: req.method, url: req.url, body, raw, json, form: Object.fromEntries(new URLSearchParams(body)) };
    const url = new URL(req.url, "http://x");
    const pathname = decodeURIComponent(url.pathname);
    let reply;
    try {
      if (pathname === "/token") {
        reply = { body: { access_token: entry.form.grant_type === "refresh_token" ? "user-token" : "sa-token", expires_in: 3600 } };
      } else if (pathname.startsWith("/gmail/")) {
        gmailCalls++;
        reply = { status: 599, body: { error: { message: "Gmail must not be called by this test" } } };
      } else if (pathname.startsWith("/v4/spreadsheets/")) {
        reply = sheets(req, entry, url, pathname);
      } else if (pathname.startsWith("/blogger/v3/blogs/")) {
        reply = blogger(req, entry, pathname);
      } else if (pathname.startsWith("/drive/v3/") || pathname.startsWith("/upload/drive/v3/files")) {
        reply = drive(req, entry, url, pathname);
      } else {
        reply = { status: 404, body: { error: { message: "not found" } } };
      }
    } catch (e) {
      reply = { status: 500, body: { error: { message: String((e && e.message) || e) } } };
    }
    res.writeHead(reply.status || 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(reply.body === undefined ? {} : reply.body));
  });
}

/* ---------- the fictional workbook ---------- */

function resetFixture() {
  workbook = {
    "BLOG UPDATES": [["EMAIL", "PROGRAM", "FULL NAME", "LAST NAME", "IMGUR LINK", "MEMBERSHIP NO", "FINAL GRADE", "PASSWORD", "PAGE ID", "PAGE STATUS", "STATUS", "UPDATED AT"]],
    "BLOG DATES": [
      ["PROGRAM", "BATCH", "SINCE (DATE OF MEMBERSHIP)", "VALID UNTIL", "NOTE", "UPDATED BY", "UPDATED AT", "PAGES UPDATED"],
      ["NCB", "NCB BATCH 153", 46326, 47057, "", "", "", "0"]        // Oct 31, 2026 — Oct 31, 2028
    ],
    "FOR BLOGGER": [["TITLE NAME", "FULL NAME", "PAGE STATUS", "PAGE ID", "LIVE URL", "EMAIL", "PROGRAM", "RESULT"]],
    "PROGRAM": [["FIRST NAME", "LAST NAME", "EMAIL ADDRESS", "GROUPS", "CERT NUMBER", "MANUAL 2X2", "MANUAL SIGNATURE"]],
    "SETTINGS": [
      ["KEY", "VALUE"],
      ["BLOG_URL", BLOG_URL],
      ["QR_FOLDER_ID", QR_FOLDER],
      ["QR_SIZE", "600"],
      ["MEMBERSHIP_PASSWORD", "Fiction123"]
    ],
    "LOG": [["TIMESTAMP", "USER", "ACTION", "DETAILS"]]
  };
  registration = {
    "Fictional Form": [
      ["Timestamp", "Email Address", "Certification Programs", "First Name", "Middle Name", "Last Name",
        "2X2 ID Picture (used on pubmat, poster, QR code, ID)",
        "Do you give your consent to post your name, course, school, eligibility and photo on our Facebook page if you pass?"],
      ["", "", "", "", "", "", "", ""],   // the legend row under the header
      ["1/1/2026 09:00:00", STUDENT.email, "NCB - NATIONAL CERTIFIED BOOKKEEPER", STUDENT.first, "N/A", STUDENT.last,
        `https://drive.google.com/file/d/${PHOTO_ID}/view`, "YES"]
    ]
  };
  grids = {};
  blog = new Map();
  gmailCalls = 0;
  postedPages = [];
  qrUploads = [];
  puts = [];
}

before(async () => {
  server = http.createServer(handle);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  try { fs.rmSync(WORK_DIR, { recursive: true, force: true }); } catch (_) { /* the OS cleans it */ }
});

/* ---------- calling the route ---------- */

function load() {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, {
    GOOGLE_TOKEN_URL: `${base}/token`,
    GOOGLE_API_BASE: base,
    GOOGLE_SHEETS_BASE: base,
    GOOGLE_OAUTH_CLIENT_ID: "fictional-client.apps.googleusercontent.com",
    GOOGLE_OAUTH_CLIENT_SECRET: "fictional-secret",
    GOOGLE_OAUTH_REFRESH_TOKEN: "1//fictional-refresh-token",
    GOOGLE_SENDER_EMAIL: "management@actinst.com",
    BLOGGER_SHEET_ID: SHEET_ID,
    BLOGGER_BLOG_ID: BLOG_ID,
    BLOGGER_REGISTRATION_SHEET_ID: REG_ID,
    BLOGGER_QR_FOLDER_ID: QR_FOLDER
  });
  return {
    store: require(path.join(ROOT, "api/_store.js")),
    blogger: require(path.join(ROOT, "api/blogger.js"))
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

async function call(m, method, url, body) {
  const req = Readable.from([Buffer.from(JSON.stringify(body === undefined ? {} : body), "utf8")]);
  req.method = method;
  req.url = url;
  req.headers = { cookie: "cc_sid=s1", "content-type": "application/json", host: "fiction.invalid" };
  const res = makeRes();
  await m.blogger(req, res);
  return { status: res.statusCode, json: JSON.parse(res.body || "{}") };
}

async function signedIn() {
  const m = load();
  await m.store.create("sessions", { id: "s1", userId: "u0", email: "actinst.admin@gmail.com", authMethod: "google-oauth" });
  return m;
}

const get = (m, query) => call(m, "GET", "/api/blogger" + (query || ""));
const post = (m, body) => call(m, "POST", "/api/blogger", body);
const upload = (text, filename) => ({ filename: filename || "list.csv", base64: Buffer.from(text, "utf8").toString("base64") });
const cell = (tab, a1) => { const v = readRange(workbook[tab], a1); return v.length ? v[0][0] : ""; };

/* ---------- the one test ---------- */

test("one fictional student: page created, QR picture made for its address, result saved — and no e-mail at all", async () => {
  resetFixture();
  fs.rmSync(path.join(WORK_DIR, "db.json"), { force: true });
  const m = await signedIn();

  /* 1 — the list of the fictional student is saved to the tab */
  const list = upload([
    "SOURCE EMAIL,PROGRAM,BATCH",
    `${STUDENT.email},NCB,153`
  ].join("\r\n"));
  const saved = await post(m, { action: "intake_save", file: list });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.saved, 1);
  assert.equal(saved.json.blocked, 0, "the fictional student is in the fictional registration sheet");
  assert.equal(cell(intake.INTAKE_TAB, "A2"), STUDENT.email);
  assert.equal(cell(intake.INTAKE_TAB, "B2"), STUDENT.first);
  assert.equal(cell(intake.INTAKE_TAB, "C2"), "N/A");
  assert.equal(cell(intake.INTAKE_TAB, "D2"), STUDENT.last);

  /* 2 — the title and the QR picture of the page address */
  const qr = await post(m, { action: "batch_generate" });
  assert.equal(qr.status, 200);
  assert.equal(qr.json.processed, 1);
  assert.deepEqual([qr.json.students[0].title, qr.json.students[0].status, qr.json.students[0].folder, qr.json.students[0].fileName],
    [STUDENT.title, "SAVED", "NCB BATCH 153", "SAMPLE.png"]);
  assert.equal(qr.json.students[0].url, PAGE_URL);
  assert.equal(qrUploads.length, 1);
  assert.equal(qrUploads[0].description, PAGE_URL, "the QR picture says which page it is the picture of");
  assert.equal(readQr(qrUploads[0].png), PAGE_URL, "a QR reader reads the page address out of the picture");
  assert.equal(cell(intake.INTAKE_TAB, "S2"), STUDENT.title);
  assert.equal(cell(intake.INTAKE_TAB, "AD2"), "SAVED");

  /* 3 — the result */
  const results = await post(m, {
    action: "results_save",
    file: upload(`EMAIL,GRADE\r\n${STUDENT.email},88\r\n`, "results.csv")
  });
  assert.equal(results.status, 200);
  assert.equal(results.json.saved, 1);
  assert.equal(results.json.matched[0].result, "PASSED");
  assert.equal(cell(intake.INTAKE_TAB, "AF2"), "PASSED");
  assert.equal(cell(intake.INTAKE_TAB, "AG2"), "88.00%");

  /* 4 — the preview writes nothing */
  const preview = await post(m, { action: "blogger_preview", prepare: true });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.json.counts, { create: 1, update: 0, delete: 0, skip: 0 });
  assert.equal(preview.json.items[0].action, "create");
  assert.equal(preview.json.items[0].url, PAGE_URL);
  assert.equal(blog.size, 0, "a preview does not write a page");

  /* 5 — the run: exactly one DRAFT page */
  const run = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  assert.equal(run.status, 200);
  assert.deepEqual(run.json.summary, { created: 1, updated: 0, unchanged: 0, deleted: 0, errors: 0 });
  assert.equal(blog.size, 1, "one page, and only one");
  assert.equal(postedPages.length, 1);
  const page = postedPages[0];
  assert.equal(page.id, NEW_PAGE_ID);
  assert.equal(page.status, "DRAFT", "a page is a draft unless publish was chosen");
  assert.equal(page.title, STUDENT.title);
  const fields = lib.readPageFields(page.content);
  assert.equal(fields.name, STUDENT.display);
  assert.equal(fields.program, "National Certified Bookkeeper");
  assert.equal(fields.membershipNo, "FOR UPDATE");
  assert.equal(fields.finalGrade, "88.00%");
  assert.equal(fields.password, "Fiction123", "the page password is the one of SETTINGS");
  assert.equal(fields.since, "October 31, 2026", "the dates of the BLOG DATES row of NCB BATCH 153");
  assert.equal(fields.validUntil, "October 31, 2028");
  assert.equal(fields.dateOfMembership, "October 31, 2026");
  assert.equal(fields.photo, `https://lh3.googleusercontent.com/d/${PHOTO_ID}=w1200`, "the 2x2 of the registration is the picture, at the width a phone can show sharp");
  assert.equal(cell(intake.INTAKE_TAB, "T2"), NEW_PAGE_ID, "the PAGE ID is written back to the tab");
  assert.equal(cell(intake.INTAKE_TAB, "U2"), "Draft");
  assert.equal(cell(intake.INTAKE_TAB, "V2"), PAGE_URL);
  assert.equal(workbook["FOR BLOGGER"].length, 2, "the page is listed once in FOR BLOGGER");
  assert.equal(workbook["BLOG UPDATES"].length, 2, "and once in BLOG UPDATES");
  assert.equal(cell("FOR BLOGGER", "A2"), STUDENT.title);
  assert.equal(cell("FOR BLOGGER", "D2"), NEW_PAGE_ID);
  assert.equal(qrUploads.length, 1, "the address did not change, so the QR picture was not made again");

  /* 6 — no e-mail anywhere: no call, no EMAIL LOG tab, no e-mail action */
  assert.equal(gmailCalls, 0, "Gmail is never called");
  assert.equal(workbook["EMAIL LOG"], undefined, "the delivery-log tab is never created");
  assert.equal(workbook["EMAIL TEMPLATE"], undefined);
  const audit = await m.store.list("audit");
  const actions = audit.filter(a => String(a.action).startsWith("blogger_")).map(a => a.action);
  assert.ok(!actions.some(a => /email_send|email_preview/.test(a)), "no result-e-mail action ran: " + actions.join(", "));

  /* the tab as the page shows it */
  const view = await get(m, "?view=intake");
  assert.equal(view.json.exists, true);
  assert.deepEqual([view.json.rows[0].titleName, view.json.rows[0].result, view.json.rows[0].qrStatus, view.json.rows[0].pageId],
    [STUDENT.title, "PASSED", "SAVED", NEW_PAGE_ID]);

  /* every request of the whole test went to the fictional server */
  assert.equal(puts.length, 0, "no page was updated in place");
});
