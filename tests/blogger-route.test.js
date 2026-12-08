/* Blogger Automation, end to end against a fake Google.
   Run with:  node --test tests/*.test.js

   A local HTTP server stands in for the token endpoint, the Sheets API, the
   Blogger API and the Drive API. The tabs are the fixtures of
   tests/blogger-fixture.js (the real headers and the real page template), so
   the route's own code runs: reading the workbook, updating pages, writing the
   status cells, and what the staff are told when Google refuses. */

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const fx = require("./blogger-fixture.js");
const batch = require("./intake-fixture.js");
const lib = require(path.join(__dirname, "..", "api/_blogger.js"));
const intake = require(path.join(__dirname, "..", "api/_intake.js"));
const email = require(path.join(__dirname, "..", "api/_email.js"));

const ROOT = path.join(__dirname, "..");
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-blogger-test-"));
process.chdir(WORK_DIR);

const FILES = [
  "api/_supabase.js", "api/_store.js", "api/_lib.js", "api/_google.js", "api/_blogger.js", "api/_intake.js", "api/_email.js", "api/_xlsx.js", "api/blogger.js"
].map(p => path.join(ROOT, p));
const ENV_KEYS = [
  "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_TABLE",
  "GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY",
  "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REFRESH_TOKEN",
  "GOOGLE_TOKEN_URL", "GOOGLE_API_BASE", "GOOGLE_SHEETS_BASE",
  "BLOGGER_SHEET_ID", "BLOGGER_BLOG_ID", "BLOGGER_LOGO_URL", "BLOGGER_PHOTO_FOLDER_ID",
  "BLOGGER_PHOTO_WIDTH", "BLOGGER_ALLOW_OTHER_PHOTOS", "BLOGGER_ALLOW_SERVICE_ACCOUNT",
  "BLOGGER_REGISTRATION_SHEET_ID"
];

const SA_EMAIL = "control-center@automatic-vent-516723-r1.iam.gserviceaccount.com";
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const SA_JSON = JSON.stringify({
  type: "service_account", client_email: SA_EMAIL, private_key: privateKey.export({ type: "pkcs8", format: "pem" })
});
const OAUTH = {
  GOOGLE_OAUTH_CLIENT_ID: "client-id.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
  GOOGLE_OAUTH_REFRESH_TOKEN: "1//refresh-token"
};
const FOLDER = "1PhotoFolderId0000000000000";
const clone = (value) => JSON.parse(JSON.stringify(value));

/* ---------- the fake Google ---------- */

let server;
let base;
let calls = [];
let respond;
let sheet;
let blogPages;
let driveFiles;
let driveFolders;
let puts;
let modes;
let registration;
let grids;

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
  return {
    r1, c1,
    r2: m[4] ? Number(m[4]) - 1 : null,
    c2: m[3] ? colToIndex(m[3]) : (m[1] && !m[2] ? colToIndex(m[1]) : null)
  };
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

/* USER_ENTERED: "2026-10-31" becomes a date; RAW stores what it gets. */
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
  const other = id === batch.REG_ID;
  const book = other ? registration : sheet;
  if (!other && id !== fx.SHEET_ID) return { status: 404, body: { error: { code: 404, message: "Requested entity was not found." } } };
  if (modes.sheets === "forbidden") return { status: 403, body: { error: { code: 403, message: "The caller does not have permission." } } };
  if (modes.sheets === "missing") return { status: 404, body: { error: { code: 404, message: "Requested entity was not found." } } };
  if (modes.sheets === "user-forbidden" && entry.auth === "Bearer user-token") {
    return { status: 403, body: { error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }] } } };
  }
  if (other && modes.registration === "forbidden") {
    return { status: 403, body: { error: { code: 403, message: "The caller does not have permission." } } };
  }
  if (rest[0].endsWith(":batchUpdate")) {
    for (const request of entry.json.requests || []) {
      if (request.addSheet) {
        const p = request.addSheet.properties;
        if (book[p.title]) return { status: 400, body: { error: { code: 400, message: "A sheet with the name \"" + p.title + "\" already exists." } } };
        book[p.title] = [];
        grids[p.title] = { rowCount: p.gridProperties.rowCount, columnCount: p.gridProperties.columnCount };
      }
      if (request.updateSheetProperties) {
        const p = request.updateSheetProperties.properties;
        const title = Object.keys(book)[p.sheetId - 1];
        if (title) grids[title] = { ...(grids[title] || { rowCount: 2000, columnCount: 26 }), ...p.gridProperties };
      }
    }
    return { body: { replies: [{}] } };
  }
  if (rest[1] === "values:batchUpdate") {
    const option = entry.json.valueInputOption;
    assert.ok(option === "RAW" || option === "USER_ENTERED", "only RAW or USER_ENTERED");
    let updated = 0;
    for (const item of entry.json.data || []) {
      const { title, a1 } = splitRange(item.range);
      if (!book[title]) throw new Error(`no such tab: ${title}`);
      if (!other && grids[title]) {
        const a = parseA1(a1);
        const lastRow = a.r2 === null ? a.r1 + item.values.length - 1 : a.r2;
        const lastCol = a.c2 === null ? a.c1 + Math.max(...item.values.map(r => r.length)) - 1 : a.c2;
        if (lastRow >= grids[title].rowCount || lastCol >= grids[title].columnCount) {
          return { status: 400, body: { error: { code: 400, message: "Exceeds grid limits. Max columns: " + grids[title].columnCount } } };
        }
      }
      writeRange(book[title], a1, item.values, option === "USER_ENTERED");
      updated += item.values.reduce((n, row) => n + row.length, 0);
    }
    return { body: { spreadsheetId: id, totalUpdatedCells: updated } };
  }
  if (rest[1] === "values") {
    const { title, a1 } = splitRange(rest.slice(2).join("/"));
    if (!book[title]) return { status: 400, body: { error: { code: 400, message: `Unable to parse range: ${rest.slice(2).join("/")}` } } };
    const render = url.searchParams.get("valueRenderOption");
    if (other) assert.equal(render, "FORMATTED_STRING", "the registration sheet is read as it is shown");
    else assert.equal(render, "UNFORMATTED_VALUE");
    return { body: { range: rest.slice(2).join("/"), majorDimension: "ROWS", values: readRange(book[title], a1) } };
  }
  const gridOf = (title) => grids[title] || { rowCount: 2000, columnCount: 26 };
  return {
    body: {
      sheets: Object.keys(book).map((title, i) => ({
        properties: { sheetId: i + 1, title, gridProperties: gridOf(title) }
      }))
    }
  };
}

function blogger(req, entry, url, pathname) {
  if (modes.blogger === "forbidden") {
    return { status: 403, body: { error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }] } } };
  }
  const rest = pathname.slice("/blogger/v3/blogs/".length).split("/");
  if (rest[0] !== fx.BLOG_ID || rest[1] !== "pages") return { status: 404, body: { error: { code: 404, message: "not found" } } };
  if (rest.length === 2) {
    const max = Number(url.searchParams.get("maxResults")) || 500;
    const start = Number(url.searchParams.get("pageToken")) || 0;
    const all = [...blogPages.values()];
    const items = all.slice(start, start + max).map(p => ({ id: p.id, title: p.title, url: p.url, status: p.status }));
    const next = start + max < all.length ? String(start + max) : "";
    return { body: { kind: "blogger#pageList", items, ...(next ? { nextPageToken: next } : {}) } };
  }
  const page = blogPages.get(rest[2]);
  if (!page) return { status: 404, body: { error: { code: 404, message: "Resource Not Found: pageId" } } };
  if (req.method === "GET") return { body: clone(page) };
  assert.deepEqual(Object.keys(entry.json).sort(), ["content", "title"], "Blogger is only sent the title and the content");
  page.title = entry.json.title;
  page.content = entry.json.content;
  puts.push(rest[2]);
  return { body: clone(page) };
}

function drive(req, entry, url, pathname) {
  if (modes.drive === "forbidden") return { status: 403, body: { error: { code: 403, message: "Insufficient Permission" } } };
  const rest = pathname.slice("/drive/v3/".length).split("/");
  if (rest[0] === "files" && rest.length === 1) {
    const q = url.searchParams.get("q") || "";
    const folder = /'([^']+)' in parents/.exec(q);
    assert.ok(folder, "the query names the parent folder");
    assert.match(q, /mimeType contains 'image\/'/);
    const files = driveFiles.filter(f => f.folder === folder[1])
      .map(f => ({ id: f.id, name: f.name, mimeType: f.mimeType || "image/jpeg", permissions: f.permissions }));
    if (/google-apps\.folder/.test(q)) {
      for (const sub of driveFolders.filter(f => f.folder === folder[1])) {
        files.push({ id: sub.id, name: sub.name, mimeType: "application/vnd.google-apps.folder", permissions: [] });
      }
    }
    return { body: { files } };
  }
  if (rest[0] === "files" && rest[2] === "permissions") {
    const file = driveFiles.find(f => f.id === rest[1]);
    if (!file) return { status: 404, body: { error: { code: 404, message: "File not found." } } };
    assert.deepEqual(entry.json, { type: "anyone", role: "reader" });
    file.permissions.push({ type: "anyone", role: "reader" });
    return { body: { id: "perm-1" } };
  }
  return { status: 404, body: { error: { code: 404, message: "not found" } } };
}

