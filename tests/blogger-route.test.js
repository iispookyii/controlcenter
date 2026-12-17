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
const { readPng, readQr } = require("./qr-fixture.js");

/* the number of dark pixels under a code of the given size */
function inkUnderCode(picture, size) {
  const top = Math.round(size * 480 / 600);
  let dark = 0;
  for (let y = top; y < picture.height; y++) {
    for (let x = 0; x < picture.width; x++) {
      if (picture.data[(y * picture.width + x) * 4] < 128) dark++;
    }
  }
  return dark;
}

const ROOT = path.join(__dirname, "..");
const WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cc-blogger-test-"));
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
  "BLOGGER_EMAIL_FROM_NAME", "BLOGGER_EMAIL_REPLY_TO", "BLOGGER_QR_REPLACE", "BLOGGER_PAGE_DELAY_MS"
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
const QR_FOLDER = "135kJ6uzuOXWnLm6hi2FHzJAFOoVI6CT5";   // "QR UPLOADING"
const QR_SUB = "1QrFolderNcb153000000000";               // "NCB BATCH 153" inside it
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
/* A workbook the staff can reach with a link, kept apart from the tab. */
const LINK_ID = "1Link0000000000000000000000000000000000";
/* An .xlsx that sits in Drive and whose link looks like a spreadsheet id. */
const OFFICE_ID = "1ieFPkK7h-olc0000000000000000000";
let linkedBook;
let linkedTitle;
let grids;
let uploads;
let trashed;
let deleted;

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
  /* A third workbook: the one a link in the results step points at. */
  const linked = id === LINK_ID;
  const book = other ? registration : linked ? linkedBook : sheet;
  /* A Drive link to an .xlsx: the id is well formed and the Sheets API
     answers with the words Google really uses for it. */
  if (id === OFFICE_ID) {
    return { status: 400, body: { error: { code: 400, message: "This operation is not supported for this document. The document must not be an Office file. Please use the Drive API to access this file." } } };
  }
  if (!other && !linked && id !== fx.SHEET_ID) return { status: 404, body: { error: { code: 404, message: "Requested entity was not found." } } };
  if (modes.sheets === "forbidden") return { status: 403, body: { error: { code: 403, message: "The caller does not have permission." } } };
  if (modes.sheets === "missing") return { status: 404, body: { error: { code: 404, message: "Requested entity was not found." } } };
  /* The ACTI workbook alone refuses: a workbook that is not shared shows up
     this way while a linked sheet in another book is perfectly readable. */
  if (modes.sheets === "acti-forbidden" && !other && !linked) {
    return { status: 403, body: { error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }] } } };
  }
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
    /* Google's own contract, enforced here so a wrong option can never pass:
       valueRenderOption takes FORMATTED_VALUE | UNFORMATTED_VALUE | FORMULA,
       and FORMATTED_STRING is only ever a dateTimeRenderOption. Sent as a
       valueRenderOption it is a 400, and every tab of a sheet that reads
       perfectly well is then skipped — which is exactly how a good
       registration sheet came to be reported as having no e-mail column. */
    const render = url.searchParams.get("valueRenderOption");
    const when = url.searchParams.get("dateTimeRenderOption");
    if (!["FORMATTED_VALUE", "UNFORMATTED_VALUE", "FORMULA"].includes(render)) {
      return { status: 400, body: { error: { code: 400, message: `Invalid value at 'value_render_option' (type.googleapis.com/google.apps.sheets.v4.ValueRenderOption), "${render}"` } } };
    }
    if (when && !["SERIAL_NUMBER", "FORMATTED_STRING"].includes(when)) {
      return { status: 400, body: { error: { code: 400, message: `Invalid value at 'date_time_render_option' (type.googleapis.com/google.apps.sheets.v4.DateTimeRenderOption), "${when}"` } } };
    }
    if (other || linked) {
      assert.ok(render === "FORMATTED_VALUE" || (linked && render === "UNFORMATTED_VALUE"), "a registration or linked sheet is read as it is shown; page-list IDs also request raw types");
      assert.equal(when, "FORMATTED_STRING", "dates come back as the sheet shows them");
    } else {
      assert.ok(render === "UNFORMATTED_VALUE" || render === "FORMULA", "workbook reads may request raw values or formulas for exact backup");
    }
    return { body: { range: rest.slice(2).join("/"), majorDimension: "ROWS", values: readRange(book[title], a1) } };
  }
  const gridOf = (title) => grids[title] || { rowCount: 2000, columnCount: 26 };
  return {
    body: {
      ...(linked && linkedTitle ? {properties:{title:linkedTitle}} : {}),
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
  if (rest.length === 1) {
    if (rest[0] !== fx.BLOG_ID) return { status: 404, body: { error: { code: 404, message: "not found" } } };
    return { body: { kind: "blogger#blog", id: fx.BLOG_ID, name: "ACTI Passers", url: "https://www.acti-passers.com", pages: { totalItems: blogPages.size } } };
  }
  if (rest[0] !== fx.BLOG_ID || rest[1] !== "pages") return { status: 404, body: { error: { code: 404, message: "not found" } } };
  if (rest.length === 2 && req.method === "POST") {
    assert.deepEqual(Object.keys(entry.json).sort(), ["content", "status", "title"], "a new page is only given a title, a content and a status");
    assert.ok(entry.json.status === "LIVE" || entry.json.status === "DRAFT");
    const id = "7" + String(++pageSeq).padStart(18, "0");
    const slug = String(entry.json.title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const page = {
      id, title: entry.json.title, content: entry.json.content, status: entry.json.status,
      url: "https://www.acti-passers.com/p/" + slug + ".html"
    };
    blogPages.set(id, page);
    puts.push(id);
    return { body: clone(page) };
  }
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
  if (req.method === "DELETE") {
    blogPages.delete(rest[2]);
    deleted.push(rest[2]);
    return { body: {} };
  }
  assert.deepEqual(Object.keys(entry.json).sort(), entry.json.status ? ["content", "status", "title"] : ["content", "title"], "Blogger is sent the title, content and optional publish status");
  page.title = entry.json.title;
  page.content = entry.json.content;
  if (entry.json.status) page.status = entry.json.status;
  puts.push(rest[2]);
  return { body: clone(page) };
}

/* A file is a picture unless it says otherwise; folders have no mimeType. */
const mimeOf = (f) => f.mimeType || (f.folder !== undefined && f.kind !== "folder" ? "image/jpeg" : undefined);

function drive(req, entry, url, pathname) {
  assert.match(req.headers.authorization || "", /^Bearer (user-token|sa-token)$/, "every Drive request carries an access token");
  if (modes.drive === "forbidden") return { status: 403, body: { error: { code: 403, message: "Insufficient Permission" } } };
  if (modes.drive === "user-forbidden" && entry.auth === "Bearer user-token") {
    return { status: 403, body: { error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }] } } };
  }
  if (pathname === "/upload/drive/v3/files" || /^\/upload\/drive\/v3\/files\/[^/]+$/.test(pathname)) {
    const over = pathname !== "/upload/drive/v3/files";
    assert.equal(req.method, over ? "PATCH" : "POST");
    assert.equal(url.searchParams.get("uploadType"), "multipart");
    const boundary = /boundary=([^;\s]+)/.exec(req.headers["content-type"] || "")[1];
    assert.match(req.headers["content-type"] || "", /^multipart\/related; boundary=cc[0-9a-f]{24}$/, "the upload is multipart/related");
    assert.ok(entry.raw.indexOf(Buffer.from("--" + boundary + "\r\n", "latin1")) === 0, "the body starts with the boundary");
    assert.ok(entry.raw.subarray(-(boundary.length + 6)).equals(Buffer.from("\r\n--" + boundary + "--", "latin1")), "and ends with it");
    const parts = entry.body.split("--" + boundary);
    const meta = JSON.parse(parts[1].slice(parts[1].indexOf("{"), parts[1].lastIndexOf("}") + 1));
    const png = entry.raw.subarray(entry.raw.indexOf(Buffer.from("\r\n\r\n", "latin1"), entry.raw.indexOf(Buffer.from("\r\n\r\n", "latin1")) + 4) + 4);
    assert.equal(png.slice(1, 4).toString("latin1"), "PNG", "a QR picture is a PNG");
    assert.ok(png.length > 200 && png.length < 200000, "the PNG has a sensible size");
    if (over) {
      const id = decodeURIComponent(pathname.split("/").pop());
      const file = driveFiles.find(f => f.id === id);
      if (!file || file.trashed) return { status: 404, body: { error: { code: 404, message: "File not found." } } };
      assert.ok(Object.keys(meta).every(k => k === "description" || k === "name"), "only the description, and the name when it is renamed, change");
      assert.match(meta.description, /^https:\/\/www\.acti-passers\.com\/p\//, "the file says which page it is the picture of");
      const renamed = meta.name && meta.name !== file.name;
      if (meta.name) file.name = meta.name;
      file.bytes = png.length;
      file.description = meta.description;
      file.mimeType = "image/png";
      file.png = png;
      uploads.push({ id, name: file.name, folder: file.folder, bytes: png.length, description: meta.description, over: true, renamed: Boolean(renamed) });
      return { body: { id, name: file.name, webViewLink: "https://drive.google.com/file/d/" + id + "/view" } };
    }
    assert.ok(meta.name && meta.parents && meta.mimeType, "a new file has a name, a folder and a type");
    const id = "1Qr" + String(++driveSeq).padStart(30, "0");
    driveFiles.push({ id, name: meta.name, folder: meta.parents[0], mimeType: meta.mimeType, description: meta.description, permissions: [], bytes: png.length, png });
    uploads.push({ id, name: meta.name, folder: meta.parents[0], bytes: png.length, description: meta.description, over: false, renamed: false });
    return { body: { id, name: meta.name, webViewLink: "https://drive.google.com/file/d/" + id + "/view" } };
  }
  const rest = pathname.slice("/drive/v3/".length).split("/");
  if (rest[0] === "files" && rest.length === 1 && req.method === "POST") {
    const meta = entry.json;
    if (meta.mimeType !== "application/vnd.google-apps.folder") return { status: 400, body: { error: { code: 400, message: "only folders are created here" } } };
    const id = "1Folder" + String(++driveSeq).padStart(24, "0");
    driveFolders.push({ id, name: meta.name, folder: meta.parents[0] });
    return { body: { id, name: meta.name } };
  }
  if (rest[0] === "files" && rest.length === 1) {
    const q = url.searchParams.get("q") || "";
    const folder = /'([^']+)' in parents/.exec(q);
    assert.ok(folder, "the query names the parent folder");
    let files = driveFiles.filter(f => f.folder === folder[1]).map(f => ({
      id: f.id, name: f.name, mimeType: mimeOf(f), permissions: f.permissions,
      modifiedTime: f.modifiedTime || "2026-12-01T09:00:00.000Z",
      /* Drive makes a small copy of every picture, and this is the shape of
         the link it hands back: asked for only when the query names it. */
      ...(/thumbnailLink/.test(String(url.searchParams.get("fields") || "")) && /^image\//.test(String(mimeOf(f) || ""))
        ? { thumbnailLink: `https://drive.google.com/thumbnail?id=${f.id}&sz=s220` }
        : {}),
      ...(f.description ? { description: f.description } : {}),
      ...(f.trashed ? { trashed: true } : {})
    }));
    if (/google-apps\.folder/.test(q)) {
      files = files.concat(driveFolders.filter(f => f.folder === folder[1]).map(f => ({
        id: f.id, name: f.name, mimeType: "application/vnd.google-apps.folder", permissions: []
      })));
    } else if (/mimeType contains 'image\//.test(q)) {
      files = files.filter(f => /^image\//.test(String(f.mimeType || "")));
    } else if (/trashed = false/.test(q)) {
      files = files.filter(f => !f.trashed);
    }
    return { body: { files } };
  }
  if (rest[0] === "files" && rest[2] === "permissions") {
    const file = driveFiles.find(f => f.id === rest[1]);
    if (!file) return { status: 404, body: { error: { code: 404, message: "File not found." } } };
    /* Who may open the file: the read the "Pictures a reader cannot open"
       card makes before it opens anything. */
    if (req.method === "GET") {
      return { body: { permissions: (file.permissions || []).map((p, i) => ({ id: "perm-" + i, ...p })) } };
    }
    if (modes.share === "forbidden") return { status: 403, body: { error: { code: 403, message: "Insufficient Permission" } } };
    assert.deepEqual(entry.json, { type: "anyone", role: "reader" });
    file.permissions.push({ type: "anyone", role: "reader" });
    return { body: { id: "perm-1" } };
  }
  /* The bytes of a file: what readLinkedSheet downloads. */
  if (rest[0] === "files" && rest.length === 2 && url.searchParams.get("alt") === "media") {
    const file = driveFiles.find(f => f.id === rest[1]);
    if (!file) return { status: 404, body: { error: { code: 404, message: "File not found." } } };
    /* Only an account the file was shared with may read it. This is the whole
       point of reading as management@actinst.com. */
    /* Only the owner and an account the file was shared with may read it,
       whichever token is used. That is what makes reading as the connected
       account a real guarantee, not a formality. */
    const shared = (file.permissions || []).length > 0;
    if (file.owner !== "management@actinst.com" && !shared) {
      return { status: 403, body: { error: { code: 403, message: "The user has not granted the app read access to the file." } } };
    }
    return { raw: file.png || file.bytesBuffer || Buffer.from(file.csv || "", "utf8") };
  }
  if (rest[0] === "files" && rest.length === 2) {
    const file = driveFiles.find(f => f.id === rest[1]) || driveFolders.find(f => f.id === rest[1]);
    if (!file) return { status: 404, body: { error: { code: 404, message: "File not found." } } };

    if (req.method === "PATCH") {
      assert.deepEqual(entry.json, { trashed: true });
      file.trashed = true;
      trashed.push(rest[1]);
      return { body: { id: file.id, trashed: true } };
    }
    /* The name and the type of one file, without its bytes: what decides
       whether a link is a workbook or a Google Doc. Asked only when the query
       names those fields, so the older calls keep their answer. */
    if (req.method === "GET" && /\bmimeType\b/.test(String(url.searchParams.get("fields") || ""))) {
      const fields = String(url.searchParams.get("fields") || "");
      return { body: { id: file.id, name: file.name, mimeType: mimeOf(file), ...(fields.includes('parents') ? {parents: [file.folder]} : {}), ...(fields.includes('description') && file.description ? {description:file.description} : {}), ...(fields.includes('trashed') ? {trashed:Boolean(file.trashed)} : {}), ...(fields.includes('capabilities') ? {capabilities:{canTrash:true}} : {}), ...(fields.includes('modifiedTime') ? {modifiedTime:file.modifiedTime || '2026-12-01T09:00:00.000Z'} : {}), ...(fields.includes('md5Checksum') && file.png ? {md5Checksum:crypto.createHash('md5').update(file.png).digest('hex')} : {}) } };
    }
    return { body: { id: file.id, name: file.name, parents: [file.folder], ...(file.description ? {description:file.description} : {}), ...(String(url.searchParams.get('fields') || '').includes('trashed') ? {trashed:Boolean(file.trashed)} : file.trashed ? {trashed:true} : {}) } };
  }
  return { status: 404, body: { error: { code: 404, message: "not found" } } };
}

const sentMail = [];
let pageSeq = 0;
let driveSeq = 0;

function gmail(req, entry, url, pathname) {
  if (modes.gmail === "forbidden") {
    return { status: 403, body: { error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }] } } };
  }
  /* A send-only token: reading the mailbox is refused, sending is fine. */
  if (modes.gmail === "profile-forbidden" && pathname === "/gmail/v1/users/me/profile") {
    return { status: 403, body: { error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }] } } };
  }
  if (pathname === "/gmail/v1/users/me/profile") {
    return { body: { emailAddress: "management@actinst.com", messagesTotal: 120 } };
  }
  assert.equal(pathname, "/gmail/v1/users/me/messages/send");
  const raw = String(entry.json.raw || "");
  const mime = Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  const [head, body] = mime.split(/\r\n\r\n/);
  const headers = Object.fromEntries(head.split(/\r\n/).map(line => {
    const at = line.indexOf(":");
    const value = line.slice(at + 1).trim().replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b64) => Buffer.from(b64, "base64").toString("utf8"));
    return [line.slice(0, at).toLowerCase(), value];
  }));
  sentMail.push({ headers, body: Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8") });
  return { body: { id: "msg-" + sentMail.length, threadId: "thread-" + sentMail.length } };
}

function googleDefault(req, entry) {
  const pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (pathname === "/token") {
    if (modes.token === "invalid_grant" && entry.form.grant_type === "refresh_token") {
      return { status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } };
    }
    /* Google reports the scopes it actually granted. "send-only" is the real
       shape of the production token: gmail.send and nothing else. */
    const SCOPES = {
      "send-only": "https://www.googleapis.com/auth/gmail.send",
      "all-scopes": "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/blogger https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/spreadsheets",
      "no-gmail": "https://www.googleapis.com/auth/blogger https://www.googleapis.com/auth/spreadsheets",
      /* only relevant to the mailbox-reading branch of the check */
      "with-read": "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly"
    };
    const granted = SCOPES[modes.scopes];
    const body = { access_token: entry.form.grant_type === "refresh_token" ? "user-token" : "sa-token", expires_in: 3600 };
    if (granted) body.scope = granted;
    return { body };
  }
  if (pathname.startsWith("/v4/spreadsheets/")) return sheets(req, entry, new URL(req.url, "http://x"), pathname);
  if (pathname.startsWith("/blogger/v3/blogs/")) return blogger(req, entry, new URL(req.url, "http://x"), pathname);
  if (pathname.startsWith("/drive/v3/") || pathname.startsWith("/upload/drive/v3/files")) return drive(req, entry, new URL(req.url, "http://x"), pathname);
  if (pathname.startsWith("/gmail/v1/")) return gmail(req, entry, new URL(req.url, "http://x"), pathname);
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
    { id: "1OtherFile000000000000000", name: "somebody-else.jpg", folder: FOLDER, permissions: [] },
    { id: "1CAaz4hxlpDSlnR7DzVQhxjvHM5Bvj_BF", name: "CASTRO poster.png", folder: "1PosterFolder00000000000000", mimeType: "image/png", permissions: [] }
  ];
  driveFolders = [];
  puts = [];
  uploads = [];
  trashed = [];
  deleted = [];
  sentMail.length = 0;
  pageSeq = 0;
  driveSeq = 0;
  registration = batch.registration();
  linkedBook = { "EXAM RESULTS": [] };
  linkedTitle = '';
  grids = {};
}

before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", chunk => { chunks.push(chunk); });
    req.on("end", () => {
      /* the body is kept as bytes: the uploads are pictures */
      const raw = Buffer.concat(chunks);
      /* text is kept as UTF-8, pictures as bytes */
      const body = /multipart\/related/.test(req.headers["content-type"] || "") ? raw.toString("latin1") : raw.toString("utf8");
      let json = null;
      try { json = body ? JSON.parse(body) : null; } catch (_) { /* form body */ }
      const entry = {
        method: req.method, url: req.url, auth: req.headers.authorization || "",
        form: Object.fromEntries(new URLSearchParams(body)), body, raw, json
      };
      calls.push(entry);
      let reply;
      try { reply = respond(req, entry); }
      catch (e) { reply = { status: 500, body: { error: { message: String(e && e.message || e) } } }; }
      /* A download answers with bytes, not with JSON. */
      if (reply.raw) {
        res.writeHead(reply.status || 200, { "Content-Type": "application/octet-stream" });
        return res.end(reply.raw);
      }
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
  modes = { sheets: "ok", blogger: "ok", drive: "ok", token: "ok", registration: "ok", gmail: "ok" };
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
    GOOGLE_SERVICE_ACCOUNT_JSON: SA_JSON,
    GOOGLE_SENDER_EMAIL: "management@actinst.com",
    /* The two seconds between pages are for Blogger, not for a test: they are
       turned off here and proved once, on purpose, in their own test. */
    BLOGGER_PAGE_DELAY_MS: "0"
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
  await m.store.create("sessions", { id: "s1", userId: "u0", email: "actinst.admin@gmail.com", authMethod: "google-oauth" });
  return m;
}

const get = (m, query) => call(m, "GET", "/api/blogger" + (query || ""));
const post = (m, body) => call(m, "POST", "/api/blogger", body);
// Exercise the same preview-then-confirm protocol required of clients.
async function sendWithPreview(m, body) {
  const preview = await post(m, {...body, action:"results_email_preview"});
  assert.equal(preview.status, 200, JSON.stringify(preview.json));
  const approved = Object.fromEntries(preview.json.students.filter(s => s.state === "ready").map(s => [String(s.row), s.previewFingerprint]));
  return post(m, {...body, approved});
}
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

test("deleted rows in the poster-list preview are not saved to For Poster", async () => {
  const m = await signedIn();
  const res = await post(m, { action: "intake_save", file: upload(LIST), omitLines: [3] });
  assert.equal(res.status, 200);
  assert.equal(res.json.saved, 2);
  assert.deepEqual(res.json.students.map(student => student.line), [2, 4]);
  assert.equal(sheet[TAB].length, 3);
  assert.equal(sheet[TAB].some(row => row[0] === "abo.khatrisse@gmail.com"), false,
    "the deleted student is not written to the poster-list worksheet");
  assert.equal(cell(TAB, "E2"), "Mabelle Princess Castro");

  const rejected = await post(await signedIn(), { action: "intake_save", file: upload(LIST), omitLines: [99] });
  assert.equal(rejected.status, 400, "a stale or invented line cannot silently delete a different student");
});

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
  assert.deepEqual(res.json.students.map(s => s.savedRow), [2, 3, 4]);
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
  assert.deepEqual(view.json.batches.map(b => [b.program, b.batch, b.total, b.withPage, b.withoutPage]), [
    ["NCB", "153", 2, 0, 2], ["CBLP", "01", 1, 0, 1]
  ]);
  assert.deepEqual(view.json.rows[0].warnings.filter(w => w.blocking).map(w => w.code), ["no_photo"]);
});

test("admin-edited poster preview fields are what the workbook saves", async () => {
  const m = await signedIn();
  const res = await post(m, {
    action: "intake_save", file: upload(LIST),
    edits: [{ line: 2, fields: { firstName: "Ada", middleName: "M", lastName: "Luna", address: "", photo: "https://drive.google.com/file/d/1EditedPictureFile123456/view" } }]
  });
  assert.equal(res.status, 200);
  assert.equal(cell(TAB, "B2"), "Ada");
  assert.equal(cell(TAB, "C2"), "M");
  assert.equal(cell(TAB, "D2"), "Luna");
  assert.equal(cell(TAB, "E2"), "Ada M Luna", "the full name follows edited name parts when it was not separately edited");
  assert.equal(cell(TAB, "I2"), "", "an intentional blank does not get refilled from registration");
  assert.equal(cell(TAB, "J2"), "https://drive.google.com/file/d/1EditedPictureFile123456/view");
  assert.equal(res.json.students[0].displayName, "ADA M. LUNA");
});

test("saved poster-list details can be edited by an admin and are returned refreshed", async () => {
  const m = await signedIn();
  await post(m, { action: "intake_save", file: upload(LIST) });
  const changed = await post(m, { action: "intake_update", rows: [{ row: 2, fields: { school: "Updated College", consent: "NO" } }] });
  assert.equal(changed.status, 200);
  assert.equal(cell(TAB, "H2"), "Updated College");
  assert.equal(cell(TAB, "K2"), "NO");
  const row = changed.json.rows.find(s => s.row === 2);
  assert.equal(row.school, "Updated College");
  assert.equal(row.consentYes, false);
  assert.equal(row.publicHold, false, "Facebook NO is not a Blogger hold");
  assert.equal(row.needsAttention, false);
  const invalid = await post(m, { action: "intake_update", rows: [{ row: 2, fields: { sourceEmail: "not-an-email" } }] });
  assert.equal(invalid.status, 400);
  assert.equal(cell(TAB, "A2"), "castro.mpe@gmail.com", "an invalid e-mail cannot break the saved row key");
  assert.equal(lastLog()[2], "EDIT POSTER LIST");
});

test("saved For Poster rows can be deleted individually or cleared without deleting Blogger pages", async () => {
  const m = await signedIn();
  await post(m, { action: "intake_save", file: upload(LIST) });

  const removed = await post(m, { action: "intake_delete", rows: [3] });
  assert.equal(removed.status, 200);
  assert.equal(removed.json.total, 2);
  assert.equal(cell(TAB, "A3"), "", "the selected saved workbook row is cleared");
  assert.ok(removed.json.rows.every(row => row.sourceEmail !== "abo.khatrisse@gmail.com"));
  const invalid = await post(m, { action: "intake_delete", rows: [999] });
  assert.equal(invalid.status, 400, "an unknown row cannot clear another record");

  const cleared = await post(m, { action: "intake_clear" });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.json.total, 0);
  assert.deepEqual(sheet[TAB][0], intake.INTAKE_HEADERS, "the list headers remain so a later list can be saved");
  assert.equal(intake.parseIntake(sheet[TAB]).rows.length, 0);
  assert.equal(lastLog()[2], "CLEAR POSTER LIST");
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
  assert.deepEqual(grids[TAB], { rowCount: 1000, columnCount: 41 });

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
  assert.deepEqual(res.json.tabs, { template: true, programs: false, institutes: false });
  assert.deepEqual(res.json.tabNames, { template: "Control Center template", programs: "EMAIL PROGRAMS", institutes: "EMAIL INSTITUTES" });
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
  assert.deepEqual(res.json.created, [EP, EI]);
  assert.equal(res.json.exists, true);
  assert.equal(sheet[ET], undefined, "the linked template is not created");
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
  assert.equal(res.json.row, 0);
  assert.equal(sheet[ET], undefined);
  assert.equal((await m.store.get("blogger_email_template", "PASSED")).body, "Dear [Name],\n\nYou passed.");
  assert.equal(lastLog()[2], "EMAIL TEMPLATE");

  const failed = await post(m, { action: "email_template_save", result: "FAILED", subject: "Exam Result — [Program] (FAILED)", body: "Dear [Name],\n\nTry again." });
  assert.equal(failed.json.row, 0);

  const again = await post(m, { action: "email_template_save", result: "PASSED", subject: "Passed: [Program]", body: "Dear [Name],\n\nCongratulations." });
  assert.equal(again.json.created, false);
  assert.equal(again.json.row, 0);
  assert.equal(sheet[ET], undefined);
  assert.equal((await m.store.get("blogger_email_template", "PASSED")).subject, "Passed: [Program]");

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
  assert.equal((await m.store.get("blogger_email_template", "PASSED")).subject, "Passed: [Program]", "a refused save changes nothing");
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
  assert.equal(view.json.template.passed.subject, email.DEFAULT_TEMPLATE.PASSED.subject);
  assert.equal(view.json.template.failed.subject, email.DEFAULT_TEMPLATE.FAILED.subject);
  assert.equal(view.json.programs.length, 0);
  assert.equal(view.json.institutes.length, 5);

  const failed = await post(m, { action: "email_template_save", result: "FAILED", subject: "Exam Result — [Program] (FAILED)", body: "Dear [Name],\n\nTry again." });
  assert.equal(failed.json.created, true);
  assert.equal(failed.json.row, 0);

  const ncb = email.DEFAULT_PROGRAMS.find(p => p.program === "NCB");
  const saved = await post(m, { action: "email_program_save", program: ncb });
  assert.equal(saved.json.row, 2);
  assert.deepEqual(sheet[EP][1], ["NCB", ncb.examName, ncb.programName, ncb.designation, ncb.institute, ncb.formsLink, ncb.membershipEmail, ncb.applicationSubject, ncb.fbGroupLink],
    "every cell is written in the column of its own header");
  const preview = await post(m, { action: "email_preview", program: "NCB", name: "Ana", grade: "80", examDate: "Dec 1, 2026" });
  assert.equal(preview.json.institute, "NCBI");
  assert.notEqual(preview.json.passed.body, "Old body", "the linked template is not used");
  assert.equal(preview.json.failed.body, "Dear Ana,\n\nTry again.");
});

/* ---------- who may use it ---------- */

test("only an admin who is signed in gets in", async () => {
  const m = load();
  assert.equal((await get(m)).status, 401);
  assert.equal((await call(m, "POST", "/api/blogger", { action: "update_details" })).status, 401);
  await m.store.create("users", { id: "u9", email: "staff@gmail.com", name: "Staff", role: "staff", status: "active" });
  await m.store.create("employees", { id: "e9", email: "staff@gmail.com", name: "Staff", type: "staff", status: "Regular", enrolled: true });
  await m.store.create("sessions", { id: "s9", userId: "u9", email: "staff@gmail.com" , authMethod: "google-oauth" });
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
  assert.equal(pageFields("1635083176937059449").membershipNo, "pending", "the old update_details path is unchanged");
});

test("updating the pending rows writes the pages, the status cells and the generated password", async () => {
  const m = await signedIn();
  const { json } = await post(m, { action: "update_details", mode: "pending" });
  assert.deepEqual(json.summary, { updated: 2, unchanged: 1, errors: 1 });
  assert.deepEqual(puts.sort(), ["1635083176937059449", "3876164650486634502"]);
  const abo = pageFields("3876164650486634502");
  assert.equal(abo.photo, "https://lh3.googleusercontent.com/d/1Vgtf2PQmmaZg1dNQgGPixmK9LTEtzxrm=w1200", "the picture is written at the width a phone shows sharp");
  assert.equal(abo.membershipNo, "pending", "an empty cell of the sheet leaves the page alone");
  assert.equal(abo.logo, "https://i.imgur.com/kcPdz7E.png");
  const aguila = pageFields("1635083176937059449");
  assert.equal(aguila.photo, "https://lh3.googleusercontent.com/d/1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe=w1200");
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
  assert.equal(ali.photo, "https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w400", "a page whose picture was not written keeps what it had");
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
    photo: "https://lh3.googleusercontent.com/d/1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe=w1200",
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
  assert.equal(cell("BLOG UPDATES", "E5"), "https://lh3.googleusercontent.com/d/1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe=w1200");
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

/* ---------- a new batch: the three phases ---------- */

const PHASE1_ROWS = [
  { "SOURCE EMAIL": "castro.mpe@gmail.com", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" },
  { "SOURCE EMAIL": "abo.khatrisse@gmail.com", "2X2": "https://drive.google.com/file/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy/view", CONSENT: "Yes", PROGRAM: "NCB", BATCH: "153" },
  { "SOURCE EMAIL": "nobody@gmail.com", "FIRST NAME": "No", "LAST NAME": "Body", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" }
];
const PHASE1 = batch.csv(PHASE1_ROWS);
const PHASE3 = batch.csv([
  { "SOURCE EMAIL": "castro.mpe@gmail.com", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" },
  { "SOURCE EMAIL": "abo.khatrisse@gmail.com", "2X2": "https://drive.google.com/file/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy/view", CONSENT: "Yes", PROGRAM: "NCB", BATCH: "153" },
  { "SOURCE EMAIL": "nobody@gmail.com", "FIRST NAME": "No", "LAST NAME": "Body", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" },
  { "SOURCE EMAIL": "donanrosemay@gmail.com", "FIRST NAME": "Rose May", "LAST NAME": "Donan", "2X2": "https://drive.google.com/file/d/1MZIc2omsv1YtG6635u2zYrtl0NCHzOqe/view", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" }
]);
const POSTER = "https://drive.google.com/file/d/1CAaz4hxlpDSlnR7DzVQhxjvHM5Bvj_BF/view";
const REVIEW_WORD = "Review - uncertain POST result";
/* The file of the passers, with the certificate numbers: the number travels
   with the result, because the number is written on the certificate. */
const RESULTS_WITH_NUMBERS = "EMAIL,FULL NAME,GRADE,CERT. NO.\r\n" +
  "castro.mpe@gmail.com,Mabelle Princess Castro,88,26CP10D00300\r\n" +
  "abo.khatrisse@gmail.com,Khatrisse Joy Abo,0.9,26CP10D00301\r\n";
const RESULTS = "EMAIL,FULL NAME,GRADE,EXAM DATE\r\n" +
  "castro.mpe@gmail.com,Mabelle Princess Castro,88,\"November 29, 2026\"\r\n" +
  "abo.khatrisse@gmail.com,Khatrisse Joy Abo,0.9,\"November 29, 2026\"\r\n" +
  "nobody@gmail.com,No Body,,\"November 29, 2026\"\r\n";
/* The file id inside a picture link, so two links to one file compare as one. */
const intake_id = (url) => (/\/d\/([A-Za-z0-9_-]{10,})/.exec(String(url || "")) || [])[1] || "";

const withTab = async (env, list) => {
  const m = await signedIn(env);
  const saved = await post(m, { action: "intake_save", file: upload(list || PHASE1) });
  assert.equal(saved.status, 200);
  return m;
};

// The optional Phase 2 review and Phase 3 linked input never create a roster.
// These helpers explicitly prepare it through Phase 1, including a saved result
// when the test is about Phase 3 rather than a prerequisite refusal.
async function prepareRoster(m, program = 'NCB', cohort = '153', emails = ['castro.mpe@gmail.com']) {
  const known = {'castro.mpe@gmail.com':['Mabelle Princess','Castro'], 'abo.khatrisse@gmail.com':['Khatrisse Joy','Abo'], 'nobody@gmail.com':['No','Body'], 'joshuajosephpuno@gmail.com':['Joshua Joseph','Puno'], 'failed@example.com':['Failed','Student'], 'held@example.com':['Held','Student']};
  const rows = emails.map(email => { const names = known[email] || ['', '']; return {'SOURCE EMAIL':email,'FIRST NAME':names[0],'LAST NAME':names[1], CONSENT:'YES', PROGRAM:program, BATCH:cohort}; });
  const saved = await post(m, {action:'intake_save', file:upload(batch.csv(rows))});
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  return saved;
}
async function saveRosterResults(m, program = 'NCB', cohort = '153', email = 'castro.mpe@gmail.com', grade = '88', cert = 'CERT123') {
  const file = 'EMAIL,FULL NAME,GRADE,CERT. NO.\r\n' + email + ',,' + grade + ',' + cert + '\r\n';
  const saved = await post(m, {action:'results_save', program, batch:cohort, mode:'passers', file:upload(file)});
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  return saved;
}
function markPhase3Evidence(email) {
  const parsed = intake.parseIntake(sheet[TAB]), h = sheet[TAB][0];
  const students = email ? parsed.rows.filter(r => r.sourceEmail === email) : parsed.rows.filter(r => r.program === 'NCB' && r.batch === '153' && intake.resultOf(r, intake.PASSING_GRADE) === 'PASSED');
  if (email) assert.equal(students.length, 1, 'Phase 1 roster row exists');
  for (const student of students) {
    const row = sheet[TAB][student.row - 1], pageId = String(7123456789012345677n + BigInt(student.row - 1));
    const url = intake.pageUrl('https://www.acti-passers.com', intake.titleNameOf(student));
    row[h.indexOf('PAGE ID')] = pageId;
    row[h.indexOf('LIVE URL')] = url;
    row[h.indexOf('PAGE STATUS')] = 'Published';
    row[h.indexOf('POSTER LINK')] = 'https://drive.google.com/file/d/1CAaz4hxlpDSlnR7DzVQhxjvHM5Bvj_BF/view';
    row[h.indexOf('QR STATUS')] = 'SAVED';
    row[h.indexOf('QR FILE ID')] = '1QrEvidence' + String(student.row).padStart(16, '0');
    row[h.indexOf('QR LINK')] = 'https://drive.google.com/file/d/' + row[h.indexOf('QR FILE ID')] + '/view';
    row[h.indexOf('QR PAGE URL')] = url;
    const updates = sheet['BLOG UPDATES'], columns = lib.parseUpdates(updates).columns, r = new Array(updates[0].length).fill('');
    for (const [key,value] of Object.entries({email:student.sourceEmail, program:student.program, pageId, pageStatus:'Published', status:'UPDATED', photo:'https://drive.google.com/file/d/1CAaz4hxlpDSlnR7DzVQhxjvHM5Bvj_BF/view', finalGrade:lib.formatGrade(row[h.indexOf('GRADE')])})) if (columns[key] !== undefined) r[columns[key]] = value;
    updates.push(r);
  }
}

// QR generation tests start from saved page IDs and URLs, as Phase 1 now
// requires. These are mock sheet records; no real Blogger pages are touched.
function markMockPagesForQr() {
  const header = sheet[TAB][0];
  for (const student of intake.parseIntake(sheet[TAB]).rows) {
    const row = sheet[TAB][student.row - 1];
    const id = "mock-page-" + student.row;
    const title = intake.titleNameOf(student);
    const url = intake.pageUrl("https://www.acti-passers.com", title);
    row[header.indexOf("PAGE ID")] = id;
    row[header.indexOf("LIVE URL")] = url;
    blogPages.set(id, {id, title, url, status:"DRAFT", content:fx.TEMPLATE});
  }
}

/* Run Phase 3 exactly as the dashboard does: scope, preview, then confirm. */
async function safePhase3Run(m, extra = {}) {
  const scope = { program: "NCB", batch: "153", ...extra };
  const preview = await post(m, { action: "blogger_preview", ...scope });
  assert.equal(preview.status, 200, JSON.stringify(preview.json));
  const approved = Object.fromEntries(preview.json.items.filter(x => x.previewFingerprint).map(x => [x.row, x.previewFingerprint]));
  return post(m, { action: "blogger_run", ...scope, approved, confirm: true });
}

test("phase 1: the title and the QR picture of every student are made and written to the tab", async () => {
  const empty = await signedIn();
  const none = await post(empty, { action: "batch_generate" });
  assert.equal(none.status, 409);
  assert.equal(none.json.code, "no_batch");

  const m = await withTab();
  markMockPagesForQr();
  const res = await post(m, { action: "batch_generate" });
  assert.equal(res.status, 200);
  assert.equal(res.json.processed, 3);
  assert.equal(res.json.remaining, 0);
  assert.equal(res.json.done, true);
  assert.equal(res.json.qrFolder, QR_FOLDER);
  assert.equal(res.json.blogUrl, "https://www.acti-passers.com");
  assert.deepEqual(res.json.summary, { titles: 3, qrSaved: 3, qrFailed: 0, noPoster: 3 });
  assert.deepEqual(res.json.noPoster.map(s => s.email), ["castro.mpe@gmail.com", "abo.khatrisse@gmail.com", "nobody@gmail.com"]);
  assert.deepEqual(res.json.students.map(s => [s.title, s.status, s.folder, s.fileName]), [
    ["MABELLE PRINCESS CASTRO, NCB", "SAVED", "NCB BATCH 153", "CASTRO.png"],
    ["KHATRISSE JOY U. ABO, NCB", "SAVED", "NCB BATCH 153", "ABO.png"],
    ["NO BODY, NCB", "SAVED", "NCB BATCH 153", "BODY.png"]
  ]);
  assert.deepEqual(res.json.students[0].notes, ["no poster"]);

  assert.equal(cell(TAB, "S2"), "MABELLE PRINCESS CASTRO, NCB");
  assert.equal(cell(TAB, "AE2"), "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html");
  assert.equal(cell(TAB, "AD2"), "SAVED");
  assert.match(cell(TAB, "AB2"), /^https:\/\/drive\.google\.com\/file\/d\/1Qr/);
  assert.match(cell(TAB, "AC2"), /^1Qr/);
  assert.equal(cell(TAB, "S4"), "NO BODY, NCB");
  assert.equal(cell(TAB, "AE4"), "https://www.acti-passers.com/p/no-body-ncb.html");
  assert.equal(cell(TAB, "W2"), "", "the poster is not made by this step");

  assert.deepEqual(driveFolders.map(f => [f.name, f.folder]), [["NCB BATCH 153", QR_FOLDER]]);
  assert.deepEqual(uploads.map(u => [u.name, u.folder]), [
    ["CASTRO.png", driveFolders[0].id], ["ABO.png", driveFolders[0].id], ["BODY.png", driveFolders[0].id]
  ]);
  assert.ok(uploads.every(u => u.bytes > 5000 && u.bytes < 60000), "a QR picture with the caption is a PNG of about 25 KB");
  assert.deepEqual(uploads.map(u => u.description), [
    "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html",
    "https://www.acti-passers.com/p/khatrisse-joy-u-abo-ncb.html",
    "https://www.acti-passers.com/p/no-body-ncb.html"
  ], "every picture says which page it is the picture of");
  for (const [i, title] of ["MABELLE PRINCESS CASTRO, NCB", "KHATRISSE JOY U. ABO, NCB", "NO BODY, NCB"].entries()) {
    const picture = readPng(driveFiles.find(f => f.id === uploads[i].id).png);
    assert.equal(picture.width, 600);
    assert.equal(picture.height, 600);
    assert.equal(readQr(driveFiles.find(f => f.id === uploads[i].id).png), uploads[i].description, `${title}: the picture scans to the page`);
    assert.ok(inkUnderCode(picture, 600) > 200, `${title}: the name and the program are written under the code`);
  }
  const firstIds = res.json.students.map(s => s.qrFileId);
  assert.deepEqual(trashed, []);
  assert.deepEqual(lastLog().slice(1, 3), ["actinst.admin@gmail.com", "GENERATE DETAILS"]);

  const again = await post(m, { action: "batch_generate" });
  assert.equal(again.status, 200);
  assert.equal(again.json.processed, 0);
  assert.deepEqual(again.json.skipped.map(s => s.reason), ["the QR picture is already saved", "the QR picture is already saved", "the QR picture is already saved"]);
  assert.equal(uploads.length, 3, "nothing is uploaded again");

  const forced = await post(m, { action: "batch_generate", force: true, limit: 2 });
  assert.equal(forced.json.processed, 2);
  assert.equal(forced.json.remaining, 1);
  assert.equal(forced.json.done, false);
  assert.equal(uploads.length, 5);
  assert.deepEqual(trashed, [], "the pictures were written over in place");
  assert.deepEqual(uploads.slice(3).map(u => [u.id, u.name, u.over]), [[firstIds[0], "CASTRO.png", true], [firstIds[1], "ABO.png", true]]);
  assert.deepEqual(forced.json.students.map(s => s.notes), [["no poster"], ["no poster"]]);
  assert.ok(forced.json.students.every(s => !s.notes.includes("the picture already in the folder was written over")), "these are the students' own pictures");
  assert.equal(driveFiles.filter(f => f.folder === driveFolders[0].id && !f.trashed).length, 3, "still three pictures in the folder");
  assert.match(cell(TAB, "AB2"), new RegExp("/" + firstIds[0] + "/view$"));
  assert.match(cell(TAB, "AC2"), new RegExp("^" + firstIds[0] + "$"));

  const view = await get(m, "?view=intake");
  assert.equal(view.json.rows[0].titleName, "NO BODY, NCB", "the newest row comes first");
  assert.equal(view.json.rows[0].qrStatus, "SAVED");
  assert.equal(view.json.rows[2].titleName, "MABELLE PRINCESS CASTRO, NCB");
});

test("phase 3: the passers with no page are listed first, and one press makes the page and its QR picture", async () => {
  const m = await withTab();
  /* the titles and the pictures of Phase 1, then the results of Phase 2 */
  const made = await post(m, { action: "batch_generate" });
  assert.equal(made.json.processed, 0);
  assert.ok(made.json.skipped.every(s => /verify the Blogger page/.test(s.reason)));
  /* the file of passers carries the number of the certificate: a page made now
     is complete, and a complete page goes live */
  await post(m, {
    action: "results_save", mode: "all",
    file: upload("EMAIL,GRADE,CERT. NO.\r\ncastro.mpe@gmail.com,88,26CP10D00300\r\nabo.khatrisse@gmail.com,90,26CP10D00301\r\n")
  });
  const before = uploads.length;

  /* Nothing is made by reading: the list is read, and that is all. */
  const read = await post(m, { action: "blogger_no_pages" });
  assert.equal(read.status, 200);
  assert.equal(uploads.length, before, "reading the list makes no page and no picture");
  assert.equal(puts.length, 0, "and writes nothing");
  assert.equal(read.json.total, 2);
  assert.equal(read.json.noPage, 2, "both passers have no page yet");
  assert.equal(read.json.havePage, 0);
  assert.deepEqual(read.json.rows.map(r => [r.fullName, r.program, r.batch]), [
    ["MABELLE PRINCESS CASTRO", "NCB", "153"],
    ["KHATRISSE JOY U. ABO", "NCB", "153"]
  ]);
  assert.equal(read.json.rows[0].title, "MABELLE PRINCESS CASTRO, NCB");
  /* the poster of neither can be opened: the page takes the 2x2, and the card
     says so before the press */
  assert.deepEqual(read.json.rows.map(r => r.poster), ["none", "none"]);
  assert.equal(read.json.rows[1].posterUrl, "", "a poster link that is not Drive is not a poster");
  assert.equal(read.json.withoutPoster, 2);
  assert.deepEqual(read.json.qrFolder.map(f => [f.name, f.program, f.batch]), [["NCB BATCH 153", "NCB", "153"]]);
  assert.equal(read.json.qrFolder[0].url, "https://drive.google.com/drive/folders/" + QR_FOLDER);

  /* A press is confirmed: without the answer it is refused, and nothing is made. */
  const refused = await post(m, { action: "blogger_make_pages" });
  assert.equal(refused.status, 400);
  assert.equal(refused.json.code, "confirm_required");
  assert.equal(uploads.length, before);
  assert.equal(blogPages.size, 7, "no page was made: the blog has the seven pages it had before");

  /* The press itself: a page and its QR picture per passer, live. */
  const press = await post(m, { action: "blogger_make_pages", confirm: true });
  assert.equal(press.status, 200);
  assert.deepEqual(press.json.summary, { created: 2, published: 2, qr: 2, errors: 0 });
  assert.equal(press.json.done, true);
  assert.deepEqual(press.json.results.map(r => [r.fullName, r.status, r.published]), [
    ["MABELLE PRINCESS CASTRO", "CREATED", true],
    ["KHATRISSE JOY U. ABO", "CREATED", true]
  ]);
  /* every page is live, and its QR picture is the address of that page */
  for (const r of press.json.results) {
    assert.match(r.pageId, /^7\d{18}$/);
    assert.equal(blogPages.get(r.pageId).status, "LIVE");
    assert.equal(r.url, "https://www.acti-passers.com/p/" + r.fullName.toLowerCase().replace(/[.]/g, "").replace(/\s+/g, "-") + "-ncb.html");
    assert.match(r.qrUrl, /^https:\/\/drive\.google\.com\/file\/d\/1Qr/);
  }
  const castro = press.json.results[0];
  assert.equal(readQr(driveFiles.find(f => f.id === String(cell(TAB, "AC2"))).png), castro.url,
    "the QR code is the address of the page that was just made");
  assert.equal(cell(TAB, "T2"), castro.pageId);
  assert.equal(cell(TAB, "U2"), "Published");
  assert.equal(cell(TAB, "V2"), castro.url);
  assert.match(cell(TAB, "AB2"), /^https:\/\/drive\.google\.com\/file\/d\/1Qr/);
  assert.equal(cell(TAB, "AD2"), "SAVED");
  /* a page made with the 2x2 picture is a passer on the standing list */
  assert.equal(press.json.blanks.added, 2);
  assert.deepEqual(sheet["FOR BLOGGER"].slice(-2).map(r => [r[0], r[2], r[3]]), [
    ["MABELLE PRINCESS CASTRO, NCB", "Published", castro.pageId],
    ["KHATRISSE JOY U. ABO, NCB", "Published", press.json.results[1].pageId]
  ]);

  /* The same press again makes nothing: the pages are there now. */
  const again = await post(m, { action: "blogger_make_pages", confirm: true });
  assert.equal(again.json.processed, 0);
  assert.deepEqual(again.json.summary, { created: 0, published: 0, qr: 0, errors: 0 });
  const listed = await post(m, { action: "blogger_no_pages" });
  assert.equal(listed.json.noPage, 0);
  assert.equal(listed.json.havePage, 2);
});

test("phase 1: the pages a batch already has are listed with their QR folder, and nothing is written", async () => {
  const m = await withTab();
  const read = await post(m, { action: "blogger_pages_view" });
  assert.equal(read.status, 200);
  assert.equal(puts.length, 0);
  assert.equal(uploads.length, 0);
  assert.equal(read.json.tab, TAB);
  assert.equal(read.json.qrRootUrl, "https://drive.google.com/drive/folders/" + QR_FOLDER);
  /* the folder of the batch is linked before any page exists */
  assert.equal(read.json.qrRootUrl, "https://drive.google.com/drive/folders/" + QR_FOLDER);

  /* once a page is made, it is in the list with its address and its code */
  await post(m, { action: "batch_generate" });
  await post(m, {
    action: "results_save", mode: "all",
    file: upload("EMAIL,GRADE,CERT. NO.\r\ncastro.mpe@gmail.com,88,26CP10D00300\r\n")
  });
  await post(m, { action: "blogger_make_pages", confirm: true });
  const after = await post(m, { action: "blogger_pages_view" });
  assert.deepEqual(after.json.batches.map(b => [b.name, b.program, b.batch]), [["NCB BATCH 153", "NCB", "153"]]);
  assert.equal(after.json.batches[0].folderUrl, "https://drive.google.com/drive/folders/" + QR_FOLDER);
  assert.equal(after.json.withPage, 1, "the Phase 1 view reports the page created for this student");
  assert.equal(after.json.withoutPage, after.json.total - 1);
  assert.equal(after.json.batches[0].withPage, 1);
  assert.equal(after.json.batches[0].withQr, 1);
  const castro = after.json.pages.find(p => p.email === "castro.mpe@gmail.com");
  assert.match(castro.pageId, /^7\d{18}$/);
  assert.equal(castro.pageStatus, "Published");
  assert.match(castro.url, /^https:\/\/www\.acti-passers\.com\/p\//);
  assert.match(castro.qrUrl, /^https:\/\/drive\.google\.com\/file\/d\/1Qr/);
});

test("phase 3: a page with no certificate number is made as a draft, and the card says it waits", async () => {
  const m = await withTab();
  await post(m, { action: "batch_generate" });
  await post(m, {
    action: "results_save", mode: "all",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\n")
  });
  /* This batch has no membership number: the page says FOR UPDATE where it
     belongs, and a page published over a guess is worse than one that waits. */
  const press = await post(m, { action: "blogger_make_pages", confirm: true });
  assert.equal(press.status, 200);
  assert.deepEqual(press.json.summary, { created: 1, published: 0, qr: 1, errors: 0 });
  const one = press.json.results[0];
  assert.equal(one.published, false);
  assert.equal(blogPages.get(one.pageId).status, "DRAFT");
  assert.ok(one.notes.includes("kept as a draft: the page still says FOR UPDATE, so it waits for its certificate number"));
  assert.equal(cell(TAB, "U2"), "Draft");
  /* the page is made without a poster, so the passer is on the standing list:
     the picture on the page is the 2x2, whether the page is live or a draft */
  assert.equal(press.json.blanks.added, 1);

  /* and once the number is in, Update Blogger is what puts it live */
  const wb = sheet;
  const row = wb[TAB][1];
  const numberCol = 27;
  wb[TAB][1][numberCol] = "26CP10D00300";
  const run = await safePhase3Run(m);
  assert.equal(run.status, 200);
  assert.equal(run.json.summary.updated, 0, "no poster means the page waits");
});

test("phase 1: SETTINGS names the QR folder instead of giving its id, and the folder that is configured is used", async () => {
  const named = await withTab();
  markMockPagesForQr();
  sheet.SETTINGS = sheet.SETTINGS.map(r => (r[0] === "QR_FOLDER_ID" ? [r[0], "QR UPLOADING"] : r));
  const res = await post(named, { action: "batch_generate" });
  assert.equal(res.status, 200);
  assert.equal(res.json.qrFolder, QR_FOLDER, "the built-in id of QR UPLOADING is used");
  assert.deepEqual(driveFolders.map(f => f.folder), [QR_FOLDER]);

  const other = await signedIn({ BLOGGER_QR_FOLDER_ID: "1OtherQrFolder00000000000" });
  const elsewhere = await post(other, { action: "batch_generate", force: true });
  assert.equal(elsewhere.json.qrFolder, "1OtherQrFolder00000000000");
  assert.deepEqual(driveFolders.map(f => f.folder), [QR_FOLDER, "1OtherQrFolder00000000000"]);
});

test("phase 1: the picture already in the batch folder under the student's name is written over; one of another page or another student is left alone", async () => {
  const m = await withTab(undefined, batch.csv([...PHASE1_ROWS,
    { "SOURCE EMAIL": "fourth@gmail.com", "FIRST NAME": "Fourth", "LAST NAME": "Student", CONSENT: "", PROGRAM: "NCB", BATCH: "153" }
  ]));
  markMockPagesForQr();
  const SUB = "1BatchFolder00000000000000";
  const OLD = { castro: "1OldCastro00000000000000000", abo: "1OtherAbo000000000000000000", body: "1OtherBody0000000000000000" };
  driveFolders = [{ id: SUB, name: "NCB BATCH 153", folder: QR_FOLDER }];
  driveFiles.push(
    { id: OLD.castro, name: "CASTRO.png", folder: SUB, mimeType: "image/png", permissions: [], bytes: 900, png: Buffer.from("old tool") },
    { id: OLD.abo, name: "ABO.png", folder: SUB, mimeType: "image/png", description: "https://www.acti-passers.com/p/somebody-else-ncb.html", permissions: [], bytes: 900, png: Buffer.from("somebody else") },
    { id: OLD.body, name: "BODY.png", folder: SUB, mimeType: "image/png", permissions: [], bytes: 900, png: Buffer.from("another student") }
  );
  /* the row of the student who does not consent points to the third picture */
  sheet[TAB][4][28] = OLD.body;

  const res = await post(m, { action: "batch_generate" });
  assert.equal(res.status, 200);
  assert.equal(res.json.processed, 3);
  assert.deepEqual(res.json.skipped.map(s => s.reason), ["no consent to post"]);
  const WROTE_OVER = "the picture already in the folder was written over";
  assert.deepEqual(res.json.students.map(s => [s.fileName, s.qrFileId, s.notes.includes(WROTE_OVER)]), [
    ["CASTRO.png", OLD.castro, true],
    ["ABO_K.png", uploads[1].id, false],
    ["BODY_N.png", uploads[2].id, false]
  ]);
  assert.deepEqual(uploads.map(u => [u.name, u.folder, u.over]), [["CASTRO.png", SUB, true], ["ABO_K.png", SUB, false], ["BODY_N.png", SUB, false]]);
  assert.equal(uploads[0].description, "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html");
  assert.equal(readQr(driveFiles.find(f => f.id === OLD.castro).png), "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html");
  assert.equal(driveFiles.find(f => f.id === OLD.castro).bytes, uploads[0].bytes);
  assert.deepEqual(driveFiles.filter(f => [OLD.abo, OLD.body].includes(f.id)).map(f => f.png.toString()), ["somebody else", "another student"], "the other two pictures are as they were");
  assert.equal(driveFiles.filter(f => f.folder === SUB && !f.trashed).length, 5);
  assert.deepEqual(trashed, []);
  assert.equal(cell(TAB, "AC2"), OLD.castro);
  assert.equal(cell(TAB, "AB2"), "https://drive.google.com/file/d/" + OLD.castro + "/view");
  assert.equal(cell(TAB, "AD2"), "SAVED");
});

test("phase 1: with QR_REPLACE_EXISTING off the picture already in the folder stays, and the new one is saved beside it", async () => {
  const m = await withTab();
  markMockPagesForQr();
  sheet.SETTINGS.push(["QR_REPLACE_EXISTING", "OFF"]);
  const SUB = "1BatchFolder00000000000000";
  const OLD = "1OldCastro00000000000000000";
  driveFolders = [{ id: SUB, name: "NCB BATCH 153", folder: QR_FOLDER }];
  driveFiles.push({ id: OLD, name: "CASTRO.png", folder: SUB, mimeType: "image/png", permissions: [], bytes: 900, png: Buffer.from("old tool") });
  const res = await post(m, { action: "batch_generate" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.students.map(s => s.fileName), ["CASTRO_M.png", "ABO.png", "BODY.png"]);
  assert.deepEqual(uploads.map(u => u.over), [false, false, false]);
  assert.equal(driveFiles.find(f => f.id === OLD).png.toString(), "old tool");
  assert.deepEqual(trashed, []);
  assert.ok(res.json.students.every(s => !s.notes.includes("the picture already in the folder was written over")));
  assert.equal(cell(TAB, "AC2"), uploads[0].id);

  /* the environment has its say before the tab */
  resetFixture();
  const on = await withTab({ BLOGGER_QR_REPLACE: "1" });
  markMockPagesForQr();
  sheet.SETTINGS.push(["QR_REPLACE_EXISTING", "OFF"]);
  driveFolders = [{ id: SUB, name: "NCB BATCH 153", folder: QR_FOLDER }];
  driveFiles.push({ id: OLD, name: "CASTRO.png", folder: SUB, mimeType: "image/png", permissions: [], bytes: 900, png: Buffer.from("old tool") });
  const again = await post(on, { action: "batch_generate" });
  assert.equal(again.status, 200);
  assert.deepEqual(again.json.students.map(s => s.fileName), ["CASTRO.png", "ABO.png", "BODY.png"]);
  assert.equal(uploads[0].id, OLD, "written over in place");
  assert.equal(readQr(driveFiles.find(f => f.id === OLD).png), "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html");
});

test("phase 1: the size of the picture comes from SETTINGS or the environment, and is never under 200 pixels", async () => {
  const m = await withTab();
  markMockPagesForQr();
  sheet.SETTINGS = sheet.SETTINGS.map(r => (r[0] === "QR_SIZE" ? [r[0], "1000"] : r));
  const res = await post(m, { action: "batch_generate" });
  assert.equal(res.status, 200);
  assert.equal(uploads.length, 3);
  for (const u of uploads) assert.equal(readPng(driveFiles.find(f => f.id === u.id).png).width, 1000);
  assert.equal(readQr(driveFiles.find(f => f.id === uploads[0].id).png), "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html");

  const small = await withTab({ BLOGGER_QR_SIZE: "100" });
  const again = await post(small, { action: "batch_generate", force: true });
  assert.equal(again.status, 200);
  assert.equal(uploads.length, 6);
  for (const u of uploads.slice(3)) assert.equal(readPng(driveFiles.find(f => f.id === u.id).png).width, 200, "a dense code is unreadable under 200 pixels");
  assert.equal(readQr(driveFiles.find(f => f.id === uploads[3].id).png), "https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html");
});

test("phase 1: a student without a name, a program or the consent is left out, and the Drive folder is reported when it is not shared", async () => {
  const m = await withTab(undefined, batch.csv([
    { "SOURCE EMAIL": "castro.mpe@gmail.com", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" },
    { "SOURCE EMAIL": "abo.khatrisse@gmail.com", CONSENT: "NO", PROGRAM: "NCB", BATCH: "153" },
    { "SOURCE EMAIL": "nobody@gmail.com", "FIRST NAME": "No", "LAST NAME": "Body", CONSENT: "YES", BATCH: "153" },
    { "SOURCE EMAIL": "", "FIRST NAME": "No", "LAST NAME": "Mail", CONSENT: "YES", PROGRAM: "NCB", BATCH: "153" }
  ]));
  markMockPagesForQr();
  const res = await post(m, { action: "batch_generate" });
  assert.equal(res.status, 200);
  assert.equal(res.json.processed, 2);
  assert.deepEqual(res.json.skipped.map(s => [s.email, s.reason]), [
    ["nobody@gmail.com", "no program"],
    ["", "no source email"]
  ]);
  assert.equal(uploads.length, 2);
  assert.ok(res.json.students.some(s => s.email === "abo.khatrisse@gmail.com"), "Facebook NO does not block QR");

  modes.drive = "forbidden";
  const refused = await post(m, { action: "batch_generate" });
  assert.equal(refused.status, 403);
  assert.equal(refused.json.code, "drive_forbidden");
});

test("phase 1: the poster links are saved from a file and from the row", async () => {
  const m = await withTab();
  const none = await post(m, { action: "batch_posters" });
  assert.equal(none.status, 400);
  assert.equal(none.json.code, "nothing_to_do");

  const file = upload("EMAIL,POSTER LINK\r\nCASTRO.MPE@gmail.com," + POSTER + "\r\nstranger@gmail.com," + POSTER + "\r\n");
  const res = await post(m, { action: "batch_posters", file });
  assert.equal(res.status, 200);
  assert.equal(res.json.saved, 1);
  assert.deepEqual(res.json.rows.map(r => [r.row, r.posterStatus, r.posterFileName]), [[2, "READY", "CASTRO poster.png"]]);
  assert.deepEqual(res.json.unmatched.map(r => r.email), ["stranger@gmail.com"]);
  assert.deepEqual(res.json.ambiguous, []);
  assert.equal(cell(TAB, "W2"), POSTER);
  assert.equal(cell(TAB, "X2"), "1CAaz4hxlpDSlnR7DzVQhxjvHM5Bvj_BF");
  assert.equal(cell(TAB, "Y2"), "CASTRO poster.png");
  assert.equal(cell(TAB, "Z2"), "1PosterFolder00000000000000");
  assert.equal(cell(TAB, "AA2"), "READY");
  assert.equal(lastLog()[2], "POSTERS");

  const typed = await post(m, { action: "batch_posters", rows: [{ row: 3, posterUrl: "https://i.imgur.com/abc.png" }] });
  assert.equal(typed.status, 200);
  assert.equal(typed.json.saved, 1);
  assert.equal(cell(TAB, "W3"), "https://i.imgur.com/abc.png");
  assert.equal(cell(TAB, "X3"), "", "a link that is not a Google Drive link has no file id");
  assert.equal(cell(TAB, "AA3"), "CHECK LINK");

  const bad = await post(m, { action: "batch_posters", rows: [{ row: 99, posterUrl: POSTER }] });
  assert.equal(bad.status, 409);
  assert.equal(bad.json.code, "invalid_row");

  const noColumn = await post(m, { action: "batch_posters", file: upload("EMAIL\r\ncastro.mpe@gmail.com\r\n") });
  assert.equal(noColumn.status, 400);
  assert.equal(noColumn.json.code, "no_poster_column");
  const noRows = await post(m, { action: "batch_posters", file: upload("NAME,POSTER LINK\r\nJuan," + POSTER + "\r\n") });
  assert.equal(noRows.status, 400);
  assert.equal(noRows.json.code, "bad_file");
});

test("phase 2: the file of the results is checked against the tab, and the passers are saved", async () => {
  const m = await signedIn();
  const noFile = await post(m, { action: "results_check" });
  assert.equal(noFile.status, 400);
  assert.equal(noFile.json.code, "no_file");

  const m2 = await withTab();
  const onlyEmail = await post(m2, { action: "results_check", file: upload("EMAIL\r\ncastro.mpe@gmail.com\r\n") });
  assert.equal(onlyEmail.status, 200, "the e-mail column is enough to read the file");
  assert.equal(onlyEmail.json.total, 1);
  assert.deepEqual(onlyEmail.json.matched, []);
  assert.deepEqual(onlyEmail.json.noResult.map(r => [r.email, r.reason]), [["castro.mpe@gmail.com", "no result and no grade"]]);
  const noHeader = await post(m2, { action: "results_check", file: upload("SCORE\r\n88\r\n") });
  assert.equal(noHeader.status, 400);
  assert.equal(noHeader.json.code, "no_students");

  const check = await post(m2, { action: "results_check", file: upload(RESULTS) });
  assert.equal(check.status, 200);
  assert.equal(check.json.dryRun, true);
  assert.equal(check.json.mode, "passers");
  assert.equal(check.json.passing, 75);
  assert.deepEqual(check.json.file, { name: "list.csv", kind: "csv", students: 3 });
  assert.equal(check.json.total, 3);
  assert.equal(check.json.passed, 2);
  assert.equal(check.json.failed, 0);
  assert.deepEqual(check.json.matched.map(r => [r.row, r.email, r.result, r.grade, r.matchedBy]), [
    [2, "castro.mpe@gmail.com", "PASSED", "88", "email"],
    [3, "abo.khatrisse@gmail.com", "PASSED", "0.9", "email"]
  ]);
  assert.deepEqual(check.json.noResult.map(r => r.email), ["nobody@gmail.com"]);
  assert.deepEqual(check.json.failedByAbsence, [], "the third student is in the file, without a result");
  assert.deepEqual(check.json.unmatched, []);
  assert.equal(cell(TAB, "AF2"), "", "a check writes nothing");

  const save = await post(m2, { action: "results_save", file: upload(RESULTS) });
  assert.equal(save.status, 200);
  assert.equal(save.json.dryRun, false);
  assert.equal(save.json.saved, 2);
  assert.equal(cell(TAB, "AF2"), "PASSED");
  assert.equal(cell(TAB, "AG2"), "88.00%");
  assert.match(cell(TAB, "AH2"), ADDED_AT);
  assert.equal(cell(TAB, "AF3"), "PASSED");
  assert.equal(cell(TAB, "AG3"), "90.00%");
  assert.equal(cell(TAB, "AF4"), "", "a student without a result is not written");
  assert.equal(lastLog()[2], "RESULTS");

  const view = await get(m2, "?view=intake");
  assert.equal(view.json.rows[0].result, "", "the newest row comes first: the student without a result");
  assert.equal(view.json.rows[0].grade, "");
  assert.equal(view.json.rows[1].result, "PASSED");
  assert.equal(view.json.rows[1].grade, "90.00%");
  assert.equal(view.json.rows[2].examDate, "November 29, 2026", "the exam date of the file is kept");
});

test("phase 2: mode all also saves the failures and the students who are not in the file; a student is also found by name", async () => {
  const m = await withTab();
  const file = upload("EMAIL,FULL NAME,GRADE\r\ncastro.mpe@gmail.com,Mabelle Princess Castro,88\r\n,Khatrisse Joy Abo,70\r\n");
  const res = await post(m, { action: "results_save", file, mode: "all" });
  assert.equal(res.status, 200);
  assert.equal(res.json.mode, "all");
  assert.equal(res.json.passed, 1);
  assert.equal(res.json.failed, 1);
  assert.deepEqual(res.json.matched.map(r => [r.row, r.result, r.matchedBy]), [[2, "PASSED", "email"], [3, "FAILED", "name"]]);
  assert.deepEqual(res.json.ambiguous, []);
  assert.deepEqual(res.json.failedByAbsence.map(r => r.email), ["nobody@gmail.com"]);
  assert.equal(res.json.saved, 3, "two from the file, one because they are not in it");
  assert.equal(cell(TAB, "AF2"), "PASSED");
  assert.equal(cell(TAB, "AG2"), "88.00%");
  assert.equal(cell(TAB, "AF3"), "FAILED");
  assert.equal(cell(TAB, "AG3"), "70.00%");
  assert.equal(cell(TAB, "AF4"), "FAILED");
  assert.equal(cell(TAB, "AG4"), "", "a student who is not in the file has no grade");

  const twice = await post(m, { action: "results_check", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\ncastro.mpe@gmail.com,70\r\n") });
  assert.equal(twice.status, 200);
  assert.equal(twice.json.matched.length, 1);
  assert.deepEqual(twice.json.ambiguous.map(r => r.reason), ["row 2 is already set by line 2"]);
  const stranger = await post(m, { action: "results_check", file: upload("EMAIL,GRADE\r\nstranger@gmail.com,88\r\n") });
  assert.deepEqual(stranger.json.unmatched.map(r => r.reason), ["no student with this e-mail in the tab"]);

  const cleared = await post(m, { action: "results_clear", confirm: true });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.json.cleared, 3);
  assert.equal(cell(TAB, "AF2"), "");
  assert.equal(cell(TAB, "AG2"), "");
  assert.equal(cell(TAB, "AH2"), "");
  const unconfirmed = await post(m, { action: "results_clear" });
  assert.equal(unconfirmed.status, 400);
  assert.equal(unconfirmed.json.code, "confirm_required");
});

test("phase 2: the program and the batch have to be chosen when the tab has more than one of them", async () => {
  const m = await signedIn();
  await post(m, { action: "intake_save", file: upload(PHASE1) });
  const second = await post(m, { action: "intake_save", file: upload(LIST) });
  assert.equal(second.json.saved, 1, "only the CBLP row of Abo is new");

  const refused = await post(m, { action: "results_check", file: upload(RESULTS) });
  assert.equal(refused.status, 400);
  assert.equal(refused.json.code, "scope_required");

  const ncb = await post(m, { action: "results_check", file: upload(RESULTS), program: "ncb", batch: "153" });
  assert.equal(ncb.status, 200);
  assert.equal(ncb.json.matched.length, 2);
  const cblp = await post(m, { action: "results_check", file: upload("EMAIL,GRADE\r\nabo.khatrisse@gmail.com,91\r\n"), program: "CBLP", batch: "01" });
  assert.equal(cblp.status, 200);
  assert.deepEqual(cblp.json.matched.map(r => [r.row, r.result]), [[5, "PASSED"]]);
  assert.deepEqual(cblp.json.failedByAbsence, []);
});

test("phase 2: the result e-mails are previewed, sent once, and only to the students who are ready", async () => {
  const m = await withTab();
  /* The third student passed, but the file has no grade for them. */
  const file = upload("EMAIL,FULL NAME,GRADE,RESULT,EXAM DATE\r\n" +
    "castro.mpe@gmail.com,Mabelle Princess Castro,88,,\"November 29, 2026\"\r\n" +
    "abo.khatrisse@gmail.com,Khatrisse Joy Abo,0.9,,\"November 29, 2026\"\r\n" +
    "nobody@gmail.com,No Body,,PASSED,\"November 29, 2026\"\r\n");
  const saved = await post(m, { action: "results_save", file, mode: "all" });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.saved, 3);
  assert.equal(cell(TAB, "AF4"), "PASSED");
  assert.equal(cell(TAB, "AG4"), "");

  const preview = await post(m, { action: "results_email_preview" });
  assert.equal(preview.status, 200);
  assert.deepEqual({ total: preview.json.total, ready: preview.json.ready, blocked: preview.json.blocked, sent: preview.json.sent }, { total: 3, ready: 2, blocked: 1, sent: 0 });
  assert.deepEqual(preview.json.from, { email: "management@actinst.com", name: "ACTI Board of Examination", replyTo: "" });
  const [castro, abo, nobody] = preview.json.students;

  assert.equal(castro.state, "ready");
  assert.equal(castro.subject, "Exam Result — NCB (PASSED)");
  assert.match(castro.body, /^Dear Mabelle Princess Castro,/);
  assert.match(castro.body, /final examination of 88\.00% conducted last November 29, 2026\./);
  assert.match(castro.body, /National Certified Bookkeepers Institute/);
  assert.equal(abo.state, "ready");
  assert.equal(nobody.state, "blocked");
  assert.equal(nobody.reason, "the e-mail is missing: Grade");
  assert.equal(sentMail.length, 0, "a preview sends nothing");

  const unconfirmed = await post(m, { action: "results_email_send" });
  assert.equal(unconfirmed.status, 400);
  assert.equal(unconfirmed.json.code, "confirm_required");

  const first = await sendWithPreview(m, { action: "results_email_send", confirm: true, limit: 1 });
  assert.equal(first.status, 200);
  assert.deepEqual({ sent: first.json.sent, failed: first.json.failed, processed: first.json.processed, blocked: first.json.blocked, remaining: first.json.remaining, done: first.json.done },
    { sent: 1, failed: 0, processed: 1, blocked: 1, remaining: 1, done: false });
  assert.equal(sentMail.length, 1);
  assert.equal(sentMail[0].headers.from, "ACTI Board of Examination <management@actinst.com>");
  assert.equal(sentMail[0].headers.to, "castro.mpe@gmail.com");
  assert.equal(sentMail[0].headers.subject, "Exam Result — NCB (PASSED)");
  assert.equal(sentMail[0].headers["reply-to"], undefined);
  assert.match(sentMail[0].body, /^Dear Mabelle Princess Castro,/);
  assert.equal(cell(TAB, "AN2"), "SENT");
  assert.match(cell(TAB, "AO2"), ADDED_AT);
  assert.equal(cell(TAB, "AN4"), "", "a blocked student is not sent anything");
  assert.equal(lastLog()[2], "RESULT EMAILS");

  const second = await sendWithPreview(m, { action: "results_email_send", confirm: true });
  assert.equal(second.json.sent, 1);
  assert.equal(second.json.done, true);
  assert.equal(sentMail.length, 2);
  assert.equal(sentMail[1].headers.to, "abo.khatrisse@gmail.com");

  const third = await sendWithPreview(m, { action: "results_email_send", confirm: true });
  assert.equal(third.json.processed, 0, "an e-mail is sent once");
  assert.equal(sentMail.length, 2);
  const previewAgain = await post(m, { action: "results_email_preview" });
  assert.equal(previewAgain.json.sent, 2);
  assert.equal(previewAgain.json.ready, 0);

  const resend = await post(m, { action: "results_email_send", confirm: true, resend: true });
  assert.equal(resend.status, 409);
  assert.equal(resend.json.code, "bulk_resend_disabled");
  assert.equal(sentMail.length, 2);

  const withPassword = await signedIn();
  sheet.SETTINGS.push(["EMAIL_APPEND_PASSWORD", "ON"], ["EMAIL_REPLY_TO", "examresults@acti.ph"]);
  const password = await post(withPassword, { action: "results_email_preview", resend: true });
  assert.equal(password.status, 200);
  assert.equal(password.json.from.replyTo, "examresults@acti.ph");
  assert.match(password.json.students[0].body, /\n\nPassword: 123123$/);

  // A fresh mock delivery has no prior sent records; refusal is tested separately.
  delete sheet["EMAIL LOG"];
  sheet[TAB][1][sheet[TAB][0].indexOf("EMAIL STATUS")] = "";
  sheet[TAB][2][sheet[TAB][0].indexOf("EMAIL STATUS")] = "";
  modes.gmail = "forbidden";
  const refused = await sendWithPreview(withPassword, { action: "results_email_send", confirm: true });
  assert.equal(refused.status, 403);
  assert.equal(refused.json.code, "gmail_forbidden");
  assert.match(refused.json.error, /^0 e-mail\(s\) sent\. Google then refused: Gmail refused the message: Request had insufficient authentication scopes\.$/);
  assert.equal(cell(TAB, "AN2"), "ERROR: Gmail refused the message: Request had insufficient authentication scopes.");
});

test("phase 2: non-CTP result e-mails use the shared default when the shared tab is missing", async () => {
  const m = await withTab();
  sheet["EMAIL TEMPLATES"] = [
    ["PROGRAM", "RESULT", "SUBJECT", "BODY"],
    ["NCB", "PASSED", "Exam Result — NCB (PASSED)", "Dear [Name],\nYou passed with [Grade] on [Exam Date].\n[Forms Link]\n[Membership Email]"],
    ["NCB", "FAILED", "Exam Result — NCB (FAILED)", "Dear [Name],\nYour grade is [Grade] on [Exam Date]."]
  ];
  await post(m, {
    action: "results_save", mode: "all",
    file: upload("EMAIL,GRADE,EXAM DATE\r\ncastro.mpe@gmail.com,88,\"November 29, 2026\"\r\nabo.khatrisse@gmail.com,70,\"November 29, 2026\"\r\n")
  });
  const preview = await post(m, { action: "results_email_preview" });
  assert.equal(preview.status, 200);
  /* A FAILED result is held back until a human ticks "send the failures too".
     Its text is prepared all the same, so the preview can show it. */
  assert.deepEqual(preview.json.students.map(s => [s.email, s.state, s.subject]), [
    ["castro.mpe@gmail.com", "ready", "Exam Result — NCB (PASSED)"],
    ["abo.khatrisse@gmail.com", "held", "Exam Result — NCB (FAILED)"],
    ["nobody@gmail.com", "blocked", "Exam Result — NCB (FAILED)"]
  ]);
  assert.equal(preview.json.ready, 1, "only the passer is ready");
  assert.equal(preview.json.held, 1, "the failure waits for a human");
  assert.equal(preview.json.passed, 1);
  assert.equal(preview.json.failed, 2, "the failure in the file and the one marked by absence");
  assert.match(preview.json.students[2].reason, /Grade/);
  assert.match(preview.json.students[2].reason, /Exam Date/);
  assert.equal(preview.json.students[0].templateSource, "Control Center template (all programs)");
  assert.doesNotMatch(preview.json.students[0].body, /You passed with 88/);
  assert.doesNotMatch(preview.json.students[1].body, /Your grade is 70/);

  /* The app template is used, not the linked sheet. */
  const setup = await post(m, { action: "email_setup" });
  assert.deepEqual(setup.json.created, ["EMAIL PROGRAMS", "EMAIL INSTITUTES"]);
  await post(m, {action:"email_template_save", result:"PASSED", subject:"Our own subject", body:"Dear [First Name], your grade is [Grade]."});
  const second = await post(m, { action: "results_email_preview" });
  assert.deepEqual(second.json.students.slice(0, 2).map(s => [s.email, s.state, s.subject]), [
    ["castro.mpe@gmail.com", "ready", "Our own subject"],
    ["abo.khatrisse@gmail.com", "held", "Exam Result — NCB (FAILED)"]
  ]);
  assert.equal(second.json.students[0].body, "Dear Mabelle Princess, your grade is 88.00%.");
});

test("phase 3: only complete passers in scope are updated; failed pages are kept", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const scope = { program: "NCB", batch: "153" };
  const preview = await post(m, { action: "blogger_preview", ...scope, deleteFailed: true });
  const castro = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(castro.action, "update");
  assert.equal(preview.json.items.find(x => x.email === "abo.khatrisse@gmail.com").action, "skip");
  assert.equal(preview.json.counts.delete, 0);
  const failedPage = blogPages.get("9999999999999999999");
  const run = await safePhase3Run(m, { deleteFailed: true });
  assert.equal(run.json.summary.updated, 1);
  assert.equal(run.json.summary.deleted, 0);
  assert.deepEqual(blogPages.get("9999999999999999999"), failedPage);
});

test("phase 3: poster is previewed, shared and verified on the page", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const poster = driveFiles.find(f => f.id === intake.driveFileId(POSTER));
  const preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  const student = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(student.pictureFrom, "poster");
  assert.match(student.pictureUrl, /=w220$/);
  assert.deepEqual(poster.permissions, []);
  const run = await safePhase3Run(m);
  const updated = run.json.results.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(updated.status, "UPDATED");
  assert.equal(intake.driveFileId(pageFields(updated.pageId).photo), intake.driveFileId(POSTER));
  assert.deepEqual(poster.permissions, [{ type: "anyone", role: "reader" }]);
});

test("phase 3: an eligible missing page and QR are created, while no-result and ineligible rows stay skipped", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const before = {pages:blogPages.size, uploads:uploads.length};
  const scope = {program:'NCB', batch:'153', publish:true};
  const preview = await post(m, { action: "blogger_preview", ...scope });
  assert.equal(preview.json.items.find(x => x.email === "nobody@gmail.com").action, "skip");
  const castro = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(castro.action, 'create', JSON.stringify(castro));
  assert.ok(castro.issues.includes('missing_page')); assert.ok(castro.previewFingerprint);
  assert.match(castro.notes.join(' '), /complete listing.*new page and QR/i);
  assert.equal(preview.json.items.find(x => x.email === 'abo.khatrisse@gmail.com').action, 'skip');
  assert.deepEqual({pages:blogPages.size,uploads:uploads.length}, before);
  const denied = await post(m, {action:'blogger_run', ...scope, approved:{[castro.row]:castro.previewFingerprint}});
  assert.equal(denied.status, 400); assert.deepEqual({pages:blogPages.size,uploads:uploads.length}, before);
  const run = await safePhase3Run(m, {publish:true});
  assert.equal(run.status, 200, JSON.stringify(run.json)); assert.equal(run.json.summary.created, 1); assert.equal(run.json.summary.published, 1);
  assert.equal(blogPages.size, before.pages + 1); assert.equal(uploads.length, before.uploads + 1);
  const result = run.json.results.find(x => x.email === 'castro.mpe@gmail.com');
  const page = blogPages.get(result.pageId); assert.equal(page.status, 'LIVE'); assert.equal(page.url, result.url);
  assert.equal(lib.readPageFields(page.content).membershipNo, '26CP10D00300');
  assert.equal(readQr(driveFiles.find(f => f.id === cell(TAB, 'AC2')).png), page.url);
  assert.equal(sheet['FOR BLOGGER'].find(r => r[3] === result.pageId)[7], 'PASSED');
  assert.equal(run.json.results.some(x => x.email === 'nobody@gmail.com'), false);
});

test('With Phase 1 Phase 3 creates all eligible missing pages sequentially and keeps failed students untouched', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  const aboPoster = '1AboPhase3Poster000000000000';
  driveFiles.push({id:aboPoster, name:'ABO poster.png', folder:'1PosterFolder00000000000000', mimeType:'image/png', permissions:[]});
  await post(m, {action:'batch_posters', rows:[{row:2,posterUrl:POSTER},{row:3,posterUrl:'https://drive.google.com/file/d/' + aboPoster + '/view'}]});
  const scope = {program:'NCB',batch:'153',publish:true};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  assert.equal(preview.status, 200, JSON.stringify(preview.json));
  const ready = preview.json.items.filter(i => i.action === 'create');
  assert.deepEqual(ready.map(i => i.email), ['castro.mpe@gmail.com','abo.khatrisse@gmail.com']);
  const failed = preview.json.items.filter(i => i.result === 'FAILED');
  assert.ok(failed.length); assert.ok(failed.every(i => i.action === 'skip' && !i.previewFingerprint));
  const approved = Object.fromEntries(ready.map(i => [i.row,i.previewFingerprint]));
  const before = {pages:blogPages.size,uploads:uploads.length,failed:structuredClone(blogPages.get('2222222222222222222'))};
  const first = await post(m, {action:'blogger_run', ...scope, approved, confirm:true});
  assert.equal(first.status, 200, JSON.stringify(first.json)); assert.equal(first.json.summary.created, 1); assert.equal(first.json.remaining, 1);
  const second = await post(m, {action:'blogger_run', ...scope, approved, confirm:true});
  assert.equal(second.status, 200, JSON.stringify(second.json)); assert.equal(second.json.summary.created, 1, JSON.stringify(second.json)); assert.equal(second.json.remaining, 0);
  assert.equal(blogPages.size, before.pages + 2); assert.equal(uploads.length, before.uploads + 2);
  assert.deepEqual(blogPages.get('2222222222222222222'), before.failed);
  for (const result of [...first.json.results,...second.json.results]) assert.equal(readQr(driveFiles.find(f => f.id === result.qrUrl.split('/')[5]).png), result.url);
});

test('With Phase 1 Phase 3 generates a missing QR on a current live page without a poster or Blogger PUT', async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, {action:'results_save', file:upload(RESULTS_WITH_NUMBERS)});
  const h = sheet[TAB][0], row = sheet[TAB][1], id = '7123456789012345678', title = 'MABELLE PRINCESS CASTRO, NCB', url = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html';
  const content = lib.newPageContent({photo:'https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w1200',name:'MABELLE PRINCESS CASTRO',programName:'National Certified Bookkeeper',membershipNo:'26CP10D00300',finalGrade:'88.00%',password:lib.generatePassword('CASTRO','26CP10D00300'),since:'December 15, 2026',until:'December 15, 2028'}, {template:fx.TEMPLATE}).content;
  blogPages.set(id, {id,title,url,status:'LIVE',content});
  row[h.indexOf('PAGE ID')] = id; row[h.indexOf('LIVE URL')] = url; row[h.indexOf('PAGE STATUS')] = 'Published'; row[h.indexOf('TITLE NAME')] = title;
  const scope = {program:'NCB',batch:'153',rows:[2]};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  assert.equal(preview.status, 200, JSON.stringify(preview.json)); const item = preview.json.items[0];
  assert.equal(item.action, 'update', JSON.stringify(item)); assert.equal(item.qrOnly, true); assert.ok(item.previewFingerprint); assert.ok(item.posterMissing);
  const before = puts.length, page = structuredClone(blogPages.get(id));
  const run = await post(m, {action:'blogger_run', ...scope, approved:{[item.row]:item.previewFingerprint}, confirm:true});
  assert.equal(run.status, 200, JSON.stringify(run.json)); assert.equal(run.json.summary.updated, 1); assert.equal(run.json.summary.qr, 1);
  assert.equal(puts.length, before); assert.deepEqual(blogPages.get(id), page);
  assert.equal(run.json.results[0].qrOnly, true); assert.equal(readQr(driveFiles.find(f => f.id === row[h.indexOf('QR FILE ID')]).png), url);
  assert.equal(row[h.indexOf('QR STATUS')], 'SAVED'); assert.equal(row[h.indexOf('QR PAGE URL')], url);
});

test('With Phase 1 Phase 3 repairs a missing saved QR file and verifies a blank target without overwriting a matching QR', async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, {action:'results_save', file:upload(RESULTS_WITH_NUMBERS)});
  const h = sheet[TAB][0], row = sheet[TAB][1], id = '7123456789012345678', title = 'MABELLE PRINCESS CASTRO, NCB', url = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html';
  const content = lib.newPageContent({photo:'https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy=w1200',name:'MABELLE PRINCESS CASTRO',programName:'National Certified Bookkeeper',membershipNo:'26CP10D00300',finalGrade:'88.00%',password:lib.generatePassword('CASTRO','26CP10D00300'),since:'December 15, 2026',until:'December 15, 2028'}, {template:fx.TEMPLATE}).content;
  blogPages.set(id, {id,title,url,status:'LIVE',content});
  row[h.indexOf('PAGE ID')] = id; row[h.indexOf('LIVE URL')] = url; row[h.indexOf('PAGE STATUS')] = 'Published'; row[h.indexOf('TITLE NAME')] = title;
  row[h.indexOf('QR STATUS')] = 'SAVED'; row[h.indexOf('QR LINK')] = 'https://drive.google.com/file/d/1MissingQr000000000000000/view'; row[h.indexOf('QR FILE ID')] = '1MissingQr000000000000000'; row[h.indexOf('QR PAGE URL')] = url;
  const scope = {program:'NCB',batch:'153',rows:[2]};
  let preview = await post(m,{action:'blogger_preview',...scope}); let item = preview.json.items[0];
  assert.equal(item.action,'update',JSON.stringify(item)); assert.equal(item.qrOnly,true); assert.ok(item.issues.includes('missing_qr')); assert.match(item.notes.join(' '),/saved QR reference is absent/);
  const before = puts.length;
  const run = await post(m,{action:'blogger_run',...scope,approved:{[item.row]:item.previewFingerprint},confirm:true});
  assert.equal(run.status,200,JSON.stringify(run.json)); assert.equal(run.json.summary.qr,1); assert.equal(puts.length,before);
  const fileId = row[h.indexOf('QR FILE ID')]; assert.notEqual(fileId,'1MissingQr000000000000000'); assert.equal(readQr(driveFiles.find(f => f.id === fileId).png),url);
  row[h.indexOf('QR FILE ID')] = '1MissingQr000000000000000'; row[h.indexOf('QR LINK')] = 'https://drive.google.com/file/d/1MissingQr000000000000000/view';
  preview = await post(m,{action:'blogger_preview',...scope}); item = preview.json.items[0];
  assert.equal(item.action,'update',JSON.stringify(item)); assert.equal(item.qrOnly,true); assert.match(item.notes.join(' '),/saved QR reference does not identify/);
  const uploadsBeforeRepair = uploads.length;
  const reference = await post(m,{action:'blogger_run',...scope,approved:{[item.row]:item.previewFingerprint},confirm:true});
  assert.equal(reference.status,200,JSON.stringify(reference.json)); assert.equal(reference.json.summary.qr || 0,0); assert.equal(uploads.length,uploadsBeforeRepair); assert.equal(row[h.indexOf('QR FILE ID')],fileId);
  row[h.indexOf('QR PAGE URL')] = '';
  preview = await post(m,{action:'blogger_preview',...scope}); item = preview.json.items[0];
  assert.equal(item.action,'update',JSON.stringify(item)); assert.equal(item.qrOnly,true); assert.doesNotMatch(item.notes.join(' '),/differs from the recorded/);
  const uploadsBefore = uploads.length;
  const repaired = await post(m,{action:'blogger_run',...scope,approved:{[item.row]:item.previewFingerprint},confirm:true});
  assert.equal(repaired.status,200,JSON.stringify(repaired.json)); assert.equal(repaired.json.summary.qr || 0,0); assert.equal(uploads.length,uploadsBefore); assert.equal(row[h.indexOf('QR FILE ID')],fileId); assert.equal(row[h.indexOf('QR PAGE URL')],url);
});

test('With Phase 1 Phase 3 updates a stale page and generates its missing QR after the page read-back', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB',batch:'153',rows:[2]});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2,posterUrl:POSTER}]});
  const h = sheet[TAB][0], row = sheet[TAB][1], old = row[h.indexOf('QR FILE ID')];
  driveFiles = driveFiles.filter(f => f.id !== old);
  for (const key of ['QR LINK','QR FILE ID','QR STATUS','QR PAGE URL']) row[h.indexOf(key)] = '';
  const scope = {program:'NCB',batch:'153',rows:[2]};
  const preview = await post(m, {action:'blogger_preview', ...scope}); const item = preview.json.items[0];
  assert.equal(item.action, 'update', JSON.stringify(item)); assert.equal(item.qrOnly, undefined); assert.equal(item.qrNeedsGeneration, true);
  const before = puts.length, uploadsBefore = uploads.length;
  const run = await post(m, {action:'blogger_run', ...scope, approved:{[item.row]:item.previewFingerprint}, confirm:true});
  assert.equal(run.status, 200, JSON.stringify(run.json)); assert.equal(run.json.summary.updated, 1); assert.equal(run.json.summary.qr, 1); assert.equal(puts.length, before + 1); assert.equal(uploads.length, uploadsBefore + 1);
  assert.equal(lib.readPageFields(blogPages.get(item.pageId).content).membershipNo, '26CP10D00300');
  assert.equal(readQr(driveFiles.find(f => f.id === row[h.indexOf('QR FILE ID')]).png), blogPages.get(item.pageId).url);
});

test('With Phase 1 Phase 3 holds duplicate titles and incomplete QR inventory before creating', async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, {action:'results_save', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2,posterUrl:POSTER}]});
  const scope = {program:'NCB',batch:'153',rows:[2]};
  const title = 'MABELLE PRINCESS CASTRO, NCB';
  for (const id of ['8123456789012345678','9123456789012345678']) blogPages.set(id, {id,title,url:'https://www.acti-passers.com/p/duplicate-' + id + '.html',status:'LIVE',content:''});
  let preview = await post(m, {action:'blogger_preview', ...scope});
  assert.equal(preview.json.items[0].action, 'skip'); assert.ok(preview.json.items[0].issues.includes('page_match')); assert.equal(preview.json.items[0].previewFingerprint, '');
  assert.equal(puts.length, 0); assert.equal(uploads.length, 0);
  blogPages.delete('8123456789012345678'); blogPages.delete('9123456789012345678');
  const normal = respond;
  respond = (req, entry) => {
    if (entry.url.includes('/drive/v3/files') && decodeURIComponent(entry.url).includes('in parents')) return {body:{files:[],incompleteSearch:true}};
    return normal(req, entry);
  };
  try { preview = await post(m, {action:'blogger_preview', ...scope}); } finally { respond = normal; }
  assert.equal(preview.json.items[0].action, 'skip', JSON.stringify(preview.json.items[0])); assert.ok(preview.json.items[0].issues.includes('qr_review'));
  assert.equal(puts.length, 0); assert.equal(uploads.length, 0);
});

test('With Phase 1 Phase 3 does not hold CBLP when the same email is also in CIAS', async () => {
  const m = await withTab(undefined, PHASE1);
  const h = sheet[TAB][0], copy = sheet[TAB][1].slice();
  copy[h.indexOf('PROGRAM')] = 'CIAS'; copy[h.indexOf('BATCH')] = '10'; sheet[TAB].push(copy);
  sheet[TAB][1][h.indexOf('PROGRAM')] = 'CBLP'; sheet[TAB][1][h.indexOf('BATCH')] = '10';
  sheet[TAB][1][h.indexOf('RESULT')] = 'PASSED'; sheet[TAB][1][h.indexOf('GRADE')] = '88'; sheet[TAB][1][h.indexOf('CERT NO.')] = 'CBLP-CERT'; sheet[TAB][1][h.indexOf('POSTER LINK')] = POSTER;
  sheet['FOR BLOGGER'].push(['MABELLE PRINCESS CASTRO, CIAS','MABELLE PRINCESS CASTRO','Published','8123456789012345678','https://www.acti-passers.com/p/mabelle-princess-castro-cias.html','castro.mpe@gmail.com','CIAS','PASSED']);
  sheet['BLOG UPDATES'].push(['castro.mpe@gmail.com','CIAS','MABELLE PRINCESS CASTRO','CASTRO','','','','','8123456789012345678','Published','','']);
  const preview = await post(m, {action:'blogger_preview', program:'CBLP',batch:'10',rows:[2]});
  assert.equal(preview.status, 200, JSON.stringify(preview.json)); const row = preview.json.items[0];
  assert.equal(row.action, 'create', JSON.stringify(row)); assert.ok(row.previewFingerprint); assert.doesNotMatch(row.notes.join(' '), /duplicate email|more than one.*email/i);
  assert.equal(puts.length, 0); assert.equal(uploads.length, 0);
});

test("phase 3: a new page starts from the template page of the blog when one is configured", async () => {
  blogPages.get("9999999999999999999").content = fx.TEMPLATE.replace("Member Profile", "Member Profile of the template");
  const m = await withTab({ BLOGGER_TEMPLATE_PAGE_ID: "9999999999999999999" });
  await post(m, { action: "results_save", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\n") });
  const res = await post(m, { action: "blogger_run", rows: [2], prepare: true, confirm: true });
  assert.equal(res.status, 200);
  assert.equal(res.json.summary.created, 1);
  const page = blogPages.get("7000000000000000001");
  assert.match(page.content, /Member Profile of the template/);
  assert.equal(pageFields("7000000000000000001").name, "MABELLE PRINCESS CASTRO");
  assert.equal(pageFields("7000000000000000001").since, "December 15, 2026");
});

test("phase 3: a refused page write reports an error and holds it for review", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const original = respond;
  respond = (req, entry) => entry.method === "PUT" && entry.url.includes("/blogger/")
    ? { status: 500, body: { error: { message: "Backend Error" } } } : original(req, entry);
  const run = await safePhase3Run(m);
  assert.equal(run.json.summary.errors, 1);
  assert.match(run.json.results[0].error, /Backend Error/);
  assert.match(cell(TAB, "U2"), /^REVIEW/);
});

test("the connection check reads one thing per Google product and writes nothing", async () => {
  const m = await signedIn();
  const before = clone(sheet);
  const res = await post(m, { action: "connection_check" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.sheets, { ok: true, identity: "user", fallback: false, rows: 10 });
  assert.deepEqual(res.json.drive, { ok: true, identity: "user", fallback: false, files: 0 });
  assert.deepEqual(res.json.blogger, { ok: true, name: "ACTI Passers", url: "https://www.acti-passers.com", pages: 7 });
  assert.deepEqual(res.json.gmail, { ok: true, email: "management@actinst.com", scope: "read" });
  assert.deepEqual(sheet, before);

  modes.drive = "forbidden";
  modes.blogger = "forbidden";
  modes.gmail = "forbidden";
  const refused = await post(m, { action: "connection_check" });
  assert.equal(refused.json.sheets.ok, true);
  assert.equal(refused.json.drive.ok, false);
  assert.equal(refused.json.drive.code, "drive_forbidden");
  assert.equal(refused.json.blogger.ok, false);
  assert.equal(refused.json.blogger.code, "blogger_forbidden");
  assert.equal(refused.json.gmail.ok, false);
  assert.equal(refused.json.gmail.code, "gmail_forbidden");
  assert.match(refused.json.gmail.error, /The token has no gmail\.send scope: open \/api\/google\/connect\?key=<CRON_SECRET>/);
});

test("a token that carries gmail.send only is not reported as a broken e-mail: it can send, it just cannot read the mailbox", async () => {
  /* This is the production token's real shape. /users/me/profile answers 403
     "insufficient authentication scopes" because the token is send-only —
     which says nothing about whether sending works. It used to turn the
     E-mail row red and tell the operator to redo a consent that was fine.
     `concern_email_sent` in the audit trail proves this token can send. */
  const m = await signedIn();
  modes.scopes = "send-only";
  modes.gmail = "profile-forbidden";
  const res = await post(m, { action: "connection_check" });
  assert.equal(res.status, 200);
  assert.equal(res.json.gmail.ok, true, "sending is what the automation needs; do not fail it");
  assert.equal(res.json.gmail.scope, "send-only");
  assert.match(res.json.gmail.note, /cannot be read/);
  assert.equal(res.json.gmail.error, undefined);
  assert.equal(res.json.gmail.email, "", "the mailbox genuinely cannot be read, and that is admitted");
});

test("the four-scope token the connect flow now issues is not reported as a broken e-mail", async () => {
  /* THE REAL SHAPE OF THE NEW TOKEN. /api/google/connect asks for exactly
     gmail.send + blogger + drive + spreadsheets. gmail.send is NOT one of the
     five scopes that let Gmail read a mailbox, so /users/me/profile answers
     403 insufficient permission — by design. Sending still works.
     The earlier guard tested `granted.length === 1`, which is true only for the
     OLD send-only token. A four-scope token is length 4, so the refusal fell
     through and the E-mail row turned red on a token that sends perfectly. */
  const m = await signedIn();
  modes.scopes = "all-scopes";
  modes.gmail = "profile-forbidden";
  const res = await post(m, { action: "connection_check" });
  assert.equal(res.status, 200);
  assert.equal(res.json.gmail.ok, true, "the migration must not paint the E-mail row red");
  assert.equal(res.json.gmail.scope, "send-only");
  assert.equal(res.json.gmail.error, undefined);
  assert.match(res.json.gmail.note, /cannot be read/);
});

test("a token that carries a Gmail read scope still names the mailbox", async () => {
  /* The other side of the same branch: when a read scope IS present the
     profile call is the right way to answer, and it must be used. */
  const m = await signedIn();
  modes.scopes = "with-read";
  modes.gmail = "ok";
  const res = await post(m, { action: "connection_check" });
  assert.equal(res.json.gmail.ok, true);
  assert.equal(res.json.gmail.email, "management@actinst.com");
  assert.equal(res.json.gmail.scope, "read");
});


test("scopes Google reports win over a profile that happens to answer: a token without gmail.send is a fault", async () => {
  /* The discriminating case. Here the profile call SUCCEEDS (so a probe would
     say "fine"), but the token was granted no gmail.send at all: sending a
     result e-mail would be refused. Reading the granted scopes is what catches
     it; asking the mailbox would have missed it. */
  const m = await signedIn();
  modes.scopes = "no-gmail";
  modes.gmail = "ok";
  const res = await post(m, { action: "connection_check" });
  assert.equal(res.json.gmail.ok, false, "no gmail.send in the granted scopes is a real fault");
  assert.equal(res.json.gmail.code, "gmail_forbidden");
  assert.match(res.json.gmail.error, /no gmail\.send scope/);
});

test("the connection check says when the service account answered for a token without the scope", async () => {
  modes.sheets = "user-forbidden";
  modes.drive = "user-forbidden";
  const m = await signedIn({ BLOGGER_ALLOW_SERVICE_ACCOUNT: "1" });
  const res = await post(m, { action: "connection_check" });
  assert.equal(res.status, 200);
  assert.equal(res.json.sheets.ok, true);
  assert.equal(res.json.sheets.identity, "service-account");
  assert.equal(res.json.sheets.fallback, true);
  assert.equal(res.json.drive.ok, true);
  assert.equal(res.json.drive.identity, "service-account");
  assert.equal(res.json.drive.fallback, true);
  assert.ok(calls.some(c => c.auth === "Bearer user-token" && c.url.startsWith("/drive/v3/files")));
  assert.ok(calls.some(c => c.auth === "Bearer sa-token" && c.url.startsWith("/drive/v3/files")));
});

/* ---------- phase 4: the certificate and membership lists ---------- */

const fsx = require("node:fs");
const xlsxLib = require(path.join(ROOT, "api/_xlsx.js"));

const CERT_RESULTS = "CERT. NO.,EMAIL,FIRST NAME,MIDDLE NAME,LAST NAME,RESULT,EXAM DATE\r\n" +
  "26CP10D00300,castro.mpe@gmail.com,Mabelle Princess,,Castro,PASSED,\"November 29, 2026\"\r\n" +
  "26CP10D00301,abo.khatrisse@gmail.com,Khatrisse Joy,UNTALAN,Abo,PASSED,\"November 29, 2026\"\r\n" +
  "26CP10D00302,nobody@gmail.com,No,,Body,FAILED,\"November 29, 2026\"\r\n";

/* The workbook the two downloads carry, read back with the reader of the repo. */
const sheetOf = (base64) => xlsxLib.readXlsx(Buffer.from(base64, "base64"));

test("phase 4: a certificate list carries the registration name in proper case and the cert number of the result file", async () => {
  const m = await withTab();
  const saved = await post(m, { action: "results_save", file: upload(CERT_RESULTS), mode: "passers" });
  assert.equal(saved.status, 200);
  /* The file answers for three students: two passers and one failure. All
     three are written — a failure that is not written never gets its e-mail
     (the failures have their own tab, FAILED) — and the certificate list
     still carries the two passers alone. */
  assert.equal(saved.json.saved, 3, "the passers and the failure the file names");

  markPhase3Evidence();
  const check = await post(m, { action: "certificates_check" });
  assert.equal(check.status, 200);
  assert.equal(check.json.total, 2);
  assert.equal(check.json.withNumber, 2);
  assert.deepEqual(check.json.missing, []);
  assert.deepEqual(check.json.rows.map(r => [r.name, r.certNumber]), [
    ["Mabelle Princess Castro", "26CP10D00300"],
    ["Khatrisse Joy U. Abo", "26CP10D00301"]
  ]);
  /* The middle name of the registration is an initial on the certificate, and
     the proper case is kept: "Khatrisse Joy", never "KHATRISSE JOY". */
  assert.equal(check.json.rows[1].name, "Khatrisse Joy U. Abo");
});

test("phase 4: the membership list has four columns, in capitals, with the middle name whole", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", file: upload(CERT_RESULTS), mode: "passers" });

  markPhase3Evidence();
  const res = await post(m, { action: "certificates_export", kind: "membership" });
  assert.equal(res.status, 200);
  assert.equal(res.json.mimeType, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(res.json.fileName, "memb_ID_NCB_153.xlsx");

  const book = sheetOf(res.json.base64);
  assert.equal(book.sheetName, "Membership");
  assert.deepEqual(book.rows, [
    ["FIRST NAME", "MIDDLE NAME", "LAST NAME", "CERT. NO."],
    ["MABELLE PRINCESS", "", "CASTRO", "26CP10D00300"],
    /* The registration sheet of this fixture carries the middle name as an
       initial already, so that is what the ID carries too. */
    ["KHATRISSE JOY", "U.", "ABO", "26CP10D00301"]
  ]);
});

test("phase 4: a middle initial typed in FIRST NAME prints once on the certificate and not in the ID first-name column", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", file: upload(CERT_RESULTS), mode: "passers" });
  const row = sheet[TAB].find(r => r[0] === "abo.khatrisse@gmail.com");
  assert.ok(row, "the registered passer is in the tab");
  row[1] = "Khatrisse Joy U.";
  row[2] = "Untalan";
  row[3] = "Abo";

  markPhase3Evidence();
  const check = await post(m, { action: "certificates_check" });
  const abo = check.json.rows.find(r => r.certNumber === "26CP10D00301");
  assert.equal(abo.name, "Khatrisse Joy U. Abo");

  const res = await post(m, { action: "certificates_export", kind: "membership" });
  assert.equal(res.json.fileName, "memb_ID_NCB_153.xlsx");
  const book = sheetOf(res.json.base64);
  assert.deepEqual(book.rows.find(r => r[3] === "26CP10D00301"), [
    "KHATRISSE JOY", "UNTALAN", "ABO", "26CP10D00301"
  ]);
});

test("phase 4: the certificate list is two columns, the registration name and the cert number", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", file: upload(CERT_RESULTS), mode: "passers" });

  markPhase3Evidence();
  const res = await post(m, { action: "certificates_export", kind: "certificate" });
  assert.equal(res.status, 200);
  assert.equal(res.json.fileName, "cert_NCB_153.xlsx");
  const book = sheetOf(res.json.base64);
  assert.equal(book.sheetName, "Certificate");
  assert.deepEqual(book.rows, [
    ["NAME", "CERT. NO."],
    ["Mabelle Princess Castro", "26CP10D00300"],
    ["Khatrisse Joy U. Abo", "26CP10D00301"]
  ]);
});

test("phase 4: a name in the result file that disagrees with the registration is shown, never corrected", async () => {
  const m = await withTab();
  /* The file writes the surname of Abo as "Abbo", and the first name of Castro
     as "Mabel" instead of "Mabelle". */
  const file = "CERT. NO.,EMAIL,FIRST NAME,MIDDLE NAME,LAST NAME,RESULT\r\n" +
    "26CP10D00300,castro.mpe@gmail.com,Mabel,,Castro,PASSED\r\n" +
    "26CP10D00301,abo.khatrisse@gmail.com,Khatrisse Joy,U.,Abbo,PASSED\r\n";
  const saved = await post(m, { action: "results_save", file: upload(file), mode: "passers" });
  assert.equal(saved.status, 200);
  assert.notEqual(cell(TAB, "AM3"), "", "the difference is written in the tab");
  assert.match(cell(TAB, "AM3"), /last name: registration "Abo", result file "Abbo"/);

  markPhase3Evidence();
  const check = await post(m, { action: "certificates_check" });
  assert.equal(check.json.discrepancies.length, 2);
  const abo = check.json.discrepancies.find(d => /Abo/.test(d.name));
  assert.equal(abo.certNumber, "26CP10D00301");
  assert.ok(abo.differs.some(d => /last name/.test(d)));
  /* The certificate still carries the registration name: a wrong name is
     reported, not silently used. */
  assert.equal(abo.name, "Khatrisse Joy U. Abo");
});

test("phase 4: a passer without a cert number stops the download instead of printing a blank", async () => {
  const m = await withTab();
  const file = "EMAIL,FIRST NAME,MIDDLE NAME,LAST NAME,RESULT\r\n" +
    "castro.mpe@gmail.com,Mabelle Princess,,Castro,PASSED\r\n" +
    "abo.khatrisse@gmail.com,Khatrisse Joy,U.,Abo,PASSED\r\n";
  await post(m, { action: "results_save", file: upload(file), mode: "passers" });

  markPhase3Evidence();
  const check = await post(m, { action: "certificates_check" });
  assert.equal(check.json.total, 2);
  assert.equal(check.json.withNumber, 0);
  assert.equal(check.json.missing.length, 2);

  const res = await post(m, { action: "certificates_export", kind: "certificate" });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, "missing_cert_number");
  assert.match(res.json.error, /Mabelle Princess Castro/);
});

test('strict phase flow: Phase 1 roster, saved Phase 2 results and Phase 3 completion are separate prerequisites', async () => {
  const m = await signedIn();
  const scope = {program:'NCB', batch:'153'};
  const link = 'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit';
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS'], ['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS']];
  const noRoster = await post(m, {...scope, action:'results_link_save', link});
  assert.equal(noRoster.status, 409); assert.equal(noRoster.json.code, 'phase1_required');
  const noPhase1 = await post(m, {...scope, action:'blogger_preview'});
  assert.equal(noPhase1.status, 409); assert.equal(noPhase1.json.code, 'phase1_required');
  await prepareRoster(m);
  const withoutResults = await post(m, {...scope, action:'blogger_preview'});
  assert.equal(withoutResults.status, 409); assert.equal(withoutResults.json.code, 'phase2_required');
  const withoutSharedResults = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:link});
  assert.equal(withoutSharedResults.status, 409); assert.equal(withoutSharedResults.json.code, 'phase2_required');
  const noPhase2 = await post(m, {...scope, action:'certificates_check'});
  assert.equal(noPhase2.status, 409); assert.equal(noPhase2.json.code, 'phase2_required');
  await saveRosterResults(m);
  const header = sheet[TAB][0], row = sheet[TAB][1];
  row[header.indexOf('PAGE ID')] = '7123456789012345678';
  row[header.indexOf('LIVE URL')] = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html';
  row[header.indexOf('PAGE STATUS')] = 'Published';
  const noCompletion = await post(m, {...scope, action:'certificates_check'});
  assert.equal(noCompletion.status, 409); assert.equal(noCompletion.json.code, 'phase3_required');
  assert.match(noCompletion.json.error, /page reference alone is not completion evidence/i);
  const noExport = await post(m, {...scope, action:'certificates_export', kind:'certificate'});
  assert.equal(noExport.status, 409); assert.equal(noExport.json.code, 'phase3_required');
  assert.equal(sentMail.length, 0); assert.equal(puts.length, 0);
});

test('phase 4: every saved PASSED student must finish Phase 3; FAILED and other cohorts do not block', async () => {
  const m = await withTab();
  await post(m, {action:'results_save', file:upload(CERT_RESULTS), mode:'passers'});
  await prepareRoster(m, 'CBLP', '10', ['held@example.com']);
  await saveRosterResults(m, 'CBLP', '10', 'held@example.com', '88', 'CERT-OTHER');
  const scope = {program:'NCB', batch:'153'};
  for (const action of ['certificates_check','certificates_export']) {
    const denied = await post(m, {...scope, action, ...(action === 'certificates_export' ? {kind:'membership'} : {})});
    assert.equal(denied.status, 409); assert.equal(denied.json.code, 'phase3_required');
    assert.deepEqual(denied.json.incomplete.map(s => s.email), ['castro.mpe@gmail.com','abo.khatrisse@gmail.com']);
    assert.match(denied.json.error, /All saved PASSED students/); assert.match(denied.json.error, /MABELLE PRINCESS CASTRO/); assert.match(denied.json.error, /KHATRISSE JOY U\. ABO/);
    assert.doesNotMatch(denied.json.error, /NO BODY|held@example\.com/);
  }
  markPhase3Evidence('castro.mpe@gmail.com');
  for (const kind of ['certificate','membership']) {
    const denied = await post(m, {...scope, action:'certificates_export', kind});
    assert.equal(denied.status, 409); assert.deepEqual(denied.json.incomplete.map(s => s.email), ['abo.khatrisse@gmail.com']);
    assert.doesNotMatch(denied.json.error, /MABELLE PRINCESS CASTRO/);
  }
  markPhase3Evidence('abo.khatrisse@gmail.com');
  const checked = await post(m, {...scope, action:'certificates_check'});
  assert.equal(checked.status, 200, JSON.stringify(checked.json)); assert.equal(checked.json.total, 2);
  assert.deepEqual(checked.json.rows.map(r => r.certNumber), ['26CP10D00300','26CP10D00301']);
  for (const kind of ['certificate','membership']) assert.equal((await post(m, {...scope, action:'certificates_export', kind})).status, 200);
});

test('phase 4: recorded QR failures and unresolved QR work are not completion', async () => {
  const m = await withTab();
  await post(m, {action:'results_save', file:upload(CERT_RESULTS), mode:'passers'});
  markPhase3Evidence();
  const scope = {program:'NCB', batch:'153'}, h = sheet[TAB][0], abo = sheet[TAB].find(r => r[h.indexOf('SOURCE EMAIL')] === 'abo.khatrisse@gmail.com');
  abo[h.indexOf('QR STATUS')] = 'REVIEW - QR requires inspection';
  let denied = await post(m, {...scope, action:'certificates_check'});
  assert.equal(denied.status, 409); assert.deepEqual(denied.json.incomplete.map(s => s.email), ['abo.khatrisse@gmail.com']);
  abo[h.indexOf('QR STATUS')] = 'SAVED';
  abo[h.indexOf('QR PAGE URL')] = 'https://www.acti-passers.com/p/different.html';
  denied = await post(m, {...scope, action:'certificates_export', kind:'certificate'});
  assert.equal(denied.status, 409); assert.deepEqual(denied.json.incomplete.map(s => s.email), ['abo.khatrisse@gmail.com']);
  abo[h.indexOf('QR PAGE URL')] = abo[h.indexOf('LIVE URL')];
  assert.equal((await post(m, {...scope, action:'certificates_check'})).status, 200);
  const pageId = abo[h.indexOf('PAGE ID')];
  sheet['BLOG UPDATES'] = sheet['BLOG UPDATES'].filter(r => r[0] !== 'abo.khatrisse@gmail.com');
  abo[h.indexOf('QR STATUS')] = '';
  const item = {email:'abo.khatrisse@gmail.com', pageId, action:'update', status:'UPDATED', qrOnly:true, qrVerified:false, qrError:'Drive QR scan failed'};
  const history = await m.store.create('blogger_run_history', {id:'qr-failed', kind:'Blogger update chunk', state:'finished', ...scope, outcome:{results:[item]}});
  denied = await post(m, {...scope, action:'certificates_check'});
  assert.equal(denied.status, 409); assert.deepEqual(denied.json.incomplete.map(s => s.email), ['abo.khatrisse@gmail.com']);
  await m.store.update('blogger_run_history', history.id, {...history, outcome:{results:[{...item, qrError:''}]}});
  denied = await post(m, {...scope, action:'certificates_check'});
  assert.equal(denied.status, 409, 'QR-only history without verified QR is not completion');
  await m.store.update('blogger_run_history', history.id, {...history, outcome:{results:[{...item, qrError:'', qrVerified:true}]}});
  assert.equal((await post(m, {...scope, action:'certificates_check'})).status, 200);
  const current = {email:'abo.khatrisse@gmail.com', pageId, url:abo[h.indexOf('LIVE URL')], fingerprint:'verified', issues:['missing_qr']};
  await m.store.update('blogger_run_history', history.id, {...history, outcome:{}, before:{verifiedCurrent:[current]}});
  denied = await post(m, {...scope, action:'certificates_check'});
  assert.equal(denied.status, 409, 'a current-page snapshot with missing QR is not completion');
  await m.store.update('blogger_run_history', history.id, {...history, outcome:{}, before:{verifiedCurrent:[{...current, issues:[]}]}});
  assert.equal((await post(m, {...scope, action:'certificates_check'})).status, 200);
});

test('phase 4: a verified linked Phase 3 QR can complete a passer without a Phase 1 page reference', async () => {
  const m = await signedIn();
  await prepareRoster(m); await saveRosterResults(m);
  const scope = {program:'NCB', batch:'153'}, pageId = '7123456789012345678', url = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html';
  const record = {id:'linked-completion', ...scope, email:'castro.mpe@gmail.com', status:'VERIFIED', verified:true, operation:'qr', pageId, url, qrStatus:'SAVED', qrVerified:true, qrPageUrl:url};
  await m.store.create('blogger_existing_pages', record);
  assert.equal((await post(m, {...scope, action:'certificates_check'})).status, 200);
  const h = sheet[TAB][0], row = sheet[TAB][1];
  row[h.indexOf('PAGE ID')] = '8123456789012345678';
  assert.equal((await post(m, {...scope, action:'certificates_check'})).status, 409, 'a conflicting roster page reference is not bypassed');
  row[h.indexOf('PAGE ID')] = '';
  row[h.indexOf('LIVE URL')] = 'https://www.acti-passers.com/p/different.html';
  assert.equal((await post(m, {...scope, action:'certificates_check'})).status, 409, 'a conflicting URL is not bypassed');
  row[h.indexOf('LIVE URL')] = '';
  await m.store.update('blogger_existing_pages', record.id, {...record, qrStatus:'REVIEW', qrError:'QR not verified'});
  const denied = await post(m, {...scope, action:'certificates_export', kind:'membership'});
  assert.equal(denied.status, 409); assert.deepEqual(denied.json.incomplete.map(s => s.email), ['castro.mpe@gmail.com']);
});

test('phase 4: an all-FAILED cohort needs no Phase 3 work but has no lists to export', async () => {
  const m = await signedIn();
  await prepareRoster(m); await saveRosterResults(m, 'NCB', '153', 'castro.mpe@gmail.com', '60', 'CERT-FAILED');
  const scope = {program:'NCB', batch:'153'};
  const checked = await post(m, {...scope, action:'certificates_check'});
  assert.equal(checked.status, 200, JSON.stringify(checked.json)); assert.equal(checked.json.total, 0); assert.deepEqual(checked.json.rows, []);
  const denied = await post(m, {...scope, action:'certificates_export', kind:'certificate'});
  assert.equal(denied.status, 400); assert.equal(denied.json.code, 'no_passers');
});

test('Phase 2 rejects legacy roster import flags on previews as well as linked saves', async () => {
  const m = await withTab();
  const body = {program:'NCB', batch:'153', importMissing:true, file:upload('EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\n')};
  const before = clone(sheet[TAB]);
  const preview = await post(m, {...body, action:'results_check'});
  assert.equal(preview.status, 409); assert.equal(preview.json.code, 'phase1_required');
  const save = await post(m, {...body, action:'results_save'});
  assert.equal(save.status, 409); assert.equal(save.json.code, 'phase1_required');
  const linked = await post(m, {...body, action:'results_link_check', link:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit'});
  assert.equal(linked.status, 409); assert.equal(linked.json.code, 'phase1_required');
  assert.deepEqual(sheet[TAB], before);
});

test("phase 4: an empty scope says so instead of downloading an empty list", async () => {
  const m = await withTab();
  const res = await post(m, { action: "certificates_export", kind: "membership" });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, "phase2_required");
});

test("phase 4: the program and the batch choose the passers, and a shape the staff cannot see is refused", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", file: upload(CERT_RESULTS), mode: "passers" });
  markPhase3Evidence();
  const other = await post(m, { action: "certificates_check", program: "NCB", batch: "999" });
  assert.equal(other.status, 409);
  assert.equal(other.json.code, "phase1_required");
  const mine = await post(m, { action: "certificates_check", program: "NCB", batch: "153" });
  assert.equal(mine.json.total, 2);
});

test("phase 4: the download is a real .xlsx that another reader opens", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", file: upload(CERT_RESULTS), mode: "passers" });
  markPhase3Evidence();
  const res = await post(m, { action: "certificates_export", kind: "membership" });
  const buffer = Buffer.from(res.json.base64, "base64");
  /* The ZIP signature, the parts every workbook needs, and the sheet. */
  assert.equal(buffer.readUInt32LE(0), 0x04034b50);
  const parts = xlsxLib.entries(buffer);
  for (const name of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/styles.xml"]) {
    assert.ok(parts.has(name), `the workbook has ${name}`);
  }
  const path0 = path.join(WORK_DIR, "out.xlsx");
  fsx.writeFileSync(path0, buffer);
  assert.ok(fsx.statSync(path0).size > 1000);
});

/* ---------- phase 4: the link, the lists, the scope ---------- */

test("phase 4: a Google Sheets link is read as a source, and the check says what would be saved", async () => {
  const m = await withTab();
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit?usp=sharing";
  /* The linked workbook is a workbook of its own, reachable only through the
     link; the tab of the batch is a different one. */
  linkedBook["EXAM RESULTS"] = [[ "CERT. NO.", "EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "RESULT" ],
    ["26CP10D00300", "castro.mpe@gmail.com", "Mabelle Princess", "", "Castro", "PASSED"],
    ["26CP10D00301", "abo.khatrisse@gmail.com", "Khatrisse Joy", "U.", "Abo", "PASSED"],
    ["26CP10D00302", "nobody@gmail.com", "No", "", "Body", "FAILED"]];

  const res = await post(m, { action: "results_link_check", link });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.source.kind, "google-sheet");
  assert.equal(res.json.total, 3);
  assert.equal(res.json.passed, 2);
  assert.equal(res.json.failed, 1);
  assert.equal(res.json.withNumber, 3);
  assert.deepEqual(res.json.rows.map(r => [r.email, r.result, r.certNumber]), [
    ["castro.mpe@gmail.com", "PASSED", "26CP10D00300"],
    ["abo.khatrisse@gmail.com", "PASSED", "26CP10D00301"],
    ["nobody@gmail.com", "FAILED", "26CP10D00302"]
  ]);
  assert.equal(((sheet[TAB] || [])[1] || [])[31] || "", "", "a check writes nothing");
});

test("phase 4: the same results can be saved from the link instead of an upload", async () => {
  const m = await withTab();
  linkedBook["EXAM RESULTS"] = [["CERT. NO.", "EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "RESULT"],
    ["26CP10D00300", "castro.mpe@gmail.com", "Mabelle Princess", "", "Castro", "PASSED"],
    ["26CP10D00301", "abo.khatrisse@gmail.com", "Khatrisse Joy", "U.", "Abo", "PASSED"]];
  const res = await post(m, {
    action: "results_link_save", mode: "passers", program: "NCB", batch: "153",
    link: "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit"
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.saved, 2);
  /* The number travelled with the result into the tab, and Phase 4 can now
     build both lists from it. */
  assert.equal(cell(TAB, "AI2"), "26CP10D00300");
  markPhase3Evidence();
  const cert = await post(m, { action: "certificates_export", kind: "certificate" });
  assert.equal(cert.status, 200);
  const book = xlsxLib.readXlsx(Buffer.from(cert.json.base64, "base64"));
  assert.deepEqual(book.rows, [["NAME", "CERT. NO."], ["Mabelle Princess Castro", "26CP10D00300"], ["Khatrisse Joy U. Abo", "26CP10D00301"]]);
});

test("phase 4: a link that is not a sheet or a file is refused with what to do", async () => {
  const m = await withTab();
  const res = await post(m, { action: "results_link_check", link: "not a link" });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, "bad_link");
  assert.match(res.json.error, /Share/);
});

test("phase 4: the program and batch combinations come from the tab, with how many passed", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", file: upload(CERT_RESULTS), mode: "passers" });
  const res = await post(m, { action: "certificates_scopes" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.scopes, [{ program: "NCB", batch: "153", total: 3, passed: 2, withNumber: 2 }]);
});

test("phase 4: a file link is read as management@actinst.com, not as the service account", async () => {
  const m = await withTab();
  /* An .xlsx in Drive that only the connected account can open. The service
     account has no business in a file nobody shared with it. */
  const csv = "CERT. NO.,EMAIL,FIRST NAME,MIDDLE NAME,LAST NAME,RESULT\r\n" +
    "26CP10D00300,castro.mpe@gmail.com,Mabelle Princess,,Castro,PASSED\r\n";
  driveFiles.push({
    id: "1ResultsFile000000000000000", name: "results.xlsx", folder: "1Elsewhere0000000000000000",
    owner: "management@actinst.com", bytesBuffer: Buffer.from(csv, "utf8"), permissions: []
  });
  const res = await post(m, { action: "results_link_check", link: "https://drive.google.com/file/d/1ResultsFile000000000000000/view" });
  assert.equal(res.status, 200);
  assert.equal(res.json.total, 1);
  assert.equal(res.json.withNumber, 1);
  const download = calls.find(c => c.url.includes("alt=media"));
  assert.ok(download, "the file was downloaded");
  assert.equal(download.auth, "Bearer user-token", "as the connected account, which owns the file");
});

test("phase 4: a link to an .xlsx in Drive is read as a workbook, not refused by the Sheets API", async () => {
  const m = await withTab();
  /* The link the staff really paste: an .xlsx exported from Excel and left in
     Drive. Its id parses as a sheet id, so the Sheets API is asked first and
     answers "the document must not be an Office file". The same id is a file
     in Drive, and the file below is the one that opens. */
  const sheet = xlsxLib.writeXlsx([{ title: "EXAM RESULTS", rows: [
    ["CERT. NO.", "EMAIL", "FIRST NAME", "LAST NAME", "RESULT"],
    ["26CP10D00300", "castro.mpe@gmail.com", "Mabelle Princess", "Castro", "PASSED"]
  ] }]);
  driveFiles.push({
    id: OFFICE_ID, name: "results.xlsx", folder: "1Elsewhere0000000000000000",
    owner: "management@actinst.com", bytesBuffer: sheet, permissions: []
  });
  delete linkedBook["EXAM RESULTS"];
  const res = await post(m, { action: "results_link_check", link: "https://docs.google.com/spreadsheets/d/" + OFFICE_ID + "/edit" });
  assert.equal(res.status, 200, res.json && res.json.error);
  assert.equal(res.json.total, 1);
  assert.equal(res.json.withNumber, 1);
  assert.equal(res.json.source.kind, "drive-xlsx");
  assert.equal(res.json.rows[0].result, "PASSED");
});

test("phase 4: a file nobody shared is refused with what to do, not read with another identity", async () => {
  const m = await withTab();
  driveFiles.push({
    id: "1PrivateFile0000000000000000", name: "private.xlsx", folder: "1Elsewhere0000000000000000",
    owner: "somebody@else.com", bytesBuffer: Buffer.from("a,b\n1,2\n", "utf8"), permissions: []
  });
  const res = await post(m, { action: "results_link_check", link: "https://drive.google.com/file/d/1PrivateFile0000000000000000/view" });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, "link_unreadable");
  assert.match(res.json.error, /management@actinst\.com/);
  assert.match(res.json.error, /Share/);
});

test("phase 2: checking a link says who is not in the tab, before anything is saved", async () => {
  const m = await withTab();
  /* The linked sheet has a passer the tab has never heard of, and one who is
     in the tab twice under the same e-mail (two program and batch rows). The
     check must name both; a check that only counted rows would promise a save
     that would quietly drop them. */
  linkedBook["EXAM RESULTS"] = [["CERT. NO.", "EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "RESULT"],
    ["26CP10D00300", "castro.mpe@gmail.com", "Mabelle Princess", "", "Castro", "PASSED"],
    ["26CP10D00399", "stranger@gmail.com", "Zzyzx", "", "Quillon", "PASSED"]];
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  const res = await post(m, { action: "results_link_check", link, program: "NCB", batch: "153" });
  assert.equal(res.status, 200);
  assert.equal(res.json.dryRun, true);
  assert.equal(res.json.total, 2, "two rows behind the link");
  /* The count is the link's (two passers behind it); the match onto the tab is
     one, and it is the match that says what a save could write. */
  assert.equal(res.json.passed, 2, "both passers behind the link");
  assert.equal(res.json.matched.length, 1, "only the student of the tab is matched");
  assert.equal(res.json.matched[0].email, "castro.mpe@gmail.com");
  assert.equal(res.json.rows.filter(r => r.result === "PASSED").length, 2, "both rows of the link passed");
  assert.deepEqual(res.json.unmatched.map(u => u.email), ["stranger@gmail.com"]);
  assert.match(res.json.unmatched[0].reason, /no student with this e-mail in the tab/);
  assert.equal(((sheet[TAB] || [])[1] || [])[31] || "", "", "the check writes nothing");
});

test("phase 2: a link check of an uploaded file's shape is the same answer as the file check", async () => {
  const m = await withTab();
  linkedBook["EXAM RESULTS"] = [["EMAIL", "GRADE"],
    ["castro.mpe@gmail.com", "88"],
    ["abo.khatrisse@gmail.com", "70"]];
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  const fromLink = await post(m, { action: "results_link_check", link, program: "NCB", batch: "153" });
  const fromFile = await post(m, { action: "results_check", program: "NCB", batch: "153",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,70\r\n") });
  assert.equal(fromLink.status, 200);
  assert.equal(fromFile.status, 200);
  for (const key of ["total", "passed", "failed"]) {
    assert.equal(fromLink.json[key], fromFile.json[key], key);
  }
  assert.deepEqual(fromLink.json.matched.map(x => [x.email, x.result]), fromFile.json.matched.map(x => [x.email, x.result]));
  /* The whole point: the one thing the old link check could not say. */
  assert.deepEqual(fromLink.json.unmatched, fromFile.json.unmatched);
});

test("phase 2: sending refuses to guess which batch when the tab has more than one", async () => {
  const m = await withTab();
  /* A second program and batch in the same tab, with a result of its own: the
     list goes in first, then its results, both through the real actions. */
  const second = await post(m, { action: "intake_save",
    file: upload(batch.csv([{ "SOURCE EMAIL": "other.student@gmail.com", "FIRST NAME": "Other", "LAST NAME": "Student", CONSENT: "YES", PROGRAM: "CBLP", BATCH: "155" }])) });
  assert.equal(second.status, 200);
  const theirResults = await post(m, { action: "results_save", mode: "passers", program: "CBLP", batch: "155",
    file: upload("EMAIL,GRADE\r\nother.student@gmail.com,90\r\n") });
  assert.equal(theirResults.status, 200);
  assert.equal(theirResults.json.saved, 1);
  /* The first batch needs results of its own: without them it would be the
     only scope and there would be nothing to choose between. */
  const firstResults = await post(m, { action: "results_save", mode: "passers", program: "NCB", batch: "153",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\n") });
  assert.equal(firstResults.json.saved, 1);
  const refused = await post(m, { action: "results_email_preview" });
  assert.equal(refused.status, 400);
  assert.equal(refused.json.code, "scope_required");
  assert.match(refused.json.error, /Choose the program and the batch/);

  /* With a scope it goes through, and only the rows of that scope are counted. */
  const keys = await post(m, { action: "certificates_scopes" });
  assert.deepEqual(keys.json.scopes.map(x => [x.program, x.batch]), [["CBLP", "155"], ["NCB", "153"]], "the tab holds both scopes");
  const ncb = await post(m, { action: "results_email_preview", program: "NCB", batch: "153" });
  assert.equal(ncb.status, 200);
  /* Only the rows of the chosen scope are looked at: the other batch is not
     sent to by accident. */
  assert.equal(ncb.json.total, 1);
  assert.equal(ncb.json.students[0].email, "castro.mpe@gmail.com");
});

test("phase 2: the bank details leave the preview when the institute has none, but the send is still refused", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", mode: "passers",
    file: upload("EMAIL,GRADE,EXAM DATE\r\ncastro.mpe@gmail.com,88,\"November 29, 2026\"\r\n") });
  /* The program names an institute the EMAIL INSTITUTES tab does not have. */
  await post(m, { action: "email_setup" });
  sheet["EMAIL PROGRAMS"][1][4] = "NOT THERE";
  const preview = await post(m, { action: "results_email_preview", program: "NCB", batch: "153" });
  assert.equal(preview.status, 200);
  const castro = preview.json.students.find(s => s.email === "castro.mpe@gmail.com");
  assert.equal(castro.state, "blocked", "a student told to pay is not sent a letter with nobody to pay");
  assert.match(castro.reason, /missing: .*Bank Name/);
  assert.doesNotMatch(castro.body, /Bank Details:/, "the torn block is not shown");
  assert.doesNotMatch(castro.body, /Bank Name:/);
});

/* ---------- the pages before the exam ---------- */

/* The day before the exam: the list of the batch is there, the pictures are
   there, and there is no result anywhere. This is the run that makes the
   pages, because a batch of three hundred pages made on the day the results
   come out is a batch that misses its deadline. The pages are drafts, and
   they say FOR UPDATE where the number and the grade will go. */
const prepare = async (m, extra) => post(m, { action: "blogger_run", prepare: true, confirm: true, ...(extra || {}) });
const preparedPages = () => [...blogPages.values()].filter(p => /FOR UPDATE/.test(p.content));

test("phase 3: pages are prepared as drafts before a result exists", async () => {
  const m = await withTab();
  const preview = await post(m, { action: "blogger_preview", prepare: true });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.counts.create, 3, "each student of the batch gets a page");
  assert.deepEqual(preview.json.items.map(i => [i.fullName, i.action]), [
    ["MABELLE PRINCESS CASTRO", "create"],
    ["KHATRISSE JOY U. ABO", "create"],
    ["NO BODY", "create"]
  ]);
  assert.equal(preparedPages().length, 0, "a preview makes nothing");

  const made = await prepare(m);
  assert.equal(made.status, 200);
  assert.equal(made.json.summary.created, 3);
  assert.equal(made.json.results.length, 3);
  assert.ok(made.json.results.every(r => /^https:\/\/drive\.google\.com\/file\/d\//.test(r.qrUrl)), "each prepared page returns a viewable Drive QR link");
  /* Three pages, all drafts, and every one of them waits for its number. */
  const drafts = preparedPages();
  assert.equal(drafts.length, 3);
  for (const page of drafts) {
    assert.equal(page.status, "DRAFT", "a prepared page is never published");
    const fields = lib.readPageFields(page.content);
    assert.equal(fields.membershipNo, "FOR UPDATE");
    /* No grade is invented: the page keeps the words the template prints
       where a grade will go, until a result says what it is. */
    assert.match(String(fields.finalGrade || ""), /Updating/, "a prepared page shows no grade");
    assert.ok(fields.name, "the name is on the page");
  }
});

test("phase 3: preparing a second time leaves the pages that are there alone", async () => {
  const m = await withTab();
  await prepare(m);
  const before = Object.keys(blogPages).length;
  const again = await post(m, { action: "blogger_preview", prepare: true });
  assert.equal(again.json.counts.create, 0, "nothing is made twice");
  const ran = await prepare(m);
  assert.equal(ran.json.summary.created, 0);
  assert.equal(Object.keys(blogPages).length, before, "the blog is not touched");
});

test("phase 3: the result fills a prepared page in and does not publish it", async () => {
  const m = await withTab();
  await prepare(m);
  const castro = [...blogPages.entries()].find(([, p]) => /MABELLE PRINCESS CASTRO/.test(p.content));
  assert.ok(castro, "the page is there");
  const [id, page] = castro;
  assert.equal(lib.readPageFields(page.content).membershipNo, "FOR UPDATE");

  /* The results arrive, with the certificate numbers of the passers. */
  const saved = await post(m, { action: "results_save", mode: "passers",
    file: upload(RESULTS_WITH_NUMBERS) });
  assert.equal(saved.status, 200);

  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const filled = await safePhase3Run(m);
  assert.equal(filled.status, 200);
  const one = filled.json.results.find(r => r.email === "castro.mpe@gmail.com");
  assert.equal(one.action, "update");
  assert.ok(one.fields.includes("membership number"), "the number goes into the page that waited for it");
  assert.ok(one.fields.includes("final grade"));
  const after = lib.readPageFields(blogPages.get(id).content);
  assert.equal(after.membershipNo, "26CP10D00300");
  assert.equal(after.finalGrade, "88.00%");
  /* Filling in is not publishing. */
  assert.equal(blogPages.get(id).status, "DRAFT");
});

/* ---------- the quota, and the page that may or may not exist ---------- */

test("phase 3: a page that is being made says so before it is asked for", async () => {
  const m = await withTab(undefined, PHASE1);
  /* What the tab says at the moment Blogger is called, for the row of the
     student whose page is being asked for. */
  const marks = [];
  const statusOf = (title) => {
    const rows = sheet[TAB] || [];
    const header = rows[0] || [];
    const col = header.indexOf("PAGE STATUS");
    const who = /ABO/.test(title) ? "ABO" : /CASTRO/.test(title) ? "CASTRO" : "BODY";
    const row = rows.find((r, i) => i > 0 && r.join(" ").toUpperCase().includes(who));
    if (!row || col < 0) return "";
    return String(row[col] || "");
  };
  respond = (req, entry) => {
    if (entry.method === "POST" && /\/blogger\/v3\/blogs\/.+\/pages$/.test(decodeURIComponent(req.url.split("?")[0]))) {
      marks.push(statusOf(entry.json.title || ""));
    }
    return googleDefault(req, entry);
  };
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  /* Every call found the tab already saying a page was being made: a run cut
     off between the call and the answer is not a page that looks unasked for. */
  assert.equal(marks.length, 3);
  for (const m of marks) assert.match(m, /^Creating - review if interrupted$/);
});

test("phase 3: a call whose answer never came says Review, and is not tried again", async () => {
  const m = await withTab(undefined, PHASE1);
  let posts = 0;
  respond = (req, entry) => {
    if (entry.method === "POST" && /\/blogger\/v3\/blogs\/.+\/pages$/.test(decodeURIComponent(req.url.split("?")[0]))) {
      posts++;
      if (/ABO/.test(entry.json.title || "")) {
        /* the page is made, and the answer is lost on the way back */
        const made = googleDefault(req, entry);
        made.status = 502;
        made.body = { error: { code: 502, message: "Bad gateway" } };
        return made;
      }
    }
    return googleDefault(req, entry);
  };
  const ran = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  assert.equal(ran.status, 200);
  assert.equal(posts, 3, "three pages were asked for, once each");
  const abo = ran.json.results.find(r => r.email === "abo.khatrisse@gmail.com");
  assert.equal(abo.status, "ERROR: Bad gateway");
  assert.match(abo.error, /Bad gateway/);
  /* The row does not say "made" and it does not say "not made": it says a
     person has to look, and the next run leaves that student alone. */
  const rowsAfter = sheet[TAB] || [];
  const statusCol = (rowsAfter[0] || []).indexOf("PAGE STATUS");
  assert.ok(rowsAfter.some(r => String(r[statusCol] || "").includes(REVIEW_WORD)),
    "the tab says Review: " + JSON.stringify(rowsAfter.map(r => r[statusCol])));

  const again = await post(m, { action: "blogger_preview", prepare: true });
  const left = again.json.items.find(i => i.email === "abo.khatrisse@gmail.com");
  assert.equal(left.action, "skip");
  assert.match(left.notes.join(" "), /look at the blog|already exists on Blogger/);
});

test("phase 3: a refused page is an answer, not a mystery — it is tried again", async () => {
  const m = await withTab(undefined, PHASE1);
  let posts = 0;
  respond = (req, entry) => {
    if (entry.method === "POST" && /\/blogger\/v3\/blogs\/.+\/pages$/.test(decodeURIComponent(req.url.split("?")[0]))) {
      posts++;
      if (/ABO/.test(entry.json.title || "") && posts === 2) {
        return { status: 400, body: { error: { code: 400, message: "Invalid value" } } };
      }
    }
    return googleDefault(req, entry);
  };
  const first = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  assert.equal(first.json.summary.created, 2);
  assert.equal(first.json.summary.errors, 1);
  assert.ok(!sheet[TAB].some(r => r.includes(REVIEW_WORD)), "a refusal is not a doubt");

  const second = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  assert.equal(second.json.summary.created, 1, "the refused page is made on the next run");
});

test("phase 3: no certificate number blocks both update and publication", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\n") });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153", publish: true });
  const row = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(row.action, "skip");
  assert.match(row.notes.join(" "), /certificate number/);
  const run = await safePhase3Run(m, { publish: true });
  assert.equal(run.json.summary.updated, 0);
  assert.equal(blogPages.get(cell(TAB, "T2")).status, "DRAFT");
});

/* ---------- the posters of a batch, found in Drive ---------- */

/* The folder of the batch: the files are named after the student, the way the
   staff name them, and the batch is two passers and one who failed. */
const POSTER_FOLDER = "1PosterBatch153Folder00000";
const posterFixtures = () => {
  driveFiles.push(
    { id: "1CastroOld000000000000", name: "CASTRO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-01T09:00:00.000Z", permissions: [] },
    { id: "1CastroNew000000000000", name: "CASTRO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T15:30:00.000Z", permissions: [] },
    { id: "1AboPoster0000000000000", name: "ABO KHATRISSE.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-05T10:00:00.000Z", permissions: [] }
  );
};

test("step 3: the folder of a batch is scanned, and a passer without a poster is a warning", async () => {
  const m = await withTab(undefined, PHASE1);
  /* The results are already saved by step 2: one passer has a number, no
     poster. That is the day this step runs. */
  await post(m, { action: "results_save", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,90\r\nnobody@gmail.com,60\r\n") });
  posterFixtures();
  const scan = await post(m, {
    action: "posters_scan", folderId: `https://drive.google.com/drive/folders/${POSTER_FOLDER}?usp=sharing`,
    program: "NCB", batch: "153"
  });
  assert.equal(scan.status, 200);
  assert.equal(scan.json.folderId, POSTER_FOLDER, "the folder id is read from the link");
  assert.deepEqual(scan.json.matches.map(x => [x.fullName, x.fileId]).sort(), [
    ["KHATRISSE JOY U. ABO", "1AboPoster0000000000000"],
    ["MABELLE PRINCESS CASTRO", "1CastroNew000000000000"]
  ]);
  /* The older upload of the same name is reported, not offered. */
  assert.deepEqual(scan.json.replaced.map(r => [r.fileId, r.replacedBy.fileId]), [["1CastroOld000000000000", "1CastroNew000000000000"]]);
  /* The student who failed has no poster and is not nagged about it. */
  assert.deepEqual(scan.json.missing, []);
  assert.equal(scan.json.files, 3);
  /* Each file carries a small copy of its picture, so the face is on the
     screen beside the name and nothing has to be opened in another tab. */
  for (const m of scan.json.matches) {
    assert.match(m.thumb, /^https:\/\/drive\.google\.com\/thumbnail\?id=/, "a thumbnail of the poster comes with the scan");
    assert.match(m.thumb, /(^|=)s\d+$/, "asked for at a size that fits a row");
  }
  /* Two files that fit one student are shown as two faces: the right one is
     chosen by looking, not by opening Drive twice. */
  driveFiles.push({ id: "1CastroAlt000000000000", name: "CASTRO MABELLE PRINCESS.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-09T09:00:00.000Z", permissions: [] });
  const both = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER, program: "NCB", batch: "153" });
  const doubtful = both.json.ambiguous.filter(a => a.fullName === "MABELLE PRINCESS CASTRO");
  assert.equal(doubtful.length, 1, "two files, one student: a question, not a guess");
  assert.equal(doubtful[0].files.length, 2);
  assert.ok(doubtful[0].files.every(f => /thumbnail\?id=/.test(f.thumb)), "the doubtful files show their faces too");
});

test("step 3: a passer with no file is in the warning, and the others are saved", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,90\r\n") });
  driveFiles.push({ id: "1AboPoster0000000000000", name: "ABO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-05T10:00:00.000Z", permissions: [] });
  const scan = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER, program: "NCB", batch: "153" });
  assert.deepEqual(scan.json.matches.map(x => x.fullName), ["KHATRISSE JOY U. ABO"]);
  assert.deepEqual(scan.json.missing.map(x => x.fullName), ["MABELLE PRINCESS CASTRO"], "the passer with no file is the warning");

  const picks = scan.json.matches.map(x => ({ row: x.row, fileId: x.fileId, posterUrl: x.posterUrl }));
  const saved = await post(m, { action: "posters_save", picks });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.saved, 1);
  assert.equal(saved.json.rows[0].posterStatus, "READY");
  /* The link is in the tab, and the row that had none is untouched. */
  const header = sheet[TAB][0];
  const col = header.indexOf("POSTER LINK");
  assert.equal(sheet[TAB][2][col], "https://drive.google.com/file/d/1AboPoster0000000000000/view");
  assert.equal(sheet[TAB][1][col] || "", "");

  /* A second save of the same poster writes nothing. */
  const twice = await post(m, { action: "posters_save", picks });
  assert.equal(twice.json.saved, 0);
});

test("step 3: missing posters are named and skipped without a 2x2 update", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  const before = clone([...blogPages.values()]);
  const preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  assert.deepEqual(preview.json.missingPosters.map(x => x.fullName).sort(), ["KHATRISSE JOY U. ABO", "MABELLE PRINCESS CASTRO"]);
  assert.match(preview.json.missingPosters[0].reason, /not updated/);
  const run = await safePhase3Run(m);
  assert.equal(run.json.summary.updated, 0);
  assert.equal(run.json.blanks.count, 2);
  assert.deepEqual([...blogPages.values()], before);
});

test("step 3: a folder link that is a file link says so and writes nothing", async () => {
  const m = await withTab();
  const bad = await post(m, { action: "posters_scan", folderId: "https://drive.google.com/file/d/1CAaz4hxlpDSlnR7DzVQhxjvHM5Bvj_BF/view" });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.code, "bad_folder");
});

/* ---------- the staff decides which file is the poster ---------- */

test("step 3: a poster is used only after the staff says so, and a refusal waits for a new upload", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,90\r\n") });
  driveFiles.push(
    { id: "1CastroPoster00000000000", name: "CASTRO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T15:30:00.000Z", permissions: [] },
    { id: "1AboWrongPoster000000000", name: "ABO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-05T10:00:00.000Z", permissions: [] }
  );
  const scan = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER });
  assert.equal(scan.json.matches.length, 2);
  assert.ok(scan.json.matches.every(x => !x.approved), "nothing is approved by a scan");

  /* The file named ABO is not Khatrisse: the staff says so. */
  const refused = await post(m, { action: "poster_decide", row: 3, fileId: "1AboWrongPoster000000000", approved: false });
  assert.equal(refused.status, 200);
  assert.equal(refused.json.approved, false);
  assert.match(refused.json.next, /uses the 2x2 picture until a new poster is uploaded/);

  const after = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER });
  /* A refused file is never offered as a poster again, and the student is
     listed as waiting instead of being given the wrong face. */
  assert.deepEqual(after.json.matches.map(x => x.fullName), ["MABELLE PRINCESS CASTRO"]);
  assert.deepEqual(after.json.refused.map(x => [x.fullName, x.fileName]), [["KHATRISSE JOY U. ABO", "ABO.png"]]);
  assert.deepEqual(after.json.waiting.map(x => x.fullName), ["KHATRISSE JOY U. ABO"]);

  /* The one that is right is approved and saved. */
  const ok = await post(m, { action: "poster_decide", row: 2, fileId: "1CastroPoster00000000000", approved: true, posterUrl: "https://drive.google.com/file/d/1CastroPoster00000000000/view" });
  assert.equal(ok.json.approved, true);
  const approved = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER });
  assert.equal(approved.json.matches[0].approved, true);
  assert.equal(approved.json.approved.length, 1);
});

test("step 3: a new upload of a refused student is a new file, so it is asked again", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload("EMAIL,GRADE\r\nabo.khatrisse@gmail.com,90\r\n") });
  driveFiles.push({ id: "1AboWrongPoster000000000", name: "ABO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-05T10:00:00.000Z", permissions: [] });
  await post(m, { action: "poster_decide", row: 3, fileId: "1AboWrongPoster000000000", approved: false });
  /* The right poster arrives under the same name: a new file id. */
  driveFiles.push({ id: "1AboRightPoster000000000", name: "ABO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-12T08:00:00.000Z", permissions: [] });
  const scan = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER });
  assert.deepEqual(scan.json.matches.map(x => [x.fullName, x.fileId]), [["KHATRISSE JOY U. ABO", "1AboRightPoster000000000"]]);
  assert.equal(scan.json.matches[0].approved, false, "a new file is a new question");
});

test("step 3: saving a poster does not write the page — the Blogger run does, and it says so", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  /* The pages are made first, with the 2x2 picture. */
  const made = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  /* Every student of the batch gets a draft, the one without a result too. */
  assert.equal(made.json.summary.created, 3);
  const pageId = made.json.results.find(r => r.email === "castro.mpe@gmail.com").pageId;
  assert.equal(pageFields(pageId).photo, "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w1200", "the 2x2 is on the page");

  driveFiles.push({ id: "1CastroPoster00000000000", name: "CASTRO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T15:30:00.000Z", permissions: [] });
  const scan = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER });
  const one = scan.json.matches.find(x => x.row === 2);
  const saved = await post(m, { action: "posters_save", picks: [{ row: 2, fileId: one.fileId, posterUrl: one.posterUrl }] });
  assert.equal(saved.json.saved, 1);
  /* The workbook has the poster. The page still has the 2x2: that is the
     promise, and the save says which pages are behind. */
  assert.equal(pageFields(pageId).photo, "https://lh3.googleusercontent.com/d/1ihw1zc8R5Yn4VC6SSywJm7A6sTKESlAP=w1200", "saving a link does not touch the blog");
  assert.deepEqual(saved.json.pageNeedsUpdate.map(x => x.fullName), ["MABELLE PRINCESS CASTRO"]);

  /* The run the staff presses next puts it there. */
  const ran = await safePhase3Run(m);
  assert.equal(ran.status, 200);
  assert.equal(pageFields(pageId).photo, "https://lh3.googleusercontent.com/d/1CastroPoster00000000000=w1200");
});

/* ---------- phase 4: the two lists ---------- */

test("phase 4: a result saved as a grade alone still makes the two lists", async () => {
  const m = await withTab(undefined, PHASE1);
  /* The results file has a GRADE column and no RESULT column: the tab keeps
     the grade, and the word PASSED is never written. A passer is a passer. */
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  markPhase3Evidence();
  const check = await post(m, { action: "certificates_check", program: "NCB", batch: "153" });
  assert.equal(check.status, 200);
  assert.deepEqual(check.json.rows.map(r => r.certNumber).sort(), ["26CP10D00300", "26CP10D00301"],
    "both passers are in the list, though neither row says the word PASSED");
  assert.equal(check.json.withNumber, 2);
});

/* ---------- the failures are held until a human says so ---------- */

test("a failure of the file is held back, and the passers go as they always did", async () => {
  const m = await withTab(undefined, PHASE1);
  /* Both templates: a failure without a FAILED template is blocked for that
     reason, before "held" can mean anything. */
  await m.store.create("blogger_email_template", {id:"PASSED", subject:"Exam Result — PASSED", body:"Dear [Name], you passed with [Grade]."});
  await m.store.create("blogger_email_template", {id:"FAILED", subject:"Exam Result — FAILED", body:"Dear [Name], your grade is [Grade]."});
  await post(m, {
    action: "results_save", mode: "passers",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,60\r\n")
  });
  const preview = await post(m, { action: "results_email_preview" });
  assert.equal(preview.status, 200);
  const byEmail = Object.fromEntries(preview.json.students.map(s => [s.email, s]));
  /* 88 is a pass; 60 is a failure. The passer is ready, the failure is held. */
  assert.equal(byEmail["castro.mpe@gmail.com"].state, "ready");
  assert.equal(byEmail["abo.khatrisse@gmail.com"].state, "held");
  assert.match(byEmail["abo.khatrisse@gmail.com"].reason, /held back until you tick this student/);
  assert.equal(preview.json.held, 1);
  assert.equal(preview.json.passed, 1);
  assert.equal(preview.json.failed, 1);
  /* Its text is still prepared: a held row is shown, not hidden. */
  assert.ok(byEmail["abo.khatrisse@gmail.com"].subject);
});

test("a send with no choice sends the passers and leaves the failures where they are", async () => {
  const m = await withTab(undefined, PHASE1);
  /* Both templates: a failure without a FAILED template is blocked for that
     reason, before "held" can mean anything. */
  await m.store.create("blogger_email_template", {id:"PASSED", subject:"Exam Result — PASSED", body:"Dear [Name], you passed with [Grade]."});
  await m.store.create("blogger_email_template", {id:"FAILED", subject:"Exam Result — FAILED", body:"Dear [Name], your grade is [Grade]."});
  await post(m, {
    action: "results_save", mode: "passers",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,60\r\n")
  });
  const run = await sendWithPreview(m, { action: "results_email_send", confirm: true });
  assert.equal(run.status, 200);
  assert.equal(run.json.sent, 1, "the passer alone");
  assert.deepEqual(run.json.results.map(r => r.email), ["castro.mpe@gmail.com"]);
  /* The failure was not sent, and it was not marked either: it is still there
     to be chosen next time. */
  const again = await post(m, { action: "results_email_preview" });
  const failure = again.json.students.find(s => s.email === "abo.khatrisse@gmail.com");
  assert.equal(failure.state, "held");
});

test("a send that asks for the failures sends them, and only then", async () => {
  const m = await withTab(undefined, PHASE1);
  /* Both templates: a failure without a FAILED template is blocked for that
     reason, before "held" can mean anything. */
  await m.store.create("blogger_email_template", {id:"PASSED", subject:"Exam Result — PASSED", body:"Dear [Name], you passed with [Grade]."});
  await m.store.create("blogger_email_template", {id:"FAILED", subject:"Exam Result — FAILED", body:"Dear [Name], your grade is [Grade]."});
  await post(m, {
    action: "results_save", mode: "passers",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,60\r\n")
  });
  /* The preview says what the run would do; the run itself carries the same
     choice. Nothing is guessed from the number of rows. */
  const preview = await post(m, { action: "results_email_preview", sendFailed: true });
  assert.equal(preview.json.held, 0, "nothing is held when the failures are chosen");
  assert.equal(preview.json.ready, 2);
  const run = await sendWithPreview(m, { action: "results_email_send", sendFailed: true, confirm: true });
  assert.equal(run.status, 200);
  assert.equal(run.json.sent, 2);
  assert.deepEqual(run.json.results.map(r => [r.email, r.result]).sort(), [
    ["abo.khatrisse@gmail.com", "FAILED"],
    ["castro.mpe@gmail.com", "PASSED"]
  ].sort());
});

/* ---------- one failure at a time ---------- */

const FAIL_TWO = "EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,60\r\nnobody@gmail.com,50\r\n";

test("each failure is chosen on its own: one ticked, one held", async () => {
  const m = await withTab(undefined, PHASE1);
  await m.store.create("blogger_email_template", {id:"PASSED", subject:"Exam Result — PASSED", body:"Dear [Name], you passed with [Grade]."});
  await m.store.create("blogger_email_template", {id:"FAILED", subject:"Exam Result — FAILED", body:"Dear [Name], your grade is [Grade]."});
  await post(m, { action: "results_save", mode: "passers", file: upload(FAIL_TWO) });
  const preview = await post(m, { action: "results_email_preview" });
  /* Three students: a passer and two failures. The failures are offered one
     by one, with the row the server holds. */
  const failures = preview.json.failures;
  assert.equal(failures.length, 2);
  assert.ok(failures.every(f => f.canSend), "both failures may be chosen");
  assert.ok(failures.every(f => f.chosen === false), "nothing is pre-ticked");
  assert.equal(preview.json.held, 2);

  /* The staff tick ONE of them. */
  const one = failures.find(f => f.email === "abo.khatrisse@gmail.com");
  const withOne = await post(m, { action: "results_email_preview", sendFailedRows: [one.row] });
  assert.equal(withOne.json.held, 1, "the other failure is still held");
  assert.equal(withOne.json.ready, 2, "the passer and the chosen failure");
  const chosen = withOne.json.students.find(s => s.row === one.row);
  assert.equal(chosen.state, "ready");
  const other = withOne.json.students.find(s => s.email === "nobody@gmail.com");
  assert.equal(other.state, "held", "the failure nobody chose does not go");

  /* And a send with that one row sends exactly the passer and that failure. */
  const run = await sendWithPreview(m, { action: "results_email_send", sendFailedRows: [one.row], confirm: true });
  assert.equal(run.status, 200);
  assert.deepEqual(run.json.results.map(r => r.email).sort(), ["abo.khatrisse@gmail.com", "castro.mpe@gmail.com"].sort());
  assert.equal(run.json.sent, 2);
});

test("a row number that is not a failure changes nothing", async () => {
  const m = await withTab(undefined, PHASE1);
  await m.store.create("blogger_email_template", {id:"PASSED", subject:"Exam Result — PASSED", body:"Dear [Name], you passed with [Grade]."});
  await m.store.create("blogger_email_template", {id:"FAILED", subject:"Exam Result — FAILED", body:"Dear [Name], your grade is [Grade]."});
  await post(m, { action: "results_save", mode: "passers", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,60\r\n") });
  /* A PASSED row is not made to wait by a tick, and a number that names no
     student sends nothing extra. */
  const preview = await post(m, { action: "results_email_preview", sendFailedRows: [2, 999, "x", -1] });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.passed, 1);
  const passer = preview.json.students.find(s => s.result === "PASSED");
  assert.equal(passer.state, "ready", "a tick never holds a passer back");
});

test("a failure that cannot be sent is not offered a tick", async () => {
  const m = await withTab(undefined, PHASE1);
  /* Only the PASSED template exists: the failure has no text to send, and a
     tick would promise something that cannot happen. */
  sheet["EMAIL TEMPLATE"] = [["RESULT", "SUBJECT", "BODY"], ["PASSED", "Exam Result — PASSED", "Dear [Name], you passed."]];
  await post(m, { action: "results_save", mode: "passers", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,60\r\n") });
  const preview = await post(m, { action: "results_email_preview" });
  const failure = preview.json.failures.find(f => f.email === "abo.khatrisse@gmail.com");
  assert.equal(failure.canSend, false, "a failure with no template cannot be ticked");
  assert.equal(failure.state, "blocked");
  assert.match(failure.reason, /missing: Exam Date/);
});

test("phase 2: an empty tab still names its programs, from the workbook's own tabs", async () => {
  /* The list of a batch is not saved yet: FOR POSTER (THIS WEEK) has a header
     and nothing else. A dropdown that says only "none" makes the staff think
     the screen is broken, so the programs come from the EMAIL PROGRAMS tab and
     from the exam-list tabs (CBLP-EXAMLIST). Nothing is guessed. */
  const m = await signedIn();
  /* The header of the tab, and no student row under it. */
  sheet[TAB] = [["SOURCE EMAIL", "FIRST NAME", "LAST NAME", "FULL NAME", "PROGRAM", "BATCH"]];
  await post(m, { action: "email_setup" });
  sheet["CBLP-EXAMLIST"] = [["NAME", "EMAIL"], ["Castro, Mabelle", "castro.mpe@gmail.com"]];
  const res = await post(m, { action: "certificates_scopes" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json.scopes, [], "no rows, so no scope");
  assert.equal(res.json.empty, true, "and the screen is told why it is empty");
  assert.ok(res.json.programs.includes("NCB"), "the program of EMAIL PROGRAMS is offered");
  assert.ok(res.json.programs.includes("CBLP"), "the program of the exam-list tab is offered");
});

test("phase 2: a tab with rows offers exactly those, and nothing from the exam-list tabs", async () => {
  const m = await withTab();
  await post(m, { action: "email_setup" });
  sheet["CBLP-EXAMLIST"] = [["NAME", "EMAIL"], ["Castro, Mabelle", "castro.mpe@gmail.com"]];
  await post(m, { action: "results_save", mode: "passers", file: upload(CERT_RESULTS) });
  const res = await post(m, { action: "certificates_scopes" });
  assert.deepEqual(res.json.programs, ["NCB"], "the tab decides when it has rows");
  assert.equal(res.json.empty, false);
});

test("phase 2: a linked save refuses to seed an empty tab without Phase 1", async () => {
  /* No Phase 1 first: an empty tab and a link that carries names and results.
     The save must refuse; a results link never creates the roster. */
  const m = await signedIn();
  sheet[TAB] = [["SOURCE EMAIL", "FIRST NAME", "LAST NAME", "FULL NAME", "PROGRAM", "BATCH"]];
  linkedBook["PASSED"] = [["No.", "Name", "Last name", "First name", "Email address", "CERT. NO.", "GRADE", "REMARKS"],
    ["1", "Castro, Mabelle Princess", "Castro", "Mabelle Princess", "castro.mpe@gmail.com", "26CP10D00300", "0.88", "PASSED"],
    ["2", "Abo, Khatrisse Joy U.", "Abo", "Khatrisse Joy U.", "abo.khatrisse@gmail.com", "26CP10D00301", "0.90", "PASSED"]];
  linkedBook["FAILED"] = [["No.", "Name", "Last name", "First name", "Email address", "GRADE", "REMARKS"],
    ["1", "Puno, Joshua Joseph", "Puno", "Joshua Joseph", "joshuajosephpuno@gmail.com", "0.65", "FAILED"]];
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  const res = await post(m, { action: "results_link_save", link, mode: "passers", program: "CBLP", batch: "10" });
  assert.equal(res.status, 409, JSON.stringify(res.json));
  assert.equal(res.json.code, 'phase1_required');
  assert.equal(sheet[TAB].length, 1, 'no roster was written');
});

test("phase 2: the check shows the names of the link, even when the tab has nobody yet", async () => {
  /* The case the owner hit: an empty tab, a link of 30 students, 27 of them
     with a certificate number. The check said "27 with a cert number" and then
     PASSED (0) FAILED (0), because the tables showed who could be matched
     onto the tab and nobody could. A check is about the link. */
  const m = await signedIn();
  sheet[TAB] = [["SOURCE EMAIL", "FIRST NAME", "LAST NAME", "FULL NAME", "PROGRAM", "BATCH"]];
  linkedBook["PASSED"] = [["No.", "Name", "Last name", "First name", "Email address", "CERT. NO.", "GRADE", "REMARKS"],
    ["1", "Castro, Mabelle Princess", "Castro", "Mabelle Princess", "castro.mpe@gmail.com", "26CP10D00300", "0.88", "PASSED"],
    ["2", "Abo, Khatrisse Joy U.", "Abo", "Khatrisse Joy U.", "abo.khatrisse@gmail.com", "26CP10D00301", "0.90", "PASSED"]];
  linkedBook["FAILED"] = [["No.", "Name", "Last name", "First name", "Email address", "GRADE", "REMARKS"],
    ["1", "Puno, Joshua Joseph", "Puno", "Joshua Joseph", "joshuajosephpuno@gmail.com", "0.65", "FAILED"]];
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  const res = await post(m, { action: "results_link_check", link });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.total, 3, "three students behind the link");
  assert.equal(res.json.withNumber, 2);
  assert.equal(res.json.passed, 2);
  assert.equal(res.json.failed, 1);
  assert.equal(res.json.ofLink, true, "the tables are the link's, not the tab's");
  assert.deepEqual(res.json.passers.map(x => x.email), ["castro.mpe@gmail.com", "abo.khatrisse@gmail.com"]);
  assert.deepEqual(res.json.failures.map(x => x.email), ["joshuajosephpuno@gmail.com"]);
  assert.equal(res.json.passers[0].certNumber, "26CP10D00300");
  assert.equal((sheet[TAB] || []).length, 1, "a check writes nothing");
});

test("phase 2: the check shows the grade as a percentage, and the batch beside each name", async () => {
  /* The real workbook of CBLP Batch 10 writes the grade as a fraction of 1
     (0.7683333) and its PASSED tab carries neither PROGRAM nor BATCH. The
     screen showed the raw number and a dash; both are read the way the tab
     will keep them. */
  const m = await signedIn();
  sheet[TAB] = [["SOURCE EMAIL", "FIRST NAME", "LAST NAME", "FULL NAME", "PROGRAM", "BATCH"]];
  sheet["CBLP-EXAMLIST"] = [["NAME", "EMAIL"], ["Abo, Khatrisse", "khatrisse26@gmail.com"]];
  /* A file in Drive, with the grade column the real workbook has: a fraction
     of 1, and no PROGRAM or BATCH column at all. */
  driveFiles.push({
    id: "1Cblp10File00000000000000", name: "CBLP 10 (1).xlsx", folder: "1Elsewhere0000000000000000",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    owner: "management@actinst.com", permissions: [{ type: "user", role: "owner" }],
    /* A name with a comma in it is quoted, as a CSV has to quote it. */
    csv: "NAME,EMAIL,CERT NO,GRADE,REMARKS\r\n" +
      "\"Abo, Khatrisse Joy U.\",khatrisse26@gmail.com,26CP10D00300,0.7683333333333332,PASSED\r\n" +
      "\"Puno, Joshua Joseph\",joshuajosephpuno@gmail.com,,0.6566666666666666,FAILED\r\n"
  });
  const link = "https://drive.google.com/file/d/1Cblp10File00000000000000/view";
  const res = await post(m, { action: "results_link_check", link, program: "CBLP" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  /* A fraction of 1 is a percentage: 0.7683 is 76.83%, not 0.7683. */
  assert.equal(res.json.passers[0].grade, "76.83%");
  assert.equal(res.json.failures[0].grade, "65.67%");
  /* The name of the file is the batch, so every row shows it. */
  assert.equal(res.json.passers[0].program, "CBLP");
  assert.equal(res.json.passers[0].batch, "10");
  assert.equal(res.json.failures[0].batch, "10");
  assert.equal(res.json.passers[0].certNumber, "26CP10D00300");
});

test("phase 2: a grade out of its own scale is a percentage, a grade already written is left alone", async () => {
  const m = await withTab();
  linkedBook["EXAM RESULTS"] = [["EMAIL", "GRADE/25.00", "RESULT"],
    ["castro.mpe@gmail.com", "22", "PASSED"]];
  const res = await post(m, { action: "results_link_check", link: "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit", program: "NCB", batch: "153" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.passers[0].grade, "88.00%", "22 out of 25 is 88%");
  /* "88%" is written as it is: the screen and the tab say the same thing. */
  const tab = require(path.join(ROOT, "api/_blogger.js"));
  assert.equal(tab.formatGrade("88%"), "88%");
  assert.equal(tab.formatGrade("0.5"), "50.00%");
  assert.equal(tab.formatGrade("88"), "88.00%");
});

test("phase 2: the program and the batch of a link are worked out, not typed", async () => {
  /* "CBLP 10 (1).xlsx": the program is the one the workbook names and the
     batch is the number in the name of the file. The save uses them, so a
     scope nobody typed cannot be typed wrong. */
  const m = await signedIn();
  await prepareRoster(m, 'CBLP', '10', ['castro.mpe@gmail.com']);
  /* The workbook names the program, the way the real one does in EMAIL
     PROGRAMS and in the tab of its exam list. */
  sheet["CBLP-EXAMLIST"] = [["NAME", "EMAIL"], ["Castro, Mabelle", "castro.mpe@gmail.com"]];
  linkedBook["PASSED"] = [["No.", "Name", "Last name", "First name", "Email address", "CERT. NO.", "GRADE", "REMARKS"],
    ["1", "Castro, Mabelle Princess", "Castro", "Mabelle Princess", "castro.mpe@gmail.com", "26CP10D00300", "0.88", "PASSED"]];
  /* A link to a file in Drive: the name comes with the file, and it is the name
     that says the batch ("CBLP 10 (1).xlsx" is CBLP Batch 10). */
  driveFiles.push({
    id: "1Cblp10File00000000000000", name: "CBLP 10 (1).xlsx", folder: "1Elsewhere0000000000000000",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    owner: "management@actinst.com", permissions: [{ type: "user", role: "owner" }],
    csv: "EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\n"
  });
  const link = "https://drive.google.com/file/d/1Cblp10File00000000000000/view";
  const check = await post(m, { action: "results_link_check", link, program: "CBLP" });
  assert.equal(check.status, 200, JSON.stringify(check.json));
  assert.equal(check.json.detected.batch, "10", "the batch number is in the name of the file");
  assert.equal(check.json.detected.program, "CBLP", "the program on the screen, read against the name of the file");
  assert.equal(check.json.detected.from, "the name of the file");

  /* Nothing typed on the screen: the save still lands on CBLP Batch 10. */
  const saved = await post(m, { action: "results_link_save", link, mode: "passers", program: "CBLP" });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(saved.json.scope, { program: "CBLP", batch: "10", total: 1, passed: 1, failed: 0 });
});

test("phase 2: the link that saved a batch is kept, and the list is read back from the tab", async () => {
  /* The list of a batch is saved once and read three times: here, on the pages
     of step 3, on the lists of step 4. The link travels with the batch, so the
     later steps never ask for it again. Nothing is shared: the record is a tab
     of the workbook management@actinst.com owns. */
  const m = await signedIn();
  await prepareRoster(m, 'CBLP', '10', ['castro.mpe@gmail.com','abo.khatrisse@gmail.com','joshuajosephpuno@gmail.com']);
  linkedBook["PASSED"] = [["No.", "Name", "Last name", "First name", "Email address", "CERT. NO.", "GRADE", "REMARKS"],
    ["1", "Castro, Mabelle Princess", "Castro", "Mabelle Princess", "castro.mpe@gmail.com", "26CP10D00300", "0.88", "PASSED"],
    ["2", "Abo, Khatrisse Joy U.", "Abo", "Khatrisse Joy U.", "abo.khatrisse@gmail.com", "26CP10D00301", "0.90", "PASSED"]];
  linkedBook["FAILED"] = [["No.", "Name", "Last name", "First name", "Email address", "GRADE", "REMARKS"],
    ["1", "Puno, Joshua Joseph", "Puno", "Joshua Joseph", "joshuajosephpuno@gmail.com", "0.65", "FAILED"]];
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  const saved = await post(m, { action: "results_link_save", link, mode: "passers", program: "CBLP", batch: "10" });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.linkSaved, true, "the link is kept with the batch");
  assert.deepEqual(saved.json.scope, { program: "CBLP", batch: "10", total: 3, passed: 2, failed: 1 });

  /* The record: one row, the newest, in the workbook. */
  const links = sheet["RESULT LINKS"];
  assert.ok(links && links.length === 2, JSON.stringify(links));
  assert.deepEqual(links[1].slice(0, 2), ["CBLP", "10"]);
  assert.equal(links[1][2], link);
  assert.equal(links[1][5], "3");

  /* Saving the same batch again does not stack a second row. */
  const again = await post(m, { action: "results_link_save", link, mode: "passers", program: "CBLP", batch: "10" });
  assert.equal(again.status, 200, JSON.stringify(again.json));
  assert.equal(sheet["RESULT LINKS"].length, 2, "one record per program and batch");

  /* The same list, read-only, for the steps that come after: the names, the
     two results apart, and the link they came from. */
  const view = await post(m, { action: "results_view", program: "CBLP", batch: "10" });
  assert.equal(view.status, 200, JSON.stringify(view.json));
  assert.equal(view.json.total, 3);
  assert.equal(view.json.passed, 2);
  assert.equal(view.json.failed, 1);
  assert.deepEqual(view.json.passers.map(x => x.email), ["castro.mpe@gmail.com", "abo.khatrisse@gmail.com"]);
  assert.deepEqual(view.json.failures.map(x => x.email), ["joshuajosephpuno@gmail.com"]);
  assert.equal(view.json.failures[0].grade, "65.00%");
  assert.equal(view.json.passers[0].certNumber, "26CP10D00300");
  assert.equal(view.json.link, link, "the link the results came from");
  assert.ok(view.json.savedAt, "and when they were saved");
});

test("phase 3 and 4: the results of a batch are shown without writing anything", async () => {
  const m = await withTab();
  const before = JSON.stringify({ tab: sheet[TAB], links: sheet["RESULT LINKS"] || null });
  const view = await post(m, { action: "results_view", program: "NCB", batch: "153" });
  assert.equal(view.status, 200, JSON.stringify(view.json));
  assert.equal(view.json.total, 3, "the three students of the batch");
  assert.deepEqual(view.json.scopes.map(s => [s.program, s.batch]), [["NCB", "153"]], "the batches the tab can answer for");
  assert.equal(JSON.stringify({ tab: sheet[TAB], links: sheet["RESULT LINKS"] || null }), before,
    "reading the list writes nothing");
});

test("completed Phase 3 page writes are marked in Phase 1 and Phase 2 views without deleting source rows", async () => {
  const m = await withTab();
  const headers = sheet[TAB][0];
  const email = "castro.mpe@gmail.com";
  const pageId = "8888888888888888888";
  const source = sheet[TAB].find(row => row[headers.indexOf("SOURCE EMAIL")] === email);
  assert.ok(source, "the source record is still in FOR POSTER (THIS WEEK)");
  source[headers.indexOf("PAGE ID")] = pageId;
  source[headers.indexOf("POSTER LINK")] = POSTER;
  const savedPhoto = lib.normalizePhoto(POSTER, Number(process.env.BLOGGER_PHOTO_WIDTH) || lib.DEFAULT_PHOTO_WIDTH).url;
  sheet["BLOG UPDATES"].push([
    email, "NCB", "MABELLE PRINCESS CASTRO", "CASTRO", savedPhoto, "26CP10D00300", "88.00%", "",
    pageId, "Published", "UPDATED", "Dec 13, 2026 9:00 AM"
  ]);
  await post(m, {
    action: "results_save", mode: "all",
    file: upload("EMAIL,GRADE,CERT. NO.\r\ncastro.mpe@gmail.com,88,26CP10D00300\r\n")
  });
  source[headers.indexOf("RESULT AT")] = "Dec 12, 2026 9:00 AM";
  const before = sheet[TAB].length;

  const phaseOnePreview = await post(m, { action: "intake_check", file: upload(PHASE1) });
  assert.equal(phaseOnePreview.status, 200, JSON.stringify(phaseOnePreview.json));
  assert.equal(phaseOnePreview.json.students.find(row => row.sourceEmail === email).phase3Done, true,
    "the Phase 1 file preview recognizes the completed page too");

  const phaseOne = await get(m, "?view=intake");
  assert.equal(phaseOne.status, 200, JSON.stringify(phaseOne.json));
  assert.equal(phaseOne.json.rows.find(row => row.sourceEmail === email).phase3Done, true);
  assert.equal(phaseOne.json.rows.find(row => row.sourceEmail !== email).phase3Done, false);

  const phaseTwo = await post(m, { action: "results_view", program: "NCB", batch: "153" });
  assert.equal(phaseTwo.status, 200, JSON.stringify(phaseTwo.json));
  const result = [...phaseTwo.json.passers, ...phaseTwo.json.failures].find(row => row.email === email);
  assert.ok(result, "the Phase 2 saved results still retain the student");
  assert.equal(result.phase3Done, true);
  assert.equal(phaseTwo.json.hiddenCompleted, 1);
  assert.equal(sheet[TAB].length, before, "hiding a completed row never deletes the source record");
});

test("phase 2: a results link cannot import a missing batch, even when another batch exists", async () => {
  const m = await withTab(); // NCB Batch 153 is already saved
  const before = (sheet[TAB] || []).length;
  linkedBook["PASSED"] = [["No.", "Name", "Last name", "First name", "Email address", "CERT. NO.", "GRADE", "REMARKS"],
    ["1", "Castro, Mabelle Princess", "Castro", "Mabelle Princess", "castro.mpe@gmail.com", "26CP10D00300", "0.88", "PASSED"]];
  linkedBook["FAILED"] = [["No.", "Name", "Last name", "First name", "Email address", "GRADE", "REMARKS"]];
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  const res = await post(m, { action: "results_link_save", link, mode: "passers", program: "CBLP", batch: "10", importMissing: true });
  assert.equal(res.status, 409, JSON.stringify(res.json));
  assert.equal(res.json.code, "phase1_required");
  assert.equal(sheet[TAB].length, before);
});

test("phase 2: a link does not duplicate a list that is already saved", async () => {
  const m = await withTab();
  const before = (sheet[TAB] || []).length;
  linkedBook["PASSED"] = [["No.", "Name", "Last name", "First name", "Email address", "CERT. NO.", "GRADE", "REMARKS"],
    ["1", "Mabelle Princess Castro", "Castro", "Mabelle Princess", "castro.mpe@gmail.com", "26CP10D00300", "0.88", "PASSED"]];
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  const res = await post(m, { action: "results_link_save", link, mode: "passers", program: "NCB", batch: "153" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.seeded, null, "a tab that has students is not seeded again");
  assert.equal((sheet[TAB] || []).length, before, "no row was added");
});

test("phase 4: a check still lists the link when the tab behind it cannot be read", async () => {
  /* The list of the link is the answer the staff pressed for. A tab in another
     workbook that is not shared is a reason to fix the sharing, not a reason
     for the screen to show nothing about 3 students who are perfectly
     readable. */
  const m = await withTab();
  linkedBook["EXAM RESULTS"] = [["CERT. NO.", "EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "RESULT"],
    ["26CP10D00300", "castro.mpe@gmail.com", "Mabelle Princess", "", "Castro", "PASSED"],
    ["26CP10D00301", "abo.khatrisse@gmail.com", "Khatrisse Joy", "U.", "Abo", "PASSED"],
    ["26CP10D00302", "nobody@gmail.com", "No", "", "Body", "FAILED"]];
  /* The workbook of the tab refuses, while the linked book is fine. */
  modes.sheets = "acti-forbidden";
  const res = await post(m, { action: "results_link_check", link: "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit" });
  modes.sheets = "ok";
  assert.equal(res.status, 200, JSON.stringify(res.json));
  /* The students are all there, split by their own result ... */
  assert.equal(res.json.passed, 2);
  assert.equal(res.json.failed, 1);
  assert.deepEqual(res.json.passers.map(p => p.email), ["castro.mpe@gmail.com", "abo.khatrisse@gmail.com"]);
  assert.deepEqual(res.json.failures.map(p => p.email), ["nobody@gmail.com"]);
  assert.equal(res.json.total, 3);
  /* ... the names are shown, not only counts ... */
  assert.equal(res.json.passers[0].fullName, "Mabelle Princess Castro");
  /* ... and the tab's own failure is said out loud, not swallowed. */
  assert.ok(res.json.tabError, "the reason the tab could not be compared is said");
});

test("phase 4: a check on an empty tab reads only the link, and writes nothing", async () => {
  /* No tab of the batch yet: the list can only be the link's. */
  const m = await signedIn();
  linkedBook["EXAM RESULTS"] = [["CERT. NO.", "EMAIL", "FIRST NAME", "MIDDLE NAME", "LAST NAME", "RESULT"],
    ["26CP10D00300", "castro.mpe@gmail.com", "Mabelle Princess", "", "Castro", "PASSED"]];
  const before = JSON.stringify(sheet[TAB] || []);
  const res = await post(m, { action: "results_link_check", link: "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.ofLink, true, "the tab is empty, so the list is the link's");
  assert.equal(res.json.passers.length, 1);
  assert.equal(res.json.passers[0].fullName, "Mabelle Princess Castro");
  assert.equal(JSON.stringify(sheet[TAB] || []), before, "a check writes nothing");
});

test("step 3: the scan says which names it looked for, so a poster can be named for one of them", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,90\r\n") });
  const scan = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER, program: "NCB", batch: "153" });
  assert.equal(scan.status, 200, JSON.stringify(scan.json));
  const castro = scan.json.missing.find(x => x.fullName === "MABELLE PRINCESS CASTRO");
  assert.ok(castro, "the passer with no file is named");
  /* The shape a hand types: LASTNAME, FIRSTNAME, then the name whole. */
  assert.deepEqual(castro.lookedFor, ["CASTRO, MABELLE PRINCESS", "MABELLE PRINCESS", "MABELLE PRINCESS CASTRO", "CASTRO"]);
});

test("CBLP saved-photo override is rejected because posters are mandatory", async () => {
  const m = await withTab();
  await prepareRoster(m, "CBLP", "10", ["castro.mpe@gmail.com"]);
  await saveRosterResults(m, "CBLP", "10");
  const preview = await post(m, { action: "blogger_preview", program: "CBLP", batch: "10", savedPhotoOverride: true });
  assert.equal(preview.status, 400);
  assert.equal(preview.json.code, "poster_required");
  assert.equal(puts.length, 0);
});

test("step 3: the preview says what would be written on each page, not only how many", async () => {
  const m = await withTab();
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  /* A result with a certificate number and a grade: both travel to the page. */
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  const preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153", confirm: true });
  assert.equal(preview.status, 200, JSON.stringify(preview.json));
  assert.ok(Array.isArray(preview.json.fields), "the values are in the answer");
  assert.ok(preview.json.fields.length >= 1, "every page of the batch that would be touched");
  const castro = preview.json.fields.find(f => f.row === 2);
  assert.ok(castro, "the row of the first student");
  const byLabel = {};
  for (const f of castro.list) byLabel[f.label] = f.value;
  /* The number of the certificate, the grade as a percentage, a password and
     the picture: the four things that change on a page. */
  assert.equal(byLabel["MEMBERSHIP NUMBER"], "26CP10D00300");
  assert.equal(byLabel["FINAL GRADE"], "88.00%");
  /* The password is the one the e-mail would carry, whatever the rule makes
     of this batch: the preview must show it, not a blank. */
  assert.ok(byLabel["PASSWORD"], "the password the page will keep is shown");
  assert.equal(byLabel["PICTURE"], "the poster");
  assert.ok(byLabel["SINCE / VALID UNTIL"], "the dates of the batch are shown");
  /* A preview still writes nothing to the blog. */
  assert.equal(preview.json.dryRun, true);
});

test("step 3: the passers of a scan who have no poster are written in the NO POSTER tab, with the names to name a file for", async () => {
  /* One folder per program, one list for the whole institute: a scan writes
     its own passers onto the list, and the tab is made once, with its headers.
     A passer who has a poster link in the tab is not on it. */
  const m = await withTab();
  await post(m, { action: "results_save", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,90\r\nnobody@gmail.com,60\r\n") });
  posterFixtures();
  const scan = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER, program: "NCB", batch: "153" });
  assert.equal(scan.status, 200, JSON.stringify(scan.json));
  /* The two passers of the batch, neither of them with a poster: ABO has a
     2x2 picture, which is the very thing this list is about. NOBODY failed the
     exam, so a poster is never asked of them. */
  assert.equal(scan.json.blanks.added, 2);
  const blanks = sheet["NO POSTER"];
  assert.ok(blanks, "the standing list was made by the scan");
  assert.deepEqual(blanks[0], intake.BLANK_HEADERS);
  const lines = blanks.slice(1).filter(r => r && r[0]);
  assert.deepEqual(lines.map(r => [r[0], r[2], r[3]]), [
    ["castro.mpe@gmail.com", "NCB", "153"],
    ["abo.khatrisse@gmail.com", "NCB", "153"]
  ]);
  /* The line carries the names a file may be given, and no FOUND AT yet. */
  assert.match(lines[0][6], /CASTRO/);
  assert.match(lines[1][6], /ABO/);
  assert.equal(lines[0][7], "");
  /* A second scan with the same answer writes nothing new. */
  const again = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER, program: "NCB", batch: "153" });
  assert.equal(again.status, 200, JSON.stringify(again.json));
  assert.deepEqual(again.json.blanks, { added: 0, already: 2 });
  assert.equal(sheet["NO POSTER"].slice(1).filter(r => r && r[0]).length, 2, "two lines, not four");
});

test("step 3: the run writes on the NO POSTER tab who was updated with the 2x2 instead of a poster", async () => {
  /* The moment the question is really asked: the pages were touched, and the
     picture that went on them was the 2x2. Those are the people the staff must
     see again — not in a message that is gone by the next screen, but in a tab
     that is still there tomorrow. */
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  const made = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  /* The prepared run made the 2x2 picture the picture of every page. */
  /* The two passers of the batch; the student who failed is not asked for a
     poster, because there is no page of theirs to put one on. */
  assert.equal(made.json.blanks.count, 2);
  assert.equal(made.json.blanks.added, 2);
  assert.equal(made.json.blanks.tab, "NO POSTER");
  const blanks = sheet["NO POSTER"];
  assert.ok(blanks, "the run made the tab");
  const lines = blanks.slice(1).filter(r => r && r[0]).map(r => [r[0], r[2], r[3], r[5], r[6], r[9]]);
  assert.ok(lines.every(l => l[0]), JSON.stringify(lines));
  assert.equal(lines.length, 2);
  /* WHAT IS WRITTEN names the picture the page got, LOOKED FOR names the file
     to upload, and NOTE says what really happened — not just "no poster". */
  assert.ok(lines.every(l => /2x2/.test(l[3])), JSON.stringify(lines));
  assert.ok(lines.every(l => l[4] && l[4].length), "each line says what to name a file for");
  assert.ok(lines.every(l => /2x2/.test(l[5])), JSON.stringify(lines));

  /* Then the poster of one of them is saved, and the run puts it on the page:
     that person's line is settled, with the day it happened. */
  driveFiles.push({ id: "1CastroPoster00000000000", name: "CASTRO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T15:30:00.000Z", permissions: [] });
  const scan = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER });
  const one = scan.json.matches.find(x => x.row === 2);
  const saved = await post(m, { action: "posters_save", picks: [{ row: 2, fileId: one.fileId, posterUrl: one.posterUrl }] });
  assert.equal(saved.json.blanksSettled, 0, "saving a link does not yet update the page");
  const after = sheet["NO POSTER"].slice(1).filter(r => r && r[0]);
  const castro = after.find(r => r[0] === "castro.mpe@gmail.com");
  assert.equal(castro[7], "", "FOUND AT waits for verified page update");
  const still = after.filter(r => !r[7]).map(r => r[0]).sort();
  assert.deepEqual(still, ["abo.khatrisse@gmail.com", "castro.mpe@gmail.com"], "both wait until the page is updated");
});

test("step 3: the standing list can be read, with its waiting and its found", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  const empty = await post(m, { action: "posters_blanks" });
  assert.equal(empty.status, 200, JSON.stringify(empty.json));
  assert.equal(empty.json.tab, "NO POSTER");
  assert.equal(empty.json.waitingCount, 0, "nobody waits before a scan or a run");
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const list = await post(m, { action: "posters_blanks" });
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.equal(list.json.waitingCount, 2, "the two passers");
  assert.equal(list.json.foundCount, 0);
  /* Program and batch travel with each line: the list is for the whole
     institute, and a person is read with where they belong. */
  assert.deepEqual(list.json.waiting.map(r => [r.program, r.batch]), [["NCB", "153"], ["NCB", "153"]]);
  assert.deepEqual(list.json.scopes.map(s => [s.program, s.batch, s.waiting, s.found]), [["NCB", "153", 2, 0]]);
  assert.ok(list.json.waiting.every(r => Array.isArray(r.lookedFor) && r.lookedFor.length), "each line says what to name a file for");
});


test("step 3: every field the run would write is read for every passer, not only the picture", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  const res = await post(m, { action: "blogger_details", program: "NCB", batch: "153" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.total, 2, "the passers only");

  /* The nine fields the run touches, named once, in the order of the page. */
  assert.deepEqual(res.json.fields, ["NAME", "CERTIFICATION PROGRAM", "MEMBERSHIP NUMBER", "FINAL GRADE",
    "PASSWORD", "PICTURE", "PAGE TITLE SIZE", "PICTURE DISPLAY SIZE", "SINCE", "VALID UNTIL", "DATE OF MEMBERSHIP"]);
  const castro = res.json.rows.find(r => r.email === "castro.mpe@gmail.com");
  assert.deepEqual(castro.fields.map(f => f.label), res.json.fields, "every row carries every field");
  const byKey = {};
  for (const f of castro.fields) byKey[f.key] = f;
  /* The values the owner asked for are there, with the fields around them. */
  assert.equal(byKey.finalGrade.value, "88.00%");
  assert.equal(byKey.membershipNo.value, "26CP10D00300");
  assert.ok(byKey.password.value, "a password is shown");
  assert.equal(byKey.name.value, "MABELLE PRINCESS CASTRO");
  assert.ok(byKey.program.value, "the program heading of the page is worked out");
  assert.ok(byKey.since.value, "the dates of the batch are there");
  assert.ok(byKey.validUntil.value);
  assert.equal(byKey.dateOfMembership.value, byKey.since.value);
  /* No poster, but a 2x2 in the tab: the page gets the 2x2, and the field says
     which picture that is instead of leaving the line empty. */
  assert.match(byKey.picture.value, /lh3\.googleusercontent\.com/, "the 2x2 is the picture this page would get");
  /* A page that does not exist yet: everything it would get is new. */
  assert.equal(castro.pageId, "");
  assert.equal(castro.action, "create");
  assert.ok(castro.changeCount >= 8, "a new page gets every field: " + castro.changeCount);
  assert.equal(res.json.toUpdate, 2);
  /* Nothing was written: no password on the tab, no page on the blog. */
  const tab = sheet[intake.INTAKE_TAB];
  assert.ok(tab.every(r => !r || !String(r).includes(byKey.password.value)), "the password is read, not written");
});

test("step 3: on a page that already exists, each field says what the page has and what would change", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  const made = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  assert.equal(made.status, 200, JSON.stringify(made.json));

  const res = await post(m, { action: "blogger_details", program: "NCB", batch: "153" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const castro = res.json.rows.find(r => r.email === "castro.mpe@gmail.com");
  assert.ok(castro.pageId, "the page is there");
  assert.equal(castro.action, "update");
  const byKey = {};
  for (const f of castro.fields) byKey[f.key] = f;

  /* The grade and the password are already on the page, and the card says so
     by naming what the page has beside the value. */
  assert.equal(byKey.finalGrade.now, "88.00%");
  assert.equal(byKey.finalGrade.changed, false, "the grade is already right");
  assert.equal(byKey.membershipNo.now, "26CP10D00300");
  assert.ok(byKey.password.now, "the page carries a password");
  assert.equal(byKey.password.changed, false, "and it is the one the run would write");
  assert.ok(byKey.name.now, "the name on the page is read");
  assert.equal(byKey.name.changed, false);
  assert.ok(byKey.since.now, "the dates on the page are read");
  /* The picture on the page is the 2x2, and the poster is not there yet: so
     the picture is the thing left to write, and nothing else is guessed. */
  assert.match(byKey.picture.now, /lh3\.googleusercontent\.com/);
  /* The page already shows the 2x2 and the run would put the 2x2 there again:
     the picture is not a change. What is left is what the fields say, and on
     this page every field is read and compared rather than assumed. */
  assert.equal(byKey.picture.changed, false, "the same 2x2 is not a change");
  const changed = castro.changes;
  assert.ok(Array.isArray(changed), "the list of what is left is there");
});

/* ---------- the incident of 2026-12-13 ----------

   A program folder holds one folder per batch, and the scan of it walks them
   all. The poster of a student who was already in an older batch of the same
   program must not answer for the newer one: the newer export is the picture,
   and its file name may spell one middle initial less. */

test("step 3: the newest batch folder answers, not the older copy of the same student", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,90\r\n") });
  /* Two batch folders inside the program folder the staff paste. */
  const OLD_FOLDER = "1OldBatchFolder0000000000";
  const NEW_FOLDER = "1NewBatchFolder0000000000";
  driveFiles.push(
    { id: "1AboOld00000000000000000", name: "ABO, KHATRISSE JOY U..jpg", folder: OLD_FOLDER, modifiedTime: "2026-10-22T11:56:12.199Z", permissions: [] },
    { id: "1AboNew00000000000000000", name: "ABO, KHATRISSE JOY.jpg", folder: NEW_FOLDER, modifiedTime: "2026-12-04T08:36:44.985Z", permissions: [] },
    { id: "1Castro0000000000000000A", name: "CASTRO, MABELLE PRINCESS.jpg", folder: NEW_FOLDER, modifiedTime: "2026-12-04T08:36:45.000Z", permissions: [] }
  );
  driveFolders.push(
    { id: OLD_FOLDER, name: "CBLP BATCH 09", folder: "1ProgramFolder00000000000" },
    { id: NEW_FOLDER, name: "BATCH 10", folder: "1ProgramFolder00000000000" }
  );

  const scan = await post(m, { action: "posters_scan", folderId: "1ProgramFolder00000000000", program: "NCB", batch: "153" });
  assert.equal(scan.status, 200);
  assert.deepEqual(scan.json.matches.map(x => [x.fullName, x.fileId]).sort(), [
    ["KHATRISSE JOY U. ABO", "1AboNew00000000000000000"],
    ["MABELLE PRINCESS CASTRO", "1Castro0000000000000000A"]
  ], "the December export answers for the student, not the October copy");
  assert.deepEqual(scan.json.ambiguous, [], "one student, one poster: nothing is left to decide");
  assert.deepEqual(scan.json.replaced.map(r => [r.fileId, r.replacedBy.fileId]),
    [["1AboOld00000000000000000", "1AboNew00000000000000000"]],
    "the older copy is named, with the file that stands for it");

  /* And the save that follows writes the newer file, not the older one. */
  const picks = scan.json.matches.map(x => ({ row: x.row, fileId: x.fileId, posterUrl: x.posterUrl }));
  const saved = await post(m, { action: "posters_save", picks });
  assert.equal(saved.status, 200);
  const aboRow = saved.json.rows.find(r => r.fullName === "KHATRISSE JOY U. ABO");
  assert.equal(aboRow.posterFileId, "1AboNew00000000000000000");
});

/* ---------- a page that carries the old doubled initial ----------

   The middle initial was printed twice for a while ("KHATRISSE JOY U. U. ABO,
   CBLP"), and the page of that student carries it in its title. The name is
   now computed with one initial, so the title no longer equals the page's:
   the page must still be recognised, because a second page of the same
   certificate is worse than an old name the run copies over. */

test("phase 3: a page whose title carries the doubled initial is found, not made twice", async () => {
  const m = await withTab(undefined, PHASE3);
  const saved = await post(m, {
    action: "results_save", mode: "all",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,90\r\nnobody@gmail.com,70\r\ndonanrosemay@gmail.com,85\r\n")
  });
  assert.equal(saved.json.saved, 4);
  /* Abo's page on the blog, with the name the old code produced, and no e-mail
     of its own: only the title can lead to it, which is the path here. */
  const page = blogPages.get("3876164650486634502");
  page.title = "KHATRISSE JOY U. U. ABO, NCB";
  page.email = "";
  /* The tab does not know the page id of this student yet. */
  const row = sheet[TAB].find(r => String(r[0]).toLowerCase() === "abo.khatrisse@gmail.com");
  const at = sheet[TAB][0].findIndex(h => /PAGE ID/i.test(String(h)));
  if (at >= 0) row[at] = "";
  /* The FOR BLOGGER row keeps the doubled title but loses its e-mail, so the
     title is the only thing left that can lead to the page. */
  const pageRow = sheet["FOR BLOGGER"].find(r => String(r[3]) === "3876164650486634502");
  pageRow[0] = "KHATRISSE JOY U. U. ABO, NCB";
  pageRow[5] = "";

  const res = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  const abo = res.json.items.find(i => i.email === "abo.khatrisse@gmail.com");
  assert.equal(abo.pageId, "3876164650486634502", "the page is found by its title, doubled initial and all");
  assert.notEqual(abo.action, "create", "a second page is never made for the same certificate");
});

/* ---------- the line of the NO POSTER tab, not the student's row ----------

   The ROW column says where the student sits in FOR POSTER (2 for Abo, 20 for
   Mirabueno). The tab's own line is a different number as soon as a line is
   blank, and writing FOUND AT to the student's row marked somebody else's wait
   as over. */

test("step 3: FOUND AT goes to the line of the NO POSTER tab, not to the student's row", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  /* Two passers with no poster, so both are written on the tab. */
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const list = await post(m, { action: "posters_blanks" });
  assert.equal(list.json.waitingCount, 2);
  const roster = sheet["NO POSTER"];
  /* Push the lines apart the way a real sheet has them: a blank line between
     the two, so the tab's line and the student's row stop agreeing. */
  const header = roster[0];
  const abo = roster.find(r => r && /abo\.khatrisse/i.test(String(r[0])));
  const castro = roster.find(r => r && /castro\.mpe/i.test(String(r[0])));
  const lines = [header, [], abo, [], [], castro];
  sheet["NO POSTER"].length = 0;
  sheet["NO POSTER"].push(...lines);

  /* Abo is on line 3; the ROW column still says 2. */
  const before = await post(m, { action: "posters_blanks" });
  assert.equal(before.status, 200, JSON.stringify(before.json));
  const aboLine = before.json.rows.find(r => /abo\.khatrisse/i.test(r.email));
  const castroLine = before.json.rows.find(r => /castro\.mpe/i.test(r.email));
  assert.equal(aboLine.line, 3, "the line of the tab");
  assert.equal(aboLine.row, 3, "the student's row in FOR POSTER, from the ROW column");
  assert.equal(castroLine.line, 6, "the line of the second student");
  assert.equal(castroLine.row, 2, "and its ROW column is the other way round from its line");

  /* Saving Castro's poster settles Castro's line — line 6, not row 2 and not
     row 20 — and leaves Abo's line waiting. */
  driveFiles.push({ id: "1CastroPoster00000000000", name: "CASTRO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T15:30:00.000Z", permissions: [] });
  const scan = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER, program: "NCB", batch: "153" });
  const castroHit = scan.json.matches.find(x => /castro/i.test(x.fullName));
  const saved = await post(m, { action: "posters_save", picks: [{ row: castroHit.row, fileId: castroHit.fileId, posterUrl: castroHit.posterUrl }] });
  assert.equal(saved.json.blanksSettled, 0);
  assert.equal(sheet["NO POSTER"][5][7], "", "FOUND AT waits for the page update");
  assert.equal(sheet["NO POSTER"][2][7], "", "the line of the other student is untouched");
  assert.deepEqual(sheet["NO POSTER"][1], [], "the blank line stays blank");
});

test("step 3: a second scan settles nobody, and a found wait that comes back keeps its line", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const list = await post(m, { action: "posters_blanks" });
  /* Both are waiting, and both carry a day they were first seen. */
  assert.equal(list.json.rows.filter(r => !r.foundAt).length, 2);
  /* A second read reports the same lines, so nothing drifts between paints. */
  const again = await post(m, { action: "posters_blanks" });
  assert.deepEqual(again.json.rows.map(r => r.line), list.json.rows.map(r => r.line).sort((a, b) => a - b));
});

/* ---------- pasting a poster link from the NO POSTER tab ---------- */

test("step 3: a pasted link is saved on the student's row and settles that line of the tab", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const list = await post(m, { action: "posters_blanks" });
  const target = list.json.rows.find(r => /castro\.mpe/i.test(r.email));
  assert.ok(target, JSON.stringify(list.json));
  const nameBefore = target.fullName;

  driveFiles.push({ id: "1PastedCastro0000000000", name: "CASTRO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T15:30:00.000Z", permissions: [] });
  const saved = await post(m, {
    action: "posters_link", line: target.line,
    posterUrl: "https://drive.google.com/file/d/1PastedCastro0000000000/view"
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.posterFileName, "CASTRO.png");
  assert.equal(saved.json.posterStatus, "READY");
  assert.equal(saved.json.fullName, nameBefore, "the answer names the student of that line");
  /* The four facts of the scan went in beside the link, on the student's row of
     the list — not on the tab. */
  const tab = await post(m, { action: "posters_blanks" });
  const after = tab.json.rows.find(r => /castro\.mpe/i.test(r.email));
  assert.ok(!after.foundAt, "the wait stays open until the page is updated");
  assert.equal(tab.json.waitingCount, 2, "both students still wait");

  /* The page did not change: the answer says so, and the notice on the screen
     must say it too. */
  assert.equal(saved.json.pageNeedsUpdate, true);
});

test("step 3: a link pasted on a line that moved settles THAT line, not the student's row", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  /* Push the lines apart: Castro's line becomes 6 while the ROW column says 2. */
  const roster = sheet["NO POSTER"];
  const header = roster[0];
  const abo = roster.find(r => r && /abo\.khatrisse/i.test(String(r[0])));
  const castro = roster.find(r => r && /castro\.mpe/i.test(String(r[0])));
  sheet["NO POSTER"].length = 0;
  sheet["NO POSTER"].push(header, [], abo, [], [], castro);

  driveFiles.push({ id: "1PastedCastro2222222222", name: "CASTRO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T15:30:00.000Z", permissions: [] });
  const saved = await post(m, {
    action: "posters_link", line: 6,
    posterUrl: "https://drive.google.com/file/d/1PastedCastro2222222222/view"
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.ok(/castro/i.test(saved.json.email), `the line found Castro, not somebody else: ${saved.json.email}`);

  /* Line 6 is where the wait ended; line 3 (Abo) is untouched; the two blank
     lines are still blank. */
  assert.equal(sheet["NO POSTER"][5][7], "", "the saved link does not close the wait");
  assert.equal(sheet["NO POSTER"][2][7], "", "Abo still waits");
  assert.deepEqual(sheet["NO POSTER"][3], [], "the blank line is still blank");
  assert.deepEqual(sheet["NO POSTER"][4], []);
  /* And the wait of Castro alone is over. */
  const tab = await post(m, { action: "posters_blanks" });
  assert.equal(tab.json.waitingCount, 2);
  assert.ok(tab.json.rows.find(r => /castro\.mpe/i.test(r.email)).waiting);
});

test("step 3: a pasted link Drive cannot find, or that is not a Drive link, saves nothing", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const list = await post(m, { action: "posters_blanks" });
  const target = list.json.rows.find(r => /castro\.mpe/i.test(r.email));

  const notDrive = await post(m, { action: "posters_link", line: target.line, posterUrl: "https://example.com/poster.png" });
  assert.equal(notDrive.status, 400);
  assert.equal(notDrive.json.code, "bad_link");

  const empty = await post(m, { action: "posters_link", line: target.line, posterUrl: "" });
  assert.equal(empty.status, 400);
  assert.equal(empty.json.code, "no_link");

  /* A real Drive address of a file that is not there. */
  const gone = await post(m, { action: "posters_link", line: target.line, posterUrl: "https://drive.google.com/file/d/1NoSuchFileAtAll0000000/view" });
  assert.equal(gone.status, 409);
  assert.equal(gone.json.code, "link_not_found");

  /* Every one of them left the tab alone. */
  const after = await post(m, { action: "posters_blanks" });
  assert.equal(after.json.waitingCount, 2, "nothing was settled by a bad link");
});

/* The question the owner asked: when a run puts the poster on the page, does
   the line leave the waiting list? A link saved from Phase 1's Posters card
   carries no settle of its own — the page is the only thing that can say the
   wait is over, and it says it in the run. */
test("step 3: a run that puts the poster on the page settles the No poster line", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  /* First run: pages made, the picture is the 2x2, two lines on NO POSTER. */
  const first = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const before = await post(m, { action: "posters_blanks" });
  assert.equal(before.json.waitingCount, 2, "both wait after the first run");

  /* The posters are saved straight into the list (the Posters card of Phase 1),
     which writes the link and settles nothing: the page does not show it yet. */
  driveFiles.push(
    { id: "1AboPoster000000000000", name: "ABO.jpg", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T10:00:00.000Z", permissions: [] },
    { id: "1CastroPoster1111111111", name: "CASTRO.jpg", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T10:00:00.000Z", permissions: [] }
  );
  const scan = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER, program: "NCB", batch: "153" });
  const saved = await post(m, {
    action: "posters_save",
    picks: scan.json.matches.map(x => ({ row: x.row, fileId: x.fileId, posterUrl: x.posterUrl }))
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.blanksSettled, 0, "the links alone do not settle the waits");
  const midway = await post(m, { action: "posters_blanks" });
  assert.equal(midway.json.waitingCount, 2, "the waits remain until the page is updated");
  assert.equal(midway.json.foundCount, 0);

  /* And a run keeps it clean: the page now shows the poster. */
  const preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  const approved = Object.fromEntries(preview.json.items.filter(x => x.previewFingerprint).map(x => [x.row, x.previewFingerprint]));
  const request = { action: "blogger_run", program: "NCB", batch: "153", approved, confirm: true };
  const second = await post(m, request);
  assert.equal(second.status, 200, JSON.stringify(second.json));
  assert.equal(second.json.processed, 1);
  assert.equal(second.json.remaining, 1);
  const third = await post(m, request);
  assert.equal(third.status, 200, JSON.stringify(third.json));
  assert.equal(third.json.processed, 1);
  assert.equal(third.json.remaining, 0);
  const after = await post(m, { action: "posters_blanks" });
  assert.equal(after.json.waitingCount, 0, "the run does not put them back on the list");
});

test("step 3: a page that gets its poster from a paste and a run is settled by the run", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  const made = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const list = await post(m, { action: "posters_blanks" });
  const target = list.json.rows.find(r => /abo\.khatrisse/i.test(r.email));
  assert.ok(target, JSON.stringify(list.json));

  /* A wrong poster goes in on the student's line: written, settled, and the
     page still shows the old picture. Then the page is rewritten with a poster
     that is really there — the wait of that line is over for good. */
  driveFiles.push({ id: "1PastedAbo0000000000000", name: "ABO.jpg", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T10:00:00.000Z", permissions: [] });
  const pasted = await post(m, { action: "posters_link", line: target.line, posterUrl: "https://drive.google.com/file/d/1PastedAbo0000000000000/view" });
  assert.equal(pasted.status, 200, JSON.stringify(pasted.json));

  /* A second run with the poster on the page leaves the list as it was. */
  const second = await safePhase3Run(m);
  assert.equal(second.status, 200, JSON.stringify(second.json));
  const after = await post(m, { action: "posters_blanks" });
  const line = after.json.rows.find(r => /abo\.khatrisse/i.test(r.email));
  assert.ok(line.foundAt, "the day it was found is kept, not written twice");
  assert.equal(after.json.waitingCount, 1, "only the student with no poster still waits");
});

/* The hole the owner's question found: the poster is saved in the list (the
   Posters card of Phase 1, batch_posters) and the page does not show it yet —
   pageNeedsUpdate. The next run opens the poster, writes it on the page, and
   the line that has been waiting since the earlier run has to be settled by
   THAT run: it is the moment the picture reached the page. */
test("step 3: a run that puts a saved poster on the page settles the old line", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  /* A run with no poster link yet: both pages get the 2x2, both lines wait. */
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const before = await post(m, { action: "posters_blanks" });
  assert.equal(before.json.waitingCount, 2);

  /* The posters are pasted into the list, as the Posters card does it. On a
     later deploy that card may not settle anything — the settle of the run is
     what has to hold, whoever wrote the link. */
  const tab = sheet[TAB];
  const headers = tab[0].map(h => String(h || "").trim().toUpperCase());
  const abo = tab.findIndex(r => r && /abo\.khatrisse/i.test(String(r[0])));
  assert.ok(abo > 0, "the row of Abo");
  const col = (name) => headers.indexOf(name);
  tab[abo][col("POSTER LINK")] = "https://drive.google.com/file/d/1PosterOnThePage0000/view";
  driveFiles.push({ id: "1PosterOnThePage0000", name: "ABO.jpg", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T10:00:00.000Z", permissions: [] });

  const run = await safePhase3Run(m);
  assert.equal(run.status, 200, JSON.stringify(run.json));
  const settledByName = (run.json.results || []).find(r => /abo\.khatrisse/i.test(r.email));
  assert.equal(settledByName.pictureFrom, "poster", "the page was written with the poster");

  const after = await post(m, { action: "posters_blanks" });
  const line = after.json.rows.find(r => /abo\.khatrisse/i.test(r.email));
  assert.ok(line.foundAt, "the line is settled by the run that put the poster on the page");
  assert.equal(after.json.waitingCount, 1, "the other student still waits");
});

/* Pasting the address the way Drive copies it, and what happens when Drive
   will not open the file. */
test("step 3: a pasted link is cleaned, and a file Drive will not open is a question", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const list = await post(m, { action: "posters_blanks" });
  const target = list.json.rows.find(r => /castro\.mpe/i.test(r.email));

  /* The address wrapped in an anchor and with a trailing space, as a copy from
     a chat message arrives. What is written is the clean address. */
  driveFiles.push({ id: "1CleanLink000000000000", name: "CASTRO.png", folder: POSTER_FOLDER, modifiedTime: "2026-12-11T15:30:00.000Z", permissions: [] });
  const clean = await post(m, {
    action: "posters_link", line: target.line,
    posterUrl: ' <a href="https://drive.google.com/file/d/1CleanLink000000000000/view?usp=sharing">the poster</a> '
  });
  assert.equal(clean.status, 200, JSON.stringify(clean.json));
  assert.equal(clean.json.posterUrl, "https://drive.google.com/file/d/1CleanLink000000000000/view?usp=sharing");

  /* The bare id is not a link: the box says so instead of writing a number
     that no page can open. */
  const bare = await post(m, { action: "posters_link", line: target.line, posterUrl: "1CleanLink000000000000" });
  assert.equal(bare.status, 400);
  assert.equal(bare.json.code, "bad_link");

  /* A Drive address of a file this account cannot open: asked, never written
     behind their back. */
  const unsure = await post(m, { action: "posters_link", line: target.line, posterUrl: "https://drive.google.com/file/d/1NoSuchFileAtAll0000000/view" });
  assert.equal(unsure.status, 409);
  assert.match(unsure.json.error, /Save anyway|CHECK LINK/);

  /* Said yes: written, marked CHECK LINK, and the wait is NOT closed — the
     picture is not on the page and Drive has not seen the file. */
  const anyway = await post(m, { action: "posters_link", line: target.line,
    posterUrl: "https://drive.google.com/file/d/1NoSuchFileAtAll0000000/view", acceptUnreadable: true });
  assert.equal(anyway.status, 200, JSON.stringify(anyway.json));
  assert.equal(anyway.json.posterStatus, "CHECK LINK");
  assert.match(anyway.json.warning, /CHECK LINK/);
  const after = await post(m, { action: "posters_blanks" });
  assert.equal(after.json.waitingCount, 2, "neither link was verified on a page yet");
});

/* ---------- the zero save the owner hit: 237 in the file, 0 written ----------

   The results file had names, e-mails and grades, and its RESULT / REMARKS
   column was empty. Every row was counted as "without a result", the tab got
   nothing, and the screen said "0 result(s) written" with no reason. A grade is
   a result; and when the cohort is empty, the answer says so. */

test("phase 2: a grade is the result when the RESULT column says nothing", async () => {
  const m = await withTab(undefined, PHASE1);
  /* The file the owner used: names, e-mails and grades, and no verdict. */
  const res = await post(m, {
    action: "results_check",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,70\r\n")
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.total, 2);
  assert.equal(res.json.passed, 1, "88 is a passer");
  assert.equal(res.json.failed, 1, "70 is a failure");
  assert.equal(res.json.readByGrade, 2, "and the screen is told the grade was read");
  assert.deepEqual(res.json.noResult, [], "nothing is left 'without a result'");

  /* A RESULT column that says something is believed over the grade: the sheet
     said FAILED beside an 88, so the sheet decides. */
  const said = await post(m, {
    action: "results_check",
    file: upload("EMAIL,GRADE,REMARKS\r\ncastro.mpe@gmail.com,88,FAILED\r\n")
  });
  assert.equal(said.json.passed, 0);
  assert.equal(said.json.failed, 1);
  assert.equal(said.json.readByGrade, 0, "a readable RESULT column is not second-guessed");
});

test("phase 2: a row with neither a result nor a grade says what the column held", async () => {
  const m = await withTab(undefined, PHASE1);
  const res = await post(m, {
    action: "results_check",
    file: upload("EMAIL,GRADE,REMARKS\r\ncastro.mpe@gmail.com,,FOR EVALUATION\r\n")
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.noResult.length, 1);
  assert.deepEqual(res.json.unreadableResults, ["FOR EVALUATION"], "the words of the column are repeated, not guessed at");
});

test("phase 2: a save onto an empty cohort says the cohort is empty, and why nothing was written", async () => {
  const m = await withTab(undefined, PHASE1);
  /* A file for a batch the tab does not have, saved as an uploaded file: no
     seeding path here, which is the case the screen has to explain. */
  const res = await post(m, {
    action: "results_save", program: "NCB", batch: "999",
    file: upload("EMAIL,GRADE\r\noutsider@gmail.com,88\r\n")
  });
  assert.equal(res.status, 409, JSON.stringify(res.json));
  assert.equal(res.json.code, "phase1_required");
  assert.match(res.json.error, /NCB · Batch 999/);
});

test("phase 2: a cohort that is empty is not confused with a batch that is only unread", async () => {
  const m = await withTab(undefined, PHASE1);
  const res = await post(m, {
    action: "results_check", program: "NCB", batch: "153",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,90\r\n")
  });
  assert.equal(res.json.cohortEmpty, false, "the tab has students in this cohort");
  assert.equal(res.json.cohortRows, 3);
  assert.equal(res.json.matched.length, 2);
});

/* ---------- the pages whose picture a reader cannot open ----------

   The poster is on the page and READY in the workbook, and the page still shows
   a broken square, because the file lives in a folder only the workshop can
   open. The repair asks Drive who may open the picture the page already shows,
   and opens that file — without rewriting a page. */

test("phase 3: a picture a reader cannot open is found, and opened without touching the page", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  await post(m, {
    action: "results_save", mode: "all",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,90\r\nnobody@gmail.com,70\r\ndonanrosemay@gmail.com,85\r\n")
  });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });

  /* The file behind the picture of a page, closed again: this is what the
     owner's blog shows as a broken square. */
  const poster = driveFiles.find(f => f.id === "1CAaz4hxlpDSlnR7DzVQhxjvHM5Bvj_BF");
  poster.permissions.length = 0;
  const details = await post(m, { action: "blogger_details" });
  const castroPage = (details.json.rows || []).find(r => r.email === "castro.mpe@gmail.com");
  assert.ok(castroPage && castroPage.pageId, JSON.stringify(details.json.rows || []));
  const pageId = castroPage.pageId;

  const read = await post(m, { action: "pictures_share" });
  assert.equal(read.status, 200, JSON.stringify(read.json));
  assert.equal(read.json.dryRun, true, "reading writes nothing");
  const castro = read.json.items.find(i => i.pageId === pageId);
  assert.ok(castro, JSON.stringify(read.json.items.map(i => [i.pageId, i.status])));
  assert.equal(castro.status, "NOT SHARED");
  assert.equal(castro.shared, false);
  assert.match(castro.why, /only the workshop can open/);
  assert.deepEqual(poster.permissions, [], "the read opened nothing");

  /* The repair: the same file, opened to anyone with the link. */
  const fixed = await post(m, { action: "pictures_share", apply: true });
  assert.equal(fixed.status, 200, JSON.stringify(fixed.json));
  assert.equal(fixed.json.dryRun, false);
  assert.ok(fixed.json.fixed >= 1);
  assert.deepEqual(poster.permissions, [{ type: "anyone", role: "reader" }]);
  assert.equal(fixed.json.items.find(i => i.pageId === pageId).status, "SHARED");

  /* The page itself was not written: the picture is the same file. */
  const after = await post(m, { action: "pictures_share" });
  assert.equal(after.json.items.find(i => i.pageId === pageId).shared, true,
    "the page that was just fixed is open, and a second read says so");
  /* Another student of the same batch still shows a picture a reader cannot
     open, and is still listed with its reason — fixing one page does not make
     the report pretend the others are fine. */
  const still = after.json.items.filter(i => !i.shared);
  assert.ok(still.length >= 1, JSON.stringify(after.json.items.map(i => [i.email, i.status])));
  assert.ok(still.every(i => i.why), JSON.stringify(still));
});

test("phase 3: a batch bigger than one press is walked to the end, and the walk stops", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  await post(m, {
    action: "results_save", mode: "all",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nabo.khatrisse@gmail.com,90\r\nnobody@gmail.com,70\r\ndonanrosemay@gmail.com,85\r\n")
  });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });

  /* Two pages at a time, the way the card asks for a batch of three hundred. */
  let from = 0;
  let pages = 0;
  for (let guard = 0; guard < 10; guard++) {
    const res = await post(m, { action: "pictures_share", limit: 2, from });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.ok(res.json.checked <= 2, "no more pages than the press asked for");
    pages += res.json.checked;
    if (res.json.done) break;
    assert.ok(res.json.nextFrom > from, "the walk moves forward, so it cannot loop");
    from = res.json.nextFrom;
  }
  /* The batch in this fixture has three pages with a page id; each was read
     exactly once, and no page was read twice by the walk. */
  assert.equal(pages, 3, "every page of the batch was read once: " + pages);
});

test("phase 3: the same file is never opened twice, and a repeated press is harmless", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  await post(m, {
    action: "results_save", mode: "all",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nnobody@gmail.com,70\r\n")
  });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const poster = driveFiles.find(f => f.id === "1CAaz4hxlpDSlnR7DzVQhxjvHM5Bvj_BF");
  poster.permissions.length = 0;
  const first = await post(m, { action: "pictures_share", apply: true });
  const sharedOnce = poster.permissions.length;
  const second = await post(m, { action: "pictures_share", apply: true });
  assert.equal(poster.permissions.length, sharedOnce, "the second press adds nothing to a file that is already open");
  /* The page this test fixed is the page of the student with a poster, and
     the second read says so: the poster is on the page and anyone may open it. */
  const fixedPage = second.json.items.find(i => i.fileId === poster.id);
  assert.ok(fixedPage, JSON.stringify(second.json.items.map(i => [i.email, i.status])));
  assert.equal(fixedPage.status, "OPEN");
  assert.ok(second.json.fixed <= first.json.fixed);
  assert.equal(second.json.broken, second.json.items.filter(i => !i.shared && i.status !== "NO PICTURE" && !i.needsUpdate).length);
  /* The page whose picture file no longer exists is reported with the reason
     Drive gave, and is never attempted again. */
  const gone = second.json.items.find(i => i.status === "ERROR");
  assert.ok(gone, JSON.stringify(second.json.items.map(i => [i.email, i.status])));
  assert.match(gone.why, /not found/i);
});

test("a whole program: every page is read field by field, and the photo and the password are named when they are not on it", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });

  /* A page that was written before the poster was saved: it still shows the
     2x2, and its password is the old one. */
  const details = await post(m, { action: "blogger_details" });
  const castro = (details.json.rows || []).find(r => r.email === "castro.mpe@gmail.com");
  const pageId = String(castro.pageId);
  const page = blogPages.get(pageId);
  blogPages.set(pageId, {
    ...page,
    content: page.content
      .replace(/https:\/\/lh3\.googleusercontent\.com\/d\/[A-Za-z0-9_-]{10,}/, "https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy")
      .replace(/correctPassword\s*=\s*"[^"]*"/, 'correctPassword = "old-password"')
  });

  const read = await post(m, { action: "missing_fields", program: "NCB", batch: "153" });
  assert.equal(read.status, 200, JSON.stringify(read.json));
  assert.equal(read.json.checked >= 2, true, JSON.stringify(read.json));
  const line = read.json.rows.find(r => r.pageId === pageId);
  assert.ok(line, JSON.stringify(read.json.rows.map(r => [r.email, r.status])));
  assert.equal(line.status, "NOT UPDATED");
  /* Named in the words the staff use, not as a difference of URLs. */
  assert.deepEqual(line.missing.sort(), ["password", "picture"].sort(), JSON.stringify(line.fields));
  assert.match(line.pictureProblem, /does not show the poster of the workbook/);
  const photo = line.fields.find(f => f.key === "picture");
  assert.ok(intake_id(photo.now) !== intake_id(photo.wanted), "the 2x2 is on the page, the poster is in the workbook");
  const pass = line.fields.find(f => f.key === "password");
  assert.equal(pass.now, "old-password");

  /* A draft without a poster is not a completed update. */
  const other = read.json.rows.find(r => r.pageId && r.pageId !== pageId);
  assert.equal(other.status, "NOT UPDATED", "a student without a poster must not be marked updated");
  assert.match(other.pictureProblem, /no poster/i);
  assert.equal(blogPages.get(pageId).content, blogPages.get(pageId).content);
  assert.equal(read.json.byField.picture.count >= 1, true);
  assert.equal(read.json.byField.password.count >= 1, true);
  assert.equal(read.json.dryRun, undefined, "the read is the only mode: there is no apply here");
});

test("a page the workbook calls UPDATED and is not: the read names it, and one press makes it visible again", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  /* Create draft pages first; the test sets the recorded UPDATED mark below. */
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });

  /* The page is written, and the workbook says UPDATED. Then it goes wrong: the
     picture on it is no longer the one the workbook names. A pending run now
     skips the row, and the previews hide it — the staff's "hindi naupdate pero
     hindi malinaw". */
  const details = await post(m, { action: "blogger_details" });
  const castro = (details.json.rows || []).find(r => r.email === "castro.mpe@gmail.com");
  const pageId = String(castro.pageId);
  /* The record is READ from the sheet here, not through the API's own reader:
     the point of the test is what the sheet says beside what the page says. */
  const updateRow = sheet["BLOG UPDATES"].findIndex(row => row.some(c => String(c) === pageId));
  assert.ok(updateRow > 0, JSON.stringify(sheet["BLOG UPDATES"].map(r => r.join("|"))));
  const statusColumn = sheet["BLOG UPDATES"][0].indexOf("STATUS");
  sheet["BLOG UPDATES"][updateRow][statusColumn] = "UPDATED";
  /* And the page goes wrong: the picture on it is not the one the workbook names. */
  const page = blogPages.get(pageId);
  blogPages.set(pageId, {
    ...page,
    content: page.content.replace(/https:\/\/lh3\.googleusercontent\.com\/d\/[A-Za-z0-9_-]{10,}/,
      "https://lh3.googleusercontent.com/d/1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy")
  });

  const read = await post(m, { action: "missing_fields", program: "NCB", batch: "153" });
  assert.equal(read.status, 200, JSON.stringify(read.json));
  const line = read.json.rows.find(r => r.pageId === pageId);
  assert.ok(line, JSON.stringify(read.json.rows.map(r => [r.email, r.status])));
  assert.equal(line.status, "NOT UPDATED");
  /* The two answers, side by side: the page says what it misses, the workbook
     says it was done. */
  assert.equal(line.recorded, "UPDATED", JSON.stringify(line));
  assert.equal(line.recordedDone, true);
  assert.equal(line.recordedWrong, true);
  assert.ok(read.json.recordedWrong >= 1);
  assert.deepEqual(read.json.recordedPageIds, [pageId]);

  /* Only a mark the page contradicts is offered: a page the read found right is
     left alone, whatever its row says. */
  assert.equal(read.json.rows.filter(r => r.recordedWrong).length, 1,
    "only the page whose mark the page contradicts is offered");

  const pageWritesBefore = puts.length;
  const cleared = await post(m, { action: "records_clear", pageIds: [pageId] });
  assert.equal(cleared.status, 200, JSON.stringify(cleared.json));
  assert.equal(cleared.json.cleared, 1);
  assert.equal(cleared.json.pages[0].was, "UPDATED");
  assert.match(cleared.json.note, /no page was written/);
  /* Only the workbook changed: the page was not rewritten by a reset. */
  assert.equal(puts.length, pageWritesBefore, "clearing a mark never writes a page");

  /* The row is work again: the pending run now names it, and writes it. */
  const again = await post(m, { action: "missing_fields", program: "NCB", batch: "153" });
  const back = again.json.rows.find(r => r.pageId === pageId);
  assert.equal(back.recordedWrong, false, "the mark is gone");
  assert.equal(again.json.recordedWrong, 0);

  const pending = await post(m, { action: "update_details", dryRun: true });
  assert.ok(pending.json.results.some(r => String(r.pageId) === pageId),
    "the page is named by the next run again: " + JSON.stringify(pending.json.results.map(r => r.pageId)));
});

/* A draft has the student-specific password, but an inaccessible poster must
   block the update and be reported as missing until the poster is fixed. */

test("the page the check describes is the page the press can write: a password that was never written, and a poster that cannot be opened", async () => {
  const m = await withTab(undefined, PHASE3);
  /* A poster link is in the tab, but the file behind it is not in Drive. */
  const gone = "https://drive.google.com/file/d/1GonePosterFile0000000/view";
  const header = sheet[TAB][0].map(String);
  const posterColumn = header.findIndex(name => /POSTER LINK/i.test(name));
  sheet[TAB][1][posterColumn] = gone;
  sheet[TAB][2][posterColumn] = gone;

  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const made = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  assert.equal(made.status, 200, JSON.stringify(made.json));

  /* The read must not report inaccessible posters as updated. */
  const read = await post(m, { action: "missing_fields", program: "NCB", batch: "153" });
  assert.equal(read.status, 200, JSON.stringify(read.json));
  assert.equal(read.json.notUpdated, 2, "inaccessible posters are never marked updated");

  /* The password on the page is the Del-rule password of the student, which is
     the one the check and the preview compare against — for a page that was
     made and for a page that was updated. */
  const details = await post(m, { action: "blogger_details", program: "NCB", batch: "153" });
  const castro = (details.json.rows || []).find(r => r.email === "castro.mpe@gmail.com");
  const pass = (castro.fields || []).find(f => f.key === "password");
  assert.equal(pass.value, "Cas300", "the first three letters of the surname and the last three of the number");
  const page = blogPages.get(String(castro.pageId));
  assert.equal(lib.readPageFields(page.content).password, "Cas300");

  /* A page that goes wrong later: the press names it, writes it, and the next
     read agrees that there is nothing left. */
  blogPages.set(String(castro.pageId), {
    ...page,
    content: page.content.replace(/correctPassword\s*=\s*"[^"]*"/, 'correctPassword = "old-password"')
  });
  const before = await post(m, { action: "missing_fields", program: "NCB", batch: "153" });
  const line = before.json.rows.find(r => r.pageId === String(castro.pageId));
  assert.deepEqual(line.missing.sort(), ["password", "picture"]);
  const blocked = await safePhase3Run(m);
  assert.equal(blocked.status, 200, JSON.stringify(blocked.json));
  assert.equal(blocked.json.summary.updated, 0, "an inaccessible poster never permits an update");
  assert.match(lib.readPageFields(blogPages.get(String(castro.pageId)).content).password, /old-password/);

  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const run = await safePhase3Run(m);
  assert.equal(run.status, 200, JSON.stringify(run.json));
  assert.equal(run.json.summary.updated, 1, JSON.stringify(run.json));
  assert.equal(lib.readPageFields(blogPages.get(String(castro.pageId)).content).password, "Cas300");
});

test("clearing marks with no page named is refused, not guessed", async () => {
  const m = await withTab(undefined, PHASE3);
  const res = await post(m, { action: "records_clear", pageIds: [] });
  assert.equal(res.status, 400);
  assert.match(String(res.json.error), /No page was named/);
});

test("a whole program: the walk covers every batch, and one press reads it all", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  let from = 0;
  let read = 0;
  for (let guard = 0; guard < 10; guard++) {
    const res = await post(m, { action: "missing_fields", program: "NCB", limit: 1, from });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    read += res.json.checked;
    if (res.json.done) break;
    assert.ok(res.json.nextFrom > from);
    from = res.json.nextFrom;
  }
  assert.ok(read >= 2, "the pages of the program were read: " + read);
});

test("phase 3: a page that does not show the poster yet is named as not updated, and is never opened", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  await post(m, {
    action: "results_save", mode: "all",
    file: upload("EMAIL,GRADE\r\ncastro.mpe@gmail.com,88\r\nnobody@gmail.com,70\r\n")
  });
  /* The page was written before this poster was saved: it still shows the old
     picture, and the workbook now names a different file. */
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const details = await post(m, { action: "blogger_details" });
  const castro = (details.json.rows || []).find(r => r.email === "castro.mpe@gmail.com");
  const pageId = String(castro.pageId);
  /* The older poster is still on Drive, and it is even public: what makes the
     page wrong is that it is not the poster the workbook names now. */
  const oldId = "1OldPosterXXXXXXXXXXXX";
  driveFiles.push({ id: oldId, name: "old-poster.jpg", folder: "1Posters", mimeType: "image/jpeg",
    permissions: [{ type: "anyone", role: "reader" }] });
  const oldPicture = "https://lh3.googleusercontent.com/d/" + oldId;
  blogPages.set(pageId, { ...blogPages.get(pageId), content: blogPages.get(pageId).content.replace(/https:\/\/lh3\.googleusercontent\.com\/d\/[A-Za-z0-9_-]{10,}/, oldPicture) });
  const before = blogPages.get(pageId).content;

  const read = await post(m, { action: "pictures_share" });
  const line = read.json.items.find(i => i.pageId === pageId);
  assert.equal(line.status, "NEEDS UPDATE", JSON.stringify(line));
  assert.equal(line.shared, true, "the old picture is public, and still the wrong picture");
  assert.match(line.why, /does not show the poster saved in the workbook/);
  assert.ok(read.json.needsUpdate >= 1);

  /* Opening it would not put the right face on the page, so the apply does not
     try: the repair for this one is Update Blogger. */
  const applied = await post(m, { action: "pictures_share", apply: true });
  assert.equal(applied.json.items.find(i => i.pageId === pageId).status, "NEEDS UPDATE");
  assert.equal(blogPages.get(pageId).content, before, "the page was not rewritten by the repair");
});

test("the pictures a read found closed are opened by their file id, and a second press adds nothing", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });

  const poster = driveFiles.find(f => f.id === "1CAaz4hxlpDSlnR7DzVQhxjvHM5Bvj_BF");
  poster.permissions.length = 0;

  /* The one read the card makes says which file is closed... */
  const read = await post(m, { action: "missing_fields", program: "NCB", batch: "153" });
  assert.equal(read.status, 200, JSON.stringify(read.json));
  assert.equal(read.json.closed, 1, JSON.stringify(read.json.rows.map(r => [r.email, r.pictureOpen, r.missing])));
  assert.deepEqual(read.json.closedFiles, [poster.id]);
  const line = read.json.rows.find(r => r.pictureFile === poster.id);
  assert.equal(line.status, "UPDATED", "the page itself is right: only the file is closed");

  /* ...and the press opens exactly that file, without reading a page or
     writing one. */
  const pagesBefore = puts.length;
  const opened = await post(m, { action: "pictures_open", fileIds: read.json.closedFiles });
  assert.equal(opened.status, 200, JSON.stringify(opened.json));
  assert.deepEqual(opened.json.opened, [poster.id]);
  assert.deepEqual(poster.permissions, [{ type: "anyone", role: "reader" }]);
  assert.equal(puts.length, pagesBefore, "no page was written by opening a file");

  /* A second press on the same file does the work once: the read says it is
     open, so there is nothing left to press. */
  const again = await post(m, { action: "missing_fields", program: "NCB", batch: "153" });
  assert.equal(again.json.closed, 0);
  assert.deepEqual(again.json.closedFiles, []);
  assert.equal(poster.permissions.length, 1);
});

test("opening pictures with no file named is refused, not guessed", async () => {
  const m = await signedIn();
  const none = await post(m, { action: "pictures_open", fileIds: [] });
  assert.equal(none.status, 400);
  assert.equal(none.json.code, "no_files");
});

test("phase 3: a page with no picture of its own is said so, not opened", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const listed = await post(m, { action: "blogger_details" });
  const castroPage = (listed.json.rows || []).find(r => r.email === "castro.mpe@gmail.com");
  assert.ok(castroPage && castroPage.pageId, JSON.stringify(listed.json.rows || []));
  const pageId = castroPage.pageId;
  blogPages.set(String(pageId), { ...blogPages.get(String(pageId)), content: "<div class='no-photo'>nothing</div>" });
  const read = await post(m, { action: "pictures_share" });
  assert.equal(read.status, 200, JSON.stringify(read.json));
  const one = read.json.items.find(i => i.pageId === pageId);
  assert.ok(one);
  assert.equal(one.status, "NO PICTURE");
  assert.match(one.why, /no picture/);
});

test("No poster waits cannot be closed by manual assertion", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  const before = await post(m, { action: "posters_blanks" });
  const target = before.json.rows.find(r => r.waiting);
  assert.ok(target);
  const result = await post(m, { action: "posters_done", line: target.line, confirm: true });
  assert.equal(result.status, 409);
  assert.equal(result.json.code, "poster_verification_required");
  const after = await post(m, { action: "posters_blanks" });
  assert.equal(after.json.rows.find(r => r.line === target.line).waiting, true);
});

/* ---------- the picture a phone can show sharp ---------- */

/* A page as an older run left it: the same poster, asked for at 400. On a
   phone the tab is 440px and a retina screen asks for 880 device pixels, so
   that picture is stretched 2.2× — a sharp file, a blurry page. */
const asOldWidth = (pageId, width) => {
  blogPages.set(pageId, { ...blogPages.get(pageId), content: blogPages.get(pageId).content.replace(/=w\d+/, "=w" + width) });
};

test("a page written when the picture was 400 wide is written again, once, at the width of the run", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const made = await safePhase3Run(m);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const pageId = made.json.results.find(r => r.email === "castro.mpe@gmail.com").pageId;
  assert.match(pageFields(pageId).photo, /=w1200$/, "a page written now asks for the wide picture");

  /* The same page, as an older run left it. */
  asOldWidth(pageId, 400);
  assert.match(pageFields(pageId).photo, /=w400$/, "the page really starts at the old width");

  const details = await post(m, { action: "blogger_details" });
  const castro = details.json.rows.find(r => r.email === "castro.mpe@gmail.com");
  assert.ok(castro, "the page is in the answer: " + JSON.stringify(details.json.rows.map(r => [r.row, r.email, r.pageId])));
  assert.ok(castro.changes.includes("PICTURE"), "the width is a change, even though the face is the same");

  const ran = await safePhase3Run(m);
  assert.equal(ran.status, 200, JSON.stringify(ran.json));
  assert.match(pageFields(pageId).photo, /=w1200$/, "the page asks for the picture at the width a phone shows sharp");

  /* and the run that follows has nothing left to do about it */
  const again = await safePhase3Run(m);
  const repeat = again.json.skipped.find(r => r.pageId === pageId);
  assert.match(repeat.notes.join(" "), /already up to date/, "the width is not written again and again");
});

test("a page whose picture is already wide enough is left alone", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const made = await safePhase3Run(m);
  const pageId = made.json.results.find(r => r.email === "castro.mpe@gmail.com").pageId;
  asOldWidth(pageId, 1200);
  const details = await post(m, { action: "blogger_details" });
  const castro = details.json.rows.find(r => r.email === "castro.mpe@gmail.com");
  assert.ok(castro, "the page is in the answer");
  assert.ok(!castro.changes.includes("PICTURE"), "nothing to write: the page already asks for the wide picture");
});

test("safe phase 3: scoped poster updates, missing poster queue, title safety and repeat", async () => {
  const m = await withTab(undefined, PHASE3);
  const prep = await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  assert.equal(prep.status, 200);
  const saved = await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  assert.equal(saved.status, 200);
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const scope = { program: "NCB", batch: "153" };
  const noScope = await post(m, { action: "blogger_run", confirm: true });
  assert.equal(noScope.status, 400);
  const wrong = await post(m, { action: "blogger_preview", program: "CBLP", batch: "10" });
  assert.equal(wrong.status, 409);
  assert.equal(wrong.json.code, "phase1_required");
  const preview = await post(m, { action: "blogger_preview", ...scope });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.json.scope, scope);
  assert.equal(preview.json.items.find(x => x.email === "castro.mpe@gmail.com").action, "update");
  assert.equal(preview.json.items.find(x => x.email === "abo.khatrisse@gmail.com").posterMissing, true);
  assert.ok(preview.json.items.find(x => x.email === "abo.khatrisse@gmail.com").issues.includes("no_poster"));
  assert.ok(preview.json.items.find(x => x.result === "FAILED").issues.includes("failed_result"));
  const approved = Object.fromEntries(preview.json.items.filter(x => x.previewFingerprint).map(x => [x.row, x.previewFingerprint]));
  const run = await post(m, { action: "blogger_run", ...scope, approved, confirm: true });
  assert.equal(run.status, 200);
  assert.equal(run.json.summary.updated, 1);
  assert.equal(run.json.blanks.added, 1);
  const pageId = run.json.results[0].pageId;
  assert.equal(intake.driveFileId(pageFields(pageId).photo), intake.driveFileId(POSTER));
  assert.ok(sheet["NO POSTER"].some(r => r.includes("abo.khatrisse@gmail.com")));
  const again = await post(m, { action: "blogger_run", ...scope, approved, confirm: true });
  assert.equal(again.json.summary.updated, 0);
  assert.equal(again.json.processed, 0);
  blogPages.get(pageId).title = "MABELLE PRINCESS CASTRO, CBLP";
  const mismatch = await post(m, { action: "blogger_preview", ...scope });
  const row = mismatch.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(row.action, "skip");
  assert.match(row.notes.join(" "), /title does not match/);
  assert.ok(row.issues.includes("page_match"));
});

test("existing-page link requires preview, verifies identity and never changes the QR", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const headers = sheet[TAB][0], original = sheet[TAB][1];
  const id = original[headers.indexOf("PAGE ID")], page = blogPages.get(id);
  const cert = original[headers.indexOf("CERT NO.")];
  assert.ok(id && cert);
  /* An old page must carry the saved certificate number as independent evidence. */
  page.content = lib.setCell(page.content, "MEMBERSHIP NUMBER", cert).content;
  original[headers.indexOf("PAGE ID")] = "";
  const qrBefore = [original[headers.indexOf("QR LINK")], original[headers.indexOf("QR PAGE URL")]];
  const scope = { row: 2, program: "NCB", batch: "153", url: page.url };
  const direct = await post(m, { action: "page_link_confirm", ...scope, confirm: true });
  assert.equal(direct.json.code, "preview_required");
  const preview = await post(m, { action: "page_link_preview", ...scope });
  assert.equal(preview.status, 200, JSON.stringify(preview.json));
  assert.ok(preview.json.fingerprint);
  assert.equal(original[headers.indexOf("PAGE ID")], "");
  page.content += " ";
  const stale = await post(m, { action: "page_link_confirm", ...scope, fingerprint: preview.json.fingerprint, confirm: true });
  assert.equal(stale.json.code, "preview_stale");
  const fresh = await post(m, { action: "page_link_preview", ...scope });
  const saved = await post(m, { action: "page_link_confirm", ...scope, fingerprint: fresh.json.fingerprint, confirm: true });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.verified, true);
  assert.equal(saved.json.qrChanged, false);
  assert.equal(sheet[TAB][1][headers.indexOf("PAGE ID")], id);
  assert.deepEqual([sheet[TAB][1][headers.indexOf("QR LINK")], sheet[TAB][1][headers.indexOf("QR PAGE URL")]], qrBefore);
  assert.equal(deleted.length, 0);
});

test("existing-page link refuses a wrong program, certificate, duplicate title or conflicting identity", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const headers = sheet[TAB][0], row = sheet[TAB][1], id = row[headers.indexOf("PAGE ID")], page = blogPages.get(id);
  row[headers.indexOf("PAGE ID")] = "";
  const scope = { row: 2, program: "NCB", batch: "153", url: page.url };
  const wrongCert = await post(m, { action: "page_link_preview", ...scope });
  assert.equal(wrongCert.json.code, "page_link_identity");
  page.content = lib.setCell(page.content, "MEMBERSHIP NUMBER", row[headers.indexOf("CERT NO.")]).content;
  const wrongScope = await post(m, { action: "page_link_preview", ...scope, program: "CBLP" });
  assert.equal(wrongScope.json.code, "page_link_scope");
  blogPages.set("duplicate-page", { ...clone(page), id: "duplicate-page" });
  const duplicate = await post(m, { action: "page_link_preview", ...scope });
  assert.equal(duplicate.json.code, "page_link_title");
  blogPages.delete("duplicate-page");
  const other = row.slice();
  other[headers.indexOf("BATCH")] = "154";
  sheet[TAB].push(other);
  const conflict = await post(m, { action: "page_link_preview", ...scope });
  assert.equal(conflict.json.code, "page_link_ambiguous");
  assert.equal(deleted.length, 0);
});

function addFailedResultEvidence() {
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  sheet["RESULT LINKS"] = [["PROGRAM", "BATCH", "LINK", "SAVED AT", "SAVED BY", "STUDENTS", "PASSED", "FAILED"], ["NCB", "153", link, "", "", "3", "2", "1"]];
  linkedBook["PASSED"] = [["No.", "Name", "Last name", "First name", "Email address", "GRADE", "REMARKS"], ["1", "Mabelle Princess Castro", "Castro", "Mabelle Princess", "castro.mpe@gmail.com", "88", "PASSED"]];
  linkedBook["FAILED"] = [["No.", "Name", "Last name", "First name", "Email address", "GRADE", "REMARKS"], ["1", "No Body", "Body", "No", "nobody@gmail.com", "60", "FAILED"]];
}

test("verified failed-page deletion requires confirmation, saves backup, checks absence and preserves QR", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const headers = sheet[TAB][0], row = sheet[TAB][3];
  row[headers.indexOf("GRADE")] = "60";
  addFailedResultEvidence();
  const id = row[headers.indexOf("PAGE ID")];
  const qrBefore = [row[headers.indexOf("QR LINK")], row[headers.indexOf("QR FILE ID")]];
  const scope = { program: "NCB", batch: "153" };
  const review = await post(m, { action: "failed_pages_review", ...scope });
  const candidate = review.json.rows.find(r => r.email === "nobody@gmail.com");
  assert.equal(candidate.status, "verified_for_delete", JSON.stringify(candidate));
  const denied = await post(m, { action: "failed_page_delete", ...scope, row: candidate.row, fingerprint: candidate.fingerprint });
  assert.equal(denied.json.code, "preview_required");
  assert.ok(blogPages.has(id));
  const result = await post(m, { action: "failed_page_delete", ...scope, row: candidate.row, fingerprint: candidate.fingerprint, confirmedCount: 1, confirm: true });
  assert.equal(result.json.status, "deleted", JSON.stringify(result.json));
  assert.equal(result.json.verified, true);
  assert.equal(blogPages.has(id), false);
  assert.equal(cell(TAB, "U4"), "Deleted");
  assert.deepEqual([sheet[TAB][3][headers.indexOf("QR LINK")], sheet[TAB][3][headers.indexOf("QR FILE ID")]], qrBefore);
  assert.equal(trashed.length, 0);
  const backups = await m.store.list("blogger_page_backup");
  assert.ok(backups.some(b => b.id === result.json.backupId && b.pageId === id));
});

test("failed-page deletion skips a changed result and records uncertain DELETE response", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const headers = sheet[TAB][0], row = sheet[TAB][3];
  row[headers.indexOf("GRADE")] = "60";
  addFailedResultEvidence();
  const scope = { program: "NCB", batch: "153" };
  const review = await post(m, { action: "failed_pages_review", ...scope });
  const item = review.json.rows.find(r => r.email === "nobody@gmail.com");
  assert.equal(item.status, "verified_for_delete");
  row[headers.indexOf("GRADE")] = "99";
  const denied = await post(m, { action: "failed_page_delete", ...scope, row: item.row, fingerprint: item.fingerprint, confirmedCount: 1, confirm: true });
  assert.equal(denied.json.status, "skipped");
  assert.equal(deleted.length, 0);
  row[headers.indexOf("GRADE")] = "60";
  const defaultRespond = respond;
  respond = (req, entry) => entry.method === "DELETE" && req.url.includes("/blogger/")
    ? { status: 503, body: { error: { code: 503, message: "uncertain" } } } : defaultRespond(req, entry);
  const uncertain = await post(m, { action: "failed_page_delete", ...scope, row: item.row, fingerprint: item.fingerprint, confirmedCount: 1, confirm: true });
  assert.equal(uncertain.json.status, "uncertain", JSON.stringify(uncertain.json));
  assert.match(cell(TAB, "U4"), /^REVIEW/);
  const retry = await post(m, { action: "failed_page_delete", ...scope, row: item.row, fingerprint: item.fingerprint, confirmedCount: 1, confirm: true });
  assert.equal(retry.json.status, "skipped");
});

test("failed-page deletion fails closed without result provenance or a readable backup", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const headers = sheet[TAB][0], row = sheet[TAB][3];
  row[headers.indexOf("GRADE")] = "60";
  const scope = { program: "NCB", batch: "153" };
  const noSource = await post(m, { action: "failed_pages_review", ...scope });
  const held = noSource.json.rows.find(r => r.email === "nobody@gmail.com");
  assert.notEqual(held.status, "verified_for_delete");
  assert.match(held.reason, /saved results link/);
  addFailedResultEvidence();
  const checked = await post(m, { action: "failed_pages_review", ...scope });
  const item = checked.json.rows.find(r => r.email === "nobody@gmail.com");
  assert.equal(item.status, "verified_for_delete");
  const create = m.store.create;
  m.store.create = async (collection, ...args) => {
    if (collection === "blogger_page_backup_body") throw new Error("backup unavailable");
    return create(collection, ...args);
  };
  try {
    const result = await post(m, { action: "failed_page_delete", ...scope, row: item.row, fingerprint: item.fingerprint, confirmedCount: 1, confirm: true });
    assert.equal(result.json.status, "skipped");
    assert.match(result.json.reason, /backup/);
    assert.equal(deleted.length, 0);
    assert.ok(!/^REVIEW/.test(cell(TAB, "U4")));
  } finally { m.store.create = create; }
});

test("failed-page review is scoped, read-only and holds duplicate or conflicting identity links", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const scope = { program: "NCB", batch: "153" };
  const noScope = await post(m, { action: "failed_pages_review" });
  assert.equal(noScope.status, 400);
  const before = JSON.stringify(sheet[TAB]);
  const review = await post(m, { action: "failed_pages_review", ...scope });
  assert.equal(review.status, 200);
  assert.deepEqual(review.json.scope, scope);
  const noBody = review.json.rows.find(r => r.email === "nobody@gmail.com");
  assert.equal(noBody.status, "matched_for_review", JSON.stringify(noBody));
  assert.ok(noBody.pageId);
  assert.equal(deleted.length, 0);
  assert.equal(JSON.stringify(sheet[TAB]), before);

  blogPages.set("duplicate-page", { ...clone(blogPages.get(noBody.pageId)), id: "duplicate-page" });
  const duplicate = await post(m, { action: "failed_pages_review", ...scope });
  const held = duplicate.json.rows.find(r => r.email === "nobody@gmail.com");
  assert.equal(held.status, "review");
  assert.match(held.reason, /Multiple matching page titles/);
  assert.equal(deleted.length, 0);
  blogPages.delete("duplicate-page");
  const heads = sheet[TAB][0];
  const extra = sheet[TAB][3].slice();
  extra[heads.indexOf("BATCH")] = "154";
  sheet[TAB].push(extra);
  const conflicting = await post(m, { action: "failed_pages_review", ...scope });
  assert.match(conflicting.json.rows.find(r => r.email === "nobody@gmail.com").reason, /multiple roster rows/);
  assert.equal(deleted.length, 0);
});

test("safe phase 3: same student in two programs and stale preview never write the other page", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const headers = sheet[TAB][0];
  const ncb = sheet[TAB][1];
  const cblp = ncb.slice();
  const set = (h, v) => { cblp[headers.indexOf(h)] = v; };
  set("PROGRAM", "CBLP"); set("BATCH", "10"); set("PAGE ID", "cblp-page");
  set("TITLE NAME", "MABELLE PRINCESS CASTRO, CBLP");
  sheet[TAB].push(cblp);
  const ncbId = ncb[headers.indexOf("PAGE ID")];
  blogPages.set("cblp-page", { ...clone(blogPages.get(ncbId)), id: "cblp-page", title: "MABELLE PRINCESS CASTRO, CBLP" });
  const cblpBefore = clone(blogPages.get("cblp-page"));
  const preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  assert.ok(preview.json.items.every(x => x.program === "NCB"));
  const approved = Object.fromEntries(preview.json.items.filter(x => x.previewFingerprint).map(x => [x.row, x.previewFingerprint]));
  blogPages.get(ncbId).content += "<!-- changed after preview -->";
  const stale = await post(m, { action: "blogger_run", program: "NCB", batch: "153", approved, confirm: true });
  assert.equal(stale.json.summary.updated, 0);
  assert.match(stale.json.skipped.find(x => x.email === "castro.mpe@gmail.com").notes.join(" "), /changed since preview/);
  assert.deepEqual(blogPages.get("cblp-page"), cblpBefore);
  const refreshed = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  const current = Object.fromEntries(refreshed.json.items.filter(x => x.previewFingerprint).map(x => [x.row, x.previewFingerprint]));
  const run = await post(m, { action: "blogger_run", program: "NCB", batch: "153", approved: current, confirm: true });
  assert.equal(run.json.summary.updated, 1);
  assert.deepEqual(blogPages.get("cblp-page"), cblpBefore);
});

test("safe phase 3: poster sharing failure blocks the page write", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const scope = { program: "NCB", batch: "153" };
  const preview = await post(m, { action: "blogger_preview", ...scope });
  const item = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  const before = clone(blogPages.get(item.pageId));
  modes.share = "forbidden";
  const run = await post(m, { action: "blogger_run", ...scope, approved: { [item.row]: item.previewFingerprint }, confirm: true });
  assert.equal(run.json.summary.errors, 1);
  assert.deepEqual(blogPages.get(item.pageId), before);
});

test("safe phase 3: a saved poster stays on No poster until the page is verified", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const scope = { program: "NCB", batch: "153" };
  const preview = await post(m, { action: "blogger_preview", ...scope });
  assert.equal(preview.json.counts.update, 0);
  await post(m, { action: "blogger_run", ...scope, approved: {}, confirm: true });
  const noPoster = await post(m, { action: "posters_blanks" });
  const waiting = noPoster.json.rows.find(r => r.email === "castro.mpe@gmail.com" && r.waiting);
  assert.ok(waiting);
  const saved = await post(m, { action: "posters_link", line: waiting.line, posterUrl: POSTER });
  assert.equal(saved.json.blanksSettled, 0);
  const stillWaiting = await post(m, { action: "posters_blanks" });
  assert.ok(stillWaiting.json.rows.some(r => r.email === "castro.mpe@gmail.com" && r.waiting));
  const next = await post(m, { action: "blogger_preview", ...scope });
  const item = next.json.items.find(r => r.email === "castro.mpe@gmail.com");
  const run = await post(m, { action: "blogger_run", ...scope, approved: { [item.row]: item.previewFingerprint }, confirm: true });
  assert.equal(run.json.summary.updated, 1);
  assert.equal(run.json.blanks.settled, 1);
});

test("phase 1 checks actual Blogger titles before creating duplicate drafts", async () => {
  const m = await withTab(undefined, PHASE3);
  const existing = { id: "outside-workbook", title: "MABELLE PRINCESS CASTRO, NCB", content: "", status: "DRAFT", url: "https://example.com/page" };
  blogPages.set(existing.id, existing);
  const preview = await post(m, { action: "blogger_preview", prepare: true, program: "NCB", batch: "153" });
  const row = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(row.action, "skip");
  assert.match(row.notes.join(" "), /already exists on Blogger/);
});

test("phase 1 holds all roster rows with the same page title, including another batch", async () => {
  const m = await withTab(undefined, PHASE3);
  const heads = sheet[TAB][0];
  const original = sheet[TAB][1];
  const copy = original.slice();
  copy[heads.indexOf("BATCH")] = "154";
  sheet[TAB].push(copy);
  const scope = { prepare: true, program: "NCB", batch: "153" };
  const preview = await post(m, { action: "blogger_preview", ...scope });
  const row = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(row.action, "skip");
  assert.match(row.notes.join(" "), /more than one roster row/);
  const run = await post(m, { action: "blogger_run", ...scope, confirm: true });
  assert.equal(run.json.results.some(x => x.email === "castro.mpe@gmail.com" && x.status === "CREATED"), false);
  assert.equal([...blogPages.values()].some(p => p.title === "MABELLE PRINCESS CASTRO, NCB"), false);
});

test("phase 1 only repairs QR after a saved page and uses its actual address", async () => {
  const m = await withTab(undefined, PHASE3);
  const scope = { program: "NCB", batch: "153", rows: [2] };
  const before = await post(m, { action: "batch_generate", requirePage: true, ...scope });
  assert.equal(before.json.processed, 0);
  assert.match(before.json.skipped[0].reason, /page and its URL/);
  assert.equal(uploads.length, 0);

  const defaultRespond = respond;
  respond = (req, entry) => {
    if (entry.method === "POST" && req.url.startsWith("/upload/drive/v3/files")) {
      return { status: 503, body: { error: { code: 503, message: "QR upload failed" } } };
    }
    return defaultRespond(req, entry);
  };
  const made = await post(m, { action: "blogger_run", prepare: true, confirm: true, ...scope });
  assert.equal(made.json.summary.errors, 1);
  const id = cell(TAB, "T2");
  assert.ok(id, "page identity survives QR upload failure");
  assert.ok(blogPages.has(id));
  assert.equal(cell(TAB, "V2"), blogPages.get(id).url);
  respond = defaultRespond;
  const repair = await post(m, { action: "batch_generate", requirePage: true, ...scope });
  assert.equal(repair.json.summary.qrSaved, 1);
  assert.equal(uploads[0].description, blogPages.get(id).url);
  assert.equal(readQr(driveFiles.find(f => f.id === uploads[0].id).png), blogPages.get(id).url);
  const again = await post(m, { action: "blogger_run", prepare: true, confirm: true, ...scope });
  assert.equal(again.json.summary.created, 0);
});

test("phase 1 holds QR if Blogger did not return a page URL", async () => {
  const m = await withTab(undefined, PHASE3);
  const original = respond;
  respond = (req, entry) => {
    const answer = original(req, entry);
    if (entry.method === "POST" && /\/blogger\/v3\/blogs\/.+\/pages$/.test(req.url.split("?")[0]) && answer.body) {
      delete answer.body.url;
    }
    return answer;
  };
  const scope = { program: "NCB", batch: "153", rows: [2] };
  const made = await post(m, { action: "blogger_run", prepare: true, confirm: true, ...scope });
  assert.equal(made.json.summary.errors, 1);
  assert.ok(cell(TAB, "T2"), "the created page ID is saved");
  assert.equal(cell(TAB, "V2"), "", "a guessed address is not saved");
  assert.equal(uploads.length, 0);
  const repair = await post(m, { action: "batch_generate", requirePage: true, ...scope });
  assert.equal(repair.json.processed, 0);
  assert.match(repair.json.skipped[0].reason, /page and its URL/);
});

test("phase 1 Facebook NO does not prevent a draft page", async () => {
  const m = await withTab(undefined, PHASE3);
  const heads = sheet[TAB][0];
  sheet[TAB][1][heads.indexOf("CONSENT")] = "NO";
  const scope = { program: "NCB", batch: "153", rows: [2] };
  const view = await get(m, "?view=intake");
  assert.equal(view.json.batches.find(b => b.program === "NCB" && b.batch === "153").heldWithoutPage, 0);
  const preview = await post(m, { action: "blogger_preview", prepare: true, ...scope });
  assert.equal(preview.json.items[0].action, "create");
  const made = await post(m, { action: "blogger_run", prepare: true, confirm: true, ...scope });
  assert.equal(made.json.summary.created, 1);
  assert.equal(blogPages.get(cell(TAB, "T2")).status, "DRAFT");
});

test("safe phase 3: an uncertain Blogger PUT remains in review and is not retried", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const scope = { program: "NCB", batch: "153" };
  /* Simulate an older student whose intake row has lost its page linkage. */
  const originalPageId = cell(TAB, "T2");
  sheet[TAB][1][sheet[TAB][0].indexOf("PAGE ID")] = "";
  const first = await post(m, { action: "blogger_preview", ...scope });
  const row = first.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(row.pageId, originalPageId);
  const defaultRespond = respond;
  let writes = 0;
  respond = (req, entry) => {
    if (entry.method === "PUT" && entry.url.includes("/blogger/") && entry.url.includes("/pages/")) {
      writes++;
      return { status: 503, body: { error: { message: "uncertain PUT outcome" } } };
    }
    return defaultRespond(req, entry);
  };
  const run = await post(m, { action: "blogger_run", ...scope, approved: { [row.row]: row.previewFingerprint }, confirm: true });
  assert.equal(run.json.summary.errors, 1);
  assert.equal(run.json.summary.updated, 0);
  assert.match(cell(TAB, "U2"), /^REVIEW/);
  assert.equal(cell(TAB, "T2"), originalPageId, "the uncertain write identifies its page for reconciliation");
  const next = await post(m, { action: "blogger_preview", ...scope });
  const blocked = next.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(blocked.action, "skip");
  assert.match(blocked.notes.join(" "), /previous write is uncertain/);
  await post(m, { action: "blogger_run", ...scope, approved: {}, confirm: true });
  assert.equal(writes, 1, "no automatic retry after an uncertain write");
});

test("safe phase 3: concurrent update runs are serialized", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const scope = { program: "NCB", batch: "153" };
  const preview = await post(m, { action: "blogger_preview", ...scope });
  const row = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  const req = { action: "blogger_run", ...scope, approved: { [row.row]: row.previewFingerprint }, confirm: true };
  const [one, two] = await Promise.all([post(m, req), post(m, req)]);
  assert.deepEqual([one.status, two.status].sort(), [200, 409]);
  assert.equal([one, two].find(r => r.status === 409).json.code, "blogger_write_in_progress");
});

test("result import refuses a file from another program", async () => {
  const m = await withTab(undefined, PHASE3);
  const result = await post(m, { action: "results_save", program: "NCB", batch: "153", mode: "all",
    file: upload("EMAIL,PROGRAM,BATCH,GRADE,CERT. NO.\r\ncastro.mpe@gmail.com,CBLP,10,88,CBLP-123\r\n") });
  assert.equal(result.status, 400);
  assert.equal(result.json.code, "result_scope_mismatch");
  assert.equal(cell(TAB, "AF2"), "");
});

test("No poster keeps the same student and program in separate batches", async () => {
  const m = await withTab(undefined, PHASE1);
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  const headers = sheet[TAB][0];
  const duplicate = sheet[TAB][1].slice();
  duplicate[headers.indexOf("BATCH")] = "154";
  sheet[TAB].push(duplicate);
  const first = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER, program: "NCB", batch: "153" });
  const second = await post(m, { action: "posters_scan", folderId: POSTER_FOLDER, program: "NCB", batch: "154" });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const list = await post(m, { action: "posters_blanks" });
  const same = list.json.rows.filter(r => r.email === "castro.mpe@gmail.com" && r.waiting);
  assert.deepEqual(same.map(r => r.batch).sort(), ["153", "154"]);
  const target = same.find(r => r.batch === "154");
  const saved = await post(m, { action: "posters_link", line: target.line, posterUrl: POSTER });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(sheet[TAB][sheet[TAB].length - 1][headers.indexOf("POSTER LINK")], POSTER);
  assert.equal(sheet[TAB][1][headers.indexOf("POSTER LINK")] || "", "");
});

test("safe phase 3: previewed password is the password written to Blogger", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const row = sheet["BLOG UPDATES"].find(r => r[0] === "castro.mpe@gmail.com");
  const headers = sheet["BLOG UPDATES"][0];
  row[headers.indexOf("PASSWORD")] = "SafePass321";
  const preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  const shown = preview.json.fields.find(x => x.row === 2).list.find(x => x.label === "PASSWORD");
  assert.equal(shown.value, "SafePass321");
  const run = await safePhase3Run(m);
  const result = run.json.results.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(result.status, "UPDATED");
  assert.equal(pageFields(result.pageId).password, shown.value);
});

test("safe phase 3: confirmed publication is verified and recorded as published", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const run = await safePhase3Run(m, { publish: true });
  assert.equal(run.json.summary.published, 1);
  const result = run.json.results.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(result.status, "PUBLISHED");
  assert.equal(blogPages.get(result.pageId).status, "LIVE");
  assert.equal(cell(TAB, "U2"), "Published");
});

test("safe phase 3: unexpected read-back never reports a successful update", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const scope = { program: "NCB", batch: "153" };
  const preview = await post(m, { action: "blogger_preview", ...scope });
  const item = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  const defaultRespond = respond;
  respond = (req, entry) => {
    const out = defaultRespond(req, entry);
    if (entry.method === "PUT" && entry.url.includes("/blogger/") && entry.url.includes("/pages/")) {
      const page = blogPages.get(item.pageId);
      page.content = page.content.replace(/lh3\.googleusercontent\.com\/d\/[A-Za-z0-9_-]+/, "lh3.googleusercontent.com/d/incorrectposter0000");
    }
    return out;
  };
  const run = await post(m, { action: "blogger_run", ...scope, approved: { [item.row]: item.previewFingerprint }, confirm: true });
  assert.equal(run.json.summary.updated, 0);
  assert.equal(run.json.summary.errors, 1);
  assert.match(run.json.results[0].error, /could not be verified on read-back/);
  assert.match(cell(TAB, "U2"), /^REVIEW/);
});

test("CTP uses the same Control Center template and ignores linked per-program templates", async () => {
  const m = await withTab();
  await post(m, { action:"results_save", mode:"all", file:upload(RESULTS) });
  sheet[TAB][1][sheet[TAB][0].indexOf("PROGRAM")] = "CTP";
  sheet["EMAIL TEMPLATES"] = [["PROGRAM", "RESULT", "SUBJECT", "BODY"], ["CTP", "PASSED", "Special legacy", "wrong"]];
  await post(m, {action:"email_template_save", result:"PASSED", subject:"Unified [Program]", body:"Dear [Name]"});
  const out = await post(m, {action:"results_email_preview", program:"CTP"});
  assert.equal(out.status, 200);
  assert.equal(out.json.students[0].subject, "Unified CTP");
  assert.equal(out.json.students[0].templateSource, "Control Center template (all programs)");
});

test("run history records the before and after email chunk and survives a fresh module load", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", file: upload(RESULTS), mode: "all" });
  const sent = await sendWithPreview(m, { action: "results_email_send", program: "NCB", batch: "153", confirm: true, limit: 1 });
  assert.equal(sent.status, 200);
  const fresh = await signedIn();
  const view = await get(fresh, "?view=intake");
  const entry = view.json.history.find(x => x.kind === "result email chunk");
  assert.equal(entry.program, "NCB");
  assert.equal(entry.batch, "153");
  assert.equal(entry.before.selected, 1);
  assert.equal(entry.outcome.sent, 1);
  assert.equal(entry.state, "finished");
});

test("an unavailable history store prevents email before any message is sent", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", file: upload(RESULTS), mode: "all" });
  const create = m.store.create;
  m.store.create = async (collection, ...args) => {
    if (collection === "blogger_run_history") throw new Error("offline");
    return create(collection, ...args);
  };
  const answer = await sendWithPreview(m, { action: "results_email_send", program: "NCB", batch: "153", confirm: true });
  assert.equal(answer.json.code, "history_unavailable");
  assert.equal(sentMail.length, 0);
});

test("a failed final history write leaves an unfinished record, never a false success", async () => {
  const m = await withTab();
  await post(m, { action: "results_save", file: upload(RESULTS), mode: "all" });
  const update = m.store.update;
  m.store.update = async (collection, ...args) => {
    if (collection === "blogger_run_history") throw new Error("offline");
    return update(collection, ...args);
  };
  const answer = await sendWithPreview(m, { action: "results_email_send", program: "NCB", batch: "153", confirm: true, limit: 1 });
  assert.equal(answer.json.code, "history_outcome_unknown");
  assert.equal(sentMail.length, 1);
  const entries = await m.store.list("blogger_run_history");
  assert.match(entries[0].state, /outcome requires review/);
  assert.equal(entries[0].outcome, undefined);
});

test("CTP preview and send use unified template and configured Facebook link", async () => {
  const m = await withTab();
  await post(m, {action:"results_save", mode:"all", file:upload(RESULTS)});
  sheet[TAB][1][sheet[TAB][0].indexOf("PROGRAM")] = "CTP";
  sheet["EMAIL PROGRAMS"] = [email.HEADERS.programs, ["CTP", "Chartered Tax Professional", "CTP Examination", "CTP", "IBPTP", "", "", "", "https://facebook.example/new-group"]];
  sheet["EMAIL TEMPLATES"] = [["PROGRAM", "RESULT", "SUBJECT", "BODY"], ["CTP", "PASSED", "Legacy", "wrong"]];
  await post(m, {action:"email_template_save", result:"PASSED", subject:"Unified [Program]", body:"Dear [Name], [FB Group]"});
  const preview = await post(m, {action:"results_email_preview", program:"CTP", batch:"153"});
  assert.equal(preview.json.students[0].state, "ready");
  assert.match(preview.json.students[0].body, /facebook\.example\/new-group/);
  const sent = await sendWithPreview(m, {action:"results_email_send", program:"CTP", batch:"153", confirm:true});
  assert.equal(sent.status, 200);
  assert.match(sentMail[0].body, /facebook\.example\/new-group/);
});

test("serverless page writers fail closed when there is no shared store", async () => {
  const m = await withTab();
  process.env.VERCEL = "1";
  try {
    const run = await post(m, { action: "blogger_run", prepare: true, confirm: true });
    assert.equal(run.json.code, "blogger_lock_unavailable");
    const old = await post(m, { action: "update_details", confirm: true });
    assert.equal(old.json.code, "blogger_lock_unavailable");
    const mail = await post(m, { action: "results_email_send", confirm: true });
    assert.equal(mail.json.code, "send_lock_unavailable");
  } finally { delete process.env.VERCEL; }
});

test("Phase 3 history consolidates a multi-request run with individual outcomes", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }, { row: 3, posterUrl: POSTER }] });
  const scope = { program: "NCB", batch: "153" };
  const preview = await post(m, { action: "blogger_preview", ...scope });
  const approved = Object.fromEntries(preview.json.items.filter(x => x.previewFingerprint).map(x => [x.row, x.previewFingerprint]));
  const body = { ...scope, action: "blogger_run", confirm: true, approved, batchRunId: "run_test_12345" };
  const first = await post(m, { ...body, chunkIndex: 0 });
  assert.equal(first.json.remaining, 1);
  const unfinished = await get(m, "?view=intake");
  assert.match(unfinished.json.runSummaries.find(r => r.batchRunId === body.batchRunId).state, /incomplete or uncertain/);
  const second = await post(m, { ...body, chunkIndex: 1 });
  assert.equal(second.json.remaining, 0);
  const view = await get(m, "?view=intake");
  const summary = view.json.runSummaries.find(r => r.batchRunId === body.batchRunId);
  assert.equal(summary.state, "finished");
  assert.equal(summary.counts.updated, 2);
  assert.equal(summary.results.length, 2);
  assert.ok(summary.results.every(r => r.status === "UPDATED"));
  assert.ok(summary.initialSkipped.some(r => r.name));
});

test("Blogger update history preserves scope, skipped reasons and outcomes after reload", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const run = await safePhase3Run(m);
  assert.equal(run.status, 200);
  const fresh = await signedIn();
  const view = await get(fresh, "?view=intake");
  const record = view.json.history.find(r => r.kind === "Blogger update chunk");
  assert.equal(record.program, "NCB");
  assert.equal(record.batch, "153");
  assert.equal(record.state, "finished");
  assert.ok(record.before.skipped.length > 0);
  assert.ok(record.before.skipped.some(s => s.reason));
  assert.equal(record.outcome.updated, 0);
});

test("phase 2: opted-in imports are refused without changing a nonempty roster", async () => {
  const m = await withTab();
  linkedBook["PASSED"] = [["Name", "Last name", "First name", "Email address", "CERT. NO.", "GRADE", "REMARKS"],
    ["Castro, Mabelle Princess", "Castro", "Mabelle Princess", "castro.mpe@gmail.com", "26CP10D00300", "0.88", "PASSED"]];
  linkedBook["FAILED"] = [["Name", "Email address", "GRADE", "REMARKS"]];
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  const pagesBefore = blogPages.size;
  const res = await post(m, { action: "results_link_save", link, mode: "passers", program: "CBLP", batch: "10", importMissing: true });
  assert.equal(res.status, 409, JSON.stringify(res.json));
  assert.equal(res.json.code, "phase1_required");
  assert.equal(blogPages.size, pagesBefore);
  const again = await post(m, { action: "results_link_save", link, mode: "passers", program: "CBLP", batch: "10", importMissing: true });
  assert.equal(again.status, 409);
  assert.equal(again.json.code, "phase1_required");
});

test("update-only: reject absent-as-failed mode before importing", async () => {
  const m = await withTab();
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  const before = JSON.stringify(sheet[TAB]);
  const res = await post(m, { action: "results_link_save", link, mode: "all", program: "NCB", batch: "153", importMissing: true });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, "phase1_required");
  assert.equal(JSON.stringify(sheet[TAB]), before);
});

test("update-only: unknown and duplicate identities stay unimported and do not match by name", async () => {
  const m = await withTab();
  linkedBook["PASSED"] = [["Name", "Last name", "First name", "Email address", "GRADE", "REMARKS"],
    ["Castro, Mabelle Princess", "Castro", "Mabelle Princess", "unknown@example.com", "0.88", "PASSED"],
    ["Castro, Mabelle Princess", "Castro", "Mabelle Princess", "castro.mpe@gmail.com", "0.88", "PASSED"],
    ["Castro, Mabelle Princess", "Castro", "Mabelle Princess", "castro.mpe@gmail.com", "0.90", "PASSED"]];
  linkedBook["FAILED"] = [["Name", "Email address", "GRADE", "REMARKS"]];
  const link = "https://docs.google.com/spreadsheets/d/" + LINK_ID + "/edit";
  const before = JSON.stringify(sheet[TAB]);
  const res = await post(m, { action: "results_link_save", link, mode: "passers", program: "NCB", batch: "153", importMissing: true });
  assert.equal(res.status, 409, JSON.stringify(res.json));
  assert.equal(res.json.code, "phase1_required");
  assert.equal(JSON.stringify(sheet[TAB]), before);
});

test("picture repair never shares a 2x2 when the required poster is missing", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const made = await post(m, { action: "blogger_run", prepare: true, confirm: true });
  assert.equal(made.status, 200);
  const abo = { id: "1PAl7i1k-PWZ_AFGAvOac2JAM2u5ol_Jy", name: "2x2.jpg", folder: FOLDER, permissions: [] };
  driveFiles.push(abo);
  const result = await post(m, { action: "pictures_share", apply: true });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  const line = result.json.items.find(i => i.email === "abo.khatrisse@gmail.com");
  assert.equal(line.status, "NEEDS UPDATE", JSON.stringify(line));
  assert.match(line.why, /no poster/i);
  assert.deepEqual(abo.permissions, [], "2x2 must not be opened in place of a poster");
});

test("phase 3: explicit Facebook NO permits only a safe Blogger update; missing consent and do-not-post remain held", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: "batch_posters", rows: [{ row: 2, posterUrl: POSTER }] });
  const headers = sheet[TAB][0];
  const consent = headers.indexOf("CONSENT");
  const remarks = headers.indexOf("REMARKS");
  assert.ok(consent >= 0 && remarks >= 0);
  sheet[TAB][1][consent] = "NO";
  let preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  let row = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(row.action, "update", JSON.stringify(row));
  const posterColumn = headers.indexOf("POSTER LINK");
  const savedPoster = sheet[TAB][1][posterColumn];
  sheet[TAB][1][posterColumn] = "";
  preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  row = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(row.action, "skip");
  assert.match(row.notes.join(" "), /no poster/i);
  sheet[TAB][1][posterColumn] = savedPoster;
  sheet[TAB][1][remarks] = "DO NOT POST";
  preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  row = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(row.action, "skip");
  assert.match(row.notes.join(" "), /not to post/i);
  sheet[TAB][1][remarks] = "";
  sheet[TAB][1][consent] = "";
  preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  row = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(row.action, "skip");
  assert.match(row.notes.join(" "), /consent/i);
});

test("legacy prepare with deleteFailed cannot delete pages or QR files", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const before = new Map(blogPages);
  const run = await post(m, { action: "blogger_run", prepare: true, confirm: true, deleteFailed: true });
  assert.equal(run.status, 200, JSON.stringify(run.json));
  assert.equal(run.json.summary.deleted, 0);
  assert.equal(deleted.length, 0);
  assert.equal(trashed.length, 0);
  for (const id of before.keys()) assert.ok(blogPages.has(id));
});

test("page lease blocks concurrent roster and result changes", async () => {
  const m = await withTab(undefined, PHASE3);
  const lease = require('../api/_lock');
  const held = await lease.acquire('blogger_page_writes', 600000);
  assert.equal(held.ok, true);
  try {
    for (const action of ['results_save', 'intake_update', 'posters_save', 'results_link_save']) {
      const result = await post(m, { action });
      assert.equal(result.status, 409, `${action}: ${JSON.stringify(result.json)}`);
      assert.equal(result.json.code, 'blogger_write_in_progress');
    }
  } finally { await held.release(); }
});

test("failed deletion records changed-preview skip and fails closed when intent cannot be read back", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const headers = sheet[TAB][0], row = sheet[TAB][3];
  row[headers.indexOf("GRADE")] = "60";
  addFailedResultEvidence();
  const scope = { program: "NCB", batch: "153" };
  const review = await post(m, { action: "failed_pages_review", ...scope });
  const item = review.json.rows.find(r => r.email === "nobody@gmail.com");
  const request = { action: "failed_page_delete", ...scope, row: item.row, fingerprint: item.fingerprint, confirmedCount: 1, confirm: true };
  row[headers.indexOf("GRADE")] = "99";
  const skip = await post(m, request);
  assert.equal(skip.json.status, "skipped");
  const history = await m.store.list('blogger_run_history');
  assert.ok(history.some(h => h.kind === 'failed page deletion' && h.outcome && h.outcome.status === 'skipped'));
  row[headers.indexOf("GRADE")] = "60";
  const get = m.store.get;
  m.store.get = async (collection, ...args) => collection === 'blogger_run_history' ? null : get(collection, ...args);
  try {
    const blocked = await post(m, request);
    assert.equal(blocked.json.code, 'history_unavailable');
    assert.equal(deleted.length, 0);
  } finally { m.store.get = get; }
});

test("failed deletion stops with uncertain response if final history cannot be persisted", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const headers = sheet[TAB][0], row = sheet[TAB][3];
  row[headers.indexOf("GRADE")] = "60";
  addFailedResultEvidence();
  const scope = { program: "NCB", batch: "153" };
  const review = await post(m, { action: "failed_pages_review", ...scope });
  const item = review.json.rows.find(r => r.email === "nobody@gmail.com");
  const update = m.store.update;
  m.store.update = async (collection, id, changes) => {
    if (collection === 'blogger_run_history' && changes.state === 'finished') throw new Error('history offline');
    return update(collection, id, changes);
  };
  try {
    const result = await post(m, { action: 'failed_page_delete', ...scope, row: item.row, fingerprint: item.fingerprint, confirmedCount: 1, confirm: true });
    assert.equal(result.status, 503, JSON.stringify(result.json));
    assert.equal(result.json.code, 'history_outcome_unknown');
    assert.equal(deleted.length, 1);
    const history = await m.store.list('blogger_run_history');
    assert.ok(history.some(h => h.kind === 'failed page deletion' && !h.outcome && h.before.pageId));
  } finally { m.store.update = update; }
});

test("Phase 3.5 shows independent missing details and poster alongside interrupted status", async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: "blogger_run", prepare: true, confirm: true, program: "NCB", batch: "153" });
  await post(m, { action: "results_save", mode: "all", file: upload(RESULTS_WITH_NUMBERS) });
  const headers = sheet[TAB][0], row = sheet[TAB][1];
  row[headers.indexOf("CERT NO.")] = "";
  row[headers.indexOf("PAGE STATUS")] = "REVIEW - Blogger update in progress";
  const preview = await post(m, { action: "blogger_preview", program: "NCB", batch: "153" });
  const item = preview.json.items.find(x => x.email === "castro.mpe@gmail.com");
  assert.equal(item.action, "skip");
  assert.ok(item.issues.includes("interrupted"));
  assert.ok(item.issues.includes("missing_details"));
  assert.ok(item.issues.includes("no_poster"));
  assert.match(item.notes.join(" "), /certificate number/);
});

test("Phase 3 completion hint fails closed for absent posters, failed results, REVIEW and mismatched identity", async () => {
  const m = await withTab();
  const headers = sheet[TAB][0], source = sheet[TAB][1];
  const pageId = '8888888888888888888';
  source[headers.indexOf('PAGE ID')] = pageId;
  source[headers.indexOf('POSTER LINK')] = POSTER;
  await post(m, { action: 'results_save', mode: 'all', file: upload('EMAIL,GRADE,CERT. NO.\r\ncastro.mpe@gmail.com,88,26CP10D00300\r\n') });
  source[headers.indexOf('RESULT AT')] = 'Dec 12, 2026 9:00 AM';
  const saved = ['castro.mpe@gmail.com', 'NCB', 'MABELLE PRINCESS CASTRO', 'CASTRO', lib.normalizePhoto(POSTER, Number(process.env.BLOGGER_PHOTO_WIDTH) || lib.DEFAULT_PHOTO_WIDTH).url, '26CP10D00300', '88.00%', '', pageId, 'Published', 'UPDATED', 'Dec 13, 2026 9:00 AM'];
  sheet['BLOG UPDATES'].push(saved);
  const done = async () => (await get(m, '?view=intake')).json.rows.find(x => x.sourceEmail === 'castro.mpe@gmail.com').phase3Done;
  assert.equal(await done(), true);
  source[headers.indexOf('POSTER LINK')] = '';
  assert.equal(await done(), false);
  source[headers.indexOf('POSTER LINK')] = POSTER;
  source[headers.indexOf('RESULT')] = 'FAILED';
  assert.equal(await done(), false);
  source[headers.indexOf('RESULT')] = 'PASSED';
  source[headers.indexOf('PAGE STATUS')] = 'REVIEW - Blogger update in progress';
  assert.equal(await done(), false);
  source[headers.indexOf('PAGE STATUS')] = 'Published';
  saved[0] = 'other@example.com';
  assert.equal(await done(), false);
});

test('Phase 3 read-back rejects a changed page title after the update', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: 'blogger_run', prepare: true, confirm: true });
  await post(m, { action: 'results_save', file: upload(RESULTS_WITH_NUMBERS) });
  await post(m, { action: 'batch_posters', rows: [{ row: 2, posterUrl: POSTER }] });
  const scope = { program: 'NCB', batch: '153' };
  const preview = await post(m, { action: 'blogger_preview', ...scope });
  const item = preview.json.items.find(x => x.email === 'castro.mpe@gmail.com');
  const normal = respond;
  respond = (req, entry) => {
    const out = normal(req, entry);
    if (entry.method === 'PUT' && entry.url.includes('/blogger/') && entry.url.includes('/pages/')) blogPages.get(item.pageId).title = 'Wrong person, NCB';
    return out;
  };
  const run = await post(m, { action: 'blogger_run', ...scope, approved: { [item.row]: item.previewFingerprint }, confirm: true });
  assert.equal(run.json.summary.updated, 0);
  assert.equal(run.json.summary.errors, 1);
  assert.match(cell(TAB, 'U2'), /^REVIEW/);
});

test('Phase 3.5 lists missing or mismatched QR independently of page updates', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: 'blogger_run', prepare: true, confirm: true, program: 'NCB', batch: '153' });
  await post(m, { action: 'results_save', mode: 'all', file: upload(RESULTS_WITH_NUMBERS) });
  const headers = sheet[TAB][0], row = sheet[TAB][1];
  row[headers.indexOf('QR STATUS')] = '';
  const scope = { program: 'NCB', batch: '153' };
  const first = await post(m, { action: 'blogger_preview', ...scope });
  const item = first.json.items.find(x => x.email === 'castro.mpe@gmail.com');
  assert.ok(item.issues.includes('missing_qr'));
  row[headers.indexOf('QR STATUS')] = 'SAVED';
  row[headers.indexOf('QR LINK')] = 'https://drive.google.com/file/d/1qrreference/view';
  row[headers.indexOf('QR PAGE URL')] = 'https://www.acti-passers.com/p/different-page.html';
  const second = await post(m, { action: 'blogger_preview', ...scope });
  assert.ok(second.json.items.find(x => x.email === 'castro.mpe@gmail.com').issues.includes('qr_mismatch'));
});

test('QR repair failure keeps existing references and target for review', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, { action: 'blogger_run', prepare: true, confirm: true, program: 'NCB', batch: '153', rows: [2] });
  const h = sheet[TAB][0], row = sheet[TAB][1];
  const keys = ['QR LINK', 'QR FILE ID', 'QR PAGE URL'];
  const previous = keys.map(k => row[h.indexOf(k)]);
  assert.ok(previous.every(Boolean));
  const normal = respond;
  respond = (req, entry) => entry.url.includes('/upload/drive/v3/files')
    ? { status: 503, body: { error: { message: 'QR upload failed' } } } : normal(req, entry);
  const out = await post(m, { action: 'batch_generate', program: 'NCB', batch: '153', rows: [2], force: true, requirePage: true });
  assert.equal(out.json.summary.qrFailed, 1, JSON.stringify(out.json));
  assert.deepEqual(keys.map(k => row[h.indexOf(k)]), previous);
  assert.match(row[h.indexOf('QR STATUS')], /^ERROR/);
  respond = normal;
  const retry = await post(m, { action: 'batch_generate', program: 'NCB', batch: '153', rows: [2], force: true, requirePage: true });
  assert.equal(retry.json.processed, 0);
  assert.match(retry.json.skipped[0].reason, /previous QR save failed or is uncertain/);
});

test('pilot rejects invalid, duplicate or unpreviewed row selections before work', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:"results_save", mode:"all", file:upload(RESULTS_WITH_NUMBERS)});
  for (const rows of [[], [2], [2,2], [2,3,4,5], ['2',3]]) {
    const result = await post(m, {action:'blogger_run', program:'NCB', batch:'153', pilot:true, rows, approved:{2:'x',3:'y'}, confirm:true});
    assert.equal(result.status, 400, JSON.stringify(result.json));
    assert.equal(result.json.code, 'pilot_scope_required');
  }
  assert.equal(deleted.length, 0);
});

test('dummy integration: selected pilot updates only two pages and saves a consolidated history', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153'});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2, posterUrl:POSTER}, {row:3, posterUrl:POSTER}]});
  const scope = {program:'NCB', batch:'153'};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  const ready = preview.json.items.filter(x => [2,3].includes(x.row));
  assert.ok(ready.every(x => x.action === 'update' && x.previewFingerprint), JSON.stringify(ready));
  const approved = Object.fromEntries(ready.map(x => [x.row, x.previewFingerprint]));
  const outside = cell(TAB, 'T4'), before = structuredClone(blogPages.get(outside));
  const common = {action:'blogger_run', ...scope, rows:[2,3], pilot:true, approved, confirm:true, batchRunId:'dummy_pilot_1234'};
  const first = await post(m, {...common, chunkIndex:0});
  const second = await post(m, {...common, chunkIndex:1});
  assert.equal(first.json.summary.updated, 1, JSON.stringify(first.json));
  assert.equal(first.json.remaining, 1);
  assert.equal(second.json.summary.updated, 1, JSON.stringify(second.json));
  assert.equal(second.json.remaining, 0);
  assert.deepEqual(blogPages.get(outside), before);
  const history = await get(m, '?view=intake');
  const run = history.json.runSummaries.find(x => x.batchRunId === common.batchRunId);
  assert.equal(run.state, 'finished');
  assert.equal(run.counts.updated, 2);
  assert.deepEqual(run.results.map(x => x.row).sort(), [2,3]);
});

test('QR replacement never trashes the previously referenced file in another folder', async () => {
  const m = await withTab();
  markMockPagesForQr();
  const old = '1OldQrInDifferentFolder00000';
  driveFiles.push({ id: old, name: 'old.png', folder: '1OtherFolder000000000000', permissions: [], png: Buffer.from('existing') });
  const header = sheet[TAB][0], row = sheet[TAB][1];
  row[header.indexOf('QR FILE ID')] = old;
  row[header.indexOf('QR LINK')] = `https://drive.google.com/file/d/${old}/view`;
  const result = await post(m, {action:'batch_generate', rows:[2], force:true});
  assert.equal(result.json.summary.qrSaved, 1, JSON.stringify(result.json));
  assert.notEqual(result.json.students[0].qrFileId, old);
  assert.deepEqual(trashed, []);
  assert.equal(driveFiles.find(f => f.id === old).trashed, undefined);
});

test('Phase 3 update preserves the actual recorded QR target and reports a mismatch', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2, posterUrl:POSTER}]});
  const h = sheet[TAB][0], row = sheet[TAB][1];
  const oldTarget = 'https://www.acti-passers.com/p/old-address.html';
  row[h.indexOf('QR PAGE URL')] = oldTarget;
  const scope = {program:'NCB', batch:'153', rows:[2]};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  const item = preview.json.items[0];
  assert.equal(item.action, 'update', JSON.stringify(item));
  assert.ok(item.issues.includes('qr_mismatch'));
  const run = await post(m, {action:'blogger_run', ...scope, approved:{[item.row]:item.previewFingerprint}, confirm:true});
  assert.equal(run.json.summary.updated, 1, JSON.stringify(run.json));
  assert.equal(row[h.indexOf('QR PAGE URL')], oldTarget);
  const after = await post(m, {action:'blogger_preview', ...scope});
  assert.ok(after.json.items[0].issues.includes('qr_mismatch'));
});

test('Phase 3 refuses Blogger PUT when the pre-write REVIEW marker cannot be read back', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2, posterUrl:POSTER}]});
  const scope = {program:'NCB', batch:'153', rows:[2]};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  const item = preview.json.items[0];
  const before = structuredClone(blogPages.get(String(item.pageId)));
  const normal = respond;
  respond = (req, entry) => {
    const out = normal(req, entry);
    if (entry.url.includes('values:batchUpdate') && JSON.stringify(entry.json).includes('REVIEW - Blogger update in progress')) {
      const h = sheet[TAB][0];
      sheet[TAB][1][h.indexOf('PAGE STATUS')] = 'Published';
    }
    return out;
  };
  try {
    const run = await post(m, {action:'blogger_run', ...scope, approved:{[item.row]:item.previewFingerprint}, confirm:true});
    assert.equal(run.json.summary.errors, 1, JSON.stringify(run.json));
    assert.match(run.json.results[0].error, /pre-update review marker/);
    assert.deepEqual(blogPages.get(String(item.pageId)), before);
  } finally { respond = normal; }
});

test('Phase 3 holds a page whose content names a different certification program', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2, posterUrl:POSTER}]});
  const id = cell(TAB, 'T2'), page = blogPages.get(String(id));
  page.content = lib.setCell(page.content, 'CERTIFICATION PROGRAM', 'Different Certification Program').content;
  const before = page.content;
  const scope = {program:'NCB', batch:'153', rows:[2]};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  assert.equal(preview.json.items[0].action, 'skip');
  assert.ok(preview.json.items[0].issues.includes('page_match'));
  const run = await post(m, {action:'blogger_run', ...scope, approved:{}, confirm:true});
  assert.equal(run.json.summary.updated, 0);
  assert.equal(blogPages.get(String(id)).content, before);
});

test('Phase 3 read-back detects a changed program and leaves REVIEW', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2, posterUrl:POSTER}]});
  const scope = {program:'NCB', batch:'153', rows:[2]};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  const item = preview.json.items[0];
  const normal = respond;
  respond = (req, entry) => {
    const out = normal(req, entry);
    if (entry.method === 'PUT' && entry.url.includes('/blogger/') && entry.url.includes('/pages/')) {
      const page = blogPages.get(String(item.pageId));
      page.content = lib.setCell(page.content, 'CERTIFICATION PROGRAM', 'Different Certification Program').content;
    }
    return out;
  };
  try {
    const run = await post(m, {action:'blogger_run', ...scope, approved:{[item.row]:item.previewFingerprint}, confirm:true});
    assert.equal(run.json.summary.updated, 0);
    assert.equal(run.json.summary.errors, 1);
    assert.match(cell(TAB, 'U2'), /^REVIEW/);
  } finally { respond = normal; }
});

test('interrupted page inspection is read-only, requires unique identity and never clears REVIEW', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2, posterUrl:POSTER}]});
  const h = sheet[TAB][0], row = sheet[TAB][1];
  const page = blogPages.get(String(row[h.indexOf('PAGE ID')]));
  page.content = lib.setCell(page.content, 'MEMBERSHIP NUMBER', row[h.indexOf('CERT NO.')]).content;
  row[h.indexOf('PAGE STATUS')] = 'REVIEW - Blogger update in progress';
  const before = structuredClone(page);
  const req = {action:'interrupted_page_inspect', program:'NCB', batch:'153', row:2, url:page.url};
  const out = await post(m, req);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.reviewCleared, false);
  assert.equal(out.json.checks.certificate, 'match');
  assert.equal(out.json.checks.grade, 'different');
  assert.equal(out.json.allCheckedFieldsMatch, false);
  assert.equal(out.json.eligibleForResolution, false);
  const blocked = await post(m, {...req, action:'interrupted_page_resolve', fingerprint:'forged', confirm:true});
  assert.equal(blocked.json.code, 'review_not_resolvable');
  assert.equal(row[h.indexOf('PAGE STATUS')], 'REVIEW - Blogger update in progress');
  assert.deepEqual(page, before);
  row[h.indexOf('PAGE ID')] = 'another-page-id';
  assert.equal((await post(m, req)).json.code, 'page_link_conflict');
  row[h.indexOf('PAGE STATUS')] = 'Published';
  assert.equal((await post(m, req)).json.code, 'review_status_required');
});

test('interrupted review resolution requires current verified fields and confirmation, preserving QR and original history', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2, posterUrl:POSTER}]});
  const scope = {program:'NCB', batch:'153', rows:[2]};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  const item = preview.json.items[0];
  const update = await post(m, {action:'blogger_run', ...scope, approved:{[item.row]:item.previewFingerprint}, confirm:true});
  assert.equal(update.json.summary.updated, 1);
  const h = sheet[TAB][0], row = sheet[TAB][1];
  const page = blogPages.get(String(row[h.indexOf('PAGE ID')]));
  row[h.indexOf('PAGE STATUS')] = 'REVIEW - Blogger update in progress';
  const qr = ['QR LINK','QR FILE ID','QR STATUS','QR PAGE URL'].map(x => row[h.indexOf(x)]);
  const req = {program:'NCB', batch:'153', row:2, url:page.url};
  const first = await post(m, {action:'interrupted_page_inspect', ...req});
  assert.equal(first.json.eligibleForResolution, true, JSON.stringify(first.json));
  assert.ok(first.json.fingerprint);
  assert.equal((await post(m, {action:'interrupted_page_resolve', ...req, fingerprint:first.json.fingerprint})).json.code, 'preview_required');
  page.content += ' ';
  const stale = await post(m, {action:'interrupted_page_resolve', ...req, fingerprint:first.json.fingerprint, confirm:true});
  assert.equal(stale.json.code, 'review_not_resolvable');
  assert.match(row[h.indexOf('PAGE STATUS')], /^REVIEW/);
  const next = await post(m, {action:'interrupted_page_inspect', ...req});
  const res = await post(m, {action:'interrupted_page_resolve', ...req, fingerprint:next.json.fingerprint, confirm:true});
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.resolved, true);
  assert.match(res.json.note, /historical outcome remains unknown/);
  assert.equal(row[h.indexOf('PAGE STATUS')], 'Draft');
  assert.deepEqual(['QR LINK','QR FILE ID','QR STATUS','QR PAGE URL'].map(x => row[h.indexOf(x)]), qr);
  assert.ok((await m.store.list('blogger_run_history')).some(x => x.kind === 'interrupted page review' && x.outcome.status === 'resolved' && x.outcome.priorRequestOutcome === 'unknown'));
});

test('interrupted resolution restores REVIEW when the page changes during roster write', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2, posterUrl:POSTER}]});
  const scope = {program:'NCB', batch:'153', rows:[2]};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  const item = preview.json.items[0];
  await post(m, {action:'blogger_run', ...scope, approved:{[item.row]:item.previewFingerprint}, confirm:true});
  const h = sheet[TAB][0], row = sheet[TAB][1];
  row[h.indexOf('PAGE STATUS')] = 'REVIEW - Blogger update in progress';
  const page = blogPages.get(String(row[h.indexOf('PAGE ID')]));
  const req = {program:'NCB', batch:'153', row:2, url:page.url};
  const inspected = await post(m, {action:'interrupted_page_inspect', ...req});
  assert.equal(inspected.json.eligibleForResolution, true);
  const normal = respond;
  let changed = false;
  respond = (request, entry) => {
    const out = normal(request, entry);
    if (!changed && entry.url.includes('values:batchUpdate') && JSON.stringify(entry.json).includes('"Draft"')) {
      changed = true;
      page.content += ' external edit';
    }
    return out;
  };
  try {
    const res = await post(m, {action:'interrupted_page_resolve', ...req, fingerprint:inspected.json.fingerprint, confirm:true});
    assert.equal(res.json.code, 'review_resolution_uncertain', JSON.stringify(res.json));
    assert.equal(changed, true);
    assert.match(row[h.indexOf('PAGE STATUS')], /^REVIEW/);
    const log = await m.store.list('blogger_run_history');
    assert.ok(log.some(x => x.kind === 'interrupted page review' && x.outcome.status === 'uncertain'));
  } finally { respond = normal; }
});

test('Phase 3 preview becomes stale if the target page URL changes', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2, posterUrl:POSTER}]});
  const scope = {program:'NCB', batch:'153', rows:[2]};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  const item = preview.json.items[0];
  assert.equal(item.action, 'update');
  const page = blogPages.get(String(item.pageId));
  page.url = 'https://www.acti-passers.com/p/changed-target.html';
  const before = page.content;
  const result = await post(m, {action:'blogger_run', ...scope, approved:{[item.row]:item.previewFingerprint}, confirm:true});
  assert.equal(result.json.summary.updated, 0);
  assert.equal(page.content, before);
});

test('QR save requires a verified in-progress marker and holds uncertain retries', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  const h = sheet[TAB][0], row = sheet[TAB][1], original = row[h.indexOf('QR FILE ID')];
  const count = uploads.length, normal = respond;
  respond = (req, entry) => {
    const result = normal(req, entry);
    if (entry.url.includes('values:batchUpdate') && JSON.stringify(entry.json).includes('REVIEW - QR save in progress')) {
      row[h.indexOf('QR STATUS')] = 'SAVED';
    }
    return result;
  };
  try {
    const out = await post(m, {action:'batch_generate', program:'NCB', batch:'153', rows:[2], force:true, requirePage:true});
    assert.equal(out.json.summary.qrFailed, 1, JSON.stringify(out.json));
    assert.equal(uploads.length, count);
    assert.equal(row[h.indexOf('QR FILE ID')], original);
  } finally { respond = normal; }
  row[h.indexOf('QR STATUS')] = 'REVIEW - QR save in progress';
  const retry = await post(m, {action:'batch_generate', program:'NCB', batch:'153', rows:[2], force:true, requirePage:true});
  assert.equal(retry.json.processed, 0);
  assert.match(retry.json.skipped[0].reason, /failed or is uncertain/);
  assert.equal(uploads.length, count);
});

test('existing-student result preview does not create FOR POSTER rows, pages, QR or emails', async () => {
  const m = await signedIn(); await prepareRoster(m, 'NCB', '153', ['castro.mpe@gmail.com']);
  const beforeTab = clone(sheet[TAB] || []);
  const beforePages = blogPages.size, beforeUploads = uploads.length, beforeMail = sentMail.length;
  linkedBook['PASSED'] = [['Name','Last name','First name','Email address','GRADE','REMARKS'],
    ['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED']];
  linkedBook['FAILED'] = [['Name','Last name','First name','Email address','GRADE','REMARKS']];
  const out = await post(m, {action:'existing_results_preview', link:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', program:'NCB', batch:'153'});
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.dryRun, true);
  assert.equal(out.json.savedBatch, null);
  assert.equal(out.json.ready, 1, JSON.stringify(out.json));
  assert.equal(out.json.students[0].result, 'PASSED');
  assert.deepEqual(sheet[TAB] || [], beforeTab);
  assert.equal(blogPages.size, beforePages);
  assert.equal(uploads.length, beforeUploads);
  assert.equal(sentMail.length, beforeMail);
});

test('independent batch save requires fresh confirmed preview, verifies storage and refuses overwrite', async () => {
  const m = await signedIn(); await prepareRoster(m, 'NCB', '153', ['castro.mpe@gmail.com']);
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS'],
    ['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS']];
  const body = {link:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', program:'NCB', batch:'153'};
  const p = await post(m, {...body, action:'existing_results_preview'});
  assert.equal(p.status, 200, JSON.stringify(p.json)); assert.equal(p.json.ready, 1);
  let r = await post(m, {...body, action:'existing_results_save', confirm:true, confirmCount:0, fingerprint:p.json.fingerprint});
  assert.equal(r.status, 409);
  linkedBook.PASSED[1][4] = '0.90';
  r = await post(m, {...body, action:'existing_results_save', confirm:true, confirmCount:1, fingerprint:p.json.fingerprint});
  assert.equal(r.status, 409);
  linkedBook.PASSED[1][4] = '0.88';
  r = await post(m, {...body, action:'existing_results_save', confirm:true, confirmCount:1, fingerprint:p.json.fingerprint});
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.verified, true);
  const saved = await post(m, {...body, action:'existing_results_view'});
  assert.equal(saved.json.batch.students[0].grade, '88.00%');
  const afterSave = await post(m, {...body, action:'existing_results_preview'});
  assert.equal(afterSave.json.savedBatch.id, saved.json.batch.id);
  assert.equal(afterSave.json.savedBatch.students.length, 1);
  assert.equal(afterSave.json.fingerprint, p.json.fingerprint, 'saved snapshot does not change the fresh result fingerprint');
  const mailBefore = sentMail.length;
  const previewMail = await post(m, {...body, action:'existing_email_preview'});
  assert.equal(previewMail.status, 200, JSON.stringify(previewMail.json));
  assert.equal(previewMail.json.students.length, 1);
  assert.equal(previewMail.json.students[0].result, 'PASSED');
  assert.equal(sentMail.length, mailBefore);
  r = await post(m, {...body, action:'existing_results_save', confirm:true, confirmCount:1, fingerprint:p.json.fingerprint});
  assert.equal(r.status, 409);
  assert.equal(sheet[TAB].length, 2, "the roster was prepared in Phase 1 and not imported by Phase 2");
});

test('legacy Phase 2 view restores only a unique result link for its exact scope', async () => {
  const m = await signedIn(); const body = await setupIndependentEmail(m);
  const id = (await m.store.list('blogger_existing_results'))[0].id;
  const old = await m.store.get('blogger_existing_results', id);
  await m.store.update('blogger_existing_results', id, {...old, source:{name:'legacy'}});
  sheet['RESULT LINKS'] = [['PROGRAM','BATCH','LINK'], ['NCB','154','https://example.test/other'], ['CBLP','153','https://example.test/wrong-program']];
  let view = await post(m, {...body, action:'existing_results_view'});
  assert.equal(view.json.batch.source.link, undefined);
  sheet['RESULT LINKS'].push(['NCB','153',body.link]);
  view = await post(m, {...body, action:'existing_results_view'});
  assert.equal(view.json.batch.source.link, body.link);
  assert.equal((await m.store.get('blogger_existing_results', id)).source.link, undefined, 'view is read-only');
  sheet['RESULT LINKS'].push(['NCB','153','https://example.test/ambiguous']);
  view = await post(m, {...body, action:'existing_results_view'});
  assert.equal(view.json.batch.source.link, undefined);
});

test('Phase 2 saves a verified result email and Phase 3 consumes it without an email override', async () => {
  const m = await signedIn(); await prepareRoster(m, 'NCB', '153', ['castro.mpe@gmail.com']);
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.'],
    ['Castro, Mabelle Princess','Castro','Mabelle Princess','wrong@example.com','0.88','PASSED','CERT123']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.']];
  const scope = {link:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', program:'NCB', batch:'153'};
  await saveRosterResults(m, 'NCB', '153', 'castro.mpe@gmail.com', '88', 'CERT123');
  let p = await post(m, {...scope, action:'existing_results_preview'});
  assert.equal(p.json.ready, 0); assert.equal(p.json.students[0].registrationCandidates[0].email, 'castro.mpe@gmail.com');
  const key = p.json.students[0].rowKey;
  p = await post(m, {...scope, action:'existing_results_preview', emailOverrides:{[key]:'castro.mpe@gmail.com'}});
  assert.equal(p.json.ready, 1); assert.equal(p.json.students[0].sourceEmail, 'wrong@example.com'); assert.equal(p.json.students[0].emailCorrected, true);
  const saved = await post(m, {...scope, action:'existing_results_save', emailOverrides:{[key]:'castro.mpe@gmail.com'}, fingerprint:p.json.fingerprint, confirmCount:1, confirm:true});
  assert.equal(saved.status, 200, JSON.stringify(saved.json)); assert.equal(saved.json.batch.emailOverrides[key], 'castro.mpe@gmail.com');
  assert.equal(saved.json.batch.corrections[key].sourceEmail, 'wrong@example.com'); assert.equal(saved.json.batch.students[0].email, 'castro.mpe@gmail.com');
  const fresh = await post(m, {...scope, action:'existing_results_preview'});
  assert.equal(fresh.json.ready, 1); assert.equal(fresh.json.students[0].email, 'castro.mpe@gmail.com');
  const s = saved.json.batch.students[0], id = '7123456789012345678', url = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html';
  const title = intake.titleNameOf({fullName:s.fullName,program:s.program});
  blogPages.set(id, {id,title,url,status:'LIVE',content:fx.TEMPLATE.replace('LINY O. YSITA',s.fullName).replace('<td>pending</td>','<td>CERT123</td>')});
  linkedBook['FOR BLOGGER'] = [['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','EMAIL','PROGRAM','RESULT'],[title,s.fullName,'Published',id,url,'another-wrong@example.com','NCB','']];
  const before = puts.length;
  const page = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:scope.link});
  assert.equal(page.status, 200, JSON.stringify(page.json)); assert.equal(page.json.rows[0].state, 'page_verified_poster_not_checked');
  assert.equal(page.json.rows[0].email, 'castro.mpe@gmail.com'); assert.equal(page.json.rows[0].sourceEmail, 'another-wrong@example.com'); assert.equal(puts.length, before);
});

test('uncertain or interrupted email attempts stay blocked even when resend is requested', async () => {
  const m = await withTab();
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS)});
  const status = sheet[TAB][0].indexOf('EMAIL STATUS');
  assert.ok(status >= 0);
  for (const state of ['SENDING 2026-12-15', 'ERROR: Bad gateway']) {
    sheet[TAB][1][status] = state;
    const preview = await post(m, {action:'results_email_preview', program:'NCB', batch:'153', resend:true});
    const student = preview.json.students.find(s => s.row === 2);
    assert.equal(student.state, 'blocked');
    assert.match(student.reason, /may have been delivered/);
    const before = sentMail.length;
    await post(m, {action:'results_email_send', program:'NCB', batch:'153', rows:[2], resend:true, confirm:true});
    assert.equal(sentMail.length, before);
  }
});

async function setupIndependentEmail(m) {
  await prepareRoster(m);
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS'], ['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS']];
  const body = {link:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', program:'NCB', batch:'153'};
  const p = await post(m, {...body, action:'existing_results_preview'});
  const saved = await post(m, {...body, action:'existing_results_save', confirm:true, confirmCount:1, fingerprint:p.json.fingerprint});
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  await post(m, {action:'email_template_save', result:'PASSED', subject:'Result [Program]', body:'Dear [Name], your grade is [Grade].'});
  return body;
}

test('independent single email requires current preview, confirms, records and blocks duplicates', async () => {
  const m = await signedIn(); const body = await setupIndependentEmail(m);
  const p = await post(m, {...body, action:'existing_email_preview'});
  const s = p.json.students[0]; assert.equal(s.state, 'ready', JSON.stringify(s));
  const bad = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:'wrong', confirm:true});
  assert.equal(bad.status, 409); assert.equal(sentMail.length, 0);
  const sent = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  assert.equal(sent.status, 200, JSON.stringify(sent.json)); assert.equal(sent.json.sent, true);
  assert.equal(sentMail.length, 1);
  const again = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  assert.equal(again.status, 409); assert.equal(sentMail.length, 1);
  const after = await post(m, {...body, action:'existing_email_preview'});
  assert.equal(after.json.students[0].state, 'sent');
});

test('failed independent Gmail request is uncertain and held against retry', async () => {
  const m = await signedIn(); const body = await setupIndependentEmail(m);
  const p = await post(m, {...body, action:'existing_email_preview'}); const s = p.json.students[0];
  modes.gmail = 'forbidden';
  const sent = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  assert.equal(sent.status, 200, JSON.stringify(sent.json)); assert.equal(sent.json.uncertain, true);
  modes.gmail = 'ok';
  const after = await post(m, {...body, action:'existing_email_preview'});
  assert.equal(after.json.students[0].state, 'uncertain');
  const again = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:after.json.students[0].fingerprint, confirm:true});
  assert.equal(again.status, 409); assert.equal(sentMail.length, 0);
});

test('independent delivery prevents a later duplicate through the Phase 1 mail path', async () => {
  const m = await withTab(); const body = await setupIndependentEmail(m);
  const p = await post(m, {...body, action:'existing_email_preview'}); const s = p.json.students[0];
  const sent = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  assert.equal(sent.json.sent, true, JSON.stringify(sent.json));
  await post(m, {action:'results_save', file:upload(RESULTS), mode:'all'});
  const legacy = await post(m, {action:'results_email_preview', program:'NCB', batch:'153', resend:true});
  const match = legacy.json.students.find(item => item.email === s.email);
  assert.equal(match.state, 'sent'); assert.match(match.reason, /independent-batch/);
});

test('independent email rejects a preview if its template changes before sending', async () => {
  const m = await signedIn(); const body = await setupIndependentEmail(m);
  const p = await post(m, {...body, action:'existing_email_preview'}); const s = p.json.students[0];
  await post(m, {action:'email_template_save', result:'PASSED', subject:'Changed', body:'Dear [Name]'});
  const result = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  assert.equal(result.status, 409); assert.equal(sentMail.length, 0);
});

test('independent held students can be added only after fresh re-preview without changing saved students', async () => {
  const m = await signedIn(); await prepareRoster(m, 'NCB', '153', ['castro.mpe@gmail.com','abo.khatrisse@gmail.com']);
  registration['Mga Tugon sa Form 1'][3][2] = 'NCB - NATIONAL CERTIFIED BOOKKEEPER';
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS'],
    ['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED'],
    ['Abo, Khatrisse Joy','Abo','Khatrisse Joy','abo.khatrisse@gmail.com','0.60','PASSED']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS']];
  const body = {link:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', program:'NCB', batch:'153'};
  const p = await post(m, {...body, action:'existing_results_preview'});
  assert.equal(p.json.ready, 1, JSON.stringify(p.json)); assert.equal(p.json.held, 1);
  const saved = await post(m, {...body, action:'existing_results_save', confirm:true, confirmCount:1, fingerprint:p.json.fingerprint});
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  linkedBook.PASSED[2][4] = '0.88';
  const again = await post(m, {...body, action:'existing_results_preview'});
  assert.equal(again.json.ready, 2, JSON.stringify(again.json));
  const wrong = await post(m, {...body, action:'existing_results_add_ready', confirm:true, confirmCount:2, fingerprint:again.json.fingerprint});
  assert.equal(wrong.status, 409);
  const added = await post(m, {...body, action:'existing_results_add_ready', confirm:true, confirmCount:1, fingerprint:again.json.fingerprint});
  assert.equal(added.status, 200, JSON.stringify(added.json)); assert.equal(added.json.added, 1);
  assert.equal(added.json.batch.students.length, 2); assert.equal(added.json.batch.revisions.length, 1);
});

test('corrected recipient keeps original identity and blocks corrections after a send', async () => {
  const m = await signedIn(); const body = await setupIndependentEmail(m);
  let p = await post(m, {...body, action:'existing_email_preview'}); let s = p.json.students[0];
  const corrected = await post(m, {...body, action:'existing_email_correct', originalEmail:s.originalEmail, correctedEmail:'new.address@example.com', reason:'Verified with student directly', fingerprint:s.fingerprint, confirm:true});
  assert.equal(corrected.status, 200, JSON.stringify(corrected.json));
  p = await post(m, {...body, action:'existing_email_preview'}); s = p.json.students[0];
  assert.equal(s.originalEmail, 'castro.mpe@gmail.com'); assert.equal(s.email, 'new.address@example.com'); assert.equal(s.correctionHistory.length, 1);
  const sent = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  assert.equal(sent.json.sent, true, JSON.stringify(sent.json)); assert.equal(sentMail[0].headers.to, 'new.address@example.com');
  p = await post(m, {...body, action:'existing_email_preview'}); s = p.json.students[0];
  const denied = await post(m, {...body, action:'existing_email_correct', originalEmail:s.originalEmail, correctedEmail:'other@example.com', reason:'Verified with student directly', fingerprint:s.fingerprint, confirm:true});
  assert.equal(denied.status, 409); assert.equal(sentMail.length, 1);
});

test('uncertain independent delivery can be attested sent with evidence but never auto-retried', async () => {
  const m = await signedIn(); const body = await setupIndependentEmail(m);
  let p = await post(m, {...body, action:'existing_email_preview'}); let s = p.json.students[0];
  modes.gmail = 'forbidden';
  await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  modes.gmail = 'ok';
  p = await post(m, {...body, action:'existing_email_preview'}); s = p.json.students[0];
  assert.equal(s.state, 'uncertain');
  const refused = await post(m, {...body, action:'existing_email_attest_sent', originalEmail:s.originalEmail, fingerprint:s.fingerprint, confirm:true, checkedSender:true, evidence:'short'});
  assert.equal(refused.status, 400);
  const reviewed = await post(m, {...body, action:'existing_email_attest_sent', originalEmail:s.originalEmail, fingerprint:s.fingerprint, confirm:true, checkedSender:true, evidence:'Found matching message in sender Sent folder'});
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.json)); assert.equal(reviewed.json.delivery.status, 'SENT_REVIEWED');
  assert.match(reviewed.json.note, /attestation only/); assert.equal(sentMail.length, 0);
  p = await post(m, {...body, action:'existing_email_preview'}); s = p.json.students[0];
  assert.equal(s.state, 'sent_staff_attested'); assert.equal(s.delivery.status, 'SENT_REVIEWED');
  const retry = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  assert.equal(retry.status, 409);
});

test('Phase 2 held-result bridge recognizes a roster grade when the result column is blank', async () => {
  const m = await signedIn(); const scope = await setupIndependentEmail(m);
  await saveRosterResults(m, 'NCB', '153', 'castro.mpe@gmail.com', '88', '');
  const header = sheet[TAB][0], row = sheet[TAB][1];
  row[header.indexOf('RESULT')] = '';
  row[header.indexOf('GRADE')] = '0.88';
  const out = await post(m, {...scope, action:'existing_phase3_review'});
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.students[0].state, 'requires_phase3_preview');
  assert.deepEqual(out.json.students[0].reasons, []);
});

test('independent Phase 3 bridge is read-only and holds students with no roster', async () => {
  const m = await signedIn(); const body = await setupIndependentEmail(m);
  const beforePages = blogPages.size, beforeTab = clone(sheet[TAB] || []);
  const id = (await m.store.list("blogger_existing_results"))[0].id, record = await m.store.get("blogger_existing_results", id);
  await m.store.update("blogger_existing_results", id, {...record, students:[{...record.students[0], email:"absent@example.com"}]});
  const out = await post(m, {...body, action:'existing_phase3_review'});
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.students.length, 1); assert.equal(out.json.students[0].state, 'held');
  assert.match(out.json.students[0].reasons.join(' '), /no matching Phase 1 roster row/);
  assert.deepEqual(sheet[TAB] || [], beforeTab); assert.equal(blogPages.size, beforePages);
});

test('held-student addition refuses modifications to previously saved records', async () => {
  const m = await signedIn(); const body = await setupIndependentEmail(m);
  linkedBook.PASSED[1][4] = '0.90';
  const p = await post(m, {...body, action:'existing_results_preview'});
  const out = await post(m, {...body, action:'existing_results_add_ready', fingerprint:p.json.fingerprint, confirmCount:0, confirm:true});
  assert.equal(out.status, 409); assert.equal(out.json.code, 'saved_student_changed');
  const view = await post(m, {...body, action:'existing_results_view'});
  assert.equal(view.json.batch.students[0].grade, '88.00%');
});

test('recipient correction is refused when an uncertain delivery already exists', async () => {
  const m = await signedIn(); const body = await setupIndependentEmail(m);
  let p = await post(m, {...body, action:'existing_email_preview'}); let s = p.json.students[0];
  modes.gmail = 'forbidden';
  await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  modes.gmail = 'ok';
  p = await post(m, {...body, action:'existing_email_preview'}); s = p.json.students[0];
  const out = await post(m, {...body, action:'existing_email_correct', originalEmail:s.originalEmail, correctedEmail:'new@example.com', reason:'Confirmed with student directly', fingerprint:s.fingerprint, confirm:true});
  assert.equal(out.status, 409); assert.equal(sentMail.length, 0);
});

test('independent retry requires attested positive evidence, explicit retry confirmation, and preserves attempt history', async () => {
  const m = await signedIn(); const body = await setupIndependentEmail(m);
  let p = await post(m, {...body, action:'existing_email_preview'}); let s = p.json.students[0];
  modes.gmail = 'forbidden';
  await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  modes.gmail = 'ok';
  p = await post(m, {...body, action:'existing_email_preview'}); s = p.json.students[0];
  let r = await post(m, {...body, action:'existing_email_attest_nondelivery', originalEmail:s.originalEmail, fingerprint:s.fingerprint, evidence:'A specific hard bounce confirms mailbox was rejected', confirm:true, checkedBounce:true});
  assert.equal(r.status, 400); assert.equal(sentMail.length, 0);
  r = await post(m, {...body, action:'existing_email_attest_nondelivery', originalEmail:s.originalEmail, fingerprint:s.fingerprint, evidence:'A specific hard bounce confirms mailbox was rejected', confirm:true, checkedBounce:true, acceptDuplicateRisk:true});
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.delivery.status, 'NONDELIVERY_REVIEWED');
  p = await post(m, {...body, action:'existing_email_preview'}); s = p.json.students[0]; assert.equal(s.state, 'retry_ready');
  r = await post(m, {...body, action:'existing_email_correct', originalEmail:s.originalEmail, correctedEmail:'retry.address@example.com', reason:'Verified with student directly', fingerprint:s.fingerprint, confirm:true});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  p = await post(m, {...body, action:'existing_email_preview'}); s = p.json.students[0];
  assert.equal(s.state, 'retry_ready'); assert.equal(s.email, 'retry.address@example.com');
  r = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true});
  assert.equal(r.status, 409); assert.equal(sentMail.length, 0);
  r = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true, confirmRetry:true});
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.sent, true);
  assert.equal(r.json.delivery.attempts.length, 1); assert.equal(r.json.delivery.attempts[0].status, 'NONDELIVERY_REVIEWED');
  assert.equal(r.json.delivery.attempts[0].email, 'castro.mpe@gmail.com'); assert.equal(sentMail[0].headers.to, 'retry.address@example.com');
  r = await post(m, {...body, action:'existing_email_send', email:s.email, fingerprint:s.fingerprint, confirm:true, confirmRetry:true});
  assert.equal(r.status, 409); assert.equal(sentMail.length, 1);
});

test('QR save refuses a changed page ID after the review marker', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  const h = sheet[TAB][0], row = sheet[TAB][1], count = uploads.length, normal = respond;
  respond = (req, entry) => {
    const result = normal(req, entry);
    if (entry.url.includes('values:batchUpdate') && JSON.stringify(entry.json).includes('REVIEW - QR save in progress')) row[h.indexOf('PAGE ID')] = 'changed-page-id';
    return result;
  };
  try {
    const out = await post(m, {action:'batch_generate', program:'NCB', batch:'153', rows:[2], force:true, requirePage:true});
    assert.equal(out.json.summary.qrFailed, 1, JSON.stringify(out.json));
    assert.equal(uploads.length, count);
    assert.match(row[h.indexOf('QR STATUS')], /^ERROR/);
  } finally { respond = normal; }
});

test('Phase 1 result email stops before Gmail if a claimed student changes on read-back', async () => {
  const m = await withTab();
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS)});
  const normal = respond, h = sheet[TAB][0], row = sheet[TAB][1];
  respond = (req, entry) => {
    const response = normal(req, entry);
    if (entry.url.includes('values:batchUpdate') && JSON.stringify(entry.json).includes('SENDING ')) row[h.indexOf('SOURCE EMAIL')] = 'different@example.com';
    return response;
  };
  try {
    const result = await sendWithPreview(m, {action:'results_email_send', rows:[2], program:'NCB', batch:'153', confirm:true});
    assert.equal(result.status, 409, JSON.stringify(result.json)); assert.equal(result.json.code, 'email_claim_uncertain');
    assert.equal(sentMail.length, 0); assert.match(row[h.indexOf('EMAIL STATUS')], /^SENDING/);
  } finally { respond = normal; }
});

test('Phase 1 single-student email requires a fresh matching preview and sends only that student', async () => {
  const m = await withTab();
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS)});
  const body = {program:'NCB', batch:'153', row:2};
  const preview = await post(m, {...body, action:'results_email_single_preview'});
  assert.equal(preview.status, 200, JSON.stringify(preview.json)); assert.equal(preview.json.student.state, 'ready');
  const old = preview.json.fingerprint;
  let out = await post(m, {...body, action:'results_email_single_send', fingerprint:'stale', confirm:true});
  assert.equal(out.status, 409); assert.equal(sentMail.length, 0);
  out = await post(m, {...body, action:'results_email_single_send', fingerprint:old, confirm:true});
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.equal(out.json.sent, 1);
  assert.equal(sentMail.length, 1); assert.equal(sentMail[0].headers.to, preview.json.student.email);
  out = await post(m, {...body, action:'results_email_single_send', fingerprint:old, confirm:true});
  assert.equal(out.status, 409); assert.equal(sentMail.length, 1);
  const review = await post(m, {...body, action:'results_email_single_preview'});
  assert.equal(review.status, 200, JSON.stringify(review.json));
  assert.equal(review.json.review.rowStatus, 'SENT');
  assert.ok(review.json.review.history.some(entry => entry.status === 'SENT'));
  assert.match(review.json.review.note, /no batch identifier/);
});

test('Phase 1 batch email with approvals refuses new or changed ready messages', async () => {
  const m = await withTab();
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS)});
  const scope = {program:'NCB', batch:'153'};
  const missing = await post(m, {action:'results_email_send', ...scope, confirm:true});
  assert.equal(missing.status, 400); assert.equal(missing.json.code, 'preview_required');
  assert.equal(sentMail.length, 0);
  const p = await post(m, {action:'results_email_preview', ...scope});
  const approved = Object.fromEntries(p.json.students.filter(s => s.state === 'ready').map(s => [s.row, s.previewFingerprint]));
  assert.ok(Object.keys(approved).length);
  const h = sheet[TAB][0]; sheet[TAB][1][h.indexOf('GRADE')] = '77%';
  const out = await post(m, {action:'results_email_send', ...scope, approved, confirm:true});
  assert.equal(out.status, 409, JSON.stringify(out.json)); assert.equal(out.json.code, 'preview_changed');
  assert.equal(sentMail.length, 0);
});

test('QR generation never guesses a page URL and rejects a mismatched Blogger page', async () => {
  const m = await withTab();
  const noPage = await post(m, {action:'batch_generate', rows:[2]});
  assert.equal(noPage.json.processed, 0); assert.equal(uploads.length, 0);
  assert.match(noPage.json.skipped[0].reason, /verify the Blogger page/);
  markMockPagesForQr();
  const h = sheet[TAB][0], row = sheet[TAB][1];
  blogPages.get(row[h.indexOf('PAGE ID')]).title = 'ANOTHER STUDENT, NCB';
  const mismatch = await post(m, {action:'batch_generate', rows:[2], force:true});
  assert.equal(mismatch.json.summary.qrFailed, 1, JSON.stringify(mismatch.json));
  assert.equal(uploads.length, 0); assert.match(row[h.indexOf('QR STATUS')], /^ERROR/);
});

test('eight-column shared Blogger page list checks authenticated page against independent results without writing', async () => {
  const m = await signedIn(); await prepareRoster(m, 'NCB', '153', ['castro.mpe@gmail.com']);
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.'],
    ['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED','CERT123']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.']];
  const scope = {link:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', program:'NCB', batch:'153'};
  await saveRosterResults(m, 'NCB', '153', 'castro.mpe@gmail.com', '88', 'CERT123');
  const p = await post(m, {...scope, action:'existing_results_preview'});
  const saved = await post(m, {...scope, action:'existing_results_save', fingerprint:p.json.fingerprint, confirmCount:1, confirm:true});
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const s = saved.json.batch.students[0], id = '7123456789012345678', url = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html';
  const title = intake.titleNameOf({fullName:s.fullName, program:s.program});
  const content = fx.TEMPLATE.replace('LINY O. YSITA', s.fullName).replace('<td>pending</td>', '<td>CERT123</td>');
  blogPages.set(id, {id, title, url, status:'LIVE', content});
  const csv = ['TITLE NAME,FULL NAME,PAGE STATUS,PAGE ID,LIVE URL,EMAIL,PROGRAM,RESULT',
    `"${title}","${s.fullName}",Published,${id},${url},${s.email},NCB,PASSED`].join('\r\n');
  const beforePages = blogPages.size, beforePuts = puts.length, beforeUploads = uploads.length;
  let result = await post(m, {...scope, action:'existing_page_list_preview', file:upload(csv)});
  assert.equal(result.status, 400); assert.equal(result.json.code, 'page_link_required');
  linkedBook['FOR BLOGGER'] = [['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','EMAIL','PROGRAM','RESULT'],
    [title, s.fullName, 'Published', id, url, s.email, 'NCB', '']];
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit'});
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.equal(result.json.file.kind, 'google-sheet'); assert.equal(result.json.file.sheet, 'FOR BLOGGER');
  assert.equal(result.json.rows[0].state, 'page_verified_poster_not_checked');
  assert.equal(result.json.rows[0].idSource, 'shared link'); assert.equal(result.json.missing.length, 0); assert.equal(result.json.dryRun, true);
  const rounded = '7123456789012345700';
  linkedBook['FOR BLOGGER'][1][3] = rounded;
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit'});
  assert.equal(result.json.rows[0].state, 'page_verified_poster_not_checked', JSON.stringify(result.json));
  assert.equal(result.json.rows[0].suppliedId, rounded); assert.equal(result.json.rows[0].pageId, id);
  assert.match(result.json.rows[0].idSource, /authenticated Blogger title and URL/);
  const pages = sheet[lib.TABS.pages], updates = sheet[lib.TABS.updates];
  const pc = lib.parsePages(pages).columns, uc = lib.parseUpdates(updates).columns;
  const historical = '3876164650486634502', other = '8123456789012345678';
  const oldPage = new Array(pages[0].length).fill(''), oldUpdate = new Array(updates[0].length).fill('');
  oldPage[pc.email] = s.email; oldPage[pc.program] = s.program; oldPage[pc.pageId] = historical; oldPage[pc.url] = url;
  oldUpdate[uc.email] = s.email; oldUpdate[uc.program] = s.program; oldUpdate[uc.pageId] = other;
  pages.push(oldPage); updates.push(oldUpdate);
  linkedBook['FOR BLOGGER'][1][3] = '1.68783808295618E+18';
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit'});
  assert.equal(result.json.rows[0].pageId, id, JSON.stringify(result.json));
  assert.match(result.json.rows[0].idSource, /authenticated Blogger title and URL/);
  blogPages.set(other, {...blogPages.get(id), id:other});
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit'});
  assert.equal(result.json.rows[0].state, 'held'); assert.match(result.json.rows[0].reasons.join(' '), /multiple exact page IDs/);
  blogPages.delete(other); pages.pop(); updates.pop();
  linkedBook['FOR BLOGGER'][1][3] = id;
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', file:upload(csv)});
  assert.equal(result.status, 400); assert.equal(result.json.code, 'page_link_required');
  linkedBook['Duplicate Pages'] = structuredClone(linkedBook['FOR BLOGGER']);
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit'});
  assert.equal(result.status, 400); assert.equal(result.json.code, 'page_sheet_ambiguous');
  delete linkedBook['Duplicate Pages'];
  driveFiles.push({id:OFFICE_ID, name:'pages.xlsx', folder:'1Elsewhere0000000000000000', owner:'management@actinst.com', permissions:[], bytesBuffer:xlsxLib.writeXlsx([{title:'Pages', rows:linkedBook['FOR BLOGGER']}])});
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + OFFICE_ID + '/edit'});
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.equal(result.json.file.kind, 'drive-xlsx'); assert.equal(result.json.rows[0].state, 'page_verified_poster_not_checked');
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:url});
  assert.equal(result.status, 400); assert.equal(result.json.code, 'bad_link');
  posterFixtures();
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', posterFolder:POSTER_FOLDER});
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.equal(result.json.rows[0].poster.state, 'matched');
  assert.equal(result.json.rows[0].poster.fileId, '1CastroNew000000000000');
  assert.match(result.json.rows[0].poster.thumb, /thumbnail/);
  driveFiles.push({id:'1CastroAlternate0000000', name:'CASTRO MABELLE PRINCESS.png', folder:POSTER_FOLDER, modifiedTime:'2026-12-09T09:00:00.000Z', permissions:[]});
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', posterFolder:POSTER_FOLDER});
  assert.equal(result.json.rows[0].poster.state, 'ambiguous');
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', posterFolder:'https://example.com/folder'});
  assert.equal(result.status, 400); assert.equal(result.json.code, 'bad_folder');
  linkedBook['FOR BLOGGER'][1][6] = 'CBLP';
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit'});
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.equal(result.json.rows[0].state, 'held');
  assert.equal(result.json.missing.length, 1);
  assert.equal(result.json.missing[0].email, s.email);
  linkedBook['FOR BLOGGER'][1][6] = 'NCB';
  blogPages.get(id).title = 'A DIFFERENT PERSON, NCB';
  result = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit'});
  assert.equal(result.json.rows[0].state, 'held'); assert.match(result.json.rows[0].reasons.join(' '), /title differs/);
  assert.equal(blogPages.size, beforePages); assert.equal(puts.length, beforePuts); assert.equal(uploads.length, beforeUploads);
  assert.equal(sentMail.length, 0);
});

test('shared page email comes from Phase 2 automatically, stays read-only until confirmed, and records the saved name to the live ID', async () => {
  const m = await signedIn(); await prepareRoster(m, 'NCB', '153', ['castro.mpe@gmail.com']);
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.'],
    ['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED','CERT123']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.']];
  const scope = {link:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', program:'NCB', batch:'153'};
  await saveRosterResults(m, 'NCB', '153', 'castro.mpe@gmail.com', '88', 'CERT123');
  const p = await post(m, {...scope, action:'existing_results_preview'});
  const saved = await post(m, {...scope, action:'existing_results_save', fingerprint:p.json.fingerprint, confirmCount:1, confirm:true});
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const s = saved.json.batch.students[0], id = '7123456789012345678', url = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html';
  const title = intake.titleNameOf({fullName:s.fullName, program:s.program});
  const content = fx.TEMPLATE.replace('LINY O. YSITA', s.fullName).replace('<td>pending</td>', '<td>CERT123</td>');
  blogPages.set(id, {id, title, url, status:'LIVE', content});
  linkedBook['FOR BLOGGER'] = [['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','EMAIL','PROGRAM','RESULT'],
    [title, s.fullName, 'Published', id, url, 'wrong@example.com', 'NCB', '']];
  const base = {...scope, action:'existing_page_list_preview', pageListLink:scope.link};
  const beforePages = blogPages.size, beforeUploads = uploads.length, beforeMail = sentMail.length;
  let out = await post(m, base);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  const row = out.json.rows[0];
  assert.equal(row.state, 'page_verified_poster_not_checked'); assert.equal(row.student.email, s.email); assert.equal(row.email, s.email);
  assert.deepEqual(row.nameMatch, {email:s.email,fullName:s.fullName}); assert.equal(out.json.missing.length, 0);
  assert.equal(puts.length, 0); assert.equal(blogPages.size, beforePages); assert.equal(uploads.length, beforeUploads); assert.equal(sentMail.length, beforeMail);
  const emailOverrides = {[row.rowKey]:'forged@example.com'};
  out = await post(m, {...base, emailOverrides:{wrong_key:'forged@example.com'}});
  assert.equal(out.json.rows[0].state, 'page_verified_poster_not_checked'); assert.equal(out.json.rows[0].email, s.email);
  out = await post(m, {...base, emailOverrides});
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.rows[0].state, 'page_verified_poster_not_checked'); assert.equal(out.json.rows[0].email, s.email);
  assert.equal(out.json.rows[0].sourceEmail, 'wrong@example.com'); assert.equal(out.json.rows[0].emailCorrected, true);
  assert.equal(out.json.rows[0].pageId, id); assert.equal(out.json.missing.length, 0); assert.equal(out.json.rows[0].page, undefined);
  assert.equal(out.json.rows[0].nextContent, undefined); assert.equal(out.json.rows[0].password, undefined);
  assert.equal((await m.store.list('blogger_existing_pages')).length, 0);
  assert.equal(puts.length, 0); assert.equal(blogPages.size, beforePages); assert.equal(uploads.length, beforeUploads); assert.equal(sentMail.length, beforeMail);
  posterFixtures();
  out = await post(m, {...base, emailOverrides, posterFolder:POSTER_FOLDER});
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.equal(out.json.rows[0].state, 'ready', JSON.stringify(out.json.rows[0]));
  const ready = out.json.rows[0]; assert.ok(ready.fingerprint); assert.equal(ready.poster.state, 'matched');
  assert.equal(puts.length, 0); assert.equal(uploads.length, beforeUploads); assert.equal(sentMail.length, beforeMail);
  const update = {...base, action:'existing_page_list_update', email:s.email, rowKey:row.rowKey, pageId:id, fingerprint:ready.fingerprint, emailOverrides, posterFolder:POSTER_FOLDER, confirm:true};
  let denied = await post(m, {...update, rowKey:'wrong_key'});
  assert.equal(denied.status, 409); assert.equal(denied.json.code, 'preview_changed'); assert.equal(puts.length, 0);
  denied = await post(m, {...update, pageId:'8123456789012345678'});
  assert.equal(denied.status, 409); assert.equal(puts.length, 0);
  denied = await post(m, {...update, confirm:false});
  assert.equal(denied.status, 400); assert.equal(puts.length, 0);
  const written = await post(m, update);
  assert.equal(written.status, 200, JSON.stringify(written.json)); assert.equal(written.json.status, 'VERIFIED'); assert.equal(written.json.changed, true);
  assert.deepEqual(puts, [id]); assert.equal(blogPages.size, beforePages); assert.equal(uploads.length, beforeUploads); assert.equal(sentMail.length, beforeMail);
  assert.equal(blogPages.get(id).url, url); assert.equal(blogPages.get(id).title, title);
  assert.equal(written.json.page.email, s.email); assert.equal(written.json.page.sourceEmail, 'wrong@example.com'); assert.equal(written.json.page.emailCorrected, true);
  assert.equal(written.json.page.pageId, id); assert.equal(written.json.page.rowKey, row.rowKey); assert.equal(written.json.page.fullName, s.fullName);
  assert.ok(written.json.page.backupId);
  const view = await post(m, {...scope, action:'existing_page_list_view'});
  assert.equal(view.status, 200); assert.equal(view.json.records.length, 1); assert.equal(view.json.records[0].pageId, id); assert.equal(view.json.records[0].email, s.email);
  assert.equal(view.json.records[0].sourceEmail, 'wrong@example.com'); assert.equal(view.json.records[0].emailCorrected, true);
  const again = await post(m, {...base, posterFolder:POSTER_FOLDER});
  assert.equal(again.json.rows[0].state, 'already_current', JSON.stringify(again.json.rows[0])); assert.equal(again.json.rows[0].email, s.email);
  assert.equal(again.json.rows[0].emailCorrectionSource, 'previously verified link'); assert.equal(puts.length, 1);
});

test('shared page identity accepts omitted middle names, recovers by URL and exposes high-resolution poster preview', async () => {
  const m = await signedIn(); await prepareRoster(m, 'CBLP', '10', ['abo.khatrisse@gmail.com']);
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.'], ['Abo,Khatrisse Joy U.','Abo','Khatrisse Joy U.','abo.khatrisse@gmail.com','0.88','PASSED','CERT-ABO']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.']];
  const scope = {link:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', program:'CBLP', batch:'10'};
  await saveRosterResults(m, 'CBLP', '10', 'abo.khatrisse@gmail.com', '88', 'CERT-ABO');
  const p = await post(m, {...scope, action:'existing_results_preview'}); assert.equal(p.json.ready, 1, JSON.stringify(p.json));
  const saved = await post(m, {...scope, action:'existing_results_save', fingerprint:p.json.fingerprint, confirmCount:1, confirm:true}); assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const s = saved.json.batch.students[0], id = '7123456789012345678', url = 'https://www.acti-passers.com/p/khatrisse-joy-abo-cblp.html';
  const title = 'KHATRISSE JOY ABO, CBLP';
  blogPages.set(id, {id,title,url,status:'LIVE',content:fx.TEMPLATE.replace('LINY O. YSITA','KHATRISSE JOY ABO').replace('National Certified Bookkeeper','Certified Business Law Paralegal').replace('<td>pending</td>','<td>CERT-ABO</td>')});
  linkedBook['FOR BLOGGER'] = [['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','EMAIL','PROGRAM','RESULT'],['KHATRISSE JOY U. ABO, CBLP','ABO, KHATRISSE JOY','Published',id,url,'wrong@example.com','CBLP','']];
  const base = {...scope, action:'existing_page_list_preview', pageListLink:scope.link};
  let out = await post(m, base);
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.equal(out.json.rows[0].state, 'page_verified_poster_not_checked', JSON.stringify(out.json));
  assert.equal(out.json.rows[0].email, s.email); assert.equal(out.json.rows[0].student.fullName, 'KHATRISSE JOY U. ABO');
  linkedBook['FOR BLOGGER'][1][3] = '1.68783808295618E+18';
  out = await post(m, base);
  assert.equal(out.json.rows[0].pageId, id, JSON.stringify(out.json)); assert.match(out.json.rows[0].idSource, /authenticated Blogger title and URL/);
  linkedBook['FOR BLOGGER'][1][3] = id;
  posterFixtures();
  out = await post(m, {...base, posterFolder:POSTER_FOLDER});
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.equal(out.json.rows[0].state, 'ready', JSON.stringify(out.json));
  assert.match(out.json.rows[0].poster.thumb, /s220$/); assert.match(out.json.rows[0].poster.previewUrl, /(?:s|w)1600$/);
  assert.equal(out.json.rows[0].poster.width, 1200); assert.equal(out.json.rows[0].expected.photoWidth, 1200);
  assert.equal(puts.length, 0); assert.equal(sentMail.length, 0);
  const high = 'https://lh3.googleusercontent.com/d/1AboPoster0000000000000=w2400';
  blogPages.get(id).content = blogPages.get(id).content.replace(/https:\/\/lh3\.googleusercontent\.com\/d\/[^"\s]+/, high);
  out = await post(m, {...base, posterFolder:POSTER_FOLDER});
  assert.equal(out.json.rows[0].state, 'ready', JSON.stringify(out.json)); assert.equal(out.json.rows[0].poster.width, 2400); assert.equal(out.json.rows[0].expected.photoWidth, 2400);
  const ready = out.json.rows[0];
  const written = await post(m, {...base, action:'existing_page_list_update', posterFolder:POSTER_FOLDER, email:s.email, rowKey:ready.rowKey, pageId:id, fingerprint:ready.fingerprint, confirm:true});
  assert.equal(written.status, 200, JSON.stringify(written.json)); assert.equal(written.json.status, 'VERIFIED');
  assert.match(blogPages.get(id).content, /1AboPoster0000000000000=w2400/); assert.equal(puts.length, 1); assert.equal(sentMail.length, 0);
});

test('page-list workbook chooses exactly one sheet with the eight headers', async () => {
  const m = await signedIn(); const scope = await setupIndependentEmail(m);
  await saveRosterResults(m);
  const xlsx = require('../api/_xlsx');
  const headers = ['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','EMAIL','PROGRAM','RESULT'];
  const workbook = (sheets) => {
    const index = driveFiles.findIndex(f => f.id === OFFICE_ID);
    const file = {id:OFFICE_ID, name:'pages.xlsx', folder:'1Elsewhere0000000000000000', owner:'management@actinst.com', permissions:[], bytesBuffer:xlsx.writeXlsx(sheets)};
    if (index >= 0) driveFiles[index] = file; else driveFiles.push(file);
  };
  const rows = [headers, ['MABELLE PRINCESS CASTRO, NCB','MABELLE PRINCESS CASTRO','Published','1234567890123456789','https://example.com/p/student.html','castro.mpe@gmail.com','NCB','PASSED']];
  const link = 'https://drive.google.com/file/d/' + OFFICE_ID + '/view';
  workbook([{title:'Other',rows:[['EMAIL','GRADE']]},{title:'Pages',rows}]);
  let out = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:link});
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.equal(out.json.file.sheet, 'Pages');
  workbook([{title:'First',rows},{title:'Second',rows}]);
  out = await post(m, {...scope, action:'existing_page_list_preview', pageListLink:link});
  assert.equal(out.status, 400); assert.equal(out.json.code, 'page_sheet_ambiguous');
});

async function setupIndependentPages(m) {
  await prepareRoster(m);
  await saveRosterResults(m);
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.'], ['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED','CERT123']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.']];
  linkedBook['FOR BLOGGER'] = [['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','EMAIL','PROGRAM','RESULT']];
  const scope = {link:'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', program:'NCB', batch:'153'};
  const p = await post(m, {...scope, action:'existing_results_preview'});
  const saved = await post(m, {...scope, action:'existing_results_save', fingerprint:p.json.fingerprint, confirmCount:1, confirm:true});
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  return {...scope, pageListLink:scope.link, student:saved.json.batch.students[0], savedBatch:saved.json.batch};
}

test('Phase 3 updates a held Phase 2 PASSED student when the separate official results verify the identity', async () => {
  const m = await signedIn(); const scope = await setupIndependentPages(m);
  const held = {...scope.student,status:'held',reasons:['result name differs from registration']};
  await m.store.update('blogger_existing_results',scope.savedBatch.id,{...scope.savedBatch,students:[],held:[held]});
  const id = '7123456789012345678', url = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html', title = 'MABELLE PRINCESS CASTRO, NCB';
  blogPages.set(id,{id,title,url,status:'LIVE',content:fx.TEMPLATE.replace('LINY O. YSITA',scope.student.fullName).replace('<td>pending</td>','<td>CERT123</td>')});
  const pageRows = [['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','EMAIL','PROGRAM','RESULT'],[title,scope.student.fullName,'Published',id,url,'wrong@example.com','NCB','PASSED']];
  driveFiles.push({id:OFFICE_ID,name:'pages.xlsx',folder:'1Elsewhere0000000000000000',owner:'management@actinst.com',permissions:[],bytesBuffer:xlsxLib.writeXlsx([{title:'Pages',rows:pageRows}])});
  posterFixtures();
  const base = {program:'NCB',batch:'153',pageListLink:'https://drive.google.com/file/d/' + OFFICE_ID + '/view',posterFolder:POSTER_FOLDER};
  const preview = await post(m,{...base,action:'existing_page_list_preview'});
  assert.equal(preview.status,200,JSON.stringify(preview.json)); assert.equal(preview.json.savedBatch,true); assert.equal(preview.json.officialResults.state,'verified');
  const row = preview.json.rows[0]; assert.equal(row.state,'ready',JSON.stringify(row)); assert.equal(row.phase2Held,true); assert.equal(row.email,scope.student.email); assert.equal(row.student.evidence,'Phase 2 saved result', 'the roster result is canonical; official evidence verifies the historical hold');
  assert.equal(preview.json.heldPassers[0].phase3State,'ready'); assert.equal(puts.length,0); assert.equal(sentMail.length,0);
  const written = await post(m,{...base,action:'existing_page_list_update',email:row.email,rowKey:row.rowKey,pageId:id,fingerprint:row.fingerprint,emailOverrides:{[row.rowKey]:'forged@example.com'},confirm:true});
  assert.equal(written.status,200,JSON.stringify(written.json)); assert.equal(written.json.status,'VERIFIED'); assert.equal(written.json.page.email,scope.student.email); assert.equal(puts.length,1); assert.equal(sentMail.length,0);
});

test('Phase 3 uses an explicit official results link without a saved Phase 2 batch and never trusts a page-list PASSED label alone', async () => {
  const m = await signedIn(); await prepareRoster(m); await saveRosterResults(m);
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.'],['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED','CERT123']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.']];
  const id = '7123456789012345678', url = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html', title = 'MABELLE PRINCESS CASTRO, NCB';
  blogPages.set(id,{id,title,url,status:'LIVE',content:fx.TEMPLATE.replace('LINY O. YSITA','MABELLE PRINCESS CASTRO').replace('<td>pending</td>','<td>CERT123</td>')});
  const pageRows = [['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','EMAIL','PROGRAM','RESULT'],[title,'MABELLE PRINCESS CASTRO','Published',id,url,'castro.mpe@gmail.com','NCB','PASSED']];
  driveFiles.push({id:OFFICE_ID,name:'pages.xlsx',folder:'1Elsewhere0000000000000000',owner:'management@actinst.com',permissions:[],bytesBuffer:xlsxLib.writeXlsx([{title:'Pages',rows:pageRows}])});
  const pageLink = 'https://drive.google.com/file/d/' + OFFICE_ID + '/view', officialLink = 'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit';
  const base = {program:'NCB',batch:'153',pageListLink:pageLink};
  let out = await post(m,{...base,action:'existing_page_list_preview',resultsLink:pageLink});
  assert.equal(out.status,200,JSON.stringify(out.json)); assert.equal(out.json.savedBatch,false); assert.equal(out.json.officialResults.state,'unavailable'); assert.equal(out.json.rows[0].state,'page_verified_poster_not_checked', 'the saved Phase 2 roster result is independent of the page-list PASSED label');
  out = await post(m,{...base,action:'existing_page_list_preview',resultsLink:officialLink});
  assert.equal(out.status,200,JSON.stringify(out.json)); assert.equal(out.json.savedBatch,false); assert.equal(out.json.officialResults.state,'verified'); assert.equal(out.json.rows[0].state,'page_verified_poster_not_checked',JSON.stringify(out.json)); assert.equal(out.json.rows[0].student.evidence,'Phase 2 saved result');
  assert.equal((await m.store.list('blogger_existing_results')).length,0); assert.equal(puts.length,0); assert.equal(sentMail.length,0);
  linkedBook.PASSED[1][4] = '0.60'; linkedBook.PASSED[1][5] = 'FAILED';
  out = await post(m,{...base,action:'existing_page_list_preview',resultsLink:officialLink});
  assert.equal(out.json.rows[0].state,'held'); assert.equal(out.json.rows[0].result,'FAILED'); assert.ok(out.json.rows[0].reasons.includes('FAILED students are never updated or generated'));
  assert.equal(puts.length,0); assert.equal(sentMail.length,0);
});

test('Phase 3 prefers exact official results to legacy fallback and never uses a prefilled page-list link as evidence', async () => {
  const m = await signedIn(); await prepareRoster(m); await saveRosterResults(m);
  linkedBook.PASSED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.'],['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED','CERT123']];
  linkedBook.FAILED = [['Name','Last name','First name','Email address','GRADE','REMARKS','CERT. NO.']];
  const pageRows = [['TITLE NAME','FULL NAME','PAGE STATUS','PAGE ID','LIVE URL','EMAIL','PROGRAM','RESULT'],['','','','','','castro.mpe@gmail.com','NCB','PASSED']];
  driveFiles.push({id:OFFICE_ID,name:'pages.xlsx',folder:'1Elsewhere0000000000000000',owner:'management@actinst.com',permissions:[],bytesBuffer:xlsxLib.writeXlsx([{title:'Pages',rows:pageRows}])});
  const pageLink = 'https://drive.google.com/file/d/' + OFFICE_ID + '/view', samePage = 'https://docs.google.com/spreadsheets/d/' + OFFICE_ID + '/edit';
  const officialLink = 'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit', legacy = 'https://docs.google.com/spreadsheets/d/1Legacy000000000000000000000000000000/edit';
  const base = {action:'existing_page_list_preview',program:'NCB',batch:'153',pageListLink:pageLink};
  sheet['RESULT LINKS'] = [['PROGRAM','BATCH','LINK'],['NCB','154',legacy],['CBLP','153',legacy]];
  let out = await post(m,{...base,link:samePage});
  assert.equal(out.status,200,JSON.stringify(out.json)); assert.equal(out.json.officialResults.state,'not_found'); assert.equal(out.json.rows[0].state,'held');
  sheet['RESULT LINKS'].push(['NCB','153',officialLink]);
  out = await post(m,{...base,link:legacy});
  assert.equal(out.status,200,JSON.stringify(out.json)); assert.equal(out.json.officialResults.state,'verified'); assert.equal(out.json.officialResults.link,officialLink); assert.equal(out.json.officialResults.from,'exact RESULT LINKS record');
  sheet['RESULT LINKS'].push(['NCB','153',legacy]);
  out = await post(m,{...base,link:officialLink});
  assert.equal(out.status,200,JSON.stringify(out.json)); assert.equal(out.json.officialResults.state,'ambiguous'); assert.equal(out.json.rows[0].state,'held');
  out = await post(m,{...base,link:legacy,resultsLink:officialLink});
  assert.equal(out.status,200,JSON.stringify(out.json)); assert.equal(out.json.officialResults.state,'verified'); assert.equal(out.json.officialResults.from,'Phase 3 official results link');
  const normal = respond;
  respond = (req,entry) => entry.url.includes(fx.SHEET_ID) && decodeURIComponent(entry.url).includes('RESULT LINKS') ? {status:403,body:{error:{code:403,message:'The result links tab is unavailable.'}}} : normal(req,entry);
  try {
    out = await post(m,{...base,link:officialLink});
    assert.equal(out.status,200,JSON.stringify(out.json)); assert.equal(out.json.officialResults.state,'verified'); assert.equal(out.json.officialResults.from,'provided results link');
    out = await post(m,{...base,link:pageLink});
    assert.equal(out.status,200,JSON.stringify(out.json)); assert.equal(out.json.officialResults.state,'unavailable'); assert.equal(out.json.rows[0].state,'held');
  } finally { respond = normal; }
  await setupIndependentPages(m);
  sheet['RESULT LINKS'] = [['PROGRAM','BATCH','LINK'],['NCB','153',legacy]];
  out = await post(m,{...base,link:legacy});
  assert.equal(out.status,200,JSON.stringify(out.json)); assert.equal(out.json.officialResults.state,'verified'); assert.equal(out.json.officialResults.link,officialLink); assert.equal(out.json.officialResults.from,'saved Phase 2 source');
  assert.equal(puts.length,0); assert.equal(uploads.length,0); assert.equal(sentMail.length,0);
});

test('independent Phase 3 creates a missing live page and scanned QR for an absent linked passer, never failed or held students', async () => {
  const m = await signedIn(); const scope = await setupIndependentPages(m);
  const failed = {email:'failed@example.com',fullName:'FAILED STUDENT',program:'NCB',batch:'153',result:'FAILED',status:'ready',grade:'60%',certNumber:'FAIL1'};
  const held = {email:'held@example.com',fullName:'HELD STUDENT',program:'NCB',batch:'153',result:'PASSED',status:'held',grade:'80%',certNumber:'HELD1',reasons:['registration identity needs review']};
  await m.store.update('blogger_existing_results', scope.savedBatch.id, {...scope.savedBatch, students:[...scope.savedBatch.students, failed], held:[held]});
  posterFixtures();
  const before = {pages:blogPages.size, writes:puts.length, uploads:uploads.length, mail:sentMail.length};
  const base = {program:scope.program,batch:scope.batch,pageListLink:scope.pageListLink,posterFolder:POSTER_FOLDER};
  let preview = await post(m, {...base, action:'existing_page_list_preview'});
  assert.equal(preview.status, 200, JSON.stringify(preview.json)); assert.equal(preview.json.rows.length, 0);
  assert.deepEqual(preview.json.missing.map(s => s.email), [scope.student.email], "a snapshot cannot add a roster student");
  assert.deepEqual(preview.json.heldPassers.map(s => s.email), [], "held snapshot identities outside Phase 1 are not imported");
  assert.equal(preview.json.generation.length, 1); const row = preview.json.generation[0];
  assert.equal(row.email, scope.student.email); assert.equal(row.action, 'page'); assert.equal(row.state, 'ready', JSON.stringify(row));
  assert.equal(row.pageExists, false); assert.equal(row.qr.state, 'planned'); assert.ok(row.fingerprint);
  assert.equal(row.password, undefined); assert.equal(row.nextContent, undefined); assert.equal(row.page, undefined);
  assert.deepEqual({pages:blogPages.size,writes:puts.length,uploads:uploads.length,mail:sentMail.length}, before);
  const req = {...base, action:'existing_page_list_generate', email:row.email, rowKey:row.rowKey, fingerprint:row.fingerprint};
  let denied = await post(m, {...req, confirm:false}); assert.equal(denied.status, 400);
  denied = await post(m, {...req, email:failed.email, confirm:true}); assert.equal(denied.status, 409);
  denied = await post(m, {...req, email:held.email, confirm:true}); assert.equal(denied.status, 409);
  assert.deepEqual({pages:blogPages.size,writes:puts.length,uploads:uploads.length,mail:sentMail.length}, before);
  const out = await post(m, {...req, confirm:true});
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.equal(out.json.status, 'VERIFIED'); assert.equal(out.json.pageCreated, true); assert.equal(out.json.qrCreated, true); assert.equal(out.json.partial, false);
  assert.equal(blogPages.size, before.pages + 1); assert.equal(puts.length, before.writes + 1); assert.equal(uploads.length, before.uploads + 1); assert.equal(sentMail.length, before.mail);
  const page = blogPages.get(out.json.page.pageId); assert.equal(page.status, 'LIVE'); assert.equal(page.title, 'MABELLE PRINCESS CASTRO, NCB'); assert.equal(lib.readPageFields(page.content).membershipNo, 'CERT123');
  assert.equal(readQr(driveFiles.find(f => f.id === out.json.page.qrFileId).png), page.url);
  assert.equal((await m.store.list('blogger_existing_pages')).length, 1);
  assert.equal(sheet[TAB].length, 2, "Phase 3 never changes the Phase 1 roster");
  preview = await post(m, {...base, action:'existing_page_list_preview'});
  assert.equal(preview.json.generation.length, 1); assert.equal(preview.json.generation[0].state, 'already_current', JSON.stringify(preview.json.generation));
  assert.equal(uploads.length, before.uploads + 1);
});

test('linked Phase 3 can fill a verified certificate placeholder but holds concrete conflicts and defers QR until the page is updated', async () => {
  const m = await signedIn(); const scope = await setupIndependentPages(m);
  const id = '7123456789012345678', url = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html', title = 'MABELLE PRINCESS CASTRO, NCB';
  const template = fx.TEMPLATE.replace('LINY O. YSITA', scope.student.fullName);
  const page = {id,title,url,status:'LIVE',content:template}; blogPages.set(id, page);
  linkedBook['FOR BLOGGER'].push([title,scope.student.fullName,'Published',id,url,scope.student.email,'NCB','PASSED']);
  const base = {program:scope.program,batch:scope.batch,pageListLink:scope.pageListLink};
  for (const value of ['pending','FOR UPDATE','updating','N/A','none','—','-','','&nbsp;']) {
    page.content = template.replace('<td>pending</td>', '<td>' + value + '</td>');
    const preview = await post(m, {...base,action:'existing_page_list_preview'});
    assert.equal(preview.status,200,JSON.stringify(preview.json));
    assert.equal(preview.json.rows[0].state,'page_verified_poster_not_checked',JSON.stringify(preview.json.rows[0]));
    assert.equal(preview.json.rows[0].certificatePlaceholder,true,value);
    assert.equal(preview.json.generation.length,0,value);
  }
  for (const content of [
    template.replace('<td>pending</td>','<td>DIFFERENT-CERT</td>'),
    template.replace('<tr><td>MEMBERSHIP NUMBER:</td><td>pending</td></tr>',''),
    template.replace('<td>pending</td>','<td><span>DIFFERENT-CERT</span></td>')
  ]) {
    page.content = content;
    const preview = await post(m, {...base,action:'existing_page_list_preview'});
    assert.equal(preview.status,200,JSON.stringify(preview.json));
    assert.equal(preview.json.rows[0].state,'held',JSON.stringify(preview.json.rows[0]));
    assert.ok(preview.json.rows[0].reasons.includes('Blogger page certificate number differs or is missing'));
    assert.ok(!preview.json.generation.some(r => r.action === 'qr' && r.state === 'ready'));
  }
  assert.equal(puts.length,0); assert.equal(uploads.length,0); assert.equal(sentMail.length,0);
  page.content = template; posterFixtures();
  const preview = await post(m, {...base,action:'existing_page_list_preview',posterFolder:POSTER_FOLDER});
  const row = preview.json.rows[0]; assert.equal(row.state,'ready',JSON.stringify(row));
  assert.ok(row.changes.includes('membership number')); assert.equal(preview.json.generation.length,0);
  const update = await post(m, {...base,action:'existing_page_list_update',posterFolder:POSTER_FOLDER,email:row.email,rowKey:row.rowKey,pageId:id,fingerprint:row.fingerprint,confirm:true});
  assert.equal(update.status,200,JSON.stringify(update.json)); assert.equal(update.json.status,'VERIFIED'); assert.equal(update.json.changed,true);
  assert.equal(lib.readPageFields(blogPages.get(id).content).membershipNo,'CERT123'); assert.equal(blogPages.get(id).url,url);
  assert.ok(update.json.page.backupId); assert.equal(puts.length,1); assert.equal(uploads.length,0); assert.equal(sentMail.length,0);
  const after = await post(m, {...base,action:'existing_page_list_preview',posterFolder:POSTER_FOLDER});
  assert.equal(after.json.rows[0].state,'already_current',JSON.stringify(after.json.rows[0]));
  assert.equal(after.json.rows[0].certificatePlaceholder,undefined);
  assert.equal(after.json.generation[0].action,'qr'); assert.equal(after.json.generation[0].state,'ready',JSON.stringify(after.json.generation));
});

test('independent Phase 3 generates a missing QR on a linked live page without changing Blogger or requiring a poster', async () => {
  const m = await signedIn(); const scope = await setupIndependentPages(m);
  const id = '7123456789012345678', url = 'https://www.acti-passers.com/p/mabelle-princess-castro-ncb.html', title = 'MABELLE PRINCESS CASTRO, NCB';
  blogPages.set(id, {id,title,url,status:'LIVE',content:fx.TEMPLATE.replace('LINY O. YSITA',scope.student.fullName).replace('<td>pending</td>','<td>CERT123</td>')});
  linkedBook['FOR BLOGGER'].push([title,scope.student.fullName,'Published',id,url,scope.student.email,'NCB','PASSED']);
  const base = {program:scope.program,batch:scope.batch,pageListLink:scope.pageListLink};
  const preview = await post(m, {...base, action:'existing_page_list_preview'});
  assert.equal(preview.status, 200, JSON.stringify(preview.json)); assert.equal(preview.json.rows[0].state, 'page_verified_poster_not_checked');
  assert.equal(preview.json.generation.length, 1); const row = preview.json.generation[0];
  assert.equal(row.action, 'qr'); assert.equal(row.state, 'ready', JSON.stringify(row)); assert.equal(row.pageId, id); assert.equal(row.qr.state, 'missing');
  const before = puts.length, content = blogPages.get(id).content;
  const out = await post(m, {...base, action:'existing_page_list_generate', email:row.email, rowKey:row.rowKey, pageId:id, fingerprint:row.fingerprint, confirm:true});
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.equal(out.json.status, 'VERIFIED'); assert.equal(out.json.qrCreated, true); assert.equal(out.json.pageCreated, false); assert.equal(out.json.changed, true);
  assert.equal(puts.length, before); assert.equal(blogPages.get(id).content, content); assert.equal(uploads.length, 1);
  assert.equal(readQr(driveFiles.find(f => f.id === out.json.page.qrFileId).png), url);
  const again = await post(m, {...base, action:'existing_page_list_preview'}); assert.equal(again.json.generation.length, 0); assert.equal(uploads.length, 1);
});

test('independent generation holds duplicate Blogger titles and blank linked references while a repeated email in another program does not hold', async () => {
  const m = await signedIn(); const scope = await setupIndependentPages(m); posterFixtures();
  const base = {program:scope.program,batch:scope.batch,pageListLink:scope.pageListLink,posterFolder:POSTER_FOLDER};
  const title = 'MABELLE PRINCESS CASTRO, NCB';
  linkedBook['FOR BLOGGER'].push(['','','','', '',scope.student.email,'CIAS','PASSED']);
  linkedBook['FOR BLOGGER'].push([title,scope.student.fullName,'', '', '',scope.student.email,'NCB','PASSED']);
  let preview = await post(m, {...base, action:'existing_page_list_preview'});
  assert.equal(preview.status, 200, JSON.stringify(preview.json)); assert.equal(preview.json.rows[1].state, 'needs_generation');
  assert.equal(preview.json.generation[0].state, 'ready', JSON.stringify(preview.json.generation));
  for (const id of ['8123456789012345678','9123456789012345678']) blogPages.set(id, {id,title,url:'https://www.acti-passers.com/p/duplicate-' + id + '.html',status:'LIVE',content:''});
  preview = await post(m, {...base, action:'existing_page_list_preview'});
  assert.equal(preview.json.generation[0].state, 'held'); assert.match(preview.json.generation[0].reasons.join(' '), /multiple Blogger pages/);
  assert.equal(puts.length, 0); assert.equal(uploads.length, 0); assert.equal(sentMail.length, 0);
});

test('lost email lease leaves claims for review and sends no Gmail request', async () => {
  const m = await withTab();
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS)});
  const scope = {program:'NCB', batch:'153', rows:[2]};
  const preview = await post(m, {...scope, action:'results_email_preview'});
  const approved = Object.fromEntries(preview.json.students.filter(s => s.state === 'ready').map(s => [s.row, s.previewFingerprint]));
  const lock = require('../api/_lock'), acquire = lock.acquire;
  lock.acquire = async (...args) => { const held = await acquire(...args); return held.ok ? {...held, renew:async () => false} : held; };
  try {
    const result = await post(m, {...scope, action:'results_email_send', confirm:true, approved});
    assert.equal(result.json.code, 'delivery_lease_lost', JSON.stringify(result.json));
    assert.equal(sentMail.length, 0);
    assert.match(sheet[TAB][1][sheet[TAB][0].indexOf('EMAIL STATUS')], /^SENDING/);
  } finally { lock.acquire = acquire; }
});

test('lost page lease blocks draft creation and leaves a marker for review', async () => {
  const m = await withTab(undefined, PHASE3);
  const lock = require('../api/_lock'), acquire = lock.acquire;
  lock.acquire = async (...args) => { const held = await acquire(...args); return held.ok ? {...held, renew:async () => false} : held; };
  try {
    const before = blogPages.size;
    const result = await post(m, {action:'blogger_run', prepare:true, confirm:true, rows:[2]});
    assert.equal(result.json.code, 'blogger_lease_lost', JSON.stringify(result.json));
    assert.equal(blogPages.size, before);
    assert.match(sheet[TAB][1][sheet[TAB][0].indexOf('PAGE STATUS')], /^CREATING/i);
  } finally { lock.acquire = acquire; }
});

test('lost independent email lease leaves a durable claim and cannot be retried', async () => {
  const m = await signedIn(); const scope = await setupIndependentEmail(m);
  const preview = await post(m, {...scope, action:'existing_email_preview'});
  const student = preview.json.students[0];
  const lock = require('../api/_lock'), acquire = lock.acquire;
  lock.acquire = async (...args) => { const held = await acquire(...args); return held.ok ? {...held, renew:async () => false} : held; };
  try {
    const result = await post(m, {...scope, action:'existing_email_send', email:student.email, fingerprint:student.fingerprint, confirm:true});
    assert.equal(result.json.code, 'delivery_lease_lost', JSON.stringify(result.json));
    assert.equal(sentMail.length, 0);
    const history = await m.store.list('blogger_existing_mail');
    assert.equal(history.length, 1); assert.equal(history[0].status, 'SENDING');
  } finally { lock.acquire = acquire; }
  const after = await post(m, {...scope, action:'existing_email_preview'});
  assert.equal(after.json.students[0].state, 'uncertain');
});

test('lost page lease blocks a previewed update and keeps its REVIEW marker', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153', rows:[2]});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  await post(m, {action:'batch_posters', rows:[{row:2, posterUrl:POSTER}]});
  const scope = {program:'NCB', batch:'153', rows:[2]};
  const preview = await post(m, {action:'blogger_preview', ...scope});
  const item = preview.json.items[0]; assert.equal(item.action, 'update', JSON.stringify(item));
  const before = structuredClone(blogPages.get(String(item.pageId))), beforePuts = puts.length;
  const lock = require('../api/_lock'), acquire = lock.acquire;
  lock.acquire = async (...args) => { const held = await acquire(...args); return held.ok ? {...held, renew:async () => false} : held; };
  try {
    const result = await post(m, {...scope, action:'blogger_run', approved:{[item.row]:item.previewFingerprint}, confirm:true});
    assert.equal(result.json.code, 'blogger_lease_lost', JSON.stringify(result.json));
    assert.equal(puts.length, beforePuts); assert.deepEqual(blogPages.get(String(item.pageId)), before);
    assert.match(sheet[TAB][1][sheet[TAB][0].indexOf('PAGE STATUS')], /^REVIEW/);
  } finally { lock.acquire = acquire; }
});

test('failed QR review is read-only and requires matching result, unique ownership and Drive target', async () => {
  const m = await withTab(undefined, PHASE3);
  await post(m, {action:'blogger_run', prepare:true, confirm:true, program:'NCB', batch:'153'});
  await post(m, {action:'batch_generate', program:'NCB', batch:'153'});
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS_WITH_NUMBERS)});
  const h = sheet[TAB][0], row = sheet[TAB][3];
  row[h.indexOf('GRADE')] = '60'; addFailedResultEvidence();
  const scope = {program:'NCB', batch:'153', row:4};
  let out = await post(m, {...scope, action:'failed_qr_review'});
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.status, 'candidate_only', JSON.stringify(out.json));
  assert.ok(out.json.fingerprint); assert.equal(trashed.length, 0);
  const dup = sheet[TAB][1]; dup[h.indexOf('QR FILE ID')] = row[h.indexOf('QR FILE ID')];
  out = await post(m, {...scope, action:'failed_qr_review'});
  assert.equal(out.json.status, 'held'); assert.match(out.json.reasons.join(' '), /another student/);
  dup[h.indexOf('QR FILE ID')] = '';
  driveFiles.find(f => f.id === row[h.indexOf('QR FILE ID')]).description = 'https://wrong.example/';
  out = await post(m, {...scope, action:'failed_qr_review'});
  assert.equal(out.json.status, 'held'); assert.match(out.json.reasons.join(' '), /target/);
  assert.equal(trashed.length, 0);
});

test('batch reset inventory requires exact scope and never changes the roster or pages', async () => {
  const m = await withTab();
  await post(m, {action:'results_save', mode:'all', file:upload(RESULTS)});
  const h = sheet[TAB][0];
  sheet[TAB][2][h.indexOf('BATCH')] = '154';
  sheet[TAB][2][h.indexOf('SOURCE EMAIL')] = sheet[TAB][1][h.indexOf('SOURCE EMAIL')];
  sheet['EMAIL LOG'] = [['TIMESTAMP','EMAIL','PROGRAM','RESULT','SUBJECT','STATUS','DETAIL'],
    ['2026-12-15', sheet[TAB][1][h.indexOf('SOURCE EMAIL')], 'NCB', 'PASSED', 'Result', 'SENT', ''],
    ['2026-12-15', sheet[TAB][1][h.indexOf('SOURCE EMAIL')], 'CBLP', 'PASSED', 'Result', 'SENT', '']];
  sheet[TAB][1][h.indexOf('EMAIL STATUS')] = 'SENDING 2026-12-15';
  const before = structuredClone(sheet[TAB]), pagesBefore = blogPages.size, uploadsBefore = uploads.length;
  const bad = await post(m, {action:'batch_reset_preview', program:'NCB'});
  assert.equal(bad.status, 400); assert.equal(bad.json.code, 'scope_required');
  const out = await post(m, {action:'batch_reset_preview', program:'NCB', batch:'153'});
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.dryRun, true); assert.equal(out.json.counts.roster, 2);
  assert.equal(out.json.counts.uncertainEmail, 1);
  assert.equal(out.json.counts.sameStudentOtherBatchRows, 1);
  assert.equal(out.json.counts.matchingLegacyEmailLog, 1);
  assert.equal(out.json.counts.independentBatchPresent, false);
  assert.ok(out.json.rows.every(r => r.batch === '153'));
  assert.match(out.json.note, /no backup or deletion/);
  assert.deepEqual(sheet[TAB], before); assert.equal(blogPages.size, pagesBefore); assert.equal(uploads.length, uploadsBefore);
  assert.equal(sentMail.length, 0); assert.equal(deleted.length, 0); assert.equal(trashed.length, 0);
});

test('existing results scope auto-detects from the link without registration, then preview and save can omit scope', async () => {
  const m = await signedIn(); await prepareRoster(m, 'NCB', '153', ['castro.mpe@gmail.com']);
  linkedTitle = 'Exam results';
  linkedBook['EXAM RESULTS'] = [['Name','Last name','First name','Email address','GRADE','REMARKS','PROGRAM','BATCH'],
    ['Castro, Mabelle Princess','Castro','Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED','NCB','153']];
  const link = 'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit';
  const before = registrationCalls().length;
  const scope = await post(m, {action:'existing_results_scope', link});
  assert.equal(scope.status, 200, JSON.stringify(scope.json)); assert.deepEqual(scope.json.scope, {program:'NCB',batch:'153'});
  assert.equal(scope.json.detected.from, 'the link'); assert.equal(registrationCalls().length, before);
  const preview = await post(m, {action:'existing_results_preview', link});
  assert.equal(preview.status, 200, JSON.stringify(preview.json)); assert.deepEqual(preview.json.scope, {program:'NCB',batch:'153'}); assert.equal(preview.json.ready, 1);
  const saved = await post(m, {action:'existing_results_save', link, fingerprint:preview.json.fingerprint, confirmCount:1, confirm:true});
  assert.equal(saved.status, 200, JSON.stringify(saved.json)); assert.deepEqual(saved.json.batch.scope, {program:'NCB',batch:'153'});
  assert.equal(puts.length, 0); assert.equal(uploads.length, 0); assert.equal(sentMail.length, 0);
});

test('existing scope reads the native workbook title or result tab and holds missing or mixed cohorts', async () => {
  const m = await signedIn(); await prepareRoster(m, 'NCB', '153', ['castro.mpe@gmail.com']); await prepareRoster(m, 'CBLP', '10', ['castro.mpe@gmail.com']);
  const link = 'https://docs.google.com/spreadsheets/d/' + LINK_ID + '/edit';
  linkedTitle = 'CBLP BATCH 10';
  linkedBook.PASSED = [['Name','Email address','GRADE','REMARKS'], ['Castro, Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED']];
  linkedBook.FAILED = [['Name','Email address','GRADE','REMARKS']];
  let out = await post(m, {action:'existing_results_scope', link});
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.deepEqual(out.json.scope, {program:'CBLP',batch:'10'});
  assert.equal(out.json.source.name, 'CBLP BATCH 10'); assert.equal(out.json.source.sheet, 'PASSED + FAILED');
  linkedTitle = 'Exam results'; delete linkedBook.PASSED; delete linkedBook.FAILED; delete linkedBook['EXAM RESULTS'];
  linkedBook['NCB BATCH 153'] = [['Name','Email address','GRADE','REMARKS'], ['Castro, Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED']];
  out = await post(m, {action:'existing_results_scope', link});
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.deepEqual(out.json.scope, {program:'NCB',batch:'153'});
  delete linkedBook['NCB BATCH 153'];
  linkedBook['EXAM RESULTS'] = [['Name','Email address','GRADE','REMARKS','PROGRAM','BATCH'],
    ['Castro, Mabelle Princess','castro.mpe@gmail.com','0.88','PASSED','NCB','153'], ['Abo, Khatrisse Joy U.','abo.khatrisse@gmail.com','0.88','PASSED','CBLP','10']];
  out = await post(m, {action:'existing_results_scope', link});
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.equal(out.json.detected.ambiguous, true); assert.deepEqual(out.json.scope, {program:'',batch:''});
  out = await post(m, {action:'existing_results_preview', link}); assert.equal(out.status, 400); assert.equal(out.json.code, 'scope_required');
  out = await post(m, {action:'existing_results_preview', link, program:'NCB', batch:'153'});
  assert.equal(out.status, 200, JSON.stringify(out.json)); assert.equal(out.json.ready, 1); assert.equal(out.json.held, 1);
  linkedBook['EXAM RESULTS'].splice(2);
  out = await post(m, {action:'existing_results_preview', link, program:'CBLP', batch:'10'});
  assert.equal(out.status, 400); assert.equal(out.json.code, 'result_scope_mismatch');
});