function googleDefault(req, entry) {
  const pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (pathname === "/token") {
    if (modes.token === "invalid_grant" && entry.form.grant_type === "refresh_token") {
      return { status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } };
    }
    return { body: { access_token: entry.form.grant_type === "refresh_token" ? "user-token" : "sa-token", expires_in: 3600 } };
  }
  if (pathname.startsWith("/v4/spreadsheets/")) return sheets(req, entry, new URL(req.url, "http://x"), pathname);
  if (pathname.startsWith("/blogger/v3/blogs/")) return blogger(req, entry, new URL(req.url, "http://x"), pathname);
  if (pathname.startsWith("/drive/v3/")) return drive(req, entry, new URL(req.url, "http://x"), pathname);
  return { status: 404, body: { error: { code: 404, message: "not found" } } };
}

function resetFixture() {
  sheet = {
    "BLOG UPDATES": clone(fx.UPDATES),
    "BLOG DATES": clone(fx.DATES),
    "FOR BLOGGER": clone(fx.PAGES),
    "PROGRAM": clone(fx.STUDENTS),
    "SETTINGS": clone(fx.SETTINGS),
    "LOG": clone(fx.LOG)
  };
  const pages = new Map();
  const add = (id, title, status) => {
    const page = fx.page(id, title);
    page.status = status || "LIVE";
    // the pages still carry the dates of an earlier batch
    page.content = fx.TEMPLATE
      .replace(/December 15, 2026/g, "October 1, 2026")
      .replace(/December 15, 2028/g, "October 1, 2028");
    pages.set(String(id), page);
  };
  add("3876164650486634502", "KHATRISSE JOY U. ABO, CBLP");
  add("1635083176937059449", "HANNY JOY R. AGUILA, CBLP");
  add("8147294305584073810", "BAI JASMERAH V. ALI, CBLP");
  add("4549311046499254194", "ANGIE MAE P. ROMANDA, CBLP (renamed)");
  add("1111111111111111111", "ADRIAN R. GARCIA, CFMA");
  add("2222222222222222222", "ROSE MAY G. DONAN, NCB", "DRAFT");
  add("9999999999999999999", "NEW STUDENT, NCB"); // on the blog, not in the sheet
  // "3333333333333333333" (OLD STUDENT) and "3369206660850685537" (FRANCIA P. ABIERA) are gone from the blog
  blogPages = pages;
  driveFiles = [
    { id: "1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm", name: "ABO, KHATRISSE JOY U.JPG", folder: FOLDER, permissions: [{ type: "anyone", role: "reader" }] },
    { id: "1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe", name: "AGUILA HANNY JOY.png", folder: FOLDER, permissions: [{ type: "user", role: "owner" }] },
    { id: "1OtherFile000000000000000", name: "somebody-else.jpg", folder: FOLDER, permissions: [] }
  ];
  driveFolders = [];
  puts = [];
  registration = batch.registration();
  grids = {};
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

after(async () => {
  await new Promise(resolve => server.close(resolve));
  try { fs.rmSync(WORK_DIR, { recursive: true, force: true }); } catch (_) { /* leave it to the OS */ }
});

beforeEach(() => {
  calls = [];
  respond = googleDefault;
  modes = { sheets: "ok", blogger: "ok", drive: "ok", token: "ok", registration: "ok" };
  resetFixture();
  fs.rmSync(path.join(WORK_DIR, "db.json"), { force: true });
});

/* ---------- calling the route ---------- */

function load(env) {
  for (const file of FILES) delete require.cache[require.resolve(file)];
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, {
    GOOGLE_TOKEN_URL: `${base}/token`,
    GOOGLE_API_BASE: base,
    GOOGLE_SHEETS_BASE: base,
    GOOGLE_SERVICE_ACCOUNT_JSON: SA_JSON
  }, OAUTH, env || {});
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

async function call(m, method, url, body, cookie = "cc_sid=s1") {
  const req = Readable.from([Buffer.from(JSON.stringify(body === undefined ? {} : body), "utf8")]);
  req.method = method;
  req.url = url;
  req.headers = { cookie, "content-type": "application/json", host: "controlcenter.acti.ph" };
  const res = makeRes();
  await m.blogger(req, res);
  return { status: res.statusCode, json: JSON.parse(res.body || "{}") };
}

async function signedIn(env) {
  const m = load(env);
  await m.store.create("sessions", { id: "s1", userId: "u0", email: "actinst.admin@gmail.com" });
  return m;
}

const get = (m, query) => call(m, "GET", "/api/blogger" + (query || ""));
const post = (m, body) => call(m, "POST", "/api/blogger", body);
/* cell("BLOG UPDATES", "K2") -> what the sheet holds there */
const cell = (tab, a1) => {
  const values = readRange(sheet[tab], a1);
  return values.length ? values[0][0] : "";
};
const pageFields = (id) => lib.readPageFields(blogPages.get(String(id)).content);
const audit = async (m) => (await m.store.list("audit")).filter(a => String(a.action).startsWith("blogger_"));
const lastLog = () => sheet.LOG[sheet.LOG.length - 1];

/* ---------- a new batch: the list of students ---------- */

const LIST = batch.LIST_CSV;
const upload = (text, filename) => batch.upload(text, filename);
const registrationCalls = () => calls.filter(c => c.url.includes(batch.REG_ID));
const TAB = intake.INTAKE_TAB;
const ADDED_AT = /^\w{3} \d{1,2}, \d{4} \d{1,2}:\d{2} (AM|PM)$/;

test("checking a list looks every student up in the registration sheet and writes nothing", async () => {
  const m = await signedIn();
  const res = await post(m, { action: "intake_check", file: upload(LIST) });
  assert.equal(res.status, 200);
  assert.equal(res.json.dryRun, true);
  assert.equal(res.json.total, 3);
  assert.equal(res.json.ready, 2);
  assert.equal(res.json.blocked, 1);
  assert.deepEqual(res.json.file, { name: "list.csv", kind: "csv", sheetName: "", students: 3, missingColumns: [] });
  assert.deepEqual(res.json.registration.tabs, [{ title: "Mga Tugon sa Form 1", rows: 3 }]);
  assert.equal(res.json.registration.sheetId, batch.REG_ID);

  const [castro, abo, nobody] = res.json.students;
  assert.equal(castro.sourceEmail, "castro.mpe@gmail.com");
  assert.equal(castro.fullName, "Mabelle Princess Castro");
  assert.equal(castro.displayName, "MABELLE PRINCESS CASTRO");
  assert.equal(castro.course, "B.S. IN ACCOUNTANCY");
  assert.equal(castro.school, "Divine Word College of San Jose");
  assert.equal(castro.address, "San Jose, Occidental Mindoro");
  assert.equal(castro.eligibility, "");
  assert.equal(castro.photoFileId, "1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP");
  assert.deepEqual(castro.warnings.map(w => w.code), ["photo_from_registration"]);
  assert.equal(castro.warnings[0].blocking, false);
  assert.equal(abo.displayName, "KHATRISSE JOY U. ABO");
  assert.equal(abo.eligibility, "National Certified Bookkeeper");
  assert.equal(abo.photoFileId, "1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy", "the picture link of the list is the picture");
  assert.deepEqual(abo.warnings, []);
  assert.deepEqual(nobody.warnings.filter(w => w.blocking).map(w => w.code), ["not_found", "no_photo"]);
  assert.equal(nobody.blocked, true);

  assert.equal(sheet[TAB], undefined, "a check writes nothing to the workbook");
  const reads = registrationCalls().filter(c => c.url.includes("/values/"))
    .map(c => decodeURIComponent(c.url.split("/values/")[1].split("?")[0]));
  assert.deepEqual(reads, ["'Mga Tugon sa Form 1'!A1:AZ10", "'Mga Tugon sa Form 1'!A1:P", "'Notes'!A1:AZ10"],
    "only the columns that are needed are read, and a tab without an e-mail column is skipped");
  assert.ok(registrationCalls().every(c => c.auth === "Bearer user-token"), "the registration sheet is read as the connected account");
});

test("saving a list creates the FOR POSTER (THIS WEEK) tab, writes the rows, and leaves a student who is already there alone", async () => {
  const m = await signedIn();
  const before = await get(m, "?view=intake");
  assert.equal(before.status, 200);
  assert.equal(before.json.exists, false);
  assert.equal(before.json.tab, "FOR POSTER (THIS WEEK)");
  assert.deepEqual(before.json.rows, []);

  const res = await post(m, { action: "intake_save", file: upload(LIST) });
  assert.equal(res.status, 200);
  assert.equal(res.json.created, true);
  assert.equal(res.json.tab, TAB);
  assert.equal(res.json.saved, 3);
  assert.equal(res.json.firstRow, 2);
  assert.equal(res.json.lastRow, 4);
  assert.deepEqual(sheet[TAB][0], intake.INTAKE_HEADERS);
  assert.equal(sheet[TAB].length, 4);
  assert.equal(cell(TAB, "A2"), "castro.mpe@gmail.com");
  assert.equal(cell(TAB, "B2"), "Mabelle Princess");
  assert.equal(cell(TAB, "C2"), "N/A");
  assert.equal(cell(TAB, "D2"), "Castro");
  assert.equal(cell(TAB, "E2"), "Mabelle Princess Castro");
  assert.equal(cell(TAB, "G2"), "B.S. IN ACCOUNTANCY");
  assert.equal(cell(TAB, "H2"), "Divine Word College of San Jose");
  assert.equal(cell(TAB, "J2"), "https://drive.google.com/open?id=1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP");
  assert.equal(cell(TAB, "K2"), "YES");
  assert.equal(cell(TAB, "M2"), "NCB");
  assert.equal(cell(TAB, "N2"), "153");
  assert.equal(cell(TAB, "O2"), "", "the list has no exam date");
  assert.equal(cell(TAB, "P2"), "", "the list has no week");
  assert.match(cell(TAB, "Q2"), ADDED_AT);
  assert.equal(cell(TAB, "R2"), "actinst.admin@gmail.com");
  assert.equal(cell(TAB, "S2"), "", "the state columns of a new row are empty");
  assert.equal(cell(TAB, "J3"), "https://drive.google.com/file/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy/view");
  assert.equal(cell(TAB, "A4"), "nobody@gmail.com");
  assert.equal(lastLog()[2], "NEW BATCH");
  assert.match(lastLog()[3], /3 students saved to FOR POSTER \(THIS WEEK\) \(list\.csv\)/);
  assert.equal((await audit(m)).some(a => a.action === "blogger_intake_save"), true);

  const again = await post(m, { action: "intake_save", file: upload(LIST) });
  assert.equal(again.status, 200);
  assert.equal(again.json.created, false);
  assert.equal(again.json.saved, 0);
  assert.equal(again.json.skipped.length, 3);
  assert.equal(again.json.skipped[0].reason, "already in FOR POSTER (THIS WEEK)");
  assert.equal(sheet[TAB].length, 4, "nothing was written a second time");
  assert.equal(sheet.LOG.filter(r => r[2] === "NEW BATCH").length, 1);

  const view = await get(m, "?view=intake");
  assert.equal(view.json.exists, true);
  assert.equal(view.json.tab, TAB);
  assert.equal(view.json.total, 3);
  assert.equal(view.json.ready, 2);
  assert.equal(view.json.blocked, 1);
  assert.deepEqual(view.json.rows.map(r => r.row), [4, 3, 2], "the newest rows first");
  assert.equal(view.json.rows[2].displayName, "MABELLE PRINCESS CASTRO");
  assert.equal(view.json.rows[2].addedBy, "actinst.admin@gmail.com");
  assert.deepEqual(view.json.rows[0].warnings.filter(w => w.blocking).map(w => w.code), ["no_photo"]);
});

test("EXAM DATE and WEEK of the list are saved in the columns the tab already has", async () => {
  const m = await signedIn();
  const file = upload("SOURCE EMAIL,PROGRAM,BATCH,EXAM DATE,WEEK\ncastro.mpe@gmail.com,NCB,153,\"November 29, 2026\",48\n");
  const res = await post(m, { action: "intake_save", file });
  assert.equal(res.status, 200);
  assert.equal(res.json.saved, 1);
  assert.equal(cell(TAB, "O2"), "November 29, 2026");
  assert.equal(cell(TAB, "P2"), "48");
  const view = await get(m, "?view=intake");
  assert.equal(view.json.rows[0].examDate, "November 29, 2026");
  assert.equal(view.json.rows[0].week, "48");
});

test("a list that is not a list is refused before the registration sheet is opened", async () => {
  const m = await signedIn();
  const none = await post(m, { action: "intake_check" });
  assert.equal(none.status, 400);
  assert.equal(none.json.code, "no_file");
  const noHeader = await post(m, { action: "intake_check", file: upload("name,course\nJuan,BSIT\n") });
  assert.equal(noHeader.status, 400);
  assert.equal(noHeader.json.code, "no_students");
  assert.match(noHeader.json.error, /SOURCE EMAIL, FIRST NAME/);
  const big = await post(m, { action: "intake_check", file: { filename: "big.csv", base64: "A".repeat(5 * 1024 * 1024 + 1) } });
  assert.equal(big.status, 413);
  assert.equal(big.json.code, "file_too_large");
  const broken = await post(m, { action: "intake_check", file: { filename: "list.xlsx", base64: Buffer.from("PK\u0003\u0004 not a zip").toString("base64") } });
  assert.equal(broken.status, 400);
  assert.equal(broken.json.code, "bad_file");
  assert.equal(registrationCalls().length, 0);
  assert.equal(sheet[TAB], undefined);
});

test("an Excel list with only the e-mail works; the program and batch typed on the page fill the blanks", async () => {
  const m = await signedIn();
  const file = { filename: "batch.xlsx", base64: batch.xlsx([["Email"], ["castro.mpe@gmail.com"], ["ABO.KHATRISSE@gmail.com"]]).toString("base64") };
  const res = await post(m, { action: "intake_check", file, program: "NCB", batch: "153" });
  assert.equal(res.status, 200);
  assert.equal(res.json.file.kind, "xlsx");
  assert.equal(res.json.file.missingColumns.length, 13);
  assert.equal(res.json.file.missingColumns[0], "FIRST NAME");
  assert.equal(res.json.ready, 2);
  assert.equal(res.json.blocked, 0);
  assert.equal(res.json.students[0].program, "NCB");
  assert.equal(res.json.students[0].batch, "153");
  assert.equal(res.json.students[1].displayName, "KHATRISSE JOY U. ABO");
  assert.equal(res.json.students[1].program, "NCB", "the program typed on the page is used when the list has none");
});

test("a registration sheet that is not shared says so, and another one can be given", async () => {
  const m = await signedIn();
  modes.registration = "forbidden";
  const refused = await post(m, { action: "intake_check", file: upload(LIST) });
  assert.equal(refused.status, 403);
  assert.equal(refused.json.code, "registration_not_shared");
  assert.match(refused.json.error, /Share it with the connected Google account \(management@actinst\.com\)/);
  modes.registration = "ok";

  const link = await post(m, { action: "intake_check", file: upload(LIST), registrationSheetId: `https://docs.google.com/spreadsheets/d/${batch.REG_ID}/edit#gid=0` });
  assert.equal(link.status, 200);
  assert.equal(link.json.registration.sheetId, batch.REG_ID);
  const bad = await post(m, { action: "intake_check", file: upload(LIST), registrationSheetId: "not a sheet" });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, "invalid_sheet");

  const other = await signedIn({ BLOGGER_REGISTRATION_SHEET_ID: "1SomeOtherSheet0000000000" });
  const missing = await post(other, { action: "intake_check", file: upload(LIST) });
  assert.equal(missing.status, 403, "an unknown workbook is not shared");
});

test("the FOR POSTER (THIS WEEK) tab that is already in the workbook keeps its columns and gets the ones it lacks", async () => {
  const m = await signedIn();
  sheet[TAB] = [
    [...intake.LIST_HEADERS, "EXAM DATE", "WEEK"],
    ["old.entry@gmail.com", "Old", "", "Entry", "Old Entry", "", "", "", "", "", "YES", "", "NCB", "150", "Dec 1, 2026", "48"]
  ];
  grids[TAB] = { rowCount: 1000, columnCount: 16 };
  const res = await post(m, { action: "intake_save", file: upload("SOURCE EMAIL,PROGRAM,BATCH\ncastro.mpe@gmail.com,NCB,153\n") });
  assert.equal(res.status, 200);
  assert.equal(res.json.created, false);
  assert.equal(res.json.saved, 1);
  assert.equal(res.json.firstRow, 3);
  assert.deepEqual(sheet[TAB][0], intake.INTAKE_HEADERS, "the missing headers were added after the old ones");
  assert.deepEqual(sheet[TAB][0].slice(0, 16), [...intake.LIST_HEADERS, "EXAM DATE", "WEEK"], "the headers of the tab were not moved");
  assert.equal(cell(TAB, "A2"), "old.entry@gmail.com", "the row that was already there is untouched");
  assert.equal(cell(TAB, "O2"), "Dec 1, 2026");
  assert.equal(cell(TAB, "P2"), "48");
  assert.equal(cell(TAB, "Q2"), "");
  assert.equal(cell(TAB, "A3"), "castro.mpe@gmail.com");
  assert.equal(cell(TAB, "B3"), "Mabelle Princess");
  assert.equal(cell(TAB, "N3"), "153");
  assert.equal(cell(TAB, "O3"), "", "the columns of the tab are written in the order of its headers");
  assert.match(cell(TAB, "Q3"), ADDED_AT);
  assert.equal(cell(TAB, "R3"), "actinst.admin@gmail.com");
  assert.deepEqual(grids[TAB], { rowCount: 1000, columnCount: 34 });

  const view = await get(m, "?view=intake");
  assert.equal(view.json.total, 2);
  assert.equal(view.json.rows[1].examDate, "Dec 1, 2026");
  assert.equal(view.json.rows[0].examDate, "");
});

/* ---------- the exam-result e-mails ---------- */

const ET = email.TABS.template;
const EP = email.TABS.programs;
const EI = email.TABS.institutes;
const PROGRAM_ROW = (program) => email.PROGRAM_FIELDS.map(f => program[f.key] || "");

test("the e-mail tabs are not in the workbook yet: the standard text is shown, and nothing is written", async () => {
  const m = await signedIn();
  const res = await get(m, "?view=emails");
  assert.equal(res.status, 200);
  assert.equal(res.json.exists, false);
  assert.deepEqual(res.json.tabs, { template: false, programs: false, institutes: false });
  assert.deepEqual(res.json.tabNames, { template: "EMAIL TEMPLATE", programs: "EMAIL PROGRAMS", institutes: "EMAIL INSTITUTES" });
  assert.equal(res.json.template.passed.subject, "Exam Result — [Program] (PASSED)");
  assert.match(res.json.template.failed.body, /\[Grade\]/);
  assert.equal(res.json.programs.length, 11);
  assert.equal(res.json.programs[0].program, "NCB");
  assert.equal(res.json.institutes.length, 5);
  assert.ok(res.json.placeholders.some(p => p.name === "Name"));
  assert.equal(sheet[ET], undefined);
  assert.equal(sheet["EMAIL TEMPLATES"], undefined, "the old per-program tab is not touched");
});

test("creating the e-mail tabs writes the headers and the standard text once", async () => {
  const m = await signedIn();
  sheet["EMAIL TEMPLATES"] = [["PROGRAM", "RESULT", "SUBJECT", "BODY"], ["NCB", "PASSED", "old", "old body"]];
  const res = await post(m, { action: "email_setup" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.created, [ET, EP, EI]);
  assert.equal(res.json.exists, true);
  assert.deepEqual(sheet[ET][0], ["RESULT", "SUBJECT", "BODY"]);
  assert.deepEqual(sheet[ET].slice(1).map(r => r[0]), ["PASSED", "FAILED"]);
  assert.deepEqual(sheet[EP][0], email.PROGRAM_HEADERS);
  assert.equal(sheet[EP].length, 12);
  assert.deepEqual(sheet[EI][0], email.INSTITUTE_HEADERS);
  assert.equal(sheet[EI].length, 6);
  assert.equal(sheet[EI][2][0], "IAT");
  assert.equal(sheet[EI][2][4], "2000 5750 7143");
  assert.deepEqual(sheet["EMAIL TEMPLATES"][1], ["NCB", "PASSED", "old", "old body"], "the old tab is left as it is");
  assert.equal(lastLog()[2], "EMAIL TEMPLATES");

  const before = clone(sheet[EP]);
  const again = await post(m, { action: "email_setup" });
  assert.deepEqual(again.json.created, []);
  assert.deepEqual(sheet[EP], before, "a tab that exists is not written again");
  assert.equal(sheet.LOG.filter(r => r[2] === "EMAIL TEMPLATES").length, 1);
});

test("the preview is the e-mail of one program: the placeholders are filled from the program and its institute", async () => {
  const m = await signedIn();
  const ncb = await post(m, { action: "email_preview", program: "ncb", name: "Juan Dela Cruz", grade: "88%", examDate: "November 29, 2026" });
  assert.equal(ncb.status, 200);
  assert.equal(ncb.json.program, "NCB");
  assert.equal(ncb.json.institute, "NCBI");
  assert.equal(ncb.json.passed.subject, "Exam Result — NCB (PASSED)");
  assert.deepEqual(ncb.json.passed.missing, []);
  assert.deepEqual(ncb.json.passed.unknown, []);
  const body = ncb.json.passed.body;
  assert.match(body, /^Dear Juan Dela Cruz,/);
  assert.match(body, /passed the National Bookkeeping Examination with an overall rate including your quizzes and final examination of 88% conducted last November 29, 2026\./);
  assert.match(body, /NCB Designation awarded by the National Certified Bookkeepers Institute/);
  assert.match(body, /Account Number: 2000 5657 3398/);
  assert.match(body, /ncbi\.membership@acti\.ph with the subject line NCBI MEMBERSHIP APPLICATION/);
  assert.doesNotMatch(body, /\[/);
  assert.doesNotMatch(body, /FB Group/, "NCB has no Facebook group, so that line is left out");
  assert.match(ncb.json.failed.body, /did not pass the National Bookkeeping Examination held on November 29, 2026/);
  assert.match(ncb.json.failed.body, /overall grade of 88% was below the required passing grade of 75%/);
  assert.match(ncb.json.failed.body, /Account Number: 1231 0014 64/);

  const ctp = await post(m, { action: "email_preview", program: "CTP", name: "Ana", grade: "90", examDate: "Dec 1, 2026" });
  assert.match(ctp.json.passed.body, /join our CTP FB Group.*facebook\.com\/groups\/1805878252929333/);
  assert.match(ctp.json.passed.body, /Account Number: 2000 6868 6287/);

  const cfas = await post(m, { action: "email_preview", program: "CFAS", name: "Ana", grade: "90", examDate: "Dec 1, 2026" });
  assert.deepEqual(cfas.json.passed.missing, ["Forms Link", "Membership Email", "Application Subject"],
    "what the document does not say for CFAS is named, not guessed");
  assert.match(cfas.json.passed.body, /Account Number: 2000 5750 7143/, "CFAS uses the bank account of CFMA");

  const unknown = await post(m, { action: "email_preview", program: "XYZ" });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.code, "unknown_program");
  assert.equal(sheet[ET], undefined, "a preview writes nothing");
});

test("the preview uses the text typed on the page, and tells what is not a placeholder", async () => {
  const m = await signedIn();
  const res = await post(m, {
    action: "email_preview", program: "NCB", name: "Ana", grade: "81", examDate: "Dec 1, 2026",
    drafts: { PASSED: { subject: "You passed, [Name]", body: "Dear [Name],\n\nYour [Program] result is [Grade].\nSee [Result Slip].\n[FB Group]\nJoin note\n\nBye" } }
  });
  assert.equal(res.json.passed.subject, "You passed, Ana");
  assert.equal(res.json.passed.body, "Dear Ana,\n\nYour NCB result is 81.\nSee [Result Slip].\n\nBye",
    "NCB has no Facebook group, so that block is left out");
  assert.deepEqual(res.json.passed.unknown, ["Result Slip"]);
  assert.deepEqual(res.json.passed.missing, []);
  assert.equal(res.json.failed.subject, "Exam Result — NCB (FAILED)", "the FAILED text was not typed, so the saved one is used");
});

test("saving the template changes the one text every program uses", async () => {
  const m = await signedIn();
  const res = await post(m, { action: "email_template_save", result: "passed", subject: "Exam Result — [Program] (PASSED) ", body: "Dear [Name],\r\n\r\nYou passed.\r\n" });
  assert.equal(res.status, 200);
  assert.equal(res.json.row, 2, "the tab was created with the standard text, then the PASSED row was replaced");
  assert.equal(cell(ET, "A2"), "PASSED");
  assert.equal(cell(ET, "B2"), "Exam Result — [Program] (PASSED)");
  assert.equal(cell(ET, "C2"), "Dear [Name],\n\nYou passed.");
  assert.equal(lastLog()[2], "EMAIL TEMPLATE");

  const failed = await post(m, { action: "email_template_save", result: "FAILED", subject: "Exam Result — [Program] (FAILED)", body: "Dear [Name],\n\nTry again." });
  assert.equal(failed.json.row, 3);

  const again = await post(m, { action: "email_template_save", result: "PASSED", subject: "Passed: [Program]", body: "Dear [Name],\n\nCongratulations." });
  assert.equal(again.json.created, false);
  assert.equal(again.json.row, 2);
  assert.equal(sheet[ET].length, 3, "the PASSED row was changed, not added");
  assert.equal(cell(ET, "B2"), "Passed: [Program]");

  const view = await get(m, "?view=emails");
  assert.deepEqual(view.json.tabs, { template: true, programs: false, institutes: false });
  assert.equal(view.json.template.passed.subject, "Passed: [Program]");
  assert.equal(view.json.template.failed.body, "Dear [Name],\n\nTry again.");
  const preview = await post(m, { action: "email_preview", program: "CBLP", name: "Ana", grade: "80", examDate: "Dec 1, 2026" });
  assert.equal(preview.json.passed.subject, "Passed: CBLP");
  assert.equal(preview.json.passed.body, "Dear Ana,\n\nCongratulations.");

  for (const bad of [
    { action: "email_template_save", result: "PASSED", subject: "", body: "x" },
    { action: "email_template_save", result: "PASSED", subject: "x", body: "   " },
    { action: "email_template_save", result: "DONE", subject: "x", body: "y" }
  ]) {
    const out = await post(m, bad);
    assert.equal(out.status, 400);
    assert.ok(["empty_template", "invalid_result"].includes(out.json.code));
  }
  assert.equal(cell(ET, "B2"), "Passed: [Program]", "a refused save changes nothing");
});

test("a program is saved in its row; an institute that is not listed is refused", async () => {
  const m = await signedIn();
  const ncb = email.DEFAULT_PROGRAMS.find(p => p.program === "NCB");
  const changed = await post(m, { action: "email_program_save", program: { ...ncb, membershipEmail: "membership@ncbi.ph", formsLink: "" } });
  assert.equal(changed.status, 200);
  assert.equal(changed.json.created, false);
  assert.equal(changed.json.row, 2);
  assert.equal(cell(EP, "G2"), "membership@ncbi.ph");
  assert.equal(cell(EP, "F2"), "", "a link that was removed stays removed");
  assert.equal(cell(EP, "B2"), ncb.programName, "the other columns were not touched");
  assert.equal(sheet[EP].length, 12);

  const added = await post(m, { action: "email_program_save", program: { program: "cfa", programName: "Certified Fraud Auditor", institute: "NCBI" } });
  assert.equal(added.status, 200);
  assert.equal(added.json.created, true);
  assert.equal(added.json.row, 13);
  assert.deepEqual(sheet[EP][12].slice(0, 5), ["CFA", "Certified Fraud Auditor", "", "", "NCBI"]);
  assert.equal(lastLog()[2], "EMAIL PROGRAM");

  const unknownInstitute = await post(m, { action: "email_program_save", program: { program: "CFA", programName: "Certified Fraud Auditor", institute: "NOPE" } });
  assert.equal(unknownInstitute.status, 409);
  assert.equal(unknownInstitute.json.code, "unknown_institute");
  assert.match(unknownInstitute.json.error, /EMAIL INSTITUTES/);
  const noName = await post(m, { action: "email_program_save", program: { program: "CFA", institute: "NCBI" } });
  assert.equal(noName.status, 400);
  const noInstitute = await post(m, { action: "email_program_save", program: { program: "CFA", programName: "Certified Fraud Auditor" } });
  assert.equal(noInstitute.status, 400);
  assert.equal(sheet[EP].length, 13);

  const preview = await post(m, { action: "email_preview", program: "NCB", name: "Ana", grade: "80", examDate: "Dec 1, 2026" });
  assert.match(preview.json.passed.body, /membership@ncbi\.ph with the subject line NCBI MEMBERSHIP APPLICATION/);
  assert.deepEqual(preview.json.passed.missing, ["Forms Link"]);
});

test("an institute is saved in its row, and every program of that institute uses its bank account", async () => {
  const m = await signedIn();
  const iat = email.DEFAULT_INSTITUTES.find(i => i.institute === "IAT");
  const changed = await post(m, { action: "email_institute_save", institute: { ...iat, accountNumber: "2000 5750 0000" } });
  assert.equal(changed.status, 200);
  assert.equal(changed.json.row, 3);
  assert.equal(cell(EI, "E3"), "2000 5750 0000");
  assert.equal(sheet[EI].length, 6);

  const added = await post(m, { action: "email_institute_save", institute: { institute: "new", instituteName: "New Institute, Inc.", bankName: "EastWest Bank", accountName: "New Institute Inc.", accountNumber: "2000 0000 0000" } });
  assert.equal(added.json.created, true);
  assert.equal(added.json.row, 7);
  assert.equal(cell(EI, "A7"), "NEW");
  const bad = await post(m, { action: "email_institute_save", institute: { institute: "NEW" } });
  assert.equal(bad.status, 400);

  for (const code of ["CFMA", "CFAS", "CPS", "CFRS"]) {
    const preview = await post(m, { action: "email_preview", program: code, name: "Ana", grade: "80", examDate: "Dec 1, 2026" });
    assert.match(preview.json.passed.body, /Account Number: 2000 5750 0000/, code);
  }
  const ncb = await post(m, { action: "email_preview", program: "NCB", name: "Ana", grade: "80", examDate: "Dec 1, 2026" });
  assert.match(ncb.json.passed.body, /Account Number: 2000 5657 3398/);
});

test("e-mail tabs that were made by hand keep what they have and get the columns they lack", async () => {
  const m = await signedIn();
  sheet[ET] = [["RESULT", "SUBJECT", "BODY"], ["PASSED", "Old subject", "Old body"]];
  sheet[EP] = [["PROGRAM", "EXAM NAME"]];
  grids[EP] = { rowCount: 100, columnCount: 2 };
  const res = await post(m, { action: "email_setup" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.created, [EI]);
  assert.deepEqual(sheet[ET][1], ["PASSED", "Old subject", "Old body"], "the text that is already there is not replaced");
  assert.deepEqual(sheet[EP][0].slice(0, 2), ["PROGRAM", "EXAM NAME"], "the headers of the tab were not moved");
  assert.equal(sheet[EP][0].length, 9);
  assert.deepEqual([...new Set(sheet[EP][0])].sort(), [...email.PROGRAM_HEADERS].sort());
  assert.deepEqual(grids[EP], { rowCount: 100, columnCount: 9 });

  const view = await get(m, "?view=emails");
  assert.equal(view.json.exists, true);
  assert.equal(view.json.template.passed.subject, "Old subject");
  assert.equal(view.json.template.failed.subject, "", "there is no FAILED row yet");
  assert.equal(view.json.programs.length, 0);
  assert.equal(view.json.institutes.length, 5);

  const failed = await post(m, { action: "email_template_save", result: "FAILED", subject: "Exam Result — [Program] (FAILED)", body: "Dear [Name],\n\nTry again." });
  assert.equal(failed.json.created, true);
  assert.equal(failed.json.row, 3);

  const ncb = email.DEFAULT_PROGRAMS.find(p => p.program === "NCB");
  const saved = await post(m, { action: "email_program_save", program: ncb });
  assert.equal(saved.json.row, 2);
  assert.deepEqual(sheet[EP][1], ["NCB", ncb.examName, ncb.programName, ncb.designation, ncb.institute, ncb.formsLink, ncb.membershipEmail, ncb.applicationSubject, ncb.fbGroupLink],
    "every cell is written in the column of its own header");
  const preview = await post(m, { action: "email_preview", program: "NCB", name: "Ana", grade: "80", examDate: "Dec 1, 2026" });
  assert.equal(preview.json.institute, "NCBI");
  assert.equal(preview.json.passed.body, "Old body", "the text of the tab is used as it is");
  assert.equal(preview.json.failed.body, "Dear Ana,\n\nTry again.");
});

/* ---------- who may use it ---------- */

test("only an admin who is signed in gets in", async () => {
  const m = load();
  assert.equal((await get(m)).status, 401);
  assert.equal((await call(m, "POST", "/api/blogger", { action: "update_details" })).status, 401);
  await m.store.create("users", { id: "u9", email: "staff@gmail.com", name: "Staff", role: "staff", status: "active" });
  await m.store.create("sessions", { id: "s9", userId: "u9", email: "staff@gmail.com" });
  const staff = await call(m, "GET", "/api/blogger", undefined, "cc_sid=s9");
  assert.equal(staff.status, 403);
  assert.match(staff.json.error, /Admin access required/);
});

/* ---------- reading the workbook ---------- */

test("the dashboard reads the ACTI workbook", async () => {
  const m = await signedIn();
  const { status, json } = await get(m, "?refresh=1");
  assert.equal(status, 200, JSON.stringify(json));
  const d = json.data;
  assert.equal(d.sheetId, fx.SHEET_ID);
  assert.equal(d.blogId, fx.BLOG_ID);
  assert.equal(d.blogUrl, "https://www.acti-passers.com");
  assert.equal(d.google.blogger, "user");
  assert.equal(d.google.sheets, "user");
  assert.equal(d.google.serviceAccount, SA_EMAIL);
  assert.equal(d.settings.membershipPassword, "123123");
  assert.deepEqual(d.counts, {
    rows: 6, pending: 4, updated: 1, errors: 1, noPageId: 1, incomplete: 3,
    batches: 6, pages: 8, students: 5, pagesOutsideBatches: 3
  });
  assert.deepEqual(d.programs, { CBLP: 4, CIAS: 1, CFMA: 1, NCB: 2 });
  assert.equal(d.updates.length, 6);
  assert.deepEqual(d.updates[0].missing, ["membership number", "final grade", "password"]);
  assert.equal(d.updates[1].finalGrade, "85.00%");
  assert.equal(d.updates[1].suggestedPassword, "Agu234");
  assert.equal(d.updates[1].url, "https://www.acti-passers.com/p/hanny-joy-r-aguila-cblp.html", "linked to the live page");
  assert.deepEqual(d.updates[1].missing, [], "the password it would get is not counted as missing");
  assert.equal(d.updates[1].photo.kind, "drive");
  assert.equal(d.updates[2].photo.skipped, true, "an Imgur picture is not pushed");
  assert.equal(d.updates[3].missing.length, 4);
  assert.deepEqual(d.dates.map(x => [x.program, x.batch, x.since, x.validUntil, x.matched, x.unknown]), [
    ["CBLP", "BATCH 09", "October 31, 2026", "October 31, 2028", 0, 1],
    ["CBLP", "CBLP BATCH 09", "October 31, 2026", "October 31, 2028", 1, 1],
    ["CFMA", "CFMA BATCH 66", "November 30, 2026", "November 30, 2028", 1, 0],
    ["NCB", "NCB BATCH 151", "November 15, 2026", "November 15, 2028", 0, 1],
    ["NCB", "NCB BATCH", "December 15, 2026", "December 15, 2028", 1, 1],
    ["CBLP", "CBLP BATCH", "December 15, 2026", "December 15, 2028", 2, 1]
  ]);
  assert.equal(d.log.length, 1);
  assert.equal(d.log[0].action, "SYNC");
});

test("the second read within 20 seconds is served from the cache; an action clears it", async () => {
  const m = await signedIn();
  await get(m, "?refresh=1");
  const before = calls.length;
  const cached = await get(m);
  assert.equal(cached.json.cached, true);
  assert.equal(calls.length, before);
  await post(m, { action: "set_password", row: 2, password: "Abo234" });
  const fresh = await get(m);
  assert.equal(fresh.json.cached, undefined);
  assert.equal(fresh.json.data.updates[0].password, "Abo234");
});

test("the page list can be searched", async () => {
  const m = await signedIn();
  const { json } = await get(m, "?view=pages&q=aguila");
  assert.equal(json.total, 8);
  assert.equal(json.found, 1);
  assert.equal(json.pages[0].pageId, "1635083176937059449");
  assert.equal(json.pages[0].url, "https://www.acti-passers.com/p/hanny-joy-r-aguila-cblp.html");
});

/* ---------- update details ---------- */

test("a dry run changes nothing and says what would change", async () => {
  const m = await signedIn();
  const { status, json } = await post(m, { action: "update_details", mode: "pending", dryRun: true });
  assert.equal(status, 200);
  assert.equal(json.dryRun, true);
  assert.equal(json.processed, 4);
  assert.equal(json.remaining, 0);
  assert.equal(json.skipped, 1, "the row without a Page ID is counted, not run");
  assert.deepEqual(json.summary, { updated: 2, unchanged: 1, errors: 1 });
  const byRow = new Map(json.results.map(r => [r.row, r]));
  assert.deepEqual(byRow.get(2).fields, ["picture"]);
  assert.deepEqual(byRow.get(3).fields, ["picture", "membership number", "final grade", "password"]);
  assert.equal(byRow.get(3).password, "Agu234", "the password is generated with the Del123 rule");
  assert.equal(byRow.get(5).status, "NO CHANGE");
  assert.deepEqual(byRow.get(5).notes, ["nothing to write: the row has no picture, number, grade or password"]);
  assert.equal(byRow.get(8).status, "ERROR: Page not found");
  assert.equal(puts.length, 0);
  assert.equal(cell("BLOG UPDATES", "K2"), "NO CHANGE", "the sheet is not touched either");
  assert.equal(pageFields("1635083176937059449").membershipNo, "pending");
});

test("updating the pending rows writes the pages, the status cells and the generated password", async () => {
  const m = await signedIn();
  const { json } = await post(m, { action: "update_details", mode: "pending" });
  assert.deepEqual(json.summary, { updated: 2, unchanged: 1, errors: 1 });
  assert.deepEqual(puts.sort(), ["1635083176937059449", "3876164650486634502"]);
  const abo = pageFields("3876164650486634502");
  assert.equal(abo.photo, "https://lh3.googleusercontent.com/d/1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm=w400");
  assert.equal(abo.membershipNo, "pending", "an empty cell of the sheet leaves the page alone");
  assert.equal(abo.logo, "https://i.imgur.com/kcPdz7E.png");
  const aguila = pageFields("1635083176937059449");
  assert.equal(aguila.photo, "https://lh3.googleusercontent.com/d/1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe=w400");
  assert.equal(aguila.membershipNo, "NCB-001234");
  assert.equal(aguila.finalGrade, "85.00%");
  assert.equal(aguila.password, "Agu234");
  assert.equal(cell("BLOG UPDATES", "K2"), "UPDATED");
  assert.equal(cell("BLOG UPDATES", "K3"), "UPDATED");
  assert.equal(cell("BLOG UPDATES", "K5"), "NO CHANGE");
  assert.equal(cell("BLOG UPDATES", "K8"), "ERROR: Page not found");
  assert.equal(cell("BLOG UPDATES", "H3"), "Agu234", "the generated password is kept in the sheet");
  assert.equal(cell("BLOG UPDATES", "H2"), "", "no password was generated for a row without a number");
  assert.match(String(cell("BLOG UPDATES", "L2")), /^[A-Z][a-z]{2} \d{1,2}, \d{4} \d{1,2}:\d{2} (AM|PM)$/);
  assert.equal(cell("BLOG UPDATES", "L5"), "", "a row that did not change gets no timestamp");
  assert.deepEqual(lastLog().slice(1, 3), ["actinst.admin@gmail.com", "UPDATE DETAILS"]);
  assert.match(lastLog()[3], /pending: 2 updated, 1 unchanged, 1 errors/);
  assert.deepEqual((await audit(m)).map(a => a.action), ["blogger_update_details"]);
});

test("a chosen row runs even when it is marked UPDATED, and a picture that is not in Drive is left out", async () => {
  const m = await signedIn();
  const { json } = await post(m, { action: "update_details", mode: "all", only: [4] });
  assert.equal(json.processed, 1);
  const result = json.results[0];
  assert.equal(result.status, "UPDATED");
  assert.deepEqual(result.fields, ["membership number", "final grade", "password"]);
  assert.deepEqual(result.notes, ["the picture is not a Google Drive link, so it was left out"]);
  const ali = pageFields("8147294305584073810");
  assert.equal(ali.photo, "https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w400", "the page keeps its own picture");
  assert.equal(ali.membershipNo, "NCB-009876");
  assert.equal(ali.finalGrade, "90%");
  assert.equal(ali.password, "Ali876");
});

test("a long list is processed in batches with a cursor", async () => {
  const m = await signedIn();
  const first = await post(m, { action: "update_details", mode: "pending", limit: 2 });
  assert.deepEqual(first.json.results.map(r => r.row), [2, 3]);
  assert.equal(first.json.remaining, 2);
  assert.equal(first.json.nextCursor, 3);
  const second = await post(m, { action: "update_details", mode: "pending", cursor: first.json.nextCursor, limit: 2 });
  assert.deepEqual(second.json.results.map(r => r.row), [5, 8]);
  assert.equal(second.json.done, true);
});

test("inspecting a row shows the page as it is and what would change", async () => {
  const m = await signedIn();
  const { json } = await post(m, { action: "inspect_row", row: 3 });
  assert.equal(json.title, "HANNY JOY R. AGUILA, CBLP");
  assert.equal(json.now.membershipNo, "pending");
  assert.equal(json.now.password, "123123");
  assert.deepEqual(json.wanted, {
    photo: "https://lh3.googleusercontent.com/d/1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe=w400",
    membershipNo: "NCB-001234", finalGrade: "85.00%", password: "Agu234"
  });
  assert.deepEqual(json.changes, ["picture", "membership number", "final grade", "password"]);
  assert.equal(json.same, false);
  assert.equal(puts.length, 0);
  const missing = await post(m, { action: "inspect_row", row: 6 });
  assert.equal(missing.status, 409);
  assert.equal(missing.json.code, "no_page");
  const gone = await post(m, { action: "inspect_row", row: 8 });
  assert.equal(gone.status, 404);
});

/* ---------- passwords ---------- */

test("passwords are generated with the Del123 rule and kept in the sheet", async () => {
  const m = await signedIn();
  const dry = await post(m, { action: "generate_passwords", dryRun: true });
  assert.deepEqual(dry.json.picks.map(p => [p.row, p.password]), [[3, "Agu234"]]);
  assert.equal(cell("BLOG UPDATES", "H3"), "", "a dry run writes nothing");
  const run = await post(m, { action: "generate_passwords" });
  assert.equal(run.json.count, 1);
  assert.equal(cell("BLOG UPDATES", "H3"), "Agu234");
  assert.equal(cell("BLOG UPDATES", "H4"), "Ali876", "a password that is already set is kept");
  const again = await post(m, { action: "generate_passwords" });
  assert.equal(again.json.count, 0);
  const all = await post(m, { action: "generate_passwords", overwrite: true });
  assert.deepEqual(all.json.picks.map(p => [p.row, p.password]), [[3, "Agu234"], [4, "Ali876"]]);
});

test("a password typed by hand is cleaned before it is stored", async () => {
  const m = await signedIn();
  const { json } = await post(m, { action: "set_password", row: 2, password: "Abo<script>234" });
  assert.equal(json.password, "Aboscript234", "the brackets are gone: nothing can end the page script");
  assert.equal(cell("BLOG UPDATES", "H2"), "Aboscript234");
  const quote = await post(m, { action: "set_password", row: 2, password: "Abo';alert(1);//" });
  assert.equal(quote.json.password, "Aboalert1");
  assert.equal((await post(m, { action: "set_password", row: 99, password: "x" })).status, 409);
});

/* ---------- dates ---------- */

test("previewing a batch lists the pages it covers", async () => {
  const m = await signedIn();
  const { json } = await post(m, { action: "preview_dates", row: 7 });
  assert.equal(json.batch, "CBLP BATCH");
  assert.equal(json.since, "December 15, 2026");
  assert.equal(json.validUntil, "December 15, 2028");
  assert.deepEqual(json.matched.map(p => [p.fullName, p.match]), [
    ["KHATRISSE JOY U. ABO", "exact"], ["HANNY JOY R. AGUILA", "exact"]
  ]);
  assert.deepEqual(json.unknown.map(p => p.fullName), ["ANGIE MAE P. ROMANDA"]);
  assert.deepEqual(json.other.map(p => p.fullName), ["BAI JASMERAH V. ALI"]);
  const none = await post(m, { action: "preview_dates", row: 2 });
  assert.deepEqual(none.json.matched, []);
});

test("updating the dates of a batch changes its pages and records the run", async () => {
  const m = await signedIn();
  const dry = await post(m, { action: "update_dates", row: 7, dryRun: true });
  assert.deepEqual(dry.json.results.map(r => r.status), ["UPDATED", "UPDATED"]);
  assert.equal(pageFields("3876164650486634502").since, "October 1, 2026", "a dry run leaves the page alone");
  assert.equal(cell("BLOG DATES", "H7"), "0");

  const { json } = await post(m, { action: "update_dates", row: 7 });
  assert.equal(json.updated, 2);
  assert.deepEqual(puts.sort(), ["1635083176937059449", "3876164650486634502"]);
  for (const id of ["3876164650486634502", "1635083176937059449"]) {
    const fields = pageFields(id);
    assert.equal(fields.since, "December 15, 2026");
    assert.equal(fields.validUntil, "December 15, 2028");
    assert.equal(fields.dateOfMembership, "December 15, 2026");
    assert.equal(fields.membershipNo, "pending", "only the dates change");
  }
  assert.equal(pageFields("8147294305584073810").since, "October 1, 2026", "a page of another batch is not touched");
  assert.equal(cell("BLOG DATES", "H7"), 2);
  assert.equal(cell("BLOG DATES", "F7"), "actinst.admin@gmail.com");
  assert.match(String(cell("BLOG DATES", "G7")), /^\w{3} \d{1,2}, \d{4} \d{1,2}:\d{2} (AM|PM)$/);
  assert.equal(lastLog()[2], "UPDATE DATES");

  const again = await post(m, { action: "update_dates", row: 7 });
  assert.equal(again.json.updated, 0);
  assert.deepEqual(again.json.results.map(r => r.status), ["DATES UNCHANGED", "DATES UNCHANGED"]);
  assert.equal(cell("BLOG DATES", "H7"), 0);
});

test("a batch without its own row takes the numbered one; a page can be left out", async () => {
  const m = await signedIn();
  const { json } = await post(m, { action: "update_dates", row: 4, pageIds: ["1111111111111111111"] });
  assert.equal(json.updated, 1);
  assert.equal(pageFields("1111111111111111111").since, "November 30, 2026");
  assert.equal(pageFields("1111111111111111111").validUntil, "November 30, 2028");
  const missingDate = await post(m, { action: "save_dates", row: 4, since: "", validUntil: "" });
  assert.equal(missingDate.status, 400);
  assert.equal(missingDate.json.code, "invalid_date");
  const earlier = await post(m, { action: "save_dates", row: 4, since: "2026-11-30", validUntil: "2026-11-29" });
  assert.equal(earlier.status, 400, "an end date before the start date is refused before it reaches the sheet");
  assert.equal(earlier.json.code, "invalid_until");
  const notADate = await post(m, { action: "save_dates", row: 4, since: "2026-11-30", validUntil: "soon" });
  assert.equal(notADate.status, 400);
  assert.equal(notADate.json.code, "invalid_until");
  assert.equal(cell("BLOG DATES", "D4"), 47087, "the sheet still holds the old date");
});

test("the preview shows the dates the pages have now", async () => {
  const m = await signedIn();
  const { json } = await post(m, { action: "preview_dates", row: 7 });
  assert.equal(json.nowShown, 2);
  assert.deepEqual(json.now.map(p => [p.fullName, p.since, p.validUntil, p.dateOfMembership, p.error]), [
    ["KHATRISSE JOY U. ABO", "October 1, 2026", "October 1, 2028", "October 1, 2026", ""],
    ["HANNY JOY R. AGUILA", "October 1, 2026", "October 1, 2028", "October 1, 2026", ""]
  ]);
  assert.equal(json.computedUntil, false);
});

test("an empty VALID UNTIL becomes SINCE + 2 years and is written back to the sheet", async () => {
  const m = await signedIn();
  sheet["BLOG DATES"][6][3] = "";
  const preview = await post(m, { action: "preview_dates", row: 7 });
  assert.equal(preview.json.validUntil, "December 15, 2028");
  assert.equal(preview.json.computedUntil, true);
  assert.equal(cell("BLOG DATES", "D7"), "", "a preview writes nothing");

  const { json } = await post(m, { action: "update_dates", row: 7 });
  assert.equal(json.updated, 2);
  assert.equal(json.computedUntil, true);
  assert.equal(pageFields("3876164650486634502").validUntil, "December 15, 2028");
  assert.equal(cell("BLOG DATES", "D7"), 47102, "the sheet now says what the pages say");
});

test("a date that cannot be read is refused, never replaced by SINCE + 2 years", async () => {
  const m = await signedIn();
  sheet["BLOG DATES"][6][3] = "soon";
  const badUntil = await post(m, { action: "update_dates", row: 7 });
  assert.equal(badUntil.status, 409);
  assert.equal(badUntil.json.code, "invalid_until");
  assert.equal(pageFields("3876164650486634502").validUntil, "October 1, 2028");

  sheet["BLOG DATES"][6][3] = 47102;
  sheet["BLOG DATES"][6][2] = "later";
  const badSince = await post(m, { action: "update_dates", row: 7 });
  assert.equal(badSince.status, 409);
  assert.equal(badSince.json.code, "invalid_date");

  sheet["BLOG DATES"][6][2] = "";
  const noSince = await post(m, { action: "update_dates", row: 7 });
  assert.equal(noSince.status, 409);
  assert.equal(noSince.json.code, "missing_date");
  assert.equal(pageFields("3876164650486634502").since, "October 1, 2026");
});

test("editing a batch writes real dates to the sheet", async () => {
  const m = await signedIn();
  const { json } = await post(m, { action: "save_dates", row: 2, program: "cblp", batch: "cblp batch 09", since: "2026-11-05", validUntil: "2028-11-05", note: "moved" });
  assert.equal(json.since, "2026-11-05");
  assert.equal(cell("BLOG DATES", "A2"), "CBLP");
  assert.equal(cell("BLOG DATES", "B2"), "CBLP BATCH 09");
  assert.equal(cell("BLOG DATES", "C2"), 46331, "stored as a date, not as text");
  assert.equal(cell("BLOG DATES", "D2"), 47062);
  assert.equal(cell("BLOG DATES", "E2"), "moved");
  assert.equal(lastLog()[2], "EDIT BATCH");
});

test("pages whose title carries the batch are only used when asked for", async () => {
  const m = await signedIn();
  sheet["FOR BLOGGER"][8] = ["MARK ANGELO CBLP BATCH 09 M. CASTILLO", "MARK ANGELO M. CASTILLO", "Published", "3333333333333333333", "", "mark@example.com", "CBLP", ""];
  blogPages.set("3333333333333333333", fx.page("3333333333333333333", "MARK ANGELO CBLP BATCH 09 M. CASTILLO"));
  const plain = await post(m, { action: "preview_dates", row: 3 });
  assert.deepEqual(plain.json.matched.map(p => p.title), ["BAI JASMERAH V. ALI, CBLP"], "only the student of PROGRAM");
  const byTitle = await post(m, { action: "preview_dates", row: 3, byTitle: true });
  assert.deepEqual(byTitle.json.matched.map(p => [p.title, p.match]), [
    ["BAI JASMERAH V. ALI, CBLP", "exact"], ["MARK ANGELO CBLP BATCH 09 M. CASTILLO", "title"]
  ]);
  const other = await post(m, { action: "preview_dates", row: 2, byTitle: true });
  assert.deepEqual(other.json.matched, [], "the shorter name does not take the page");
});

test("many pictures are made public in one run, and one that fails does not stop the rest", async () => {
  const m = await signedIn();
  const empty = await post(m, { action: "make_photos_public", fileIds: [] });
  assert.equal(empty.status, 400);
  assert.equal(empty.json.code, "nothing_to_do");
  const bad = await post(m, { action: "make_photos_public", fileIds: ["1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe", "../etc/passwd"] });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, "invalid_file");
  const many = await post(m, { action: "make_photos_public", fileIds: Array.from({ length: 101 }, (_, i) => "1File" + String(i).padStart(20, "0")) });
  assert.equal(many.status, 400);
  assert.equal(many.json.code, "too_many");

  const { json } = await post(m, { action: "make_photos_public", fileIds: [
    "1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe", "1OtherFile000000000000000", "1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe", "1MissingFile0000000000000"
  ] });
  assert.equal(json.public, true);
  assert.deepEqual(json.fileIds, ["1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe", "1OtherFile000000000000000"], "a file named twice is shared once");
  assert.deepEqual(json.failed.map(f => [f.fileId, f.code, f.status]), [["1MissingFile0000000000000", "drive_not_found", 404]]);
  const scan = await post(m, { action: "scan_photos", folderId: FOLDER, all: true });
  assert.equal(scan.json.matches.find(x => x.row === 3).public, true);

  const none = await post(m, { action: "make_photos_public", fileIds: ["1MissingFile0000000000000"] });
  assert.equal(none.status, 404);
  assert.equal(none.json.code, "drive_not_found");
  const single = await post(m, { action: "make_photo_public", fileId: "1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm" });
  assert.equal(single.json.fileId, "1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm");
});

/* ---------- pages ---------- */

test("refreshing the page list only touches the rows that are in the sheet", async () => {
  const m = await signedIn();
  const dry = await post(m, { action: "sync_pages", dryRun: true });
  assert.equal(dry.json.done, true);
  assert.equal(dry.json.changed, 2);
  assert.equal(dry.json.notInSheet, 1, "NEW STUDENT is on the blog but not in the sheet");
  assert.equal(dry.json.missing, 2, "OLD STUDENT and FRANCIA P. ABIERA are gone from the blog");
  assert.equal(cell("FOR BLOGGER", "A5"), "ANGIE MAE P. ROMANDA, CBLP");

  const { json } = await post(m, { action: "sync_pages" });
  assert.equal(json.changed, 2);
  assert.equal(cell("FOR BLOGGER", "A5"), "ANGIE MAE P. ROMANDA, CBLP (renamed)");
  assert.equal(cell("FOR BLOGGER", "C8"), "Draft");
  assert.equal(cell("FOR BLOGGER", "B5"), "ANGIE MAE P. ROMANDA", "the other columns are kept");
  assert.equal(cell("FOR BLOGGER", "F5"), "angiemaeromanda@gmail.com");
  assert.equal(sheet["FOR BLOGGER"].length, 9, "no row was added for NEW STUDENT");
  assert.deepEqual(json.missingSample.map(p => p.title).sort(), ["FRANCIA P. ABIERA, CIAS", "OLD STUDENT, NCB"]);
});

test("a long blog is walked in steps", async () => {
  const m = await signedIn();
  for (let i = 0; i < 600; i++) {
    const id = "5" + String(i).padStart(18, "0"); // page ids are text: a number this large loses its last digits
    blogPages.set(id, fx.page(id, `EXTRA ${i}, NCB`));
  }
  assert.equal(blogPages.size, 607);
  const first = await post(m, { action: "sync_pages", max: 500 });
  assert.equal(first.json.done, false);
  assert.equal(first.json.walked, 500);
  assert.equal(first.json.next.start, 500);
  assert.equal(first.json.next.pageToken, "500");
  const second = await post(m, { action: "sync_pages", max: 500, start: first.json.next.start, pageToken: first.json.next.pageToken });
  assert.equal(second.json.walked, 607, "the 107 pages that were left");
  assert.equal(second.json.done, true);
  assert.equal(second.json.next, null);
  assert.equal(first.json.notInSheet + second.json.notInSheet, 601, "the 600 extra pages and NEW STUDENT");
});

/* ---------- pictures in Drive ---------- */

test("scanning a Drive folder pairs the pictures with the rows that have none", async () => {
  const m = await signedIn();
  sheet["BLOG UPDATES"][2][4] = ""; // HANNY JOY R. AGUILA has no picture yet
  const { json } = await post(m, { action: "scan_photos", folderId: FOLDER });
  assert.equal(json.files, 3);
  assert.equal(json.rows, 3, "only the rows without a picture");
  assert.deepEqual(json.matches.map(x => [x.row, x.fileName, x.how, x.public]), [
    [3, "AGUILA HANNY JOY.png", "contains", false]
  ]);
  assert.deepEqual(json.rowsWithoutFile.map(r => r.row), [5, 6]);
  assert.deepEqual(json.unmatchedFiles.map(f => f.fileName), ["ABO, KHATRISSE JOY U.JPG", "somebody-else.jpg"],
    "the picture of a row that already has one is nobody's here");
  const everything = await post(m, { action: "scan_photos", folderId: FOLDER, all: true });
  assert.deepEqual(everything.json.matches.map(x => [x.row, x.fileId]), [
    [2, "1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm"], [3, "1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe"]
  ]);
  assert.deepEqual(everything.json.ambiguous, []);
  assert.deepEqual(everything.json.rowsWithoutFile.map(r => r.row), [4, 5, 6, 8]);
  const byDefault = await post(m, { action: "scan_photos" });
  assert.equal(byDefault.status, 200, "the folder of the posters is the default");
  assert.equal(byDefault.json.folderId, lib.DEFAULT_PHOTO_FOLDER_ID);
  assert.equal(byDefault.json.files, 0);
});

test("the scan reads the folders inside the picture folder and leaves out the pictures that say not to post", async () => {
  const m = await signedIn();
  const SUB = "1BatchFolder00000000000000";
  driveFolders = [{ id: SUB, name: "BATCH 09", folder: FOLDER }];
  driveFiles.push(
    { id: "1AbieraFile00000000000000", name: "ABIERA, FRANCIA P..jpg", folder: SUB, permissions: [{ type: "anyone", role: "reader" }] },
    { id: "1RomanFile0000000000000000", name: "ROMANDA, ANGIE MAE - DONT POST.jpg", folder: SUB, permissions: [] },
    { id: "1ShortFile0000000000000000", name: "BAI.jpg", folder: SUB, permissions: [] }
  );
  const { json } = await post(m, { action: "scan_photos", folderId: FOLDER, all: true });
  assert.equal(json.folders, 1);
  assert.equal(json.files, 6);
  assert.deepEqual(json.matches.map(x => [x.row, x.fileName, x.folder, x.public]), [
    [2, "ABO, KHATRISSE JOY U.JPG", "", true],
    [3, "AGUILA HANNY JOY.png", "", false],
    [8, "ABIERA, FRANCIA P..jpg", "BATCH 09", true]
  ]);
  assert.deepEqual(json.skipped.map(f => f.fileName), ["ROMANDA, ANGIE MAE - DONT POST.jpg"]);
  assert.ok(json.unmatchedFiles.some(f => f.fileName === "BAI.jpg"), "a first name alone is nobody's picture");
  assert.deepEqual(json.rowsWithoutFile.map(r => r.row), [4, 5, 6]);
});

test("the chosen pictures are written as Drive links, and a picture can be made public", async () => {
  const m = await signedIn();
  const applied = await post(m, { action: "apply_photos", picks: [{ row: 5, fileId: "1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe" }] });
  assert.equal(applied.json.applied.length, 1);
  assert.equal(cell("BLOG UPDATES", "E5"), "https://lh3.googleusercontent.com/d/1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe=w400");
  assert.equal(lastLog()[2], "SET PICTURES");
  const bad = await post(m, { action: "apply_photos", picks: [{ row: 5, fileId: "../etc/passwd" }] });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, "invalid_file");

  const shared = await post(m, { action: "make_photo_public", fileId: "1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe" });
  assert.equal(shared.json.public, true);
  const scan = await post(m, { action: "scan_photos", folderId: FOLDER, all: true });
  assert.equal(scan.json.matches.find(x => x.row === 3).public, true);
  assert.equal(scan.json.matches.find(x => x.row === 2).public, true);
});

/* ---------- what the staff are told when Google refuses ---------- */

test("Blogger is not connected: with the fallback allowed the workbook still opens, the pages do not", async () => {
  const m = await signedIn({ GOOGLE_OAUTH_CLIENT_ID: "", GOOGLE_OAUTH_CLIENT_SECRET: "", GOOGLE_OAUTH_REFRESH_TOKEN: "", BLOGGER_ALLOW_SERVICE_ACCOUNT: "1" });
  const overview = await get(m, "?refresh=1");
  assert.equal(overview.status, 200);
  assert.equal(overview.json.data.google.blogger, "none");
  assert.equal(overview.json.data.google.sheets, "service-account");
  assert.ok(calls.some(c => c.auth === "Bearer sa-token"), "the sheet is read by the service account");
  const run = await post(m, { action: "update_details", mode: "pending" });
  assert.equal(run.status, 503);
  assert.equal(run.json.code, "blogger_not_connected");
  assert.match(run.json.error, /\/api\/google\/connect\?key=<CRON_SECRET>/);
});

test("a token without the Sheets scope falls back to the service account when that is allowed", async () => {
  modes.sheets = "user-forbidden";
  const m = await signedIn({ BLOGGER_ALLOW_SERVICE_ACCOUNT: "1" });
  const { status, json } = await get(m, "?refresh=1");
  assert.equal(status, 200);
  assert.equal(json.data.google.sheets, "service-account");
  assert.ok(calls.some(c => c.auth === "Bearer user-token" && c.url.startsWith("/v4/spreadsheets/")));
  assert.ok(calls.some(c => c.auth === "Bearer sa-token" && c.url.startsWith("/v4/spreadsheets/")));
});

test("by default everything runs as the connected account: no service account, no silent fallback", async () => {
  const m = await signedIn();
  const { json } = await get(m, "?refresh=1");
  assert.equal(json.data.google.sheets, "user");
  assert.equal(json.data.google.drive, "user");
  assert.equal(json.data.google.serviceAccountAllowed, false);
  assert.ok(calls.some(c => c.auth === "Bearer user-token" && c.url.startsWith("/v4/spreadsheets/")));
  assert.ok(!calls.some(c => c.auth === "Bearer sa-token"), "the service account is not called");

  modes.sheets = "user-forbidden";
  const refused = await signedIn();
  const { status, json: err } = await get(refused, "?refresh=1");
  assert.equal(status, 403);
  assert.equal(err.code, "sheet_not_shared");
  assert.match(err.error, /management@actinst\.com/);
  assert.ok(!calls.some(c => c.auth === "Bearer sa-token"), "a refusal is not hidden by the service account");
});

test("without a connected account and without the fallback the module says how to connect", async () => {
  const m = await signedIn({ GOOGLE_OAUTH_CLIENT_ID: "", GOOGLE_OAUTH_CLIENT_SECRET: "", GOOGLE_OAUTH_REFRESH_TOKEN: "" });
  const { status, json } = await get(m, "?refresh=1");
  assert.equal(status, 503);
  assert.equal(json.code, "not_configured");
  assert.match(json.error, /\/api\/google\/connect\?key=<CRON_SECRET>/);
  assert.match(json.error, /management@actinst\.com/);
  assert.ok(!calls.some(c => c.auth === "Bearer sa-token"));
});

test("the workbook is not shared: the message says with whom to share it", async () => {
  modes.sheets = "forbidden";
  const m = await signedIn();
  const { status, json } = await get(m, "?refresh=1");
  assert.equal(status, 403);
  assert.equal(json.code, "sheet_not_shared");
  assert.match(json.error, /actinst\.admin@gmail\.com|connected Google account/);
});

test("a renamed tab is reported as such", async () => {
  const m = await signedIn();
  sheet["BLOG DATES"] = sheet["BLOG DATES"].map(r => r.slice());
  delete sheet["BLOG DATES"];
  const { status, json } = await get(m, "?refresh=1");
  assert.equal(status, 409);
  assert.equal(json.code, "missing_tab");
  sheet["BLOG DATES"] = clone(fx.DATES);
  const renamed = await signedIn();
  sheet["BLOG UPDATES"] = sheet["BLOG UPDATES"].map(r => r.slice());
  sheet["BLOG UPDATES"][0][10] = "RESULT";
  const broken = await get(renamed, "?refresh=1");
  assert.equal(broken.status, 409);
  assert.equal(broken.json.code, "missing_column");
});

test("Blogger refuses the account: nothing is half-written", async () => {
  modes.blogger = "forbidden";
  const m = await signedIn();
  const { status, json } = await post(m, { action: "update_details", mode: "pending" });
  assert.equal(status, 403);
  assert.equal(json.code, "blogger_forbidden");
  assert.match(json.error, /Admin role on the blog/);
  assert.match(json.error, /an Author may only edit its own posts/);
  assert.match(json.error, /Blogger scope/);
  assert.equal(cell("BLOG UPDATES", "K2"), "NO CHANGE");
});

test("an expired Google token asks for the connect link", async () => {
  modes.token = "invalid_grant";
  const m = await signedIn();
  const { status, json } = await post(m, { action: "update_details", mode: "pending" });
  assert.equal(status, 401);
  assert.equal(json.code, "google_reauth_required");
});

test("a Drive folder that is not shared says so", async () => {
  modes.drive = "forbidden";
  const m = await signedIn();
  const { status, json } = await post(m, { action: "scan_photos", folderId: FOLDER });
  assert.equal(status, 403);
  assert.equal(json.code, "drive_forbidden");
});

test("unknown actions and bad rows are refused", async () => {
  const m = await signedIn();
  assert.equal((await post(m, { action: "drop_everything" })).status, 400);
  assert.equal((await post(m, { action: "update_dates", row: 99 })).status, 409);
  assert.equal((await call(m, "DELETE", "/api/blogger")).status, 405);
});
